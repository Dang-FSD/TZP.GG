"""Layer 2: Rank & Matchup Benchmark Injection + Deterministic Performance Rank Estimator.

Loads target metrics for the player's next ladder league, adjusts expectations by
archetype category, and deterministically estimates the single-match
`estimated_performance_rank` (Bronze -> Grandmaster) with zero AI token cost.
"""

from __future__ import annotations

import json
from functools import lru_cache
from itertools import pairwise
from pathlib import Path
from typing import Any, Literal

from app.core.extractor import (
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
from app.schemas.telemetry import PlayerTelemetry

BENCHMARKS_PATH = Path(__file__).parent / "benchmarks.json"

LOWER_IS_BETTER = {
    "supply_block_before_6m_sec",
    "total_supply_block_sec",
    "avg_unspent_minerals_early",
}

# Ordered benchmark reference tiers mapped to continuous index 1.0..6.0 (0.0 = Bronze)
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
    """Return mirror/non-mirror matchup pace multipliers from benchmarks.json (SC2-B03)."""
    code = _resolve_matchup_code(player=player, matchup=matchup, opponent=opponent)
    if not code:
        return {}
    return data.get("matchup_multipliers", {}).get(code, {})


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
        metrics["workers_at_5m"] = _build_metric_delta("workers_at_5m", w5, adjusted_targets["workers_at_5m"])

    if duration_sec >= 420 and archetype_category not in ("all_in", "cheese"):
        w7 = float(get_workers_at_sec(player.timeline, 420))
        metrics["workers_at_7m"] = _build_metric_delta("workers_at_7m", w7, adjusted_targets["workers_at_7m"])

    sb_before_6m = float(total_supply_block_sec(player.supply_blocks, before_sec=360))
    metrics["supply_block_before_6m_sec"] = _build_metric_delta(
        "supply_block_before_6m_sec",
        sb_before_6m,
        adjusted_targets["supply_block_before_6m_sec"],
    )

    sb_total = float(total_supply_block_sec(player.supply_blocks))
    metrics["total_supply_block_sec"] = _build_metric_delta(
        "total_supply_block_sec",
        sb_total,
        adjusted_targets["total_supply_block_sec"],
    )

    metrics["spending_quotient"] = _build_metric_delta(
        "spending_quotient",
        float(player.spending_quotient),
        adjusted_targets["spending_quotient"],
    )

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

# Anchor midpoints on 0-100 scale aligned with SCORE_TO_RANK_BANDS for Silver..Grandmaster
LEAGUE_SCORE_ANCHORS: list[tuple[float, str]] = [
    (37.0, "Silver"),
    (52.0, "Gold"),
    (67.0, "Platinum"),
    (81.0, "Diamond"),
    (91.5, "Master"),
    (98.0, "Grandmaster"),
]


def _score_metric_to_100(
    actual: float,
    tier_values: list[tuple[float, float]],
    lower_is_better: bool = False,
) -> float:
    """Interpolate a raw metric onto the unified 0..100 scale from ordered (score_anchor, target)."""
    if not lower_is_better:
        first_score, first_val = tier_values[0]
        if actual <= first_val:
            ratio = max(0.0, actual) / max(1e-6, first_val)
            return max(5.0, first_score * ratio)
        for (sc_a, val_a), (sc_b, val_b) in pairwise(tier_values):
            if actual <= val_b:
                span = max(1e-6, val_b - val_a)
                return sc_a + ((actual - val_a) / span) * (sc_b - sc_a)
        last_score, last_val = tier_values[-1]
        bonus = min(2.0, ((actual - last_val) / max(1e-6, last_val)) * 4.0)
        return min(100.0, last_score + bonus)

    # Lower actual is better (e.g., supply block %, early unspent float)
    first_score, first_val = tier_values[0]
    if actual >= first_val:
        excess = actual / max(1e-6, first_val)
        return max(5.0, first_score - min(32.0, (excess - 1.0) * 28.0))
    for (sc_a, val_a), (sc_b, val_b) in pairwise(tier_values):
        if actual >= val_b:
            span = max(1e-6, val_a - val_b)
            return sc_a + ((val_a - actual) / span) * (sc_b - sc_a)
    return min(100.0, tier_values[-1][0] + 1.5)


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
            # Higher score within band => stronger division (3 -> 2 -> 1)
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
    """Detect clearly lopsided matches to prevent micro-score inflation in self-training.

    Triggers when the opponent recorded no actions at all (APM = 0, e.g. AFK/left)
    while the player did, when opponent APM < 55 AND the player clearly outpaces them
    (player APM >= opponent APM + 30 or >= 1.55x opponent APM; SC2-B06 prevents
    flagging even Bronze/Silver matches like 48 vs 51 APM), OR when player APM >= 2.2x
    opponent APM combined with trade_ratio >= 2.5.
    s2protocol matches (both APM = 0, i.e. APM was never recorded) are ignored.
    """
    if opponent is None:
        return False, None, None

    opp_apm = round(opponent.apm)
    player_apm = round(player.apm)

    if opponent.apm <= 0:
        if player.apm <= 0:
            return False, None, None
        vi = (
            f"Trận thắng miễn phí (đối thủ 0 APM — AFK/thoát trận, so với {player_apm} APM)"
        )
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

    low_opp_apm = (
        opponent.apm < 55.0
        and (
            player.apm >= opponent.apm + 30.0
            or player.apm >= 1.55 * opponent.apm
        )
    )
    massive_gap = (
        player.apm >= 2.2 * opponent.apm
        and max_trade >= 2.5
    )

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
        vi = (
            f"Trận áp đảo lớn ({player_apm} vs {opp_apm} APM, "
            f"trade {round(max_trade, 2)}x)"
        )
        en = (
            f"One-sided stomp ({player_apm} vs {opp_apm} APM, "
            f"trade {round(max_trade, 2)}x)"
        )
        return True, vi, en

    return False, None, None


def estimate_performance_rank(
    player: PlayerTelemetry,
    duration_sec: int,
    archetype_category: ArchetypeCategory,
    engagements: list[MajorEngagement],
    locale: Literal["vi", "en"] = "vi",
    opponent: PlayerTelemetry | None = None,
    matchup: str | None = None,
) -> EstimatedPerformanceRank:
    """Deterministically estimate independent Macro & Micro (0-100) and Overall = Avg(Macro, Micro).

    - `macro_score` (0-100): ONLY Economy & Production
      SQ (35%) + Supply Block % (25%) + Archetype/Matchup-adjusted Workers (25%) + Early Unspent (15%).
    - `micro_score` (0-100): ONLY Army Control & Engagements
      Weighted Trade Efficiency (50%) + APM (25%) + Army Preservation / Loss Ratio (25%).
    - `overall_score` (0-100): Exact average `round((macro_score + micro_score) / 2)`.
    """
    data = _load_benchmarks_data()
    race_key = player.race if player.race in data["macro_defaults"] else "Terran"
    race_table: dict[str, dict[str, float]] = data["macro_defaults"][race_key]
    mults: dict[str, float] = data["archetype_multipliers"].get(archetype_category, {})
    matchup_mults: dict[str, float] = _get_matchup_multipliers(
        data, player=player, matchup=matchup, opponent=opponent
    )

    # Archetype- and matchup-aware worker target multipliers so aggressive early pushes
    # and compressed mirror matchups (ZvZ/PvP/TvT) aren't unfairly penalized.
    worker_5m_mult = {
        "macro": 1.0,
        "timing_attack": 0.78,
        "all_in": 0.52,
        "cheese": 0.42,
        "unclassified": 0.85,
    }.get(archetype_category, mults.get("workers_at_5m", 1.0)) * matchup_mults.get(
        "workers_at_5m", 1.0
    )
    worker_7m_mult = {
        "macro": 1.0,
        "timing_attack": 0.75,
        "all_in": 0.48,
        "cheese": 0.38,
        "unclassified": 0.85,
    }.get(archetype_category, mults.get("workers_at_7m", 1.0)) * matchup_mults.get(
        "workers_at_7m", 1.0
    )

    # =========================================================================
    # 1. MACRO SCORE (0-100) — Strictly Economy & Production
    # =========================================================================
    macro_weighted: list[tuple[float, float]] = []
    macro_parts_vi: list[str] = []
    macro_parts_en: list[str] = []

    # 1a. Spending Quotient (35%)
    sq_curve = [
        (anchor, float(race_table[name]["spending_quotient"]))
        for anchor, name in LEAGUE_SCORE_ANCHORS
    ]
    sq_score = _score_metric_to_100(float(player.spending_quotient), sq_curve, lower_is_better=False)
    macro_weighted.append((0.35, sq_score))
    macro_parts_vi.append(f"SQ {player.spending_quotient}")
    macro_parts_en.append(f"SQ {player.spending_quotient}")

    # 1b. Supply Block % of match duration (25%)
    sb_total = float(total_supply_block_sec(player.supply_blocks))
    sb_pct = round((sb_total / max(60.0, float(duration_sec))) * 100.0, 1)
    sb_curve = [
        (37.0, 14.5),
        (52.0, 11.0),
        (67.0, 8.0),
        (81.0, 5.2),
        (91.5, 3.0),
        (98.0, 1.5),
    ]
    sb_score = _score_metric_to_100(sb_pct, sb_curve, lower_is_better=True)
    macro_weighted.append((0.25, sb_score))
    macro_parts_vi.append(f"kẹt supply {sb_pct}%")
    macro_parts_en.append(f"{sb_pct}% supply block")

    # 1c. Worker Progress adjusted by Archetype (25%)
    worker_subscores: list[float] = []
    if duration_sec >= 300:
        w5 = float(get_workers_at_sec(player.timeline, 300))
        w5_curve = [
            (anchor, float(race_table[name]["workers_at_5m"]) * worker_5m_mult)
            for anchor, name in LEAGUE_SCORE_ANCHORS
        ]
        worker_subscores.append(_score_metric_to_100(w5, w5_curve, lower_is_better=False))
        macro_parts_vi.append(f"{int(w5)} dân @ 05:00")
        macro_parts_en.append(f"{int(w5)} workers @ 05:00")

    if duration_sec >= 420 and archetype_category not in ("all_in", "cheese"):
        w7 = float(get_workers_at_sec(player.timeline, 420))
        w7_curve = [
            (anchor, float(race_table[name]["workers_at_7m"]) * worker_7m_mult)
            for anchor, name in LEAGUE_SCORE_ANCHORS
        ]
        worker_subscores.append(_score_metric_to_100(w7, w7_curve, lower_is_better=False))
        macro_parts_vi.append(f"{int(w7)} dân @ 07:00")
        macro_parts_en.append(f"{int(w7)} workers @ 07:00")

    if worker_subscores:
        macro_weighted.append((0.25, sum(worker_subscores) / len(worker_subscores)))

    # 1d. Early Unspent Minerals (15%)
    early_pts = [pt for pt in player.timeline if 60 <= pt.sec <= min(420, duration_sec)]
    if early_pts:
        avg_unspent = sum(pt.unspent_minerals for pt in early_pts) / len(early_pts)
        unspent_mult = mults.get("avg_unspent_minerals_early", 1.0)
        unspent_curve = [
            (anchor, float(race_table[name]["avg_unspent_minerals_early"]) * unspent_mult)
            for anchor, name in LEAGUE_SCORE_ANCHORS
        ]
        unspent_score = _score_metric_to_100(avg_unspent, unspent_curve, lower_is_better=True)
        macro_weighted.append((0.15, unspent_score))
        macro_parts_vi.append(f"tồn khoáng sớm TB {round(avg_unspent)}")
        macro_parts_en.append(f"avg early float {round(avg_unspent)}")

    macro_total_w = sum(w for w, _ in macro_weighted)
    macro_score = max(
        0,
        min(100, round(sum(w * s for w, s in macro_weighted) / max(1e-6, macro_total_w))),
    )
    macro_label = score_to_rank_label(macro_score)[2]
    macro_arch_note_vi = (
        " (đã chỉnh ngưỡng dân theo bài ép sớm)"
        if archetype_category in ("timing_attack", "all_in", "cheese")
        else ""
    )
    macro_arch_note_en = (
        " (worker target adjusted for aggressive timing)"
        if archetype_category in ("timing_attack", "all_in", "cheese")
        else ""
    )
    macro_reason_vi = (
        f"Kinh tế đạt {macro_label}: {', '.join(macro_parts_vi)}{macro_arch_note_vi}."
    )
    macro_reason_en = (
        f"Economy rated {macro_label}: {', '.join(macro_parts_en)}{macro_arch_note_en}."
    )
    macro_rank = _make_rank_estimate(macro_score, macro_reason_vi, macro_reason_en, locale)

    # =========================================================================
    # 2. MICRO SCORE (0-100) — Strictly Army Control & Engagements
    # =========================================================================
    micro_weighted: list[tuple[float, float]] = []
    micro_parts_vi: list[str] = []
    micro_parts_en: list[str] = []

    apm_curve = [
        (37.0, 55.0),
        (52.0, 82.0),
        (67.0, 115.0),
        (81.0, 150.0),
        (91.5, 195.0),
        (98.0, 250.0),
    ]

    if engagements:
        # 2a. Weighted engagement trade efficiency (50%)
        weighted_trade_num = 0.0
        weighted_trade_den = 0.0
        winning_fights = 0
        total_player_lost = 0
        total_opp_lost = 0
        # Re-derive every trade ratio through the shared cap so a legacy/raw
        # engagement (e.g. player lost 0 -> 1500x) can never inflate Micro.
        effective_trades: list[float] = []
        for eng in engagements:
            if eng.opponent_lost_value > 0 or eng.player_lost_value > 0:
                effective_trade = safe_trade_ratio(
                    eng.opponent_lost_value, eng.player_lost_value
                )
            else:
                effective_trade = round(max(0.0, min(9.99, float(eng.trade_ratio))), 2)
            effective_trades.append(effective_trade)
            fight_size = max(100, eng.player_lost_value + eng.opponent_lost_value)
            weighted_trade_num += effective_trade * fight_size
            weighted_trade_den += fight_size
            if effective_trade >= 1.2:
                winning_fights += 1
            total_player_lost += eng.player_lost_value
            total_opp_lost += eng.opponent_lost_value

        weighted_trade = weighted_trade_num / max(1.0, weighted_trade_den)
        best_trade = max(effective_trades, default=0.0)
        trade_curve = [
            (37.0, 0.55),
            (52.0, 0.75),
            (67.0, 0.95),
            (81.0, 1.18),
            (91.5, 1.45),
            (98.0, 1.75),
        ]
        trade_score = _score_metric_to_100(weighted_trade, trade_curve, lower_is_better=False)
        # Small bonus for winning decisive major fights
        if winning_fights > 0:
            trade_score = min(100.0, trade_score + min(5.0, winning_fights * 2.5))
        micro_weighted.append((0.50, trade_score))
        if len(engagements) > 1:
            micro_parts_vi.append(
                f"trade TB {round(weighted_trade, 2)}x (đỉnh {round(best_trade, 2)}x)"
            )
            micro_parts_en.append(
                f"weighted trade {round(weighted_trade, 2)}x (peak {round(best_trade, 2)}x)"
            )
        else:
            micro_parts_vi.append(f"trade giao tranh {round(weighted_trade, 2)}x")
            micro_parts_en.append(f"engagement trade {round(weighted_trade, 2)}x")

        # 2b. Army preservation / damage efficiency vs opponent losses (25%)
        # Combines battle value share dealt (opp_lost / total_lost) and surviving army share
        value_efficiency_pct = (
            total_opp_lost / max(1, total_player_lost + total_opp_lost)
        ) * 100.0
        survive_shares: list[float] = []
        for eng in engagements:
            denom = max(1, max(eng.player_army_before, eng.player_lost_value))
            survive_shares.append(max(0.0, 1.0 - (eng.player_lost_value / denom)) * 100.0)
        avg_survive_pct = sum(survive_shares) / len(survive_shares)
        preservation_composite = 0.65 * value_efficiency_pct + 0.35 * avg_survive_pct
        pres_curve = [
            (37.0, 26.0),
            (52.0, 36.0),
            (67.0, 46.0),
            (81.0, 56.0),
            (91.5, 66.0),
            (98.0, 76.0),
        ]
        pres_score = _score_metric_to_100(preservation_composite, pres_curve, lower_is_better=False)
        micro_weighted.append((0.25, pres_score))
        micro_parts_vi.append(f"hiệu suất đổi quân {round(value_efficiency_pct)}%")
        micro_parts_en.append(f"{round(value_efficiency_pct)}% loss-value share")

        # 2c. Mechanical APM (25%)
        if player.apm > 0:
            apm_score = _score_metric_to_100(float(player.apm), apm_curve, lower_is_better=False)
            micro_weighted.append((0.25, apm_score))
            micro_parts_vi.append(f"{round(player.apm)} APM")
            micro_parts_en.append(f"{round(player.apm)} APM")

        micro_total_w = sum(w for w, _ in micro_weighted)
        micro_score = max(
            0,
            min(100, round(sum(w * s for w, s in micro_weighted) / max(1e-6, micro_total_w))),
        )
        micro_label = score_to_rank_label(micro_score)[2]
        micro_reason_vi = f"Điều quân đạt {micro_label}: {', '.join(micro_parts_vi)}."
        micro_reason_en = f"Army control rated {micro_label}: {', '.join(micro_parts_en)}."
    else:
        # Early finish with no major engagements -> evaluate APM + early army preservation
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
        early_pres_score = max(35.0, min(85.0, 35.0 + early_pres_pct * 0.45))

        if player.apm > 0:
            apm_score = _score_metric_to_100(float(player.apm), apm_curve, lower_is_better=False)
            micro_weighted.append((0.60, apm_score))
            micro_weighted.append((0.40, early_pres_score))
            micro_score = max(
                0,
                min(100, round(0.60 * apm_score + 0.40 * early_pres_score)),
            )
            micro_label = score_to_rank_label(micro_score)[2]
            micro_reason_vi = (
                f"Điều quân đạt {micro_label} ({round(player.apm)} APM, giữ {round(early_pres_pct)}% quân đầu trận — trận kết thúc sớm chưa có giao tranh lớn)."
            )
            micro_reason_en = (
                f"Army control rated {micro_label} ({round(player.apm)} APM, {round(early_pres_pct)}% early army kept — short game with no major engagements)."
            )
        else:
            micro_score = max(0, min(100, round(early_pres_score)))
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

    # Moderate micro ceiling in clearly one-sided matches so stomping a passive opponent
    # never inflates Micro to Master/Grandmaster (88-100).
    if one_sided_match and micro_score > 78:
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
    # 3. OVERALL SCORE (0-100) — Strictly Average of Macro & Micro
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

    # Confidence increases with match length and total independent signals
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
    )
