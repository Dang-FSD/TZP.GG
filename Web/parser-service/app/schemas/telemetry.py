"""Normalized replay telemetry structures produced by parser_adapter."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

RaceType = Literal["Terran", "Zerg", "Protoss", "Random"]
ResultType = Literal["Win", "Loss", "Tie", "Unknown"]


class BuildEvent(BaseModel):
    """A single building, unit, or upgrade started/completed in the early/mid game."""

    sec: int = Field(ge=0)
    completed_sec: int | None = None
    supply: int = Field(ge=0, default=0)
    name: str
    category: Literal["building", "unit", "upgrade", "worker"] = "building"
    is_completed: bool = False
    x: float | None = None
    y: float | None = None


class UpgradeEvent(BaseModel):
    """A completed gameplay upgrade recorded from tracker events (Faster speed sec)."""

    sec: int = Field(ge=0)
    name: str


class SupplyBlockInterval(BaseModel):
    """Exact interval when a player was supply-blocked (supply_used >= supply_cap < 200)."""

    start_sec: int = Field(ge=0)
    end_sec: int = Field(ge=0)

    @property
    def duration_sec(self) -> int:
        return max(0, self.end_sec - self.start_sec)


class TelemetryPoint(BaseModel):
    """Game state sampled at regular intervals (every 10 real-time seconds)."""

    sec: int = Field(ge=0)
    workers: int = Field(ge=0, default=0)
    army_value_minerals: int = Field(ge=0, default=0)
    army_value_gas: int = Field(ge=0, default=0)
    unspent_minerals: int = Field(ge=0, default=0)
    unspent_gas: int = Field(ge=0, default=0)
    collection_rate_minerals: float = Field(ge=0.0, default=0.0)
    collection_rate_gas: float = Field(ge=0.0, default=0.0)
    supply_used: int = Field(ge=0, default=0)
    supply_cap: int = Field(ge=0, default=0)
    apm: float = Field(ge=0.0, default=0.0)
    active_bases: int = Field(ge=0, default=1)

    @property
    def army_value_total(self) -> int:
        return self.army_value_minerals + self.army_value_gas

    @property
    def unspent_total(self) -> int:
        return self.unspent_minerals + self.unspent_gas

    @property
    def collection_rate_total(self) -> float:
        return self.collection_rate_minerals + self.collection_rate_gas


class UnitDeathRecord(BaseModel):
    """Individual unit death for engagement grouping & Phase 4 2D minimap heatmaps."""

    sec: int = Field(ge=0)
    owner_slot: Literal[1, 2]
    unit_name: str
    mineral_cost: int = Field(ge=0, default=0)
    gas_cost: int = Field(ge=0, default=0)
    x: float | None = None
    y: float | None = None
    cluster_x: float | None = None
    cluster_y: float | None = None
    include_on_minimap: bool = True

    @property
    def total_cost(self) -> int:
        return self.mineral_cost + self.gas_cost


class PlayerTelemetry(BaseModel):
    """Complete deterministic telemetry for one player in a 1v1 match."""

    slot_id: Literal[1, 2]
    name: str
    clan_tag: str | None = None
    race: RaceType
    result: ResultType = "Unknown"
    mmr: int | None = None
    league: str | None = None
    apm: float = 0.0
    epm: float = 0.0
    spending_quotient: int = 0
    macro_mechanic_efficiency_pct: float | None = None
    timeline: list[TelemetryPoint] = Field(default_factory=list)
    build_order: list[BuildEvent] = Field(default_factory=list)
    upgrades: list[UpgradeEvent] = Field(default_factory=list)
    expansion_timings: dict[str, int] = Field(default_factory=dict)
    main_base_xy: tuple[float, float] | None = None
    supply_blocks: list[SupplyBlockInterval] = Field(default_factory=list)
    raw_supply_blocks: list[SupplyBlockInterval] = Field(default_factory=list)
    raw_supply_block_sec: float | None = None
    penalized_supply_block_sec: float | None = None
    phase_weighted_supply_block_sec: float | None = None
    worker_production_timestamps: list[int] = Field(default_factory=list)
    workers_killed_by_opp_before_4m30: int = 0
    workers_killed_by_opp_before_5m: int = 0
    workers_killed_by_opp_6_to_12m: int = 0
    townhalls_destroyed_by_opp: int = 0
    tech_structures_destroyed_by_opp: int = 0


class ParsedReplayData(BaseModel):
    """Full structured output of the parser adapter before 3-layer summarization."""

    replay_hash: str
    parser_engine: Literal["zephyrus", "sc2reader", "s2protocol", "synthetic"] = "zephyrus"
    map_name: str
    game_version: str = "unknown"
    played_at: datetime | None = None
    duration_sec: int = Field(ge=0)
    matchup: str
    region: str = "US"
    players: dict[Literal[1, 2], PlayerTelemetry]
    unit_deaths: list[UnitDeathRecord] = Field(default_factory=list)
