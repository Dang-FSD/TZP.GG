"""Layer 2: Rank & Matchup Benchmark Injection + Deterministic Performance Rank Estimator (v2).

Loads target metrics for the player's next ladder league, adjusts expectations by
archetype category and all 9 matchups, and deterministically estimates single-match
`estimated_performance_rank` (Bronze 3 -> Grandmaster) calibrated for modern LotV
(12-worker Faster 22.4 loops/s) with zero AI token cost:
- 1s supply-block awareness (`raw` vs `penalized`, `<01:15` opening & `>=198/200` max grace,
  phase-weighted `01:15-07:00` golden macro window).
- Archetype-aware Macro (`1_base_allin`, `2_base_timing`, `standard_macro`), harass-resilient
  worker production credit, modern LotV SQ curve, and low-income SQ guard.
- Bayesian sample-size damped Micro with Lanchester army-advantage adjustment and
  race-normalized bounded APM role.
"""

from __future__ import annotations

import json
from functools import lru_cache
from itertools import pairwise
from pathlib import Path
from typing import Any, Literal

from app.analytics.archetype_detector import detect_macro_archetype
from app.core.extractor import (
    compute_phase_weighted_supply_block_sec,
    compute_player_spending_quotient,
    extract_supply_blocks_from_timeline,
    filter_penalized_supply_blocks,
    get_workers_at_sec,
    infer_matchup,
    safe_trade_ratio,
    total_supply_block_sec,
)
from app.schemas.summary import (
    ArchetypeCategory,
    BenchmarkComparison,
    EstimatedPerformanceRank,
    MajorEngagement,
    MetricDelta,
    RankEstimate,
)
from app.schemas.telemetry import PlayerTelemetry, SupplyBlockInterval, UnitDeathRecord

BENCHMARKS_PATH = Path(__file__).parent / "benchmarks.json"
_WORKER_NAMES = {"SCV", "Probe", "Drone"}

LOWER_IS_BETTER = {
    "supply_block_before_6m_sec",
    "total_supply_block_sec",
    "avg_unspent_minerals_early",
}

# Ordered benchmark reference tiers mapped to continuous index 0.0..6.0
RANK_SCORE_LEVELS: list[tuple[str, float]] = [
    ("Bronze", 0.0),
    ("Silver", 1.0),
    ("Gold", 2.0),
    ("Platinum", 3.0),
    ("Diamond", 4.0),
    ("Master", 5.0),
    ("Grandmaster", 6.0),
]


@lru_cache(maxsize=1)
def _load_benchmarks_data() -> dict[str, Any]:
    with open(BENCHMARKS_PATH, encoding="utf-8") as fh:
        return json.load(fh)


def infer_next_target_league(current_league: str | None, mmr: int | None = None) -> str:
    """Resolve the player's next ladder tier as their coaching benchmark target."""
    ladder: list[str] = _load_benchmarks_data()["rank_ladder"]

    base_tier: str | None = None
    if current_league:
        cleaned = current_league.strip().split()[0].capitalize()
        if cleaned in ladder:
            base_tier = cleaned

    if base_tier is None and mmr is not None:
        if mmr < 2100:
            base_tier = "Bronze"
        elif mmr < 2450:
            base_tier = "Silver"
        elif mmr < 2800:
            base_tier = "Gold"
        elif mmr < 3200:
            base_tier = "Platinum"
        elif mmr < 4200:
            base_tier = "Diamond"
        elif mmr < 5200:
            base_tier = "Master"
        else:
            base_tier = "Grandmaster"

    if base_tier is None:
        return "Diamond"

    idx = ladder.index(base_tier)
    next_idx = min(len(ladder) - 1, idx + 1)
    return ladder[max(1, next_idx)]


def _build_metric_delta(metric_key: str, actual: float, target: float) -> MetricDelta:
    delta = round(actual - target, 1)
    if metric_key in LOWER_IS_BETTER:
        if actual <= target * 0.95:
            status = "above_target"
        elif actual <= target * 1.10:
            status = "on_target"
        else:
            status = "below_target"
    else:
        if actual >= target * 1.03:
            status = "above_target"
        elif actual >= target * 0.94:
            status = "on_target"
        else:
            status = "below_target"
    return MetricDelta(
        actual=round(actual, 1),
        target=round(target, 1),
        delta=delta,
        status=status,
    )


def _resolve_matchup_code(
    player: PlayerTelemetry | None = None,
    matchup: str | None = None,
    opponent: PlayerTelemetry | None = None,
) -> str | None:
    """Resolve canonical matchup string like 'ZvZ', 'PvP', 'TvT', or 'TvZ'."""
    if matchup and matchup.strip():
        raw = matchup.strip()
        if len(raw) == 3 and raw[1].lower() == "v":
            return f"{raw[0].upper()}v{raw[2].upper()}"
        return raw
    if player is not None and opponent is not None:
        return infer_matchup(player.race, opponent.race)
    return None


def _get_matchup_multipliers(
    data: dict[str, Any],
    player: PlayerTelemetry | None = None,
    matchup: str | None = None,
    opponent: PlayerTelemetry | None = None,
) -> dict[str, float]:
    """Return Layer 2 mirror/non-mirror matchup pace multipliers from benchmarks.json (SC2-B03)."""
    code = _resolve_matchup_code(player=player, matchup=matchup, opponent=opponent)
    if not code:
        return {}
    return data.get("matchup_multipliers", {}).get(code, {})


def _get_scoring_matchup_multipliers(
    data: dict[str, Any],
    player: PlayerTelemetry | None = None,
    matchup: str | None = None,
    opponent: PlayerTelemetry | None = None,
) -> dict[str, float]:
    """Return 9-matchup empirical LotV worker multipliers for v2 scoring."""
    code = _resolve_matchup_code(player=player, matchup=matchup, opponent=opponent)
    if not code:
        return {}
    v2 = data.get("scoring_curves_v2", {}).get("matchup_worker_multipliers", {})
    if code in v2:
        return v2[code]
    return data.get("matchup_multipliers", {}).get(code, {})


def _resolve_supply_block_breakdown(
    player: PlayerTelemetry,
) -> tuple[list[SupplyBlockInterval], list[SupplyBlockInterval], float, float, float]:
    """Return `(raw_blocks, penalized_blocks, raw_sec, penalized_sec, phase_weighted_sec)`."""
    has_explicit_parser_metrics = (
        player.raw_supply_block_sec is not None or player.penalized_supply_block_sec is not None
    )

    if player.raw_supply_blocks:
        raw_blocks = list(player.raw_supply_blocks)
    elif player.supply_blocks or has_explicit_parser_metrics:
        raw_blocks = list(player.supply_blocks)
    elif player.timeline and any(pt.supply_cap > 0 for pt in player.timeline):
        raw_blocks = extract_supply_blocks_from_timeline(player.timeline)
    else:
        raw_blocks = []

    if player.penalized_supply_block_sec is not None and not player.supply_blocks:
        pen_blocks: list[SupplyBlockInterval] = []
    elif player.supply_blocks:
        pen_blocks = filter_penalized_supply_blocks(player.supply_blocks, player.timeline)
    else:
        pen_blocks = filter_penalized_supply_blocks(raw_blocks, player.timeline)

    raw_sec = (
        float(player.raw_supply_block_sec)
        if player.raw_supply_block_sec is not None
        else float(total_supply_block_sec(raw_blocks))
    )
    pen_sec = float(total_supply_block_sec(pen_blocks))
    weighted_sec = (
        float(player.phase_weighted_supply_block_sec)
        if player.phase_weighted_supply_block_sec is not None and pen_sec > 0
        else compute_phase_weighted_supply_block_sec(pen_blocks, player.build_order)
    )
    return raw_blocks, pen_blocks, raw_sec, pen_sec, weighted_sec


def get_worker_5m_target(
    player: PlayerTelemetry,
    archetype_category: ArchetypeCategory | str = "macro",
    target_league_override: str | None = None,
    matchup: str | None = None,
    opponent: PlayerTelemetry | None = None,
) -> float:
    """Resolve race-, league-, archetype-, and matchup-adjusted 05:00 worker target."""
    data = _load_benchmarks_data()
    race_key = player.race if player.race in data["macro_defaults"] else "Terran"
    target_league = target_league_override or infer_next_target_league(player.league, player.mmr)
    if target_league not in data["macro_defaults"][race_key]:
        target_league = "Diamond"
    base_val = float(data["macro_defaults"][race_key][target_league]["workers_at_5m"])
    arch_mult = float(
        data["archetype_multipliers"].get(str(archetype_category), {}).get("workers_at_5m", 1.0)
    )
    matchup_mult = float(
        _get_matchup_multipliers(
            data, player=player, matchup=matchup, opponent=opponent
        ).get("workers_at_5m", 1.0)
    )
    return round(base_val * arch_mult * matchup_mult, 1)


def evaluate_benchmarks(
    player: PlayerTelemetry,
    duration_sec: int,
    archetype_category: ArchetypeCategory,
    target_league_override: str | None = None,
    matchup: str | None = None,
    opponent: PlayerTelemetry | None = None,
) -> BenchmarkComparison:
    """Compare player's actual telemetry against archetype- & matchup-adjusted rank targets."""
    data = _load_benchmarks_data()
    race_key = player.race if player.race in data["macro_defaults"] else "Terran"
    target_league = target_league_override or infer_next_target_league(player.league, player.mmr)
    if target_league not in data["macro_defaults"][race_key]:
        target_league = "Diamond"

    base_targets: dict[str, float] = dict(data["macro_defaults"][race_key][target_league])
    mults: dict[str, float] = data["archetype_multipliers"].get(archetype_category, {})
    matchup_mults: dict[str, float] = _get_matchup_multipliers(
        data, player=player, matchup=matchup, opponent=opponent
    )

    adjusted_targets: dict[str, float] = {}
    for k, v in base_targets.items():
        adjusted_targets[k] = round(v * mults.get(k, 1.0) * matchup_mults.get(k, 1.0), 1)

    metrics: dict[str, MetricDelta] = {}

    if duration_sec >= 300:
        w5 = float(get_workers_at_sec(player.timeline, 300))
        metrics["workers_at_5m"] = _build_metric_delta(
            "workers_at_5m", w5, adjusted_targets["workers_at_5m"]
        )

    if duration_sec >= 420 and archetype_category not in ("all_in", "cheese"):
        w7 = float(get_workers_at_sec(player.timeline, 420))
        metrics["workers_at_7m"] = _build_metric_delta(
            "workers_at_7m", w7, adjusted_targets["workers_at_7m"]
        )

    _, pen_blocks, _, pen_total_sec, _ = _resolve_supply_block_breakdown(player)
    sb_before_6m = float(total_supply_block_sec(pen_blocks, before_sec=360))
    metrics["supply_block_before_6m_sec"] = _build_metric_delta(
        "supply_block_before_6m_sec",
        sb_before_6m,
        adjusted_targets["supply_block_before_6m_sec"],
    )

    metrics["total_supply_block_sec"] = _build_metric_delta(
        "total_supply_block_sec",
        pen_total_sec,
        adjusted_targets["total_supply_block_sec"],
    )

    eff_sq = (
        float(player.spending_quotient)
        if player.spending_quotient > 0
        else float(compute_player_spending_quotient(player.timeline))
    )
    metrics["spending_quotient"] = _build_metric_delta(
        "spending_quotient",
        eff_sq,
        adjusted_targets["spending_quotient"],
    )

    early_pts = [
        pt
        for pt in player.timeline
        if 60 <= pt.sec <= min(420, duration_sec) and pt.supply_used < 190
    ]
    if not early_pts:
        early_pts = [pt for pt in player.timeline if 60 <= pt.sec <= min(420, duration_sec)]
    if early_pts:
        avg_unspent_early = sum(pt.unspent_minerals for pt in early_pts) / len(early_pts)
        metrics["avg_unspent_minerals_early"] = _build_metric_delta(
            "avg_unspent_minerals_early",
            avg_unspent_early,
            adjusted_targets["avg_unspent_minerals_early"],
        )

    if player.macro_mechanic_efficiency_pct is not None:
        metrics["macro_mechanic_efficiency_pct"] = _build_metric_delta(
            "macro_mechanic_efficiency_pct",
            player.macro_mechanic_efficiency_pct,
            adjusted_targets["macro_mechanic_efficiency_pct"],
        )

    return BenchmarkComparison(
        target_league=target_league,
        archetype_category=archetype_category,
        metrics=metrics,
    )


# Unified 0-100 score -> SC2 Rank mapping applied identically to Overall, Macro, and Micro
SCORE_TO_RANK_BANDS: list[tuple[int, int, str]] = [
    (0, 29, "Bronze"),
    (30, 44, "Silver"),
    (45, 59, "Gold"),
    (60, 74, "Platinum"),
    (75, 87, "Diamond"),
    (88, 95, "Master"),
    (96, 100, "Grandmaster"),
]

# Smooth 7-tier score anchors aligned with SCORE_TO_RANK_BANDS midpoints (Bronze -> Grandmaster)
LEAGUE_SCORE_ANCHORS_V2: list[float] = [18.0, 37.0, 52.0, 67.0, 81.0, 92.0, 97.5]


def _zip_curve(anchors: list[float], values: list[float], mult: float = 1.0) -> list[tuple[float, float]]:
    return [(float(a), float(v) * mult) for a, v in zip(anchors, values, strict=False)]


def _score_metric_to_100(
    actual: float,
    tier_values: list[tuple[float, float]],
    lower_is_better: bool = False,
) -> float:
    """Smooth piecewise-linear interpolation onto 0..100 without cliff steps."""
    if not lower_is_better:
        first_score, first_val = tier_values[0]
        if actual <= first_val:
            ratio = max(0.0, actual) / max(1e-6, first_val)
            return max(4.0, first_score * ratio)
        for (sc_a, val_a), (sc_b, val_b) in pairwise(tier_values):
            if actual <= val_b:
                span = max(1e-6, val_b - val_a)
                return sc_a + ((actual - val_a) / span) * (sc_b - sc_a)
        last_score, last_val = tier_values[-1]
        bonus = min(2.5, ((actual - last_val) / max(1e-6, last_val)) * 10.0)
        return min(100.0, last_score + bonus)

    # Lower actual is better (penalized supply block %, early unspent float)
    first_score, first_val = tier_values[0]
    if actual >= first_val:
        excess = actual / max(1e-6, first_val)
        return max(4.0, first_score - min(14.0, (excess - 1.0) * 18.0))
    for (sc_a, val_a), (sc_b, val_b) in pairwise(tier_values):
        if actual >= val_b:
            span = max(1e-6, val_a - val_b)
            return sc_a + ((val_a - actual) / span) * (sc_b - sc_a)
    last_score, last_val = tier_values[-1]
    if last_val > 0 and actual < last_val:
        clean_frac = (last_val - max(0.0, actual)) / last_val
        return min(100.0, last_score + clean_frac * (100.0 - last_score))
    return min(100.0, last_score + 2.0)


def score_to_rank_label(score_0_100: float) -> tuple[str, int | None, str]:
    """Map unified 0..100 score -> (tier, division, display_label) consistently across all 3 cards.

    0-29: Bronze | 30-44: Silver | 45-59: Gold | 60-74: Platinum
    75-87: Diamond | 88-95: Master | 96-100: Grandmaster
    """
    clamped = max(0, min(100, round(score_0_100)))
    if clamped >= 96:
        return "Grandmaster", None, "Grandmaster"

    for lo, hi, tier in SCORE_TO_RANK_BANDS:
        if lo <= clamped <= hi:
            frac = (clamped - lo) / max(1, hi - lo)
            division = 1 if frac >= (2.0 / 3.0) else (2 if frac >= (1.0 / 3.0) else 3)
            return tier, division, f"{tier} {division}"

    return "Bronze", 3, "Bronze 3"


def _make_rank_estimate(
    score_int: int,
    reason_vi: str,
    reason_en: str,
    locale: Literal["vi", "en"],
) -> RankEstimate:
    clamped = max(0, min(100, int(score_int)))
    tier, division, display_label = score_to_rank_label(clamped)
    return RankEstimate(
        tier=tier,
        division=division,
        display_label=display_label,
        score_index=float(clamped),
        reason=reason_vi if locale == "vi" else reason_en,
        reason_vi=reason_vi,
        reason_en=reason_en,
    )


def detect_one_sided_match(
    player: PlayerTelemetry,
    opponent: PlayerTelemetry | None,
    engagements: list[MajorEngagement],
) -> tuple[bool, str | None, str | None]:
    """Detect clearly lopsided matches to prevent micro-score inflation in self-training."""
    if opponent is None:
        return False, None, None

    opp_apm = round(opponent.apm)
    player_apm = round(player.apm)

    if opponent.apm <= 0:
        if player.apm <= 0:
            return False, None, None
        vi = f"Trận thắng miễn phí (đối thủ 0 APM — AFK/thoát trận, so với {player_apm} APM)"
        en = f"Free win (opponent 0 APM — AFK/left, vs {player_apm} APM)"
        return True, vi, en

    max_trade = max(
        (
            safe_trade_ratio(e.opponent_lost_value, e.player_lost_value)
            if (e.opponent_lost_value > 0 or e.player_lost_value > 0)
            else round(max(0.0, min(9.99, e.trade_ratio)), 2)
            for e in engagements
        ),
        default=0.0,
    )

    low_opp_apm = opponent.apm < 55.0 and (
        player.apm >= opponent.apm + 30.0 or player.apm >= 1.55 * opponent.apm
    )
    massive_gap = player.apm >= 2.2 * opponent.apm and max_trade >= 2.5

    if low_opp_apm and massive_gap:
        vi = (
            f"Trận chênh lệch rõ rệt (đối thủ {opp_apm} APM so với {player_apm} APM, "
            f"trade đỉnh {round(max_trade, 2)}x)"
        )
        en = (
            f"One-sided match detected (opponent {opp_apm} APM vs {player_apm} APM, "
            f"peak trade {round(max_trade, 2)}x)"
        )
        return True, vi, en

    if low_opp_apm:
        vi = f"Trận chênh lệch tốc độ thao tác (đối thủ chỉ {opp_apm} APM)"
        en = f"One-sided pace gap (opponent only {opp_apm} APM)"
        return True, vi, en

    if massive_gap:
        vi = f"Trận áp đảo lớn ({player_apm} vs {opp_apm} APM, trade {round(max_trade, 2)}x)"
        en = f"One-sided stomp ({player_apm} vs {opp_apm} APM, trade {round(max_trade, 2)}x)"
        return True, vi, en

    return False, None, None


def _count_harass_worker_losses(
    player: PlayerTelemetry,
    unit_deaths: list[UnitDeathRecord] | None,
) -> tuple[int, int]:
    """Return `(workers_killed_by_5m, workers_killed_by_7m)` caused by the opponent."""
    deaths = unit_deaths or []
    from_deaths_5m = sum(
        1
        for d in deaths
        if d.owner_slot == player.slot_id and d.unit_name in _WORKER_NAMES and d.sec <= 300
    )
    from_deaths_7m = sum(
        1
        for d in deaths
        if d.owner_slot == player.slot_id and d.unit_name in _WORKER_NAMES and d.sec <= 420
    )
    killed_5m = max(int(player.workers_killed_by_opp_before_5m), from_deaths_5m)
    killed_7m = max(killed_5m, from_deaths_7m)
    return killed_5m, killed_7m


def _lanchester_adjusted_trade(eng: MajorEngagement) -> tuple[float, float]:
    """Return `(raw_trade_ratio, lanchester_skill_trade_ratio)` for one engagement."""
    if eng.opponent_lost_value > 0 or eng.player_lost_value > 0:
        raw_tr = safe_trade_ratio(eng.opponent_lost_value, eng.player_lost_value)
    else:
        raw_tr = round(max(0.0, min(9.99, float(eng.trade_ratio))), 2)

    if eng.player_army_before > 0 and eng.opponent_army_before > 0:
        army_ratio = float(eng.player_army_before) / max(300.0, float(eng.opponent_army_before))
        if army_ratio > 1.20 and raw_tr > 1.0:
            # Discount excess trade attributable to entering with a larger army (Lanchester law)
            discount = (1.20 / army_ratio) ** 0.65
            skill_tr = 1.0 + (raw_tr - 1.0) * discount
            return raw_tr, round(min(9.99, skill_tr), 3)
        if army_ratio < 0.85 and raw_tr > 0.90:
            boost = min(1.15, (0.85 / max(0.45, army_ratio)) ** 0.25)
            return raw_tr, round(min(9.99, raw_tr * boost), 3)

    return raw_tr, raw_tr


def estimate_performance_rank(
    player: PlayerTelemetry,
    duration_sec: int,
    archetype_category: ArchetypeCategory,
    engagements: list[MajorEngagement],
    locale: Literal["vi", "en"] = "vi",
    opponent: PlayerTelemetry | None = None,
    matchup: str | None = None,
    *,
    unit_deaths: list[UnitDeathRecord] | None = None,
    qualified_engagements_count: int | None = None,
    total_army_value_traded: int | None = None,
) -> EstimatedPerformanceRank:
    """Deterministically estimate independent Macro & Micro (0-100) and Overall = Avg(Macro, Micro)."""
    data = _load_benchmarks_data()
    v2 = data["scoring_curves_v2"]
    anchors = [float(item[0]) for item in v2.get("score_anchors", [])] or LEAGUE_SCORE_ANCHORS_V2
    race_key = player.race if player.race in v2["macro"] else "Terran"
    race_curves: dict[str, list[float]] = v2["macro"][race_key]
    micro_curves: dict[str, Any] = v2["micro"]
    mults: dict[str, float] = data["archetype_multipliers"].get(archetype_category, {})
    mu_mults = _get_scoring_matchup_multipliers(
        data, player=player, matchup=matchup, opponent=opponent
    )

    macro_arch = detect_macro_archetype(
        player=player,
        duration_sec=duration_sec,
        archetype_category=archetype_category,
    )

    # =========================================================================
    # 1. MACRO SCORE (0-100) — Strictly Economy & Production (LotV Calibrated)
    # =========================================================================
    macro_weighted: list[tuple[float, float]] = []
    macro_parts_vi: list[str] = []
    macro_parts_en: list[str] = []

    if macro_arch == "2_base_timing":
        w_sq, w_sb, w_wk, w_fl = 0.38, 0.25, 0.19, 0.18
    elif macro_arch == "1_base_allin":
        w_sq, w_sb, w_wk, w_fl = 0.36, 0.28, 0.16, 0.20
    else:
        w_sq, w_sb, w_wk, w_fl = 0.32, 0.25, 0.28, 0.15

    # 1a. Spending Quotient + Low-Income Adequacy Guard
    eff_sq = (
        int(player.spending_quotient)
        if player.spending_quotient > 0
        else compute_player_spending_quotient(player.timeline)
    )
    sq_curve = _zip_curve(anchors, race_curves["spending_quotient"])
    sq_score = _score_metric_to_100(float(eff_sq), sq_curve, lower_is_better=False)

    active_inc_pts = [
        pt
        for pt in player.timeline
        if pt.sec >= 60 and pt.supply_used < 190 and pt.collection_rate_total > 0
    ]
    low_income_damped = False
    if active_inc_pts and duration_sec >= 300:
        avg_income = sum(pt.collection_rate_total for pt in active_inc_pts) / len(active_inc_pts)
        if macro_arch == "2_base_timing":
            income_floor = 1180.0
        elif macro_arch == "1_base_allin":
            income_floor = 880.0 if duration_sec <= 390 else 1120.0
        else:
            income_floor = 1300.0 if duration_sec >= 420 else 1050.0
        if avg_income < income_floor:
            inc_ratio = max(0.25, avg_income / income_floor)
            sq_score *= 0.42 + 0.58 * (inc_ratio**1.15)
            low_income_damped = inc_ratio < 0.82
    elif not active_inc_pts and duration_sec >= 360 and macro_arch == "standard_macro":
        w5_check = get_workers_at_sec(player.timeline, 300)
        if 0 < w5_check < 24 and archetype_category == "macro":
            sq_score *= 0.55 + 0.45 * (w5_check / 24.0)
            low_income_damped = True

    macro_weighted.append((w_sq, sq_score))
    if low_income_damped:
        macro_parts_vi.append(f"SQ {eff_sq} (điều chỉnh thu nhập thấp)")
        macro_parts_en.append(f"SQ {eff_sq} (low-income adjusted)")
    else:
        macro_parts_vi.append(f"SQ {eff_sq}")
        macro_parts_en.append(f"SQ {eff_sq}")

    # 1b. Penalized & Phase-Weighted Supply Block % (excludes <01:15 opening & >=198/200 max)
    _, _, raw_sb_sec, pen_sb_sec, weighted_sb_sec = _resolve_supply_block_breakdown(player)
    denom_sec = max(60.0, float(duration_sec))
    pen_sb_pct = round((pen_sb_sec / denom_sec) * 100.0, 1)
    effective_sb_pct = round((weighted_sb_sec / denom_sec) * 100.0, 2)
    sb_curve = _zip_curve(anchors, race_curves["penalized_supply_block_pct"])
    sb_score = _score_metric_to_100(effective_sb_pct, sb_curve, lower_is_better=True)
    macro_weighted.append((w_sb, sb_score))

    if raw_sb_sec > pen_sb_sec + 0.5:
        macro_parts_vi.append(
            f"kẹt supply tính phạt {pen_sb_pct}% (thô {round(raw_sb_sec)}s; bỏ qua chạm trần <01:15/max)"
        )
        macro_parts_en.append(
            f"{pen_sb_pct}% penalized supply block (raw {round(raw_sb_sec)}s; <01:15 opening/max cap excluded)"
        )
    else:
        macro_parts_vi.append(f"kẹt supply {pen_sb_pct}%")
        macro_parts_en.append(f"{pen_sb_pct}% supply block")

    # 1c. Archetype-, 9-Matchup-, and Harass-Aware Worker Production
    mu_w5 = float(mu_mults.get("workers_at_5m", 1.0))
    mu_w7 = float(mu_mults.get("workers_at_7m", 1.0))
    killed_5m, killed_7m = _count_harass_worker_losses(player, unit_deaths)

    if macro_arch == "2_base_timing":
        w5_mult = (
            0.78 if archetype_category in ("timing_attack", "reactive_defense") else 0.90
        ) * mu_w5
        w7_mult = 0.68 * mu_w7
    elif macro_arch == "1_base_allin" or archetype_category in ("all_in", "cheese"):
        base_m5 = 0.42 if archetype_category == "cheese" else 0.52
        w5_mult = base_m5 * mu_w5
        w7_mult = 0.48 * mu_w7
    else:
        arch_m5 = {
            "macro": 1.00,
            "timing_attack": 0.82,
            "reactive_defense": 0.78,
            "unclassified": 0.88,
        }.get(archetype_category, mults.get("workers_at_5m", 1.0))
        arch_m7 = {
            "macro": 1.00,
            "timing_attack": 0.78,
            "reactive_defense": 0.84,
            "unclassified": 0.88,
        }.get(archetype_category, mults.get("workers_at_7m", 1.0))
        w5_mult = arch_m5 * mu_w5
        w7_mult = arch_m7 * mu_w7

    w5_score_val: float | None = None
    w7_score_val: float | None = None
    w7_alive = 0.0

    if duration_sec >= 300 and player.timeline:
        w5_alive = float(get_workers_at_sec(player.timeline, 300))
        w5_eff = w5_alive + min(10.0, 0.80 * killed_5m)
        w5_curve = _zip_curve(anchors, race_curves["workers_at_5m"], mult=w5_mult)
        w5_score_val = _score_metric_to_100(w5_eff, w5_curve, lower_is_better=False)
        if killed_5m > 0:
            macro_parts_vi.append(
                f"{int(w5_alive)} dân @ 05:00 (+{killed_5m} mất do harass, đã đẻ {int(w5_alive + killed_5m)})"
            )
            macro_parts_en.append(
                f"{int(w5_alive)} workers @ 05:00 (+{killed_5m} lost to harass, {int(w5_alive + killed_5m)} produced)"
            )
        else:
            macro_parts_vi.append(f"{int(w5_alive)} dân @ 05:00")
            macro_parts_en.append(f"{int(w5_alive)} workers @ 05:00")

    if (
        duration_sec >= 420
        and player.timeline
        and macro_arch != "1_base_allin"
        and archetype_category not in ("all_in", "cheese")
    ):
        w7_alive = float(get_workers_at_sec(player.timeline, 420))
        w7_eff = w7_alive + min(12.0, 0.70 * killed_7m)
        w7_curve = _zip_curve(anchors, race_curves["workers_at_7m"], mult=w7_mult)
        w7_score_val = _score_metric_to_100(w7_eff, w7_curve, lower_is_better=False)
        macro_parts_vi.append(f"{int(w7_alive)} dân @ 07:00")
        macro_parts_en.append(f"{int(w7_alive)} workers @ 07:00")

    if w5_score_val is not None and w7_score_val is not None:
        if macro_arch == "2_base_timing":
            worker_composite = 0.85 * w5_score_val + 0.15 * w7_score_val
        else:
            worker_composite = 0.50 * w5_score_val + 0.50 * w7_score_val
        macro_weighted.append((w_wk, worker_composite))
    elif w5_score_val is not None:
        macro_weighted.append((w_wk, w5_score_val))

    # 1d. Early/Mid Unspent Minerals (strictly < 190 supply so maxed banking is excluded)
    early_pts = [
        pt
        for pt in player.timeline
        if 60 <= pt.sec <= min(420, duration_sec) and pt.supply_used < 190
    ]
    if not early_pts:
        early_pts = [pt for pt in player.timeline if 60 <= pt.sec <= min(420, duration_sec)]
    if early_pts:
        avg_unspent = sum(pt.unspent_minerals for pt in early_pts) / len(early_pts)
        unspent_mult = mults.get("avg_unspent_minerals_early", 1.0)
        unspent_curve = _zip_curve(
            anchors, race_curves["avg_unspent_minerals_early"], mult=unspent_mult
        )
        unspent_score = _score_metric_to_100(avg_unspent, unspent_curve, lower_is_better=True)
        macro_weighted.append((w_fl, unspent_score))
        macro_parts_vi.append(f"tồn khoáng sớm TB {round(avg_unspent)}")
        macro_parts_en.append(f"avg early float {round(avg_unspent)}")

    macro_total_w = sum(w for w, _ in macro_weighted)
    raw_macro_score = (
        sum(w * s for w, s in macro_weighted) / max(1e-6, macro_total_w)
        if macro_weighted
        else 50.0
    )

    # Guard against failed 1-base all-ins dragging past 07:30 on <26 workers inflating to GM
    if macro_arch == "1_base_allin" and duration_sec >= 450 and player.timeline:
        w_late = get_workers_at_sec(player.timeline, 420)
        if w_late < 28:
            raw_macro_score = min(raw_macro_score, 82.0)

    macro_score = max(0, min(100, round(raw_macro_score)))
    macro_label = score_to_rank_label(macro_score)[2]

    if macro_arch == "2_base_timing":
        macro_arch_note_vi = " (nhận diện bài 2-base timing — chấm theo nhịp dân đầu trận & SQ)"
        macro_arch_note_en = (
            " (2-base timing detected — evaluated on pre-cut worker cadence & SQ)"
        )
    elif macro_arch == "1_base_allin" or archetype_category in (
        "timing_attack",
        "all_in",
        "cheese",
        "reactive_defense",
    ):
        macro_arch_note_vi = " (đã chỉnh ngưỡng dân theo chiến thuật/áp lực sớm)"
        macro_arch_note_en = " (worker target adjusted for early tactical opening)"
    else:
        macro_arch_note_vi = ""
        macro_arch_note_en = ""

    macro_reason_vi = (
        f"Kinh tế đạt {macro_label}: {', '.join(macro_parts_vi)}{macro_arch_note_vi}."
    )
    macro_reason_en = (
        f"Economy rated {macro_label}: {', '.join(macro_parts_en)}{macro_arch_note_en}."
    )
    macro_rank = _make_rank_estimate(macro_score, macro_reason_vi, macro_reason_en, locale)

    # =========================================================================
    # 2. MICRO SCORE (0-100) — Lanchester + Bayesian Sample-Size Damping
    # =========================================================================
    micro_weighted: list[tuple[float, float]] = []
    micro_parts_vi: list[str] = []
    micro_parts_en: list[str] = []

    apm_factors: dict[str, float] = micro_curves.get("race_apm_equiv_factor", {})
    player_apm_factor = float(apm_factors.get(player.race, 1.0))
    apm_curve = _zip_curve(anchors, micro_curves["terran_equiv_apm"])
    trade_curve = _zip_curve(anchors, micro_curves["skill_trade_ratio"])
    pres_curve = _zip_curve(anchors, micro_curves["preservation_composite"])

    if engagements:
        raw_trade_num = 0.0
        skill_trade_num = 0.0
        trade_den = 0.0
        total_player_lost = 0
        total_opp_lost = 0
        raw_trades: list[float] = []
        rel_survive_scores: list[float] = []

        # Opponent execution resistance multiplier: trading 1.1x-1.5x against a 280+ APM / 115+ SQ
        # Master/GM/Pro opponent is far harder than trading 2.5x against an 85 APM opponent.
        opp_resistance_mult = 1.0
        if opponent is not None and opponent.apm > 0:
            opp_factor = float(apm_factors.get(opponent.race, 1.0))
            opp_equiv_apm = float(opponent.apm) * opp_factor
            opp_sq = (
                int(opponent.spending_quotient)
                if opponent.spending_quotient > 0
                else compute_player_spending_quotient(opponent.timeline)
            )
            if opp_equiv_apm >= 205.0 and opp_sq >= 102:
                pro_intensity = min(1.0, (opp_equiv_apm - 195.0) / 80.0)
                opp_resistance_mult = 1.0 + 0.30 * pro_intensity
            elif opp_equiv_apm < 105.0:
                weak_frac = max(0.0, (105.0 - opp_equiv_apm) / 70.0)
                opp_resistance_mult = max(0.84, 1.0 - 0.16 * weak_frac)

        for eng in engagements:
            raw_tr, skill_tr = _lanchester_adjusted_trade(eng)
            if opp_resistance_mult > 1.0:
                skill_tr = min(9.99, skill_tr * opp_resistance_mult)
            elif opp_resistance_mult < 1.0 and skill_tr > 1.0:
                skill_tr = 1.0 + (skill_tr - 1.0) * opp_resistance_mult
            raw_trades.append(raw_tr)
            fight_size = max(100, eng.player_lost_value + eng.opponent_lost_value)
            raw_trade_num += raw_tr * fight_size
            skill_trade_num += skill_tr * fight_size
            trade_den += fight_size
            total_player_lost += eng.player_lost_value
            total_opp_lost += eng.opponent_lost_value

            if eng.opponent_army_before > 0 and eng.player_army_before > 1.5 * max(
                400, eng.opponent_army_before
            ):
                eff_p_ref = max(
                    eng.player_lost_value,
                    round(1.5 * max(400, eng.opponent_army_before)),
                )
            else:
                eff_p_ref = max(eng.player_army_before, eng.player_lost_value)
            eff_o_ref = max(eng.opponent_army_before, eng.opponent_lost_value, 1)
            p_surv = max(0.0, 1.0 - (eng.player_lost_value / max(1, eff_p_ref))) * 100.0
            o_surv = max(0.0, 1.0 - (eng.opponent_lost_value / eff_o_ref)) * 100.0
            if eng.opponent_army_before > 0:
                rel_surv = max(0.0, min(100.0, 50.0 + (p_surv - o_surv) * 0.80))
            else:
                rel_surv = p_surv
            rel_survive_scores.append(rel_surv)

        weighted_raw_trade = raw_trade_num / max(1.0, trade_den)
        weighted_skill_trade = skill_trade_num / max(1.0, trade_den)
        best_trade = max(raw_trades, default=0.0)

        trade_score = _score_metric_to_100(weighted_skill_trade, trade_curve, lower_is_better=False)
        micro_weighted.append((0.54, trade_score))

        if len(engagements) > 1:
            micro_parts_vi.append(
                f"trade TB {round(weighted_raw_trade, 2)}x (đỉnh {round(best_trade, 2)}x)"
            )
            micro_parts_en.append(
                f"weighted trade {round(weighted_raw_trade, 2)}x (peak {round(best_trade, 2)}x)"
            )
        else:
            micro_parts_vi.append(f"trade giao tranh {round(weighted_raw_trade, 2)}x")
            micro_parts_en.append(f"engagement trade {round(weighted_raw_trade, 2)}x")

        if weighted_raw_trade - (weighted_skill_trade / max(1.0, opp_resistance_mult)) >= 0.20:
            micro_parts_vi.append(f"hiệu chỉnh quân số {round(weighted_skill_trade, 2)}x")
            micro_parts_en.append(f"army-lead adjusted {round(weighted_skill_trade, 2)}x")

        value_efficiency_pct = (
            total_opp_lost / max(1, total_player_lost + total_opp_lost)
        ) * 100.0
        avg_rel_survive = sum(rel_survive_scores) / len(rel_survive_scores)
        preservation_composite = 0.52 * value_efficiency_pct + 0.48 * avg_rel_survive
        pres_score = _score_metric_to_100(
            preservation_composite, pres_curve, lower_is_better=False
        )
        micro_weighted.append((0.26, pres_score))
        micro_parts_vi.append(f"hiệu suất đổi quân {round(value_efficiency_pct)}%")
        micro_parts_en.append(f"{round(value_efficiency_pct)}% loss-value share")

        combat_exec_score = (0.54 * trade_score + 0.26 * pres_score) / 0.80

        raw_apm_score = 67.0
        if player.apm > 0:
            equiv_apm = float(player.apm) * player_apm_factor
            raw_apm_score = _score_metric_to_100(equiv_apm, apm_curve, lower_is_better=False)
            # Bounded APM role: high APM cannot drag inefficient (<0.95x) trades up to Master/GM
            eff_apm_score = (
                min(raw_apm_score, combat_exec_score + 16.0)
                if weighted_skill_trade < 0.95
                else raw_apm_score
            )
            micro_weighted.append((0.20, eff_apm_score))
            micro_parts_vi.append(f"{round(player.apm)} APM")
            micro_parts_en.append(f"{round(player.apm)} APM")

        micro_total_w = sum(w for w, _ in micro_weighted)
        raw_micro = sum(w * s for w, s in micro_weighted) / max(1e-6, micro_total_w)

        # Bayesian Sample-Size / Combat-Evidence Shrinkage against thin-sample GM inflation
        obs_traded = max(
            int(total_army_value_traded or 0),
            sum(e.player_lost_value + e.opponent_lost_value for e in engagements),
        )
        meaningful_cnt = sum(
            1 for e in engagements if (e.player_lost_value + e.opponent_lost_value) >= 900
        )
        obs_fights = max(
            int(qualified_engagements_count or 0),
            meaningful_cnt,
            1,
        )
        value_factor = min(1.0, obs_traded / 8500.0)
        fight_factor = min(1.0, 0.35 + 0.16 * obs_fights)
        dur_factor_ev = min(1.0, max(0.20, (float(duration_sec) - 180.0) / 480.0))
        w_ev = min(1.0, 0.22 + 0.42 * value_factor + 0.22 * fight_factor + 0.14 * dur_factor_ev)

        is_high_level_lobby = False
        if opponent is not None and opponent.apm > 0 and player.apm > 0:
            opp_factor = float(apm_factors.get(opponent.race, 1.0))
            equiv_p = float(player.apm) * player_apm_factor
            equiv_o = float(opponent.apm) * opp_factor
            pace_equiv = min(equiv_p, 0.55 * equiv_p + 0.45 * equiv_o)
            pace_apm_score = _score_metric_to_100(pace_equiv, apm_curve, lower_is_better=False)
            is_high_level_lobby = equiv_p >= 225.0 and equiv_o >= 210.0
            if opponent.apm < 105.0 and player.apm >= 1.70 * opponent.apm:
                asym_drop = min(
                    0.22,
                    0.10 + ((player.apm / max(1.0, opponent.apm)) - 1.70) * 0.20,
                )
                w_ev = max(0.32, w_ev - asym_drop)
        elif player.apm > 0:
            pace_apm_score = raw_apm_score
        else:
            pace_apm_score = 67.0

        prior_cap = 88.0 if is_high_level_lobby else 83.0
        prior = min(prior_cap, 0.48 * pace_apm_score + 0.52 * 67.0)
        if raw_micro > prior:
            damped_micro = w_ev * raw_micro + (1.0 - w_ev) * prior
        else:
            damped_micro = raw_micro

        if raw_micro - damped_micro >= 3.5:
            micro_parts_vi.append(f"điều tiết cỡ mẫu {obs_fights} giao tranh")
            micro_parts_en.append(f"sample-size damped across {obs_fights} fights")

        micro_score = max(0, min(100, round(damped_micro)))
        micro_label = score_to_rank_label(micro_score)[2]
        micro_reason_vi = f"Điều quân đạt {micro_label}: {', '.join(micro_parts_vi)}."
        micro_reason_en = f"Army control rated {micro_label}: {', '.join(micro_parts_en)}."
    else:
        # Early finish with no major engagements -> conservative mechanical & retention estimate
        peak_army = max(
            ((pt.army_value_minerals + pt.army_value_gas) for pt in player.timeline),
            default=0,
        )
        end_army = (
            player.timeline[-1].army_value_minerals + player.timeline[-1].army_value_gas
            if player.timeline
            else 0
        )
        early_pres_pct = (
            min(100.0, (end_army / max(1, peak_army)) * 100.0) if peak_army > 0 else 65.0
        )
        early_pres_score = max(35.0, min(80.0, 35.0 + early_pres_pct * 0.42))

        if player.apm > 0:
            equiv_apm = float(player.apm) * player_apm_factor
            apm_score = _score_metric_to_100(equiv_apm, apm_curve, lower_is_better=False)
            micro_weighted.append((0.50, apm_score))
            micro_weighted.append((0.50, early_pres_score))
            # Without combat evidence, cap short no-fight Micro at 84 (Diamond 1)
            micro_score = max(
                0,
                min(84, round(0.50 * apm_score + 0.50 * early_pres_score)),
            )
            micro_label = score_to_rank_label(micro_score)[2]
            micro_reason_vi = (
                f"Điều quân đạt {micro_label} ({round(player.apm)} APM, giữ {round(early_pres_pct)}% quân đầu trận — trận kết thúc sớm chưa có giao tranh lớn)."
            )
            micro_reason_en = (
                f"Army control rated {micro_label} ({round(player.apm)} APM, {round(early_pres_pct)}% early army kept — short game with no major engagements)."
            )
        else:
            micro_score = max(0, min(80, round(early_pres_score)))
            micro_label = score_to_rank_label(micro_score)[2]
            micro_reason_vi = (
                f"Điều quân ước lượng {micro_label} (trận ngắn chưa ghi nhận giao tranh lớn và APM)."
            )
            micro_reason_en = (
                f"Army control estimated at {micro_label} (short match without major engagements or APM data)."
            )

    one_sided_match, one_sided_vi, one_sided_en = detect_one_sided_match(
        player=player,
        opponent=opponent,
        engagements=engagements,
    )

    micro_raw_before_moderation = float(micro_score)
    if engagements:
        micro_raw_before_moderation = max(micro_raw_before_moderation, float(raw_micro))

    if one_sided_match and (micro_score > 78 or micro_raw_before_moderation > 78.0):
        if micro_score > 78:
            micro_score = min(83, 78 + round((micro_score - 78) * 0.25))
        micro_label = score_to_rank_label(micro_score)[2]
        micro_reason_vi = (
            f"Điều quân đạt {micro_label}: {', '.join(micro_parts_vi) if micro_parts_vi else 'áp đảo giao tranh'} "
            f"— đã hãm trần điểm vì {one_sided_vi.lower() if one_sided_vi else 'trận chênh lệch trình độ'}."
        )
        micro_reason_en = (
            f"Army control rated {micro_label}: {', '.join(micro_parts_en) if micro_parts_en else 'dominant trades'} "
            f"— ceiling moderated ({one_sided_en.lower() if one_sided_en else 'one-sided skill gap'})."
        )
    elif one_sided_match:
        micro_reason_vi = f"{micro_reason_vi.rstrip('.')} ({one_sided_vi})."
        micro_reason_en = f"{micro_reason_en.rstrip('.')} ({one_sided_en})."

    micro_rank = _make_rank_estimate(micro_score, micro_reason_vi, micro_reason_en, locale)

    # =========================================================================
    # 3. OVERALL SCORE (0-100) — Strictly Average of Macro & Micro (Invariant #2)
    # =========================================================================
    overall_score = round((macro_score + micro_score) / 2.0)

    diff = micro_score - macro_score
    if diff >= 6:
        balance_vi = "điều quân vượt trội hơn nhịp kinh tế"
        balance_en = "army micro outpaced economy"
    elif diff <= -6:
        balance_vi = "nền kinh tế vững hơn khả năng giao tranh"
        balance_en = "macro foundation outpaced combat micro"
    else:
        balance_vi = "nhịp kinh tế và điều quân khá cân bằng"
        balance_en = "macro economy and army micro were well balanced"

    overall_reason_vi = (
        f"Tổng hợp từ Macro {macro_score} ({macro_label}) và Micro {micro_score} ({micro_label}) — {balance_vi}."
    )
    overall_reason_en = (
        f"Combined from Macro {macro_score} ({macro_label}) and Micro {micro_score} ({micro_label}) — {balance_en}."
    )
    overall_rank = _make_rank_estimate(overall_score, overall_reason_vi, overall_reason_en, locale)

    dur_factor = min(1.0, duration_sec / 420.0)
    total_signals = len(macro_weighted) + len(micro_weighted)
    signal_factor = min(1.0, total_signals / 7.0)
    confidence = round(0.50 + 0.25 * dur_factor + 0.20 * signal_factor, 2)

    return EstimatedPerformanceRank(
        tier=overall_rank.tier,
        division=overall_rank.division,
        display_label=overall_rank.display_label,
        score_index=float(overall_score),
        overall_score=overall_score,
        macro_score=macro_score,
        micro_score=micro_score,
        confidence=confidence,
        reason=overall_rank.reason,
        reason_vi=overall_rank.reason_vi,
        reason_en=overall_rank.reason_en,
        overall_rank=overall_rank,
        macro_rank=macro_rank,
        micro_rank=micro_rank,
        one_sided_match=one_sided_match,
        one_sided_reason=(one_sided_vi if locale == "vi" else one_sided_en)
        if one_sided_match
        else None,
        one_sided_reason_vi=one_sided_vi if one_sided_match else None,
        one_sided_reason_en=one_sided_en if one_sided_match else None,
        macro_archetype=macro_arch,
        raw_supply_block_sec=round(raw_sb_sec, 1),
        penalized_supply_block_sec=round(pen_sb_sec, 1),
    )
