import {
  ANALYSIS_SCHEMA_VERSION,
  type DrillMetricKey,
  type Locale,
  type MinimapAssetDTO,
} from "@tzp/shared-types";
import { CoachNoteModel } from "../../models/CoachNote.js";
import { MatchModel } from "../../models/Match.js";
import { ReplayAnalysisModel } from "../../models/ReplayAnalysis.js";
import { UserModel } from "../../models/User.js";
import { UserMatchModel } from "../../models/UserMatch.js";
import {
  emitAnalysisCompleted,
  emitAnalysisFailed,
  emitAnalysisProgress,
  emitProfileStatsUpdated,
} from "../../realtime/socket.js";
import { storageAdapter } from "../../storage/storageAdapter.js";
import { computeUserProfileStats } from "../profile/profileStatsService.js";
import {
  callPythonCoachOnly,
  callPythonParseAndCoach,
  mapPythonTelemetryToSeries,
  postValidateAiReport,
} from "./parserClient.js";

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

async function updateUserDrillTracker(params: {
  userId: string;
  userMatchId: string;
  mapName: string;
  matchup: string;
  playedAt: Date;
  metrics: Record<string, { actual: number }>;
  nextDrill: {
    title: string;
    metric_key: DrillMetricKey;
    target_value: number;
    how_to_practice: string;
    next_games_goal: string;
  };
}): Promise<void> {
  const user = await UserModel.findById(params.userId);
  if (!user) return;

  const existing = user.activeDrill;
  const hasValidDrill = Boolean(existing && existing.metricKey && existing.title);
  if (hasValidDrill && existing && existing.remainingGames > 0) {
    const metricVal = params.metrics[existing.metricKey]?.actual;
    if (typeof metricVal === "number") {
      const alreadyLogged = existing.history.some((h) => h.userMatchId === params.userMatchId);
      if (!alreadyLogged) {
        const passed = LOWER_IS_BETTER_DRILLS.has(existing.metricKey)
          ? metricVal <= existing.targetValue
          : metricVal >= existing.targetValue;
        existing.history.push({
          userMatchId: params.userMatchId,
          mapName: params.mapName,
          matchup: params.matchup,
          actualValue: metricVal,
          passed,
          playedAt: params.playedAt,
        });
        existing.remainingGames = Math.max(0, existing.remainingGames - 1);
        await UserModel.updateOne({ _id: user._id }, { $set: { activeDrill: existing } });
        return;
      }
    }
  }

  // Assign fresh 3-game primary drill when none active (or Mongoose default empty stub) or block finished
  if (!hasValidDrill || !existing || existing.remainingGames === 0) {
    const freshDrill = {
      title: params.nextDrill.title,
      metricKey: params.nextDrill.metric_key,
      targetValue: params.nextDrill.target_value,
      howToPractice: params.nextDrill.how_to_practice,
      nextGamesGoal: params.nextDrill.next_games_goal,
      remainingGames: 3,
      history: [],
    };
    await UserModel.updateOne({ _id: user._id }, { $set: { activeDrill: freshDrill } });
  }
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
  const jobKey = `${params.matchId}:${params.perspectiveSlot}:${params.locale}`;
  if (inFlightJobs.has(jobKey)) return;
  inFlightJobs.add(jobKey);

  pendingQueue.push(async () => {
    const startedAt = Date.now();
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

      const resolvedSlot = parseRes.perspective_slot_used;
      const { players, telemetrySeries } = mapPythonTelemetryToSeries(parseRes.parsed);

      await MatchModel.updateOne(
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
      );

      if (userMatch.perspectivePlayerSlot !== resolvedSlot) {
        userMatch.perspectivePlayerSlot = resolvedSlot;
        await userMatch.save();
      }

      // Check if an up-to-date v2.0 analysis already exists unless forceReanalyze is requested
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

        if (existingAnalysis?.aiReport && hasFreshBreakdown) {
          emitAnalysisCompleted(params.userId, {
            userMatchId: params.userMatchId,
            matchId: params.matchId,
            shareId: userMatch.share.shareId,
            locale: params.locale,
            overallGrade: existingAnalysis.aiReport.overall_grade,
            overallScore: existingAnalysis.aiReport.overall_score,
            headlineVerdict: existingAnalysis.aiReport.headline_verdict,
          });
          return;
        }
      }

      // Persist Phase 4 2D Minimap Engagement PNGs via Storage Adapter (R2 or Local Disk)
      const minimapAssets: MinimapAssetDTO[] = [];
      for (const mm of parseRes.minimap_images ?? []) {
        try {
          const pngBuf = Buffer.from(mm.png_base64, "base64");
          const objKey = `minimaps/${match.replayHash}_p${resolvedSlot}_${mm.engagement_id}.png`;
          await storageAdapter.saveBuffer(objKey, pngBuf, "image/png");
          minimapAssets.push({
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
          });
        } catch (mmErr) {
          console.warn("[TZP.GG Worker] Failed to save minimap asset:", mmErr);
        }
      }

      const analysisDoc = await ReplayAnalysisModel.findOneAndUpdate(
        { matchId: match._id, perspectivePlayerSlot: resolvedSlot, locale: params.locale },
        {
          $set: {
            status: "AI_ANALYZING",
            schemaVersion: parseRes.summary.schema_version || ANALYSIS_SCHEMA_VERSION,
            parserVersion: "0.4.0",
            promptVersion: "v2.1-vision-minimap",
            deterministicSummary: parseRes.summary,
            minimapAssets,
            errorMessage: undefined,
          },
        },
        { upsert: true, new: true },
      );

      emitAnalysisProgress(params.userId, {
        userMatchId: params.userMatchId,
        matchId: params.matchId,
        step: "AI_COACHING",
        progressPct: 68,
        message:
          params.locale === "vi"
            ? "AI Coach đang phân tích 2D Minimap & đồng bộ điểm Rank..."
            : "AI Coach is analyzing 2D engagement minimaps & rank benchmarks...",
      });

      const coachRes = await callPythonCoachOnly({
        summary: parseRes.summary,
        locale: params.locale,
        minimapImages: parseRes.minimap_images,
      });

      const detOverall =
        parseRes.summary.estimated_performance_rank?.overall_score ??
        parseRes.summary.estimated_performance_rank?.score_index;
      const validated = postValidateAiReport(
        coachRes.aiReport,
        parseRes.parsed.duration_sec,
        detOverall,
      );
      const latencyMs = Date.now() - startedAt;

      analysisDoc.status = "COMPLETED";
      analysisDoc.schemaVersion = parseRes.summary.schema_version || ANALYSIS_SCHEMA_VERSION;
      analysisDoc.parserVersion = "0.4.0";
      analysisDoc.promptVersion = "v2.1-vision-minimap";
      analysisDoc.modelUsed = coachRes.modelUsed;
      analysisDoc.aiReport = validated.report;
      analysisDoc.minimapAssets = minimapAssets;
      analysisDoc.validationWarnings = [
        ...coachRes.validationWarnings,
        ...validated.warnings,
      ];
      analysisDoc.tokenUsage = {
        inputTokens: coachRes.inputTokens,
        outputTokens: coachRes.outputTokens,
        latencyMs,
      };
      await analysisDoc.save();

      // Seed AI timestamp notes for this userMatch (idempotently)
      await CoachNoteModel.deleteMany({ userMatchId: userMatch._id, authorType: "ai" });
      if (validated.report.key_timestamps.length > 0) {
        await CoachNoteModel.insertMany(
          validated.report.key_timestamps.map((kt) => ({
            userMatchId: userMatch._id,
            matchId: match._id,
            authorType: "ai",
            authorName: "TZP AI Coach",
            timestampSec: kt.timestamp_sec,
            category: kt.category,
            severity: kt.severity,
            title: kt.label,
            body: kt.note,
          })),
        );
      }

      // Update Next 3 Games Drill Tracker
      await updateUserDrillTracker({
        userId: params.userId,
        userMatchId: params.userMatchId,
        mapName: parseRes.parsed.map_name,
        matchup: parseRes.parsed.matchup,
        playedAt: parseRes.parsed.played_at ? new Date(parseRes.parsed.played_at) : new Date(),
        metrics: parseRes.summary.layer2_benchmark_comparison.metrics,
        nextDrill: validated.report.primary_drill,
      });

      emitAnalysisCompleted(params.userId, {
        userMatchId: params.userMatchId,
        matchId: params.matchId,
        shareId: userMatch.share.shareId,
        locale: params.locale,
        overallGrade: validated.report.overall_grade,
        overallScore: validated.report.overall_score,
        headlineVerdict: validated.report.headline_verdict,
        autoOpen: userMatch.source === "local_agent",
      });

      // Real-time Profile & Stats Dashboard update over Socket.io
      computeUserProfileStats(params.userId, { range: 20, race: "ALL" })
        .then((stats) => {
          if (stats) emitProfileStatsUpdated(params.userId, stats);
        })
        .catch(() => {});
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown replay processing error";
      console.error("[TZP.GG Worker] Failed:", msg);
      await MatchModel.updateOne(
        { _id: params.matchId, parseStatus: { $ne: "PARSED" } },
        { $set: { parseStatus: "FAILED", parseError: msg } },
      ).catch(() => {});
      await ReplayAnalysisModel.updateOne(
        {
          matchId: params.matchId,
          perspectivePlayerSlot: params.perspectiveSlot,
          locale: params.locale,
        },
        { $set: { status: "FAILED", errorMessage: msg } },
      ).catch(() => {});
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
