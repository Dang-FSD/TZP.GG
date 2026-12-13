"""Tests for A3 Post-Game Badges (`app/analytics/badges.py`).

Badge rules (pure math, stable codes only):
- CLEAN_SUPPLY: 0 supply blocks before 06:00 and total block < 2% of duration.
- WORKER_ENGINE: workers at 05:00 met the archetype-adjusted target
  (relaxed for Timing/All-in/Cheese via the Layer 2 multipliers).
- ZERO_FLOAT: early unspent minerals under target and SQ on/above target.
- TRADE_MASTER: a fight with >= 1500 total lost value traded at >= 1.5x,
  never awarded when `one_sided_match` is true.
"""

from __future__ import annotations

from app.analytics.badges import extract_match_badges
from app.analytics.benchmark_loader import evaluate_benchmarks
from app.analytics.pipeline import build_deterministic_summary
from app.schemas.summary import DeterministicSummary, MajorEngagement
from app.schemas.telemetry import (
    BuildEvent,
    ParsedReplayData,
    PlayerTelemetry,
    SupplyBlockInterval,
    TelemetryPoint,
    UnitDeathRecord,
)


def _timeline(
    *,
    workers_at_5m: int = 40,
    unspent: int = 120,
) -> list[TelemetryPoint]:
    points: list[TelemetryPoint] = []
    for sec in range(0, 641, 10):
        if sec < 300:
            workers = max(12, round(12 + (workers_at_5m - 12) * sec / 300))
        else:
            workers = min(80, workers_at_5m + (sec - 300) // 20)
        points.append(
            TelemetryPoint(
                sec=sec,
                workers=workers,
                army_value_minerals=min(2400, sec * 4),
                army_value_gas=min(800, sec),
                unspent_minerals=unspent,
                unspent_gas=20,
                collection_rate_minerals=1500.0,
                collection_rate_gas=300.0,
                supply_used=min(180, 12 + sec // 4),
                supply_cap=min(200, 27 + sec // 4),
                apm=150.0,
            )
        )
    return points


def _player(
    slot: int,
    name: str,
    *,
    apm: float = 150.0,
    sq: int = 95,
    result: str = "Win",
    workers_at_5m: int = 40,
    unspent: int = 120,
    supply_blocks: list[SupplyBlockInterval] | None = None,
    timeline: list[TelemetryPoint] | None = None,
) -> PlayerTelemetry:
    return PlayerTelemetry(
        slot_id=1 if slot == 1 else 2,
        name=name,
        race="Terran",
        result=result,  # type: ignore[arg-type]
        mmr=2300,
        league="Silver 1",
        apm=apm,
        spending_quotient=sq,
        timeline=timeline if timeline is not None else _timeline(
            workers_at_5m=workers_at_5m, unspent=unspent
        ),
        build_order=[
            BuildEvent(sec=17, supply=14, name="SupplyDepot"),
            BuildEvent(sec=40, supply=16, name="Barracks"),
            BuildEvent(sec=106, supply=20, name="CommandCenter"),
            BuildEvent(sec=134, supply=22, name="Factory"),
        ],
        supply_blocks=supply_blocks or [],
    )


def _engagement(
    *,
    player_lost: int = 500,
    opponent_lost: int = 1000,
    trade_ratio: float | None = None,
) -> MajorEngagement:
    if trade_ratio is None:
        trade_ratio = round(opponent_lost / player_lost, 2) if player_lost else 9.99
    return MajorEngagement(
        engagement_id="E1",
        start_sec=400,
        end_sec=430,
        player_army_before=2500,
        opponent_army_before=2000,
        player_lost_value=player_lost,
        opponent_lost_value=opponent_lost,
        trade_ratio=trade_ratio,
        location_hint="TOP_LEFT",
    )


def _badges_of(player: PlayerTelemetry, **kwargs) -> list[str]:
    kwargs.setdefault("duration_sec", 640)
    kwargs.setdefault("archetype_category", "macro")
    if "layer2" not in kwargs and "engagements" not in kwargs:
        kwargs["layer2"] = evaluate_benchmarks(
            player=player,
            duration_sec=640,
            archetype_category=kwargs.get("archetype_category", "macro"),  # type: ignore[arg-type]
            target_league_override="Gold",
        )
    return [b.code for b in extract_match_badges(player, **kwargs)]


# ---------------------------------------------------------------------------
# Individual badge rules (direct extraction)
# ---------------------------------------------------------------------------

def test_clean_supply_requires_no_block_before_6m_and_under_2pct_total():
    assert "CLEAN_SUPPLY" in _badges_of(_player(1, "Clean"))
    # A short late block (10s over 640s = 1.56%) keeps the badge.
    late = _player(1, "Late", supply_blocks=[SupplyBlockInterval(start_sec=500, end_sec=510)])
    assert "CLEAN_SUPPLY" in _badges_of(late)
    # Any block before 06:00 loses it, even a brief one.
    early = _player(1, "Blocked", supply_blocks=[SupplyBlockInterval(start_sec=100, end_sec=110)])
    assert "CLEAN_SUPPLY" not in _badges_of(early)


def test_worker_engine_uses_archetype_adjusted_5m_target():
    # Gold Terran target is 35 workers @05:00 (macro).
    assert "WORKER_ENGINE" in _badges_of(_player(1, "Macro", workers_at_5m=40))
    assert "WORKER_ENGINE" not in _badges_of(_player(1, "Slow", workers_at_5m=20))
    # All-in relaxes the 05:00 target to 35 * 0.50 = 17.5, so 20 workers pass.
    allin_player = _player(1, "AllIn", workers_at_5m=20)
    layer2_allin = evaluate_benchmarks(
        player=allin_player, duration_sec=640,
        archetype_category="all_in", target_league_override="Gold",
    )
    badges = extract_match_badges(
        allin_player, duration_sec=640, layer2=layer2_allin,
        archetype_category="all_in",
    )
    assert "WORKER_ENGINE" in [b.code for b in badges]


def test_zero_float_requires_low_early_float_and_target_sq():
    assert "ZERO_FLOAT" in _badges_of(_player(1, "Tidy", sq=95, unspent=120))
    assert "ZERO_FLOAT" not in _badges_of(_player(1, "LowSQ", sq=40, unspent=120))
    assert "ZERO_FLOAT" not in _badges_of(_player(1, "Floater", sq=95, unspent=900))


def test_trade_master_requires_big_fight_and_1_5x_trade():
    player = _player(1, "Fighter")
    assert "TRADE_MASTER" in _badges_of(player, engagements=[_engagement()])
    # Same ratio but the fight is below the 1500-value threshold.
    assert "TRADE_MASTER" not in _badges_of(
        player, engagements=[_engagement(player_lost=450, opponent_lost=900)]
    )
    # Big fight but a losing trade ratio.
    assert "TRADE_MASTER" not in _badges_of(
        player, engagements=[_engagement(player_lost=1000, opponent_lost=1400)]
    )


def test_trade_master_never_awarded_when_one_sided():
    player = _player(1, "Fighter")
    badges = extract_match_badges(
        player, duration_sec=640, engagements=[_engagement()],
        archetype_category="macro", one_sided_match=True,
        layer2=evaluate_benchmarks(
            player=player, duration_sec=640,
            archetype_category="macro", target_league_override="Gold",
        ),
    )
    assert "TRADE_MASTER" not in [b.code for b in badges]


# ---------------------------------------------------------------------------
# Pipeline integration
# ---------------------------------------------------------------------------

def _clean_replay(*, opponent_apm: float = 150.0) -> ParsedReplayData:
    player = _player(1, "CleanPro", apm=150.0, sq=95, workers_at_5m=40, unspent=120)
    opponent = _player(
        2, "Rival", apm=opponent_apm, sq=70, result="Loss",
        workers_at_5m=38, unspent=200,
    )
    deaths = [
        *[UnitDeathRecord(sec=400 + i, owner_slot=1, unit_name="Marine", mineral_cost=100, gas_cost=0, x=20, y=180) for i in range(5)],
        *[UnitDeathRecord(sec=402 + i, owner_slot=2, unit_name="Marine", mineral_cost=100, gas_cost=0, x=22, y=182) for i in range(10)],
    ]
    return ParsedReplayData(
        replay_hash="d" * 64,
        parser_engine="synthetic",
        map_name="Alcyone LE",
        duration_sec=640,
        matchup="TvT",
        players={1: player, 2: opponent},
        unit_deaths=deaths,
    )


def test_pipeline_awards_all_four_badges_on_a_clean_win():
    summary = build_deterministic_summary(_clean_replay(), perspective_slot=1, locale="en")
    assert summary.estimated_performance_rank.one_sided_match is False
    assert [b.code for b in summary.badges] == [
        "CLEAN_SUPPLY",
        "WORKER_ENGINE",
        "ZERO_FLOAT",
        "TRADE_MASTER",
    ]
    trade = next(b for b in summary.badges if b.code == "TRADE_MASTER")
    assert trade.value == 2.0
    assert trade.badge_code == "TRADE_MASTER"
    # Overall formula untouched by badges.
    perf = summary.estimated_performance_rank
    assert perf.overall_score == round((perf.macro_score + perf.micro_score) / 2)


def test_pipeline_withholds_trade_master_when_one_sided():
    # Opponent 0 APM (AFK) withholds TRADE_MASTER as well as macro discipline badges (SC2-B06).
    afk_summary = build_deterministic_summary(
        _clean_replay(opponent_apm=0.0), perspective_slot=1, locale="vi"
    )
    afk_perf = afk_summary.estimated_performance_rank
    assert afk_perf.one_sided_match is True
    assert afk_perf.one_sided_reason_vi is not None and "0 APM" in afk_perf.one_sided_reason_vi
    afk_codes = [b.code for b in afk_summary.badges]
    assert "TRADE_MASTER" not in afk_codes
    assert "CLEAN_SUPPLY" not in afk_codes
    assert "ZERO_FLOAT" not in afk_codes

    # Non-AFK one-sided stomp (150 vs 35 APM, >= 300s) still withholds TRADE_MASTER
    # while preserving CLEAN_SUPPLY / ZERO_FLOAT.
    stomp_summary = build_deterministic_summary(
        _clean_replay(opponent_apm=35.0), perspective_slot=1, locale="vi"
    )
    assert stomp_summary.estimated_performance_rank.one_sided_match is True
    stomp_codes = [b.code for b in stomp_summary.badges]
    assert "TRADE_MASTER" not in stomp_codes
    assert "CLEAN_SUPPLY" in stomp_codes
    assert "ZERO_FLOAT" in stomp_codes


def test_badges_default_to_empty_for_legacy_summaries():
    summary = build_deterministic_summary(_clean_replay(), perspective_slot=1, locale="en")
    legacy = summary.model_dump(mode="json")
    legacy.pop("badges", None)
    restored = DeterministicSummary.model_validate(legacy)
    assert restored.badges == []
