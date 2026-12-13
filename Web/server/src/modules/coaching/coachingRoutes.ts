import crypto from "node:crypto";
import { Router } from "express";
import mongoose from "mongoose";
import type { CoachingOverviewDTO, RecurringFaultDTO } from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { MatchModel } from "../../models/Match.js";
import { ReplayAnalysisModel } from "../../models/ReplayAnalysis.js";
import { UserModel } from "../../models/User.js";
import { UserMatchModel } from "../../models/UserMatch.js";
import { optionalAuth, requireAuth } from "../auth/authMiddleware.js";
import { computeUserProfileStats, scoreToRankSummary } from "../profile/profileStatsService.js";

export const coachingRouter = Router();

const FAULT_CATALOG: Record<
  string,
  {
    labelVi: string;
    labelEn: string;
    focusVi: string;
    focusEn: string;
  }
> = {
  EARLY_SUPPLY_BLOCK: {
    labelVi: "Kẹt Supply đầu trận",
    labelEn: "Early Supply Block",
    focusVi: "Tập thói quen đặt Depot / Overlord / Pylon khi còn trống 6–8 Supply trước mốc 05:00.",
    focusEn: "Pre-build Depot / Overlord / Pylon with 6–8 supply headroom before 05:00.",
  },
  WORKER_IDLE_GAP: {
    labelVi: "Dừng đẻ dân (Worker Gap)",
    labelEn: "Worker Production Gap",
    focusVi: "Giữ chu kỳ sản xuất công nhân liên tục không nghỉ giữa các pha điều quân sớm.",
    focusEn: "Keep continuous worker production cycles without pausing during early micro.",
  },
  RESOURCE_FLOAT_SPIKE: {
    labelVi: "Tồn đọng tài nguyên (Float)",
    labelEn: "Resource Float Spike",
    focusVi: "Khi khoáng vượt 600, lập tức bổ sung nhà sản xuất hoặc mở thêm mỏ mới để giữ SQ cao.",
    focusEn: "When minerals cross 600, immediately add production structures or expand to keep SQ high.",
  },
  LATE_EXPANSION: {
    labelVi: "Mở mỏ chậm nhịp",
    labelEn: "Delayed Expansion",
    focusVi: "Cố định mốc thời gian đặt mỏ 2 / mỏ 3 theo đúng Archetype trước khi vào giao tranh giữa trận.",
    focusEn: "Lock down Natural and 3rd base timings per your archetype before mid-game skirmishes.",
  },
  MACRO_MECHANIC_DROP: {
    labelVi: "Quên nhịp Macro Mechanic",
    labelEn: "Macro Mechanic Drop",
    focusVi: "Đặt nhịp đồng hồ 30 giây: gọi MULE / Inject Larva / Chrono Boost đều tay ngay cả khi đang đánh nhau.",
    focusEn: "Keep a 30s macro cycle rhythm: drop MULE / Inject / Chrono even during active fights.",
  },
};

function generateCoachingCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `COACH-${suffix}`;
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    ((err as { code?: unknown }).code === 11000 ||
      (err instanceof Error && err.message.includes("E11000")))
  );
}

/** Assign a fresh unique coaching share code, retrying on unique-index collisions. */
async function assignNewCoachingShareCode(userId: string): Promise<string> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCoachingCode();
    try {
      const updated = await UserModel.findOneAndUpdate(
        { _id: userId },
        { $set: { coachingShareCode: code } },
        { new: true },
      ).lean();
      if (updated?.coachingShareCode) return updated.coachingShareCode;
      break;
    } catch (err) {
      lastError = err;
      if (!isDuplicateKeyError(err)) throw err;
      // Another user already holds this code — generate a fresh one and retry.
    }
  }
  const current = await UserModel.findById(userId).lean();
  if (current?.coachingShareCode) return current.coachingShareCode;
  throw lastError instanceof Error ? lastError : new Error("Failed to assign coaching share code");
}

async function ensureCoachingShareCode(userId: string): Promise<string> {
  const user = await UserModel.findById(userId).lean();
  if (user?.coachingShareCode) return user.coachingShareCode;
  const code = generateCoachingCode();
  try {
    // Atomic set-if-absent: concurrent requests cannot overwrite each other's code.
    const updated = await UserModel.findOneAndUpdate(
      {
        _id: userId,
        $or: [{ coachingShareCode: { $exists: false } }, { coachingShareCode: null }],
      },
      { $set: { coachingShareCode: code } },
      { new: true },
    ).lean();
    if (updated?.coachingShareCode) return updated.coachingShareCode;
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    // Code collided with another user — fall through to the retrying assigner.
    return assignNewCoachingShareCode(userId);
  }
  const current = await UserModel.findById(userId).lean();
  if (current?.coachingShareCode) return current.coachingShareCode;
  return assignNewCoachingShareCode(userId);
}

/** Generate or retrieve current user's 1-1 Coaching Share Code. */
coachingRouter.post("/share-code", requireAuth, async (req, res) => {
  if (!isDbConnected() || !req.user || !mongoose.isValidObjectId(req.user.userId)) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }
  const regenerate = Boolean(req.body?.regenerate);
  let code: string;
  if (regenerate) {
    code = await assignNewCoachingShareCode(req.user.userId);
  } else {
    code = await ensureCoachingShareCode(req.user.userId);
  }
  res.json({ coachingShareCode: code });
});

/**
 * 10–20 Match Progression & Top-3 Recurring Root Faults (`GET /api/v1/coaching/overview`)
 * - Without `?shareCode`: shows the signed-in player's own self-tracking coaching workspace.
 * - With `?shareCode=COACH-XXXXXX`: allows a 1-1 Coach to inspect the student's progression.
 */
coachingRouter.get("/overview", optionalAuth, async (req, res) => {
  if (!isDbConnected()) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }

  const rawRange = Number(req.query.range ?? 20);
  const range = Math.max(5, Math.min(20, Number.isFinite(rawRange) ? rawRange : 20));
  const shareCode = typeof req.query.shareCode === "string" ? req.query.shareCode.trim().toUpperCase() : "";
  const locale: "vi" | "en" = req.query.locale === "en" ? "en" : "vi";

  let targetUserId: string | null = null;
  let mode: "self" | "coach_view" = "self";

  if (shareCode) {
    const student = await UserModel.findOne({ coachingShareCode: shareCode }).lean();
    if (!student) {
      res.status(404).json({
        error: "COACHING_CODE_NOT_FOUND",
        message:
          locale === "vi"
            ? "Không tìm thấy hồ sơ học viên với mã chia sẻ này."
            : "Student profile not found for this share code.",
      });
      return;
    }
    targetUserId = String(student._id);
    mode = req.user?.userId === targetUserId ? "self" : "coach_view";
  } else if (req.user && mongoose.isValidObjectId(req.user.userId)) {
    targetUserId = req.user.userId;
    mode = "self";
  } else {
    res.status(401).json({ error: "UNAUTHORIZED" });
    return;
  }

  const coachingShareCode = await ensureCoachingShareCode(targetUserId);
  // Use the same stats computation (and locale) as GET /profile so both endpoints share the same match window
  const stats = await computeUserProfileStats(targetUserId, { range, race: "ALL", region: "ALL", locale });
  if (!stats) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }

  // Pull root faults across the exact same match window /profile uses:
  // stats.trendSeries is that window (newest `range` replay rows by playedAt).
  const windowUserMatchIds = stats.trendSeries.map((t) => t.userMatchId);
  const userMatches =
    windowUserMatchIds.length > 0
      ? await UserMatchModel.find({ _id: { $in: windowUserMatchIds }, userId: targetUserId }).lean()
      : [];

  const matchIds = userMatches.map((um) => um.matchId);
  const [matches, analyses] = await Promise.all([
    MatchModel.find({ _id: { $in: matchIds }, parseStatus: "PARSED" })
      .select("-telemetrySeries")
      .lean(),
    ReplayAnalysisModel.find({ matchId: { $in: matchIds }, status: "COMPLETED" })
      .select(
        "matchId perspectivePlayerSlot locale status deterministicSummary.estimated_performance_rank deterministicSummary.layer3_snowball_analysis.earliest_root_faults",
      )
      .lean(),
  ]);

  const parsedMatchIds = new Set(matches.map((m) => String(m._id)));
  // Sort the match window by actual playedAt (newest first) instead of createdAt
  matches.sort(
    (a, b) =>
      new Date(b.metadata?.playedAt ?? 0).getTime() - new Date(a.metadata?.playedAt ?? 0).getTime(),
  );
  const analysisByKey = new Map<string, (typeof analyses)[number]>();
  for (const a of analyses) {
    const k = `${String(a.matchId)}:${a.perspectivePlayerSlot}`;
    const prev = analysisByKey.get(k);
    const isV2 = Boolean(a.deterministicSummary?.estimated_performance_rank?.macro_rank);
    const prevV2 = Boolean(prev?.deterministicSummary?.estimated_performance_rank?.macro_rank);
    if (!prev || (!prevV2 && isV2)) {
      analysisByKey.set(k, a);
    }
  }

  let analyzedGames = 0;
  const faultAgg = new Map<
    string,
    { count: number; matchIds: Set<string>; severitySum: number; startSecSum: number }
  >();

  for (const um of userMatches) {
    const mid = String(um.matchId);
    if (!parsedMatchIds.has(mid)) continue;
    const analysis = analysisByKey.get(`${mid}:${um.perspectivePlayerSlot}`);
    const faults = analysis?.deterministicSummary?.layer3_snowball_analysis?.earliest_root_faults;
    if (!faults) continue;
    analyzedGames += 1;

    for (const f of faults) {
      const cur = faultAgg.get(f.fault_type) ?? {
        count: 0,
        matchIds: new Set<string>(),
        severitySum: 0,
        startSecSum: 0,
      };
      cur.count += 1;
      cur.matchIds.add(mid);
      cur.severitySum += f.severity_score ?? 50;
      cur.startSecSum += f.start_sec ?? 0;
      faultAgg.set(f.fault_type, cur);
    }
  }

  const topRecurringFaults: RecurringFaultDTO[] = Array.from(faultAgg.entries())
    .map(([faultType, agg]) => {
      const meta = FAULT_CATALOG[faultType] ?? {
        labelVi: faultType,
        labelEn: faultType,
        focusVi: "Tập trung cải thiện nhịp Macro đầu trận theo mốc thời gian chuẩn.",
        focusEn: "Focus on tightening early-game macro timings.",
      };
      return {
        faultType,
        labelVi: meta.labelVi,
        labelEn: meta.labelEn,
        occurrences: agg.count,
        matchPct: analyzedGames > 0 ? Math.round((agg.matchIds.size / analyzedGames) * 100) : 0,
        avgSeverity: Math.round(agg.severitySum / Math.max(1, agg.count)),
        avgStartSec: Math.round(agg.startSecSum / Math.max(1, agg.count)),
        recommendedFocusVi: meta.focusVi,
        recommendedFocusEn: meta.focusEn,
      };
    })
    .sort((a, b) => b.occurrences - a.occurrences || b.avgSeverity - a.avgSeverity)
    .slice(0, 3);

  // Progression deltas: second half vs first half of trendSeries
  const series = stats.trendSeries;
  const half = Math.max(1, Math.floor(series.length / 2));
  const earlyHalf = series.slice(0, half);
  const recentHalf = series.slice(half);
  const avgOf = (arr: typeof series, fn: (x: (typeof series)[number]) => number) =>
    arr.length > 0 ? arr.reduce((s, x) => s + fn(x), 0) / arr.length : 0;

  const macroDelta =
    recentHalf.length > 0 && earlyHalf.length > 0
      ? Math.round((avgOf(recentHalf, (x) => x.macroScore) - avgOf(earlyHalf, (x) => x.macroScore)) * 10) / 10
      : 0;
  const microDelta =
    recentHalf.length > 0 && earlyHalf.length > 0
      ? Math.round((avgOf(recentHalf, (x) => x.microScore) - avgOf(earlyHalf, (x) => x.microScore)) * 10) / 10
      : 0;
  const sqDelta =
    recentHalf.length > 0 && earlyHalf.length > 0
      ? Math.round((avgOf(recentHalf, (x) => x.sq) - avgOf(earlyHalf, (x) => x.sq)) * 10) / 10
      : 0;

  const avgMacroScore = stats.kpis.avgRanks.macro.score;
  const avgMicroScore = stats.kpis.avgRanks.micro.score;
  const avgOverallScore = stats.kpis.avgRanks.overall.score;

  const payload: CoachingOverviewDTO = {
    mode,
    student: {
      userId: stats.profile.userId,
      displayName: stats.profile.displayName,
      battleTag: stats.profile.battleTag,
      sc2CharacterName: stats.profile.sc2CharacterName,
      mainRace: stats.profile.mainRace,
      currentMmr: stats.profile.currentMmr,
      currentLeague: stats.profile.currentLeague,
      coachingShareCode: mode === "self" ? coachingShareCode : shareCode,
    },
    windowGames: range,
    analyzedGames,
    summary: {
      winratePct: stats.kpis.winratePct,
      avgOverallScore,
      avgMacroScore,
      avgMicroScore,
      avgSq: stats.kpis.coreMetrics.avgSq,
      macroDelta,
      microDelta,
      sqDelta,
      avgRanks: {
        overall: scoreToRankSummary(avgOverallScore),
        macro: scoreToRankSummary(avgMacroScore),
        micro: scoreToRankSummary(avgMicroScore),
      },
    },
    topRecurringFaults,
    progressionSeries: series,
    recentAnalyzedMatches: stats.recentMatches.filter((m) => m.hasReplay).slice(0, 15),
    updatedAt: new Date().toISOString(),
  };

  res.json(payload);
});
