import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer } from "socket.io";
import jwt from "jsonwebtoken";
import type {
  AgentConnectionPayload,
  AnalysisCompletedPayload,
  AnalysisFailedPayload,
  AnalysisProgressPayload,
  AnalysisTelemetryReadyPayload,
  ClientToServerEvents,
  CoachNoteDTO,
  LiveScoutingPayload,
  ProfileStatsDTO,
  ServerToClientEvents,
} from "@tzp/shared-types";
import { env } from "../config/env.js";
import { UserMatchModel } from "../models/UserMatch.js";

let ioInstance: SocketIOServer<ClientToServerEvents, ServerToClientEvents> | null = null;

const LOCAL_DEV_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

export function initSocketGateway(httpServer: HttpServer) {
  ioInstance = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (
          !origin ||
          origin === env.CLIENT_ORIGIN ||
          (env.NODE_ENV !== "production" && LOCAL_DEV_ORIGIN_RE.test(origin))
        ) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin ${origin} not allowed by Socket.io CORS`));
      },
      credentials: true,
    },
  });

  ioInstance.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (token) {
      try {
        const decoded = jwt.verify(token, env.JWT_SECRET) as { userId: string };
        socket.data.userId = decoded.userId;
      } catch (err) {
        // Expired/invalid JWT: flag the socket so we can tell the client instead of failing silently
        if (err instanceof jwt.TokenExpiredError || (err instanceof Error && (err as { name?: string }).name === "TokenExpiredError")) {
          socket.data.tokenExpired = true;
        }
        // Allow anonymous connection for public share viewers, just don't bind user room
      }
    }
    next();
  });

  ioInstance.on("connection", (socket) => {
    const userId = socket.data.userId as string | undefined;
    if (socket.data.tokenExpired) {
      socket.emit("auth_expired", { reason: "token_expired" });
    }
    if (userId) {
      socket.join(`user:${userId}`);
    }

    socket.on("room:join_match", async (userMatchId) => {
      if (!userMatchId || typeof userMatchId !== "string") return;
      const userId = socket.data.userId as string | undefined;
      try {
        const um = await UserMatchModel.findById(userMatchId).lean();
        // ACL: only the owner (or a signed-in viewer of a non-private match) may join.
        // Anonymous viewers may still follow public/unlisted matches.
        if (um?.share?.visibility === "private" && String(um.userId) !== userId) {
          socket.emit("room:join_match_denied", { userMatchId, reason: "private" });
          return;
        }
        socket.join(`userMatch:${userMatchId}`);
      } catch (err) {
        console.warn(
          "[TZP.GG Socket] room:join_match lookup failed for",
          userMatchId,
          err instanceof Error ? err.message : err,
        );
        // Unknown match id: still join the (empty) room, mirroring the old behaviour
        socket.join(`userMatch:${userMatchId}`);
      }
    });

    socket.on("room:leave_match", (userMatchId) => {
      if (userMatchId) socket.leave(`userMatch:${userMatchId}`);
    });
  });

  return ioInstance;
}

export function emitAnalysisProgress(userId: string, payload: AnalysisProgressPayload): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).to(`userMatch:${payload.userMatchId}`).emit("analysis:progress", payload);
}

export function emitAnalysisTelemetryReady(
  userId: string,
  payload: AnalysisTelemetryReadyPayload,
): void {
  if (!ioInstance) return;
  ioInstance
    .to(`user:${userId}`)
    .to(`userMatch:${payload.userMatchId}`)
    .emit("analysis:telemetry_ready", payload);
}

export function emitAnalysisCompleted(userId: string, payload: AnalysisCompletedPayload): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).to(`userMatch:${payload.userMatchId}`).emit("analysis:completed", payload);
}

export function emitAnalysisFailed(userId: string, payload: AnalysisFailedPayload): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).to(`userMatch:${payload.userMatchId}`).emit("analysis:failed", payload);
}

export function emitNoteCreated(userMatchId: string, note: CoachNoteDTO): void {
  if (!ioInstance) return;
  ioInstance.to(`userMatch:${userMatchId}`).emit("note:created", { userMatchId, note });
}

export function emitNoteDeleted(userMatchId: string, noteId: string): void {
  if (!ioInstance) return;
  ioInstance.to(`userMatch:${userMatchId}`).emit("note:deleted", { userMatchId, noteId });
}

export function emitAgentConnectionChanged(userId: string, payload: AgentConnectionPayload): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit("agent:connection_changed", payload);
}

export function emitProfileStatsUpdated(userId: string, payload: ProfileStatsDTO): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit("profile:stats_updated", payload);
}

export function emitLiveScouting(userId: string, payload: LiveScoutingPayload): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit("live:scouting", payload);
}

export function emitLiveMatchStarted(userId: string): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit("live:match_started", {
    status: "IN_GAME_PASSIVE",
    startedAt: new Date().toISOString(),
  });
}

export function emitLivePostGame(userId: string): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit("live:post_game", {
    status: "POST_GAME",
    endedAt: new Date().toISOString(),
  });
}
