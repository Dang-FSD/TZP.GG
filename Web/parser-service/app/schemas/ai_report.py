"""Strict Gemini Structured Output JSON Schema for consistent Frontend rendering."""

from typing import Literal

from pydantic import BaseModel, Field

GradeType = Literal["S", "A", "B", "C", "D", "F"]
ExecutionFitType = Literal["On-Track", "Delayed", "Off-Script"]
NoteCategoryType = Literal["macro", "supply", "micro", "positioning", "scouting", "decision"]
SeverityType = Literal["critical", "warning", "positive"]
DrillMetricKey = Literal[
    "workers_at_5m",
    "workers_at_7m",
    "supply_block_before_6m_sec",
    "total_supply_block_sec",
    "spending_quotient",
    "avg_unspent_minerals_early",
    "macro_mechanic_efficiency_pct",
]


class KeyStrength(BaseModel):
    """Encouraging, fact-grounded strength highlighted before areas to improve."""

    title: str = Field(description="Short encouraging strength title (4-8 words).")
    metric_or_timestamp: str = Field(
        description="Concrete metric or mm:ss timestamp proving this strength (e.g. 'SQ 74/75' or '04:43 (1.5x trade)')."
    )
    encouragement_note: str = Field(
        description="Constructive, motivating 1-2 sentence praise explaining why this helped."
    )


class ArchetypeEvaluation(BaseModel):
    detected_style: str = Field(description="Detected player opening/archetype name.")
    execution_fit: ExecutionFitType = Field(
        description="Whether execution matched the detected archetype's gameplan."
    )
    summary: str = Field(
        description="Concise 1-2 sentence assessment grounded in the archetype rules."
    )


class PillarScores(BaseModel):
    macro_economy: int = Field(ge=0, le=100)
    supply_management: int = Field(ge=0, le=100)
    spending_efficiency: int = Field(ge=0, le=100)
    engagements: int = Field(ge=0, le=100)


class RootCauseLink(BaseModel):
    linked_fault_id: str = Field(
        description="Must reference an exact fault_id from layer3_snowball_analysis (e.g. F1, F2, F3)."
    )
    timestamp_sec: int = Field(
        ge=0,
        description="Exact start timestamp in seconds matching the referenced fault.",
    )
    cause: str = Field(description="Exact early mistake observed in the deterministic data.")
    snowball_effect: str = Field(
        description="How this early mistake cascaded into mid/late game resource or army deficit."
    )
    fix_action: str = Field(description="Concrete, actionable habit fix for this specific mistake.")


class KeyTimestampNote(BaseModel):
    timestamp_sec: int = Field(ge=0)
    label: str = Field(description="Short timeline badge title (4-8 words).")
    category: NoteCategoryType
    severity: SeverityType
    note: str = Field(description="Specific coaching annotation for this exact timestamp.")


class PrimaryDrill(BaseModel):
    title: str = Field(description="Clear, memorable single-focus drill title.")
    metric_key: DrillMetricKey
    target_value: float = Field(description="Concrete numeric target to pass this drill.")
    how_to_practice: str = Field(description="Step-by-step practice instruction.")
    next_games_goal: str = Field(
        description="Pass condition across the player's next 3 ladder games."
    )


class PositioningCritique(BaseModel):
    """Multimodal 2D tactical minimap critique for one major engagement."""

    engagement_id: str = Field(
        description="Exact engagement_id matching the provided 2D minimap image (e.g. 'E1', 'E2')."
    )
    timestamp_sec: int = Field(ge=0, description="Start timestamp of the engagement in seconds.")
    verdict: str = Field(
        description="Concise 1-sentence tactical judgment of the engagement geometry (concave, choke, flank, clumping)."
    )
    formation_note: str = Field(
        description="What the 2D blue vs red death dot cluster shows about army spread, positioning, or over-extension."
    )
    improvement_tip: str = Field(
        description="Actionable positioning or pre-split micro tip for similar fights."
    )


class AICoachReport(BaseModel):
    """Canonical structured report produced by Gemini and validated by Post-Validator."""

    overall_grade: GradeType
    overall_score: int = Field(ge=0, le=100)
    headline_verdict: str = Field(
        description="One encouraging, insightful sentence summarizing the match outcome (for Wins, celebrate what won first)."
    )
    strengths: list[KeyStrength] = Field(
        min_length=1,
        max_length=3,
        description="1 to 3 concrete things the player executed well, grounded in positive_highlights.",
    )
    archetype_evaluation: ArchetypeEvaluation
    pillar_scores: PillarScores
    root_cause_chain: list[RootCauseLink] = Field(min_length=1, max_length=3)
    key_timestamps: list[KeyTimestampNote] = Field(min_length=2, max_length=6)
    primary_drill: PrimaryDrill
    secondary_tips: list[str] = Field(default_factory=list, max_length=2)
    positioning_critique: list[PositioningCritique] = Field(
        default_factory=list,
        max_length=3,
        description="Multimodal positioning critique for each provided 2D engagement minimap (E1, E2). Empty if no images provided.",
    )
