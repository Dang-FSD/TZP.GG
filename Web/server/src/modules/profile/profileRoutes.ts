import { Router } from "express";
import mongoose from "mongoose";
import { BETA_SNAPSHOT_MIN_MATCHES } from "@tzp/shared-types";
import type {
  BetaProgressSnapshotDTO,
  BetaSnapshotMetricDTO,
  Race,
} from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { MatchModel, type IMatch } from "../../models/Match.js";
import { ReplayAnalysisModel, type IReplayAnalysis } from "../../models/ReplayAnalysis.js";
import { UserModel } from "../../models/User.js";
import { UserMatchModel } from "../../models/UserMatch.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { computeUserProfileStats, scoreToRankSummary } from "./profileStatsService.js";
import { syncFullUserProfile } from "./profileSyncService.js";

export const profileRouter = Router();

/** Real-time Player Stats Aggregation (`GET /api/v1/profile/stats?range=20&race=ALL`). */
profileRouter.get("/stats", requireAuth, async (req, res) => {
  if (!isDbConnected() || !req.user || !mongoose.isValidObjectId(req.user.userId)) {
    res.status(503).json({
      error: "DB_UNAVAILABLE",
      message: "MongoDB connection is required to compute player profile statistics.",
    });
    return;
  }

  const rangeRaw = Number(req.query.range ?? 20);
  const range = Number.isFinite(rangeRaw) ? rangeRaw : 20;
  const race = String(req.query.race ?? "ALL");
  const region = String(req.query.region ?? "ALL");
  const locale = req.query.locale === "vi" || req.query.locale === "en" ? req.query.locale : undefined;

  const stats = await computeUserProfileStats(req.user.userId, { range, race, region, locale });
  if (!stats) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }
  res.json(stats);
});

async function handleProfileSync(
  userId: string,
  body: Record<string, unknown> | undefined,
  locale?: "vi" | "en",
) {
  const characterName =
    typeof body?.characterName === "string" ? body.characterName : undefined;
  const region = typeof body?.region === "string" ? body.region : undefined;
  return syncFullUserProfile(userId, { characterName, region, locale });
}

/**
 * Full Profile Sync (`POST /api/v1/profile/sync`):
 * - Syncs MMR / League from SC2 Pulse
 * - Auto-claims all matching uploaded replays & merges legacy Guest account
 * - Pulls ~20 recent ladder matches from Blizzard Profile / SC2 Pulse
 */
profileRouter.post("/sync", requireAuth, async (req, res) => {
  if (!isDbConnected() || !req.user || !mongoose.isValidObjectId(req.user.userId)) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }

  const locale = req.query.locale === "vi" || req.query.locale === "en" ? req.query.locale : undefined;
  const result = await handleProfileSync(req.user.userId, req.body, locale);
  if (!result) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }
  res.json(result);
});

/** Compatibility alias for `/sync`. */
profileRouter.post("/sync-sc2pulse", requireAuth, async (req, res) => {
  if (!isDbConnected() || !req.user || !mongoose.isValidObjectId(req.user.userId)) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }

  const locale = req.query.locale === "vi" || req.query.locale === "en" ? req.query.locale : undefined;
  const result = await handleProfileSync(req.user.userId, req.body, locale);
  if (!result) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }
  res.json(result);
});

// ---------------------------------------------------------------------------
// DEPLOY-6 — Beta Progress Snapshot (Before → After case study)
// ---------------------------------------------------------------------------

/** One analyzed 1v1 game, already filtered to the requested race and sorted ascending. */
export interface BetaSnapshotMatchRow {
  playedAt: Date;
  race: Race;
  sq: number | null;
  macroScore: number | null;
  workersAt5m: number | null;
  supplyBlockBefore6mSec: number | null;
  badges: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function averageMetric(
  rows: BetaSnapshotMatchRow[],
  select: (row: BetaSnapshotMatchRow) => number | null,
): number {
  const values = rows
    .map(select)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (values.length === 0) return 0;
  return round1(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/**
 * Stable anonymous label: `TZP Beta Tester #<last 4 userId chars>`.
 * Uses the Mongo ObjectId suffix so the same tester keeps the same alias.
 */
export function betaSnapshotAnonymousLabel(userId: string): string {
  const compact = userId.replace(/[^a-zA-Z0-9]/g, "");
  const suffix = (compact.slice(-4) || "0000").toUpperCase().padStart(4, "0");
  return `TZP Beta Tester #${suffix}`;
}

function buildBetaSnapshotMetric(
  key: BetaSnapshotMetricDTO["key"],
  baseline: number,
  current: number,
  lowerIsBetter: boolean,
): BetaSnapshotMetricDTO {
  const delta = round1(current - baseline);
  const deltaPct = baseline === 0 ? null : round1((delta / Math.abs(baseline)) * 100);
  return {
    key,
    baseline,
    current,
    delta,
    deltaPct,
    improved: Math.abs(delta) >= 0.05 && (lowerIsBetter ? delta < 0 : delta > 0),
  };
}

function dominantRace(rows: BetaSnapshotMatchRow[], fallback?: Race): Race {
  const counts = new Map<Race, number>();
  for (const row of rows) counts.set(row.race, (counts.get(row.race) ?? 0) + 1);
  let top: Race | undefined;
  let topCount = -1;
  for (const [race, count] of counts) {
    if (count > topCount) {
      top = race;
      topCount = count;
    }
  }
  return top ?? fallback ?? "Random";
}

/**
 * Pure baseline-vs-current calculator (unit-tested in `tests/betaSnapshot.test.ts`).
 * `matches` must already be filtered by race and sorted ascending by playedAt.
 *
 * - < 4 analyzed games  → `{ eligible: false, matchesCount, minRequired: 4 }`
 * - 4–5 games           → split the games in half and flag `preliminary: true`
 * - >= 6 games          → compare the first 3 games against the latest 3 games
 */
export function buildBetaProgressSnapshot(input: {
  userId: string;
  displayName: string;
  battleTag: string | null;
  mainRace?: Race;
  raceFilter?: string;
  anonymize?: boolean;
  matches: BetaSnapshotMatchRow[];
  /** `activeDrill.history[].playedAt` for passed drills — counted inside the latest window. */
  drillPassDates?: Date[];
  /** Fallback used by unit tests / callers without dated history. */
  drillsPassed?: number;
  now?: Date;
}): BetaProgressSnapshotDTO {
  const matchesCount = input.matches.length;
  const minRequired = BETA_SNAPSHOT_MIN_MATCHES;
  if (matchesCount < minRequired) {
    return { eligible: false, matchesCount, minRequired };
  }

  const now = input.now ?? new Date();
  const preliminary = matchesCount < 6;
  const splitIndex = Math.floor(matchesCount / 2);
  const baselineRows = preliminary ? input.matches.slice(0, splitIndex) : input.matches.slice(0, 3);
  const currentRows = preliminary ? input.matches.slice(splitIndex) : input.matches.slice(-3);

  const baselineWorkers = averageMetric(baselineRows, (row) => row.workersAt5m);
  const currentWorkers = averageMetric(currentRows, (row) => row.workersAt5m);
  const baselineSupply = averageMetric(baselineRows, (row) => row.supplyBlockBefore6mSec);
  const currentSupply = averageMetric(currentRows, (row) => row.supplyBlockBefore6mSec);
  const baselineSq = averageMetric(baselineRows, (row) => row.sq);
  const currentSq = averageMetric(currentRows, (row) => row.sq);
  const baselineMacro = averageMetric(baselineRows, (row) => row.macroScore);
  const currentMacro = averageMetric(currentRows, (row) => row.macroScore);

  const anonymize = Boolean(input.anonymize);
  const realName = input.battleTag?.trim() || input.displayName;
  const firstPlayedAt = input.matches[0]?.playedAt ?? now;
  const daysActive = Math.max(
    0,
    Math.floor((now.getTime() - firstPlayedAt.getTime()) / (24 * 60 * 60 * 1000)),
  );

  const toWindow = (rows: BetaSnapshotMatchRow[]) => ({
    matches: rows.length,
    from: (rows[0]?.playedAt ?? now).toISOString(),
    to: (rows[rows.length - 1]?.playedAt ?? now).toISOString(),
  });

  const baselineWindow = toWindow(baselineRows);
  const currentWindow = toWindow(currentRows);

  // Spec: active-drill passes + badges are scoped to the latest window only.
  const windowFrom = new Date(currentWindow.from).getTime();
  const windowTo = new Date(currentWindow.to).getTime();
  const windowedDrillPasses = input.drillPassDates
    ? input.drillPassDates.filter((date) => {
        const time = date.getTime();
        return Number.isFinite(time) && time >= windowFrom && time <= windowTo;
      }).length
    : Math.max(0, input.drillsPassed ?? 0);

  return {
    eligible: true,
    preliminary,
    matchesCount,
    minRequired,
    race: input.raceFilter ?? "ALL",
    anonymized: anonymize,
    tester: {
      displayName: anonymize ? betaSnapshotAnonymousLabel(input.userId) : realName,
      battleTag: anonymize ? null : input.battleTag?.trim() || null,
      race: dominantRace(input.matches, input.mainRace),
      daysActive,
      matchesAnalyzed: matchesCount,
    },
    baseline: baselineWindow,
    current: currentWindow,
    metrics: [
      buildBetaSnapshotMetric("workersAt5m", baselineWorkers, currentWorkers, false),
      buildBetaSnapshotMetric(
        "supplyBlockBefore6mSec",
        baselineSupply,
        currentSupply,
        true,
      ),
      buildBetaSnapshotMetric("spendingQuotient", baselineSq, currentSq, false),
      buildBetaSnapshotMetric("macroScore", baselineMacro, currentMacro, false),
    ],
    macroRank: {
      baseline: scoreToRankSummary(baselineMacro),
      current: scoreToRankSummary(currentMacro),
    },
    drillsPassed: windowedDrillPasses,
    badgesEarned: currentRows.reduce((sum, row) => sum + Math.max(0, row.badges), 0),
    updatedAt: now.toISOString(),
  };
}

/**
 * `GET /api/v1/profile/beta-snapshot?race=ALL&anonymize=false`
 *
 * Read-only, `requireAuth`. Aggregates only valid 1v1 replays that already have a
 * `deterministicSummary`, sorted ascending by `metadata.playedAt`.
 */
profileRouter.get("/beta-snapshot", requireAuth, async (req, res) => {
  if (!isDbConnected() || !req.user || !mongoose.isValidObjectId(req.user.userId)) {
    res.status(503).json({
      error: "DB_UNAVAILABLE",
      message: "MongoDB connection is required to compute the Beta progress snapshot.",
    });
    return;
  }

  const raceRaw = String(req.query.race ?? "ALL").trim().toLowerCase();
  const raceFilter =
    raceRaw === "terran"
      ? "Terran"
      : raceRaw === "zerg"
        ? "Zerg"
        : raceRaw === "protoss"
          ? "Protoss"
          : "ALL";
  const anonymize = req.query.anonymize === "true" || req.query.anonymize === "1";

  const userId = new mongoose.Types.ObjectId(req.user.userId);
  const user = await UserModel.findById(userId).lean();
  if (!user) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }

  const snapshotNow = new Date();
  // Ascending keeps the true "first games" baseline; the 1000-row cap is far
  // above Closed Beta volume and keeps the `$in` analysis lookup bounded.
  const userMatches = await UserMatchModel.find({ userId })
    .sort({ createdAt: 1 })
    .limit(1000)
    .select("matchId perspectivePlayerSlot preferredLocale")
    .lean();
  const matchIds = userMatches.map((um) => um.matchId);

  const build = (matches: BetaSnapshotMatchRow[]) => {
    // Mongoose materializes an empty `{ remainingGames: 3, history: [] }` stub, so
    // only trust the drill once it actually has a `metricKey`/`title`.
    const activeDrill =
      user.activeDrill?.metricKey && user.activeDrill?.title ? user.activeDrill : null;
    return buildBetaProgressSnapshot({
      userId: req.user!.userId,
      displayName: user.displayName,
      battleTag: user.battleTag ?? null,
      mainRace: user.sc2Profiles?.[0]?.mainRace,
      raceFilter,
      anonymize,
      matches,
      drillPassDates: (activeDrill?.history ?? [])
        .filter((entry) => entry.passed && entry.playedAt)
        .map((entry) => new Date(entry.playedAt)),
      now: snapshotNow,
    });
  };

  if (matchIds.length === 0) {
    res.json(build([]));
    return;
  }

  const [matches, analyses] = await Promise.all([
    MatchModel.find({
      _id: { $in: matchIds },
      parseStatus: "PARSED",
      // The parser rejects team/arcade games before this point; `$ne` also keeps
      // legacy documents that predate `metadata.gameType`.
      "metadata.gameType": { $ne: "custom" },
    })
      .select("metadata.playedAt metadata.gameType players")
      .lean(),
    ReplayAnalysisModel.find({
      matchId: { $in: matchIds },
      deterministicSummary: { $exists: true, $ne: null },
    })
      .select(
        "matchId perspectivePlayerSlot locale status deterministicSummary aiReport.pillar_scores",
      )
      .lean(),
  ]);

  const matchMap = new Map(
    matches.map((match) => [String(match._id), match as unknown as IMatch]),
  );

  const analysisQuality = (analysis: IReplayAnalysis | undefined): number => {
    if (!analysis) return 0;
    let quality = 0;
    if (analysis.deterministicSummary) quality += 8;
    if (analysis.status === "COMPLETED") quality += 2;
    if (analysis.aiReport?.primary_drill?.metric_key) quality += 1;
    return quality;
  };

  const preferredAnalysis = new Map<string, IReplayAnalysis>();
  const bestAnalysis = new Map<string, IReplayAnalysis>();
  for (const raw of analyses) {
    const analysis = raw as unknown as IReplayAnalysis;
    const matchId = String(analysis.matchId);
    preferredAnalysis.set(
      `${matchId}:${analysis.perspectivePlayerSlot}:${analysis.locale}`,
      analysis,
    );
    const key = `${matchId}:${analysis.perspectivePlayerSlot}`;
    const previous = bestAnalysis.get(key);
    if (!previous || analysisQuality(analysis) > analysisQuality(previous)) {
      bestAnalysis.set(key, analysis);
    }
  }

  const pickAnalysis = (
    matchId: string,
    slot: number,
    preferredLocale?: string,
  ): IReplayAnalysis | undefined =>
    preferredAnalysis.get(`${matchId}:${slot}:${preferredLocale ?? "en"}`) ??
    bestAnalysis.get(`${matchId}:${slot}`);

  const rows: BetaSnapshotMatchRow[] = [];
  const seenMatchSlots = new Set<string>();
  for (const userMatch of userMatches) {
    const match = matchMap.get(String(userMatch.matchId));
    if (!match) continue;
    // Re-uploads can create duplicate user-match rows — count each POV once.
    const rowKey = `${String(match._id)}:${userMatch.perspectivePlayerSlot}`;
    if (seenMatchSlots.has(rowKey)) continue;
    const player = match.players.find((entry) => entry.slotId === userMatch.perspectivePlayerSlot);
    if (!player) continue;

    const rawRace = player.race as Race;
    const race: Race = ["Terran", "Zerg", "Protoss", "Random"].includes(rawRace)
      ? rawRace
      : "Random";
    if (raceFilter !== "ALL" && race !== raceFilter) continue;

    const analysis = pickAnalysis(
      String(match._id),
      userMatch.perspectivePlayerSlot,
      userMatch.preferredLocale,
    );
    const summary = analysis?.deterministicSummary;
    if (!summary) continue;

    const metrics = summary.layer2_benchmark_comparison?.metrics ?? {};
    const metricActual = (key: string): number | null => {
      const actual = metrics[key]?.actual;
      return typeof actual === "number" && Number.isFinite(actual) ? actual : null;
    };

    const macroFromSummary =
      summary.estimated_performance_rank?.macro_score ??
      (typeof summary.estimated_performance_rank?.macro_rank?.score_index === "number"
        ? Math.round(summary.estimated_performance_rank.macro_rank.score_index)
        : undefined);
    const macroScore =
      typeof macroFromSummary === "number"
        ? macroFromSummary
        : typeof analysis?.aiReport?.pillar_scores?.macro_economy === "number"
          ? analysis.aiReport.pillar_scores.macro_economy
          : null;

    const sqFromSummary = summary.match_context?.player?.spending_quotient;
    const sq =
      typeof sqFromSummary === "number" && Number.isFinite(sqFromSummary)
        ? sqFromSummary
        : typeof player.spendingQuotient === "number" && Number.isFinite(player.spendingQuotient)
          ? player.spendingQuotient
          : null;

    const parsedPlayedAt = match.metadata.playedAt
      ? new Date(match.metadata.playedAt)
      : snapshotNow;
    seenMatchSlots.add(rowKey);
    rows.push({
      playedAt: Number.isFinite(parsedPlayedAt.getTime()) ? parsedPlayedAt : snapshotNow,
      race,
      sq,
      macroScore,
      workersAt5m: metricActual("workers_at_5m"),
      // Preferred per spec; legacy summaries may only carry the full-match total.
      supplyBlockBefore6mSec:
        metricActual("supply_block_before_6m_sec") ?? metricActual("total_supply_block_sec"),
      badges: Array.isArray(summary.badges) ? summary.badges.length : 0,
    });
  }

  rows.sort((left, right) => left.playedAt.getTime() - right.playedAt.getTime());
  res.json(build(rows));
});
