import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FlaskConical,
  Laptop,
  Loader2,
  Lock,
  Play,
  Radar,
  Radio,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import type {
  AgentConnectionPayload,
  AnalysisCompletedPayload,
  AnalysisProgressPayload,
  AnalysisTelemetryReadyPayload,
  LiveScoutingPayload,
} from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import {
  localizeAgentNote,
  localizeSmurfLevel,
  localizeSmurfSignal,
  localizeSmurfSummary,
  useI18n,
} from "../i18n";
import { api } from "../lib/api";
import { getDesktopBridge } from "../lib/desktopBridge";
import { raceBadgeClass } from "../lib/format";
import { getSocket } from "../lib/socket";

type LivePhase = "IDLE" | "LOADING" | "IN_GAME_PASSIVE" | "POST_GAME";

const PHASE_META: Array<{
  key: LivePhase;
  titleVi: string;
  titleEn: string;
  descVi: string;
  descEn: string;
}> = [
  {
    key: "IDLE",
    titleVi: "1. IDLE · Ngoài sảnh",
    titleEn: "1. IDLE · Lobby",
    descVi: "Đang chờ ngoài sảnh StarCraft II.",
    descEn: "Waiting in the StarCraft II lobby.",
  },
  {
    key: "LOADING",
    titleVi: "2. LOADING · Tải trận",
    titleEn: "2. LOADING · Match Load",
    descVi: "Tự bật thẻ Popup soi đối thủ gọn ở góc phải.",
    descEn: "Auto-shows compact opponent popup at top-right.",
  },
  {
    key: "IN_GAME_PASSIVE",
    titleVi: "3. IN_GAME_PASSIVE",
    titleEn: "3. IN_GAME_PASSIVE",
    descVi: "Tự ẩn Popup & yên lặng 100% — trả lại toàn màn hình.",
    descEn: "Auto-hides popup & stays 100% silent in-game.",
  },
  {
    key: "POST_GAME",
    titleVi: "4. POST_GAME · Xong trận",
    titleEn: "4. POST_GAME · Match End",
    descVi: "Tự bắt file .SC2Replay mới, phân tích & báo kết quả.",
    descEn: "Auto-captures new .SC2Replay, analyzes & notifies.",
  },
];

/**
 * Compact frameless Loading Screen Popup rendered inside Electron `loadingPopupWindow`
 * via `/live?mode=popup` (~420x236px, top-right, non-focus-stealing).
 */
function CompactLoadingPopupCard({
  scouting,
  onClose,
}: {
  scouting: LiveScoutingPayload | null;
  onClose: () => void;
}) {
  const { locale, isVi, t } = useI18n();
  const isAi = scouting?.opponentType === "computer";
  const report = scouting?.scoutingReport ?? null;
  const recentForm = report?.recentForm ?? [];
  const recent20Wr = report?.recent20WinratePct ?? report?.winratePct ?? null;
  // `signed_out` is only emitted by the server/desktop; legacy payloads fall
  // back to report/note heuristics so the popup never shows a blank card.
  const enrichState =
    scouting?.enrichState ??
    (report
      ? "ready"
      : scouting?.note?.toLowerCase().includes("fetching")
        ? "loading"
        : "unavailable");

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-transparent p-1.5 select-none">
      <div className="flex h-full w-full flex-col justify-between overflow-hidden rounded-2xl border border-slate-700/90 bg-[#0b1120]/96 p-3.5 shadow-2xl shadow-black/80 backdrop-blur-md">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 pb-2">
          <div className="flex items-center gap-2">
            <div className="flex h-5 w-5 items-center justify-center rounded bg-gradient-to-br from-sky-500 via-indigo-500 to-purple-600 text-[9px] font-black text-white">
              TZP
            </div>
            {isAi ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-black tracking-wider text-sky-300 uppercase">
                <Bot className="h-3.5 w-3.5 text-sky-400" />
                {t("live.popupAiBadge")}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] font-black tracking-wider text-amber-300 uppercase">
                <Radar className="h-3.5 w-3.5 animate-pulse text-amber-400" />
                {t("live.popupScoutBadge")}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            title={t("live.popupDismiss")}
            className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/90 text-slate-400 transition hover:border-slate-600 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Body */}
        {!scouting ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-xs text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
            {t("live.popupLoading")}
          </div>
        ) : isAi ? (
          <div className="flex flex-1 flex-col justify-center gap-2.5 py-1">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-xl font-black text-white">
                  {scouting.opponentName}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded border px-2 py-0.5 text-[10px] font-bold ${raceBadgeClass(
                      scouting.opponentRace,
                    )}`}
                  >
                    {scouting.opponentRace}
                  </span>
                  <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-[10px] font-bold text-indigo-200 ring-1 ring-indigo-500/40">
                    {t("live.popupAiDifficulty")} {scouting.aiDifficulty || t("live.standardDifficulty")}
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                    {t("live.popupAiMode")}
                  </span>
                </div>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-500/35 bg-sky-500/15 text-sky-300">
                <Bot className="h-6 w-6" />
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2 text-[11px] text-slate-300">
              {t("live.popupAiNote")}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col justify-between gap-1.5 py-1">
            {/* Opponent Identity + Smurf Pill */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-lg font-black text-white">
                  {report?.clanTag ? `[${report.clanTag}] ` : ""}
                  {scouting.opponentName}
                </span>
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${raceBadgeClass(
                    report?.mainRace || scouting.opponentRace,
                  )}`}
                >
                  {scouting.opponentRace || report?.mainRace}
                </span>
                <span className="font-mono-tabular shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                  {report?.region || scouting.region}
                </span>
              </div>

              {report ? (
                <span
                  className={`font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-[10px] font-black ${
                    report.smurfAssessment.level === "HIGH"
                      ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
                      : report.smurfAssessment.level === "MEDIUM"
                        ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                        : "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                  }`}
                >
                  Smurf: {localizeSmurfLevel(report.smurfAssessment.level, locale)}
                </span>
              ) : enrichState === "loading" ? (
                <span className="h-4 w-16 animate-pulse rounded bg-slate-800" />
              ) : null}
            </div>

            {enrichState === "loading" ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {([t("common.currentMmr"), t("common.peakMmr"), t("common.winrate20g")] as const).map(
                    (lbl) => (
                      <div
                        key={lbl}
                        className="rounded-lg border border-slate-800 bg-slate-950/85 px-2.5 py-1.5"
                      >
                        <div className="text-[9px] font-bold text-slate-500 uppercase">{lbl}</div>
                        <div className="mt-1 h-4 w-14 animate-pulse rounded bg-slate-800" />
                      </div>
                    ),
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] font-bold text-slate-500 uppercase">
                    {t("common.last5Games")}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <span key={i} className="h-5 w-5 animate-pulse rounded-full bg-slate-800/90" />
                    ))}
                  </div>
                </div>
              </>
            ) : enrichState === "signed_out" ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-lg border border-amber-500/30 bg-amber-950/25 px-3 py-2 text-center">
                <Lock className="h-4 w-4 text-amber-300" />
                <div className="text-xs font-bold text-amber-100">{t("live.signedOutHint")}</div>
              </div>
            ) : enrichState === "unavailable" ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2 text-center">
                <Radar className="h-4 w-4 text-slate-400" />
                <div className="text-xs font-bold text-slate-200">{t("live.noLadderData")}</div>
                <div className="text-[10px] text-slate-500">{t("live.noteUnranked")}</div>
              </div>
            ) : report ? (
              <>
                {/* 3 Compact Public Ladder Metrics */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-slate-800 bg-slate-950/85 px-2.5 py-1.5">
                    <div className="text-[9px] font-bold text-slate-400 uppercase">
                      {t("common.currentMmr")}
                    </div>
                    <div className="font-mono-tabular text-base font-black text-sky-300">
                      {report.currentMmr ?? "—"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/85 px-2.5 py-1.5">
                    <div className="text-[9px] font-bold text-slate-400 uppercase">
                      {t("common.peakMmr")}
                    </div>
                    <div className="font-mono-tabular text-base font-black text-amber-300">
                      {report.peakMmr ?? "—"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/85 px-2.5 py-1.5">
                    <div className="text-[9px] font-bold text-slate-400 uppercase">
                      {t("common.winrate20g")}
                    </div>
                    <div className="font-mono-tabular text-base font-black text-emerald-300">
                      {recent20Wr !== null ? `${recent20Wr}%` : "—"}
                    </div>
                  </div>
                </div>

                {/* Last 5 Games W/L Dots */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">
                    {t("common.last5Games")}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {recentForm.length > 0 ? (
                      recentForm.map((r, i) => (
                        <span
                          key={`${r}-${i}`}
                          title={r === "W" ? t("common.win") : t("common.loss")}
                          className={`font-mono-tabular flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-black ${
                            r === "W"
                              ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50"
                              : "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/50"
                          }`}
                        >
                          {r}
                        </span>
                      ))
                    ) : (
                      <span className="text-[10px] text-slate-500">—</span>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2 text-[11px] text-slate-400">
                {localizeAgentNote(scouting.note, locale)}
              </div>
            )}
          </div>
        )}

        {/* Footer Strip */}
        <div className="flex items-center justify-between border-t border-slate-800/80 pt-1.5 text-[9px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Lock className="h-2.5 w-2.5 text-emerald-400" />
            {t("live.popupFooterPublic")}
          </span>
          <span>{t("live.popupFooterAutoHide")}</span>
        </div>
      </div>
    </div>
  );
}

export function LiveHubPage() {
  const { user, locale } = useAuth();
  const { isVi, t } = useI18n();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isPopupMode = searchParams.get("mode") === "popup";
  const desktopBridge = getDesktopBridge();

  const [phase, setPhase] = useState<LivePhase>("IDLE");
  const [deviceName, setDeviceName] = useState<string>(desktopBridge ? "TZP.GG Desktop" : "");
  const [scouting, setScouting] = useState<LiveScoutingPayload | null>(null);
  // Popup-window data comes 100% from IPC: it must not depend on the popup's
  // own Socket.io login state (the popup may be signed out or still booting).
  const [popupScouting, setPopupScouting] = useState<LiveScoutingPayload | null>(null);
  const [progress, setProgress] = useState<AnalysisProgressPayload | null>(null);
  const [completed, setCompleted] = useState<AnalysisCompletedPayload | null>(null);
  const [autoOpen, setAutoOpen] = useState<boolean>(true);
  const [showSimulator, setShowSimulator] = useState<boolean>(false);
  const [simBusy, setSimBusy] = useState(false);

  // Transparent background for Electron frameless rounded popup window
  useEffect(() => {
    if (!isPopupMode) return;
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, [isPopupMode]);

  // Listen to dedicated Step 1 (`popup:instant-data`) & Step 2 (`popup:stats-enriched`) IPC channels
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const applyPopupPayload = (payload: unknown) => {
      if (!payload || typeof payload !== "object") return;
      const next = payload as LiveScoutingPayload;
      setPopupScouting(next);
      if (!isPopupMode) {
        setScouting(next);
        setPhase("LOADING");
      }
    };
    if (desktopBridge?.onPopupInstantData) {
      cleanups.push(desktopBridge.onPopupInstantData(applyPopupPayload));
    }
    if (desktopBridge?.onPopupStatsEnriched) {
      cleanups.push(desktopBridge.onPopupStatsEnriched(applyPopupPayload));
    }
    if (cleanups.length === 0 && desktopBridge?.onLoadingPopupData) {
      cleanups.push(desktopBridge.onLoadingPopupData(applyPopupPayload));
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [desktopBridge, isPopupMode]);

  // Sync directly with Electron Desktop Poller when running inside TZP.GG Desktop
  useEffect(() => {
    if (!desktopBridge) return;
    let active = true;
    desktopBridge
      .getStatus()
      .then((s) => {
        if (!active) return;
        setPhase(s.sc2State);
        if (typeof s.autoOpenReport === "boolean") {
          setAutoOpen(s.autoOpenReport);
        }
        setDeviceName("TZP.GG Desktop");
      })
      .catch(() => {});

    const unsub = desktopBridge.onStatusChanged?.((s) => {
      if (!active) return;
      setPhase(s.sc2State);
      setDeviceName("TZP.GG Desktop");
      if (s.sc2State === "IN_GAME_PASSIVE" || s.sc2State === "IDLE") {
        setScouting(null);
        setPopupScouting(null);
      }
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, [desktopBridge]);

  // Keep Electron Desktop autoOpenReport preference in sync
  const handleToggleAutoOpen = (checked: boolean) => {
    setAutoOpen(checked);
    if (desktopBridge?.setPlayerContext) {
      void desktopBridge.setPlayerContext({ autoOpenReport: checked });
    }
  };

  useEffect(() => {
    if (!user || desktopBridge || isPopupMode) return;
    api
      .listAgentDevices()
      .then((res) => {
        const online = res.devices.find((d) => d.status !== "OFFLINE") ?? res.devices[0];
        if (online) {
          setDeviceName(online.deviceName);
          if (online.status === "LOADING") setPhase("LOADING");
          else if (online.status === "IN_GAME") setPhase("IN_GAME_PASSIVE");
          else setPhase("IDLE");
        }
      })
      .catch(() => {});
  }, [user, desktopBridge, isPopupMode]);

  useEffect(() => {
    if (!user || isPopupMode) return;
    const socket = getSocket();

    const onConn = (payload: AgentConnectionPayload) => {
      setDeviceName(payload.deviceName);
      if (payload.state === "LOADING") {
        setPhase("LOADING");
      } else if (payload.state === "IN_GAME") {
        setPhase("IN_GAME_PASSIVE");
        setScouting(null);
      } else if (payload.state === "IDLE" || payload.state === "ONLINE") {
        setPhase((prev) => (prev === "POST_GAME" ? "POST_GAME" : "IDLE"));
        setScouting(null);
      }
    };

    const onScout = (payload: LiveScoutingPayload) => {
      setPhase("LOADING");
      setScouting(payload);
      setCompleted(null);
    };

    const onMatchStarted = () => {
      setPhase("IN_GAME_PASSIVE");
      setScouting(null);
    };

    const onPostGame = () => {
      setPhase("POST_GAME");
      setScouting(null);
    };

    const onProgress = (payload: AnalysisProgressPayload) => {
      setPhase("POST_GAME");
      setProgress(payload);
      setCompleted(null);
    };

    const onTelemetryReady = (payload: AnalysisTelemetryReadyPayload) => {
      setPhase("POST_GAME");
      if (autoOpen && payload.autoOpen && !isPopupMode) {
        void desktopBridge?.notifyPostGameReportReady?.();
        navigate(`/matches/${payload.userMatchId}`);
      }
    };

    const onCompleted = (payload: AnalysisCompletedPayload) => {
      setProgress(null);
      setCompleted(payload);
      setPhase("POST_GAME");
      if (autoOpen && payload.autoOpen && !isPopupMode) {
        void desktopBridge?.notifyPostGameReportReady?.();
        navigate(`/matches/${payload.userMatchId}`);
      }
    };

    socket.on("agent:connection_changed", onConn);
    socket.on("live:scouting", onScout);
    socket.on("live:match_started", onMatchStarted);
    socket.on("live:post_game", onPostGame);
    socket.on("analysis:progress", onProgress);
    socket.on("analysis:telemetry_ready", onTelemetryReady);
    socket.on("analysis:completed", onCompleted);

    return () => {
      socket.off("agent:connection_changed", onConn);
      socket.off("live:scouting", onScout);
      socket.off("live:match_started", onMatchStarted);
      socket.off("live:post_game", onPostGame);
      socket.off("analysis:progress", onProgress);
      socket.off("analysis:telemetry_ready", onTelemetryReady);
      socket.off("analysis:completed", onCompleted);
    };
  }, [user, autoOpen, navigate, isPopupMode, desktopBridge]);

  // Compact Popup Mode: return ONLY the frameless card
  if (isPopupMode) {
    return (
      <CompactLoadingPopupCard
        scouting={popupScouting}
        onClose={() => void desktopBridge?.hideLoadingPopup?.()}
      />
    );
  }

  const runSim = async (
    state: LivePhase,
    opts?: { opponentType?: "user" | "computer"; opponentName?: string; aiDifficulty?: string },
  ) => {
    setSimBusy(true);
    try {
      if (state === "IDLE") {
        setPhase("IDLE");
        setScouting(null);
        setProgress(null);
        setCompleted(null);
        void desktopBridge?.previewLoadingPopup?.(null);
      } else if (state !== "LOADING") {
        void desktopBridge?.previewLoadingPopup?.(null);
      }
      const res = (await api.simulateLiveEvent({
        state,
        opponentName:
          opts?.opponentName ??
          (opts?.opponentType === "computer" ? "A.I. 1 (Very Hard)" : "Serral"),
        opponentRace: "Zerg",
        opponentType: opts?.opponentType ?? "user",
        aiDifficulty: opts?.aiDifficulty,
        region: opts?.opponentType === "computer" ? "CUSTOM" : "EU",
        mapName: "Alcyone LE",
      })) as { scouting?: LiveScoutingPayload };
      if (state === "LOADING" && res.scouting) {
        void desktopBridge?.previewLoadingPopup?.(res.scouting);
      }
    } finally {
      setSimBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-10 text-center">
        <h1 className="text-2xl font-black text-white">TZP.GG Live Hub</h1>
        <p className="mt-2 text-sm text-slate-400">
          {isVi
            ? "Đăng nhập ở góc trên phải để bật chế độ Live Hub cho Desktop App & màn hình phụ."
            : "Sign in at the top right to activate the Live Hub for your Desktop App & second monitor."}
        </p>
      </div>
    );
  }

  const isAi = scouting?.opponentType === "computer";
  const report = scouting?.scoutingReport ?? null;
  const recentForm = report?.recentForm ?? [];
  const recent20Wr = report?.recent20WinratePct ?? report?.winratePct ?? null;
  const recent20Count = report?.recent20Games || Math.min(report?.totalGames ?? 0, 20);

  return (
    <div className="space-y-6">
      {/* Live Hub Header */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#121c33] via-[#0e1526] to-[#0a0f1c] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-sky-400 uppercase">
              <Radio className="h-4 w-4" />
              {t("live.headerBadge")}
            </div>
            <h1 className="text-2xl font-black text-white">{t("live.title")}</h1>
            <p className="text-xs text-slate-400">
              {deviceName
                ? `${isVi ? "Nguồn tín hiệu:" : "Signal source:"} ${deviceName} · ${phase}`
                : isVi
                  ? "Mở TZP.GG Desktop App để bật tự động popup màn hình Loading và theo dõi 4 pha."
                  : "Launch TZP.GG Desktop App to enable the automatic Loading Screen popup and 4-phase tracking."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200">
              <input
                type="checkbox"
                checked={autoOpen}
                onChange={(e) => handleToggleAutoOpen(e.target.checked)}
                className="accent-emerald-400"
              />
              {isVi ? "Tự mở báo cáo khi xong trận" : "Auto-open report post-game"}
            </label>
            <Link
              to="/devices"
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-300 ring-1 ring-sky-500/40 hover:bg-sky-500/25"
            >
              <Laptop className="h-3.5 w-3.5" />
              {isVi ? "Cài đặt Desktop" : "Desktop Settings"}
            </Link>
            {/* Compact collapsed-by-default Test Simulator toggle */}
            <button
              type="button"
              onClick={() => setShowSimulator((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                showSimulator
                  ? "border-amber-500/50 bg-amber-500/15 text-amber-200"
                  : "border-slate-800 bg-slate-900/80 text-slate-400 hover:border-slate-700 hover:text-slate-200"
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              {isVi ? "Chế độ Test mô phỏng" : "Test Simulator"}
            </button>
          </div>
        </div>

        {/* Collapsible Simulator Drawer (Hidden by default for clean production UX) */}
        {showSimulator && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-slate-950/80 px-4 py-3">
            <div className="text-[11px] text-slate-400">
              {isVi
                ? "Bấm thử từng pha để kiểm tra Loading Popup (góc trên phải), chế độ Yên lặng 100% và Post-Game:"
                : "Test each phase (including the top-right Loading Popup in Desktop App):"}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={simBusy}
                onClick={() => void runSim("LOADING", { opponentType: "user" })}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-xs font-bold text-amber-200 ring-1 ring-amber-500/40 hover:bg-amber-500/30 disabled:opacity-50"
              >
                <Play className="h-3 w-3" />
                {t("live.simLoadingLadder")}
              </button>
              <button
                type="button"
                disabled={simBusy}
                onClick={() =>
                  void runSim("LOADING", {
                    opponentType: "computer",
                    opponentName: "A.I. 1 (Very Hard)",
                    aiDifficulty: "Very Hard",
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1.5 text-xs font-bold text-sky-200 ring-1 ring-sky-500/40 hover:bg-sky-500/30 disabled:opacity-50"
              >
                <Bot className="h-3 w-3" />
                {t("live.simLoadingAi")}
              </button>
              <button
                type="button"
                disabled={simBusy}
                onClick={() => void runSim("IN_GAME_PASSIVE")}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1.5 text-xs font-bold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30 disabled:opacity-50"
              >
                <ShieldCheck className="h-3 w-3" />
                {t("live.simInGame")}
              </button>
              <button
                type="button"
                disabled={simBusy}
                onClick={() => void runSim("POST_GAME")}
                className="inline-flex items-center gap-1 rounded-lg bg-purple-500/20 px-2.5 py-1.5 text-xs font-bold text-purple-200 ring-1 ring-purple-500/40 hover:bg-purple-500/30 disabled:opacity-50"
              >
                <UploadCloud className="h-3 w-3" />
                {t("live.simPostGame")}
              </button>
              <button
                type="button"
                disabled={simBusy}
                onClick={() => void runSim("IDLE")}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:text-white disabled:opacity-50"
              >
                {t("live.simIdle")}
              </button>
            </div>
          </div>
        )}

        {/* 4-Phase Clear Pipeline Strip */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {PHASE_META.map((item) => {
            const active = phase === item.key;
            const ringStyle =
              item.key === "LOADING"
                ? "border-amber-500/60 bg-amber-500/15 text-amber-200"
                : item.key === "IN_GAME_PASSIVE"
                  ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                  : item.key === "POST_GAME"
                    ? "border-purple-500/60 bg-purple-500/15 text-purple-200"
                    : "border-sky-500/60 bg-sky-500/15 text-sky-200";
            return (
              <div
                key={item.key}
                className={`rounded-xl border p-3 transition ${
                  active ? ringStyle : "border-slate-800/90 bg-slate-950/60 text-slate-400"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-[11px] font-black uppercase">
                    {isVi ? item.titleVi : item.titleEn}
                  </span>
                  {active && <span className="h-2 w-2 rounded-full bg-current shadow-sm" />}
                </div>
                <p className={`mt-1 text-[11px] ${active ? "text-slate-100" : "text-slate-500"}`}>
                  {isVi ? item.descVi : item.descEn}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* PHASE 2: LOADING — AI Practice OR Fair-Play Public Ladder Scouting */}
      {phase === "LOADING" && (
        <section
          className={`rounded-2xl border p-6 ${
            isAi
              ? "border-sky-500/40 bg-gradient-to-br from-sky-950/30 via-[#111827] to-[#0b1220]"
              : "border-amber-500/40 bg-gradient-to-br from-amber-950/30 via-[#111827] to-[#0b1220]"
          }`}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            {isAi ? (
              <span className="inline-flex items-center gap-2 text-xs font-black tracking-wider text-sky-300 uppercase">
                <Bot className="h-4 w-4" />
                {isVi ? "MÀN HÌNH LOADING — AI PRACTICE OPPONENT" : "LOADING SCREEN — AI PRACTICE OPPONENT"}
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 text-xs font-black tracking-wider text-amber-300 uppercase">
                <Radar className="h-4 w-4 animate-pulse" />
                {isVi ? "MÀN HÌNH LOADING — " : "LOADING SCREEN — "}
                {t("profile.livePreGameScouting")}
              </span>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                <Lock className="h-3 w-3" />
                {isAi
                  ? isVi
                    ? "Đấu tập với AI · Tự ẩn khi vào trận"
                    : "AI Practice · Auto-hides in-game"
                  : isVi
                    ? "Chỉ dữ liệu Ladder công khai · Chuẩn Fair Play"
                    : "Public Ladder Data Only · Fair-Play Lock"}
              </span>
              {scouting?.mapName && (
                <span className="rounded-md bg-slate-800 px-2.5 py-0.5 text-xs font-bold text-slate-200">
                  {scouting.mapName}
                </span>
              )}
            </div>
          </div>

          {!scouting ? (
            <div className="flex items-center gap-3 py-6 text-sm text-slate-300">
              <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
              {isVi
                ? "Đang tra cứu thông số Ladder công khai của đối thủ..."
                : "Fetching public Ladder stats for your opponent..."}
            </div>
          ) : isAi ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-500/30 bg-slate-950/80 p-5">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-2xl font-black text-white">{scouting.opponentName}</h2>
                  <span
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${raceBadgeClass(
                      scouting.opponentRace,
                    )}`}
                  >
                    {scouting.opponentRace}
                  </span>
                  <span className="rounded-lg bg-indigo-500/20 px-2.5 py-1 text-xs font-bold text-indigo-200 ring-1 ring-indigo-500/40">
                    {isVi ? "Độ khó:" : "Difficulty:"} {scouting.aiDifficulty || t("live.standardDifficulty")}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  {isVi
                    ? "Đã nhận diện trận đấu tập Custom / vs AI. Thẻ Popup sẽ tự động ẩn ngay khi trận đấu bắt đầu và tự phân tích file .SC2Replay sau khi bạn thoát game."
                    : "Custom / Vs. A.I. practice match detected. The floating popup automatically hides once gameplay begins and auto-analyzes your .SC2Replay after the match."}
                </p>
              </div>
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-500/35 bg-sky-500/15 text-sky-300">
                <Bot className="h-8 w-8" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-3xl font-black text-white">
                    {report?.clanTag ? `[${report.clanTag}] ` : ""}
                    {scouting.opponentName}
                  </h2>
                  <span
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${raceBadgeClass(
                      report?.mainRace || scouting.opponentRace,
                    )}`}
                  >
                    {scouting.opponentRace || report?.mainRace}
                  </span>
                  <span className="font-mono-tabular rounded bg-slate-800 px-2.5 py-0.5 text-xs font-bold text-sky-300">
                    {report?.region || scouting.region}
                  </span>
                  {report?.league && (
                    <span className="rounded bg-slate-800/80 px-2 py-0.5 text-xs font-semibold text-slate-300">
                      {report.league}
                    </span>
                  )}
                </div>

                {report ? (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">
                          {isVi ? "MMR hiện tại" : "Current MMR"}
                        </div>
                        <div className="font-mono-tabular mt-1 text-2xl font-black text-sky-300">
                          {report.currentMmr ?? "—"}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">
                          {isVi ? "Peak MMR mùa giải" : "Season Peak MMR"}
                        </div>
                        <div className="font-mono-tabular mt-1 text-2xl font-black text-amber-300">
                          {report.peakMmr ?? "—"}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">
                          {isVi
                            ? `Tỷ lệ thắng (${recent20Count || 20} trận gần nhất)`
                            : `Last ${recent20Count || 20} Games Winrate`}
                        </div>
                        <div className="font-mono-tabular mt-1 text-2xl font-black text-emerald-300">
                          {recent20Wr !== null ? `${recent20Wr}%` : "—"}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3">
                      <span className="text-xs font-bold tracking-wider text-slate-300 uppercase">
                        {isVi ? "Chuỗi 5 trận Ladder gần nhất" : "Last 5 Ladder Games"}
                      </span>
                      {recentForm.length > 0 ? (
                        <div className="flex items-center gap-2">
                          {recentForm.map((res, idx) => (
                            <span
                              key={`${res}-${idx}`}
                              title={res === "W" ? "Win" : "Loss"}
                              className={`font-mono-tabular flex h-7 w-7 items-center justify-center rounded-full text-xs font-black ${
                                res === "W"
                                  ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50"
                                  : "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/50"
                              }`}
                            >
                              {res}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500">
                          {isVi ? "Chưa có dữ liệu chuỗi 5 trận gần nhất" : "Recent 5-game form unavailable"}
                        </span>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-slate-400">{localizeAgentNote(scouting.note, locale)}</p>
                )}
              </div>

              {report && (
                <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/80 p-4 lg:col-span-5">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-200 uppercase">
                        <AlertTriangle className="h-4 w-4 text-amber-400" />
                        {isVi ? "Đánh giá Nghi vấn Smurf" : "Smurf Risk Assessment"}
                      </span>
                      <span
                        className={`font-mono-tabular rounded px-2 py-0.5 text-xs font-black ${
                          report.smurfAssessment.level === "HIGH"
                            ? "bg-rose-500/20 text-rose-300"
                            : report.smurfAssessment.level === "MEDIUM"
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-emerald-500/20 text-emerald-300"
                        }`}
                      >
                        {localizeSmurfLevel(report.smurfAssessment.level, locale)} ({report.smurfAssessment.score}/100)
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-300">
                      {localizeSmurfSummary(
                        report.smurfAssessment.level,
                        report.smurfAssessment.summary,
                        locale,
                      )}
                    </p>
                    {report.smurfAssessment.signals.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {report.smurfAssessment.signals.map((sig) => {
                          const locSig = localizeSmurfSignal(sig, locale);
                          return (
                            <span
                              key={sig.code}
                              title={locSig.detail}
                              className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200"
                            >
                              {locSig.label}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <p className="mt-4 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-500">
                    {isVi
                      ? "Bảo mật Fair Play: Tuyệt đối không tra cứu build order hay file replay riêng tư của đối thủ."
                      : "Fair-Play Guarantee: Never accesses opponent private replays, build orders, or playstyles."}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* PHASE 3: IN_GAME_PASSIVE — Strictly 100% Silent Standby */}
      {phase === "IN_GAME_PASSIVE" && (
        <section className="rounded-2xl border border-emerald-500/35 bg-gradient-to-b from-emerald-950/30 to-[#111827] p-10 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300">
            <ShieldCheck className="h-8 w-8" />
          </div>
          <h2 className="mt-4 text-xl font-black text-white">
            {isVi
              ? "Đang trong trận đấu — Chế độ Yên Lặng Hoàn Toàn (Warden-Safe 100%)"
              : "Match In Progress — 100% Silent Standby (Warden-Safe)"}
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-300">
            {isVi
              ? "Thẻ Loading Popup đã tự ẩn hoàn toàn để trả lại 100% màn hình cho StarCraft II. Ngay khi bạn thoát trận, Desktop App sẽ tự bắt file .SC2Replay mới để phân tích."
              : "The Loading Popup has automatically hidden so StarCraft II has 100% of your screen. Once the match ends, TZP.GG Desktop will auto-capture and analyze the new .SC2Replay."}
          </p>
        </section>
      )}

      {/* PHASE 4: POST_GAME */}
      {phase === "POST_GAME" && !progress && !completed && (
        <section className="rounded-2xl border border-purple-500/40 bg-purple-950/20 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-purple-500/20 text-purple-300">
              <UploadCloud className="h-6 w-6 animate-pulse" />
            </div>
            <div>
              <div className="text-xs font-bold tracking-wider text-purple-300 uppercase">
                {isVi ? "POST_GAME — ĐÃ THOÁT TRẬN" : "POST_GAME — MATCH ENDED"}
              </div>
              <p className="mt-0.5 text-sm font-semibold text-white">
                {isVi
                  ? "Đang chờ StarCraft II ghi xong file .SC2Replay mới để tự động tải lên phân tích..."
                  : "Waiting for StarCraft II to flush the new .SC2Replay file for automatic upload and analysis..."}
              </p>
            </div>
          </div>
        </section>
      )}

      {progress && (
        <section className="rounded-2xl border border-sky-500/40 bg-[#111827] p-6">
          <div className="mb-2 flex items-center justify-between text-xs font-bold">
            <span className="inline-flex items-center gap-2 text-sky-300">
              <Loader2 className="h-4 w-4 animate-spin" />
              {progress.step}: {progress.message}
            </span>
            <span className="font-mono-tabular text-white">{progress.progressPct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-300"
              style={{ width: `${progress.progressPct}%` }}
            />
          </div>
        </section>
      )}

      {completed && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-6">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 text-emerald-400" />
            <div>
              <div className="text-xs font-bold tracking-wider text-emerald-300 uppercase">
                {isVi ? "HOÀN TẤT PHÂN TÍCH TỰ ĐỘNG" : "AUTO POST-GAME ANALYSIS COMPLETE"}
              </div>
              <p className="mt-1 text-base font-bold text-white">
                {t("common.grade")} {completed.overallGrade} ({completed.overallScore}/100) — {completed.headlineVerdict}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/matches/${completed.userMatchId}`)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-300"
          >
            <Sparkles className="h-4 w-4" />
            {isVi ? "Mở Báo cáo Trận đấu" : "Open Match Report"}
          </button>
        </section>
      )}

      {/* PHASE 1: IDLE */}
      {phase === "IDLE" && !progress && !completed && (
        <section className="rounded-2xl border border-slate-800 bg-[#111827] p-8 text-center">
          <p className="text-base font-bold text-white">
            {isVi
              ? "IDLE — Đang chờ ngoài sảnh StarCraft II"
              : "IDLE — Waiting in the StarCraft II Lobby"}
          </p>
          <p className="mt-1.5 text-xs text-slate-400">
            {isVi
              ? "Ngay khi vào màn hình Loading (Ladder hoặc Custom / vs AI), thẻ Popup gọn ở góc trên phải sẽ tự nổi lên mà không làm văng game — và tự ẩn đi ngay khi trận bắt đầu."
              : "When your match enters the Loading screen (Ladder or Custom / vs A.I.), the compact top-right popup appears automatically without stealing focus — and vanishes the instant gameplay begins."}
          </p>
        </section>
      )}
    </div>
  );
}
