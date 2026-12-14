"""Orchestrates Layer 1 -> Layer 2 -> Layer 3 + Positive Highlights into a 3-8 KB summary."""

from __future__ import annotations

from typing import Literal

from app.analytics.archetype_detector import detect_match_archetype
from app.analytics.badges import extract_match_badges
from app.analytics.benchmark_loader import estimate_performance_rank, evaluate_benchmarks
from app.analytics.snowball_tracer import trace_snowball_causes
from app.core.extractor import get_workers_at_sec
from app.core.parser_adapter import (
    KEY_TECH_STRUCTURE_NAMES,
    TOWN_HALL_UNIT_NAMES,
    WORKER_UNIT_NAMES,
)
from app.schemas.summary import (
    BenchmarkComparison,
    DeterministicSummary,
    HarassDamageSummary,
    MatchContext,
    MetricDelta,
    PlayerSummaryInfo,
    PositiveHighlight,
    SnowballAnalysis,
)
from app.schemas.telemetry import ParsedReplayData, PlayerTelemetry, UnitDeathRecord

REACTIVE_DEFENSE_WORKER_5M_MULT = 0.78


def _fmt_mmss(sec: int) -> str:
    return f"{sec // 60:02d}:{sec % 60:02d}"


def _build_higher_is_better_delta(actual: float, target: float) -> MetricDelta:
    delta = round(actual - target, 1)
    if actual >= target * 1.03:
        status: Literal["above_target", "on_target", "below_target"] = "above_target"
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


def _apply_reactive_defense_benchmarks(layer2: BenchmarkComparison) -> BenchmarkComparison:
    """SC2-B08: Relax `workers_at_5m` target by 0.78x when player is in `reactive_defense`."""
    updated_metrics = dict(layer2.metrics)
    w5 = updated_metrics.get("workers_at_5m")
    if w5 is not None:
        relaxed_target = round(w5.target * REACTIVE_DEFENSE_WORKER_5M_MULT, 1)
        updated_metrics["workers_at_5m"] = _build_higher_is_better_delta(w5.actual, relaxed_target)
    return BenchmarkComparison(
        target_league=layer2.target_league,
        archetype_category="reactive_defense",
        metrics=updated_metrics,
    )


def _build_harass_damage_summary(
    player: PlayerTelemetry,
    unit_deaths: list[UnitDeathRecord],
    duration_sec: int,
    harass_defense_breach: bool,
) -> HarassDamageSummary | None:
    killed_5m = max(
        player.workers_killed_by_opp_before_5m,
        sum(
            1
            for d in unit_deaths
            if d.owner_slot == player.slot_id and d.unit_name in WORKER_UNIT_NAMES and d.sec <= 300
        ),
    )
    killed_6_to_12m = max(
        player.workers_killed_by_opp_6_to_12m,
        sum(
            1
            for d in unit_deaths
            if d.owner_slot == player.slot_id
            and d.unit_name in WORKER_UNIT_NAMES
            and 360 <= d.sec <= 720
        ),
    )
    th_destroyed = max(
        player.townhalls_destroyed_by_opp,
        sum(
            1
            for d in unit_deaths
            if d.owner_slot == player.slot_id and d.unit_name in TOWN_HALL_UNIT_NAMES
        ),
    )
    tech_destroyed = max(
        player.tech_structures_destroyed_by_opp,
        sum(
            1
            for d in unit_deaths
            if d.owner_slot == player.slot_id and d.unit_name in KEY_TECH_STRUCTURE_NAMES
        ),
    )

    if (
        killed_5m == 0
        and killed_6_to_12m == 0
        and th_destroyed == 0
        and tech_destroyed == 0
        and not harass_defense_breach
    ):
        return None

    effective_5m: int | None = None
    if duration_sec >= 300 and player.timeline:
        effective_5m = get_workers_at_sec(player.timeline, 300) + killed_5m

    return HarassDamageSummary(
        workers_killed_by_opp_before_5m=killed_5m,
        workers_killed_by_opp_6_to_12m=killed_6_to_12m,
        effective_workers_produced_5m=effective_5m,
        townhalls_destroyed_by_opp=th_destroyed,
        tech_structures_destroyed_by_opp=tech_destroyed,
        harass_defense_breach=harass_defense_breach,
    )


def extract_positive_highlights(
    player: PlayerTelemetry,
    opponent: PlayerTelemetry,
    layer2: BenchmarkComparison,
    layer3: SnowballAnalysis,
    locale: Literal["vi", "en"] = "vi",
) -> list[PositiveHighlight]:
    """Deterministically extract 1-4 concrete positive signals for constructive coaching."""
    is_vi = locale == "vi"
    highlights: list[PositiveHighlight] = []

    # 1. Favorable major engagements (trade_ratio >= 1.2)
    for eng in layer3.major_engagements:
        if eng.trade_ratio >= 1.2:
            highlights.append(
                PositiveHighlight(
                    highlight_id="P_TMP",
                    category="engagement",
                    metric_or_timestamp=(
                        f"{_fmt_mmss(eng.start_sec)} ({eng.engagement_id}, đổi quân {eng.trade_ratio}x)"
                        if is_vi
                        else f"{_fmt_mmss(eng.start_sec)} ({eng.engagement_id}, {eng.trade_ratio}x trade)"
                    ),
                    summary=(
                        f"Giao tranh áp đảo lúc {_fmt_mmss(eng.start_sec)} ({eng.engagement_id}): "
                        f"tiêu diệt {eng.opponent_lost_value} giá trị quân địch mà chỉ mất {eng.player_lost_value}."
                        if is_vi
                        else f"Dominant trade at {_fmt_mmss(eng.start_sec)} ({eng.engagement_id}): "
                        f"eliminated {eng.opponent_lost_value} enemy army value while losing only {eng.player_lost_value}."
                    ),
                )
            )

    # 2. Layer 2 metrics meeting or exceeding next-rank target
    metric_labels_vi = {
        "spending_quotient": "Chỉ số tiêu tiền (SQ)",
        "supply_block_before_6m_sec": "Kiểm soát Supply đầu trận (<06:00)",
        "workers_at_5m": "Số dân mốc 05:00",
        "workers_at_7m": "Số dân mốc 07:00",
        "avg_unspent_minerals_early": "Tiêu tiền đầu trận",
        "macro_mechanic_efficiency_pct": "Hiệu suất cơ chế Macro",
    }
    metric_labels_en = {
        "spending_quotient": "Spending Quotient (SQ)",
        "supply_block_before_6m_sec": "Early Supply Control (<06:00)",
        "workers_at_5m": "5:00 Worker Count",
        "workers_at_7m": "7:00 Worker Count",
        "avg_unspent_minerals_early": "Early Resource Spending",
        "macro_mechanic_efficiency_pct": "Macro Mechanic Efficiency",
    }
    metric_labels = metric_labels_vi if is_vi else metric_labels_en

    for key, md in layer2.metrics.items():
        if md.status in ("above_target", "on_target"):
            label = metric_labels.get(key, key)
            highlights.append(
                PositiveHighlight(
                    highlight_id="P_TMP",
                    category="benchmark",
                    metric_or_timestamp=(
                        f"{label}: {md.actual} / mục tiêu {md.target} ({layer2.target_league})"
                        if is_vi
                        else f"{label}: {md.actual} vs {md.target} ({layer2.target_league} target)"
                    ),
                    summary=(
                        f"Đạt ngưỡng chuẩn bậc {layer2.target_league} ở chỉ số {label} ({md.actual} so với mục tiêu {md.target})."
                        if is_vi
                        else f"Hit {layer2.target_league}-tier benchmark on {label} ({md.actual} vs target {md.target})."
                    ),
                )
            )

    # 3. Clean early supply discipline (no genuine early supply block detected in Layer 3)
    has_early_sb_fault = any(
        f.fault_type == "EARLY_SUPPLY_BLOCK" for f in layer3.earliest_root_faults
    )
    if not has_early_sb_fault:
        highlights.append(
            PositiveHighlight(
                highlight_id="P_TMP",
                category="supply_discipline",
                metric_or_timestamp=(
                    "00:00 - 06:00 (0 pha kẹt Supply lớn)"
                    if is_vi
                    else "00:00 - 06:00 (0 major supply blocks)"
                ),
                summary=(
                    "Giữ nhịp xây nhà Supply mượt mà suốt 6 phút đầu quan trọng."
                    if is_vi
                    else "Maintained clean supply production throughout the critical first 6 minutes."
                ),
            )
        )

    # 4. Outperformed opponent's Spending Quotient significantly
    if player.spending_quotient >= opponent.spending_quotient + 10 and player.spending_quotient >= 60:
        highlights.append(
            PositiveHighlight(
                highlight_id="P_TMP",
                category="economy",
                metric_or_timestamp=(
                    f"SQ {player.spending_quotient} vs Đối thủ {opponent.spending_quotient}"
                    if is_vi
                    else f"SQ {player.spending_quotient} vs Opponent {opponent.spending_quotient}"
                ),
                summary=(
                    f"Chuyển hóa tài nguyên thành quân hiệu quả hơn hẳn đối thủ "
                    f"(SQ {player.spending_quotient} so với {opponent.spending_quotient})."
                    if is_vi
                    else f"Converted resources much more efficiently than opponent "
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
                metric_or_timestamp="Kết quả: Chiến thắng" if is_vi else "Match Result: Win",
                summary=(
                    "Chốt hạ thành công trận đấu và giành chiến thắng thuyết phục."
                    if is_vi
                    else "Closed out the match for a decisive ladder victory."
                ),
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
                    f"Duy trì nhịp thao tác ổn định ({player.apm} APM, SQ {player.spending_quotient}) "
                    "và có đầy đủ dữ liệu rõ ràng để rút kinh nghiệm cho trận kế tiếp."
                    if is_vi
                    else f"Maintained active gameplay ({player.apm} APM, SQ {player.spending_quotient}) "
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

    layer1 = detect_match_archetype(
        player,
        opponent,
        locale=locale,
        unit_deaths=parsed.unit_deaths,
    )

    is_reactive_def = layer1.archetype_category == "reactive_defense"
    eval_cat = "macro" if is_reactive_def else layer1.archetype_category
    raw_layer2 = evaluate_benchmarks(
        player=player,
        duration_sec=parsed.duration_sec,
        archetype_category=eval_cat,
        target_league_override=target_league_override,
        matchup=parsed.matchup,
    )
    layer2 = _apply_reactive_defense_benchmarks(raw_layer2) if is_reactive_def else raw_layer2

    w5_metric = layer2.metrics.get("workers_at_5m")
    # For HARASS_DEFENSE_BREACH (SC2-B10), compare against the standard race/matchup macro target
    macro_w5_metric = raw_layer2.metrics.get("workers_at_5m") if is_reactive_def else w5_metric
    target_w5 = macro_w5_metric.target if macro_w5_metric is not None else None

    layer3 = trace_snowball_causes(
        player=player,
        opponent=opponent,
        archetype_category=layer1.archetype_category,
        unit_deaths=parsed.unit_deaths,
        locale=locale,
        target_workers_5m=target_w5,
    )

    rank_arch_cat = "reactive_defense" if is_reactive_def else layer1.archetype_category
    perf_rank = estimate_performance_rank(
        player=player,
        duration_sec=parsed.duration_sec,
        archetype_category=rank_arch_cat,
        engagements=layer3.major_engagements,
        locale=locale,
        opponent=opponent,
        matchup=parsed.matchup,
        unit_deaths=parsed.unit_deaths,
        qualified_engagements_count=layer3.qualified_engagements_count,
        total_army_value_traded=layer3.total_army_value_traded,
    )
    positives = extract_positive_highlights(
        player=player,
        opponent=opponent,
        layer2=layer2,
        layer3=layer3,
        locale=locale,
    )
    badges = extract_match_badges(
        player=player,
        opponent=opponent,
        duration_sec=parsed.duration_sec,
        layer2=layer2,
        engagements=layer3.major_engagements,
        layer3=layer3,
        archetype_category=layer1.archetype_category,
        one_sided_match=perf_rank.one_sided_match,
    )

    harass_summary = _build_harass_damage_summary(
        player=player,
        unit_deaths=parsed.unit_deaths,
        duration_sec=parsed.duration_sec,
        harass_defense_breach=layer3.harass_defense_breach,
    )

    upgrade_timings: dict[str, int] = {}
    for upg in player.upgrades[:24]:
        upgrade_timings.setdefault(upg.name, upg.sec)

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
        badges=badges,
        harass_damage=harass_summary,
        upgrade_timings=upgrade_timings,
        expansion_timings=dict(player.expansion_timings),
    )
