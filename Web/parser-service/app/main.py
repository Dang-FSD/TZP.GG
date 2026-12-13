"""FastAPI entrypoint for the TZP.GG Replay Parser & AI Coach Microservice."""

from __future__ import annotations

import base64
import binascii
import logging
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.ai.coach import AICoachError, generate_ai_coach_report
from app.analytics.pipeline import build_deterministic_summary
from app.config import get_settings
from app.core.parser_adapter import (
    ReplayParseError,
    parse_sc2_replay,
    resolve_perspective_slot,
)
from app.core.protocol_patcher import install_protocol_patches
from app.schemas.ai_report import AICoachReport
from app.schemas.summary import DeterministicSummary
from app.schemas.telemetry import ParsedReplayData
from app.vision.minimap_renderer import RenderedMinimapEngagement, render_engagement_minimaps


@asynccontextmanager
async def lifespan(_: FastAPI):
    install_protocol_patches()
    yield


app = FastAPI(
    title="TZP.GG Parser & AI Coach Service",
    version="0.1.0",
    lifespan=lifespan,
)


def verify_internal_secret(x_internal_secret: str | None = Header(default=None)) -> None:
    expected = get_settings().internal_api_secret
    if expected and x_internal_secret != expected:
        raise HTTPException(status_code=401, detail="Invalid X-Internal-Secret header.")


class HealthResponse(BaseModel):
    status: str
    parser_version: str
    prompt_version: str
    latest_s2protocol: str
    gemini_configured: bool


class MinimapImagePayload(BaseModel):
    engagement_id: str
    timestamp_sec: int
    end_sec: int
    png_base64: str
    trade_ratio: float
    player_lost_value: int
    opponent_lost_value: int
    top_units_lost: list[str]
    location_hint: str
    # Real number of unit-death points rendered on this minimap (PY-E06);
    # older callers that omit it keep parsing via the default.
    death_points_count: int = Field(default=0, ge=0)


class CoachRequest(BaseModel):
    summary: DeterministicSummary
    locale: Literal["vi", "en"] = "en"
    model: str | None = None
    minimap_images: list[MinimapImagePayload] = []


class CoachResponse(BaseModel):
    ai_report: AICoachReport
    model_used: str
    input_tokens: int
    output_tokens: int
    validation_warnings: list[str]


class ParseAndAnalyzeResponse(BaseModel):
    parsed: ParsedReplayData
    perspective_slot_used: Literal[1, 2]
    locale: Literal["vi", "en"]
    summary: DeterministicSummary
    summary_size_bytes: int
    minimap_images: list[MinimapImagePayload] = []
    coach: CoachResponse | None = None


@app.get("/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    install_protocol_patches()
    import s2protocol.versions as s2_versions

    settings = get_settings()
    latest_proto = s2_versions.latest().__name__
    gemini_ready = bool(
        settings.gemini_api_key and settings.gemini_api_key != "your_gemini_api_key_here"
    )
    return HealthResponse(
        status="ok",
        parser_version=settings.parser_version,
        prompt_version=settings.prompt_version,
        latest_s2protocol=latest_proto,
        gemini_configured=gemini_ready,
    )


@app.post(
    "/internal/parse",
    response_model=ParseAndAnalyzeResponse,
    dependencies=[Depends(verify_internal_secret)],
)
async def internal_parse_replay(
    file: Annotated[UploadFile, File(...)],
    perspective_slot: Annotated[int, Form(ge=1, le=2)] = 1,
    player_name: Annotated[str | None, Form()] = None,
    target_league: Annotated[str | None, Form()] = None,
    run_ai: Annotated[bool, Form()] = False,
    locale: Annotated[Literal["vi", "en"], Form()] = "en",
    run_minimap: Annotated[bool, Form()] = True,
) -> ParseAndAnalyzeResponse:
    """Decode an uploaded `.SC2Replay` file, run 3-layer analysis, and optionally call Gemini."""
    slot_choice: Literal[1, 2] = 1 if perspective_slot == 1 else 2
    if not file.filename or not file.filename.lower().endswith(".sc2replay"):
        raise HTTPException(status_code=400, detail="File must have .SC2Replay extension.")

    raw_bytes = await file.read()
    if len(raw_bytes) < 512:
        raise HTTPException(status_code=400, detail="Uploaded replay file is empty or truncated.")

    with tempfile.NamedTemporaryFile(suffix=".SC2Replay", delete=False) as tmp:
        tmp.write(raw_bytes)
        tmp_path = Path(tmp.name)

    try:
        # Blocking parse/render/Gemini must never stall the event loop (PY-E07).
        parsed = await run_in_threadpool(parse_sc2_replay, tmp_path)
        active_slot = resolve_perspective_slot(
            parsed=parsed,
            player_name=player_name,
            slot=slot_choice,
        )
    except ReplayParseError as exc:
        raise HTTPException(
            status_code=422,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    finally:
        tmp_path.unlink(missing_ok=True)

    summary = await run_in_threadpool(
        build_deterministic_summary,
        parsed=parsed,
        perspective_slot=active_slot,
        target_league_override=target_league,
        locale=locale,
    )
    summary_bytes = len(summary.model_dump_json().encode("utf-8"))

    # Phase 4: Render 2D Tactical Minimap PNGs for top 1-2 major engagements.
    # Skipped entirely when the caller only needs the deterministic summary
    # (e.g. re-localizing an existing analysis).
    rendered_minimaps: list[RenderedMinimapEngagement] = []
    if run_minimap:
        rendered_minimaps = await run_in_threadpool(
            render_engagement_minimaps,
            parsed=parsed,
            summary=summary,
            perspective_slot=active_slot,
            max_engagements=2,
            locale=locale,
        )
    minimap_payloads = [
        MinimapImagePayload(
            engagement_id=mm.engagement_id,
            timestamp_sec=mm.timestamp_sec,
            end_sec=mm.end_sec,
            png_base64=mm.png_base64,
            trade_ratio=mm.trade_ratio,
            player_lost_value=mm.player_lost_value,
            opponent_lost_value=mm.opponent_lost_value,
            top_units_lost=mm.top_units_lost,
            location_hint=mm.location_hint,
            death_points_count=mm.death_points_count,
        )
        for mm in rendered_minimaps
    ]

    coach_resp: CoachResponse | None = None
    if run_ai:
        try:
            res = await run_in_threadpool(
                generate_ai_coach_report,
                summary=summary,
                locale=locale,
                minimap_images=rendered_minimaps,
            )
            coach_resp = CoachResponse(
                ai_report=res.report,
                model_used=res.model_used,
                input_tokens=res.input_tokens,
                output_tokens=res.output_tokens,
                validation_warnings=res.validation_warnings,
            )
        except AICoachError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    return ParseAndAnalyzeResponse(
        parsed=parsed,
        perspective_slot_used=active_slot,
        locale=locale,
        summary=summary,
        summary_size_bytes=summary_bytes,
        minimap_images=minimap_payloads,
        coach=coach_resp,
    )


@app.post(
    "/internal/coach",
    response_model=CoachResponse,
    dependencies=[Depends(verify_internal_secret)],
)
async def internal_coach_summary(payload: CoachRequest) -> CoachResponse:
    """Run Gemini AI Coach (Multimodal when 2D minimaps provided) + Post-Validator."""
    rendered_minimaps: list[RenderedMinimapEngagement] = []
    for mm in payload.minimap_images[:2]:
        try:
            raw = base64.b64decode(mm.png_base64)
            rendered_minimaps.append(
                RenderedMinimapEngagement(
                    engagement_id=mm.engagement_id,
                    timestamp_sec=mm.timestamp_sec,
                    end_sec=mm.end_sec,
                    png_bytes=raw,
                    png_base64=mm.png_base64,
                    trade_ratio=mm.trade_ratio,
                    player_lost_value=mm.player_lost_value,
                    opponent_lost_value=mm.opponent_lost_value,
                    top_units_lost=mm.top_units_lost,
                    location_hint=mm.location_hint,
                    death_points_count=mm.death_points_count,
                )
            )
        except (binascii.Error, ValueError) as exc:
            logging.getLogger(__name__).warning("Invalid base64 minimap payload skipped: %s", exc)

    try:
        res = await run_in_threadpool(
            generate_ai_coach_report,
            summary=payload.summary,
            locale=payload.locale,
            model_override=payload.model,
            minimap_images=rendered_minimaps or None,
        )
    except AICoachError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return CoachResponse(
        ai_report=res.report,
        model_used=res.model_used,
        input_tokens=res.input_tokens,
        output_tokens=res.output_tokens,
        validation_warnings=res.validation_warnings,
    )
