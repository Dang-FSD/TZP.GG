"""Edge-case tests for PY-E01..PY-E08 + PY-L01/PY-L02 (Verification Plan).

Covers: trade_ratio capped at 9.99 when the player lost 0 army value,
opponent APM = 0 (AFK) vs both APM = 0 (s2protocol), 60-65s / Tie / empty
timeline matches, zephyrus NOT_1V1 fall-through, zephyrus APM = 0 before
00:20, bilingual one_sided_reason, stable location codes + localized labels,
the real death_points_count in /internal/coach, 429/404 Gemini model fallback
with total budget, and the run_minimap flag / threadpool parse endpoint.
"""

from __future__ import annotations

import base64
import math
import sys
import time
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors

from app.ai.coach import (
    AICoachError,
    CoachGenerationResult,
    build_user_prompt,
    generate_ai_coach_report,
)
from app.analytics.benchmark_loader import detect_one_sided_match, estimate_performance_rank
from app.analytics.pipeline import build_deterministic_summary
from app.analytics.snowball_tracer import safe_trade_ratio as snowball_safe_trade_ratio
from app.analytics.snowball_tracer import trace_snowball_causes
from app.config import Settings
from app.core.extractor import infer_location_hint, location_hint_label, safe_trade_ratio
from app.core.parser_adapter import (
    ReplayParseError,
    _parse_with_zephyrus,
    parse_sc2_replay,
)
from app.main import app
from app.schemas.telemetry import (
    ParsedReplayData,
    PlayerTelemetry,
    SupplyBlockInterval,
    TelemetryPoint,
    UnitDeathRecord,
)
from app.vision.minimap_renderer import render_engagement_minimaps, render_single_engagement_png
from tests.test_ai_coach_and_api import _sample_ai_report
from tests.test_pipeline import _make_sample_tvz_macro_replay

SECRET_HEADERS = {"X-Internal-Secret": "dev-internal-secret-change-me"}
TINY_PNG_B64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII="
)


def _player(
    slot: int,
    name: str,
    *,
    apm: float = 150.0,
    sq: int = 80,
    result: str = "Win",
    timeline: list[TelemetryPoint] | None = None,
    supply_blocks: list[SupplyBlockInterval] | None = None,
) -> PlayerTelemetry:
    if timeline is None:
        timeline = [
            TelemetryPoint(sec=60, workers=18, unspent_minerals=180, army_value_minerals=0),
            TelemetryPoint(sec=300, workers=40, unspent_minerals=220, army_value_minerals=900),
            TelemetryPoint(sec=420, workers=52, unspent_minerals=300, army_value_minerals=1800),
            TelemetryPoint(sec=540, workers=58, unspent_minerals=340, army_value_minerals=2400),
        ]
    return PlayerTelemetry(
        slot_id=1 if slot == 1 else 2,
        name=name,
        race="Terran",
        result=result,  # type: ignore[arg-type]
        apm=apm,
        spending_quotient=sq,
        timeline=timeline,
        supply_blocks=supply_blocks or [],
    )


def _minimal_replay(
    *,
    duration_sec: int = 62,
    result_p1: str = "Tie",
    timeline_p1: list[TelemetryPoint] | None = None,
    timeline_p2: list[TelemetryPoint] | None = None,
) -> ParsedReplayData:
    p1 = _player(
        1,
        "Shorty",
        apm=90.0,
        sq=55,
        result=result_p1,
        timeline=timeline_p1 if timeline_p1 is not None else [
            TelemetryPoint(sec=0, workers=12, supply_used=12, supply_cap=15),
            TelemetryPoint(sec=60, workers=16, supply_used=15, supply_cap=23),
        ],
    )
    p2 = _player(
        2,
        "Rival",
        apm=85.0,
        sq=52,
        result="Tie" if result_p1 == "Tie" else "Loss",
        timeline=timeline_p2 if timeline_p2 is not None else [
            TelemetryPoint(sec=0, workers=12, supply_used=12, supply_cap=15),
            TelemetryPoint(sec=60, workers=15, supply_used=14, supply_cap=23),
        ],
    )
    return ParsedReplayData(
        replay_hash="c" * 64,
        parser_engine="synthetic",
        map_name="Short LE",
        duration_sec=duration_sec,
        matchup="TvT",
        players={1: p1, 2: p2},
        unit_deaths=[],
    )


def _assert_overall_formula_and_finite(summary) -> None:
    perf = getattr(summary, "estimated_performance_rank", summary)
    assert perf.overall_score == round((perf.macro_score + perf.micro_score) / 2)
    for value in (
        perf.overall_score,
        perf.macro_score,
        perf.micro_score,
        perf.confidence,
        perf.score_index,
    ):
        assert math.isfinite(float(value))


# ---------------------------------------------------------------------------
# PY-E02: safe_trade_ratio
# ---------------------------------------------------------------------------

def test_safe_trade_ratio_caps_flawless_trade_at_9_99():
    assert snowball_safe_trade_ratio is safe_trade_ratio
    assert safe_trade_ratio(1500, 0) == 9.99
    assert safe_trade_ratio(1200, 0) == 9.99
    assert safe_trade_ratio(20_000, 1000) == 9.99
    assert safe_trade_ratio(300, 100) == 3.0
    assert safe_trade_ratio(450, 1000) == 0.45
    assert safe_trade_ratio(0, 0) == 0.0
    assert safe_trade_ratio(0, 500) == 0.0


def test_trace_engagement_with_zero_player_losses_is_capped_and_finite():
    replay = _make_sample_tvz_macro_replay()
    replay.unit_deaths = [
        UnitDeathRecord(
            sec=400, owner_slot=2, unit_name="Marine", mineral_cost=100, gas_cost=0, x=50, y=50
        )
        for _ in range(15)
    ]
    snowball = trace_snowball_causes(
        player=replay.players[1],
        opponent=replay.players[2],
        archetype_category="macro",
        unit_deaths=replay.unit_deaths,
    )
    assert len(snowball.major_engagements) == 1
    eng = snowball.major_engagements[0]
    assert eng.player_lost_value == 0
    assert eng.opponent_lost_value == 1500
    assert eng.trade_ratio == 9.99

    summary = build_deterministic_summary(replay, perspective_slot=1)
    _assert_overall_formula_and_finite(summary)
    assert summary.estimated_performance_rank.micro_score <= 100


# ---------------------------------------------------------------------------
# PY-E03 / PY-L01: one-sided detection incl. opponent APM = 0
# ---------------------------------------------------------------------------

def test_opponent_apm_zero_flags_one_sided_but_both_zero_does_not():
    player = _player(1, "Me", apm=130.0)
    afk = _player(2, "AFK", apm=0.0, result="Loss")
    silent = _player(2, "Silent", apm=0.0, result="Loss")

    flagged, vi, en = detect_one_sided_match(player, afk, [])
    assert flagged is True
    assert vi is not None and "0 APM" in vi
    assert en is not None and "0 APM" in en

    # s2protocol records no APM for anyone -> never one-sided.
    both_zero_player = _player(1, "Me", apm=0.0)
    assert detect_one_sided_match(both_zero_player, silent, []) == (False, None, None)
    assert detect_one_sided_match(player, None, []) == (False, None, None)

    est_vi = estimate_performance_rank(
        player=player, duration_sec=540, archetype_category="macro",
        engagements=[], locale="vi", opponent=afk,
    )
    est_en = estimate_performance_rank(
        player=player, duration_sec=540, archetype_category="macro",
        engagements=[], locale="en", opponent=afk,
    )
    assert est_vi.one_sided_match is True
    assert est_vi.one_sided_reason_vi is not None and "AFK" in est_vi.one_sided_reason_vi
    assert est_vi.one_sided_reason_en is not None and "AFK" in est_vi.one_sided_reason_en
    assert est_vi.one_sided_reason == est_vi.one_sided_reason_vi
    assert est_en.one_sided_reason == est_en.one_sided_reason_en
    assert est_vi.one_sided_reason_vi != est_vi.one_sided_reason_en
    _assert_overall_formula_and_finite(est_vi)  # type: ignore[arg-type]

    est_even = estimate_performance_rank(
        player=both_zero_player, duration_sec=540, archetype_category="macro",
        engagements=[], locale="en", opponent=silent,
    )
    assert est_even.one_sided_match is False
    assert est_even.one_sided_reason_vi is None
    assert est_even.one_sided_reason_en is None


# ---------------------------------------------------------------------------
# PY-E08: short match, Tie, empty timeline
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("duration_sec", [60, 62, 65])
def test_short_match_60_to_65s_never_breaks_or_nans(duration_sec: int):
    replay = _minimal_replay(duration_sec=duration_sec)
    for locale in ("vi", "en"):
        summary = build_deterministic_summary(replay, perspective_slot=1, locale=locale)
        _assert_overall_formula_and_finite(summary)


def test_tie_result_and_empty_timeline_never_break_or_nan():
    replay = _minimal_replay(duration_sec=62, timeline_p1=[], timeline_p2=[])
    for slot in (1, 2):
        summary = build_deterministic_summary(replay, perspective_slot=slot, locale="vi")
        _assert_overall_formula_and_finite(summary)
        assert summary.layer3_snowball_analysis.major_engagements == []
    assert replay.players[1].result == "Tie"


# ---------------------------------------------------------------------------
# PY-E01: NOT_1V1 fall-through / TOO_SHORT immediate
# ---------------------------------------------------------------------------

def test_zephyrus_not_1v1_falls_through_to_sc2reader(tmp_path):
    dummy = tmp_path / "vs_ai.SC2Replay"
    dummy.write_bytes(b"MPQ\x1a" + b"\x00" * 1024)
    expected = _make_sample_tvz_macro_replay()
    expected.parser_engine = "sc2reader"

    with (
        patch(
            "app.core.parser_adapter._parse_with_zephyrus",
            side_effect=ReplayParseError("NOT_1V1", "only 1 human player"),
        ),
        patch(
            "app.core.parser_adapter._parse_with_sc2reader", return_value=expected
        ) as mock_sc2reader,
        patch("app.core.parser_adapter._parse_with_s2protocol") as mock_s2p,
    ):
        result = parse_sc2_replay(dummy)

    assert mock_sc2reader.called
    assert not mock_s2p.called
    assert result.parser_engine == "sc2reader"


def test_too_short_still_raises_immediately_and_all_not_1v1(tmp_path):
    dummy = tmp_path / "short.SC2Replay"
    dummy.write_bytes(b"MPQ\x1a" + b"\x00" * 1024)

    with (
        patch(
            "app.core.parser_adapter._parse_with_zephyrus",
            side_effect=ReplayParseError("TOO_SHORT", "30s replay"),
        ),
        patch("app.core.parser_adapter._parse_with_sc2reader") as mock_sc2reader,
        pytest.raises(ReplayParseError) as exc_info,
    ):
        parse_sc2_replay(dummy)
    assert exc_info.value.code == "TOO_SHORT"
    assert not mock_sc2reader.called

    not_1v1 = ReplayParseError("NOT_1V1", "not a 1v1")
    with (
        patch("app.core.parser_adapter._parse_with_zephyrus", side_effect=not_1v1),
        patch("app.core.parser_adapter._parse_with_sc2reader", side_effect=not_1v1),
        patch("app.core.parser_adapter._parse_with_s2protocol", side_effect=not_1v1),
        pytest.raises(ReplayParseError) as exc_info,
    ):
        parse_sc2_replay(dummy)
    assert exc_info.value.code == "NOT_1V1"


# ---------------------------------------------------------------------------
# PY-E04: zephyrus timeline APM is 0 before 00:20
# ---------------------------------------------------------------------------

def test_zephyrus_timeline_apm_zero_before_20s(tmp_path, monkeypatch):
    def _state(apm: float) -> dict:
        return {
            "workers_active": 12,
            "unspent_resources": {"minerals": 100, "gas": 0},
            "resource_collection_rate": {"minerals": 500.0, "gas": 100.0},
            "army_value": {"minerals": 0, "gas": 0},
            "supply": 12,
            "supply_cap": 15,
            "apm": apm,
            "bases": 1,
        }

    class _FakePlayer:
        def __init__(self, name: str) -> None:
            self.name = name
            self.race = "Terran"
            self.mmr = None
            self.objects: dict = {}
            self.supply_blocks: list = []

    fake_replay = SimpleNamespace(
        players={1: _FakePlayer("One"), 2: _FakePlayer("Two")},
        metadata={"game_length": 600, "winner": 1, "map": "Fake LE"},
        summary={},
        timeline=[{1: _state(200.0), 2: _state(180.0)} for _ in range(8)],
    )
    monkeypatch.setitem(
        sys.modules,
        "zephyrus_sc2_parser",
        SimpleNamespace(parse_replay=lambda path, local=True: fake_replay),
    )

    parsed = _parse_with_zephyrus(tmp_path / "fake.SC2Replay", "a" * 64)
    apm_by_sec = {pt.sec: pt.apm for pt in parsed.players[1].timeline}
    assert apm_by_sec[0] == 0.0
    assert apm_by_sec[10] == 0.0
    assert apm_by_sec[20] == 200.0


# ---------------------------------------------------------------------------
# PY-L02: stable location codes + localized labels
# ---------------------------------------------------------------------------

def test_location_hint_stable_codes_and_localized_labels():
    assert infer_location_hint([(20.0, 180.0)]) == "TOP_LEFT"
    assert infer_location_hint([(180.0, 20.0)]) == "BOTTOM_RIGHT"
    assert infer_location_hint([(100.0, 100.0)]) == "CENTER"
    assert infer_location_hint([]) == "UNKNOWN"

    vi_label = location_hint_label("TOP_LEFT", "vi")
    en_label = location_hint_label("TOP_LEFT", "en")
    assert "trên" in vi_label and "trái" in vi_label
    assert en_label == "Top-left map"
    assert location_hint_label("CENTER", "vi") == "Trung tâm bản đồ"
    assert location_hint_label("CENTER", "en") == "Center map"
    assert location_hint_label("Bottom-Left Map", "en") == "Bottom-left map"
    assert infer_location_hint([(20.0, 180.0)], locale="vi") == vi_label

    player = _player(1, "Me")
    opponent = _player(2, "Rival", result="Loss")
    deaths = [
        *[UnitDeathRecord(sec=400, owner_slot=1, unit_name="Marine", mineral_cost=100, gas_cost=0, x=20, y=180) for _ in range(5)],
        *[UnitDeathRecord(sec=402, owner_slot=2, unit_name="Marine", mineral_cost=100, gas_cost=0, x=22, y=182) for _ in range(10)],
    ]
    for locale, needle in (("vi", "trên"), ("en", "Top-left")):
        eng = trace_snowball_causes(
            player=player, opponent=opponent, archetype_category="macro",
            unit_deaths=deaths, locale=locale,
        ).major_engagements[0]
        assert eng.location_hint == "TOP_LEFT"
        assert eng.location_hint_label is not None and needle in eng.location_hint_label


def test_minimap_render_localizes_on_image_text_by_locale():
    replay = _make_sample_tvz_macro_replay()
    summary = build_deterministic_summary(replay, perspective_slot=1, locale="vi")
    eng = summary.layer3_snowball_analysis.major_engagements[0]
    rendered = {}
    for locale in ("vi", "en"):
        mm = render_single_engagement_png(
            map_name="Alcyone LE",
            player_name="KuroSC2",
            opponent_name="ZerglingRush",
            engagement=eng,
            deaths=[],
            all_deaths=replay.unit_deaths,
            perspective_slot=1,
            locale=locale,
        )
        assert mm.png_bytes.startswith(b"\x89PNG\r\n\x1a\n")
        assert mm.death_points_count >= 1
        rendered[locale] = mm.png_bytes
    assert rendered["vi"] != rendered["en"]

    # The batch renderer threads locale through as well.
    assert render_engagement_minimaps(replay, summary, 1, locale="vi")


# ---------------------------------------------------------------------------
# PY-E06: real death_points_count through /internal/coach
# ---------------------------------------------------------------------------

def test_internal_coach_passes_real_death_points_count():
    summary = build_deterministic_summary(_make_sample_tvz_macro_replay(), perspective_slot=1)
    captured: dict = {}

    def _fake_generate(**kwargs):
        captured.update(kwargs)
        return CoachGenerationResult(
            report=_sample_ai_report(), model_used="fake-model",
            input_tokens=1, output_tokens=1, validation_warnings=[],
        )

    payload = {
        "summary": summary.model_dump(mode="json"),
        "locale": "en",
        "minimap_images": [{
            "engagement_id": "E1",
            "timestamp_sec": 400,
            "end_sec": 430,
            "png_base64": TINY_PNG_B64,
            "trade_ratio": 1.5,
            "player_lost_value": 500,
            "opponent_lost_value": 750,
            "top_units_lost": ["Marine x2"],
            "location_hint": "CENTER",
            "death_points_count": 7,
        }],
    }
    with patch("app.main.generate_ai_coach_report", side_effect=_fake_generate):
        resp = TestClient(app).post("/internal/coach", headers=SECRET_HEADERS, json=payload)

    assert resp.status_code == 200
    assert captured["minimap_images"][0].death_points_count == 7


# ---------------------------------------------------------------------------
# PY-E05: Gemini 429/404/not-found -> next fallback model; total budget
# ---------------------------------------------------------------------------

def _settings(**overrides) -> Settings:
    base = {
        "gemini_api_key": "test-key",
        "gemini_model": "primary-model",
        "gemini_fallback_models": ["fallback-model", "last-model"],
        "gemini_max_retries": 2,
        "gemini_total_budget_ms": 40_000,
        "gemini_thinking_budget": 0,
        "gemini_timeout_ms": 30_000,
    }
    base.update(overrides)
    return Settings(**base)


def _fake_gemini_client(calls: list[str], failing):
    def _generate(model=None, contents=None, config=None):
        calls.append(model)
        outcome = failing(model)
        if outcome is not None:
            raise outcome
        return SimpleNamespace(
            parsed=_sample_ai_report(),
            text=None,
            usage_metadata=SimpleNamespace(prompt_token_count=3, candidates_token_count=4),
        )

    return SimpleNamespace(models=SimpleNamespace(generate_content=_generate))


def _run_coach(settings: Settings, fake_client):
    summary = build_deterministic_summary(_make_sample_tvz_macro_replay(), perspective_slot=1)
    with (
        patch("app.ai.coach.get_settings", return_value=settings),
        patch("app.ai.coach.genai.Client", return_value=fake_client),
    ):
        return generate_ai_coach_report(summary, locale="en")


def test_gemini_429_client_error_falls_back_to_next_model():
    calls: list[str] = []
    fake = _fake_gemini_client(
        calls,
        lambda model: genai_errors.ClientError(429, "quota exceeded")
        if model == "primary-model" else None,
    )
    result = _run_coach(_settings(), fake)
    assert calls == ["primary-model", "fallback-model"]
    assert result.model_used == "fallback-model"


def test_gemini_404_not_found_falls_back_to_next_model():
    calls: list[str] = []
    fake = _fake_gemini_client(
        calls,
        lambda model: RuntimeError("404 model not found: primary-model")
        if model == "primary-model" else None,
    )
    result = _run_coach(_settings(), fake)
    assert calls == ["primary-model", "fallback-model"]
    assert result.model_used == "fallback-model"


def test_gemini_total_budget_stops_fallback_after_expiry():
    calls: list[str] = []

    def _slow_429(model):
        if model == "primary-model":
            time.sleep(0.02)
            return genai_errors.ClientError(429, "quota exceeded")
        return None

    fake = _fake_gemini_client(calls, _slow_429)
    with pytest.raises(AICoachError):
        _run_coach(_settings(gemini_total_budget_ms=1), fake)
    assert calls == ["primary-model"]


def test_badges_appear_in_gemini_prompt():
    from app.schemas.summary import MatchBadge

    summary = build_deterministic_summary(_make_sample_tvz_macro_replay(), perspective_slot=1)
    summary.badges = [MatchBadge(code="CLEAN_SUPPLY", value=0.0)]
    prompt = build_user_prompt(summary)
    assert "POST_GAME_BADGES" in prompt
    assert "CLEAN_SUPPLY" in prompt
    # base64 sanity used by the death_points_count payload above
    assert base64.b64decode(TINY_PNG_B64).startswith(b"\x89PNG")


# ---------------------------------------------------------------------------
# PY-E07 + run_minimap: threadpool parse endpoint
# ---------------------------------------------------------------------------

def test_internal_parse_run_minimap_false_skips_render():
    client = TestClient(app)
    headers = SECRET_HEADERS
    files = {"file": ("match.SC2Replay", b"x" * 600, "application/octet-stream")}
    expected = _make_sample_tvz_macro_replay()

    with (
        patch("app.main.parse_sc2_replay", return_value=expected),
        patch("app.main.render_engagement_minimaps", return_value=[]) as mock_render,
    ):
        resp = client.post(
            "/internal/parse", headers=headers, files=files,
            data={"run_minimap": "false", "locale": "en"},
        )
    assert resp.status_code == 200
    mock_render.assert_not_called()
    assert resp.json()["minimap_images"] == []

    with (
        patch("app.main.parse_sc2_replay", return_value=expected),
        patch("app.main.render_engagement_minimaps", return_value=[]) as mock_render,
    ):
        resp = client.post(
            "/internal/parse", headers=headers,
            files={"file": ("match.SC2Replay", b"x" * 600, "application/octet-stream")},
            data={"locale": "en"},
        )
    assert resp.status_code == 200
    mock_render.assert_called_once()
