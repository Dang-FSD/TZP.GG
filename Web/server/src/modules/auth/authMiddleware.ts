import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { AgentScope } from "@tzp/shared-types";
import { isDbConnected } from "../../config/db.js";
import { env } from "../../config/env.js";
import { UserModel } from "../../models/User.js";

export interface AuthUserPayload {
  userId: string;
  displayName: string;
  sc2CharacterName: string;
  authProvider: "guest" | "battlenet";
}

export interface AgentDeviceContext {
  tokenId: string;
  deviceName: string;
  scopes: AgentScope[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
      agentDevice?: AgentDeviceContext;
    }
  }
}

export function signAuthToken(payload: AuthUserPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: "30d" });
}

export function hashAgentToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateScopedAgentToken(): { rawToken: string; tokenHash: string } {
  const rawToken = `tzp_ag_${crypto.randomBytes(32).toString("hex")}`;
  return { rawToken, tokenHash: hashAgentToken(rawToken) };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "UNAUTHORIZED", message: "Missing Bearer token." });
    return;
  }
  const token = header.slice(7);
  try {
    req.user = jwt.verify(token, env.JWT_SECRET) as AuthUserPayload;
    next();
  } catch (err) {
    if (err instanceof Error && (err as { name?: string }).name === "TokenExpiredError") {
      res.status(401).json({
        error: "SESSION_EXPIRED",
        message: "Session expired or invalid token.",
      });
      return;
    }
    res.status(401).json({ error: "INVALID_TOKEN", message: "Session expired or invalid token." });
  }
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    try {
      req.user = jwt.verify(header.slice(7), env.JWT_SECRET) as AuthUserPayload;
    } catch (err) {
      // Ignore invalid token on optional endpoints, but keep a diagnostic trail.
      console.warn(
        "[TZP.GG Auth] Optional auth token rejected:",
        err instanceof Error ? err.message : err,
      );
    }
  }
  next();
}

async function resolveAgentToken(
  rawToken: string,
  requiredScope: AgentScope,
): Promise<{ user: AuthUserPayload; device: AgentDeviceContext } | null> {
  if (!isDbConnected() || !rawToken.startsWith("tzp_ag_")) return null;
  const tokenHash = hashAgentToken(rawToken);
  const userDoc = await UserModel.findOne({
    agentTokens: {
      $elemMatch: {
        tokenHash,
        revokedAt: { $exists: false },
      },
    },
  });
  if (!userDoc) return null;

  const entry = userDoc.agentTokens.find((t) => t.tokenHash === tokenHash && !t.revokedAt);
  if (!entry || !entry.scopes.includes(requiredScope)) return null;

  return {
    user: {
      userId: String(userDoc._id),
      displayName: userDoc.displayName,
      sc2CharacterName: userDoc.sc2CharacterName,
      authProvider: userDoc.authProvider,
    },
    device: {
      tokenId: entry.tokenId,
      deviceName: entry.deviceName,
      scopes: entry.scopes,
    },
  };
}

/** Authenticates Local Desktop Agent requests using Scoped Agent Token (SHA-256 verified). */
export function requireAgentScope(scope: AgentScope) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      res.status(401).json({ error: "AGENT_UNAUTHORIZED", message: "Missing Agent Bearer token." });
      return;
    }
    const rawToken = header.slice(7).trim();
    const resolved = await resolveAgentToken(rawToken, scope);
    if (!resolved) {
      res.status(401).json({
        error: "AGENT_TOKEN_INVALID",
        message: "Agent token is revoked, invalid, or lacks required scope.",
      });
      return;
    }
    req.user = resolved.user;
    req.agentDevice = resolved.device;
    next();
  };
}

/** Accepts either a Web User JWT OR a Local Agent Token with `agent:upload` scope. */
export async function requireUserOrAgentUpload(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "UNAUTHORIZED", message: "Missing Bearer token." });
    return;
  }
  const rawToken = header.slice(7).trim();
  if (rawToken.startsWith("tzp_ag_")) {
    const resolved = await resolveAgentToken(rawToken, "agent:upload");
    if (!resolved) {
      res.status(401).json({
        error: "AGENT_TOKEN_INVALID",
        message: "Agent token is invalid, revoked, or missing agent:upload scope.",
      });
      return;
    }
    req.user = resolved.user;
    req.agentDevice = resolved.device;
    next();
    return;
  }

  try {
    req.user = jwt.verify(rawToken, env.JWT_SECRET) as AuthUserPayload;
    next();
  } catch (err) {
    if (err instanceof Error && (err as { name?: string }).name === "TokenExpiredError") {
      res.status(401).json({
        error: "SESSION_EXPIRED",
        message: "Session expired or invalid token.",
      });
      return;
    }
    res.status(401).json({ error: "INVALID_TOKEN", message: "Session expired or invalid token." });
  }
}
