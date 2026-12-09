import { useEffect, useRef } from "react";
import * as echarts from "echarts";
import type { Locale, TrendPointDTO } from "@tzp/shared-types";

interface ProfileTrendChartProps {
  series: TrendPointDTO[];
  locale: Locale;
  onSelectMatch?: (userMatchId: string) => void;
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function ProfileTrendChart({
  series,
  locale,
  onSelectMatch,
}: ProfileTrendChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const isVi = locale === "vi";

  // Dispose chart cleanly on unmount or when switching to empty state
  useEffect(() => {
    if (series.length === 0 && chartRef.current) {
      chartRef.current.dispose();
      chartRef.current = null;
    }
  }, [series.length]);

  useEffect(() => {
    return () => {
      if (chartRef.current) {
        chartRef.current.dispose();
        chartRef.current = null;
      }
    };
  }, []);

  // Lazy-initialize ECharts whenever the chart container is mounted AND series has data
  useEffect(() => {
    const el = containerRef.current;
    if (!el || series.length === 0) return;

    let chart = chartRef.current;
    if (!chart || chart.isDisposed()) {
      chart = echarts.init(el, undefined, { renderer: "canvas" });
      chartRef.current = chart;
    }

    const sanitized = series.map((pt) => ({
      ...pt,
      overallScore: safeNum(pt.overallScore, 50),
      macroScore: safeNum(pt.macroScore, 50),
      microScore: safeNum(pt.microScore, 50),
      sq: safeNum(pt.sq, 0),
      apm: safeNum(pt.apm, 0),
    }));

    const labels = sanitized.map((pt) => pt.label);
    const maxY =
      Math.max(
        105,
        ...sanitized.map((pt) => Math.max(pt.overallScore, pt.macroScore, pt.microScore, pt.sq)),
      ) + 10;

    chart.setOption(
      {
        animationDuration: 400,
        tooltip: {
          trigger: "axis",
          backgroundColor: "rgba(15, 23, 42, 0.96)",
          borderColor: "#334155",
          textStyle: { color: "#f1f5f9", fontSize: 12 },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [];
            const idx = (list[0] as { dataIndex?: number } | undefined)?.dataIndex ?? 0;
            const pt = sanitized[idx];
            if (!pt) return "";
            const resBadge =
              pt.result === "Win"
                ? `<span style="color:#34d399;font-weight:700">WIN</span>`
                : `<span style="color:#fb7185;font-weight:700">LOSS</span>`;
            return [
              `<div style="font-weight:700;margin-bottom:4px">${pt.mapName} (${pt.matchup}) · ${resBadge}</div>`,
              `<div>Overall: <b style="color:#38bdf8">${pt.overallScore}/100</b></div>`,
              `<div>Macro: <b style="color:#34d399">${pt.macroScore}/100</b></div>`,
              `<div>Micro: <b style="color:#c084fc">${pt.microScore}/100</b></div>`,
              `<div>SQ: <b style="color:#fbbf24">${pt.sq}</b> · APM: <b>${Math.round(pt.apm)}</b></div>`,
            ].join("");
          },
        },
        legend: {
          top: 2,
          left: "center",
          itemGap: 18,
          textStyle: { color: "#cbd5e1", fontSize: 11 },
        },
        grid: { left: 48, right: 24, top: 44, bottom: 28 },
        xAxis: {
          type: "category",
          data: labels,
          boundaryGap: sanitized.length <= 1,
          axisLine: { lineStyle: { color: "#334155" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        yAxis: {
          type: "value",
          min: 0,
          max: Math.ceil(maxY / 10) * 10,
          splitLine: { lineStyle: { color: "#1e293b" } },
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        series: [
          {
            name: isVi ? "Tổng thể (Overall)" : "Overall Score",
            type: "line",
            smooth: true,
            symbol: "circle",
            symbolSize: 7,
            lineStyle: { width: 3, color: "#38bdf8" },
            itemStyle: { color: "#38bdf8" },
            areaStyle: { color: "rgba(56, 189, 248, 0.12)" },
            data: sanitized.map((pt) => pt.overallScore),
          },
          {
            name: "Macro Score",
            type: "line",
            smooth: true,
            symbol: "circle",
            symbolSize: 5,
            lineStyle: { width: 2, color: "#34d399" },
            itemStyle: { color: "#34d399" },
            data: sanitized.map((pt) => pt.macroScore),
          },
          {
            name: "Micro Score",
            type: "line",
            smooth: true,
            symbol: "circle",
            symbolSize: 5,
            lineStyle: { width: 2, color: "#c084fc" },
            itemStyle: { color: "#c084fc" },
            data: sanitized.map((pt) => pt.microScore),
          },
          {
            name: "Spending Quotient (SQ)",
            type: "line",
            smooth: true,
            symbol: "diamond",
            symbolSize: 5,
            lineStyle: { width: 1.8, type: "dashed", color: "#fbbf24" },
            itemStyle: { color: "#fbbf24" },
            data: sanitized.map((pt) => pt.sq),
          },
        ],
      },
      true,
    );

    chart.resize();

    chart.off("click");
    if (onSelectMatch) {
      chart.on("click", (ev) => {
        const pt = sanitized[ev.dataIndex];
        if (pt) onSelectMatch(pt.userMatchId);
      });
    }

    // Robust ResizeObserver for Electron desktop window resize & tab transitions
    const onWindowResize = () => chart?.resize();
    window.addEventListener("resize", onWindowResize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        if (chartRef.current && !chartRef.current.isDisposed()) {
          chartRef.current.resize();
        }
      });
      ro.observe(el);
    }

    return () => {
      window.removeEventListener("resize", onWindowResize);
      ro?.disconnect();
    };
  }, [series, isVi, onSelectMatch]);

  if (series.length === 0) {
    return (
      <div className="flex min-h-[280px] items-center justify-center rounded-xl border border-slate-800 bg-[#0b1220] px-4 text-center text-sm text-slate-400">
        {isVi
          ? "Chưa có dữ liệu chuỗi trận — hãy upload hoặc bấm \"Quét thư mục Replay\" để theo dõi biểu đồ tiến bộ."
          : "No match history yet — upload a replay or scan local replays to track progression."}
      </div>
    );
  }

  return <div ref={containerRef} className="min-h-[288px] h-72 w-full" />;
}
