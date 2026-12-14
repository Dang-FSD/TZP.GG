import assert from "node:assert/strict";
import test from "node:test";
import {
  isAllowedOrigin,
  parseAllowedOrigins,
  parseBetaInviteCodes,
} from "../src/config/env.js";
import {
  BETA_DAILY_QUOTA_REASON,
  canAccessBetaFeature,
  evaluateDailyAiQuota,
  validateInviteCode,
} from "../src/middleware/betaGuard.js";
import {
  createIpRateLimiter,
  SlidingWindowRateLimiter,
} from "../src/middleware/rateLimit.js";
import { generateScopedAgentToken, hashAgentToken } from "../src/modules/auth/authMiddleware.js";
import {
  createOAuthState,
  extractOAuthStateInvite,
  generatePairingCode,
  isValidOAuthState,
  serializeActiveDrill,
  serializeSc2Profiles,
} from "../src/modules/auth/authRoutes.js";
import { getDemoMatchDetail } from "../src/modules/demo/demoMatchData.js";
import {
  computeSessionRecap,
  scoreToRankSummary,
  localizeDrill,
} from "../src/modules/profile/profileStatsService.js";
import {
  resolveProfileIdSource,
  translateWarning,
} from "../src/modules/profile/profileSyncService.js";
import {
  canDownloadSharedReplay,
  canViewSharedMatch,
  evaluateUploadDeduplication,
} from "../src/modules/replays/accessPolicy.js";
import {
  findOrCreate,
  isAnalysisStale,
  isQuotaSkippedAnalysis,
  serializeDetail,
  serializeLocalizedNotes,
} from "../src/modules/replays/replayRoutes.js";
import {
  extractIneligibleReplayError,
  formatFetchError,
  formatIneligibleReplayMessage,
  normalizeLocalUrl,
  postValidateAiReport,
} from "../src/modules/replays/parserClient.js";
import {
  assessSmurfSignals,
  cleanSc2DisplayName,
  sanitizeFairPlayScoutingReport,
} from "../src/modules/scouting/scoutingService.js";
import { buildS3ClientConfig, storageAdapter } from "../src/storage/storageAdapter.js";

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
  // Wrong-length signature must be rejected without throwing (RangeError guard)
  assert.equal(storageAdapter.verifyLocalSignature(key, expires, "short"), false);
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

test("9. Fair-Play Pre-Game Scouting sanitizer strips private replay/build fields and caps form to 5", () => {
  const dirtyInput = {
    characterId: 5124994,
    name: "Serral",
    clanTag: "BSLSK",
    region: "EU",
    mainRace: "Zerg" as const,
    currentMmr: 6644,
    peakMmr: 7279,
    league: "Grandmaster",
    winratePct: 67.6,
    recent20WinratePct: 70.0,
    recent20Games: 20,
    recentForm: ["W", "W", "L", "W", "L", "W", "W"] as Array<"W" | "L">,
    totalGames: 37,
    mmrHistory: [],
    smurfAssessment: {
      level: "LOW" as const,
      score: 12,
      summary: "Consistent ladder profile.",
      signals: [],
    },
    cachedAt: new Date().toISOString(),
    source: "sc2pulse_live" as const,
    buildOrder: ["16 Hatch", "18 Gas", "17 Pool"],
    archetype: "macro_standard",
    privateReplays: ["secret.SC2Replay"],
  };

  const clean = sanitizeFairPlayScoutingReport(dirtyInput as never) as Record<string, unknown>;
  assert.ok(clean);
  assert.deepEqual(clean.recentForm, ["W", "W", "L", "W", "L"]);
  assert.equal(clean.recent20WinratePct, 70.0);
  assert.equal("buildOrder" in clean, false);
  assert.equal("archetype" in clean, false);
  assert.equal("privateReplays" in clean, false);
});

test("10. OAuth state missing/sai bị từ chối (CSRF protection)", () => {
  assert.equal(isValidOAuthState("missing-state"), false);
  assert.equal(isValidOAuthState(""), false);
  assert.equal(isValidOAuthState(undefined as never), false);
});

test("11. localizeDrill prefers the analysis primary_drill in the target locale, else bilingual template", () => {
  const drill = { metricKey: "workers_at_5m", targetValue: 35 };
  const vi = localizeDrill(drill, "vi");
  assert.ok(vi);
  assert.equal(vi!.title, "Giữ nhịp đẻ dân mượt tới phút 05:00");
  const en = localizeDrill(drill, "en");
  assert.ok(en);
  assert.equal(en!.title, "Smooth Worker Pace to 05:00");

  // When the analysis (target locale) has a primary_drill with the same metric_key,
  // its localized strings win.
  const source = {
    metric_key: "workers_at_5m",
    title: "English drill title",
    target_value: 40,
    how_to_practice: "English how to practice",
    next_games_goal: "English next goal",
  };
  const loc = localizeDrill(drill, "en", source);
  assert.ok(loc);
  assert.equal(loc!.title, "English drill title");
  assert.equal(loc!.targetValue, 40);
  assert.equal(loc!.howToPractice, "English how to practice");
  assert.equal(loc!.nextGamesGoal, "English next goal");

  // null drill -> null
  assert.equal(localizeDrill(null, "vi"), null);
});

test("12. cleanSc2DisplayName strips <CLAN><sp/> and #tag", () => {
  assert.equal(cleanSc2DisplayName("[CLAN]<sp/>TLOU#1234"), "TLOU");
  assert.equal(cleanSc2DisplayName("<CLAN> Serral"), "Serral");
  assert.equal(cleanSc2DisplayName("&lt;CLAN&gt;Player#1234"), "Player");
  assert.equal(cleanSc2DisplayName("Player#1234"), "Player");
  assert.equal(cleanSc2DisplayName("TLOU"), "TLOU");
  assert.equal(cleanSc2DisplayName(""), "");
});

test("13. findOrCreate absorbs E11000 race and re-reads", async () => {
  let findOneCalls = 0;
  const model = {
    findOne: async () => (findOneCalls++ > 0 ? { id: "raced" } : null),
    create: async () => {
      throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
    },
  };
  const res = await findOrCreate(model as never, { id: "a" }, { id: "a" });
  assert.deepEqual(res, { id: "raced" });
});

test("14. isAnalysisStale by schema version / missing v2 summary", () => {
  assert.equal(isAnalysisStale(null), false);
  assert.equal(isAnalysisStale({} as never), true);
  const demo = getDemoMatchDetail("vi");
  const analysis = demo.analysis as Record<string, unknown> | null;
  assert.ok(analysis);
  const stale = { ...analysis, schemaVersion: "1.0" } as never;
  assert.equal(isAnalysisStale(stale), true);
});

test("15. Derived AI notes ignore legacy authorType=ai rows and use key_timestamps of the viewed locale", () => {
  const demo = getDemoMatchDetail("vi");
  // serializeNote expects createdAt to be a Date; the demo analysis may lack it.
  const analysis = demo.analysis as Record<string, unknown>;
  if (!analysis.updatedAt) {
    analysis.updatedAt = new Date();
  }
  const legacyAiNote = {
    _id: "legacy-ai-1",
    userMatchId: "demo-user-match-tvt",
    matchId: "demo-match-tvt",
    authorType: "ai",
    authorName: "TZP AI COACH",
    timestampSec: 10,
    category: "macro",
    severity: "critical",
    title: "Legacy AI note",
    body: "Legacy body",
    createdAt: new Date(),
  };
  const notes = serializeLocalizedNotes(
    demo.userMatch as never,
    demo.match as never,
    analysis as never,
    [legacyAiNote] as never,
  );
  // Legacy DB AI rows are ignored entirely
  assert.equal(notes.some((n) => n.id === "legacy-ai-1"), false);
  // Derived notes are generated from the viewed locale's aiReport.key_timestamps
  assert.ok(notes.some((n) => String(n.id).startsWith("ai-")));
});

test("16. computeSessionRecap summarizes a chronological session window", () => {
  const recap = computeSessionRecap(
    [
      {
        result: "Loss",
        overallScore: 50,
        macroScore: 40,
        microScore: 60,
        sq: 100,
        apm: 120,
        playedAt: new Date("2026-12-12T01:00:00.000Z"),
        matchup: "TvP",
      },
      {
        result: "Win",
        overallScore: 55,
        macroScore: 50,
        microScore: 60,
        sq: 110,
        apm: 130,
        playedAt: new Date("2026-12-12T02:00:00.000Z"),
        matchup: "TvP",
      },
      {
        result: "Win",
        overallScore: 60,
        macroScore: 60,
        microScore: 60,
        sq: 120,
        apm: 140,
        playedAt: new Date("2026-12-12T03:00:00.000Z"),
        matchup: "TvZ",
      },
    ],
    "en",
    6200,
    [
      {
        result: "Win",
        overallScore: 45,
        macroScore: 40,
        microScore: 50,
        sq: 90,
        apm: 100,
        playedAt: new Date("2026-12-11T20:00:00.000Z"),
        matchup: "TvT",
      },
    ],
  );
  assert.ok(recap);
  assert.equal(recap.gamesPlayed, 3);
  assert.equal(recap.wins, 2);
  assert.equal(recap.losses, 1);
  assert.equal(recap.winratePct, 66.7);
  assert.deepEqual(recap.streak, { type: "W", count: 2 });
  assert.equal(recap.mmrStart, 50);
  assert.equal(recap.mmrEnd, 60);
  assert.equal(recap.mmrDelta, 10);
  assert.equal(recap.currentMmr, 6200);
  assert.equal(recap.avgSq, 110);
  assert.equal(recap.avgApm, 130);
  assert.equal(recap.bestMatchup, "TvP");
  assert.match(recap.summaryEn ?? "", /Session recap: 3 games \(2W - 1L\)/);
  // Baseline-20 delta is surfaced in both summaries (session 50/60/55 vs 40/50/45).
  assert.match(
    recap.summaryEn ?? "",
    /vs previous 1 games: Macro \+10, Micro \+10, Overall \+10\./,
  );
  assert.match(recap.summaryVi ?? "", /So với 1 trận trước: Macro \+10, Micro \+10, Overall \+10\./);
});

test("17. resolveProfileIdSource infers legacy SC2 Pulse IDs and warnings translate to EN", () => {
  assert.equal(
    resolveProfileIdSource({ profileId: "123", sc2PulseCharId: 123 }),
    "sc2pulse",
  );
  assert.equal(
    resolveProfileIdSource({ profileId: "123", sc2PulseCharId: 123, idSource: "blizzard" }),
    "blizzard",
  );
  assert.equal(resolveProfileIdSource({ profileId: "123", sc2PulseCharId: 999 }), "blizzard");
  assert.equal(resolveProfileIdSource({ profileId: "123" }), "blizzard");

  assert.equal(
    translateWarning("Lỗi đọc ladder US/99: timeout", "en"),
    "Error reading ladder US/99: timeout",
  );
  assert.equal(
    translateWarning("Lỗi truy cập SC2 Pulse cho profile EU: boom", "en"),
    "Error accessing SC2 Pulse for profile EU: boom",
  );
  assert.equal(
    translateWarning('SC2 Pulse không tìm thấy nhân vật "Serral" tại khu vực EU.', "en"),
    'SC2 Pulse did not find character "Serral" in region EU.',
  );
  assert.equal(translateWarning("Lỗi đọc ladder US/99: timeout", "vi"), "Lỗi đọc ladder US/99: timeout");
});

test("18. Auth serializers hide Mongoose internals and empty drill stubs", () => {
  assert.equal(serializeActiveDrill(null), null);
  assert.equal(serializeActiveDrill({ remainingGames: 3, history: [] }), null);
  assert.equal(serializeActiveDrill({ title: "Only title" }), null);

  const profiles = serializeSc2Profiles([
    {
      _id: "mongo-profile-id",
      __v: 2,
      region: "US",
      realm: 1,
      profileId: "123",
      characterName: "Serral",
      sc2PulseCharId: 123,
      mainRace: "Zerg",
      currentMmr: 6000,
      raceRanks: [{ _id: "mongo-rank-id", race: "Zerg", mmr: 6000, wins: 3, losses: 1 }],
      lastSyncedAt: new Date("2026-12-12T00:00:00.000Z"),
    },
  ] as never);
  assert.equal(profiles.length, 1);
  assert.equal("_id" in profiles[0], false);
  assert.equal("__v" in profiles[0], false);
  assert.equal(profiles[0].idSource, "sc2pulse");
  assert.equal("_id" in profiles[0].raceRanks[0], false);
  assert.equal(profiles[0].lastSyncedAt, "2026-12-12T00:00:00.000Z");
});

test("19. Parser client normalizes Windows localhost IPv6 URLs and unwraps ECONNREFUSED causes", () => {
  assert.equal(normalizeLocalUrl("http://localhost:8001/"), "http://127.0.0.1:8001");
  assert.equal(normalizeLocalUrl("http://LOCALHOST:4000///"), "http://127.0.0.1:4000");
  assert.equal(normalizeLocalUrl("https://parser.tzp.gg/"), "https://parser.tzp.gg");

  const connErr = new TypeError("fetch failed");
  (connErr as { cause?: unknown }).cause = { code: "ECONNREFUSED", message: "connect ECONNREFUSED 127.0.0.1:8001" };
  const formatted = formatFetchError(connErr, "http://127.0.0.1:8001/internal/parse");
  assert.match(formatted, /ECONNREFUSED/);
  assert.match(formatted, /127\.0\.0\.1:8001/);
});

test("20. Ineligible 422 replays (TOO_SHORT 1s & NOT_1V1) parse cleanly into bilingual skip messages", () => {
  const raw422 =
    'Parser service failed (422): {"detail":{"code":"TOO_SHORT","message":"Replay is too short for meaningful analysis (1s)."}}';
  const parsedShort = extractIneligibleReplayError(new Error(raw422));
  assert.deepEqual(parsedShort, {
    code: "TOO_SHORT",
    detailMessage: "Replay is too short for meaningful analysis (1s).",
    durationSec: 1,
  });
  assert.match(formatIneligibleReplayMessage(parsedShort!, "vi"), /\(1s < 60s\)/);
  assert.match(formatIneligibleReplayMessage(parsedShort!, "en"), /\(1s < 60s\)/);

  const marker = extractIneligibleReplayError(
    "[SKIPPED:NOT_1V1] Only 1v1 replays are supported (found 4 players).",
  );
  assert.equal(marker?.code, "NOT_1V1");
  assert.match(formatIneligibleReplayMessage(marker!, "vi"), /1v1/);
  assert.equal(extractIneligibleReplayError("Parser service failed (500): internal boom"), null);
});

test("21. Closed Beta invite code validation, access policy & stateless OAuth state invite roundtrip", () => {
  const codes = parseBetaInviteCodes(" tzp-vn-beta01 , TZP-VN-BETA02, tzp-vn-beta01 , ");
  assert.deepEqual(codes, ["TZP-VN-BETA01", "TZP-VN-BETA02"]);

  assert.equal(validateInviteCode("  tzp-vn-beta01  ", codes), "TZP-VN-BETA01");
  assert.equal(validateInviteCode("TZP-VN-BETA02", codes), "TZP-VN-BETA02");
  assert.equal(validateInviteCode("INVALID-CODE", codes), null);
  assert.equal(validateInviteCode("", codes), null);
  assert.equal(validateInviteCode("TZP-VN-BETA01", []), null);

  assert.equal(canAccessBetaFeature({ mode: "open", betaApproved: false }), true);
  assert.equal(canAccessBetaFeature({ mode: "invite_only", betaApproved: false }), false);
  assert.equal(canAccessBetaFeature({ mode: "invite_only", betaApproved: true }), true);
  assert.equal(
    canAccessBetaFeature({ mode: "invite_only", betaApproved: false, role: "admin" }),
    true,
  );

  const now = Date.now();
  const stateWithInvite = createOAuthState(now, "tzp-vn-beta01");
  assert.equal(isValidOAuthState(stateWithInvite), true);
  assert.equal(extractOAuthStateInvite(stateWithInvite, now), "TZP-VN-BETA01");

  const tampered = `${stateWithInvite.slice(0, -2)}xx`;
  assert.equal(isValidOAuthState(tampered), false);
  assert.equal(extractOAuthStateInvite(tampered, now), null);

  const plainState = createOAuthState(now);
  assert.equal(isValidOAuthState(plainState), true);
  assert.equal(extractOAuthStateInvite(plainState, now), null);
});

test("22. Daily UTC AI Coach quota guard & quota-skipped PARSED_READY serialization", () => {
  const first = evaluateDailyAiQuota(null, "2026-12-14", 12);
  assert.equal(first.allowed, true);
  assert.equal(first.nextCount, 1);
  assert.equal(first.remaining, 11);

  const lastAllowed = evaluateDailyAiQuota({ utcDate: "2026-12-14", count: 11 }, "2026-12-14", 12);
  assert.equal(lastAllowed.allowed, true);
  assert.equal(lastAllowed.nextCount, 12);
  assert.equal(lastAllowed.remaining, 0);

  const capped = evaluateDailyAiQuota({ utcDate: "2026-12-14", count: 12 }, "2026-12-14", 12);
  assert.equal(capped.allowed, false);
  assert.equal(capped.reason, BETA_DAILY_QUOTA_REASON);
  assert.equal(capped.remaining, 0);

  // Automatic reset on next UTC day
  const rolledOver = evaluateDailyAiQuota({ utcDate: "2026-12-14", count: 12 }, "2026-12-15", 12);
  assert.equal(rolledOver.allowed, true);
  assert.equal(rolledOver.used, 0);
  assert.equal(rolledOver.nextCount, 1);
  assert.equal(rolledOver.remaining, 11);

  assert.equal(isQuotaSkippedAnalysis({ errorMessage: BETA_DAILY_QUOTA_REASON }), true);
  assert.equal(isQuotaSkippedAnalysis({ validationWarnings: [BETA_DAILY_QUOTA_REASON] }), true);
  assert.equal(isQuotaSkippedAnalysis({ errorMessage: "Timeout" }), false);

  const demo = getDemoMatchDetail("en");
  const quotaDetail = serializeDetail(
    {
      ...demo.userMatch,
      _id: demo.userMatch.id,
      createdAt: new Date(demo.userMatch.createdAt),
    } as never,
    {
      ...demo.match,
      _id: demo.match.id,
      metadata: {
        ...demo.match.metadata,
        playedAt: new Date(demo.match.metadata.playedAt),
      },
      createdAt: new Date(demo.match.createdAt),
    } as never,
    {
      ...demo.analysis,
      _id: demo.analysis!.id,
      status: "PARSED_READY",
      aiReport: undefined,
      promptVersion: "v2.2-locale-locked",
      errorMessage: BETA_DAILY_QUOTA_REASON,
      validationWarnings: [BETA_DAILY_QUOTA_REASON],
    } as never,
    [],
  );
  assert.equal(quotaDetail.processing, false);
  assert.equal(quotaDetail.coachSkippedReason, BETA_DAILY_QUOTA_REASON);
  assert.equal(quotaDetail.analysis?.coachSkippedReason, BETA_DAILY_QUOTA_REASON);
  assert.equal(quotaDetail.analysis?.errorMessage, null);
  assert.equal(quotaDetail.analysis?.status, "PARSED_READY");
});

test("23. Zero-dependency sliding-window IP rate-limiter enforces caps and resets after window", () => {
  const windowMs = 5 * 60 * 1000;
  const limiter = new SlidingWindowRateLimiter({ windowMs, maxRequests: 3 });

  assert.equal(limiter.check("auth:203.0.113.10", 1_000).allowed, true);
  assert.equal(limiter.check("auth:203.0.113.10", 2_000).allowed, true);
  const third = limiter.check("auth:203.0.113.10", 3_000);
  assert.equal(third.allowed, true);
  assert.equal(third.remaining, 0);

  const blocked = limiter.check("auth:203.0.113.10", 4_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSec >= 297);

  // Independent IP is unaffected
  const otherIp = limiter.check("auth:203.0.113.11", 4_000);
  assert.equal(otherIp.allowed, true);
  assert.equal(otherIp.remaining, 2);

  // Slides open once oldest timestamp expires
  const recovered = limiter.check("auth:203.0.113.10", 1_000 + windowMs + 1);
  assert.equal(recovered.allowed, true);

  // Express middleware returns HTTP 429 + Retry-After when limit exceeded
  const { middleware } = createIpRateLimiter({
    windowMs: 60_000,
    maxRequests: 2,
    keyPrefix: "unit",
    bypassInTest: false,
  });
  let nextCount = 0;
  let lastStatus = 200;
  let lastBody: Record<string, unknown> | null = null;
  const headers: Record<string, string> = {};
  const mockReq = { ip: "198.51.100.7" } as never;
  const mockRes = {
    setHeader(k: string, v: string) {
      headers[k] = v;
    },
    status(code: number) {
      lastStatus = code;
      return this;
    },
    json(body: Record<string, unknown>) {
      lastBody = body;
      return this;
    },
  } as never;

  middleware(mockReq, mockRes, () => {
    nextCount += 1;
  });
  middleware(mockReq, mockRes, () => {
    nextCount += 1;
  });
  middleware(mockReq, mockRes, () => {
    nextCount += 1;
  });

  assert.equal(nextCount, 2);
  assert.equal(lastStatus, 429);
  assert.equal((lastBody as Record<string, unknown> | null)?.error, "RATE_LIMIT_EXCEEDED");
  assert.ok(Number(headers["Retry-After"]) >= 1);
});

test("24. Supabase Storage S3 / Cloudflare R2 client config & multi-origin CORS parsing", () => {
  const supabaseCfg = buildS3ClientConfig({
    region: "ap-south-1",
    endpoint: "https://proj123.storage.supabase.co/storage/v1/s3",
    accessKeyId: "sb_key",
    secretAccessKey: "sb_secret",
  });
  assert.equal(supabaseCfg.region, "ap-south-1");
  assert.equal(supabaseCfg.forcePathStyle, true);
  assert.equal(supabaseCfg.endpoint, "https://proj123.storage.supabase.co/storage/v1/s3");

  const r2FallbackCfg = buildS3ClientConfig({
    region: "   ",
    endpoint: "https://acct.r2.cloudflarestorage.com",
  });
  assert.equal(r2FallbackCfg.region, "auto");
  assert.equal(r2FallbackCfg.forcePathStyle, true);

  const origins = parseAllowedOrigins(
    " https://tzp-gg.vercel.app/ , https://tzp.gg///, https://tzp-gg.vercel.app ",
  );
  assert.deepEqual(origins, ["https://tzp-gg.vercel.app", "https://tzp.gg"]);
  assert.equal(isAllowedOrigin(undefined), true);
  assert.equal(isAllowedOrigin("http://localhost:5173/"), true);
});
