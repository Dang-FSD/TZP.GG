"""3-Tier Resilient SC2 Replay Parser Adapter (`zephyrus` -> `sc2reader` -> `s2protocol`).

Guarantees:
1. Strict Faster-speed time conversion (`real_seconds = round(game_loops / 22.4)`)
   across ALL 3 engines (never `frame / 16` Normal speed).
2. Accurate APM extraction (sc2reader APMTracker + game_events fallback + timeline APM).
3. Interpolated real supply numbers on `build_order` items (never stuck at 0).
4. Automatic patch 5.0.17+ survival via `protocol_patcher.py` fallback and direct
   `s2protocol` MPQ tracker decoding.
5. Full 3-tier parity for `unit_deaths` (opponent-killed only, summon/morph filtered,
   `Interceptor` value-only without minimap dot), `SUpgradeEvent`, `SUnitDoneEvent`
   expansion timings (`natural`/`third`/`fourth`), `active_bases`, building `(x, y)`,
   and harass damage counters (`SC2-M00`, `M09`, `M10`, `M11`, `B05`).
"""

from __future__ import annotations

import logging
import math
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from app.core.extractor import (
    compute_file_sha256,
    compute_phase_weighted_supply_block_sec,
    compute_player_spending_quotient,
    extract_supply_blocks_from_timeline,
    filter_penalized_supply_blocks,
    infer_matchup,
    loops_to_sec,
    reconstruct_supply_blocks_1s,
    total_supply_block_sec,
)
from app.core.protocol_patcher import install_protocol_patches
from app.schemas.telemetry import (
    BuildEvent,
    ParsedReplayData,
    PlayerTelemetry,
    RaceType,
    ResultType,
    SupplyBlockInterval,
    TelemetryPoint,
    UnitDeathRecord,
    UpgradeEvent,
)

logger = logging.getLogger(__name__)

# Zephyrus samples timeline states every 112 gameloops (112 / 22.4 = 5.0 Faster seconds)
ZEPHYRUS_TIMELINE_STEP_LOOPS = 112
WINDOWS_TICK_EPOCH_DIFF = 116444736000000000
ZERG_MACRO_HATCH_PROXIMITY = 16.0

_SC2READER_APM_REGISTERED = False

WORKER_UNIT_NAMES = {"SCV", "Probe", "Drone"}
INIT_TOWN_HALL_NAMES = {"CommandCenter", "Nexus", "Hatchery"}
BASE_BUILDING_NAMES = {
    "CommandCenter",
    "CommandCenterFlying",
    "OrbitalCommand",
    "OrbitalCommandFlying",
    "PlanetaryFortress",
    "Nexus",
    "Hatchery",
    "Lair",
    "Hive",
}
TOWN_HALL_UNIT_NAMES = set(BASE_BUILDING_NAMES)
KEY_TECH_STRUCTURE_NAMES = {
    # Terran
    "Barracks",
    "BarracksFlying",
    "Factory",
    "FactoryFlying",
    "Starport",
    "StarportFlying",
    "EngineeringBay",
    "Armory",
    "GhostAcademy",
    "FusionCore",
    "BarracksTechLab",
    "FactoryTechLab",
    "StarportTechLab",
    # Zerg
    "SpawningPool",
    "RoachWarren",
    "BanelingNest",
    "EvolutionChamber",
    "HydraliskDen",
    "LurkerDenMP",
    "LurkerDen",
    "Spire",
    "GreaterSpire",
    "InfestationPit",
    "UltraliskCavern",
    "NydusNetwork",
    # Protoss
    "Gateway",
    "WarpGate",
    "CyberneticsCore",
    "Forge",
    "TwilightCouncil",
    "RoboticsFacility",
    "RoboticsBay",
    "Stargate",
    "FleetBeacon",
    "TemplarArchives",
    "DarkShrine",
}
SUPPLY_PROVIDER_NAMES = {"SupplyDepot", "SupplyDepotLowered", "Pylon", "Overlord"}

NON_COMBAT_OR_FREE_SUMMON_UNITS = {
    "LocustMP",
    "LocustMPFlying",
    "Broodling",
    "BroodlingEscort",
    "AutoTurret",
    "PointDefenseDrone",
    "Changeling",
    "ChangelingZealot",
    "ChangelingMarine",
    "ChangelingMarineShield",
    "ChangelingZergling",
    "ChangelingZerglingWings",
    "Larva",
    "Egg",
    "BanelingCocoon",
    "RavagerCocoon",
    "LurkerMPEgg",
    "BroodLordCocoon",
    "OverlordCocoon",
    "TransportOverlordCocoon",
    "AdeptPhaseShift",
    "KD8Charge",
    "DisruptorPhased",
    "StasisWard",
    "MULE",
    "CreepTumor",
    "CreepTumorBurrowed",
    "CreepTumorQueen",
    "ForceField",
    "ParasiticBombDummy",
}

NON_BUILDING_TRACKER_UNITS = (
    WORKER_UNIT_NAMES
    | NON_COMBAT_OR_FREE_SUMMON_UNITS
    | {
        "Marine",
        "Marauder",
        "Reaper",
        "Hellion",
        "Hellbat",
        "HellionTank",
        "WidowMine",
        "WidowMineBurrowed",
        "Cyclone",
        "SiegeTank",
        "SiegeTankSieged",
        "Thor",
        "ThorAP",
        "VikingFighter",
        "VikingAssault",
        "Medivac",
        "Liberator",
        "LiberatorAG",
        "Banshee",
        "Raven",
        "Ghost",
        "Battlecruiser",
        "Zergling",
        "ZerglingBurrowed",
        "Baneling",
        "BanelingBurrowed",
        "Queen",
        "QueenBurrowed",
        "Roach",
        "RoachBurrowed",
        "Ravager",
        "RavagerBurrowed",
        "Hydralisk",
        "HydraliskBurrowed",
        "Lurker",
        "LurkerMP",
        "LurkerMPBurrowed",
        "Mutalisk",
        "Corruptor",
        "SwarmHostMP",
        "SwarmHostBurrowedMP",
        "Infestor",
        "InfestorBurrowed",
        "Viper",
        "Ultralisk",
        "UltraliskBurrowed",
        "BroodLord",
        "Overlord",
        "Overseer",
        "OverseerSiegeMode",
        "OverlordTransport",
        "Zealot",
        "Adept",
        "Stalker",
        "Sentry",
        "Immortal",
        "Colossus",
        "Disruptor",
        "HighTemplar",
        "DarkTemplar",
        "Archon",
        "Observer",
        "ObserverSiegeMode",
        "WarpPrism",
        "WarpPrismPhasing",
        "Phoenix",
        "Oracle",
        "VoidRay",
        "Tempest",
        "Carrier",
        "Interceptor",
        "Mothership",
        "MothershipCore",
    }
)

APM_EVENT_TYPES = {
    "SelectionEvent",
    "BasicCommandEvent",
    "TargetPointCommandEvent",
    "TargetUnitCommandEvent",
    "UpdateTargetPointCommandEvent",
    "UpdateTargetUnitCommandEvent",
    "ControlGroupEvent",
    "SetControlGroupEvent",
    "AddToControlGroupEvent",
    "GetControlGroupEvent",
    "SetToHotkeyEvent",
    "AddToHotkeyEvent",
    "GetFromHotkeyEvent",
}

APPROX_UNIT_COSTS: dict[str, tuple[int, int]] = {
    # Workers
    "SCV": (50, 0),
    "Probe": (50, 0),
    "Drone": (50, 0),
    # Terran combat units
    "Marine": (50, 0),
    "Marauder": (100, 25),
    "Reaper": (50, 50),
    "Hellion": (100, 0),
    "Hellbat": (100, 0),
    "HellionTank": (100, 0),
    "WidowMine": (75, 25),
    "WidowMineBurrowed": (75, 25),
    "Cyclone": (125, 50),
    "SiegeTank": (150, 125),
    "SiegeTankSieged": (150, 125),
    "Thor": (300, 200),
    "ThorAP": (300, 200),
    "VikingFighter": (150, 75),
    "VikingAssault": (150, 75),
    "Medivac": (100, 100),
    "Liberator": (150, 125),
    "LiberatorAG": (150, 125),
    "Banshee": (150, 100),
    "Raven": (100, 150),
    "Ghost": (150, 125),
    "Battlecruiser": (400, 300),
    # Zerg combat & support units
    "Zergling": (25, 0),
    "ZerglingBurrowed": (25, 0),
    "Baneling": (50, 25),
    "BanelingBurrowed": (50, 25),
    "Queen": (150, 0),
    "QueenBurrowed": (150, 0),
    "Roach": (75, 25),
    "RoachBurrowed": (75, 25),
    "Ravager": (100, 100),
    "RavagerBurrowed": (100, 100),
    "Hydralisk": (100, 50),
    "HydraliskBurrowed": (100, 50),
    "Lurker": (150, 150),
    "LurkerMP": (150, 150),
    "LurkerMPBurrowed": (150, 150),
    "Mutalisk": (100, 100),
    "Corruptor": (150, 100),
    "SwarmHostMP": (100, 75),
    "SwarmHostBurrowedMP": (100, 75),
    "Infestor": (100, 150),
    "InfestorBurrowed": (100, 150),
    "Viper": (100, 200),
    "Ultralisk": (275, 200),
    "UltraliskBurrowed": (275, 200),
    "BroodLord": (300, 250),
    "Overlord": (100, 0),
    "Overseer": (150, 50),
    "OverseerSiegeMode": (150, 50),
    "OverlordTransport": (125, 25),
    # Protoss combat & support units
    "Zealot": (100, 0),
    "Adept": (100, 25),
    "Stalker": (125, 50),
    "Sentry": (50, 100),
    "Immortal": (275, 100),
    "Colossus": (300, 200),
    "Disruptor": (150, 150),
    "HighTemplar": (50, 150),
    "DarkTemplar": (125, 125),
    "Archon": (175, 225),
    "Observer": (25, 75),
    "ObserverSiegeMode": (25, 75),
    "WarpPrism": (250, 0),
    "WarpPrismPhasing": (250, 0),
    "Phoenix": (150, 100),
    "Oracle": (150, 150),
    "VoidRay": (250, 150),
    "Tempest": (250, 175),
    "Carrier": (350, 250),
    "Interceptor": (15, 0),
    "Mothership": (300, 300),
    # Canonical & concrete core structures (SC2-B05: TownHall=400, KeyTechStructure=250)
    "TownHall": (400, 0),
    "KeyTechStructure": (250, 0),
    **{name: (400, 0) for name in TOWN_HALL_UNIT_NAMES},
    **{name: (250, 0) for name in KEY_TECH_STRUCTURE_NAMES},
}

COSMETIC_UPGRADE_PREFIXES = ("Spray", "Reward", "GameHeart", "Commander")

# Canonical LotV supply provided upon structure/Overlord completion (excludes morphs)
STRUCTURE_SUPPLY_PROVIDED: dict[str, int] = {
    "CommandCenter": 15,
    "Nexus": 15,
    "Hatchery": 6,
    "SupplyDepot": 8,
    "SupplyDepotLowered": 8,
    "Pylon": 8,
}
UNIT_SUPPLY_PROVIDED: dict[str, int] = {
    "Overlord": 8,
}

# Canonical LotV supply consumed per unit (used for 1-second inter-checkpoint deltas)
UNIT_SUPPLY_COST: dict[str, float] = {
    "SCV": 1.0,
    "Probe": 1.0,
    "Drone": 1.0,
    "Marine": 1.0,
    "Marauder": 2.0,
    "Reaper": 1.0,
    "Ghost": 2.0,
    "Hellion": 2.0,
    "Hellbat": 2.0,
    "HellionTank": 2.0,
    "WidowMine": 2.0,
    "WidowMineBurrowed": 2.0,
    "Cyclone": 2.0,
    "SiegeTank": 3.0,
    "SiegeTankSieged": 3.0,
    "Thor": 6.0,
    "ThorAP": 6.0,
    "VikingFighter": 2.0,
    "VikingAssault": 2.0,
    "Medivac": 2.0,
    "Liberator": 3.0,
    "LiberatorAG": 3.0,
    "Banshee": 3.0,
    "Raven": 2.0,
    "Battlecruiser": 6.0,
    "Zergling": 0.5,
    "ZerglingBurrowed": 0.5,
    "Baneling": 0.5,
    "BanelingBurrowed": 0.5,
    "Queen": 2.0,
    "QueenBurrowed": 2.0,
    "Roach": 2.0,
    "RoachBurrowed": 2.0,
    "Ravager": 3.0,
    "RavagerBurrowed": 3.0,
    "Hydralisk": 2.0,
    "HydraliskBurrowed": 2.0,
    "Lurker": 3.0,
    "LurkerMP": 3.0,
    "LurkerMPBurrowed": 3.0,
    "Mutalisk": 2.0,
    "Corruptor": 2.0,
    "SwarmHostMP": 3.0,
    "SwarmHostBurrowedMP": 3.0,
    "Infestor": 2.0,
    "InfestorBurrowed": 2.0,
    "Viper": 3.0,
    "Ultralisk": 6.0,
    "UltraliskBurrowed": 6.0,
    "BroodLord": 4.0,
    "Zealot": 2.0,
    "Adept": 2.0,
    "Stalker": 2.0,
    "Sentry": 2.0,
    "HighTemplar": 2.0,
    "DarkTemplar": 2.0,
    "Archon": 4.0,
    "Observer": 1.0,
    "ObserverSiegeMode": 1.0,
    "WarpPrism": 2.0,
    "WarpPrismPhasing": 2.0,
    "Immortal": 4.0,
    "Colossus": 6.0,
    "Disruptor": 4.0,
    "Phoenix": 2.0,
    "Oracle": 3.0,
    "VoidRay": 4.0,
    "Tempest": 5.0,
    "Carrier": 6.0,
    "Mothership": 8.0,
}

# Faster-speed training durations (seconds) used to estimate queue timestamp `t_birth - train_sec`
UNIT_TRAIN_TIME_SEC: dict[str, int] = {
    "SCV": 12,
    "Probe": 12,
    "Drone": 12,
    "Marine": 18,
    "Marauder": 21,
    "Reaper": 32,
    "Ghost": 29,
    "Hellion": 21,
    "Hellbat": 21,
    "WidowMine": 21,
    "Cyclone": 32,
    "SiegeTank": 32,
    "Thor": 43,
    "VikingFighter": 30,
    "Medivac": 30,
    "Liberator": 43,
    "Banshee": 43,
    "Raven": 34,
    "Battlecruiser": 64,
    "Zergling": 17,
    "Queen": 36,
    "Roach": 19,
    "Hydralisk": 24,
    "Mutalisk": 24,
    "Corruptor": 29,
    "SwarmHostMP": 29,
    "Infestor": 36,
    "Viper": 29,
    "Ultralisk": 39,
    "Zealot": 27,
    "Adept": 30,
    "Stalker": 30,
    "Sentry": 23,
    "HighTemplar": 39,
    "DarkTemplar": 39,
    "Observer": 21,
    "WarpPrism": 36,
    "Immortal": 39,
    "Colossus": 54,
    "Disruptor": 36,
    "Phoenix": 25,
    "Oracle": 37,
    "VoidRay": 43,
    "Tempest": 43,
    "Carrier": 64,
}


class ReplayParseError(Exception):
    """Domain error raised when a `.SC2Replay` cannot be decoded or is invalid."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class _BaseInstance:
    tag: Any
    slot: Literal[1, 2]
    unit_name: str
    init_sec: int
    completed_sec: int | None = None
    destroyed_sec: int | None = None
    x: float | None = None
    y: float | None = None
    is_macro_hatch: bool = False


@dataclass
class _TrackedEntity:
    slot: Literal[1, 2]
    unit_name: str
    x: float | None = None
    y: float | None = None
    is_hallucination: bool = False
    build_event_idx: int | None = None
    base_instance: _BaseInstance | None = None
    supply_provided_active: int = 0
    supply_cost_counted: float = 0.0


@dataclass
class _HarassCounters:
    workers_before_4m30: int = 0
    workers_before_5m: int = 0
    workers_6_to_12m: int = 0
    townhalls_destroyed: int = 0
    tech_structures_destroyed: int = 0


@dataclass
class TrackerEnrichment:
    """Normalized tracker-event telemetry shared across Tier 1 and Tier 3."""

    timelines: dict[Literal[1, 2], list[TelemetryPoint]] = field(
        default_factory=lambda: {1: [], 2: []}
    )
    builds: dict[Literal[1, 2], list[BuildEvent]] = field(
        default_factory=lambda: {1: [], 2: []}
    )
    worker_ts: dict[Literal[1, 2], list[int]] = field(
        default_factory=lambda: {1: [], 2: []}
    )
    upgrades: dict[Literal[1, 2], list[UpgradeEvent]] = field(
        default_factory=lambda: {1: [], 2: []}
    )
    expansion_timings: dict[Literal[1, 2], dict[str, int]] = field(
        default_factory=lambda: {1: {}, 2: {}}
    )
    main_base_xy: dict[Literal[1, 2], tuple[float, float] | None] = field(
        default_factory=lambda: {1: None, 2: None}
    )
    bases: dict[Literal[1, 2], list[_BaseInstance]] = field(
        default_factory=lambda: {1: [], 2: []}
    )
    harass: dict[Literal[1, 2], _HarassCounters] = field(
        default_factory=lambda: {1: _HarassCounters(), 2: _HarassCounters()}
    )
    stats_checkpoints: dict[Literal[1, 2], list[tuple[int, float, float]]] = field(
        default_factory=lambda: {1: [], 2: []}
    )
    cap_deltas: dict[Literal[1, 2], dict[int, float]] = field(
        default_factory=lambda: {1: defaultdict(float), 2: defaultdict(float)}
    )
    used_deltas: dict[Literal[1, 2], dict[int, float]] = field(
        default_factory=lambda: {1: defaultdict(float), 2: defaultdict(float)}
    )
    unit_deaths: list[UnitDeathRecord] = field(default_factory=list)


def is_non_combat_or_free_summon(unit_name: str, is_hallucination: bool = False) -> bool:
    """Return True if `unit_name` is a free summon, morph cocoon/egg, or hallucination (SC2-M00)."""
    if is_hallucination:
        return True
    if not unit_name or unit_name in NON_COMBAT_OR_FREE_SUMMON_UNITS:
        return True
    return (
        unit_name.startswith(("Changeling", "CreepTumor", "LocustMP", "Broodling"))
        or unit_name.endswith("Cocoon")
        or "Hallucination" in unit_name
    )


def _is_cosmetic_upgrade(upgrade_name: str, sec: int) -> bool:
    if not upgrade_name or sec <= 0:
        return True
    return upgrade_name.startswith(COSMETIC_UPGRADE_PREFIXES)


def _make_unit_death_record(
    *,
    sec: int,
    owner_slot: Literal[1, 2],
    unit_name: str,
    raw_x: float | None,
    raw_y: float | None,
) -> UnitDeathRecord | None:
    """Build a filtered `UnitDeathRecord`, keeping `Interceptor` off the 2D minimap."""
    m_cost, g_cost = APPROX_UNIT_COSTS.get(unit_name, (0, 0))
    if m_cost + g_cost <= 0:
        return None
    if unit_name == "Interceptor":
        return UnitDeathRecord(
            sec=sec,
            owner_slot=owner_slot,
            unit_name=unit_name,
            mineral_cost=m_cost,
            gas_cost=g_cost,
            x=None,
            y=None,
            cluster_x=raw_x,
            cluster_y=raw_y,
            include_on_minimap=False,
        )
    return UnitDeathRecord(
        sec=sec,
        owner_slot=owner_slot,
        unit_name=unit_name,
        mineral_cost=m_cost,
        gas_cost=g_cost,
        x=raw_x,
        y=raw_y,
        cluster_x=raw_x,
        cluster_y=raw_y,
        include_on_minimap=True,
    )


def _update_harass_counters(
    counters: _HarassCounters,
    unit_name: str,
    sec: int,
) -> None:
    if unit_name in WORKER_UNIT_NAMES:
        if sec <= 270:
            counters.workers_before_4m30 += 1
        if sec <= 300:
            counters.workers_before_5m += 1
        if 360 <= sec <= 720:
            counters.workers_6_to_12m += 1
    elif unit_name in TOWN_HALL_UNIT_NAMES:
        counters.townhalls_destroyed += 1
    elif unit_name in KEY_TECH_STRUCTURE_NAMES:
        counters.tech_structures_destroyed += 1


def _is_zerg_macro_hatch(
    unit_name: str,
    x: float | None,
    y: float | None,
    existing_bases: list[_BaseInstance],
    sec: int,
) -> bool:
    if unit_name not in {"Hatchery", "Lair", "Hive"} or x is None or y is None:
        return False
    for base in existing_bases:
        if base.is_macro_hatch or base.completed_sec is None or base.completed_sec > sec:
            continue
        if base.destroyed_sec is not None and base.destroyed_sec <= sec:
            continue
        if (
            base.x is not None
            and base.y is not None
            and math.hypot(x - base.x, y - base.y) <= ZERG_MACRO_HATCH_PROXIMITY
        ):
            return True
    return False


def _compute_expansion_timings(bases: list[_BaseInstance]) -> dict[str, int]:
    """Derive completion timestamps (`natural`, `third`, `fourth`) from completed expansions."""
    completed_expansions = sorted(
        (
            b.completed_sec
            for b in bases
            if not b.is_macro_hatch and b.completed_sec is not None and b.completed_sec > 5
        ),
    )
    labels = ("natural", "third", "fourth")
    out: dict[str, int] = {}
    for idx, label in enumerate(labels):
        if idx < len(completed_expansions):
            out[label] = completed_expansions[idx]
    return out


def _active_bases_at_sec(bases: list[_BaseInstance], sec: int) -> int:
    if not bases:
        return 1
    live = sum(
        1
        for b in bases
        if not b.is_macro_hatch
        and b.completed_sec is not None
        and b.completed_sec <= sec
        and (b.destroyed_sec is None or b.destroyed_sec > sec)
    )
    return max(1, live)


def _apply_active_bases_to_timeline(
    timeline: list[TelemetryPoint],
    bases: list[_BaseInstance],
) -> None:
    if not bases:
        return
    for pt in timeline:
        pt.active_bases = _active_bases_at_sec(bases, pt.sec)


def _decode_text(raw: Any) -> str:
    if isinstance(raw, bytes):
        return raw.decode("utf-8", errors="replace")
    return str(raw or "")


def _normalize_race(raw_race: Any) -> RaceType:
    cleaned = _decode_text(raw_race).strip().capitalize()
    aliases = {
        "Terr": "Terran",
        "Terran": "Terran",
        "Terraner": "Terran",
        "Zerg": "Zerg",
        "Prot": "Protoss",
        "Protoss": "Protoss",
        "Random": "Random",
    }
    return aliases.get(cleaned, "Random")  # type: ignore[return-value]


def _normalize_result(raw_result: Any) -> ResultType:
    text = _decode_text(raw_result).strip().lower()
    if text in ("win", "victory", "1"):
        return "Win"
    if text in ("loss", "defeat", "2"):
        return "Loss"
    if text in ("tie", "draw", "3"):
        return "Tie"
    return "Unknown"


def _event_frame_to_faster_sec(event: Any) -> int:
    """Convert a sc2reader event strictly using Faster speed (`frame / 22.4`).

    NEVER relies on `event.second`, because sc2reader computes `event.second`
    using Normal speed (`frame // 16`), which drifts ~40% from SC2 Ladder time.
    """
    frame = getattr(event, "frame", None)
    if frame is not None:
        return loops_to_sec(int(frame))
    return max(0, round(float(getattr(event, "second", 0)) * (16.0 / 22.4)))


def _extract_sc2reader_xy(event: Any) -> tuple[float | None, float | None]:
    raw_x = getattr(event, "x", None)
    raw_y = getattr(event, "y", None)
    if raw_x is not None and raw_y is not None:
        return float(raw_x), float(raw_y)
    loc = getattr(event, "location", None)
    if isinstance(loc, (tuple, list)) and len(loc) >= 2 and loc[0] is not None and loc[1] is not None:
        return float(loc[0]), float(loc[1])
    return None, None


def interpolate_supply_at_sec(timeline: list[TelemetryPoint], target_sec: int) -> int:
    """Estimate real `supply_used` at `target_sec` by linearly interpolating `timeline`."""
    if not timeline:
        return 12 if target_sec >= 0 else 0

    prev_pt: TelemetryPoint | None = None
    next_pt: TelemetryPoint | None = None
    for pt in timeline:
        if pt.sec <= target_sec:
            prev_pt = pt
        if pt.sec >= target_sec:
            next_pt = pt
            break

    if prev_pt is not None and next_pt is not None:
        if prev_pt.sec == next_pt.sec:
            return max(12, prev_pt.supply_used) if target_sec > 0 else prev_pt.supply_used
        ratio = (target_sec - prev_pt.sec) / (next_pt.sec - prev_pt.sec)
        est = round(prev_pt.supply_used + ratio * (next_pt.supply_used - prev_pt.supply_used))
        return max(12, est) if target_sec > 0 else est

    anchor = prev_pt or next_pt
    assert anchor is not None
    if target_sec > 0 and anchor.supply_used < 12:
        return 12
    return anchor.supply_used


def fill_missing_build_supplies(
    build_order: list[BuildEvent],
    timeline: list[TelemetryPoint],
) -> list[BuildEvent]:
    """Populate `supply` for any BuildEvent where the underlying engine returned 0."""
    filled: list[BuildEvent] = []
    for ev in build_order:
        if ev.supply <= 0:
            filled.append(ev.model_copy(update={"supply": interpolate_supply_at_sec(timeline, ev.sec)}))
        else:
            filled.append(ev)
    return filled


def resolve_perspective_slot(
    parsed: ParsedReplayData,
    player_name: str | None = None,
    slot: Literal[1, 2] | None = None,
) -> Literal[1, 2]:
    """Resolve target POV slot (1 or 2) from an optional player name or explicit slot."""
    if player_name:
        needle = player_name.strip().lower()
        for s_id, p in parsed.players.items():
            if p.name.strip().lower() == needle:
                return s_id
        for s_id, p in parsed.players.items():
            if needle in p.name.strip().lower():
                return s_id
        available = ", ".join(f"[{s}] {p.name} ({p.race})" for s, p in parsed.players.items())
        raise ReplayParseError(
            "PLAYER_NOT_FOUND",
            f"Player '{player_name}' not found in replay. Available players: {available}",
        )
    return slot if slot in (1, 2) else 1


def _ensure_sc2reader_apm_plugin() -> None:
    global _SC2READER_APM_REGISTERED
    if _SC2READER_APM_REGISTERED:
        return
    try:
        import sc2reader
        from sc2reader.engine.plugins import APMTracker

        sc2reader.engine.register_plugin(APMTracker())
        _SC2READER_APM_REGISTERED = True
    except Exception as exc:  # noqa: BLE001 - optional plugin registration fallback
        logger.debug("Could not register sc2reader APMTracker plugin: %s", exc)


def _compute_apm_from_game_events(
    game_events: list[Any],
    pid_to_slot: dict[int, Literal[1, 2]],
    duration_sec: int,
) -> tuple[dict[Literal[1, 2], float], dict[Literal[1, 2], dict[int, int]]]:
    """Count valid player actions from sc2reader game_events for real Faster-speed APM."""
    total_actions: dict[Literal[1, 2], int] = {1: 0, 2: 0}
    bucket_actions: dict[Literal[1, 2], dict[int, int]] = {
        1: defaultdict(int),
        2: defaultdict(int),
    }

    for ev in game_events:
        if type(ev).__name__ not in APM_EVENT_TYPES:
            continue
        player = getattr(ev, "player", None)
        pid = getattr(player, "pid", getattr(ev, "pid", None))
        if pid not in pid_to_slot:
            continue
        slot = pid_to_slot[pid]
        sec = _event_frame_to_faster_sec(ev)
        total_actions[slot] += 1
        bucket_actions[slot][sec // 10] += 1

    minutes = max(1.0 / 60.0, duration_sec / 60.0)
    avg_apm: dict[Literal[1, 2], float] = {
        1: round(total_actions[1] / minutes, 1),
        2: round(total_actions[2] / minutes, 1),
    }
    return avg_apm, bucket_actions


def _process_s2protocol_tracker_events(
    events: Iterable[dict[str, Any]],
    pid_to_slot: dict[int, Literal[1, 2]] | None = None,
) -> TrackerEnrichment:
    """Single-pass `s2protocol` tracker decoder shared by Tier 1 (`zephyrus`) and Tier 3."""
    out = TrackerEnrichment()
    resolved_map: dict[int, Literal[1, 2]] = dict(pid_to_slot) if pid_to_slot else {}
    allow_dynamic_setup = not bool(resolved_map)
    setup_slots: list[tuple[int, int]] = []
    unit_registry: dict[tuple[int, int], _TrackedEntity] = {}

    for ev in events:
        ev_name = ev.get("_event", "")
        sec = loops_to_sec(int(ev.get("_gameloop", 0)))

        if ev_name == "NNet.Replay.Tracker.SPlayerSetupEvent" and allow_dynamic_setup:
            p_type = ev.get("m_type")
            pid = int(ev.get("m_playerId", 0))
            slot_idx = ev.get("m_slotId")
            if pid > 0 and p_type in (1, 2, None):
                setup_slots.append((int(slot_idx if slot_idx is not None else pid), pid))
                setup_slots.sort(key=lambda item: item[0])
                if len(setup_slots) <= 2:
                    resolved_map = {
                        p_id: (1 if idx == 0 else 2)
                        for idx, (_, p_id) in enumerate(setup_slots[:2])
                    }
            continue

        if not resolved_map:
            resolved_map = {1: 1, 2: 2}

        if ev_name == "NNet.Replay.Tracker.SPlayerStatsEvent":
            pid = int(ev.get("m_playerId", 0))
            if pid not in resolved_map:
                continue
            slot = resolved_map[pid]
            stats = ev.get("m_stats") or {}
            food_used_f = int(stats.get("m_scoreValueFoodUsed", 0)) / 4096.0
            food_made_f = int(stats.get("m_scoreValueFoodMade", 0)) / 4096.0
            out.stats_checkpoints[slot].append((sec, food_used_f, food_made_f))
            out.timelines[slot].append(
                TelemetryPoint(
                    sec=sec,
                    workers=int(stats.get("m_scoreValueWorkersActiveCount", 0)),
                    army_value_minerals=int(stats.get("m_scoreValueMineralsUsedCurrentArmy", 0)),
                    army_value_gas=int(stats.get("m_scoreValueVespeneUsedCurrentArmy", 0)),
                    unspent_minerals=int(stats.get("m_scoreValueMineralsCurrent", 0)),
                    unspent_gas=int(stats.get("m_scoreValueVespeneCurrent", 0)),
                    collection_rate_minerals=float(
                        stats.get("m_scoreValueMineralsCollectionRate", 0.0)
                    ),
                    collection_rate_gas=float(
                        stats.get("m_scoreValueVespeneCollectionRate", 0.0)
                    ),
                    supply_used=round(food_used_f),
                    supply_cap=round(food_made_f),
                    active_bases=_active_bases_at_sec(out.bases[slot], sec),
                )
            )

        elif ev_name in (
            "NNet.Replay.Tracker.SUnitBornEvent",
            "NNet.Replay.Tracker.SUnitInitEvent",
        ):
            pid = int(ev.get("m_controlPlayerId", 0))
            if pid not in resolved_map:
                continue
            slot = resolved_map[pid]
            unit_name = _decode_text(ev.get("m_unitTypeName", ""))
            tag = (int(ev.get("m_unitTagIndex", 0)), int(ev.get("m_unitTagRecycle", 0)))
            raw_x = float(ev["m_x"]) if ev.get("m_x") is not None else None
            raw_y = float(ev["m_y"]) if ev.get("m_y") is not None else None
            is_halluc = bool(ev.get("m_isHallucination") or ev.get("is_hallucination"))

            build_idx: int | None = None
            base_inst: _BaseInstance | None = None
            supply_provided_active = 0
            supply_cost_counted = 0.0

            if ev_name == "NNet.Replay.Tracker.SUnitBornEvent":
                if sec <= 5 and unit_name in INIT_TOWN_HALL_NAMES:
                    if out.main_base_xy[slot] is None and raw_x is not None and raw_y is not None:
                        out.main_base_xy[slot] = (raw_x, raw_y)
                    supply_provided_active = STRUCTURE_SUPPLY_PROVIDED.get(unit_name, 0)
                    base_inst = _BaseInstance(
                        tag=tag,
                        slot=slot,
                        unit_name=unit_name,
                        init_sec=sec,
                        completed_sec=sec,
                        x=raw_x,
                        y=raw_y,
                        is_macro_hatch=False,
                    )
                    out.bases[slot].append(base_inst)
                elif sec <= 5 and unit_name in UNIT_SUPPLY_PROVIDED:
                    supply_provided_active = UNIT_SUPPLY_PROVIDED[unit_name]
                elif unit_name in WORKER_UNIT_NAMES:
                    if sec > 5:
                        out.worker_ts[slot].append(sec)
                elif unit_name == "Overlord" and 5 < sec <= 420:
                    out.builds[slot].append(
                        BuildEvent(
                            sec=max(5, sec - 18),
                            completed_sec=sec,
                            supply=0,
                            name="Overlord",
                            category="unit",
                            is_completed=True,
                            x=raw_x,
                            y=raw_y,
                        )
                    )
                if sec > 5 and not is_halluc:
                    if unit_name in UNIT_SUPPLY_PROVIDED:
                        prov = UNIT_SUPPLY_PROVIDED[unit_name]
                        supply_provided_active = prov
                        out.cap_deltas[slot][sec] += float(prov)
                    unit_cost = UNIT_SUPPLY_COST.get(unit_name, 0.0)
                    if unit_cost > 0:
                        train_s = UNIT_TRAIN_TIME_SEC.get(unit_name, 18)
                        q_sec = max(0, sec - train_s)
                        out.used_deltas[slot][q_sec] += unit_cost
                        supply_cost_counted = unit_cost
            else:
                # SUnitInitEvent (structures and warp-ins starting construction)
                if unit_name in INIT_TOWN_HALL_NAMES:
                    base_inst = _BaseInstance(
                        tag=tag,
                        slot=slot,
                        unit_name=unit_name,
                        init_sec=sec,
                        completed_sec=None,
                        x=raw_x,
                        y=raw_y,
                    )
                    out.bases[slot].append(base_inst)
                if unit_name not in NON_BUILDING_TRACKER_UNITS and sec <= 420:
                    build_idx = len(out.builds[slot])
                    out.builds[slot].append(
                        BuildEvent(
                            sec=sec,
                            supply=0,
                            name=unit_name,
                            category="building",
                            is_completed=False,
                            x=raw_x,
                            y=raw_y,
                        )
                    )
                if sec > 5 and not is_halluc:
                    unit_cost = UNIT_SUPPLY_COST.get(unit_name, 0.0)
                    if unit_cost > 0:
                        out.used_deltas[slot][sec] += unit_cost
                        supply_cost_counted = unit_cost

            unit_registry[tag] = _TrackedEntity(
                slot=slot,
                unit_name=unit_name,
                x=raw_x,
                y=raw_y,
                is_hallucination=is_halluc,
                build_event_idx=build_idx,
                base_instance=base_inst,
                supply_provided_active=supply_provided_active,
                supply_cost_counted=supply_cost_counted,
            )

        elif ev_name == "NNet.Replay.Tracker.SUnitDoneEvent":
            tag = (int(ev.get("m_unitTagIndex", 0)), int(ev.get("m_unitTagRecycle", 0)))
            entity = unit_registry.get(tag)
            if entity is None:
                continue
            if (
                entity.supply_provided_active == 0
                and entity.unit_name in STRUCTURE_SUPPLY_PROVIDED
            ):
                prov = STRUCTURE_SUPPLY_PROVIDED[entity.unit_name]
                entity.supply_provided_active = prov
                out.cap_deltas[entity.slot][sec] += float(prov)
            if entity.build_event_idx is not None and entity.build_event_idx < len(out.builds[entity.slot]):
                prev_ev = out.builds[entity.slot][entity.build_event_idx]
                out.builds[entity.slot][entity.build_event_idx] = prev_ev.model_copy(
                    update={"is_completed": True, "completed_sec": sec}
                )
            if entity.base_instance is not None:
                entity.base_instance.is_macro_hatch = _is_zerg_macro_hatch(
                    entity.unit_name,
                    entity.base_instance.x,
                    entity.base_instance.y,
                    out.bases[entity.slot],
                    sec,
                )
                entity.base_instance.completed_sec = sec

        elif ev_name == "NNet.Replay.Tracker.SUnitTypeChangeEvent":
            tag = (int(ev.get("m_unitTagIndex", 0)), int(ev.get("m_unitTagRecycle", 0)))
            entity = unit_registry.get(tag)
            if entity is None:
                continue
            new_name = _decode_text(ev.get("m_unitTypeName", ""))
            if new_name:
                entity.unit_name = new_name
                if "Hallucination" in new_name:
                    entity.is_hallucination = True
                if entity.base_instance is not None and new_name in TOWN_HALL_UNIT_NAMES:
                    entity.base_instance.unit_name = new_name

        elif ev_name == "NNet.Replay.Tracker.SUpgradeEvent":
            pid = int(ev.get("m_playerId", 0))
            if pid not in resolved_map:
                continue
            slot = resolved_map[pid]
            upgrade_name = _decode_text(ev.get("m_upgradeTypeName", ""))
            if not _is_cosmetic_upgrade(upgrade_name, sec):
                out.upgrades[slot].append(UpgradeEvent(sec=sec, name=upgrade_name))

        elif ev_name == "NNet.Replay.Tracker.SUnitDiedEvent":
            tag = (int(ev.get("m_unitTagIndex", 0)), int(ev.get("m_unitTagRecycle", 0)))
            entity = unit_registry.get(tag)
            if entity is None:
                continue

            if entity.base_instance is not None and entity.base_instance.completed_sec is not None:
                entity.base_instance.destroyed_sec = sec

            owner_slot = entity.slot
            opp_slot: Literal[1, 2] = 2 if owner_slot == 1 else 1
            raw_killer = ev.get("m_killerPlayerId")
            killer_slot = resolved_map.get(int(raw_killer)) if raw_killer is not None else None

            if entity.supply_provided_active > 0 and killer_slot is not None:
                out.cap_deltas[owner_slot][sec] -= float(entity.supply_provided_active)
                entity.supply_provided_active = 0
            if not entity.is_hallucination:
                freed = entity.supply_cost_counted or UNIT_SUPPLY_COST.get(entity.unit_name, 0.0)
                if freed > 0 and (killer_slot is not None or entity.unit_name == "Drone"):
                    out.used_deltas[owner_slot][sec] -= freed
                    entity.supply_cost_counted = 0.0

            # SC2-M00: strictly accept only opponent-caused kills (excludes self-morphs & cancels)
            if killer_slot != opp_slot:
                continue
            if is_non_combat_or_free_summon(entity.unit_name, entity.is_hallucination):
                continue

            raw_x = float(ev["m_x"]) if ev.get("m_x") is not None else entity.x
            raw_y = float(ev["m_y"]) if ev.get("m_y") is not None else entity.y
            _update_harass_counters(out.harass[owner_slot], entity.unit_name, sec)
            record = _make_unit_death_record(
                sec=sec,
                owner_slot=owner_slot,
                unit_name=entity.unit_name,
                raw_x=raw_x,
                raw_y=raw_y,
            )
            if record is not None:
                out.unit_deaths.append(record)

    for s_id in (1, 2):
        slot_key: Literal[1, 2] = 1 if s_id == 1 else 2
        out.upgrades[slot_key].sort(key=lambda u: u.sec)
        out.expansion_timings[slot_key] = _compute_expansion_timings(out.bases[slot_key])
        _apply_active_bases_to_timeline(out.timelines[slot_key], out.bases[slot_key])

    return out


def _extract_tracker_enrichment_from_mpq(
    file_path: Path,
    pid_to_slot: dict[int, Literal[1, 2]],
) -> TrackerEnrichment | None:
    """Run lightweight `s2protocol` `replay.tracker.events` pass for Tier 1 (`zephyrus`)."""
    if not file_path.is_file():
        return None
    try:
        import mpyq
        import s2protocol.versions as s2_versions

        archive = mpyq.MPQArchive(str(file_path))
        header = s2_versions.latest().decode_replay_header(
            archive.header["user_data_header"]["content"]
        )
        base_build = int((header.get("m_version") or {}).get("m_baseBuild", 0))
        protocol = s2_versions.build(base_build)
        tracker_contents = archive.read_file("replay.tracker.events")
        if not tracker_contents:
            return None
        return _process_s2protocol_tracker_events(
            protocol.decode_replay_tracker_events(tracker_contents),
            pid_to_slot=pid_to_slot,
        )
    except Exception as exc:  # noqa: BLE001 - safe fallback on mocked/non-MPQ test fixtures
        logger.debug("Optional MPQ tracker pass skipped on %s: %s", file_path.name, exc)
        return None


def _merge_tracker_coords_into_builds(
    z_builds: list[BuildEvent],
    tracker_builds: list[BuildEvent],
) -> list[BuildEvent]:
    """Attach `(x, y)` and `completed_sec` from tracker events onto zephyrus build events."""
    if not tracker_builds:
        return z_builds
    if not z_builds:
        return list(tracker_builds)

    used_indices: set[int] = set()
    merged: list[BuildEvent] = []
    for zb in z_builds:
        best_idx: int | None = None
        best_dt = 999
        for idx, tb in enumerate(tracker_builds):
            if idx in used_indices or tb.name != zb.name:
                continue
            dt = abs(tb.sec - zb.sec)
            if dt <= 3 and dt < best_dt:
                best_dt = dt
                best_idx = idx
        if best_idx is not None:
            used_indices.add(best_idx)
            tb = tracker_builds[best_idx]
            merged.append(
                zb.model_copy(
                    update={
                        "x": tb.x if tb.x is not None else zb.x,
                        "y": tb.y if tb.y is not None else zb.y,
                        "completed_sec": tb.completed_sec or zb.completed_sec,
                        "is_completed": tb.is_completed or zb.is_completed,
                    }
                )
            )
        else:
            merged.append(zb)
    return merged


def _parse_with_zephyrus(file_path: Path, replay_hash: str) -> ParsedReplayData:
    """Tier 1 Primary Engine: `zephyrus-sc2-parser` + lightweight `s2protocol` tracker pass."""
    install_protocol_patches()
    from zephyrus_sc2_parser import parse_replay

    replay = parse_replay(str(file_path), local=True)
    if len(replay.players) != 2:
        raise ReplayParseError(
            "NOT_1V1",
            f"Only 1v1 replays are supported (found {len(replay.players)} players).",
        )

    duration_sec = int(replay.metadata.get("game_length", 0))
    if duration_sec < 60:
        raise ReplayParseError(
            "TOO_SHORT",
            f"Replay is too short for meaningful analysis ({duration_sec}s).",
        )

    sorted_players = sorted(replay.players.items())
    pid_to_slot: dict[int, Literal[1, 2]] = {
        int(pid): (1 if idx == 1 else 2)
        for idx, (pid, _) in enumerate(sorted_players, start=1)
    }
    enrichment = _extract_tracker_enrichment_from_mpq(file_path, pid_to_slot)

    winner_id = replay.metadata.get("winner")
    players_out: dict[Literal[1, 2], PlayerTelemetry] = {}
    summary = replay.summary or {}

    for slot_idx, (pid, z_player) in enumerate(sorted_players, start=1):
        slot: Literal[1, 2] = 1 if slot_idx == 1 else 2
        race = _normalize_race(getattr(z_player, "race", None))
        result: ResultType = (
            "Win" if winner_id == pid else ("Loss" if winner_id is not None else "Unknown")
        )

        timeline: list[TelemetryPoint] = []
        for idx, state_map in enumerate(replay.timeline):
            p_state = state_map.get(pid)
            if not p_state:
                continue
            sec = loops_to_sec(idx * ZEPHYRUS_TIMELINE_STEP_LOOPS)
            if sec % 10 != 0 and idx != len(replay.timeline) - 1:
                continue
            unspent = p_state.get("unspent_resources", {})
            res_rate = p_state.get("resource_collection_rate", {})
            army_val = p_state.get("army_value", {})
            active_bases = (
                _active_bases_at_sec(enrichment.bases[slot], sec)
                if enrichment is not None and enrichment.bases[slot]
                else max(1, int(p_state.get("bases", 1)))
            )
            timeline.append(
                TelemetryPoint(
                    sec=sec,
                    workers=int(p_state.get("workers_active", 0)),
                    army_value_minerals=int(army_val.get("minerals", 0)),
                    army_value_gas=int(army_val.get("gas", 0)),
                    unspent_minerals=int(unspent.get("minerals", 0)),
                    unspent_gas=int(unspent.get("gas", 0)),
                    collection_rate_minerals=float(res_rate.get("minerals", 0.0)),
                    collection_rate_gas=float(res_rate.get("gas", 0.0)),
                    supply_used=int(p_state.get("supply", 0)),
                    supply_cap=int(p_state.get("supply_cap", 0)),
                    # Invariant #1: suppress the artificial 00:00 opening spike.
                    apm=0.0 if sec < 20 else float(p_state.get("apm", 0.0)),
                    active_bases=active_bases,
                )
            )

        raw_blocks: list[SupplyBlockInterval] = []
        raw_sb = getattr(z_player, "supply_blocks", None)
        if isinstance(raw_sb, list):
            for sb in raw_sb:
                if isinstance(sb, dict) and "start" in sb and "end" in sb:
                    start_s = loops_to_sec(int(sb["start"]))
                    end_s = loops_to_sec(int(sb["end"]))
                    if end_s > start_s:
                        raw_blocks.append(SupplyBlockInterval(start_sec=start_s, end_sec=end_s))

        build_events: list[BuildEvent] = []
        worker_ts: list[int] = []
        fallback_bases: list[_BaseInstance] = []
        fallback_main_xy: tuple[float, float] | None = None
        z_objs = getattr(z_player, "objects", {}) or {}
        for obj in z_objs.values():
            name = getattr(obj, "name", None)
            birth = getattr(obj, "birth_time", None)
            init = getattr(obj, "init_time", None)
            if not name:
                continue
            event_loop = init if init is not None else birth
            if event_loop is None:
                continue
            sec = loops_to_sec(int(event_loop))
            done_sec = loops_to_sec(int(birth)) if birth is not None else None
            loc = getattr(obj, "location", None)
            ox = float(loc[0]) if isinstance(loc, (tuple, list)) and len(loc) >= 2 else None
            oy = float(loc[1]) if isinstance(loc, (tuple, list)) and len(loc) >= 2 else None

            if sec <= 5 and str(name) in INIT_TOWN_HALL_NAMES:
                if fallback_main_xy is None and ox is not None and oy is not None:
                    fallback_main_xy = (ox, oy)
                fallback_bases.append(
                    _BaseInstance(
                        tag=id(obj),
                        slot=slot,
                        unit_name=str(name),
                        init_sec=sec,
                        completed_sec=done_sec if done_sec is not None else sec,
                        x=ox,
                        y=oy,
                    )
                )
            elif str(name) in INIT_TOWN_HALL_NAMES and sec > 5:
                fallback_bases.append(
                    _BaseInstance(
                        tag=id(obj),
                        slot=slot,
                        unit_name=str(name),
                        init_sec=sec,
                        completed_sec=done_sec,
                        x=ox,
                        y=oy,
                    )
                )

            if name in WORKER_UNIT_NAMES:
                if sec > 5:
                    worker_ts.append(sec)
                continue
            obj_types = getattr(obj, "type", []) or []
            if (
                "BUILDING" in obj_types
                or name in BASE_BUILDING_NAMES
                or name in SUPPLY_PROVIDER_NAMES
            ) and sec <= 420:
                build_events.append(
                    BuildEvent(
                        sec=sec,
                        completed_sec=done_sec,
                        supply=int(getattr(obj, "supply_at_birth", 0) or 0),
                        name=str(name),
                        category="unit" if name == "Overlord" else "building",
                        is_completed=birth is not None,
                        x=ox,
                        y=oy,
                    )
                )

        build_events.sort(key=lambda e: e.sec)
        if enrichment is not None:
            build_events = _merge_tracker_coords_into_builds(build_events, enrichment.builds[slot])
        build_events = fill_missing_build_supplies(build_events, timeline)
        worker_ts.sort()

        if enrichment is not None and len(enrichment.stats_checkpoints[slot]) >= 4:
            raw_blocks, supply_blocks, weighted_sb_sec = reconstruct_supply_blocks_1s(
                enrichment.stats_checkpoints[slot],
                enrichment.cap_deltas[slot],
                enrichment.used_deltas[slot],
                duration_sec=duration_sec,
                build_order=build_events,
            )
        else:
            if not raw_blocks:
                raw_blocks = extract_supply_blocks_from_timeline(timeline)
            supply_blocks = filter_penalized_supply_blocks(raw_blocks, timeline)
            weighted_sb_sec = compute_phase_weighted_supply_block_sec(supply_blocks, build_events)

        sq = compute_player_spending_quotient(timeline)
        apm_val = (
            float(summary.get("apm", {}).get(pid, 0.0))
            if isinstance(summary.get("apm"), dict)
            else 0.0
        )

        macro_eff: float | None = None
        race_summary = (
            summary.get("race", {}).get(pid, {}) if isinstance(summary.get("race"), dict) else {}
        )
        if "inject_efficiency" in race_summary:
            macro_eff = round(float(race_summary["inject_efficiency"]) * 100.0, 1)
        elif "energy" in race_summary and isinstance(race_summary["energy"], dict):
            eff_dict = race_summary["energy"].get("efficiency", {})
            flat = [v for vals in eff_dict.values() for v in vals if isinstance(v, (int, float))]
            if flat:
                macro_eff = round((sum(flat) / len(flat)) * 100.0, 1)

        harass = enrichment.harass[slot] if enrichment is not None else _HarassCounters()
        upgrades = enrichment.upgrades[slot] if enrichment is not None else []
        exp_timings = (
            enrichment.expansion_timings[slot]
            if enrichment is not None and enrichment.expansion_timings[slot]
            else _compute_expansion_timings(fallback_bases)
        )
        main_xy = (
            enrichment.main_base_xy[slot]
            if enrichment is not None and enrichment.main_base_xy[slot] is not None
            else fallback_main_xy
        )

        players_out[slot] = PlayerTelemetry(
            slot_id=slot,
            name=str(getattr(z_player, "name", f"Player {slot}")),
            race=race,
            result=result,
            mmr=int(z_player.mmr) if getattr(z_player, "mmr", None) else None,
            apm=round(apm_val, 1),
            spending_quotient=sq,
            macro_mechanic_efficiency_pct=macro_eff,
            timeline=timeline,
            build_order=build_events[:40],
            upgrades=upgrades,
            expansion_timings=exp_timings,
            main_base_xy=main_xy,
            supply_blocks=supply_blocks,
            raw_supply_blocks=raw_blocks,
            raw_supply_block_sec=float(total_supply_block_sec(raw_blocks)),
            penalized_supply_block_sec=float(total_supply_block_sec(supply_blocks)),
            phase_weighted_supply_block_sec=weighted_sb_sec,
            worker_production_timestamps=worker_ts,
            workers_killed_by_opp_before_4m30=harass.workers_before_4m30,
            workers_killed_by_opp_before_5m=harass.workers_before_5m,
            workers_killed_by_opp_6_to_12m=harass.workers_6_to_12m,
            townhalls_destroyed_by_opp=harass.townhalls_destroyed,
            tech_structures_destroyed_by_opp=harass.tech_structures_destroyed,
        )

    matchup = infer_matchup(players_out[1].race, players_out[2].race)
    return ParsedReplayData(
        replay_hash=replay_hash,
        parser_engine="zephyrus",
        map_name=str(replay.metadata.get("map", "Unknown Map")),
        played_at=replay.metadata.get("played_at"),
        duration_sec=duration_sec,
        matchup=matchup,
        players=players_out,
        unit_deaths=enrichment.unit_deaths if enrichment is not None else [],
    )


def _resolve_sc2reader_killer_pid(event: Any) -> int | None:
    killer_pid = getattr(event, "killing_player_id", None)
    if killer_pid is not None:
        return int(killer_pid)
    killer_obj = getattr(event, "killer", None)
    if killer_obj is not None and getattr(killer_obj, "pid", None) is not None:
        return int(killer_obj.pid)
    killing_unit = getattr(event, "killing_unit", None)
    killing_owner = getattr(killing_unit, "owner", None) if killing_unit is not None else None
    if killing_owner is not None and getattr(killing_owner, "pid", None) is not None:
        return int(killing_owner.pid)
    return None


def _resolve_sc2reader_entity_key(event: Any) -> Any:
    unit_id = getattr(event, "unit_id", None)
    if unit_id is not None:
        return unit_id
    unit = getattr(event, "unit", None)
    if unit is not None:
        return getattr(unit, "id", id(unit))
    return None


def _parse_with_sc2reader(file_path: Path, replay_hash: str) -> ParsedReplayData:
    """Tier 2 Fallback Engine: `sc2reader` with APMTracker + Faster `22.4` loops/sec."""
    install_protocol_patches()
    _ensure_sc2reader_apm_plugin()
    import sc2reader

    replay = sc2reader.load_replay(str(file_path), load_level=4)
    all_players = list(replay.players)
    human_players = [p for p in all_players if getattr(p, "is_human", True)]
    if len(human_players) == 2:
        match_players = human_players
    elif len(all_players) == 2 and len(human_players) >= 1:
        # Allow 1v1 Custom / Vs. A.I. practice matches
        match_players = all_players
    else:
        raise ReplayParseError(
            "NOT_1V1",
            f"Only 1v1 replays are supported (found {len(all_players)} players).",
        )

    frames = getattr(replay, "frames", None)
    if frames is not None:
        duration_sec = loops_to_sec(int(frames))
    else:
        duration_sec = int(getattr(replay, "real_length", getattr(replay, "length", 0)).seconds)

    if duration_sec < 60:
        raise ReplayParseError(
            "TOO_SHORT",
            f"Replay is too short for meaningful analysis ({duration_sec}s).",
        )

    pid_to_slot: dict[int, Literal[1, 2]] = {
        match_players[0].pid: 1,
        match_players[1].pid: 2,
    }

    # Compute real Faster-speed APM and per-10s bucketed APM directly from game_events
    computed_apm, apm_buckets = _compute_apm_from_game_events(
        getattr(replay, "game_events", []) or [],
        pid_to_slot,
        duration_sec,
    )

    timelines: dict[Literal[1, 2], list[TelemetryPoint]] = {1: [], 2: []}
    builds: dict[Literal[1, 2], list[BuildEvent]] = {1: [], 2: []}
    worker_ts: dict[Literal[1, 2], list[int]] = {1: [], 2: []}
    upgrades: dict[Literal[1, 2], list[UpgradeEvent]] = {1: [], 2: []}
    bases: dict[Literal[1, 2], list[_BaseInstance]] = {1: [], 2: []}
    main_base_xy: dict[Literal[1, 2], tuple[float, float] | None] = {1: None, 2: None}
    harass: dict[Literal[1, 2], _HarassCounters] = {1: _HarassCounters(), 2: _HarassCounters()}
    stats_checkpoints: dict[Literal[1, 2], list[tuple[int, float, float]]] = {1: [], 2: []}
    cap_deltas: dict[Literal[1, 2], dict[int, float]] = {
        1: defaultdict(float),
        2: defaultdict(float),
    }
    used_deltas: dict[Literal[1, 2], dict[int, float]] = {
        1: defaultdict(float),
        2: defaultdict(float),
    }
    entity_registry: dict[Any, _TrackedEntity] = {}
    unit_deaths: list[UnitDeathRecord] = []

    for event in getattr(replay, "tracker_events", []):
        etype = type(event).__name__
        sec = _event_frame_to_faster_sec(event)

        if etype == "PlayerStatsEvent":
            pid = getattr(event, "pid", None)
            if pid not in pid_to_slot:
                continue
            slot = pid_to_slot[pid]
            bucket_idx = sec // 10
            # True 30-second rolling window; suppress 00:00-00:19 artificial spikes
            if sec < 20:
                inst_apm = 0.0
            else:
                start_b = max(0, bucket_idx - 2)
                window_acts = sum(
                    apm_buckets[slot].get(b, 0) for b in range(start_b, bucket_idx + 1)
                )
                window_sec = float((bucket_idx - start_b + 1) * 10)
                inst_apm = round((window_acts / window_sec) * 60.0, 1)
            food_used_f = float(getattr(event, "food_used", 0.0) or 0.0)
            food_made_f = float(getattr(event, "food_made", 0.0) or 0.0)
            stats_checkpoints[slot].append((sec, food_used_f, food_made_f))
            timelines[slot].append(
                TelemetryPoint(
                    sec=sec,
                    workers=int(getattr(event, "workers_active_count", 0)),
                    army_value_minerals=int(getattr(event, "minerals_used_current_army", 0)),
                    army_value_gas=int(getattr(event, "vespene_used_current_army", 0)),
                    unspent_minerals=int(getattr(event, "minerals_current", 0)),
                    unspent_gas=int(getattr(event, "vespene_current", 0)),
                    collection_rate_minerals=float(getattr(event, "minerals_collection_rate", 0.0)),
                    collection_rate_gas=float(getattr(event, "vespene_collection_rate", 0.0)),
                    supply_used=round(food_used_f),
                    supply_cap=round(food_made_f),
                    apm=inst_apm,
                    active_bases=_active_bases_at_sec(bases[slot], sec),
                )
            )
        elif etype in ("UnitInitEvent", "UnitBornEvent"):
            pid = getattr(event, "control_pid", None)
            if pid not in pid_to_slot:
                continue
            slot = pid_to_slot[pid]
            unit_obj = getattr(event, "unit", None)
            unit_name = str(
                getattr(event, "unit_type_name", None)
                or getattr(unit_obj, "name", "")
                or ""
            )
            raw_x, raw_y = _extract_sc2reader_xy(event)
            is_halluc = bool(
                getattr(unit_obj, "hallucinated", False)
                or getattr(unit_obj, "is_hallucination", False)
                or getattr(event, "is_hallucination", False)
            )
            ent_key = _resolve_sc2reader_entity_key(event)
            build_idx: int | None = None
            base_inst: _BaseInstance | None = None
            supply_provided_active = 0
            supply_cost_counted = 0.0

            if etype == "UnitBornEvent":
                if sec <= 5 and unit_name in INIT_TOWN_HALL_NAMES:
                    if main_base_xy[slot] is None and raw_x is not None and raw_y is not None:
                        main_base_xy[slot] = (raw_x, raw_y)
                    supply_provided_active = STRUCTURE_SUPPLY_PROVIDED.get(unit_name, 0)
                    base_inst = _BaseInstance(
                        tag=ent_key,
                        slot=slot,
                        unit_name=unit_name,
                        init_sec=sec,
                        completed_sec=sec,
                        x=raw_x,
                        y=raw_y,
                    )
                    bases[slot].append(base_inst)
                elif sec <= 5 and unit_name in UNIT_SUPPLY_PROVIDED:
                    supply_provided_active = UNIT_SUPPLY_PROVIDED[unit_name]
                elif unit_name in WORKER_UNIT_NAMES:
                    if sec > 5:
                        worker_ts[slot].append(sec)
                elif unit_name == "Overlord" and 5 < sec <= 420:
                    builds[slot].append(
                        BuildEvent(
                            sec=max(5, sec - 18),
                            completed_sec=sec,
                            supply=0,
                            name="Overlord",
                            category="unit",
                            is_completed=True,
                            x=raw_x,
                            y=raw_y,
                        )
                    )
                if sec > 5 and not is_halluc:
                    if unit_name in UNIT_SUPPLY_PROVIDED:
                        prov = UNIT_SUPPLY_PROVIDED[unit_name]
                        supply_provided_active = prov
                        cap_deltas[slot][sec] += float(prov)
                    unit_cost = UNIT_SUPPLY_COST.get(unit_name, 0.0)
                    if unit_cost > 0:
                        train_s = UNIT_TRAIN_TIME_SEC.get(unit_name, 18)
                        q_sec = max(0, sec - train_s)
                        used_deltas[slot][q_sec] += unit_cost
                        supply_cost_counted = unit_cost
            else:
                if unit_name in INIT_TOWN_HALL_NAMES:
                    base_inst = _BaseInstance(
                        tag=ent_key,
                        slot=slot,
                        unit_name=unit_name,
                        init_sec=sec,
                        completed_sec=None,
                        x=raw_x,
                        y=raw_y,
                    )
                    bases[slot].append(base_inst)
                if unit_name not in NON_BUILDING_TRACKER_UNITS and sec <= 420:
                    build_idx = len(builds[slot])
                    builds[slot].append(
                        BuildEvent(
                            sec=sec,
                            supply=0,
                            name=unit_name,
                            category="building",
                            is_completed=False,
                            x=raw_x,
                            y=raw_y,
                        )
                    )
                if sec > 5 and not is_halluc:
                    unit_cost = UNIT_SUPPLY_COST.get(unit_name, 0.0)
                    if unit_cost > 0:
                        used_deltas[slot][sec] += unit_cost
                        supply_cost_counted = unit_cost

            if ent_key is not None:
                entity_registry[ent_key] = _TrackedEntity(
                    slot=slot,
                    unit_name=unit_name,
                    x=raw_x,
                    y=raw_y,
                    is_hallucination=is_halluc,
                    build_event_idx=build_idx,
                    base_instance=base_inst,
                    supply_provided_active=supply_provided_active,
                    supply_cost_counted=supply_cost_counted,
                )

        elif etype == "UnitDoneEvent":
            ent_key = _resolve_sc2reader_entity_key(event)
            entity = entity_registry.get(ent_key) if ent_key is not None else None
            if entity is None:
                continue
            if (
                entity.supply_provided_active == 0
                and entity.unit_name in STRUCTURE_SUPPLY_PROVIDED
            ):
                prov = STRUCTURE_SUPPLY_PROVIDED[entity.unit_name]
                entity.supply_provided_active = prov
                cap_deltas[entity.slot][sec] += float(prov)
            if entity.build_event_idx is not None and entity.build_event_idx < len(builds[entity.slot]):
                prev_ev = builds[entity.slot][entity.build_event_idx]
                builds[entity.slot][entity.build_event_idx] = prev_ev.model_copy(
                    update={"is_completed": True, "completed_sec": sec}
                )
            if entity.base_instance is not None:
                entity.base_instance.is_macro_hatch = _is_zerg_macro_hatch(
                    entity.unit_name,
                    entity.base_instance.x,
                    entity.base_instance.y,
                    bases[entity.slot],
                    sec,
                )
                entity.base_instance.completed_sec = sec

        elif etype == "UnitTypeChangeEvent":
            ent_key = _resolve_sc2reader_entity_key(event)
            entity = entity_registry.get(ent_key) if ent_key is not None else None
            new_name = str(getattr(event, "unit_type_name", "") or "")
            if entity is not None and new_name:
                entity.unit_name = new_name
                if "Hallucination" in new_name:
                    entity.is_hallucination = True
                if entity.base_instance is not None and new_name in TOWN_HALL_UNIT_NAMES:
                    entity.base_instance.unit_name = new_name

        elif etype == "UpgradeCompleteEvent":
            pid = getattr(event, "pid", getattr(getattr(event, "player", None), "pid", None))
            if pid not in pid_to_slot:
                continue
            slot = pid_to_slot[pid]
            upgrade_name = str(getattr(event, "upgrade_type_name", "") or "")
            if not _is_cosmetic_upgrade(upgrade_name, sec):
                upgrades[slot].append(UpgradeEvent(sec=sec, name=upgrade_name))

        elif etype == "UnitDiedEvent":
            ent_key = _resolve_sc2reader_entity_key(event)
            entity = entity_registry.get(ent_key) if ent_key is not None else None
            unit = getattr(event, "unit", None)
            owner = getattr(unit, "owner", None) if unit is not None else None
            pid = getattr(owner, "pid", None) if owner is not None else None
            if entity is not None:
                owner_slot = entity.slot
                unit_name = entity.unit_name
                is_halluc = entity.is_hallucination or bool(
                    getattr(unit, "hallucinated", False)
                    or getattr(unit, "is_hallucination", False)
                    or getattr(event, "is_hallucination", False)
                )
                if entity.base_instance is not None and entity.base_instance.completed_sec is not None:
                    entity.base_instance.destroyed_sec = sec
            elif pid in pid_to_slot and unit is not None:
                owner_slot = pid_to_slot[pid]
                unit_name = str(getattr(unit, "name", "Unknown"))
                is_halluc = bool(
                    getattr(unit, "hallucinated", False)
                    or getattr(unit, "is_hallucination", False)
                    or getattr(event, "is_hallucination", False)
                )
            else:
                continue

            opp_slot: Literal[1, 2] = 2 if owner_slot == 1 else 1
            killer_pid = _resolve_sc2reader_killer_pid(event)
            killer_slot = pid_to_slot.get(killer_pid) if killer_pid is not None else None

            if entity is not None and entity.supply_provided_active > 0 and killer_slot is not None:
                cap_deltas[owner_slot][sec] -= float(entity.supply_provided_active)
                entity.supply_provided_active = 0
            if not is_halluc:
                freed = (
                    entity.supply_cost_counted
                    if entity is not None and entity.supply_cost_counted > 0
                    else UNIT_SUPPLY_COST.get(unit_name, 0.0)
                )
                if freed > 0 and (killer_slot is not None or unit_name == "Drone"):
                    used_deltas[owner_slot][sec] -= freed
                    if entity is not None:
                        entity.supply_cost_counted = 0.0
            if killer_slot != opp_slot:
                continue
            if is_non_combat_or_free_summon(unit_name, is_halluc):
                continue

            raw_x, raw_y = _extract_sc2reader_xy(event)
            if raw_x is None and entity is not None:
                raw_x = entity.x
            if raw_y is None and entity is not None:
                raw_y = entity.y

            _update_harass_counters(harass[owner_slot], unit_name, sec)
            record = _make_unit_death_record(
                sec=sec,
                owner_slot=owner_slot,
                unit_name=unit_name,
                raw_x=raw_x,
                raw_y=raw_y,
            )
            if record is not None:
                unit_deaths.append(record)

    players_out: dict[Literal[1, 2], PlayerTelemetry] = {}
    for p in match_players:
        slot = pid_to_slot[p.pid]
        tl = timelines[slot]
        _apply_active_bases_to_timeline(tl, bases[slot])
        plugin_apm = float(getattr(p, "avg_apm", 0.0) or 0.0)
        final_apm = (
            computed_apm[slot]
            if computed_apm[slot] > 0
            else round(plugin_apm * (22.4 / 16.0), 1)
        )
        sorted_builds = fill_missing_build_supplies(sorted(builds[slot], key=lambda e: e.sec), tl)
        if len(stats_checkpoints[slot]) >= 2:
            raw_blocks, pen_blocks, weighted_sb_sec = reconstruct_supply_blocks_1s(
                stats_checkpoints[slot],
                cap_deltas[slot],
                used_deltas[slot],
                duration_sec=duration_sec,
                build_order=sorted_builds,
            )
        else:
            raw_blocks = extract_supply_blocks_from_timeline(tl)
            pen_blocks = filter_penalized_supply_blocks(raw_blocks, tl)
            weighted_sb_sec = compute_phase_weighted_supply_block_sec(pen_blocks, sorted_builds)
        h_stats = harass[slot]
        players_out[slot] = PlayerTelemetry(
            slot_id=slot,
            name=str(getattr(p, "name", f"Player {slot}")),
            clan_tag=getattr(p, "clan_tag", None) or None,
            race=_normalize_race(getattr(p, "play_race", None)),
            result=_normalize_result(getattr(p, "result", None)),
            apm=round(final_apm, 1),
            spending_quotient=compute_player_spending_quotient(tl),
            timeline=tl,
            build_order=sorted_builds[:40],
            upgrades=sorted(upgrades[slot], key=lambda u: u.sec),
            expansion_timings=_compute_expansion_timings(bases[slot]),
            main_base_xy=main_base_xy[slot],
            supply_blocks=pen_blocks,
            raw_supply_blocks=raw_blocks,
            raw_supply_block_sec=float(total_supply_block_sec(raw_blocks)),
            penalized_supply_block_sec=float(total_supply_block_sec(pen_blocks)),
            phase_weighted_supply_block_sec=weighted_sb_sec,
            worker_production_timestamps=sorted(worker_ts[slot]),
            workers_killed_by_opp_before_4m30=h_stats.workers_before_4m30,
            workers_killed_by_opp_before_5m=h_stats.workers_before_5m,
            workers_killed_by_opp_6_to_12m=h_stats.workers_6_to_12m,
            townhalls_destroyed_by_opp=h_stats.townhalls_destroyed,
            tech_structures_destroyed_by_opp=h_stats.tech_structures_destroyed,
        )

    matchup = infer_matchup(players_out[1].race, players_out[2].race)
    return ParsedReplayData(
        replay_hash=replay_hash,
        parser_engine="sc2reader",
        map_name=str(getattr(replay, "map_name", "Unknown Map")),
        game_version=str(getattr(replay, "release_string", "unknown")),
        played_at=getattr(replay, "date", None),
        duration_sec=duration_sec,
        matchup=matchup,
        region=str(getattr(replay, "region", "US")).upper(),
        players=players_out,
        unit_deaths=unit_deaths,
    )


def _parse_with_s2protocol(file_path: Path, replay_hash: str) -> ParsedReplayData:
    """Tier 3 Direct Fallback Engine: Raw MPQ + Blizzard `s2protocol` (Patch 5.0.17+ safe)."""
    install_protocol_patches()
    import mpyq
    import s2protocol.versions as s2_versions

    archive = mpyq.MPQArchive(str(file_path))
    header = s2_versions.latest().decode_replay_header(archive.header["user_data_header"]["content"])
    version_info = header.get("m_version", {})
    base_build = int(version_info.get("m_baseBuild", 0))
    game_version = (
        f"{version_info.get('m_major', 0)}.{version_info.get('m_minor', 0)}"
        f".{version_info.get('m_revision', 0)}.{base_build}"
    )

    duration_sec = loops_to_sec(int(header.get("m_elapsedGameLoops", 0)))
    if duration_sec < 60:
        raise ReplayParseError(
            "TOO_SHORT",
            f"Replay is too short for meaningful analysis ({duration_sec}s).",
        )

    protocol = s2_versions.build(base_build)
    details = protocol.decode_replay_details(archive.read_file("replay.details"))
    raw_players = details.get("m_playerList") or []
    if len(raw_players) != 2:
        raise ReplayParseError(
            "NOT_1V1",
            f"Only 1v1 replays are supported (found {len(raw_players)} players).",
        )

    map_name = _decode_text(details.get("m_title", "Unknown Map"))
    played_at: datetime | None = None
    win_time = details.get("m_timeUTC")
    if isinstance(win_time, int) and win_time > WINDOWS_TICK_EPOCH_DIFF:
        unix_sec = (win_time - WINDOWS_TICK_EPOCH_DIFF) / 10_000_000.0
        played_at = datetime.fromtimestamp(unix_sec, tz=UTC)

    tracker_contents = archive.read_file("replay.tracker.events")
    enrichment = (
        _process_s2protocol_tracker_events(protocol.decode_replay_tracker_events(tracker_contents))
        if tracker_contents
        else TrackerEnrichment()
    )

    players_out: dict[Literal[1, 2], PlayerTelemetry] = {}
    for idx, rp in enumerate(raw_players, start=1):
        slot: Literal[1, 2] = 1 if idx == 1 else 2
        tl = enrichment.timelines[slot]
        sorted_builds = fill_missing_build_supplies(
            sorted(enrichment.builds[slot], key=lambda e: e.sec),
            tl,
        )
        if len(enrichment.stats_checkpoints[slot]) >= 2:
            raw_blocks, pen_blocks, weighted_sb_sec = reconstruct_supply_blocks_1s(
                enrichment.stats_checkpoints[slot],
                enrichment.cap_deltas[slot],
                enrichment.used_deltas[slot],
                duration_sec=duration_sec,
                build_order=sorted_builds,
            )
        else:
            raw_blocks = extract_supply_blocks_from_timeline(tl)
            pen_blocks = filter_penalized_supply_blocks(raw_blocks, tl)
            weighted_sb_sec = compute_phase_weighted_supply_block_sec(pen_blocks, sorted_builds)
        h_stats = enrichment.harass[slot]
        players_out[slot] = PlayerTelemetry(
            slot_id=slot,
            name=_decode_text(rp.get("m_name", f"Player {slot}")),
            race=_normalize_race(rp.get("m_race")),
            result=_normalize_result(rp.get("m_result")),
            spending_quotient=compute_player_spending_quotient(tl),
            timeline=tl,
            build_order=sorted_builds[:40],
            upgrades=enrichment.upgrades[slot],
            expansion_timings=enrichment.expansion_timings[slot],
            main_base_xy=enrichment.main_base_xy[slot],
            supply_blocks=pen_blocks,
            raw_supply_blocks=raw_blocks,
            raw_supply_block_sec=float(total_supply_block_sec(raw_blocks)),
            penalized_supply_block_sec=float(total_supply_block_sec(pen_blocks)),
            phase_weighted_supply_block_sec=weighted_sb_sec,
            worker_production_timestamps=sorted(enrichment.worker_ts[slot]),
            workers_killed_by_opp_before_4m30=h_stats.workers_before_4m30,
            workers_killed_by_opp_before_5m=h_stats.workers_before_5m,
            workers_killed_by_opp_6_to_12m=h_stats.workers_6_to_12m,
            townhalls_destroyed_by_opp=h_stats.townhalls_destroyed,
            tech_structures_destroyed_by_opp=h_stats.tech_structures_destroyed,
        )

    matchup = infer_matchup(players_out[1].race, players_out[2].race)
    return ParsedReplayData(
        replay_hash=replay_hash,
        parser_engine="s2protocol",
        map_name=map_name,
        game_version=game_version,
        played_at=played_at,
        duration_sec=duration_sec,
        matchup=matchup,
        players=players_out,
        unit_deaths=enrichment.unit_deaths,
    )


def parse_sc2_replay(file_path: str | Path) -> ParsedReplayData:
    """Decode a `.SC2Replay` file via 3-tier fallback: zephyrus -> sc2reader -> s2protocol."""
    path = Path(file_path)
    if not path.is_file():
        raise ReplayParseError("FILE_NOT_FOUND", f"Replay file not found: {path}")

    replay_hash = compute_file_sha256(path)
    errors: list[str] = []
    not_1v1_errors: list[str] = []

    for engine_name, parser_fn in (
        ("zephyrus", _parse_with_zephyrus),
        ("sc2reader", _parse_with_sc2reader),
        ("s2protocol", _parse_with_s2protocol),
    ):
        try:
            return parser_fn(path, replay_hash)
        except ReplayParseError as exc:
            if exc.code == "TOO_SHORT":
                # A genuinely too-short replay fails every tier identically.
                raise
            if exc.code == "NOT_1V1":
                # One tier rejecting the format (e.g. zephyrus counting only
                # humans in a vs-AI game) must not block the next tier (PY-E01).
                logger.warning(
                    "%s parser rejected %s as NOT_1V1 (%s); trying next tier.",
                    engine_name,
                    path.name,
                    exc.message,
                )
                entry = f"{engine_name}: NOT_1V1: {exc.message}"
                errors.append(entry)
                not_1v1_errors.append(entry)
                continue
            raise
        except Exception as exc:  # noqa: BLE001 - intentional multi-tier fallback across SC2 patches
            logger.warning("%s parser failed on %s (%s); trying next tier.", engine_name, path.name, exc)
            errors.append(f"{engine_name}: {exc}")

    if not_1v1_errors and len(not_1v1_errors) == len(errors):
        raise ReplayParseError(
            "NOT_1V1",
            f"All parser tiers rejected {path.name} as not 1v1 -> {'; '.join(errors)}",
        )

    raise ReplayParseError(
        "PARSE_FAILED",
        f"All 3 parser tiers failed on {path.name} -> {'; '.join(errors)}",
    )
