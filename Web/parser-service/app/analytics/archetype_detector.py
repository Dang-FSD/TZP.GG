"""Layer 1: Rule-based SC2 Opening / Archetype Detector (00:00 - 04:30).

Deterministically classifies player openings from early buildings, expansion
timing, gas intake, and production structure counts so downstream benchmarks
and AI coaching judge each game against its actual strategic gameplan.
"""

from __future__ import annotations

from collections import Counter

from app.schemas.summary import ArchetypeCategory, ArchetypeDetectionResult, BuildOrderItem
from app.schemas.telemetry import BuildEvent, PlayerTelemetry

EARLY_WINDOW_SEC = 270  # 04:30 real-time


def _first_sec(events: list[BuildEvent], names: set[str], skip_initial: int = 0) -> int | None:
    matches = [e.sec for e in events if e.name in names]
    if len(matches) > skip_initial:
        return matches[skip_initial]
    return None


def _count_before(events: list[BuildEvent], names: set[str], cutoff_sec: int) -> int:
    return sum(1 for e in events if e.name in names and e.sec <= cutoff_sec)


def _detect_terran(early: list[BuildEvent]) -> tuple[str, ArchetypeCategory, float, list[str]]:
    reasons: list[str] = []
    natural_sec = _first_sec(early, {"CommandCenter"}, skip_initial=0)
    # Note: starting CC at sec=0 may or may not appear in build_order; ignore sec <= 15
    cc_expansions = [e.sec for e in early if e.name == "CommandCenter" and e.sec > 15]
    natural_sec = cc_expansions[0] if cc_expansions else None

    rax_count = _count_before(early, {"Barracks"}, 240)
    fac_count = _count_before(early, {"Factory"}, 250)
    star_count = _count_before(early, {"Starport"}, 270)
    refinery_count = _count_before(early, {"Refinery"}, 180)
    first_rax_sec = _first_sec(early, {"Barracks"})

    if natural_sec is None and rax_count >= 3:
        reasons.append(f"No natural Command Center before 04:30 with {rax_count} Barracks by 04:00.")
        return "3-Barracks 1-Base All-in", "all_in", 0.90, reasons

    if natural_sec is None and first_rax_sec is not None and first_rax_sec <= 45 and rax_count >= 2 and fac_count == 0:
        reasons.append(f"Early {rax_count}-Barracks opening at {first_rax_sec}s with no expansion.")
        return "2-Rax Early Pressure / Proxy Cheese", "cheese", 0.84, reasons

    if natural_sec is None and fac_count >= 1 and star_count >= 1:
        reasons.append("1-Base 1-1-1 tech rush (Factory + Starport) with no natural before 04:30.")
        return "1-Base 1-1-1 All-in", "all_in", 0.88, reasons

    if natural_sec is not None and natural_sec <= 145:
        if rax_count >= 2 and fac_count == 0 and star_count == 0:
            reasons.append(f"Natural CC at {natural_sec}s followed by {rax_count} Barracks bio timing.")
            return "2-1-1 / Multi-Rax Bio Expand", "timing_attack", 0.82, reasons
        if fac_count >= 2 and rax_count <= 1:
            reasons.append(f"Natural CC at {natural_sec}s with {fac_count} Factories (Mech tech).")
            return "Mech Fast Expand", "macro", 0.87, reasons
        if rax_count >= 1 and fac_count >= 1 and star_count >= 1:
            reasons.append(f"Natural CC at {natural_sec}s into 1-1-1 (Barracks + Factory + Starport).")
            return "1-1-1 Reaper Fast Expand", "macro", 0.92, reasons
        if refinery_count == 0 and natural_sec <= 115:
            reasons.append(f"Fast CC at {natural_sec}s before Refinery.")
            return "CC First Macro", "macro", 0.88, reasons
        reasons.append(f"Natural CC at {natural_sec}s with standard macro tech progression.")
        return "Standard Terran Fast Expand", "macro", 0.80, reasons

    if natural_sec is not None and natural_sec > 145:
        reasons.append(f"Delayed natural CC at {natural_sec}s after heavy early production.")
        return "Late-Expand Terran Timing", "timing_attack", 0.72, reasons

    reasons.append("Early Terran structures did not match a canonical ladder template.")
    return "Unclassified / Hybrid Terran", "unclassified", 0.45, reasons


def _detect_zerg(early: list[BuildEvent]) -> tuple[str, ArchetypeCategory, float, list[str]]:
    reasons: list[str] = []
    hatches = [e.sec for e in early if e.name == "Hatchery" and e.sec > 15]
    natural_sec = hatches[0] if hatches else None
    third_sec = hatches[1] if len(hatches) >= 2 else None
    pool_sec = _first_sec(early, {"SpawningPool"})
    roach_warren_sec = _first_sec(early, {"RoachWarren"})
    bane_nest_sec = _first_sec(early, {"BanelingNest"})
    spire_sec = _first_sec(early, {"Spire"})

    if pool_sec is not None and pool_sec <= 35 and (natural_sec is None or natural_sec > 90):
        reasons.append(f"Spawning Pool started at {pool_sec}s before natural Hatchery.")
        return "12-Pool Early Cheese / Pressure", "cheese", 0.92, reasons

    if natural_sec is None and (roach_warren_sec is not None or bane_nest_sec is not None):
        reasons.append("1-Base tech aggression (Roach Warren or Baneling Nest) with no natural.")
        return "1-Base Zerg All-in", "all_in", 0.90, reasons

    if natural_sec is not None and natural_sec <= 80 and third_sec is not None and third_sec <= 240:
        reasons.append(f"Hatch First at {natural_sec}s and fast 3rd Hatchery at {third_sec}s.")
        return "Hatch First 3-Base Macro", "macro", 0.93, reasons

    if natural_sec is not None and roach_warren_sec is not None and third_sec is None:
        reasons.append(f"2-Base opening (natural {natural_sec}s) with Roach Warren at {roach_warren_sec}s and no 3rd.")
        return "2-Base Roach/Ravager Timing All-in", "all_in", 0.86, reasons

    if natural_sec is not None and spire_sec is not None and third_sec is None:
        reasons.append(f"2-Base Spire tech ({spire_sec}s) before 3rd Hatchery.")
        return "2-Base Mutalisk Timing", "timing_attack", 0.85, reasons

    if natural_sec is not None and (pool_sec is None or natural_sec < pool_sec):
        reasons.append(f"Natural Hatchery ({natural_sec}s) started before Spawning Pool.")
        return "Hatch First Macro", "macro", 0.86, reasons

    if natural_sec is not None and pool_sec is not None and pool_sec < natural_sec:
        reasons.append(f"Pool First ({pool_sec}s) followed by safe natural ({natural_sec}s).")
        return "Pool First Safe Expand", "macro", 0.81, reasons

    reasons.append("Early Zerg structures did not match a standard ladder template.")
    return "Unclassified / Hybrid Zerg", "unclassified", 0.45, reasons


def _detect_protoss(early: list[BuildEvent]) -> tuple[str, ArchetypeCategory, float, list[str]]:
    reasons: list[str] = []
    nexuses = [e.sec for e in early if e.name == "Nexus" and e.sec > 15]
    natural_sec = nexuses[0] if nexuses else None
    gate_count = _count_before(early, {"Gateway", "WarpGate"}, 240)
    forge_sec = _first_sec(early, {"Forge"})
    cannon_sec = _first_sec(early, {"PhotonCannon"})
    stargate_sec = _first_sec(early, {"Stargate"})
    robo_sec = _first_sec(early, {"RoboticsFacility"})
    twilight_sec = _first_sec(early, {"TwilightCouncil"})
    dark_shrine_sec = _first_sec(early, {"DarkShrine"})

    if forge_sec is not None and forge_sec <= 65 and cannon_sec is not None and cannon_sec <= 110:
        reasons.append(f"Early Forge ({forge_sec}s) + Photon Cannon ({cannon_sec}s) opening.")
        return "Cannon Rush Cheese", "cheese", 0.93, reasons

    if natural_sec is None and gate_count >= 4:
        reasons.append(f"{gate_count} Gateways before 04:00 with no natural Nexus.")
        return "4-Gate 1-Base All-in", "all_in", 0.91, reasons

    if natural_sec is None and dark_shrine_sec is not None:
        reasons.append(f"1-Base Dark Shrine ({dark_shrine_sec}s) rush.")
        return "1-Base Dark Templar Rush", "cheese", 0.88, reasons

    if natural_sec is not None and natural_sec <= 145:
        if gate_count >= 4 and twilight_sec is not None:
            reasons.append(f"Fast Nexus ({natural_sec}s) into Twilight Council + {gate_count} Gates.")
            return "2-Base Blink / Glaive Timing", "timing_attack", 0.86, reasons
        if stargate_sec is not None:
            reasons.append(f"Gate-Nexus ({natural_sec}s) into Stargate ({stargate_sec}s).")
            return "Gate-Nexus Stargate Macro", "macro", 0.90, reasons
        if robo_sec is not None:
            reasons.append(f"Gate-Nexus ({natural_sec}s) into Robotics Facility ({robo_sec}s).")
            return "Gate-Nexus Robotics Macro", "macro", 0.89, reasons
        if twilight_sec is not None:
            reasons.append(f"Gate-Nexus ({natural_sec}s) into Twilight Council ({twilight_sec}s).")
            return "Gate-Nexus Twilight Macro", "macro", 0.87, reasons
        reasons.append(f"Natural Nexus at {natural_sec}s with standard macro opening.")
        return "Gate-Nexus Standard Macro", "macro", 0.82, reasons

    if natural_sec is None and gate_count >= 2:
        reasons.append(f"1-Base {gate_count}-Gate aggression with no natural before 04:30.")
        return "1-Base Protoss All-in", "all_in", 0.78, reasons

    reasons.append("Early Protoss structures did not match a standard template.")
    return "Unclassified / Hybrid Protoss", "unclassified", 0.45, reasons


def detect_single_archetype(player: PlayerTelemetry) -> tuple[str, ArchetypeCategory, float, list[str]]:
    early = [e for e in player.build_order if e.sec <= EARLY_WINDOW_SEC]
    if player.race == "Terran":
        return _detect_terran(early)
    if player.race == "Zerg":
        return _detect_zerg(early)
    if player.race == "Protoss":
        return _detect_protoss(early)
    return "Unclassified Opening", "unclassified", 0.3, ["Unknown or Random race without resolved opening."]


def detect_match_archetype(
    player: PlayerTelemetry,
    opponent: PlayerTelemetry,
) -> ArchetypeDetectionResult:
    """Detect both player and opponent openings and return Layer 1 summary."""
    p_name, p_cat, p_conf, p_reasons = detect_single_archetype(player)
    o_name, _, _, _ = detect_single_archetype(opponent)

    # Keep early build order concise (first 12 key structures within 04:30)
    early_items = [
        BuildOrderItem(sec=e.sec, supply=e.supply, item=e.name)
        for e in player.build_order
        if e.sec <= EARLY_WINDOW_SEC and e.sec > 5
    ][:12]

    # Add quick structure count summary to reasons for extra AI grounding
    struct_counts = Counter(e.name for e in player.build_order if e.sec <= EARLY_WINDOW_SEC and e.sec > 5)
    if struct_counts:
        top_structs = ", ".join(f"{k}x{v}" for k, v in struct_counts.most_common(4))
        p_reasons.append(f"Key structures before 04:30: {top_structs}.")

    return ArchetypeDetectionResult(
        player_archetype=p_name,
        archetype_category=p_cat,
        confidence=round(p_conf, 2),
        opponent_archetype=o_name,
        detection_reasons=p_reasons,
        early_build_order=early_items,
    )
