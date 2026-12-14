"""Layer 3: Early-First Root Cause Analysis (Snowball Tracer).

Deterministically isolates the 3 earliest high-impact macro/execution faults
and the biggest downstream army-value engagement cliffs so Gemini traces true
cause -> snowball effect without fabricating timestamps.

Improvements (P0-B):
- Chronological E1, E2 numbering (sorted ascending by `start_sec` BEFORE assigning IDs).
- False-positive supply-block guard for in-progress Supply Depot / Pylon / Overlord.
- Spatio-temporal engagement clustering (`dt <= 16s` AND `hypot(dx, dy) <= 38.0`)
  separating simultaneous multi-prong drops/runbys + `1.5x` (`75`/worker) harass weight (`SC2-B05`).
- Race-aware `_detect_resource_float_spike` (`>= 20s` T/P, `>= 30s` Zerg, exempting Larva
  Tech Switch spend bursts `>= 55%` within `<= 15s`) (`SC2-B01`).
- Race-separated `_detect_worker_idle_gap` (Zerg Larva wave logic vs T/P per-base Town-Hall
  duty cycle) (`SC2-B02`, `SC2-M08`).
- `HARASS_DEFENSE_BREACH` diagnosis when `workers_at_5m` is below target due to `>= 6` enemy
  worker kills while `workers_at_5m + killed >= 88%` of target (`SC2-B10`).
"""

from __future__ import annotations

import math
from collections import Counter
from itertools import pairwise
from typing import Literal

from app.core.extractor import (
    filter_penalized_supply_blocks,
    get_workers_at_sec,
    infer_location_hint,
    location_hint_label,
    safe_trade_ratio,
)
from app.core.parser_adapter import INIT_TOWN_HALL_NAMES, WORKER_UNIT_NAMES
from app.schemas.summary import ArchetypeCategory, MajorEngagement, RootFault, SnowballAnalysis
from app.schemas.telemetry import (
    PlayerTelemetry,
    SupplyBlockInterval,
    TelemetryPoint,
    UnitDeathRecord,
)

__all__ = ["safe_trade_ratio", "trace_snowball_causes"]

# Real-time Faster build durations (seconds) for supply providers
SUPPLY_BUILD_DURATION_SEC: dict[str, int] = {
    "SupplyDepot": 21,
    "Pylon": 18,
    "Overlord": 18,
}

TOWN_HALL_BUILD_DURATION_SEC: dict[str, int] = {
    "CommandCenter": 71,
    "Nexus": 71,
    "Hatchery": 71,
}

ZERG_DEFENSIVE_OR_ARMY_STRUCTURES = {
    "SpineCrawler",
    "SporeCrawler",
    "BanelingNest",
    "RoachWarren",
}

ENGAGEMENT_MAX_DT_SEC = 16
ENGAGEMENT_MAX_DIST = 38.0
HARASS_WORKER_WEIGHT = 1.5


def _is_covered_by_in_progress_supply(
    sb: SupplyBlockInterval,
    player: PlayerTelemetry,
) -> bool:
    """Return True if a supply structure/unit was already building before the block started."""
    for ev in player.build_order:
        build_dur = SUPPLY_BUILD_DURATION_SEC.get(ev.name)
        if build_dur is None:
            continue
        finish_sec = ev.sec + build_dur
        if ev.sec <= sb.start_sec and sb.start_sec <= finish_sec + 2 and sb.end_sec <= finish_sec + 4:
            return True
    return False


def _detect_early_supply_block(
    player: PlayerTelemetry,
    locale: Literal["vi", "en"] = "vi",
) -> RootFault | None:
    """Find the longest genuine supply block occurring before 06:00 (360s)."""
    penalized = filter_penalized_supply_blocks(player.supply_blocks, player.timeline)
    early_blocks = [
        sb
        for sb in penalized
        if sb.start_sec < 360
        and sb.duration_sec >= 8
        and not _is_covered_by_in_progress_supply(sb, player)
    ]
    if not early_blocks:
        return None
    worst = max(early_blocks, key=lambda sb: sb.duration_sec)
    severity = min(100.0, 30.0 + worst.duration_sec * 2.2)
    ctx = (
        f"Pha kẹt Supply dài nhất trước 06:00 kéo dài {worst.duration_sec}s, làm khựng nhịp sản xuất."
        if locale == "vi"
        else f"Longest early supply block lasted {worst.duration_sec}s before 06:00, halting production."
    )
    return RootFault(
        fault_id="F_SB",
        fault_type="EARLY_SUPPLY_BLOCK",
        start_sec=worst.start_sec,
        end_sec=worst.end_sec,
        duration_sec=worst.duration_sec,
        severity_score=round(severity, 1),
        context=ctx,
        details={"blocked_sec": worst.duration_sec},
    )


def _zerg_spent_larva_on_army_or_defense(
    player: PlayerTelemetry,
    start_sec: int,
    end_sec: int,
) -> bool:
    """Return True if Zerg paused Drone morphing to spend Larva on combat units or defense."""
    for ev in player.build_order:
        if ev.name in ZERG_DEFENSIVE_OR_ARMY_STRUCTURES and (start_sec - 2) <= ev.sec <= (end_sec + 2):
            return True

    army_before = _army_near(player.timeline, start_sec)
    army_after = _army_near(player.timeline, end_sec + 10)
    span_pts = [pt for pt in player.timeline if start_sec <= pt.sec <= end_sec]
    avg_unspent = (
        sum(pt.unspent_minerals for pt in span_pts) / len(span_pts) if span_pts else 0.0
    )
    return (army_after - army_before) >= 150 and avg_unspent < 500.0


def _resolve_completed_expansion_secs(player: PlayerTelemetry) -> list[int]:
    """Resolve completion timestamps for Natural/Third expansions for Town-Hall duty checks."""
    if player.expansion_timings:
        return sorted(sec for sec in player.expansion_timings.values() if sec > 5)

    completed: list[int] = []
    for ev in player.build_order:
        if ev.name in INIT_TOWN_HALL_NAMES and ev.sec > 15:
            done_s = (
                ev.completed_sec
                if ev.completed_sec is not None
                else ev.sec + TOWN_HALL_BUILD_DURATION_SEC.get(ev.name, 71)
            )
            completed.append(done_s)
    return sorted(completed)


def _active_townhalls_at(
    player: PlayerTelemetry,
    sec: int,
    completed_exp_secs: list[int],
) -> int:
    tl_bases = 1
    prior = [pt.active_bases for pt in player.timeline if pt.sec <= sec]
    if prior:
        tl_bases = prior[-1]
    from_exp = 1 + sum(1 for done_s in completed_exp_secs if done_s <= sec)
    return max(tl_bases, from_exp)


def _supply_blocked_overlap_sec(
    intervals: list[SupplyBlockInterval],
    start_sec: int,
    end_sec: int,
) -> int:
    overlap = 0
    for iv in intervals:
        lo = max(start_sec, iv.start_sec)
        hi = min(end_sec, iv.end_sec)
        if hi > lo:
            overlap += hi - lo
    return overlap


def _detect_tp_townhall_duty_fault(
    player: PlayerTelemetry,
    ts_early: list[int],
    cutoff_workers: int,
    locale: Literal["vi", "en"] = "vi",
) -> RootFault | None:
    """SC2-M08 & SC2-B02: Detect multi-base Terran/Protoss queuing workers from only 1 Town Hall."""
    completed_exps = _resolve_completed_expansion_secs(player)
    max_obs_sec = min(
        360,
        max(
            max((pt.sec for pt in player.timeline), default=0),
            max(ts_early, default=0),
        ),
    )
    if max_obs_sec < 180:
        return None

    window_sec = 36
    best: tuple[int, int, int, int] | None = None  # (missed, start_s, end_s, active_bases)

    for w_start in range(96, max_obs_sec - window_sec + 1, 12):
        w_end = w_start + window_sec
        bases_start = _active_townhalls_at(player, w_start, completed_exps)
        bases_end = _active_townhalls_at(player, w_end, completed_exps)
        active_bases = min(bases_start, bases_end)
        if active_bases < 2:
            continue
        if _workers_near(player.timeline, w_start) >= cutoff_workers:
            continue
        if _supply_blocked_overlap_sec(player.supply_blocks, w_start, w_end) >= 12:
            continue

        morph_pause = 0.0
        if player.race == "Terran":
            for done_s in completed_exps:
                # Orbital Command upgrade pauses SCV production on the new CC for 25s
                oc_lo = max(w_start, done_s)
                oc_hi = min(w_end, done_s + 25)
                if oc_hi > oc_lo:
                    morph_pause += float(oc_hi - oc_lo)

        expected = max(0.0, (window_sec * active_bases - morph_pause) / 12.0)
        if expected < 4.0:
            continue

        actual = sum(1 for t in ts_early if w_start <= t < w_end)
        if actual < 0.72 * expected:
            missed = max(1, round(expected - actual))
            if best is None or missed > best[0]:
                best = (missed, w_start, w_end, active_bases)

    if best is None:
        return None

    missed_est, start_s, end_s, bases_cnt = best
    dur = end_s - start_s
    severity = min(100.0, 28.0 + missed_est * 9.5)
    ctx = (
        f"Có {bases_cnt} nhà chính hoạt động lúc {start_s}s–{end_s}s nhưng sản lượng dân chỉ đạt dưới 72% "
        f"công suất (bỏ quên nhà chính phụ, hụt ~{missed_est} dân)."
        if locale == "vi"
        else f"With {bases_cnt} active town halls during {start_s}s–{end_s}s, worker output fell below 72% "
        f"capacity (~{missed_est} workers missed across idle town halls)."
    )
    return RootFault(
        fault_id="F_WK",
        fault_type="WORKER_IDLE_GAP",
        start_sec=start_s,
        end_sec=end_s,
        duration_sec=dur,
        severity_score=round(severity, 1),
        context=ctx,
        details={"missed_workers_estimate": missed_est, "active_townhalls": bases_cnt},
    )


def _detect_worker_idle_gap(
    player: PlayerTelemetry,
    archetype_category: ArchetypeCategory,
    locale: Literal["vi", "en"] = "vi",
) -> RootFault | None:
    """Find early worker production faults, separating Zerg Larva waves from T/P Town-Hall queues."""
    if archetype_category in ("all_in", "cheese"):
        cutoff_workers = 22
    elif archetype_category == "reactive_defense":
        cutoff_workers = 36
    else:
        cutoff_workers = 55

    is_zerg = player.race == "Zerg"
    min_gap_sec = 28 if is_zerg else 16
    ts_early = [t for t in player.worker_production_timestamps if 15 <= t <= 360]

    if len(ts_early) < 3:
        return _detect_worker_gap_from_timeline(
            player,
            cutoff_workers,
            locale=locale,
        )

    best_gap = (0, 0, 0)
    for prev_t, next_t in pairwise(ts_early):
        gap = next_t - prev_t
        if gap >= min_gap_sec:
            workers_then = _workers_near(player.timeline, prev_t)
            if workers_then >= cutoff_workers:
                continue
            if is_zerg and _zerg_spent_larva_on_army_or_defense(player, prev_t, next_t):
                continue
            if gap > best_gap[0]:
                best_gap = (gap, prev_t, next_t)

    if best_gap[0] >= min_gap_sec:
        gap_sec, start_s, end_s = best_gap
        missed_est = max(1, gap_sec // 12)
        severity = min(100.0, 25.0 + gap_sec * 1.8)
        ctx = (
            f"Ngừng sản xuất dân {gap_sec}s trước 06:00 (hụt khoảng ~{missed_est} dân)."
            if locale == "vi"
            else f"Worker production paused for {gap_sec}s before 06:00 (~{missed_est} workers missed)."
        )
        return RootFault(
            fault_id="F_WK",
            fault_type="WORKER_IDLE_GAP",
            start_sec=start_s,
            end_sec=end_s,
            duration_sec=gap_sec,
            severity_score=round(severity, 1),
            context=ctx,
            details={"missed_workers_estimate": missed_est},
        )

    if not is_zerg:
        return _detect_tp_townhall_duty_fault(
            player,
            ts_early,
            cutoff_workers,
            locale=locale,
        )
    return None


def _detect_worker_gap_from_timeline(
    player: PlayerTelemetry,
    cutoff_workers: int,
    locale: Literal["vi", "en"] = "vi",
) -> RootFault | None:
    timeline = player.timeline
    is_zerg = player.race == "Zerg"
    min_plateau_sec = 30 if is_zerg else 20
    early = [pt for pt in timeline if 30 <= pt.sec <= 360]
    if len(early) < 3:
        return None

    best_gap = (0, 0, 0)
    run_start: int | None = None
    prev_workers: int | None = None

    for pt in early:
        if prev_workers is not None and pt.workers <= prev_workers and pt.workers < cutoff_workers:
            if run_start is None:
                run_start = pt.sec - 10
        else:
            if run_start is not None:
                gap = pt.sec - run_start
                if (
                    gap >= min_plateau_sec
                    and gap > best_gap[0]
                    and not (
                        is_zerg and _zerg_spent_larva_on_army_or_defense(player, run_start, pt.sec)
                    )
                ):
                    best_gap = (gap, run_start, pt.sec)
                run_start = None
        prev_workers = pt.workers

    if run_start is not None and early:
        gap = early[-1].sec - run_start
        if (
            gap >= min_plateau_sec
            and gap > best_gap[0]
            and not (
                is_zerg and _zerg_spent_larva_on_army_or_defense(player, run_start, early[-1].sec)
            )
        ):
            best_gap = (gap, run_start, early[-1].sec)

    if best_gap[0] < min_plateau_sec:
        return None

    gap_sec, start_s, end_s = best_gap
    missed_est = max(1, gap_sec // 12)
    ctx = (
        f"Số lượng dân chững lại suốt {gap_sec}s trước 06:00 (hụt khoảng ~{missed_est} dân)."
        if locale == "vi"
        else f"Active worker count plateaued for {gap_sec}s before 06:00 (~{missed_est} workers missed)."
    )
    return RootFault(
        fault_id="F_WK",
        fault_type="WORKER_IDLE_GAP",
        start_sec=start_s,
        end_sec=end_s,
        duration_sec=gap_sec,
        severity_score=round(min(100.0, 25.0 + gap_sec * 1.6), 1),
        context=ctx,
        details={"missed_workers_estimate": missed_est},
    )


def _is_zerg_larva_tech_switch_dump(
    timeline: list[TelemetryPoint],
    run_duration_sec: int,
    end_sec: int,
    peak_total: int,
) -> bool:
    """SC2-B01: Exempt bounded Zerg Larva/resource holds followed by >=55% spend within <=15s."""
    if run_duration_sec > 45 or peak_total <= 0:
        return False
    post_pts = [pt for pt in timeline if end_sec <= pt.sec <= end_sec + 15]
    if not post_pts:
        return False
    min_after = min(pt.unspent_total for pt in post_pts)
    return min_after <= 0.45 * peak_total


def _detect_resource_float_spike(
    player: PlayerTelemetry,
    locale: Literal["vi", "en"] = "vi",
) -> RootFault | None:
    """Find significant mineral float (>=600 while supply <140) before 08:00 (`SC2-B01`)."""
    pts = [pt for pt in player.timeline if 90 <= pt.sec <= 480]
    if not pts:
        return None

    step_sec = pts[1].sec - pts[0].sec if len(pts) >= 2 and pts[1].sec > pts[0].sec else 10
    min_dur_sec = 30 if player.race == "Zerg" else 20

    run_start: int | None = None
    last_float_sec = 0
    peak_minerals = 0
    peak_gas = 0
    peak_total = 0
    best: tuple[int, int, int, int, int] | None = None  # (start_s, end_s, dur_s, peak_m, peak_g)

    def _consider_run(start_s: int, end_s: int, dur_s: int, p_m: int, p_g: int, p_tot: int) -> None:
        nonlocal best
        if dur_s < min_dur_sec:
            return
        if player.race == "Zerg" and _is_zerg_larva_tech_switch_dump(
            player.timeline, dur_s, end_s, p_tot
        ):
            return
        if best is None or p_m > best[3]:
            best = (start_s, end_s, dur_s, p_m, p_g)

    for pt in pts:
        is_floating = pt.unspent_minerals >= 600 and pt.supply_used < 140
        if is_floating:
            if run_start is None:
                run_start = pt.sec
                last_float_sec = pt.sec
                peak_minerals = pt.unspent_minerals
                peak_gas = pt.unspent_gas
                peak_total = pt.unspent_total
            else:
                last_float_sec = pt.sec
                peak_minerals = max(peak_minerals, pt.unspent_minerals)
                peak_gas = max(peak_gas, pt.unspent_gas)
                peak_total = max(peak_total, pt.unspent_total)
        elif run_start is not None:
            dur = pt.sec - run_start
            _consider_run(run_start, pt.sec, dur, peak_minerals, peak_gas, peak_total)
            run_start = None

    if run_start is not None:
        dur = (last_float_sec - run_start) + step_sec
        _consider_run(run_start, last_float_sec, dur, peak_minerals, peak_gas, peak_total)

    if best is None:
        return None

    start_s, end_s, dur, peak_m, peak_g = best
    severity = min(100.0, 30.0 + (peak_m - 500) / 18.0)
    ctx = (
        f"Khoáng sản tồn vọt lên {peak_m} (gas {peak_g}) suốt {dur}s khi supply vẫn dưới 140."
        if locale == "vi"
        else f"Unspent minerals spiked to {peak_m} (gas {peak_g}) for {dur}s while under 140 supply."
    )
    return RootFault(
        fault_id="F_FL",
        fault_type="RESOURCE_FLOAT_SPIKE",
        start_sec=start_s,
        end_sec=end_s,
        duration_sec=max(min_dur_sec, dur),
        severity_score=round(severity, 1),
        context=ctx,
        details={"peak_minerals": peak_m, "peak_gas": peak_g},
    )


def _workers_near(timeline: list[TelemetryPoint], sec: int) -> int:
    prior = [pt.workers for pt in timeline if pt.sec <= sec]
    return prior[-1] if prior else 0


def _army_near(timeline: list[TelemetryPoint], sec: int) -> int:
    prior = [pt.army_value_total for pt in timeline if pt.sec <= sec]
    return prior[-1] if prior else 0


def _death_spatial_xy(d: UnitDeathRecord) -> tuple[float, float] | None:
    x = d.x if d.x is not None else d.cluster_x
    y = d.y if d.y is not None else d.cluster_y
    if x is None or y is None:
        return None
    return (x, y)


def _cluster_centroid(cluster: list[UnitDeathRecord]) -> tuple[float, float] | None:
    pts = [xy for d in cluster if (xy := _death_spatial_xy(d)) is not None]
    if not pts:
        return None
    return (
        sum(p[0] for p in pts) / len(pts),
        sum(p[1] for p in pts) / len(pts),
    )


def _weighted_death_cost(d: UnitDeathRecord) -> int:
    """SC2-B05: Apply 1.5x economic weight (75 per worker) to worker kills in engagements."""
    if d.unit_name in WORKER_UNIT_NAMES:
        return round(d.total_cost * HARASS_WORKER_WEIGHT)
    return d.total_cost


def _cluster_unit_deaths_spatiotemporal(
    unit_deaths: list[UnitDeathRecord],
) -> list[list[UnitDeathRecord]]:
    """SC2-B05: Group deaths only when `dt <= 16s` AND `hypot(dx, dy) <= 38.0`."""
    sorted_deaths = sorted(unit_deaths, key=lambda d: d.sec)
    clusters: list[list[UnitDeathRecord]] = []

    for death in sorted_deaths:
        d_xy = _death_spatial_xy(death)
        best_cluster_idx: int | None = None
        best_dist = float("inf")

        for idx, cluster in enumerate(clusters):
            dt = death.sec - cluster[-1].sec
            if dt > ENGAGEMENT_MAX_DT_SEC:
                continue
            c_xy = _cluster_centroid(cluster)
            if d_xy is None or c_xy is None:
                dist = 0.0
            else:
                dist = math.hypot(d_xy[0] - c_xy[0], d_xy[1] - c_xy[1])
                if dist > ENGAGEMENT_MAX_DIST:
                    continue
            if dist < best_dist:
                best_dist = dist
                best_cluster_idx = idx

        if best_cluster_idx is not None:
            clusters[best_cluster_idx].append(death)
        else:
            clusters.append([death])

    return clusters


def _finalize_chronological_engagements(
    ranked: list[tuple[int, MajorEngagement]],
    limit: int = 2,
) -> list[MajorEngagement]:
    """Select top `limit` largest engagements, sort ascending by `start_sec`, THEN assign E1, E2."""
    ranked.sort(key=lambda item: item[0], reverse=True)
    selected = [eng for _, eng in ranked[:limit]]
    selected.sort(key=lambda e: e.start_sec)
    for idx, eng in enumerate(selected, start=1):
        eng.engagement_id = f"E{idx}"
    return selected


def _detect_major_engagements(
    player: PlayerTelemetry,
    opponent: PlayerTelemetry,
    unit_deaths: list[UnitDeathRecord],
    locale: Literal["vi", "en"] = "vi",
) -> tuple[list[MajorEngagement], list[MajorEngagement]]:
    """Identify all qualified engagements plus top 2 largest (`E1..E2` in chronological order)."""
    if unit_deaths:
        clusters = _cluster_unit_deaths_spatiotemporal(unit_deaths)
        ranked_clusters: list[tuple[int, MajorEngagement]] = []

        for cluster in clusters:
            p_lost = sum(_weighted_death_cost(d) for d in cluster if d.owner_slot == player.slot_id)
            o_lost = sum(
                _weighted_death_cost(d) for d in cluster if d.owner_slot == opponent.slot_id
            )
            if p_lost < 600 and (p_lost + o_lost) < 1200:
                continue
            start_s = cluster[0].sec
            end_s = max(start_s + 5, cluster[-1].sec)

            player_non_interceptor = [
                d.unit_name
                for d in cluster
                if d.owner_slot == player.slot_id and d.unit_name != "Interceptor"
            ]
            key_lost = Counter(
                player_non_interceptor
                if player_non_interceptor
                else [d.unit_name for d in cluster if d.owner_slot == player.slot_id]
            )
            coords = [(d.x, d.y) for d in cluster if d.x is not None and d.y is not None]
            if not coords:
                coords = [
                    xy for d in cluster if (xy := _death_spatial_xy(d)) is not None
                ]
            trade_ratio = safe_trade_ratio(o_lost, p_lost)
            location_code = infer_location_hint(coords)
            eng = MajorEngagement(
                engagement_id="E_TMP",
                start_sec=start_s,
                end_sec=end_s,
                player_army_before=_army_near(player.timeline, max(0, start_s - 10)),
                opponent_army_before=_army_near(opponent.timeline, max(0, start_s - 10)),
                player_lost_value=p_lost,
                opponent_lost_value=o_lost,
                trade_ratio=trade_ratio,
                key_units_lost=dict(key_lost.most_common(4)),
                location_hint=location_code,
                location_hint_label=location_hint_label(location_code, locale),
            )
            ranked_clusters.append((p_lost + o_lost, eng))

        # Mark simultaneous multi-prong fights overlapping in time on separate map fronts
        all_qualified = [eng for _, eng in ranked_clusters]
        for idx_a, eng_a in enumerate(all_qualified):
            for idx_b, eng_b in enumerate(all_qualified):
                if idx_a != idx_b and (
                    eng_a.start_sec <= eng_b.end_sec + 5 and eng_b.start_sec <= eng_a.end_sec + 5
                ):
                    eng_a.is_multi_prong = True
                    break

        all_chrono = sorted(all_qualified, key=lambda e: e.start_sec)
        top_two = _finalize_chronological_engagements(ranked_clusters, limit=2)
        return top_two, all_chrono

    tl = player.timeline
    drops: list[tuple[int, MajorEngagement]] = []
    i = 0
    while i < len(tl) - 1:
        best_j = i + 1
        max_drop = tl[i].army_value_total - tl[i + 1].army_value_total
        if i + 2 < len(tl):
            drop2 = tl[i].army_value_total - tl[i + 2].army_value_total
            if drop2 > max_drop:
                max_drop = drop2
                best_j = i + 2

        if max_drop >= 700:
            start_s = tl[i].sec
            end_s = tl[best_j].sec
            opp_before = _army_near(opponent.timeline, start_s)
            opp_after = _army_near(opponent.timeline, end_s)
            opp_lost = max(0, opp_before - opp_after)
            eng = MajorEngagement(
                engagement_id="E_TMP",
                start_sec=start_s,
                end_sec=end_s,
                player_army_before=tl[i].army_value_total,
                opponent_army_before=opp_before,
                player_lost_value=max_drop,
                opponent_lost_value=opp_lost,
                trade_ratio=safe_trade_ratio(opp_lost, max_drop),
                key_units_lost={},
                location_hint="ARMY_VALUE_CLIFF",
                location_hint_label=location_hint_label("ARMY_VALUE_CLIFF", locale),
            )
            drops.append((max_drop, eng))
            i = best_j + 1
        else:
            i += 1

    all_chrono = sorted((eng for _, eng in drops), key=lambda e: e.start_sec)
    top_two = _finalize_chronological_engagements(drops, limit=2)
    return top_two, all_chrono


def _static_defense_tip(race: str, is_vi: bool) -> str:
    if race == "Zerg":
        return (
            "đặt Spore Crawler + giữ Queen canh mỏ lúc 03:45–04:30"
            if is_vi
            else "place a Spore Crawler and position Queens at mineral lines by 03:45–04:30"
        )
    if race == "Protoss":
        return (
            "đặt Shield Battery / Photon Cannon và giữ quân canh mỏ lúc 03:45–04:30"
            if is_vi
            else "place a Shield Battery / Photon Cannon and station units at mineral lines by 03:45–04:30"
        )
    return (
        "đặt Missile Turret và giữ quân canh mỏ lúc 03:45–04:30"
        if is_vi
        else "build a Missile Turret and station defense units at mineral lines by 03:45–04:30"
    )


def _evaluate_harass_defense_breach(
    player: PlayerTelemetry,
    unit_deaths: list[UnitDeathRecord],
    target_workers_5m: float | None,
    locale: Literal["vi", "en"],
) -> tuple[bool, RootFault | None, str | None]:
    """SC2-B10: Distinguish `HARASS_DEFENSE_BREACH` from forgotten worker production."""
    if target_workers_5m is None or target_workers_5m <= 0 or not player.timeline:
        return False, None, None
    if max(pt.sec for pt in player.timeline) < 270:
        return False, None, None

    actual_w5 = float(get_workers_at_sec(player.timeline, 300))
    early_worker_deaths = [
        d
        for d in unit_deaths
        if d.owner_slot == player.slot_id and d.unit_name in WORKER_UNIT_NAMES and d.sec <= 300
    ]
    killed_5m = max(player.workers_killed_by_opp_before_5m, len(early_worker_deaths))
    effective_w5 = actual_w5 + killed_5m

    if not (
        actual_w5 < target_workers_5m
        and killed_5m >= 6
        and effective_w5 >= 0.88 * target_workers_5m
    ):
        return False, None, None

    is_vi = locale == "vi"
    if early_worker_deaths:
        start_s = min(d.sec for d in early_worker_deaths)
        end_s = max(start_s + 10, max(d.sec for d in early_worker_deaths))
    else:
        start_s = 240
        end_s = 290

    tip = _static_defense_tip(player.race, is_vi)
    ctx = (
        f"HARASS_DEFENSE_BREACH: Người chơi đã đẻ tổng {int(effective_w5)} dân trước 05:00 "
        f"(đạt >=88% mục tiêu {target_workers_5m}), nhưng bị địch hạ {killed_5m} dân nên chỉ còn "
        f"{int(actual_w5)} dân. Khuyên {tip} thay vì phê bình quên bấm đẻ dân."
        if is_vi
        else f"HARASS_DEFENSE_BREACH: Player produced {int(effective_w5)} effective workers by 05:00 "
        f"(>=88% of {target_workers_5m} target) but lost {killed_5m} workers to harass ({int(actual_w5)} remaining). "
        f"Coach to {tip} rather than criticizing worker production cadence."
    )
    severity = min(100.0, 42.0 + killed_5m * 3.5)
    fault = RootFault(
        fault_id="F_HB",
        fault_type="HARASS_DEFENSE_BREACH",
        start_sec=start_s,
        end_sec=end_s,
        duration_sec=max(10, end_s - start_s),
        severity_score=round(severity, 1),
        context=ctx,
        details={
            "workers_at_5m": int(actual_w5),
            "workers_killed_before_5m": killed_5m,
            "effective_workers_produced_5m": int(effective_w5),
            "target_workers_5m": round(target_workers_5m, 1),
        },
    )
    return True, fault, ctx


def trace_snowball_causes(
    player: PlayerTelemetry,
    opponent: PlayerTelemetry,
    archetype_category: ArchetypeCategory,
    unit_deaths: list[UnitDeathRecord],
    locale: Literal["vi", "en"] = "vi",
    *,
    target_workers_5m: float | None = None,
) -> SnowballAnalysis:
    """Run Layer 3 Early-First Root Cause Analysis."""
    is_breach, breach_fault, breach_directive = _evaluate_harass_defense_breach(
        player=player,
        unit_deaths=unit_deaths,
        target_workers_5m=target_workers_5m,
        locale=locale,
    )

    candidates: list[RootFault] = []
    sb_fault = _detect_early_supply_block(player, locale=locale)
    if sb_fault is not None:
        candidates.append(sb_fault)

    if is_breach and breach_fault is not None:
        # SC2-B10: Replace worker-idle blame with HARASS_DEFENSE_BREACH when production met >=88% target
        candidates.append(breach_fault)
    else:
        wk_fault = _detect_worker_idle_gap(player, archetype_category, locale=locale)
        if wk_fault is not None:
            candidates.append(wk_fault)

    fl_fault = _detect_resource_float_spike(player, locale=locale)
    if fl_fault is not None:
        candidates.append(fl_fault)

    candidates.sort(key=lambda f: f.start_sec)
    earliest_faults = candidates[:3]
    for idx, fault in enumerate(earliest_faults, start=1):
        fault.fault_id = f"F{idx}"

    engagements, all_qualified = _detect_major_engagements(
        player, opponent, unit_deaths, locale=locale
    )
    total_traded = sum(e.player_lost_value + e.opponent_lost_value for e in all_qualified)
    return SnowballAnalysis(
        earliest_root_faults=earliest_faults,
        major_engagements=engagements,
        qualified_engagements_count=len(all_qualified),
        total_army_value_traded=total_traded,
        harass_defense_breach=is_breach,
        diagnostic_flags=["HARASS_DEFENSE_BREACH"] if is_breach else [],
        coaching_directive=breach_directive,
    )
