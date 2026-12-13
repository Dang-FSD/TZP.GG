/**
 * node:test suite for the A1 Write-Stability Guard + persistent retry queue
 * (DSK-W01/W02/W03/W05): unstable files and wrong MPQ signatures are never
 * emitted, "seen" is only recorded after a successful upload, EBUSY-style
 * failures retry at 2s→5s→15s (shortened here) and then park until retryNow,
 * and junction/case folder variants dedupe to a single watcher.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, test } from "node:test";
import {
  dedupeWatchedFolders,
  discoverSc2ReplayFolders,
  getWatchedFolderStats,
  hasMpqSignature,
  isUploadInFlight,
  listLocalReplays,
  normalizeServerUrl,
  readStableReplayFile,
  releaseUploadLock,
  ReplayFolderWatcher,
  ReplayUploadQueue,
  scanAndUploadLocalReplays,
  tryAcquireUploadLock,
  uploadLockKey,
  uploadSingleReplay,
  verifyReplayFileStable,
} from "../src/replayWatcher";

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tzp-watcher-"));
  tmpDirs.push(dir);
  return dir;
}

function writeFakeReplay(dir: string, name: string, signature: Buffer, extra = 1024): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.concat([signature, Buffer.alloc(extra, 7)]));
  return file;
}

const MPQ_OK = Buffer.from([0x4d, 0x50, 0x51, 0x1b]);
const MPQ_CLASSIC = Buffer.from([0x4d, 0x50, 0x51, 0x1a]);
const NOT_MPQ = Buffer.from([0x4e, 0x4f, 0x50, 0x21]); // "NOP!"

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("A1 write-stability guard", () => {
  test("MPQ signature check accepts MPQ\\x1B (and classic \\x1A), rejects junk", () => {
    assert.equal(hasMpqSignature(MPQ_OK), true);
    assert.equal(hasMpqSignature(MPQ_CLASSIC), true);
    assert.equal(hasMpqSignature(NOT_MPQ), false);
    assert.equal(hasMpqSignature(Buffer.from([0x4d, 0x50])), false);
  });

  test("stable MPQ file passes verification", async () => {
    const dir = makeTmpDir();
    const file = writeFakeReplay(dir, "good.SC2Replay", MPQ_OK);
    assert.equal(await verifyReplayFileStable(file, { stabilityDelayMs: 30 }), true);
  });

  test("wrong signature never passes", async () => {
    const dir = makeTmpDir();
    const file = writeFakeReplay(dir, "bad.SC2Replay", NOT_MPQ);
    assert.equal(await verifyReplayFileStable(file, { stabilityDelayMs: 20 }), false);
  });

  test("file still being written (size changes during the gap) is rejected", async () => {
    const dir = makeTmpDir();
    const file = writeFakeReplay(dir, "growing.SC2Replay", MPQ_OK);
    const verification = verifyReplayFileStable(file, { stabilityDelayMs: 150 });
    await new Promise((r) => setTimeout(r, 30));
    fs.appendFileSync(file, Buffer.alloc(64, 9));
    assert.equal(await verification, false);
  });

  test("watcher emits stable files once and only marks seen after success", async () => {
    const dir = makeTmpDir();
    const file = writeFakeReplay(dir, "match.SC2Replay", MPQ_OK);
    const watcher = new ReplayFolderWatcher({ stabilityDelayMs: 20 });
    const emitted: string[] = [];
    watcher.start([dir], (fp) => {
      emitted.push(fp);
      return { status: "uploaded" };
    });
    try {
      assert.equal(await watcher.handleCandidateFile(file), true);
      assert.deepEqual(emitted, [file]);
      // Same unchanged file again: already seen -> not emitted twice.
      assert.equal(await watcher.handleCandidateFile(file), false);
      assert.equal(emitted.length, 1);
    } finally {
      watcher.stop();
    }
  });

  test("watcher does not emit wrong-signature files and does not mark them seen", async () => {
    const dir = makeTmpDir();
    const file = writeFakeReplay(dir, "fake.SC2Replay", NOT_MPQ);
    const watcher = new ReplayFolderWatcher({ stabilityDelayMs: 20 });
    let calls = 0;
    watcher.start([dir], () => {
      calls += 1;
      return { status: "uploaded" };
    });
    try {
      assert.equal(await watcher.handleCandidateFile(file), false);
      assert.equal(calls, 0);
      // Fix the signature in place (mtime changes) -> now it may emit.
      const buf = fs.readFileSync(file);
      MPQ_OK.copy(buf, 0);
      fs.writeFileSync(file, buf);
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(await watcher.handleCandidateFile(file), true);
      assert.equal(calls, 1);
    } finally {
      watcher.stop();
    }
  });
});

describe("persistent retry queue", () => {
  test("EBUSY failures retry with backoff and eventually succeed", async () => {
    let attempts = 0;
    const uploaded: string[] = [];
    const queue = new ReplayUploadQueue({
      retryDelaysMs: [10, 20, 40],
      upload: async () => {
        attempts += 1;
        if (attempts < 3) {
          return { status: "failed", message: "EBUSY: resource busy or locked" };
        }
        return { status: "uploaded" };
      },
      onUploaded: (fp) => uploaded.push(fp),
    });
    const result = await queue.enqueue("C:\\Replays\\match.SC2Replay");
    assert.equal(result.status, "uploaded");
    assert.equal(attempts, 3);
    assert.deepEqual(uploaded, ["C:\\Replays\\match.SC2Replay"]);
    assert.equal(queue.size, 0);
    queue.stop();
  });

  test("exhausted retries park the entry until retryNow() (sign-in again)", async () => {
    let attempts = 0;
    let shouldFail = true;
    const persisted: Array<{ filePath: string }> = [];
    const queue = new ReplayUploadQueue({
      retryDelaysMs: [10],
      upload: async () => {
        attempts += 1;
        return shouldFail
          ? { status: "failed", message: "network down" }
          : { status: "uploaded" };
      },
      persist: (entries) => {
        persisted.length = 0;
        persisted.push(...entries);
      },
    });
    const file = "C:\\Replays\\parked.SC2Replay";
    const first = await queue.enqueue(file);
    assert.equal(first.status, "failed");
    assert.equal(attempts, 2); // initial + one delayed retry
    assert.equal(queue.size, 1); // parked, not lost
    assert.equal(persisted[0]?.filePath, file);

    shouldFail = false;
    queue.retryNow();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(queue.size, 0);
    assert.ok(attempts >= 3);
    queue.stop();
  });

  test("persisted entries restore into a fresh queue instance", async () => {
    const file = "C:\\Replays\\restored.SC2Replay";
    const first = new ReplayUploadQueue({
      retryDelaysMs: [10],
      upload: async () => ({ status: "failed" as const, message: "offline" }),
    });
    await first.enqueue(file);
    const saved = first.list();
    first.stop();

    let restoredAttempts = 0;
    const second = new ReplayUploadQueue({
      retryDelaysMs: [10],
      loadPersisted: () => saved,
      upload: async () => {
        restoredAttempts += 1;
        return { status: "uploaded" as const };
      },
    });
    second.restorePersisted();
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(restoredAttempts >= 1);
    assert.equal(second.size, 0);
    second.stop();
  });
});

describe("shared upload lock + folder dedupe", () => {
  test("the in-flight lock is shared by normalized path", () => {
    const file = "C:\\Replays\\locked.SC2Replay";
    assert.equal(tryAcquireUploadLock(file), true);
    try {
      assert.equal(isUploadInFlight(file), true);
      assert.equal(tryAcquireUploadLock(file), false);
      assert.equal(uploadLockKey(file), uploadLockKey(file.toLowerCase()));
    } finally {
      releaseUploadLock(file);
    }
    assert.equal(isUploadInFlight(file), false);
    assert.equal(tryAcquireUploadLock(file), true);
    releaseUploadLock(file);
  });

  test("junction/case/trailing-slash folder variants dedupe to one watcher", () => {
    const dir = makeTmpDir();
    const variants = [dir, `${dir}\\`, dir.toUpperCase(), path.join(dir, ".")];
    const deduped = dedupeWatchedFolders(variants);
    assert.equal(deduped.length, 1);
  });

  test("server URL normalization maps localhost and strips /api/v1", () => {
    assert.equal(normalizeServerUrl("http://localhost:4000/"), "http://127.0.0.1:4000");
    assert.equal(normalizeServerUrl("http://127.0.0.1:4000/api/v1/"), "http://127.0.0.1:4000");
  });
});

function setFileMtime(filePath: string, mtimeMs: number): void {
  const dt = new Date(mtimeMs);
  fs.utimesSync(filePath, dt, dt);
}

describe("multi-account & multi-region recursive discovery + global mtime sort", () => {
  test("discovers ALL Accounts\\**\\Replays\\Multiplayer across Documents and OneDrive, plus Unsaved when enabled", () => {
    const root = makeTmpDir();
    const docsAccounts = path.join(root, "Documents", "StarCraft II", "Accounts");
    const oneDriveAccounts = path.join(root, "OneDrive", "Documents", "StarCraft II", "Accounts");

    const acc1UsMp = path.join(docsAccounts, "111111", "1-S2-1-10001", "Replays", "Multiplayer");
    const acc1EuMp = path.join(docsAccounts, "111111", "2-S2-1-20002", "Replays", "Multiplayer");
    const acc1UnsavedMp = path.join(
      docsAccounts,
      "111111",
      "1-S2-1-10001",
      "Replays",
      "Unsaved",
      "Multiplayer",
    );
    const acc2KrMp = path.join(oneDriveAccounts, "222222", "3-S2-1-30003", "Replays", "Multiplayer");

    for (const dir of [acc1UsMp, acc1EuMp, acc1UnsavedMp, acc2KrMp]) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const defaultFolders = discoverSc2ReplayFolders([], {
      accountRoots: [docsAccounts, oneDriveAccounts],
      includeUnsaved: false,
    });
    assert.equal(defaultFolders.length, 3);
    assert.ok(defaultFolders.includes(path.resolve(acc1UsMp)));
    assert.ok(defaultFolders.includes(path.resolve(acc1EuMp)));
    assert.ok(defaultFolders.includes(path.resolve(acc2KrMp)));
    assert.ok(!defaultFolders.includes(path.resolve(acc1UnsavedMp)));

    const withUnsaved = discoverSc2ReplayFolders([], {
      accountRoots: [docsAccounts, oneDriveAccounts],
      includeUnsaved: true,
    });
    assert.ok(withUnsaved.includes(path.resolve(acc1UnsavedMp)));
    assert.ok(
      withUnsaved.includes(path.resolve(path.dirname(acc1UnsavedMp))),
      "Replays\\Unsaved itself should also be included",
    );
  });

  test("gathers all folders recursively and sorts newest match from 2nd Region/Account to the top BEFORE slicing maxFiles", async () => {
    const root = makeTmpDir();
    const docsAccounts = path.join(root, "Documents", "StarCraft II", "Accounts");
    const oneDriveAccounts = path.join(root, "OneDrive", "Documents", "StarCraft II", "Accounts");

    const region1Us = path.join(docsAccounts, "111111", "1-S2-1-10001", "Replays", "Multiplayer");
    const region2Eu = path.join(docsAccounts, "111111", "2-S2-1-20002", "Replays", "Multiplayer");
    const region2Nested = path.join(region2Eu, "LadderSeason");
    const account2Kr = path.join(
      oneDriveAccounts,
      "222222",
      "3-S2-1-30003",
      "Replays",
      "Multiplayer",
    );

    for (const dir of [region1Us, region2Nested, account2Kr]) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const baseTime = Date.now() - 600_000;
    // 5 older matches in the FIRST region folder
    for (let i = 1; i <= 5; i += 1) {
      const f = writeFakeReplay(region1Us, `old_us_${i}.SC2Replay`, MPQ_OK);
      setFileMtime(f, baseTime + i * 1000);
    }

    // Newest matches live in the SECOND region folder (incl. nested subfolder) and OneDrive 2nd account
    const newestEu = writeFakeReplay(region2Eu, "newest_eu.SC2Replay", MPQ_OK);
    setFileMtime(newestEu, baseTime + 100_000);

    const nestedEu = writeFakeReplay(region2Nested, "nested_eu.SC2Replay", MPQ_OK);
    setFileMtime(nestedEu, baseTime + 95_000);

    const recentKr = writeFakeReplay(account2Kr, "recent_kr.SC2Replay", MPQ_OK);
    setFileMtime(recentKr, baseTime + 90_000);

    const folders = discoverSc2ReplayFolders([], {
      accountRoots: [docsAccounts, oneDriveAccounts],
    });
    // Limit to 3 files (smaller than the 5 older files in folder #1)
    const top3 = await listLocalReplays(folders, 3);
    assert.deepEqual(
      top3.map((e) => e.filename),
      ["newest_eu.SC2Replay", "nested_eu.SC2Replay", "recent_kr.SC2Replay"],
    );

    // Folder stats also count nested replays without double-counting
    const stats = getWatchedFolderStats(folders);
    const totalCount = stats.reduce((sum, s) => sum + s.replayCount, 0);
    assert.equal(totalCount, 8);
  });
});

describe("MPQ EBUSY retry + HTTP 401 auth error surfacing", () => {
  test("readStableReplayFile retries on EBUSY and succeeds once lock clears", async () => {
    const dir = makeTmpDir();
    const file = writeFakeReplay(dir, "locked_then_ready.SC2Replay", MPQ_OK);

    let readCalls = 0;
    const sleepCalls: number[] = [];
    const res = await readStableReplayFile(file, {
      stabilityDelayMs: 5,
      maxRetries: 3,
      retryDelayMs: 500,
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
      readFile: async (fp) => {
        readCalls += 1;
        if (readCalls === 1) {
          const err = new Error("EBUSY: resource busy or locked") as NodeJS.ErrnoException;
          err.code = "EBUSY";
          throw err;
        }
        return fs.promises.readFile(fp);
      },
    });

    assert.equal(readCalls, 2);
    assert.equal(res.attempts, 2);
    assert.equal(res.hash.length, 64);
    assert.ok(hasMpqSignature(res.buffer));
    assert.ok(sleepCalls.includes(500), "EBUSY retry should wait retryDelayMs (500ms)");
  });

  test("verifyReplayFileStable retries transient EBUSY on open and succeeds", async () => {
    const dir = makeTmpDir();
    const file = writeFakeReplay(dir, "ebusy_open.SC2Replay", MPQ_OK);

    let openCalls = 0;
    const ok = await verifyReplayFileStable(file, {
      stabilityDelayMs: 0,
      maxRetries: 3,
      retryDelayMs: 10,
      sleep: async () => undefined,
      open: (async (fp: fs.PathLike, flags?: string | number) => {
        openCalls += 1;
        if (openCalls === 1) {
          const err = new Error("EBUSY: file locked by SC2") as NodeJS.ErrnoException;
          err.code = "EBUSY";
          throw err;
        }
        return fs.promises.open(fp, flags);
      }) as typeof fs.promises.open,
    });

    assert.equal(ok, true);
    assert.equal(openCalls, 2);
  });

  test("HTTP 401 surfaces authError clearly, stops redundant scan requests, and never marks file seen", async () => {
    const dir = makeTmpDir();
    const file1 = writeFakeReplay(dir, "latest_1.SC2Replay", MPQ_OK);
    const file2 = writeFakeReplay(dir, "latest_2.SC2Replay", MPQ_OK);
    setFileMtime(file1, Date.now() - 20_000);
    setFileMtime(file2, Date.now() - 30_000);

    let fetchCalls = 0;
    const fake401Fetch = (async () => {
      fetchCalls += 1;
      return new Response(
        JSON.stringify({ error: "SESSION_EXPIRED", message: "Session expired or invalid token." }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const report = await scanAndUploadLocalReplays({
      folders: [dir],
      authToken: "expired-jwt",
      serverUrl: "http://127.0.0.1:4000",
      locale: "vi",
      maxFiles: 10,
      pacingDelayMs: 0,
      readOptions: { stabilityDelayMs: 0, retryDelayMs: 0, sleep: async () => undefined },
      fetchImpl: fake401Fetch,
    });

    assert.equal(report.authError, true);
    assert.equal(report.failedCount, 1);
    assert.equal(fetchCalls, 1, "Should stop immediately after HTTP 401 instead of spamming remaining files");
    assert.ok(report.errorSummary?.includes("401"));

    // Watcher must NOT mark a file as seen when upload returns 401; retry after sign-in succeeds
    let authFixed = false;
    const watcher = new ReplayFolderWatcher({ stabilityDelayMs: 10, lockRetryDelayMs: 5 });
    watcher.start([dir], async (fp) => {
      if (!authFixed) {
        return uploadSingleReplay({
          filePath: fp,
          authToken: "expired-jwt",
          serverUrl: "http://127.0.0.1:4000",
          locale: "en",
          readOptions: { stabilityDelayMs: 0, retryDelayMs: 0, sleep: async () => undefined },
          fetchImpl: fake401Fetch,
        });
      }
      return { status: "uploaded" };
    });
    try {
      assert.equal(await watcher.handleCandidateFile(file1), false);
      assert.equal(watcher.getFailedFiles().length, 1);
      authFixed = true;
      assert.equal(await watcher.handleCandidateFile(file1), true);
      assert.equal(watcher.getFailedFiles().length, 0);
    } finally {
      watcher.stop();
    }
  });

  test("HTTP 201 deduplicated (needsProcess=true) still calls /process, HTTP 200 instantCacheHit skips, and localhost PUT normalizes to 127.0.0.1", async () => {
    const dir = makeTmpDir();
    const mpDir = path.join(dir, "Accounts", "770851221", "1-S2-1-12246614", "Replays", "Multiplayer");
    fs.mkdirSync(mpDir, { recursive: true });
    const file = writeFakeReplay(mpDir, "Lockdown LE (21).SC2Replay", MPQ_OK);
    setFileMtime(file, Date.now() - 20_000);

    // 1. Stale custom folder self-heals and falls back to multi-region auto-discovery
    const discovered = discoverSc2ReplayFolders(["Z:\\NonExistent\\StaleReplayFolder"], {
      accountRoots: [path.join(dir, "Accounts")],
    });
    assert.deepEqual(discovered, [path.resolve(mpDir)]);

    // 2. HTTP 201 with deduplicated=true, needsUpload=false, instantCacheHit=false MUST still call /process
    const calledUrls: string[] = [];
    const fetch201NeedsProcess = (async (url: string | URL) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.endsWith("/upload-init")) {
        return new Response(
          JSON.stringify({
            deduplicated: true,
            needsUpload: false,
            instantCacheHit: false,
            needsProcess: true,
            userMatchId: "um-needs-process",
            uploadUrl: null,
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ status: "QUEUED" }), {
        status: 202,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const r1 = await uploadSingleReplay({
      filePath: file,
      authToken: "valid-token",
      serverUrl: "http://localhost:4000",
      locale: "vi",
      readOptions: { stabilityDelayMs: 0, retryDelayMs: 0, sleep: async () => undefined },
      fetchImpl: fetch201NeedsProcess,
    });
    assert.equal(r1.status, "uploaded");
    assert.equal(r1.reasonCode, "synced");
    assert.ok(calledUrls.some((u) => u.endsWith("/api/v1/replays/um-needs-process/process")));

    // 3. HTTP 200 instantCacheHit skips cleanly with `skipped: already_synced`
    const fetch200CacheHit = (async () =>
      new Response(
        JSON.stringify({
          deduplicated: true,
          needsUpload: false,
          instantCacheHit: true,
          needsProcess: false,
          userMatchId: "um-cached",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;

    const r2 = await uploadSingleReplay({
      filePath: file,
      authToken: "valid-token",
      serverUrl: "http://127.0.0.1:4000",
      locale: "vi",
      readOptions: { stabilityDelayMs: 0, retryDelayMs: 0, sleep: async () => undefined },
      fetchImpl: fetch200CacheHit,
    });
    assert.equal(r2.status, "skipped");
    assert.equal(r2.reasonCode, "skipped: already_synced");

    // 4. Presigned PUT URL with `localhost` is normalized to `127.0.0.1` preserving query params
    let putTarget = "";
    const fetchWithLocalPut = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith("/upload-init")) {
        return new Response(
          JSON.stringify({
            deduplicated: false,
            needsUpload: true,
            instantCacheHit: false,
            needsProcess: true,
            userMatchId: "um-put",
            uploadUrl: "http://localhost:4000/api/v1/storage/local/upload?key=abc&sig=xyz",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      if (init?.method === "PUT") {
        putTarget = u;
        return new Response(JSON.stringify({ uploaded: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ status: "QUEUED" }), { status: 202 });
    }) as typeof fetch;

    const r3 = await uploadSingleReplay({
      filePath: file,
      authToken: "valid-token",
      serverUrl: "http://localhost:4000",
      locale: "en",
      readOptions: { stabilityDelayMs: 0, retryDelayMs: 0, sleep: async () => undefined },
      fetchImpl: fetchWithLocalPut,
    });
    assert.equal(r3.status, "uploaded");
    assert.equal(putTarget, "http://127.0.0.1:4000/api/v1/storage/local/upload?key=abc&sig=xyz");
  });

  test("HTTP 503 PARSER_UNAVAILABLE fails with explicit reasonCode, aborts batch cleanly, and retries after recovery", async () => {
    const dir = makeTmpDir();
    const f1 = writeFakeReplay(dir, "match_a.SC2Replay", MPQ_OK);
    const f2 = writeFakeReplay(dir, "match_b.SC2Replay", MPQ_OK);
    setFileMtime(f1, Date.now() - 20_000);
    setFileMtime(f2, Date.now() - 30_000);

    let parserUp = false;
    let processCalls = 0;
    const mockFetch = (async (url: string | URL) => {
      const u = String(url);
      if (u.endsWith("/upload-init")) {
        return new Response(
          JSON.stringify({
            deduplicated: false,
            needsUpload: false,
            instantCacheHit: false,
            needsProcess: true,
            userMatchId: "um-503",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      processCalls += 1;
      if (!parserUp) {
        return new Response(
          JSON.stringify({
            error: "PARSER_UNAVAILABLE",
            message: "Python parser-service at http://127.0.0.1:8001 is offline.",
          }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ status: "QUEUED" }), { status: 202 });
    }) as typeof fetch;

    const failedReport = await scanAndUploadLocalReplays({
      folders: [dir],
      authToken: "valid-token",
      serverUrl: "http://127.0.0.1:4000",
      locale: "vi",
      maxFiles: 10,
      pacingDelayMs: 0,
      readOptions: { stabilityDelayMs: 0, retryDelayMs: 0, sleep: async () => undefined },
      fetchImpl: mockFetch,
    });

    assert.equal(failedReport.failedCount, 1);
    assert.equal(failedReport.uploadedCount, 0);
    assert.equal(processCalls, 1, "Should stop immediately on 503 PARSER_UNAVAILABLE");
    assert.equal(failedReport.reasonCounts?.["failed: parser_unavailable"], 1);
    assert.equal(failedReport.details[0]?.reasonCode, "failed: parser_unavailable");

    // Once parser-service comes back up, rescan succeeds on both files
    parserUp = true;
    const okReport = await scanAndUploadLocalReplays({
      folders: [dir],
      authToken: "valid-token",
      serverUrl: "http://127.0.0.1:4000",
      locale: "vi",
      maxFiles: 10,
      pacingDelayMs: 0,
      readOptions: { stabilityDelayMs: 0, retryDelayMs: 0, sleep: async () => undefined },
      fetchImpl: mockFetch,
    });
    assert.equal(okReport.uploadedCount, 2);
    assert.equal(okReport.failedCount, 0);
    assert.equal(okReport.reasonCounts?.synced, 2);
  });
});
