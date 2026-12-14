import crypto from "node:crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { nanoid } from "nanoid";
import { z } from "zod";
import {
  RedeemInviteInputSchema,
  type AgentDeviceDTO,
  type AgentDeviceState,
  type Race,
} from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import {
  bnetRedirectUri,
  env,
  hasBnetOAuthConfig,
  primaryClientOrigin,
} from "../../config/env.js";
import {
  canAccessBetaFeature,
  redeemInviteCodeForUser,
  requireBetaAccess,
  validateInviteCode,
} from "../../middleware/betaGuard.js";
import { authRateLimiter } from "../../middleware/rateLimit.js";
import { AgentPairingModel } from "../../models/AgentPairing.js";
import { UserModel, type IAgentToken, type ISc2Profile } from "../../models/User.js";
import { emitAgentConnectionChanged } from "../../realtime/socket.js";
import {
  claimMatchesAndMergeGuest,
  resolveProfileIdSource,
  syncFullUserProfile,
} from "../profile/profileSyncService.js";
import { searchSc2PulseCharacters } from "../scouting/scoutingService.js";
import {
  generateScopedAgentToken,
  requireAuth,
  signAuthToken,
} from "./authMiddleware.js";

export const authRouter = Router();
authRouter.use(authRateLimiter);

const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // No 0/O/1/I ambiguity
const PAIRING_TTL_MS = 5 * 60 * 1000;
const AGENT_OFFLINE_THRESHOLD_MS = 90 * 1000;

const OAUTH_STATE_TTL_MS = 5 * 60 * 1000;

/** In-memory OAuth CSRF state tokens (5 min TTL) + consumed replay guard */
const oauthStates = new Map<string, number>();
const consumedOAuthStates = new Map<string, number>();

function signOAuthStatePayload(payload: string): string {
  return crypto
    .createHmac("sha256", `${env.JWT_SECRET}:oauth_state`)
    .update(payload)
    .digest("base64url");
}

function pruneBoundedMap(store: Map<string, number>, nowMs: number, maxSize = 500): void {
  for (const [k, exp] of store.entries()) {
    if (exp <= nowMs) store.delete(k);
  }
  while (store.size > maxSize) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
}

/**
 * Generate a stateless HMAC-signed OAuth `state` (`<expMs>.<nonce>.<sig>` or
 * `<expMs>.<nonce>.<b64urlInvite>.<sig>`) and mirror it in `oauthStates`.
 * Survives Render Free container restarts mid-OAuth while retaining single-use
 * replay protection in RAM and carrying an optional beta invite code.
 */
export function createOAuthState(nowMs = Date.now(), inviteCode?: string | null): string {
  const expMs = nowMs + OAUTH_STATE_TTL_MS;
  const nonce = nanoid(16);
  const cleanInvite = String(inviteCode || "").trim().toUpperCase();
  const payload = cleanInvite
    ? `${expMs}.${nonce}.${Buffer.from(cleanInvite, "utf-8").toString("base64url")}`
    : `${expMs}.${nonce}`;
  const sig = signOAuthStatePayload(payload);
  const state = `${payload}.${sig}`;
  oauthStates.set(state, expMs);
  pruneBoundedMap(oauthStates, nowMs);
  return state;
}

function verifyStatelessOAuthState(state: string, nowMs = Date.now()): boolean {
  const parts = state.split(".");
  if (parts.length !== 3 && parts.length !== 4) return false;
  const expRaw = parts[0];
  const nonce = parts[1];
  const sig = parts[parts.length - 1];
  const payload = parts.slice(0, -1).join(".");
  if (!expRaw || !nonce || !sig || !/^\d+$/.test(expRaw)) return false;
  const expMs = Number(expRaw);
  if (!Number.isFinite(expMs) || expMs <= nowMs) return false;
  if (expMs > nowMs + OAUTH_STATE_TTL_MS + 60_000) return false;
  const expectedSig = signOAuthStatePayload(payload);
  const sigBuf = Buffer.from(sig, "utf-8");
  const expectedBuf = Buffer.from(expectedSig, "utf-8");
  if (sigBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expectedBuf);
}

/** Extract the verified invite code embedded in a 4-part stateless OAuth `state`, if any. */
export function extractOAuthStateInvite(state: string, nowMs = Date.now()): string | null {
  if (!state || !verifyStatelessOAuthState(state, nowMs)) return null;
  const parts = state.split(".");
  if (parts.length !== 4 || !parts[2]) return null;
  try {
    const decoded = Buffer.from(parts[2], "base64url").toString("utf-8").trim().toUpperCase();
    return decoded || null;
  } catch {
    return null;
  }
}

/** Whether an OAuth `state` is valid & unexpired (checks Map + stateless HMAC fallback). */
export function isValidOAuthState(state: string): boolean {
  if (!state) return false;
  const now = Date.now();
  const consumedExp = consumedOAuthStates.get(state);
  if (consumedExp !== undefined) {
    if (consumedExp > now) return false;
    consumedOAuthStates.delete(state);
  }
  const exp = oauthStates.get(state);
  if (exp !== undefined) {
    if (exp <= now) {
      oauthStates.delete(state);
      return false;
    }
    return true;
  }
  return verifyStatelessOAuthState(state, now);
}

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

/** A drill is only "active" when it has both metricKey and title (never an empty stub). */
export interface ActiveDrillView {
  title: string;
  metricKey: string;
  targetValue: number;
  howToPractice: string;
  nextGamesGoal: string;
  remainingGames: number;
  history: Array<Record<string, unknown>>;
}

/** Serialize SC2 profiles for auth responses without Mongoose `_id`/`__v` internals. */
export function serializeSc2Profiles(profiles: unknown) {
  if (!Array.isArray(profiles)) return [];
  return profiles.map((raw) => {
    const p = raw as ISc2Profile;
    return {
      region: p.region,
      realm: p.realm,
      profileId: String(p.profileId ?? ""),
      characterName: p.characterName,
      sc2PulseCharId: p.sc2PulseCharId ?? null,
      idSource: resolveProfileIdSource(p),
      mainRace: p.mainRace,
      currentMmr: p.currentMmr ?? null,
      peakMmr: p.peakMmr ?? null,
      currentLeague: p.currentLeague ?? null,
      raceRanks: (p.raceRanks ?? []).map((rr) => ({
        race: rr.race,
        mmr: rr.mmr ?? null,
        peakMmr: rr.peakMmr ?? rr.mmr ?? null,
        league: rr.league ?? null,
        wins: rr.wins ?? 0,
        losses: rr.losses ?? 0,
      })),
      lastSyncedAt: p.lastSyncedAt ? new Date(p.lastSyncedAt).toISOString() : null,
    };
  });
}

export function serializeActiveDrill(drill: unknown): ActiveDrillView | null {
  if (!drill || typeof drill !== "object") return null;
  const d = drill as Partial<ActiveDrillView> & Record<string, unknown>;
  if (!d.metricKey || !d.title) return null;
  return {
    title: String(d.title),
    metricKey: String(d.metricKey),
    targetValue: typeof d.targetValue === "number" ? d.targetValue : 0,
    howToPractice: String(d.howToPractice ?? ""),
    nextGamesGoal: String(d.nextGamesGoal ?? ""),
    remainingGames: typeof d.remainingGames === "number" ? d.remainingGames : 0,
    history: Array.isArray(d.history) ? d.history : [],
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
            idSource: "blizzard",
            mainRace: "Random",
            lastSyncedAt: new Date(),
          });
        }
      }
    }
  } catch (err) {
    // Blizzard SC2 API can be flaky; gracefully fall back to SC2 Pulse below
    console.warn(
      "[TZP.GG Auth] Blizzard profile discovery failed, falling back to SC2 Pulse:",
      err instanceof Error ? err.message : err,
    );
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
          idSource: "sc2pulse",
          mainRace: (hit.mainRace as Race) || "Random",
          currentMmr: hit.currentMmr ?? undefined,
          peakMmr: hit.peakMmr ?? undefined,
          currentLeague: hit.league ?? undefined,
          lastSyncedAt: new Date(),
        });
      }
    }
  } catch (err) {
    // Non-fatal if SC2 Pulse is temporarily unavailable
    console.warn(
      "[TZP.GG Auth] SC2 Pulse profile enrichment failed:",
      err instanceof Error ? err.message : err,
    );
  }

  return profiles;
}

const GuestLoginSchema = z.object({
  characterName: z.string().trim().min(2).max(32),
  preferredLocale: z.enum(["vi", "en"]).optional().default("en"),
  inviteCode: z.string().trim().max(64).optional(),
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

  const { characterName, preferredLocale, inviteCode } = parsed.data;
  const validatedInvite = validateInviteCode(inviteCode);
  const inviteRedeemStatus = inviteCode?.trim()
    ? validatedInvite
      ? "applied"
      : "invalid"
    : "none";

  if (!isDbConnected()) {
    const payload = {
      userId: `guest_${characterName.toLowerCase().replace(/[^a-z0-9]/g, "_")}`,
      displayName: characterName,
      sc2CharacterName: characterName,
      authProvider: "guest" as const,
    };
    res.json({
      token: signAuthToken(payload),
      user: {
        ...payload,
        preferredLocale,
        betaApproved: Boolean(validatedInvite),
        betaInviteCodeUsed: validatedInvite ?? null,
        aiQuotaUsage: { utcDate: "", count: 0 },
        persistenceMode: "ephemeral",
      },
      inviteRedeemStatus,
      betaAccessMode: env.BETA_ACCESS_MODE,
      betaDailyAiLimit: env.BETA_DAILY_AI_LIMIT,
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
      ...(validatedInvite
        ? { betaApproved: true, betaInviteCodeUsed: validatedInvite }
        : {}),
    });
  } else if (validatedInvite && !user.betaApproved) {
    await UserModel.updateOne(
      { _id: user._id },
      { $set: { betaApproved: true, betaInviteCodeUsed: validatedInvite } },
    );
    user.betaApproved = true;
    user.betaInviteCodeUsed = validatedInvite;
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
      betaApproved: Boolean(user.betaApproved),
      betaInviteCodeUsed: user.betaInviteCodeUsed ?? null,
      aiQuotaUsage: {
        utcDate: user.aiQuotaUsage?.utcDate ?? "",
        count: user.aiQuotaUsage?.count ?? 0,
      },
      sc2Profiles: serializeSc2Profiles(user.sc2Profiles ?? []),
      activeDrill: serializeActiveDrill(user.activeDrill),
    },
    inviteRedeemStatus,
    betaAccessMode: env.BETA_ACCESS_MODE,
    betaDailyAiLimit: env.BETA_DAILY_AI_LIMIT,
  });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  if (!isDbConnected() || !req.user) {
    res.json({
      user: req.user ?? null,
      bnetOAuthEnabled: hasBnetOAuthConfig,
      betaAccessMode: env.BETA_ACCESS_MODE,
      betaDailyAiLimit: env.BETA_DAILY_AI_LIMIT,
    });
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
      betaApproved: Boolean(user.betaApproved),
      betaInviteCodeUsed: user.betaInviteCodeUsed ?? null,
      aiQuotaUsage: {
        utcDate: user.aiQuotaUsage?.utcDate ?? "",
        count: user.aiQuotaUsage?.count ?? 0,
      },
      sc2Profiles: serializeSc2Profiles(user.sc2Profiles ?? []),
      activeDrill: serializeActiveDrill(user.activeDrill),
    },
    bnetOAuthEnabled: hasBnetOAuthConfig,
    betaAccessMode: env.BETA_ACCESS_MODE,
    betaDailyAiLimit: env.BETA_DAILY_AI_LIMIT,
  });
});

/** Redeem a Closed Beta invite code for the currently signed-in account (atomic `$set`). */
authRouter.post("/redeem-invite", requireAuth, async (req, res) => {
  const parsed = RedeemInviteInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "INVALID_INVITE_CODE",
      message: "Please enter a valid invite code. / Vui lòng nhập mã mời hợp lệ.",
      details: parsed.error.flatten(),
    });
    return;
  }

  const outcome = await redeemInviteCodeForUser(req.user!.userId, parsed.data.inviteCode);
  if (!outcome.ok) {
    const status = outcome.error === "USER_NOT_FOUND" ? 404 : 400;
    res.status(status).json({
      error: outcome.error,
      message:
        outcome.error === "USER_NOT_FOUND"
          ? "User account not found."
          : "Invite code is invalid or expired. / Mã mời không hợp lệ hoặc đã hết hạn.",
    });
    return;
  }

  res.status(200).json({
    betaApproved: true,
    betaInviteCodeUsed: outcome.code,
    persisted: outcome.persisted,
  });
});

authRouter.patch("/preferences", requireAuth, async (req, res) => {
  const parsed = z.object({ preferredLocale: z.enum(["vi", "en"]) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "INVALID_LOCALE", details: parsed.error.flatten() });
    return;
  }

  if (!isDbConnected() || !mongoose.isValidObjectId(req.user!.userId)) {
    res.json({ preferredLocale: parsed.data.preferredLocale, persisted: false });
    return;
  }

  const result = await UserModel.updateOne(
    { _id: req.user!.userId },
    { $set: { preferredLocale: parsed.data.preferredLocale } },
  );
  if (result.matchedCount === 0) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }
  res.json({ preferredLocale: parsed.data.preferredLocale, persisted: true });
});

/** Battle.net OAuth2 redirect (active when BNET_CLIENT_ID & BNET_CLIENT_SECRET are set). */
authRouter.get("/bnet", (req, res) => {
  if (!hasBnetOAuthConfig) {
    res.status(501).json({
      error: "BNET_OAUTH_NOT_CONFIGURED",
      message: "Battle.net OAuth2 is not configured yet. Use Quick Dev / Guest Login in local dev.",
    });
    return;
  }
  const inviteQuery = typeof req.query.invite === "string" ? req.query.invite.trim() : "";
  const state = createOAuthState(Date.now(), inviteQuery || undefined);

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
  // CSRF protection: `state` is mandatory and must match a pending OAuth state
  if (!state || !isValidOAuthState(state)) {
    res.status(400).json({
      error: "INVALID_OAUTH_STATE",
      message: "OAuth state is missing or invalid (CSRF protection).",
    });
    return;
  }
  const validatedInvite = validateInviteCode(extractOAuthStateInvite(state));
  oauthStates.delete(state);
  const consumedNow = Date.now();
  consumedOAuthStates.set(state, consumedNow + OAUTH_STATE_TTL_MS);
  pruneBoundedMap(consumedOAuthStates, consumedNow);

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
      signal: AbortSignal.timeout(8000),
    });
    if (!tokenResp.ok) throw new Error(`Token exchange failed (${tokenResp.status})`);
    const tokenJson = (await tokenResp.json()) as { access_token: string };

    const infoResp = await fetch("https://oauth.battle.net/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(8000),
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
        $setOnInsert: { preferredLocale: "en" },
        $set: {
          battleTag,
          displayName: battleTag,
          sc2CharacterName: primaryCharName,
          authProvider: "battlenet",
          ...(syncedProfiles.length > 0 ? { sc2Profiles: syncedProfiles } : {}),
          ...(validatedInvite
            ? { betaApproved: true, betaInviteCodeUsed: validatedInvite }
            : {}),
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
    res.redirect(`${primaryClientOrigin}/profile#token=${encodeURIComponent(jwtToken)}`);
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
authRouter.post("/agent/pair-init", requireAuth, requireBetaAccess, async (req, res) => {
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
  const now = new Date();
  // Atomic claim: only one concurrent request can consume the pairing code (findOneAndUpdate)
  const pairing = await AgentPairingModel.findOneAndUpdate(
    { code: cleanCode, consumedAt: { $exists: false }, expiresAt: { $gt: now } },
    { $set: { consumedAt: now } },
    { new: true },
  );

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
  if (
    !canAccessBetaFeature({
      mode: env.BETA_ACCESS_MODE,
      betaApproved: Boolean(user.betaApproved),
      role: user.role,
    })
  ) {
    res.status(403).json({
      error: "BETA_INVITE_REQUIRED",
      message:
        "TZP.GG is currently in Closed Beta. Please redeem an invite code before pairing Desktop Agent. / TZP.GG đang ở giai đoạn Closed Beta. Vui lòng nhập mã mời trước khi ghép nối Desktop Agent.",
    });
    return;
  }

  const { rawToken, tokenHash } = generateScopedAgentToken();
  const tokenId = `dev_${nanoid(10)}`;
  const scopes: ("agent:scout" | "agent:upload")[] = ["agent:scout", "agent:upload"];

  // Atomic $push of the new agent token (no read-modify-write)
  const pushResult = await UserModel.updateOne(
    { _id: user._id },
    {
      $push: {
        agentTokens: {
          tokenId,
          deviceName: parsed.data.deviceName,
          tokenHash,
          scopes,
          status: "ONLINE",
          lastSeenAt: now,
          createdAt: now,
        },
      },
    },
  );
  if (pushResult.matchedCount === 0) {
    res.status(404).json({ error: "USER_NOT_FOUND" });
    return;
  }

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

  // Atomic revoke: update the matched element in place (no read-modify-write)
  const now = new Date();
  await UserModel.updateOne(
    { _id: user._id, "agentTokens.tokenId": req.params.tokenId, "agentTokens.revokedAt": { $exists: false } },
    { $set: { "agentTokens.$.revokedAt": now, "agentTokens.$.status": "OFFLINE" } },
  );

  emitAgentConnectionChanged(String(user._id), {
    tokenId: target.tokenId,
    deviceName: target.deviceName,
    state: "OFFLINE",
    connected: false,
    updatedAt: new Date().toISOString(),
  });

  res.json({ revoked: true, tokenId: target.tokenId });
});
