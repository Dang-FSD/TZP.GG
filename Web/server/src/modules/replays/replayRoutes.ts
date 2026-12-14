import { Router } from "express";
import mongoose from "mongoose";
import { nanoid } from "nanoid";
import { z } from "zod";
import {
  ANALYSIS_SCHEMA_VERSION,
  CreateCoachNoteInputSchema,
  LocaleSchema,
  UpdateShareInputSchema,
  type CoachNoteDTO,
  type MatchDetailResponseDTO,
  type MatchListItemDTO,
} from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { env } from "../../config/env.js";
import {
  BETA_DAILY_QUOTA_REASON,
  consumeDailyAiQuota,
  requireBetaAccess,
} from "../../middleware/betaGuard.js";
import { replayActionRateLimiter } from "../../middleware/rateLimit.js";
import { CoachNoteModel } from "../../models/CoachNote.js";
import { MatchModel, type IMatch } from "../../models/Match.js";
import { ReplayAnalysisModel, type IReplayAnalysis } from "../../models/ReplayAnalysis.js";
import { UserModel } from "../../models/User.js";
import { UserMatchModel, type IUserMatch } from "../../models/UserMatch.js";
import { emitNoteCreated, emitNoteDeleted } from "../../realtime/socket.js";
import { storageAdapter } from "../../storage/storageAdapter.js";
import { optionalAuth, requireAuth, requireUserOrAgentUpload } from "../auth/authMiddleware.js";
import { getDemoMatchDetail } from "../demo/demoMatchData.js";
import {
  canDownloadSharedReplay,
  canViewMinimap,
  canViewSharedMatch,
  evaluateUploadDeduplication,
  isProcessingStale,
  STALE_PROCESSING_MS,
} from "./accessPolicy.js";
import { enqueueReplayProcessing } from "./analysisWorker.js";
import {
  callPythonCoachOnly,
  callPythonParseAndCoach,
  ensureParserReachable,
  extractIneligibleReplayError,
  formatIneligibleReplayMessage,
  type PythonMinimapImage,
} from "./parserClient.js";

export const replayRouter = Router();
const CURRENT_AI_PROMPT_VERSION = "v2.2-locale-locked";

const UploadInitSchema = z.object({
  replayHash: z.string().regex(/^[a-f0-9]{64}$/i, "replayHash must be a valid SHA-256 hex digest"),
  fileSizeBytes: z.number().int().min(512).max(25 * 1024 * 1024),
  perspectiveSlot: z.union([z.literal(1), z.literal(2)]).default(1),
  playerName: z.string().trim().min(1).max(64).optional(),
  locale: LocaleSchema.default("en"),
  source: z.enum(["manual_web", "local_agent"]).default("manual_web"),
});

/** Strip `[CLAN]` / `<CLAN>` tags and `#12345` BattleTag suffixes, then lowercase. */
export function normalizeCharacterName(name: string): string {
  return name
    .replace(/<[^>]*>/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/#\d+\s*$/, "")
    .trim()
    .toLowerCase();
}

export const cleanPlayerName = normalizeCharacterName;

/**
 * Resolve the viewer's POV slot from the parsed `Match.players` by normalized
 * character name (exact match first, then substring), falling back to the
 * client-supplied slot when the name is absent or unknown.
 */
export function resolveSlotFromMatchPlayers(
  players: Array<{ slotId: 1 | 2; name: string }> | undefined | null,
  playerName: string | undefined | null,
  fallbackSlot: 1 | 2 = 1,
): 1 | 2 {
  if (!players?.length || !playerName?.trim()) return fallbackSlot;
  const needle = normalizeCharacterName(playerName);
  if (!needle) return fallbackSlot;
  const exact = players.find((p) => normalizeCharacterName(p.name) === needle);
  if (exact) return exact.slotId;
  const partial = players.find(
    (p) =>
      normalizeCharacterName(p.name).includes(needle) ||
      needle.includes(normalizeCharacterName(p.name)),
  );
  return partial ? partial.slotId : fallbackSlot;
}

export const resolvePerspectiveSlotFromPlayers = resolveSlotFromMatchPlayers;

export function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  );
}

/**
 * findOne → create, retrying the read when a concurrent writer wins the
 * unique-index race (E11000) instead of surfacing HTTP 500 (SRV-R04).
 */
export async function findOrCreate(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: { findOne(filter: Record<string, unknown>): PromiseLike<any>; create(doc: Record<string, unknown>): PromiseLike<any> },
  filter: Record<string, unknown>,
  createDoc: Record<string, unknown>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  const existing = await model.findOne(filter);
  if (existing) return existing;
  try {
    return await model.create(createDoc);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      const raced = await model.findOne(filter);
      if (raced) return raced;
    }
    throw err;
  }
}

/** Upsert a per-(match, slot, locale) analysis, re-reading on an E11000 race. */
export async function upsertAnalysis(
  filter: Record<string, unknown>,
  update: Record<string, unknown>,
): Promise<IReplayAnalysis | null> {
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

/** Empty token usage (`{}` from legacy docs) serializes as `null`, never `{}`. */
export function serializeTokenUsage(
  tokenUsage: IReplayAnalysis["tokenUsage"],
): { inputTokens: number; outputTokens: number; latencyMs?: number } | null {
  if (!tokenUsage) return null;
  const input = typeof tokenUsage.inputTokens === "number" ? tokenUsage.inputTokens : undefined;
  const output =
    typeof tokenUsage.outputTokens === "number" ? tokenUsage.outputTokens : undefined;
  if (input === undefined && output === undefined) return null;
  return {
    inputTokens: input ?? 0,
    outputTokens: output ?? 0,
    ...(typeof tokenUsage.latencyMs === "number" ? { latencyMs: tokenUsage.latencyMs } : {}),
  };
}

function scoreToGrade(score: number): string {
  if (score >= 90) return "S";
  if (score >= 80) return "A";
  if (score >= 68) return "B";
  if (score >= 55) return "C";
  if (score >= 42) return "D";
  return "F";
}

function serializeNote(doc: {
  _id: unknown;
  userMatchId: unknown;
  matchId: unknown;
  authorType: "ai" | "coach" | "player";
  authorName: string;
  timestampSec: number;
  category: CoachNoteDTO["category"];
  severity: CoachNoteDTO["severity"];
  title: string;
  body: string;
  linkedFaultId?: string;
  createdAt: Date;
}): CoachNoteDTO {
  return {
    id: String(doc._id),
    userMatchId: String(doc.userMatchId),
    matchId: String(doc.matchId),
    authorType: doc.authorType,
    authorName: doc.authorName,
    timestampSec: doc.timestampSec,
    category: doc.category,
    severity: doc.severity,
    title: doc.title,
    body: doc.body,
    linkedFaultId: doc.linkedFaultId ?? null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export function isAnalysisStale(analysis: IReplayAnalysis | null): boolean {
  if (!analysis) return false;
  if (analysis.status === "QUEUED" || analysis.status === "AI_ANALYZING") return false;
  if (analysis.promptVersion !== CURRENT_AI_PROMPT_VERSION) return true;
  const rawVer =
    analysis.schemaVersion ?? analysis.deterministicSummary?.schema_version ?? "1.0";
  const parsedVer = parseFloat(rawVer);
  if (Number.isNaN(parsedVer) || parsedVer < parseFloat(ANALYSIS_SCHEMA_VERSION)) {
    return true;
  }
  const est = analysis.deterministicSummary?.estimated_performance_rank;
  if (!est?.overall_rank || !est?.macro_rank || !est?.micro_rank) {
    return true;
  }
  if (
    typeof est.macro_score !== "number" ||
    typeof est.micro_score !== "number" ||
    typeof est.overall_score !== "number"
  ) {
    return true;
  }
  if (est.macro_rank.reason === est.micro_rank.reason) {
    return true;
  }
  return false;
}

function toAbsoluteImageUrl(url: string): string {
  if (!url || /^(https?:|data:)/i.test(url)) return url;
  const base = env.PUBLIC_API_URL?.replace(/\/$/, "");
  if (!base) return url;
  return `${base}${url.startsWith("/") ? url : `/${url}`}`;
}

export function isQuotaSkippedAnalysis(
  analysis:
    | Partial<Pick<IReplayAnalysis, "errorMessage" | "validationWarnings">>
    | null
    | undefined,
): boolean {
  if (!analysis) return false;
  if (analysis.errorMessage === BETA_DAILY_QUOTA_REASON) return true;
  return (
    Array.isArray(analysis.validationWarnings) &&
    analysis.validationWarnings.includes(BETA_DAILY_QUOTA_REASON)
  );
}

export function serializeDetail(
  userMatch: IUserMatch,
  match: IMatch,
  analysis: IReplayAnalysis | null,
  notes: CoachNoteDTO[],
  options: { localizing?: boolean; localeFallback?: boolean; processing?: boolean } = {},
): MatchDetailResponseDTO {
  const stale = isAnalysisStale(analysis);
  const quotaSkipped = isQuotaSkippedAnalysis(analysis);
  const coachSkippedReason = quotaSkipped ? BETA_DAILY_QUOTA_REASON : null;
  return {
    isDemo: false,
    needsReanalysis: stale,
    userMatch: {
      id: String(userMatch._id),
      userId: String(userMatch.userId),
      matchId: String(userMatch.matchId),
      perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
      preferredLocale: userMatch.preferredLocale,
      source: userMatch.source,
      share: userMatch.share,
      createdAt: userMatch.createdAt.toISOString(),
    },
    match: {
      id: String(match._id),
      replayHash: match.replayHash,
      r2ObjectKey: match.r2ObjectKey,
      fileSizeBytes: match.fileSizeBytes,
      parserEngine: match.parserEngine,
      parseStatus: match.parseStatus,
      parseError: match.parseError ?? null,
      metadata: {
        playedAt: match.metadata.playedAt.toISOString(),
        mapName: match.metadata.mapName,
        gameVersion: match.metadata.gameVersion,
        durationSec: match.metadata.durationSec,
        matchup: match.metadata.matchup,
        gameType: match.metadata.gameType,
        region: match.metadata.region,
      },
      players: match.players,
      telemetrySeries: match.telemetrySeries,
      createdAt: match.createdAt.toISOString(),
    },
    analysis: analysis
      ? {
          id: String(analysis._id),
          matchId: String(analysis.matchId),
          perspectivePlayerSlot: analysis.perspectivePlayerSlot,
          locale: analysis.locale,
          status: analysis.status,
          schemaVersion:
            analysis.schemaVersion ?? analysis.deterministicSummary?.schema_version ?? "1.0",
          modelUsed: analysis.modelUsed ?? null,
          deterministicSummary: analysis.deterministicSummary ?? null,
          aiReport: analysis.aiReport ?? null,
          minimapAssets: (analysis.minimapAssets ?? []).map((asset) => ({
            ...asset,
            imageUrl: toAbsoluteImageUrl(asset.imageUrl),
          })),
          validationWarnings: analysis.validationWarnings ?? [],
          tokenUsage: serializeTokenUsage(analysis.tokenUsage),
          errorMessage: quotaSkipped ? null : (analysis.errorMessage ?? null),
          coachSkippedReason,
        }
      : null,
    notes,
    processing:
      options.processing ??
      (analysis
        ? !quotaSkipped && ["QUEUED", "PARSED_READY", "AI_ANALYZING"].includes(analysis.status)
        : false),
    localizing: options.localizing ?? false,
    localeFallback: options.localeFallback ?? false,
    coachSkippedReason,
    betaDailyAiLimit: env.BETA_DAILY_AI_LIMIT,
  };
}

const FAULT_NOTE_CATEGORY: Record<string, CoachNoteDTO["category"]> = {
  EARLY_SUPPLY_BLOCK: "supply",
  WORKER_IDLE_GAP: "macro",
  RESOURCE_FLOAT_SPIKE: "macro",
  LATE_EXPANSION: "decision",
  MACRO_MECHANIC_DROP: "macro",
};

/**
 * Derived AI notes (SRV-L05): `TZP AI COACH` notes are generated at read time
 * from the `aiReport.key_timestamps` of the exact locale being viewed (stable
 * id `ai-<analysisId>-<i>`), falling back to the deterministic root faults
 * while the AI report is not ready yet. Legacy DB rows with
 * `authorType: "ai"` are ignored entirely; hand-written player/coach notes
 * are kept 100% untouched.
 */
export function serializeLocalizedNotes(
  userMatch: IUserMatch,
  match: IMatch,
  analysis: IReplayAnalysis | null,
  rawNotes: Array<{
    _id: unknown;
    userMatchId: unknown;
    matchId: unknown;
    authorType: "ai" | "coach" | "player";
    authorName: string;
    timestampSec: number;
    category: CoachNoteDTO["category"];
    severity: CoachNoteDTO["severity"];
    title: string;
    body: string;
    linkedFaultId?: string;
    createdAt: Date;
  }>,
): CoachNoteDTO[] {
  const manualNotes = rawNotes
    .filter((note) => note.authorType !== "ai")
    .map(serializeNote);
  if (!analysis) return manualNotes;

  const faults =
    analysis.deterministicSummary?.layer3_snowball_analysis?.earliest_root_faults ?? [];
  const timestamps = analysis.aiReport?.key_timestamps;
  const derivedNotes: CoachNoteDTO[] = [];

  if (timestamps?.length) {
    timestamps.forEach((item, index) => {
      const linkedFault = faults.find(
        (fault) => Math.abs(fault.start_sec - item.timestamp_sec) <= 15,
      );
      derivedNotes.push(
        serializeNote({
          _id: `ai-${String(analysis._id)}-${index}`,
          userMatchId: userMatch._id,
          matchId: match._id,
          authorType: "ai",
          authorName: "TZP AI Coach",
          timestampSec: item.timestamp_sec,
          category: item.category,
          severity: item.severity,
          title: item.label,
          body: item.note,
          linkedFaultId: linkedFault?.fault_id,
          createdAt: analysis.updatedAt,
        }),
      );
    });
  } else if (faults.length) {
    faults.forEach((fault, index) => {
      derivedNotes.push(
        serializeNote({
          _id: `ai-${String(analysis._id)}-${index}`,
          userMatchId: userMatch._id,
          matchId: match._id,
          authorType: "ai",
          authorName: "TZP AI Coach",
          timestampSec: fault.start_sec,
          category: FAULT_NOTE_CATEGORY[fault.fault_type] ?? "macro",
          severity: fault.severity_score >= 85 ? "critical" : "warning",
          title: fault.fault_type,
          body: fault.context,
          linkedFaultId: fault.fault_id,
          createdAt: analysis.updatedAt,
        }),
      );
    });
  }

  return [...manualNotes, ...derivedNotes].sort(
    (left, right) => left.timestampSec - right.timestampSec,
  );
}

const localeGenerationJobs = new Map<string, Promise<IReplayAnalysis | null>>();

async function generateLocalizedAnalysis(
  userMatch: IUserMatch,
  locale: "vi" | "en",
): Promise<IReplayAnalysis | null> {
  const key = `${String(userMatch.matchId)}:${userMatch.perspectivePlayerSlot}:${locale}`;
  const existing = await ReplayAnalysisModel.findOne({
    matchId: userMatch.matchId,
    perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
    locale,
    status: "COMPLETED",
  });
  if (
    existing?.aiReport &&
    existing.promptVersion === CURRENT_AI_PROMPT_VERSION &&
    !isAnalysisStale(existing)
  ) {
    return existing;
  }

  const pending = localeGenerationJobs.get(key);
  if (pending) return pending;

  const job = (async () => {
    const match = await MatchModel.findById(userMatch.matchId);
    if (!match) return null;
    const requestedSlot = userMatch.perspectivePlayerSlot;

    // SRV-L01: never copy the other locale's summary. Re-parse the stored
    // .SC2Replay purely deterministically in the target locale first; only
    // when the file is unavailable fall back to the stored summary (flagged).
    let summary: IReplayAnalysis["deterministicSummary"];
    let targetSlot: 1 | 2 = requestedSlot;
    let minimapImages: PythonMinimapImage[] = [];
    let storedAssets: IReplayAnalysis["minimapAssets"] = [];
    let usedStoredSummary = false;

    try {
      const replayBuffer = await storageAdapter.readBuffer(match.r2ObjectKey);
      const parseRes = await callPythonParseAndCoach({
        buffer: replayBuffer,
        filename: `${match.replayHash}.SC2Replay`,
        perspectiveSlot: requestedSlot,
        playerName: match.players.find((p) => p.slotId === requestedSlot)?.name,
        locale,
        runAi: false,
      });
      summary = parseRes.summary;
      targetSlot = parseRes.perspective_slot_used;
      minimapImages = parseRes.minimap_images ?? [];
      if (targetSlot !== requestedSlot) {
        await UserMatchModel.updateOne(
          { _id: userMatch._id },
          { $set: { perspectivePlayerSlot: targetSlot } },
        ).catch((slotErr) => {
          console.warn(
            "[TZP.GG Replays] Failed to correct perspective slot during localized re-parse:",
            slotErr instanceof Error ? slotErr.message : slotErr,
          );
        });
        userMatch.perspectivePlayerSlot = targetSlot;
      }
    } catch (parseErr) {
      console.warn(
        `[TZP.GG Replays] Deterministic re-parse for locale ${locale} failed; falling back to the stored summary:`,
        parseErr instanceof Error ? parseErr.message : parseErr,
      );
      const sourceAnalysis = await ReplayAnalysisModel.findOne({
        matchId: userMatch.matchId,
        perspectivePlayerSlot: requestedSlot,
        deterministicSummary: { $exists: true },
      }).sort({ updatedAt: -1 });
      if (!sourceAnalysis?.deterministicSummary) return null;
      summary = sourceAnalysis.deterministicSummary;
      storedAssets = sourceAnalysis.minimapAssets ?? [];
      usedStoredSummary = true;
    }
    if (!summary) return null;

    await upsertAnalysis(
      { matchId: userMatch.matchId, perspectivePlayerSlot: targetSlot, locale },
      {
        $set: {
          status: "AI_ANALYZING",
          schemaVersion: summary.schema_version || ANALYSIS_SCHEMA_VERSION,
          parserVersion: "0.4.0",
          promptVersion: CURRENT_AI_PROMPT_VERSION,
          deterministicSummary: summary,
          errorMessage: undefined,
        },
      },
    );

    // Persist re-rendered (target-locale) minimaps and derive their assets;
    // on the stored-summary fallback the existing assets are kept as-is.
    const persistMinimapImages = async () => {
      if (usedStoredSummary) return storedAssets;
      const saved = await Promise.all(
        minimapImages.slice(0, 2).map(async (mm) => {
          try {
            const objKey = `minimaps/${match.replayHash}_p${targetSlot}_${mm.engagement_id}.png`;
            await storageAdapter.saveBuffer(objKey, Buffer.from(mm.png_base64, "base64"), "image/png");
            return {
              engagementId: mm.engagement_id,
              timestampSec: mm.timestamp_sec,
              endSec: mm.end_sec,
              objectKey: objKey,
              imageUrl: `/api/v1/replays/${String(match._id)}/minimap/${encodeURIComponent(mm.engagement_id)}?slot=${targetSlot}`,
              tradeRatio: mm.trade_ratio,
              playerLostValue: mm.player_lost_value,
              opponentLostValue: mm.opponent_lost_value,
              topUnitsLost: mm.top_units_lost ?? [],
              locationHint: mm.location_hint ?? "",
            };
          } catch (saveErr) {
            console.warn(
              `[TZP.GG Replays] Could not store re-rendered minimap ${mm.engagement_id}:`,
              saveErr instanceof Error ? saveErr.message : saveErr,
            );
            return null;
          }
        }),
      );
      return saved.filter((asset) => asset !== null);
    };

    try {
      const quota = await consumeDailyAiQuota(String(userMatch.userId));
      if (!quota.allowed) {
        const minimapAssets = await persistMinimapImages().catch(() => storedAssets);
        return upsertAnalysis(
          { matchId: userMatch.matchId, perspectivePlayerSlot: targetSlot, locale },
          {
            $set: {
              status: "PARSED_READY",
              schemaVersion: summary.schema_version || ANALYSIS_SCHEMA_VERSION,
              parserVersion: "0.4.0",
              promptVersion: CURRENT_AI_PROMPT_VERSION,
              deterministicSummary: summary,
              minimapAssets,
              validationWarnings: [BETA_DAILY_QUOTA_REASON],
              errorMessage: BETA_DAILY_QUOTA_REASON,
            },
          },
        );
      }

      if (usedStoredSummary) {
        const loaded = await Promise.all(
          storedAssets.slice(0, 2).map(async (asset): Promise<PythonMinimapImage | null> => {
            try {
              const image = await storageAdapter.readBuffer(asset.objectKey);
              return {
                engagement_id: asset.engagementId,
                timestamp_sec: asset.timestampSec,
                end_sec: asset.endSec,
                png_base64: image.toString("base64"),
                trade_ratio: asset.tradeRatio,
                player_lost_value: asset.playerLostValue,
                opponent_lost_value: asset.opponentLostValue,
                top_units_lost: asset.topUnitsLost ?? [],
                location_hint: asset.locationHint ?? "",
              };
            } catch (err) {
              console.warn(
                `[TZP.GG Replays] Could not load minimap ${asset.engagementId} for locale generation:`,
                err instanceof Error ? err.message : err,
              );
              return null;
            }
          }),
        );
        minimapImages = loaded.filter((image): image is PythonMinimapImage => image !== null);
      }

      const coachRes = await callPythonCoachOnly({
        summary,
        locale,
        minimapImages,
      });
      const minimapAssets = await persistMinimapImages();
      return upsertAnalysis(
        { matchId: userMatch.matchId, perspectivePlayerSlot: targetSlot, locale },
        {
          $set: {
            status: "COMPLETED",
            schemaVersion: summary.schema_version || ANALYSIS_SCHEMA_VERSION,
            parserVersion: "0.4.0",
            promptVersion: CURRENT_AI_PROMPT_VERSION,
            deterministicSummary: summary,
            minimapAssets,
            modelUsed: coachRes.modelUsed,
            aiReport: coachRes.aiReport,
            validationWarnings: usedStoredSummary
              ? [
                  ...coachRes.validationWarnings,
                  "Replay file unavailable in storage; reused the stored deterministic summary for this locale. / Không tải được file replay trong kho lưu trữ; đã dùng lại tóm tắt định lượng đã lưu cho ngôn ngữ này.",
                ]
              : coachRes.validationWarnings,
            tokenUsage: {
              inputTokens: coachRes.inputTokens,
              outputTokens: coachRes.outputTokens,
            },
            errorMessage: undefined,
          },
        },
      );
    } catch (err) {
      // SRV-L03: Gemini failure must never 502 the reader. Persist the
      // deterministic summary in the target locale as PARSED_READY with a
      // bilingual warning and let the caller serve it immediately.
      const coachErrorMessage =
        locale === "vi"
          ? "AI Coach chưa tạo được báo cáo tiếng Việt (Gemini lỗi/hết quota) — đang hiển thị tóm tắt định lượng đúng ngôn ngữ. / AI Coach could not generate the Vietnamese report (Gemini error/quota) — showing the deterministic summary in the correct language."
          : "AI Coach could not generate the English report (Gemini error/quota) — showing the deterministic summary in the correct language. / AI Coach chưa tạo được báo cáo tiếng Anh (Gemini lỗi/hết quota) — đang hiển thị tóm tắt định lượng đúng ngôn ngữ.";
      console.warn(
        `[TZP.GG Replays] Gemini locale generation failed (${locale}); saving PARSED_READY deterministic summary:`,
        err instanceof Error ? err.message : err,
      );
      const minimapAssets = await persistMinimapImages().catch(() => storedAssets);
      return upsertAnalysis(
        { matchId: userMatch.matchId, perspectivePlayerSlot: targetSlot, locale },
        {
          $set: {
            status: "PARSED_READY",
            schemaVersion: summary.schema_version || ANALYSIS_SCHEMA_VERSION,
            parserVersion: "0.4.0",
            promptVersion: CURRENT_AI_PROMPT_VERSION,
            deterministicSummary: summary,
            minimapAssets,
            errorMessage: coachErrorMessage,
          },
        },
      );
    }
  })();

  localeGenerationJobs.set(key, job);
  try {
    return await job;
  } finally {
    if (localeGenerationJobs.get(key) === job) localeGenerationJobs.delete(key);
  }
}

function isAnalysisReadyForLocale(analysis: IReplayAnalysis | null): boolean {
  return Boolean(
    analysis &&
      analysis.status === "COMPLETED" &&
      analysis.aiReport &&
      analysis.promptVersion === CURRENT_AI_PROMPT_VERSION &&
      !isAnalysisStale(analysis),
  );
}

async function findBestAnalysis(
  matchId: unknown,
  slot: 1 | 2,
  locale: "vi" | "en",
): Promise<IReplayAnalysis | null> {
  const analyses = (await ReplayAnalysisModel.find({
    matchId,
    perspectivePlayerSlot: slot,
  })
    .sort({ updatedAt: -1 })
    .lean()) as unknown as IReplayAnalysis[];
  if (!analyses.length) return null;
  const rank = (a: IReplayAnalysis): number => {
    if (isAnalysisReadyForLocale(a)) return 3;
    if (a.status === "PARSED_READY" && a.deterministicSummary) return 2;
    if (a.deterministicSummary || a.aiReport) return 1;
    return 0;
  };
  const sorted = [...analyses].sort((a, b) => {
    const byRank = rank(b) - rank(a);
    if (byRank !== 0) return byRank;
    // Same quality: prefer the requested locale, then the freshest document
    // (the query is already sorted by updatedAt desc, so locale wins ties).
    const aLocaleAdvant = a.locale === locale ? 1 : 0;
    const bLocaleAdvant = b.locale === locale ? 1 : 0;
    return bLocaleAdvant - aLocaleAdvant;
  });
  return sorted[0] ?? null;
}

async function isMatchActivelyProcessing(match: IMatch, slot: 1 | 2): Promise<boolean> {
  if (
    ["QUEUED", "PARSING"].includes(match.parseStatus) &&
    !isProcessingStale({ status: match.parseStatus, updatedAt: match.updatedAt })
  ) {
    return true;
  }
  const latest = (await ReplayAnalysisModel.findOne({
    matchId: match._id,
    perspectivePlayerSlot: slot,
  })
    .sort({ updatedAt: -1 })
    .select("status updatedAt errorMessage validationWarnings")
    .lean()) as unknown as {
    status: string;
    updatedAt: Date;
    errorMessage?: string;
    validationWarnings?: string[];
  } | null;
  if (isQuotaSkippedAnalysis(latest)) {
    return false;
  }
  return Boolean(
    latest &&
      ["QUEUED", "AI_ANALYZING", "PARSED_READY"].includes(latest.status) &&
      !isProcessingStale({ status: latest.status, updatedAt: latest.updatedAt }),
  );
}

function kickLocalizedGeneration(userMatch: IUserMatch, locale: "vi" | "en"): boolean {
  const key = `${String(userMatch.matchId)}:${userMatch.perspectivePlayerSlot}:${locale}`;
  if (localeGenerationJobs.has(key)) return true;
  void generateLocalizedAnalysis(userMatch, locale).catch((err) => {
    console.warn(
      `[TZP.GG Replays] Background localized generation failed (${key}):`,
      err instanceof Error ? err.message : err,
    );
  });
  return true;
}

type ResolvedLocaleAnalysis = {
  analysis: IReplayAnalysis | null;
  localizing: boolean;
  localeFallback: boolean;
  processing: boolean;
};

/**
 * Serve the best available analysis for `locale` without ever blocking on
 * Gemini (SRV-L02/L03): return a ready doc instantly, respect an actively
 * running worker (10-minute stale threshold), serve a fresh PARSED_READY
 * deterministic summary after a Gemini failure instead of retrying on every
 * read, and otherwise kick the deduplicated background localization job.
 */
async function resolveAnalysisForLocale(
  userMatch: IUserMatch,
  match: IMatch,
  locale: "vi" | "en",
  opts: { enqueueWorkerIfNoAnalysis: boolean; userIdForEnqueue?: string },
): Promise<ResolvedLocaleAnalysis> {
  const slot = userMatch.perspectivePlayerSlot;
  const requested = await ReplayAnalysisModel.findOne({
    matchId: match._id,
    perspectivePlayerSlot: slot,
    locale,
  });
  if (isAnalysisReadyForLocale(requested)) {
    return { analysis: requested, localizing: false, localeFallback: false, processing: false };
  }
  if (requested?.deterministicSummary && isQuotaSkippedAnalysis(requested)) {
    return { analysis: requested, localizing: false, localeFallback: false, processing: false };
  }

  const best = await findBestAnalysis(match._id, slot, locale);

  if (await isMatchActivelyProcessing(match, slot)) {
    const key = `${String(match._id)}:${slot}:${locale}`;
    return {
      analysis: best,
      localizing: localeGenerationJobs.has(key),
      localeFallback: best ? best.locale !== locale : false,
      processing: true,
    };
  }

  // Deterministic summary already prepared in this locale (e.g. Gemini
  // failed moments ago and we saved PARSED_READY): serve it, do not re-bill
  // Gemini on every GET. Once it turns stale (>10 min) we retry in background.
  if (
    requested?.deterministicSummary &&
    (requested.status === "PARSED_READY" || requested.status === "FAILED") &&
    !isProcessingStale({ status: "AI_ANALYZING", updatedAt: requested.updatedAt })
  ) {
    return { analysis: requested, localizing: false, localeFallback: false, processing: false };
  }

  if (!best && opts.enqueueWorkerIfNoAnalysis && opts.userIdForEnqueue) {
    const queued = await upsertAnalysis(
      { matchId: match._id, perspectivePlayerSlot: slot, locale },
      { $set: { status: "QUEUED", errorMessage: undefined } },
    );
    enqueueReplayProcessing({
      userId: opts.userIdForEnqueue,
      userMatchId: String(userMatch._id),
      matchId: String(match._id),
      perspectiveSlot: slot,
      playerNameHint: match.players.find((p) => p.slotId === slot)?.name,
      locale,
    });
    return { analysis: queued, localizing: false, localeFallback: false, processing: true };
  }

  kickLocalizedGeneration(userMatch, locale);
  return {
    analysis: best,
    localizing: true,
    localeFallback: best ? best.locale !== locale : false,
    processing: true,
  };
}

/** 1. SHA-256 Deduplication + Independent `user_matches` Creation + Presigned PUT URL */
replayRouter.post(
  "/replays/upload-init",
  replayActionRateLimiter,
  requireUserOrAgentUpload,
  requireBetaAccess,
  async (req, res) => {
  if (!isDbConnected()) {
    res.status(503).json({
      error: "DB_UNAVAILABLE",
      message: "MongoDB is not connected. Start MongoDB (`docker compose up -d mongodb`) to upload replays.",
    });
    return;
  }

  const parsed = UploadInitSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  const { replayHash, fileSizeBytes, perspectiveSlot, playerName, locale, source } = parsed.data;
  const userId = req.user!.userId;
  const now = new Date();
  const objectKey = `replays/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${replayHash}.SC2Replay`;

  // findOrCreate absorbs the batch-upload E11000 race on the replayHash
  // unique index instead of surfacing HTTP 500 (SRV-R04).
  const existingMatch = await MatchModel.findOne({ replayHash });
  const permanentSkip =
    existingMatch?.parseStatus === "FAILED"
      ? extractIneligibleReplayError(existingMatch.parseError)
      : null;

  // If this binary SHA-256 was already deterministically rejected as TOO_SHORT (<60s)
  // or NOT_1V1, immediately short-circuit automated folder scans without re-uploading!
  if (existingMatch && permanentSkip && source === "local_agent") {
    await UserMatchModel.deleteMany({
      userId,
      matchId: existingMatch._id,
      source: "local_agent",
    }).catch(() => undefined);
    res.status(200).json({
      deduplicated: true,
      needsUpload: false,
      instantCacheHit: true,
      needsProcess: false,
      skippedIneligible: permanentSkip.code,
      matchId: String(existingMatch._id),
      userMatchId: String(existingMatch._id),
      shareId: "skipped",
      storageMode: storageAdapter.mode,
    });
    return;
  }

  const match = (existingMatch ??
    (await findOrCreate(MatchModel, { replayHash }, {
      replayHash,
      r2ObjectKey: objectKey,
      fileSizeBytes,
      parseStatus: "UPLOADING",
    }))) as IMatch;
  let needsUpload = false;
  if (!existingMatch) {
    needsUpload = true;
  } else if (
    match.parseStatus === "UPLOADING" ||
    match.parseStatus === "FAILED" ||
    ((match.parseStatus === "QUEUED" || match.parseStatus === "PARSING") &&
      isProcessingStale({ status: match.parseStatus, updatedAt: match.updatedAt }))
  ) {
    needsUpload = true;
  }

  // When the match is already parsed, the viewer's slot is derived from
  // `Match.players` by normalized character name — never guessed.
  const resolvedSlot = resolveSlotFromMatchPlayers(
    match.players,
    playerName,
    perspectiveSlot,
  );

  // Always create or retrieve an independent UserMatch document for THIS user
  let userMatch = (await findOrCreate(
    UserMatchModel,
    { userId, matchId: match._id },
    {
      userId,
      matchId: match._id,
      perspectivePlayerSlot: resolvedSlot,
      preferredLocale: locale,
      source,
      share: {
        shareId: nanoid(10),
        visibility: "unlisted",
        allowReplayDownload: true,
      },
    },
  )) as IUserMatch;
  // Atomic locale/slot alignment (no read-modify-save across async calls).
  await UserMatchModel.updateOne(
    { _id: userMatch._id },
    {
      $set: {
        preferredLocale: locale,
        ...(userMatch.perspectivePlayerSlot !== resolvedSlot
          ? { perspectivePlayerSlot: resolvedSlot }
          : {}),
      },
    },
  );
  userMatch.preferredLocale = locale;
  userMatch.perspectivePlayerSlot = resolvedSlot;

  // Check if an UP-TO-DATE v2.0 COMPLETED analysis exists -> Instant Cache Hit!
  const existingAnalysis = await ReplayAnalysisModel.findOne({
    matchId: match._id,
    perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
    locale,
    status: "COMPLETED",
  });

  const dedup = evaluateUploadDeduplication({
    matchExists: !needsUpload,
    parseStatus: match.parseStatus,
    hasCompletedAnalysisForSlotAndLocale: Boolean(
      existingAnalysis?.aiReport && !isAnalysisStale(existingAnalysis),
    ),
    isStaleProcessing: isProcessingStale({
      status: match.parseStatus,
      updatedAt: match.updatedAt,
    }),
  });

  if (dedup.instantCacheHit) {
    res.status(200).json({
      deduplicated: true,
      needsUpload: false,
      instantCacheHit: true,
      needsProcess: false,
      matchId: String(match._id),
      userMatchId: String(userMatch._id),
      shareId: userMatch.share.shareId,
      storageMode: storageAdapter.mode,
    });
    return;
  }

  const uploadUrl = needsUpload ? await storageAdapter.getPresignedPutUrl(match.r2ObjectKey) : null;
  res.status(201).json({
    deduplicated: dedup.deduplicated,
    needsUpload,
    instantCacheHit: false,
    needsProcess: true,
    matchId: String(match._id),
    userMatchId: String(userMatch._id),
    shareId: userMatch.share.shareId,
    uploadUrl,
    storageMode: storageAdapter.mode,
  });
});

/** 2. Trigger Asynchronous In-Process Worker (Parse -> 3-Layer -> Gemini Coach) */
replayRouter.post(
  "/replays/:userMatchId/process",
  requireUserOrAgentUpload,
  requireBetaAccess,
  async (req, res) => {
  if (!isDbConnected()) {
    res.status(503).json({
      error: "DB_UNAVAILABLE",
      message: "MongoDB is not connected. Cannot process replay.",
    });
    return;
  }

  if (!mongoose.isValidObjectId(req.params.userMatchId)) {
    res.status(400).json({ error: "INVALID_ID", message: "Invalid userMatchId." });
    return;
  }

  const userMatch = await UserMatchModel.findOne({
    _id: req.params.userMatchId,
    userId: req.user!.userId,
  });
  if (!userMatch) {
    res.status(404).json({ error: "USER_MATCH_NOT_FOUND" });
    return;
  }

  const localeParse = LocaleSchema.safeParse(req.body?.locale ?? userMatch.preferredLocale);
  const locale = localeParse.success ? localeParse.data : "en";

  const existingMatchDoc = await MatchModel.findById(userMatch.matchId)
    .select("parseStatus parseError")
    .lean();
  const knownIneligible =
    existingMatchDoc?.parseStatus === "FAILED"
      ? extractIneligibleReplayError(existingMatchDoc.parseError)
      : null;
  if (knownIneligible && !req.body?.forceReanalyze) {
    if (userMatch.source === "local_agent") {
      await UserMatchModel.deleteOne({ _id: userMatch._id }).catch(() => undefined);
    }
    res.status(422).json({
      error: knownIneligible.code,
      message: formatIneligibleReplayMessage(knownIneligible, locale),
    });
    return;
  }

  const parserHealth = await ensureParserReachable();
  if (!parserHealth.reachable) {
    const errMsg =
      locale === "vi"
        ? `Dịch vụ giải mã Replay (Python parser-service tại ${parserHealth.url}) đang tắt hoặc không phản hồi. Hãy khởi động Web/parser-service rồi quét lại.`
        : `Python parser-service at ${parserHealth.url} is offline or unreachable. Start Web/parser-service and retry the scan.`;
    console.warn(
      `[TZP.GG Replay] Rejecting /process (503 PARSER_UNAVAILABLE): ${parserHealth.reason ?? errMsg}`,
    );
    await MatchModel.updateOne(
      { _id: userMatch.matchId, parseStatus: { $in: ["UPLOADING", "QUEUED", "FAILED"] } },
      { $set: { parseStatus: "FAILED", parseError: parserHealth.reason ?? errMsg } },
    ).catch(() => undefined);
    res.status(503).json({
      error: "PARSER_UNAVAILABLE",
      message: errMsg,
      details: parserHealth.reason,
    });
    return;
  }

  let playerNameHint =
    typeof req.body?.playerName === "string" && req.body.playerName.trim()
      ? req.body.playerName.trim()
      : req.user!.sc2CharacterName;
  if (!playerNameHint && mongoose.isValidObjectId(req.user!.userId)) {
    const uDoc = await UserModel.findById(req.user!.userId).lean();
    playerNameHint = uDoc?.sc2Profiles?.[0]?.characterName || uDoc?.sc2CharacterName || "";
  }

  await MatchModel.updateOne(
    { _id: userMatch.matchId, parseStatus: { $in: ["UPLOADING", "FAILED"] } },
    { $set: { parseStatus: "QUEUED" } },
  );

  enqueueReplayProcessing({
    userId: req.user!.userId,
    userMatchId: String(userMatch._id),
    matchId: String(userMatch.matchId),
    perspectiveSlot: userMatch.perspectivePlayerSlot,
    playerNameHint,
    locale,
    forceReanalyze: Boolean(req.body?.forceReanalyze),
  });

  res.status(202).json({
    status: "QUEUED",
    userMatchId: String(userMatch._id),
    matchId: String(userMatch.matchId),
    locale,
  });
});

/** 2b. Force Re-analyze an existing match with the latest schema v2.0 & AI Coach prompt */
replayRouter.post(
  "/replays/:matchId/reanalyze",
  replayActionRateLimiter,
  requireAuth,
  requireBetaAccess,
  async (req, res) => {
  if (req.params.matchId === "demo-user-match-tvt" || req.params.matchId === "demo-match-tvt") {
    const loc = req.body?.locale === "vi" ? "vi" : "en";
    res.status(200).json({ status: "COMPLETED", isDemo: true, detail: getDemoMatchDetail(loc) });
    return;
  }

  if (!isDbConnected()) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }

  const rawId = String(req.params.matchId || "");
  if (!mongoose.isValidObjectId(rawId)) {
    res.status(400).json({ error: "INVALID_MATCH_ID" });
    return;
  }

  // Accept either userMatchId (from /matches/:userMatchId) or underlying matchId
  let userMatch = await UserMatchModel.findOne({ _id: rawId, userId: req.user!.userId });
  if (!userMatch) {
    userMatch = await UserMatchModel.findOne({ matchId: rawId, userId: req.user!.userId });
  }
  if (!userMatch) {
    res.status(404).json({ error: "USER_MATCH_NOT_FOUND" });
    return;
  }

  const match = await MatchModel.findById(userMatch.matchId);
  if (!match) {
    res.status(404).json({ error: "MATCH_NOT_FOUND" });
    return;
  }

  const localeParse = LocaleSchema.safeParse(req.body?.locale ?? userMatch.preferredLocale);
  const locale = localeParse.success ? localeParse.data : "en";
  const playerNameHint =
    typeof req.body?.playerName === "string" && req.body.playerName.trim()
      ? req.body.playerName.trim()
      : req.user!.sc2CharacterName;

  // Mark stale EVERY locale of this match+slot (SRV-L04): the requested one
  // is re-queued for the worker right away; the other keeps its content for
  // display but loses its fresh promptVersion so the next read re-localizes
  // it in the background instead of serving a stale COMPLETED cache forever.
  const otherLocale = locale === "vi" ? "en" : "vi";
  await upsertAnalysis(
    {
      matchId: match._id,
      perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
      locale,
    },
    {
      $set: {
        status: "QUEUED",
        errorMessage: undefined,
      },
    },
  );
  await ReplayAnalysisModel.updateOne(
    {
      matchId: match._id,
      perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
      locale: otherLocale,
    },
    { $set: { promptVersion: "stale-reanalyze" } },
  );
  await UserMatchModel.updateOne(
    { _id: userMatch._id },
    { $set: { preferredLocale: locale } },
  );

  enqueueReplayProcessing({
    userId: req.user!.userId,
    userMatchId: String(userMatch._id),
    matchId: String(match._id),
    perspectiveSlot: userMatch.perspectivePlayerSlot,
    playerNameHint,
    locale,
    forceReanalyze: true,
  });

  res.status(202).json({
    status: "QUEUED",
    reanalyzing: true,
    userMatchId: String(userMatch._id),
    matchId: String(match._id),
    locale,
  });
});

/** 3. List User's Match History */
replayRouter.get("/replays", requireAuth, async (req, res) => {
  if (!isDbConnected()) {
    res.json({ items: [], total: 0 });
    return;
  }

  const userMatches = await UserMatchModel.find({ userId: req.user!.userId })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  const matchIds = userMatches.map((um) => um.matchId);
  const [matches, analyses] = await Promise.all([
    MatchModel.find({ _id: { $in: matchIds } })
      .select("-telemetrySeries")
      .lean(),
    ReplayAnalysisModel.find({ matchId: { $in: matchIds } })
      .select(
        "matchId perspectivePlayerSlot locale status aiReport.overall_grade aiReport.overall_score deterministicSummary.estimated_performance_rank.overall_score deterministicSummary.layer1_archetype.player_archetype",
      )
      .lean(),
  ]);
  const matchMap = new Map(matches.map((m) => [String(m._id), m]));
  const analysisMap = new Map(
    analyses.map((a) => [`${String(a.matchId)}:${a.perspectivePlayerSlot}:${a.locale}`, a]),
  );

  const items: MatchListItemDTO[] = [];
  for (const um of userMatches) {
    const m = matchMap.get(String(um.matchId));
    if (!m) continue;
    const targetPlayer = m.players.find((p) => p.slotId === um.perspectivePlayerSlot) ?? m.players[0];
    const oppPlayer = m.players.find((p) => p.slotId !== um.perspectivePlayerSlot) ?? m.players[1];
    const analysis =
      analysisMap.get(`${String(m._id)}:${um.perspectivePlayerSlot}:${um.preferredLocale}`) ??
      analysisMap.get(`${String(m._id)}:${um.perspectivePlayerSlot}:vi`) ??
      analysisMap.get(`${String(m._id)}:${um.perspectivePlayerSlot}:en`);

    items.push({
      userMatchId: String(um._id),
      matchId: String(m._id),
      shareId: um.share.shareId,
      mapName: m.metadata.mapName,
      matchup: m.metadata.matchup,
      durationSec: m.metadata.durationSec,
      playedAt: m.metadata.playedAt.toISOString(),
      playerName: targetPlayer?.name ?? "Player 1",
      playerRace: targetPlayer?.race ?? "Random",
      opponentName: oppPlayer?.name ?? "Player 2",
      opponentRace: oppPlayer?.race ?? "Random",
      result: targetPlayer?.result ?? "Unknown",
      spendingQuotient: targetPlayer?.spendingQuotient ?? 0,
      apm: targetPlayer?.apm ?? 0,
      // PARSED_READY (AI pending/failed) still shows the deterministic score.
      overallGrade:
        analysis?.aiReport?.overall_grade ??
        (typeof analysis?.deterministicSummary?.estimated_performance_rank?.overall_score ===
        "number"
          ? scoreToGrade(
              analysis.deterministicSummary.estimated_performance_rank.overall_score,
            )
          : null),
      overallScore:
        analysis?.aiReport?.overall_score ??
        analysis?.deterministicSummary?.estimated_performance_rank?.overall_score ??
        null,
      archetype: analysis?.deterministicSummary?.layer1_archetype.player_archetype ?? null,
      status: analysis?.status ?? m.parseStatus,
    });
  }

  // Newest played first (metadata.playedAt), regardless of upload order.
  items.sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  res.json({ items, total: items.length });
});

/** 4. Get Match Detail (with optional bilingual switch via ?locale=vi|en) */
replayRouter.get("/replays/:userMatchId", requireAuth, async (req, res) => {
  if (req.params.userMatchId === "demo-user-match-tvt") {
    const loc = req.query.locale === "vi" ? "vi" : "en";
    res.json(getDemoMatchDetail(loc));
    return;
  }

  if (!isDbConnected()) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }

  if (!mongoose.isValidObjectId(req.params.userMatchId)) {
    res.status(400).json({ error: "INVALID_ID", message: "Invalid userMatchId." });
    return;
  }

  const userMatch = await UserMatchModel.findOne({
    _id: req.params.userMatchId,
    userId: req.user!.userId,
  });
  if (!userMatch) {
    res.status(404).json({ error: "USER_MATCH_NOT_FOUND" });
    return;
  }

  const match = await MatchModel.findById(userMatch.matchId);
  if (!match) {
    res.status(404).json({ error: "MATCH_NOT_FOUND" });
    return;
  }

  const localeParse = req.query.locale === undefined
    ? { success: true as const, data: userMatch.preferredLocale }
    : LocaleSchema.safeParse(req.query.locale);
  if (!localeParse.success) {
    res.status(400).json({ error: "INVALID_LOCALE" });
    return;
  }
  const requestedLocale = localeParse.data;

  // Never block the GET on Gemini (SRV-L02/L03): serve the best available
  // analysis now (`localizing: true` while the background job runs) instead
  // of awaiting generation or returning 502 on a Gemini failure.
  const resolved = await resolveAnalysisForLocale(userMatch, match, requestedLocale, {
    enqueueWorkerIfNoAnalysis: true,
    userIdForEnqueue: req.user!.userId,
  });
  const analysis = resolved.analysis;

  await UserMatchModel.updateOne(
    { _id: userMatch._id },
    { $set: { preferredLocale: requestedLocale } },
  );
  const rawNotes = await CoachNoteModel.find({ userMatchId: userMatch._id })
    .sort({ timestampSec: 1 })
    .lean();

  userMatch.preferredLocale = requestedLocale;
  res.json(
    serializeDetail(userMatch, match, analysis, serializeLocalizedNotes(userMatch, match, analysis, rawNotes), {
      localizing: resolved.localizing,
      localeFallback: resolved.localeFallback,
      processing: resolved.processing,
    }),
  );
});

/** 5. Switch AI Coach report locale (vi <-> en); same DTO as GET detail (SRV-C06). */
replayRouter.post("/replays/:userMatchId/coach-locale", requireAuth, async (req, res) => {
  const localeParse = LocaleSchema.safeParse(req.body?.locale);
  if (!localeParse.success) {
    res.status(400).json({ error: "INVALID_LOCALE" });
    return;
  }
  const targetLocale = localeParse.data;

  if (req.params.userMatchId === "demo-user-match-tvt") {
    res.json(getDemoMatchDetail(targetLocale));
    return;
  }

  if (!isDbConnected()) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }

  if (!mongoose.isValidObjectId(req.params.userMatchId)) {
    res.status(400).json({ error: "INVALID_ID", message: "Invalid userMatchId." });
    return;
  }

  const userMatch = await UserMatchModel.findOne({
    _id: req.params.userMatchId,
    userId: req.user!.userId,
  });
  if (!userMatch) {
    res.status(404).json({ error: "USER_MATCH_NOT_FOUND" });
    return;
  }

  const match = await MatchModel.findById(userMatch.matchId);
  if (!match) {
    res.status(404).json({ error: "MATCH_NOT_FOUND" });
    return;
  }

  // Same non-blocking resolution + same response DTO as GET /replays/:id.
  const resolved = await resolveAnalysisForLocale(userMatch, match, targetLocale, {
    enqueueWorkerIfNoAnalysis: true,
    userIdForEnqueue: req.user!.userId,
  });
  await UserMatchModel.updateOne(
    { _id: userMatch._id },
    { $set: { preferredLocale: targetLocale } },
  );
  const rawNotes = await CoachNoteModel.find({ userMatchId: userMatch._id })
    .sort({ timestampSec: 1 })
    .lean();
  userMatch.preferredLocale = targetLocale;
  res.json(
    serializeDetail(
      userMatch,
      match,
      resolved.analysis,
      serializeLocalizedNotes(userMatch, match, resolved.analysis, rawNotes),
      {
        localizing: resolved.localizing,
        localeFallback: resolved.localeFallback,
        processing: resolved.processing,
      },
    ),
  );
});

/** 6. Update Share Settings (`public` | `unlisted` | `private`) */
replayRouter.patch("/replays/:userMatchId/share", requireAuth, async (req, res) => {
  const parsed = UpdateShareInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }
  if (!mongoose.isValidObjectId(req.params.userMatchId)) {
    res.status(400).json({ error: "INVALID_ID", message: "Invalid userMatchId." });
    return;
  }
  const userMatch = await UserMatchModel.findOne({
    _id: req.params.userMatchId,
    userId: req.user!.userId,
  });
  if (!userMatch) {
    res.status(404).json({ error: "USER_MATCH_NOT_FOUND" });
    return;
  }
  const shareUpdate: Record<string, unknown> = {};
  if (parsed.data.visibility) shareUpdate["share.visibility"] = parsed.data.visibility;
  if (typeof parsed.data.allowReplayDownload === "boolean") {
    shareUpdate["share.allowReplayDownload"] = parsed.data.allowReplayDownload;
  }
  if (Object.keys(shareUpdate).length > 0) {
    await UserMatchModel.updateOne({ _id: userMatch._id }, { $set: shareUpdate });
    if (parsed.data.visibility) userMatch.share.visibility = parsed.data.visibility;
    if (typeof parsed.data.allowReplayDownload === "boolean") {
      userMatch.share.allowReplayDownload = parsed.data.allowReplayDownload;
    }
  }
  res.json({ share: userMatch.share });
});

/** 7. Public / Unlisted Shared Match View (`/r/:shareId`) */
replayRouter.get("/share/:shareId", optionalAuth, async (req, res) => {
  const localeParse = req.query.locale === undefined
    ? { success: true as const, data: "en" as const }
    : LocaleSchema.safeParse(req.query.locale);
  if (!localeParse.success) {
    res.status(400).json({ error: "INVALID_LOCALE" });
    return;
  }
  const locale = localeParse.data;
  if (req.params.shareId === "demo-tvt-fear-and-faith") {
    res.json(getDemoMatchDetail(locale));
    return;
  }

  if (!isDbConnected()) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }

  const userMatch = await UserMatchModel.findOne({ "share.shareId": req.params.shareId });
  if (!userMatch) {
    res.status(404).json({ error: "SHARE_NOT_FOUND" });
    return;
  }

  const isOwner = req.user?.userId === String(userMatch.userId);
  if (!canViewSharedMatch({ visibility: userMatch.share.visibility, isOwner })) {
    res.status(403).json({ error: "PRIVATE_REPLAY", message: "This replay report is private." });
    return;
  }

  const match = await MatchModel.findById(userMatch.matchId);
  if (!match) {
    res.status(404).json({ error: "MATCH_NOT_FOUND" });
    return;
  }

  // Same non-blocking localization as the owner view (SRV-L02/L03): a shared
  // read never awaits Gemini and never 502s — it serves the best available
  // analysis with `localizing: true` while the background job runs.
  const resolved = await resolveAnalysisForLocale(userMatch, match, locale, {
    enqueueWorkerIfNoAnalysis: false,
  });
  const analysis = resolved.analysis;

  const rawNotes = await CoachNoteModel.find({ userMatchId: userMatch._id })
    .sort({ timestampSec: 1 })
    .lean();

  res.json(
    serializeDetail(userMatch, match, analysis, serializeLocalizedNotes(userMatch, match, analysis, rawNotes), {
      localizing: resolved.localizing,
      localeFallback: resolved.localeFallback,
      processing: resolved.processing,
    }),
  );
});

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 7b. Dynamic OpenGraph HTML Preview for Discord / Reddit / Twitter embeds (`/api/v1/share/:shareId/og`) */
replayRouter.get("/share/:shareId/og", async (req, res) => {
  const shareId = String(req.params.shareId || "");
  const clientShareUrl = `${env.CLIENT_ORIGIN.replace(/\/$/, "")}/r/${encodeURIComponent(shareId)}`;
  let title = "TZP.GG — StarCraft II AI Coach Replay Report";
  let description = "Deterministic .SC2Replay analysis, Macro/Micro rank breakdown & 2D Minimap critique.";
  let imageUrl = "";

  if (shareId === "demo-tvt-fear-and-faith") {
    const demo = getDemoMatchDetail("en");
    const est = demo.analysis?.deterministicSummary?.estimated_performance_rank;
    const verdict = demo.analysis?.aiReport?.headline_verdict || description;
    title = `TZP.GG · ${demo.match.metadata.matchup} on ${demo.match.metadata.mapName} — ${est?.overall_rank?.display_label || "Diamond 3"}`;
    description = `Overall ${est?.overall_rank?.display_label || "—"} | Macro ${est?.macro_rank?.display_label || "—"} | Micro ${est?.micro_rank?.display_label || "—"} — ${verdict}`;
  } else if (isDbConnected()) {
    const userMatch = await UserMatchModel.findOne({ "share.shareId": shareId }).lean();
    if (userMatch && userMatch.share.visibility !== "private") {
      const match = await MatchModel.findById(userMatch.matchId).lean();
      const analysis =
        (await ReplayAnalysisModel.findOne({
          matchId: userMatch.matchId,
          perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
          locale: userMatch.preferredLocale,
        }).lean()) ??
        (await ReplayAnalysisModel.findOne({
          matchId: userMatch.matchId,
          perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
        }).lean());

      if (match) {
        const est = analysis?.deterministicSummary?.estimated_performance_rank;
        const overallLbl = est?.overall_rank?.display_label ?? est?.display_label ?? "Analyzed";
        const macroLbl = est?.macro_rank?.display_label ?? "—";
        const microLbl = est?.micro_rank?.display_label ?? "—";
        const verdict =
          analysis?.aiReport?.headline_verdict ??
          "Deterministic StarCraft II replay analysis on TZP.GG.";

        title = `TZP.GG · ${match.metadata.matchup} on ${match.metadata.mapName} (${overallLbl})`;
        description = `Overall: ${overallLbl} · Macro: ${macroLbl} · Micro: ${microLbl} — ${verdict}`.slice(
          0,
          240,
        );
        const firstMinimap = analysis?.minimapAssets?.[0];
        if (firstMinimap?.imageUrl) {
          imageUrl = firstMinimap.imageUrl.startsWith("http")
            ? firstMinimap.imageUrl
            : `${env.PUBLIC_API_URL.replace(/\/$/, "")}${firstMinimap.imageUrl}`;
        }
      }
    }
  }

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="TZP.GG" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${escapeHtml(clientShareUrl)}" />
  ${imageUrl ? `<meta property="og:image" content="${escapeHtml(imageUrl)}" />` : ""}
  <meta name="twitter:card" content="${imageUrl ? "summary_large_image" : "summary"}" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="theme-color" content="#0ea5e9" />
  <meta http-equiv="refresh" content="0;url=${escapeHtml(clientShareUrl)}" />
</head>
<body style="background:#090d16;color:#f8fafc;font-family:system-ui,sans-serif;padding:2rem;">
  <p>Redirecting to <a style="color:#38bdf8" href="${escapeHtml(clientShareUrl)}">${escapeHtml(title)}</a>...</p>
</body>
</html>`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.send(html);
});

/** 8. Download Original `.SC2Replay` via Presigned URL (respecting Share ACL) */
replayRouter.get("/replays/:userMatchId/download", optionalAuth, async (req, res) => {
  if (!isDbConnected()) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }

  if (!mongoose.isValidObjectId(req.params.userMatchId)) {
    res.status(400).json({ error: "INVALID_ID", message: "Invalid userMatchId." });
    return;
  }

  const userMatch = await UserMatchModel.findById(req.params.userMatchId);
  if (!userMatch) {
    res.status(404).json({ error: "USER_MATCH_NOT_FOUND" });
    return;
  }

  const isOwner = req.user?.userId === String(userMatch.userId);
  if (
    !canDownloadSharedReplay({
      visibility: userMatch.share.visibility,
      allowReplayDownload: userMatch.share.allowReplayDownload,
      isOwner,
    })
  ) {
    res.status(403).json({ error: "DOWNLOAD_FORBIDDEN" });
    return;
  }

  const match = await MatchModel.findById(userMatch.matchId);
  if (!match) {
    res.status(404).json({ error: "MATCH_NOT_FOUND" });
    return;
  }

  const safeMap = match.metadata.mapName.replace(/[^a-zA-Z0-9_-]/g, "_");
  const filename = `TZP_${match.metadata.matchup}_${safeMap}.SC2Replay`;
  const downloadUrl = await storageAdapter.getPresignedGetUrl(match.r2ObjectKey, filename);
  res.json({ downloadUrl, filename });
});

/** 8b. Serve Phase 4 2D Minimap Engagement PNG from Storage Adapter (Local or R2) */
replayRouter.get("/replays/:matchId/minimap/:engagementId", optionalAuth, async (req, res) => {
  if (!isDbConnected() || !mongoose.isValidObjectId(req.params.matchId)) {
    res.status(404).json({ error: "MINIMAP_NOT_FOUND" });
    return;
  }
  const slot = req.query.slot === "2" ? 2 : 1;
  const engId = String(req.params.engagementId || "");

  const analysis = await ReplayAnalysisModel.findOne({
    matchId: req.params.matchId,
    perspectivePlayerSlot: slot,
    "minimapAssets.engagementId": engId,
  }).lean();

  const asset = analysis?.minimapAssets?.find((a) => a.engagementId === engId);
  if (!asset?.objectKey) {
    res.status(404).json({ error: "MINIMAP_ASSET_NOT_FOUND" });
    return;
  }

  // Share ACL (SRV-C03): minimap images of a private match are owner-only,
  // exactly like the report itself — never served to anonymous callers.
  const userMatches = await UserMatchModel.find({ matchId: req.params.matchId })
    .select("userId perspectivePlayerSlot share.visibility")
    .lean();
  const requesterId = req.user?.userId;
  const isOwner = Boolean(
    requesterId && userMatches.some((um) => String(um.userId) === requesterId),
  );
  const slotUserMatch = userMatches.find((um) => um.perspectivePlayerSlot === slot);
  const visibility = slotUserMatch?.share?.visibility ?? "private";
  if (!canViewMinimap({ visibility, isOwner })) {
    res.status(403).json({ error: "PRIVATE_REPLAY", message: "This replay report is private." });
    return;
  }

  try {
    const png = await storageAdapter.readBuffer(asset.objectKey);
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", isOwner ? "private, max-age=86400" : "public, max-age=86400");
    res.send(png);
  } catch {
    res.status(404).json({ error: "MINIMAP_FILE_MISSING" });
  }
});

/** 9. Create & Delete Personal / Coach Timestamp Notes (with Real-time Socket.io broadcast) */
replayRouter.post("/replays/:userMatchId/notes", requireAuth, async (req, res) => {
  const parsed = CreateCoachNoteInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  if (req.params.userMatchId === "demo-user-match-tvt") {
    const demoNote: CoachNoteDTO = {
      id: `demo-note-${Date.now()}`,
      userMatchId: "demo-user-match-tvt",
      matchId: "demo-match-tvt",
      authorType: "player",
      authorName: req.user!.displayName,
      timestampSec: parsed.data.timestampSec,
      category: parsed.data.category,
      severity: parsed.data.severity,
      title: parsed.data.title,
      body: parsed.data.body,
      createdAt: new Date().toISOString(),
    };
    res.status(201).json({ note: demoNote });
    return;
  }

  if (!mongoose.isValidObjectId(req.params.userMatchId)) {
    res.status(400).json({ error: "INVALID_ID", message: "Invalid userMatchId." });
    return;
  }

  const userMatch = await UserMatchModel.findById(req.params.userMatchId);
  if (!userMatch) {
    res.status(404).json({ error: "USER_MATCH_NOT_FOUND" });
    return;
  }

  const isOwner = String(userMatch.userId) === req.user!.userId;
  if (!isOwner && userMatch.share.visibility === "private") {
    res.status(403).json({ error: "PRIVATE_REPLAY" });
    return;
  }

  const created = await CoachNoteModel.create({
    userMatchId: userMatch._id,
    matchId: userMatch.matchId,
    authorId: req.user!.userId,
    authorType: isOwner ? "player" : "coach",
    authorName: req.user!.displayName,
    ...parsed.data,
  });

  const dto = serializeNote(created);
  emitNoteCreated(String(userMatch._id), dto);
  res.status(201).json({ note: dto });
});

replayRouter.delete("/notes/:noteId", requireAuth, async (req, res) => {
  const noteId = String(req.params.noteId || "");
  // Derived AI notes (`ai-<analysisId>-<i>`) exist only at read time; deleting
  // one is a friendly 400, never a CastError 500 (SRV-C09/SRV-L05).
  if (noteId.startsWith("ai-")) {
    res.status(400).json({
      error: "AI_NOTE_READONLY",
      message:
        "TZP AI Coach notes are generated from the report and cannot be deleted. Your own notes are unaffected. / Ghi chú TZP AI COACH được sinh tự động từ báo cáo nên không xóa được. Ghi chú của bạn không bị ảnh hưởng.",
    });
    return;
  }
  if (!mongoose.isValidObjectId(noteId)) {
    res.status(400).json({ error: "INVALID_ID", message: "Invalid noteId." });
    return;
  }
  const existing = await CoachNoteModel.findById(noteId);
  if (!existing) {
    res.status(404).json({ error: "NOTE_NOT_FOUND" });
    return;
  }
  if (existing.authorType === "ai") {
    res.status(400).json({
      error: "AI_NOTE_READONLY",
      message:
        "TZP AI Coach notes are generated from the report and cannot be deleted. Your own notes are unaffected. / Ghi chú TZP AI COACH được sinh tự động từ báo cáo nên không xóa được. Ghi chú của bạn không bị ảnh hưởng.",
    });
    return;
  }
  const userMatch = await UserMatchModel.findById(existing.userMatchId).lean();
  const isNoteAuthor = String(existing.authorId) === req.user!.userId;
  const isMatchOwner = userMatch && String(userMatch.userId) === req.user!.userId;
  if (!isNoteAuthor && !isMatchOwner) {
    res.status(403).json({ error: "FORBIDDEN" });
    return;
  }
  await CoachNoteModel.deleteOne({ _id: existing._id });
  emitNoteDeleted(String(existing.userMatchId), String(existing._id));
  res.json({ deleted: true, noteId: String(existing._id), userMatchId: String(existing.userMatchId) });
});

/** 10. Active "Next 3 Games Drill Tracker" */
replayRouter.get("/drill/active", requireAuth, async (req, res) => {
  if (!isDbConnected()) {
    res.json({ drill: null });
    return;
  }
  const user = await UserModel.findById(req.user!.userId).lean();
  const drill = user?.activeDrill;
  // Mongoose creates an empty default stub; only a real drill (metricKey +
  // title, invariant #3) is ever returned — never the stub object.
  res.json({ drill: drill?.metricKey && drill?.title ? drill : null });
});
