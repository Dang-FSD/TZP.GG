"""Compact 3-8 KB deterministic summary JSON sent to Gemini AI Coach."""

from typing import Literal

from pydantic import BaseModel, Field

MacroArchetype = Literal["1_base_allin", "2_base_timing", "standard_macro"]
ArchetypeCategory = Literal[
    "macro",
    "timing_attack",
    "all_in",
    "cheese",
    "reactive_defense",
    "unclassified",
]
FaultType = Literal[
    "EARLY_SUPPLY_BLOCK",
    "WORKER_IDLE_GAP",
    "RESOURCE_FLOAT_SPIKE",
    "LATE_EXPANSION",
    "MACRO_MECHANIC_DROP",
    "HARASS_DEFENSE_BREACH",
]
HighlightCategory = Literal["benchmark", "engagement", "supply_discipline", "economy", "victory"]
BadgeCode = Literal[
    "CLEAN_SUPPLY",
    "WORKER_ENGINE",
    "ZERO_FLOAT",
    "TRADE_MASTER",
    "DRILL_PASSED",
]
MetricConfidence = Literal["exact", "estimated"]


class EarlyGasFloatMetrics(BaseModel):
    """SC2-M20: Early Gas Float & Mineral-Gas Imbalance metrics (02:00-07:00)."""

    avg_unspent_gas: float = 0.0
    imbalance_sec: int = 0
    peak_unspent_gas: int = 0
    sample_count: int = 0


class PlayerSummaryInfo(BaseModel):
    name: str
    race: str
    result: str
    mmr: int | None = None
    league: str = "Unranked"
    apm: float = 0.0
    spending_quotient: int = 0


class MatchContext(BaseModel):
    map_name: str
    matchup: str
    duration_sec: int
    player: PlayerSummaryInfo
    opponent: PlayerSummaryInfo


class BuildOrderItem(BaseModel):
    sec: int
    supply: int
    item: str


class HarassDamageSummary(BaseModel):
    """SC2-M11 & SC2-B10: Post-game harass economic damage & defense breach flag."""

    workers_killed_by_opp_before_5m: int = 0
    workers_killed_by_opp_6_to_12m: int = 0
    effective_workers_produced_5m: int | None = None
    townhalls_destroyed_by_opp: int = 0
    tech_structures_destroyed_by_opp: int = 0
    harass_defense_breach: bool = False


class ArchetypeDetectionResult(BaseModel):
    player_archetype: str
    archetype_category: ArchetypeCategory
    confidence: float = Field(ge=0.0, le=1.0)
    opponent_archetype: str
    opponent_archetype_category: ArchetypeCategory = "unclassified"
    is_proxy_detected: bool = False
    detection_reasons: list[str] = Field(default_factory=list)
    early_build_order: list[BuildOrderItem] = Field(default_factory=list)


class MetricDelta(BaseModel):
    actual: float
    target: float
    delta: float
    status: Literal["above_target", "on_target", "below_target"]


class BenchmarkComparison(BaseModel):
    target_league: str
    archetype_category: ArchetypeCategory
    metrics: dict[str, MetricDelta]


class RootFault(BaseModel):
    fault_id: str
    fault_type: FaultType
    start_sec: int
    end_sec: int
    duration_sec: int
    severity_score: float = Field(ge=0.0, le=100.0)
    context: str
    details: dict[str, float | int | str] = Field(default_factory=dict)


class MajorEngagement(BaseModel):
    engagement_id: str
    start_sec: int
    end_sec: int
    player_army_before: int
    opponent_army_before: int
    player_lost_value: int
    opponent_lost_value: int
    trade_ratio: float
    key_units_lost: dict[str, int] = Field(default_factory=dict)
    # Stable machine code (e.g. TOP_LEFT, CENTER, ARMY_VALUE_CLIFF); the
    # human-readable label is localized separately so stored data never
    # depends on the viewer's language (PY-L02).
    location_hint: str = "Unknown"
    location_hint_label: str | None = None
    is_multi_prong: bool = False


class SnowballAnalysis(BaseModel):
    earliest_root_faults: list[RootFault] = Field(default_factory=list)
    major_engagements: list[MajorEngagement] = Field(default_factory=list)
    qualified_engagements_count: int = 0
    total_army_value_traded: int = 0
    harass_defense_breach: bool = False
    diagnostic_flags: list[str] = Field(default_factory=list)
    coaching_directive: str | None = None


class PositiveHighlight(BaseModel):
    """Ground-truth positive performance signal extracted deterministically from replay."""

    highlight_id: str
    category: HighlightCategory
    metric_or_timestamp: str
    summary: str


class MatchBadge(BaseModel):
    """Post-game badge (A3): a stable code plus its numeric evidence value.

    Only the code is language-neutral; display labels are resolved by the
    client's i18n so a badge can never be stored in the wrong language.
    """

    code: BadgeCode
    value: float = 0.0

    @property
    def badge_code(self) -> str:
        return self.code


ANALYSIS_SCHEMA_VERSION = "2.0"


class RankEstimate(BaseModel):
    """Single deterministic rank tier estimate (Bronze 3 .. Grandmaster) with bilingual rationale."""

    tier: str
    division: int | None = Field(default=None, ge=1, le=3)
    display_label: str
    score_index: float = Field(ge=0.0, le=100.0)
    reason: str
    reason_vi: str | None = None
    reason_en: str | None = None


class EstimatedPerformanceRank(BaseModel):
    """Deterministic single-match performance rank breakdown (Overall = Avg(Macro, Micro), 0 AI tokens)."""

    tier: str
    division: int | None = Field(default=None, ge=1, le=3)
    display_label: str
    score_index: float = Field(ge=0.0, le=100.0)
    overall_score: int = Field(ge=0, le=100)
    macro_score: int = Field(ge=0, le=100)
    micro_score: int = Field(ge=0, le=100)
    confidence: float = Field(ge=0.0, le=1.0)
    reason: str
    reason_vi: str | None = None
    reason_en: str | None = None
    overall_rank: RankEstimate
    macro_rank: RankEstimate
    micro_rank: RankEstimate
    one_sided_match: bool = False
    one_sided_reason: str | None = None
    one_sided_reason_vi: str | None = None
    one_sided_reason_en: str | None = None
    macro_archetype: MacroArchetype | None = None
    raw_supply_block_sec: float | None = None
    penalized_supply_block_sec: float | None = None


class DeterministicSummary(BaseModel):
    """Exact 3-8 KB deterministic payload fed to Gemini — zero raw replay spam."""

    schema_version: str = ANALYSIS_SCHEMA_VERSION
    replay_hash: str
    match_context: MatchContext
    layer1_archetype: ArchetypeDetectionResult
    layer2_benchmark_comparison: BenchmarkComparison
    layer3_snowball_analysis: SnowballAnalysis
    estimated_performance_rank: EstimatedPerformanceRank
    positive_highlights: list[PositiveHighlight] = Field(default_factory=list)
    badges: list[MatchBadge] = Field(default_factory=list)
    early_gas_float: EarlyGasFloatMetrics | None = None
    metric_confidence: dict[str, MetricConfidence] = Field(default_factory=dict)
    harass_damage: HarassDamageSummary | None = None
    upgrade_timings: dict[str, int] = Field(default_factory=dict)
    expansion_timings: dict[str, int] = Field(default_factory=dict)
