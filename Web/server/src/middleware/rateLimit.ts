import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
}

/**
 * Zero-dependency in-memory sliding-window rate limiter.
 * Keeps a bounded timestamp map per key (default cap: 5,000 keys) so Render Free
 * RAM usage stays tiny even under abusive traffic.
 */
export class SlidingWindowRateLimiter {
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxKeys: number;
  private readonly hits = new Map<string, number[]>();

  constructor(options: { windowMs: number; maxRequests: number; maxKeys?: number }) {
    this.windowMs = Math.max(1_000, options.windowMs);
    this.maxRequests = Math.max(1, options.maxRequests);
    this.maxKeys = Math.max(100, options.maxKeys ?? 5_000);
  }

  check(key: string, nowMs = Date.now()): RateLimitCheckResult {
    const cutoff = nowMs - this.windowMs;
    const prev = this.hits.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      this.hits.set(key, active);
      const oldest = active[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        retryAfterSec,
      };
    }

    active.push(nowMs);
    this.hits.set(key, active);

    if (this.hits.size > this.maxKeys) {
      this.prune(nowMs);
    }

    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSec: 0,
    };
  }

  reset(): void {
    this.hits.clear();
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    for (const [k, timestamps] of this.hits.entries()) {
      const kept = timestamps.filter((ts) => ts > cutoff);
      if (kept.length === 0) {
        this.hits.delete(k);
      } else {
        this.hits.set(k, kept);
      }
    }
    while (this.hits.size > this.maxKeys) {
      const oldestKey = this.hits.keys().next().value;
      if (oldestKey === undefined) break;
      this.hits.delete(oldestKey);
    }
  }
}

export function extractClientIp(req: Request): string {
  const direct = req.ip || req.socket?.remoteAddress || "unknown";
  return String(direct).trim() || "unknown";
}

export function createIpRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  bypassInTest?: boolean;
}) {
  const limiter = new SlidingWindowRateLimiter({
    windowMs: options.windowMs,
    maxRequests: options.maxRequests,
  });
  const bypassInTest = options.bypassInTest ?? true;

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    if (bypassInTest && (env.NODE_ENV === "test" || process.env.NODE_ENV === "test")) {
      next();
      return;
    }

    const ip = extractClientIp(req);
    const result = limiter.check(`${options.keyPrefix}:${ip}`);
    res.setHeader("X-RateLimit-Limit", String(result.limit));
    res.setHeader("X-RateLimit-Remaining", String(result.remaining));

    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSec));
      res.status(429).json({
        error: "RATE_LIMIT_EXCEEDED",
        retryAfterSec: result.retryAfterSec,
        message: `Too many requests. Please wait ${result.retryAfterSec}s and try again. / Bạn gửi quá nhiều yêu cầu. Vui lòng thử lại sau ${result.retryAfterSec} giây.`,
      });
      return;
    }

    next();
  };

  return { middleware, limiter };
}

const FIVE_MINUTES_MS = 5 * 60 * 1000;

/** 20 requests / 5 minutes per IP for `/api/v1/auth/*` */
export const authRateLimit = createIpRateLimiter({
  windowMs: FIVE_MINUTES_MS,
  maxRequests: 20,
  keyPrefix: "auth",
});
export const authRateLimiter = authRateLimit.middleware;

/** 30 requests / 5 minutes per IP for `/upload-init` and `/reanalyze` */
export const replayActionRateLimit = createIpRateLimiter({
  windowMs: FIVE_MINUTES_MS,
  maxRequests: 30,
  keyPrefix: "replay_action",
});
export const replayActionRateLimiter = replayActionRateLimit.middleware;
