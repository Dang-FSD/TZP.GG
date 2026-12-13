"""Unit tests for P0-A SC2 domain fixes (SC2-M20, B01, B02, B03, B06, B07, B09)."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.ai.coach import (
    build_system_instruction,
    build_user_prompt,
    resolve_coaching_pedagogy_tier,
    validate_and_sanitize_report,
)
from app.analytics.badges import extract_match_badges
from app.analytics.benchmark_loader import (
    detect_one_sided_match,
    estimate_performance_rank,
    evaluate_benchmarks,
    score_to_rank_label,
)
from app.analytics.pipeline import build_deterministic_summary
from app.core.extractor import (
    calculate_spending_quotient,
    compute_early_gas_float,
    compute_player_spending_quotient,
)
from app.schemas.summary import (
    BenchmarkComparison,
    DeterministicSummary,
    EarlyGasFloatMetrics,
    MajorEngagement,
    RankEstimate,
)
from app.schemas.telemetry import PlayerTelemetry, TelemetryPoint
from tests.test_ai_coach_and_api import _sample_ai_report
from tests.test_pipeline import _make_sample_tvz_macro_replay


def _make_player(
    *,
    slot: int = 1,
    name: str = "Tester",
    race: str = "Terran",
    league: str = "Unranked",
    mmr: int | None = None,
    apm: float = 120.0,
    sq: int = 80,
    workers_5m: int = 44,
    workers_7m: int = 60,
    unspent_minerals: int = 180,
    duration_sec: int = 600,
) -> PlayerTelemetry:
    timeline: list[TelemetryPoint] = []
    for sec in range(0, duration_sec + 1, 10):
        if sec <= 300:
            w = max(12, round(12 + (workers_5m - 12) * (sec / 300)))
        elif sec <= 420:
            w = round(workers_5m + (workers_7m - workers_5m) * ((sec - 300) / 120))
        else:
            w = workers_7m
        timeline.append(
            TelemetryPoint(
                sec=sec,
                workers=w,
                army_value_minerals=min(2400, sec * 4),
                army_value_gas=min(800, sec),
                unspent_minerals=unspent_minerals,
                unspent_gas=80,
                collection_rate_minerals=1500.0,
                collection_rate_gas=350.0,
                supply_used=min(170, 12 + sec // 4),
                supply_cap=min(200, 27 + sec // 4),
                apm=apm,
            )
        )
    return PlayerTelemetry(
        slot_id=1 if slot == 1 else 2,
        name=name,
        race=race,  # type: ignore[arg-type]
        result="Win" if slot == 1 else "Loss",
        mmr=mmr,
        league=league,
        apm=apm,
        spending_quotient=sq,
        timeline=timeline,
    )


# ---------------------------------------------------------------------------
# SC2-B01: Spending Quotient excludes maxed-out (>= 190 supply) samples
# ---------------------------------------------------------------------------


def test_sq_excludes_maxed_out_samples_190_supply_and_above() -> None:
    """Late-game 190-200 supply remax banking must not tank Spending Quotient."""
    active_phase = [
        TelemetryPoint(
            sec=sec,
            supply_used=min(185, 20 + sec // 3),
            supply_cap=200,
            collection_rate_minerals=1400.0,
            collection_rate_gas=350.0,
            unspent_minerals=250,
            unspent_gas=100,
        )
        for sec in range(60, 550, 10)
    ]
    maxed_bank_phase = [
        TelemetryPoint(
            sec=sec,
            supply_used=196,
            supply_cap=200,
            collection_rate_minerals=1600.0,
            collection_rate_gas=400.0,
            unspent_minerals=3500,
            unspent_gas=2200,
        )
        for sec in range(550, 1000, 10)
    ]

    sq_without_maxed = compute_player_spending_quotient(active_phase)
    sq_with_maxed = compute_player_spending_quotient(active_phase + maxed_bank_phase)

    assert sq_with_maxed == sq_without_maxed
    assert sq_with_maxed >= 90


def test_sq_falls_back_to_sec_ge_60_when_fewer_than_6_samples_under_190() -> None:
    """If fewer than 6 samples have supply_used < 190, fall back to all sec >= 60 samples."""
    under_190 = [
        TelemetryPoint(
            sec=60 + i * 10,
            supply_used=140,
            supply_cap=200,
            collection_rate_minerals=1400.0,
            collection_rate_gas=300.0,
            unspent_minerals=200,
            unspent_gas=100,
        )
        for i in range(5)
    ]
    over_190 = [
        TelemetryPoint(
            sec=120 + i * 10,
            supply_used=195,
            supply_cap=200,
            collection_rate_minerals=1400.0,
            collection_rate_gas=300.0,
            unspent_minerals=3000,
            unspent_gas=1500,
        )
        for i in range(5)
    ]

    # 5 samples < 190 -> fallback includes all 10 sec >= 60 samples.
    fallback_sq = compute_player_spending_quotient(under_190 + over_190)
    expected_fallback = calculate_spending_quotient(1700.0, (300 * 5 + 4500 * 5) / 10)
    assert fallback_sq == expected_fallback

    # Adding a 6th sample < 190 activates the < 190 filter and ignores over_190.
    sixth = TelemetryPoint(
        sec=110,
        supply_used=150,
        supply_cap=200,
        collection_rate_minerals=1400.0,
        collection_rate_gas=300.0,
        unspent_minerals=200,
        unspent_gas=100,
    )
    filtered_sq = compute_player_spending_quotient(under_190 + [sixth] + over_190)
    assert filtered_sq == calculate_spending_quotient(1700.0, 300.0)
    assert filtered_sq > fallback_sq + 20


# ---------------------------------------------------------------------------
# SC2-M20: Early Gas Float & Mineral-Gas Imbalance (02:00-07:00)
# ---------------------------------------------------------------------------


def test_compute_early_gas_float_window_and_thresholds() -> None:
    timeline: list[TelemetryPoint] = []
    for sec in range(0, 601, 10):
        if sec < 120:
            # Before 02:00: must be ignored
            minerals, gas = 50, 500
        elif sec in (180, 190, 200, 210):
            # 4 samples * 10s = 40s imbalanced (gas >= 350 and minerals < 200)
            minerals, gas = 120, 450
        elif sec == 250:
            # Minerals == 200 (not < 200) -> must NOT count as imbalanced
            minerals, gas = 200, 400
        elif sec == 260:
            # Gas == 349 (< 350) -> must NOT count as imbalanced
            minerals, gas = 100, 349
        elif sec <= 420:
            minerals, gas = 250, 100
        else:
            # After 07:00: must be ignored
            minerals, gas = 40, 900
        timeline.append(
            TelemetryPoint(sec=sec, unspent_minerals=minerals, unspent_gas=gas)
        )

    result = compute_early_gas_float(timeline)
    assert result.imbalance_sec == 40
    assert result.peak_unspent_gas == 450
    assert result.sample_count == 31
    window_gas = [pt.unspent_gas for pt in timeline if 120 <= pt.sec <= 420]
    assert result.avg_unspent_gas == round(sum(window_gas) / len(window_gas), 1)

    # Empty or < 02:00 timeline returns zeroed metrics
    short_result = compute_early_gas_float([TelemetryPoint(sec=60, unspent_gas=500, unspent_minerals=50)])
    assert short_result == EarlyGasFloatMetrics()


# ---------------------------------------------------------------------------
# SC2-B03: Mirror Matchup Multipliers stacked with Archetype Multipliers
# ---------------------------------------------------------------------------


def test_mirror_matchup_multipliers_and_stacking() -> None:
    zerg = _make_player(race="Zerg", workers_5m=41, workers_7m=58)
    protoss = _make_player(race="Protoss", workers_5m=42, workers_7m=58)
    terran = _make_player(race="Terran", workers_5m=40, workers_7m=57)

    zvz_macro = evaluate_benchmarks(
        zerg, duration_sec=600, archetype_category="macro", target_league_override="Diamond", matchup="ZvZ"
    )
    assert zvz_macro.metrics["workers_at_5m"].target == 41.6  # 52 * 0.80
    assert zvz_macro.metrics["workers_at_7m"].target == 58.8  # 70 * 0.84
    assert zvz_macro.metrics["workers_at_5m"].status == "on_target"

    # Stacks cleanly with archetype_multipliers (timing_attack: 0.85 * 0.80 / 0.85 * 0.84)
    zvz_timing = evaluate_benchmarks(
        zerg,
        duration_sec=600,
        archetype_category="timing_attack",
        target_league_override="Diamond",
        matchup="ZvZ",
    )
    assert zvz_timing.metrics["workers_at_5m"].target == round(52 * 0.85 * 0.80, 1)
    assert zvz_timing.metrics["workers_at_7m"].target == round(70 * 0.85 * 0.84, 1)

    pvp_macro = evaluate_benchmarks(
        protoss, duration_sec=600, archetype_category="macro", target_league_override="Diamond", matchup="PvP"
    )
    assert pvp_macro.metrics["workers_at_5m"].target == 42.1  # 49 * 0.86
    assert pvp_macro.metrics["workers_at_7m"].target == 58.5  # 65 * 0.90

    tvt_macro = evaluate_benchmarks(
        terran, duration_sec=600, archetype_category="macro", target_league_override="Diamond", matchup="TvT"
    )
    assert tvt_macro.metrics["workers_at_5m"].target == 40.5  # 44 * 0.92
    assert tvt_macro.metrics["workers_at_7m"].target == 57.0  # 60 * 0.95

    # Non-mirror keeps 1.00
    tvz_macro = evaluate_benchmarks(
        terran, duration_sec=600, archetype_category="macro", target_league_override="Diamond", matchup="TvZ"
    )
    assert tvz_macro.metrics["workers_at_5m"].target == 44.0
    assert tvz_macro.metrics["workers_at_7m"].target == 60.0

    # estimate_performance_rank auto-infers mirror from opponent race & keeps Overall = Avg(Macro, Micro)
    zerg_opp = _make_player(slot=2, name="ZergOpp", race="Zerg", apm=130.0)
    terran_opp = _make_player(slot=2, name="TerranOpp", race="Terran", apm=130.0)
    est_zvz = estimate_performance_rank(
        player=zerg, duration_sec=600, archetype_category="macro", engagements=[], opponent=zerg_opp
    )
    est_zvt = estimate_performance_rank(
        player=zerg, duration_sec=600, archetype_category="macro", engagements=[], opponent=terran_opp
    )
    assert est_zvz.macro_score > est_zvt.macro_score
    assert est_zvz.overall_score == round((est_zvz.macro_score + est_zvz.micro_score) / 2.0)


# ---------------------------------------------------------------------------
# SC2-B06: Low-rank detect_one_sided_match & <300s / AFK / race-fallback badges
# ---------------------------------------------------------------------------


def test_detect_one_sided_match_does_not_flag_even_low_apm_beginners() -> None:
    p_beginner = _make_player(slot=1, name="NewbieA", apm=48.0)
    o_beginner = _make_player(slot=2, name="NewbieB", apm=51.0)
    assert detect_one_sided_match(p_beginner, o_beginner, []) == (False, None, None)

    # Small advantage (54 vs 45 APM) is still a close low-rank match
    assert detect_one_sided_match(
        _make_player(slot=1, apm=54.0), _make_player(slot=2, apm=45.0), []
    ) == (False, None, None)

    # Clear gap via +30 APM (82 vs 52 APM) -> one-sided
    flagged_add, _, _ = detect_one_sided_match(
        _make_player(slot=1, apm=82.0), _make_player(slot=2, apm=52.0), []
    )
    assert flagged_add is True

    # Clear gap via 1.55x ratio (47 vs 30 APM; 1.55 * 30 = 46.5) -> one-sided
    flagged_ratio, _, _ = detect_one_sided_match(
        _make_player(slot=1, apm=47.0), _make_player(slot=2, apm=30.0), []
    )
    assert flagged_ratio is True

    # Even beginner game keeps TRADE_MASTER eligibility
    big_fight = MajorEngagement(
        engagement_id="E1",
        start_sec=400,
        end_sec=430,
        player_army_before=2000,
        opponent_army_before=2000,
        player_lost_value=600,
        opponent_lost_value=1200,
        trade_ratio=2.0,
        location_hint="CENTER",
    )
    est = estimate_performance_rank(
        player=p_beginner,
        duration_sec=600,
        archetype_category="macro",
        engagements=[big_fight],
        opponent=o_beginner,
    )
    assert est.one_sided_match is False
    badges = extract_match_badges(
        p_beginner,
        opponent=o_beginner,
        duration_sec=600,
        engagements=[big_fight],
        one_sided_match=est.one_sided_match,
    )
    assert "TRADE_MASTER" in [b.code for b in badges]


def test_badges_withheld_for_short_matches_under_300s_and_afk_opponents() -> None:
    clean_player = _make_player(slot=1, apm=140.0, sq=95, unspent_minerals=80, duration_sec=600)
    active_opp = _make_player(slot=2, apm=135.0, sq=75, duration_sec=600)
    afk_opp = _make_player(slot=2, apm=0.0, sq=0, duration_sec=600)

    # Short 2m15s and 4m59s matches never earn CLEAN_SUPPLY or ZERO_FLOAT
    for short_dur in (135, 299):
        short_codes = [
            b.code
            for b in extract_match_badges(
                clean_player, opponent=active_opp, duration_sec=short_dur
            )
        ]
        assert "CLEAN_SUPPLY" not in short_codes
        assert "ZERO_FLOAT" not in short_codes

    # At exactly 300s against an active opponent, both badges are eligible
    at_300_codes = [
        b.code
        for b in extract_match_badges(clean_player, opponent=active_opp, duration_sec=300)
    ]
    assert "CLEAN_SUPPLY" in at_300_codes
    assert "ZERO_FLOAT" in at_300_codes

    # Against a 0 APM AFK opponent, CLEAN_SUPPLY and ZERO_FLOAT are withheld even at 600s
    afk_codes = [
        b.code
        for b in extract_match_badges(clean_player, opponent=afk_opp, duration_sec=600)
    ]
    assert "CLEAN_SUPPLY" not in afk_codes
    assert "ZERO_FLOAT" not in afk_codes

    # s2protocol fallback (both players 0 APM) is NOT treated as AFK
    s2p_player = _make_player(slot=1, apm=0.0, sq=95, unspent_minerals=80, duration_sec=600)
    s2p_codes = [
        b.code
        for b in extract_match_badges(s2p_player, opponent=afk_opp, duration_sec=600)
    ]
    assert "CLEAN_SUPPLY" in s2p_codes
    assert "ZERO_FLOAT" in s2p_codes


def test_worker_engine_fallback_uses_race_benchmarks_not_hardcoded_44() -> None:
    empty_diamond_l2 = BenchmarkComparison(
        target_league="Diamond", archetype_category="macro", metrics={}
    )
    # Diamond Zerg target is 52 (0.94 * 52 = 48.88) -> 44 workers must NOT earn WORKER_ENGINE
    zerg_44 = _make_player(race="Zerg", workers_5m=44, workers_7m=55)
    assert "WORKER_ENGINE" not in [
        b.code for b in extract_match_badges(zerg_44, duration_sec=600, layer2=empty_diamond_l2)
    ]
    zerg_52 = _make_player(race="Zerg", workers_5m=52, workers_7m=70)
    assert "WORKER_ENGINE" in [
        b.code for b in extract_match_badges(zerg_52, duration_sec=600, layer2=empty_diamond_l2)
    ]

    # Diamond Protoss target is 49 (0.94 * 49 = 46.06) -> 44 workers must NOT earn WORKER_ENGINE
    protoss_44 = _make_player(race="Protoss", workers_5m=44, workers_7m=55)
    assert "WORKER_ENGINE" not in [
        b.code for b in extract_match_badges(protoss_44, duration_sec=600, layer2=empty_diamond_l2)
    ]
    protoss_49 = _make_player(race="Protoss", workers_5m=49, workers_7m=65)
    assert "WORKER_ENGINE" in [
        b.code for b in extract_match_badges(protoss_49, duration_sec=600, layer2=empty_diamond_l2)
    ]

    # Silver Terran targeting Gold (target 35) passes with 35 SCVs even via fallback
    empty_gold_l2 = BenchmarkComparison(
        target_league="Gold", archetype_category="macro", metrics={}
    )
    silver_terran = _make_player(race="Terran", league="Silver 1", workers_5m=35, workers_7m=48)
    assert "WORKER_ENGINE" in [
        b.code for b in extract_match_badges(silver_terran, duration_sec=600, layer2=empty_gold_l2)
    ]


# ---------------------------------------------------------------------------
# SC2-B07 & SC2-B09: Schema fields, COACHING_PEDAGOGY_TIER & confidence rules
# ---------------------------------------------------------------------------


def _summary_with_ranks(
    *,
    player_league: str,
    macro_score: int,
    micro_score: int = 70,
    metric_confidence: dict[str, str] | None = None,
) -> DeterministicSummary:
    summary = build_deterministic_summary(_make_sample_tvz_macro_replay(), perspective_slot=1)
    summary.match_context.player.league = player_league
    macro_tier, macro_div, macro_label = score_to_rank_label(macro_score)
    micro_tier, micro_div, micro_label = score_to_rank_label(micro_score)
    overall_score = round((macro_score + micro_score) / 2.0)
    overall_tier, overall_div, overall_label = score_to_rank_label(overall_score)
    est = summary.estimated_performance_rank
    est.macro_score = macro_score
    est.micro_score = micro_score
    est.overall_score = overall_score
    est.score_index = float(overall_score)
    est.tier = overall_tier
    est.division = overall_div
    est.display_label = overall_label
    est.macro_rank = RankEstimate(
        tier=macro_tier,
        division=macro_div,
        display_label=macro_label,
        score_index=float(macro_score),
        reason="macro",
    )
    est.micro_rank = RankEstimate(
        tier=micro_tier,
        division=micro_div,
        display_label=micro_label,
        score_index=float(micro_score),
        reason="micro",
    )
    est.overall_rank = RankEstimate(
        tier=overall_tier,
        division=overall_div,
        display_label=overall_label,
        score_index=float(overall_score),
        reason="overall",
    )
    if metric_confidence is not None:
        summary.metric_confidence = metric_confidence  # type: ignore[assignment]
    return summary


def test_summary_optional_fields_default_and_validate() -> None:
    summary = build_deterministic_summary(_make_sample_tvz_macro_replay(), perspective_slot=1)
    assert summary.early_gas_float is None
    assert summary.metric_confidence == {}

    legacy_payload = summary.model_dump(mode="json")
    legacy_payload.pop("early_gas_float", None)
    legacy_payload.pop("metric_confidence", None)
    restored = DeterministicSummary.model_validate(legacy_payload)
    assert restored.early_gas_float is None
    assert restored.metric_confidence == {}

    enriched = summary.model_copy(
        update={
            "early_gas_float": EarlyGasFloatMetrics(
                avg_unspent_gas=310.5, imbalance_sec=50, peak_unspent_gas=520, sample_count=31
            ),
            "metric_confidence": {
                "early_gas_float": "exact",
                "chrono_boost_efficiency_pct": "estimated",
            },
        }
    )
    roundtrip = DeterministicSummary.model_validate_json(enriched.model_dump_json())
    assert roundtrip.early_gas_float is not None
    assert roundtrip.early_gas_float.imbalance_sec == 50
    assert roundtrip.metric_confidence["chrono_boost_efficiency_pct"] == "estimated"

    bad_payload = enriched.model_dump(mode="json")
    bad_payload["metric_confidence"] = {"chrono_boost_efficiency_pct": "guessed"}
    with pytest.raises(ValidationError):
        DeterministicSummary.model_validate(bad_payload)


def test_coaching_pedagogy_tier_injection_and_invariants() -> None:
    # Tier 1 from Gold league even when macro_score is Diamond (min(Gold, Diamond) = Gold)
    gold_summary = _summary_with_ranks(player_league="Gold 1", macro_score=80)
    assert resolve_coaching_pedagogy_tier(gold_summary) == 1
    t1_prompt = build_user_prompt(gold_summary)
    assert "COACHING_PEDAGOGY_TIER=TIER_1" in t1_prompt
    assert "supply_block_before_6m_sec" in t1_prompt
    assert "workers_at_5m" in t1_prompt
    assert "avg_unspent_minerals_early" in t1_prompt
    assert "multi-prong drop" in t1_prompt

    # Tier 1 from low macro_score (< 60) even for a Diamond player (min(Diamond, Gold) = Gold)
    diamond_bad_macro = _summary_with_ranks(player_league="Diamond 2", macro_score=54)
    assert resolve_coaching_pedagogy_tier(diamond_bad_macro) == 1
    assert "COACHING_PEDAGOGY_TIER=TIER_1" in build_user_prompt(diamond_bad_macro)

    # Tier 2 for Platinum-Diamond (60 <= macro_score < 88)
    diamond_summary = _summary_with_ranks(player_league="Diamond 3", macro_score=76)
    assert resolve_coaching_pedagogy_tier(diamond_summary) == 2
    t2_prompt = build_user_prompt(diamond_summary)
    assert "COACHING_PEDAGOGY_TIER=TIER_2" in t2_prompt
    assert "workers_at_7m" in t2_prompt
    assert "spending_quotient" in t2_prompt
    assert "Concave" in t2_prompt

    # Tier 3 for Master+ (league >= Master and macro_score >= 88)
    master_summary = _summary_with_ranks(
        player_league="Master 1",
        macro_score=91,
        micro_score=89,
        metric_confidence={
            "early_gas_float": "exact",
            "chrono_boost_efficiency_pct": "estimated",
        },
    )
    assert resolve_coaching_pedagogy_tier(master_summary) == 3
    t3_prompt = build_user_prompt(master_summary)
    assert "COACHING_PEDAGOGY_TIER=TIER_3" in t3_prompt
    assert "macro_mechanic_efficiency_pct" in t3_prompt
    assert "Flank" in t3_prompt
    assert "chrono_boost_efficiency_pct" in t3_prompt
    assert "ước tính khoảng" in t3_prompt

    # Unranked player falls back cleanly to macro_rank.tier / macro_score
    unranked_master = _summary_with_ranks(player_league="Unranked", macro_score=90)
    assert resolve_coaching_pedagogy_tier(unranked_master) == 3

    # System instructions enforce estimated language rule in both locales
    assert "ước tính khoảng" in build_system_instruction("vi")
    assert "estimated around" in build_system_instruction("en")

    # Overall = Avg(Macro, Micro) & AI ±5 score clamp invariant remain intact
    assert master_summary.estimated_performance_rank.overall_score == 90
    extreme_report = _sample_ai_report().model_copy(update={"overall_score": 40})
    sanitized, _ = validate_and_sanitize_report(extreme_report, master_summary)
    assert abs(sanitized.overall_score - 90) <= 5
