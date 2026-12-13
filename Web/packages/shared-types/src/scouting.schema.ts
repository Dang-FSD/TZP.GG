import { z } from "zod";
import { RaceSchema } from "./ai-report.schema.js";

export const SmurfLevelSchema = z.enum(["LOW", "MEDIUM", "HIGH"]);
export type SmurfLevel = z.infer<typeof SmurfLevelSchema>;

export const SmurfSignalSchema = z.object({
  code: z.string(),
  label: z.string(),
  detail: z.string(),
  weight: z.number().int(),
});
export type SmurfSignalDTO = z.infer<typeof SmurfSignalSchema>;

export const MmrHistoryPointSchema = z.object({
  date: z.string(),
  mmr: z.number().int(),
  gamesPlayed: z.number().int().optional(),
});
export type MmrHistoryPointDTO = z.infer<typeof MmrHistoryPointSchema>;

export const ScoutingSearchItemSchema = z.object({
  characterId: z.number().int(),
  name: z.string(),
  clanTag: z.string().nullable().optional(),
  region: z.string(),
  mainRace: RaceSchema,
  currentMmr: z.number().int().nullable(),
  peakMmr: z.number().int().nullable(),
  league: z.string(),
  gamesPlayed: z.number().int(),
});
export type ScoutingSearchItemDTO = z.infer<typeof ScoutingSearchItemSchema>;

export const ScoutingReportSchema = z.object({
  characterId: z.number().int(),
  name: z.string(),
  clanTag: z.string().nullable().optional(),
  region: z.string(),
  mainRace: RaceSchema,
  currentMmr: z.number().int().nullable(),
  peakMmr: z.number().int().nullable(),
  league: z.string(),
  winratePct: z.number(),
  recent20WinratePct: z.number().nullable().optional(),
  recent20Games: z.number().int().optional(),
  recentForm: z.array(z.enum(["W", "L"])).optional().default([]),
  totalGames: z.number().int(),
  mmrHistory: z.array(MmrHistoryPointSchema),
  smurfAssessment: z.object({
    level: SmurfLevelSchema,
    score: z.number().int().min(0).max(100),
    summary: z.string(),
    signals: z.array(SmurfSignalSchema),
  }),
  cachedAt: z.string(),
  source: z.enum(["sc2pulse_live", "sc2pulse_cache", "fallback_degraded"]),
});
export type ScoutingReportDTO = z.infer<typeof ScoutingReportSchema>;
