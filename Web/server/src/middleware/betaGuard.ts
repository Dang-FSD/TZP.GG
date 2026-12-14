import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import type { BetaAccessMode, CoachSkippedReason } from "@tzp/shared-types";
import { isDbConnected } from "../config/db.js";
import { betaInviteCodes, env } from "../config/env.js";
import { UserModel } from "../models/User.js";

export const BETA_DAILY_QUOTA_REASON: CoachSkippedReason = "BETA_DAILY_QUOTA_REACHED";

export function normalizeInviteCode(raw: string | undefined | null): string {
  return String(raw || "").trim().toUpperCase();
}

/**
 * Case-insensitive invite code check against configured `BETA_INVITE_CODES`.
 * Returns the canonical uppercase code when valid, or `null` otherwise.
 */
export function validateInviteCode(
  rawCode: string | undefined | null,
  allowedCodes: readonly string[] = betaInviteCodes,
): string | null {
  const candidate = normalizeInviteCode(rawCode);
  if (!candidate) return null;
  const normalizedSet = new Set(
    allowedCodes.map((code) => normalizeInviteCode(code)).filter(Boolean),
  );
  if (normalizedSet.size === 0) return null;
  return normalizedSet.has(candidate) ? candidate : null;
}

export function getCurrentUtcDateString(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function canAccessBetaFeature(params: {
  mode: BetaAccessMode;
  betaApproved: boolean;
  role?: string | null;
}): boolean {
  if (params.mode !== "invite_only") return true;
  if (params.role === "admin") return true;
  return Boolean(params.betaApproved);
}

export interface DailyAiQuotaEvaluation {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  nextCount: number;
  utcDate: string;
  reason?: CoachSkippedReason;
}

/**
 * Pure daily UTC quota evaluator (used directly in unit tests and mirrors the
 * atomic MongoDB query semantics in `consumeDailyAiQuota`).
 */
export function evaluateDailyAiQuota(
  usage: { utcDate?: string | null; count?: number | null } | null | undefined,
  todayUtc: string,
  limit: number,
): DailyAiQuotaEvaluation {
  const safeLimit = Math.max(0, Math.floor(limit));
  const isSameDay = Boolean(usage?.utcDate && usage.utcDate === todayUtc);
  const currentUsed = isSameDay ? Math.max(0, Math.floor(Number(usage?.count ?? 0))) : 0;

  if (safeLimit <= 0 || currentUsed >= safeLimit) {
    return {
      allowed: false,
      used: currentUsed,
      limit: safeLimit,
      remaining: 0,
      nextCount: currentUsed,
      utcDate: todayUtc,
      reason: BETA_DAILY_QUOTA_REASON,
    };
  }

  const nextCount = currentUsed + 1;
  return {
    allowed: true,
    used: currentUsed,
    limit: safeLimit,
    remaining: Math.max(0, safeLimit - nextCount),
    nextCount,
    utcDate: todayUtc,
  };
}

/**
 * Atomically approves a user for Closed Beta after validating the invite code.
 * Never uses read-modify-`.save()` (AGENTS.md invariant #3).
 */
export async function redeemInviteCodeForUser(
  userId: string,
  rawCode: string,
  allowedCodes: readonly string[] = betaInviteCodes,
): Promise<
  | { ok: true; code: string; persisted: boolean }
  | { ok: false; error: "INVALID_INVITE_CODE" | "USER_NOT_FOUND" }
> {
  const matched = validateInviteCode(rawCode, allowedCodes);
  if (!matched) {
    return { ok: false, error: "INVALID_INVITE_CODE" };
  }

  if (!isDbConnected() || !mongoose.isValidObjectId(userId)) {
    return { ok: true, code: matched, persisted: false };
  }

  const result = await UserModel.updateOne(
    { _id: userId },
    {
      $set: {
        betaApproved: true,
        betaInviteCodeUsed: matched,
      },
    },
  );

  if (result.matchedCount === 0) {
    return { ok: false, error: "USER_NOT_FOUND" };
  }

  return { ok: true, code: matched, persisted: true };
}

export type ConsumeDailyAiQuotaResult =
  | {
      allowed: true;
      used: number;
      limit: number;
      remaining: number;
      utcDate: string;
    }
  | {
      allowed: false;
      reason: CoachSkippedReason;
      used: number;
      limit: number;
      remaining: 0;
      utcDate: string;
    };

/**
 * Atomically checks and increments `user.aiQuotaUsage` for the current UTC day
 * (`YYYY-MM-DD`). Uses conditional `findOneAndUpdate` (`$inc` / `$set`) so
 * parallel workers (`MAX_CONCURRENT_JOBS = 2`) can never bypass the daily cap
 * or trigger Mongoose `VersionError`.
 */
export async function consumeDailyAiQuota(
  userId: string,
  limit: number = env.BETA_DAILY_AI_LIMIT,
  now: Date = new Date(),
): Promise<ConsumeDailyAiQuotaResult> {
  const todayUtc = getCurrentUtcDateString(now);
  const safeLimit = Math.max(1, Math.floor(limit));

  if (!isDbConnected() || !mongoose.isValidObjectId(userId)) {
    return {
      allowed: true,
      used: 1,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - 1),
      utcDate: todayUtc,
    };
  }

  const trySameDayIncrement = () =>
    UserModel.findOneAndUpdate(
      {
        _id: userId,
        "aiQuotaUsage.utcDate": todayUtc,
        "aiQuotaUsage.count": { $lt: safeLimit },
      },
      { $inc: { "aiQuotaUsage.count": 1 } },
      { new: true, projection: { aiQuotaUsage: 1 } },
    ).lean();

  // 1. Same UTC day and still below daily cap -> atomic $inc
  const sameDay = await trySameDayIncrement();
  if (sameDay) {
    const used = sameDay.aiQuotaUsage?.count ?? 1;
    return {
      allowed: true,
      used,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - used),
      utcDate: todayUtc,
    };
  }

  // 2. New UTC day (or uninitialized field) -> atomic reset to count = 1
  const resetDay = await UserModel.findOneAndUpdate(
    {
      _id: userId,
      "aiQuotaUsage.utcDate": { $ne: todayUtc },
    },
    { $set: { aiQuotaUsage: { utcDate: todayUtc, count: 1 } } },
    { new: true, projection: { aiQuotaUsage: 1 } },
  ).lean();
  if (resetDay) {
    const used = resetDay.aiQuotaUsage?.count ?? 1;
    return {
      allowed: true,
      used,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - used),
      utcDate: todayUtc,
    };
  }

  // 3. Handle concurrent midnight rollover: another worker may have just reset
  // `utcDate` to `todayUtc` with `count = 1` between step 1 and step 2.
  const retrySameDay = await trySameDayIncrement();
  if (retrySameDay) {
    const used = retrySameDay.aiQuotaUsage?.count ?? 1;
    return {
      allowed: true,
      used,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - used),
      utcDate: todayUtc,
    };
  }

  const existing = await UserModel.findById(userId).select("aiQuotaUsage").lean();
  if (!existing) {
    return {
      allowed: true,
      used: 0,
      limit: safeLimit,
      remaining: safeLimit,
      utcDate: todayUtc,
    };
  }

  return {
    allowed: false,
    reason: BETA_DAILY_QUOTA_REASON,
    used: existing.aiQuotaUsage?.count ?? safeLimit,
    limit: safeLimit,
    remaining: 0,
    utcDate: todayUtc,
  };
}

/**
 * Express middleware that enforces `BETA_ACCESS_MODE === "invite_only"`.
 * Must be placed AFTER `requireAuth` / `requireUserOrAgentUpload`.
 * Keeps `/demo`, `/academy`, `/download`, `/r/:shareId` completely open.
 */
export async function requireBetaAccess(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (env.BETA_ACCESS_MODE !== "invite_only") {
    next();
    return;
  }

  if (!req.user?.userId) {
    res.status(401).json({ error: "AUTH_REQUIRED", message: "Sign in required." });
    return;
  }

  if (!isDbConnected() || !mongoose.isValidObjectId(req.user.userId)) {
    res.status(403).json({
      error: "BETA_INVITE_REQUIRED",
      message:
        "TZP.GG is currently in Closed Beta. Please redeem an invite code to unlock this action. / TZP.GG đang ở giai đoạn Closed Beta. Vui lòng nhập mã mời để mở khóa tính năng này.",
    });
    return;
  }

  const user = await UserModel.findById(req.user.userId)
    .select("betaApproved role")
    .lean();
  if (
    user &&
    canAccessBetaFeature({
      mode: env.BETA_ACCESS_MODE,
      betaApproved: Boolean(user.betaApproved),
      role: user.role,
    })
  ) {
    next();
    return;
  }

  res.status(403).json({
    error: "BETA_INVITE_REQUIRED",
    message:
      "TZP.GG is currently in Closed Beta. Please enter an invite code to unlock replay uploads, re-analysis, and Desktop Agent pairing. / TZP.GG đang ở giai đoạn Closed Beta. Vui lòng nhập mã mời để mở khóa tải replay, phân tích lại và ghép nối Desktop Agent.",
  });
}
