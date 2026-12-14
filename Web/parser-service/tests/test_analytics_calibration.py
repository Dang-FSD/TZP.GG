"""Calibration v2 verification suite (`tests/test_analytics_calibration.py`).

Verifies all 7 mandatory LotV (12-worker, Faster 22.4 loops/s) calibration guarantees:
1. Opening Grace Window (`< 01:15` / `cap <= 15` 14-Depot/Pylon/Overlord touch -> 0 penalty).
2. Max Supply 200/200 Exclusion (3 min at 200/200 with 3000 mineral bank -> 0 SB & 0 SQ drop).
3. 2-Base Timing vs Sloppy Macro (both 41 SCV @ 07:00, crisp SQ 98 vs sloppy SQ 76 / 900 float).
4. Harass Resilience (steady worker cadence + 6 workers killed @ 04:30 vs 1-min forgotten macro).
5. Micro Sample-Size Bayesian Damping & Lanchester Army-Advantage Adjustment.
6. Strict Monotonicity & League Alignment (Bronze -> GM across Terran, Zerg, and Protoss).
7. Full DTO Backward Compatibility with `Web/server` & legacy MongoDB documents.
"""

from __future__ import annotations

import json

import pytest

from app.analytics.archetype_detector import detect_macro_archetype
from app.analytics.benchmark_loader import estimate_performance_rank
from app.analytics.pipeline import build_deterministic_summary
from app.core.extractor import (
    compute_player_spending_quotient,
    reconstruct_supply_blocks_1s,
    total_supply_block_sec,
)
from app.schemas.summary import DeterministicSummary, MajorEngagement
from app.schemas.telemetry import (
    BuildEvent,
    ParsedReplayData,
    PlayerTelemetry,
    RaceType,
    SupplyBlockInterval,
    TelemetryPoint,
    UnitDeathRecord,
)


def _make_calibrated_timeline(
    *,
    duration_sec: int,
    w5: int,
    w7: int,
    unspent_m: int,
    unspent_g: int = 90,
    income_m: float = 1650.0,
    income_g: float = 420.0,
    active_bases_at_7m: int = 3,
    apm: float = 170.0,
) -> list[TelemetryPoint]:
    pts: list[TelemetryPoint] = []
    for sec in range(0, duration_sec + 1, 10):
        if sec <= 300:
            workers = max(12, round(12 + (w5 - 12) * (sec / 300.0)))
        elif sec <= 420:
            workers = round(w5 + (w7 - w5) * ((sec - 300.0) / 120.0))
        else:
            workers = w7

        bases = 1 if sec < 155 else (2 if sec < 370 else active_bases_at_7m)
        army_total = max(0, (sec - 80) * 6)
        su = min(182, 12 + sec // 4)
        sc = min(200, su + 12)
        pts.append(
            TelemetryPoint(
                sec=sec,
                workers=workers,
                army_value_minerals=int(army_total * 0.72),
                army_value_gas=int(army_total * 0.28),
                unspent_minerals=unspent_m if sec >= 60 else 80,
                unspent_gas=unspent_g if sec >= 90 else 20,
                collection_rate_minerals=income_m if sec >= 120 else 760.0,
                collection_rate_gas=income_g if sec >= 120 else 120.0,
                supply_used=su,
                supply_cap=sc,
                apm=0.0 if sec < 20 else apm,
                active_bases=bases,
            )
        )
    return pts


# ---------------------------------------------------------------------------
# Test 1: Opening Grace Window (< 01:15 / supply_cap <= 15)
# ---------------------------------------------------------------------------


def test_1_opening_grace_window_15_of_15_incur_zero_macro_penalty() -> None:
    """Touching 15/15 during 00:28-00:35 yields penalizedSupplyBlock == 0 and zero score drop."""
    # Verify 1-second checkpoint reconstruction directly
    checkpoints = [
        (0, 12.0, 15.0),
        (7, 13.0, 15.0),
        (14, 13.0, 15.0),
        (21, 14.0, 15.0),
        (28, 15.0, 15.0),
        (35, 15.0, 15.0),
        (42, 16.0, 23.0),
        (49, 17.0, 23.0),
    ]
    # SupplyDepot completes at exact 35s (+8 cap)
    raw_blocks, pen_blocks, weighted_sec = reconstruct_supply_blocks_1s(
        checkpoints=checkpoints,
        cap_deltas={35: 8.0},
        used_deltas={24: 1.0},
        duration_sec=540,
        build_order=[BuildEvent(sec=14, completed_sec=35, supply=14, name="SupplyDepot")],
    )
    assert total_supply_block_sec(raw_blocks) > 0
    assert pen_blocks == []
    assert total_supply_block_sec(pen_blocks) == 0
    assert weighted_sec == 0.0

    # Verify Macro score equality between 00:28-00:35 opening touch and 0 raw blocks
    base_tl = _make_calibrated_timeline(
        duration_sec=540, w5=40, w7=58, unspent_m=220, income_m=1750.0
    )
    opp = PlayerTelemetry(
        slot_id=2,
        name="Opp",
        race="Zerg",
        result="Loss",
        apm=165.0,
        spending_quotient=95,
        timeline=base_tl,
    )
    player_with_opening_touch = PlayerTelemetry(
        slot_id=1,
        name="TerranClean",
        race="Terran",
        result="Win",
        apm=175.0,
        spending_quotient=102,
        timeline=base_tl,
        supply_blocks=[SupplyBlockInterval(start_sec=28, end_sec=35)],
    )
    player_zero_blocks = player_with_opening_touch.model_copy(update={"supply_blocks": []})

    est_touch = estimate_performance_rank(
        player=player_with_opening_touch,
        duration_sec=540,
        archetype_category="macro",
        engagements=[],
        locale="en",
        opponent=opp,
        matchup="TvZ",
    )
    est_clean = estimate_performance_rank(
        player=player_zero_blocks,
        duration_sec=540,
        archetype_category="macro",
        engagements=[],
        locale="en",
        opponent=opp,
        matchup="TvZ",
    )

    assert est_touch.penalized_supply_block_sec == 0.0
    assert est_touch.raw_supply_block_sec == 7.0
    assert est_touch.macro_score == est_clean.macro_score
    assert "<01:15 opening/max cap excluded" in (est_touch.macro_rank.reason_en or "")


# ---------------------------------------------------------------------------
# Test 2: Max Supply 200/200 Banking Exclusion
# ---------------------------------------------------------------------------


def test_2_max_supply_200_200_for_3_minutes_with_3000_bank_no_sb_or_sq_drop() -> None:
    """Holding 200/200 for the last 3 minutes with 3000 minerals adds 0s SB and 0 SQ drop."""
    pre_max_tl = _make_calibrated_timeline(
        duration_sec=660,
        w5=42,
        w7=63,
        unspent_m=210,
        unspent_g=95,
        income_m=2100.0,
        income_g=550.0,
    )
    maxed_3min = [
        TelemetryPoint(
            sec=sec,
            workers=66,
            army_value_minerals=4800,
            army_value_gas=2600,
            unspent_minerals=3000,
            unspent_gas=1800,
            collection_rate_minerals=2200.0,
            collection_rate_gas=600.0,
            supply_used=200,
            supply_cap=200,
            apm=210.0,
            active_bases=4,
        )
        for sec in range(670, 851, 10)
    ]
    full_tl = pre_max_tl + maxed_3min

    sq_before_max = compute_player_spending_quotient(pre_max_tl)
    sq_with_max_bank = compute_player_spending_quotient(full_tl)
    assert sq_with_max_bank == sq_before_max

    opp = PlayerTelemetry(
        slot_id=2,
        name="Opp",
        race="Zerg",
        result="Loss",
        apm=200.0,
        spending_quotient=sq_before_max,
        timeline=full_tl,
    )
    player_pre = PlayerTelemetry(
        slot_id=1,
        name="LateMacroT",
        race="Terran",
        result="Win",
        apm=210.0,
        spending_quotient=sq_before_max,
        timeline=pre_max_tl,
    )
    player_maxed = PlayerTelemetry(
        slot_id=1,
        name="LateMacroT",
        race="Terran",
        result="Win",
        apm=210.0,
        spending_quotient=sq_with_max_bank,
        timeline=full_tl,
        # Even if a naive caller passed a 200/200 interval, it must be stripped to 0s
        supply_blocks=[SupplyBlockInterval(start_sec=670, end_sec=850)],
    )

    est_pre = estimate_performance_rank(
        player=player_pre,
        duration_sec=660,
        archetype_category="macro",
        engagements=[],
        locale="en",
        opponent=opp,
        matchup="TvZ",
    )
    est_maxed = estimate_performance_rank(
        player=player_maxed,
        duration_sec=850,
        archetype_category="macro",
        engagements=[],
        locale="en",
        opponent=opp,
        matchup="TvZ",
    )

    assert est_maxed.penalized_supply_block_sec == 0.0
    assert est_maxed.macro_score >= est_pre.macro_score - 1


# ---------------------------------------------------------------------------
# Test 3: Crisp 2-Base Timing vs Sloppy Forgotten-Worker Macro
# ---------------------------------------------------------------------------


def test_3_two_base_timing_beats_sloppy_macro_by_20_plus_points_and_breaks_d1_ceiling() -> None:
    """Both players have 41 SCVs @ 07:00 in a 09:30 TvT, but crisp SQ 98 >> sloppy SQ 76."""
    timing_builds = [
        BuildEvent(sec=17, completed_sec=38, supply=14, name="SupplyDepot"),
        BuildEvent(sec=39, completed_sec=85, supply=16, name="Barracks"),
        BuildEvent(sec=92, completed_sec=163, supply=20, name="CommandCenter"),
        BuildEvent(sec=130, completed_sec=173, supply=23, name="Factory"),
        BuildEvent(sec=190, completed_sec=226, supply=34, name="Starport"),
    ]
    tl_timing = _make_calibrated_timeline(
        duration_sec=570,
        w5=35,
        w7=41,
        unspent_m=210,
        income_m=1750.0,
        income_g=420.0,
        active_bases_at_7m=2,
        apm=175.0,
    )
    tl_sloppy = _make_calibrated_timeline(
        duration_sec=570,
        w5=32,
        w7=41,
        unspent_m=900,
        income_m=1320.0,
        income_g=300.0,
        active_bases_at_7m=2,
        apm=120.0,
    )

    player_timing = PlayerTelemetry(
        slot_id=1,
        name="TimingSharp",
        race="Terran",
        result="Win",
        apm=175.0,
        spending_quotient=98,
        timeline=tl_timing,
        build_order=timing_builds,
        expansion_timings={"natural": 163, "third": 455},
        supply_blocks=[SupplyBlockInterval(start_sec=28, end_sec=38)],  # <01:15 grace
    )
    player_sloppy = PlayerTelemetry(
        slot_id=1,
        name="SloppyFloat",
        race="Terran",
        result="Loss",
        apm=120.0,
        spending_quotient=76,
        timeline=tl_sloppy,
        build_order=timing_builds,
        expansion_timings={"natural": 163},
        supply_blocks=[SupplyBlockInterval(start_sec=210, end_sec=232)],
    )
    opp = PlayerTelemetry(
        slot_id=2,
        name="MirrorOpp",
        race="Terran",
        result="Loss",
        apm=165.0,
        spending_quotient=90,
        timeline=tl_timing,
    )

    assert detect_macro_archetype(player_timing, 570, "macro") == "2_base_timing"
    assert detect_macro_archetype(player_sloppy, 570, "macro") == "standard_macro"

    est_timing = estimate_performance_rank(
        player=player_timing,
        duration_sec=570,
        archetype_category="macro",
        engagements=[],
        locale="en",
        opponent=opp,
        matchup="TvT",
    )
    est_sloppy = estimate_performance_rank(
        player=player_sloppy,
        duration_sec=570,
        archetype_category="macro",
        engagements=[],
        locale="en",
        opponent=opp,
        matchup="TvT",
    )

    assert est_timing.macro_archetype == "2_base_timing"
    assert est_sloppy.macro_archetype == "standard_macro"
    assert est_timing.macro_score >= 88, (
        f"Crisp 2-base timing should break fake Diamond 1 ceiling (got {est_timing.macro_score})"
    )
    assert est_timing.macro_score - est_sloppy.macro_score >= 20, (
        f"Expected >=20pt gap: timing={est_timing.macro_score} vs sloppy={est_sloppy.macro_score}"
    )
    assert "2-base timing detected" in (est_timing.macro_rank.reason_en or "")


# ---------------------------------------------------------------------------
# Test 4: Harass Resilience (Workers Produced vs Workers Alive)
# ---------------------------------------------------------------------------


def test_4_harass_resilience_credits_steady_worker_production_over_forgotten_macro() -> None:
    """Losing 6 workers at 04:30 while macroing cleanly scores well above forgetting workers 60s."""
    # Player A produced 42 SCVs by 05:00, lost 6 at 04:30 (36 alive @ 05:00), recovered to 56 @ 07:00
    tl_harassed = _make_calibrated_timeline(
        duration_sec=600,
        w5=36,
        w7=56,
        unspent_m=225,
        income_m=1680.0,
        active_bases_at_7m=3,
    )
    harass_deaths = [
        UnitDeathRecord(sec=270 + i, owner_slot=1, unit_name="SCV", mineral_cost=50, gas_cost=0)
        for i in range(6)
    ]
    player_harassed = PlayerTelemetry(
        slot_id=1,
        name="SteadyUnderFire",
        race="Terran",
        result="Win",
        apm=175.0,
        spending_quotient=97,
        timeline=tl_harassed,
        workers_killed_by_opp_before_5m=6,
    )

    # Player B took 0 harass damage, forgot workers for 60s (35 @ 05:00, 47 @ 07:00, floated minerals)
    tl_forgot = _make_calibrated_timeline(
        duration_sec=600,
        w5=35,
        w7=47,
        unspent_m=470,
        income_m=1420.0,
        active_bases_at_7m=3,
    )
    player_forgot = PlayerTelemetry(
        slot_id=1,
        name="ForgotSCVs",
        race="Terran",
        result="Loss",
        apm=145.0,
        spending_quotient=84,
        timeline=tl_forgot,
        workers_killed_by_opp_before_5m=0,
    )
    opp = PlayerTelemetry(
        slot_id=2,
        name="OracleToss",
        race="Protoss",
        result="Loss",
        apm=170.0,
        spending_quotient=92,
        timeline=tl_harassed,
    )

    est_harassed = estimate_performance_rank(
        player=player_harassed,
        duration_sec=600,
        archetype_category="macro",
        engagements=[],
        locale="en",
        opponent=opp,
        matchup="TvP",
        unit_deaths=harass_deaths,
    )
    est_forgot = estimate_performance_rank(
        player=player_forgot,
        duration_sec=600,
        archetype_category="macro",
        engagements=[],
        locale="en",
        opponent=opp,
        matchup="TvP",
    )

    assert est_harassed.macro_score >= est_forgot.macro_score + 12
    assert "+6 lost to harass, 42 produced" in (est_harassed.macro_rank.reason_en or "")


# ---------------------------------------------------------------------------
# Test 5: Micro Sample-Size Bayesian Damping & Lanchester Scaling
# ---------------------------------------------------------------------------


def test_5_micro_sample_size_damping_and_lanchester_army_ratio_adjustment() -> None:
    """Sustained 5-fight balanced efficiency outscores a 1-fight lucky skirmish or A-move stomp."""
    tl_short = _make_calibrated_timeline(duration_sec=380, w5=38, w7=45, unspent_m=220, apm=185.0)
    tl_long = _make_calibrated_timeline(duration_sec=860, w5=41, w7=61, unspent_m=200, apm=185.0)

    player_short = PlayerTelemetry(
        slot_id=1, name="ShortSkirmish", race="Terran", apm=185.0, spending_quotient=96, timeline=tl_short
    )
    player_long = PlayerTelemetry(
        slot_id=1, name="SustainedControl", race="Terran", apm=185.0, spending_quotient=104, timeline=tl_long
    )
    opp_even = PlayerTelemetry(
        slot_id=2, name="EvenOpp", race="Protoss", apm=180.0, spending_quotient=96, timeline=tl_long
    )

    # 1 small lucky fight (total value traded = 1,650 at 2.30x)
    one_lucky_fight = [
        MajorEngagement(
            engagement_id="E1",
            start_sec=330,
            end_sec=350,
            player_army_before=1800,
            opponent_army_before=1800,
            player_lost_value=500,
            opponent_lost_value=1150,
            trade_ratio=2.30,
            location_hint="CENTER",
        )
    ]
    # 5 balanced fights maintaining the exact same 2.30x ratio (total value traded = 11,550)
    five_balanced_fights = [
        MajorEngagement(
            engagement_id=f"E{idx}",
            start_sec=300 + idx * 100,
            end_sec=325 + idx * 100,
            player_army_before=2800,
            opponent_army_before=2800,
            player_lost_value=700,
            opponent_lost_value=1610,
            trade_ratio=2.30,
            location_hint="CENTER",
        )
        for idx in range(1, 6)
    ]

    est_thin = estimate_performance_rank(
        player=player_short,
        duration_sec=380,
        archetype_category="macro",
        engagements=one_lucky_fight,
        locale="en",
        opponent=opp_even,
        matchup="TvP",
    )
    est_thick = estimate_performance_rank(
        player=player_long,
        duration_sec=860,
        archetype_category="macro",
        engagements=five_balanced_fights,
        locale="en",
        opponent=opp_even,
        matchup="TvP",
    )

    assert est_thin.micro_score <= 87, (
        f"1-fight thin sample at 185 APM must not hit Master/GM (got {est_thin.micro_score})"
    )
    assert est_thick.micro_score >= est_thin.micro_score + 7

    # Lanchester test: equal army 2.4x trade vs 2.6x larger army A-move snowball
    even_army_fights = [
        MajorEngagement(
            engagement_id=f"E{i}",
            start_sec=350 + i * 110,
            end_sec=375 + i * 110,
            player_army_before=3000,
            opponent_army_before=3000,
            player_lost_value=1000,
            opponent_lost_value=2400,
            trade_ratio=2.40,
            location_hint="CENTER",
        )
        for i in range(1, 4)
    ]
    snowball_army_fights = [
        MajorEngagement(
            engagement_id=f"E{i}",
            start_sec=350 + i * 110,
            end_sec=375 + i * 110,
            player_army_before=5200,
            opponent_army_before=2000,
            player_lost_value=1000,
            opponent_lost_value=2400,
            trade_ratio=2.40,
            location_hint="CENTER",
        )
        for i in range(1, 4)
    ]
    est_even_army = estimate_performance_rank(
        player=player_long,
        duration_sec=760,
        archetype_category="macro",
        engagements=even_army_fights,
        locale="en",
        opponent=opp_even,
    )
    est_snowball_army = estimate_performance_rank(
        player=player_long,
        duration_sec=760,
        archetype_category="macro",
        engagements=snowball_army_fights,
        locale="en",
        opponent=opp_even,
    )
    assert est_even_army.micro_score > est_snowball_army.micro_score


# ---------------------------------------------------------------------------
# Test 6: Strict Monotonicity & League Alignment Across All 3 Races
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("race", ["Terran", "Zerg", "Protoss"])
def test_6_strict_monotonicity_bronze_to_gm_across_all_three_races(race: RaceType) -> None:
    """7 canonical profiles (Bronze -> GM) must strictly increase and map to matching Leagues."""
    expected_tiers = [
        "Bronze",
        "Silver",
        "Gold",
        "Platinum",
        "Diamond",
        "Master",
        "Grandmaster",
    ]
    race_profiles: dict[str, list[dict[str, float | int]]] = {
        "Terran": [
            {"sq": 62, "sb_s": 135, "w5": 18, "w7": 24, "flt": 1050, "inc": 920,  "apm": 36,  "tr": 0.35},
            {"sq": 76, "sb_s": 82,  "w5": 25, "w7": 35, "flt": 680,  "inc": 1280, "apm": 58,  "tr": 0.58},
            {"sq": 82, "sb_s": 58,  "w5": 30, "w7": 42, "flt": 520,  "inc": 1450, "apm": 85,  "tr": 0.78},
            {"sq": 88, "sb_s": 38,  "w5": 35, "w7": 49, "flt": 390,  "inc": 1650, "apm": 118, "tr": 1.00},
            {"sq": 96, "sb_s": 22,  "w5": 39, "w7": 55, "flt": 290,  "inc": 1900, "apm": 158, "tr": 1.30},
            {"sq": 106, "sb_s": 10, "w5": 42, "w7": 60, "flt": 215,  "inc": 2250, "apm": 205, "tr": 1.72},
            {"sq": 120, "sb_s": 0,  "w5": 44, "w7": 65, "flt": 145,  "inc": 2650, "apm": 265, "tr": 2.40},
        ],
        "Zerg": [
            {"sq": 64, "sb_s": 145, "w5": 20, "w7": 27, "flt": 1020, "inc": 950,  "apm": 44,  "tr": 0.35},
            {"sq": 77, "sb_s": 94,  "w5": 28, "w7": 39, "flt": 650,  "inc": 1320, "apm": 70,  "tr": 0.58},
            {"sq": 83, "sb_s": 68,  "w5": 34, "w7": 47, "flt": 495,  "inc": 1500, "apm": 104, "tr": 0.78},
            {"sq": 89, "sb_s": 47,  "w5": 40, "w7": 55, "flt": 375,  "inc": 1720, "apm": 144, "tr": 1.00},
            {"sq": 97, "sb_s": 30,  "w5": 45, "w7": 62, "flt": 275,  "inc": 2000, "apm": 193, "tr": 1.30},
            {"sq": 107, "sb_s": 15, "w5": 49, "w7": 68, "flt": 205,  "inc": 2400, "apm": 250, "tr": 1.72},
            {"sq": 122, "sb_s": 0,  "w5": 53, "w7": 74, "flt": 140,  "inc": 2850, "apm": 325, "tr": 2.40},
        ],
        "Protoss": [
            {"sq": 62, "sb_s": 140, "w5": 19, "w7": 25, "flt": 1040, "inc": 920,  "apm": 34,  "tr": 0.35},
            {"sq": 76, "sb_s": 85,  "w5": 26, "w7": 36, "flt": 670,  "inc": 1280, "apm": 54,  "tr": 0.58},
            {"sq": 82, "sb_s": 61,  "w5": 31, "w7": 44, "flt": 510,  "inc": 1450, "apm": 80,  "tr": 0.78},
            {"sq": 88, "sb_s": 41,  "w5": 36, "w7": 51, "flt": 385,  "inc": 1650, "apm": 110, "tr": 1.00},
            {"sq": 96, "sb_s": 25,  "w5": 41, "w7": 57, "flt": 285,  "inc": 1900, "apm": 148, "tr": 1.30},
            {"sq": 105, "sb_s": 11, "w5": 45, "w7": 62, "flt": 210,  "inc": 2250, "apm": 192, "tr": 1.72},
            {"sq": 119, "sb_s": 0,  "w5": 48, "w7": 67, "flt": 142,  "inc": 2650, "apm": 245, "tr": 2.40},
        ],
    }

    opp_race: RaceType = "Zerg" if race == "Terran" else ("Terran" if race == "Zerg" else "Zerg")
    duration_sec = 720

    macro_scores: list[int] = []
    micro_scores: list[int] = []
    overall_scores: list[int] = []
    observed_tiers: list[str] = []

    for tier_name, prof in zip(expected_tiers, race_profiles[race], strict=True):
        tl = _make_calibrated_timeline(
            duration_sec=duration_sec,
            w5=int(prof["w5"]),
            w7=int(prof["w7"]),
            unspent_m=int(prof["flt"]),
            income_m=float(prof["inc"]) * 0.78,
            income_g=float(prof["inc"]) * 0.22,
            active_bases_at_7m=3,
            apm=float(prof["apm"]),
        )
        sb_dur = int(prof["sb_s"])
        sbs = [SupplyBlockInterval(start_sec=430, end_sec=430 + sb_dur)] if sb_dur > 0 else []
        player = PlayerTelemetry(
            slot_id=1,
            name=f"{race}_{tier_name}",
            race=race,
            result="Win" if float(prof["tr"]) >= 1.0 else "Loss",
            apm=float(prof["apm"]),
            spending_quotient=int(prof["sq"]),
            timeline=tl,
            supply_blocks=sbs,
            expansion_timings={"natural": 160, "third": 340},
        )
        opponent = PlayerTelemetry(
            slot_id=2,
            name=f"Peer_{tier_name}",
            race=opp_race,
            result="Loss" if float(prof["tr"]) >= 1.0 else "Win",
            apm=float(prof["apm"]),
            spending_quotient=int(prof["sq"]),
            timeline=tl,
        )

        # 4 full engagements totaling >= 9,600 value traded so evidence weight is full across tiers
        tr = float(prof["tr"])
        p_lost = 1200
        o_lost = round(p_lost * tr)
        army_before = max(2400, round(p_lost / max(0.20, min(0.85, 1.0 / (0.65 + tr)))))
        engs = [
            MajorEngagement(
                engagement_id=f"E{k}",
                start_sec=320 + k * 90,
                end_sec=345 + k * 90,
                player_army_before=army_before,
                opponent_army_before=army_before,
                player_lost_value=p_lost,
                opponent_lost_value=o_lost,
                trade_ratio=round(tr, 2),
                location_hint="CENTER",
            )
            for k in range(1, 5)
        ]

        est = estimate_performance_rank(
            player=player,
            duration_sec=duration_sec,
            archetype_category="macro",
            engagements=engs,
            locale="en",
            opponent=opponent,
        )
        assert est.overall_score == round((est.macro_score + est.micro_score) / 2.0)
        macro_scores.append(est.macro_score)
        micro_scores.append(est.micro_score)
        overall_scores.append(est.overall_score)
        observed_tiers.append(est.tier)

    for i in range(len(expected_tiers) - 1):
        assert macro_scores[i] < macro_scores[i + 1], (
            f"{race} Macro not strictly monotonic: {macro_scores}"
        )
        assert micro_scores[i] < micro_scores[i + 1], (
            f"{race} Micro not strictly monotonic: {micro_scores}"
        )
        assert overall_scores[i] < overall_scores[i + 1], (
            f"{race} Overall not strictly monotonic: {overall_scores}"
        )

    assert observed_tiers == expected_tiers, (
        f"{race} tier mapping mismatch: got {observed_tiers} (scores={overall_scores})"
    )


# ---------------------------------------------------------------------------
# Test 7: DTO Backward Compatibility for Web/server & Legacy MongoDB Payloads
# ---------------------------------------------------------------------------


def test_7_dto_backward_compatibility_and_legacy_deserialization() -> None:
    """Output JSON preserves 100% of required Web/server keys and stays under 8 KB."""
    tl = _make_calibrated_timeline(duration_sec=570, w5=35, w7=41, unspent_m=220, active_bases_at_7m=2)
    p1 = PlayerTelemetry(
        slot_id=1,
        name="TLOU",
        race="Terran",
        result="Win",
        apm=171.0,
        spending_quotient=98,
        timeline=tl,
        build_order=[
            BuildEvent(sec=17, completed_sec=38, supply=14, name="SupplyDepot"),
            BuildEvent(sec=39, completed_sec=85, supply=16, name="Barracks"),
            BuildEvent(sec=92, completed_sec=163, supply=20, name="CommandCenter"),
        ],
        expansion_timings={"natural": 163, "third": 449},
        supply_blocks=[],
        raw_supply_blocks=[SupplyBlockInterval(start_sec=28, end_sec=38)],
        raw_supply_block_sec=10.0,
        penalized_supply_block_sec=0.0,
    )
    p2 = PlayerTelemetry(
        slot_id=2,
        name="Rival",
        race="Terran",
        result="Loss",
        apm=140.0,
        spending_quotient=84,
        timeline=tl,
    )
    deaths = [
        UnitDeathRecord(sec=490 + i, owner_slot=2, unit_name="Marine", mineral_cost=50, gas_cost=0, x=50, y=50)
        for i in range(20)
    ] + [
        UnitDeathRecord(sec=492 + i, owner_slot=1, unit_name="Marine", mineral_cost=50, gas_cost=0, x=52, y=52)
        for i in range(10)
    ]
    parsed = ParsedReplayData(
        replay_hash="f" * 64,
        parser_engine="sc2reader",
        map_name="Lockdown LE",
        game_version="5.0.14.94137",
        duration_sec=570,
        matchup="TvT",
        players={1: p1, 2: p2},
        unit_deaths=deaths,
    )

    summary = build_deterministic_summary(parsed, perspective_slot=1, locale="vi")
    raw_json = summary.model_dump_json()
    assert len(raw_json.encode("utf-8")) <= 8192

    payload = json.loads(raw_json)
    required_top_keys = {
        "schema_version",
        "replay_hash",
        "match_context",
        "layer1_archetype",
        "layer2_benchmark_comparison",
        "layer3_snowball_analysis",
        "estimated_performance_rank",
        "positive_highlights",
        "badges",
        "upgrade_timings",
        "expansion_timings",
    }
    assert required_top_keys.issubset(payload.keys())
    assert payload["schema_version"] == "2.0"

    rank_payload = payload["estimated_performance_rank"]
    required_rank_keys = {
        "tier",
        "division",
        "display_label",
        "score_index",
        "overall_score",
        "macro_score",
        "micro_score",
        "confidence",
        "reason",
        "reason_vi",
        "reason_en",
        "overall_rank",
        "macro_rank",
        "micro_rank",
        "one_sided_match",
    }
    assert required_rank_keys.issubset(rank_payload.keys())
    assert rank_payload["overall_score"] == round(
        (rank_payload["macro_score"] + rank_payload["micro_score"]) / 2.0
    )

    # Strip all new v2 optional fields to prove older MongoDB documents still validate cleanly
    for new_rank_key in ("macro_archetype", "raw_supply_block_sec", "penalized_supply_block_sec"):
        rank_payload.pop(new_rank_key, None)
    for new_l3_key in ("qualified_engagements_count", "total_army_value_traded"):
        payload["layer3_snowball_analysis"].pop(new_l3_key, None)

    restored = DeterministicSummary.model_validate(payload)
    assert restored.estimated_performance_rank.macro_archetype is None
    assert restored.layer3_snowball_analysis.qualified_engagements_count == 0
