import { z } from "zod";
import {
  AiCoachReportSchema,
  DeterministicSummarySchema,
  DrillMetricKeySchema,
  LocaleSchema,
  NoteCategorySchema,
  RaceSchema,
  ResultSchema,
  SeveritySchema,
} from "./ai-report.schema.js";

export const PlayerSeriesSchema = z.object({
  workers: z.array(z.number()),
  armyValue: z.array(z.number()),
  unspentMinerals: z.array(z.number()),
  unspentGas: z.array(z.number()),
  supplyUsed: z.array(z.number()),
  supplyCap: z.array(z.number()),
  apm: z.array(z.number()),
});
export type PlayerSeriesDTO = z.infer<typeof PlayerSeriesSchema>;

export const SupplyBlockRangeSchema = z.object({
  slotId: z.union([z.literal(1), z.literal(2)]),
  startSec: z.number().int().min(0),
  endSec: z.number().int().min(0),
});
export type SupplyBlockRangeDTO = z.infer<typeof SupplyBlockRangeSchema>;

export const TelemetrySeriesSchema = z.object({
  timestampsSec: z.array(z.number().int().min(0)),
  p1: PlayerSeriesSchema,
  p2: PlayerSeriesSchema,
  supplyBlockIntervals: z.array(SupplyBlockRangeSchema),
});
export type TelemetrySeriesDTO = z.infer<typeof TelemetrySeriesSchema>;

export const MatchPlayerSchema = z.object({
  slotId: z.union([z.literal(1), z.literal(2)]),
  name: z.string(),
  clanTag: z.string().nullable().optional(),
  race: RaceSchema,
  result: ResultSchema,
  mmr: z.number().int().nullable().optional(),
  league: z.string().nullable().optional(),
  apm: z.number(),
  epm: z.number().default(0),
  spendingQuotient: z.number().int(),
});
export type MatchPlayerDTO = z.infer<typeof MatchPlayerSchema>;

export const ParseStatusSchema = z.enum([
  "UPLOADING",
  "QUEUED",
  "PARSING",
  "PARSED",
  "FAILED",
]);
export type ParseStatus = z.infer<typeof ParseStatusSchema>;

export const AnalysisStatusSchema = z.enum([
  "QUEUED",
  "PARSED_READY",
  "AI_ANALYZING",
  "COMPLETED",
  "FAILED",
]);
export type AnalysisStatus = z.infer<typeof AnalysisStatusSchema>;

export const CoachSkippedReasonSchema = z.enum(["BETA_DAILY_QUOTA_REACHED"]);
export type CoachSkippedReason = z.infer<typeof CoachSkippedReasonSchema>;

/** Immutable shared match document (no ownership or fixed perspective). */
export const MatchSchema = z.object({
  id: z.string(),
  replayHash: z.string(),
  r2ObjectKey: z.string(),
  fileSizeBytes: z.number().int().min(0),
  parserEngine: z.enum(["zephyrus", "sc2reader", "s2protocol", "synthetic"]).default("sc2reader"),
  parseStatus: ParseStatusSchema,
  parseError: z.string().nullable().optional(),
  metadata: z.object({
    playedAt: z.string(),
    mapName: z.string(),
    gameVersion: z.string(),
    durationSec: z.number().int().min(0),
    matchup: z.string(),
    gameType: z.enum(["1v1", "custom"]).default("1v1"),
    region: z.string().default("US"),
  }),
  // Zero players while parsing/queued; exactly two once the replay is parsed.
  players: z
    .array(MatchPlayerSchema)
    .refine((players) => players.length === 0 || players.length === 2, {
      message: "players must contain either 0 or 2 entries",
    }),
  telemetrySeries: TelemetrySeriesSchema,
  createdAt: z.string(),
});
export type MatchDTO = z.infer<typeof MatchSchema>;

export const ShareVisibilitySchema = z.enum(["public", "unlisted", "private"]);
export type ShareVisibility = z.infer<typeof ShareVisibilitySchema>;

/** Per-user ownership, POV slot, and independent share ACL. */
export const UserMatchSchema = z.object({
  id: z.string(),
  userId: z.string(),
  matchId: z.string(),
  perspectivePlayerSlot: z.union([z.literal(1), z.literal(2)]),
  preferredLocale: LocaleSchema,
  source: z.enum(["manual_web", "local_agent"]),
  share: z.object({
    shareId: z.string(),
    visibility: ShareVisibilitySchema,
    allowReplayDownload: z.boolean(),
  }),
  createdAt: z.string(),
});
export type UserMatchDTO = z.infer<typeof UserMatchSchema>;

export const CoachNoteSchema = z.object({
  id: z.string(),
  userMatchId: z.string(),
  matchId: z.string(),
  authorType: z.enum(["ai", "coach", "player"]),
  authorName: z.string(),
  timestampSec: z.number().int().min(0),
  category: NoteCategorySchema,
  severity: SeveritySchema,
  title: z.string(),
  body: z.string(),
  linkedFaultId: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type CoachNoteDTO = z.infer<typeof CoachNoteSchema>;

export const CreateCoachNoteInputSchema = z.object({
  timestampSec: z.number().int().min(0),
  category: NoteCategorySchema.default("decision"),
  severity: SeveritySchema.default("warning"),
  title: z.string().min(2).max(120),
  body: z.string().min(2).max(1000),
});
export type CreateCoachNoteInput = z.infer<typeof CreateCoachNoteInputSchema>;

export const UpdateShareInputSchema = z.object({
  visibility: ShareVisibilitySchema.optional(),
  allowReplayDownload: z.boolean().optional(),
});
export type UpdateShareInput = z.infer<typeof UpdateShareInputSchema>;

export const DrillProgressEntrySchema = z.object({
  userMatchId: z.string(),
  mapName: z.string(),
  matchup: z.string(),
  actualValue: z.number(),
  passed: z.boolean(),
  playedAt: z.string(),
});

export const DrillTrackerSchema = z.object({
  title: z.string(),
  metricKey: DrillMetricKeySchema,
  targetValue: z.number(),
  howToPractice: z.string(),
  nextGamesGoal: z.string(),
  remainingGames: z.number().int().min(0).max(3),
  history: z.array(DrillProgressEntrySchema),
});
export type DrillTrackerDTO = z.infer<typeof DrillTrackerSchema>;

export const MinimapAssetSchema = z.object({
  engagementId: z.string(),
  timestampSec: z.number().int().min(0),
  endSec: z.number().int().min(0),
  imageUrl: z.string(),
  objectKey: z.string(),
  tradeRatio: z.number(),
  playerLostValue: z.number().int().min(0),
  opponentLostValue: z.number().int().min(0),
  topUnitsLost: z.array(z.string()).default([]),
  locationHint: z.string().default(""),
});
export type MinimapAssetDTO = z.infer<typeof MinimapAssetSchema>;

export const ReplayAnalysisViewSchema = z.object({
  id: z.string(),
  matchId: z.string(),
  perspectivePlayerSlot: z.union([z.literal(1), z.literal(2)]),
  locale: LocaleSchema,
  status: AnalysisStatusSchema,
  schemaVersion: z.string().nullable().optional(),
  modelUsed: z.string().nullable().optional(),
  deterministicSummary: DeterministicSummarySchema.nullable().optional(),
  aiReport: AiCoachReportSchema.nullable().optional(),
  minimapAssets: z.array(MinimapAssetSchema).default([]),
  validationWarnings: z.array(z.string()).default([]),
  tokenUsage: z
    .object({
      inputTokens: z.number().int(),
      outputTokens: z.number().int(),
      latencyMs: z.number().int().optional(),
    })
    .nullable()
    .optional(),
  errorMessage: z.string().nullable().optional(),
  coachSkippedReason: CoachSkippedReasonSchema.nullable().optional(),
});
export type ReplayAnalysisViewDTO = z.infer<typeof ReplayAnalysisViewSchema>;

export const MatchDetailResponseSchema = z.object({
  userMatch: UserMatchSchema,
  match: MatchSchema,
  analysis: ReplayAnalysisViewSchema.nullable(),
  notes: z.array(CoachNoteSchema),
  isDemo: z.boolean().default(false),
  needsReanalysis: z.boolean().default(false),
  // Background pipeline / localization state. Optional for backward compatibility.
  processing: z.boolean().optional(),
  localizing: z.boolean().optional(),
  localeFallback: z.boolean().optional(),
  coachSkippedReason: CoachSkippedReasonSchema.nullable().optional(),
  betaDailyAiLimit: z.number().int().min(1).optional(),
});
export type MatchDetailResponseDTO = z.infer<typeof MatchDetailResponseSchema>;

export const MatchListItemSchema = z.object({
  userMatchId: z.string(),
  matchId: z.string(),
  shareId: z.string(),
  mapName: z.string(),
  matchup: z.string(),
  durationSec: z.number().int(),
  playedAt: z.string(),
  playerName: z.string(),
  playerRace: RaceSchema,
  opponentName: z.string(),
  opponentRace: RaceSchema,
  result: ResultSchema,
  spendingQuotient: z.number().int(),
  apm: z.number(),
  overallGrade: z.string().nullable(),
  overallScore: z.number().int().nullable(),
  archetype: z.string().nullable(),
  status: z.string(),
});
export type MatchListItemDTO = z.infer<typeof MatchListItemSchema>;
