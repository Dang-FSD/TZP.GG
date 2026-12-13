import { z } from "zod";

export const ANALYSIS_SCHEMA_VERSION = "2.0" as const;

export const LocaleSchema = z.enum(["vi", "en"]);
export type Locale = z.infer<typeof LocaleSchema>;

export const RaceSchema = z.enum(["Terran", "Zerg", "Protoss", "Random"]);
export type Race = z.infer<typeof RaceSchema>;

export const ResultSchema = z.enum(["Win", "Loss", "Tie", "Unknown"]);
export type MatchResult = z.infer<typeof ResultSchema>;

export const GradeSchema = z.enum(["S", "A", "B", "C", "D", "F"]);
export type Grade = z.infer<typeof GradeSchema>;

export const ExecutionFitSchema = z.enum(["On-Track", "Delayed", "Off-Script"]);
export type ExecutionFit = z.infer<typeof ExecutionFitSchema>;

export const NoteCategorySchema = z.enum([
  "macro",
  "supply",
  "micro",
  "positioning",
  "scouting",
  "decision",
]);
export type NoteCategory = z.infer<typeof NoteCategorySchema>;

export const SeveritySchema = z.enum(["critical", "warning", "positive"]);
export type Severity = z.infer<typeof SeveritySchema>;

export const DrillMetricKeySchema = z.enum([
  "workers_at_5m",
  "workers_at_7m",
  "supply_block_before_6m_sec",
  "total_supply_block_sec",
  "spending_quotient",
  "avg_unspent_minerals_early",
  "macro_mechanic_efficiency_pct",
]);
export type DrillMetricKey = z.infer<typeof DrillMetricKeySchema>;

export const ArchetypeCategorySchema = z.enum([
  "macro",
  "timing_attack",
  "all_in",
  "cheese",
  "reactive_defense",
  "unclassified",
]);
export type ArchetypeCategory = z.infer<typeof ArchetypeCategorySchema>;

/** SC2-B09: parser metrics are either read exactly from the replay or estimated. */
export const MetricConfidenceSchema = z.enum(["exact", "estimated"]);
export type MetricConfidence = z.infer<typeof MetricConfidenceSchema>;

/** SC2-M20: early gas float / mineral-gas imbalance (02:00-07:00 window). */
export const EarlyGasFloatMetricsSchema = z.object({
  avg_unspent_gas: z.number().default(0),
  imbalance_sec: z.number().int().default(0),
  peak_unspent_gas: z.number().int().default(0),
  sample_count: z.number().int().default(0),
});
export type EarlyGasFloatMetricsDTO = z.infer<typeof EarlyGasFloatMetricsSchema>;

/** SC2-M11 & SC2-B10: opponent harass economic damage plus defense-breach flag. */
export const HarassDamageSummarySchema = z.object({
  workers_killed_by_opp_before_5m: z.number().int().default(0),
  workers_killed_by_opp_6_to_12m: z.number().int().default(0),
  effective_workers_produced_5m: z.number().int().nullable().optional(),
  townhalls_destroyed_by_opp: z.number().int().default(0),
  tech_structures_destroyed_by_opp: z.number().int().default(0),
  harass_defense_breach: z.boolean().default(false),
});
export type HarassDamageSummaryDTO = z.infer<typeof HarassDamageSummarySchema>;

/** Structural fault codes emitted by the parser (the original five). */
export const ParserFaultTypeSchema = z.enum([
  "EARLY_SUPPLY_BLOCK",
  "WORKER_IDLE_GAP",
  "RESOURCE_FLOAT_SPIKE",
  "LATE_EXPANSION",
  "MACRO_MECHANIC_DROP",
]);
export type ParserFaultType = z.infer<typeof ParserFaultTypeSchema>;

/** Parser fault types plus the SC2-B10 harass-defense breach code. */
export const FaultTypeSchema = z.enum([
  "EARLY_SUPPLY_BLOCK",
  "WORKER_IDLE_GAP",
  "RESOURCE_FLOAT_SPIKE",
  "LATE_EXPANSION",
  "MACRO_MECHANIC_DROP",
  "HARASS_DEFENSE_BREACH",
]);
export type FaultType = z.infer<typeof FaultTypeSchema>;

export const KeyStrengthSchema = z.object({
  title: z.string(),
  metric_or_timestamp: z.string(),
  encouragement_note: z.string(),
});
export type KeyStrengthDTO = z.infer<typeof KeyStrengthSchema>;

export const ArchetypeEvaluationSchema = z.object({
  detected_style: z.string(),
  execution_fit: ExecutionFitSchema,
  summary: z.string(),
});
export type ArchetypeEvaluationDTO = z.infer<typeof ArchetypeEvaluationSchema>;

export const PillarScoresSchema = z.object({
  macro_economy: z.number().int().min(0).max(100),
  supply_management: z.number().int().min(0).max(100),
  spending_efficiency: z.number().int().min(0).max(100),
  engagements: z.number().int().min(0).max(100),
});
export type PillarScoresDTO = z.infer<typeof PillarScoresSchema>;

export const RootCauseLinkSchema = z.object({
  linked_fault_id: z.string(),
  timestamp_sec: z.number().int().min(0),
  cause: z.string(),
  snowball_effect: z.string(),
  fix_action: z.string(),
});
export type RootCauseLinkDTO = z.infer<typeof RootCauseLinkSchema>;

export const KeyTimestampNoteSchema = z.object({
  timestamp_sec: z.number().int().min(0),
  label: z.string(),
  category: NoteCategorySchema,
  severity: SeveritySchema,
  note: z.string(),
});
export type KeyTimestampNoteDTO = z.infer<typeof KeyTimestampNoteSchema>;

export const PrimaryDrillSchema = z.object({
  title: z.string(),
  metric_key: DrillMetricKeySchema,
  target_value: z.number(),
  how_to_practice: z.string(),
  next_games_goal: z.string(),
});
export type PrimaryDrillDTO = z.infer<typeof PrimaryDrillSchema>;

export const PositioningCritiqueSchema = z.object({
  engagement_id: z.string(),
  timestamp_sec: z.number().int().min(0),
  verdict: z.string(),
  formation_note: z.string(),
  improvement_tip: z.string(),
});
export type PositioningCritiqueDTO = z.infer<typeof PositioningCritiqueSchema>;

export const AiCoachReportSchema = z.object({
  overall_grade: GradeSchema,
  overall_score: z.number().int().min(0).max(100),
  headline_verdict: z.string(),
  strengths: z.array(KeyStrengthSchema).min(1).max(3),
  archetype_evaluation: ArchetypeEvaluationSchema,
  pillar_scores: PillarScoresSchema,
  root_cause_chain: z.array(RootCauseLinkSchema).min(1).max(3),
  key_timestamps: z.array(KeyTimestampNoteSchema).min(2).max(6),
  primary_drill: PrimaryDrillSchema,
  secondary_tips: z.array(z.string()).max(2).default([]),
  positioning_critique: z.array(PositioningCritiqueSchema).max(3).optional().default([]),
});
export type AiCoachReportDTO = z.infer<typeof AiCoachReportSchema>;

export const PositiveHighlightSchema = z.object({
  highlight_id: z.string(),
  category: z.enum(["benchmark", "engagement", "supply_discipline", "economy", "victory"]),
  metric_or_timestamp: z.string(),
  summary: z.string(),
});
export type PositiveHighlightDTO = z.infer<typeof PositiveHighlightSchema>;

export const RankEstimateSchema = z.object({
  tier: z.string(),
  division: z.number().int().min(1).max(3).nullable().optional(),
  display_label: z.string(),
  score_index: z.number().min(0).max(100),
  reason: z.string(),
  reason_vi: z.string().nullable().optional(),
  reason_en: z.string().nullable().optional(),
});
export type RankEstimateDTO = z.infer<typeof RankEstimateSchema>;

export const EstimatedPerformanceRankSchema = z.object({
  tier: z.string(),
  division: z.number().int().min(1).max(3).nullable().optional(),
  display_label: z.string(),
  score_index: z.number().min(0).max(100),
  overall_score: z.number().int().min(0).max(100).optional(),
  macro_score: z.number().int().min(0).max(100).optional(),
  micro_score: z.number().int().min(0).max(100).optional(),
  confidence: z.number().min(0).max(1),
  reason: z.string(),
  reason_vi: z.string().nullable().optional(),
  reason_en: z.string().nullable().optional(),
  overall_rank: RankEstimateSchema.optional(),
  macro_rank: RankEstimateSchema.optional(),
  micro_rank: RankEstimateSchema.optional(),
  one_sided_match: z.boolean().optional(),
  one_sided_reason: z.string().nullable().optional(),
  one_sided_reason_vi: z.string().nullable().optional(),
  one_sided_reason_en: z.string().nullable().optional(),
});
export type EstimatedPerformanceRankDTO = z.infer<typeof EstimatedPerformanceRankSchema>;

/** Stable, language-neutral post-game badge codes (labels are resolved client-side). */
export const MatchBadgeCodeSchema = z.enum([
  "CLEAN_SUPPLY",
  "WORKER_ENGINE",
  "ZERO_FLOAT",
  "TRADE_MASTER",
  "DRILL_PASSED",
]);
export type MatchBadgeCode = z.infer<typeof MatchBadgeCodeSchema>;

export const MatchBadgeSchema = z.object({
  code: MatchBadgeCodeSchema,
  value: z.number().default(0),
});
export type MatchBadgeDTO = z.infer<typeof MatchBadgeSchema>;

export const MetricDeltaSchema = z.object({
  actual: z.number(),
  target: z.number(),
  delta: z.number(),
  status: z.enum(["above_target", "on_target", "below_target"]),
});
export type MetricDeltaDTO = z.infer<typeof MetricDeltaSchema>;

export const RootFaultSchema = z.object({
  fault_id: z.string(),
  fault_type: FaultTypeSchema,
  start_sec: z.number().int().min(0),
  end_sec: z.number().int().min(0),
  duration_sec: z.number().int().min(0),
  severity_score: z.number().min(0).max(100),
  context: z.string(),
  details: z.record(z.union([z.number(), z.string()])).default({}),
});
export type RootFaultDTO = z.infer<typeof RootFaultSchema>;

export const MajorEngagementSchema = z.object({
  engagement_id: z.string(),
  start_sec: z.number().int().min(0),
  end_sec: z.number().int().min(0),
  player_army_before: z.number().int().min(0),
  opponent_army_before: z.number().int().min(0),
  player_lost_value: z.number().int().min(0),
  opponent_lost_value: z.number().int().min(0),
  trade_ratio: z.number(),
  key_units_lost: z.record(z.number().int()).default({}),
  location_hint: z.string(),
  location_hint_label: z.string().nullable().optional(),
  is_multi_prong: z.boolean().optional(),
});
export type MajorEngagementDTO = z.infer<typeof MajorEngagementSchema>;

export const DeterministicSummarySchema = z.object({
  schema_version: z.string(),
  replay_hash: z.string(),
  match_context: z.object({
    map_name: z.string(),
    matchup: z.string(),
    duration_sec: z.number().int().min(0),
    player: z.object({
      name: z.string(),
      race: z.string(),
      result: z.string(),
      mmr: z.number().int().nullable().optional(),
      league: z.string(),
      apm: z.number(),
      spending_quotient: z.number().int(),
    }),
    opponent: z.object({
      name: z.string(),
      race: z.string(),
      result: z.string(),
      mmr: z.number().int().nullable().optional(),
      league: z.string(),
      apm: z.number(),
      spending_quotient: z.number().int(),
    }),
  }),
  layer1_archetype: z.object({
    player_archetype: z.string(),
    archetype_category: ArchetypeCategorySchema,
    confidence: z.number().min(0).max(1),
    opponent_archetype: z.string(),
    opponent_archetype_category: ArchetypeCategorySchema.optional(),
    is_proxy_detected: z.boolean().optional(),
    detection_reasons: z.array(z.string()),
    early_build_order: z.array(
      z.object({
        sec: z.number().int(),
        supply: z.number().int(),
        item: z.string(),
      }),
    ),
  }),
  layer2_benchmark_comparison: z.object({
    target_league: z.string(),
    archetype_category: ArchetypeCategorySchema,
    metrics: z.record(MetricDeltaSchema),
  }),
  layer3_snowball_analysis: z.object({
    earliest_root_faults: z.array(RootFaultSchema),
    major_engagements: z.array(MajorEngagementSchema),
    harass_defense_breach: z.boolean().optional(),
    diagnostic_flags: z.array(z.string()).optional(),
    coaching_directive: z.string().nullable().optional(),
  }),
  estimated_performance_rank: EstimatedPerformanceRankSchema.optional(),
  positive_highlights: z.array(PositiveHighlightSchema).default([]),
  // Optional for legacy cached summaries and server constructors; parser-service
  // always emits `[]` when no badge was earned.
  badges: z.array(MatchBadgeSchema).optional(),
  // P0-A / P0-B telemetry additions. Every field stays optional so legacy stored
  // summaries and every existing server/client constructor keep compiling.
  early_gas_float: EarlyGasFloatMetricsSchema.nullable().optional(),
  metric_confidence: z.record(MetricConfidenceSchema).optional(),
  harass_damage: HarassDamageSummarySchema.nullable().optional(),
  upgrade_timings: z.record(z.number().int()).optional(),
  expansion_timings: z.record(z.number().int()).optional(),
});
export type DeterministicSummaryDTO = z.infer<typeof DeterministicSummarySchema>;
