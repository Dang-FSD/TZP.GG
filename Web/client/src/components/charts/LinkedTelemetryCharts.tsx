import { useEffect, useMemo, useRef } from "react";
import * as echarts from "echarts";
import type { Locale, MatchPlayerDTO, TelemetrySeriesDTO } from "@tzp/shared-types";
import { formatMmSs } from "../../lib/format";

interface LinkedTelemetryChartsProps {
  telemetry: TelemetrySeriesDTO;
  perspectiveSlot: 1 | 2;
  players: MatchPlayerDTO[];
  activeTimestampSec: number | null;
  locale: Locale;
}

const SYNC_GROUP = "tzp-match-sync";

function nearestTimeLabel(timestamps: number[], targetSec: number | null): string | null {
  if (targetSec === null || timestamps.length === 0) return null;
  let best = timestamps[0];
  let bestDiff = Math.abs(timestamps[0] - targetSec);
  for (const t of timestamps) {
    const diff = Math.abs(t - targetSec);
    if (diff < bestDiff) {
      best = t;
      bestDiff = diff;
    }
  }
  return formatMmSs(best);
}

export function LinkedTelemetryCharts({
  telemetry,
  perspectiveSlot,
  players,
  activeTimestampSec,
  locale,
}: LinkedTelemetryChartsProps) {
  const econRef = useRef<HTMLDivElement | null>(null);
  const armyRef = useRef<HTMLDivElement | null>(null);
  const apmRef = useRef<HTMLDivElement | null>(null);

  const chartsRef = useRef<echarts.ECharts[]>([]);
  const isVi = locale === "vi";

  const labels = useMemo(
    () => telemetry.timestampsSec.map((s) => formatMmSs(s)),
    [telemetry.timestampsSec],
  );

  const mySeries = perspectiveSlot === 1 ? telemetry.p1 : telemetry.p2;
  const oppSeries = perspectiveSlot === 1 ? telemetry.p2 : telemetry.p1;
  const myPlayer = players.find((p) => p.slotId === perspectiveSlot) ?? players[0];
  const oppPlayer = players.find((p) => p.slotId !== perspectiveSlot) ?? players[1];

  const supplyMarkAreas = useMemo(() => {
    const mine = telemetry.supplyBlockIntervals.filter((b) => b.slotId === perspectiveSlot);
    const maxSec =
      telemetry.timestampsSec.length > 0
        ? telemetry.timestampsSec[telemetry.timestampsSec.length - 1]
        : 1;
    return mine.map((iv) => {
      const nearRightEdge = iv.endSec >= maxSec * 0.88 || iv.startSec >= maxSec * 0.85;
      return [
        {
          name: isVi ? "Kẹt Supply" : "Supply Block",
          xAxis: nearestTimeLabel(telemetry.timestampsSec, iv.startSec) ?? labels[0],
          itemStyle: { color: "rgba(244, 63, 94, 0.18)" },
          label: {
            show: true,
            position: (nearRightEdge ? "insideTopLeft" : "insideTop") as
              | "insideTopLeft"
              | "insideTop",
            distance: nearRightEdge ? 8 : 6,
            offset: nearRightEdge ? [-4, 0] : [0, 0],
            color: "#fda4af",
            backgroundColor: "rgba(136, 19, 55, 0.82)",
            borderRadius: 4,
            padding: [2, 6],
            fontSize: 10,
            fontWeight: 600,
          },
        },
        {
          xAxis: nearestTimeLabel(telemetry.timestampsSec, iv.endSec) ?? labels[labels.length - 1],
        },
      ];
    });
  }, [telemetry.supplyBlockIntervals, telemetry.timestampsSec, perspectiveSlot, labels, isVi]);

  // Smooth opening 00:00-00:19 APM values so legacy cached replays never show fake 500+ APM spikes
  const smoothedMyApm = useMemo(
    () =>
      mySeries.apm.map((val, idx) =>
        (telemetry.timestampsSec[idx] ?? idx * 10) < 20 ? 0 : val,
      ),
    [mySeries.apm, telemetry.timestampsSec],
  );
  const smoothedOppApm = useMemo(
    () =>
      oppSeries.apm.map((val, idx) =>
        (telemetry.timestampsSec[idx] ?? idx * 10) < 20 ? 0 : val,
      ),
    [oppSeries.apm, telemetry.timestampsSec],
  );

  const activeLabel = useMemo(
    () => nearestTimeLabel(telemetry.timestampsSec, activeTimestampSec),
    [telemetry.timestampsSec, activeTimestampSec],
  );

  useEffect(() => {
    if (!econRef.current || !armyRef.current || !apmRef.current) return;

    const econChart = echarts.init(econRef.current, undefined, { renderer: "canvas" });
    const armyChart = echarts.init(armyRef.current, undefined, { renderer: "canvas" });
    const apmChart = echarts.init(apmRef.current, undefined, { renderer: "canvas" });

    econChart.group = SYNC_GROUP;
    armyChart.group = SYNC_GROUP;
    apmChart.group = SYNC_GROUP;
    echarts.connect(SYNC_GROUP);
    chartsRef.current = [econChart, armyChart, apmChart];

    const onResize = () => chartsRef.current.forEach((c) => c.resize());
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      chartsRef.current.forEach((c) => c.dispose());
      chartsRef.current = [];
    };
  }, []);

  useEffect(() => {
    const [econChart, armyChart, apmChart] = chartsRef.current;
    if (!econChart || !armyChart || !apmChart) return;

    const baseGrid = { left: 56, right: 64, top: 48, bottom: 26 };
    const econGrid = { left: 58, right: 78, top: 64, bottom: 26 };
    const baseTooltip = {
      trigger: "axis" as const,
      backgroundColor: "rgba(15, 23, 42, 0.95)",
      borderColor: "#334155",
      textStyle: { color: "#f1f5f9", fontSize: 12 },
      axisPointer: {
        type: "line" as const,
        lineStyle: { color: "#38bdf8", width: 1, type: "dashed" as const },
      },
    };
    const baseXAxis = {
      type: "category" as const,
      data: labels,
      boundaryGap: false,
      axisLine: { lineStyle: { color: "#334155" } },
      axisLabel: { color: "#94a3b8", fontSize: 11 },
    };

    const jumpMarkLine = activeLabel
      ? {
          symbol: ["none", "none"],
          silent: true,
          lineStyle: { color: "#10b981", width: 2, type: "solid" as const },
          label: {
            formatter: activeLabel,
            backgroundColor: "#10b981",
            color: "#022c22",
            padding: [2, 6],
            borderRadius: 4,
            fontWeight: 700,
          },
          data: [{ xAxis: activeLabel }],
        }
      : undefined;

    // 1. Workers & Unspent Minerals Chart
    econChart.setOption({
      animationDuration: 350,
      tooltip: baseTooltip,
      legend: {
        top: 2,
        left: "center",
        itemGap: 18,
        textStyle: { color: "#cbd5e1", fontSize: 11 },
      },
      grid: econGrid,
      xAxis: baseXAxis,
      yAxis: [
        {
          type: "value",
          name: isVi ? "Dân (Workers)" : "Workers",
          nameGap: 14,
          nameTextStyle: { color: "#38bdf8", fontSize: 11, padding: [0, 0, 0, 8] },
          splitLine: { lineStyle: { color: "#1e293b" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        {
          type: "value",
          name: isVi ? "Tiền tồn (Min)" : "Unspent Min",
          nameGap: 14,
          nameTextStyle: { color: "#f59e0b", fontSize: 11, padding: [0, 8, 0, 0] },
          splitLine: { show: false },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
      ],
      series: [
        {
          name: `${myPlayer?.name ?? "You"} Workers`,
          type: "line",
          yAxisIndex: 0,
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 2.5, color: "#38bdf8" },
          itemStyle: { color: "#38bdf8" },
          areaStyle: { color: "rgba(56, 189, 248, 0.12)" },
          data: mySeries.workers,
          markArea: { silent: true, data: supplyMarkAreas },
          markLine: jumpMarkLine,
        },
        {
          name: `${oppPlayer?.name ?? "Opp"} Workers`,
          type: "line",
          yAxisIndex: 0,
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 1.5, type: "dashed", color: "#64748b" },
          itemStyle: { color: "#64748b" },
          data: oppSeries.workers,
        },
        {
          name: isVi ? "Khoáng sản tồn" : "Unspent Minerals",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 2, color: "#f59e0b" },
          itemStyle: { color: "#f59e0b" },
          data: mySeries.unspentMinerals,
        },
      ],
    });

    // 2. Army Value Chart
    armyChart.setOption({
      animationDuration: 350,
      tooltip: baseTooltip,
      legend: {
        top: 6,
        right: 12,
        textStyle: { color: "#cbd5e1", fontSize: 11 },
      },
      grid: baseGrid,
      xAxis: baseXAxis,
      yAxis: {
        type: "value",
        name: isVi ? "Giá trị Quân" : "Army Value",
        nameTextStyle: { color: "#10b981", fontSize: 11 },
        splitLine: { lineStyle: { color: "#1e293b" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      series: [
        {
          name: `${myPlayer?.name ?? "You"} Army`,
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 2.5, color: "#10b981" },
          itemStyle: { color: "#10b981" },
          areaStyle: { color: "rgba(16, 185, 129, 0.15)" },
          data: mySeries.armyValue,
          markArea: { silent: true, data: supplyMarkAreas },
          markLine: jumpMarkLine,
        },
        {
          name: `${oppPlayer?.name ?? "Opp"} Army`,
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 2, color: "#f43f5e" },
          itemStyle: { color: "#f43f5e" },
          areaStyle: { color: "rgba(244, 63, 94, 0.08)" },
          data: oppSeries.armyValue,
        },
      ],
    });

    // 3. APM Chart
    apmChart.setOption({
      animationDuration: 350,
      tooltip: baseTooltip,
      legend: {
        top: 6,
        right: 12,
        textStyle: { color: "#cbd5e1", fontSize: 11 },
      },
      grid: baseGrid,
      xAxis: baseXAxis,
      yAxis: {
        type: "value",
        name: "APM",
        nameTextStyle: { color: "#a855f7", fontSize: 11 },
        splitLine: { lineStyle: { color: "#1e293b" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      series: [
        {
          name: `${myPlayer?.name ?? "You"} APM`,
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 2.2, color: "#a855f7" },
          itemStyle: { color: "#a855f7" },
          data: smoothedMyApm,
          markArea: { silent: true, data: supplyMarkAreas },
          markLine: jumpMarkLine,
        },
        {
          name: `${oppPlayer?.name ?? "Opp"} APM`,
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 1.5, type: "dashed", color: "#64748b" },
          itemStyle: { color: "#64748b" },
          data: smoothedOppApm,
        },
      ],
    });

    if (activeLabel) {
      const idx = labels.indexOf(activeLabel);
      if (idx >= 0) {
        econChart.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex: idx });
      }
    }
  }, [labels, mySeries, oppSeries, smoothedMyApm, smoothedOppApm, myPlayer, oppPlayer, supplyMarkAreas, activeLabel, isVi]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-white">
            {isVi
              ? "Biểu đồ Diễn biến Đồng bộ (Linked Crosshair — Chuẩn Faster 22.4 loops/s)"
              : "Synchronized Match Telemetry (Linked Crosshair — 22.4 loops/s Faster)"}
          </h3>
          <p className="text-xs text-slate-400">
            {isVi
              ? "Di chuột trên bất kỳ biểu đồ nào để gióng thẳng thời gian đồng thời. Vùng tô đỏ đánh dấu khoảng Kẹt Supply."
              : "Hover any chart to sync timestamps across all three graphs. Crimson zones highlight Supply Block intervals."}
          </p>
        </div>
        {activeTimestampSec !== null && (
          <span className="font-mono-tabular rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
            {isVi ? "Đang soi mốc:" : "Focused:"} {formatMmSs(activeTimestampSec)}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#0d1424] p-3">
          <div className="mb-1 px-2 text-xs font-semibold tracking-wider text-sky-300 uppercase">
            1. {isVi ? "Kinh tế: Số dân & Khoáng sản tồn" : "Economy: Workers & Unspent Minerals"}
          </div>
          <div ref={econRef} className="h-64 w-full" />
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1424] p-3">
          <div className="mb-1 px-2 text-xs font-semibold tracking-wider text-emerald-300 uppercase">
            2. {isVi ? "Giá trị Quân đội (Army Value)" : "Army Value Comparison"}
          </div>
          <div ref={armyRef} className="h-52 w-full" />
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1424] p-3">
          <div className="mb-1 px-2 text-xs font-semibold tracking-wider text-purple-300 uppercase">
            3. {isVi ? "Tốc độ thao tác (APM)" : "Actions Per Minute (APM)"}
          </div>
          <div ref={apmRef} className="h-44 w-full" />
        </div>
      </div>
    </div>
  );
}
