"""Tests locking SC2 Faster time (22.4 loops/s), APM, supply interpolation, E1<E2 & 14-Depot guard."""

from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.analytics.pipeline import build_deterministic_summary
from app.analytics.snowball_tracer import _detect_early_supply_block, trace_snowball_causes
from app.core.extractor import SC2_LOOPS_PER_REAL_SEC, loops_to_sec
from app.core.parser_adapter import (
    ReplayParseError,
    _compute_apm_from_game_events,
    _event_frame_to_faster_sec,
    fill_missing_build_supplies,
    parse_sc2_replay,
    resolve_perspective_slot,
)
from app.schemas.telemetry import (
    BuildEvent,
    PlayerTelemetry,
    SupplyBlockInterval,
    TelemetryPoint,
    UnitDeathRecord,
)
from tests.test_pipeline import _make_sample_tvz_macro_replay


def test_faster_speed_conversion_uses_22_4_never_16():
    assert SC2_LOOPS_PER_REAL_SEC == 22.4
    assert loops_to_sec(13440) == 600
    assert loops_to_sec(6720) == 300
    assert loops_to_sec(112) == 5
    assert loops_to_sec(0) == 0


def test_sc2reader_event_helper_ignores_normal_speed_second():
    fake_sc2reader_event = SimpleNamespace(frame=6720, second=420)
    assert _event_frame_to_faster_sec(fake_sc2reader_event) == 300


def test_sc2reader_apm_computed_from_game_events():
    class BasicCommandEvent:
        def __init__(self, pid: int, frame: int) -> None:
            self.pid = pid
            self.frame = frame

    # 300 actions over 120 real-time seconds (2 min) => 150.0 APM
    events = [BasicCommandEvent(pid=1, frame=i * 8) for i in range(300)]
    avg_apm, buckets = _compute_apm_from_game_events(events, {1: 1, 2: 2}, duration_sec=120)
    assert avg_apm[1] == 150.0
    assert avg_apm[2] == 0.0
    assert sum(buckets[1].values()) == 300


def test_build_order_supply_interpolation_replaces_zeroes():
    timeline = [
        TelemetryPoint(sec=0, supply_used=12, supply_cap=15),
        TelemetryPoint(sec=20, supply_used=14, supply_cap=15),
        TelemetryPoint(sec=40, supply_used=16, supply_cap=23),
        TelemetryPoint(sec=60, supply_used=18, supply_cap=23),
    ]
    raw_builds = [
        BuildEvent(sec=20, supply=0, name="SupplyDepot"),
        BuildEvent(sec=42, supply=0, name="Barracks"),
        BuildEvent(sec=50, supply=0, name="Refinery"),
    ]
    filled = fill_missing_build_supplies(raw_builds, timeline)
    assert filled[0].supply == 14
    assert filled[1].supply == 16
    assert filled[2].supply == 17


def test_opening_14_depot_in_progress_not_flagged_as_early_supply_block():
    player = PlayerTelemetry(
        slot_id=1,
        name="TLOU",
        race="Terran",
        build_order=[
            BuildEvent(sec=20, supply=14, name="SupplyDepot"),  # finishes at 41s
            BuildEvent(sec=42, supply=16, name="Barracks"),
        ],
        supply_blocks=[
            # Normal 14-Depot opening touch (29s..43s) while depot from 20s is finishing -> IGNORE
            SupplyBlockInterval(start_sec=29, end_sec=43),
        ],
    )
    assert _detect_early_supply_block(player) is None

    # Genuine un-covered supply block later at 150s..175s -> MUST BE FLAGGED
    player.supply_blocks.append(SupplyBlockInterval(start_sec=150, end_sec=175))
    fault = _detect_early_supply_block(player)
    assert fault is not None
    assert fault.start_sec == 150
    assert fault.duration_sec == 25


def test_major_engagements_sorted_chronologically_e1_before_e2_and_positive_highlights():
    replay = _make_sample_tvz_macro_replay()
    # Two fights: earlier smaller fight (283s, high trade_ratio 1.5) & later bigger fight (455s)
    replay.unit_deaths = [
        # Fight 1 at 283s: P1 loses 900, P2 loses 1350 -> trade_ratio 1.5
        *[UnitDeathRecord(sec=283, owner_slot=1, unit_name="Reaper", mineral_cost=50, gas_cost=50, x=40, y=40) for _ in range(9)],
        *[UnitDeathRecord(sec=285, owner_slot=2, unit_name="Roach", mineral_cost=75, gas_cost=25, x=42, y=42) for _ in range(13)],
        UnitDeathRecord(sec=286, owner_slot=2, unit_name="Zergling", mineral_cost=50, gas_cost=0, x=42, y=42),
        # Fight 2 at 455s: P1 loses 1300, P2 loses 750 -> bigger total loss, later in game
        *[UnitDeathRecord(sec=455, owner_slot=1, unit_name="Marine", mineral_cost=50, gas_cost=0, x=45, y=45) for _ in range(26)],
        *[UnitDeathRecord(sec=457, owner_slot=2, unit_name="Baneling", mineral_cost=50, gas_cost=25, x=46, y=46) for _ in range(10)],
    ]

    snowball = trace_snowball_causes(
        player=replay.players[1],
        opponent=replay.players[2],
        archetype_category="timing_attack",
        unit_deaths=replay.unit_deaths,
    )
    assert len(snowball.major_engagements) == 2
    assert snowball.major_engagements[0].engagement_id == "E1"
    assert snowball.major_engagements[1].engagement_id == "E2"
    assert snowball.major_engagements[0].start_sec < snowball.major_engagements[1].start_sec

    # Positive highlights should capture the 1.5x trade at E1
    summary = build_deterministic_summary(replay, perspective_slot=1)
    assert any(h.category == "engagement" and "E1" in h.metric_or_timestamp for h in summary.positive_highlights)


def test_resolve_perspective_slot_by_player_name():
    replay = _make_sample_tvz_macro_replay()
    replay.players[1].name = "<TZP>KuroSC2"
    replay.players[2].name = "ZerglingRush"

    assert resolve_perspective_slot(replay, player_name="kurosc2") == 1
    assert resolve_perspective_slot(replay, player_name="ZerglingRush") == 2
    assert resolve_perspective_slot(replay, player_name="zergling") == 2
    assert resolve_perspective_slot(replay, player_name=None, slot=2) == 2

    with pytest.raises(ReplayParseError) as exc_info:
        resolve_perspective_slot(replay, player_name="NonExistentPlayer")
    assert exc_info.value.code == "PLAYER_NOT_FOUND"


def test_3_tier_parser_fallback_reaches_s2protocol(tmp_path):
    dummy_replay = tmp_path / "patch_5_0_17_test.SC2Replay"
    dummy_replay.write_bytes(b"MPQ\x1a" + b"\x00" * 1024)

    expected = _make_sample_tvz_macro_replay()
    expected.parser_engine = "s2protocol"

    with (
        patch("app.core.parser_adapter._parse_with_zephyrus", side_effect=RuntimeError("zephyrus patch break")),
        patch("app.core.parser_adapter._parse_with_sc2reader", side_effect=KeyError("sc2reader unknown unit")),
        patch("app.core.parser_adapter._parse_with_s2protocol", return_value=expected) as mock_s2p,
    ):
        result = parse_sc2_replay(dummy_replay)

    assert mock_s2p.called
    assert result.parser_engine == "s2protocol"
