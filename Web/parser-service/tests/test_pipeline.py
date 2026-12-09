"""Unit & integration tests for the 3-Layer Deterministic SC2 Analytics Pipeline."""

from app.analytics.archetype_detector import detect_single_archetype
from app.analytics.benchmark_loader import infer_next_target_league
from app.analytics.pipeline import build_deterministic_summary
from app.core.extractor import calculate_spending_quotient
from app.schemas.telemetry import (
    BuildEvent,
    ParsedReplayData,
    PlayerTelemetry,
    SupplyBlockInterval,
    TelemetryPoint,
    UnitDeathRecord,
)


def _make_sample_tvz_macro_replay() -> ParsedReplayData:
    """Synthetic realistic TvZ Diamond 3 macro replay with clear early mistakes & late cliff."""
    p1_timeline: list[TelemetryPoint] = []
    p2_timeline: list[TelemetryPoint] = []

    for sec in range(0, 650, 10):
        # P1 Terran: stagnates workers around 210s-250s, floats minerals around 310s-360s, loses army at 410s
        if sec < 210:
            workers_p1 = min(30, 12 + sec // 12)
        elif sec <= 250:
            workers_p1 = 29  # idle gap
        else:
            workers_p1 = min(50, 29 + (sec - 250) // 18)

        unspent_m = 1050 if 310 <= sec <= 360 else (380 if sec >= 120 else 150)
        army_p1 = 2500 if 380 <= sec <= 410 else (850 if 420 <= sec <= 450 else max(0, sec * 4))
        army_p2 = 3600 if 380 <= sec <= 410 else (3000 if 420 <= sec <= 450 else max(0, sec * 5))

        p1_timeline.append(
            TelemetryPoint(
                sec=sec,
                workers=workers_p1,
                army_value_minerals=int(army_p1 * 0.7),
                army_value_gas=int(army_p1 * 0.3),
                unspent_minerals=unspent_m,
                unspent_gas=220 if sec >= 240 else 40,
                collection_rate_minerals=1400.0 if sec >= 180 else 750.0,
                collection_rate_gas=350.0 if sec >= 180 else 100.0,
                supply_used=min(120, 12 + sec // 5),
                supply_cap=min(130, 15 + sec // 5),
                apm=145.0,
            )
        )
        p2_timeline.append(
            TelemetryPoint(
                sec=sec,
                workers=min(66, 12 + sec // 9),
                army_value_minerals=int(army_p2 * 0.7),
                army_value_gas=int(army_p2 * 0.3),
                unspent_minerals=260,
                unspent_gas=120,
                collection_rate_minerals=1750.0 if sec >= 180 else 800.0,
                collection_rate_gas=400.0 if sec >= 180 else 100.0,
                supply_used=min(150, 12 + sec // 4),
                supply_cap=min(160, 14 + sec // 4),
                apm=175.0,
            )
        )

    p1 = PlayerTelemetry(
        slot_id=1,
        name="KuroSC2",
        race="Terran",
        result="Loss",
        mmr=3420,
        league="Diamond 3",
        apm=145.0,
        spending_quotient=64,
        macro_mechanic_efficiency_pct=66.0,
        timeline=p1_timeline,
        build_order=[
            BuildEvent(sec=17, supply=14, name="SupplyDepot"),
            BuildEvent(sec=41, supply=16, name="Barracks"),
            BuildEvent(sec=46, supply=16, name="Refinery"),
            BuildEvent(sec=106, supply=20, name="CommandCenter"),
            BuildEvent(sec=134, supply=22, name="Factory"),
            BuildEvent(sec=195, supply=33, name="Starport"),
        ],
        supply_blocks=[
            SupplyBlockInterval(start_sec=165, end_sec=189),
            SupplyBlockInterval(start_sec=280, end_sec=302),
        ],
        worker_production_timestamps=[20, 32, 44, 56, 68, 80, 92, 104, 120, 132, 144, 160, 192, 212, 249, 261, 273],
    )
    p2 = PlayerTelemetry(
        slot_id=2,
        name="ZerglingRush",
        race="Zerg",
        result="Win",
        mmr=3480,
        league="Diamond 3",
        apm=175.0,
        spending_quotient=78,
        timeline=p2_timeline,
        build_order=[
            BuildEvent(sec=52, supply=16, name="Hatchery"),
            BuildEvent(sec=64, supply=18, name="SpawningPool"),
            BuildEvent(sec=190, supply=32, name="Hatchery"),
        ],
    )

    deaths = [
        UnitDeathRecord(sec=412, owner_slot=1, unit_name="Marine", mineral_cost=50, gas_cost=0, x=92, y=98)
        for _ in range(16)
    ] + [
        UnitDeathRecord(sec=415, owner_slot=1, unit_name="Medivac", mineral_cost=100, gas_cost=100, x=95, y=100),
        UnitDeathRecord(sec=416, owner_slot=1, unit_name="SiegeTank", mineral_cost=150, gas_cost=125, x=90, y=96),
        UnitDeathRecord(sec=418, owner_slot=1, unit_name="Hellion", mineral_cost=100, gas_cost=0, x=94, y=99),
        UnitDeathRecord(sec=414, owner_slot=2, unit_name="Baneling", mineral_cost=50, gas_cost=25, x=93, y=99),
        UnitDeathRecord(sec=415, owner_slot=2, unit_name="Zergling", mineral_cost=25, gas_cost=0, x=93, y=99),
    ]

    return ParsedReplayData(
        replay_hash="a" * 64,
        parser_engine="synthetic",
        map_name="Alcyone LE",
        game_version="5.0.17.98745",
        duration_sec=640,
        matchup="TvZ",
        players={1: p1, 2: p2},
        unit_deaths=deaths,
    )


def test_spending_quotient_formula():
    # Master/GM full-game average (1500 avg income, 450 avg unspent) -> SQ ~98
    assert 90 <= calculate_spending_quotient(1500, 450) <= 105
    # Diamond average (1200 avg income, 600 avg unspent) -> SQ ~74
    assert 68 <= calculate_spending_quotient(1200, 600) <= 80
    # Silver/Gold average (950 avg income, 1000 avg unspent) -> SQ ~44
    assert 35 <= calculate_spending_quotient(950, 1000) <= 55
    assert calculate_spending_quotient(0, 500) == 0


def test_archetype_detector_covers_macro_allin_and_cheese():
    # Terran 3-Barracks 1-Base All-in
    rax_allin = PlayerTelemetry(
        slot_id=1,
        name="BioRusher",
        race="Terran",
        build_order=[
            BuildEvent(sec=18, supply=14, name="SupplyDepot"),
            BuildEvent(sec=40, supply=16, name="Barracks"),
            BuildEvent(sec=68, supply=18, name="Barracks"),
            BuildEvent(sec=95, supply=20, name="Barracks"),
        ],
    )
    name, cat, conf, _ = detect_single_archetype(rax_allin)
    assert "3-Barracks" in name
    assert cat == "all_in"
    assert conf >= 0.85

    # Zerg 12-Pool Cheese
    zerg_cheese = PlayerTelemetry(
        slot_id=1,
        name="CheeseZ",
        race="Zerg",
        build_order=[BuildEvent(sec=22, supply=12, name="SpawningPool")],
    )
    z_name, z_cat, _, _ = detect_single_archetype(zerg_cheese)
    assert "12-Pool" in z_name
    assert z_cat == "cheese"

    # Protoss Gate-Nexus Stargate Macro
    toss_macro = PlayerTelemetry(
        slot_id=1,
        name="SkyToss",
        race="Protoss",
        build_order=[
            BuildEvent(sec=18, supply=14, name="Pylon"),
            BuildEvent(sec=38, supply=16, name="Gateway"),
            BuildEvent(sec=98, supply=20, name="Nexus"),
            BuildEvent(sec=170, supply=28, name="Stargate"),
        ],
    )
    p_name, p_cat, _, _ = detect_single_archetype(toss_macro)
    assert "Stargate Macro" in p_name
    assert p_cat == "macro"


def test_all_in_archetype_does_not_penalize_low_macro_workers():
    # A 3-Rax 1-Base All-in player has 22 SCVs at 05:00 — should be ON TARGET, not punished!
    replay = _make_sample_tvz_macro_replay()
    p1 = replay.players[1]
    p1.build_order = [
        BuildEvent(sec=18, supply=14, name="SupplyDepot"),
        BuildEvent(sec=40, supply=16, name="Barracks"),
        BuildEvent(sec=70, supply=18, name="Barracks"),
        BuildEvent(sec=100, supply=20, name="Barracks"),
    ]
    for pt in p1.timeline:
        pt.workers = min(22, 12 + pt.sec // 12)

    summary = build_deterministic_summary(replay, perspective_slot=1, target_league_override="Diamond")
    assert summary.layer1_archetype.archetype_category == "all_in"
    # Macro Diamond target is 44; 0.5x multiplier for all_in => 22.0 target
    assert summary.layer2_benchmark_comparison.metrics["workers_at_5m"].target == 22.0
    assert summary.layer2_benchmark_comparison.metrics["workers_at_5m"].status == "on_target"
    # workers_at_7m should not even be evaluated for all_in
    assert "workers_at_7m" not in summary.layer2_benchmark_comparison.metrics


def test_full_3_layer_pipeline_and_compact_json_budget():
    replay = _make_sample_tvz_macro_replay()
    summary = build_deterministic_summary(replay, perspective_slot=1)

    # Layer 1
    assert summary.layer1_archetype.player_archetype == "1-1-1 Reaper Fast Expand"
    assert summary.layer1_archetype.opponent_archetype == "Hatch First 3-Base Macro"

    # Layer 2 (Diamond 3 -> next league Master)
    assert infer_next_target_league("Diamond 3") == "Master"
    assert summary.layer2_benchmark_comparison.target_league == "Master"
    assert summary.layer2_benchmark_comparison.metrics["supply_block_before_6m_sec"].actual == 46.0

    # Layer 3 chronological Early-First ordering (F1 @ 165s -> F2 @ 212s -> F3 @ 310s)
    faults = summary.layer3_snowball_analysis.earliest_root_faults
    assert len(faults) == 3
    assert [f.fault_id for f in faults] == ["F1", "F2", "F3"]
    assert faults[0].fault_type == "EARLY_SUPPLY_BLOCK"
    assert faults[0].start_sec == 165
    assert faults[1].fault_type == "WORKER_IDLE_GAP"
    assert faults[1].start_sec == 212
    assert faults[2].fault_type == "RESOURCE_FLOAT_SPIKE"
    assert faults[2].start_sec == 310

    # Major engagement detected accurately from UnitDeathRecord cluster
    engagements = summary.layer3_snowball_analysis.major_engagements
    assert len(engagements) == 1
    assert engagements[0].player_lost_value == 1375
    assert engagements[0].key_units_lost["Marine"] == 16

    # Deterministic 3-way performance rank equivalent (v2.0: Overall = Avg(Macro, Micro))
    perf = summary.estimated_performance_rank
    valid_tiers = {"Bronze", "Silver", "Gold", "Platinum", "Diamond", "Master", "Grandmaster"}
    assert summary.schema_version == "2.0"
    assert perf.tier in valid_tiers
    assert perf.overall_rank.tier in valid_tiers
    assert perf.macro_rank.tier in valid_tiers
    assert perf.micro_rank.tier in valid_tiers
    assert 0.5 <= perf.confidence <= 1.0
    assert 0 <= perf.macro_score <= 100
    assert 0 <= perf.micro_score <= 100
    assert perf.overall_score == round((perf.macro_score + perf.micro_score) / 2)
    assert perf.score_index == float(perf.overall_score)
    assert perf.overall_rank.display_label == perf.display_label
    assert perf.macro_rank.reason != perf.micro_rank.reason
    # Default locale="vi" produces 100% Vietnamese rationale (never hardcoded English)
    assert "Tổng hợp từ Macro" in perf.overall_rank.reason
    assert "Kinh tế đạt" in perf.macro_rank.reason
    assert "Điều quân" in perf.micro_rank.reason
    assert "Single-match performance" not in perf.reason
    assert "Economy rated" not in perf.macro_rank.reason
    assert "Army control" not in perf.micro_rank.reason

    # English locale outputs English rationale for all 3 ranks
    summary_en = build_deterministic_summary(replay, perspective_slot=1, locale="en")
    perf_en = summary_en.estimated_performance_rank
    assert perf_en.overall_score == round((perf_en.macro_score + perf_en.micro_score) / 2)
    assert perf_en.macro_rank.reason != perf_en.micro_rank.reason
    assert "Combined from Macro" in perf_en.overall_rank.reason
    assert "Economy rated" in perf_en.macro_rank.reason
    assert "Army control" in perf_en.micro_rank.reason

    # Compact payload stays well under 8 KB ceiling
    serialized_bytes = len(summary.model_dump_json().encode("utf-8"))
    assert 1000 <= serialized_bytes <= 8192
