"""Deterministic mathematical extractors for SC2 replay telemetry."""

from __future__ import annotations

import hashlib
import math
from pathlib import Path

from app.schemas.telemetry import SupplyBlockInterval, TelemetryPoint

SC2_LOOPS_PER_REAL_SEC = 22.4


def compute_file_sha256(file_path: str | Path) -> str:
    """Compute SHA-256 hash of a binary replay file for deduplication."""
    digest = hashlib.sha256()
    with open(file_path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def compute_bytes_sha256(data: bytes) -> str:
    """Compute SHA-256 hash of in-memory replay bytes."""
    return hashlib.sha256(data).hexdigest()


def loops_to_sec(gameloop: int) -> int:
    """Convert StarCraft II Faster-speed gameloops to real-time seconds."""
    return max(0, round(gameloop / SC2_LOOPS_PER_REAL_SEC))


def calculate_spending_quotient(
    avg_collection_rate: float,
    avg_unspent_resources: float,
) -> int:
    """Calculate the classic StarCraft II Spending Quotient (SQ).

    Formula (TeamLiquid standard):
        SQ = 35 * (0.00137 * AvgCollectionRate - ln(AvgUnspentResources)) + 240
    """
    if avg_collection_rate <= 0:
        return 0
    safe_unspent = max(1.0, avg_unspent_resources)
    raw_sq = 35.0 * (0.00137 * avg_collection_rate - math.log(safe_unspent)) + 240.0
    return round(max(0.0, min(130.0, raw_sq)))


def compute_player_spending_quotient(timeline: list[TelemetryPoint]) -> int:
    """Compute Spending Quotient across active match samples (after 01:00)."""
    active = [pt for pt in timeline if pt.sec >= 60]
    if not active:
        active = timeline
    if not active:
        return 0

    avg_income = sum(pt.collection_rate_total for pt in active) / len(active)
    avg_unspent = sum(pt.unspent_total for pt in active) / len(active)
    return calculate_spending_quotient(avg_income, avg_unspent)


def get_workers_at_sec(timeline: list[TelemetryPoint], target_sec: int) -> int:
    """Get worker count closest to `target_sec` (preferring latest point <= target_sec)."""
    if not timeline:
        return 0
    prior = [pt for pt in timeline if pt.sec <= target_sec]
    if prior:
        return prior[-1].workers
    return timeline[0].workers


def extract_supply_blocks_from_timeline(
    timeline: list[TelemetryPoint],
    sample_interval_sec: int = 10,
) -> list[SupplyBlockInterval]:
    """Derive supply block intervals when exact gameloop queues are unavailable."""
    intervals: list[SupplyBlockInterval] = []
    block_start: int | None = None

    for pt in timeline:
        # Ignore opening 15 seconds and maxed-out 200/200 army state
        is_blocked = pt.sec >= 15 and pt.supply_cap < 200 and pt.supply_used >= pt.supply_cap
        if is_blocked and block_start is None:
            block_start = pt.sec
        elif not is_blocked and block_start is not None:
            end_sec = pt.sec
            if end_sec > block_start:
                intervals.append(SupplyBlockInterval(start_sec=block_start, end_sec=end_sec))
            block_start = None

    if block_start is not None and timeline:
        end_sec = timeline[-1].sec + sample_interval_sec
        intervals.append(SupplyBlockInterval(start_sec=block_start, end_sec=end_sec))

    return intervals


def total_supply_block_sec(
    intervals: list[SupplyBlockInterval],
    before_sec: int | None = None,
) -> int:
    """Sum total supply-blocked seconds, optionally capped before `before_sec`."""
    total = 0
    for iv in intervals:
        if before_sec is None:
            total += iv.duration_sec
        else:
            if iv.start_sec >= before_sec:
                continue
            clipped_end = min(iv.end_sec, before_sec)
            total += max(0, clipped_end - iv.start_sec)
    return total


def infer_matchup(race_p1: str, race_p2: str) -> str:
    """Format canonical matchup code like 'TvZ', 'PvT', 'ZvZ'."""
    code = {"Terran": "T", "Zerg": "Z", "Protoss": "P", "Random": "R"}
    return f"{code.get(race_p1, 'X')}v{code.get(race_p2, 'X')}"


def infer_location_hint(
    coords: list[tuple[float, float]],
    map_width: float = 200.0,
    map_height: float = 200.0,
) -> str:
    """Translate average (x, y) coordinates into a readable map quadrant hint."""
    if not coords:
        return "Map Center / Unknown"
    avg_x = sum(c[0] for c in coords) / len(coords)
    avg_y = sum(c[1] for c in coords) / len(coords)

    horiz = "Left" if avg_x < map_width * 0.35 else ("Right" if avg_x > map_width * 0.65 else "Center")
    vert = "Bottom" if avg_y < map_height * 0.35 else ("Top" if avg_y > map_height * 0.65 else "Middle")
    if horiz == "Center" and vert == "Middle":
        return "Center Map"
    return f"{vert}-{horiz} Map"
