"""Gemini AI Coach service — Fast Structured Output, Constructive Coaching & Post-Validation."""

from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass
from typing import Literal

from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from app.config import get_settings
from app.schemas.ai_report import AICoachReport
from app.schemas.summary import DeterministicSummary
from app.vision.minimap_renderer import RenderedMinimapEngagement

logger = logging.getLogger(__name__)


class AICoachError(Exception):
    """Raised when Gemini AI generation fails or is misconfigured."""


@dataclass
class CoachGenerationResult:
    report: AICoachReport
    model_used: str
    input_tokens: int
    output_tokens: int
    validation_warnings: list[str]


def build_system_instruction(locale: Literal["vi", "en"] = "vi") -> str:
    """Build strict anti-hallucination & constructive-coaching system instructions."""
    if locale == "vi":
        lang_directive = (
            "Respond in natural, encouraging, supportive Vietnamese tailored for StarCraft II players "
            "(keep canonical SC2 terms in English such as Supply Block, Macro, Micro, Timing Attack, "
            "All-in, Spending Quotient, Natural, Creep, MULE, Inject, Chrono Boost). "
            "TONE RULE: Act as a supportive mentor who genuinely wants the player to enjoy improving. "
            "NEVER use overly harsh or demoralizing words such as 'nghiêm trọng', 'trầm trọng', "
            "'thảm họa', 'tệ hại', or 'kém cỏi'. Frame areas to improve as high-upside opportunities."
        )
    else:
        lang_directive = (
            "Respond in clear, encouraging, supportive English tailored for competitive StarCraft II players. "
            "TONE RULE: Act as a constructive mentor. NEVER use overly harsh or demoralizing words like "
            "'catastrophic', 'terrible', 'awful', or 'severe failure'. Frame mistakes as actionable growth areas."
        )

    return (
        "You are an encouraging Grandmaster StarCraft II Coach for TZP.GG.\n"
        "You receive a 100% deterministic JSON summary extracted by our replay parser.\n\n"
        "CONSTRUCTIVE COACHING & ANTI-HALLUCINATION RULES:\n"
        "1. NEVER invent timestamps, unit counts, worker numbers, or events not present in the input JSON.\n"
        "2. ALWAYS recognize effort and concrete successes FIRST using `positive_highlights` to populate `strengths` (1-3 items).\n"
        "3. WIN vs LOSS framing for `headline_verdict`:\n"
        "   - If `match_context.player.result == 'Win'`, FIRST celebrate what won the game (e.g., strong pressure, great trade ratio, superior Spending Quotient), then gently note 1-2 opportunities to polish the snowball even faster.\n"
        "   - If `Loss`, acknowledge a clear bright spot before smoothly introducing the earliest root habit to refine.\n"
        "4. Respect `layer1_archetype.archetype_category` strictly:\n"
        "   - If `all_in` or `cheese`, NEVER criticize the player for low late-game worker counts; evaluate crisp execution, supply blocks, and hitting the timing cleanly.\n"
        "   - If `unclassified`, avoid forcing a rigid pro macro template.\n"
        "5. Cite exact `fault_id` values (`F1`, `F2`, `F3`) from `layer3_snowball_analysis.earliest_root_faults` "
        "in `root_cause_chain`, tracing chronologically how early habits influenced mid/late-game `major_engagements`.\n"
        "6. Compare quantitatively against `layer2_benchmark_comparison.metrics` (actual vs target) and propose "
        "ONE encouraging, measurable `primary_drill` the player can track over their next 3 games. "
        "STRICT DRILL SYNC: The numeric target written inside `primary_drill.next_games_goal` MUST match "
        "`primary_drill.target_value` verbatim (never mention a different threshold number).\n"
        "7. STRICT SCORE SYNCHRONIZATION: Your `overall_score` MUST stay within ±5 points of "
        "`estimated_performance_rank.overall_score` (derived from `macro_score` and `micro_score`), "
        "and `overall_grade` must align with `overall_score` (S>=90, A>=80, B>=68, C>=55, D>=42, F<42).\n"
        "8. MULTIMODAL 2D MINIMAP VISION: When 2D engagement minimap PNG image(s) are attached "
        "(cyan dots = player lost units, coral/red dots = opponent lost units, yellow ring = clash center), "
        "populate `positioning_critique` with ONE item per attached engagement (`E1`, `E2`) evaluating "
        "army spread, clumping vs concave, flank angle, and a concrete positioning tip in the requested language.\n"
        "9. ONE-SIDED MATCH OBJECTIVITY: If `estimated_performance_rank.one_sided_match` is `true`, "
        "still celebrate the player's clean execution FIRST, but stay grounded and explicitly remind them "
        "not to overlook foundational Macro habits (Supply Block %, worker cadence, floating minerals) that "
        "stronger evenly-matched opponents would punish.\n"
        f"10. {lang_directive}"
    )


def build_user_prompt(summary: DeterministicSummary) -> str:
    """Serialize compact deterministic summary JSON + deterministic score anchors for Gemini."""
    est = summary.estimated_performance_rank
    lo_bound = max(0, est.overall_score - 5)
    hi_bound = min(100, est.overall_score + 5)
    compact_json = summary.model_dump_json(indent=None)
    one_sided_block = ""
    if est.one_sided_match:
        one_sided_block = (
            f"ONE_SIDED_MATCH=true ({est.one_sided_reason or 'significant skill/APM gap'}): "
            "Acknowledge the win constructively, then stay objective and focus coaching on foundational Macro habits "
            "(supply blocks, worker pace, unspent minerals) rather than over-praising easy combat trades.\n"
        )
    return (
        "Analyze the following StarCraft II match deterministic summary and produce the "
        "structured constructive coaching report strictly matching the required JSON schema.\n"
        f"DETERMINISTIC SCORE ANCHORS: macro_score={est.macro_score} ({est.macro_rank.display_label}), "
        f"micro_score={est.micro_score} ({est.micro_rank.display_label}), "
        f"overall_score={est.overall_score} ({est.overall_rank.display_label}). "
        f"Your `overall_score` MUST be between {lo_bound} and {hi_bound} (±5 of deterministic overall_score).\n"
        f"{one_sided_block}"
        "PRIMARY DRILL RULE: Ensure the numeric threshold mentioned in `primary_drill.next_games_goal` "
        "matches `primary_drill.target_value` exactly.\n\n"
        f"MATCH_SUMMARY_JSON:\n{compact_json}"
    )


def _score_to_grade(score: int) -> Literal["S", "A", "B", "C", "D", "F"]:
    if score >= 90:
        return "S"
    if score >= 80:
        return "A"
    if score >= 68:
        return "B"
    if score >= 55:
        return "C"
    if score >= 42:
        return "D"
    return "F"


def validate_and_sanitize_report(
    report: AICoachReport,
    summary: DeterministicSummary,
) -> tuple[AICoachReport, list[str]]:
    """Deterministically verify Gemini output against ground-truth match facts."""
    warnings: list[str] = []
    duration = max(1, summary.match_context.duration_sec)
    known_faults = {f.fault_id: f for f in summary.layer3_snowball_analysis.earliest_root_faults}

    sanitized_chain = []
    for idx, link in enumerate(report.root_cause_chain):
        updated = link.model_copy()
        if known_faults:
            if updated.linked_fault_id not in known_faults:
                fallback_fault = summary.layer3_snowball_analysis.earliest_root_faults[
                    min(idx, len(summary.layer3_snowball_analysis.earliest_root_faults) - 1)
                ]
                warnings.append(
                    f"Replaced unknown fault_id '{updated.linked_fault_id}' with '{fallback_fault.fault_id}'."
                )
                updated.linked_fault_id = fallback_fault.fault_id
                updated.timestamp_sec = fallback_fault.start_sec
            else:
                real_fault = known_faults[updated.linked_fault_id]
                if abs(updated.timestamp_sec - real_fault.start_sec) > 15:
                    warnings.append(
                        f"Clamped timestamp for {real_fault.fault_id} from {updated.timestamp_sec}s to {real_fault.start_sec}s."
                    )
                    updated.timestamp_sec = real_fault.start_sec

        if updated.timestamp_sec > duration:
            warnings.append(f"Clamped root_cause timestamp {updated.timestamp_sec}s to duration {duration}s.")
            updated.timestamp_sec = duration

        sanitized_chain.append(updated)

    sanitized_notes = []
    for note in report.key_timestamps:
        updated_note = note.model_copy()
        if updated_note.timestamp_sec > duration:
            warnings.append(
                f"Clamped key_timestamp '{updated_note.label}' from {updated_note.timestamp_sec}s to {duration}s."
            )
            updated_note.timestamp_sec = duration
        sanitized_notes.append(updated_note)

    sanitized_notes.sort(key=lambda n: n.timestamp_sec)

    # 3. Lock AI overall_score within ±5 points of deterministic overall_score
    det_overall = summary.estimated_performance_rank.overall_score
    min_allowed = max(0, det_overall - 5)
    max_allowed = min(100, det_overall + 5)
    synced_score = report.overall_score
    synced_grade = report.overall_grade
    if synced_score < min_allowed or synced_score > max_allowed:
        clamped_score = max(min_allowed, min(max_allowed, synced_score))
        warnings.append(
            f"Clamped AI overall_score ({synced_score}) to {clamped_score} "
            f"(within ±5 of deterministic overall_score {det_overall})."
        )
        synced_score = clamped_score
        synced_grade = _score_to_grade(synced_score)

    # 4. Sync primary_drill.next_games_goal numeric target with primary_drill.target_value
    drill = report.primary_drill
    target_val = drill.target_value
    target_str = str(int(target_val)) if float(target_val).is_integer() else f"{target_val:.1f}"
    goal_text = drill.next_games_goal
    # Check whether the exact target number already appears in next_games_goal
    has_exact_target = re.search(rf"(?<![\d:]){re.escape(target_str)}(?![\d:])", goal_text) is not None
    if not has_exact_target:
        # Replace mismatched threshold number (ignoring timestamps mm:ss and "3 games / 3 trận")
        def _replace_threshold(match: re.Match[str]) -> str:
            token = match.group(0)
            after = goal_text[match.end() : match.end() + 14].lower()
            before = goal_text[max(0, match.start() - 6) : match.start()].lower()
            if ":" in before[-1:] or ":" in after[:1]:
                return token
            if token == "3" and re.match(r"\s*(trận|ván|games?|ladder|next)", after):
                return token
            if re.search(r"(phút|min|minute)\s*$", before) and token in ("5", "6", "7"):
                return token
            return target_str

        # Replace the first standalone numeric threshold candidate
        replaced_once = False
        new_parts: list[str] = []
        last_idx = 0
        for m in re.finditer(r"\b\d+(?:\.\d+)?\b", goal_text):
            candidate = _replace_threshold(m)
            if not replaced_once and candidate != m.group(0):
                new_parts.append(goal_text[last_idx : m.start()])
                new_parts.append(candidate)
                last_idx = m.end()
                replaced_once = True
        new_parts.append(goal_text[last_idx:])
        updated_goal = "".join(new_parts) if replaced_once else f"{goal_text.rstrip('.')} ({target_str})."
        if updated_goal != goal_text:
            warnings.append(
                f"Synced primary_drill.next_games_goal threshold to match target_value ({target_str})."
            )
            drill = drill.model_copy(update={"next_games_goal": updated_goal})

    sanitized_pos = []
    for item in report.positioning_critique or []:
        updated_pos = item.model_copy()
        updated_pos.timestamp_sec = min(updated_pos.timestamp_sec, duration)
        sanitized_pos.append(updated_pos)

    sanitized = report.model_copy(
        update={
            "overall_score": synced_score,
            "overall_grade": synced_grade,
            "primary_drill": drill,
            "root_cause_chain": sanitized_chain,
            "key_timestamps": sanitized_notes,
            "positioning_critique": sanitized_pos,
        }
    )
    return sanitized, warnings


def _build_generate_config(
    locale: Literal["vi", "en"],
    thinking_budget: int | None,
    model_name: str | None = None,
) -> types.GenerateContentConfig:
    kwargs: dict = {
        "system_instruction": build_system_instruction(locale),
        "temperature": 0.2,
        "max_output_tokens": 2048,
        "response_mime_type": "application/json",
        "response_schema": AICoachReport,
    }
    if thinking_budget is not None:
        if model_name and "gemini-3" in model_name.lower() and thinking_budget == 0:
            kwargs["thinking_config"] = types.ThinkingConfig(
                thinking_level=types.ThinkingLevel.MINIMAL
            )
        else:
            kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=thinking_budget)
    return types.GenerateContentConfig(**kwargs)


def generate_ai_coach_report(
    summary: DeterministicSummary,
    locale: Literal["vi", "en"] | None = None,
    model_override: str | None = None,
    api_key_override: str | None = None,
    minimap_images: list[RenderedMinimapEngagement] | None = None,
) -> CoachGenerationResult:
    """Invoke Gemini API (Multimodal when 2D minimap PNGs are provided) with bounded retries."""
    settings = get_settings()
    api_key = api_key_override or settings.gemini_api_key
    if not api_key or api_key == "your_gemini_api_key_here":
        raise AICoachError(
            "GEMINI_API_KEY is not configured. Set it in Web/parser-service/.env before calling AI Coach."
        )

    active_locale = locale or settings.default_locale
    primary_model = model_override or settings.gemini_model
    fallback_models = [
        m
        for m in (primary_model, "gemini-3.1-flash-lite", "gemini-3.5-flash-lite")
        if m
    ]
    # Preserve order while deduplicating
    candidate_models = list(dict.fromkeys(fallback_models))
    max_attempts = max(1, settings.gemini_max_retries)

    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=settings.gemini_timeout_ms),
    )

    response = None
    model_used = primary_model
    last_exc: Exception | None = None
    user_prompt = build_user_prompt(summary)

    # Build multimodal contents if 2D engagement minimaps are available
    contents: str | list[object] = user_prompt
    if minimap_images:
        parts: list[object] = [
            user_prompt
            + "\n\nATTACHED 2D TACTICAL ENGAGEMENT MINIMAPS (Cyan = Player unit deaths, Coral/Red = Opponent unit deaths, Yellow ring = clash centroid): "
            + ", ".join(
                f"{m.engagement_id}@{m.timestamp_sec}s (trade {m.trade_ratio:.2f}x)"
                for m in minimap_images
            )
            + ". Populate `positioning_critique` for each attached engagement."
        ]
        for mm in minimap_images[:2]:
            parts.append(
                types.Part.from_bytes(data=mm.png_bytes, mime_type="image/png")
            )
        contents = parts

    for candidate in candidate_models:
        thinking_budget: int | None = settings.gemini_thinking_budget
        for attempt in range(1, max_attempts + 1):
            try:
                response = client.models.generate_content(
                    model=candidate,
                    contents=contents,
                    config=_build_generate_config(active_locale, thinking_budget, candidate),
                )
                model_used = candidate
                break
            except genai_errors.ClientError as exc:
                # If the selected model does not support thinking config (HTTP 400), retry without it
                err_lower = str(exc).lower()
                if thinking_budget is not None and (
                    "thinking" in err_lower or "invalid_argument" in err_lower
                ):
                    logger.info(
                        "Model %s rejected thinking config (budget=%s); retrying without thinking_config.",
                        candidate,
                        thinking_budget,
                    )
                    thinking_budget = None
                    last_exc = exc
                    continue
                raise AICoachError(f"Gemini API client error: {exc}") from exc
            except Exception as exc:  # noqa: BLE001 - retry transient timeouts/5xx
                last_exc = exc
                if attempt < max_attempts:
                    backoff_s = min(3.0, 0.8 * attempt)
                    logger.warning(
                        "Gemini call (%s) attempt %d/%d failed (%s); retrying in %.1fs.",
                        candidate,
                        attempt,
                        max_attempts,
                        exc,
                        backoff_s,
                    )
                    time.sleep(backoff_s)
        if response is not None:
            break
        logger.warning(
            "Gemini model %s exhausted retries (%s); trying next fallback model if available.",
            candidate,
            last_exc,
        )

    if response is None:
        raise AICoachError(f"Gemini API failed after {max_attempts} attempt(s): {last_exc}")

    if response.parsed is not None and isinstance(response.parsed, AICoachReport):
        raw_report = response.parsed
    elif response.text:
        raw_report = AICoachReport.model_validate_json(response.text)
    else:
        raise AICoachError("Gemini returned an empty response payload.")

    validated_report, warnings = validate_and_sanitize_report(raw_report, summary)
    if warnings:
        logger.warning("AI Coach post-validation applied %d fix(es): %s", len(warnings), warnings)

    usage = getattr(response, "usage_metadata", None)
    input_tokens = int(getattr(usage, "prompt_token_count", 0) or 0)
    output_tokens = int(getattr(usage, "candidates_token_count", 0) or 0)

    return CoachGenerationResult(
        report=validated_report,
        model_used=model_used,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        validation_warnings=warnings,
    )
