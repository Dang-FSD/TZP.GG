/**
 * Replay Folder Auto-Discovery (Documents + OneDrive, recursive multi-account/region),
 * fs.watch Auto-Uploader, Write-Stability / EBUSY Retry Guard, and Batch Local Replay Scanner
 * for TZP.GG Desktop App.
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

export type UploadReasonCode =
  | "synced"
  | "skipped: already_synced"
  | "skipped: in_progress"
  | "skipped: non_1v1"
  | "failed: auth_401"
  | "failed: auth_403"
  | "failed: ebusy"
  | "failed: invalid_mpq"
  | "failed: parser_unavailable"
  | "failed: network_error"
  | "failed: server_error";

export interface UploadAttemptResult {
  status: "uploaded" | "skipped" | "failed";
  reasonCode?: UploadReasonCode;
  message?: string;
  code?: string;
  httpStatus?: number;
  authError?: boolean;
}

export interface ScanUploadDetail {
  filename: string;
  filePath?: string;
  status: "uploaded" | "skipped" | "failed";
  reasonCode?: UploadReasonCode;
  message?: string;
  code?: string;
  httpStatus?: number;
  authError?: boolean;
}

export interface ScanUploadReport {
  scannedCount: number;
  uploadedCount: number;
  skippedCount: number;
  failedCount: number;
  authError?: boolean;
  errorSummary?: string | null;
  watchedFolderCount?: number;
  reasonCounts?: Record<string, number>;
  details: ScanUploadDetail[];
}

export interface DiscoverReplayFoldersOptions {
  /** Also include `Replays\Unsaved` (and `Replays\Unsaved\Multiplayer`) for practice / Vs. AI matches. */
  includeUnsaved?: boolean;
  /** Override candidate `Accounts` root directories completely (useful for deterministic unit tests). */
  accountRoots?: string[];
  /** Additional `Accounts` root directories appended to default Documents + OneDrive roots. */
  extraAccountRoots?: string[];
  /** Override home directory (defaults to `os.homedir()`). */
  homeDir?: string;
}

export interface StableReadOptions {
  /** Gap between the two size+mtime stability checks (ms). */
  stabilityDelayMs?: number;
  /** Number of retries after an initial EBUSY/lock/unfinished-write failure (default 3). */
  maxRetries?: number;
  /** Delay between retries (default 500ms). */
  retryDelayMs?: number;
  /**
   * Skip the initial stability sleep when the file's mtime is older than this age (ms).
   * Default `0` (always wait for size+mtime stability). Batch scans pass e.g. `10_000`
   * so historical settled replays scan quickly while newly written replays always wait.
   */
  settledAgeMs?: number;
  /** Injectable sleep for deterministic fast unit tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable stat for deterministic unit tests. */
  stat?: (filePath: string) => Promise<{ isFile(): boolean; size: number; mtimeMs: number }>;
  /** Injectable readFile for deterministic EBUSY simulation in unit tests. */
  readFile?: (filePath: string) => Promise<Buffer>;
  /** Injectable open for verifyReplayFileStable tests. */
  open?: typeof fsp.open;
}

/** First 4 bytes of a `.SC2Replay` (MPQ archive): `MPQ` + 0x1B (0x1A accepted for classic MPQ). */
export const MPQ_SIGNATURE = Buffer.from([0x4d, 0x50, 0x51, 0x1b]);

export function hasMpqSignature(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 4) return false;
  return (
    bytes[0] === 0x4d && // M
    bytes[1] === 0x50 && // P
    bytes[2] === 0x51 && // Q
    (bytes[3] === 0x1b || bytes[3] === 0x1a)
  );
}

/** Return true when `err` is a transient Windows/POSIX file lock or busy error (`EBUSY` etc.). */
export function isTransientFileLockError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = String((err as { code?: unknown }).code ?? "").toUpperCase();
  return (
    code === "EBUSY" ||
    code === "EPERM" ||
    code === "EACCES" ||
    code === "EMFILE" ||
    code === "ENFILE"
  );
}

/**
 * Canonical key for a watched folder: realpath (resolves the OneDrive
 * `Documents` junction) + lower-case (Windows paths are case-insensitive),
 * so the same folder reached two ways dedupes to one watcher.
 */
export function normalizeFolderKey(folder: string): string {
  let resolved: string;
  try {
    resolved = fs.realpathSync(folder);
  } catch {
    resolved = path.resolve(folder);
  }
  return resolved.toLowerCase();
}

export function dedupeWatchedFolders(folders: string[]): string[] {
  const byKey = new Map<string, string>();
  for (const folder of folders) {
    if (!folder) continue;
    const key = normalizeFolderKey(folder);
    if (!byKey.has(key)) byKey.set(key, path.resolve(folder));
  }
  return Array.from(byKey.values());
}

/** Normalize an API base URL (localhost→127.0.0.1, strip trailing slash / `/api/v1`). */
export function normalizeServerUrl(serverUrl: string): string {
  let base = String(serverUrl || "").trim().replace(/\/$/, "");
  base = base.replace("://localhost:", "://127.0.0.1:");
  if (base.endsWith("/api/v1")) base = base.slice(0, -"/api/v1".length).replace(/\/$/, "");
  return base;
}

// ---------------------------------------------------------------------------
// Shared upload in-flight lock (watcher + batch scan must never double-send)
// ---------------------------------------------------------------------------

const uploadInFlightKeys = new Set<string>();

export function uploadLockKey(filePath: string): string {
  return normalizeFolderKey(path.resolve(filePath));
}

export function tryAcquireUploadLock(filePath: string): boolean {
  const key = uploadLockKey(filePath);
  if (uploadInFlightKeys.has(key)) return false;
  uploadInFlightKeys.add(key);
  return true;
}

export function releaseUploadLock(filePath: string): void {
  uploadInFlightKeys.delete(uploadLockKey(filePath));
}

export function isUploadInFlight(filePath: string): boolean {
  return uploadInFlightKeys.has(uploadLockKey(filePath));
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Write-Stability Guard (A1): a replay is only handed to the uploader when
 * size + mtime stayed identical across a `stabilityDelayMs` gap (default
 * 1.5s — SC2 patches the MPQ header in place without changing size, hence
 * the mtime check) AND the file can be opened for reading AND starts with
 * the MPQ signature. Transient `EBUSY` / lock errors retry up to `maxRetries`
 * times (default 3 × 500ms); unstable size or invalid MPQ returns false immediately.
 */
export async function verifyReplayFileStable(
  filePath: string,
  opts: StableReadOptions = {},
): Promise<boolean> {
  const sleep = opts.sleep ?? defaultSleep;
  const statFn = opts.stat ?? ((fp: string) => fsp.stat(fp));
  const openFn = opts.open ?? fsp.open;
  const stabilityDelayMs = opts.stabilityDelayMs ?? 1500;
  const maxRetries = opts.maxRetries ?? 3;
  const retryDelayMs = opts.retryDelayMs ?? 500;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const st1 = await statFn(filePath);
      if (!st1.isFile() || st1.size < 512) return false;
      if (stabilityDelayMs > 0) await sleep(stabilityDelayMs);
      const st2 = await statFn(filePath);
      if (!st2.isFile() || st2.size !== st1.size || st2.mtimeMs !== st1.mtimeMs) return false;
      // Exclusive-access probe: SC2 still holding the file for writing makes
      // the open fail (EBUSY/EPERM/EACCES on Windows).
      const handle = await openFn(filePath, "r");
      try {
        const head = Buffer.alloc(4);
        const { bytesRead } = await handle.read(head, 0, 4, 0);
        if (bytesRead < 4 || !hasMpqSignature(head)) return false;
      } finally {
        await handle.close().catch(() => undefined);
      }
      return true;
    } catch (err) {
      if (isTransientFileLockError(err) && attempt < maxRetries) {
        await sleep(retryDelayMs);
        continue;
      }
      return false;
    }
  }
  return false;
}

/**
 * Safely read and SHA-256 hash a `.SC2Replay` file with write-stability verification
 * (`awaitWriteFinish`) and automatic retry on transient MPQ file locks (`EBUSY`, `EPERM`,
 * `EACCES`, default 3 retries × 500ms). Throws a descriptive error if the file stays
 * locked, unfinished, or lacks a valid MPQ header after retries.
 */
export async function readStableReplayFile(
  filePath: string,
  opts: StableReadOptions = {},
): Promise<{ hash: string; buffer: Buffer; attempts: number }> {
  const sleep = opts.sleep ?? defaultSleep;
  const statFn = opts.stat ?? ((fp: string) => fsp.stat(fp));
  const readFileFn = opts.readFile ?? ((fp: string) => fsp.readFile(fp));
  const stabilityDelayMs = opts.stabilityDelayMs ?? 500;
  const maxRetries = opts.maxRetries ?? 3;
  const retryDelayMs = opts.retryDelayMs ?? 500;
  const settledAgeMs = opts.settledAgeMs ?? 0;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const st1 = await statFn(filePath);
      if (!st1.isFile() || st1.size < 512) {
        lastError = new Error("Replay file too small");
        if (attempt < maxRetries) {
          await sleep(retryDelayMs);
          continue;
        }
        throw lastError;
      }

      const needsStabilityWait =
        stabilityDelayMs > 0 &&
        (settledAgeMs <= 0 || Date.now() - st1.mtimeMs < settledAgeMs || attempt > 0);
      if (needsStabilityWait) {
        await sleep(stabilityDelayMs);
        const st2 = await statFn(filePath);
        if (!st2.isFile() || st2.size !== st1.size || st2.mtimeMs !== st1.mtimeMs) {
          lastError = new Error("Replay file is still being written (size/mtime unstable)");
          if (attempt < maxRetries) {
            await sleep(retryDelayMs);
            continue;
          }
          throw lastError;
        }
      }

      const buffer = await readFileFn(filePath);
      if (buffer.length < 512) {
        lastError = new Error("Replay file too small");
        if (attempt < maxRetries) {
          await sleep(retryDelayMs);
          continue;
        }
        throw lastError;
      }

      if (!hasMpqSignature(buffer)) {
        lastError = new Error("Invalid or incomplete .SC2Replay MPQ header");
        if (attempt < maxRetries) {
          await sleep(retryDelayMs);
          continue;
        }
        throw lastError;
      }

      // Confirm the file did not grow while we were reading it.
      const stAfter = await statFn(filePath);
      if (stAfter.size !== buffer.length) {
        lastError = new Error("Replay file changed during read");
        if (attempt < maxRetries) {
          await sleep(retryDelayMs);
          continue;
        }
        throw lastError;
      }

      const hash = crypto.createHash("sha256").update(buffer).digest("hex");
      return { hash, buffer, attempts: attempt + 1 };
    } catch (err) {
      if (isTransientFileLockError(err)) {
        const code = String((err as { code?: unknown }).code ?? "EBUSY");
        lastError = new Error(`${code}: Replay file is locked (${path.basename(filePath)})`);
        if (attempt < maxRetries) {
          console.warn(
            `[TZP.GG Replay] ${code} reading ${path.basename(filePath)}, retrying (${attempt + 1}/${maxRetries}) in ${retryDelayMs}ms...`,
          );
          await sleep(retryDelayMs);
          continue;
        }
        throw lastError;
      }
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError ?? new Error(`Failed to read replay file: ${path.basename(filePath)}`);
}

// ---------------------------------------------------------------------------
// Persistent upload retry queue (A1): 2s -> 5s -> 15s -> park until login
// ---------------------------------------------------------------------------

export interface PendingUploadEntry {
  filePath: string;
  attempts: number;
  nextAttemptAt: number;
  lastError?: string;
}

export interface ReplayUploadQueueOptions {
  upload: (filePath: string) => Promise<UploadAttemptResult>;
  onUploaded?: (filePath: string, result: UploadAttemptResult) => void;
  onFailed?: (filePath: string, result: UploadAttemptResult) => void;
  onQueueChanged?: (entries: PendingUploadEntry[]) => void;
  persist?: (entries: PendingUploadEntry[]) => void;
  loadPersisted?: () => PendingUploadEntry[];
  retryDelaysMs?: number[];
}

interface QueueSlot {
  entry: PendingUploadEntry;
  resolve: (result: UploadAttemptResult) => void;
  promise: Promise<UploadAttemptResult>;
  timer: NodeJS.Timeout | null;
  inFlight: boolean;
}

export class ReplayUploadQueue {
  private slots = new Map<string, QueueSlot>();
  private readonly retryDelaysMs: number[];

  constructor(private readonly opts: ReplayUploadQueueOptions) {
    this.retryDelaysMs = opts.retryDelaysMs ?? [2000, 5000, 15000];
  }

  get size(): number {
    return this.slots.size;
  }

  list(): PendingUploadEntry[] {
    return Array.from(this.slots.values()).map((s) => ({ ...s.entry }));
  }

  /** Re-queue entries persisted by a previous process (config file). */
  restorePersisted(): void {
    const persisted = this.opts.loadPersisted?.() ?? [];
    for (const entry of persisted) {
      if (!entry?.filePath) continue;
      const key = uploadLockKey(entry.filePath);
      if (this.slots.has(key)) continue;
      const slot = this.createSlot({ ...entry });
      const delay = Number.isFinite(entry.nextAttemptAt)
        ? Math.max(0, entry.nextAttemptAt - Date.now())
        : 0;
      this.schedule(slot, delay);
    }
    this.emitChanged();
  }

  enqueue(filePath: string): Promise<UploadAttemptResult> {
    const key = uploadLockKey(filePath);
    const existing = this.slots.get(key);
    if (existing) return existing.promise;
    const slot = this.createSlot({ filePath, attempts: 0, nextAttemptAt: Date.now() });
    this.schedule(slot, 0);
    this.emitChanged();
    return slot.promise;
  }

  /** Retry parked entries now (e.g. right after the user signs in again). */
  retryNow(): void {
    for (const slot of this.slots.values()) {
      if (slot.inFlight) continue;
      if (slot.timer) {
        clearTimeout(slot.timer);
        slot.timer = null;
      }
      // Parked entries get a fresh round of backoff delays.
      if (slot.entry.attempts > this.retryDelaysMs.length) slot.entry.attempts = 0;
      this.schedule(slot, 0);
    }
  }

  stop(): void {
    for (const slot of this.slots.values()) {
      if (slot.timer) clearTimeout(slot.timer);
      slot.timer = null;
    }
  }

  private createSlot(entry: PendingUploadEntry): QueueSlot {
    let resolveFn: (r: UploadAttemptResult) => void = () => undefined;
    const promise = new Promise<UploadAttemptResult>((resolve) => {
      resolveFn = resolve;
    });
    const slot: QueueSlot = { entry, resolve: resolveFn, promise, timer: null, inFlight: false };
    this.slots.set(uploadLockKey(entry.filePath), slot);
    return slot;
  }

  private schedule(slot: QueueSlot, delayMs: number): void {
    if (slot.timer) clearTimeout(slot.timer);
    slot.entry.nextAttemptAt = Date.now() + delayMs;
    slot.timer = setTimeout(() => {
      slot.timer = null;
      void this.attempt(slot);
    }, delayMs);
    // Deliberately ref'd: a pending retry must keep the loop alive until it
    // fires (the queue is stopped explicitly on app quit).
  }

  private async attempt(slot: QueueSlot): Promise<void> {
    if (slot.inFlight) return;
    slot.inFlight = true;
    slot.entry.attempts += 1;
    let result: UploadAttemptResult;
    try {
      result = await this.opts.upload(slot.entry.filePath);
    } catch (err) {
      result = {
        status: "failed",
        message: err instanceof Error ? err.message : String(err),
      };
    }
    slot.inFlight = false;

    if (result.status === "uploaded" || result.status === "skipped") {
      this.slots.delete(uploadLockKey(slot.entry.filePath));
      this.emitChanged();
      this.opts.onUploaded?.(slot.entry.filePath, result);
      slot.resolve(result);
      return;
    }

    slot.entry.lastError = result.message;
    this.opts.onFailed?.(slot.entry.filePath, result);

    // HTTP 401 auth expiry: park immediately instead of spamming retries with
    // the same rejected token; signing in again triggers `retryNow()`.
    if (result.authError || result.httpStatus === 401) {
      slot.entry.attempts = this.retryDelaysMs.length + 1;
      slot.entry.nextAttemptAt = Number.POSITIVE_INFINITY;
      this.emitChanged();
      slot.resolve(result);
      return;
    }

    const retryIndex = slot.entry.attempts - 1;
    if (retryIndex < this.retryDelaysMs.length) {
      this.schedule(slot, this.retryDelaysMs[retryIndex]);
      this.emitChanged();
      return;
    }
    // Backoff exhausted: park until retryNow() (sign-in / resume). The entry
    // stays persisted so the replay is never silently lost.
    slot.entry.nextAttemptAt = Number.POSITIVE_INFINITY;
    this.emitChanged();
    slot.resolve(result);
  }

  private emitChanged(): void {
    const entries = this.list().map((e) => ({
      ...e,
      nextAttemptAt: Number.isFinite(e.nextAttemptAt) ? e.nextAttemptAt : Date.now(),
    }));
    try {
      this.opts.persist?.(entries);
    } catch {
      // Persistence is best-effort; the in-memory queue keeps working.
    }
    this.opts.onQueueChanged?.(entries);
  }
}

function safeIsDirectorySync(targetPath: string): boolean {
  try {
    return fs.statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Recursively walk `rootDir` looking for every `Replays/Multiplayer` directory
 * (and `Replays/Unsaved` + `Replays/Unsaved/Multiplayer` when `includeUnsaved` is enabled).
 * Protects against OneDrive junction/symlink loops via canonical visited set.
 */
function collectReplaySubfolders(
  rootDir: string,
  includeUnsaved: boolean,
  found: Set<string>,
  visited: Set<string>,
  depth = 0,
  maxDepth = 6,
): void {
  if (depth > maxDepth || !rootDir || !fs.existsSync(rootDir)) return;
  const dirKey = normalizeFolderKey(rootDir);
  if (visited.has(dirKey)) return;
  visited.add(dirKey);

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return;
  }

  const baseLower = path.basename(rootDir).toLowerCase();
  if (baseLower === "replays") {
    for (const entry of entries) {
      const childPath = path.join(rootDir, entry.name);
      const isDir =
        entry.isDirectory() || (entry.isSymbolicLink() && safeIsDirectorySync(childPath));
      if (!isDir) continue;
      const childLower = entry.name.toLowerCase();
      if (childLower === "multiplayer") {
        found.add(path.resolve(childPath));
      } else if (includeUnsaved && childLower === "unsaved") {
        found.add(path.resolve(childPath));
        const unsavedMp = path.join(childPath, "Multiplayer");
        if (fs.existsSync(unsavedMp) && safeIsDirectorySync(unsavedMp)) {
          found.add(path.resolve(unsavedMp));
        }
      }
    }
    return;
  }

  for (const entry of entries) {
    const childPath = path.join(rootDir, entry.name);
    const isDir =
      entry.isDirectory() || (entry.isSymbolicLink() && safeIsDirectorySync(childPath));
    if (!isDir) continue;
    collectReplaySubfolders(childPath, includeUnsaved, found, visited, depth + 1, maxDepth);
  }
}

function hasDirectReplayFileSync(dir: string): boolean {
  try {
    return fs.readdirSync(dir).some((name) => name.toLowerCase().endsWith(".sc2replay"));
  } catch {
    return false;
  }
}

/**
 * Auto-detect ALL StarCraft II `Accounts\**\Replays\Multiplayer` folders (and optionally
 * `Replays\Unsaved` for practice/AI games) across standard `Documents` & `OneDrive`.
 */
export function discoverSc2ReplayFolders(
  customFolders: string[] = [],
  options: DiscoverReplayFoldersOptions = {},
): string[] {
  const found = new Set<string>();
  const includeUnsaved = Boolean(options.includeUnsaved);
  const home = options.homeDir ?? os.homedir();

  // Custom folders: if the user selected an Accounts / StarCraft II / Replays root,
  // expand all matching replay folders inside it; otherwise watch the folder directly.
  for (const cf of customFolders) {
    if (!cf || !fs.existsSync(cf) || !safeIsDirectorySync(cf)) continue;
    const nestedFound = new Set<string>();
    collectReplaySubfolders(cf, includeUnsaved, nestedFound, new Set<string>());
    if (nestedFound.size > 0) {
      for (const item of nestedFound) found.add(item);
      if (hasDirectReplayFileSync(cf)) found.add(path.resolve(cf));
    } else {
      found.add(path.resolve(cf));
    }
  }

  let candidateRoots: string[];
  if (Array.isArray(options.accountRoots)) {
    candidateRoots = [...options.accountRoots];
  } else {
    candidateRoots = [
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
    if (process.env.OneDriveCommercial) {
      candidateRoots.push(
        path.join(process.env.OneDriveCommercial, "Documents", "StarCraft II", "Accounts"),
      );
    }
    if (options.extraAccountRoots) {
      candidateRoots.push(...options.extraAccountRoots);
    }
  }

  const visited = new Set<string>();
  for (const accountsRoot of candidateRoots) {
    if (!accountsRoot || !fs.existsSync(accountsRoot)) continue;
    collectReplaySubfolders(accountsRoot, includeUnsaved, found, visited);

    // Also check sibling `<StarCraft II>\Replays\Multiplayer` (legacy/top-level layout).
    if (path.basename(accountsRoot).toLowerCase() === "accounts") {
      const topReplays = path.join(path.dirname(accountsRoot), "Replays");
      if (fs.existsSync(topReplays) && safeIsDirectorySync(topReplays)) {
        collectReplaySubfolders(topReplays, includeUnsaved, found, visited);
      }
    }
  }

  // Junction (OneDrive\Documents) + case variants collapse to one folder.
  return dedupeWatchedFolders(Array.from(found));
}

export interface WatchedFolderStat {
  path: string;
  replayCount: number;
}

function countReplaysInFolderSync(
  dir: string,
  otherWatchedKeys: Set<string>,
  visited: Set<string>,
  depth = 0,
  maxDepth = 5,
): number {
  if (depth > maxDepth || !fs.existsSync(dir)) return 0;
  const key = normalizeFolderKey(dir);
  if (visited.has(key)) return 0;
  visited.add(key);

  let count = 0;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const isDir = entry.isDirectory() || (entry.isSymbolicLink() && safeIsDirectorySync(full));
      if (isDir) {
        // Avoid double-counting nested watched folders (e.g. Unsaved + Unsaved\Multiplayer).
        if (otherWatchedKeys.has(normalizeFolderKey(full))) continue;
        count += countReplaysInFolderSync(full, otherWatchedKeys, visited, depth + 1, maxDepth);
      } else if (entry.name.toLowerCase().endsWith(".sc2replay")) {
        count += 1;
      }
    }
  } catch {
    return count;
  }
  return count;
}

/** Count `.SC2Replay` files inside each watched folder (recursively) for Desktop Settings diagnostics. */
export function getWatchedFolderStats(folders: string[]): WatchedFolderStat[] {
  const deduped = dedupeWatchedFolders(folders);
  const allKeys = new Set(deduped.map((f) => normalizeFolderKey(f)));
  return deduped.map((folder) => {
    const selfKey = normalizeFolderKey(folder);
    const otherKeys = new Set(allKeys);
    otherKeys.delete(selfKey);
    const replayCount = countReplaysInFolderSync(folder, otherKeys, new Set<string>());
    return { path: folder, replayCount };
  });
}

export async function sha256File(
  filePath: string,
  opts: Pick<StableReadOptions, "maxRetries" | "retryDelayMs" | "sleep" | "readFile"> = {},
): Promise<{ hash: string; buffer: Buffer }> {
  const sleep = opts.sleep ?? defaultSleep;
  const readFileFn = opts.readFile ?? ((fp: string) => fsp.readFile(fp));
  const maxRetries = opts.maxRetries ?? 3;
  const retryDelayMs = opts.retryDelayMs ?? 500;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const buffer = await readFileFn(filePath);
      const hash = crypto.createHash("sha256").update(buffer).digest("hex");
      return { hash, buffer };
    } catch (err) {
      if (isTransientFileLockError(err) && attempt < maxRetries) {
        await sleep(retryDelayMs);
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Failed to read replay file: ${path.basename(filePath)}`);
}

async function collectReplayFilesRecursive(
  dir: string,
  byFileKey: Map<string, LocalReplayEntry>,
  visitedDirs: Set<string>,
  depth = 0,
  maxDepth = 5,
): Promise<void> {
  if (depth > maxDepth || !dir || !fs.existsSync(dir)) return;
  const dirKey = normalizeFolderKey(dir);
  if (visitedDirs.has(dirKey)) return;
  visitedDirs.add(dirKey);

  let entries: fs.Dirent[];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const dirent of entries) {
    const full = path.join(dir, dirent.name);
    let isDir = dirent.isDirectory();
    if (!isDir && dirent.isSymbolicLink()) {
      try {
        isDir = (await fsp.stat(full)).isDirectory();
      } catch {
        isDir = false;
      }
    }
    if (isDir) {
      await collectReplayFilesRecursive(full, byFileKey, visitedDirs, depth + 1, maxDepth);
      continue;
    }
    if (!dirent.name.toLowerCase().endsWith(".sc2replay")) continue;
    try {
      const st = await fsp.stat(full);
      if (!st.isFile() || st.size < 512) continue;
      const fileKey = uploadLockKey(full);
      const existing = byFileKey.get(fileKey);
      if (!existing || st.mtimeMs > existing.mtimeMs) {
        byFileKey.set(fileKey, {
          filePath: path.resolve(full),
          filename: dirent.name,
          sizeBytes: st.size,
          mtimeMs: st.mtimeMs,
        });
      }
    } catch {
      // Skip unreadable or vanished files without aborting the rest of the scan
    }
  }
}

/**
 * List `.SC2Replay` files recursively across ALL watched folders, deduplicating
 * junctions/nested folders, and sorting globally descending by `mtimeMs`
 * BEFORE applying `maxFiles`.
 */
export async function listLocalReplays(
  folders: string[],
  maxFiles = 40,
): Promise<LocalReplayEntry[]> {
  const byFileKey = new Map<string, LocalReplayEntry>();
  const visitedDirs = new Set<string>();
  for (const folder of dedupeWatchedFolders(folders)) {
    await collectReplayFilesRecursive(folder, byFileKey, visitedDirs);
  }
  const entries = Array.from(byFileKey.values());
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs || a.filename.localeCompare(b.filename));
  return entries.slice(0, maxFiles);
}

function extractHttpErrorMessage(rawBody: string): string {
  const trimmed = String(rawBody || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = JSON.parse(trimmed) as { message?: unknown; error?: unknown };
    if (typeof parsed.message === "string" && parsed.message.trim()) {
      return parsed.message.trim();
    }
    if (typeof parsed.error === "string" && parsed.error.trim()) {
      return parsed.error.trim();
    }
  } catch {
    // Plain text response body
  }
  return trimmed.slice(0, 140);
}

function buildAuthRejectionResult(
  status: number,
  locale: "vi" | "en",
  serverDetail: string,
): UploadAttemptResult {
  const isAuthExpired = status === 401;
  const suffix = serverDetail ? ` (${serverDetail})` : "";
  const message =
    locale === "vi"
      ? isAuthExpired
        ? `Phiên đăng nhập đã hết hạn hoặc không hợp lệ (HTTP 401)${suffix}. Vui lòng đăng xuất và đăng nhập lại rồi quét lại.`
        : `Không có quyền tải replay lên máy chủ (HTTP ${status})${suffix}.`
      : isAuthExpired
        ? `Session expired or invalid auth token (HTTP 401)${suffix}. Please sign in again and retry the scan.`
        : `Upload forbidden by server (HTTP ${status})${suffix}.`;
  return {
    status: "failed",
    reasonCode: isAuthExpired ? "failed: auth_401" : "failed: auth_403",
    code: isAuthExpired ? "AUTH_UNAUTHORIZED" : "AUTH_FORBIDDEN",
    httpStatus: status,
    authError: isAuthExpired,
    message,
  };
}

/** Replace loopback `localhost` with `127.0.0.1` in full URLs (preserving query strings). */
function normalizeLoopbackUrl(rawUrl: string): string {
  return String(rawUrl || "")
    .trim()
    .replace(/^(https?:\/\/)localhost(?=[:/]|$)/i, "$1127.0.0.1");
}

/** Upload one `.SC2Replay` to TZP.GG backend via SHA-256 deduplication + Presigned PUT + /process. */
export async function uploadSingleReplay(params: {
  filePath: string;
  authToken: string;
  serverUrl: string;
  locale: "vi" | "en";
  playerName?: string;
  forceReanalyze?: boolean;
  readOptions?: StableReadOptions;
  fetchImpl?: typeof fetch;
}): Promise<UploadAttemptResult> {
  if (!params.authToken?.trim()) {
    return buildAuthRejectionResult(401, params.locale, "Missing auth token");
  }
  if (!tryAcquireUploadLock(params.filePath)) {
    return {
      status: "skipped",
      reasonCode: "skipped: in_progress",
      code: "UPLOAD_IN_PROGRESS",
      message: "Upload already in progress",
    };
  }
  const fetchFn = params.fetchImpl ?? fetch;
  try {
    const { hash, buffer } = await readStableReplayFile(params.filePath, {
      stabilityDelayMs: 500,
      maxRetries: 3,
      retryDelayMs: 500,
      ...params.readOptions,
    });

    const base = normalizeServerUrl(params.serverUrl);
    const headers = {
      Authorization: `Bearer ${params.authToken}`,
      "Content-Type": "application/json",
    };

    const initResp = await fetchFn(`${base}/api/v1/replays/upload-init`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        replayHash: hash,
        fileSizeBytes: buffer.length,
        perspectiveSlot: 1,
        ...(params.playerName ? { playerName: params.playerName } : {}),
        locale: params.locale,
        source: "local_agent",
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!initResp.ok) {
      const errDetail = extractHttpErrorMessage(await initResp.text());
      console.warn(
        `[TZP.GG Upload] upload-init failed (HTTP ${initResp.status}) for ${path.basename(params.filePath)}: ${errDetail || "no detail"}`,
      );
      if (initResp.status === 401 || initResp.status === 403) {
        return buildAuthRejectionResult(initResp.status, params.locale, errDetail);
      }
      return {
        status: "failed",
        reasonCode: initResp.status === 503 ? "failed: parser_unavailable" : "failed: server_error",
        httpStatus: initResp.status,
        message: `upload-init HTTP ${initResp.status}${errDetail ? `: ${errDetail}` : ""}`,
      };
    }

    const initJson = (await initResp.json()) as {
      deduplicated: boolean;
      needsUpload: boolean;
      instantCacheHit?: boolean;
      needsProcess?: boolean;
      userMatchId: string;
      uploadUrl?: string | null;
    };

    // Only skip `/process` on a TRUE instant cache hit (HTTP 200 or explicit
    // `instantCacheHit: true`). When the server returns HTTP 201 with
    // `deduplicated: true, needsUpload: false`, the file is already stored but
    // analysis is missing/failed/stale — we MUST still call `/process`!
    const isTrueCacheHit =
      initJson.instantCacheHit === true ||
      (initJson.instantCacheHit === undefined &&
        initJson.needsProcess !== true &&
        initResp.status === 200 &&
        initJson.deduplicated &&
        !initJson.needsUpload);

    if (isTrueCacheHit && !params.forceReanalyze) {
      return {
        status: "skipped",
        reasonCode: "skipped: already_synced",
        httpStatus: initResp.status,
        message: "Already analyzed (SHA-256 cache hit)",
      };
    }

    if (initJson.needsUpload && initJson.uploadUrl) {
      const putUrl = normalizeLoopbackUrl(initJson.uploadUrl);
      const putResp = await fetchFn(putUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: new Uint8Array(buffer),
        signal: AbortSignal.timeout(30_000),
      });
      if (!putResp.ok) {
        const putDetail = extractHttpErrorMessage(await putResp.text());
        console.warn(
          `[TZP.GG Upload] Storage PUT failed (HTTP ${putResp.status}) for ${path.basename(params.filePath)}: ${putDetail || "no detail"}`,
        );
        return {
          status: "failed",
          reasonCode: "failed: server_error",
          httpStatus: putResp.status,
          message: `PUT upload HTTP ${putResp.status}${putDetail ? `: ${putDetail}` : ""}`,
        };
      }
    }

    const procResp = await fetchFn(`${base}/api/v1/replays/${initJson.userMatchId}/process`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        locale: params.locale,
        ...(params.playerName ? { playerName: params.playerName } : {}),
        ...(params.forceReanalyze ? { forceReanalyze: true } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!procResp.ok) {
      const procDetail = extractHttpErrorMessage(await procResp.text());
      console.warn(
        `[TZP.GG Upload] process failed (HTTP ${procResp.status}) for ${path.basename(params.filePath)}: ${procDetail || "no detail"}`,
      );
      if (procResp.status === 401 || procResp.status === 403) {
        return buildAuthRejectionResult(procResp.status, params.locale, procDetail);
      }
      if (procResp.status === 503) {
        return {
          status: "failed",
          reasonCode: "failed: parser_unavailable",
          code: "PARSER_UNAVAILABLE",
          httpStatus: 503,
          message:
            procDetail ||
            (params.locale === "vi"
              ? "Dịch vụ giải mã Replay (parser-service) đang tắt hoặc chưa sẵn sàng (HTTP 503)."
              : "Replay parser-service is offline or unavailable (HTTP 503)."),
        };
      }
      if (procResp.status === 422 && /not_1v1|too_short/i.test(procDetail)) {
        return {
          status: "skipped",
          reasonCode: "skipped: non_1v1",
          httpStatus: procResp.status,
          message: procDetail,
        };
      }
      return {
        status: "failed",
        reasonCode: "failed: server_error",
        httpStatus: procResp.status,
        message: `process HTTP ${procResp.status}${procDetail ? `: ${procDetail}` : ""}`,
      };
    }
    return {
      status: "uploaded",
      reasonCode: "synced",
      httpStatus: procResp.status,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isLocked = isTransientFileLockError(err) || /^E(BUSY|PERM|ACCES)\b/i.test(message);
    const isInvalidMpq = /MPQ|too small|still being written|changed during read/i.test(message);
    const reasonCode: UploadReasonCode = isLocked
      ? "failed: ebusy"
      : isInvalidMpq
        ? "failed: invalid_mpq"
        : "failed: network_error";
    console.warn(
      `[TZP.GG Upload] Error uploading ${path.basename(params.filePath)} [${reasonCode}]: ${message}`,
    );
    return {
      status: "failed",
      reasonCode,
      code: isLocked ? "FILE_LOCKED" : isInvalidMpq ? "INVALID_MPQ" : "NETWORK_ERROR",
      message,
    };
  } finally {
    releaseUploadLock(params.filePath);
  }
}

/** Batch scan the newest local `.SC2Replay` files across all folders and upload missing ones to TZP.GG. */
export async function scanAndUploadLocalReplays(params: {
  folders: string[];
  authToken: string;
  serverUrl: string;
  locale: "vi" | "en";
  maxFiles?: number;
  playerName?: string;
  forceRescan?: boolean;
  readOptions?: StableReadOptions;
  fetchImpl?: typeof fetch;
  pacingDelayMs?: number;
}): Promise<ScanUploadReport> {
  const dedupedFolders = dedupeWatchedFolders(params.folders);
  if (!params.authToken?.trim()) {
    const authRes = buildAuthRejectionResult(401, params.locale, "Missing auth token");
    return {
      scannedCount: 0,
      uploadedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      authError: true,
      errorSummary: authRes.message ?? null,
      watchedFolderCount: dedupedFolders.length,
      reasonCounts: { "failed: auth_401": 1 },
      details: [],
    };
  }

  const list = await listLocalReplays(dedupedFolders, params.maxFiles ?? 15);
  const reasonCounts: Record<string, number> = {};
  const bumpReason = (code?: string) => {
    if (!code) return;
    reasonCounts[code] = (reasonCounts[code] ?? 0) + 1;
  };
  const report: ScanUploadReport = {
    scannedCount: list.length,
    uploadedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    authError: false,
    errorSummary:
      dedupedFolders.length === 0
        ? params.locale === "vi"
          ? "Chưa tìm thấy thư mục StarCraft II Replay nào. Hãy bấm 'Chọn thêm thư mục Replay'."
          : "No StarCraft II Replay folder found. Click 'Add Replay Folder' to select one."
        : null,
    watchedFolderCount: dedupedFolders.length,
    reasonCounts,
    details: [],
  };

  const pacingDelayMs = params.pacingDelayMs ?? 600;

  for (const item of list) {
    if (isUploadInFlight(item.filePath)) {
      report.skippedCount += 1;
      bumpReason("skipped: in_progress");
      report.details.push({
        filename: item.filename,
        filePath: item.filePath,
        status: "skipped",
        reasonCode: "skipped: in_progress",
        message: "Upload already in progress",
      });
      console.log(`[TZP.GG Scanner] ${item.filename} -> skipped: in_progress`);
      continue;
    }
    const res = await uploadSingleReplay({
      filePath: item.filePath,
      authToken: params.authToken,
      serverUrl: params.serverUrl,
      locale: params.locale,
      playerName: params.playerName,
      readOptions: {
        settledAgeMs: 10_000,
        stabilityDelayMs: 500,
        maxRetries: 3,
        retryDelayMs: 500,
        ...params.readOptions,
      },
      fetchImpl: params.fetchImpl,
    });
    const reasonCode: UploadReasonCode =
      res.reasonCode ??
      (res.status === "uploaded"
        ? "synced"
        : res.status === "skipped"
          ? "skipped: already_synced"
          : "failed: server_error");
    bumpReason(reasonCode);

    if (res.status === "uploaded") report.uploadedCount += 1;
    else if (res.status === "skipped") report.skippedCount += 1;
    else report.failedCount += 1;

    report.details.push({
      filename: item.filename,
      filePath: item.filePath,
      status: res.status,
      reasonCode,
      message: res.message,
      code: res.code,
      httpStatus: res.httpStatus,
      authError: res.authError,
    });
    console.log(
      `[TZP.GG Scanner] ${item.filename} -> ${reasonCode}${res.message ? ` (${res.message})` : ""}`,
    );

    if (res.authError || res.httpStatus === 401) {
      report.authError = true;
      report.errorSummary = res.message ?? report.errorSummary;
      console.warn(
        `[TZP.GG Scanner] Stopping batch scan early after HTTP 401 auth failure: ${report.errorSummary}`,
      );
      break;
    }

    if (reasonCode === "failed: parser_unavailable" || res.httpStatus === 503) {
      report.errorSummary = res.message ?? report.errorSummary;
      console.warn(
        `[TZP.GG Scanner] Stopping batch scan early because parser/DB service is unavailable (503): ${report.errorSummary}`,
      );
      break;
    }

    if (res.status === "failed" && !report.errorSummary && res.message) {
      report.errorSummary = `${item.filename}: ${res.message}`;
    }

    if (res.status === "uploaded" && pacingDelayMs > 0) {
      // Gentle pacing so backend parser-service + Gemini queue stays smooth
      await defaultSleep(pacingDelayMs);
    }
  }

  if (report.failedCount > 0) {
    console.warn(
      `[TZP.GG Scanner] Scan finished with errors: found=${report.scannedCount}, synced=${report.uploadedCount}, skipped=${report.skippedCount}, failed=${report.failedCount}, reasons=${JSON.stringify(reasonCounts)}, summary=${report.errorSummary ?? "unknown"}`,
    );
  } else {
    console.log(
      `[TZP.GG Scanner] Scan complete: folders=${dedupedFolders.length}, found=${report.scannedCount}, synced=${report.uploadedCount}, skipped=${report.skippedCount}, reasons=${JSON.stringify(reasonCounts)}`,
    );
  }

  return report;
}

export type StableReplayHandler = (
  filePath: string,
) => Promise<UploadAttemptResult | void> | UploadAttemptResult | void;

export interface ReplayFolderWatcherOptions {
  /** Gap between the two stability stat() checks (default 1500ms, A1). */
  stabilityDelayMs?: number;
  /** Coalesce bursts of fs.watch events before verifying (default 300ms). */
  debounceMs?: number;
  /** Delay before re-attaching a watcher after an `error` event (default 5s). */
  watchRetryDelayMs?: number;
  /** Retries on transient EBUSY lock errors inside write-stability guard (default 3). */
  lockRetries?: number;
  /** Delay between EBUSY retries (default 500ms). */
  lockRetryDelayMs?: number;
}

export interface FailedReplayRecord {
  filePath: string;
  lastError: string;
  failedAt: number;
}

/**
 * Watches all SC2 replay folders. A file is only emitted after the A1
 * Write-Stability Guard passes (size+mtime stable over 1.5s, readable, MPQ
 * signature) and is only marked "seen" AFTER the handler reports a
 * successful upload — a failed/EBUSY upload is recorded in `failed` and
 * retried, never silently dropped or falsely marked seen.
 */
export class ReplayFolderWatcher {
  private watchers: fs.FSWatcher[] = [];
  private pendingTimers = new Map<string, NodeJS.Timeout>();
  private retryTimers = new Map<string, NodeJS.Timeout>();
  private unstableRetries = new Map<string, number>();
  private seen = new Map<string, { mtimeMs: number; size: number }>();
  private failed = new Map<string, FailedReplayRecord>();
  private runningFolders: string[] = [];
  private handler: StableReplayHandler | null = null;
  private readonly stabilityDelayMs: number;
  private readonly debounceMs: number;
  private readonly watchRetryDelayMs: number;
  private readonly lockRetries: number;
  private readonly lockRetryDelayMs: number;

  constructor(opts: ReplayFolderWatcherOptions = {}) {
    this.stabilityDelayMs = opts.stabilityDelayMs ?? 1500;
    this.debounceMs = opts.debounceMs ?? 300;
    this.watchRetryDelayMs = opts.watchRetryDelayMs ?? 5000;
    this.lockRetries = opts.lockRetries ?? 3;
    this.lockRetryDelayMs = opts.lockRetryDelayMs ?? 500;
  }

  getFailedFiles(): FailedReplayRecord[] {
    return Array.from(this.failed.values()).map((entry) => ({ ...entry }));
  }

  /** Clear local `seen` cache (all or one file) so Force Rescan re-verifies against the server. */
  clearSeen(filePath?: string): void {
    if (filePath) {
      this.seen.delete(uploadLockKey(filePath));
      return;
    }
    this.seen.clear();
  }

  start(folders: string[], onStableReplay: StableReplayHandler): void {
    this.stop();
    this.handler = onStableReplay;
    this.runningFolders = dedupeWatchedFolders(folders);
    for (const folder of this.runningFolders) {
      this.attachWatcher(folder);
    }
  }

  private scheduleCandidateCheck(full: string, delayMs: number): void {
    const key = uploadLockKey(full);
    const prevTimer = this.pendingTimers.get(key);
    if (prevTimer) clearTimeout(prevTimer);
    const timer = setTimeout(() => {
      this.pendingTimers.delete(key);
      void this.handleCandidateFile(full).then((accepted) => {
        if (accepted) {
          this.unstableRetries.delete(key);
          return;
        }
        // If SC2 finished writing after the final fs.watch event (no second
        // rename/change event emitted), follow up up to 3 times.
        if (!this.handler || this.seen.has(key) || !fs.existsSync(full)) {
          this.unstableRetries.delete(key);
          return;
        }
        const retryCount = (this.unstableRetries.get(key) ?? 0) + 1;
        if (retryCount <= 3) {
          this.unstableRetries.set(key, retryCount);
          this.scheduleCandidateCheck(full, Math.max(1000, this.stabilityDelayMs));
        } else {
          this.unstableRetries.delete(key);
        }
      });
    }, delayMs);
    timer.unref?.();
    this.pendingTimers.set(key, timer);
  }

  private attachWatcher(folder: string): void {
    if (!fs.existsSync(folder)) return;
    try {
      const watcher = fs.watch(folder, (_eventType, filename) => {
        if (!filename || !filename.toLowerCase().endsWith(".sc2replay")) return;
        const full = path.join(folder, filename);
        this.unstableRetries.delete(uploadLockKey(full));
        this.scheduleCandidateCheck(full, this.debounceMs);
      });
      // An unhandled watcher "error" (folder renamed/deleted, OneDrive
      // permission flip) crashes the main process — instead, drop this
      // watcher and re-attach after a short delay while we are running.
      watcher.on("error", (err) => {
        console.warn(
          `[TZP.GG Watcher] Watcher error for ${folder}, re-attaching in ${this.watchRetryDelayMs}ms:`,
          err instanceof Error ? err.message : err,
        );
        this.watchers = this.watchers.filter((w) => w !== watcher);
        try {
          watcher.close();
        } catch {
          // Already closed
        }
        if (this.handler && this.runningFolders.includes(folder)) {
          const existing = this.retryTimers.get(folder);
          if (existing) clearTimeout(existing);
          const timer = setTimeout(() => {
            this.retryTimers.delete(folder);
            this.attachWatcher(folder);
          }, this.watchRetryDelayMs);
          timer.unref?.();
          this.retryTimers.set(folder, timer);
        }
      });
      this.watchers.push(watcher);
    } catch (err) {
      console.warn(
        `[TZP.GG Watcher] Could not watch ${folder}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  /**
   * Verify one candidate file and emit it to the handler. Public for tests
   * (deterministic, no fs.watch timing involved). Returns true when the
   * file was emitted and accepted (uploaded/skipped).
   */
  async handleCandidateFile(filePath: string): Promise<boolean> {
    if (!this.handler) return false;
    const key = uploadLockKey(filePath);
    try {
      const st = await fsp.stat(filePath);
      if (!st.isFile() || st.size < 512) return false;
      const seenEntry = this.seen.get(key);
      if (seenEntry && seenEntry.mtimeMs === st.mtimeMs && seenEntry.size === st.size) {
        return false;
      }
    } catch (err) {
      if (isTransientFileLockError(err)) {
        this.failed.set(key, {
          filePath,
          lastError: err instanceof Error ? err.message : String(err),
          failedAt: Date.now(),
        });
      }
      return false;
    }

    const stable = await verifyReplayFileStable(filePath, {
      stabilityDelayMs: this.stabilityDelayMs,
      maxRetries: this.lockRetries,
      retryDelayMs: this.lockRetryDelayMs,
    });
    if (!stable) {
      this.failed.set(key, {
        filePath,
        lastError: "File unstable, locked, or invalid MPQ signature",
        failedAt: Date.now(),
      });
      return false;
    }

    let result: UploadAttemptResult | void;
    try {
      result = await this.handler(filePath);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[TZP.GG Watcher] Stable-replay handler failed for ${filePath}:`, msg);
      this.failed.set(key, { filePath, lastError: msg, failedAt: Date.now() });
      return false;
    }
    // Only a reported success (uploaded or cache-hit skipped) marks the
    // file seen; failures stay recorded in `failed` and eligible for retry.
    if (result && result.status === "failed") {
      this.failed.set(key, {
        filePath,
        lastError: result.message || "Upload failed",
        failedAt: Date.now(),
      });
      return false;
    }
    this.failed.delete(key);
    try {
      const st2 = await fsp.stat(filePath);
      this.seen.set(key, { mtimeMs: st2.mtimeMs, size: st2.size });
    } catch {
      // File vanished right after upload; next event will re-evaluate.
    }
    return true;
  }

  // Backwards-compatible alias for the previous private name.
  private async verifyAndEmit(
    filePath: string,
    onStableReplay: StableReplayHandler,
  ): Promise<void> {
    const previous = this.handler;
    this.handler = onStableReplay;
    try {
      await this.handleCandidateFile(filePath);
    } finally {
      this.handler = previous;
    }
  }

  stop(): void {
    for (const t of this.pendingTimers.values()) clearTimeout(t);
    this.pendingTimers.clear();
    for (const t of this.retryTimers.values()) clearTimeout(t);
    this.retryTimers.clear();
    this.unstableRetries.clear();
    for (const w of this.watchers) {
      try {
        w.close();
      } catch {
        // Ignore close errors
      }
    }
    this.watchers = [];
    this.runningFolders = [];
    this.handler = null;
  }
}
