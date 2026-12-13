import { useCallback, useEffect, useMemo, useRef } from "react";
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

/** Keep only finite numbers; ECharts must never receive NaN / null / Infinity. */
function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

function safeSeriesData(values: readonly unknown[]): (number | null)[] {
  return values.map((value) => finiteNumber(value));
}

function nearestTimeLabel(timestamps: number[], targetSec: number | null): string | null {
  if (targetSec === null || !Number.isFinite(targetSec)) return null;
  const finiteTimestamps = timestamps.filter((value) => Number.isFinite(value));
  if (finiteTimestamps.length === 0) return null;
  let best = finiteTimestamps[0];
  let bestDiff = Math.abs(finiteTimestamps[0] - targetSec);
  for (const stamp of finiteTimestamps) {
    const diff = Math.abs(stamp - targetSec);
    if (diff < bestDiff) {
      best = stamp;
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

  // Chart-local bilingual labels. The shared i18n dictionary is intentionally
  // left untouched (scope lock), but every series name goes through `t(...)`.
  const t = useCallback((en: string, vi: string) => (isVi ? vi : en), [isVi]);

  const labels = useMemo(
    () =>
      telemetry.timestampsSec.map((s) => {
        const safe = finiteNumber(s);
        return safe === null ? "" : formatMmSs(safe);
      }),
    [telemetry.timestampsSec],
  );

  const mySeries = perspectiveSlot === 1 ? telemetry.p1 : telemetry.p2;
  const oppSeries = perspectiveSlot === 1 ? telemetry.p2 : telemetry.p1;
  const myPlayer = players.find((p) => p.slotId === perspectiveSlot) ?? players[0];
  const oppPlayer = players.find((p) => p.slotId !== perspectiveSlot) ?? players[1];

  const supplyMarkAreas = useMemo(() => {
    const mine = telemetry.supplyBlockIntervals.filter((b) => b.slotId === perspectiveSlot);
    const maxSec = telemetry.timestampsSec.reduce(
      (max, value) => Math.max(max, finiteNumber(value) ?? 0),
      1,
    );
    return mine.map((iv) => {
      const nearRightEdge = iv.endSec >= maxSec * 0.88 || iv.startSec >= maxSec * 0.85;
      return [
        {
          name: t("Supply Block", "Kẹt Supply"),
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
  }, [telemetry.supplyBlockIntervals, telemetry.timestampsSec, perspectiveSlot, labels, t]);

  // Smooth opening 00:00-00:19 APM values so legacy cached replays never show fake 500+ APM spikes
  const smoothedMyApm = useMemo(
    () =>
      mySeries.apm.map((val, idx) => {
        const safe = finiteNumber(val);
        if (safe === null) return null;
        return (finiteNumber(telemetry.timestampsSec[idx]) ?? idx * 10) < 20 ? 0 : safe;
      }),
    [mySeries.apm, telemetry.timestampsSec],
  );
  const smoothedOppApm = useMemo(
    () =>
      oppSeries.apm.map((val, idx) => {
        const safe = finiteNumber(val);
        if (safe === null) return null;
        return (finiteNumber(telemetry.timestampsSec[idx]) ?? idx * 10) < 20 ? 0 : safe;
      }),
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

    const onResize = () => {
      chartsRef.current.forEach((chart) => {
        if (!chart.isDisposed()) chart.resize();
      });
    };
    window.addEventListener("resize", onResize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(onResize);
      for (const el of [econRef.current, armyRef.current, apmRef.current]) {
        if (el) ro.observe(el);
      }
    }

    return () => {
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
      // Room-wise sync groups are global; detach before disposing this triad.
      echarts.disconnect(SYNC_GROUP);
      chartsRef.current.forEach((chart) => {
        if (!chart.isDisposed()) chart.dispose();
      });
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
      confine: true,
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

    const myName = myPlayer?.name?.trim() || t("You", "Bạn");
    const oppName = oppPlayer?.name?.trim() || t("Opponent", "Đối thủ");

    // 1. Workers & Unspent Minerals Chart
    econChart.setOption(
      {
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
            name: t("Workers", "Dân"),
            nameGap: 14,
            nameTextStyle: { color: "#38bdf8", fontSize: 11, padding: [0, 0, 0, 8] },
            splitLine: { lineStyle: { color: "#1e293b" } },
            axisLabel: { color: "#94a3b8", fontSize: 11 },
          },
          {
            type: "value",
            name: t("Unspent Min", "Tiền tồn (Min)"),
            nameGap: 14,
            nameTextStyle: { color: "#f59e0b", fontSize: 11, padding: [0, 8, 0, 0] },
            splitLine: { show: false },
            axisLabel: { color: "#94a3b8", fontSize: 11 },
          },
        ],
        series: [
          {
            name: `${myName} ${t("Workers", "Dân")}`,
            type: "line",
            yAxisIndex: 0,
            smooth: true,
            showSymbol: false,
            lineStyle: { width: 2.5, color: "#38bdf8" },
            itemStyle: { color: "#38bdf8" },
            areaStyle: { color: "rgba(56, 189, 248, 0.12)" },
            data: safeSeriesData(mySeries.workers),
            markArea: { silent: true, data: supplyMarkAreas },
            markLine: jumpMarkLine,
          },
          {
            name: `${oppName} ${t("Workers", "Dân")}`,
            type: "line",
            yAxisIndex: 0,
            smooth: true,
            showSymbol: false,
            lineStyle: { width: 1.5, type: "dashed", color: "#64748b" },
            itemStyle: { color: "#64748b" },
            data: safeSeriesData(oppSeries.workers),
          },
          {
            name: t("Unspent Minerals", "Khoáng sản tồn"),
            type: "line",
            yAxisIndex: 1,
            smooth: true,
            showSymbol: false,
            lineStyle: { width: 2, color: "#f59e0b" },
            itemStyle: { color: "#f59e0b" },
            data: safeSeriesData(mySeries.unspentMinerals),
          },
        ],
      },
      { notMerge: true },
    );

    // 2. Army Value Chart
    armyChart.setOption(
      {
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
          name: t("Army Value", "Giá trị Quân"),
          nameTextStyle: { color: "#10b981", fontSize: 11 },
          splitLine: { lineStyle: { color: "#1e293b" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        series: [
          {
            name: `${myName} ${t("Army", "Quân")}`,
            type: "line",
            smooth: true,
            showSymbol: false,
            lineStyle: { width: 2.5, color: "#10b981" },
            itemStyle: { color: "#10b981" },
            areaStyle: { color: "rgba(16, 185, 129, 0.15)" },
            data: safeSeriesData(mySeries.armyValue),
            markArea: { silent: true, data: supplyMarkAreas },
            markLine: jumpMarkLine,
          },
          {
            name: `${oppName} ${t("Army", "Quân")}`,
            type: "line",
            smooth: true,
            showSymbol: false,
            lineStyle: { width: 2, color: "#f43f5e" },
            itemStyle: { color: "#f43f5e" },
            areaStyle: { color: "rgba(244, 63, 94, 0.08)" },
            data: safeSeriesData(oppSeries.armyValue),
          },
        ],
      },
      { notMerge: true },
    );

    // 3. APM Chart
    apmChart.setOption(
      {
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
          name: t("APM", "APM"),
          nameTextStyle: { color: "#a855f7", fontSize: 11 },
          splitLine: { lineStyle: { color: "#1e293b" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        series: [
          {
            name: `${myName} ${t("APM", "APM")}`,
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
            name: `${oppName} ${t("APM", "APM")}`,
            type: "line",
            smooth: true,
            showSymbol: false,
            lineStyle: { width: 1.5, type: "dashed", color: "#64748b" },
            itemStyle: { color: "#64748b" },
            data: smoothedOppApm,
          },
        ],
      },
      { notMerge: true },
    );

    if (activeLabel) {
      const idx = labels.indexOf(activeLabel);
      if (idx >= 0) {
        econChart.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex: idx });
      }
    }
  }, [labels, mySeries, oppSeries, smoothedMyApm, smoothedOppApm, myPlayer, oppPlayer, supplyMarkAreas, activeLabel, t]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-white">
            {t(
              "Synchronized Match Telemetry (Linked Crosshair — 22.4 loops/s Faster)",
              "Biểu đồ Diễn biến Đồng bộ (Linked Crosshair — Chuẩn Faster 22.4 loops/s)",
            )}
          </h3>
          <p className="text-xs text-slate-400">
            {t(
              "Hover any chart to sync timestamps across all three graphs. Crimson zones highlight Supply Block intervals.",
              "Di chuột trên bất kỳ biểu đồ nào để gióng thẳng thời gian đồng thời. Vùng tô đỏ đánh dấu khoảng Kẹt Supply.",
            )}
          </p>
        </div>
        {activeTimestampSec !== null && (
          <span className="font-mono-tabular rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
            {t("Focused:", "Đang soi mốc:")} {formatMmSs(activeTimestampSec)}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#0d1424] p-3">
          <div className="mb-1 px-2 text-xs font-semibold tracking-wider text-sky-300 uppercase">
            1. {t("Economy: Workers & Unspent Minerals", "Kinh tế: Số dân & Khoáng sản tồn")}
          </div>
          <div ref={econRef} className="h-64 w-full" />
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1424] p-3">
          <div className="mb-1 px-2 text-xs font-semibold tracking-wider text-emerald-300 uppercase">
            2. {t("Army Value Comparison", "Giá trị Quân đội (Army Value)")}
          </div>
          <div ref={armyRef} className="h-52 w-full" />
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0d1424] p-3">
          <div className="mb-1 px-2 text-xs font-semibold tracking-wider text-purple-300 uppercase">
            3. {t("Actions Per Minute (APM)", "Tốc độ thao tác (APM)")}
          </div>
          <div ref={apmRef} className="h-44 w-full" />
        </div>
      </div>
    </div>
  );
}
