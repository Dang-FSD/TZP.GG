"""Unit tests for Phase 5 one_sided_match anti-inflation & objectivity logic."""

from __future__ import annotations

from app.ai.coach import build_user_prompt
from app.analytics.benchmark_loader import estimate_performance_rank
from app.analytics.pipeline import build_deterministic_summary
from app.schemas.summary import MajorEngagement
from app.schemas.telemetry import (
    ParsedReplayData,
    PlayerTelemetry,
    SupplyBlockInterval,
    TelemetryPoint,
)


def _make_player(slot: int, name: str, apm: float, sq: int, result: str) -> PlayerTelemetry:
    return PlayerTelemetry(
        slot_id=1 if slot == 1 else 2,
        name=name,
        race="Terran",
        result=result,  # type: ignore[arg-type]
        apm=apm,
        spending_quotient=sq,
        timeline=[
            TelemetryPoint(sec=60, workers=18, unspent_minerals=180, army_value_minerals=0),
            TelemetryPoint(sec=300, workers=38, unspent_minerals=260, army_value_minerals=800),
            TelemetryPoint(sec=420, workers=52, unspent_minerals=340, army_value_minerals=1800),
            TelemetryPoint(sec=540, workers=58, unspent_minerals=390, army_value_minerals=2600),
        ],
        supply_blocks=[SupplyBlockInterval(start_sec=220, end_sec=255)],
    )


def test_one_sided_low_opponent_apm_moderates_micro_ceiling_bilingual() -> None:
    """When opponent APM < 55, one_sided_match triggers and prevents Master/GM micro inflation."""
    player = _make_player(1, "TLOU", apm=145.0, sq=88, result="Win")
    opponent = _make_player(2, "PassiveOpp", apm=37.0, sq=45, result="Loss")
    engagements = [
        MajorEngagement(
            engagement_id="E1",
            start_sec=360,
            end_sec=400,
            player_army_before=2400,
            opponent_army_before=1500,
            player_lost_value=250,
            opponent_lost_value=1400,
            trade_ratio=5.6,
            location_hint="Enemy Natural",
        )
    ]

    est_vi = estimate_performance_rank(
        player=player,
        duration_sec=540,
        archetype_category="macro",
        engagements=engagements,
        locale="vi",
        opponent=opponent,
    )
    est_en = estimate_performance_rank(
        player=player,
        duration_sec=540,
        archetype_category="macro",
        engagements=engagements,
        locale="en",
        opponent=opponent,
    )

    assert est_vi.one_sided_match is True
    assert est_vi.micro_score <= 83, "One-sided stomp should not inflate Micro to Master/GM"
    assert est_vi.overall_score == round((est_vi.macro_score + est_vi.micro_score) / 2.0)
    assert "hãm trần" in (est_vi.micro_rank.reason_vi or "")
    assert "moderated" in (est_en.micro_rank.reason_en or "")


def test_one_sided_apm_ratio_and_trade_ratio_flag_reaches_gemini_prompt() -> None:
    """player_apm >= 2.2 * opponent_apm + trade_ratio >= 2.5 triggers one_sided_match in prompt."""
    player = _make_player(1, "TLOU", apm=165.0, sq=82, result="Win")
    opponent = _make_player(2, "SlowOpp", apm=65.0, sq=50, result="Loss")
    parsed = ParsedReplayData(
        replay_hash="a" * 64,
        parser_engine="synthetic",
        map_name="Lockdown LE",
        duration_sec=540,
        matchup="TvT",
        region="US",
        players={1: player, 2: opponent},
        unit_deaths=[],
    )
    summary = build_deterministic_summary(parsed=parsed, perspective_slot=1, locale="vi")
    # Manually inject a lopsided 3.0x engagement and re-estimate
    engs = [
        MajorEngagement(
            engagement_id="E1",
            start_sec=320,
            end_sec=360,
            player_army_before=2000,
            opponent_army_before=1600,
            player_lost_value=300,
            opponent_lost_value=900,
            trade_ratio=3.0,
            location_hint="Mid Map",
        )
    ]
    summary.estimated_performance_rank = estimate_performance_rank(
        player=player,
        duration_sec=540,
        archetype_category="macro",
        engagements=engs,
        locale="vi",
        opponent=opponent,
    )
    assert summary.estimated_performance_rank.one_sided_match is True
    prompt = build_user_prompt(summary)
    assert "ONE_SIDED_MATCH=true" in prompt


def test_even_match_does_not_trigger_one_sided_cap() -> None:
    """Evenly matched competitive games keep one_sided_match=False and full micro ceiling."""
    player = _make_player(1, "Maru", apm=240.0, sq=95, result="Win")
    opponent = _make_player(2, "Serral", apm=235.0, sq=94, result="Loss")
    engagements = [
        MajorEngagement(
            engagement_id="E1",
            start_sec=400,
            end_sec=450,
            player_army_before=3200,
            opponent_army_before=3200,
            player_lost_value=900,
            opponent_lost_value=2100,
            trade_ratio=2.33,
            location_hint="Center",
        )
    ]

    est = estimate_performance_rank(
        player=player,
        duration_sec=540,
        archetype_category="macro",
        engagements=engagements,
        locale="en",
        opponent=opponent,
    )
    assert est.one_sided_match is False
    assert est.micro_score >= 88


def test_vietnamese_locale_outputs_vietnamese_across_all_deterministic_layers() -> None:
    """When locale='vi', Layer 1 reasons, Layer 3 fault contexts & positive highlights use Vietnamese."""
    player = _make_player(1, "TLOU", apm=145.0, sq=82, result="Win")
    opponent = _make_player(2, "Opponent", apm=120.0, sq=70, result="Loss")
    parsed = ParsedReplayData(
        replay_hash="b" * 64,
        parser_engine="synthetic",
        map_name="Alcyone LE",
        game_version="5.0.14",
        duration_sec=540,
        matchup="TvT",
        region="US",
        players={1: player, 2: opponent},
    )
    summary_vi = build_deterministic_summary(parsed=parsed, perspective_slot=1, locale="vi")
    assert all(
        "did not match" not in r.lower() and "key structures before" not in r.lower()
        for r in summary_vi.layer1_archetype.detection_reasons
    )
    assert all(
        "longest early supply block" not in f.context.lower()
        and "worker production paused" not in f.context.lower()
        for f in summary_vi.layer3_snowball_analysis.earliest_root_faults
    )
    assert summary_vi.positive_highlights
    assert all(
        "closed out the match" not in h.summary.lower()
        and "maintained clean supply" not in h.summary.lower()
        for h in summary_vi.positive_highlights
    )
