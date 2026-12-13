"""Comprehensive unit tests for P0-B SC2 parser & analytics upgrades.

Covers:
- SC2-M00 & 6.2: Tier 1/2/3 `unit_deaths` parity, strict `m_killerPlayerId == opp_pid`
  morph/cancel filtering, 100% `NON_COMBAT_OR_FREE_SUMMON_UNITS` + hallucination filtering,
  and `Interceptor` value-only (`15` minerals) without 2D minimap dots.
- SC2-M09, M10, M11: `SUpgradeEvent` (`loops / 22.4`), `SUnitDoneEvent` expansion timings
  (`natural`/`third`/`fourth`, Zerg macro-hatch exclusion, `active_bases`), building `(x, y)`,
  `TownHall: 400` / `KeyTechStructure: 250` costs, and harass damage counters.
- SC2-M18, M19, B04, B08: Spatial Proxy & Offensive Cannon Rush vs Defensive Forge/Cannon,
  Zerg 330s 3rd-base window + `<= 41` worker guard on 2-Base Roach All-in, early worker-cut
  all-in (`02:30-05:15`), and parallel `reactive_defense` (`0.78x` 5m worker target).
- SC2-B01, B02, B05, B10: Spatio-temporal engagement clustering (`dt <= 16s`, `dist <= 38.0`),
  `1.5x` (`75`/worker) harass trade weight, race-aware resource float spike (Zerg Larva Tech
  Switch dump exemption), Zerg Larva vs T/P Town-Hall worker gap logic, and
  `HARASS_DEFENSE_BREACH` diagnosis.
"""

from __future__ import annotations

import sys
from types import SimpleNamespace
from unittest.mock import patch

from app.analytics.archetype_detector import detect_match_archetype, detect_single_archetype
from app.analytics.pipeline import build_deterministic_summary
from app.analytics.snowball_tracer import (
    _detect_resource_float_spike,
    _detect_worker_idle_gap,
    trace_snowball_causes,
)
from app.core.parser_adapter import (
    APPROX_UNIT_COSTS,
    _parse_with_sc2reader,
    _parse_with_zephyrus,
    _process_s2protocol_tracker_events,
    is_non_combat_or_free_summon,
)
from app.schemas.telemetry import (
    BuildEvent,
    ParsedReplayData,
    PlayerTelemetry,
    RaceType,
    TelemetryPoint,
    UnitDeathRecord,
)
from app.vision.minimap_renderer import render_engagement_minimaps


def _gl(sec: float) -> int:
    """Convert Faster real-time seconds into exact SC2 gameloops (`sec * 22.4`)."""
    return round(sec * 22.4)


def _build_timeline(
    *,
    duration_sec: int = 480,
    workers_fn=None,
    army_fn=None,
    unspent_m_fn=None,
    unspent_g_fn=None,
    active_bases_fn=None,
) -> list[TelemetryPoint]:
    pts: list[TelemetryPoint] = []
    for sec in range(0, duration_sec + 1, 10):
        w = workers_fn(sec) if workers_fn else min(60, 12 + sec // 8)
        army = army_fn(sec) if army_fn else max(0, (sec - 90) * 4)
        um = unspent_m_fn(sec) if unspent_m_fn else 180
        ug = unspent_g_fn(sec) if unspent_g_fn else 80
        bases = active_bases_fn(sec) if active_bases_fn else (2 if sec >= 170 else 1)
        pts.append(
            TelemetryPoint(
                sec=sec,
                workers=w,
                army_value_minerals=int(army * 0.75),
                army_value_gas=int(army * 0.25),
                unspent_minerals=um,
                unspent_gas=ug,
                collection_rate_minerals=1300.0,
                collection_rate_gas=320.0,
                supply_used=min(130, 12 + sec // 5),
                supply_cap=min(150, 23 + sec // 5),
                apm=140.0,
                active_bases=bases,
            )
        )
    return pts


# ---------------------------------------------------------------------------
# 1. parser_adapter.py: SC2-M00, M09, M10, M11, B05 & Section 6.2
# ---------------------------------------------------------------------------


def test_non_combat_summons_morphs_and_building_costs_in_tracker_processor() -> None:
    assert APPROX_UNIT_COSTS["TownHall"] == (400, 0)
    assert APPROX_UNIT_COSTS["Nexus"] == (400, 0)
    assert APPROX_UNIT_COSTS["KeyTechStructure"] == (250, 0)
    assert APPROX_UNIT_COSTS["SpawningPool"] == (250, 0)
    assert APPROX_UNIT_COSTS["Interceptor"] == (15, 0)

    for summon in (
        "LocustMP",
        "LocustMPFlying",
        "Broodling",
        "AutoTurret",
        "PointDefenseDrone",
        "ChangelingZealot",
        "ChangelingMarineShield",
        "Larva",
        "Egg",
        "BanelingCocoon",
        "RavagerCocoon",
        "LurkerMPEgg",
        "BroodLordCocoon",
        "AdeptPhaseShift",
        "KD8Charge",
        "DisruptorPhased",
        "StasisWard",
        "MULE",
        "CreepTumor",
        "CreepTumorBurrowed",
        "CreepTumorQueen",
    ):
        assert is_non_combat_or_free_summon(summon) is True
    assert is_non_combat_or_free_summon("Colossus", is_hallucination=True) is True
    assert is_non_combat_or_free_summon("Colossus", is_hallucination=False) is False

    events = [
        # Initial main bases at 00:00
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": 0,
            "m_controlPlayerId": 1,
            "m_unitTypeName": b"Nexus",
            "m_unitTagIndex": 1,
            "m_unitTagRecycle": 1,
            "m_x": 30,
            "m_y": 30,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": 0,
            "m_controlPlayerId": 2,
            "m_unitTypeName": b"Hatchery",
            "m_unitTagIndex": 2,
            "m_unitTagRecycle": 1,
            "m_x": 170,
            "m_y": 170,
        },
        # P1 Natural Nexus init @ 95s -> done @ 166s
        {
            "_event": "NNet.Replay.Tracker.SUnitInitEvent",
            "_gameloop": _gl(95),
            "m_controlPlayerId": 1,
            "m_unitTypeName": b"Nexus",
            "m_unitTagIndex": 10,
            "m_unitTagRecycle": 1,
            "m_x": 55,
            "m_y": 40,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDoneEvent",
            "_gameloop": _gl(166),
            "m_unitTagIndex": 10,
            "m_unitTagRecycle": 1,
        },
        # P2 Natural Hatchery @ 52s -> done @ 123s, Third @ 180s -> done @ 251s,
        # plus an in-base Macro Hatchery right next to Main (175, 174 -> dist 6.4 <= 16)
        {
            "_event": "NNet.Replay.Tracker.SUnitInitEvent",
            "_gameloop": _gl(52),
            "m_controlPlayerId": 2,
            "m_unitTypeName": b"Hatchery",
            "m_unitTagIndex": 20,
            "m_unitTagRecycle": 1,
            "m_x": 145,
            "m_y": 160,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDoneEvent",
            "_gameloop": _gl(123),
            "m_unitTagIndex": 20,
            "m_unitTagRecycle": 1,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitInitEvent",
            "_gameloop": _gl(180),
            "m_controlPlayerId": 2,
            "m_unitTypeName": b"Hatchery",
            "m_unitTagIndex": 21,
            "m_unitTagRecycle": 1,
            "m_x": 120,
            "m_y": 155,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDoneEvent",
            "_gameloop": _gl(251),
            "m_unitTagIndex": 21,
            "m_unitTagRecycle": 1,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitInitEvent",
            "_gameloop": _gl(310),
            "m_controlPlayerId": 2,
            "m_unitTypeName": b"Hatchery",
            "m_unitTagIndex": 22,
            "m_unitTagRecycle": 1,
            "m_x": 175,
            "m_y": 174,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDoneEvent",
            "_gameloop": _gl(381),
            "m_unitTagIndex": 22,
            "m_unitTagRecycle": 1,
        },
        # Upgrades: cosmetic at 0s ignored; real upgrades converted via loops / 22.4
        {
            "_event": "NNet.Replay.Tracker.SUpgradeEvent",
            "_gameloop": 0,
            "m_playerId": 1,
            "m_upgradeTypeName": b"SprayProtoss",
        },
        {
            "_event": "NNet.Replay.Tracker.SUpgradeEvent",
            "_gameloop": _gl(200),
            "m_playerId": 1,
            "m_upgradeTypeName": b"WarpGateResearch",
        },
        # Self-morph Drone (killer=None) & HighTemplar->Archon (killer=self=1): MUST BE EXCLUDED
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": _gl(40),
            "m_controlPlayerId": 2,
            "m_unitTypeName": b"Drone",
            "m_unitTagIndex": 30,
            "m_unitTagRecycle": 1,
            "m_x": 145,
            "m_y": 160,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDiedEvent",
            "_gameloop": _gl(52),
            "m_unitTagIndex": 30,
            "m_unitTagRecycle": 1,
            "m_killerPlayerId": None,
            "m_x": 145,
            "m_y": 160,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": _gl(250),
            "m_controlPlayerId": 1,
            "m_unitTypeName": b"HighTemplar",
            "m_unitTagIndex": 31,
            "m_unitTagRecycle": 1,
            "m_x": 60,
            "m_y": 45,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDiedEvent",
            "_gameloop": _gl(260),
            "m_unitTagIndex": 31,
            "m_unitTagRecycle": 1,
            "m_killerPlayerId": 1,
            "m_x": 60,
            "m_y": 45,
        },
        # Free summons & Hallucination killed by opponent: MUST BE EXCLUDED
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": _gl(300),
            "m_controlPlayerId": 2,
            "m_unitTypeName": b"LocustMP",
            "m_unitTagIndex": 32,
            "m_unitTagRecycle": 1,
            "m_x": 70,
            "m_y": 70,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDiedEvent",
            "_gameloop": _gl(305),
            "m_unitTagIndex": 32,
            "m_unitTagRecycle": 1,
            "m_killerPlayerId": 1,
            "m_x": 70,
            "m_y": 70,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": _gl(300),
            "m_controlPlayerId": 1,
            "m_unitTypeName": b"Phoenix",
            "m_unitTagIndex": 33,
            "m_unitTagRecycle": 1,
            "m_isHallucination": True,
            "m_x": 140,
            "m_y": 150,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDiedEvent",
            "_gameloop": _gl(310),
            "m_unitTagIndex": 33,
            "m_unitTagRecycle": 1,
            "m_killerPlayerId": 2,
            "m_x": 140,
            "m_y": 150,
        },
        # Interceptor killed by opponent: +15 value, x=None/y=None (no minimap dot!)
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": _gl(400),
            "m_controlPlayerId": 1,
            "m_unitTypeName": b"Interceptor",
            "m_unitTagIndex": 34,
            "m_unitTagRecycle": 1,
            "m_x": 100,
            "m_y": 105,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDiedEvent",
            "_gameloop": _gl(405),
            "m_unitTagIndex": 34,
            "m_unitTagRecycle": 1,
            "m_killerPlayerId": 2,
            "m_x": 100,
            "m_y": 105,
        },
        # Real opponent kills: Probe @ 220s (<5m), Probe @ 450s (6-12m), P1 Natural Nexus destroyed @ 460s
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": _gl(60),
            "m_controlPlayerId": 1,
            "m_unitTypeName": b"Probe",
            "m_unitTagIndex": 35,
            "m_unitTagRecycle": 1,
            "m_x": 54,
            "m_y": 41,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDiedEvent",
            "_gameloop": _gl(220),
            "m_unitTagIndex": 35,
            "m_unitTagRecycle": 1,
            "m_killerPlayerId": 2,
            "m_x": 54,
            "m_y": 41,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": _gl(90),
            "m_controlPlayerId": 1,
            "m_unitTypeName": b"Probe",
            "m_unitTagIndex": 36,
            "m_unitTagRecycle": 1,
            "m_x": 54,
            "m_y": 42,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDiedEvent",
            "_gameloop": _gl(450),
            "m_unitTagIndex": 36,
            "m_unitTagRecycle": 1,
            "m_killerPlayerId": 2,
            "m_x": 54,
            "m_y": 42,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDiedEvent",
            "_gameloop": _gl(460),
            "m_unitTagIndex": 10,
            "m_unitTagRecycle": 1,
            "m_killerPlayerId": 2,
            "m_x": 55,
            "m_y": 40,
        },
        # Stats samples before/after P1 Natural finishes (166s) and after destruction (460s)
        {
            "_event": "NNet.Replay.Tracker.SPlayerStatsEvent",
            "_gameloop": _gl(120),
            "m_playerId": 1,
            "m_stats": {},
        },
        {
            "_event": "NNet.Replay.Tracker.SPlayerStatsEvent",
            "_gameloop": _gl(200),
            "m_playerId": 1,
            "m_stats": {},
        },
        {
            "_event": "NNet.Replay.Tracker.SPlayerStatsEvent",
            "_gameloop": _gl(480),
            "m_playerId": 1,
            "m_stats": {},
        },
    ]

    enrichment = _process_s2protocol_tracker_events(events, pid_to_slot={1: 1, 2: 2})

    assert enrichment.main_base_xy == {1: (30.0, 30.0), 2: (170.0, 170.0)}
    assert enrichment.expansion_timings[1] == {"natural": 166}
    # In-base Zerg macro hatch @ 381s must NOT be counted as "fourth"
    assert enrichment.expansion_timings[2] == {"natural": 123, "third": 251}
    assert [(u.name, u.sec) for u in enrichment.upgrades[1]] == [("WarpGateResearch", 200)]

    # Active bases tracks completion and destruction accurately
    assert [pt.active_bases for pt in enrichment.timelines[1]] == [1, 2, 1]

    # BuildEvent records exact (x, y) and completion timestamp
    p1_nexus_build = next(b for b in enrichment.builds[1] if b.name == "Nexus")
    assert (p1_nexus_build.x, p1_nexus_build.y) == (55.0, 40.0)
    assert p1_nexus_build.is_completed is True
    assert p1_nexus_build.completed_sec == 166

    # Only genuine opponent kills survive filtering
    dead_names = [d.unit_name for d in enrichment.unit_deaths]
    assert dead_names == ["Interceptor", "Probe", "Probe", "Nexus"]
    interceptor_rec = enrichment.unit_deaths[0]
    assert interceptor_rec.total_cost == 15
    assert interceptor_rec.x is None and interceptor_rec.y is None
    assert interceptor_rec.cluster_x == 100.0 and interceptor_rec.cluster_y == 105.0
    assert interceptor_rec.include_on_minimap is False

    nexus_rec = enrichment.unit_deaths[3]
    assert nexus_rec.total_cost == 400
    assert (nexus_rec.x, nexus_rec.y) == (55.0, 40.0)

    # Harass counters
    assert enrichment.harass[1].workers_before_4m30 == 1
    assert enrichment.harass[1].workers_before_5m == 1
    assert enrichment.harass[1].workers_6_to_12m == 1
    assert enrichment.harass[1].townhalls_destroyed == 1


def test_zephyrus_tier1_integrates_tracker_enrichment_and_interceptor_skips_minimap(
    tmp_path, monkeypatch
) -> None:
    dummy_file = tmp_path / "tier1.SC2Replay"
    dummy_file.write_bytes(b"MPQ\x1b" + b"\x00" * 64)

    class _FakeZPlayer:
        def __init__(self, name: str, race: str) -> None:
            self.name = name
            self.race = race
            self.mmr = 3800
            self.objects = {
                1: SimpleNamespace(
                    name="Gateway",
                    init_time=_gl(38),
                    birth_time=_gl(84),
                    supply_at_birth=16,
                    type=["BUILDING"],
                )
            }
            self.supply_blocks = []

    def _state() -> dict:
        return {
            "workers_active": 36,
            "unspent_resources": {"minerals": 180, "gas": 90},
            "resource_collection_rate": {"minerals": 1200.0, "gas": 300.0},
            "army_value": {"minerals": 1200, "gas": 600},
            "supply": 84,
            "supply_cap": 100,
            "apm": 150.0,
            "bases": 1,
        }

    fake_zephyrus = SimpleNamespace(
        players={1: _FakeZPlayer("ProtossHero", "Protoss"), 2: _FakeZPlayer("ZergFoe", "Zerg")},
        metadata={"game_length": 480, "winner": 1, "map": "Alcyone LE"},
        summary={"apm": {1: 150.0, 2: 160.0}},
        timeline=[{1: _state(), 2: _state()} for _ in range(97)],
    )
    monkeypatch.setitem(
        sys.modules,
        "zephyrus_sc2_parser",
        SimpleNamespace(parse_replay=lambda path, local=True: fake_zephyrus),
    )

    tracker_events = [
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": 0,
            "m_controlPlayerId": 1,
            "m_unitTypeName": b"Nexus",
            "m_unitTagIndex": 1,
            "m_unitTagRecycle": 1,
            "m_x": 30,
            "m_y": 30,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": 0,
            "m_controlPlayerId": 2,
            "m_unitTypeName": b"Hatchery",
            "m_unitTagIndex": 2,
            "m_unitTagRecycle": 1,
            "m_x": 170,
            "m_y": 170,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitInitEvent",
            "_gameloop": _gl(38),
            "m_controlPlayerId": 1,
            "m_unitTypeName": b"Gateway",
            "m_unitTagIndex": 5,
            "m_unitTagRecycle": 1,
            "m_x": 148,
            "m_y": 152,
        },
        {
            "_event": "NNet.Replay.Tracker.SUpgradeEvent",
            "_gameloop": _gl(210),
            "m_playerId": 1,
            "m_upgradeTypeName": b"Charge",
        },
        # Carrier + 10 Interceptors killed by P2 at (100, 100) @ 400s
        {
            "_event": "NNet.Replay.Tracker.SUnitBornEvent",
            "_gameloop": _gl(350),
            "m_controlPlayerId": 1,
            "m_unitTypeName": b"Carrier",
            "m_unitTagIndex": 50,
            "m_unitTagRecycle": 1,
            "m_x": 100,
            "m_y": 100,
        },
        {
            "_event": "NNet.Replay.Tracker.SUnitDiedEvent",
            "_gameloop": _gl(400),
            "m_unitTagIndex": 50,
            "m_unitTagRecycle": 1,
            "m_killerPlayerId": 2,
            "m_x": 100,
            "m_y": 100,
        },
        *[
            ev
            for idx in range(10)
            for ev in (
                {
                    "_event": "NNet.Replay.Tracker.SUnitBornEvent",
                    "_gameloop": _gl(360),
                    "m_controlPlayerId": 1,
                    "m_unitTypeName": b"Interceptor",
                    "m_unitTagIndex": 60 + idx,
                    "m_unitTagRecycle": 1,
                    "m_x": 101,
                    "m_y": 101,
                },
                {
                    "_event": "NNet.Replay.Tracker.SUnitDiedEvent",
                    "_gameloop": _gl(401),
                    "m_unitTagIndex": 60 + idx,
                    "m_unitTagRecycle": 1,
                    "m_killerPlayerId": 2,
                    "m_x": 101,
                    "m_y": 101,
                },
            )
        ],
    ]
    enrichment = _process_s2protocol_tracker_events(tracker_events, pid_to_slot={1: 1, 2: 2})

    with patch(
        "app.core.parser_adapter._extract_tracker_enrichment_from_mpq",
        return_value=enrichment,
    ):
        parsed = _parse_with_zephyrus(dummy_file, "f" * 64)

    assert len(parsed.unit_deaths) == 11
    gw = parsed.players[1].build_order[0]
    assert (gw.x, gw.y) == (148.0, 152.0)
    assert [(u.name, u.sec) for u in parsed.players[1].upgrades] == [("Charge", 210)]

    summary = build_deterministic_summary(parsed, perspective_slot=1, locale="en")
    # Proxy Gateway detected from merged tracker coordinates!
    assert summary.layer1_archetype.is_proxy_detected is True
    assert summary.layer1_archetype.archetype_category == "cheese"

    # Engagement includes Carrier (600) + 10 Interceptors (150) = 750 total lost value,
    # while minimap renders ONLY 1 dot (the Carrier, never the 10 Interceptors!)
    eng = summary.layer3_snowball_analysis.major_engagements[0]
    assert eng.player_lost_value == 750
    minimaps = render_engagement_minimaps(
        parsed=parsed,
        summary=summary,
        perspective_slot=1,
        locale="en",
    )
    assert len(minimaps) == 1
    assert minimaps[0].death_points_count == 1
    assert minimaps[0].player_lost_value == 750
    assert minimaps[0].top_units_lost == ["Carrier x1"]


def test_sc2reader_tier2_parity_upgrades_expansions_and_killer_filtering(
    tmp_path, monkeypatch
) -> None:
    def _mk_event(cls_name: str, **kwargs):
        cls = type(cls_name, (), {})
        obj = cls()
        for k, v in kwargs.items():
            setattr(obj, k, v)
        return obj

    p1 = SimpleNamespace(pid=1, name="TerranOne", clan_tag=None, play_race="Terran", result="Win", avg_apm=100.0, is_human=True)
    p2 = SimpleNamespace(pid=2, name="ZergTwo", clan_tag=None, play_race="Zerg", result="Loss", avg_apm=110.0, is_human=True)

    tracker_events = [
        _mk_event("UnitBornEvent", frame=0, control_pid=1, unit_id=1, unit_type_name="CommandCenter", x=25, y=25),
        _mk_event("UnitBornEvent", frame=0, control_pid=2, unit_id=2, unit_type_name="Hatchery", x=175, y=175),
        _mk_event("UnitInitEvent", frame=_gl(100), control_pid=1, unit_id=11, unit_type_name="CommandCenter", x=48, y=35),
        _mk_event("UnitDoneEvent", frame=_gl(171), unit_id=11),
        _mk_event("UpgradeCompleteEvent", frame=_gl(215), pid=1, upgrade_type_name="Stimpack"),
        # Zerg Drone morph (killing_player_id=None) -> filtered out
        _mk_event("UnitBornEvent", frame=_gl(40), control_pid=2, unit_id=21, unit_type_name="Drone", x=150, y=160),
        _mk_event("UnitDiedEvent", frame=_gl(55), unit_id=21, killing_player_id=None, x=150, y=160),
        # Opponent killed P1 SCV @ 200s & KeyTechStructure (SpawningPool) @ 350s
        _mk_event("UnitBornEvent", frame=_gl(50), control_pid=1, unit_id=12, unit_type_name="SCV", x=48, y=36),
        _mk_event("UnitDiedEvent", frame=_gl(200), unit_id=12, killing_player_id=2, x=48, y=36),
        _mk_event("UnitInitEvent", frame=_gl(60), control_pid=2, unit_id=22, unit_type_name="SpawningPool", x=168, y=170),
        _mk_event("UnitDoneEvent", frame=_gl(106), unit_id=22),
        _mk_event("UnitDiedEvent", frame=_gl(350), unit_id=22, killing_player_id=1, x=168, y=170),
        _mk_event("PlayerStatsEvent", frame=_gl(120), pid=1, workers_active_count=22, food_used=30, food_made=39),
        _mk_event("PlayerStatsEvent", frame=_gl(200), pid=1, workers_active_count=34, food_used=54, food_made=63),
    ]
    fake_replay = SimpleNamespace(
        players=[p1, p2],
        frames=_gl(480),
        game_events=[],
        tracker_events=tracker_events,
        map_name="Site Delta LE",
        release_string="5.0.17",
        date=None,
        region="eu",
    )
    monkeypatch.setitem(
        sys.modules,
        "sc2reader",
        SimpleNamespace(
            load_replay=lambda path, load_level=4: fake_replay,
            engine=SimpleNamespace(register_plugin=lambda plugin: None),
        ),
    )

    parsed = _parse_with_sc2reader(tmp_path / "t2.SC2Replay", "b" * 64)
    assert parsed.players[1].expansion_timings == {"natural": 171}
    assert [pt.active_bases for pt in parsed.players[1].timeline] == [1, 2]
    assert [(u.name, u.sec) for u in parsed.players[1].upgrades] == [("Stimpack", 215)]
    assert parsed.players[1].workers_killed_by_opp_before_5m == 1
    assert parsed.players[2].tech_structures_destroyed_by_opp == 1
    assert [(d.unit_name, d.total_cost) for d in parsed.unit_deaths] == [
        ("SCV", 50),
        ("SpawningPool", 250),
    ]


# ---------------------------------------------------------------------------
# 2. archetype_detector.py: SC2-M18, M19, B04, B08
# ---------------------------------------------------------------------------


def _make_archetype_player(
    *,
    slot: int = 1,
    race: RaceType = "Zerg",
    main_xy: tuple[float, float] = (25.0, 25.0),
    builds: list[BuildEvent] | None = None,
    workers_at_5m: int = 48,
    peak_army_early: int = 400,
    unspent_m: int = 200,
) -> PlayerTelemetry:
    tl = _build_timeline(
        duration_sec=480,
        workers_fn=lambda sec: (
            min(workers_at_5m, 12 + round((workers_at_5m - 12) * min(1.0, sec / 260.0)))
        ),
        army_fn=lambda sec: peak_army_early if 180 <= sec <= 320 else 300,
        unspent_m_fn=lambda _sec: unspent_m,
    )
    return PlayerTelemetry(
        slot_id=1 if slot == 1 else 2,
        name=f"P{slot}",
        race=race,
        main_base_xy=main_xy,
        timeline=tl,
        build_order=builds or [],
    )


def test_zerg_safety_roach_not_misclassified_as_all_in_sc2_b04() -> None:
    # Case 1: Safety Roach Warren @ 210s + 3rd Hatchery @ 305s (05:05 <= 05:30) -> macro
    z_safety_3base = _make_archetype_player(
        race="Zerg",
        workers_at_5m=46,
        builds=[
            BuildEvent(sec=52, supply=16, name="Hatchery", x=45, y=35),
            BuildEvent(sec=68, supply=18, name="SpawningPool", x=22, y=24),
            BuildEvent(sec=210, supply=38, name="RoachWarren", x=24, y=26),
            BuildEvent(sec=305, supply=54, name="Hatchery", x=65, y=50),
        ],
    )
    name1, cat1, _, _ = detect_single_archetype(z_safety_3base)
    assert cat1 == "macro"
    assert "Safety Roach" in name1

    # Case 2: 2-Base Roach Warren with late 3rd (>330s) BUT 48 Drones @ 05:00 (>41) -> macro
    z_2base_high_drones = _make_archetype_player(
        race="Zerg",
        workers_at_5m=48,
        builds=[
            BuildEvent(sec=52, supply=16, name="Hatchery", x=45, y=35),
            BuildEvent(sec=68, supply=18, name="SpawningPool", x=22, y=24),
            BuildEvent(sec=210, supply=38, name="RoachWarren", x=24, y=26),
        ],
    )
    _, cat2, _, _ = detect_single_archetype(z_2base_high_drones)
    assert cat2 == "macro"

    # Case 3: True 2-Base Roach All-in (no 3rd by 05:30 AND workers @ 05:00 == 38 <= 41) -> all_in
    z_2base_allin = _make_archetype_player(
        race="Zerg",
        workers_at_5m=38,
        builds=[
            BuildEvent(sec=52, supply=16, name="Hatchery", x=45, y=35),
            BuildEvent(sec=68, supply=18, name="SpawningPool", x=22, y=24),
            BuildEvent(sec=200, supply=36, name="RoachWarren", x=24, y=26),
        ],
    )
    _, cat3, _, _ = detect_single_archetype(z_2base_allin)
    assert cat3 == "all_in"


def test_spatial_proxy_vs_defensive_forge_cannon_sc2_m18_and_b04() -> None:
    opp = _make_archetype_player(
        slot=2,
        race="Zerg",
        main_xy=(175.0, 175.0),
        builds=[
            BuildEvent(sec=52, supply=16, name="Hatchery", x=150, y=160),
            BuildEvent(sec=65, supply=18, name="SpawningPool", x=172, y=172),
        ],
    )

    # Defensive Forge + Cannon built inside own natural (38, 35) vs Main (25, 25): d_self=16.4 <= 45
    defensive_protoss = _make_archetype_player(
        slot=1,
        race="Protoss",
        main_xy=(25.0, 25.0),
        workers_at_5m=46,
        builds=[
            BuildEvent(sec=18, supply=14, name="Pylon", x=36, y=34),
            BuildEvent(sec=45, supply=16, name="Forge", x=37, y=35),
            BuildEvent(sec=82, supply=18, name="PhotonCannon", x=38, y=35),
            BuildEvent(sec=105, supply=20, name="Nexus", x=42, y=36),
            BuildEvent(sec=120, supply=21, name="Gateway", x=35, y=33),
        ],
    )
    res_def = detect_match_archetype(defensive_protoss, opp, locale="en")
    assert res_def.archetype_category == "macro"
    assert "Cannon Rush" not in res_def.player_archetype
    assert res_def.is_proxy_detected is False

    # Offensive Cannon Rush placed outside enemy natural (152, 158): d_self=183 > 45, d_opp=28.6
    offensive_cannon = _make_archetype_player(
        slot=1,
        race="Protoss",
        main_xy=(25.0, 25.0),
        workers_at_5m=20,
        builds=[
            BuildEvent(sec=18, supply=14, name="Forge", x=26, y=28),
            BuildEvent(sec=55, supply=14, name="Pylon", x=150, y=156),
            BuildEvent(sec=85, supply=15, name="PhotonCannon", x=152, y=158),
        ],
    )
    res_off = detect_match_archetype(offensive_cannon, opp, locale="en")
    assert res_off.archetype_category == "cheese"
    assert res_off.player_archetype == "Cannon Rush Cheese"
    assert res_off.is_proxy_detected is True


def test_worker_cut_allin_vs_reactive_defense_0_78x_relaxation_sc2_m19_and_b08() -> None:
    peaceful_toss = _make_archetype_player(
        slot=2,
        race="Protoss",
        main_xy=(175.0, 175.0),
        workers_at_5m=48,
        builds=[
            BuildEvent(sec=18, supply=14, name="Pylon", x=170, y=170),
            BuildEvent(sec=38, supply=16, name="Gateway", x=168, y=168),
            BuildEvent(sec=98, supply=20, name="Nexus", x=150, y=160),
        ],
    )
    # 19-Drone Hatch-First Speedling Flood against peaceful macro opponent -> Worker-Cut All-in
    ling_flood_zerg = _make_archetype_player(
        slot=1,
        race="Zerg",
        main_xy=(25.0, 25.0),
        workers_at_5m=19,
        peak_army_early=1350,
        unspent_m=160,
        builds=[
            BuildEvent(sec=52, supply=16, name="Hatchery", x=45, y=35),
            BuildEvent(sec=72, supply=18, name="SpawningPool", x=24, y=26),
        ],
    )
    res_allin = detect_match_archetype(ling_flood_zerg, peaceful_toss, locale="en")
    assert res_allin.archetype_category == "all_in"
    assert "Worker-Cut All-in" in res_allin.player_archetype

    # Now flip perspective: Terran cuts workers to 34 @ 05:00 while defending Zerg 12-Pool Cheese!
    cheese_zerg = _make_archetype_player(
        slot=2,
        race="Zerg",
        main_xy=(175.0, 175.0),
        workers_at_5m=19,
        builds=[BuildEvent(sec=21, supply=12, name="SpawningPool", x=172, y=172)],
    )
    defender_terran = _make_archetype_player(
        slot=1,
        race="Terran",
        main_xy=(25.0, 25.0),
        workers_at_5m=34,
        peak_army_early=1100,
        builds=[
            BuildEvent(sec=18, supply=14, name="SupplyDepot", x=30, y=30),
            BuildEvent(sec=40, supply=16, name="Barracks", x=32, y=30),
            BuildEvent(sec=110, supply=20, name="CommandCenter", x=28, y=26),
        ],
    )
    replay = ParsedReplayData(
        replay_hash="d" * 64,
        parser_engine="synthetic",
        map_name="Alcyone LE",
        duration_sec=480,
        matchup="TvZ",
        players={1: defender_terran, 2: cheese_zerg},
        unit_deaths=[],
    )
    summary = build_deterministic_summary(
        replay, perspective_slot=1, target_league_override="Diamond", locale="vi"
    )
    assert summary.layer1_archetype.archetype_category == "reactive_defense"
    # Diamond Terran base 5m target is 44.0 -> relaxed by 0.78x = 34.3 (34 SCVs is on_target!)
    w5_delta = summary.layer2_benchmark_comparison.metrics["workers_at_5m"]
    assert w5_delta.target == round(44.0 * 0.78, 1)
    assert w5_delta.status == "on_target"

    # Also triggers reactive_defense when opponent macro-harasses and kills >= 4 workers before 04:30
    harass_deaths = [
        UnitDeathRecord(sec=210 + i, owner_slot=1, unit_name="SCV", mineral_cost=50, gas_cost=0)
        for i in range(4)
    ]
    res_harass_def = detect_match_archetype(
        defender_terran, peaceful_toss, locale="en", unit_deaths=harass_deaths
    )
    assert res_harass_def.archetype_category == "reactive_defense"


# ---------------------------------------------------------------------------
# 3. snowball_tracer.py & pipeline.py: SC2-B01, B02, B05, B10
# ---------------------------------------------------------------------------


def test_spatiotemporal_clustering_separates_multiprong_and_weights_workers_1_5x() -> None:
    p1 = _make_archetype_player(slot=1, race="Terran")
    p2 = _make_archetype_player(slot=2, race="Protoss", main_xy=(175.0, 175.0))

    # Interleaved simultaneous deaths at t=400..405s:
    # Front A (TOP_LEFT: x=22, y=180): P1 drop kills 16 Probes (16 * 75 = 1200) while losing 4 Marines (200) -> 6.0x
    # Front B (BOTTOM_RIGHT: x=180, y=22): Main army clash (P1 loses 800, P2 loses 800) -> 1.0x
    deaths: list[UnitDeathRecord] = []
    for i in range(16):
        deaths.append(
            UnitDeathRecord(
                sec=400 + (i % 5),
                owner_slot=2,
                unit_name="Probe",
                mineral_cost=50,
                gas_cost=0,
                x=22.0,
                y=180.0,
            )
        )
    for i in range(4):
        deaths.append(
            UnitDeathRecord(
                sec=401 + i,
                owner_slot=1,
                unit_name="Marine",
                mineral_cost=50,
                gas_cost=0,
                x=24.0,
                y=178.0,
            )
        )
    for i in range(8):
        deaths.append(
            UnitDeathRecord(
                sec=400 + (i % 6),
                owner_slot=1,
                unit_name="Marauder",
                mineral_cost=100,
                gas_cost=0,
                x=180.0,
                y=22.0,
            )
        )
        deaths.append(
            UnitDeathRecord(
                sec=400 + (i % 6),
                owner_slot=2,
                unit_name="Zealot",
                mineral_cost=100,
                gas_cost=0,
                x=178.0,
                y=24.0,
            )
        )

    snowball = trace_snowball_causes(
        player=p1,
        opponent=p2,
        archetype_category="macro",
        unit_deaths=deaths,
        locale="en",
    )
    assert len(snowball.major_engagements) == 2
    locations = {e.location_hint: e for e in snowball.major_engagements}
    assert "CENTER" not in locations
    assert "TOP_LEFT" in locations and "BOTTOM_RIGHT" in locations

    drop_eng = locations["TOP_LEFT"]
    assert drop_eng.opponent_lost_value == 1200  # 16 Probes * 75 (1.5x economic weight)
    assert drop_eng.player_lost_value == 200
    assert drop_eng.trade_ratio == 6.0
    assert drop_eng.is_multi_prong is True
    assert locations["BOTTOM_RIGHT"].is_multi_prong is True


def test_resource_float_spike_duration_and_zerg_tech_switch_exemption_sc2_b01() -> None:
    # 1. Terran 10s transient float (<20s) -> ignored; 20s float -> flagged
    terran_10s = PlayerTelemetry(
        slot_id=1,
        name="T10",
        race="Terran",
        timeline=_build_timeline(
            unspent_m_fn=lambda sec: 750 if sec == 200 else 200,
        ),
    )
    assert _detect_resource_float_spike(terran_10s) is None

    terran_20s = PlayerTelemetry(
        slot_id=1,
        name="T20",
        race="Terran",
        timeline=_build_timeline(
            unspent_m_fn=lambda sec: 750 if sec in (200, 210) else 200,
        ),
    )
    fault_t20 = _detect_resource_float_spike(terran_20s)
    assert fault_t20 is not None and fault_t20.duration_sec == 20

    # 2. Zerg 20s float (<30s) -> ignored
    zerg_20s = PlayerTelemetry(
        slot_id=1,
        name="Z20",
        race="Zerg",
        timeline=_build_timeline(
            unspent_m_fn=lambda sec: 780 if sec in (200, 210) else 200,
        ),
    )
    assert _detect_resource_float_spike(zerg_20s) is None

    # 3. Zerg 30s Larva Tech Switch bank (900m + 600g = 1500) followed by >=55% dump to 300 total -> exempted!
    zerg_tech_switch = PlayerTelemetry(
        slot_id=1,
        name="ZSwitch",
        race="Zerg",
        timeline=_build_timeline(
            unspent_m_fn=lambda sec: 900 if sec in (210, 220, 230) else 200,
            unspent_g_fn=lambda sec: 600 if sec in (210, 220, 230) else 100,
        ),
    )
    assert _detect_resource_float_spike(zerg_tech_switch) is None

    # 4. Zerg sustained 60s float without tech-switch dump -> flagged!
    zerg_sloppy = PlayerTelemetry(
        slot_id=1,
        name="ZSloppy",
        race="Zerg",
        timeline=_build_timeline(
            unspent_m_fn=lambda sec: 950 if 200 <= sec <= 260 else 550,
            unspent_g_fn=lambda _sec: 150,
        ),
    )
    fault_z = _detect_resource_float_spike(zerg_sloppy)
    assert fault_z is not None and fault_z.start_sec == 200


def test_worker_idle_gap_separates_zerg_larva_from_tp_multibase_duty_sc2_b02() -> None:
    # 1. Zerg 24s gap (<28s) -> normal Larva cycle, NOT flagged
    zerg_normal = PlayerTelemetry(
        slot_id=1,
        name="ZBatch",
        race="Zerg",
        timeline=_build_timeline(),
        worker_production_timestamps=[20, 22, 46, 48, 72, 96, 120, 144],
    )
    assert _detect_worker_idle_gap(zerg_normal, "macro") is None

    # 2. Zerg 34s pause during defensive Zergling/Roach wave (+300 army, low float) -> NOT flagged
    zerg_def_wave = PlayerTelemetry(
        slot_id=1,
        name="ZDef",
        race="Zerg",
        timeline=_build_timeline(
            army_fn=lambda sec: 200 if sec <= 150 else 550,
            unspent_m_fn=lambda _sec: 180,
        ),
        worker_production_timestamps=[20, 40, 60, 80, 100, 120, 145, 179, 195],
    )
    assert _detect_worker_idle_gap(zerg_def_wave, "macro") is None

    # 3. Protoss on 2 completed bases (Natural done @ 150s) queuing only 1 Probe every 13s
    # (every pairwise gap is 13s <= 15s, yet 2nd Nexus is 100% idle!) -> MUST BE FLAGGED!
    protoss_single_queue_on_2base = PlayerTelemetry(
        slot_id=1,
        name="PIdleNexus",
        race="Protoss",
        expansion_timings={"natural": 140},
        timeline=_build_timeline(
            workers_fn=lambda sec: min(38, 12 + sec // 13),
            active_bases_fn=lambda sec: 2 if sec >= 140 else 1,
        ),
        worker_production_timestamps=list(range(20, 320, 13)),
    )
    tp_fault = _detect_worker_idle_gap(protoss_single_queue_on_2base, "macro", locale="en")
    assert tp_fault is not None
    assert tp_fault.fault_type == "WORKER_IDLE_GAP"
    assert tp_fault.details["active_townhalls"] == 2


def test_harass_defense_breach_replaces_worker_idle_blame_sc2_b10() -> None:
    # Diamond Terran (target 44 SCVs @ 05:00): produced 43 effective SCVs, lost 12 to Oracle harass
    # before 05:00 -> 31 active SCVs @ 05:00 (31 < 44, killed=12 >= 6, 31+12=43 >= 0.88*44=38.72)
    terran = _make_archetype_player(
        slot=1,
        race="Terran",
        workers_at_5m=31,
        builds=[
            BuildEvent(sec=18, supply=14, name="SupplyDepot", x=30, y=30),
            BuildEvent(sec=41, supply=16, name="Barracks", x=32, y=30),
            BuildEvent(sec=105, supply=20, name="CommandCenter", x=45, y=35),
            BuildEvent(sec=145, supply=24, name="Factory", x=28, y=32),
            BuildEvent(sec=190, supply=32, name="Starport", x=26, y=32),
        ],
    )
    protoss_opp = _make_archetype_player(
        slot=2,
        race="Protoss",
        main_xy=(175.0, 175.0),
        workers_at_5m=49,
        builds=[
            BuildEvent(sec=18, supply=14, name="Pylon", x=170, y=170),
            BuildEvent(sec=38, supply=16, name="Gateway", x=168, y=168),
            BuildEvent(sec=98, supply=20, name="Nexus", x=150, y=160),
            BuildEvent(sec=155, supply=26, name="Stargate", x=176, y=172),
        ],
    )
    # 12 SCVs killed at 04:35..04:46 (275s..286s — after 04:30 so opening remains Macro, before 05:00)
    oracle_kills = [
        UnitDeathRecord(sec=275 + i, owner_slot=1, unit_name="SCV", mineral_cost=50, gas_cost=0, x=45, y=36)
        for i in range(12)
    ]

    replay = ParsedReplayData(
        replay_hash="e" * 64,
        parser_engine="synthetic",
        map_name="Alcyone LE",
        duration_sec=540,
        matchup="TvP",
        players={1: terran, 2: protoss_opp},
        unit_deaths=oracle_kills,
    )
    summary = build_deterministic_summary(
        replay, perspective_slot=1, target_league_override="Diamond", locale="en"
    )

    assert summary.layer3_snowball_analysis.harass_defense_breach is True
    assert "HARASS_DEFENSE_BREACH" in summary.layer3_snowball_analysis.diagnostic_flags
    assert summary.harass_damage is not None
    assert summary.harass_damage.harass_defense_breach is True
    assert summary.harass_damage.workers_killed_by_opp_before_5m == 12
    assert summary.harass_damage.effective_workers_produced_5m == 43

    fault_types = [f.fault_type for f in summary.layer3_snowball_analysis.earliest_root_faults]
    assert "HARASS_DEFENSE_BREACH" in fault_types
    assert "WORKER_IDLE_GAP" not in fault_types
    breach_fault = next(
        f
        for f in summary.layer3_snowball_analysis.earliest_root_faults
        if f.fault_type == "HARASS_DEFENSE_BREACH"
    )
    assert "Missile Turret" in breach_fault.context
