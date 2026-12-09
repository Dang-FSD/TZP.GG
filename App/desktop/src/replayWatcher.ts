/**
 * Replay Folder Auto-Discovery (Documents + OneDrive), fs.watch Auto-Uploader,
 * and Batch Local Replay Scanner for TZP.GG Desktop App.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface LocalReplayEntry {
  filePath: string;
  filename: string;
  sizeBytes: number;
  mtimeMs: number;
}

export interface ScanUploadReport {
  scannedCount: number;
  uploadedCount: number;
  skippedCount: number;
  failedCount: number;
  details: Array<{
    filename: string;
    status: "uploaded" | "skipped" | "failed";
    message?: string;
  }>;
}

/** Auto-detect StarCraft II `Replays/Multiplayer` folders across standard Documents & OneDrive. */
export function discoverSc2ReplayFolders(customFolders: string[] = []): string[] {
  const found = new Set<string>();
  const home = os.homedir();

  for (const cf of customFolders) {
    if (cf && fs.existsSync(cf)) found.add(path.resolve(cf));
  }

  const candidateRoots = [
    path.join(home, "Documents", "StarCraft II", "Accounts"),
    path.join(home, "OneDrive", "Documents", "StarCraft II", "Accounts"),
  ];
  if (process.env.OneDrive) {
    candidateRoots.push(path.join(process.env.OneDrive, "Documents", "StarCraft II", "Accounts"));
  }
  if (process.env.OneDriveConsumer) {
    candidateRoots.push(
      path.join(process.env.OneDriveConsumer, "Documents", "StarCraft II", "Accounts"),
    );
  }

  for (const accountsRoot of candidateRoots) {
    if (!fs.existsSync(accountsRoot)) continue;
    try {
      for (const accountDir of fs.readdirSync(accountsRoot)) {
        const accPath = path.join(accountsRoot, accountDir);
        if (!fs.statSync(accPath).isDirectory()) continue;
        for (const profileDir of fs.readdirSync(accPath)) {
          const mpDir = path.join(accPath, profileDir, "Replays", "Multiplayer");
          if (fs.existsSync(mpDir) && fs.statSync(mpDir).isDirectory()) {
            found.add(path.resolve(mpDir));
          }
        }
      }
    } catch {
      // Ignore permission errors on unrelated folders
    }
  }

  return Array.from(found);
}

export async function sha256File(filePath: string): Promise<{ hash: string; buffer: Buffer }> {
  const buffer = await fsp.readFile(filePath);
  const hash = crypto.createHash("sha256").update(buffer).digest("hex");
  return { hash, buffer };
}

/** List `.SC2Replay` files across all watched folders, sorted newest first. */
export async function listLocalReplays(
  folders: string[],
  maxFiles = 40,
): Promise<LocalReplayEntry[]> {
  const entries: LocalReplayEntry[] = [];
  for (const folder of folders) {
    if (!fs.existsSync(folder)) continue;
    try {
      const files = await fsp.readdir(folder);
      for (const name of files) {
        if (!name.toLowerCase().endsWith(".sc2replay")) continue;
        const full = path.join(folder, name);
        try {
          const st = await fsp.stat(full);
          if (!st.isFile() || st.size < 512) continue;
          entries.push({
            filePath: full,
            filename: name,
            sizeBytes: st.size,
            mtimeMs: st.mtimeMs,
          });
        } catch {
          // Skip transient locked files
        }
      }
    } catch {
      // Skip unreadable folder
    }
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return entries.slice(0, maxFiles);
}

/** Upload one `.SC2Replay` to TZP.GG backend via SHA-256 deduplication + Presigned PUT + /process. */
export async function uploadSingleReplay(params: {
  filePath: string;
  authToken: string;
  serverUrl: string;
  locale: "vi" | "en";
}): Promise<{ status: "uploaded" | "skipped" | "failed"; message?: string }> {
  try {
    const { hash, buffer } = await sha256File(params.filePath);
    if (buffer.length < 512) {
      return { status: "failed", message: "Replay file too small" };
    }

    const base = params.serverUrl.replace(/\/$/, "");
    const headers = {
      Authorization: `Bearer ${params.authToken}`,
      "Content-Type": "application/json",
    };

    const initResp = await fetch(`${base}/api/v1/replays/upload-init`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        replayHash: hash,
        fileSizeBytes: buffer.length,
        perspectiveSlot: 1,
        locale: params.locale,
        source: "local_agent",
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!initResp.ok) {
      const errTxt = await initResp.text();
      return { status: "failed", message: `upload-init HTTP ${initResp.status}: ${errTxt.slice(0, 140)}` };
    }

    const initJson = (await initResp.json()) as {
      deduplicated: boolean;
      needsUpload: boolean;
      userMatchId: string;
      uploadUrl?: string | null;
    };

    if (initJson.deduplicated && !initJson.needsUpload) {
      return { status: "skipped", message: "Already analyzed (SHA-256 cache hit)" };
    }

    if (initJson.needsUpload && initJson.uploadUrl) {
      const putResp = await fetch(initJson.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: new Uint8Array(buffer),
        signal: AbortSignal.timeout(30_000),
      });
      if (!putResp.ok) {
        return { status: "failed", message: `PUT upload HTTP ${putResp.status}` };
      }
    }

    const procResp = await fetch(`${base}/api/v1/replays/${initJson.userMatchId}/process`, {
      method: "POST",
      headers,
      body: JSON.stringify({ locale: params.locale }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!procResp.ok) {
      return { status: "failed", message: `process HTTP ${procResp.status}` };
    }
    return { status: "uploaded" };
  } catch (err) {
    return { status: "failed", message: err instanceof Error ? err.message : String(err) };
  }
}

/** Batch scan the newest local `.SC2Replay` files and upload missing ones to TZP.GG. */
export async function scanAndUploadLocalReplays(params: {
  folders: string[];
  authToken: string;
  serverUrl: string;
  locale: "vi" | "en";
  maxFiles?: number;
}): Promise<ScanUploadReport> {
  const list = await listLocalReplays(params.folders, params.maxFiles ?? 15);
  const report: ScanUploadReport = {
    scannedCount: list.length,
    uploadedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    details: [],
  };

  for (const item of list) {
    const res = await uploadSingleReplay({
      filePath: item.filePath,
      authToken: params.authToken,
      serverUrl: params.serverUrl,
      locale: params.locale,
    });
    if (res.status === "uploaded") report.uploadedCount += 1;
    else if (res.status === "skipped") report.skippedCount += 1;
    else report.failedCount += 1;

    report.details.push({
      filename: item.filename,
      status: res.status,
      message: res.message,
    });
    if (res.status === "uploaded") {
      // Gentle pacing so backend parser-service + Gemini queue stays smooth
      await new Promise((r) => setTimeout(r, 600));
    }
  }

  return report;
}

/** Watches all SC2 replay folders with 2s file-stability debounce for instant post-game upload. */
export class ReplayFolderWatcher {
  private watchers: fs.FSWatcher[] = [];
  private pendingTimers = new Map<string, NodeJS.Timeout>();
  private seenMtime = new Map<string, number>();

  start(folders: string[], onStableReplay: (filePath: string) => void): void {
    this.stop();
    for (const folder of folders) {
      if (!fs.existsSync(folder)) continue;
      try {
        const watcher = fs.watch(folder, (_eventType, filename) => {
          if (!filename || !filename.toLowerCase().endsWith(".sc2replay")) return;
          const full = path.join(folder, filename);
          const prevTimer = this.pendingTimers.get(full);
          if (prevTimer) clearTimeout(prevTimer);

          // 2s debounce ensures SC2 finishes flushing replay bytes before hashing/uploading
          const timer = setTimeout(() => {
            this.pendingTimers.delete(full);
            void this.verifyAndEmit(full, onStableReplay);
          }, 2000);
          this.pendingTimers.set(full, timer);
        });
        this.watchers.push(watcher);
      } catch {
        // Ignore non-watchable folder
      }
    }
  }

  private async verifyAndEmit(
    filePath: string,
    onStableReplay: (filePath: string) => void,
  ): Promise<void> {
    try {
      const st1 = await fsp.stat(filePath);
      if (!st1.isFile() || st1.size < 512) return;
      const last = this.seenMtime.get(filePath);
      if (last && Math.abs(last - st1.mtimeMs) < 1000) return;

      await new Promise((r) => setTimeout(r, 500));
      const st2 = await fsp.stat(filePath);
      if (st1.size !== st2.size) return;

      this.seenMtime.set(filePath, st2.mtimeMs);
      onStableReplay(filePath);
    } catch {
      // File may have been deleted or still locked
    }
  }

  stop(): void {
    for (const t of this.pendingTimers.values()) clearTimeout(t);
    this.pendingTimers.clear();
    for (const w of this.watchers) {
      try {
        w.close();
      } catch {
        // Ignore close errors
      }
    }
    this.watchers = [];
  }
}
