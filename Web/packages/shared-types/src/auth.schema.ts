import { z } from "zod";
import { LocaleSchema } from "./ai-report.schema.js";

export const BetaAccessModeSchema = z.enum(["open", "invite_only"]);
export type BetaAccessMode = z.infer<typeof BetaAccessModeSchema>;

export const AiQuotaUsageSchema = z.object({
  utcDate: z.string(),
  count: z.number().int().min(0),
});
export type AiQuotaUsageDTO = z.infer<typeof AiQuotaUsageSchema>;

export const AuthUserBetaSchema = z.object({
  userId: z.string(),
  displayName: z.string(),
  sc2CharacterName: z.string(),
  battleTag: z.string().nullable().optional(),
  authProvider: z.enum(["guest", "battlenet"]),
  preferredLocale: LocaleSchema,
  betaApproved: z.boolean().default(false),
  betaInviteCodeUsed: z.string().nullable().optional(),
  aiQuotaUsage: AiQuotaUsageSchema.optional(),
});
export type AuthUserBetaDTO = z.infer<typeof AuthUserBetaSchema>;

export const RedeemInviteInputSchema = z
  .object({
    inviteCode: z.string().trim().min(2).max(64).optional(),
    code: z.string().trim().min(2).max(64).optional(),
  })
  .refine((val) => Boolean(val.inviteCode || val.code), {
    message: "inviteCode is required",
  })
  .transform((val) => ({
    inviteCode: (val.inviteCode ?? val.code ?? "").trim(),
  }));
export type RedeemInviteInput = z.infer<typeof RedeemInviteInputSchema>;
