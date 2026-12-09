import crypto from "node:crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { nanoid } from "nanoid";
import { z } from "zod";
import type { AgentDeviceDTO, AgentDeviceState, Race } from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { bnetRedirectUri, env, hasBnetOAuthConfig } from "../../config/env.js";
import { AgentPairingModel } from "../../models/AgentPairing.js";
import { UserModel, type IAgentToken, type ISc2Profile } from "../../models/User.js";
import { emitAgentConnectionChanged } from "../../realtime/socket.js";
import { claimMatchesAndMergeGuest, syncFullUserProfile } from "../profile/profileSyncService.js";
import { searchSc2PulseCharacters } from "../scouting/scoutingService.js";
import {
  generateScopedAgentToken,
  requireAuth,
  signAuthToken,
} from "./authMiddleware.js";

export const authRouter = Router();

const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // No 0/O/1/I ambiguity
const PAIRING_TTL_MS = 5 * 60 * 1000;
const AGENT_OFFLINE_THRESHOLD_MS = 90 * 1000;

/** In-memory OAuth CSRF state tokens (5 min TTL) */
const oauthStates = new Map<string, number>();

export function generatePairingCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += PAIRING_ALPHABET[bytes[i] % PAIRING_ALPHABET.length];
  }
  return out;
}

export function serializeAgentDevice(token: IAgentToken): AgentDeviceDTO {
  const ageMs = Date.now() - new Date(token.lastSeenAt).getTime();
  const computedState: AgentDeviceState =
    ageMs > AGENT_OFFLINE_THRESHOLD_MS ? "OFFLINE" : token.status || "ONLINE";
  return {
    tokenId: token.tokenId,
    deviceName: token.deviceName,
    scopes: token.scopes,
    status: computedState,
    lastSeenAt: new Date(token.lastSeenAt).toISOString(),
    createdAt: new Date(token.createdAt).toISOString(),
  };
}

function mapRegionIdToCode(regionId: number): "US" | "EU" | "KR" | "CN" {
  switch (regionId) {
    case 2:
      return "EU";
    case 3:
      return "KR";
    case 5:
      return "CN";
    default:
      return "US";
  }
}

async function fetchBlizzardSc2Profiles(
  accessToken: string,
  accountId: string,
  fallbackCharName: string,
): Promise<ISc2Profile[]> {
  const region = (env.BNET_REGION || "us").toLowerCase();
  const profiles: ISc2Profile[] = [];

  try {
    const resp = await fetch(`https://${region}.api.blizzard.com/sc2/player/${encodeURIComponent(accountId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(6000),
    });
    if (resp.ok) {
      const raw = (await resp.json()) as Array<{
        name?: string;
        profileId?: string;
        regionId?: number;
        realmId?: number;
      }>;
      if (Array.isArray(raw)) {
        for (const item of raw.slice(0, 4)) {
          if (!item.profileId) continue;
          profiles.push({
            region: mapRegionIdToCode(Number(item.regionId || 1)),
            realm: Number(item.realmId || 1),
            profileId: String(item.profileId),
            characterName: item.name || fallbackCharName,
            mainRace: "Random",
            lastSyncedAt: new Date(),
          });
        }
      }
    }
  } catch {
    // Blizzard SC2 API can be flaky; gracefully fall back to SC2 Pulse below
  }

  // Enrich primary profile with SC2 Pulse MMR & league
  const primaryName = profiles[0]?.characterName || fallbackCharName;
  const primaryRegion = profiles[0]?.region || (region.toUpperCase() as "US" | "EU" | "KR" | "CN");
  try {
    const pulse = await searchSc2PulseCharacters(primaryName, primaryRegion);
    const hit =
      pulse.items.find((c) => c.name.toLowerCase() === primaryName.toLowerCase()) ?? pulse.items[0];
    if (hit) {
      if (profiles.length > 0) {
        profiles[0] = {
          ...profiles[0],
          sc2PulseCharId: hit.characterId,
          mainRace: (hit.mainRace as Race) || "Random",
          currentMmr: hit.currentMmr ?? undefined,
          peakMmr: hit.peakMmr ?? undefined,
          currentLeague: hit.league ?? undefined,
          lastSyncedAt: new Date(),
        };
      } else {
        profiles.push({
          region: (["US", "EU", "KR", "CN"].includes(hit.region) ? hit.region : "US") as
            | "US"
            | "EU"
            | "KR"
            | "CN",
          realm: 1,
          profileId: String(hit.characterId),
          characterName: hit.name || fallbackCharName,
          sc2PulseCharId: hit.characterId,
          mainRace: (hit.mainRace as Race) || "Random",
          currentMmr: hit.currentMmr ?? undefined,
          peakMmr: hit.peakMmr ?? undefined,
          currentLeague: hit.league ?? undefined,
          lastSyncedAt: new Date(),
        });
      }
    }
  } catch {
    // Non-fatal if SC2 Pulse is temporarily unavailable
  }

  return profiles;
}

const GuestLoginSchema = z.object({
  characterName: z.string().trim().min(2).max(32),
  preferredLocale: z.enum(["vi", "en"]).optional().default("vi"),
});

/**
 * Quick Dev / Guest Session login by SC2 character name so players can immediately
 * upload replays and track their Next 3 Games Drill without waiting for Battle.net approval.
 */
authRouter.post("/guest", async (req, res) => {
  const parsed = GuestLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  const { characterName, preferredLocale } = parsed.data;

  if (!isDbConnected()) {
    const payload = {
      userId: `guest_${characterName.toLowerCase().replace(/[^a-z0-9]/g, "_")}`,
      displayName: characterName,
      sc2CharacterName: characterName,
      authProvider: "guest" as const,
    };
    res.json({
      token: signAuthToken(payload),
      user: { ...payload, preferredLocale, persistenceMode: "ephemeral" },
    });
    return;
  }

  let user = await UserModel.findOne({
    authProvider: "guest",
    sc2CharacterName: new RegExp(`^${characterName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
  });

  if (!user) {
    user = await UserModel.create({
      displayName: characterName,
      sc2CharacterName: characterName,
      authProvider: "guest",
      preferredLocale,
    });
  } else if (user.preferredLocale !== preferredLocale) {
    user.preferredLocale = preferredLocale;
    await user.save();
  }

  const payload = {
    userId: String(user._id),
    displayName: user.displayName,
    sc2CharacterName: user.sc2CharacterName,
    authProvider: user.authProvider,
  };

  res.json({
    token: signAuthToken(payload),
    user: {
      ...payload,
      battleTag: user.battleTag ?? null,
      preferredLocale: user.preferredLocale,
      sc2Profiles: user.sc2Profiles ?? [],
      activeDrill: user.activeDrill ?? null,
    },
  });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  if (!isDbConnected() || !req.user) {
    res.json({ user: req.user ?? null, bnetOAuthEnabled: hasBnetOAuthConfig });
    return;
  }
  if (!mongoose.isValidObjectId(req.user.userId)) {
    res.status(401).json({
      error: "SESSION_MIGRATED",
      message: "Guest session predates database connection. Please sign in again.",
    });
    return;
  }
  const user = await UserModel.findById(req.user.userId).lean();
  if (!user) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }
  res.json({
    user: {
      userId: String(user._id),
      displayName: user.displayName,
      sc2CharacterName: user.sc2CharacterName,
      battleTag: user.battleTag ?? null,
      authProvider: user.authProvider,
      preferredLocale: user.preferredLocale,
      sc2Profiles: user.sc2Profiles ?? [],
      activeDrill: user.activeDrill ?? null,
    },
    bnetOAuthEnabled: hasBnetOAuthConfig,
  });
});

/** Battle.net OAuth2 redirect (active when BNET_CLIENT_ID & BNET_CLIENT_SECRET are set). */
authRouter.get("/bnet", (_req, res) => {
  if (!hasBnetOAuthConfig) {
    res.status(501).json({
      error: "BNET_OAUTH_NOT_CONFIGURED",
      message: "Battle.net OAuth2 is not configured yet. Use Quick Dev / Guest Login in local dev.",
    });
    return;
  }
  const state = nanoid(24);
  oauthStates.set(state, Date.now() + 5 * 60 * 1000);
  // Clean stale states
  for (const [k, exp] of oauthStates.entries()) {
    if (exp < Date.now()) oauthStates.delete(k);
  }

  const authorizeUrl = new URL("https://oauth.battle.net/authorize");
  authorizeUrl.searchParams.set("client_id", env.BNET_CLIENT_ID);
  authorizeUrl.searchParams.set("redirect_uri", bnetRedirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", "openid sc2.profile");
  authorizeUrl.searchParams.set("state", state);
  res.redirect(authorizeUrl.toString());
});

authRouter.get("/bnet/callback", async (req, res) => {
  if (!hasBnetOAuthConfig) {
    res.status(501).json({ error: "BNET_OAUTH_NOT_CONFIGURED" });
    return;
  }
  const code = String(req.query.code || "");
  const state = String(req.query.state || "");
  if (!code) {
    res.status(400).json({ error: "MISSING_CODE" });
    return;
  }
  if (state && oauthStates.has(state)) {
    oauthStates.delete(state);
  }

  try {
    const basicAuth = Buffer.from(`${env.BNET_CLIENT_ID}:${env.BNET_CLIENT_SECRET}`).toString("base64");
    const tokenResp = await fetch("https://oauth.battle.net/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: bnetRedirectUri,
      }),
    });
    if (!tokenResp.ok) throw new Error(`Token exchange failed (${tokenResp.status})`);
    const tokenJson = (await tokenResp.json()) as { access_token: string };

    const infoResp = await fetch("https://oauth.battle.net/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!infoResp.ok) throw new Error(`Userinfo failed (${infoResp.status})`);
    const info = (await infoResp.json()) as { id?: string | number; sub?: string; battletag: string };

    const bnetId = String(info.id ?? info.sub ?? "");
    const battleTag = info.battletag || `SC2Player#${bnetId.slice(-4)}`;
    const fallbackCharName = battleTag.split("#")[0] || battleTag;
    const syncedProfiles = await fetchBlizzardSc2Profiles(
      tokenJson.access_token,
      bnetId,
      fallbackCharName,
    );
    const primaryCharName = syncedProfiles[0]?.characterName || fallbackCharName;

    const user = await UserModel.findOneAndUpdate(
      { bnetId },
      {
        $setOnInsert: { preferredLocale: "vi" },
        $set: {
          battleTag,
          displayName: battleTag,
          sc2CharacterName: primaryCharName,
          authProvider: "battlenet",
          ...(syncedProfiles.length > 0 ? { sc2Profiles: syncedProfiles } : {}),
        },
      },
      { upsert: true, new: true },
    );

    // Auto-claim previously uploaded replays & merge any matching Guest account immediately
    await claimMatchesAndMergeGuest(String(user._id)).catch((err) => {
      console.warn("[TZP.GG Auth] Auto-claim after Bnet login failed:", err);
    });

    // Kick off non-blocking full sync (SC2 Pulse MMR + Blizzard recent ladder matches)
    void syncFullUserProfile(String(user._id)).catch((err) => {
      console.warn("[TZP.GG Auth] Background full profile sync after Bnet login failed:", err);
    });

    const jwtToken = signAuthToken({
      userId: String(user._id),
      displayName: user.displayName,
      sc2CharacterName: user.sc2CharacterName,
      authProvider: "battlenet",
    });
    res.redirect(`${env.CLIENT_ORIGIN}/profile?token=${encodeURIComponent(jwtToken)}`);
  } catch (err) {
    res.status(502).json({
      error: "BNET_AUTH_FAILED",
      message: err instanceof Error ? err.message : "Battle.net authentication failed",
    });
  }
});

// =============================================================================
// Local Desktop Agent Device Pairing & Scoped Token Management (Phase 3)
// =============================================================================

/** Step 1 (Web): Generate a 6-character pairing code expiring in 5 minutes. */
authRouter.post("/agent/pair-init", requireAuth, async (req, res) => {
  if (!isDbConnected()) {
    res.status(503).json({
      error: "DB_UNAVAILABLE",
      message: "MongoDB must be connected to pair Local Desktop Agents.",
    });
    return;
  }
  if (!req.user || !mongoose.isValidObjectId(req.user.userId)) {
    res.status(401).json({ error: "INVALID_SESSION" });
    return;
  }

  let code = generatePairingCode();
  for (let i = 0; i < 5; i++) {
    const exists = await AgentPairingModel.exists({ code });
    if (!exists) break;
    code = generatePairingCode();
  }

  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
  await AgentPairingModel.create({
    code,
    userId: new mongoose.Types.ObjectId(req.user.userId),
    expiresAt,
  });

  res.status(201).json({
    code,
    expiresAt: expiresAt.toISOString(),
    expiresInSec: 300,
    scopes: ["agent:scout", "agent:upload"],
  });
});

const PairConfirmSchema = z.object({
  code: z.string().trim().min(6).max(8),
  deviceName: z.string().trim().min(1).max(64).default("Windows PC"),
});

/** Step 2 (Local Agent): Exchange 6-char code for Scoped Agent Token (SHA-256 stored). */
authRouter.post("/agent/pair-confirm", async (req, res) => {
  if (!isDbConnected()) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }

  const parsed = PairConfirmSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  const cleanCode = parsed.data.code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const pairing = await AgentPairingModel.findOne({
    code: cleanCode,
    consumedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  });

  if (!pairing) {
    res.status(400).json({
      error: "INVALID_OR_EXPIRED_CODE",
      message: "Pairing code is invalid, already used, or expired (5 min limit).",
    });
    return;
  }

  const user = await UserModel.findById(pairing.userId);
  if (!user) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }

  const { rawToken, tokenHash } = generateScopedAgentToken();
  const tokenId = `dev_${nanoid(10)}`;
  const now = new Date();
  const scopes: ("agent:scout" | "agent:upload")[] = ["agent:scout", "agent:upload"];

  user.agentTokens.push({
    tokenId,
    deviceName: parsed.data.deviceName,
    tokenHash,
    scopes,
    status: "ONLINE",
    lastSeenAt: now,
    createdAt: now,
  });
  await user.save();

  pairing.consumedAt = now;
  await pairing.save();

  emitAgentConnectionChanged(String(user._id), {
    tokenId,
    deviceName: parsed.data.deviceName,
    state: "ONLINE",
    connected: true,
    updatedAt: now.toISOString(),
  });

  res.status(200).json({
    token: rawToken,
    tokenId,
    deviceName: parsed.data.deviceName,
    scopes,
    user: {
      userId: String(user._id),
      displayName: user.displayName,
      sc2CharacterName: user.sc2CharacterName,
      battleTag: user.battleTag ?? null,
    },
  });
});

/** List active paired devices with live status (`ONLINE`, `IDLE`, `LOADING`, `IN_GAME`, `OFFLINE`). */
authRouter.get("/agent/devices", requireAuth, async (req, res) => {
  if (!isDbConnected() || !req.user || !mongoose.isValidObjectId(req.user.userId)) {
    res.json({ devices: [] });
    return;
  }

  const user = await UserModel.findById(req.user.userId).lean();
  if (!user) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }

  const active = (user.agentTokens ?? [])
    .filter((t) => !t.revokedAt)
    .map((t) => serializeAgentDevice(t))
    .sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());

  res.json({ devices: active });
});

/** Immediately revoke a paired Local Agent device token. */
authRouter.delete("/agent/tokens/:tokenId", requireAuth, async (req, res) => {
  if (!isDbConnected() || !req.user || !mongoose.isValidObjectId(req.user.userId)) {
    res.status(503).json({ error: "DB_UNAVAILABLE" });
    return;
  }

  const user = await UserModel.findById(req.user.userId);
  if (!user) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }

  const target = user.agentTokens.find((t) => t.tokenId === req.params.tokenId && !t.revokedAt);
  if (!target) {
    res.status(404).json({ error: "DEVICE_NOT_FOUND" });
    return;
  }

  target.revokedAt = new Date();
  target.status = "OFFLINE";
  await user.save();

  emitAgentConnectionChanged(String(user._id), {
    tokenId: target.tokenId,
    deviceName: target.deviceName,
    state: "OFFLINE",
    connected: false,
    updatedAt: new Date().toISOString(),
  });

  res.json({ revoked: true, tokenId: target.tokenId });
});
