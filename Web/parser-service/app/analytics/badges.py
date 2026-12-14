"""A3: Post-game badges (huy chương sau trận), computed with pure math.

Only stable badge codes (plus a numeric evidence value) are produced here;
display labels are resolved by the client's i18n so a badge can never be
stored in the wrong language. `DRILL_PASSED` is attached by the server, not
by this module. `TRADE_MASTER` is never awarded in a one-sided match.
"""

from __future__ import annotations

from typing import Any

from app.analytics.benchmark_loader import evaluate_benchmarks, get_worker_5m_target
from app.core.extractor import (
    filter_penalized_supply_blocks,
    get_workers_at_sec,
    safe_trade_ratio,
    total_supply_block_sec,
)
from app.schemas.summary import (
    ArchetypeCategory,
    BenchmarkComparison,
    MajorEngagement,
    MatchBadge,
    SnowballAnalysis,
)
from app.schemas.telemetry import PlayerTelemetry

_ON_OR_ABOVE_TARGET = ("above_target", "on_target")
_RACE_FALLBACK_WORKERS_5M: dict[str, float] = {
    "Terran": 44.0,
    "Zerg": 52.0,
    "Protoss": 49.0,
}


def _is_opponent_afk(
    player: PlayerTelemetry,
    opponent: PlayerTelemetry | None,
    perf_rank: Any | None = None,
) -> bool:
    """Return True when the opponent had 0 APM (AFK/instant leave) while the player acted."""
    if opponent is not None:
        return opponent.apm <= 0 and player.apm > 0
    if perf_rank is not None:
        reason_en = getattr(perf_rank, "one_sided_reason_en", None) or ""
        reason_vi = getattr(perf_rank, "one_sided_reason_vi", None) or ""
        if "0 apm" in reason_en.lower() or "0 apm" in reason_vi.lower():
            return True
    return False


def _effective_trade_ratio(engagement: MajorEngagement) -> float:
    if engagement.opponent_lost_value > 0 or engagement.player_lost_value > 0:
        return safe_trade_ratio(engagement.opponent_lost_value, engagement.player_lost_value)
    return round(max(0.0, min(9.99, float(engagement.trade_ratio))), 2)


def extract_match_badges(
    player: PlayerTelemetry,
    *,
    opponent: PlayerTelemetry | None = None,
    duration_sec: int | None = None,
    layer2: BenchmarkComparison | None = None,
    engagements: list[MajorEngagement] | None = None,
    layer3: SnowballAnalysis | None = None,
    archetype_category: ArchetypeCategory | str | None = None,
    one_sided_match: bool = False,
    **kwargs: Any,
) -> list[MatchBadge]:
    """Compute earned post-game badges from deterministic telemetry only.

    Accepts the pipeline's layer-2/layer-3 objects; when they are not supplied
    the benchmark comparison is recomputed with the same archetype-adjusted
    targets used by Layer 2, so Timing/All-in/Cheese worker goals stay relaxed.
    """
    # Aliases tolerated for callers that use the fuller layer names.
    if layer2 is None:
        layer2 = kwargs.get("benchmark_comparison") or kwargs.get("benchmark")
    if engagements is None:
        snowball = layer3 or kwargs.get("snowball_analysis")
        engagements = list(snowball.major_engagements) if snowball is not None else []
    else:
        engagements = list(engagements)
    if archetype_category is None:
        archetype_category = kwargs.get("archetype") or "macro"
    matchup: str | None = kwargs.get("matchup")
    perf_rank = (
        kwargs.get("estimated_performance_rank")
        or kwargs.get("perf_rank")
        or kwargs.get("performance_rank")
    )
    if not one_sided_match and perf_rank is not None and getattr(perf_rank, "one_sided_match", False):
        one_sided_match = True
    if duration_sec is None:
        duration_sec = kwargs.get("duration") or kwargs.get("match_duration_sec")
    if duration_sec is None:
        duration_sec = max((pt.sec for pt in player.timeline), default=0)
    duration_sec = int(duration_sec)

    # Resolve Layer 2 metrics (prefer the caller's; recompute as a fallback).
    comparison = layer2
    if comparison is None:
        try:
            comparison = evaluate_benchmarks(
                player=player,
                duration_sec=duration_sec,
                archetype_category=archetype_category,  # type: ignore[arg-type]
                matchup=matchup,
                opponent=opponent,
            )
        except Exception:  # noqa: BLE001 - badges must never break the pipeline
            comparison = None
    metrics = comparison.metrics if comparison is not None else {}

    badges: list[MatchBadge] = []

    # SC2-B06: Macro discipline badges require at least a 5-minute game and a non-AFK opponent.
    opponent_afk = _is_opponent_afk(player, opponent, perf_rank)
    macro_discipline_eligible = duration_sec >= 300 and not opponent_afk

    # CLEAN_SUPPLY: no penalized supply block before 06:00 and total block < 2% of game.
    penalized_blocks = filter_penalized_supply_blocks(player.supply_blocks, player.timeline)
    sb_before_6m = total_supply_block_sec(penalized_blocks, before_sec=360)
    sb_total = total_supply_block_sec(penalized_blocks)
    sb_total_pct = round((sb_total / max(60.0, float(duration_sec))) * 100.0, 2) if duration_sec else (
        0.0 if sb_total == 0 else 100.0
    )
    if macro_discipline_eligible and sb_before_6m == 0 and sb_total_pct < 2.0:
        badges.append(MatchBadge(code="CLEAN_SUPPLY", value=float(sb_total_pct)))

    # WORKER_ENGINE: workers at 05:00 met the archetype- & race-adjusted target.
    # The metric only exists for games reaching 05:00 (see Layer 2), which is
    # also why archetype targets from `evaluate_benchmarks` stay relaxed.
    workers_metric = metrics.get("workers_at_5m")
    if workers_metric is not None and workers_metric.status in _ON_OR_ABOVE_TARGET:
        badges.append(MatchBadge(code="WORKER_ENGINE", value=float(workers_metric.actual)))
    elif workers_metric is None and duration_sec >= 300 and player.timeline:
        w5 = float(get_workers_at_sec(player.timeline, 300))
        try:
            fallback_target = get_worker_5m_target(
                player=player,
                archetype_category=archetype_category,
                target_league_override=comparison.target_league if comparison is not None else None,
                matchup=matchup,
                opponent=opponent,
            )
        except Exception:  # noqa: BLE001 - static race fallback if benchmarks fail to load
            fallback_target = _RACE_FALLBACK_WORKERS_5M.get(player.race, 44.0)
        if w5 >= fallback_target * 0.94:
            badges.append(MatchBadge(code="WORKER_ENGINE", value=w5))

    # ZERO_FLOAT: early unspent minerals under target AND SQ on/above target.
    sq_metric = metrics.get("spending_quotient")
    sq_ok = (
        sq_metric.status in _ON_OR_ABOVE_TARGET
        if sq_metric is not None
        else player.spending_quotient >= 65
    )
    unspent_metric = metrics.get("avg_unspent_minerals_early")
    early_pts = [pt for pt in player.timeline if 60 <= pt.sec <= min(420, duration_sec)]
    if unspent_metric is not None:
        unspent_ok = unspent_metric.status in _ON_OR_ABOVE_TARGET
    elif early_pts:
        avg_unspent = sum(pt.unspent_minerals for pt in early_pts) / len(early_pts)
        unspent_ok = avg_unspent <= 400.0
    else:
        # No early samples recorded: only the SQ signal can be judged.
        unspent_ok = True
    if macro_discipline_eligible and sq_ok and unspent_ok:
        badges.append(MatchBadge(code="ZERO_FLOAT", value=float(player.spending_quotient)))

    # TRADE_MASTER: a major fight (>= 1500 total lost) traded at >= 1.5x.
    # Never awarded in one-sided matches, where trade ratios prove little.
    if not one_sided_match:
        best_trade: float | None = None
        for eng in engagements:
            if eng.player_lost_value + eng.opponent_lost_value < 1500:
                continue
            ratio = _effective_trade_ratio(eng)
            if ratio >= 1.5 and (best_trade is None or ratio > best_trade):
                best_trade = ratio
        if best_trade is not None:
            badges.append(MatchBadge(code="TRADE_MASTER", value=float(best_trade)))

    return badges
