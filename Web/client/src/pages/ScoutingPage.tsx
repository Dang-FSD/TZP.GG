import { useEffect, useRef, useState } from "react";
import * as echarts from "echarts";
import { AlertTriangle, Loader2, Radar, Search, ShieldCheck } from "lucide-react";
import type { ScoutingReportDTO, ScoutingSearchItemDTO } from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import {
  localizeSmurfLevel,
  localizeSmurfSignal,
  localizeSmurfSummary,
  useI18n,
} from "../i18n";
import { api } from "../lib/api";
import { raceBadgeClass } from "../lib/format";

/** ECharts must never receive NaN / null / Infinity for MMR values (CLI-U04). */
function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

export function ScoutingPage() {
  const { locale } = useAuth();
  const { isVi, t } = useI18n();

  const [query, setQuery] = useState("");
  const [region, setRegion] = useState("ALL");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<ScoutingSearchItemDTO[]>([]);
  const [searchSource, setSearchSource] = useState<string>("");
  const [report, setReport] = useState<ScoutingReportDTO | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chartRef = useRef<HTMLDivElement | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    setError(null);
    try {
      const res = await api.searchScouting(query.trim(), region);
      setResults(res.items);
      setSearchSource(res.source);
      if (res.items.length === 0) {
        setError(
          res.source === "fallback_degraded"
            ? isVi
              ? "SC2 Pulse API đang tạm giới hạn tốc độ hoặc mất kết nối — thử lại sau vài giây."
              : "SC2 Pulse API is temporarily throttled or unreachable."
            : isVi
              ? "Không tìm thấy nhân vật SC2 phù hợp."
              : "No matching SC2 character found.",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setSearching(false);
    }
  };

  const handleSelectCharacter = async (item: ScoutingSearchItemDTO) => {
    setLoadingReport(true);
    setError(null);
    try {
      const rep = await api.getScoutingReport(item.characterId, item.name);
      setReport(rep);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load character report");
    } finally {
      setLoadingReport(false);
    }
  };

  useEffect(() => {
    const el = chartRef.current;
    if (!el || !report) return;

    const points = report.mmrHistory
      .map((point) => ({ date: point.date, mmr: finiteNumber(point.mmr) }))
      .filter((point): point is { date: string; mmr: number } => point.mmr !== null);
    if (points.length === 0) return;

    const chart = echarts.init(el);
    chart.setOption({
      grid: { left: 52, right: 20, top: 24, bottom: 28 },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "rgba(15,23,42,0.95)",
        borderColor: "#334155",
        textStyle: { color: "#f8fafc" },
      },
      xAxis: {
        type: "category",
        data: points.map((point) => point.date),
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitLine: { lineStyle: { color: "#1e293b" } },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
      },
      series: [
        {
          name: "MMR",
          type: "line",
          smooth: true,
          lineStyle: { width: 2.5, color: "#f59e0b" },
          itemStyle: { color: "#f59e0b" },
          areaStyle: { color: "rgba(245,158,11,0.15)" },
          data: points.map((point) => point.mmr),
        },
      ],
    });

    const onResize = () => {
      if (!chart.isDisposed()) chart.resize();
    };
    window.addEventListener("resize", onResize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(onResize);
      ro.observe(el);
    }

    return () => {
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
      if (!chart.isDisposed()) chart.dispose();
    };
  }, [report]);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <Radar className="h-6 w-6 text-amber-400" />
          <div>
            <h1 className="text-xl font-extrabold text-white">{t("scouting.title")}</h1>
            <p className="text-xs text-slate-400">{t("scouting.subtitle")}</p>
          </div>
        </div>

        <form onSubmit={handleSearch} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute top-3 left-3.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("scouting.placeholder")}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pr-4 pl-10 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
          <select
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm font-semibold text-slate-200"
          >
            <option value="ALL">{t("common.allRegions")}</option>
            <option value="US">{t("common.regionUs")}</option>
            <option value="EU">{t("common.regionEu")}</option>
            <option value="KR">{t("common.regionKr")}</option>
          </select>
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
          >
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            {t("scouting.searchBtn")}
          </button>
        </form>

        {error && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs text-amber-200">
            {error}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Search Results */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold tracking-wider text-slate-300 uppercase">
              {t("scouting.matchedProfiles")} ({results.length})
            </h2>
            {searchSource && (
              <span className="text-[11px] text-slate-500">
                {searchSource === "sc2pulse_live"
                  ? t("scouting.sourceLive")
                  : searchSource === "sc2pulse_cache"
                    ? t("scouting.sourceCache")
                    : t("scouting.sourceDegraded")}
              </span>
            )}
          </div>
          <div className="space-y-2">
            {results.map((item) => (
              <button
                key={item.characterId}
                type="button"
                onClick={() => handleSelectCharacter(item)}
                className={`flex w-full items-center justify-between rounded-xl border p-3 text-left transition ${
                  report?.characterId === item.characterId
                    ? "border-amber-500/60 bg-amber-500/10"
                    : "border-slate-800 bg-[#0b1220] hover:border-slate-600"
                }`}
              >
                <div>
                  <div className="font-bold text-white">
                    {item.clanTag ? `[${item.clanTag}] ` : ""}
                    {item.name}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs">
                    <span className={`rounded border px-1.5 py-0.5 ${raceBadgeClass(item.mainRace)}`}>
                      {item.mainRace}
                    </span>
                    <span className="text-slate-400">
                      {item.region} · {item.league}
                    </span>
                  </div>
                </div>
                <div className="text-right font-mono-tabular">
                  <div className="text-sm font-extrabold text-amber-300">
                    {item.currentMmr ?? "—"} MMR
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {t("common.peak")} {item.peakMmr ?? "—"} · {item.gamesPlayed} {t("common.games")}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Character Report & Smurf Risk Card */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-7">
          {loadingReport ? (
            <div className="flex h-64 items-center justify-center text-slate-400">
              <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
            </div>
          ) : report ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-extrabold text-white">
                    {report.clanTag ? `[${report.clanTag}] ` : ""}
                    {report.name}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {report.region} · {report.mainRace} · {report.league} · {report.totalGames}{" "}
                    {t("common.games")} ({report.winratePct}% {t("common.winrate")})
                  </p>
                </div>
                <div className="font-mono-tabular text-right">
                  <div className="text-2xl font-black text-amber-400">
                    {report.currentMmr ?? "—"} MMR
                  </div>
                  <div className="text-xs text-slate-400">
                    {t("common.peak")}: {report.peakMmr ?? "—"} MMR
                  </div>
                </div>
              </div>

              {/* Smurf Assessment Banner */}
              <div
                className={`rounded-xl border p-4 ${
                  report.smurfAssessment.level === "HIGH"
                    ? "border-rose-500/40 bg-rose-950/30"
                    : report.smurfAssessment.level === "MEDIUM"
                      ? "border-amber-500/40 bg-amber-950/30"
                      : "border-emerald-500/30 bg-emerald-950/25"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-white">
                    {report.smurfAssessment.level === "LOW" ? (
                      <ShieldCheck className="h-5 w-5 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="h-5 w-5 text-amber-400" />
                    )}
                    <span>
                      {t("scouting.smurfLevelLabel")}{" "}
                      {localizeSmurfLevel(report.smurfAssessment.level, locale)}
                    </span>
                  </div>
                  <span className="font-mono-tabular rounded-md bg-slate-900 px-2.5 py-0.5 text-xs font-bold text-white">
                    {t("common.score")} {report.smurfAssessment.score}/100
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-300">
                  {localizeSmurfSummary(
                    report.smurfAssessment.level,
                    report.smurfAssessment.summary,
                    locale,
                  )}
                </p>
                {report.smurfAssessment.signals.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {report.smurfAssessment.signals.map((sig) => {
                      const locSig = localizeSmurfSignal(sig, locale);
                      return (
                        <span
                          key={sig.code}
                          title={locSig.detail}
                          className="rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1 text-xs text-slate-200"
                        >
                          <strong>{locSig.label}</strong> (+{sig.weight})
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* MMR History ECharts */}
              <div>
                <h3 className="mb-2 text-xs font-bold tracking-wider text-slate-400 uppercase">
                  {isVi ? "Biểu đồ Biến động MMR Gần đây" : "Recent MMR Trend"}
                </h3>
                {report.mmrHistory.length > 0 ? (
                  <div ref={chartRef} className="h-56 w-full rounded-xl border border-slate-800 bg-[#0b1220]" />
                ) : (
                  <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-6 text-center text-xs text-slate-500">
                    {isVi ? "Không có dữ liệu lịch sử MMR gần đây." : "No recent MMR history available."}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center text-sm text-slate-500">
              {isVi
                ? "Tìm kiếm và chọn một hồ sơ bên trái để xem lịch sử MMR & phân tích Smurf."
                : "Search and select a player on the left to inspect MMR history & smurf signals."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
