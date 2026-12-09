"""Compact 3-8 KB deterministic summary JSON sent to Gemini AI Coach."""

from typing import Literal

from pydantic import BaseModel, Field

ArchetypeCategory = Literal["macro", "timing_attack", "all_in", "cheese", "unclassified"]
FaultType = Literal[
    "EARLY_SUPPLY_BLOCK",
    "WORKER_IDLE_GAP",
    "RESOURCE_FLOAT_SPIKE",
    "LATE_EXPANSION",
    "MACRO_MECHANIC_DROP",
]
HighlightCategory = Literal["benchmark", "engagement", "supply_discipline", "economy", "victory"]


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


class ArchetypeDetectionResult(BaseModel):
    player_archetype: str
    archetype_category: ArchetypeCategory
    confidence: float = Field(ge=0.0, le=1.0)
    opponent_archetype: str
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
    location_hint: str = "Unknown"


class SnowballAnalysis(BaseModel):
    earliest_root_faults: list[RootFault] = Field(default_factory=list)
    major_engagements: list[MajorEngagement] = Field(default_factory=list)


class PositiveHighlight(BaseModel):
    """Ground-truth positive performance signal extracted deterministically from replay."""

    highlight_id: str
    category: HighlightCategory
    metric_or_timestamp: str
    summary: str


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
