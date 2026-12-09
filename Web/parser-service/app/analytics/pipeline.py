"""Orchestrates Layer 1 -> Layer 2 -> Layer 3 + Positive Highlights into a 3-8 KB summary."""

from __future__ import annotations

from typing import Literal

from app.analytics.archetype_detector import detect_match_archetype
from app.analytics.benchmark_loader import estimate_performance_rank, evaluate_benchmarks
from app.analytics.snowball_tracer import trace_snowball_causes
from app.schemas.summary import (
    BenchmarkComparison,
    DeterministicSummary,
    MatchContext,
    PlayerSummaryInfo,
    PositiveHighlight,
    SnowballAnalysis,
)
from app.schemas.telemetry import ParsedReplayData, PlayerTelemetry


def _fmt_mmss(sec: int) -> str:
    return f"{sec // 60:02d}:{sec % 60:02d}"


def extract_positive_highlights(
    player: PlayerTelemetry,
    opponent: PlayerTelemetry,
    layer2: BenchmarkComparison,
    layer3: SnowballAnalysis,
) -> list[PositiveHighlight]:
    """Deterministically extract 1-4 concrete positive signals for constructive coaching."""
    highlights: list[PositiveHighlight] = []

    # 1. Favorable major engagements (trade_ratio >= 1.2)
    for eng in layer3.major_engagements:
        if eng.trade_ratio >= 1.2:
            highlights.append(
                PositiveHighlight(
                    highlight_id="P_TMP",
                    category="engagement",
                    metric_or_timestamp=f"{_fmt_mmss(eng.start_sec)} ({eng.engagement_id}, {eng.trade_ratio}x trade)",
                    summary=(
                        f"Dominant trade at {_fmt_mmss(eng.start_sec)} ({eng.engagement_id}): "
                        f"eliminated {eng.opponent_lost_value} enemy army value while losing only {eng.player_lost_value}."
                    ),
                )
            )

    # 2. Layer 2 metrics meeting or exceeding next-rank target
    metric_labels = {
        "spending_quotient": "Spending Quotient (SQ)",
        "supply_block_before_6m_sec": "Early Supply Control (<06:00)",
        "workers_at_5m": "5:00 Worker Count",
        "workers_at_7m": "7:00 Worker Count",
        "avg_unspent_minerals_early": "Early Resource Spending",
        "macro_mechanic_efficiency_pct": "Macro Mechanic Efficiency",
    }
    for key, md in layer2.metrics.items():
        if md.status in ("above_target", "on_target"):
            label = metric_labels.get(key, key)
            highlights.append(
                PositiveHighlight(
                    highlight_id="P_TMP",
                    category="benchmark",
                    metric_or_timestamp=f"{label}: {md.actual} vs {md.target} ({layer2.target_league} target)",
                    summary=f"Hit {layer2.target_league}-tier benchmark on {label} ({md.actual} vs target {md.target}).",
                )
            )

    # 3. Clean early supply discipline (no genuine early supply block detected in Layer 3)
    has_early_sb_fault = any(f.fault_type == "EARLY_SUPPLY_BLOCK" for f in layer3.earliest_root_faults)
    if not has_early_sb_fault:
        highlights.append(
            PositiveHighlight(
                highlight_id="P_TMP",
                category="supply_discipline",
                metric_or_timestamp="00:00 - 06:00 (0 major supply blocks)",
                summary="Maintained clean supply production throughout the critical first 6 minutes.",
            )
        )

    # 4. Outperformed opponent's Spending Quotient significantly
    if player.spending_quotient >= opponent.spending_quotient + 10 and player.spending_quotient >= 60:
        highlights.append(
            PositiveHighlight(
                highlight_id="P_TMP",
                category="economy",
                metric_or_timestamp=f"SQ {player.spending_quotient} vs Opponent {opponent.spending_quotient}",
                summary=(
                    f"Converted resources much more efficiently than opponent "
                    f"(Spending Quotient {player.spending_quotient} vs {opponent.spending_quotient})."
                ),
            )
        )

    # 5. Match victory acknowledgment
    if player.result == "Win" and len(highlights) < 4:
        highlights.append(
            PositiveHighlight(
                highlight_id="P_TMP",
                category="victory",
                metric_or_timestamp="Match Result: Win",
                summary="Closed out the match for a decisive ladder victory.",
            )
        )

    # Guarantee at least 1 constructive signal even in rough losses
    if not highlights:
        highlights.append(
            PositiveHighlight(
                highlight_id="P_TMP",
                category="economy",
                metric_or_timestamp=f"SQ {player.spending_quotient} | APM {player.apm}",
                summary=(
                    f"Maintained active gameplay ({player.apm} APM, SQ {player.spending_quotient}) "
                    "and completed the match with clear replay data to build from."
                ),
            )
        )

    selected = highlights[:4]
    for idx, item in enumerate(selected, start=1):
        item.highlight_id = f"P{idx}"
    return selected


def build_deterministic_summary(
    parsed: ParsedReplayData,
    perspective_slot: Literal[1, 2] = 1,
    target_league_override: str | None = None,
    locale: Literal["vi", "en"] = "vi",
) -> DeterministicSummary:
    """Transform full parsed telemetry into the 3-layer deterministic summary."""
    opp_slot: Literal[1, 2] = 2 if perspective_slot == 1 else 1
    player = parsed.players[perspective_slot]
    opponent = parsed.players[opp_slot]

    layer1 = detect_match_archetype(player, opponent)
    layer2 = evaluate_benchmarks(
        player=player,
        duration_sec=parsed.duration_sec,
        archetype_category=layer1.archetype_category,
        target_league_override=target_league_override,
    )
    layer3 = trace_snowball_causes(
        player=player,
        opponent=opponent,
        archetype_category=layer1.archetype_category,
        unit_deaths=parsed.unit_deaths,
    )
    perf_rank = estimate_performance_rank(
        player=player,
        duration_sec=parsed.duration_sec,
        archetype_category=layer1.archetype_category,
        engagements=layer3.major_engagements,
        locale=locale,
        opponent=opponent,
    )
    positives = extract_positive_highlights(
        player=player,
        opponent=opponent,
        layer2=layer2,
        layer3=layer3,
    )

    match_ctx = MatchContext(
        map_name=parsed.map_name,
        matchup=parsed.matchup,
        duration_sec=parsed.duration_sec,
        player=PlayerSummaryInfo(
            name=player.name,
            race=player.race,
            result=player.result,
            mmr=player.mmr,
            league=player.league or "Unranked",
            apm=player.apm,
            spending_quotient=player.spending_quotient,
        ),
        opponent=PlayerSummaryInfo(
            name=opponent.name,
            race=opponent.race,
            result=opponent.result,
            mmr=opponent.mmr,
            league=opponent.league or "Unranked",
            apm=opponent.apm,
            spending_quotient=opponent.spending_quotient,
        ),
    )

    return DeterministicSummary(
        replay_hash=parsed.replay_hash,
        match_context=match_ctx,
        layer1_archetype=layer1,
        layer2_benchmark_comparison=layer2,
        layer3_snowball_analysis=layer3,
        estimated_performance_rank=perf_rank,
        positive_highlights=positives,
    )
