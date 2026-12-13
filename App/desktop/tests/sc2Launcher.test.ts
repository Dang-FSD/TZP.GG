/**
 * node:test suite for the replay launcher identity rules (DSK-C01/W04):
 * cache filenames embed the full replay hash, and local candidates are
 * filtered by exact byte size BEFORE any hashing (OneDrive cloud safety).
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildCachedReplayFilename, filterCandidatesBySize } from "../src/sc2Launcher";
import type { LocalReplayEntry } from "../src/replayWatcher";

const HASH = "a".repeat(64);

describe("sc2Launcher cache naming + candidate filtering", () => {
  test("cache filename embeds the FULL replay hash", () => {
    const name = buildCachedReplayFilename({ replayHash: HASH, mapName: "Fear and Faith LE" });
    assert.ok(name.startsWith(`${HASH}_`), name);
    assert.ok(name.toLowerCase().endsWith(".sc2replay"));
    assert.ok(name.includes("Fear_and_Faith_LE"));
  });

  test("two matches on the same map never collide in cache", () => {
    const a = buildCachedReplayFilename({ replayHash: HASH, mapName: "Alcyone LE" });
    const b = buildCachedReplayFilename({ replayHash: "b".repeat(64), mapName: "Alcyone LE" });
    assert.notEqual(a, b);
  });

  test("explicit filename still gets the hash prefix and extension", () => {
    const name = buildCachedReplayFilename({ replayHash: HASH, filename: "My Match.SC2Replay" });
    assert.ok(name.startsWith(`${HASH}_My_Match.SC2Replay`), name);
  });

  test("candidates filter by exact size before hashing", () => {
    const entries: LocalReplayEntry[] = [
      { filePath: "a.SC2Replay", filename: "a.SC2Replay", sizeBytes: 1000, mtimeMs: 1 },
      { filePath: "b.SC2Replay", filename: "b.SC2Replay", sizeBytes: 2048, mtimeMs: 2 },
      { filePath: "c.SC2Replay", filename: "c.SC2Replay", sizeBytes: 1000, mtimeMs: 3 },
    ];
    assert.deepEqual(
      filterCandidatesBySize(entries, 1000).map((e) => e.filename),
      ["a.SC2Replay", "c.SC2Replay"],
    );
    // No size known -> no filtering (legacy behaviour).
    assert.equal(filterCandidatesBySize(entries, null).length, 3);
    assert.equal(filterCandidatesBySize(entries, undefined).length, 3);
    assert.equal(filterCandidatesBySize(entries, 9999).length, 0);
  });
});
