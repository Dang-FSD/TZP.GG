import { z } from "zod";
import { RaceSchema } from "./ai-report.schema.js";
import { DrillTrackerSchema } from "./replay.schema.js";

export const AgentScopeSchema = z.enum(["agent:scout", "agent:upload"]);
export type AgentScope = z.infer<typeof AgentScopeSchema>;

export const AgentDeviceStateSchema = z.enum([
  "ONLINE",
  "IDLE",
  "LOADING",
  "IN_GAME",
  "OFFLINE",
]);
export type AgentDeviceState = z.infer<typeof AgentDeviceStateSchema>;

export const RaceRankEntrySchema = z.object({
  race: RaceSchema,
  mmr: z.number().int().nullable().optional(),
  peakMmr: z.number().int().nullable().optional(),
  league: z.string().nullable().optional(),
  wins: z.number().int().default(0),
  losses: z.number().int().default(0),
});
export type RaceRankEntryDTO = z.infer<typeof RaceRankEntrySchema>;

export const Sc2ProfileSchema = z.object({
  region: z.enum(["US", "EU", "KR", "CN"]),
  realm: z.number().int().default(1),
  profileId: z.string(),
  characterName: z.string(),
  sc2PulseCharId: z.number().int().nullable().optional(),
  idSource: z.enum(["blizzard", "sc2pulse"]).optional(),
  mainRace: RaceSchema.default("Random"),
  currentMmr: z.number().int().nullable().optional(),
  currentLeague: z.string().nullable().optional(),
  peakMmr: z.number().int().nullable().optional(),
  raceRanks: z.array(RaceRankEntrySchema).default([]),
  lastSyncedAt: z.string().nullable().optional(),
});
export type Sc2ProfileDTO = z.infer<typeof Sc2ProfileSchema>;

export const AgentDeviceSchema = z.object({
  tokenId: z.string(),
  deviceName: z.string(),
  scopes: z.array(AgentScopeSchema),
  status: AgentDeviceStateSchema,
  lastSeenAt: z.string(),
  createdAt: z.string(),
});
export type AgentDeviceDTO = z.infer<typeof AgentDeviceSchema>;

export const AvgRankSummarySchema = z.object({
  tier: z.string(),
  division: z.number().int().min(1).max(3).nullable(),
  displayLabel: z.string(),
  score: z.number().int().min(0).max(100),
});
export type AvgRankSummaryDTO = z.infer<typeof AvgRankSummarySchema>;

export const MatchupStatSchema = z.object({
  matchup: z.string(),
  games: z.number().int(),
  wins: z.number().int(),
  losses: z.number().int(),
  winratePct: z.number(),
});
export type MatchupStatDTO = z.infer<typeof MatchupStatSchema>;

export const MapStatSchema = z.object({
  mapName: z.string(),
  games: z.number().int(),
  wins: z.number().int(),
  losses: z.number().int(),
  winratePct: z.number(),
});
export type MapStatDTO = z.infer<typeof MapStatSchema>;

export const ArchetypeStatSchema = z.object({
  archetype: z.string(),
  category: z.string(),
  games: z.number().int(),
  wins: z.number().int(),
  winratePct: z.number(),
  usagePct: z.number(),
});
export type ArchetypeStatDTO = z.infer<typeof ArchetypeStatSchema>;

export const TrendPointSchema = z.object({
  userMatchId: z.string(),
  playedAt: z.string(),
  label: z.string(),
  mapName: z.string(),
  matchup: z.string(),
  race: RaceSchema,
  result: z.string(),
  overallScore: z.number().int(),
  macroScore: z.number().int(),
  microScore: z.number().int(),
  sq: z.number().int(),
  apm: z.number(),
});
export type TrendPointDTO = z.infer<typeof TrendPointSchema>;

/**
 * A2 "Today's grind" recap. Every field is optional so older stats payloads and
 * clients that do not compute the recap keep validating unchanged.
 */
export const SessionRecapSchema = z.object({
  date: z.string().optional(),
  gamesPlayed: z.number().int().min(0).optional(),
  wins: z.number().int().min(0).optional(),
  losses: z.number().int().min(0).optional(),
  winratePct: z.number().min(0).max(100).optional(),
  mmrStart: z.number().int().nullable().optional(),
  mmrEnd: z.number().int().nullable().optional(),
  mmrDelta: z.number().int().optional(),
  currentMmr: z.number().int().nullable().optional(),
  streak: z
    .object({
      type: z.enum(["W", "L", "N"]),
      count: z.number().int().min(0),
    })
    .optional(),
  avgSq: z.number().optional(),
  avgApm: z.number().optional(),
  bestMatchup: z.string().nullable().optional(),
  summaryVi: z.string().optional(),
  summaryEn: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type SessionRecapDTO = z.infer<typeof SessionRecapSchema>;

export const RecentLadderMatchSchema = z.object({
  id: z.string(),
  hasReplay: z.boolean(),
  userMatchId: z.string().nullable().optional(),
  mapName: z.string(),
  matchup: z.string(),
  gameType: z.string().default("1v1"),
  result: z.enum(["Win", "Loss", "Tie", "Unknown"]),
  playedAt: z.string(),
  durationSec: z.number().int().nullable().optional(),
  sq: z.number().int().nullable().optional(),
  apm: z.number().nullable().optional(),
  overallGrade: z.string().nullable().optional(),
  overallScore: z.number().int().nullable().optional(),
  macroRank: AvgRankSummarySchema.nullable().optional(),
  microRank: AvgRankSummarySchema.nullable().optional(),
  overallRank: AvgRankSummarySchema.nullable().optional(),
  region: z.string().nullable().optional(),
  replayHash: z.string().nullable().optional(),
  source: z.enum(["replay", "blizzard", "sc2pulse"]).default("replay"),
});
export type RecentLadderMatchDTO = z.infer<typeof RecentLadderMatchSchema>;

export const RaceSpecificMetricSchema = z.object({
  key: z.string(),
  labelVi: z.string(),
  labelEn: z.string(),
  value: z.string(),
  hintVi: z.string(),
  hintEn: z.string(),
});
export type RaceSpecificMetricDTO = z.infer<typeof RaceSpecificMetricSchema>;

export const ProfileStatsSchema = z.object({
  profile: z.object({
    userId: z.string(),
    displayName: z.string(),
    sc2CharacterName: z.string(),
    battleTag: z.string().nullable().optional(),
    authProvider: z.enum(["guest", "battlenet"]),
    region: z.string(),
    availableRegions: z.array(z.string()).default(["US"]),
    mainRace: RaceSchema,
    currentMmr: z.number().int().nullable(),
    peakMmr: z.number().int().nullable(),
    currentLeague: z.string().nullable(),
    activeRaceRanks: z.array(RaceRankEntrySchema).default([]),
    sc2Profiles: z.array(Sc2ProfileSchema),
    agentDevices: z.array(AgentDeviceSchema),
    agentLiveState: AgentDeviceStateSchema,
    coachingShareCode: z.string().nullable().optional(),
  }),
  filters: z.object({
    range: z.number().int(),
    race: z.string(),
    region: z.string().default("ALL"),
  }),
  kpis: z.object({
    totalMatches: z.number().int(),
    wins: z.number().int(),
    losses: z.number().int(),
    winratePct: z.number(),
    streak: z.object({
      type: z.enum(["W", "L", "N"]),
      count: z.number().int(),
    }),
    recentForm: z.array(z.enum(["W", "L", "T"])),
    avgRanks: z.object({
      overall: AvgRankSummarySchema,
      macro: AvgRankSummarySchema,
      micro: AvgRankSummarySchema,
    }),
    coreMetrics: z.object({
      avgSq: z.number(),
      deltaSq: z.number(),
      avgApm: z.number(),
      deltaApm: z.number(),
      avgSupplyBlockPct: z.number(),
      deltaSupplyBlockPct: z.number(),
      avgWorkersAt5m: z.number(),
      deltaWorkersAt5m: z.number(),
    }),
    raceSpecificMetrics: z.array(RaceSpecificMetricSchema).default([]),
    activeDrill: DrillTrackerSchema.nullable(),
  }),
  matchupMatrix: z.array(MatchupStatSchema),
  mapMatrix: z.array(MapStatSchema),
  archetypeBreakdown: z.array(ArchetypeStatSchema),
  trendSeries: z.array(TrendPointSchema),
  recentMatches: z.array(RecentLadderMatchSchema).default([]),
  sessionRecap: SessionRecapSchema.optional(),
  updatedAt: z.string(),
});
export type ProfileStatsDTO = z.infer<typeof ProfileStatsSchema>;

export const RecurringFaultSchema = z.object({
  faultType: z.string(),
  labelVi: z.string(),
  labelEn: z.string(),
  occurrences: z.number().int(),
  matchPct: z.number(),
  avgSeverity: z.number(),
  avgStartSec: z.number().int(),
  recommendedFocusVi: z.string(),
  recommendedFocusEn: z.string(),
});
export type RecurringFaultDTO = z.infer<typeof RecurringFaultSchema>;

// ---------------------------------------------------------------------------
// DEPLOY-6: Closed Beta "Before → After" progress snapshot.
// ---------------------------------------------------------------------------

/** Minimum analyzed 1v1 games before a snapshot can compare two windows. */
export const BETA_SNAPSHOT_MIN_MATCHES = 4;

export const BetaSnapshotMetricKeySchema = z.enum([
  "workersAt5m",
  "supplyBlockBefore6mSec",
  "spendingQuotient",
  "macroScore",
]);
export type BetaSnapshotMetricKey = z.infer<typeof BetaSnapshotMetricKeySchema>;

export const BetaSnapshotMetricSchema = z.object({
  key: BetaSnapshotMetricKeySchema,
  baseline: z.number(),
  current: z.number(),
  delta: z.number(),
  /** Relative change vs baseline; null when the baseline is zero. */
  deltaPct: z.number().nullable(),
  /** Direction-aware: true only when the metric moved in the good direction. */
  improved: z.boolean(),
});
export type BetaSnapshotMetricDTO = z.infer<typeof BetaSnapshotMetricSchema>;

export const BetaSnapshotTesterSchema = z.object({
  displayName: z.string(),
  battleTag: z.string().nullable(),
  race: RaceSchema,
  daysActive: z.number().int().min(0),
  matchesAnalyzed: z.number().int().min(0),
});
export type BetaSnapshotTesterDTO = z.infer<typeof BetaSnapshotTesterSchema>;

export const BetaSnapshotWindowSchema = z.object({
  matches: z.number().int().min(1),
  from: z.string(),
  to: z.string(),
});
export type BetaSnapshotWindowDTO = z.infer<typeof BetaSnapshotWindowSchema>;

export const BetaProgressSnapshotIneligibleSchema = z.object({
  eligible: z.literal(false),
  matchesCount: z.number().int().min(0),
  minRequired: z.number().int().min(1),
});
export type BetaProgressSnapshotIneligibleDTO = z.infer<
  typeof BetaProgressSnapshotIneligibleSchema
>;

export const BetaProgressSnapshotReadySchema = z.object({
  eligible: z.literal(true),
  /** True for the 4–5 game split-halves comparison. */
  preliminary: z.boolean(),
  matchesCount: z.number().int().min(BETA_SNAPSHOT_MIN_MATCHES),
  minRequired: z.number().int().min(1),
  race: z.string(),
  anonymized: z.boolean(),
  tester: BetaSnapshotTesterSchema,
  baseline: BetaSnapshotWindowSchema,
  current: BetaSnapshotWindowSchema,
  metrics: z.array(BetaSnapshotMetricSchema),
  macroRank: z.object({
    baseline: AvgRankSummarySchema,
    current: AvgRankSummarySchema,
  }),
  drillsPassed: z.number().int().min(0),
  badgesEarned: z.number().int().min(0),
  updatedAt: z.string(),
});
export type BetaProgressSnapshotReadyDTO = z.infer<typeof BetaProgressSnapshotReadySchema>;

export const BetaProgressSnapshotSchema = z.discriminatedUnion("eligible", [
  BetaProgressSnapshotIneligibleSchema,
  BetaProgressSnapshotReadySchema,
]);
export type BetaProgressSnapshotDTO = z.infer<typeof BetaProgressSnapshotSchema>;

export const CoachingOverviewSchema = z.object({
  mode: z.enum(["self", "coach_view"]),
  student: z.object({
    userId: z.string(),
    displayName: z.string(),
    battleTag: z.string().nullable().optional(),
    sc2CharacterName: z.string(),
    mainRace: RaceSchema,
    currentMmr: z.number().int().nullable(),
    currentLeague: z.string().nullable(),
    coachingShareCode: z.string().nullable().optional(),
  }),
  windowGames: z.number().int(),
  analyzedGames: z.number().int(),
  summary: z.object({
    winratePct: z.number(),
    avgOverallScore: z.number().int(),
    avgMacroScore: z.number().int(),
    avgMicroScore: z.number().int(),
    avgSq: z.number(),
    macroDelta: z.number(),
    microDelta: z.number(),
    sqDelta: z.number(),
    avgRanks: z.object({
      overall: AvgRankSummarySchema,
      macro: AvgRankSummarySchema,
      micro: AvgRankSummarySchema,
    }),
  }),
  topRecurringFaults: z.array(RecurringFaultSchema),
  progressionSeries: z.array(TrendPointSchema),
  recentAnalyzedMatches: z.array(RecentLadderMatchSchema),
  updatedAt: z.string(),
});
export type CoachingOverviewDTO = z.infer<typeof CoachingOverviewSchema>;
