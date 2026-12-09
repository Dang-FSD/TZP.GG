"""Layer 3: Early-First Root Cause Analysis (Snowball Tracer).

Deterministically isolates the 3 earliest high-impact macro/execution faults
and the biggest downstream army-value engagement cliffs so Gemini traces true
cause -> snowball effect without fabricating timestamps.

Improvements (Rev 2):
- Chronological E1, E2 numbering (sorted ascending by `start_sec` BEFORE assigning IDs).
- False-positive supply-block guard: ignores short early blocks when a Supply Depot,
  Pylon, or Overlord is ALREADY under construction (e.g., standard 14-Depot opening).
"""

from __future__ import annotations

from collections import Counter
from itertools import pairwise

from app.core.extractor import infer_location_hint
from app.schemas.summary import ArchetypeCategory, MajorEngagement, RootFault, SnowballAnalysis
from app.schemas.telemetry import (
    PlayerTelemetry,
    SupplyBlockInterval,
    TelemetryPoint,
    UnitDeathRecord,
)

# Real-time Faster build durations (seconds) for supply providers
SUPPLY_BUILD_DURATION_SEC: dict[str, int] = {
    "SupplyDepot": 21,
    "Pylon": 18,
    "Overlord": 18,
}


def _is_covered_by_in_progress_supply(
    sb: SupplyBlockInterval,
    player: PlayerTelemetry,
) -> bool:
    """Return True if a supply structure/unit was already building before the block started.

    Prevents flagging normal opening timings (such as a standard 14 Supply Depot started
    at 00:20 finishing at 00:41 while 15/15 supply is briefly reached at 00:29).
    """
    for ev in player.build_order:
        build_dur = SUPPLY_BUILD_DURATION_SEC.get(ev.name)
        if build_dur is None:
            continue
        finish_sec = ev.sec + build_dur
        # Supply provider was started before (or at) the block and finishes right around block end
        if ev.sec <= sb.start_sec and sb.start_sec <= finish_sec + 2 and sb.end_sec <= finish_sec + 4:
            return True
    return False


def _detect_early_supply_block(player: PlayerTelemetry) -> RootFault | None:
    """Find the longest genuine supply block occurring before 06:00 (360s)."""
    early_blocks = [
        sb
        for sb in player.supply_blocks
        if sb.start_sec < 360
        and sb.duration_sec >= 8
        and not _is_covered_by_in_progress_supply(sb, player)
    ]
    if not early_blocks:
        return None
    worst = max(early_blocks, key=lambda sb: sb.duration_sec)
    severity = min(100.0, 30.0 + worst.duration_sec * 2.2)
    return RootFault(
        fault_id="F_SB",
        fault_type="EARLY_SUPPLY_BLOCK",
        start_sec=worst.start_sec,
        end_sec=worst.end_sec,
        duration_sec=worst.duration_sec,
        severity_score=round(severity, 1),
        context=f"Longest early supply block lasted {worst.duration_sec}s before 06:00, halting production.",
        details={"blocked_sec": worst.duration_sec},
    )


def _detect_worker_idle_gap(
    player: PlayerTelemetry,
    archetype_category: ArchetypeCategory,
) -> RootFault | None:
    """Find the longest worker production idle gap > 15s before 06:00."""
    cutoff_workers = 22 if archetype_category in ("all_in", "cheese") else 55
    ts_early = [t for t in player.worker_production_timestamps if 15 <= t <= 360]

    if len(ts_early) < 3:
        return _detect_worker_gap_from_timeline(player.timeline, cutoff_workers)

    best_gap = (0, 0, 0)
    for prev_t, next_t in pairwise(ts_early):
        gap = next_t - prev_t
        if gap > 15:
            workers_then = _workers_near(player.timeline, prev_t)
            if workers_then >= cutoff_workers:
                continue
            if gap > best_gap[0]:
                best_gap = (gap, prev_t, next_t)

    if best_gap[0] <= 15:
        return None

    gap_sec, start_s, end_s = best_gap
    missed_est = max(1, gap_sec // 12)
    severity = min(100.0, 25.0 + gap_sec * 1.8)
    return RootFault(
        fault_id="F_WK",
        fault_type="WORKER_IDLE_GAP",
        start_sec=start_s,
        end_sec=end_s,
        duration_sec=gap_sec,
        severity_score=round(severity, 1),
        context=f"Worker production paused for {gap_sec}s before 06:00 (~{missed_est} workers missed).",
        details={"missed_workers_estimate": missed_est},
    )


def _detect_worker_gap_from_timeline(
    timeline: list[TelemetryPoint],
    cutoff_workers: int,
) -> RootFault | None:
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
                if gap > best_gap[0]:
                    best_gap = (gap, run_start, pt.sec)
                run_start = None
        prev_workers = pt.workers

    if run_start is not None and early:
        gap = early[-1].sec - run_start
        if gap > best_gap[0]:
            best_gap = (gap, run_start, early[-1].sec)

    if best_gap[0] < 20:
        return None

    gap_sec, start_s, end_s = best_gap
    missed_est = max(1, gap_sec // 12)
    return RootFault(
        fault_id="F_WK",
        fault_type="WORKER_IDLE_GAP",
        start_sec=start_s,
        end_sec=end_s,
        duration_sec=gap_sec,
        severity_score=round(min(100.0, 25.0 + gap_sec * 1.6), 1),
        context=f"Active worker count plateaued for {gap_sec}s before 06:00 (~{missed_est} workers missed).",
        details={"missed_workers_estimate": missed_est},
    )


def _detect_resource_float_spike(player: PlayerTelemetry) -> RootFault | None:
    """Find the earliest significant mineral float (>600 while supply < 140) before 08:00."""
    pts = [pt for pt in player.timeline if 90 <= pt.sec <= 480]
    run_start: int | None = None
    peak_minerals = 0
    peak_gas = 0
    best: tuple[int, int, int, int] | None = None

    for pt in pts:
        is_floating = pt.unspent_minerals >= 600 and pt.supply_used < 140
        if is_floating:
            if run_start is None:
                run_start = pt.sec
                peak_minerals = pt.unspent_minerals
                peak_gas = pt.unspent_gas
            else:
                peak_minerals = max(peak_minerals, pt.unspent_minerals)
                peak_gas = max(peak_gas, pt.unspent_gas)
        elif run_start is not None:
            if best is None or peak_minerals > best[2]:
                best = (run_start, pt.sec, peak_minerals, peak_gas)
            run_start = None

    if run_start is not None and pts and (best is None or peak_minerals > best[2]):
        best = (run_start, pts[-1].sec, peak_minerals, peak_gas)

    if best is None:
        return None

    start_s, end_s, peak_m, peak_g = best
    dur = max(10, end_s - start_s)
    severity = min(100.0, 30.0 + (peak_m - 500) / 18.0)
    return RootFault(
        fault_id="F_FL",
        fault_type="RESOURCE_FLOAT_SPIKE",
        start_sec=start_s,
        end_sec=end_s,
        duration_sec=dur,
        severity_score=round(severity, 1),
        context=f"Unspent minerals spiked to {peak_m} (gas {peak_g}) while under 140 supply.",
        details={"peak_minerals": peak_m, "peak_gas": peak_g},
    )


def _workers_near(timeline: list[TelemetryPoint], sec: int) -> int:
    prior = [pt.workers for pt in timeline if pt.sec <= sec]
    return prior[-1] if prior else 0


def _army_near(timeline: list[TelemetryPoint], sec: int) -> int:
    prior = [pt.army_value_total for pt in timeline if pt.sec <= sec]
    return prior[-1] if prior else 0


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
) -> list[MajorEngagement]:
    """Identify up to 2 largest army-value engagements, labeled E1..E2 in chronological order."""
    if unit_deaths:
        sorted_deaths = sorted(unit_deaths, key=lambda d: d.sec)
        clusters: list[list[UnitDeathRecord]] = []
        current: list[UnitDeathRecord] = []

        for death in sorted_deaths:
            if not current or death.sec - current[-1].sec <= 18:
                current.append(death)
            else:
                clusters.append(current)
                current = [death]
        if current:
            clusters.append(current)

        ranked_clusters: list[tuple[int, MajorEngagement]] = []
        for cluster in clusters:
            p_lost = sum(d.total_cost for d in cluster if d.owner_slot == player.slot_id)
            o_lost = sum(d.total_cost for d in cluster if d.owner_slot == opponent.slot_id)
            if p_lost < 600 and (p_lost + o_lost) < 1200:
                continue
            start_s = cluster[0].sec
            end_s = max(start_s + 5, cluster[-1].sec)
            key_lost = Counter(d.unit_name for d in cluster if d.owner_slot == player.slot_id)
            coords = [(d.x, d.y) for d in cluster if d.x is not None and d.y is not None]
            trade_ratio = round(o_lost / max(1, p_lost), 2)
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
                location_hint=infer_location_hint(coords),
            )
            ranked_clusters.append((p_lost + o_lost, eng))

        return _finalize_chronological_engagements(ranked_clusters, limit=2)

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
                trade_ratio=round(opp_lost / max(1, max_drop), 2),
                key_units_lost={},
                location_hint="Timeline Army-Value Cliff",
            )
            drops.append((max_drop, eng))
            i = best_j + 1
        else:
            i += 1

    return _finalize_chronological_engagements(drops, limit=2)


def trace_snowball_causes(
    player: PlayerTelemetry,
    opponent: PlayerTelemetry,
    archetype_category: ArchetypeCategory,
    unit_deaths: list[UnitDeathRecord],
) -> SnowballAnalysis:
    """Run Layer 3 Early-First Root Cause Analysis."""
    candidates: list[RootFault] = []

    for fault in (
        _detect_early_supply_block(player),
        _detect_worker_idle_gap(player, archetype_category),
        _detect_resource_float_spike(player),
    ):
        if fault is not None:
            candidates.append(fault)

    candidates.sort(key=lambda f: f.start_sec)
    earliest_faults = candidates[:3]
    for idx, fault in enumerate(earliest_faults, start=1):
        fault.fault_id = f"F{idx}"

    engagements = _detect_major_engagements(player, opponent, unit_deaths)
    return SnowballAnalysis(
        earliest_root_faults=earliest_faults,
        major_engagements=engagements,
    )
