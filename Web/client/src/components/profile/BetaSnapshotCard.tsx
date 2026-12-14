import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Medal,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
} from "lucide-react";
import type {
  BetaProgressSnapshotDTO,
  BetaProgressSnapshotReadyDTO,
  BetaSnapshotMetricDTO,
  Locale,
} from "@tzp/shared-types";
import { useI18n, type I18nKey } from "../../i18n";
import { api } from "../../lib/api";
import { Sc2RankBadge } from "../rank/Sc2RankBadge";

type BetaSnapshotRace = "ALL" | "Terran" | "Zerg" | "Protoss";

interface BetaSnapshotCardProps {
  /** Mirrors the `/profile` race tab so the snapshot follows the visible filter. */
  race: BetaSnapshotRace;
  /** `ProfileStatsDTO.updatedAt` — refresh after every freshly analyzed match. */
  refreshKey?: string;
}

const METRIC_LABEL_KEYS: Record<BetaSnapshotMetricDTO["key"], I18nKey> = {
  workersAt5m: "betaSnapshot.workersAt5m",
  supplyBlockBefore6mSec: "betaSnapshot.supplyBlock",
  spendingQuotient: "betaSnapshot.sq",
  macroScore: "betaSnapshot.macroScore",
};

const NUMBER_FORMAT: Record<Locale, Intl.NumberFormat> = {
  en: new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }),
  vi: new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }),
};

function formatMetricValue(
  key: BetaSnapshotMetricDTO["key"],
  value: number,
  locale: Locale,
): string {
  const formatted = NUMBER_FORMAT[locale].format(value);
  if (key === "supplyBlockBefore6mSec") return `${formatted}s`;
  if (key === "macroScore") return `${Math.round(value)}/100`;
  return formatted;
}

function formatDelta(metric: BetaSnapshotMetricDTO, locale: Locale): string {
  if (Math.abs(metric.delta) < 0.05) return "0";
  const formatted = NUMBER_FORMAT[locale].format(metric.delta);
  const sign = metric.delta > 0 ? "+" : "";
  const unit = metric.key === "supplyBlockBefore6mSec" ? "s" : "";
  const pct =
    metric.deltaPct === null
      ? ""
      : ` (${metric.deltaPct > 0 ? "+" : ""}${NUMBER_FORMAT[locale].format(metric.deltaPct)}%)`;
  return `${sign}${formatted}${unit}${pct}`;
}

function deltaTone(metric: BetaSnapshotMetricDTO): string {
  if (Math.abs(metric.delta) < 0.05) return "text-slate-400";
  return metric.improved ? "text-emerald-300" : "text-rose-300";
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

function buildMarkdown(
  snapshot: BetaProgressSnapshotReadyDTO,
  t: (key: I18nKey, vars?: Record<string, string | number>) => string,
  locale: Locale,
): string {
  const baselineTitle = snapshot.preliminary
    ? t("betaSnapshot.firstN", { count: snapshot.baseline.matches })
    : t("betaSnapshot.first3");
  const currentTitle = snapshot.preliminary
    ? t("betaSnapshot.latestN", { count: snapshot.current.matches })
    : t("betaSnapshot.latest3");

  const lines: string[] = [
    `## ${t("betaSnapshot.mdTitle")} — ${snapshot.tester.displayName}`,
    "",
    `**${t("betaSnapshot.testerMeta", {
      race: snapshot.tester.race,
      days: snapshot.tester.daysActive,
      matches: snapshot.tester.matchesAnalyzed,
    })}**`,
    "",
    `| ${t("betaSnapshot.metric")} | ${baselineTitle} | ${currentTitle} | ${t("betaSnapshot.delta")} |`,
    "| --- | --- | --- | --- |",
    ...snapshot.metrics.map(
      (metric) =>
        `| ${t(METRIC_LABEL_KEYS[metric.key])} | ${formatMetricValue(
          metric.key,
          metric.baseline,
          locale,
        )} | ${formatMetricValue(metric.key, metric.current, locale)} | ${formatDelta(
          metric,
          locale,
        )} |`,
    ),
    `| ${t("betaSnapshot.macroRank")} | ${snapshot.macroRank.baseline.displayLabel} (${snapshot.macroRank.baseline.score}) | ${snapshot.macroRank.current.displayLabel} (${snapshot.macroRank.current.score}) | ${snapshot.macroRank.baseline.score} → ${snapshot.macroRank.current.score} |`,
    "",
    `- ${t("betaSnapshot.drillsPassed", { count: snapshot.drillsPassed })}`,
    `- ${t("betaSnapshot.badgesEarned", { count: snapshot.badgesEarned })}`,
  ];

  if (snapshot.preliminary) {
    lines.push("", `> ${t("betaSnapshot.preliminaryHint", { count: snapshot.matchesCount })}`);
  }
  lines.push("", t("betaSnapshot.mdFooter"));
  return lines.join("\n");
}

/**
 * DEPLOY-6 — shareable "3 games before → 3 games after" Closed Beta case study.
 * The server does the aggregation; this card only presents, anonymizes and copies.
 */
export function BetaSnapshotCard({ race, refreshKey }: BetaSnapshotCardProps) {
  const { t, locale } = useI18n();
  const [snapshot, setSnapshot] = useState<BetaProgressSnapshotDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [anonymize, setAnonymize] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    api
      .getBetaSnapshot(race, anonymize)
      .then((data) => {
        if (!cancelled) setSnapshot(data);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn("[TZP.GG Profile] Beta progress snapshot failed:", err);
        setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [race, anonymize, refreshKey, reloadKey]);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const ready = snapshot?.eligible ? snapshot : null;
  const baselineTitle = ready?.preliminary
    ? t("betaSnapshot.firstN", { count: ready.baseline.matches })
    : t("betaSnapshot.first3");
  const currentTitle = ready?.preliminary
    ? t("betaSnapshot.latestN", { count: ready.current.matches })
    : t("betaSnapshot.latest3");

  const handleCopy = () => {
    if (!ready) return;
    void copyText(buildMarkdown(ready, t, locale)).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2400);
    });
  };

  return (
    <section
      id="beta-progress-snapshot"
      className="relative overflow-hidden rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-[#0a1b19] via-[#0d1626] to-[#0a0f1c] p-5 shadow-2xl shadow-emerald-950/20 sm:p-7"
    >
      <div className="pointer-events-none absolute -right-24 -top-24 h-60 w-60 rounded-full bg-emerald-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 left-1/4 h-56 w-56 rounded-full bg-sky-500/10 blur-3xl" />

      <div className="relative">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/30 bg-gradient-to-br from-emerald-500/25 to-teal-500/10 text-emerald-300">
              <Trophy className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-black tracking-tight text-white">
                  {t("betaSnapshot.title")}
                </h2>
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black tracking-wider text-emerald-300">
                  BEFORE → AFTER
                </span>
                {loading && snapshot && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-300" />
                )}
              </div>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
                {t("betaSnapshot.subtitle")}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={anonymize}
              onClick={() => setAnonymize((value) => !value)}
              title={t("betaSnapshot.anonymizeHint")}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-bold transition ${
                anonymize
                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                  : "border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500 hover:text-white"
              }`}
            >
              {anonymize ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              {t("betaSnapshot.anonymize")}
              <span
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition ${
                  anonymize ? "bg-emerald-400/80" : "bg-slate-700"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-all ${
                    anonymize ? "left-3.5" : "left-0.5"
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              disabled={!ready}
              onClick={handleCopy}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 px-3.5 py-2 text-[11px] font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:from-slate-700 disabled:to-slate-700 disabled:text-slate-400 disabled:shadow-none"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? t("betaSnapshot.copied") : t("betaSnapshot.copyMarkdown")}
            </button>
          </div>
        </header>

        {error && !snapshot ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-950/20 px-4 py-3">
            <p className="inline-flex items-center gap-2 text-xs font-semibold text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {t("betaSnapshot.loadError")}
            </p>
            <button
              type="button"
              onClick={() => setReloadKey((value) => value + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] font-bold text-amber-200 transition hover:bg-amber-500/20"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t("common.refresh")}
            </button>
          </div>
        ) : !snapshot ? (
          <div className="mt-5 space-y-2.5">
            <div className="h-16 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="h-12 animate-pulse rounded-xl border border-slate-800 bg-slate-900/50" />
              <div className="h-12 animate-pulse rounded-xl border border-slate-800 bg-slate-900/50" />
            </div>
            <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t("common.loading")}
            </p>
          </div>
        ) : !snapshot.eligible ? (
          <div className="mt-5 rounded-2xl border border-slate-800 bg-[#0b1220]/90 p-5">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-200">
                <Lock className="h-4 w-4 text-amber-300" />
                {t("betaSnapshot.locked")}
              </span>
              <span className="font-mono-tabular text-sm font-black text-emerald-300">
                {t("betaSnapshot.progressCount", {
                  count: snapshot.matchesCount,
                  required: snapshot.minRequired,
                })}
              </span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-400 transition-all"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((snapshot.matchesCount / snapshot.minRequired) * 100),
                  )}%`,
                }}
              />
            </div>
            <p className="mt-3 text-xs font-semibold leading-relaxed text-slate-300">
              {t("betaSnapshot.progress", {
                remaining: Math.max(0, snapshot.minRequired - snapshot.matchesCount),
              })}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              {t("betaSnapshot.progressHint")}
            </p>
          </div>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-teal-500 text-xs font-black text-slate-950 shadow-lg shadow-emerald-500/20">
                  {snapshot.tester.displayName.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-black text-white">
                      {snapshot.tester.displayName}
                    </span>
                    {snapshot.preliminary && (
                      <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-black tracking-wide text-amber-300">
                        {t("betaSnapshot.preliminary")}
                      </span>
                    )}
                    {snapshot.anonymized && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                        <ShieldCheck className="h-3 w-3 text-emerald-300" />
                        {t("betaSnapshot.anonymizeOn")}
                      </span>
                    )}
                  </div>
                  <div className="font-mono-tabular mt-0.5 text-[11px] text-slate-400">
                    {t("betaSnapshot.testerMeta", {
                      race: snapshot.tester.race,
                      days: snapshot.tester.daysActive,
                      matches: snapshot.tester.matchesAnalyzed,
                    })}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                {t("betaSnapshot.anonymizeHint")}
              </span>
            </div>

            {snapshot.preliminary && (
              <p className="mt-3 rounded-xl border border-amber-500/25 bg-amber-950/15 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">
                {t("betaSnapshot.preliminaryHint", { count: snapshot.matchesCount })}
              </p>
            )}

            <div className="mt-4 overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1220]/80">
              <div className="hidden grid-cols-[1.45fr_1fr_1fr_1.15fr] gap-2 border-b border-slate-800 bg-slate-900/70 px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-400 md:grid">
                <span>{t("betaSnapshot.metric")}</span>
                <span className="text-right">{baselineTitle}</span>
                <span className="text-right">{currentTitle}</span>
                <span className="text-right">{t("betaSnapshot.delta")}</span>
              </div>

              <div className="divide-y divide-slate-800/80">
                {snapshot.metrics.map((metric) => (
                  <div
                    key={metric.key}
                    className="grid grid-cols-2 gap-x-3 gap-y-1 px-4 py-3 md:grid-cols-[1.45fr_1fr_1fr_1.15fr] md:items-center md:gap-2"
                  >
                    <div className="col-span-2 flex items-center gap-2 md:col-span-1">
                      {metric.improved ? (
                        <TrendingUp className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : Math.abs(metric.delta) < 0.05 ? (
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      ) : (
                        <TrendingDown className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      )}
                      <span className="text-xs font-bold text-slate-200">
                        {t(METRIC_LABEL_KEYS[metric.key])}
                      </span>
                    </div>
                    <div className="text-left md:text-right">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 md:hidden">
                        {t("betaSnapshot.before")}
                      </div>
                      <span className="font-mono-tabular text-sm font-black text-slate-300">
                        {formatMetricValue(metric.key, metric.baseline, locale)}
                      </span>
                    </div>
                    <div className="text-right">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 md:hidden">
                        {t("betaSnapshot.after")}
                      </div>
                      <span className="font-mono-tabular text-sm font-black text-white">
                        {formatMetricValue(metric.key, metric.current, locale)}
                      </span>
                    </div>
                    <div className="col-span-2 text-right md:col-span-1">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 md:hidden">
                        {t("betaSnapshot.delta")}
                      </div>
                      <span
                        className={`font-mono-tabular text-xs font-black ${deltaTone(metric)}`}
                      >
                        {formatDelta(metric, locale)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 rounded-2xl border border-amber-500/25 bg-gradient-to-r from-amber-950/20 via-[#0b1220] to-[#0b1220] p-4">
              <div className="mb-3 flex items-center gap-2">
                <Medal className="h-4 w-4 text-amber-300" />
                <span className="text-[11px] font-black uppercase tracking-wider text-amber-200">
                  {t("betaSnapshot.macroRank")}
                </span>
              </div>
              <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
                <div className="flex items-center gap-3">
                  <Sc2RankBadge league={snapshot.macroRank.baseline.displayLabel} size="sm" />
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      {baselineTitle}
                    </div>
                    <div className="font-mono-tabular text-lg font-black text-slate-200">
                      {snapshot.macroRank.baseline.score}
                      <span className="text-xs text-slate-500">/100</span>
                    </div>
                    <div className="text-[11px] font-semibold text-slate-400">
                      {snapshot.macroRank.baseline.displayLabel}
                    </div>
                  </div>
                </div>
                <ArrowRight className="mx-auto hidden h-5 w-5 text-amber-400 sm:block" />
                <div className="flex items-center gap-3 sm:justify-end">
                  <Sc2RankBadge league={snapshot.macroRank.current.displayLabel} size="sm" />
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                      {currentTitle}
                    </div>
                    <div className="font-mono-tabular text-lg font-black text-emerald-300">
                      {snapshot.macroRank.current.score}
                      <span className="text-xs text-emerald-500/70">/100</span>
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-200/80">
                      {snapshot.macroRank.current.displayLabel}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-bold text-emerald-200">
                <Target className="h-3.5 w-3.5" />
                {t("betaSnapshot.drillsPassed", { count: snapshot.drillsPassed })}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-bold text-amber-200">
                <Medal className="h-3.5 w-3.5" />
                {t("betaSnapshot.badgesEarned", { count: snapshot.badgesEarned })}
              </span>
              <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] text-slate-500">
                <Lock className="h-3 w-3" />
                {t("betaSnapshot.footerNote")}
              </span>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
