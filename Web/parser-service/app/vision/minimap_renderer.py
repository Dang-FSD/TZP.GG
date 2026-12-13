"""2D Tactical Minimap Engagement Renderer using Pillow (512x512 dark esports PNG).

Extracts `(x, y)` coordinates from `UnitDeathRecord` events during the 1-2 largest
`major_engagements` (`E1`, `E2`) and renders a clean, high-contrast tactical diagram
for both human review and Gemini Multimodal positioning critique.
"""

from __future__ import annotations

import base64
import io
import math
from dataclasses import dataclass
from typing import Literal

from PIL import Image, ImageDraw, ImageFont

from app.core.extractor import location_hint_label
from app.schemas.summary import DeterministicSummary, MajorEngagement
from app.schemas.telemetry import ParsedReplayData, UnitDeathRecord

IMAGE_SIZE = 512
MAP_MARGIN_X = 44
MAP_TOP = 64
MAP_BOTTOM = 420
MAP_WIDTH = IMAGE_SIZE - MAP_MARGIN_X * 2
MAP_HEIGHT = MAP_BOTTOM - MAP_TOP

# Esports dark theme palette
BG_COLOR = (10, 15, 28, 255)
PANEL_BG = (15, 23, 42, 255)
GRID_COLOR = (30, 41, 59, 255)
BORDER_COLOR = (56, 189, 248, 120)
PLAYER_COLOR = (56, 189, 248, 235)  # Cyan / Sky for Player's lost units
PLAYER_RING = (125, 211, 252, 255)
OPP_COLOR = (251, 113, 133, 235)  # Coral / Rose for Opponent's lost units
OPP_RING = (253, 164, 175, 255)
CENTROID_RING = (250, 204, 21, 180)  # Amber highlight ring around clash center
TEXT_PRIMARY = (241, 245, 249, 255)
TEXT_MUTED = (148, 163, 184, 255)
WIN_TRADE_COLOR = (52, 211, 153, 255)
LOSE_TRADE_COLOR = (248, 113, 113, 255)


@dataclass
class RenderedMinimapEngagement:
    engagement_id: str
    timestamp_sec: int
    end_sec: int
    png_bytes: bytes
    png_base64: str
    trade_ratio: float
    player_lost_value: int
    opponent_lost_value: int
    top_units_lost: list[str]
    location_hint: str
    death_points_count: int


def _fmt_mmss(sec: int) -> str:
    m = max(0, sec) // 60
    s = max(0, sec) % 60
    return f"{m:02d}:{s:02d}"


def _load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for candidate in ("arialbd.ttf", "arial.ttf", "DejaVuSans-Bold.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(candidate, size=size)
        except OSError:
            continue
    return ImageFont.load_default()


def _infer_map_bounds(all_deaths: list[UnitDeathRecord]) -> tuple[float, float, float, float]:
    xs = [d.x for d in all_deaths if d.x is not None and d.x > 0]
    ys = [d.y for d in all_deaths if d.y is not None and d.y > 0]
    if xs and ys:
        max_x = max(160.0, max(xs) + 12.0)
        max_y = max(160.0, max(ys) + 12.0)
        return 0.0, max_x, 0.0, max_y
    return 0.0, 200.0, 0.0, 200.0


def _to_canvas(
    x: float,
    y: float,
    bounds: tuple[float, float, float, float],
) -> tuple[float, float]:
    min_x, max_x, min_y, max_y = bounds
    nx = max(0.03, min(0.97, (x - min_x) / max(1.0, max_x - min_x)))
    # Invert Y so SC2 map north is top of image
    ny = max(0.03, min(0.97, 1.0 - (y - min_y) / max(1.0, max_y - min_y)))
    return MAP_MARGIN_X + nx * MAP_WIDTH, MAP_TOP + ny * MAP_HEIGHT


def _synthesize_fallback_deaths(
    engagement: MajorEngagement,
    perspective_slot: Literal[1, 2],
) -> list[UnitDeathRecord]:
    """Generate deterministic spatial markers when a replay lacks raw (x, y) death coords."""
    opp_slot: Literal[1, 2] = 2 if perspective_slot == 1 else 1
    out: list[UnitDeathRecord] = []
    # Anchor near map center or hinted quadrant (stable code or localized label)
    cx, cy = 100.0, 100.0
    hint = f"{engagement.location_hint} {engagement.location_hint_label or ''}".lower()
    if "north" in hint or "top" in hint or "trên" in hint or "bắc" in hint:
        cy = 140.0
    elif "south" in hint or "bottom" in hint or "dưới" in hint or "nam" in hint:
        cy = 60.0
    if "east" in hint or "right" in hint or "phải" in hint or "đông" in hint:
        cx = 140.0
    elif "west" in hint or "left" in hint or "trái" in hint or "tây" in hint:
        cx = 60.0

    p_count = max(2, min(10, engagement.player_lost_value // 150))
    o_count = max(2, min(10, engagement.opponent_lost_value // 150))
    for i in range(p_count):
        angle = (i / max(1, p_count)) * math.pi * 1.4 - 0.7
        out.append(
            UnitDeathRecord(
                sec=engagement.start_sec + i,
                owner_slot=perspective_slot,
                unit_name="Unit",
                mineral_cost=100,
                gas_cost=50,
                x=cx - 14.0 + math.cos(angle) * 10.0,
                y=cy + math.sin(angle) * 14.0,
            )
        )
    for i in range(o_count):
        angle = (i / max(1, o_count)) * math.pi * 1.4 - 0.7
        out.append(
            UnitDeathRecord(
                sec=engagement.start_sec + i,
                owner_slot=opp_slot,
                unit_name="Unit",
                mineral_cost=100,
                gas_cost=50,
                x=cx + 14.0 - math.cos(angle) * 10.0,
                y=cy + math.sin(angle) * 14.0,
            )
        )
    return out


def render_single_engagement_png(
    *,
    map_name: str,
    player_name: str,
    opponent_name: str,
    engagement: MajorEngagement,
    deaths: list[UnitDeathRecord],
    all_deaths: list[UnitDeathRecord],
    perspective_slot: Literal[1, 2],
    locale: Literal["vi", "en"] = "en",
) -> RenderedMinimapEngagement:
    """Render a crisp 512x512 dark tactical minimap PNG for one major engagement.

    All on-image text (`lost`, `Key Losses`, trade pill, footer) follows
    `locale` (PY-L02); the stored `location_hint` code is never localized.
    """
    is_vi = locale == "vi"
    img = Image.new("RGBA", (IMAGE_SIZE, IMAGE_SIZE), BG_COLOR)
    draw = ImageDraw.Draw(img, "RGBA")

    font_title = _load_font(16)
    font_sub = _load_font(12)
    font_small = _load_font(11)

    # Top Header Bar
    draw.rectangle([0, 0, IMAGE_SIZE, 54], fill=(15, 23, 42, 255))
    draw.line([(0, 54), (IMAGE_SIZE, 54)], fill=(30, 41, 59, 255), width=2)
    header_left = f"{engagement.engagement_id}  @ {_fmt_mmss(engagement.start_sec)} - {_fmt_mmss(engagement.end_sec)}"
    draw.text((16, 10), header_left, fill=TEXT_PRIMARY, font=font_title)
    location_text = engagement.location_hint_label or location_hint_label(
        engagement.location_hint, locale
    )
    draw.text((16, 32), f"{map_name}  |  {location_text}", fill=TEXT_MUTED, font=font_small)

    # Trade Ratio Pill (top-right)
    ratio = engagement.trade_ratio
    trade_good = ratio >= 1.0
    pill_color = (16, 185, 129, 45) if trade_good else (244, 63, 94, 45)
    pill_border = WIN_TRADE_COLOR if trade_good else LOSE_TRADE_COLOR
    draw.rounded_rectangle([365, 11, 496, 43], radius=8, fill=pill_color, outline=pill_border, width=1)
    trade_label = "ĐỔI QUÂN" if is_vi else "TRADE"
    draw.text((378, 19), f"{trade_label}  {ratio:.2f}x", fill=pill_border, font=font_sub)

    # Tactical Map Arena Box
    draw.rounded_rectangle(
        [MAP_MARGIN_X, MAP_TOP, MAP_MARGIN_X + MAP_WIDTH, MAP_BOTTOM],
        radius=10,
        fill=PANEL_BG,
        outline=BORDER_COLOR,
        width=2,
    )

    # 4x4 Tactical Grid Lines
    for i in range(1, 4):
        gx = MAP_MARGIN_X + (MAP_WIDTH * i) / 4
        gy = MAP_TOP + (MAP_HEIGHT * i) / 4
        draw.line([(gx, MAP_TOP + 2), (gx, MAP_BOTTOM - 2)], fill=GRID_COLOR, width=1)
        draw.line([(MAP_MARGIN_X + 2, gy), (MAP_MARGIN_X + MAP_WIDTH - 2, gy)], fill=GRID_COLOR, width=1)

    # Subtle diagonal terrain lanes (standard SC2 rotational symmetry visual reference)
    draw.line(
        [(MAP_MARGIN_X + 18, MAP_BOTTOM - 18), (MAP_MARGIN_X + MAP_WIDTH - 18, MAP_TOP + 18)],
        fill=(30, 41, 59, 120),
        width=1,
    )
    draw.line(
        [(MAP_MARGIN_X + 18, MAP_TOP + 18), (MAP_MARGIN_X + MAP_WIDTH - 18, MAP_BOTTOM - 18)],
        fill=(30, 41, 59, 120),
        width=1,
    )

    coord_deaths = [d for d in deaths if d.x is not None and d.y is not None]
    if not coord_deaths:
        coord_deaths = _synthesize_fallback_deaths(engagement, perspective_slot)

    bounds = _infer_map_bounds(all_deaths if all_deaths else coord_deaths)
    pts_player: list[tuple[float, float, int]] = []
    pts_opp: list[tuple[float, float, int]] = []

    for d in coord_deaths:
        assert d.x is not None and d.y is not None
        cx, cy = _to_canvas(d.x, d.y, bounds)
        val = max(50, d.total_cost)
        if d.owner_slot == perspective_slot:
            pts_player.append((cx, cy, val))
        else:
            pts_opp.append((cx, cy, val))

    all_pts = [(x, y) for x, y, _ in pts_player] + [(x, y) for x, y, _ in pts_opp]

    # Draw engagement centroid focus ring + spread halo
    if all_pts:
        mean_x = sum(p[0] for p in all_pts) / len(all_pts)
        mean_y = sum(p[1] for p in all_pts) / len(all_pts)
        dists = [math.hypot(px - mean_x, py - mean_y) for px, py in all_pts]
        spread = max(28.0, min(95.0, (max(dists) if dists else 36.0) + 14.0))

        # Outer tactical halo
        draw.ellipse(
            [mean_x - spread, mean_y - spread, mean_x + spread, mean_y + spread],
            fill=(250, 204, 21, 18),
            outline=CENTROID_RING,
            width=2,
        )
        # Crosshair ticks at clash center
        draw.line([(mean_x - 8, mean_y), (mean_x + 8, mean_y)], fill=CENTROID_RING, width=1)
        draw.line([(mean_x, mean_y - 8), (mean_x, mean_y + 8)], fill=CENTROID_RING, width=1)

        # Draw concave / formation vector line between player centroid & opponent centroid
        if pts_player and pts_opp:
            px_c = sum(p[0] for p in pts_player) / len(pts_player)
            py_c = sum(p[1] for p in pts_player) / len(pts_player)
            ox_c = sum(p[0] for p in pts_opp) / len(pts_opp)
            oy_c = sum(p[1] for p in pts_opp) / len(pts_opp)
            draw.line([(px_c, py_c), (ox_c, oy_c)], fill=(226, 232, 240, 110), width=2)

    # Plot unit death markers (radius proportional to unit resource value)
    for cx, cy, val in pts_player:
        r = max(4.0, min(11.0, 3.2 + math.sqrt(val) * 0.34))
        draw.ellipse([cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2], fill=(56, 189, 248, 55))
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=PLAYER_COLOR, outline=PLAYER_RING, width=1)

    for cx, cy, val in pts_opp:
        r = max(4.0, min(11.0, 3.2 + math.sqrt(val) * 0.34))
        draw.ellipse([cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2], fill=(251, 113, 133, 55))
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=OPP_COLOR, outline=OPP_RING, width=1)

    # Compass labels
    draw.text((IMAGE_SIZE // 2 - 4, MAP_TOP + 6), "N", fill=TEXT_MUTED, font=font_small)
    draw.text((IMAGE_SIZE // 2 - 4, MAP_BOTTOM - 18), "S", fill=TEXT_MUTED, font=font_small)
    draw.text((MAP_MARGIN_X + 8, (MAP_TOP + MAP_BOTTOM) // 2 - 6), "W", fill=TEXT_MUTED, font=font_small)
    draw.text((MAP_MARGIN_X + MAP_WIDTH - 16, (MAP_TOP + MAP_BOTTOM) // 2 - 6), "E", fill=TEXT_MUTED, font=font_small)

    # Bottom Legend & Tactical Losses Panel
    draw.rectangle([0, 430, IMAGE_SIZE, IMAGE_SIZE], fill=(15, 23, 42, 255))
    draw.line([(0, 430), (IMAGE_SIZE, 430)], fill=(30, 41, 59, 255), width=2)

    # Player legend dot
    draw.ellipse([18, 443, 30, 455], fill=PLAYER_COLOR, outline=PLAYER_RING)
    draw.text(
        (36, 442),
        (
            f"{player_name[:16]} mất: {engagement.player_lost_value:,} tài nguyên"
            if is_vi
            else f"{player_name[:16]} lost: {engagement.player_lost_value:,} res"
        ),
        fill=TEXT_PRIMARY,
        font=font_sub,
    )

    # Opponent legend dot
    draw.ellipse([268, 443, 280, 455], fill=OPP_COLOR, outline=OPP_RING)
    draw.text(
        (286, 442),
        (
            f"{opponent_name[:16]} mất: {engagement.opponent_lost_value:,} tài nguyên"
            if is_vi
            else f"{opponent_name[:16]} lost: {engagement.opponent_lost_value:,} res"
        ),
        fill=TEXT_PRIMARY,
        font=font_sub,
    )

    top_units = [
        f"{unit} x{cnt}"
        for unit, cnt in sorted(engagement.key_units_lost.items(), key=lambda kv: kv[1], reverse=True)[:4]
    ]
    if top_units:
        units_str = ", ".join(top_units)
    else:
        units_str = "Thiệt hại cân bằng" if is_vi else "Balanced skirmish losses"
    key_losses_label = "Quân bị hạ chủ lực" if is_vi else "Key Losses"
    draw.text((18, 472), f"{key_losses_label}: {units_str}", fill=TEXT_MUTED, font=font_small)
    footer_text = (
        "TZP.GG Bản đồ chiến thuật 2D  |  Vòng vàng = tâm giao tranh"
        if is_vi
        else "TZP.GG 2D Tactical Minimap  |  Yellow ring = clash centroid"
    )
    draw.text((18, 490), footer_text, fill=(100, 116, 139, 255), font=font_small)

    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="PNG", optimize=True)
    png_bytes = buf.getvalue()

    return RenderedMinimapEngagement(
        engagement_id=engagement.engagement_id,
        timestamp_sec=engagement.start_sec,
        end_sec=engagement.end_sec,
        png_bytes=png_bytes,
        png_base64=base64.b64encode(png_bytes).decode("ascii"),
        trade_ratio=engagement.trade_ratio,
        player_lost_value=engagement.player_lost_value,
        opponent_lost_value=engagement.opponent_lost_value,
        top_units_lost=top_units,
        location_hint=engagement.location_hint,
        death_points_count=len(coord_deaths),
    )


def render_engagement_minimaps(
    parsed: ParsedReplayData,
    summary: DeterministicSummary,
    perspective_slot: Literal[1, 2],
    max_engagements: int = 2,
    locale: Literal["vi", "en"] = "en",
) -> list[RenderedMinimapEngagement]:
    """Render 2D minimap PNGs for the top 1-2 largest engagements in the replay."""
    engagements = summary.layer3_snowball_analysis.major_engagements
    if not engagements:
        return []

    # Prioritize the largest resource-swing engagements (E1, E2)
    ranked = sorted(
        engagements,
        key=lambda e: e.player_lost_value + e.opponent_lost_value,
        reverse=True,
    )[:max_engagements]
    # Present chronologically
    ranked.sort(key=lambda e: e.start_sec)

    rendered: list[RenderedMinimapEngagement] = []
    for eng in ranked:
        window_deaths = [
            d
            for d in parsed.unit_deaths
            if eng.start_sec - 5 <= d.sec <= eng.end_sec + 5
        ]
        rendered.append(
            render_single_engagement_png(
                map_name=summary.match_context.map_name,
                player_name=summary.match_context.player.name,
                opponent_name=summary.match_context.opponent.name,
                engagement=eng,
                deaths=window_deaths,
                all_deaths=parsed.unit_deaths,
                perspective_slot=perspective_slot,
                locale=locale,
            )
        )
    return rendered
