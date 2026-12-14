import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  PORT: z.coerce.number().int().default(4000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  PUBLIC_API_URL: z.string().default("http://localhost:4000"),
  MONGODB_URI: z.string().default("mongodb://localhost:27017/tzp_gg"),
  JWT_SECRET: z.string().min(8).default("tzp-dev-jwt-secret-change-in-production"),
  PARSER_SERVICE_URL: z.string().default("http://localhost:8001"),
  INTERNAL_API_SECRET: z.string().default("dev-internal-secret-change-me"),
  R2_ENDPOINT: z.string().optional().default(""),
  R2_REGION: z.string().optional().default("auto"),
  R2_ACCESS_KEY_ID: z.string().optional().default(""),
  R2_SECRET_ACCESS_KEY: z.string().optional().default(""),
  R2_BUCKET: z.string().optional().default(""),
  BNET_REGION: z.string().default("us"),
  BNET_CLIENT_ID: z.string().optional().default(""),
  BNET_CLIENT_SECRET: z.string().optional().default(""),
  BNET_REDIRECT_URI: z.string().optional().default(""),
  BNET_CALLBACK_URL: z.string().default("http://localhost:4000/api/v1/auth/bnet/callback"),
  SC2_PULSE_BASE_URL: z.string().default("https://sc2pulse.nephest.com/sc2/api"),
  BETA_ACCESS_MODE: z.enum(["open", "invite_only"]).default("open"),
  BETA_INVITE_CODES: z.string().optional().default(""),
  BETA_DAILY_AI_LIMIT: z.coerce.number().int().min(1).default(12),
});

export const env = EnvSchema.parse(process.env);

const LOCAL_DEV_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

export function normalizeOrigin(raw: string): string {
  return String(raw || "").trim().replace(/\/+$/, "");
}

export function parseAllowedOrigins(rawClientOrigin: string): string[] {
  const cleaned = String(rawClientOrigin || "")
    .split(",")
    .map((entry) => normalizeOrigin(entry))
    .filter(Boolean);
  return Array.from(new Set(cleaned));
}

export const allowedClientOrigins: string[] = parseAllowedOrigins(env.CLIENT_ORIGIN);
export const primaryClientOrigin: string = allowedClientOrigins[0] || "http://localhost:5173";

/**
 * Shared CORS origin guard used by both Express HTTP and Socket.IO.
 * Supports comma-separated `CLIENT_ORIGIN` values (trimmed, no trailing slash)
 * and allows localhost/127.0.0.1 in non-production environments.
 */
export function isAllowedOrigin(origin: string | undefined | null): boolean {
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  if (allowedClientOrigins.includes(normalized)) return true;
  if (env.NODE_ENV !== "production" && LOCAL_DEV_ORIGIN_RE.test(normalized)) {
    return true;
  }
  return false;
}

export const bnetRedirectUri = env.BNET_REDIRECT_URI || env.BNET_CALLBACK_URL;

export function parseBetaInviteCodes(rawCodes: string): string[] {
  const list = String(rawCodes || "")
    .split(",")
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);
  return Array.from(new Set(list));
}

export const betaInviteCodes: string[] = parseBetaInviteCodes(env.BETA_INVITE_CODES);

export const hasR2Config = Boolean(
  env.R2_ENDPOINT && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET,
);

export const hasBnetOAuthConfig = Boolean(env.BNET_CLIENT_ID && env.BNET_CLIENT_SECRET);
