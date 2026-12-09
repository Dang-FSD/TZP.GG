import assert from "node:assert/strict";
import test from "node:test";
import { generateScopedAgentToken, hashAgentToken } from "../src/modules/auth/authMiddleware.js";
import { generatePairingCode } from "../src/modules/auth/authRoutes.js";
import { getDemoMatchDetail } from "../src/modules/demo/demoMatchData.js";
import { scoreToRankSummary } from "../src/modules/profile/profileStatsService.js";
import {
  canDownloadSharedReplay,
  canViewSharedMatch,
  evaluateUploadDeduplication,
} from "../src/modules/replays/accessPolicy.js";
import { postValidateAiReport } from "../src/modules/replays/parserClient.js";
import { assessSmurfSignals } from "../src/modules/scouting/scoutingService.js";
import { storageAdapter } from "../src/storage/storageAdapter.js";

test("1. SHA-256 Deduplication & Cross-Player POV/Locale Reuse", () => {
  // Brand new replay -> must upload binary & run analysis
  const fresh = evaluateUploadDeduplication({
    matchExists: false,
    hasCompletedAnalysisForSlotAndLocale: false,
  });
  assert.deepEqual(fresh, {
    needsUpload: true,
    deduplicated: false,
    instantCacheHit: false,
  });

  // Same replay already PARSED + COMPLETED for same (slot, locale) -> Instant Cache Hit (0 AI tokens)
  const hit = evaluateUploadDeduplication({
    matchExists: true,
    parseStatus: "PARSED",
    hasCompletedAnalysisForSlotAndLocale: true,
  });
  assert.deepEqual(hit, {
    needsUpload: false,
    deduplicated: true,
    instantCacheHit: true,
  });

  // Opponent uploads same replay (different POV slot) or user requests English -> skip R2 upload, generate only missing analysis
  const crossPlayer = evaluateUploadDeduplication({
    matchExists: true,
    parseStatus: "PARSED",
    hasCompletedAnalysisForSlotAndLocale: false,
  });
  assert.deepEqual(crossPlayer, {
    needsUpload: false,
    deduplicated: true,
    instantCacheHit: false,
  });
});

test("2. AI Post-Validation clamps hallucinated timestamps > durationSec & sorts notes", () => {
  const demo = getDemoMatchDetail("vi");
  const baseReport = demo.analysis!.aiReport!;

  const hallucinated = {
    ...baseReport,
    root_cause_chain: [
      { ...baseReport.root_cause_chain[0], timestamp_sec: 9999 },
    ],
    key_timestamps: [
      { ...baseReport.key_timestamps[1], timestamp_sec: 8888 },
      { ...baseReport.key_timestamps[0], timestamp_sec: 45 },
    ],
  };

  const { report, warnings } = postValidateAiReport(hallucinated, 528);

  assert.ok(warnings.length >= 2, "Expected post-validation warnings for clamped timestamps");
  assert.equal(report.root_cause_chain[0].timestamp_sec, 528);
  assert.equal(report.key_timestamps[0].timestamp_sec, 45);
  assert.equal(report.key_timestamps[1].timestamp_sec, 528);
});

test("3. Share Link ACL strictly enforces private vs public/unlisted & download permissions", () => {
  // Private link: owner allowed, stranger forbidden (403)
  assert.equal(canViewSharedMatch({ visibility: "private", isOwner: true }), true);
  assert.equal(canViewSharedMatch({ visibility: "private", isOwner: false }), false);

  // Public & Unlisted: anyone with link allowed (200)
  assert.equal(canViewSharedMatch({ visibility: "public", isOwner: false }), true);
  assert.equal(canViewSharedMatch({ visibility: "unlisted", isOwner: false }), true);

  // Replay download respects allowReplayDownload for non-owners
  assert.equal(
    canDownloadSharedReplay({ visibility: "public", allowReplayDownload: false, isOwner: false }),
    false,
  );
  assert.equal(
    canDownloadSharedReplay({ visibility: "public", allowReplayDownload: true, isOwner: false }),
    true,
  );
  assert.equal(
    canDownloadSharedReplay({ visibility: "private", allowReplayDownload: false, isOwner: true }),
    true,
  );
});

test("4. Live Demo Report contains bilingual strengths & v2.0 3-way estimated_performance_rank", () => {
  for (const locale of ["vi", "en"] as const) {
    const demo = getDemoMatchDetail(locale);
    assert.equal(demo.isDemo, true);
    assert.equal(demo.needsReanalysis, false);
    assert.equal(demo.analysis?.schemaVersion, "2.0");
    assert.ok((demo.analysis?.aiReport?.strengths.length ?? 0) >= 1);
    const rank = demo.analysis?.deterministicSummary?.estimated_performance_rank;
    assert.equal(rank?.display_label, "Diamond 3");
    assert.equal(rank?.overall_rank?.display_label, "Diamond 3");
    assert.equal(rank?.macro_rank?.display_label, "Platinum 1");
    assert.equal(rank?.micro_rank?.display_label, "Diamond 2");
    assert.equal(
      rank?.overall_score,
      Math.round(((rank?.macro_score ?? 0) + (rank?.micro_score ?? 0)) / 2),
    );
    assert.notEqual(rank?.macro_rank?.reason, rank?.micro_rank?.reason);
    if (locale === "vi") {
      assert.ok(rank?.overall_rank?.reason.includes("Tổng hợp từ Macro"));
      assert.ok(rank?.macro_rank?.reason.includes("Kinh tế đạt"));
      assert.ok(rank?.micro_rank?.reason.includes("Điều quân đạt"));
    } else {
      assert.ok(rank?.overall_rank?.reason.includes("Combined from Macro"));
      assert.ok(rank?.macro_rank?.reason.includes("Economy rated"));
      assert.ok(rank?.micro_rank?.reason.includes("Army control rated"));
    }
    assert.equal(demo.match.telemetrySeries.timestampsSec.length > 30, true);
  }
});

test("5. Local Storage Adapter HMAC signature verification rejects tampered URLs", async () => {
  if (storageAdapter.mode !== "local") return;
  const url = new URL(await storageAdapter.getPresignedPutUrl("replays/2026/12/test.SC2Replay"));
  const key = url.searchParams.get("key")!;
  const expires = url.searchParams.get("expires")!;
  const sig = url.searchParams.get("sig")!;

  assert.equal(storageAdapter.verifyLocalSignature(key, expires, sig), true);
  assert.equal(storageAdapter.verifyLocalSignature("replays/2026/12/evil.SC2Replay", expires, sig), false);
  assert.equal(storageAdapter.verifyLocalSignature(key, "1000", sig), false);
});

test("6. Smurf Heuristic Engine separates suspicious smurf vs normal ladder account", () => {
  const suspicious = assessSmurfSignals({
    name: "llllllllllll",
    currentMmr: 3300,
    peakMmr: 4100,
    winratePct: 81.5,
    totalGames: 22,
    mmrHistory: [
      { date: "2026-11-01", mmr: 3100 },
      { date: "2026-11-10", mmr: 3450 },
      { date: "2026-11-20", mmr: 3900 },
      { date: "2026-12-01", mmr: 3300 },
    ],
  });
  assert.equal(suspicious.level, "HIGH");
  assert.ok(suspicious.score >= 60);
  assert.ok(suspicious.signals.some((s) => s.code === "PEAK_MMR_DROP"));

  const normal = assessSmurfSignals({
    name: "TLOU",
    currentMmr: 3360,
    peakMmr: 3440,
    winratePct: 51.2,
    totalGames: 140,
    mmrHistory: [
      { date: "2026-11-01", mmr: 3310 },
      { date: "2026-11-15", mmr: 3380 },
      { date: "2026-12-01", mmr: 3360 },
    ],
  });
  assert.equal(normal.level, "LOW");
  assert.ok(normal.score < 30);
});

test("7. Post-Validator enforces ±5 score lock & primary_drill goal target sync", () => {
  const demo = getDemoMatchDetail("vi");
  const baseReport = demo.analysis!.aiReport!;
  const drifted = {
    ...baseReport,
    overall_score: 92,
    overall_grade: "S" as const,
    primary_drill: {
      ...baseReport.primary_drill,
      target_value: 51,
      next_games_goal: "Đạt ít nhất 45 SCV ở mốc 05:00 trong 3 trận ladder tiếp theo.",
    },
  };

  const { report, warnings } = postValidateAiReport(drifted, 528, 63);
  assert.equal(report.overall_score, 68);
  assert.equal(report.overall_grade, "B");
  assert.ok(report.primary_drill.next_games_goal.includes("51"));
  assert.ok(!report.primary_drill.next_games_goal.includes("45"));
  assert.ok(warnings.length >= 2);
});

test("8. Phase 3 Device Pairing codes, SHA-256 Scoped Agent Tokens & Rank band mapping", () => {
  const code = generatePairingCode();
  assert.equal(code.length, 6);
  assert.match(code, /^[A-Z2-9]{6}$/);

  const { rawToken, tokenHash } = generateScopedAgentToken();
  assert.ok(rawToken.startsWith("tzp_ag_"));
  assert.equal(tokenHash, hashAgentToken(rawToken));
  assert.equal(tokenHash.length, 64);

  assert.equal(scoreToRankSummary(25).tier, "Bronze");
  assert.equal(scoreToRankSummary(40).tier, "Silver");
  assert.equal(scoreToRankSummary(55).tier, "Gold");
  assert.equal(scoreToRankSummary(70).tier, "Platinum");
  assert.equal(scoreToRankSummary(82).tier, "Diamond");
  assert.equal(scoreToRankSummary(92).tier, "Master");
  assert.equal(scoreToRankSummary(98).displayLabel, "Grandmaster");
});
