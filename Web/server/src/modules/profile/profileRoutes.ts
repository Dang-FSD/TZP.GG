import { Router } from "express";
import mongoose from "mongoose";
import { isDbConnected } from "../../config/db.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { computeUserProfileStats } from "./profileStatsService.js";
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
