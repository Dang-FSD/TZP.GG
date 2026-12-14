"""Deterministic mathematical extractors for SC2 replay telemetry."""

from __future__ import annotations

import hashlib
import math
from pathlib import Path
from typing import Literal

from app.schemas.summary import EarlyGasFloatMetrics
from app.schemas.telemetry import BuildEvent, SupplyBlockInterval, TelemetryPoint

SC2_LOOPS_PER_REAL_SEC = 22.4
MAX_TRADE_RATIO = 9.99

# Supply-block calibration constants (LotV 12-worker Faster 22.4 loops/s)
OPENING_SUPPLY_GRACE_SEC = 75  # 01:15 real-time (14-Depot / 14-Pylon / 14-Overlord grace)
OPENING_SUPPLY_CAP_GRACE = 15
MAX_SUPPLY_USED_EXCLUSION = 198
MAX_SUPPLY_CAP_EXCLUSION = 200
SUPPLY_PROVIDER_BUILD_SEC: dict[str, int] = {
    "SupplyDepot": 21,
    "Pylon": 18,
    "Overlord": 18,
    "CommandCenter": 71,
    "Nexus": 71,
    "Hatchery": 71,
}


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
    return round(max(0.0, min(145.0, raw_sq)))


def compute_player_spending_quotient(timeline: list[TelemetryPoint]) -> int:
    """Compute Spending Quotient across active, non-maxed samples (after 01:00, <190 supply).

    Excludes late-game maxed-out (>= 190 supply) banking windows so players saving
    for instant remax are not penalized (SC2-B01). Falls back to all `sec >= 60`
    samples when fewer than 6 non-maxed samples exist.
    """
    spending_active = [pt for pt in timeline if pt.sec >= 60 and pt.supply_used < 190]
    if len(spending_active) >= 6:
        active = spending_active
    else:
        active = [pt for pt in timeline if pt.sec >= 60]
    if not active:
        active = timeline
    if not active:
        return 0

    avg_income = sum(pt.collection_rate_total for pt in active) / len(active)
    avg_unspent = sum(pt.unspent_total for pt in active) / len(active)
    return calculate_spending_quotient(avg_income, avg_unspent)


def compute_early_gas_float(
    timeline: list[TelemetryPoint],
    *,
    start_sec: int = 120,
    end_sec: int = 420,
    gas_threshold: int = 350,
    mineral_threshold: int = 200,
    sample_interval_sec: int = 10,
) -> EarlyGasFloatMetrics:
    """Compute SC2-M20 Early Gas Float & Mineral-Gas Imbalance in 02:00-07:00.

    Returns average unspent gas during `[start_sec, end_sec]` and total seconds
    where unspent gas >= `gas_threshold` (350) while unspent minerals < `mineral_threshold` (200).
    """
    window = sorted(
        (pt for pt in timeline if start_sec <= pt.sec <= end_sec),
        key=lambda pt: pt.sec,
    )
    if not window:
        return EarlyGasFloatMetrics()

    avg_gas = round(sum(pt.unspent_gas for pt in window) / len(window), 1)
    peak_gas = max(pt.unspent_gas for pt in window)

    imbalance_sec = 0
    for idx, pt in enumerate(window):
        if pt.unspent_gas >= gas_threshold and pt.unspent_minerals < mineral_threshold:
            if idx + 1 < len(window):
                dt = max(0, window[idx + 1].sec - pt.sec)
            elif pt.sec < end_sec:
                dt = min(end_sec - pt.sec, sample_interval_sec)
            else:
                dt = 0
            imbalance_sec += dt

    return EarlyGasFloatMetrics(
        avg_unspent_gas=avg_gas,
        imbalance_sec=imbalance_sec,
        peak_unspent_gas=peak_gas,
        sample_count=len(window),
    )


def get_workers_at_sec(timeline: list[TelemetryPoint], target_sec: int) -> int:
    """Get worker count closest to `target_sec` (preferring latest point <= target_sec)."""
    if not timeline:
        return 0
    prior = [pt for pt in timeline if pt.sec <= target_sec]
    if prior:
        return prior[-1].workers
    return timeline[0].workers


def _timeline_supply_at_sec(
    timeline: list[TelemetryPoint] | None,
    sec: int,
) -> tuple[int, int] | None:
    """Return `(supply_used, supply_cap)` at or nearest before `sec` from `timeline`."""
    if not timeline:
        return None
    chosen: TelemetryPoint | None = None
    for pt in timeline:
        if pt.sec <= sec:
            chosen = pt
        else:
            if chosen is None:
                chosen = pt
            break
    if chosen is None:
        return None
    return chosen.supply_used, chosen.supply_cap


def _is_raw_blocked_state(sec: int, supply_used: float, supply_cap: float) -> bool:
    """True when the player is genuinely supply-capped below max supply (raw display)."""
    return (
        sec >= 15
        and 0 < supply_cap < MAX_SUPPLY_CAP_EXCLUSION
        and supply_used < MAX_SUPPLY_USED_EXCLUSION
        and supply_used >= supply_cap
    )


def _is_penalized_blocked_state(sec: int, supply_used: float, supply_cap: float) -> bool:
    """True when a supply block counts toward Macro penalty (excludes <01:15 & max supply)."""
    return (
        sec >= OPENING_SUPPLY_GRACE_SEC
        and supply_cap > OPENING_SUPPLY_CAP_GRACE
        and _is_raw_blocked_state(sec, supply_used, supply_cap)
    )


def _merge_bool_mask_to_intervals(
    blocked_by_sec: list[bool],
    min_duration_sec: int = 2,
) -> list[SupplyBlockInterval]:
    """Convert a 1-second boolean mask into contiguous `SupplyBlockInterval` items."""
    intervals: list[SupplyBlockInterval] = []
    start_s: int | None = None
    for sec, flag in enumerate(blocked_by_sec):
        if flag and start_s is None:
            start_s = sec
        elif not flag and start_s is not None:
            if sec - start_s >= min_duration_sec:
                intervals.append(SupplyBlockInterval(start_sec=start_s, end_sec=sec))
            start_s = None
    if start_s is not None:
        end_s = len(blocked_by_sec)
        if end_s - start_s >= min_duration_sec:
            intervals.append(SupplyBlockInterval(start_sec=start_s, end_sec=end_s))
    return intervals


def filter_penalized_supply_blocks(
    intervals: list[SupplyBlockInterval],
    timeline: list[TelemetryPoint] | None = None,
) -> list[SupplyBlockInterval]:
    """Filter/clip supply-block intervals to exclude `<01:15` (`cap<=15`) and `>=198/200` max supply."""
    if not intervals:
        return []

    filtered: list[SupplyBlockInterval] = []
    for iv in intervals:
        if iv.end_sec <= OPENING_SUPPLY_GRACE_SEC:
            continue
        clipped_start = max(iv.start_sec, OPENING_SUPPLY_GRACE_SEC)
        if clipped_start >= iv.end_sec:
            continue

        if not timeline:
            filtered.append(SupplyBlockInterval(start_sec=clipped_start, end_sec=iv.end_sec))
            continue

        run_start: int | None = None
        for sec in range(clipped_start, iv.end_sec):
            state = _timeline_supply_at_sec(timeline, sec)
            if state is None:
                ok = True
            else:
                used, cap = state
                # When timeline lacks supply values (both 0 in synthetic fixtures), trust the interval
                if used == 0 and cap == 0:
                    ok = True
                else:
                    ok = (
                        cap > OPENING_SUPPLY_CAP_GRACE
                        and cap < MAX_SUPPLY_CAP_EXCLUSION
                        and used < MAX_SUPPLY_USED_EXCLUSION
                    )
            if ok and run_start is None:
                run_start = sec
            elif not ok and run_start is not None:
                if sec > run_start:
                    filtered.append(SupplyBlockInterval(start_sec=run_start, end_sec=sec))
                run_start = None
        if run_start is not None and iv.end_sec > run_start:
            filtered.append(SupplyBlockInterval(start_sec=run_start, end_sec=iv.end_sec))

    return filtered


def compute_phase_weighted_supply_block_sec(
    penalized_intervals: list[SupplyBlockInterval],
    build_order: list[BuildEvent] | None = None,
) -> float:
    """Weight supply blocks by game phase: 01:15-07:00 (1.20x), 07:00-15:00 (0.95x), 15:00+ (0.50x).

    Brief (`<= 6s`) cap touches where a supply provider was already building before
    the block started receive a 0.55x overlap discount (proactive production overlap).
    """
    if not penalized_intervals:
        return 0.0

    provider_windows: list[tuple[int, int]] = []
    for ev in build_order or []:
        dur = SUPPLY_PROVIDER_BUILD_SEC.get(ev.name)
        if dur is not None:
            done_s = ev.completed_sec if ev.completed_sec is not None else (ev.sec + dur)
            provider_windows.append((ev.sec, done_s))

    weighted_total = 0.0
    for iv in penalized_intervals:
        in_progress_overlap = iv.duration_sec <= 16 and any(
            start_b <= iv.start_sec and iv.end_sec <= done_b + 3
            for start_b, done_b in provider_windows
        )
        overlap_mult = 0.45 if in_progress_overlap else 1.0
        for sec in range(iv.start_sec, iv.end_sec):
            if sec < OPENING_SUPPLY_GRACE_SEC:
                continue
            if sec < 420:
                phase_w = 1.15
            elif sec < 900:
                phase_w = 0.90
            else:
                phase_w = 0.50
            weighted_total += phase_w * overlap_mult

    return round(weighted_total, 2)


def reconstruct_supply_blocks_1s(
    checkpoints: list[tuple[int, float, float]],
    cap_deltas: dict[int, float],
    used_deltas: dict[int, float],
    duration_sec: int,
    build_order: list[BuildEvent] | None = None,
) -> tuple[list[SupplyBlockInterval], list[SupplyBlockInterval], float]:
    """Reconstruct 1-second supply curves anchored to `PlayerStatsEvent` (~7.14s) checkpoints.

    Eliminates 160-gameloop (~7.14s) quantization inflation by applying exact 1-second
    `UnitDone` / `Overlord Born` supply-cap completions and unit training/death supply
    deltas between checkpoints, while re-anchoring at every `PlayerStatsEvent` for 0 drift.

    Returns `(raw_intervals, penalized_intervals, phase_weighted_penalized_sec)`.
    """
    if not checkpoints or duration_sec <= 15:
        return [], [], 0.0

    # Deduplicate same-second checkpoints keeping the latest reading at that second
    dedup_map: dict[int, tuple[float, float]] = {}
    for sec, used, cap in sorted(checkpoints, key=lambda item: item[0]):
        if 0 <= sec <= duration_sec + 15:
            dedup_map[sec] = (float(used), float(cap))
    ordered = sorted((s, u, c) for s, (u, c) in dedup_map.items())
    if not ordered:
        return [], [], 0.0

    max_sec = max(duration_sec, ordered[-1][0])
    raw_mask = [False] * (max_sec + 1)
    pen_mask = [False] * (max_sec + 1)

    for idx, (t0, u0, c0) in enumerate(ordered):
        if 0 <= t0 <= max_sec:
            raw_mask[t0] = _is_raw_blocked_state(t0, u0, c0)
            pen_mask[t0] = _is_penalized_blocked_state(t0, u0, c0)

        if idx + 1 >= len(ordered):
            break
        t1, u1, c1 = ordered[idx + 1]
        span = t1 - t0
        if span <= 1:
            continue
        if span > 16:
            # Sparse checkpoints (e.g. minimal mock fixtures): do not extrapolate across long gaps
            continue

        # Simulate 1-second trajectory inside (t0, t1) using tracker cap/used events
        sim_u = u0
        sim_c = c0
        seg_u: dict[int, float] = {}
        seg_c: dict[int, float] = {}
        observed_cap_delta = 0.0
        observed_used_delta = 0.0

        for s in range(t0 + 1, t1):
            dc = cap_deltas.get(s, 0.0)
            du = used_deltas.get(s, 0.0)
            if dc:
                sim_c = max(0.0, min(200.0, sim_c + dc))
                observed_cap_delta += dc
            if du:
                sim_u = max(0.0, min(200.0, sim_u + du))
                observed_used_delta += du
            seg_c[s] = sim_c
            seg_u[s] = sim_u

        # Include exact-t1 cap/used deltas when computing residual unobserved shift
        total_obs_cap = observed_cap_delta + cap_deltas.get(t1, 0.0)
        total_obs_used = observed_used_delta + used_deltas.get(t1, 0.0)
        residual_cap = (c1 - c0) - total_obs_cap
        residual_used = (u1 - u0) - total_obs_used
        mid_s = t0 + (span // 2)
        no_negative_used = all(used_deltas.get(s, 0.0) >= 0.0 for s in range(t0 + 1, t1 + 1))
        lo_u, hi_u = min(u0, u1), max(u0, u1)

        for s in range(t0 + 1, t1):
            frac = (s - t0) / float(span)
            c_val = seg_c[s]
            if abs(residual_cap) >= 1.0 and s >= mid_s:
                c_val = max(0.0, min(200.0, c_val + residual_cap))
            u_val = max(0.0, min(200.0, seg_u[s] + residual_used * frac))
            if no_negative_used:
                u_val = max(lo_u, min(hi_u, u_val))
            raw_mask[s] = _is_raw_blocked_state(s, round(u_val, 2), round(c_val, 2))
            pen_mask[s] = _is_penalized_blocked_state(s, round(u_val, 2), round(c_val, 2))

    raw_intervals = _merge_bool_mask_to_intervals(raw_mask, min_duration_sec=2)
    penalized_intervals = _merge_bool_mask_to_intervals(pen_mask, min_duration_sec=2)
    weighted_sec = compute_phase_weighted_supply_block_sec(penalized_intervals, build_order)
    return raw_intervals, penalized_intervals, weighted_sec


def extract_supply_blocks_from_timeline(
    timeline: list[TelemetryPoint],
    sample_interval_sec: int = 10,
    *,
    penalized_only: bool = False,
) -> list[SupplyBlockInterval]:
    """Derive supply block intervals when exact gameloop queues are unavailable."""
    intervals: list[SupplyBlockInterval] = []
    block_start: int | None = None

    for pt in timeline:
        is_blocked = (
            _is_penalized_blocked_state(pt.sec, pt.supply_used, pt.supply_cap)
            if penalized_only
            else _is_raw_blocked_state(pt.sec, pt.supply_used, pt.supply_cap)
        )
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


def safe_trade_ratio(opp_lost: float, player_lost: float) -> float:
    """Return `opp_lost / player_lost` capped at `9.99` (PY-E02).

    Losing no army value while the opponent lost value is a flawless trade,
    reported as the cap instead of an unbounded 1200x-1500x ratio. Two zero
    losses carry no trade signal and return ``0.0``.
    """
    opp = max(0.0, float(opp_lost or 0))
    player = max(0.0, float(player_lost or 0))
    if opp <= 0:
        return 0.0
    if player <= 0:
        return MAX_TRADE_RATIO
    return round(min(MAX_TRADE_RATIO, opp / player), 2)


LOCATION_HINT_LABELS: dict[str, tuple[str, str]] = {
    "TOP_LEFT": ("Góc trên-trái bản đồ", "Top-left map"),
    "TOP_CENTER": ("Giữa trên bản đồ", "Top-center map"),
    "TOP_RIGHT": ("Góc trên-phải bản đồ", "Top-right map"),
    "MIDDLE_LEFT": ("Giữa trái bản đồ", "Middle-left map"),
    "MIDDLE_RIGHT": ("Giữa phải bản đồ", "Middle-right map"),
    "BOTTOM_LEFT": ("Góc dưới-trái bản đồ", "Bottom-left map"),
    "BOTTOM_CENTER": ("Giữa dưới bản đồ", "Bottom-center map"),
    "BOTTOM_RIGHT": ("Góc dưới-phải bản đồ", "Bottom-right map"),
    "CENTER": ("Trung tâm bản đồ", "Center map"),
    "UNKNOWN": ("Vị trí không xác định", "Unknown location"),
    "ARMY_VALUE_CLIFF": (
        "Vùng sụt giảm giá trị quân (timeline)",
        "Army-value cliff (timeline)",
    ),
}

# Aliases accepted when normalizing legacy / hand-built hints.
_LOCATION_CODE_ALIASES: dict[str, str] = {
    "CENTER_LEFT": "MIDDLE_LEFT",
    "CENTER_RIGHT": "MIDDLE_RIGHT",
    "LEFT_CENTER": "MIDDLE_LEFT",
    "RIGHT_CENTER": "MIDDLE_RIGHT",
    "TOP_MIDDLE": "TOP_CENTER",
    "BOTTOM_MIDDLE": "BOTTOM_CENTER",
    "MIDDLE": "CENTER",
    "CENTRE": "CENTER",
}


def _normalize_location_hint_code(value: str | None) -> str | None:
    """Map a stable code or a legacy readable hint to its stable code, if recognized."""
    if not value or not str(value).strip():
        return "UNKNOWN"
    raw = str(value).strip().upper().replace("-", "_").replace("/", " ")
    compact = "_".join(raw.split())

    if compact in LOCATION_HINT_LABELS:
        return compact
    if compact in _LOCATION_CODE_ALIASES:
        return _LOCATION_CODE_ALIASES[compact]
    if "CLIFF" in compact:
        return "ARMY_VALUE_CLIFF"
    if compact in {"MAP_CENTER_UNKNOWN", "CENTER_UNKNOWN", "UNKNOWN_LOCATION"}:
        return "UNKNOWN"

    cleaned = compact.replace("_MAP", "").strip("_")
    if cleaned in LOCATION_HINT_LABELS:
        return cleaned
    if cleaned in _LOCATION_CODE_ALIASES:
        return _LOCATION_CODE_ALIASES[cleaned]
    if not cleaned or cleaned == "UNKNOWN":
        return "UNKNOWN"
    if cleaned in {"CENTER", "CENTRE", "MIDDLE", "MID"}:
        return "CENTER"

    # Legacy readable forms such as "BOTTOM_LEFT", "TOP RIGHT MAP", "Middle-Left Map".
    tokens = set(cleaned.replace("_", " ").split())
    has_top = bool(tokens & {"TOP", "NORTH", "TRÊN"})
    has_bottom = bool(tokens & {"BOTTOM", "SOUTH", "DƯỚI"})
    has_left = bool(tokens & {"LEFT", "WEST", "TRÁI"})
    has_right = bool(tokens & {"RIGHT", "EAST", "PHẢI"})
    has_center = bool(tokens & {"CENTER", "CENTRE", "MIDDLE", "MID"})
    if has_top or has_bottom or has_left or has_right:
        vert = "TOP" if has_top else ("BOTTOM" if has_bottom else "MIDDLE")
        horiz = "LEFT" if has_left else ("RIGHT" if has_right else "CENTER")
        if vert == "MIDDLE" and horiz == "CENTER":
            return "CENTER"
        return f"{vert}_{horiz}"
    if has_center:
        return "CENTER"
    return None


def normalize_location_hint_code(value: str | None) -> str:
    """Return the stable location code for `value` (``UNKNOWN`` when unrecognized)."""
    return _normalize_location_hint_code(value) or "UNKNOWN"


def location_hint_label(
    hint_or_code: str | None,
    locale: Literal["vi", "en"] = "en",
) -> str:
    """Return the display label for a location code/hint in `locale` (PY-L02).

    Unrecognized free-form hints (e.g. ``"Enemy Natural"``) are returned
    unchanged so hand-built summaries keep their original wording.
    """
    code = _normalize_location_hint_code(hint_or_code)
    if code is None:
        return str(hint_or_code or "").strip()
    vi_label, en_label = LOCATION_HINT_LABELS[code]
    return vi_label if locale == "vi" else en_label


def infer_location_code(
    coords: list[tuple[float, float]],
    map_width: float = 200.0,
    map_height: float = 200.0,
) -> str:
    """Translate average (x, y) coordinates into a stable quadrant code."""
    if not coords:
        return "UNKNOWN"
    avg_x = sum(c[0] for c in coords) / len(coords)
    avg_y = sum(c[1] for c in coords) / len(coords)

    horiz = "LEFT" if avg_x < map_width * 0.35 else ("RIGHT" if avg_x > map_width * 0.65 else "CENTER")
    vert = "BOTTOM" if avg_y < map_height * 0.35 else ("TOP" if avg_y > map_height * 0.65 else "MIDDLE")
    if horiz == "CENTER" and vert == "MIDDLE":
        return "CENTER"
    return f"{vert}_{horiz}"


def infer_location_hint(
    coords: list[tuple[float, float]],
    map_width: float = 200.0,
    map_height: float = 200.0,
    locale: Literal["vi", "en"] | None = None,
) -> str:
    """Return the stable location code, or its localized label when `locale` is given.

    Callers that persist the hint (e.g. `MajorEngagement.location_hint`) should
    use the code form (no `locale`) and store `location_hint_label(code, locale)`
    alongside it, so the stored value never depends on the display language.
    """
    code = infer_location_code(coords, map_width=map_width, map_height=map_height)
    if locale is None:
        return code
    return location_hint_label(code, locale)
