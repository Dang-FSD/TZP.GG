"""Unit tests for Phase 4 2D Minimap Tactical Renderer & Multimodal Positioning Schema."""

from __future__ import annotations

import io
from pathlib import Path

from PIL import Image

from app.analytics.pipeline import build_deterministic_summary
from app.core.parser_adapter import parse_sc2_replay
from app.schemas.ai_report import AICoachReport, PositioningCritique
from app.vision.minimap_renderer import render_engagement_minimaps

SAMPLE_REPLAY = (
    Path(__file__).resolve().parents[1] / "samples" / "Fear and Faith LE.SC2Replay"
)


def test_render_2d_minimap_png_from_real_replay() -> None:
    """Verify Pillow renders crisp 512x512 PNGs for major engagements from a real SC2Replay."""
    if not SAMPLE_REPLAY.exists():
        # Skip only if sample replay was removed in CI
        return

    parsed = parse_sc2_replay(SAMPLE_REPLAY)
    summary = build_deterministic_summary(parsed=parsed, perspective_slot=1, locale="vi")
    minimaps = render_engagement_minimaps(
        parsed=parsed,
        summary=summary,
        perspective_slot=1,
        max_engagements=2,
    )

    assert len(minimaps) >= 1, "Expected at least 1 rendered engagement minimap"
    for mm in minimaps:
        assert mm.png_bytes.startswith(b"\x89PNG\r\n\x1a\n")
        assert len(mm.png_base64) > 500
        img = Image.open(io.BytesIO(mm.png_bytes))
        assert img.size == (512, 512)
        assert mm.engagement_id.startswith("E")
        assert mm.death_points_count >= 1


def test_positioning_critique_schema_validation() -> None:
    """Verify AICoachReport supports optional bilingual positioning_critique items."""
    crit = PositioningCritique(
        engagement_id="E1",
        timestamp_sec=283,
        verdict="Đội hình Bio dàn vòng cung tốt ở rìa Natural giúp tối đa hóa sát thương.",
        formation_note="Các chấm xanh phân bố rộng hơn so với cụm đỏ bị dồn hẹp ở cổ chai.",
        improvement_tip="Trước khi tiến vào dốc, tách 3-4 Marine sang sườn trái để chống Siege Tank.",
    )
    assert crit.engagement_id == "E1"
    assert "positioning_critique" in AICoachReport.model_fields
