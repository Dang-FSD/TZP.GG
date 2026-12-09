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
  R2_ACCESS_KEY_ID: z.string().optional().default(""),
  R2_SECRET_ACCESS_KEY: z.string().optional().default(""),
  R2_BUCKET: z.string().optional().default(""),
  BNET_REGION: z.string().default("us"),
  BNET_CLIENT_ID: z.string().optional().default(""),
  BNET_CLIENT_SECRET: z.string().optional().default(""),
  BNET_REDIRECT_URI: z.string().optional().default(""),
  BNET_CALLBACK_URL: z.string().default("http://localhost:4000/api/v1/auth/bnet/callback"),
  SC2_PULSE_BASE_URL: z.string().default("https://sc2pulse.nephest.com/sc2/api"),
});

export const env = EnvSchema.parse(process.env);

export const bnetRedirectUri = env.BNET_REDIRECT_URI || env.BNET_CALLBACK_URL;

export const hasR2Config = Boolean(
  env.R2_ENDPOINT && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET,
);

export const hasBnetOAuthConfig = Boolean(env.BNET_CLIENT_ID && env.BNET_CLIENT_SECRET);
