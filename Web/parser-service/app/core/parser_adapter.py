"""3-Tier Resilient SC2 Replay Parser Adapter (`zephyrus` -> `sc2reader` -> `s2protocol`).

Guarantees:
1. Strict Faster-speed time conversion (`real_seconds = round(game_loops / 22.4)`)
   across ALL 3 engines (never `frame / 16` Normal speed).
2. Accurate APM extraction (sc2reader APMTracker + game_events fallback + timeline APM).
3. Interpolated real supply numbers on `build_order` items (never stuck at 0).
4. Automatic patch 5.0.17+ survival via `protocol_patcher.py` fallback and direct
   `s2protocol` MPQ tracker decoding.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from app.core.extractor import (
    compute_file_sha256,
    compute_player_spending_quotient,
    extract_supply_blocks_from_timeline,
    infer_matchup,
    loops_to_sec,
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
)

logger = logging.getLogger(__name__)

# Zephyrus samples timeline states every 112 gameloops (112 / 22.4 = 5.0 Faster seconds)
ZEPHYRUS_TIMELINE_STEP_LOOPS = 112
WINDOWS_TICK_EPOCH_DIFF = 116444736000000000

_SC2READER_APM_REGISTERED = False

WORKER_UNIT_NAMES = {"SCV", "Probe", "Drone"}
BASE_BUILDING_NAMES = {
    "CommandCenter",
    "OrbitalCommand",
    "PlanetaryFortress",
    "Nexus",
    "Hatchery",
    "Lair",
    "Hive",
}
SUPPLY_PROVIDER_NAMES = {"SupplyDepot", "Pylon", "Overlord"}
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
    "SCV": (50, 0),
    "Probe": (50, 0),
    "Drone": (50, 0),
    "Marine": (50, 0),
    "Marauder": (100, 25),
    "Reaper": (50, 50),
    "Hellion": (100, 0),
    "Hellbat": (100, 0),
    "WidowMine": (75, 25),
    "Cyclone": (125, 50),
    "SiegeTank": (150, 125),
    "SiegeTankSieged": (150, 125),
    "Thor": (300, 200),
    "VikingFighter": (150, 75),
    "Medivac": (100, 100),
    "Liberator": (150, 125),
    "Banshee": (150, 100),
    "Raven": (100, 150),
    "Ghost": (150, 125),
    "Battlecruiser": (400, 300),
    "Zergling": (25, 0),
    "Baneling": (50, 25),
    "Queen": (150, 0),
    "Roach": (75, 25),
    "Ravager": (100, 100),
    "Hydralisk": (100, 50),
    "Lurker": (150, 150),
    "Mutalisk": (100, 100),
    "Corruptor": (150, 100),
    "Infestor": (100, 150),
    "Viper": (100, 200),
    "Ultralisk": (275, 200),
    "BroodLord": (300, 250),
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
    "WarpPrism": (250, 0),
    "Phoenix": (150, 100),
    "Oracle": (150, 150),
    "VoidRay": (250, 150),
    "Tempest": (250, 175),
    "Carrier": (350, 250),
}


class ReplayParseError(Exception):
    """Domain error raised when a `.SC2Replay` cannot be decoded or is invalid."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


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


def _parse_with_zephyrus(file_path: Path, replay_hash: str) -> ParsedReplayData:
    """Tier 1 Primary Engine: `zephyrus-sc2-parser` (patched to latest s2protocol)."""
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

    winner_id = replay.metadata.get("winner")
    players_out: dict[Literal[1, 2], PlayerTelemetry] = {}
    summary = replay.summary or {}

    for slot_idx, (pid, z_player) in enumerate(sorted(replay.players.items()), start=1):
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
                    apm=float(p_state.get("apm", 0.0)),
                    active_bases=max(1, int(p_state.get("bases", 1))),
                )
            )

        supply_blocks: list[SupplyBlockInterval] = []
        raw_sb = getattr(z_player, "supply_blocks", None)
        if isinstance(raw_sb, list):
            for sb in raw_sb:
                if isinstance(sb, dict) and "start" in sb and "end" in sb:
                    start_s = loops_to_sec(int(sb["start"]))
                    end_s = loops_to_sec(int(sb["end"]))
                    if end_s > start_s:
                        supply_blocks.append(SupplyBlockInterval(start_sec=start_s, end_sec=end_s))
        if not supply_blocks:
            supply_blocks = extract_supply_blocks_from_timeline(timeline)

        build_events: list[BuildEvent] = []
        worker_ts: list[int] = []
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
                        supply=int(getattr(obj, "supply_at_birth", 0) or 0),
                        name=str(name),
                        category="unit" if name == "Overlord" else "building",
                        is_completed=birth is not None,
                    )
                )

        build_events.sort(key=lambda e: e.sec)
        build_events = fill_missing_build_supplies(build_events, timeline)
        worker_ts.sort()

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
            supply_blocks=supply_blocks,
            worker_production_timestamps=worker_ts,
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
        unit_deaths=[],
    )


def _parse_with_sc2reader(file_path: Path, replay_hash: str) -> ParsedReplayData:
    """Tier 2 Fallback Engine: `sc2reader` with APMTracker + Faster `22.4` loops/sec."""
    install_protocol_patches()
    _ensure_sc2reader_apm_plugin()
    import sc2reader

    replay = sc2reader.load_replay(str(file_path), load_level=4)
    human_players = [p for p in replay.players if getattr(p, "is_human", True)]
    if len(human_players) != 2:
        raise ReplayParseError(
            "NOT_1V1",
            f"Only 1v1 replays are supported (found {len(human_players)} players).",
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
        human_players[0].pid: 1,
        human_players[1].pid: 2,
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
            # True 30-second rolling window (never double-counting bucket 0); suppress 00:00-00:19 artificial spikes
            if sec < 20:
                inst_apm = 0.0
            else:
                start_b = max(0, bucket_idx - 2)
                window_acts = sum(
                    apm_buckets[slot].get(b, 0) for b in range(start_b, bucket_idx + 1)
                )
                window_sec = float((bucket_idx - start_b + 1) * 10)
                inst_apm = round((window_acts / window_sec) * 60.0, 1)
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
                    supply_used=round(getattr(event, "food_used", 0)),
                    supply_cap=round(getattr(event, "food_made", 0)),
                    apm=inst_apm,
                )
            )
        elif etype in ("UnitInitEvent", "UnitBornEvent"):
            pid = getattr(event, "control_pid", None)
            if pid not in pid_to_slot:
                continue
            slot = pid_to_slot[pid]
            unit_name = str(getattr(event, "unit_type_name", ""))
            if unit_name in WORKER_UNIT_NAMES:
                if sec > 5:
                    worker_ts[slot].append(sec)
            elif etype == "UnitInitEvent" and sec <= 420:
                builds[slot].append(
                    BuildEvent(sec=sec, supply=0, name=unit_name, category="building", is_completed=False)
                )
            elif etype == "UnitBornEvent" and unit_name == "Overlord" and 5 < sec <= 420:
                # Overlord takes 18s to morph; record approximate start time for supply-block check
                builds[slot].append(
                    BuildEvent(
                        sec=max(5, sec - 18),
                        supply=0,
                        name="Overlord",
                        category="unit",
                        is_completed=True,
                    )
                )
        elif etype == "UnitDiedEvent":
            unit = getattr(event, "unit", None)
            owner = getattr(unit, "owner", None) if unit else None
            pid = getattr(owner, "pid", None) if owner else None
            if pid not in pid_to_slot or unit is None:
                continue
            unit_name = str(getattr(unit, "name", "Unknown"))
            m_cost, g_cost = APPROX_UNIT_COSTS.get(unit_name, (0, 0))
            if m_cost + g_cost > 0:
                unit_deaths.append(
                    UnitDeathRecord(
                        sec=sec,
                        owner_slot=pid_to_slot[pid],
                        unit_name=unit_name,
                        mineral_cost=m_cost,
                        gas_cost=g_cost,
                        x=float(event.x) if getattr(event, "x", None) is not None else None,
                        y=float(event.y) if getattr(event, "y", None) is not None else None,
                    )
                )

    players_out: dict[Literal[1, 2], PlayerTelemetry] = {}
    for p in human_players:
        slot = pid_to_slot[p.pid]
        tl = timelines[slot]
        # Prefer our Faster-speed game_events APM; fall back to APMTracker plugin (scaled * 1.4)
        plugin_apm = float(getattr(p, "avg_apm", 0.0) or 0.0)
        final_apm = computed_apm[slot] if computed_apm[slot] > 0 else round(plugin_apm * (22.4 / 16.0), 1)
        sorted_builds = fill_missing_build_supplies(sorted(builds[slot], key=lambda e: e.sec), tl)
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
            supply_blocks=extract_supply_blocks_from_timeline(tl),
            worker_production_timestamps=sorted(worker_ts[slot]),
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

    pid_to_slot: dict[int, Literal[1, 2]] = {1: 1, 2: 2}
    timelines: dict[Literal[1, 2], list[TelemetryPoint]] = {1: [], 2: []}
    builds: dict[Literal[1, 2], list[BuildEvent]] = {1: [], 2: []}
    worker_ts: dict[Literal[1, 2], list[int]] = {1: [], 2: []}
    unit_registry: dict[tuple[int, int], tuple[Literal[1, 2], str]] = {}
    unit_deaths: list[UnitDeathRecord] = []

    tracker_contents = archive.read_file("replay.tracker.events")
    if tracker_contents:
        for ev in protocol.decode_replay_tracker_events(tracker_contents):
            ev_name = ev.get("_event", "")
            sec = loops_to_sec(int(ev.get("_gameloop", 0)))

            if ev_name == "NNet.Replay.Tracker.SPlayerStatsEvent":
                pid = int(ev.get("m_playerId", 0))
                if pid not in pid_to_slot:
                    continue
                slot = pid_to_slot[pid]
                stats = ev.get("m_stats") or {}
                timelines[slot].append(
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
                        supply_used=round(int(stats.get("m_scoreValueFoodUsed", 0)) / 4096.0),
                        supply_cap=round(int(stats.get("m_scoreValueFoodMade", 0)) / 4096.0),
                    )
                )
            elif ev_name in (
                "NNet.Replay.Tracker.SUnitBornEvent",
                "NNet.Replay.Tracker.SUnitInitEvent",
            ):
                pid = int(ev.get("m_controlPlayerId", 0))
                if pid not in pid_to_slot:
                    continue
                slot = pid_to_slot[pid]
                unit_name = _decode_text(ev.get("m_unitTypeName", ""))
                tag = (int(ev.get("m_unitTagIndex", 0)), int(ev.get("m_unitTagRecycle", 0)))
                unit_registry[tag] = (slot, unit_name)
                if unit_name in WORKER_UNIT_NAMES:
                    if sec > 5:
                        worker_ts[slot].append(sec)
                elif ev_name == "NNet.Replay.Tracker.SUnitInitEvent" and sec <= 420:
                    builds[slot].append(
                        BuildEvent(
                            sec=sec,
                            supply=0,
                            name=unit_name,
                            category="building",
                            is_completed=False,
                        )
                    )
            elif ev_name == "NNet.Replay.Tracker.SUnitDiedEvent":
                tag = (int(ev.get("m_unitTagIndex", 0)), int(ev.get("m_unitTagRecycle", 0)))
                if tag not in unit_registry:
                    continue
                owner_slot, unit_name = unit_registry[tag]
                m_cost, g_cost = APPROX_UNIT_COSTS.get(unit_name, (0, 0))
                if m_cost + g_cost > 0:
                    unit_deaths.append(
                        UnitDeathRecord(
                            sec=sec,
                            owner_slot=owner_slot,
                            unit_name=unit_name,
                            mineral_cost=m_cost,
                            gas_cost=g_cost,
                            x=float(ev["m_x"]) if ev.get("m_x") is not None else None,
                            y=float(ev["m_y"]) if ev.get("m_y") is not None else None,
                        )
                    )

    players_out: dict[Literal[1, 2], PlayerTelemetry] = {}
    for idx, rp in enumerate(raw_players, start=1):
        slot: Literal[1, 2] = 1 if idx == 1 else 2
        tl = timelines[slot]
        sorted_builds = fill_missing_build_supplies(sorted(builds[slot], key=lambda e: e.sec), tl)
        players_out[slot] = PlayerTelemetry(
            slot_id=slot,
            name=_decode_text(rp.get("m_name", f"Player {slot}")),
            race=_normalize_race(rp.get("m_race")),
            result=_normalize_result(rp.get("m_result")),
            spending_quotient=compute_player_spending_quotient(tl),
            timeline=tl,
            build_order=sorted_builds[:40],
            supply_blocks=extract_supply_blocks_from_timeline(tl),
            worker_production_timestamps=sorted(worker_ts[slot]),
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
        unit_deaths=unit_deaths,
    )


def parse_sc2_replay(file_path: str | Path) -> ParsedReplayData:
    """Decode a `.SC2Replay` file via 3-tier fallback: zephyrus -> sc2reader -> s2protocol."""
    path = Path(file_path)
    if not path.is_file():
        raise ReplayParseError("FILE_NOT_FOUND", f"Replay file not found: {path}")

    replay_hash = compute_file_sha256(path)
    errors: list[str] = []

    for engine_name, parser_fn in (
        ("zephyrus", _parse_with_zephyrus),
        ("sc2reader", _parse_with_sc2reader),
        ("s2protocol", _parse_with_s2protocol),
    ):
        try:
            return parser_fn(path, replay_hash)
        except ReplayParseError:
            raise
        except Exception as exc:  # noqa: BLE001 - intentional multi-tier fallback across SC2 patches
            logger.warning("%s parser failed on %s (%s); trying next tier.", engine_name, path.name, exc)
            errors.append(f"{engine_name}: {exc}")

    raise ReplayParseError(
        "PARSE_FAILED",
        f"All 3 parser tiers failed on {path.name} -> {'; '.join(errors)}",
    )
