import { Router } from "express";
import { z } from "zod";
import type { AgentDeviceState, LiveScoutingPayload, ScoutingReportDTO } from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { env } from "../../config/env.js";
import { UserModel } from "../../models/User.js";
import {
  emitAgentConnectionChanged,
  emitLiveMatchStarted,
  emitLiveScouting,
} from "../../realtime/socket.js";
import { requireAgentScope, requireAuth } from "../auth/authMiddleware.js";
import {
  getSc2PulseCharacterReport,
  searchSc2PulseCharacters,
} from "../scouting/scoutingService.js";

export const agentRouter = Router();

const HeartbeatSchema = z.object({
  state: z.enum(["ONLINE", "IDLE", "LOADING", "IN_GAME", "OFFLINE"]).default("IDLE"),
  agentVersion: z.string().max(32).optional(),
});

const LiveMatchSchema = z.object({
  state: z.enum(["IDLE", "LOADING", "IN_GAME_PASSIVE", "POST_GAME"]),
  opponentName: z.string().trim().max(64).optional().default(""),
  opponentRace: z.string().trim().max(24).optional().default("Random"),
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
  region: string;
  mapName?: string;
}): Promise<LiveScoutingPayload> {
  let report: ScoutingReportDTO | null = null;
  let note: string | undefined;

  const cleanName = params.opponentName.trim();
  if (cleanName) {
    try {
      const searchRes = await searchSc2PulseCharacters(cleanName, params.region);
      const exact =
        searchRes.items.find((c) => c.name.toLowerCase() === cleanName.toLowerCase()) ??
        searchRes.items[0];
      if (exact) {
        report = await getSc2PulseCharacterReport(exact.characterId, exact.name);
      } else {
        note = "Opponent not found on SC2 Pulse (custom game or unranked barcode).";
      }
    } catch {
      note = "SC2 Pulse temporarily throttled — showing opponent name & race only.";
    }
  }

  return {
    opponentName: cleanName || "Unknown Opponent",
    opponentRace: params.opponentRace || "Random",
    mapName: params.mapName,
    region: params.region || "US",
    detectedAt: new Date().toISOString(),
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
  const { state, opponentName, opponentRace, mapName, region } = parsed.data;

  if (state === "LOADING") {
    await updateDeviceState(userId, tokenId, deviceName, "LOADING");
    const payload = await resolveOpponentScouting({
      opponentName,
      opponentRace,
      region,
      mapName,
    });
    emitLiveScouting(userId, payload);
    res.json({ ok: true, state: "LOADING", scouting: payload });
    return;
  }

  if (state === "IN_GAME_PASSIVE") {
    // Strictly silent in-game compliance: emit ONLY passive match_started signal
    await updateDeviceState(userId, tokenId, deviceName, "IN_GAME");
    emitLiveMatchStarted(userId);
    res.json({ ok: true, state: "IN_GAME_PASSIVE", silentMode: true });
    return;
  }

  await updateDeviceState(userId, tokenId, deviceName, "IDLE");
  res.json({ ok: true, state });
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
  const { state, opponentName, opponentRace, mapName, region } = parsed.data;

  if (state === "LOADING") {
    emitAgentConnectionChanged(userId, {
      tokenId: "sim_device",
      deviceName: "Simulated SC2 Client",
      state: "LOADING",
      connected: true,
      updatedAt: new Date().toISOString(),
    });
    const payload = await resolveOpponentScouting({
      opponentName: opponentName || "Serral",
      opponentRace: opponentRace || "Zerg",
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

  emitAgentConnectionChanged(userId, {
    tokenId: "sim_device",
    deviceName: "Simulated SC2 Client",
    state: "IDLE",
    connected: true,
    updatedAt: new Date().toISOString(),
  });
  res.json({ ok: true, simulated: true, state });
});
