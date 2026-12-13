/**
 * Web/client/src/data/academyKnowledge.ts
 *
 * Single Source of Truth for all static `/academy` learning knowledge.
 * Display text NEVER lives here: every visible string is referenced through an
 * `AcademyI18nKey` so `en.ts` / `vi.ts` stay the only translation layer.
 *
 * Architecture contract (SC2_DOMAIN_AND_ACADEMY_AUDIT §4 + §6.4):
 * - Deep Academy dictionaries are lazy-loaded (`i18n/academy.{en,vi}.ts`), so
 *   this module must stay free of JSX and runtime imports.
 * - `UnitRoleSpec` intentionally has NO hp / dps / mineralCost / gasCost /
 *   buildTimeSec fields (Patch-Resilient by Type System).
 * - `ParserFaultType` keeps the original five parser codes only; the bridge
 *   layer also understands the four P0 diagnostics via
 *   `AcademyBridgeDiagnosticKey`.
 */

export type AcademyTabId = "basics" | "races" | "matchups" | "glossary" | "roadmap";
export type PlayableRace = "Terran" | "Zerg" | "Protoss";
export type CanonicalMatchup = "TvZ" | "TvP" | "PvZ" | "TvT" | "ZvZ" | "PvP";
export type LearningStageId = "day1" | "bronze_gold" | "plat_diamond" | "master_plus";

export type ArmorOrCombatTag =
  | "Light"
  | "Armored"
  | "Biological"
  | "Mechanical"
  | "Psionic"
  | "Massive"
  | "Detector"
  | "CloakedOrBurrowed"
  | "SplashAoE";

export type GlossaryCategory = "strategy_tempo" | "combat_micro" | "economy_map_defense";

/** Mirrors the original five `FaultType` codes in parser-service/schemas/summary.py. */
export type ParserFaultType =
  | "EARLY_SUPPLY_BLOCK"
  | "WORKER_IDLE_GAP"
  | "RESOURCE_FLOAT_SPIKE"
  | "LATE_EXPANSION"
  | "MACRO_MECHANIC_DROP";

/**
 * Bridge diagnostics = original parser faults + P0 additions:
 * - HARASS_DEFENSE_BREACH  (SC2-B10)
 * - EARLY_GAS_FLOAT        (SC2-M20)
 * - CONTROL_GROUP_F2_RELIANCE (SC2-M21)
 * - UPGRADE_CONTINUITY_GAP (SC2-M22)
 */
export type AcademyBridgeDiagnosticKey =
  | ParserFaultType
  | "HARASS_DEFENSE_BREACH"
  | "EARLY_GAS_FLOAT"
  | "CONTROL_GROUP_F2_RELIANCE"
  | "UPGRADE_CONTINUITY_GAP";

export type ParserDrillMetricKey =
  | "workers_at_5m"
  | "workers_at_7m"
  | "supply_block_before_6m_sec"
  | "total_supply_block_sec"
  | "spending_quotient"
  | "avg_unspent_minerals_early"
  | "macro_mechanic_efficiency_pct";

export type ParserBadgeCode =
  | "CLEAN_SUPPLY"
  | "WORKER_ENGINE"
  | "ZERO_FLOAT"
  | "TRADE_MASTER"
  | "DRILL_PASSED";

/** Audit §6.4: `reactive_defense` is a first-class parser archetype (SC2-B08). */
export type ParserArchetypeCategory =
  | "macro"
  | "timing_attack"
  | "all_in"
  | "cheese"
  | "reactive_defense"
  | "unclassified";

export type AcademyI18nKey = `academy.${string}`;

/** SC2-B09 confidence tiering for estimated vs replay-exact metrics. */
export type MetricConfidenceTier = "exact" | "estimated";

/** 1. Core concepts, day-0 controls and TZP.GG metric explainers. */
export interface AcademyConcept {
  id: string;
  stage: LearningStageId;
  category:
    | "core_loop"
    | "map_anatomy"
    | "day1_controls"
    | "tzp_metrics"
    | "combat_essentials";
  titleKey: AcademyI18nKey;
  summaryKey: AcademyI18nKey;
  keyTakeawayKey: AcademyI18nKey;
  commonMistakeKey?: AcademyI18nKey;
  relatedGlossaryIds: string[];
  relatedMetrics?: ParserDrillMetricKey[];
}

/** 2. Armor / attribute tags that drive counter logic (no numeric stats). */
export interface ArmorTagSpec {
  tag: ArmorOrCombatTag;
  labelKey: AcademyI18nKey;
  ruleOfThumbKey: AcademyI18nKey;
  strongCounterUnits: string[];
}

/**
 * 3. Unit role & counter matrix — 100% Patch-Resilient.
 * Deliberately NO hp / dps / cost / buildTime fields: Blizzard balance patches
 * must never invalidate this knowledge base.
 */
export interface UnitRoleSpec {
  id: string;
  nameEn: string;
  race: PlayableRace;
  tier: "early" | "mid" | "late" | "utility_detector";
  tags: ArmorOrCombatTag[];
  targetsAir: boolean;
  targetsGround: boolean;
  roleKey: AcademyI18nKey;
  strongAgainstTags: ArmorOrCombatTag[];
  softCounteredBy: string[];
  hardCounteredBy: string[];
  positioningTipKey: AcademyI18nKey;
}

/** 4. Race identity, production model and simplified tech tree. */
export interface RaceGuideSpec {
  id: PlayableRace;
  productionModel: "continuous_queue_addons" | "larva_burst_waves" | "cooldown_warpin_tech";
  taglineKey: AcademyI18nKey;
  playstyleFitKey: AcademyI18nKey;
  identityKey: AcademyI18nKey;
  macroLoopKey: AcademyI18nKey;
  strengthsKey: AcademyI18nKey;
  watchOutsKey: AcademyI18nKey;
  coreStructures: Array<{
    nameEn: string;
    roleKey: AcademyI18nKey;
  }>;
  coreUnits: UnitRoleSpec[];
  trackedMetrics: ParserDrillMetricKey[];
  /** Audit §6.4 — minimal 3-branch tech tree shown above the unit matrix. */
  techTree: RaceTechTreeSpec;
}

/** 5. Six canonical matchup briefs plus beginner scouting red flags. */
export interface MatchupBrief {
  id: CanonicalMatchup;
  aliases: string[];
  tempoDynamicKey: AcademyI18nKey;
  beginnerPlanSideAKey: AcademyI18nKey;
  beginnerPlanSideBKey: AcademyI18nKey;
  scoutingRedFlags: Array<{
    checkWindow: string;
    observationKey: AcademyI18nKey;
    immediateReactionKey: AcademyI18nKey;
  }>;
}

/** 6. Searchable bilingual glossary (canonical English stays untouched). */
export interface GlossaryTerm {
  id: string;
  canonicalEn: string;
  aliases: string[];
  category: GlossaryCategory;
  shortDefKey: AcademyI18nKey;
  inGameExampleKey: AcademyI18nKey;
  relatedConceptId?: string;
}

/** 7. Zero-to-Hero tiered learning path. */
export interface LearningStageSpec {
  id: LearningStageId;
  targetLeagues: string[];
  titleKey: AcademyI18nKey;
  focusChecklistKeys: AcademyI18nKey[];
  permissionToIgnoreKeys: AcademyI18nKey[];
  recommendedDrills: ParserDrillMetricKey[];
  curatedVideoAnchor?: {
    creator: "ViBElol" | "PiG";
    url: string;
    isCurrentMeta: boolean;
    noteKey: AcademyI18nKey;
  };
}

/** 8. Two-way deep link Match Detail / Profile <-> /academy. */
export interface AcademyDeepLink {
  tab: AcademyTabId;
  focusId: string;
  ctaLabelKey: AcademyI18nKey;
  quickTipKey: AcademyI18nKey;
}

export interface MetricToAcademyMap {
  byFaultType: Record<ParserFaultType, AcademyDeepLink>;
  /** SC2-B10 / M20 / M21 / M22 bridge diagnostics (includes the five faults). */
  byDiagnostic: Record<AcademyBridgeDiagnosticKey, AcademyDeepLink>;
  byMetricKey: Record<ParserDrillMetricKey, AcademyDeepLink>;
  byBadgeCode: Record<ParserBadgeCode, AcademyDeepLink>;
  byArchetype: Record<ParserArchetypeCategory, AcademyDeepLink>;
  resolveMatchupLink: (rawMatchup: string) => AcademyDeepLink | null;
}

/** Audit §6.4 — Day-0 client setup checklist. */
export interface ClientSettingSpec {
  id: string;
  menuPathEn: string;
  settingNameEn: string;
  recommendedState: "ON" | "OFF" | "ALWAYS" | "OPTIONAL";
  priority: "critical_day0" | "recommended";
  whyItMattersKey: AcademyI18nKey;
}

export interface TechTreeNodeSpec {
  structureEn: string;
  unlocksUnitsEn: string[];
  unlocksKeyNoteKey?: AcademyI18nKey;
  providesDetection?: boolean;
}

export interface RaceTechTreeSpec {
  race: PlayableRace;
  branches: Array<{
    branchId: string;
    labelKey: AcademyI18nKey;
    steps: TechTreeNodeSpec[];
  }>;
  upgradeHubEn: string;
  detectorSourcesEn: string[];
}

/** Audit §6.4 — free Arcade practice maps (custom game tab). */
export interface ArcadeDrillMapSpec {
  id: string;
  exactArcadeNameEn: string;
  targetStages: LearningStageId[];
  purposeKey: AcademyI18nKey;
  howToPracticeKey: AcademyI18nKey;
}

/* ------------------------------------------------------------------------- */
/* Static data                                                               */
/* ------------------------------------------------------------------------- */

export const ACADEMY_CONCEPTS: readonly AcademyConcept[] = [
  {
    id: "concept-supply-discipline",
    stage: "bronze_gold",
    category: "tzp_metrics",
    titleKey: "academy.concepts.supply.title",
    summaryKey: "academy.concepts.supply.summary",
    keyTakeawayKey: "academy.concepts.supply.takeaway",
    commonMistakeKey: "academy.concepts.supply.mistake",
    relatedGlossaryIds: ["term-supply-block", "term-macro"],
    relatedMetrics: ["supply_block_before_6m_sec", "total_supply_block_sec"],
  },
  {
    id: "concept-day0-setup-and-f2",
    stage: "day1",
    category: "day1_controls",
    titleKey: "academy.concepts.day0.title",
    summaryKey: "academy.concepts.day0.summary",
    keyTakeawayKey: "academy.concepts.day0.takeaway",
    commonMistakeKey: "academy.concepts.day0.mistake",
    relatedGlossaryIds: ["term-amove", "term-main-natural-third"],
  },
  {
    id: "concept-saturation-and-bases",
    stage: "bronze_gold",
    category: "core_loop",
    titleKey: "academy.concepts.saturation.title",
    summaryKey: "academy.concepts.saturation.summary",
    keyTakeawayKey: "academy.concepts.saturation.takeaway",
    commonMistakeKey: "academy.concepts.saturation.mistake",
    relatedGlossaryIds: ["term-saturation", "term-macro"],
    relatedMetrics: ["workers_at_5m", "workers_at_7m"],
  },
  {
    id: "concept-map-anatomy",
    stage: "day1",
    category: "map_anatomy",
    titleKey: "academy.concepts.map.title",
    summaryKey: "academy.concepts.map.summary",
    keyTakeawayKey: "academy.concepts.map.takeaway",
    commonMistakeKey: "academy.concepts.map.mistake",
    relatedGlossaryIds: ["term-wall-off", "term-main-natural-third", "term-high-ground"],
  },
  {
    id: "concept-combat-essentials",
    stage: "bronze_gold",
    category: "combat_essentials",
    titleKey: "academy.concepts.combat.title",
    summaryKey: "academy.concepts.combat.summary",
    keyTakeawayKey: "academy.concepts.combat.takeaway",
    commonMistakeKey: "academy.concepts.combat.mistake",
    relatedGlossaryIds: ["term-concave", "term-timing-attack"],
  },
  {
    id: "concept-spending-quotient",
    stage: "plat_diamond",
    category: "tzp_metrics",
    titleKey: "academy.concepts.sq.title",
    summaryKey: "academy.concepts.sq.summary",
    keyTakeawayKey: "academy.concepts.sq.takeaway",
    commonMistakeKey: "academy.concepts.sq.mistake",
    relatedGlossaryIds: ["term-spending-quotient"],
    relatedMetrics: ["spending_quotient", "avg_unspent_minerals_early"],
  },
  {
    id: "concept-macro-mechanics",
    stage: "bronze_gold",
    category: "core_loop",
    titleKey: "academy.concepts.macroMechanics.title",
    summaryKey: "academy.concepts.macroMechanics.summary",
    keyTakeawayKey: "academy.concepts.macroMechanics.takeaway",
    commonMistakeKey: "academy.concepts.macroMechanics.mistake",
    relatedGlossaryIds: ["term-macro"],
    relatedMetrics: ["macro_mechanic_efficiency_pct"],
  },
  {
    id: "concept-macro-vs-micro",
    stage: "day1",
    category: "core_loop",
    titleKey: "academy.concepts.macroVsMicro.title",
    summaryKey: "academy.concepts.macroVsMicro.summary",
    keyTakeawayKey: "academy.concepts.macroVsMicro.takeaway",
    commonMistakeKey: "academy.concepts.macroVsMicro.mistake",
    relatedGlossaryIds: ["term-macro", "term-timing-attack"],
  },
  {
    id: "concept-day1-controls",
    stage: "day1",
    category: "day1_controls",
    titleKey: "academy.concepts.controls.title",
    summaryKey: "academy.concepts.controls.summary",
    keyTakeawayKey: "academy.concepts.controls.takeaway",
    commonMistakeKey: "academy.concepts.controls.mistake",
    relatedGlossaryIds: ["term-amove", "term-move-command", "term-pre-split"],
  },
  {
    id: "concept-tzp-metrics",
    stage: "bronze_gold",
    category: "tzp_metrics",
    titleKey: "academy.concepts.metrics.title",
    summaryKey: "academy.concepts.metrics.summary",
    keyTakeawayKey: "academy.concepts.metrics.takeaway",
    commonMistakeKey: "academy.concepts.metrics.mistake",
    relatedGlossaryIds: ["term-spending-quotient", "term-floating", "term-supply-block"],
    relatedMetrics: ["spending_quotient", "avg_unspent_minerals_early", "supply_block_before_6m_sec"],
  },
];

export const ACADEMY_ARMOR_TAGS: readonly ArmorTagSpec[] = [
  {
    tag: "Light",
    labelKey: "academy.armorTags.light.label",
    ruleOfThumbKey: "academy.armorTags.light.rule",
    strongCounterUnits: ["Hellion", "Baneling", "Colossus"],
  },
  {
    tag: "Armored",
    labelKey: "academy.armorTags.armored.label",
    ruleOfThumbKey: "academy.armorTags.armored.rule",
    strongCounterUnits: ["Marauder", "Immortal", "Roach"],
  },
  {
    tag: "Biological",
    labelKey: "academy.armorTags.biological.label",
    ruleOfThumbKey: "academy.armorTags.biological.rule",
    strongCounterUnits: ["Ghost", "High Templar", "Baneling"],
  },
  {
    tag: "Mechanical",
    labelKey: "academy.armorTags.mechanical.label",
    ruleOfThumbKey: "academy.armorTags.mechanical.rule",
    strongCounterUnits: ["Viking", "Void Ray", "Corruptor"],
  },
  {
    tag: "Psionic",
    labelKey: "academy.armorTags.psionic.label",
    ruleOfThumbKey: "academy.armorTags.psionic.rule",
    strongCounterUnits: ["Ghost", "Viper", "Raven"],
  },
  {
    tag: "Massive",
    labelKey: "academy.armorTags.massive.label",
    ruleOfThumbKey: "academy.armorTags.massive.rule",
    strongCounterUnits: ["Viking", "Corruptor", "Void Ray"],
  },
  {
    tag: "Detector",
    labelKey: "academy.armorTags.detector.label",
    ruleOfThumbKey: "academy.armorTags.detector.rule",
    strongCounterUnits: [],
  },
  {
    tag: "CloakedOrBurrowed",
    labelKey: "academy.armorTags.cloaked.label",
    ruleOfThumbKey: "academy.armorTags.cloaked.rule",
    strongCounterUnits: ["Raven", "Overseer", "Observer"],
  },
  {
    tag: "SplashAoE",
    labelKey: "academy.armorTags.splash.label",
    ruleOfThumbKey: "academy.armorTags.splash.rule",
    strongCounterUnits: ["Widow Mine", "Baneling", "High Templar"],
  },
];

const TERRAN_UNITS: readonly UnitRoleSpec[] = [
  {
    id: "terran-marine",
    nameEn: "Marine",
    race: "Terran",
    tier: "early",
    tags: ["Light", "Biological"],
    targetsAir: true,
    targetsGround: true,
    roleKey: "academy.units.terran-marine.role",
    strongAgainstTags: [],
    softCounteredBy: ["Baneling", "Colossus", "High Templar"],
    hardCounteredBy: ["Widow Mine", "Storm"],
    positioningTipKey: "academy.units.terran-marine.positioning",
  },
  {
    id: "terran-siege-tank",
    nameEn: "Siege Tank",
    race: "Terran",
    tier: "mid",
    tags: ["Armored", "Mechanical"],
    targetsAir: false,
    targetsGround: true,
    roleKey: "academy.units.terran-siege-tank.role",
    strongAgainstTags: ["Light", "Armored"],
    softCounteredBy: ["Immortal", "Brood Lord", "Viper"],
    hardCounteredBy: ["Disruptor", "Tempest"],
    positioningTipKey: "academy.units.terran-siege-tank.positioning",
  },
  {
    id: "terran-medivac",
    nameEn: "Medivac",
    race: "Terran",
    tier: "utility_detector",
    tags: ["Armored", "Mechanical"],
    targetsAir: false,
    targetsGround: false,
    roleKey: "academy.units.terran-medivac.role",
    strongAgainstTags: [],
    softCounteredBy: ["Mutalisk", "Phoenix", "Viking"],
    hardCounteredBy: ["Blink Stalker", "Corruptor"],
    positioningTipKey: "academy.units.terran-medivac.positioning",
  },
  {
    id: "terran-viking",
    nameEn: "Viking",
    race: "Terran",
    tier: "mid",
    tags: ["Armored", "Mechanical"],
    targetsAir: true,
    targetsGround: true,
    roleKey: "academy.units.terran-viking.role",
    strongAgainstTags: ["Armored", "Massive"],
    softCounteredBy: ["Phoenix", "Corruptor", "Blink Stalker"],
    hardCounteredBy: ["High Templar", "Viper"],
    positioningTipKey: "academy.units.terran-viking.positioning",
  },
  {
    id: "terran-raven",
    nameEn: "Raven",
    race: "Terran",
    tier: "utility_detector",
    tags: ["Armored", "Mechanical", "Detector"],
    targetsAir: false,
    targetsGround: false,
    roleKey: "academy.units.terran-raven.role",
    strongAgainstTags: ["CloakedOrBurrowed"],
    softCounteredBy: ["Phoenix", "Corruptor"],
    hardCounteredBy: ["High Templar", "Viper"],
    positioningTipKey: "academy.units.terran-raven.positioning",
  },
];

const ZERG_UNITS: readonly UnitRoleSpec[] = [
  {
    id: "zerg-zergling",
    nameEn: "Zergling",
    race: "Zerg",
    tier: "early",
    tags: ["Light", "Biological"],
    targetsAir: false,
    targetsGround: true,
    roleKey: "academy.units.zerg-zergling.role",
    strongAgainstTags: [],
    softCounteredBy: ["Hellion", "Baneling", "Colossus"],
    hardCounteredBy: ["Blue Flame Hellion", "Storm"],
    positioningTipKey: "academy.units.zerg-zergling.positioning",
  },
  {
    id: "zerg-roach",
    nameEn: "Roach",
    race: "Zerg",
    tier: "early",
    tags: ["Armored", "Biological"],
    targetsAir: false,
    targetsGround: true,
    roleKey: "academy.units.zerg-roach.role",
    strongAgainstTags: ["Armored"],
    softCounteredBy: ["Immortal", "Marauder", "Siege Tank"],
    hardCounteredBy: ["Void Ray", "Disruptor"],
    positioningTipKey: "academy.units.zerg-roach.positioning",
  },
  {
    id: "zerg-mutalisk",
    nameEn: "Mutalisk",
    race: "Zerg",
    tier: "mid",
    tags: ["Light", "Biological"],
    targetsAir: true,
    targetsGround: true,
    roleKey: "academy.units.zerg-mutalisk.role",
    strongAgainstTags: [],
    softCounteredBy: ["Marine", "Phoenix", "Thor"],
    hardCounteredBy: ["Storm", "Widow Mine"],
    positioningTipKey: "academy.units.zerg-mutalisk.positioning",
  },
  {
    id: "zerg-hydralisk",
    nameEn: "Hydralisk",
    race: "Zerg",
    tier: "mid",
    tags: ["Light", "Biological"],
    targetsAir: true,
    targetsGround: true,
    roleKey: "academy.units.zerg-hydralisk.role",
    strongAgainstTags: ["Armored"],
    softCounteredBy: ["Colossus", "Siege Tank", "Storm"],
    hardCounteredBy: ["Disruptor", "Widow Mine"],
    positioningTipKey: "academy.units.zerg-hydralisk.positioning",
  },
  {
    id: "zerg-overseer",
    nameEn: "Overseer",
    race: "Zerg",
    tier: "utility_detector",
    tags: ["Armored", "Biological", "Detector"],
    targetsAir: false,
    targetsGround: false,
    roleKey: "academy.units.zerg-overseer.role",
    strongAgainstTags: ["CloakedOrBurrowed"],
    softCounteredBy: ["Viking", "Phoenix", "Corruptor"],
    hardCounteredBy: ["Ghost", "Blink Stalker"],
    positioningTipKey: "academy.units.zerg-overseer.positioning",
  },
];

const PROTOSS_UNITS: readonly UnitRoleSpec[] = [
  {
    id: "protoss-zealot",
    nameEn: "Zealot",
    race: "Protoss",
    tier: "early",
    tags: ["Light", "Biological"],
    targetsAir: false,
    targetsGround: true,
    roleKey: "academy.units.protoss-zealot.role",
    strongAgainstTags: [],
    softCounteredBy: ["Baneling", "Hellion", "Roach"],
    hardCounteredBy: ["Widow Mine", "Lurker"],
    positioningTipKey: "academy.units.protoss-zealot.positioning",
  },
  {
    id: "protoss-stalker",
    nameEn: "Stalker",
    race: "Protoss",
    tier: "early",
    tags: ["Armored", "Mechanical"],
    targetsAir: true,
    targetsGround: true,
    roleKey: "academy.units.protoss-stalker.role",
    strongAgainstTags: [],
    softCounteredBy: ["Marauder", "Roach", "Immortal"],
    hardCounteredBy: ["Siege Tank", "Lurker"],
    positioningTipKey: "academy.units.protoss-stalker.positioning",
  },
  {
    id: "protoss-immortal",
    nameEn: "Immortal",
    race: "Protoss",
    tier: "mid",
    tags: ["Armored", "Mechanical"],
    targetsAir: false,
    targetsGround: true,
    roleKey: "academy.units.protoss-immortal.role",
    strongAgainstTags: ["Armored"],
    softCounteredBy: ["Marine", "Zergling", "Hydralisk"],
    hardCounteredBy: ["Viper", "Ghost"],
    positioningTipKey: "academy.units.protoss-immortal.positioning",
  },
  {
    id: "protoss-colossus",
    nameEn: "Colossus",
    race: "Protoss",
    tier: "late",
    tags: ["Armored", "Mechanical", "Massive"],
    targetsAir: false,
    targetsGround: true,
    roleKey: "academy.units.protoss-colossus.role",
    strongAgainstTags: ["Light", "Biological"],
    softCounteredBy: ["Viking", "Corruptor", "Tempest"],
    hardCounteredBy: ["Viper", "Raven"],
    positioningTipKey: "academy.units.protoss-colossus.positioning",
  },
  {
    id: "protoss-observer",
    nameEn: "Observer",
    race: "Protoss",
    tier: "utility_detector",
    tags: ["Mechanical", "Detector"],
    targetsAir: false,
    targetsGround: false,
    roleKey: "academy.units.protoss-observer.role",
    strongAgainstTags: ["CloakedOrBurrowed"],
    softCounteredBy: ["Viking", "Corruptor", "Phoenix"],
    hardCounteredBy: ["Raven", "Overseer"],
    positioningTipKey: "academy.units.protoss-observer.positioning",
  },
];

const TERRAN_TECH_TREE: RaceTechTreeSpec = {
  race: "Terran",
  branches: [
    {
      branchId: "bio",
      labelKey: "academy.tech.terran.bio",
      steps: [
        { structureEn: "Barracks", unlocksUnitsEn: ["Marine", "Reaper", "Ghost"] },
        { structureEn: "Factory", unlocksUnitsEn: ["Hellion", "Siege Tank", "Widow Mine"] },
        { structureEn: "Starport", unlocksUnitsEn: ["Medivac", "Viking", "Raven"], unlocksKeyNoteKey: "academy.tech.terran.bioNote" },
      ],
    },
    {
      branchId: "mech",
      labelKey: "academy.tech.terran.mech",
      steps: [
        { structureEn: "Factory", unlocksUnitsEn: ["Hellion", "Siege Tank", "Cyclone"] },
        { structureEn: "Armory", unlocksUnitsEn: [], unlocksKeyNoteKey: "academy.tech.terran.mechNote" },
      ],
    },
    {
      branchId: "air",
      labelKey: "academy.tech.terran.air",
      steps: [
        { structureEn: "Starport", unlocksUnitsEn: ["Viking", "Medivac", "Liberator"] },
        { structureEn: "Fusion Core", unlocksUnitsEn: ["Battlecruiser"], unlocksKeyNoteKey: "academy.tech.terran.airNote" },
      ],
    },
  ],
  upgradeHubEn: "Engineering Bay / Armory",
  detectorSourcesEn: ["Orbital Scan", "Missile Turret", "Raven"],
};

const ZERG_TECH_TREE: RaceTechTreeSpec = {
  race: "Zerg",
  branches: [
    {
      branchId: "swarm",
      labelKey: "academy.tech.zerg.swarm",
      steps: [
        { structureEn: "Spawning Pool", unlocksUnitsEn: ["Zergling", "Queen"] },
        { structureEn: "Roach Warren", unlocksUnitsEn: ["Roach", "Ravager"] },
        { structureEn: "Hydralisk Den", unlocksUnitsEn: ["Hydralisk", "Lurker"], unlocksKeyNoteKey: "academy.tech.zerg.swarmNote" },
      ],
    },
    {
      branchId: "air",
      labelKey: "academy.tech.zerg.air",
      steps: [
        { structureEn: "Spire", unlocksUnitsEn: ["Mutalisk", "Corruptor"] },
        { structureEn: "Greater Spire", unlocksUnitsEn: ["Brood Lord"], unlocksKeyNoteKey: "academy.tech.zerg.airNote" },
      ],
    },
    {
      branchId: "tech",
      labelKey: "academy.tech.zerg.tech",
      steps: [
        { structureEn: "Evolution Chamber", unlocksUnitsEn: [], unlocksKeyNoteKey: "academy.tech.zerg.techNote" },
        { structureEn: "Infestation Pit", unlocksUnitsEn: ["Infestor", "Swarm Host"] },
      ],
    },
  ],
  upgradeHubEn: "Evolution Chamber",
  detectorSourcesEn: ["Overseer", "Spore Crawler"],
};

const PROTOSS_TECH_TREE: RaceTechTreeSpec = {
  race: "Protoss",
  branches: [
    {
      branchId: "gateway",
      labelKey: "academy.tech.protoss.gateway",
      steps: [
        { structureEn: "Gateway", unlocksUnitsEn: ["Zealot", "Stalker", "Sentry"] },
        { structureEn: "Cybernetics Core", unlocksUnitsEn: ["Adept"], unlocksKeyNoteKey: "academy.tech.protoss.gatewayNote" },
      ],
    },
    {
      branchId: "robotics",
      labelKey: "academy.tech.protoss.robotics",
      steps: [
        { structureEn: "Robotics Facility", unlocksUnitsEn: ["Immortal", "Colossus", "Observer"], providesDetection: true },
        { structureEn: "Robotics Bay", unlocksUnitsEn: ["Disruptor", "Colossus"], unlocksKeyNoteKey: "academy.tech.protoss.roboticsNote" },
      ],
    },
    {
      branchId: "stargate",
      labelKey: "academy.tech.protoss.stargate",
      steps: [
        { structureEn: "Stargate", unlocksUnitsEn: ["Phoenix", "Oracle", "Void Ray"] },
        { structureEn: "Fleet Beacon", unlocksUnitsEn: ["Carrier", "Tempest"], unlocksKeyNoteKey: "academy.tech.protoss.stargateNote" },
      ],
    },
  ],
  upgradeHubEn: "Forge / Cybernetics Core",
  detectorSourcesEn: ["Observer", "Photon Cannon"],
};

export const ACADEMY_RACE_GUIDES: readonly RaceGuideSpec[] = [
  {
    id: "Terran",
    productionModel: "continuous_queue_addons",
    taglineKey: "academy.races.terran.tagline",
    playstyleFitKey: "academy.races.terran.fit",
    identityKey: "academy.races.terran.identity",
    macroLoopKey: "academy.races.terran.macroLoop",
    strengthsKey: "academy.races.terran.strengths",
    watchOutsKey: "academy.races.terran.watchOuts",
    coreStructures: [
      { nameEn: "Command Center", roleKey: "academy.races.terran.structures.commandCenter" },
      { nameEn: "Barracks", roleKey: "academy.races.terran.structures.barracks" },
      { nameEn: "Factory", roleKey: "academy.races.terran.structures.factory" },
    ],
    coreUnits: [...TERRAN_UNITS],
    trackedMetrics: ["supply_block_before_6m_sec", "workers_at_5m", "spending_quotient"],
    techTree: TERRAN_TECH_TREE,
  },
  {
    id: "Zerg",
    productionModel: "larva_burst_waves",
    taglineKey: "academy.races.zerg.tagline",
    playstyleFitKey: "academy.races.zerg.fit",
    identityKey: "academy.races.zerg.identity",
    macroLoopKey: "academy.races.zerg.macroLoop",
    strengthsKey: "academy.races.zerg.strengths",
    watchOutsKey: "academy.races.zerg.watchOuts",
    coreStructures: [
      { nameEn: "Hatchery", roleKey: "academy.races.zerg.structures.hatchery" },
      { nameEn: "Spawning Pool", roleKey: "academy.races.zerg.structures.spawningPool" },
      { nameEn: "Lair", roleKey: "academy.races.zerg.structures.lair" },
    ],
    coreUnits: [...ZERG_UNITS],
    trackedMetrics: ["workers_at_5m", "workers_at_7m", "macro_mechanic_efficiency_pct"],
    techTree: ZERG_TECH_TREE,
  },
  {
    id: "Protoss",
    productionModel: "cooldown_warpin_tech",
    taglineKey: "academy.races.protoss.tagline",
    playstyleFitKey: "academy.races.protoss.fit",
    identityKey: "academy.races.protoss.identity",
    macroLoopKey: "academy.races.protoss.macroLoop",
    strengthsKey: "academy.races.protoss.strengths",
    watchOutsKey: "academy.races.protoss.watchOuts",
    coreStructures: [
      { nameEn: "Nexus", roleKey: "academy.races.protoss.structures.nexus" },
      { nameEn: "Gateway", roleKey: "academy.races.protoss.structures.gateway" },
      { nameEn: "Cybernetics Core", roleKey: "academy.races.protoss.structures.cyberneticsCore" },
    ],
    coreUnits: [...PROTOSS_UNITS],
    trackedMetrics: ["workers_at_5m", "spending_quotient", "macro_mechanic_efficiency_pct"],
    techTree: PROTOSS_TECH_TREE,
  },
];

export const ACADEMY_MATCHUP_BRIEFS: readonly MatchupBrief[] = [
  {
    id: "TvZ",
    aliases: ["TvZ", "ZvT"],
    tempoDynamicKey: "academy.matchups.tvz.tempo",
    beginnerPlanSideAKey: "academy.matchups.tvz.planA",
    beginnerPlanSideBKey: "academy.matchups.tvz.planB",
    scoutingRedFlags: [
      {
        checkWindow: "03:30 - 04:30",
        observationKey: "academy.matchups.tvz.scout.0.observation",
        immediateReactionKey: "academy.matchups.tvz.scout.0.reaction",
      },
      {
        checkWindow: "05:00 - 06:00",
        observationKey: "academy.matchups.tvz.scout.1.observation",
        immediateReactionKey: "academy.matchups.tvz.scout.1.reaction",
      },
    ],
  },
  {
    id: "TvP",
    aliases: ["TvP", "PvT"],
    tempoDynamicKey: "academy.matchups.tvp.tempo",
    beginnerPlanSideAKey: "academy.matchups.tvp.planA",
    beginnerPlanSideBKey: "academy.matchups.tvp.planB",
    scoutingRedFlags: [
      {
        checkWindow: "02:30 - 03:30",
        observationKey: "academy.matchups.tvp.scout.0.observation",
        immediateReactionKey: "academy.matchups.tvp.scout.0.reaction",
      },
      {
        checkWindow: "05:30 - 06:30",
        observationKey: "academy.matchups.tvp.scout.1.observation",
        immediateReactionKey: "academy.matchups.tvp.scout.1.reaction",
      },
    ],
  },
  {
    id: "PvZ",
    aliases: ["PvZ", "ZvP"],
    tempoDynamicKey: "academy.matchups.pvz.tempo",
    beginnerPlanSideAKey: "academy.matchups.pvz.planA",
    beginnerPlanSideBKey: "academy.matchups.pvz.planB",
    scoutingRedFlags: [
      {
        checkWindow: "03:00 - 04:00",
        observationKey: "academy.matchups.pvz.scout.0.observation",
        immediateReactionKey: "academy.matchups.pvz.scout.0.reaction",
      },
      {
        checkWindow: "05:00 - 06:00",
        observationKey: "academy.matchups.pvz.scout.1.observation",
        immediateReactionKey: "academy.matchups.pvz.scout.1.reaction",
      },
    ],
  },
  {
    id: "TvT",
    aliases: ["TvT"],
    tempoDynamicKey: "academy.matchups.tvt.tempo",
    beginnerPlanSideAKey: "academy.matchups.tvt.planA",
    beginnerPlanSideBKey: "academy.matchups.tvt.planB",
    scoutingRedFlags: [
      {
        checkWindow: "04:00 - 05:00",
        observationKey: "academy.matchups.tvt.scout.0.observation",
        immediateReactionKey: "academy.matchups.tvt.scout.0.reaction",
      },
      {
        checkWindow: "06:00 - 07:00",
        observationKey: "academy.matchups.tvt.scout.1.observation",
        immediateReactionKey: "academy.matchups.tvt.scout.1.reaction",
      },
    ],
  },
  {
    id: "ZvZ",
    aliases: ["ZvZ"],
    tempoDynamicKey: "academy.matchups.zvz.tempo",
    beginnerPlanSideAKey: "academy.matchups.zvz.planA",
    beginnerPlanSideBKey: "academy.matchups.zvz.planB",
    scoutingRedFlags: [
      {
        checkWindow: "02:00 - 03:00",
        observationKey: "academy.matchups.zvz.scout.0.observation",
        immediateReactionKey: "academy.matchups.zvz.scout.0.reaction",
      },
      {
        checkWindow: "04:30 - 05:30",
        observationKey: "academy.matchups.zvz.scout.1.observation",
        immediateReactionKey: "academy.matchups.zvz.scout.1.reaction",
      },
    ],
  },
  {
    id: "PvP",
    aliases: ["PvP"],
    tempoDynamicKey: "academy.matchups.pvp.tempo",
    beginnerPlanSideAKey: "academy.matchups.pvp.planA",
    beginnerPlanSideBKey: "academy.matchups.pvp.planB",
    scoutingRedFlags: [
      {
        checkWindow: "03:00 - 04:00",
        observationKey: "academy.matchups.pvp.scout.0.observation",
        immediateReactionKey: "academy.matchups.pvp.scout.0.reaction",
      },
      {
        checkWindow: "05:30 - 06:30",
        observationKey: "academy.matchups.pvp.scout.1.observation",
        immediateReactionKey: "academy.matchups.pvp.scout.1.reaction",
      },
    ],
  },
];

export const ACADEMY_GLOSSARY: readonly GlossaryTerm[] = [
  {
    id: "term-supply-block",
    canonicalEn: "Supply Block",
    aliases: ["supply block", "supply capped", "kẹt supply"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.supplyBlock.short",
    inGameExampleKey: "academy.glossary.supplyBlock.example",
    relatedConceptId: "concept-supply-discipline",
  },
  {
    id: "term-concave",
    canonicalEn: "Concave",
    aliases: ["concave", "arc formation", "dàn quân hình cung"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.concave.short",
    inGameExampleKey: "academy.glossary.concave.example",
    relatedConceptId: "concept-combat-essentials",
  },
  {
    id: "term-wall-off",
    canonicalEn: "Wall-off",
    aliases: ["wall off", "wall-in", "chặn cửa"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.wallOff.short",
    inGameExampleKey: "academy.glossary.wallOff.example",
    relatedConceptId: "concept-map-anatomy",
  },
  {
    id: "term-macro",
    canonicalEn: "Macro Game",
    aliases: ["macro", "macro game", "kinh tế", "quản lý kinh tế"],
    category: "strategy_tempo",
    shortDefKey: "academy.glossary.macro.short",
    inGameExampleKey: "academy.glossary.macro.example",
    relatedConceptId: "concept-macro-mechanics",
  },
  {
    id: "term-spending-quotient",
    canonicalEn: "Spending Quotient (SQ)",
    aliases: ["sq", "spending quotient", "chỉ số chi tiền"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.spendingQuotient.short",
    inGameExampleKey: "academy.glossary.spendingQuotient.example",
    relatedConceptId: "concept-spending-quotient",
  },
  {
    id: "term-saturation",
    canonicalEn: "Worker Saturation (16+6)",
    aliases: ["saturation", "worker saturation", "bão hòa mỏ", "16/16 dân", "22 dân"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.saturation.short",
    inGameExampleKey: "academy.glossary.saturation.example",
    relatedConceptId: "concept-saturation-and-bases",
  },
  {
    id: "term-timing-attack",
    canonicalEn: "Timing Attack",
    aliases: ["timing", "timing attack", "đánh đúng nhịp"],
    category: "strategy_tempo",
    shortDefKey: "academy.glossary.timingAttack.short",
    inGameExampleKey: "academy.glossary.timingAttack.example",
    relatedConceptId: "concept-combat-essentials",
  },
  {
    id: "term-all-in",
    canonicalEn: "All-in",
    aliases: ["all in", "all-in", "đánh tất tay"],
    category: "strategy_tempo",
    shortDefKey: "academy.glossary.allIn.short",
    inGameExampleKey: "academy.glossary.allIn.example",
  },
  {
    id: "term-cheese",
    canonicalEn: "Cheese",
    aliases: ["cheese", "chiến thuật bẩn", "đánh lén"],
    category: "strategy_tempo",
    shortDefKey: "academy.glossary.cheese.short",
    inGameExampleKey: "academy.glossary.cheese.example",
  },
  {
    id: "term-proxy",
    canonicalEn: "Proxy",
    aliases: ["proxy", "xây nhà ngoài", "proxy rax", "proxy gate"],
    category: "strategy_tempo",
    shortDefKey: "academy.glossary.proxy.short",
    inGameExampleKey: "academy.glossary.proxy.example",
  },
  {
    id: "term-rush",
    canonicalEn: "Rush",
    aliases: ["rush", "đánh nhanh", "ép sớm", "early rush"],
    category: "strategy_tempo",
    shortDefKey: "academy.glossary.rush.short",
    inGameExampleKey: "academy.glossary.rush.example",
  },
  {
    id: "term-tech-switch",
    canonicalEn: "Tech Switch",
    aliases: ["tech switch", "đổi bài công nghệ", "chuyển quân"],
    category: "strategy_tempo",
    shortDefKey: "academy.glossary.techSwitch.short",
    inGameExampleKey: "academy.glossary.techSwitch.example",
  },
  {
    id: "term-transition",
    canonicalEn: "Transition",
    aliases: ["transition", "chuyển giai đoạn", "chuyển bài"],
    category: "strategy_tempo",
    shortDefKey: "academy.glossary.transition.short",
    inGameExampleKey: "academy.glossary.transition.example",
  },
  {
    id: "term-greed",
    canonicalEn: "Greed",
    aliases: ["greed", "tham mỏ", "mở mỏ tham", "fast expand tham"],
    category: "strategy_tempo",
    shortDefKey: "academy.glossary.greed.short",
    inGameExampleKey: "academy.glossary.greed.example",
  },
  {
    id: "term-tempo",
    canonicalEn: "Tempo",
    aliases: ["tempo", "nhịp trận", "nhịp độ", "ép nhịp"],
    category: "strategy_tempo",
    shortDefKey: "academy.glossary.tempo.short",
    inGameExampleKey: "academy.glossary.tempo.example",
  },
  {
    id: "term-amove",
    canonicalEn: "A-move",
    aliases: ["a-move", "attack move", "a + click", "đánh tiến"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.amove.short",
    inGameExampleKey: "academy.glossary.amove.example",
    relatedConceptId: "concept-day1-controls",
  },
  {
    id: "term-move-command",
    canonicalEn: "Move Command",
    aliases: ["move command", "misclick", "right-click", "bấm nhầm chuột phải", "đi bộ"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.moveCommand.short",
    inGameExampleKey: "academy.glossary.moveCommand.example",
    relatedConceptId: "concept-day1-controls",
  },
  {
    id: "term-stutter-step",
    canonicalEn: "Stutter-step",
    aliases: ["stutter step", "kiting", "vừa đánh vừa lùi", "bắn rút"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.stutterStep.short",
    inGameExampleKey: "academy.glossary.stutterStep.example",
    relatedConceptId: "concept-combat-essentials",
  },
  {
    id: "term-pre-split",
    canonicalEn: "Pre-split",
    aliases: ["pre-split", "pre split", "tản quân trước", "chia quân"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.preSplit.short",
    inGameExampleKey: "academy.glossary.preSplit.example",
    relatedConceptId: "concept-combat-essentials",
  },
  {
    id: "term-choke-point",
    canonicalEn: "Choke Point",
    aliases: ["choke point", "choke", "điểm nghẽn", "hẻm hẹp"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.chokePoint.short",
    inGameExampleKey: "academy.glossary.chokePoint.example",
    relatedConceptId: "concept-map-anatomy",
  },
  {
    id: "term-focus-fire",
    canonicalEn: "Focus Fire",
    aliases: ["focus fire", "target fire", "tập hỏa", "dồn hỏa lực"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.focusFire.short",
    inGameExampleKey: "academy.glossary.focusFire.example",
    relatedConceptId: "concept-combat-essentials",
  },
  {
    id: "term-flanking",
    canonicalEn: "Flanking",
    aliases: ["flanking", "flank", "bọc sườn", "đánh vòng"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.flanking.short",
    inGameExampleKey: "academy.glossary.flanking.example",
    relatedConceptId: "concept-combat-essentials",
  },
  {
    id: "term-runby",
    canonicalEn: "Runby",
    aliases: ["runby", "lọt cửa", "chạy qua mặt", "xuyên phòng tuyến"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.runby.short",
    inGameExampleKey: "academy.glossary.runby.example",
  },
  {
    id: "term-drop",
    canonicalEn: "Drop",
    aliases: ["drop", "multi-prong", "thả quân", "drop đa hướng"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.drop.short",
    inGameExampleKey: "academy.glossary.drop.example",
  },
  {
    id: "term-base-trade",
    canonicalEn: "Base Trade",
    aliases: ["base trade", "đổi nhà", "đánh đổi căn cứ"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.baseTrade.short",
    inGameExampleKey: "academy.glossary.baseTrade.example",
  },
  {
    id: "term-zone-control",
    canonicalEn: "Zone Control",
    aliases: ["zone control", "siege", "khóa vùng", "cắm quân giữ đất"],
    category: "combat_micro",
    shortDefKey: "academy.glossary.zoneControl.short",
    inGameExampleKey: "academy.glossary.zoneControl.example",
    relatedConceptId: "concept-combat-essentials",
  },
  {
    id: "term-main-natural-third",
    canonicalEn: "Main / Natural / Third",
    aliases: ["main", "natural", "third", "mỏ chính", "mỏ phụ", "mỏ ba"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.mainNaturalThird.short",
    inGameExampleKey: "academy.glossary.mainNaturalThird.example",
    relatedConceptId: "concept-map-anatomy",
  },
  {
    id: "term-hold-position",
    canonicalEn: "Hold Position",
    aliases: ["hold position", "door unit", "giữ cửa", "đứng giữ vị trí"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.holdPosition.short",
    inGameExampleKey: "academy.glossary.holdPosition.example",
    relatedConceptId: "concept-map-anatomy",
  },
  {
    id: "term-simcity",
    canonicalEn: "SimCity",
    aliases: ["simcity", "xếp nhà", "bố trí công trình"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.simCity.short",
    inGameExampleKey: "academy.glossary.simCity.example",
    relatedConceptId: "concept-map-anatomy",
  },
  {
    id: "term-maynard",
    canonicalEn: "Maynard",
    aliases: ["maynard", "worker transfer", "chuyển dân", "điều dân sang mỏ mới"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.maynard.short",
    inGameExampleKey: "academy.glossary.maynard.example",
    relatedConceptId: "concept-saturation-and-bases",
  },
  {
    id: "term-floating",
    canonicalEn: "Floating",
    aliases: ["floating", "unspent", "tồn khoáng", "tiền đọng", "tiền dư"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.floating.short",
    inGameExampleKey: "academy.glossary.floating.example",
    relatedConceptId: "concept-spending-quotient",
  },
  {
    id: "term-high-ground",
    canonicalEn: "High Ground Advantage",
    aliases: ["high ground", "lợi thế đồi cao", "đứng trên dốc"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.highGround.short",
    inGameExampleKey: "academy.glossary.highGround.example",
    relatedConceptId: "concept-map-anatomy",
  },
  {
    id: "term-creep",
    canonicalEn: "Creep",
    aliases: ["creep", "nền creep", "lan creep", "creep spread"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.creep.short",
    inGameExampleKey: "academy.glossary.creep.example",
  },
  {
    id: "term-detection",
    canonicalEn: "Detection",
    aliases: ["detection", "detector", "soi tàng hình", "phát hiện tàng hình"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.detection.short",
    inGameExampleKey: "academy.glossary.detection.example",
  },
  {
    id: "term-race-mechanic",
    canonicalEn: "MULE / Larva Inject / Chrono Boost",
    aliases: ["mule", "scan", "larva inject", "inject", "chrono boost", "chrono", "cơ chế chủng tộc"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.raceMechanic.short",
    inGameExampleKey: "academy.glossary.raceMechanic.example",
    relatedConceptId: "concept-macro-mechanics",
  },
  {
    id: "term-instant-remax",
    canonicalEn: "Instant Remax",
    aliases: ["instant remax", "remax", "điền đầy quân ngay", "bùng quân"],
    category: "economy_map_defense",
    shortDefKey: "academy.glossary.instantRemax.short",
    inGameExampleKey: "academy.glossary.instantRemax.example",
  },
];

export const ACADEMY_LEARNING_STAGES: readonly LearningStageSpec[] = [
  {
    id: "day1",
    targetLeagues: ["Unranked", "Bronze"],
    titleKey: "academy.roadmap.day1.title",
    focusChecklistKeys: [
      "academy.roadmap.day1.focus.0",
      "academy.roadmap.day1.focus.1",
      "academy.roadmap.day1.focus.2",
    ],
    permissionToIgnoreKeys: ["academy.roadmap.day1.ignore.0", "academy.roadmap.day1.ignore.1"],
    recommendedDrills: ["workers_at_5m", "supply_block_before_6m_sec"],
  },
  {
    id: "bronze_gold",
    targetLeagues: ["Bronze", "Silver", "Gold"],
    titleKey: "academy.roadmap.bronze_gold.title",
    focusChecklistKeys: [
      "academy.roadmap.bronze_gold.focus.0",
      "academy.roadmap.bronze_gold.focus.1",
      "academy.roadmap.bronze_gold.focus.2",
    ],
    permissionToIgnoreKeys: [
      "academy.roadmap.bronze_gold.ignore.0",
      "academy.roadmap.bronze_gold.ignore.1",
    ],
    recommendedDrills: ["workers_at_5m", "spending_quotient", "total_supply_block_sec"],
    curatedVideoAnchor: {
      creator: "ViBElol",
      url: "https://www.youtube.com/@ViBElol",
      isCurrentMeta: true,
      noteKey: "academy.roadmap.bronze_gold.videoNote",
    },
  },
  {
    id: "plat_diamond",
    targetLeagues: ["Platinum", "Diamond"],
    titleKey: "academy.roadmap.plat_diamond.title",
    focusChecklistKeys: [
      "academy.roadmap.plat_diamond.focus.0",
      "academy.roadmap.plat_diamond.focus.1",
      "academy.roadmap.plat_diamond.focus.2",
    ],
    permissionToIgnoreKeys: [
      "academy.roadmap.plat_diamond.ignore.0",
      "academy.roadmap.plat_diamond.ignore.1",
    ],
    recommendedDrills: ["macro_mechanic_efficiency_pct", "spending_quotient"],
    curatedVideoAnchor: {
      creator: "PiG",
      url: "https://www.youtube.com/@PiGStySun",
      isCurrentMeta: true,
      noteKey: "academy.roadmap.plat_diamond.videoNote",
    },
  },
  {
    id: "master_plus",
    targetLeagues: ["Master", "Grandmaster"],
    titleKey: "academy.roadmap.master_plus.title",
    focusChecklistKeys: [
      "academy.roadmap.master_plus.focus.0",
      "academy.roadmap.master_plus.focus.1",
      "academy.roadmap.master_plus.focus.2",
    ],
    permissionToIgnoreKeys: [
      "academy.roadmap.master_plus.ignore.0",
      "academy.roadmap.master_plus.ignore.1",
    ],
    recommendedDrills: ["avg_unspent_minerals_early", "macro_mechanic_efficiency_pct"],
  },
];

export const ACADEMY_CLIENT_SETTINGS: readonly ClientSettingSpec[] = [
  {
    id: "setting-disable-simple-command-card",
    menuPathEn: "Options → Gameplay",
    settingNameEn: "Simple Command Card",
    recommendedState: "OFF",
    priority: "critical_day0",
    whyItMattersKey: "academy.day0.simpleCommandCard",
  },
  {
    id: "setting-display-game-timer",
    menuPathEn: "Options → Gameplay",
    settingNameEn: "Display Game Timer",
    recommendedState: "ON",
    priority: "critical_day0",
    whyItMattersKey: "academy.day0.gameTimer",
  },
  {
    id: "setting-display-build-grid",
    menuPathEn: "Options → Gameplay",
    settingNameEn: "Display Build Grid",
    recommendedState: "ON",
    priority: "critical_day0",
    whyItMattersKey: "academy.day0.buildGrid",
  },
  {
    id: "setting-life-bars-always",
    menuPathEn: "Options → Gameplay",
    settingNameEn: "Show Unit Life Bars",
    recommendedState: "ALWAYS",
    priority: "critical_day0",
    whyItMattersKey: "academy.day0.lifeBars",
  },
  {
    id: "setting-enemy-unit-selection",
    menuPathEn: "Options → Gameplay",
    settingNameEn: "Enable Enemy Unit Selection",
    recommendedState: "ON",
    priority: "critical_day0",
    whyItMattersKey: "academy.day0.enemySelection",
  },
  {
    id: "setting-flyer-helper-always",
    menuPathEn: "Options → Gameplay",
    settingNameEn: "Display Flyer Helper",
    recommendedState: "ALWAYS",
    priority: "critical_day0",
    whyItMattersKey: "academy.day0.flyerHelper",
  },
];

export const ACADEMY_ARCADE_MAPS: readonly ArcadeDrillMapSpec[] = [
  {
    id: "arcade-lotv-unit-tester",
    exactArcadeNameEn: "LOTV Unit Tester Online",
    targetStages: ["day1", "bronze_gold", "plat_diamond"],
    purposeKey: "academy.arcade.unitTester.purpose",
    howToPracticeKey: "academy.arcade.unitTester.practice",
  },
  {
    id: "arcade-salt-embot",
    exactArcadeNameEn: "SALT",
    targetStages: ["day1", "bronze_gold"],
    purposeKey: "academy.arcade.salt.purpose",
    howToPracticeKey: "academy.arcade.salt.practice",
  },
  {
    id: "arcade-starcraft-master",
    exactArcadeNameEn: "Starcraft Master",
    targetStages: ["day1", "bronze_gold", "plat_diamond"],
    purposeKey: "academy.arcade.starcraftMaster.purpose",
    howToPracticeKey: "academy.arcade.starcraftMaster.practice",
  },
  {
    id: "arcade-darglein-multitasking",
    exactArcadeNameEn: "Darglein's Multitasking Trainer",
    targetStages: ["plat_diamond", "master_plus"],
    purposeKey: "academy.arcade.darglein.purpose",
    howToPracticeKey: "academy.arcade.darglein.practice",
  },
];

/* ------------------------------------------------------------------------- */
/* P0 page-chrome & guide keys (Day-0 Grid/F2, metrics table, ladder anxiety) */
/* ------------------------------------------------------------------------- */

export const ACADEMY_PAGE_KEYS = {
  badge: "academy.page.badge",
  title: "academy.page.title",
  subtitle: "academy.page.subtitle",
  demoCta: "academy.page.demoCta",
  tabBasics: "academy.page.tabBasics",
  tabBasicsSub: "academy.page.tabBasicsSub",
  tabRaces: "academy.page.tabRaces",
  tabRacesSub: "academy.page.tabRacesSub",
  tabMatchups: "academy.page.tabMatchups",
  tabMatchupsSub: "academy.page.tabMatchupsSub",
  tabGlossary: "academy.page.tabGlossary",
  tabGlossarySub: "academy.page.tabGlossarySub",
  tabRoadmap: "academy.page.tabRoadmap",
  tabRoadmapSub: "academy.page.tabRoadmapSub",
  loading: "academy.page.loading",
  focusHint: "academy.page.focusHint",
} as const satisfies Record<string, AcademyI18nKey>;

export const ACADEMY_DAY0_GUIDE_KEYS = {
  checklistTitle: "academy.day0.checklistTitle",
  checklistIntro: "academy.day0.checklistIntro",
  gridTitle: "academy.day0.gridTitle",
  gridBody: "academy.day0.gridBody",
  gridMobaTip: "academy.day0.gridMobaTip",
  stealTitle: "academy.day0.stealTitle",
  stealBody: "academy.day0.stealBody",
  f2Title: "academy.day0.f2Title",
  f2Intro: "academy.day0.f2Intro",
  f2Disaster0: "academy.day0.f2Disaster0",
  f2Disaster1: "academy.day0.f2Disaster1",
  f2Disaster2: "academy.day0.f2Disaster2",
  f2Step0: "academy.day0.f2Step0",
  f2Step1: "academy.day0.f2Step1",
  f2Step2: "academy.day0.f2Step2",
  stateOff: "academy.day0.stateOff",
  stateOn: "academy.day0.stateOn",
  stateAlways: "academy.day0.stateAlways",
} as const satisfies Record<string, AcademyI18nKey>;

export const ACADEMY_COMBAT_RULE_KEYS = [
  "academy.concepts.combat.ruleWalkIn",
  "academy.concepts.combat.ruleBreakpoints",
  "academy.concepts.combat.ruleOverkill",
  "academy.concepts.combat.ruleRally",
] as const satisfies readonly AcademyI18nKey[];

export interface AcademyMetricRow {
  id: string;
  metricKey: ParserDrillMetricKey;
  labelKey: AcademyI18nKey;
  descKey: AcademyI18nKey;
  targetKey: AcademyI18nKey;
}

export const ACADEMY_TZP_METRIC_ROWS: readonly AcademyMetricRow[] = [
  {
    id: "metric-sq",
    metricKey: "spending_quotient",
    labelKey: "academy.metrics.sq.label",
    descKey: "academy.metrics.sq.desc",
    targetKey: "academy.metrics.sq.target",
  },
  {
    id: "metric-supply-block",
    metricKey: "supply_block_before_6m_sec",
    labelKey: "academy.metrics.supplyBlock.label",
    descKey: "academy.metrics.supplyBlock.desc",
    targetKey: "academy.metrics.supplyBlock.target",
  },
  {
    id: "metric-unspent",
    metricKey: "avg_unspent_minerals_early",
    labelKey: "academy.metrics.unspent.label",
    descKey: "academy.metrics.unspent.desc",
    targetKey: "academy.metrics.unspent.target",
  },
  {
    id: "metric-trade-ratio",
    metricKey: "workers_at_7m",
    labelKey: "academy.metrics.tradeRatio.label",
    descKey: "academy.metrics.tradeRatio.desc",
    targetKey: "academy.metrics.tradeRatio.target",
  },
  {
    id: "metric-overall",
    metricKey: "total_supply_block_sec",
    labelKey: "academy.metrics.overall.label",
    descKey: "academy.metrics.overall.desc",
    targetKey: "academy.metrics.overall.target",
  },
];

export const ACADEMY_GLOSSARY_UI_KEYS = {
  title: "academy.glossaryUi.title",
  subtitle: "academy.glossaryUi.subtitle",
  searchPlaceholder: "academy.glossaryUi.searchPlaceholder",
  searchHint: "academy.glossaryUi.searchHint",
  filterAll: "academy.glossaryUi.filterAll",
  filterStrategy: "academy.glossaryUi.filterStrategy",
  filterCombat: "academy.glossaryUi.filterCombat",
  filterEconomy: "academy.glossaryUi.filterEconomy",
  empty: "academy.glossaryUi.empty",
  exampleLabel: "academy.glossaryUi.exampleLabel",
} as const satisfies Record<string, AcademyI18nKey>;

export const ACADEMY_ROADMAP_UI_KEYS = {
  stagePickerTitle: "academy.roadmapUi.stagePickerTitle",
  stagePickerHint: "academy.roadmapUi.stagePickerHint",
  focusTitle: "academy.roadmapUi.focusTitle",
  ignoreTitle: "academy.roadmapUi.ignoreTitle",
  drillsTitle: "academy.roadmapUi.drillsTitle",
  anxietyTitle: "academy.roadmapUi.anxietyTitle",
  anxietyBody: "academy.roadmapUi.anxietyBody",
  anxietyUnranked: "academy.roadmapUi.anxietyUnranked",
  anxietyDrill: "academy.roadmapUi.anxietyDrill",
  arcadeTitle: "academy.roadmapUi.arcadeTitle",
  arcadeIntro: "academy.roadmapUi.arcadeIntro",
  arcadeHowToFind: "academy.roadmapUi.arcadeHowToFind",
  b2gmTitle: "academy.roadmapUi.b2gmTitle",
  b2gmBody: "academy.roadmapUi.b2gmBody",
  b2gmRoutineTitle: "academy.roadmapUi.b2gmRoutineTitle",
  b2gmRoutine0: "academy.roadmapUi.b2gmRoutine0",
  b2gmRoutine1: "academy.roadmapUi.b2gmRoutine1",
  b2gmRoutine2: "academy.roadmapUi.b2gmRoutine2",
  vibeTitle: "academy.roadmapUi.vibeTitle",
  vibeBody: "academy.roadmapUi.vibeBody",
  vibeBestFor: "academy.roadmapUi.vibeBestFor",
  vibeCta: "academy.roadmapUi.vibeCta",
  pigTitle: "academy.roadmapUi.pigTitle",
  pigBody: "academy.roadmapUi.pigBody",
  pigNote: "academy.roadmapUi.pigNote",
  pigCta: "academy.roadmapUi.pigCta",
} as const satisfies Record<string, AcademyI18nKey>;

/* ------------------------------------------------------------------------- */
/* Two-way bridge Match Detail / Profile <-> /academy                        */
/* ------------------------------------------------------------------------- */

const VIEW_GUIDE_LINK = {
  tab: "basics",
  focusId: "concept-combat-essentials",
  ctaLabelKey: "academy.bridge.viewGuideCta",
  quickTipKey: "academy.bridge.viewGuideTip",
} satisfies AcademyDeepLink;

const MATCHUP_ALIASES: Record<string, CanonicalMatchup> = {
  tvz: "TvZ",
  zvt: "TvZ",
  tvp: "TvP",
  pvt: "TvP",
  pvz: "PvZ",
  zvp: "PvZ",
  tvt: "TvT",
  zvz: "ZvZ",
  pvp: "PvP",
};

export const METRIC_TO_ACADEMY_MAP: MetricToAcademyMap = {
  byFaultType: {
    EARLY_SUPPLY_BLOCK: {
      tab: "basics",
      focusId: "concept-supply-discipline",
      ctaLabelKey: "academy.bridge.fixSupplyBlockCta",
      quickTipKey: "academy.bridge.fixSupplyBlockTip",
    },
    WORKER_IDLE_GAP: {
      tab: "basics",
      focusId: "concept-saturation-and-bases",
      ctaLabelKey: "academy.bridge.fixWorkerIdleCta",
      quickTipKey: "academy.bridge.fixWorkerIdleTip",
    },
    RESOURCE_FLOAT_SPIKE: {
      tab: "basics",
      focusId: "concept-spending-quotient",
      ctaLabelKey: "academy.bridge.fixResourceFloatCta",
      quickTipKey: "academy.bridge.fixResourceFloatTip",
    },
    LATE_EXPANSION: {
      tab: "basics",
      focusId: "concept-saturation-and-bases",
      ctaLabelKey: "academy.bridge.fixLateExpansionCta",
      quickTipKey: "academy.bridge.fixLateExpansionTip",
    },
    MACRO_MECHANIC_DROP: {
      tab: "basics",
      focusId: "concept-macro-mechanics",
      ctaLabelKey: "academy.bridge.fixMacroMechanicCta",
      quickTipKey: "academy.bridge.fixMacroMechanicTip",
    },
  },
  byDiagnostic: {
    EARLY_SUPPLY_BLOCK: {
      tab: "basics",
      focusId: "concept-supply-discipline",
      ctaLabelKey: "academy.bridge.fixSupplyBlockCta",
      quickTipKey: "academy.bridge.fixSupplyBlockTip",
    },
    WORKER_IDLE_GAP: {
      tab: "basics",
      focusId: "concept-saturation-and-bases",
      ctaLabelKey: "academy.bridge.fixWorkerIdleCta",
      quickTipKey: "academy.bridge.fixWorkerIdleTip",
    },
    RESOURCE_FLOAT_SPIKE: {
      tab: "basics",
      focusId: "concept-spending-quotient",
      ctaLabelKey: "academy.bridge.fixResourceFloatCta",
      quickTipKey: "academy.bridge.fixResourceFloatTip",
    },
    LATE_EXPANSION: {
      tab: "basics",
      focusId: "concept-saturation-and-bases",
      ctaLabelKey: "academy.bridge.fixLateExpansionCta",
      quickTipKey: "academy.bridge.fixLateExpansionTip",
    },
    MACRO_MECHANIC_DROP: {
      tab: "basics",
      focusId: "concept-macro-mechanics",
      ctaLabelKey: "academy.bridge.fixMacroMechanicCta",
      quickTipKey: "academy.bridge.fixMacroMechanicTip",
    },
    // SC2-B10: Match Detail should call
    // `resolveDiagnosticLink("HARASS_DEFENSE_BREACH", matchup)` so the focus
    // becomes `matchup-{canonical}`; this static entry is the safe fallback.
    HARASS_DEFENSE_BREACH: {
      tab: "matchups",
      focusId: "matchup-tvz",
      ctaLabelKey: "academy.bridge.defendHarassCta",
      quickTipKey: "academy.bridge.defendHarassTip",
    },
    EARLY_GAS_FLOAT: {
      tab: "basics",
      focusId: "concept-saturation-and-bases",
      ctaLabelKey: "academy.bridge.earlyGasCta",
      quickTipKey: "academy.bridge.earlyGasTip",
    },
    CONTROL_GROUP_F2_RELIANCE: {
      tab: "basics",
      focusId: "concept-day0-setup-and-f2",
      ctaLabelKey: "academy.bridge.f2RelianceCta",
      quickTipKey: "academy.bridge.f2RelianceTip",
    },
    UPGRADE_CONTINUITY_GAP: {
      tab: "basics",
      focusId: "concept-combat-essentials",
      ctaLabelKey: "academy.bridge.upgradeContinuityCta",
      quickTipKey: "academy.bridge.upgradeContinuityTip",
    },
  },
  byMetricKey: {
    workers_at_5m: {
      tab: "basics",
      focusId: "concept-saturation-and-bases",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    workers_at_7m: {
      tab: "basics",
      focusId: "concept-saturation-and-bases",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    supply_block_before_6m_sec: {
      tab: "basics",
      focusId: "concept-supply-discipline",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    total_supply_block_sec: {
      tab: "basics",
      focusId: "concept-supply-discipline",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    spending_quotient: {
      tab: "basics",
      focusId: "concept-spending-quotient",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    avg_unspent_minerals_early: {
      tab: "basics",
      focusId: "concept-spending-quotient",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    macro_mechanic_efficiency_pct: {
      tab: "basics",
      focusId: "concept-macro-mechanics",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
  },
  byBadgeCode: {
    CLEAN_SUPPLY: {
      tab: "basics",
      focusId: "concept-supply-discipline",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    WORKER_ENGINE: {
      tab: "basics",
      focusId: "concept-saturation-and-bases",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    ZERO_FLOAT: {
      tab: "basics",
      focusId: "concept-spending-quotient",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    TRADE_MASTER: {
      tab: "basics",
      focusId: "concept-combat-essentials",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    DRILL_PASSED: {
      tab: "roadmap",
      focusId: "stage-bronze_gold",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
  },
  byArchetype: {
    macro: {
      tab: "basics",
      focusId: "concept-macro-mechanics",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    timing_attack: {
      tab: "basics",
      focusId: "concept-map-anatomy",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    all_in: {
      ...VIEW_GUIDE_LINK,
      focusId: "concept-combat-essentials",
    },
    cheese: {
      tab: "basics",
      focusId: "concept-day0-setup-and-f2",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    reactive_defense: {
      tab: "basics",
      focusId: "concept-combat-essentials",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
    unclassified: {
      tab: "basics",
      focusId: "concept-map-anatomy",
      ctaLabelKey: "academy.bridge.viewGuideCta",
      quickTipKey: "academy.bridge.viewGuideTip",
    },
  },
  resolveMatchupLink(rawMatchup: string): AcademyDeepLink | null {
    const normalized = rawMatchup.toLowerCase().replace(/[^a-z]/g, "");
    const canonical = MATCHUP_ALIASES[normalized];
    if (!canonical) return null;
    return {
      tab: "matchups",
      focusId: `matchup-${canonical.toLowerCase()}`,
      ctaLabelKey: "academy.bridge.viewMatchupCta",
      quickTipKey: "academy.bridge.matchupQuickTip",
    };
  },
};

/** Resolve a bridge diagnostic, using the live matchup when SC2-B10 fires. */
export function resolveDiagnosticLink(
  key: AcademyBridgeDiagnosticKey,
  rawMatchup?: string,
): AcademyDeepLink {
  if (key === "HARASS_DEFENSE_BREACH" && rawMatchup) {
    const matchup = METRIC_TO_ACADEMY_MAP.resolveMatchupLink(rawMatchup);
    if (matchup) return matchup;
  }
  return METRIC_TO_ACADEMY_MAP.byDiagnostic[key];
}

/** Build the `/academy` deep link used by Match Detail and Profile chips. */
export function buildAcademyHref(link: AcademyDeepLink, race?: PlayableRace): string {
  const params = new URLSearchParams({ tab: link.tab, focus: link.focusId });
  if (race) params.set("race", race);
  return `/academy?${params.toString()}`;
}
