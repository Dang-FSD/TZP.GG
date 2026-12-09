"""Quick CLI test runner for TZP.GG Phase 1 Parser & Stateless AI Coach.

Usage:
    uv run python -m app.cli_test "C:\\path\\to\\match.SC2Replay" --player "YourName" --locale vi
    uv run python -m app.cli_test "C:\\path\\to\\match.SC2Replay" --player "YourName" --locale vi --with-ai
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from app.ai.coach import AICoachError, generate_ai_coach_report
from app.analytics.pipeline import build_deterministic_summary
from app.core.parser_adapter import ReplayParseError, parse_sc2_replay, resolve_perspective_slot


def _fmt_mmss(sec: int) -> str:
    return f"{sec // 60:02d}:{sec % 60:02d}"


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.cli_test",
        description="TZP.GG CLI Test — Parse .SC2Replay (Faster 22.4 loops/s) & run Gemini AI Coach",
    )
    parser.add_argument("replay_path", type=Path, help="Path to a local .SC2Replay file")
    parser.add_argument(
        "--player",
        type=str,
        default=None,
        help="Target player in-game name (case-insensitive substring match; overrides --slot)",
    )
    parser.add_argument(
        "--slot",
        type=int,
        choices=[1, 2],
        default=1,
        help="Fallback player slot POV (1 or 2) when --player is not provided",
    )
    parser.add_argument(
        "--locale",
        choices=["vi", "en"],
        default="vi",
        help="AI Coach output language (default: vi)",
    )
    parser.add_argument(
        "--target-league",
        type=str,
        default=None,
        help="Override next-rank benchmark target (Silver, Gold, Platinum, Diamond, Master, Grandmaster)",
    )
    parser.add_argument(
        "--with-ai",
        action="store_true",
        help="Invoke Gemini API (requires GEMINI_API_KEY in .env)",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Optional output path to save full JSON result",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    t0 = time.perf_counter()

    try:
        parsed = parse_sc2_replay(args.replay_path)
        active_slot = resolve_perspective_slot(
            parsed=parsed,
            player_name=args.player,
            slot=args.slot,
        )
    except ReplayParseError as exc:
        print(f"[PARSE ERROR] {exc.code}: {exc.message}", file=sys.stderr)
        return 1

    parse_ms = round((time.perf_counter() - t0) * 1000)
    summary = build_deterministic_summary(
        parsed=parsed,
        perspective_slot=active_slot,
        target_league_override=args.target_league,
        locale=args.locale,
    )
    payload_bytes = len(summary.model_dump_json().encode("utf-8"))

    p1 = parsed.players[1]
    p2 = parsed.players[2]
    target = parsed.players[active_slot]
    print(
        f"[TZP.GG] Engine={parsed.parser_engine} | Map='{parsed.map_name}' | "
        f"Duration={_fmt_mmss(parsed.duration_sec)} ({parsed.duration_sec}s @ 22.4 loops/s) | "
        f"ParseTime={parse_ms}ms | Summary={payload_bytes} B\n"
        f"[TZP.GG] Players: [1] {p1.name} ({p1.race}, {p1.result}) vs "
        f"[2] {p2.name} ({p2.race}, {p2.result}) -> POV=[{active_slot}] {target.name}",
        file=sys.stderr,
    )

    output: dict = {
        "brand": "TZP.GG",
        "parser_engine": parsed.parser_engine,
        "parse_time_ms": parse_ms,
        "perspective_slot": active_slot,
        "locale": args.locale,
        "summary_size_bytes": payload_bytes,
        "deterministic_summary": summary.model_dump(mode="json"),
    }

    if args.with_ai:
        try:
            ai_t0 = time.perf_counter()
            coach_res = generate_ai_coach_report(summary=summary, locale=args.locale)
            ai_ms = round((time.perf_counter() - ai_t0) * 1000)
            print(
                f"[TZP.GG] Gemini={coach_res.model_used} | Time={ai_ms}ms | "
                f"Tokens={coach_res.input_tokens} in / {coach_res.output_tokens} out | "
                f"Grade={coach_res.report.overall_grade} ({coach_res.report.overall_score}/100) | "
                f"PostValFixes={len(coach_res.validation_warnings)}",
                file=sys.stderr,
            )
            output["ai_coach"] = {
                "model_used": coach_res.model_used,
                "latency_ms": ai_ms,
                "input_tokens": coach_res.input_tokens,
                "output_tokens": coach_res.output_tokens,
                "validation_warnings": coach_res.validation_warnings,
                "report": coach_res.report.model_dump(mode="json"),
            }
        except AICoachError as exc:
            print(f"[AI ERROR] {exc}", file=sys.stderr)
            return 2

    rendered = json.dumps(output, indent=2, ensure_ascii=False)
    if args.out:
        args.out.write_text(rendered, encoding="utf-8")
        print(f"[TZP.GG] Saved output to {args.out}", file=sys.stderr)
    else:
        print(rendered)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
