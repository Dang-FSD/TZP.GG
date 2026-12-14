"""Layer 1: Rule-based SC2 Opening / Archetype Detector.

Deterministically classifies both players' openings in parallel from early buildings,
spatial coordinates (Proxy / Offensive Cannon Rush vs Defensive Forge), Zerg extended
05:30 3rd-base window, early worker-cut all-ins (02:30-05:15), and cross-player
`reactive_defense` context (`SC2-M18`, `SC2-M19`, `SC2-B04`, `SC2-B08`).
"""

from __future__ import annotations

import math
from collections import Counter
from itertools import pairwise
from typing import Literal

from app.core.extractor import get_workers_at_sec
from app.core.parser_adapter import INIT_TOWN_HALL_NAMES, WORKER_UNIT_NAMES
from app.schemas.summary import (
    ArchetypeCategory,
    ArchetypeDetectionResult,
    BuildOrderItem,
    MacroArchetype,
)
from app.schemas.telemetry import BuildEvent, PlayerTelemetry, UnitDeathRecord

EARLY_WINDOW_SEC = 270  # 04:30 real-time
PROXY_CUTOFF_SEC = 240  # 04:00 real-time
ZERG_THIRD_WINDOW_SEC = 330  # 05:30 real-time (SC2-B04)
PROXY_MIN_SELF_DIST = 45.0
PROXY_OPP_DIST_RATIO = 1.15

TERRAN_PROXY_STRUCTURES = {"Barracks", "Factory", "Starport", "Bunker"}
PROTOSS_PROXY_STRUCTURES = {
    "PhotonCannon",
    "Gateway",
    "WarpGate",
    "Stargate",
    "RoboticsFacility",
    "DarkShrine",
}
ZERG_PROXY_STRUCTURES = {"Hatchery", "SpineCrawler"}


def _first_sec(events: list[BuildEvent], names: set[str], skip_initial: int = 0) -> int | None:
    matches = [e.sec for e in events if e.name in names]
    if len(matches) > skip_initial:
        return matches[skip_initial]
    return None


def _count_before(events: list[BuildEvent], names: set[str], cutoff_sec: int) -> int:
    return sum(1 for e in events if e.name in names and e.sec <= cutoff_sec)


def _resolve_main_xy(player: PlayerTelemetry | None) -> tuple[float, float] | None:
    """Resolve player's Main base `(x, y)` from tracker metadata or earliest home structure."""
    if player is None:
        return None
    if player.main_base_xy is not None:
        return player.main_base_xy

    with_coords = [e for e in player.build_order if e.x is not None and e.y is not None]
    for ev in with_coords:
        if ev.name in INIT_TOWN_HALL_NAMES and ev.sec <= 15:
            return (float(ev.x), float(ev.y))  # type: ignore[arg-type]
    for ev in with_coords:
        if ev.sec <= 30:
            return (float(ev.x), float(ev.y))  # type: ignore[arg-type]
    return None


def is_proxy_structure_event(
    ev: BuildEvent,
    self_main_xy: tuple[float, float] | None,
    opp_main_xy: tuple[float, float] | None,
) -> bool:
    """Return True if `ev` was placed on the map/opponent side before 04:00 (`SC2-M18`)."""
    if (
        ev.sec > PROXY_CUTOFF_SEC
        or ev.x is None
        or ev.y is None
        or self_main_xy is None
        or opp_main_xy is None
    ):
        return False
    d_self = math.hypot(ev.x - self_main_xy[0], ev.y - self_main_xy[1])
    d_opp = math.hypot(ev.x - opp_main_xy[0], ev.y - opp_main_xy[1])
    return d_self > PROXY_MIN_SELF_DIST and d_opp < d_self * PROXY_OPP_DIST_RATIO


def _find_proxy_events(
    events: list[BuildEvent],
    candidate_names: set[str],
    self_main_xy: tuple[float, float] | None,
    opp_main_xy: tuple[float, float] | None,
) -> list[BuildEvent]:
    return [
        ev
        for ev in events
        if ev.name in candidate_names and is_proxy_structure_event(ev, self_main_xy, opp_main_xy)
    ]


def _workers_at_5m_if_available(player: PlayerTelemetry) -> int | None:
    if not player.timeline:
        return None
    if max(pt.sec for pt in player.timeline) < 270:
        return None
    return get_workers_at_sec(player.timeline, 300)


def _detect_terran(
    player: PlayerTelemetry,
    locale: Literal["vi", "en"] = "vi",
    self_main_xy: tuple[float, float] | None = None,
    opp_main_xy: tuple[float, float] | None = None,
) -> tuple[str, ArchetypeCategory, float, list[str], bool]:
    is_vi = locale == "vi"
    early = [e for e in player.build_order if e.sec <= EARLY_WINDOW_SEC]
    reasons: list[str] = []

    proxy_hits = _find_proxy_events(
        player.build_order,
        TERRAN_PROXY_STRUCTURES,
        self_main_xy,
        opp_main_xy,
    )
    if proxy_hits:
        first_p = proxy_hits[0]
        reasons.append(
            f"Phát hiện công trình Proxy ({first_p.name}) đặt gần phía đối thủ lúc {first_p.sec}s."
            if is_vi
            else f"Detected proxy {first_p.name} placed near opponent side at {first_p.sec}s."
        )
        return f"Proxy {first_p.name} Cheese", "cheese", 0.94, reasons, True

    cc_expansions = [e.sec for e in early if e.name == "CommandCenter" and e.sec > 15]
    natural_sec = cc_expansions[0] if cc_expansions else None

    rax_count = _count_before(early, {"Barracks"}, 240)
    fac_count = _count_before(early, {"Factory"}, 250)
    star_count = _count_before(early, {"Starport"}, 270)
    refinery_count = _count_before(early, {"Refinery"}, 180)
    first_rax_sec = _first_sec(early, {"Barracks"})

    if natural_sec is None and rax_count >= 3:
        reasons.append(
            f"Không mở mỏ 2 trước 04:30 và lên {rax_count} Barracks trước 04:00."
            if is_vi
            else f"No natural Command Center before 04:30 with {rax_count} Barracks by 04:00."
        )
        return "3-Barracks 1-Base All-in", "all_in", 0.90, reasons, False

    if (
        natural_sec is None
        and first_rax_sec is not None
        and first_rax_sec <= 45
        and rax_count >= 2
        and fac_count == 0
    ):
        reasons.append(
            f"Mở bài {rax_count}-Barracks rất sớm lúc {first_rax_sec}s và không mở mỏ 2."
            if is_vi
            else f"Early {rax_count}-Barracks opening at {first_rax_sec}s with no expansion."
        )
        return "2-Rax Early Pressure / Proxy Cheese", "cheese", 0.84, reasons, False

    if natural_sec is None and fac_count >= 1 and star_count >= 1:
        reasons.append(
            "Lối đánh 1-Base 1-1-1 (Factory + Starport), không mở mỏ 2 trước 04:30."
            if is_vi
            else "1-Base 1-1-1 tech rush (Factory + Starport) with no natural before 04:30."
        )
        return "1-Base 1-1-1 All-in", "all_in", 0.88, reasons, False

    if natural_sec is not None and natural_sec <= 145:
        if rax_count >= 2 and fac_count == 0 and star_count == 0:
            reasons.append(
                f"Mở mỏ 2 lúc {natural_sec}s kết hợp {rax_count} Barracks ép Bio timing."
                if is_vi
                else f"Natural CC at {natural_sec}s followed by {rax_count} Barracks bio timing."
            )
            return "2-1-1 / Multi-Rax Bio Expand", "timing_attack", 0.82, reasons, False
        if fac_count >= 2 and rax_count <= 1:
            reasons.append(
                f"Mở mỏ 2 lúc {natural_sec}s đi kèm {fac_count} Factory (hướng Mech)."
                if is_vi
                else f"Natural CC at {natural_sec}s with {fac_count} Factories (Mech tech)."
            )
            return "Mech Fast Expand", "macro", 0.87, reasons, False
        if rax_count >= 1 and fac_count >= 1 and star_count >= 1:
            reasons.append(
                f"Mở mỏ 2 lúc {natural_sec}s nối tiếp cấu trúc 1-1-1 (Barracks + Factory + Starport)."
                if is_vi
                else f"Natural CC at {natural_sec}s into 1-1-1 (Barracks + Factory + Starport)."
            )
            return "1-1-1 Reaper Fast Expand", "macro", 0.92, reasons, False
        if refinery_count == 0 and natural_sec <= 115:
            reasons.append(
                f"Mở Command Center rất sớm lúc {natural_sec}s trước khi xây Refinery."
                if is_vi
                else f"Fast CC at {natural_sec}s before Refinery."
            )
            return "CC First Macro", "macro", 0.88, reasons, False
        reasons.append(
            f"Mở mỏ 2 lúc {natural_sec}s theo nhịp lên công nghệ Macro chuẩn."
            if is_vi
            else f"Natural CC at {natural_sec}s with standard macro tech progression."
        )
        return "Standard Terran Fast Expand", "macro", 0.80, reasons, False

    if natural_sec is not None and natural_sec > 145:
        reasons.append(
            f"Mở mỏ 2 muộn lúc {natural_sec}s sau khi dồn công trình sản xuất quân sớm."
            if is_vi
            else f"Delayed natural CC at {natural_sec}s after heavy early production."
        )
        return "Late-Expand Terran Timing", "timing_attack", 0.72, reasons, False

    reasons.append(
        "Cấu trúc nhà đầu trận Terran không trùng khớp hoàn toàn mẫu build phổ thông."
        if is_vi
        else "Early Terran structures did not match a canonical ladder template."
    )
    return "Unclassified / Hybrid Terran", "unclassified", 0.45, reasons, False


def _detect_zerg(
    player: PlayerTelemetry,
    locale: Literal["vi", "en"] = "vi",
    self_main_xy: tuple[float, float] | None = None,
    opp_main_xy: tuple[float, float] | None = None,
) -> tuple[str, ArchetypeCategory, float, list[str], bool]:
    is_vi = locale == "vi"
    early = [e for e in player.build_order if e.sec <= EARLY_WINDOW_SEC]
    reasons: list[str] = []

    proxy_hits = _find_proxy_events(
        player.build_order,
        ZERG_PROXY_STRUCTURES,
        self_main_xy,
        opp_main_xy,
    )
    if proxy_hits:
        first_p = proxy_hits[0]
        reasons.append(
            f"Phát hiện công trình Proxy Zerg ({first_p.name}) đặt sang sân đối phương lúc {first_p.sec}s."
            if is_vi
            else f"Detected proxy Zerg {first_p.name} placed near opponent side at {first_p.sec}s."
        )
        return "Proxy Hatchery / Spine Cheese", "cheese", 0.93, reasons, True

    # SC2-B04: extend Zerg 3rd-base detection window up to 330s (05:30)
    hatches = [
        e.sec
        for e in player.build_order
        if e.name == "Hatchery"
        and 15 < e.sec <= ZERG_THIRD_WINDOW_SEC
        and not is_proxy_structure_event(e, self_main_xy, opp_main_xy)
    ]
    natural_sec = hatches[0] if hatches else None
    third_sec = hatches[1] if len(hatches) >= 2 else None
    if third_sec is None:
        exp_third = player.expansion_timings.get("third")
        if exp_third is not None and exp_third <= ZERG_THIRD_WINDOW_SEC:
            third_sec = exp_third

    pool_sec = _first_sec(early, {"SpawningPool"})
    roach_warren_sec = _first_sec(early, {"RoachWarren"})
    bane_nest_sec = _first_sec(early, {"BanelingNest"})
    spire_sec = _first_sec(early, {"Spire"})

    if pool_sec is not None and pool_sec <= 35 and (natural_sec is None or natural_sec > 90):
        reasons.append(
            f"Xây Spawning Pool cực sớm lúc {pool_sec}s trước Hatchery mỏ 2."
            if is_vi
            else f"Spawning Pool started at {pool_sec}s before natural Hatchery."
        )
        return "12-Pool Early Cheese / Pressure", "cheese", 0.92, reasons, False

    if natural_sec is None and (roach_warren_sec is not None or bane_nest_sec is not None):
        reasons.append(
            "Ép công nghệ 1-Base (Roach Warren hoặc Baneling Nest) không mở mỏ 2."
            if is_vi
            else "1-Base tech aggression (Roach Warren or Baneling Nest) with no natural."
        )
        return "1-Base Zerg All-in", "all_in", 0.90, reasons, False

    if natural_sec is not None and natural_sec <= 80 and third_sec is not None and third_sec <= 240:
        reasons.append(
            f"Mở Hatch First lúc {natural_sec}s và lên mỏ 3 nhanh lúc {third_sec}s."
            if is_vi
            else f"Hatch First at {natural_sec}s and fast 3rd Hatchery at {third_sec}s."
        )
        return "Hatch First 3-Base Macro", "macro", 0.93, reasons, False

    if natural_sec is not None and third_sec is not None and third_sec <= ZERG_THIRD_WINDOW_SEC:
        if roach_warren_sec is not None:
            reasons.append(
                f"Xây Roach Warren thủ an toàn ({roach_warren_sec}s) rồi lên mỏ 3 lúc {third_sec}s (<= 05:30)."
                if is_vi
                else f"Safety Roach Warren ({roach_warren_sec}s) into 3rd Hatchery at {third_sec}s (<= 05:30)."
            )
            return "Safety Roach 3-Base Macro", "macro", 0.89, reasons, False
        reasons.append(
            f"Mở mỏ 2 lúc {natural_sec}s và lên mỏ 3 lúc {third_sec}s theo nhịp Macro 3 mỏ."
            if is_vi
            else f"Natural at {natural_sec}s into 3rd Hatchery at {third_sec}s (3-base macro)."
        )
        return "Hatch First 3-Base Macro", "macro", 0.90, reasons, False

    if natural_sec is not None and roach_warren_sec is not None and third_sec is None:
        w5 = _workers_at_5m_if_available(player)
        if w5 is None or w5 <= 41:
            reasons.append(
                f"Mở 2 mỏ (mỏ 2 lúc {natural_sec}s), lên Roach Warren lúc {roach_warren_sec}s, "
                f"chưa mở mỏ 3 tới 05:30 và cắt Drone sớm ({w5 if w5 is not None else '<=41'} dân @ 05:00)."
                if is_vi
                else f"2-Base opening (natural {natural_sec}s) with Roach Warren ({roach_warren_sec}s), "
                f"no 3rd by 05:30, and worker cut ({w5 if w5 is not None else '<=41'} workers @ 05:00)."
            )
            return "2-Base Roach/Ravager Timing All-in", "all_in", 0.86, reasons, False
        reasons.append(
            f"Lên Roach Warren an toàn ({roach_warren_sec}s) trên 2 mỏ nhưng vẫn bơm {w5} Drone @ 05:00 (> 41)."
            if is_vi
            else f"Safety Roach Warren ({roach_warren_sec}s) while droning up to {w5} workers @ 05:00 (> 41)."
        )
        return "2-Base Safety Roach Macro", "macro", 0.84, reasons, False

    if natural_sec is not None and spire_sec is not None and third_sec is None:
        reasons.append(
            f"Lên Spire từ 2 mỏ lúc {spire_sec}s trước khi mở mỏ 3."
            if is_vi
            else f"2-Base Spire tech ({spire_sec}s) before 3rd Hatchery."
        )
        return "2-Base Mutalisk Timing", "timing_attack", 0.85, reasons, False

    if natural_sec is not None and (pool_sec is None or natural_sec < pool_sec):
        reasons.append(
            f"Mở Hatchery mỏ 2 ({natural_sec}s) trước Spawning Pool."
            if is_vi
            else f"Natural Hatchery ({natural_sec}s) started before Spawning Pool."
        )
        return "Hatch First Macro", "macro", 0.86, reasons, False

    if natural_sec is not None and pool_sec is not None and pool_sec < natural_sec:
        reasons.append(
            f"Xây Pool First ({pool_sec}s) rồi mở mỏ 2 an toàn ({natural_sec}s)."
            if is_vi
            else f"Pool First ({pool_sec}s) followed by safe natural ({natural_sec}s)."
        )
        return "Pool First Safe Expand", "macro", 0.81, reasons, False

    reasons.append(
        "Cấu trúc nhà đầu trận Zerg không khớp mẫu build chuẩn."
        if is_vi
        else "Early Zerg structures did not match a standard ladder template."
    )
    return "Unclassified / Hybrid Zerg", "unclassified", 0.45, reasons, False


def _detect_protoss(
    player: PlayerTelemetry,
    locale: Literal["vi", "en"] = "vi",
    self_main_xy: tuple[float, float] | None = None,
    opp_main_xy: tuple[float, float] | None = None,
) -> tuple[str, ArchetypeCategory, float, list[str], bool]:
    is_vi = locale == "vi"
    early = [e for e in player.build_order if e.sec <= EARLY_WINDOW_SEC]
    reasons: list[str] = []

    nexuses = [e.sec for e in early if e.name == "Nexus" and e.sec > 15]
    natural_sec = nexuses[0] if nexuses else None
    gate_count = _count_before(early, {"Gateway", "WarpGate"}, 240)
    forge_sec = _first_sec(early, {"Forge"})
    cannon_events = [e for e in player.build_order if e.name == "PhotonCannon" and e.sec <= PROXY_CUTOFF_SEC]
    cannon_sec = cannon_events[0].sec if cannon_events else None
    stargate_sec = _first_sec(early, {"Stargate"})
    robo_sec = _first_sec(early, {"RoboticsFacility"})
    twilight_sec = _first_sec(early, {"TwilightCouncil"})
    dark_shrine_sec = _first_sec(early, {"DarkShrine"})

    # SC2-M18 & SC2-B04: check spatial coordinates before labeling Cannon Rush vs Defensive Forge
    proxy_cannons = _find_proxy_events(
        player.build_order,
        {"PhotonCannon"},
        self_main_xy,
        opp_main_xy,
    )
    proxy_pylons = _find_proxy_events(
        player.build_order,
        {"Pylon"},
        self_main_xy,
        opp_main_xy,
    )
    has_spatial_cannon_info = (
        self_main_xy is not None
        and opp_main_xy is not None
        and any(c.x is not None and c.y is not None for c in cannon_events)
    )

    if proxy_cannons or (forge_sec is not None and forge_sec <= 80 and cannon_sec is not None and proxy_pylons):
        hit = proxy_cannons[0] if proxy_cannons else proxy_pylons[0]
        reasons.append(
            f"Phát hiện Cannon Rush tấn công đặt sang sân đối phương lúc {hit.sec}s."
            if is_vi
            else f"Detected offensive Cannon Rush placed near opponent base at {hit.sec}s."
        )
        return "Cannon Rush Cheese", "cheese", 0.96, reasons, True

    if (
        not has_spatial_cannon_info
        and forge_sec is not None
        and forge_sec <= 65
        and cannon_sec is not None
        and cannon_sec <= 110
        and natural_sec is None
    ):
        reasons.append(
            f"Mở bài Forge ({forge_sec}s) + Photon Cannon ({cannon_sec}s) rất sớm."
            if is_vi
            else f"Early Forge ({forge_sec}s) + Photon Cannon ({cannon_sec}s) opening."
        )
        return "Cannon Rush Cheese", "cheese", 0.93, reasons, False

    other_proxies = _find_proxy_events(
        player.build_order,
        PROTOSS_PROXY_STRUCTURES - {"PhotonCannon"},
        self_main_xy,
        opp_main_xy,
    )
    if other_proxies:
        first_p = other_proxies[0]
        reasons.append(
            f"Phát hiện công trình Proxy Protoss ({first_p.name}) gần phía đối phương lúc {first_p.sec}s."
            if is_vi
            else f"Detected proxy Protoss {first_p.name} placed near opponent side at {first_p.sec}s."
        )
        return f"Proxy {first_p.name} Cheese", "cheese", 0.94, reasons, True

    if natural_sec is None and gate_count >= 4:
        reasons.append(
            f"Lên {gate_count} Gateway trước 04:00 mà không mở Nexus mỏ 2."
            if is_vi
            else f"{gate_count} Gateways before 04:00 with no natural Nexus."
        )
        return "4-Gate 1-Base All-in", "all_in", 0.91, reasons, False

    if natural_sec is None and dark_shrine_sec is not None:
        reasons.append(
            f"Rush Dark Shrine từ 1 mỏ lúc {dark_shrine_sec}s."
            if is_vi
            else f"1-Base Dark Shrine ({dark_shrine_sec}s) rush."
        )
        return "1-Base Dark Templar Rush", "cheese", 0.88, reasons, False

    if natural_sec is not None and natural_sec <= 145:
        if gate_count >= 4 and twilight_sec is not None:
            reasons.append(
                f"Mở Nexus sớm ({natural_sec}s) nối tiếp Twilight Council + {gate_count} Gate."
                if is_vi
                else f"Fast Nexus ({natural_sec}s) into Twilight Council + {gate_count} Gates."
            )
            return "2-Base Blink / Glaive Timing", "timing_attack", 0.86, reasons, False
        if stargate_sec is not None:
            reasons.append(
                f"Gate-Nexus ({natural_sec}s) chuyển hướng Stargate ({stargate_sec}s)."
                if is_vi
                else f"Gate-Nexus ({natural_sec}s) into Stargate ({stargate_sec}s)."
            )
            return "Gate-Nexus Stargate Macro", "macro", 0.90, reasons, False
        if robo_sec is not None:
            reasons.append(
                f"Gate-Nexus ({natural_sec}s) chuyển hướng Robotics Facility ({robo_sec}s)."
                if is_vi
                else f"Gate-Nexus ({natural_sec}s) into Robotics Facility ({robo_sec}s)."
            )
            return "Gate-Nexus Robotics Macro", "macro", 0.89, reasons, False
        if twilight_sec is not None:
            reasons.append(
                f"Gate-Nexus ({natural_sec}s) chuyển hướng Twilight Council ({twilight_sec}s)."
                if is_vi
                else f"Gate-Nexus ({natural_sec}s) into Twilight Council ({twilight_sec}s)."
            )
            return "Gate-Nexus Twilight Macro", "macro", 0.87, reasons, False
        reasons.append(
            f"Mở Nexus mỏ 2 lúc {natural_sec}s theo nhịp Macro chuẩn."
            if is_vi
            else f"Natural Nexus at {natural_sec}s with standard macro opening."
        )
        return "Gate-Nexus Standard Macro", "macro", 0.82, reasons, False

    if has_spatial_cannon_info and forge_sec is not None and cannon_sec is not None:
        reasons.append(
            f"Xây Forge ({forge_sec}s) + Photon Cannon ({cannon_sec}s) phòng thủ tại sân nhà."
            if is_vi
            else f"Defensive in-base Forge ({forge_sec}s) + Photon Cannon ({cannon_sec}s) setup."
        )
        return "Defensive Forge Macro", "macro", 0.80, reasons, False

    if natural_sec is None and gate_count >= 2:
        reasons.append(
            f"Đánh ép {gate_count}-Gate trên 1 mỏ, không mở mỏ 2 trước 04:30."
            if is_vi
            else f"1-Base {gate_count}-Gate aggression with no natural before 04:30."
        )
        return "1-Base Protoss All-in", "all_in", 0.78, reasons, False

    reasons.append(
        "Cấu trúc nhà đầu trận Protoss không khớp mẫu build phổ thông."
        if is_vi
        else "Early Protoss structures did not match a standard template."
    )
    return "Unclassified / Hybrid Protoss", "unclassified", 0.45, reasons, False


def _detect_offensive_worker_cut_allin(
    player: PlayerTelemetry,
    self_main_xy: tuple[float, float] | None,
    opp_main_xy: tuple[float, float] | None,
) -> tuple[bool, int, int]:
    """SC2-M19: Detect 1.5/2-base openings that permanently cut workers in 02:30-05:15 to flood army."""
    window = [pt for pt in player.timeline if 150 <= pt.sec <= 315]
    if len(window) < 4 or window[-1].sec < 240:
        return False, 0, 0

    expansions = [
        e
        for e in player.build_order
        if e.name in INIT_TOWN_HALL_NAMES
        and 15 < e.sec <= ZERG_THIRD_WINDOW_SEC
        and not is_proxy_structure_event(e, self_main_xy, opp_main_xy)
    ]
    if len(expansions) >= 2 or "third" in player.expansion_timings:
        return False, 0, 0

    w_cut = get_workers_at_sec(player.timeline, 300)
    later = [pt for pt in player.timeline if 315 < pt.sec <= 390]
    max_w = max((pt.workers for pt in window + later), default=w_cut)
    worker_cap = 34 if player.race == "Zerg" else 33
    if w_cut > worker_cap or max_w > 36:
        return False, w_cut, 0

    peak_army = max((pt.army_value_total for pt in window), default=0)
    avg_unspent = sum(pt.unspent_minerals for pt in window) / len(window)
    army_to_worker_ratio = peak_army / max(1.0, float(w_cut * 50))
    if peak_army >= 850 and avg_unspent < 480.0 and army_to_worker_ratio >= 0.85:
        return True, w_cut, peak_army
    return False, w_cut, peak_army


def _has_early_worker_cut_in_window(player: PlayerTelemetry) -> bool:
    """Return True if the player cut or paused worker production during 02:30-05:15 (150s-315s)."""
    window = [pt for pt in player.timeline if 150 <= pt.sec <= 315]
    if window:
        w5 = get_workers_at_sec(player.timeline, 300)
        if w5 <= 38:
            return True
        run_sec = 0
        for prev_pt, next_pt in pairwise(window):
            if next_pt.workers <= prev_pt.workers and next_pt.workers < 42:
                run_sec += next_pt.sec - prev_pt.sec
                if run_sec >= 20:
                    return True
            else:
                run_sec = 0

    ts_window = [t for t in player.worker_production_timestamps if 140 <= t <= 315]
    for prev_t, next_t in pairwise(ts_window):
        if next_t - prev_t >= 22:
            return True
    return False


def _detect_single_with_spatial(
    player: PlayerTelemetry,
    locale: Literal["vi", "en"] = "vi",
    self_main_xy: tuple[float, float] | None = None,
    opp_main_xy: tuple[float, float] | None = None,
) -> tuple[str, ArchetypeCategory, float, list[str], bool]:
    is_vi = locale == "vi"
    if player.race == "Terran":
        name, cat, conf, reasons, is_proxy = _detect_terran(
            player, locale=locale, self_main_xy=self_main_xy, opp_main_xy=opp_main_xy
        )
    elif player.race == "Zerg":
        name, cat, conf, reasons, is_proxy = _detect_zerg(
            player, locale=locale, self_main_xy=self_main_xy, opp_main_xy=opp_main_xy
        )
    elif player.race == "Protoss":
        name, cat, conf, reasons, is_proxy = _detect_protoss(
            player, locale=locale, self_main_xy=self_main_xy, opp_main_xy=opp_main_xy
        )
    else:
        return (
            "Unclassified Opening",
            "unclassified",
            0.3,
            [
                "Chưa xác định rõ chủng tộc hoặc khai cuộc chuẩn."
                if is_vi
                else "Unknown or Random race without resolved opening."
            ],
            False,
        )

    if cat in ("macro", "timing_attack") and not is_proxy:
        is_cut_allin, w_cut, peak_army = _detect_offensive_worker_cut_allin(
            player, self_main_xy, opp_main_xy
        )
        if is_cut_allin:
            reasons.append(
                f"Cắt dân sớm ở mức {w_cut} dân (02:30–05:15) để dồn {peak_army} giá trị quân ép All-in."
                if is_vi
                else f"Early worker cut at {w_cut} workers (02:30–05:15) to flood {peak_army} army value."
            )
            return f"Worker-Cut All-in ({name})", "all_in", 0.87, reasons, False

    return name, cat, conf, reasons, is_proxy


def detect_single_archetype(
    player: PlayerTelemetry,
    locale: Literal["vi", "en"] = "vi",
    *,
    opponent: PlayerTelemetry | None = None,
) -> tuple[str, ArchetypeCategory, float, list[str]]:
    """Classify a single player's opening (with optional opponent spatial anchor)."""
    self_xy = _resolve_main_xy(player)
    opp_xy = _resolve_main_xy(opponent)
    name, cat, conf, reasons, _ = _detect_single_with_spatial(
        player,
        locale=locale,
        self_main_xy=self_xy,
        opp_main_xy=opp_xy,
    )
    return name, cat, conf, reasons


def _count_early_workers_killed_4m30(
    player: PlayerTelemetry,
    unit_deaths: list[UnitDeathRecord] | None,
) -> int:
    from_deaths = sum(
        1
        for d in (unit_deaths or [])
        if d.owner_slot == player.slot_id and d.unit_name in WORKER_UNIT_NAMES and d.sec <= 270
    )
    return max(player.workers_killed_by_opp_before_4m30, from_deaths)


def detect_match_archetype(
    player: PlayerTelemetry,
    opponent: PlayerTelemetry,
    locale: Literal["vi", "en"] = "vi",
    *,
    unit_deaths: list[UnitDeathRecord] | None = None,
) -> ArchetypeDetectionResult:
    """Detect both player and opponent openings in parallel with `reactive_defense` cross-check."""
    is_vi = locale == "vi"
    p_main_xy = _resolve_main_xy(player)
    o_main_xy = _resolve_main_xy(opponent)

    p_name, p_cat, p_conf, p_reasons, p_is_proxy = _detect_single_with_spatial(
        player,
        locale=locale,
        self_main_xy=p_main_xy,
        opp_main_xy=o_main_xy,
    )
    o_name, o_cat, _, _, _ = _detect_single_with_spatial(
        opponent,
        locale=locale,
        self_main_xy=o_main_xy,
        opp_main_xy=p_main_xy,
    )

    # SC2-B08: Never mislabel a player cutting workers to defend opponent Cheese/All-in or heavy harass as "all_in"
    early_workers_lost = _count_early_workers_killed_4m30(player, unit_deaths)
    under_early_pressure = o_cat in ("cheese", "all_in") or early_workers_lost >= 4
    player_cut_workers = p_cat == "all_in" or _has_early_worker_cut_in_window(player)

    if under_early_pressure and player_cut_workers and not p_is_proxy and p_cat != "cheese":
        p_cat = "reactive_defense"
        p_name = f"Reactive Defense ({p_name})"
        p_conf = max(p_conf, 0.86)
        if is_vi:
            pressure_note = (
                f"đối thủ đánh {o_name} ({o_cat})"
                if o_cat in ("cheese", "all_in")
                else f"mất {early_workers_lost} dân trước 04:30 do quấy rối"
            )
            p_reasons.append(
                f"Người chơi cắt dân phòng thủ phản ứng trước {pressure_note} — "
                "nới ngưỡng dân 0.78x; ưu tiên nhận xét cách thủ nhà và nhịp phục hồi kinh tế sau khi đẩy lui, "
                "không phê bình việc cắt dân lúc bị công."
            )
        else:
            pressure_note = (
                f"opponent's {o_name} ({o_cat})"
                if o_cat in ("cheese", "all_in")
                else f"{early_workers_lost} workers lost before 04:30 to harass"
            )
            p_reasons.append(
                f"Player cut workers in reactive defense against {pressure_note} — "
                "0.78x relaxed worker target applied; prioritize defensive hold and post-hold recovery "
                "rather than criticizing emergency worker cuts."
            )

    early_items = [
        BuildOrderItem(sec=e.sec, supply=e.supply, item=e.name)
        for e in player.build_order
        if e.sec <= EARLY_WINDOW_SEC and e.sec > 5
    ][:12]

    struct_counts = Counter(
        e.name for e in player.build_order if e.sec <= EARLY_WINDOW_SEC and e.sec > 5
    )
    if struct_counts:
        top_structs = ", ".join(f"{k}x{v}" for k, v in struct_counts.most_common(4))
        p_reasons.append(
            f"Công trình chính trước 04:30: {top_structs}."
            if is_vi
            else f"Key structures before 04:30: {top_structs}."
        )

    return ArchetypeDetectionResult(
        player_archetype=p_name,
        archetype_category=p_cat,
        confidence=round(p_conf, 2),
        opponent_archetype=o_name,
        opponent_archetype_category=o_cat,
        is_proxy_detected=p_is_proxy,
        detection_reasons=p_reasons,
        early_build_order=early_items,
    )


def detect_macro_archetype(
    player: PlayerTelemetry,
    duration_sec: int,
    archetype_category: ArchetypeCategory = "macro",
) -> MacroArchetype:
    """Classify economic game plan into `1_base_allin`, `2_base_timing`, or `standard_macro`.

    Separates intentional 2-base timing pushes (disciplined spending `SQ >= 88`, low
    unspent float, 2 active bases through ~06:55, controlled worker plateau) from
    sloppy macro where the player simply forgot worker production while floating resources.
    """
    self_xy = _resolve_main_xy(player)
    non_proxy_expansions = sorted(
        (
            e
            for e in player.build_order
            if e.name in INIT_TOWN_HALL_NAMES
            and e.sec > 15
            and not (
                self_xy is not None
                and e.x is not None
                and e.y is not None
                and math.hypot(e.x - self_xy[0], e.y - self_xy[1]) > 75.0
            )
        ),
        key=lambda e: e.sec,
    )

    nat_done = player.expansion_timings.get("natural")
    nat_started_by_4m30 = (
        (nat_done is not None and nat_done <= 340)
        or any(e.sec <= 270 for e in non_proxy_expansions)
        or any(pt.active_bases >= 2 for pt in player.timeline if pt.sec <= 310)
    )
    max_bases_by_6m30 = max(
        (pt.active_bases for pt in player.timeline if pt.sec <= 390),
        default=2 if nat_started_by_4m30 else 1,
    )

    if not nat_started_by_4m30 and (
        duration_sec < 420 or archetype_category in ("all_in", "cheese")
    ):
        return "1_base_allin"
    if archetype_category in ("all_in", "cheese") and (
        duration_sec < 390 or max_bases_by_6m30 <= 1
    ):
        return "1_base_allin"

    # Determine whether a 3rd base was already online before the 07:00 macrotransition benchmark
    third_done = player.expansion_timings.get("third")
    if third_done is None and len(non_proxy_expansions) >= 2:
        second_exp = non_proxy_expansions[1]
        third_done = (
            second_exp.completed_sec
            if second_exp.completed_sec is not None
            else second_exp.sec + 71
        )
    third_online_before_7m = (third_done is not None and third_done <= 415) or any(
        pt.active_bases >= 3 for pt in player.timeline if 180 <= pt.sec <= 395
    )

    early_pts = [
        pt
        for pt in player.timeline
        if 60 <= pt.sec <= min(420, max(60, duration_sec)) and pt.supply_used < 190
    ]
    avg_early_float = (
        sum(pt.unspent_minerals for pt in early_pts) / len(early_pts) if early_pts else 0.0
    )

    w7_cap = 54 if player.race == "Zerg" else 49
    if duration_sec >= 420 and player.timeline:
        w_ref = get_workers_at_sec(player.timeline, 420)
        in_2base_worker_band = 26 <= w_ref <= w7_cap
    elif duration_sec >= 300 and player.timeline:
        w_ref = player.timeline[-1].workers
        in_2base_worker_band = 24 <= w_ref <= w7_cap
    else:
        in_2base_worker_band = False

    peak_army_7m30 = max(
        (pt.army_value_total for pt in player.timeline if pt.sec <= 450),
        default=0,
    )
    has_recorded_army = any(pt.army_value_total > 0 for pt in player.timeline)
    army_push_ok = (peak_army_7m30 >= 1150) if has_recorded_army else True

    in_timing_duration = duration_sec <= 690 or (
        archetype_category in ("timing_attack", "all_in") and duration_sec <= 750
    )
    crisp_spending = player.spending_quotient >= 88 and avg_early_float <= 380.0

    if (
        nat_started_by_4m30
        and not third_online_before_7m
        and in_2base_worker_band
        and crisp_spending
        and army_push_ok
        and in_timing_duration
    ):
        return "2_base_timing"

    return "standard_macro"
