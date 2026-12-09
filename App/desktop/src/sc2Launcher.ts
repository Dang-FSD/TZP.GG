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
import { listLocalReplays, sha256File } from "./replayWatcher";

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

async function launchReplayFile(filePath: string): Promise<{ ok: boolean; error?: string }> {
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
        error: `SC2Switcher failed: ${spawnErr instanceof Error ? spawnErr.message : String(spawnErr)}`,
      };
    }
  }

  return {
    ok: false,
    error: `Không mở được .SC2Replay qua hệ điều hành (${errMsg}). Hãy đảm bảo StarCraft II đã cài đặt trên máy.`,
  };
}

export async function openReplayInSc2(params: {
  watchedFolders: string[];
  replayHash?: string | null;
  downloadUrl?: string | null;
  filename?: string;
  mapName?: string;
  serverUrl?: string;
}): Promise<{
  opened: boolean;
  filePath?: string;
  source?: "local" | "downloaded_cache";
  error?: string;
}> {
  // 1. Check local watched SC2 replay folders for exact SHA-256 match
  if (params.replayHash) {
    const targetHash = params.replayHash.toLowerCase();
    const candidates = await listLocalReplays(params.watchedFolders, 60);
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
          };
        }
      } catch {
        continue;
      }
    }
  }

  // 2. Check cached downloads folder before re-downloading
  const cacheDir = getReplayCacheDir();
  await fsp.mkdir(cacheDir, { recursive: true });
  const safeName = (
    params.filename ||
    `${params.replayHash?.slice(0, 12) || "match"}_${(params.mapName || "SC2").replace(/[^a-zA-Z0-9_-]/g, "_")}.SC2Replay`
  ).replace(/[^a-zA-Z0-9._-]/g, "_");
  const finalName = safeName.toLowerCase().endsWith(".sc2replay")
    ? safeName
    : `${safeName}.SC2Replay`;
  const cachedPath = path.join(cacheDir, finalName);

  if (fs.existsSync(cachedPath)) {
    const launched = await launchReplayFile(cachedPath);
    return {
      opened: launched.ok,
      filePath: cachedPath,
      source: "downloaded_cache",
      error: launched.error,
    };
  }

  // 3. Download remote/shared `.SC2Replay` to local cache then launch in StarCraft II
  if (!params.downloadUrl) {
    return {
      opened: false,
      error: "Không tìm thấy file .SC2Replay trên ổ cứng và trận này không bật quyền tải về.",
    };
  }

  let resolvedUrl = params.downloadUrl;
  if (resolvedUrl.startsWith("/") && params.serverUrl) {
    resolvedUrl = `${params.serverUrl.replace(/\/$/, "")}${resolvedUrl}`;
  }

  try {
    const resp = await fetch(resolvedUrl, { signal: AbortSignal.timeout(25_000) });
    if (!resp.ok) {
      return { opened: false, error: `Tải file .SC2Replay thất bại (HTTP ${resp.status})` };
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 512) {
      return { opened: false, error: "File .SC2Replay tải về bị rỗng hoặc lỗi." };
    }
    await fsp.writeFile(cachedPath, buf);
    const launched = await launchReplayFile(cachedPath);
    return {
      opened: launched.ok,
      filePath: cachedPath,
      source: "downloaded_cache",
      error: launched.error,
    };
  } catch (err) {
    return {
      opened: false,
      error: `Lỗi tải file .SC2Replay: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function revealReplayInFolder(filePath: string): { ok: boolean } {
  if (!filePath || !fs.existsSync(filePath)) return { ok: false };
  shell.showItemInFolder(filePath);
  return { ok: true };
}
