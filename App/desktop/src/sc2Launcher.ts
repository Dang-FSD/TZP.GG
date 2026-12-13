/**
 * Direct StarCraft II Replay Launcher (`openReplayInGame` & `revealReplayInFolder`).
 * - First locates the exact `.SC2Replay` locally by SHA-256 hash or filename.
 * - For shared/remote replays not on disk, downloads to `%LOCALAPPDATA%\TZP.GG\cache\replays\`.
 * - Launches directly in StarCraft II via Windows shell association or `SC2Switcher_x64.exe`.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { shell } from "electron";
import { listLocalReplays, sha256File, type LocalReplayEntry } from "./replayWatcher";

/** Language-neutral launcher error codes — the UI layer translates them (DSK-L01). */
export type ReplayLauncherErrorCode =
  | "SC2_NOT_FOUND"
  | "REPLAY_NOT_FOUND"
  | "DOWNLOAD_FAILED"
  | "DOWNLOAD_URL_MISSING"
  | "HASH_MISMATCH"
  | "FILE_TOO_SMALL"
  | "LAUNCH_FAILED";

/** Cache filename always embeds the full replay hash so two matches that share a map name can never overwrite each other (DSK-C01). */
export function buildCachedReplayFilename(params: {
  replayHash?: string | null;
  filename?: string;
  mapName?: string;
}): string {
  const base = (
    params.filename ||
    `${params.replayHash?.slice(0, 12) || "match"}_${(params.mapName || "SC2").replace(/[^a-zA-Z0-9_-]/g, "_")}.SC2Replay`
  ).replace(/[^a-zA-Z0-9._-]/g, "_");
  const cleanBase = base.toLowerCase().endsWith(".sc2replay") ? base : `${base}.SC2Replay`;
  const hash = params.replayHash?.trim().toLowerCase();
  if (hash && !cleanBase.toLowerCase().includes(hash)) {
    return `${hash}_${cleanBase}`;
  }
  return cleanBase;
}

/**
 * Filter local candidates by exact byte size BEFORE hashing any of them —
 * hashing hundreds of OneDrive cloud-only files would force-download them
 * all and hang the IPC call (DSK-W04). Stat metadata stays local.
 */
export function filterCandidatesBySize(
  entries: LocalReplayEntry[],
  fileSizeBytes?: number | null,
): LocalReplayEntry[] {
  if (!fileSizeBytes || fileSizeBytes <= 0) return entries;
  return entries.filter((e) => e.sizeBytes === fileSizeBytes);
}

const SC2_SWITCHER_CANDIDATES = [
  "C:\\Program Files (x86)\\StarCraft II\\Support64\\SC2Switcher_x64.exe",
  "C:\\Program Files\\StarCraft II\\Support64\\SC2Switcher_x64.exe",
  "D:\\StarCraft II\\Support64\\SC2Switcher_x64.exe",
  "D:\\Games\\StarCraft II\\Support64\\SC2Switcher_x64.exe",
  "E:\\StarCraft II\\Support64\\SC2Switcher_x64.exe",
];

function getReplayCacheDir(): string {
  const base =
    process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(base, "TZP.GG", "cache", "replays");
}

function findSc2Switcher(): string | null {
  for (const candidate of SC2_SWITCHER_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function getSc2InstallInfo(): { installed: boolean; switcherPath: string | null } {
  const switcherPath = findSc2Switcher();
  return { installed: Boolean(switcherPath), switcherPath };
}

async function launchReplayFile(
  filePath: string,
): Promise<{ ok: boolean; error?: string; errorCode?: ReplayLauncherErrorCode }> {
  // 1. Preferred: Windows `.SC2Replay` OS shell association (opens directly in SC2)
  const errMsg = await shell.openPath(filePath);
  if (!errMsg) {
    return { ok: true };
  }

  // 2. Fallback: Direct spawn via SC2Switcher_x64.exe
  const switcher = findSc2Switcher();
  if (switcher) {
    try {
      const child = spawn(switcher, [filePath], {
        detached: true,
        stdio: "ignore",
      });
      child.unref();
      return { ok: true };
    } catch (spawnErr) {
      return {
        ok: false,
        errorCode: "LAUNCH_FAILED",
        error: `SC2Switcher failed: ${spawnErr instanceof Error ? spawnErr.message : String(spawnErr)}`,
      };
    }
  }

  return {
    ok: false,
    errorCode: "SC2_NOT_FOUND",
    error: `Could not open the .SC2Replay via the OS (${errMsg}). Make sure StarCraft II is installed.`,
  };
}

async function hashMatchesFile(filePath: string, expectedHash?: string | null): Promise<boolean> {
  if (!expectedHash) return true;
  try {
    const { hash } = await sha256File(filePath);
    return hash.toLowerCase() === expectedHash.trim().toLowerCase();
  } catch {
    return false;
  }
}

export async function openReplayInSc2(params: {
  watchedFolders: string[];
  replayHash?: string | null;
  fileSizeBytes?: number | null;
  downloadUrl?: string | null;
  filename?: string;
  mapName?: string;
  serverUrl?: string;
}): Promise<{
  opened: boolean;
  filePath?: string;
  source?: "local" | "downloaded_cache";
  error?: string;
  errorCode?: ReplayLauncherErrorCode;
}> {
  // 1. Check local watched SC2 replay folders for exact SHA-256 match.
  //    Candidates are filtered by exact byte size FIRST so OneDrive
  //    cloud-only files are never read (hashing would force-download them).
  if (params.replayHash) {
    const targetHash = params.replayHash.toLowerCase();
    const allCandidates = await listLocalReplays(params.watchedFolders, 300);
    const candidates = filterCandidatesBySize(allCandidates, params.fileSizeBytes);
    for (const c of candidates) {
      try {
        const { hash } = await sha256File(c.filePath);
        if (hash.toLowerCase() === targetHash) {
          const launched = await launchReplayFile(c.filePath);
          return {
            opened: launched.ok,
            filePath: c.filePath,
            source: "local",
            error: launched.error,
            errorCode: launched.errorCode,
          };
        }
      } catch {
        continue;
      }
    }
  }

  // 2. Check cached downloads folder before re-downloading. The cache file
  //    name embeds the full replay hash; a cached file whose hash no longer
  //    matches is deleted instead of risking opening the wrong match.
  const cacheDir = getReplayCacheDir();
  await fsp.mkdir(cacheDir, { recursive: true });
  const finalName = buildCachedReplayFilename(params);
  const cachedPath = path.join(cacheDir, finalName);

  if (fs.existsSync(cachedPath)) {
    if (await hashMatchesFile(cachedPath, params.replayHash)) {
      const launched = await launchReplayFile(cachedPath);
      return {
        opened: launched.ok,
        filePath: cachedPath,
        source: "downloaded_cache",
        error: launched.error,
        errorCode: launched.errorCode,
      };
    }
    await fsp.unlink(cachedPath).catch(() => undefined);
    if (!params.downloadUrl) {
      return {
        opened: false,
        errorCode: "HASH_MISMATCH",
        error: "Cached replay file failed its SHA-256 check and was discarded.",
      };
    }
  }

  // 3. Download remote/shared `.SC2Replay` to local cache then launch in StarCraft II
  if (!params.downloadUrl) {
    return {
      opened: false,
      errorCode: params.replayHash ? "REPLAY_NOT_FOUND" : "DOWNLOAD_URL_MISSING",
      error: "Replay file not found locally and this match does not allow downloads.",
    };
  }

  let resolvedUrl = params.downloadUrl;
  if (resolvedUrl.startsWith("/") && params.serverUrl) {
    resolvedUrl = `${params.serverUrl.replace(/\/$/, "")}${resolvedUrl}`;
  }

  try {
    const resp = await fetch(resolvedUrl, { signal: AbortSignal.timeout(25_000) });
    if (!resp.ok) {
      return {
        opened: false,
        errorCode: "DOWNLOAD_FAILED",
        error: `Failed to download .SC2Replay (HTTP ${resp.status}).`,
      };
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 512) {
      return {
        opened: false,
        errorCode: "FILE_TOO_SMALL",
        error: "Downloaded .SC2Replay is empty or truncated.",
      };
    }
    await fsp.writeFile(cachedPath, buf);
    if (!(await hashMatchesFile(cachedPath, params.replayHash))) {
      await fsp.unlink(cachedPath).catch(() => undefined);
      return {
        opened: false,
        errorCode: "HASH_MISMATCH",
        error: "Downloaded replay failed its SHA-256 check and was discarded.",
      };
    }
    const launched = await launchReplayFile(cachedPath);
    return {
      opened: launched.ok,
      filePath: cachedPath,
      source: "downloaded_cache",
      error: launched.error,
      errorCode: launched.errorCode,
    };
  } catch (err) {
    return {
      opened: false,
      errorCode: "DOWNLOAD_FAILED",
      error: `Failed to download .SC2Replay: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function revealReplayInFolder(filePath: string): { ok: boolean } {
  if (!filePath || !fs.existsSync(filePath)) return { ok: false };
  shell.showItemInFolder(filePath);
  return { ok: true };
}
