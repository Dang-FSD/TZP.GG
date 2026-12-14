import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Info, Loader2, RefreshCw } from "lucide-react";
import type {
  AnalysisCompletedPayload,
  AnalysisTelemetryReadyPayload,
  Locale,
  MatchDetailResponseDTO,
} from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import { MatchDetailView } from "../components/coach/MatchDetailView";
import { getDemoFallbackSnapshot } from "../data/demoFallbackSnapshot";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { getSocket, onSocketConnect } from "../lib/socket";

interface MatchDetailPageProps {
  mode: "demo" | "owned" | "shared";
}

export function MatchDetailPage({ mode }: MatchDetailPageProps) {
  const { userMatchId, shareId } = useParams();
  const { locale } = useAuth();
  const { isVi, t } = useI18n();

  const [detail, setDetail] = useState<MatchDetailResponseDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [autoTranslating, setAutoTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detailRef = useRef<MatchDetailResponseDTO | null>(null);
  const routeKeyRef = useRef<string>("");
  const requestSeqRef = useRef(0);
  const localeRequestRef = useRef<string | null>(null);

  const routeKey = `${mode}:${userMatchId ?? shareId ?? "none"}`;

  const load = useCallback(
    async (overrideLocale?: Locale) => {
      const activeLoc = overrideLocale ?? locale;
      // A locale change is a SOFT refresh: keep the mounted view (scroll position,
      // draft notes, charts) while the target-language report is generated. A route
      // change (different match) must reset the view and show the full loader.
      const routeChanged = routeKeyRef.current !== routeKey;
      if (routeChanged) {
        routeKeyRef.current = routeKey;
        detailRef.current = null;
        setDetail(null);
      }
      const soft = !routeChanged && detailRef.current !== null;
      if (!soft) setLoading(true);
      setError(null);

      const requestId = ++requestSeqRef.current;
      try {
        let next: MatchDetailResponseDTO | null = null;
        if (mode === "demo") {
          // DEPLOY-3: `/demo` must render instantly even while the free-tier backend
          // cold-starts. If the request has not answered within 3s (or fails because
          // the server is asleep), fall back to the bundled snapshot right away.
          let demoTimer: number | undefined;
          try {
            next = await Promise.race([
              api.getDemoMatch(activeLoc),
              new Promise<MatchDetailResponseDTO>((resolve) => {
                demoTimer = window.setTimeout(
                  () => resolve(getDemoFallbackSnapshot(activeLoc)),
                  3000,
                );
              }),
            ]);
          } catch {
            next = getDemoFallbackSnapshot(activeLoc);
          } finally {
            if (demoTimer !== undefined) window.clearTimeout(demoTimer);
          }
        } else if (mode === "shared" && shareId) {
          next = await api.getSharedMatch(shareId, activeLoc);
        } else if (mode === "owned" && userMatchId) {
          next = await api.getMatchDetail(userMatchId, activeLoc);
        }
        if (requestId !== requestSeqRef.current) return;
        if (next) {
          detailRef.current = next;
          setDetail(next);
        }
      } catch (err) {
        if (requestId !== requestSeqRef.current) return;
        // With data already on screen we surface a non-destructive banner instead
        // of replacing the whole report with a red error card (CLI-L01).
        setError(err instanceof Error ? err.message : "Failed to load match report");
      } finally {
        if (requestId === requestSeqRef.current) setLoading(false);
      }
    },
    [mode, shareId, userMatchId, locale, routeKey],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Automatic Locale Sync: ONE source of truth. The view's language button only
  // calls setLocale(); this effect performs the optional coach-locale warmup and
  // the soft reload, so two POSTs can never race each other (CLI-L02).
  useEffect(() => {
    if (
      mode !== "owned" ||
      !userMatchId ||
      !detail ||
      detail.isDemo ||
      !detail.analysis ||
      detail.analysis.status !== "COMPLETED" ||
      detail.analysis.locale === locale ||
      autoTranslating
    ) {
      return;
    }
    const requestKey = `${userMatchId}:${locale}`;
    if (localeRequestRef.current === requestKey) return;
    localeRequestRef.current = requestKey;

    let cancelled = false;
    setAutoTranslating(true);
    api
      .switchCoachLocale(userMatchId, locale)
      .then(() => {
        if (!cancelled) return load(locale);
      })
      .catch(() => {
        // Keep displaying the existing analysis gracefully if Gemini is unavailable
      })
      .finally(() => {
        if (!cancelled) setAutoTranslating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, userMatchId, detail, locale, autoTranslating, load]);

  // While the replay is still being parsed (`players` is empty), re-join the match
  // room on every socket reconnect and refresh as soon as telemetry arrives,
  // with a lightweight 2.5s fallback poll in case Socket.io dropped the event.
  useEffect(() => {
    if (!detail || detail.isDemo || detail.match.players.length > 0) return;
    const id = detail.userMatch.id;
    const socket = getSocket();
    const joinRoom = () => socket.emit("room:join_match", id);
    const unsubscribeConnect = onSocketConnect(joinRoom);
    const onUpdate = (payload: AnalysisTelemetryReadyPayload | AnalysisCompletedPayload) => {
      if (payload.userMatchId === id) void load();
    };
    socket.on("analysis:telemetry_ready", onUpdate);
    socket.on("analysis:completed", onUpdate);

    const pollStartedAt = Date.now();
    const pollTimer = window.setInterval(() => {
      if (Date.now() - pollStartedAt > 180_000) {
        window.clearInterval(pollTimer);
        return;
      }
      void load();
    }, 2500);

    return () => {
      unsubscribeConnect();
      window.clearInterval(pollTimer);
      socket.off("analysis:telemetry_ready", onUpdate);
      socket.off("analysis:completed", onUpdate);
      socket.emit("room:leave_match", id);
    };
  }, [detail, load]);

  // Dynamic OpenGraph & Document Title metadata for shared & owned match reports
  useEffect(() => {
    if (!detail) return;
    const est = detail.analysis?.deterministicSummary?.estimated_performance_rank;
    const overallLbl = est?.overall_rank?.display_label ?? est?.display_label ?? "";
    const macroLbl = est?.macro_rank?.display_label ?? "";
    const microLbl = est?.micro_rank?.display_label ?? "";
    const verdict = detail.analysis?.aiReport?.headline_verdict ?? "";

    const title = `TZP.GG · ${detail.match.metadata.matchup} · ${detail.match.metadata.mapName}${
      overallLbl ? ` (${overallLbl})` : ""
    }`;
    const desc = [
      overallLbl ? `Overall ${overallLbl}` : null,
      macroLbl ? `Macro ${macroLbl}` : null,
      microLbl ? `Micro ${microLbl}` : null,
      verdict,
    ]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 240);

    document.title = title;
    const setMeta = (attr: "property" | "name", key: string, content: string) => {
      if (!content) return;
      let el = document.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute("content", content);
    };
    setMeta("property", "og:title", title);
    setMeta("property", "og:description", desc);
    setMeta("name", "description", desc);
    return () => {
      document.title = "TZP.GG — StarCraft II Analysis Platform";
    };
  }, [detail]);

  if (loading && !detail) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin text-sky-400" />
        <span className="text-sm">{isVi ? "Đang tải dữ liệu mổ băng..." : "Loading replay report..."}</span>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-950/20 p-8 text-center">
        <p className="text-sm font-semibold text-rose-300">{error || "Report not found."}</p>
        <Link
          to="/upload"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {isVi ? "Về trang Upload" : "Back to Upload"}
        </Link>
      </div>
    );
  }

  const backLink = (
    <Link
      to="/upload"
      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-sky-300"
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      {isVi ? "Quay lại Upload & Lịch sử" : "Back to Upload & History"}
    </Link>
  );

  const softErrorBanner = error ? (
    <div className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-2.5 text-xs font-semibold text-amber-100">
      {isVi
        ? `Không làm mới được báo cáo (${error}). Đang giữ bản dữ liệu hiện tại.`
        : `Could not refresh the report (${error}). Keeping the current data on screen.`}
    </div>
  ) : null;

  // `MatchSchema.players` explicitly allows zero entries while parsing/queued.
  if (detail.match.players.length === 0) {
    return (
      <div className="space-y-4">
        {backLink}
        {softErrorBanner}
        <div className="rounded-2xl border border-sky-500/35 bg-gradient-to-br from-sky-950/35 via-[#111827] to-[#0b1220] p-8 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-sky-400" />
          <h1 className="mt-3 text-lg font-extrabold text-white">
            {isVi ? "Replay đang được xử lý..." : "Replay is still processing..."}
          </h1>
          <p className="mx-auto mt-1.5 max-w-xl text-sm leading-relaxed text-slate-400">
            {isVi
              ? "Hệ thống đang giải mã .SC2Replay và xác định 2 người chơi. Trang sẽ tự cập nhật ngay khi telemetry sẵn sàng."
              : "The pipeline is decoding the .SC2Replay and resolving both players. This page refreshes automatically as soon as telemetry is ready."}
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={() => void load()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {isVi ? "Kiểm tra lại" : "Check again"}
          </button>
        </div>
      </div>
    );
  }

  const quotaReached =
    detail.coachSkippedReason === "BETA_DAILY_QUOTA_REACHED" ||
    detail.analysis?.coachSkippedReason === "BETA_DAILY_QUOTA_REACHED";

  return (
    <div className="space-y-4">
      {backLink}

      {autoTranslating && (
        <div className="flex items-center gap-2 rounded-xl border border-sky-500/35 bg-sky-950/35 px-4 py-2.5 text-xs font-semibold text-sky-200">
          <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
          {t("match.autoTranslating")}
        </div>
      )}
      {quotaReached && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-950/30 px-4 py-3 text-xs text-amber-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div className="space-y-0.5">
            <div className="font-bold text-amber-200">
              {t("beta.quotaReachedTitle", { limit: detail.betaDailyAiLimit ?? 12 })}
            </div>
            <p className="leading-relaxed text-amber-100/85">
              {t("beta.quotaReachedBody", { limit: detail.betaDailyAiLimit ?? 12 })}
            </p>
          </div>
        </div>
      )}
      {softErrorBanner}

      <MatchDetailView
        detail={detail}
        onRefresh={load}
        readOnlyShare={mode === "shared"}
        localeSwitchPending={autoTranslating}
      />
    </div>
  );
}
