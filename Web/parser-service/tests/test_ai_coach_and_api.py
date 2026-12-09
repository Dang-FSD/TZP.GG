"""Tests for Anti-Hallucination Post-Validator, Constructive Coaching & FastAPI endpoints."""

from unittest.mock import patch

from fastapi.testclient import TestClient

from app.ai.coach import (
    CoachGenerationResult,
    _build_generate_config,
    build_system_instruction,
    validate_and_sanitize_report,
)
from app.analytics.pipeline import build_deterministic_summary
from app.main import app
from app.schemas.ai_report import (
    AICoachReport,
    ArchetypeEvaluation,
    KeyStrength,
    KeyTimestampNote,
    PillarScores,
    PrimaryDrill,
    RootCauseLink,
)
from tests.test_pipeline import _make_sample_tvz_macro_replay


def _sample_ai_report(fault_id: str = "F1", bad_ts: int = 165) -> AICoachReport:
    return AICoachReport(
        overall_grade="B",
        overall_score=74,
        headline_verdict="Solid opening structure with 1-1-1 Reaper Expand; tightening early supply and SCV cadence will unlock a much sharper mid-game push.",
        strengths=[
            KeyStrength(
                title="Structured 1-1-1 Opening Transition",
                metric_or_timestamp="01:46 Natural CC",
                encouragement_note="Great discipline hitting your Natural Command Center and tech buildings in sequence.",
            )
        ],
        archetype_evaluation=ArchetypeEvaluation(
            detected_style="1-1-1 Reaper Fast Expand",
            execution_fit="Delayed",
            summary="Opening structure order was standard, with room to smooth Starport timing.",
        ),
        pillar_scores=PillarScores(
            macro_economy=65,
            supply_management=62,
            spending_efficiency=70,
            engagements=68,
        ),
        root_cause_chain=[
            RootCauseLink(
                linked_fault_id=fault_id,
                timestamp_sec=bad_ts,
                cause="Supply blocked for 24s at 02:45.",
                snowball_effect="Delayed Starport and Medivac timing before the 06:52 engagement.",
                fix_action="Assign one SCV to build continuous Supply Depots starting at 28 supply.",
            )
        ],
        key_timestamps=[
            KeyTimestampNote(
                timestamp_sec=bad_ts,
                label="Supply block pauses early production",
                category="supply",
                severity="warning",
                note="24s supply block at 02:45 stalled Barracks & Starport.",
            ),
            KeyTimestampNote(
                timestamp_sec=412,
                label="Key mid-game engagement on creep",
                category="micro",
                severity="warning",
                note="Lost 16 Marines, 1 Medivac, 1 Tank; pre-splitting will improve trades.",
            ),
        ],
        primary_drill=PrimaryDrill(
            title="Zero Supply Blocks Before 06:00",
            metric_key="supply_block_before_6m_sec",
            target_value=15.0,
            how_to_practice="Keep 1 dedicated SCV building Supply Depots nonstop from 02:00 to 06:00.",
            next_games_goal="Keep pre-6:00 supply block under 15s in 3 consecutive TvZ games.",
        ),
        secondary_tips=["Check CC worker queue immediately after Reaper micro."],
    )


def test_constructive_prompt_and_fast_thinking_budget():
    vi_prompt = build_system_instruction("vi")
    en_prompt = build_system_instruction("en")
    assert "positive_highlights" in vi_prompt
    assert "nghiêm trọng" in vi_prompt  # explicitly listed as banned harsh language
    assert "positive_highlights" in en_prompt

    cfg = _build_generate_config(locale="vi", thinking_budget=0)
    assert cfg.thinking_config is not None
    assert cfg.thinking_config.thinking_budget == 0


def test_post_validator_catches_hallucinated_fault_id_and_timestamps():
    summary = build_deterministic_summary(_make_sample_tvz_macro_replay(), perspective_slot=1)
    assert len(summary.positive_highlights) >= 1

    hallucinated = _sample_ai_report(fault_id="F99_FAKE", bad_ts=9999)
    sanitized, warnings = validate_and_sanitize_report(hallucinated, summary)

    assert len(warnings) >= 2
    assert sanitized.root_cause_chain[0].linked_fault_id == "F1"
    assert sanitized.root_cause_chain[0].timestamp_sec == 165
    assert all(n.timestamp_sec <= 640 for n in sanitized.key_timestamps)
    assert sanitized.key_timestamps[0].timestamp_sec <= sanitized.key_timestamps[1].timestamp_sec
    # AI overall_score must be locked within ±5 points of deterministic overall_score
    det_overall = summary.estimated_performance_rank.overall_score
    assert abs(sanitized.overall_score - det_overall) <= 5

    # Drill target sync: mismatched goal text (e.g. "45" when target_value is 51) is corrected
    mismatched_drill = hallucinated.model_copy(
        update={
            "primary_drill": PrimaryDrill(
                title="Smooth Worker Production",
                metric_key="workers_at_5m",
                target_value=51.0,
                how_to_practice="Never pause SCV queue.",
                next_games_goal="Đạt ít nhất 45 dân ở phút 05:00 trong 3 trận tiếp theo.",
            )
        }
    )
    synced_report, sync_warnings = validate_and_sanitize_report(mismatched_drill, summary)
    assert "51" in synced_report.primary_drill.next_games_goal
    assert "45" not in synced_report.primary_drill.next_games_goal
    assert any("next_games_goal" in w for w in sync_warnings)


def test_fastapi_health_and_internal_auth_and_coach():
    client = TestClient(app)

    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["latest_s2protocol"].startswith("protocol")

    summary = build_deterministic_summary(_make_sample_tvz_macro_replay(), perspective_slot=1)

    unauth = client.post(
        "/internal/coach",
        json={"summary": summary.model_dump(mode="json"), "locale": "vi"},
    )
    assert unauth.status_code == 401

    mock_result = CoachGenerationResult(
        report=_sample_ai_report(),
        model_used="gemini-2.5-flash",
        input_tokens=1420,
        output_tokens=480,
        validation_warnings=[],
    )
    with patch("app.main.generate_ai_coach_report", return_value=mock_result):
        ok = client.post(
            "/internal/coach",
            headers={"X-Internal-Secret": "dev-internal-secret-change-me"},
            json={"summary": summary.model_dump(mode="json"), "locale": "vi"},
        )
    assert ok.status_code == 200
    data = ok.json()
    assert data["ai_report"]["overall_grade"] == "B"
    assert len(data["ai_report"]["strengths"]) == 1
    assert data["input_tokens"] == 1420

    bad_ext = client.post(
        "/internal/parse",
        headers={"X-Internal-Secret": "dev-internal-secret-change-me"},
        files={"file": ("notes.txt", b"hello" * 200, "text/plain")},
    )
    assert bad_ext.status_code == 400
