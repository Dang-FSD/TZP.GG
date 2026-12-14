"""Gemini AI Coach service — Fast Structured Output, Constructive Coaching & Post-Validation."""

from __future__ import annotations

import io
import logging
import re
import threading
import time
from dataclasses import dataclass
from typing import Literal

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from PIL import Image

from app.config import get_gemini_fallback_models, get_settings
from app.schemas.ai_report import AICoachReport, PositioningCritique
from app.schemas.summary import DeterministicSummary
from app.vision.minimap_renderer import RenderedMinimapEngagement

logger = logging.getLogger(__name__)

# Cached Gemini clients keyed by (api_key, timeout_ms) for HTTP/2 keep-alive reuse.
_REAL_GENAI_CLIENT_CLS = genai.Client
_GENAI_CLIENT_CACHE: dict[tuple[str, int], genai.Client] = {}
_GENAI_CLIENT_LOCK = threading.Lock()
GEMINI_VISION_IMAGE_SIZE = 256


def _get_genai_client(api_key: str, timeout_ms: int) -> genai.Client:
    """Reuse a thread-safe genai.Client per (api_key, timeout_ms) for keep-alive speed.

    Bypasses the cache whenever `genai.Client` is patched in unit tests.
    """
    if genai.Client is not _REAL_GENAI_CLIENT_CLS:
        return genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=timeout_ms),
        )
    cache_key = (api_key, timeout_ms)
    with _GENAI_CLIENT_LOCK:
        client = _GENAI_CLIENT_CACHE.get(cache_key)
        if client is None:
            client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(timeout=timeout_ms),
            )
            _GENAI_CLIENT_CACHE[cache_key] = client
        return client


def _prepare_minimap_for_gemini(png_bytes: bytes) -> tuple[bytes, str]:
    """Downscale 512x512 minimap PNG to a compact 256x256 JPEG for faster Gemini Vision calls."""
    if not png_bytes:
        return png_bytes, "image/png"
    try:
        with Image.open(io.BytesIO(png_bytes)) as img:
            rgb = img.convert("RGB")
            if rgb.width > GEMINI_VISION_IMAGE_SIZE or rgb.height > GEMINI_VISION_IMAGE_SIZE:
                rgb.thumbnail(
                    (GEMINI_VISION_IMAGE_SIZE, GEMINI_VISION_IMAGE_SIZE),
                    Image.Resampling.LANCZOS,
                )
            buf = io.BytesIO()
            rgb.save(buf, format="JPEG", quality=78, optimize=True)
            return buf.getvalue(), "image/jpeg"
    except (OSError, ValueError) as exc:
        logger.warning("Minimap JPEG compression fallback to raw PNG: %s", exc)
        return png_bytes, "image/png"


class AICoachError(Exception):
    """Raised when Gemini AI generation fails or is misconfigured."""


@dataclass
class CoachGenerationResult:
    report: AICoachReport
    model_used: str
    input_tokens: int
    output_tokens: int
    validation_warnings: list[str]


def build_system_instruction(locale: Literal["vi", "en"] = "en") -> str:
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

    if locale == "vi":
        confidence_directive = (
            "11. METRIC CONFIDENCE LANGUAGE: Respect `metric_confidence` in the input JSON. "
            "Metrics tagged `exact` may be stated directly. For any metric tagged `estimated`, "
            "ALWAYS use hedged/directional phrasing such as 'ước tính khoảng...' or 'có dấu hiệu...' "
            "and NEVER assert it as an exact count.\n"
        )
    else:
        confidence_directive = (
            "11. METRIC CONFIDENCE LANGUAGE: Respect `metric_confidence` in the input JSON. "
            "Metrics tagged `exact` may be stated directly. For any metric tagged `estimated`, "
            "ALWAYS use hedged/directional phrasing such as 'estimated around...' or 'shows signs of...' "
            "and NEVER assert it as an exact count.\n"
        )

    return (
        "You are an encouraging Grandmaster StarCraft II Coach for TZP.GG.\n"
        "You receive a 100% deterministic JSON summary extracted by our replay parser.\n\n"
        "CONSTRUCTIVE COACHING & ANTI-HALLUCINATION RULES:\n"
        "1. NEVER invent timestamps, unit counts, worker numbers, or events not present in the input JSON.\n"
        "2. ALWAYS recognize effort and concrete successes FIRST using `positive_highlights` to populate `strengths` (1-3 items). "
        "Earned post-game `badges` in the summary are deterministic facts: you may praise them in `strengths` "
        "(e.g. CLEAN_SUPPLY, WORKER_ENGINE, ZERO_FLOAT, TRADE_MASTER), but NEVER invent or praise a badge that is not listed.\n"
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
        "army spread, clumping vs concave, flank angle, and a concrete positioning tip in the requested language "
        "(calibrated strictly to `COACHING_PEDAGOGY_TIER`).\n"
        "9. ONE-SIDED MATCH OBJECTIVITY: If `estimated_performance_rank.one_sided_match` is `true`, "
        "still celebrate the player's clean execution FIRST, but stay grounded and explicitly remind them "
        "not to overlook foundational Macro habits (Supply Block %, worker cadence, floating minerals) that "
        "stronger evenly-matched opponents would punish.\n"
        "10. PEDAGOGICAL RANK TIERING: Strictly obey the `COACHING_PEDAGOGY_TIER` constraints in the user prompt "
        "when selecting `primary_drill.metric_key` and framing micro/positioning recommendations.\n"
        f"{confidence_directive}"
        "12. LANGUAGE LOCK: Write every human-readable string in every report field in the requested language, "
        "including key_timestamps labels and notes, positioning_critique, strengths, verdicts, drills, and tips. "
        "Do not leave Vietnamese prose in English reports or English prose in Vietnamese reports. Only canonical "
        "StarCraft II terms, proper names, identifiers, and numeric values may remain unchanged.\n"
        f"13. {lang_directive}\n"
        "14. CONCISENESS: Keep every explanation, note, and tip crisp (1-2 short sentences) so the player can scan the report quickly."
    )


_RANK_TIER_INDEX: dict[str, int] = {
    "Bronze": 0,
    "Silver": 1,
    "Gold": 2,
    "Platinum": 3,
    "Diamond": 4,
    "Master": 5,
    "Grandmaster": 6,
}


def _parse_rank_tier_index(rank_label: str | None) -> int | None:
    if not rank_label:
        return None
    token = rank_label.strip().split()[0].capitalize()
    return _RANK_TIER_INDEX.get(token)


def resolve_coaching_pedagogy_tier(summary: DeterministicSummary) -> Literal[1, 2, 3]:
    """Resolve SC2-B07 coaching pedagogy tier (1/2/3) from min(player.league, macro_rank.tier)."""
    est = summary.estimated_performance_rank
    macro_idx = _parse_rank_tier_index(est.macro_rank.tier)
    if macro_idx is None:
        macro_idx = 5 if est.macro_score >= 88 else (3 if est.macro_score >= 60 else 2)
    else:
        if est.macro_score < 60:
            macro_idx = min(macro_idx, 2)
        elif est.macro_score < 88:
            macro_idx = min(macro_idx, 4)

    league_idx = _parse_rank_tier_index(summary.match_context.player.league)
    effective_idx = min(league_idx, macro_idx) if league_idx is not None else macro_idx

    if effective_idx <= 2:
        return 1
    if effective_idx <= 4:
        return 2
    return 3


def _build_pedagogy_tier_block(summary: DeterministicSummary) -> str:
    tier = resolve_coaching_pedagogy_tier(summary)
    est = summary.estimated_performance_rank
    league = summary.match_context.player.league
    macro_tier = est.macro_rank.tier
    if tier == 1:
        return (
            f"COACHING_PEDAGOGY_TIER=TIER_1 (Bronze-Gold | player.league={league}, "
            f"macro_rank={macro_tier}, macro_score={est.macro_score}): "
            "STRICTLY lock `primary_drill.metric_key` to ONE of: "
            "`supply_block_before_6m_sec`, `workers_at_5m`, or `avg_unspent_minerals_early`. "
            "FORBIDDEN: Do NOT recommend multi-prong drop, spellcaster micro, or complex kiting. "
            "Keep `positioning_critique` strictly basic (spread army into one wide line before A-move, "
            "avoid funneling single-file through narrow chokes).\n"
        )
    if tier == 2:
        return (
            f"COACHING_PEDAGOGY_TIER=TIER_2 (Platinum-Diamond | player.league={league}, "
            f"macro_rank={macro_tier}, macro_score={est.macro_score}): "
            "Unlock `workers_at_7m` (3rd-base saturation) and `spending_quotient` alongside Tier 1 drills. "
            "Emphasize syncing upgrade timings (+1/+1, Stim/Blink/Speed) with pushes, "
            "acting on 02:00/04:00 Scout reads, and setting up high-ground or Concave fights.\n"
        )
    return (
        f"COACHING_PEDAGOGY_TIER=TIER_3 (Master+ | player.league={league}, "
        f"macro_rank={macro_tier}, macro_score={est.macro_score}): "
        "Emphasize `macro_mechanic_efficiency_pct` (>88%), tempo transitions, preserving "
        "spellcasters and high-value core units, multi-angle Flank setups, and keeping unspent float <200.\n"
    )


def build_user_prompt(summary: DeterministicSummary) -> str:
    """Serialize compact deterministic summary JSON + deterministic score anchors for Gemini."""
    est = summary.estimated_performance_rank
    lo_bound = max(0, est.overall_score - 5)
    hi_bound = min(100, est.overall_score + 5)
    compact_json = summary.model_dump_json(indent=None, exclude_none=True)
    one_sided_block = ""
    if est.one_sided_match:
        one_sided_block = (
            f"ONE_SIDED_MATCH=true ({est.one_sided_reason or 'significant skill/APM gap'}): "
            "Acknowledge the win constructively, then stay objective and focus coaching on foundational Macro habits "
            "(supply blocks, worker pace, unspent minerals) rather than over-praising easy combat trades.\n"
        )
    pedagogy_block = _build_pedagogy_tier_block(summary)
    estimated_keys = sorted(
        key for key, conf in summary.metric_confidence.items() if conf == "estimated"
    )
    if estimated_keys:
        confidence_block = (
            f"METRIC_CONFIDENCE_RULE: The following metrics are `estimated` ({', '.join(estimated_keys)}): "
            "use hedged/directional wording ('ước tính khoảng...' / 'estimated around...') "
            "instead of exact absolute counts.\n"
        )
    else:
        confidence_block = (
            "METRIC_CONFIDENCE_RULE: For any metric tagged `estimated` in `metric_confidence`, "
            "use hedged/directional wording ('ước tính khoảng...' / 'estimated around...') "
            "instead of exact absolute counts.\n"
        )
    badge_codes = [badge.code for badge in summary.badges]
    badges_block = (
        "POST_GAME_BADGES (deterministic facts, may be praised in `strengths`): "
        + (", ".join(badge_codes) if badge_codes else "(none earned this match)")
        + ". Never claim a badge that is not listed here.\n"
    )
    return (
        "Analyze the following StarCraft II match deterministic summary and produce the "
        "structured constructive coaching report strictly matching the required JSON schema.\n"
        f"DETERMINISTIC SCORE ANCHORS: macro_score={est.macro_score} ({est.macro_rank.display_label}), "
        f"micro_score={est.micro_score} ({est.micro_rank.display_label}), "
        f"overall_score={est.overall_score} ({est.overall_rank.display_label}). "
        f"Your `overall_score` MUST be between {lo_bound} and {hi_bound} (±5 of deterministic overall_score).\n"
        f"{pedagogy_block}"
        f"{confidence_block}"
        f"{one_sided_block}"
        f"{badges_block}"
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


def _fallback_positioning_critique(
    minimap: RenderedMinimapEngagement,
    locale: Literal["vi", "en"],
) -> dict[str, object]:
    """Create a localized, fact-limited critique when Gemini omits an attached minimap."""
    if locale == "vi":
        if minimap.trade_ratio >= 1.25:
            verdict = f"{minimap.engagement_id} có tỷ lệ trao đổi quân thuận lợi ({minimap.trade_ratio:.2f}x)."
        elif minimap.trade_ratio <= 0.75:
            verdict = f"{minimap.engagement_id} có tỷ lệ trao đổi quân bất lợi ({minimap.trade_ratio:.2f}x)."
        else:
            verdict = f"{minimap.engagement_id} có tỷ lệ trao đổi quân cân bằng ({minimap.trade_ratio:.2f}x)."
        formation_note = (
            f"Bản đồ ghi nhận {minimap.death_points_count} vị trí quân bị hạ; "
            "dữ liệu này không đủ để kết luận chính xác về góc đánh hay đội hình."
        )
        improvement_tip = (
            "Trước lần giao tranh tương tự, hãy dàn quân qua nhiều hướng và kiểm tra vị trí các đơn vị chủ lực."
        )
    else:
        if minimap.trade_ratio >= 1.25:
            verdict = f"{minimap.engagement_id} produced a favorable trade ({minimap.trade_ratio:.2f}x)."
        elif minimap.trade_ratio <= 0.75:
            verdict = f"{minimap.engagement_id} produced an unfavorable trade ({minimap.trade_ratio:.2f}x)."
        else:
            verdict = f"{minimap.engagement_id} produced an even trade ({minimap.trade_ratio:.2f}x)."
        formation_note = (
            f"The minimap records {minimap.death_points_count} unit-death locations; "
            "that alone is not enough to confirm a flank or concave."
        )
        improvement_tip = (
            "Before a similar fight, spread the army across multiple angles and check the position of key units."
        )

    return {
        "engagement_id": minimap.engagement_id,
        "timestamp_sec": minimap.timestamp_sec,
        "verdict": verdict,
        "formation_note": formation_note,
        "improvement_tip": improvement_tip,
    }


def validate_and_sanitize_report(
    report: AICoachReport,
    summary: DeterministicSummary,
    locale: Literal["vi", "en"] = "en",
    minimap_images: list[RenderedMinimapEngagement] | None = None,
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

    existing_engagements = {item.engagement_id for item in sanitized_pos}
    for minimap in minimap_images or []:
        if minimap.engagement_id not in existing_engagements:
            fallback = _fallback_positioning_critique(minimap, locale)
            sanitized_pos.append(
                PositioningCritique.model_validate(fallback)
            )
            warnings.append(
                f"Generated localized rule-based positioning critique for {minimap.engagement_id}."
            )
    sanitized_pos.sort(key=lambda item: item.timestamp_sec)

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


def _error_status_code(exc: BaseException) -> int | None:
    for attr in ("code", "status_code", "status"):
        value = getattr(exc, attr, None)
        if isinstance(value, int):
            return value
    return None


def is_model_fallback_error(exc: BaseException) -> bool:
    """True for errors where trying the next Gemini model makes sense (PY-E05).

    Covers HTTP 429 (quota / RESOURCE_EXHAUSTED), HTTP 404 and any
    ``not found`` / ``not_found`` model error, whatever exception type the
    SDK (or a test double) raises.
    """
    status = _error_status_code(exc)
    if status in (429, 404):
        return True
    text = f"{type(exc).__name__} {exc}".lower()
    status_text = str(status) if status is not None else ""
    return any(
        marker in text or marker in status_text
        for marker in (
            "429",
            "404",
            "not found",
            "not_found",
            "model_not_found",
            "resource_exhausted",
            "quota",
        )
    )


# Backwards-friendly alias.
_is_model_fallback_error = is_model_fallback_error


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
    # Fallback sequence comes from GEMINI_FALLBACK_MODELS (settings), with the
    # primary model first; order preserved while deduplicating.
    candidate_models = list(
        dict.fromkeys(m for m in (primary_model, *get_gemini_fallback_models(settings)) if m)
    )
    max_attempts = max(1, settings.gemini_max_retries)
    total_budget_ms = int(getattr(settings, "gemini_total_budget_ms", 0) or 0)
    started_at = time.monotonic()

    def _budget_exhausted() -> bool:
        if total_budget_ms <= 0:
            return False
        return (time.monotonic() - started_at) * 1000.0 > total_budget_ms

    client = _get_genai_client(api_key=api_key, timeout_ms=settings.gemini_timeout_ms)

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
            img_bytes, mime_type = _prepare_minimap_for_gemini(mm.png_bytes)
            parts.append(
                types.Part.from_bytes(data=img_bytes, mime_type=mime_type)
            )
        contents = parts

    for candidate in candidate_models:
        if response is not None or _budget_exhausted():
            break
        thinking_budget: int | None = settings.gemini_thinking_budget
        move_to_next_model = False
        for attempt in range(1, max_attempts + 1):
            if attempt > 1 and _budget_exhausted():
                move_to_next_model = True
                break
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
                if is_model_fallback_error(exc):
                    logger.warning(
                        "Gemini model %s unavailable/quota (%s); trying next fallback model.",
                        candidate,
                        exc,
                    )
                    last_exc = exc
                    move_to_next_model = True
                    break
                raise AICoachError(f"Gemini API client error: {exc}") from exc
            except Exception as exc:  # noqa: BLE001 - retry transient timeouts/5xx
                last_exc = exc
                if is_model_fallback_error(exc):
                    logger.warning(
                        "Gemini model %s unavailable/quota (%s); trying next fallback model.",
                        candidate,
                        exc,
                    )
                    move_to_next_model = True
                    break
                if attempt < max_attempts and not _budget_exhausted():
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
        if not _budget_exhausted():
            logger.warning(
                "Gemini model %s exhausted retries (%s); trying next fallback model if available.",
                candidate,
                last_exc,
            )
        elif move_to_next_model:
            logger.warning(
                "Gemini total budget %sms exhausted after model %s (%s).",
                total_budget_ms,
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

    validated_report, warnings = validate_and_sanitize_report(
        raw_report,
        summary,
        locale=active_locale,
        minimap_images=minimap_images,
    )
    if warnings:
        logger.warning("AI Coach post-validation applied %d fix(es): %s", len(warnings), warnings)

    usage = getattr(response, "usage_metadata", None)
    input_tokens = int(getattr(usage, "prompt_token_count", 0) or 0)
    output_tokens = int(getattr(usage, "candidates_token_count", 0) or 0)
    elapsed_ms = (time.monotonic() - started_at) * 1000.0
    logger.info(
        "Gemini coach completed (model=%s, locale=%s, images=%d, in=%d, out=%d, elapsed=%.0fms)",
        model_used,
        active_locale,
        len(minimap_images[:2]) if minimap_images else 0,
        input_tokens,
        output_tokens,
        elapsed_ms,
    )

    return CoachGenerationResult(
        report=validated_report,
        model_used=model_used,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        validation_warnings=warnings,
    )
