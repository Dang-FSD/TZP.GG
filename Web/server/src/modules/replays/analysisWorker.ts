import {
  ANALYSIS_SCHEMA_VERSION,
  type DrillMetricKey,
  type Locale,
  type MinimapAssetDTO,
} from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { BETA_DAILY_QUOTA_REASON, consumeDailyAiQuota } from "../../middleware/betaGuard.js";
import { MatchModel } from "../../models/Match.js";
import { ReplayAnalysisModel } from "../../models/ReplayAnalysis.js";
import { UserModel } from "../../models/User.js";
import { UserMatchModel } from "../../models/UserMatch.js";
import {
  emitAnalysisCompleted,
  emitAnalysisFailed,
  emitAnalysisProgress,
  emitAnalysisTelemetryReady,
  emitProfileStatsUpdated,
} from "../../realtime/socket.js";
import { storageAdapter } from "../../storage/storageAdapter.js";
import { computeUserProfileStats } from "../profile/profileStatsService.js";
import { STALE_PROCESSING_MS } from "./accessPolicy.js";
import {
  callPythonCoachOnly,
  callPythonParseAndCoach,
  extractIneligibleReplayError,
  formatIneligibleReplayMessage,
  mapPythonTelemetryToSeries,
} from "./parserClient.js";

const CURRENT_PROMPT_VERSION = "v2.2-locale-locked";
const CURRENT_PARSER_VERSION = "0.4.0";

const LOWER_IS_BETTER_DRILLS = new Set<DrillMetricKey>([
  "supply_block_before_6m_sec",
  "total_supply_block_sec",
  "avg_unspent_minerals_early",
]);

/** Bounded in-process concurrency queue so batch-scanning 15+ replays never overwhelms parser/Gemini. */
const MAX_CONCURRENT_JOBS = 2;
const inFlightJobs = new Set<string>();
const pendingQueue: Array<() => Promise<void>> = [];
let activeWorkers = 0;

function pumpJobQueue(): void {
  while (activeWorkers < MAX_CONCURRENT_JOBS && pendingQueue.length > 0) {
    const next = pendingQueue.shift();
    if (!next) break;
    activeWorkers += 1;
    void next().finally(() => {
      activeWorkers = Math.max(0, activeWorkers - 1);
      pumpJobQueue();
    });
  }
}

const STALE_JOB_ERROR_MESSAGE =
  "Processing timed out (stale over 10 minutes) — the job was likely interrupted by a server restart. You can re-analyze this match. / Xử lý quá hạn (treo quá 10 phút) — tiến trình có thể đã bị gián đoạn khi server khởi động lại. Bạn có thể phân tích lại trận này.";

/**
 * Startup orphan sweep (SRV-R05): jobs still QUEUED/PARSING/AI_ANALYZING (or
 * stuck at PARSED_READY) untouched for over 10 minutes belonged to a worker
 * that died with the previous process. Mark them FAILED so upload-init /
 * re-analyze can drive them again instead of deduplicating forever.
 */
export async function sweepOrphanedProcessingJobs(): Promise<{
  matches: number;
  analyses: number;
}> {
  if (!isDbConnected()) return { matches: 0, analyses: 0 };
  const cutoff = new Date(Date.now() - STALE_PROCESSING_MS);
  const [matchRes, analysisRes] = await Promise.all([
    MatchModel.updateMany(
      { parseStatus: { $in: ["QUEUED", "PARSING"] }, updatedAt: { $lt: cutoff } },
      { $set: { parseStatus: "FAILED", parseError: STALE_JOB_ERROR_MESSAGE } },
    ),
    ReplayAnalysisModel.updateMany(
      {
        status: { $in: ["QUEUED", "AI_ANALYZING", "PARSED_READY"] },
        errorMessage: { $ne: BETA_DAILY_QUOTA_REASON },
        updatedAt: { $lt: cutoff },
      },
      { $set: { status: "FAILED", errorMessage: STALE_JOB_ERROR_MESSAGE } },
    ),
  ]);
  const matches = matchRes.modifiedCount ?? 0;
  const analyses = analysisRes.modifiedCount ?? 0;
  if (matches > 0 || analyses > 0) {
    console.warn(
      `[TZP.GG Worker] Orphaned-job sweep recovered ${matches} match(es) and ${analyses} analysis(es) stuck over 10 minutes.`,
    );
  }
  return { matches, analyses };
}

let orphanSweepAttempts = 0;
function scheduleOrphanSweepOnStartup(): void {
  // This module loads (via replayRoutes) before the DB connection finishes in
  // bootstrap(), so retry briefly until MongoDB is reachable.
  const timer = setTimeout(() => {
    if (!isDbConnected()) {
      orphanSweepAttempts += 1;
      if (orphanSweepAttempts < 6) scheduleOrphanSweepOnStartup();
      return;
    }
    void sweepOrphanedProcessingJobs().catch((err) => {
      console.warn(
        "[TZP.GG Worker] Orphaned-job sweep failed:",
        err instanceof Error ? err.message : err,
      );
    });
  }, 2000);
  timer.unref?.();
}
scheduleOrphanSweepOnStartup();

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  );
}

/** Upsert an analysis, retrying once when a concurrent writer wins the insert race. */
async function upsertAnalysisWithRetry(
  filter: Record<string, unknown>,
  update: Record<string, unknown>,
) {
  try {
    return await ReplayAnalysisModel.findOneAndUpdate(filter, update, {
      upsert: true,
      new: true,
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      return ReplayAnalysisModel.findOneAndUpdate(filter, update, {
        upsert: true,
        new: true,
      });
    }
    throw err;
  }
}

type DrillOutcome = { passed: boolean; actualValue?: number };

async function updateUserDrillTracker(params: {
  userId: string;
  userMatchId: string;
  mapName: string;
  matchup: string;
  playedAt: Date;
  metrics: Record<string, { actual: number }>;
  nextDrill?: {
    title: string;
    metric_key: DrillMetricKey;
    target_value: number;
    how_to_practice: string;
    next_games_goal: string;
  };
}): Promise<DrillOutcome> {
  // Atomic update (invariant #3): read only to decide, then a conditional
  // findOneAndUpdate with $push + $inc so concurrent completions can never
  // overwrite each other's drill progress with a stale whole-object $set.
  const user = await UserModel.findById(params.userId).lean();
  if (!user) return { passed: false };

  const existing = user.activeDrill as
    | {
        metricKey?: DrillMetricKey;
        title?: string;
        targetValue?: number;
        remainingGames?: number;
        history?: Array<{ userMatchId: string }>;
      }
    | undefined;
  const hasValidDrill = Boolean(existing?.metricKey && existing?.title);

  if (hasValidDrill && existing && (existing.remainingGames ?? 0) > 0) {
    const metricVal = params.metrics[existing.metricKey!]?.actual;
    if (typeof metricVal !== "number") return { passed: false };
    if ((existing.history ?? []).some((h) => h.userMatchId === params.userMatchId)) {
      return { passed: false, actualValue: metricVal };
    }
    const passed = LOWER_IS_BETTER_DRILLS.has(existing.metricKey!)
      ? metricVal <= (existing.targetValue ?? 0)
      : metricVal >= (existing.targetValue ?? 0);
    const updated = await UserModel.findOneAndUpdate(
      {
        _id: user._id,
        "activeDrill.metricKey": existing.metricKey,
        "activeDrill.title": existing.title,
        "activeDrill.remainingGames": { $gt: 0 },
        "activeDrill.history.userMatchId": { $ne: params.userMatchId },
      },
      {
        $push: {
          "activeDrill.history": {
            userMatchId: params.userMatchId,
            mapName: params.mapName,
            matchup: params.matchup,
            actualValue: metricVal,
            passed,
            playedAt: params.playedAt,
          },
        },
        $inc: { "activeDrill.remainingGames": -1 },
      },
      { new: true },
    );
    if (updated) return { passed, actualValue: metricVal };

    // Lost the race (already logged by a twin job, or the drill rotated):
    // re-read once and only fall through when no valid drill remains.
    const refreshed = await UserModel.findById(params.userId).lean();
    const refreshedDrill = refreshed?.activeDrill as typeof existing;
    if (
      refreshedDrill?.history?.some((h) => h.userMatchId === params.userMatchId) ||
      (refreshedDrill?.metricKey && refreshedDrill?.title && (refreshedDrill.remainingGames ?? 0) > 0)
    ) {
      return { passed: false, actualValue: metricVal };
    }
  }

  if (!params.nextDrill) {
    return { passed: false };
  }

  // Assign a fresh 3-game drill only while no valid drill is active (or the
  // previous block just finished) — again via a conditional atomic update.
  const freshDrill = {
    title: params.nextDrill.title,
    metricKey: params.nextDrill.metric_key,
    targetValue: params.nextDrill.target_value,
    howToPractice: params.nextDrill.how_to_practice,
    nextGamesGoal: params.nextDrill.next_games_goal,
    remainingGames: 3,
    history: [],
  };
  await UserModel.findOneAndUpdate(
    {
      _id: user._id,
      $or: [
        { "activeDrill.metricKey": { $exists: false } },
        { "activeDrill.metricKey": null },
        { "activeDrill.title": { $exists: false } },
        { "activeDrill.title": null },
        { "activeDrill.remainingGames": { $lte: 0 } },
      ],
    },
    { $set: { activeDrill: freshDrill } },
    { new: true },
  );
  return { passed: false };
}

/**
 * Lightweight In-Process Async Worker (No Redis / BullMQ for Phase 2 Solo MVP).
 * Tracks all state transitions on MongoDB (`Match.parseStatus` & `ReplayAnalysis.status`)
 * and streams live progress updates over Socket.io.
 */
export function enqueueReplayProcessing(params: {
  userId: string;
  userMatchId: string;
  matchId: string;
  perspectiveSlot: 1 | 2;
  playerNameHint?: string;
  locale: Locale;
  forceReanalyze?: boolean;
}): void {
  // One in-flight job per userMatch (SRV-R02): vi/en jobs for the same
  // userMatch must never run in parallel and clobber each other.
  const jobKey = params.userMatchId;
  if (inFlightJobs.has(jobKey)) return;
  inFlightJobs.add(jobKey);

  pendingQueue.push(async () => {
    const startedAt = Date.now();
    let resolvedSlot: 1 | 2 = params.perspectiveSlot;
    try {
      const userMatch = await UserMatchModel.findById(params.userMatchId);
      const match = await MatchModel.findById(params.matchId);
      if (!userMatch || !match) return;

      emitAnalysisProgress(params.userId, {
        userMatchId: params.userMatchId,
        matchId: params.matchId,
        step: "PARSING",
        progressPct: 25,
        message:
          params.locale === "vi"
            ? "Đang giải mã file .SC2Replay (chuẩn 22.4 loops/s)..."
            : "Decoding .SC2Replay binary (22.4 loops/s Faster speed)...",
      });

      await MatchModel.updateOne({ _id: match._id }, { $set: { parseStatus: "PARSING" } });

      const replayBuffer = await storageAdapter.readBuffer(match.r2ObjectKey);
      const parseRes = await callPythonParseAndCoach({
        buffer: replayBuffer,
        filename: `${match.replayHash}.SC2Replay`,
        perspectiveSlot: params.perspectiveSlot,
        playerName: params.playerNameHint,
        locale: params.locale,
        runAi: false,
      });

      resolvedSlot = parseRes.perspective_slot_used;
      const { players, telemetrySeries } = mapPythonTelemetryToSeries(parseRes.parsed);

      // PHASE 1 — Deterministic Fast-Pass (~1s):
      // Persist Match telemetry + PARSED_READY deterministicSummary in parallel & emit immediately!
      const [_, analysisDoc] = await Promise.all([
        MatchModel.updateOne(
          { _id: match._id },
          {
            $set: {
              parserEngine: parseRes.parsed.parser_engine,
              parseStatus: "PARSED",
              parseError: undefined,
              metadata: {
                playedAt: parseRes.parsed.played_at ? new Date(parseRes.parsed.played_at) : new Date(),
                mapName: parseRes.parsed.map_name,
                gameVersion: parseRes.parsed.game_version,
                durationSec: parseRes.parsed.duration_sec,
                matchup: parseRes.parsed.matchup,
                gameType: "1v1",
                region: parseRes.parsed.region || "US",
              },
              players,
              telemetrySeries,
            },
          },
        ),
        (async () => {
          if (userMatch.perspectivePlayerSlot !== resolvedSlot) {
            await UserMatchModel.updateOne(
              { _id: userMatch._id },
              { $set: { perspectivePlayerSlot: resolvedSlot } },
            );
            userMatch.perspectivePlayerSlot = resolvedSlot;
          }
          if (!params.forceReanalyze) {
            const existingAnalysis = await ReplayAnalysisModel.findOne({
              matchId: match._id,
              perspectivePlayerSlot: resolvedSlot,
              locale: params.locale,
              status: "COMPLETED",
            });
            const existingVer = parseFloat(
              existingAnalysis?.schemaVersion ??
                existingAnalysis?.deterministicSummary?.schema_version ??
                "1.0",
            );
            const hasFreshBreakdown =
              existingVer >= parseFloat(ANALYSIS_SCHEMA_VERSION) &&
              Boolean(existingAnalysis?.deterministicSummary?.estimated_performance_rank?.macro_rank) &&
              Boolean(existingAnalysis?.deterministicSummary?.estimated_performance_rank?.micro_rank);
            if (
              existingAnalysis?.aiReport &&
              existingAnalysis.promptVersion === CURRENT_PROMPT_VERSION &&
              hasFreshBreakdown
            ) {
              return existingAnalysis;
            }
          }
          return upsertAnalysisWithRetry(
            { matchId: match._id, perspectivePlayerSlot: resolvedSlot, locale: params.locale },
            {
              $set: {
                status: "PARSED_READY",
                schemaVersion: parseRes.summary.schema_version || ANALYSIS_SCHEMA_VERSION,
                parserVersion: CURRENT_PARSER_VERSION,
                promptVersion: CURRENT_PROMPT_VERSION,
                deterministicSummary: parseRes.summary,
                errorMessage: undefined,
              },
            },
          );
        })(),
      ]);

      // Instant cache hit path when fresh COMPLETED v2.0 report already exists
      if (!params.forceReanalyze && analysisDoc.status === "COMPLETED" && analysisDoc.aiReport) {
        emitAnalysisCompleted(params.userId, {
          userMatchId: params.userMatchId,
          matchId: params.matchId,
          shareId: userMatch.share.shareId,
          locale: params.locale,
          overallGrade: analysisDoc.aiReport.overall_grade,
          overallScore: analysisDoc.aiReport.overall_score,
          headlineVerdict: analysisDoc.aiReport.headline_verdict,
          autoOpen: userMatch.source === "local_agent",
        });
        return;
      }

      const estRank = parseRes.summary.estimated_performance_rank;
      const overallScoreFast = estRank?.overall_score ?? estRank?.score_index ?? 50;
      const macroScoreFast = estRank?.macro_score ?? overallScoreFast;
      const microScoreFast = estRank?.micro_score ?? overallScoreFast;

      // 2D Minimap Storage Upload ALWAYS runs (deterministic Pillow render — 0 Gemini cost)
      const minimapUploadPromise = Promise.all(
        (parseRes.minimap_images ?? []).map(async (mm): Promise<MinimapAssetDTO | null> => {
          try {
            const pngBuf = Buffer.from(mm.png_base64, "base64");
            const objKey = `minimaps/${match.replayHash}_p${resolvedSlot}_${mm.engagement_id}.png`;
            await storageAdapter.saveBuffer(objKey, pngBuf, "image/png");
            return {
              engagementId: mm.engagement_id,
              timestampSec: mm.timestamp_sec,
              endSec: mm.end_sec,
              objectKey: objKey,
              imageUrl: `/api/v1/replays/${String(match._id)}/minimap/${encodeURIComponent(mm.engagement_id)}?slot=${resolvedSlot}`,
              tradeRatio: mm.trade_ratio,
              playerLostValue: mm.player_lost_value,
              opponentLostValue: mm.opponent_lost_value,
              topUnitsLost: mm.top_units_lost ?? [],
              locationHint: mm.location_hint ?? "",
            };
          } catch (mmErr) {
            console.warn("[TZP.GG Worker] Failed to save minimap asset:", mmErr);
            return null;
          }
        }),
      );

      // PHASE 2 Quota Guard: atomic per-user UTC daily Gemini limit.
      // Phase 1 (deterministic 3-layer analysis, 2D minimaps, and active drill evaluation)
      // ALWAYS completes even when the daily Gemini cap is reached.
      const quota = await consumeDailyAiQuota(params.userId);
      if (!quota.allowed) {
        const savedMinimaps = await minimapUploadPromise;
        const minimapAssets = savedMinimaps.filter((m): m is MinimapAssetDTO => m !== null);
        const quotaDoc = await upsertAnalysisWithRetry(
          {
            matchId: match._id,
            perspectivePlayerSlot: resolvedSlot,
            locale: params.locale,
          },
          {
            $set: {
              status: "PARSED_READY",
              schemaVersion: parseRes.summary.schema_version || ANALYSIS_SCHEMA_VERSION,
              parserVersion: CURRENT_PARSER_VERSION,
              promptVersion: CURRENT_PROMPT_VERSION,
              deterministicSummary: parseRes.summary,
              minimapAssets,
              validationWarnings: [BETA_DAILY_QUOTA_REASON],
              errorMessage: BETA_DAILY_QUOTA_REASON,
            },
          },
        );

        const drillOutcome = await updateUserDrillTracker({
          userId: params.userId,
          userMatchId: params.userMatchId,
          mapName: parseRes.parsed.map_name,
          matchup: parseRes.parsed.matchup,
          playedAt: parseRes.parsed.played_at ? new Date(parseRes.parsed.played_at) : new Date(),
          metrics: parseRes.summary.layer2_benchmark_comparison.metrics,
        });
        if (drillOutcome.passed && quotaDoc) {
          await ReplayAnalysisModel.updateOne(
            {
              _id: quotaDoc._id,
              "deterministicSummary.badges.code": { $ne: "DRILL_PASSED" },
            },
            {
              $push: {
                "deterministicSummary.badges": {
                  code: "DRILL_PASSED",
                  value: drillOutcome.actualValue ?? 1,
                },
              },
            },
          ).catch((badgeErr) => {
            console.warn(
              "[TZP.GG Worker] Failed to attach DRILL_PASSED badge:",
              badgeErr instanceof Error ? badgeErr.message : badgeErr,
            );
          });
        }

        console.log(
          `[TZP.GG Worker] Daily AI quota reached (${quota.used}/${quota.limit}) for user ${params.userId} — saved deterministic analysis & 2D minimaps without Gemini.`,
        );

        emitAnalysisTelemetryReady(params.userId, {
          userMatchId: params.userMatchId,
          matchId: params.matchId,
          shareId: userMatch.share.shareId,
          locale: params.locale,
          mapName: parseRes.parsed.map_name,
          matchup: parseRes.parsed.matchup,
          overallScore: overallScoreFast,
          macroScore: macroScoreFast,
          microScore: microScoreFast,
          autoOpen: userMatch.source === "local_agent",
        });

        const freshUserMatch = await UserMatchModel.findById(params.userMatchId)
          .select("preferredLocale")
          .lean()
          .catch(() => null);
        computeUserProfileStats(params.userId, {
          range: 20,
          race: "ALL",
          locale: freshUserMatch?.preferredLocale ?? params.locale,
        })
          .then((stats) => {
            if (stats) emitProfileStatsUpdated(params.userId, stats);
          })
          .catch((statsErr) => {
            console.warn(
              "[TZP.GG Worker] Failed to recompute profile stats after quota-skipped parse:",
              statsErr instanceof Error ? statsErr.message : statsErr,
            );
          });
        return;
      }

      // Immediately notify client so Match Detail opens with 3 Rank Badges + ECharts in ~1–2s!
      emitAnalysisTelemetryReady(params.userId, {
        userMatchId: params.userMatchId,
        matchId: params.matchId,
        shareId: userMatch.share.shareId,
        locale: params.locale,
        mapName: parseRes.parsed.map_name,
        matchup: parseRes.parsed.matchup,
        overallScore: overallScoreFast,
        macroScore: macroScoreFast,
        microScore: microScoreFast,
        autoOpen: userMatch.source === "local_agent",
      });

      emitAnalysisProgress(params.userId, {
        userMatchId: params.userMatchId,
        matchId: params.matchId,
        step: "AI_COACHING",
        progressPct: 68,
        message:
          params.locale === "vi"
            ? "Chỉ số & biểu đồ đã sẵn sàng — AI Coach đang phân tích sâu & dựng bản đồ 2D..."
            : "Charts & ranks ready — AI Coach is analyzing deeply & preparing 2D minimaps...",
      });

      // PHASE 2 — Parallel 2D Minimap Storage Upload + Gemini Multimodal Coach Fill
      const [savedMinimaps, coachRes] = await Promise.all([
        minimapUploadPromise,
        callPythonCoachOnly({
          summary: parseRes.summary,
          locale: params.locale,
          minimapImages: parseRes.minimap_images,
        }),
      ]);
      const minimapAssets = savedMinimaps.filter((m): m is MinimapAssetDTO => m !== null);

      const latencyMs = Date.now() - startedAt;
      // The Python coach already post-validates; persisting goes straight
      // through one atomic findOneAndUpdate instead of holding a Mongoose
      // document across the 10-45s Gemini call and calling .save() (SRV-R03).
      // AI notes are derived at read time from aiReport.key_timestamps, so no
      // CoachNote rows are written here anymore (SRV-L05).
      const completedDoc = await upsertAnalysisWithRetry(
        {
          matchId: match._id,
          perspectivePlayerSlot: resolvedSlot,
          locale: params.locale,
        },
        {
          $set: {
            status: "COMPLETED",
            schemaVersion: parseRes.summary.schema_version || ANALYSIS_SCHEMA_VERSION,
            parserVersion: CURRENT_PARSER_VERSION,
            promptVersion: CURRENT_PROMPT_VERSION,
            deterministicSummary: parseRes.summary,
            modelUsed: coachRes.modelUsed,
            aiReport: coachRes.aiReport,
            minimapAssets,
            validationWarnings: coachRes.validationWarnings,
            tokenUsage: {
              inputTokens: coachRes.inputTokens,
              outputTokens: coachRes.outputTokens,
              latencyMs,
            },
            errorMessage: undefined,
          },
        },
      );

      // Update Next 3 Games Drill Tracker (atomic) and award DRILL_PASSED.
      const drillOutcome = await updateUserDrillTracker({
        userId: params.userId,
        userMatchId: params.userMatchId,
        mapName: parseRes.parsed.map_name,
        matchup: parseRes.parsed.matchup,
        playedAt: parseRes.parsed.played_at ? new Date(parseRes.parsed.played_at) : new Date(),
        metrics: parseRes.summary.layer2_benchmark_comparison.metrics,
        nextDrill: coachRes.aiReport.primary_drill,
      });
      if (drillOutcome.passed && completedDoc) {
        await ReplayAnalysisModel.updateOne(
          {
            _id: completedDoc._id,
            "deterministicSummary.badges.code": { $ne: "DRILL_PASSED" },
          },
          {
            $push: {
              "deterministicSummary.badges": {
                code: "DRILL_PASSED",
                value: drillOutcome.actualValue ?? 1,
              },
            },
          },
        ).catch((badgeErr) => {
          console.warn(
            "[TZP.GG Worker] Failed to attach DRILL_PASSED badge:",
            badgeErr instanceof Error ? badgeErr.message : badgeErr,
          );
        });
      }

      emitAnalysisCompleted(params.userId, {
        userMatchId: params.userMatchId,
        matchId: params.matchId,
        shareId: userMatch.share.shareId,
        locale: params.locale,
        overallGrade: coachRes.aiReport.overall_grade,
        overallScore: coachRes.aiReport.overall_score,
        headlineVerdict: coachRes.aiReport.headline_verdict,
        autoOpen: userMatch.source === "local_agent",
      });

      // Real-time Profile & Stats Dashboard update over Socket.io, using the
      // locale the user is actually viewing (`preferredLocale`).
      const freshUserMatch = await UserMatchModel.findById(params.userMatchId)
        .select("preferredLocale")
        .lean()
        .catch((statsErr) => {
          console.warn(
            "[TZP.GG Worker] Failed to read preferredLocale for profile stats:",
            statsErr instanceof Error ? statsErr.message : statsErr,
          );
          return null;
        });
      computeUserProfileStats(params.userId, {
        range: 20,
        race: "ALL",
        locale: freshUserMatch?.preferredLocale ?? params.locale,
      })
        .then((stats) => {
          if (stats) emitProfileStatsUpdated(params.userId, stats);
        })
        .catch((statsErr) => {
          console.warn(
            "[TZP.GG Worker] Failed to recompute profile stats after completion:",
            statsErr instanceof Error ? statsErr.message : statsErr,
          );
        });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown replay processing error";
      const ineligible = extractIneligibleReplayError(err);

      if (ineligible) {
        const skipMarker = `[SKIPPED:${ineligible.code}] ${ineligible.detailMessage}`;
        const friendlyMsg = formatIneligibleReplayMessage(ineligible, params.locale);
        const umDoc = await UserMatchModel.findById(params.userMatchId)
          .select("source")
          .lean()
          .catch(() => null);

        await MatchModel.updateOne(
          { _id: params.matchId, parseStatus: { $ne: "PARSED" } },
          { $set: { parseStatus: "FAILED", parseError: skipMarker } },
        ).catch(() => undefined);

        if (umDoc?.source === "local_agent") {
          console.log(
            `[TZP.GG Worker] Skipped ineligible local_agent replay (${ineligible.code}): ${ineligible.detailMessage}`,
          );
          await Promise.all([
            UserMatchModel.deleteOne({ _id: params.userMatchId }).catch(() => undefined),
            ReplayAnalysisModel.deleteMany({ matchId: params.matchId }).catch(() => undefined),
          ]);
          return;
        }

        await ReplayAnalysisModel.updateOne(
          {
            matchId: params.matchId,
            perspectivePlayerSlot: resolvedSlot,
            locale: params.locale,
          },
          { $set: { status: "FAILED", errorMessage: friendlyMsg } },
        ).catch(() => undefined);

        emitAnalysisFailed(params.userId, {
          userMatchId: params.userMatchId,
          matchId: params.matchId,
          errorCode: ineligible.code,
          userMessage: friendlyMsg,
        });
        return;
      }

      console.error("[TZP.GG Worker] Failed:", msg);
      await MatchModel.updateOne(
        { _id: params.matchId, parseStatus: { $ne: "PARSED" } },
        { $set: { parseStatus: "FAILED", parseError: msg } },
      ).catch((markErr) => {
        console.warn(
          `[TZP.GG Worker] Failed to mark match ${params.matchId} FAILED:`,
          markErr instanceof Error ? markErr.message : markErr,
        );
      });
      // Use the slot resolved by the parser (SRV-R01): failing the originally
      // requested slot would strand the real slot-2 analysis at PARSED_READY.
      await ReplayAnalysisModel.updateOne(
        {
          matchId: params.matchId,
          perspectivePlayerSlot: resolvedSlot,
          locale: params.locale,
        },
        { $set: { status: "FAILED", errorMessage: msg } },
      ).catch((markErr) => {
        console.warn(
          `[TZP.GG Worker] Failed to mark analysis FAILED (match ${params.matchId}, slot ${resolvedSlot}, locale ${params.locale}):`,
          markErr instanceof Error ? markErr.message : markErr,
        );
      });
      emitAnalysisFailed(params.userId, {
        userMatchId: params.userMatchId,
        matchId: params.matchId,
        errorCode: "PROCESSING_FAILED",
        userMessage: msg,
      });
    } finally {
      inFlightJobs.delete(jobKey);
    }
  });
  pumpJobQueue();
}
