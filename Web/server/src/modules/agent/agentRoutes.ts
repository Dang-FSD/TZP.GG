import { Router } from "express";
import { z } from "zod";
import type { AgentDeviceState, LiveScoutingPayload, ScoutingReportDTO } from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { env } from "../../config/env.js";
import { UserModel } from "../../models/User.js";
import {
  emitAgentConnectionChanged,
  emitLiveMatchStarted,
  emitLivePostGame,
  emitLiveScouting,
} from "../../realtime/socket.js";
import { requireAgentScope, requireAuth } from "../auth/authMiddleware.js";
import {
  cleanSc2DisplayName,
  getSc2PulseCharacterReport,
  sanitizeFairPlayScoutingReport,
  searchSc2PulseCharacters,
} from "../scouting/scoutingService.js";

export const agentRouter = Router();
const liveMatchEpochs = new Map<string, { epoch: number; lastSeen: number }>();
const LIVE_MATCH_EPOCH_TTL_MS = 5 * 60 * 1000;

/** Prune stale live-match epochs (TTL) so the map cannot grow unbounded. */
function pruneLiveMatchEpochs(): void {
  const now = Date.now();
  for (const [key, entry] of liveMatchEpochs) {
    if (now - entry.lastSeen > LIVE_MATCH_EPOCH_TTL_MS) {
      liveMatchEpochs.delete(key);
    }
  }
}

function nextLiveMatchEpoch(userId: string): number {
  pruneLiveMatchEpochs();
  const cur = liveMatchEpochs.get(userId);
  const epoch = (cur?.epoch ?? 0) + 1;
  liveMatchEpochs.set(userId, { epoch, lastSeen: Date.now() });
  return epoch;
}

function isCurrentEpoch(userId: string, epoch: number): boolean {
  const cur = liveMatchEpochs.get(userId);
  return cur?.epoch === epoch;
}

/** Persist a lightweight desktop live state on the user (atomic $set). */
async function saveDesktopLiveState(userId: string, state: string): Promise<void> {
  const map: Record<string, AgentDeviceState> = {
    IDLE: "IDLE",
    LOADING: "LOADING",
    IN_GAME_PASSIVE: "IN_GAME",
    POST_GAME: "IDLE",
  };
  const s = map[state] ?? "IDLE";
  await UserModel.updateOne(
    { _id: userId },
    { $set: { desktopLiveState: { state: s, updatedAt: new Date() } } },
  ).catch((err) => {
    console.warn("[TZP.GG Desktop] Failed to persist desktop live state:", err instanceof Error ? err.message : err);
  });
}

function buildImmediateScoutingPayload(params: {
  opponentName: string;
  opponentRace: string;
  opponentType?: "user" | "computer";
  aiDifficulty?: string;
  region: string;
  mapName?: string;
}): LiveScoutingPayload {
  const rawName = params.opponentName.trim();
  const inferredComputer =
    params.opponentType === "computer" ||
    /^a\.?i\.?\s*\d*/i.test(rawName) ||
    /^computer\b/i.test(rawName);
  const cleanName = cleanSc2DisplayName(rawName);

  if (inferredComputer) {
    const diffMatch = rawName.match(/\(([^)]+)\)/);
    return {
      opponentName: rawName || "A.I. 1",
      opponentRace: params.opponentRace || "Random",
      opponentType: "computer",
      aiDifficulty: params.aiDifficulty || diffMatch?.[1]?.trim() || "Standard",
      mapName: params.mapName,
      region: params.region || "CUSTOM",
      detectedAt: new Date().toISOString(),
      fairPlayPublicOnly: true,
      scoutingReport: null,
      note: "AI Practice Opponent — Custom / Vs. A.I. match detected.",
    };
  }

  return {
    opponentName: cleanName || "Unknown Opponent",
    opponentRace: params.opponentRace || "Random",
    opponentType: "user",
    mapName: params.mapName,
    region: params.region || "US",
    detectedAt: new Date().toISOString(),
    fairPlayPublicOnly: true,
    scoutingReport: null,
    note: "Fetching public Ladder stats for your opponent...",
  };
}

const HeartbeatSchema = z.object({
  state: z.enum(["ONLINE", "IDLE", "LOADING", "IN_GAME", "OFFLINE"]).default("IDLE"),
  agentVersion: z.string().max(32).optional(),
});

const LiveMatchSchema = z.object({
  state: z.enum(["IDLE", "LOADING", "IN_GAME_PASSIVE", "POST_GAME"]),
  opponentName: z.string().trim().max(64).optional().default(""),
  opponentRace: z.string().trim().max(24).optional().default("Random"),
  opponentType: z.enum(["user", "computer"]).optional().default("user"),
  aiDifficulty: z.string().trim().max(32).optional(),
  mapName: z.string().trim().max(96).optional(),
  region: z.string().trim().max(8).optional().default("US"),
});

async function updateDeviceState(
  userId: string,
  tokenId: string,
  deviceName: string,
  state: AgentDeviceState,
): Promise<void> {
  const now = new Date();
  if (isDbConnected()) {
    await UserModel.updateOne(
      { _id: userId, "agentTokens.tokenId": tokenId },
      {
        $set: {
          "agentTokens.$.status": state,
          "agentTokens.$.lastSeenAt": now,
        },
      },
    );
  }
  emitAgentConnectionChanged(userId, {
    tokenId,
    deviceName,
    state,
    connected: state !== "OFFLINE",
    updatedAt: now.toISOString(),
  });
}

async function resolveOpponentScouting(params: {
  opponentName: string;
  opponentRace: string;
  opponentType?: "user" | "computer";
  aiDifficulty?: string;
  region: string;
  mapName?: string;
}): Promise<LiveScoutingPayload> {
  const startedAt = performance.now();
  let report: ScoutingReportDTO | null = null;
  let note: string | undefined;

  /**
   * FAIR-PLAY & PRIVACY LOCK:
   * Only public SC2 Pulse ladder stats are ever queried or returned here.
   * Private replay files, build orders, or opponent archetypes are strictly forbidden on Loading.
   */
  const rawName = params.opponentName.trim();
  const inferredComputer =
    params.opponentType === "computer" ||
    /^a\.?i\.?\s*\d*/i.test(rawName) ||
    /^computer\b/i.test(rawName);

  if (inferredComputer) {
    const diffMatch = rawName.match(/\(([^)]+)\)/);
    const aiDifficulty = params.aiDifficulty || diffMatch?.[1]?.trim() || "Standard";
    console.log(
      `[LIVE_SCOUT_TIMING] Server resolveOpponentScouting (AI Practice skip): ${(performance.now() - startedAt).toFixed(1)}ms`,
    );
    return {
      opponentName: rawName || "A.I. 1",
      opponentRace: params.opponentRace || "Random",
      opponentType: "computer",
      aiDifficulty,
      mapName: params.mapName,
      region: params.region || "CUSTOM",
      detectedAt: new Date().toISOString(),
      fairPlayPublicOnly: true,
      scoutingReport: null,
      note: "AI Practice Opponent — Custom / Vs. A.I. match detected.",
    };
  }

  const cleanName = cleanSc2DisplayName(rawName);
  if (cleanName) {
    try {
      let searchRes = await searchSc2PulseCharacters(cleanName, params.region, 1400);
      // If the requested region has no results, retry without a region filter
      if (searchRes.items.length === 0) {
        searchRes = await searchSc2PulseCharacters(cleanName, undefined, 1400);
      }
      const exact =
        searchRes.items.find((c) => c.name.toLowerCase() === cleanName.toLowerCase()) ??
        searchRes.items[0];
      if (exact) {
        report = sanitizeFairPlayScoutingReport(
          await getSc2PulseCharacterReport(exact.characterId, exact.name, 1400),
        );
      } else {
        note = "Opponent not found on public SC2 Ladder (custom game or unranked barcode).";
      }
    } catch (err) {
      console.warn(
        "[TZP.GG Agent] Opponent ladder lookup failed:",
        err instanceof Error ? err.message : err,
      );
      note = "Public ladder lookup temporarily throttled — showing opponent name & race only.";
    }
  } else {
    note = "No opponent name detected yet.";
  }

  console.log(
    `[LIVE_SCOUT_TIMING] Server resolveOpponentScouting (${cleanName || "empty"}, source=${report?.source ?? "none"}): ${Math.round(performance.now() - startedAt)}ms`,
  );

  return {
    opponentName: cleanName || "Unknown Opponent",
    opponentRace: params.opponentRace || "Random",
    opponentType: "user",
    mapName: params.mapName,
    region: report?.region || params.region || "US",
    detectedAt: new Date().toISOString(),
    fairPlayPublicOnly: true,
    scoutingReport: report,
    note,
  };
}

/** Local Agent Heartbeat: updates device online/idle/loading/in-game state in real time. */
agentRouter.post("/heartbeat", requireAgentScope("agent:scout"), async (req, res) => {
  const parsed = HeartbeatSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  await updateDeviceState(
    req.user!.userId,
    req.agentDevice!.tokenId,
    req.agentDevice!.deviceName,
    parsed.data.state,
  );

  res.json({ ok: true, state: parsed.data.state, timestamp: new Date().toISOString() });
});

/**
 * Local Agent Live Match State Machine Receiver (100% Warden-Safe):
 * - LOADING: performs SC2 Pulse opponent lookup & emits `live:scouting` to second monitor.
 * - IN_GAME_PASSIVE: emits quiet `live:match_started` ONLY; zero gameplay alerts/hints.
 * - IDLE / POST_GAME: updates agent device status to IDLE.
 */
agentRouter.post("/live-match", requireAgentScope("agent:scout"), async (req, res) => {
  const parsed = LiveMatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  const userId = req.user!.userId;
  const { tokenId, deviceName } = req.agentDevice!;
  const { state, opponentName, opponentRace, opponentType, aiDifficulty, mapName, region } = parsed.data;
  const epoch = nextLiveMatchEpoch(userId);

  if (state === "LOADING") {
    await updateDeviceState(userId, tokenId, deviceName, "LOADING");
    const scoutingParams = {
      opponentName,
      opponentRace,
      opponentType,
      aiDifficulty,
      region,
      mapName,
    };
    const immediate = buildImmediateScoutingPayload(scoutingParams);
    emitLiveScouting(userId, immediate);
    res.json({ ok: true, state: "LOADING", scouting: immediate });
    void resolveOpponentScouting(scoutingParams)
      .then((payload) => {
        if (isCurrentEpoch(userId, epoch)) emitLiveScouting(userId, payload);
      })
      .catch((err: unknown) => {
        console.warn(
          "[TZP.GG Agent] Background opponent scouting failed:",
          err instanceof Error ? err.message : err,
        );
      });
    return;
  }

  if (state === "IN_GAME_PASSIVE") {
    // Strictly silent in-game compliance: emit ONLY passive match_started signal
    await updateDeviceState(userId, tokenId, deviceName, "IN_GAME");
    emitLiveMatchStarted(userId);
    res.json({ ok: true, state: "IN_GAME_PASSIVE", silentMode: true });
    return;
  }

  if (state === "POST_GAME") {
    await updateDeviceState(userId, tokenId, deviceName, "IDLE");
    emitLivePostGame(userId);
    res.json({ ok: true, state: "POST_GAME" });
    return;
  }

  await updateDeviceState(userId, tokenId, deviceName, "IDLE");
  res.json({ ok: true, state });
});

/**
 * TZP.GG Desktop App Live State Machine Receiver (authenticated via user session JWT):
 * Allows the Electron Desktop App to drive the exact same 4-phase Warden-Safe Live Hub
 * (`IDLE` -> `LOADING` -> `IN_GAME_PASSIVE` -> `POST_GAME`) right after sign-in.
 */
agentRouter.post("/desktop-live-match", requireAuth, async (req, res) => {
  const parsed = LiveMatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  const userId = req.user!.userId;
  const { state, opponentName, opponentRace, opponentType, aiDifficulty, mapName, region } = parsed.data;
  const nowIso = new Date().toISOString();
  const epoch = nextLiveMatchEpoch(userId);
  // Persist a lightweight desktop live state (used by /profile so it does not report OFFLINE).
  // Fire-and-forget so AI/empty-name LOADING responses stay on the <10ms fast path.
  void saveDesktopLiveState(userId, state);

  if (state === "LOADING") {
    emitAgentConnectionChanged(userId, {
      tokenId: "desktop_app",
      deviceName: "TZP.GG Desktop",
      state: "LOADING",
      connected: true,
      updatedAt: nowIso,
    });
    const scoutingParams = {
      opponentName,
      opponentRace,
      opponentType,
      aiDifficulty,
      region,
      mapName,
    };
    const immediate = buildImmediateScoutingPayload(scoutingParams);
    emitLiveScouting(userId, immediate);
    const quickResponse =
      immediate.opponentType === "computer" ||
      !cleanSc2DisplayName(String(scoutingParams.opponentName ?? ""));
    if (req.query.wait === "1" && !quickResponse) {
      // Wait at most 2.5s for the public Ladder report in the HTTP response.
      const payload = await Promise.race([
        resolveOpponentScouting(scoutingParams).catch((err: unknown) => {
          console.warn(
            "[TZP.GG Desktop] Opponent scouting failed:",
            err instanceof Error ? err.message : err,
          );
          return null;
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
      if (payload) {
        if (isCurrentEpoch(userId, epoch)) emitLiveScouting(userId, payload);
        res.json({
          ok: true,
          state: "LOADING",
          scouting: payload,
          enrichState: payload.scoutingReport ? "ready" : "unavailable",
        });
      } else {
        res.json({ ok: true, state: "LOADING", scouting: immediate, enrichState: "unavailable" });
      }
      return;
    }
    res.json({ ok: true, state: "LOADING", scouting: immediate, enrichState: "unavailable" });
    void resolveOpponentScouting(scoutingParams)
      .then((payload) => {
        if (isCurrentEpoch(userId, epoch)) emitLiveScouting(userId, payload);
      })
      .catch((err: unknown) => {
        console.warn(
          "[TZP.GG Desktop] Background opponent scouting failed:",
          err instanceof Error ? err.message : err,
        );
      });
    return;
  }

  if (state === "IN_GAME_PASSIVE") {
    emitAgentConnectionChanged(userId, {
      tokenId: "desktop_app",
      deviceName: "TZP.GG Desktop",
      state: "IN_GAME",
      connected: true,
      updatedAt: nowIso,
    });
    emitLiveMatchStarted(userId);
    res.json({ ok: true, state: "IN_GAME_PASSIVE", silentMode: true });
    return;
  }

  if (state === "POST_GAME") {
    emitAgentConnectionChanged(userId, {
      tokenId: "desktop_app",
      deviceName: "TZP.GG Desktop",
      state: "IDLE",
      connected: true,
      updatedAt: nowIso,
    });
    emitLivePostGame(userId);
    res.json({ ok: true, state: "POST_GAME" });
    return;
  }

  emitAgentConnectionChanged(userId, {
    tokenId: "desktop_app",
    deviceName: "TZP.GG Desktop",
    state: "IDLE",
    connected: true,
    updatedAt: nowIso,
  });
  res.json({ ok: true, state: "IDLE" });
});

/**
 * Dev/Local Simulator endpoint so players can test Live Hub (`LOADING` -> `IN_GAME_PASSIVE` -> `IDLE`)
 * on a second monitor without needing StarCraft II open.
 */
agentRouter.post("/simulate-live", requireAuth, async (req, res) => {
  if (env.NODE_ENV === "production") {
    res.status(403).json({ error: "SIMULATOR_DISABLED_IN_PROD" });
    return;
  }
  const parsed = LiveMatchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  const userId = req.user!.userId;
  const { state, opponentName, opponentRace, opponentType, aiDifficulty, mapName, region } = parsed.data;

  if (state === "LOADING") {
    emitAgentConnectionChanged(userId, {
      tokenId: "sim_device",
      deviceName: "Simulated SC2 Client",
      state: "LOADING",
      connected: true,
      updatedAt: new Date().toISOString(),
    });
    const payload = await resolveOpponentScouting({
      opponentName: opponentName || (opponentType === "computer" ? "A.I. 1 (Very Hard)" : "Serral"),
      opponentRace: opponentRace || "Zerg",
      opponentType,
      aiDifficulty,
      region: region || "EU",
      mapName: mapName || "Fear and Faith LE",
    });
    emitLiveScouting(userId, payload);
    res.json({ ok: true, simulated: true, state: "LOADING", scouting: payload });
    return;
  }

  if (state === "IN_GAME_PASSIVE") {
    emitAgentConnectionChanged(userId, {
      tokenId: "sim_device",
      deviceName: "Simulated SC2 Client",
      state: "IN_GAME",
      connected: true,
      updatedAt: new Date().toISOString(),
    });
    emitLiveMatchStarted(userId);
    res.json({ ok: true, simulated: true, state: "IN_GAME_PASSIVE" });
    return;
  }

  if (state === "POST_GAME") {
    emitAgentConnectionChanged(userId, {
      tokenId: "sim_device",
      deviceName: "Simulated SC2 Client",
      state: "IDLE",
      connected: true,
      updatedAt: new Date().toISOString(),
    });
    emitLivePostGame(userId);
    res.json({ ok: true, simulated: true, state: "POST_GAME" });
    return;
  }

  emitAgentConnectionChanged(userId, {
    tokenId: "sim_device",
    deviceName: "Simulated SC2 Client",
    state: "IDLE",
    connected: true,
    updatedAt: new Date().toISOString(),
  });
  res.json({ ok: true, simulated: true, state });
});
