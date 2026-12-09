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
  canViewSharedMatch,
  evaluateUploadDeduplication,
} from "./accessPolicy.js";
import { enqueueReplayProcessing } from "./analysisWorker.js";
import { callPythonCoachOnly } from "./parserClient.js";

export const replayRouter = Router();

const UploadInitSchema = z.object({
  replayHash: z.string().regex(/^[a-f0-9]{64}$/i, "replayHash must be a valid SHA-256 hex digest"),
  fileSizeBytes: z.number().int().min(512).max(25 * 1024 * 1024),
  perspectiveSlot: z.union([z.literal(1), z.literal(2)]).default(1),
  locale: LocaleSchema.default("vi"),
  source: z.enum(["manual_web", "local_agent"]).default("manual_web"),
});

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

function isAnalysisStale(analysis: IReplayAnalysis | null): boolean {
  if (!analysis) return false;
  if (analysis.status === "QUEUED" || analysis.status === "AI_ANALYZING") return false;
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

function serializeDetail(
  userMatch: IUserMatch,
  match: IMatch,
  analysis: IReplayAnalysis | null,
  notes: CoachNoteDTO[],
): MatchDetailResponseDTO {
  const stale = isAnalysisStale(analysis);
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
          minimapAssets: analysis.minimapAssets ?? [],
          validationWarnings: analysis.validationWarnings ?? [],
          tokenUsage: analysis.tokenUsage ?? null,
          errorMessage: analysis.errorMessage ?? null,
        }
      : null,
    notes,
  };
}

/** 1. SHA-256 Deduplication + Independent `user_matches` Creation + Presigned PUT URL */
replayRouter.post("/replays/upload-init", requireUserOrAgentUpload, async (req, res) => {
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

  const { replayHash, fileSizeBytes, perspectiveSlot, locale, source } = parsed.data;
  const userId = req.user!.userId;
  const now = new Date();
  const objectKey = `replays/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${replayHash}.SC2Replay`;

  let match = await MatchModel.findOne({ replayHash });
  let needsUpload = false;

  if (!match) {
    match = await MatchModel.create({
      replayHash,
      r2ObjectKey: objectKey,
      fileSizeBytes,
      parseStatus: "UPLOADING",
    });
    needsUpload = true;
  } else if (match.parseStatus === "UPLOADING" || match.parseStatus === "FAILED") {
    needsUpload = true;
  }

  // Always create or retrieve an independent UserMatch document for THIS user
  let userMatch = await UserMatchModel.findOne({ userId, matchId: match._id });
  if (!userMatch) {
    userMatch = await UserMatchModel.create({
      userId,
      matchId: match._id,
      perspectivePlayerSlot: perspectiveSlot,
      preferredLocale: locale,
      source,
      share: {
        shareId: nanoid(10),
        visibility: "unlisted",
        allowReplayDownload: true,
      },
    });
  } else {
    userMatch.preferredLocale = locale;
    await userMatch.save();
  }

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
  });

  if (dedup.instantCacheHit) {
    res.status(200).json({
      deduplicated: true,
      needsUpload: false,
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
    matchId: String(match._id),
    userMatchId: String(userMatch._id),
    shareId: userMatch.share.shareId,
    uploadUrl,
    storageMode: storageAdapter.mode,
  });
});

/** 2. Trigger Asynchronous In-Process Worker (Parse -> 3-Layer -> Gemini Coach) */
replayRouter.post("/replays/:userMatchId/process", requireUserOrAgentUpload, async (req, res) => {
  if (!isDbConnected()) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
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
  const locale = localeParse.success ? localeParse.data : "vi";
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
  });

  res.status(202).json({
    status: "QUEUED",
    userMatchId: String(userMatch._id),
    matchId: String(userMatch.matchId),
    locale,
  });
});

/** 2b. Force Re-analyze an existing match with the latest schema v2.0 & AI Coach prompt */
replayRouter.post("/replays/:matchId/reanalyze", requireAuth, async (req, res) => {
  if (req.params.matchId === "demo-user-match-tvt" || req.params.matchId === "demo-match-tvt") {
    const loc = req.body?.locale === "en" ? "en" : "vi";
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
  const locale = localeParse.success ? localeParse.data : "vi";
  const playerNameHint =
    typeof req.body?.playerName === "string" && req.body.playerName.trim()
      ? req.body.playerName.trim()
      : req.user!.sc2CharacterName;

  await ReplayAnalysisModel.findOneAndUpdate(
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
    { upsert: true },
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
  const matches = await MatchModel.find({ _id: { $in: matchIds } }).lean();
  const matchMap = new Map(matches.map((m) => [String(m._id), m]));

  const analyses = await ReplayAnalysisModel.find({ matchId: { $in: matchIds } }).lean();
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
      overallGrade: analysis?.aiReport?.overall_grade ?? null,
      overallScore: analysis?.aiReport?.overall_score ?? null,
      archetype: analysis?.deterministicSummary?.layer1_archetype.player_archetype ?? null,
      status: analysis?.status ?? m.parseStatus,
    });
  }

  res.json({ items, total: items.length });
});

/** 4. Get Match Detail (with optional bilingual switch via ?locale=vi|en) */
replayRouter.get("/replays/:userMatchId", requireAuth, async (req, res) => {
  if (req.params.userMatchId === "demo-user-match-tvt") {
    const loc = req.query.locale === "en" ? "en" : "vi";
    res.json(getDemoMatchDetail(loc));
    return;
  }

  if (!isDbConnected()) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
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

  const requestedLocale =
    req.query.locale === "en" || req.query.locale === "vi"
      ? req.query.locale
      : userMatch.preferredLocale;

  let analysis = await ReplayAnalysisModel.findOne({
    matchId: match._id,
    perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
    locale: requestedLocale,
  });

  // Fallback to other locale if requested locale hasn't been generated yet
  if (!analysis) {
    analysis = await ReplayAnalysisModel.findOne({
      matchId: match._id,
      perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
    });
  }

  const rawNotes = await CoachNoteModel.find({ userMatchId: userMatch._id })
    .sort({ timestampSec: 1 })
    .lean();

  res.json(serializeDetail(userMatch, match, analysis, rawNotes.map(serializeNote)));
});

/** 5. Generate AI Coach report in another locale (vi <-> en) WITHOUT re-parsing .SC2Replay! */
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

  const userMatch = await UserMatchModel.findOne({
    _id: req.params.userMatchId,
    userId: req.user!.userId,
  });
  if (!userMatch) {
    res.status(404).json({ error: "USER_MATCH_NOT_FOUND" });
    return;
  }

  const existingTarget = await ReplayAnalysisModel.findOne({
    matchId: userMatch.matchId,
    perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
    locale: targetLocale,
    status: "COMPLETED",
  });
  if (existingTarget) {
    userMatch.preferredLocale = targetLocale;
    await userMatch.save();
    res.json({ cached: true, analysis: existingTarget });
    return;
  }

  const sourceAnalysis = await ReplayAnalysisModel.findOne({
    matchId: userMatch.matchId,
    perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
    deterministicSummary: { $exists: true },
  });
  if (!sourceAnalysis?.deterministicSummary) {
    res.status(409).json({ error: "SUMMARY_NOT_READY" });
    return;
  }

  try {
    const coachRes = await callPythonCoachOnly({
      summary: sourceAnalysis.deterministicSummary,
      locale: targetLocale,
    });
    const created = await ReplayAnalysisModel.findOneAndUpdate(
      {
        matchId: userMatch.matchId,
        perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
        locale: targetLocale,
      },
      {
        $set: {
          status: "COMPLETED",
          deterministicSummary: sourceAnalysis.deterministicSummary,
          modelUsed: coachRes.modelUsed,
          aiReport: coachRes.aiReport,
          validationWarnings: coachRes.validationWarnings,
          tokenUsage: {
            inputTokens: coachRes.inputTokens,
            outputTokens: coachRes.outputTokens,
          },
        },
      },
      { upsert: true, new: true },
    );
    userMatch.preferredLocale = targetLocale;
    await userMatch.save();
    res.json({ cached: false, analysis: created });
  } catch (err) {
    res.status(502).json({
      error: "COACH_GENERATION_FAILED",
      message: err instanceof Error ? err.message : "Failed to switch AI Coach language",
    });
  }
});

/** 6. Update Share Settings (`public` | `unlisted` | `private`) */
replayRouter.patch("/replays/:userMatchId/share", requireAuth, async (req, res) => {
  const parsed = UpdateShareInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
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
  if (parsed.data.visibility) userMatch.share.visibility = parsed.data.visibility;
  if (typeof parsed.data.allowReplayDownload === "boolean") {
    userMatch.share.allowReplayDownload = parsed.data.allowReplayDownload;
  }
  await userMatch.save();
  res.json({ share: userMatch.share });
});

/** 7. Public / Unlisted Shared Match View (`/r/:shareId`) */
replayRouter.get("/share/:shareId", optionalAuth, async (req, res) => {
  const locale = req.query.locale === "en" ? "en" : "vi";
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

  const analysis =
    (await ReplayAnalysisModel.findOne({
      matchId: match._id,
      perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
      locale: userMatch.preferredLocale,
    })) ??
    (await ReplayAnalysisModel.findOne({
      matchId: match._id,
      perspectivePlayerSlot: userMatch.perspectivePlayerSlot,
    }));

  const rawNotes = await CoachNoteModel.find({ userMatchId: userMatch._id })
    .sort({ timestampSec: 1 })
    .lean();

  res.json(serializeDetail(userMatch, match, analysis, rawNotes.map(serializeNote)));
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
    const demo = getDemoMatchDetail("vi");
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
replayRouter.get("/replays/:matchId/minimap/:engagementId", async (req, res) => {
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

  try {
    const png = await storageAdapter.readBuffer(asset.objectKey);
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=86400");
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
  const existing = await CoachNoteModel.findById(req.params.noteId);
  if (!existing) {
    res.status(404).json({ error: "NOTE_NOT_FOUND" });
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
  res.json({ drill: user?.activeDrill ?? null });
});
