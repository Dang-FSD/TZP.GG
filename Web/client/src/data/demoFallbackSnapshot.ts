import { ANALYSIS_SCHEMA_VERSION, type Locale, type MatchDetailResponseDTO } from "@tzp/shared-types";

/**
 * Bundled `/demo` snapshot (DEPLOY-3).
 *
 * Mirrors the server-side demo report (`Web/server/src/modules/demo/demoMatchData.ts`)
 * so a friend opening a shared `/demo` link sees a fully rendered report even while
 * the free-tier Render backend is still cold-starting or briefly unreachable.
 *
 * Source replay: `Fear and Faith LE`, TvT, TLOU vs Abstract, 08:48 = 528s @ 22.4 loops/s.
 * Keep this file in sync with the server demo payload when the demo match changes.
 */
function buildDemoTelemetry() {
  const timestampsSec: number[] = [];
  const p1 = {
    workers: [] as number[],
    armyValue: [] as number[],
    unspentMinerals: [] as number[],
    unspentGas: [] as number[],
    supplyUsed: [] as number[],
    supplyCap: [] as number[],
    apm: [] as number[],
  };
  const p2 = {
    workers: [] as number[],
    armyValue: [] as number[],
    unspentMinerals: [] as number[],
    unspentGas: [] as number[],
    supplyUsed: [] as number[],
    supplyCap: [] as number[],
    apm: [] as number[],
  };

  for (let s = 0; s <= 520; s += 10) {
    timestampsSec.push(s);

    // P1 (TLOU) realistic curve matching test_report.json:
    // Pause SCV 89..150s -> 25 workers @ 300s -> 31 workers @ 420s
    let w1 = 12;
    if (s < 89) w1 = Math.min(18, 12 + Math.floor(s / 13));
    else if (s <= 150) w1 = 18;
    else if (s <= 300) w1 = Math.min(25, 18 + Math.floor((s - 150) / 21));
    else if (s <= 420) w1 = Math.min(31, 25 + Math.floor((s - 300) / 20));
    else w1 = Math.min(35, 31 + Math.floor((s - 420) / 25));

    // Unspent minerals peaking at 1745 around 257..386s
    let u1 = 140;
    if (s >= 240 && s <= 390) {
      const dist = Math.abs(s - 320);
      u1 = Math.max(420, Math.round(1745 - dist * 14));
    } else if (s > 100) {
      u1 = 260 + ((s * 7) % 190);
    }

    // Army value dipping at E1 (283..349s) and E2 (455..520s)
    let a1 = 0;
    if (s < 90) a1 = 0;
    else if (s < 280) a1 = Math.round(((s - 90) / 190) * 1100);
    else if (s <= 340) a1 = Math.max(450, 1100 - Math.round(((s - 280) / 60) * 550));
    else if (s < 450) a1 = Math.round(550 + ((s - 340) / 110) * 1250);
    else a1 = Math.max(600, 1800 - Math.round(((s - 450) / 70) * 950));

    const sup1 = Math.min(108, w1 + Math.round(a1 / 55));
    const cap1 = s >= 395 && s <= 445 ? sup1 : Math.min(124, sup1 + 8);
    const apm1 = Math.round(118 + Math.sin(s / 45) * 24 + (s >= 270 && s <= 360 ? 28 : 0));

    p1.workers.push(w1);
    p1.armyValue.push(a1);
    p1.unspentMinerals.push(u1);
    p1.unspentGas.push(s > 90 ? Math.min(220, 60 + Math.round(s / 4)) : 10);
    p1.supplyUsed.push(sup1);
    p1.supplyCap.push(cap1);
    p1.apm.push(apm1);

    // P2 (Abstract) weaker economy (SQ 40) & drops hard in E1 (283s)
    const w2 = Math.min(26, 12 + Math.floor(s / 28));
    let a2 = s < 100 ? 0 : Math.round(((s - 100) / 180) * 750);
    if (s >= 280 && s <= 360) a2 = Math.max(150, 750 - (s - 280) * 8);
    else if (s > 360 && s < 450) a2 = Math.min(850, 200 + (s - 360) * 6);
    else if (s >= 450) a2 = Math.max(120, 850 - (s - 450) * 11);

    p2.workers.push(w2);
    p2.armyValue.push(Math.max(0, a2));
    p2.unspentMinerals.push(s > 120 ? 780 + ((s * 11) % 450) : 220);
    p2.unspentGas.push(s > 120 ? 280 : 30);
    p2.supplyUsed.push(Math.min(72, w2 + Math.round(Math.max(0, a2) / 60)));
    p2.supplyCap.push(Math.min(86, w2 + Math.round(Math.max(0, a2) / 60) + 10));
    p2.apm.push(Math.round(86 + Math.cos(s / 50) * 16));
  }

  return {
    timestampsSec,
    p1,
    p2,
    supplyBlockIntervals: [{ slotId: 1 as const, startSec: 395, endSec: 445 }],
  };
}

/** Client-side fallback for `GET /api/v1/demo/match` when the backend is asleep. */
export function getDemoFallbackSnapshot(locale: Locale = "en"): MatchDetailResponseDTO {
  const telemetry = buildDemoTelemetry();
  const isVi = locale === "vi";

  return {
    isDemo: true,
    needsReanalysis: false,
    userMatch: {
      id: "demo-user-match-tvt",
      userId: "demo-user",
      matchId: "demo-match-tvt",
      perspectivePlayerSlot: 1,
      preferredLocale: locale,
      source: "manual_web",
      share: {
        shareId: "demo-tvt-fear-and-faith",
        visibility: "public",
        allowReplayDownload: false,
      },
      createdAt: "2026-12-09T08:00:00.000Z",
    },
    match: {
      id: "demo-match-tvt",
      replayHash: "1a5e6959696274d95ecf9f31a4cf5e699eeff4520f873c384734c4f1f06b018d",
      r2ObjectKey: "demo/fear-and-faith-tvt.SC2Replay",
      fileSizeBytes: 54320,
      parserEngine: "sc2reader",
      parseStatus: "PARSED",
      metadata: {
        playedAt: "2026-12-09T07:50:00.000Z",
        mapName: "Fear and Faith LE",
        gameVersion: "5.0.17.98745",
        durationSec: 528,
        matchup: "TvT",
        gameType: "1v1",
        region: "US",
      },
      players: [
        {
          slotId: 1,
          name: "TLOU",
          race: "Terran",
          result: "Win",
          mmr: 3360,
          league: "Diamond 3",
          apm: 138.4,
          epm: 112.0,
          spendingQuotient: 74,
        },
        {
          slotId: 2,
          name: "Abstract",
          race: "Terran",
          result: "Loss",
          mmr: 3290,
          league: "Platinum 1",
          apm: 94.2,
          epm: 76.5,
          spendingQuotient: 40,
        },
      ],
      telemetrySeries: telemetry,
      createdAt: "2026-12-09T08:00:00.000Z",
    },
    analysis: {
      id: `demo-analysis-${locale}`,
      matchId: "demo-match-tvt",
      perspectivePlayerSlot: 1,
      locale,
      status: "COMPLETED",
      schemaVersion: ANALYSIS_SCHEMA_VERSION,
      modelUsed: "gemini-3.1-flash-lite",
      validationWarnings: [],
      tokenUsage: {
        inputTokens: 1580,
        outputTokens: 960,
        latencyMs: 4120,
      },
      deterministicSummary: {
        schema_version: ANALYSIS_SCHEMA_VERSION,
        replay_hash: "1a5e6959696274d95ecf9f31a4cf5e699eeff4520f873c384734c4f1f06b018d",
        match_context: {
          map_name: "Fear and Faith LE",
          matchup: "TvT",
          duration_sec: 528,
          player: {
            name: "TLOU",
            race: "Terran",
            result: "Win",
            mmr: 3360,
            league: "Diamond 3",
            apm: 138.4,
            spending_quotient: 74,
          },
          opponent: {
            name: "Abstract",
            race: "Terran",
            result: "Loss",
            mmr: 3290,
            league: "Platinum 1",
            apm: 94.2,
            spending_quotient: 40,
          },
        },
        layer1_archetype: {
          player_archetype: "Late-Expand Terran Timing",
          archetype_category: "timing_attack",
          confidence: 0.78,
          opponent_archetype: "Unclassified / Hybrid Terran",
          detection_reasons: isVi
            ? [
                "Mở Natural CC chậm ở 179s sau chuỗi sản xuất 3-Barracks đầu trận.",
                "Công trình chủ chốt trước 04:30: Barracksx6, SupplyDepotx3, Refineryx2, CommandCenterx1.",
              ]
            : [
                "Delayed natural CC at 179s after heavy early 3-Barracks production.",
                "Key structures before 04:30: Barracksx6, SupplyDepotx3, Refineryx2, CommandCenterx1.",
              ],
          early_build_order: [
            { sec: 20, supply: 14, item: "SupplyDepot" },
            { sec: 42, supply: 16, item: "Barracks" },
            { sec: 46, supply: 16, item: "Refinery" },
            { sec: 77, supply: 19, item: "Barracks" },
            { sec: 83, supply: 20, item: "Barracks" },
            { sec: 93, supply: 21, item: "SupplyDepot" },
            { sec: 128, supply: 24, item: "Refinery" },
            { sec: 179, supply: 30, item: "CommandCenter" },
            { sec: 237, supply: 42, item: "Barracks" },
          ],
        },
        layer2_benchmark_comparison: {
          target_league: "Diamond",
          archetype_category: "timing_attack",
          metrics: {
            workers_at_5m: { actual: 25, target: 37.4, delta: -12.4, status: "below_target" },
            workers_at_7m: { actual: 31, target: 51, delta: -20, status: "below_target" },
            supply_block_before_6m_sec: { actual: 0, target: 12.8, delta: -12.8, status: "above_target" },
            total_supply_block_sec: { actual: 50, target: 35, delta: 15, status: "below_target" },
            spending_quotient: { actual: 74, target: 75, delta: -1, status: "on_target" },
            avg_unspent_minerals_early: { actual: 578.8, target: 288, delta: 290.8, status: "below_target" },
          },
        },
        layer3_snowball_analysis: {
          earliest_root_faults: [
            {
              fault_id: "F1",
              fault_type: "WORKER_IDLE_GAP",
              start_sec: 89,
              end_sec: 150,
              duration_sec: 61,
              severity_score: 92,
              context: isVi
                ? "Nhịp sản xuất dân chững lại 61s trước 06:00 (hụt khoảng ~5 dân)."
                : "Worker production paused for 61s before 06:00 (~5 workers missed).",
              details: { missed_workers_estimate: 5 },
            },
            {
              fault_id: "F2",
              fault_type: "RESOURCE_FLOAT_SPIKE",
              start_sec: 257,
              end_sec: 386,
              duration_sec: 129,
              severity_score: 88,
              context: isVi
                ? "Khoáng sản tồn vọt lên 1745 (gas 191) khi supply vẫn dưới 140."
                : "Unspent minerals spiked to 1745 (gas 191) while under 140 supply.",
              details: { peak_minerals: 1745, peak_gas: 191 },
            },
          ],
          major_engagements: [
            {
              engagement_id: "E1",
              start_sec: 283,
              end_sec: 349,
              player_army_before: 1100,
              opponent_army_before: 750,
              player_lost_value: 900,
              opponent_lost_value: 1350,
              trade_ratio: 1.5,
              key_units_lost: { Reaper: 9 },
              location_hint: "BOTTOM_LEFT",
            },
            {
              engagement_id: "E2",
              start_sec: 455,
              end_sec: 520,
              player_army_before: 1800,
              opponent_army_before: 850,
              player_lost_value: 1300,
              opponent_lost_value: 750,
              trade_ratio: 0.58,
              key_units_lost: { Marine: 26 },
              location_hint: "BOTTOM_LEFT",
            },
          ],
        },
        estimated_performance_rank: {
          tier: "Diamond",
          division: 3,
          display_label: "Diamond 3",
          score_index: 76,
          overall_score: 76,
          macro_score: 70,
          micro_score: 82,
          confidence: 0.92,
          reason: isVi
            ? "Tổng hợp từ Macro 70 (Platinum 1) và Micro 82 (Diamond 2) — điều quân vượt trội hơn nhịp kinh tế."
            : "Combined from Macro 70 (Platinum 1) and Micro 82 (Diamond 2) — army micro outpaced economy.",
          reason_vi:
            "Tổng hợp từ Macro 70 (Platinum 1) và Micro 82 (Diamond 2) — điều quân vượt trội hơn nhịp kinh tế.",
          reason_en:
            "Combined from Macro 70 (Platinum 1) and Micro 82 (Diamond 2) — army micro outpaced economy.",
          overall_rank: {
            tier: "Diamond",
            division: 3,
            display_label: "Diamond 3",
            score_index: 76,
            reason: isVi
              ? "Tổng hợp từ Macro 70 (Platinum 1) và Micro 82 (Diamond 2) — điều quân vượt trội hơn nhịp kinh tế."
              : "Combined from Macro 70 (Platinum 1) and Micro 82 (Diamond 2) — army micro outpaced economy.",
            reason_vi:
              "Tổng hợp từ Macro 70 (Platinum 1) và Micro 82 (Diamond 2) — điều quân vượt trội hơn nhịp kinh tế.",
            reason_en:
              "Combined from Macro 70 (Platinum 1) và Micro 82 (Diamond 2) — army micro outpaced economy.",
          },
          macro_rank: {
            tier: "Platinum",
            division: 1,
            display_label: "Platinum 1",
            score_index: 70,
            reason: isVi
              ? "Kinh tế đạt Platinum 1: SQ 74, kẹt supply 9.5%, 25 dân @ 05:00, 31 dân @ 07:00, tồn khoáng sớm TB 579 (đã chỉnh ngưỡng dân theo bài ép sớm)."
              : "Economy rated Platinum 1: SQ 74, 9.5% supply block, 25 workers @ 05:00, 31 workers @ 07:00, avg early float 579 (worker target adjusted for aggressive timing).",
            reason_vi:
              "Kinh tế đạt Platinum 1: SQ 74, kẹt supply 9.5%, 25 dân @ 05:00, 31 dân @ 07:00, tồn khoáng sớm TB 579 (đã chỉnh ngưỡng dân theo bài ép sớm).",
            reason_en:
              "Economy rated Platinum 1: SQ 74, 9.5% supply block, 25 workers @ 05:00, 31 workers @ 07:00, avg early float 579 (worker target adjusted for aggressive timing).",
          },
          micro_rank: {
            tier: "Diamond",
            division: 2,
            display_label: "Diamond 2",
            score_index: 82,
            reason: isVi
              ? "Điều quân đạt Diamond 2: trade TB 1.05x (đỉnh 1.5x), hiệu suất đổi quân 54%, 138 APM."
              : "Army control rated Diamond 2: weighted trade 1.05x (peak 1.5x), 54% loss-value share, 138 APM.",
            reason_vi:
              "Điều quân đạt Diamond 2: trade TB 1.05x (đỉnh 1.5x), hiệu suất đổi quân 54%, 138 APM.",
            reason_en:
              "Army control rated Diamond 2: weighted trade 1.05x (peak 1.5x), 54% loss-value share, 138 APM.",
          },
          one_sided_match: false,
          one_sided_reason: null,
          one_sided_reason_vi: null,
          one_sided_reason_en: null,
        },
        positive_highlights: [
          {
            highlight_id: "P1",
            category: "engagement",
            metric_or_timestamp: isVi ? "04:43 (E1, đổi quân 1.5x)" : "04:43 (E1, 1.5x trade)",
            summary: isVi
              ? "Pha Reaper áp đảo lúc 04:43 tiêu diệt 1350 giá trị quân địch mà chỉ mất 900."
              : "Dominant Reaper trade at 04:43 eliminated 1350 enemy value while losing only 900.",
          },
          {
            highlight_id: "P2",
            category: "benchmark",
            metric_or_timestamp: isVi
              ? "Chỉ số tiêu tiền (SQ): 74 so với 75 (Diamond)"
              : "Spending Quotient: 74 vs 75 (Diamond)",
            summary: isVi
              ? "Đạt ngưỡng SQ chuẩn Diamond và vượt xa đối thủ (74 so với 40)."
              : "Matched Diamond-tier Spending Quotient and outperformed opponent (74 vs 40).",
          },
          {
            highlight_id: "P3",
            category: "supply_discipline",
            metric_or_timestamp: isVi
              ? "00:00 - 06:00 (0 pha kẹt Supply sớm)"
              : "00:00 - 06:00 (0 early supply blocks)",
            summary: isVi
              ? "Giữ nhịp xây Supply Depot mượt mà, không kẹt Supply thật trước 06:00."
              : "Clean early Supply Depot timings with zero real supply blocks before 06:00.",
          },
        ],
        // Sample badges (A3) earned by this demo match under the same rules
        // the parser applies: E1 traded 2250 total value at 1.5x.
        badges: [{ code: "TRADE_MASTER", value: 1.5 }],
      },
      aiReport: isVi
        ? {
            overall_grade: "B",
            overall_score: 78,
            headline_verdict:
              "Chiến thắng đầy thuyết phục nhờ nhịp ép Reaper áp đảo (trade 1.5x lúc 04:43) và Spending Quotient 74 vượt trội đối thủ — tối ưu thêm nhịp mua SCV đầu trận sẽ giúp bạn kết thúc game còn gọn hơn nữa!",
            strengths: [
              {
                title: "Pha ép Reaper ăn lời 1.5x đầy sắc bén",
                metric_or_timestamp: "04:43 (E1 — Trade 1.5x)",
                encouragement_note:
                  "Bạn kiểm soát nhịp tấn công ở cánh dưới trái rất tốt, tiêu diệt 1.350 giá trị quân đối phương trong khi chỉ mất 900 — đây là bước ngoặt mở ra chiến thắng.",
              },
              {
                title: "Hiệu suất tiêu tiền tiệm cận chuẩn Diamond",
                metric_or_timestamp: "Spending Quotient 74 / 75 (Đối thủ: 40)",
                encouragement_note:
                  "Bạn chuyển hóa tài nguyên thành sức mạnh quân sự vượt xa đối thủ gần gấp đôi, tạo lợi thế quân số rõ rệt suốt trận.",
              },
              {
                title: "Giữ nhịp Supply Depot 6 phút đầu cực sạch",
                metric_or_timestamp: "00:00 – 06:00 (0 lỗi Supply Block)",
                encouragement_note:
                  "Nhịp 14-Depot mở đầu và các Depot tiếp theo rất chuẩn chỉnh, giúp dây chuyền Barracks vận hành mượt trong giai đoạn mở màn.",
              },
            ],
            archetype_evaluation: {
              detected_style: "Late-Expand Terran Timing",
              execution_fit: "On-Track",
              summary:
                "Bạn chọn bài đánh 3-Barracks áp lực sớm rồi mở Natural CC ở 02:59 rất hợp ý đồ Timing Attack; giữ nhịp SCV đều hơn sẽ giúp đợt quân phút 5 mạnh vượt bậc.",
            },
            pillar_scores: {
              macro_economy: 66,
              supply_management: 76,
              spending_efficiency: 82,
              engagements: 80,
            },
            root_cause_chain: [
              {
                linked_fault_id: "F1",
                timestamp_sec: 89,
                cause: "Command Center tạm nghỉ mua SCV trong 61 giây (01:29 – 02:30) lúc bạn tập trung dựng thêm Barracks.",
                snowball_effect:
                  "Lượng dân phút 5 dừng ở 25 SCV (so với mục tiêu 37), khiến nguồn lực hỗ trợ cho 6 Barracks ở giữa trận chưa đạt tối đa.",
                fix_action:
                  "Giữ thói quen bấm phím chọn Command Center + nhấn S sau mỗi 2 thao tác đặt nhà hoặc điều quân.",
              },
              {
                linked_fault_id: "F2",
                timestamp_sec: 257,
                cause: "Trong lúc điều Reaper ở pha E1 (04:43), khoáng sản dâng lên 1.745 trong khi supply vẫn dưới 140.",
                snowball_effect:
                  "Nếu lượng tiền này hóa thành Stimpack/Combat Shield và thêm 1 wave Marine sớm hơn, pha chốt hạ E2 (07:35) sẽ thắng áp đảo hơn thay vì trade 0.58.",
                fix_action:
                  "Khi thấy khoáng sản chạm 500 giữa pha micro, bấm nhanh nhóm Barracks xả 1 vòng Marine rồi quay lại màn hình giao tranh ngay.",
              },
            ],
            key_timestamps: [
              {
                timestamp_sec: 89,
                label: "Nhịp nghỉ SCV cần tối ưu",
                category: "macro",
                severity: "warning",
                note: "CC nghỉ 61 giây — thêm 5 SCV ở đây sẽ tăng thu nhập thêm ~250 minerals/phút từ phút 3.",
              },
              {
                timestamp_sec: 179,
                label: "Mở Natural CC giữ đà trận đấu",
                category: "decision",
                severity: "positive",
                note: "Quyết định đặt mỏ 2 hợp lý sau khi đã tạo đủ sức ép 3 Barracks.",
              },
              {
                timestamp_sec: 283,
                label: "Điểm sáng E1: Reaper trade 1.5x",
                category: "micro",
                severity: "positive",
                note: "Đổi 9 Reaper lấy 1.350 tài nguyên quân đối thủ, bẻ gãy hoàn toàn thế phòng thủ.",
              },
              {
                timestamp_sec: 455,
                label: "Pha chốt hạ E2 cần thêm nâng cấp",
                category: "positioning",
                severity: "warning",
                note: "Marine tấn công dũng mãnh để dứt điểm trận; bổ sung thêm Stim/Medivac sẽ giữ lại được hơn nửa đạo quân.",
              },
            ],
            primary_drill: {
              title: "Duy trì nhịp SCV mượt trước phút 05:00",
              metric_key: "workers_at_5m",
              target_value: 35,
              how_to_practice:
                "Gán Command Center vào phím 4 và cứ sau mỗi pha đẩy Reaper hãy bấm 4 -> S trong nửa giây rồi quay lại điều quân.",
              next_games_goal: "Đạt tối thiểu 35 SCV ở mốc 05:00 trong 3 trận ladder tiếp theo.",
            },
            secondary_tips: [
              "Phát huy khả năng giữ Supply 6 phút đầu hiện tại và duy trì 1 SCV xây Depot liên tục sau mốc 06:00.",
              "Khi tiền vượt 600 lúc đang dẫn trước, ưu tiên thả Tech Lab lên Stimpack/Combat Shield để chốt hạ gọn gàng hơn.",
            ],
            positioning_critique: [
              {
                engagement_id: "E1",
                timestamp_sec: 283,
                verdict: "Góc áp sát cánh dưới trái cực tốt, tạo lợi thế trade 1.5x với 9 Reaper.",
                formation_note: "Cụm chấm xanh tản rộng bên ngoài trong khi quân địch bị dồn sát rìa mỏ phụ nên nhận sát thương tập trung.",
                improvement_tip: "Kéo lùi nhẹ các Reaper còn dưới 30% máu để tự hồi phục rồi quay lại ép góc lần hai.",
              },
            ],
          }
        : {
            overall_grade: "B",
            overall_score: 78,
            headline_verdict:
              "Strong victory powered by a decisive 1.5x Reaper trade at 04:43 and a Diamond-level 74 Spending Quotient — smoothing early SCV production will make your timing push even deadlier!",
            strengths: [
              {
                title: "Sharp 1.5x Reaper Pressure Trade",
                metric_or_timestamp: "04:43 (E1 — 1.5x Trade)",
                encouragement_note:
                  "Excellent control on the bottom-left side, wiping 1,350 enemy value for 900 lost and seizing full tempo control.",
              },
              {
                title: "Diamond-Level Resource Conversion",
                metric_or_timestamp: "Spending Quotient 74 / 75 (Opp: 40)",
                encouragement_note:
                  "You converted income into fighting units nearly twice as efficiently as your opponent throughout the match.",
              },
              {
                title: "Clean 6-Minute Supply Discipline",
                metric_or_timestamp: "00:00 – 06:00 (0 Early Blocks)",
                encouragement_note:
                  "Your opening 14-Depot and follow-up Depot cadence kept your early Barracks running smoothly.",
              },
            ],
            archetype_evaluation: {
              detected_style: "Late-Expand Terran Timing",
              execution_fit: "On-Track",
              summary:
                "Your 3-Barracks early pressure into 02:59 Natural CC matched your aggressive gameplan well; steady SCV taps will supercharge the 5-minute wave.",
            },
            pillar_scores: {
              macro_economy: 66,
              supply_management: 76,
              spending_efficiency: 82,
              engagements: 80,
            },
            root_cause_chain: [
              {
                linked_fault_id: "F1",
                timestamp_sec: 89,
                cause: "Command Center paused SCV production for 61s (01:29 – 02:30) while adding extra Barracks.",
                snowball_effect:
                  "Left you at 25 SCVs at 05:00 instead of ~37, leaving untapped mineral income for your 6-Barracks mid-game.",
                fix_action: "Tap your CC hotkey + S every 2 micro commands during early Barracks setup.",
              },
              {
                linked_fault_id: "F2",
                timestamp_sec: 257,
                cause: "While microing Reapers around E1 (04:43), unspent minerals climbed to 1,745 under 140 supply.",
                snowball_effect:
                  "Converting that bank into Stimpack/Combat Shield and an extra Marine cycle would make the 07:35 closing push much cleaner.",
                fix_action: "Whenever minerals pass 500 during harass, tap your Barracks hotkey for 1 quick Marine cycle.",
              },
            ],
            key_timestamps: [
              {
                timestamp_sec: 89,
                label: "SCV Queue Opportunity",
                category: "macro",
                severity: "warning",
                note: "61s CC pause — adding 5 SCVs here boosts income by ~250 minerals/min.",
              },
              {
                timestamp_sec: 179,
                label: "Natural CC Follow-up",
                category: "decision",
                severity: "positive",
                note: "Smart transition behind your initial 3-Barracks pressure.",
              },
              {
                timestamp_sec: 283,
                label: "Highlight E1: 1.5x Reaper Trade",
                category: "micro",
                severity: "positive",
                note: "Traded 9 Reapers for 1,350 enemy army value to break the match open.",
              },
              {
                timestamp_sec: 455,
                label: "Closing Push E2 Upgrade Tip",
                category: "positioning",
                severity: "warning",
                note: "Strong decisive push to finish the game; adding Stim/Medivacs preserves even more Marines.",
              },
            ],
            primary_drill: {
              title: "Smooth SCV Cadence Before 05:00",
              metric_key: "workers_at_5m",
              target_value: 35,
              how_to_practice:
                "Bind Command Center to hotkey 4 and tap 4 -> S briefly between Reaper micro bursts.",
              next_games_goal: "Reach at least 35 SCVs by 05:00 across your next 3 ladder games.",
            },
            secondary_tips: [
              "Keep your great sub-6:00 Depot rhythm and assign 1 dedicated SCV to Depots after 06:00.",
              "Spend surplus minerals above 600 into Tech Labs (Stim/Combat Shield) to close out faster.",
            ],
            positioning_critique: [
              {
                engagement_id: "E1",
                timestamp_sec: 283,
                verdict: "Clean bottom-left flank angle creating a decisive 1.5x Reaper trade.",
                formation_note: "Blue markers show wide flanking spread while enemy units clumped near the natural ramp.",
                improvement_tip: "Pull injured Reapers below 30% HP back briefly to regenerate before re-engaging.",
              },
            ],
          },
      minimapAssets: [],
    },
    notes: [
      {
        id: "demo-note-1",
        userMatchId: "demo-user-match-tvt",
        matchId: "demo-match-tvt",
        authorType: "ai",
        authorName: "TZP AI Coach",
        timestampSec: 89,
        category: "macro",
        severity: "warning",
        title: isVi ? "Nhịp nghỉ SCV 61s" : "61s SCV Production Pause",
        body: isVi
          ? "Bấm phím tắt CC + S giữa các nhịp đặt Barracks để lên 35+ SCV ở phút 05:00."
          : "Tap CC hotkey + S between Barracks placements to hit 35+ SCVs by 05:00.",
        linkedFaultId: "F1",
        createdAt: "2026-12-09T08:00:05.000Z",
      },
      {
        id: "demo-note-2",
        userMatchId: "demo-user-match-tvt",
        matchId: "demo-match-tvt",
        authorType: "ai",
        authorName: "TZP AI Coach",
        timestampSec: 283,
        category: "micro",
        severity: "positive",
        title: isVi ? "Pha E1: Reaper trade 1.5x" : "E1 Highlight: 1.5x Reaper Trade",
        body: isVi
          ? "Đổi 9 Reaper lấy 1.350 giá trị quân đối phương ở cánh dưới trái — điểm sáng quyết định trận đấu!"
          : "Traded 9 Reapers for 1,350 enemy value on bottom-left — decisive turning point!",
        createdAt: "2026-12-09T08:00:06.000Z",
      },
    ],
  };
}
