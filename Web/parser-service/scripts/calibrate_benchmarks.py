"""Empirical SC2 Analytics Calibration Harness for TZP.GG (`Web/parser-service`).

Scans real `.SC2Replay` corpora using TZP.GG's internal 3-tier parser & 3-layer
deterministic analytics engine:
  - `Web/parser-service/calibration_data/pro_replays/` (ESL / EWC tournament packs)
  - `Web/parser-service/calibration_data/ladder_replays/` (real player ladder packs)
  - `Web/parser-service/tests/` (any `.SC2Replay` fixtures in the repository)

Filters valid 1v1 human replays (`duration_sec >= 180`), extracts player-perspective
telemetry + scores, and reports P10 / P25 / P50 / P75 / P90 distributions by:
  - Dataset (`pro_replays`, `ladder_replays`, `fixtures`)
  - Race (`Terran`, `Zerg`, `Protoss`)
  - All 9 Matchups (`TvT, TvZ, TvP, ZvZ, ZvT, ZvP, PvP, PvT, PvZ`)
  - Macro Archetype (`1-Base Cheese/All-in`, `2-Base Timing/Pressure`, `3-Base+ Standard Macro`)
  - Match Duration (`< 06:00`, `06:00-11:00`, `11:00-18:00`, `> 18:00`)
  - League Tier distributions (`Bronze` -> `Grandmaster`)
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Literal

SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.analytics.pipeline import build_deterministic_summary
from app.core.extractor import (
    get_workers_at_sec,
    safe_trade_ratio,
    total_supply_block_sec,
)
from app.core.parser_adapter import (
    INIT_TOWN_HALL_NAMES,
    ReplayParseError,
    parse_sc2_replay,
)
from app.schemas.telemetry import PlayerTelemetry

VALID_PLAYABLE_RACES = {"Terran", "Zerg", "Protoss"}
CANONICAL_9_MATCHUPS = ("TvT", "TvZ", "TvP", "ZvZ", "ZvT", "ZvP", "PvP", "PvT", "PvZ")
DURATION_BUCKETS = ("< 06:00", "06:00-11:00", "11:00-18:00", "> 18:00")
ARCHETYPE_BUCKETS = (
    "1-Base Cheese/All-in",
    "2-Base Timing/Pressure",
    "3-Base+ Standard Macro",
)
RANK_TIERS = ("Bronze", "Silver", "Gold", "Platinum", "Diamond", "Master", "Grandmaster")


def _duration_bucket(duration_sec: int) -> str:
    if duration_sec < 360:
        return "< 06:00"
    if duration_sec <= 660:
        return "06:00-11:00"
    if duration_sec <= 1080:
        return "11:00-18:00"
    return "> 18:00"


def _infer_harness_macro_bucket(
    player: PlayerTelemetry,
    duration_sec: int,
    layer1_category: str,
) -> str:
    """Classify into the 3 macro buckets (uses engine helper when available)."""
    try:
        from app.analytics.archetype_detector import detect_macro_archetype

        code = detect_macro_archetype(
            player=player,
            duration_sec=duration_sec,
            archetype_category=layer1_category,  # type: ignore[arg-type]
        )
        mapping = {
            "1_base_allin": "1-Base Cheese/All-in",
            "2_base_timing": "2-Base Timing/Pressure",
            "standard_macro": "3-Base+ Standard Macro",
        }
        if code in mapping:
            return mapping[code]
    except ImportError:
        pass

    # Fallback classification for baseline before Pha 3 `detect_macro_archetype` exists
    exp_count = sum(
        1 for ev in player.build_order if ev.name in INIT_TOWN_HALL_NAMES and ev.sec > 15
    )
    max_bases = max(
        1 + exp_count,
        1 + len(player.expansion_timings),
        max((pt.active_bases for pt in player.timeline), default=1),
    )
    if layer1_category in ("cheese", "all_in") and (max_bases <= 1 or duration_sec < 390):
        return "1-Base Cheese/All-in"
    if max_bases <= 1 and duration_sec < 390:
        return "1-Base Cheese/All-in"
    if max_bases == 2 and duration_sec <= 660:
        return "2-Base Timing/Pressure"
    if layer1_category in ("timing_attack", "all_in") and max_bases <= 2:
        return "2-Base Timing/Pressure"
    return "3-Base+ Standard Macro"


def _is_likely_ai_player(player: PlayerTelemetry, parser_engine: str) -> bool:
    name_low = player.name.strip().lower()
    if name_low.startswith("a.i.") or "cheater" in name_low or name_low in {"ai", "computer"}:
        return True
    return parser_engine in ("zephyrus", "sc2reader") and player.apm <= 0.0


def _analyze_single_replay(task: tuple[str, str, int]) -> dict[str, Any]:
    dataset_name, file_str, min_duration_sec = task
    path = Path(file_str)
    try:
        parsed = parse_sc2_replay(path)
    except ReplayParseError as exc:
        return {"status": "skipped", "dataset": dataset_name, "file": path.name, "reason": exc.code}
    except Exception as exc:  # noqa: BLE001
        return {
            "status": "failed",
            "dataset": dataset_name,
            "file": path.name,
            "reason": f"{type(exc).__name__}: {exc}",
        }

    if parsed.duration_sec < min_duration_sec:
        return {
            "status": "skipped",
            "dataset": dataset_name,
            "file": path.name,
            "reason": f"UNDER_{min_duration_sec}S",
        }

    p1 = parsed.players[1]
    p2 = parsed.players[2]
    if p1.race not in VALID_PLAYABLE_RACES or p2.race not in VALID_PLAYABLE_RACES:
        return {
            "status": "skipped",
            "dataset": dataset_name,
            "file": path.name,
            "reason": "UNRESOLVED_RACE",
        }
    if _is_likely_ai_player(p1, parsed.parser_engine) or _is_likely_ai_player(
        p2, parsed.parser_engine
    ):
        return {
            "status": "skipped",
            "dataset": dataset_name,
            "file": path.name,
            "reason": "AI_OR_AFK_0APM",
        }

    records: list[dict[str, Any]] = []
    for slot in (1, 2):
        slot_lit: Literal[1, 2] = 1 if slot == 1 else 2
        opp_lit: Literal[1, 2] = 2 if slot_lit == 1 else 1
        player = parsed.players[slot_lit]
        opponent = parsed.players[opp_lit]
        summary = build_deterministic_summary(parsed, perspective_slot=slot_lit, locale="en")
        perf = summary.estimated_performance_rank
        engs = summary.layer3_snowball_analysis.major_engagements

        matchup = f"{player.race[0]}v{opponent.race[0]}"
        w5 = get_workers_at_sec(player.timeline, 300) if parsed.duration_sec >= 300 else None
        w7 = get_workers_at_sec(player.timeline, 420) if parsed.duration_sec >= 420 else None
        early_pts = [
            pt
            for pt in player.timeline
            if 60 <= pt.sec <= min(420, parsed.duration_sec) and pt.supply_used < 190
        ]
        avg_early_float = (
            round(sum(pt.unspent_minerals for pt in early_pts) / len(early_pts), 1)
            if early_pts
            else 0.0
        )
        active_pts = [pt for pt in player.timeline if pt.sec >= 60 and pt.supply_used < 190]
        if not active_pts:
            active_pts = [pt for pt in player.timeline if pt.sec >= 60] or player.timeline
        avg_income = (
            round(sum(pt.collection_rate_total for pt in active_pts) / len(active_pts), 1)
            if active_pts
            else 0.0
        )

        raw_sb_sec = (
            perf.raw_supply_block_sec
            if perf.raw_supply_block_sec is not None
            else float(
                total_supply_block_sec(
                    getattr(player, "raw_supply_blocks", None) or player.supply_blocks
                )
            )
        )
        penalized_sb_sec = (
            perf.penalized_supply_block_sec
            if perf.penalized_supply_block_sec is not None
            else float(total_supply_block_sec(player.supply_blocks))
        )
        sb_before_6m = total_supply_block_sec(player.supply_blocks, before_sec=360)

        total_traded = sum(e.player_lost_value + e.opponent_lost_value for e in engs)
        w_num = 0.0
        w_den = 0.0
        for e in engs:
            tr = safe_trade_ratio(e.opponent_lost_value, e.player_lost_value)
            sz = max(100, e.player_lost_value + e.opponent_lost_value)
            w_num += tr * sz
            w_den += sz
        weighted_trade = round(w_num / w_den, 2) if w_den > 0 else None

        macro_bucket = _infer_harness_macro_bucket(
            player=player,
            duration_sec=parsed.duration_sec,
            layer1_category=summary.layer1_archetype.archetype_category,
        )

        records.append(
            {
                "dataset": dataset_name,
                "file": path.name,
                "map_name": parsed.map_name,
                "parser_engine": parsed.parser_engine,
                "duration_sec": parsed.duration_sec,
                "duration_bucket": _duration_bucket(parsed.duration_sec),
                "slot": slot_lit,
                "player_name": player.name,
                "opponent_name": opponent.name,
                "race": player.race,
                "opponent_race": opponent.race,
                "matchup": matchup,
                "result": player.result,
                "mmr": player.mmr,
                "opponent_mmr": opponent.mmr,
                "apm": round(player.apm, 1),
                "opponent_apm": round(opponent.apm, 1),
                "sq": player.spending_quotient,
                "avg_income": avg_income,
                "avg_early_float": avg_early_float,
                "workers_5m": w5,
                "workers_7m": w7,
                "workers_killed_5m": player.workers_killed_by_opp_before_5m,
                "effective_workers_5m": (
                    w5 + player.workers_killed_by_opp_before_5m if w5 is not None else None
                ),
                "raw_supply_block_sec": float(raw_sb_sec),
                "penalized_supply_block_sec": float(penalized_sb_sec),
                "sb_before_6m_sec": float(sb_before_6m),
                "sb_pct": round(
                    (float(penalized_sb_sec) / max(60.0, float(parsed.duration_sec))) * 100.0, 2
                ),
                "raw_sb_pct": round(
                    (float(raw_sb_sec) / max(60.0, float(parsed.duration_sec))) * 100.0, 2
                ),
                "layer1_archetype": summary.layer1_archetype.player_archetype,
                "layer1_category": summary.layer1_archetype.archetype_category,
                "macro_bucket": macro_bucket,
                "engagements_count": len(engs),
                "total_value_traded": total_traded,
                "weighted_trade": weighted_trade,
                "macro_score": perf.macro_score,
                "micro_score": perf.micro_score,
                "overall_score": perf.overall_score,
                "macro_tier": perf.macro_rank.tier,
                "macro_label": perf.macro_rank.display_label,
                "micro_tier": perf.micro_rank.tier,
                "micro_label": perf.micro_rank.display_label,
                "overall_tier": perf.overall_rank.tier,
                "overall_label": perf.overall_rank.display_label,
                "one_sided_match": perf.one_sided_match,
                "macro_reason": perf.macro_rank.reason_en or perf.macro_rank.reason,
                "micro_reason": perf.micro_rank.reason_en or perf.micro_rank.reason,
            }
        )

    return {
        "status": "ok",
        "dataset": dataset_name,
        "file": path.name,
        "parser_engine": parsed.parser_engine,
        "records": records,
    }


def compute_percentiles(values: list[float]) -> dict[str, float | int] | None:
    clean = sorted(float(v) for v in values if v is not None and math.isfinite(float(v)))
    n = len(clean)
    if n == 0:
        return None

    def _pct(p: float) -> float:
        if n == 1:
            return round(clean[0], 1)
        pos = (n - 1) * (p / 100.0)
        lo = math.floor(pos)
        hi = min(n - 1, lo + 1)
        frac = pos - lo
        return round(clean[lo] + frac * (clean[hi] - clean[lo]), 1)

    return {
        "n": n,
        "mean": round(sum(clean) / n, 1),
        "p10": _pct(10),
        "p25": _pct(25),
        "p50": _pct(50),
        "p75": _pct(75),
        "p90": _pct(90),
    }


def summarize_records(records: list[dict[str, Any]]) -> dict[str, Any]:
    metric_keys = (
        "sq",
        "apm",
        "workers_5m",
        "workers_7m",
        "effective_workers_5m",
        "avg_early_float",
        "raw_supply_block_sec",
        "penalized_supply_block_sec",
        "sb_pct",
        "weighted_trade",
        "total_value_traded",
        "macro_score",
        "micro_score",
        "overall_score",
    )

    def _summarize_group(rows: list[dict[str, Any]]) -> dict[str, Any]:
        metrics_out: dict[str, Any] = {}
        for mk in metric_keys:
            vals = [r[mk] for r in rows if r.get(mk) is not None]
            pct = compute_percentiles(vals)
            if pct is not None:
                metrics_out[mk] = pct
        tier_counts = {
            "macro": dict(Counter(r["macro_tier"] for r in rows)),
            "micro": dict(Counter(r["micro_tier"] for r in rows)),
            "overall": dict(Counter(r["overall_tier"] for r in rows)),
        }
        return {
            "samples": len(rows),
            "metrics": metrics_out,
            "tier_counts": tier_counts,
        }

    by_race: dict[str, Any] = {}
    for race in ("Terran", "Zerg", "Protoss"):
        sub = [r for r in records if r["race"] == race]
        if sub:
            by_race[race] = _summarize_group(sub)

    by_matchup: dict[str, Any] = {}
    for mu in CANONICAL_9_MATCHUPS:
        sub = [r for r in records if r["matchup"] == mu]
        if sub:
            by_matchup[mu] = _summarize_group(sub)

    by_archetype: dict[str, Any] = {}
    for ab in ARCHETYPE_BUCKETS:
        sub = [r for r in records if r["macro_bucket"] == ab]
        if sub:
            by_archetype[ab] = _summarize_group(sub)

    by_duration: dict[str, Any] = {}
    for db in DURATION_BUCKETS:
        sub = [r for r in records if r["duration_bucket"] == db]
        if sub:
            by_duration[db] = _summarize_group(sub)

    winners = [r for r in records if r["result"] == "Win"]

    return {
        "all": _summarize_group(records),
        "winners": _summarize_group(winners) if winners else None,
        "by_race": by_race,
        "by_matchup": by_matchup,
        "by_archetype": by_archetype,
        "by_duration": by_duration,
    }


def discover_corpora(base_dir: Path) -> dict[str, list[Path]]:
    cal_root = base_dir / "calibration_data"
    corpora: dict[str, list[Path]] = {
        "pro_replays": [],
        "ladder_replays": [],
        "fixtures": [],
    }
    pro_dir = cal_root / "pro_replays"
    if pro_dir.is_dir():
        corpora["pro_replays"] = sorted(pro_dir.rglob("*.SC2Replay"))
    ladder_dir = cal_root / "ladder_replays"
    if ladder_dir.is_dir():
        corpora["ladder_replays"] = sorted(ladder_dir.rglob("*.SC2Replay"))
    tests_dir = base_dir / "tests"
    if tests_dir.is_dir():
        corpora["fixtures"] = sorted(tests_dir.rglob("*.SC2Replay"))
    return corpora


def _print_dataset_summary(name: str, summary: dict[str, Any]) -> None:
    total = summary["all"]["samples"]
    print(f"\n{'=' * 78}")
    print(f"DATASET: {name}  (player-match samples = {total})")
    print(f"{'=' * 78}")
    if total == 0:
        print("  (no valid 1v1 replays >= 180s)")
        return

    all_m = summary["all"]["metrics"]
    for label, key in (
        ("SQ", "sq"),
        ("APM", "apm"),
        ("Workers@5m", "workers_5m"),
        ("Workers@7m", "workers_7m"),
        ("EarlyFloat", "avg_early_float"),
        ("RawSB(s)", "raw_supply_block_sec"),
        ("PenSB(s)", "penalized_supply_block_sec"),
        ("PenSB(%)", "sb_pct"),
        ("TradeRatio", "weighted_trade"),
        ("MacroScore", "macro_score"),
        ("MicroScore", "micro_score"),
        ("Overall", "overall_score"),
    ):
        m = all_m.get(key)
        if not m:
            continue
        print(
            f"  {label:<12} n={m['n']:<4} | P10={m['p10']:<6} P25={m['p25']:<6} "
            f"P50={m['p50']:<6} P75={m['p75']:<6} P90={m['p90']:<6} (mean={m['mean']})"
        )

    for card in ("macro", "micro", "overall"):
        tc = summary["all"]["tier_counts"][card]
        parts = [
            f"{t}:{tc.get(t, 0)} ({round(tc.get(t, 0) * 100.0 / total, 1)}%)"
            for t in RANK_TIERS
            if tc.get(t, 0) > 0
        ]
        print(f"  [{card.upper():<7} TIERS] " + " | ".join(parts))

    print("\n  --- By Race (P50 / P75 / P90) ---")
    for race, rdata in summary["by_race"].items():
        rm = rdata["metrics"]
        sq_m = rm.get("sq", {})
        w5_m = rm.get("workers_5m", {})
        w7_m = rm.get("workers_7m", {})
        mac_m = rm.get("macro_score", {})
        mic_m = rm.get("micro_score", {})
        print(
            f"  {race:<8} (n={rdata['samples']:<3}) | "
            f"SQ P50/75/90={sq_m.get('p50')}/{sq_m.get('p75')}/{sq_m.get('p90')} | "
            f"W5m P50/75={w5_m.get('p50')}/{w5_m.get('p75')} | "
            f"W7m P50/75={w7_m.get('p50')}/{w7_m.get('p75')} | "
            f"Macro P50={mac_m.get('p50')} | Micro P50={mic_m.get('p50')}"
        )

    print("\n  --- By Archetype Bucket ---")
    for ab, adata in summary["by_archetype"].items():
        am = adata["metrics"]
        print(
            f"  {ab:<24} (n={adata['samples']:<3}) | "
            f"SQ P50={am.get('sq', {}).get('p50')} | "
            f"W5m P50={am.get('workers_5m', {}).get('p50')} | "
            f"W7m P50={am.get('workers_7m', {}).get('p50')} | "
            f"Macro P50/75={am.get('macro_score', {}).get('p50')}/{am.get('macro_score', {}).get('p75')} | "
            f"Micro P50/75={am.get('micro_score', {}).get('p50')}/{am.get('micro_score', {}).get('p75')}"
        )


def main() -> int:
    parser = argparse.ArgumentParser(description="TZP.GG SC2 Analytics Calibration Harness")
    parser.add_argument(
        "--min-duration",
        type=int,
        default=180,
        help="Minimum match duration in Faster seconds (default: 180s = 03:00)",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=max(1, min(8, (os.cpu_count() or 4))),
        help="Parallel worker processes for replay parsing",
    )
    parser.add_argument(
        "--output-json",
        type=str,
        default="",
        help="Optional path to save full JSON calibration report & per-match records",
    )
    args = parser.parse_args()

    t0 = time.perf_counter()
    corpora = discover_corpora(SERVICE_ROOT)
    tasks: list[tuple[str, str, int]] = []
    for ds_name, paths in corpora.items():
        for p in paths:
            tasks.append((ds_name, str(p), args.min_duration))

    print(
        f"[Calibrate] Discovered {len(tasks)} replay files "
        f"(pro={len(corpora['pro_replays'])}, ladder={len(corpora['ladder_replays'])}, "
        f"fixtures={len(corpora['fixtures'])}) — running with {args.workers} workers..."
    )

    records_by_dataset: dict[str, list[dict[str, Any]]] = defaultdict(list)
    skip_reasons: dict[str, Counter[str]] = defaultdict(Counter)
    engine_counts: dict[str, Counter[str]] = defaultdict(Counter)

    if tasks:
        if args.workers <= 1:
            results = [_analyze_single_replay(t) for t in tasks]
        else:
            results = []
            with ProcessPoolExecutor(max_workers=args.workers) as pool:
                futs = [pool.submit(_analyze_single_replay, t) for t in tasks]
                for fut in as_completed(futs):
                    results.append(fut.result())

        for res in results:
            ds = res["dataset"]
            if res["status"] == "ok":
                engine_counts[ds][res["parser_engine"]] += 1
                records_by_dataset[ds].extend(res["records"])
            else:
                skip_reasons[ds][f"{res['status']}:{res['reason']}"] += 1

    elapsed = round(time.perf_counter() - t0, 2)
    print(f"[Calibrate] Finished parsing in {elapsed}s.")
    for ds_name in ("pro_replays", "ladder_replays", "fixtures"):
        if corpora[ds_name]:
            print(
                f"  - {ds_name}: engines={dict(engine_counts[ds_name])}, "
                f"skipped/failed={dict(skip_reasons[ds_name])}"
            )

    summaries: dict[str, Any] = {}
    all_records: list[dict[str, Any]] = []
    for ds_name in ("pro_replays", "ladder_replays", "fixtures"):
        recs = sorted(records_by_dataset[ds_name], key=lambda r: (r["file"], r["slot"]))
        all_records.extend(recs)
        if recs:
            summaries[ds_name] = summarize_records(recs)
            _print_dataset_summary(ds_name, summaries[ds_name])

    if all_records:
        summaries["combined"] = summarize_records(all_records)

    if args.output_json:
        out_path = Path(args.output_json)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "generated_at_epoch": time.time(),
            "elapsed_sec": elapsed,
            "min_duration_sec": args.min_duration,
            "engine_counts": {k: dict(v) for k, v in engine_counts.items()},
            "skip_reasons": {k: dict(v) for k, v in skip_reasons.items()},
            "summaries": summaries,
            "records": all_records,
        }
        out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        print(f"\n[Calibrate] Saved detailed JSON snapshot -> {out_path}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
