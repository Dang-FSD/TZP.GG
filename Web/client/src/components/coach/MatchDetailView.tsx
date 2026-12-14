import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  Clock,
  Copy,
  Crosshair,
  Download,
  FolderOpen,
  HelpCircle,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Play,
  RefreshCw,
  Share2,
  Sparkles,
  Swords,
  Target,
  Trash2,
  TrendingUp,
} from "lucide-react";
import type {
  AnalysisProgressPayload,
  CoachNoteDTO,
  Locale,
  MatchBadgeCode,
  MatchDetailResponseDTO,
  ShareVisibility,
} from "@tzp/shared-types";
import { useAuth } from "../../app/AuthContext";
import {
  localizeBadge,
  localizeBadgeDesc,
  localizeLocationHint,
  localizeResult,
  useI18n,
} from "../../i18n";
import { api } from "../../lib/api";
import { getDesktopBridge } from "../../lib/desktopBridge";
import {
  formatDrillMetricTarget,
  formatMmSs,
  gradeColorClass,
  raceBadgeClass,
} from "../../lib/format";
import { getSocket, onSocketConnect } from "../../lib/socket";
import { LinkedTelemetryCharts } from "../charts/LinkedTelemetryCharts";
import { Sc2RankBadge, getRankTheme } from "../rank/Sc2RankBadge";

interface MatchDetailViewProps {
  detail: MatchDetailResponseDTO;
  onRefresh: (overrideLocale?: Locale) => Promise<void>;
  readOnlyShare?: boolean;
  /** True while the page is generating the report in the newly selected language. */
  localeSwitchPending?: boolean;
}

const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) || "").replace(/\/+$/, "");

/** Minimap PNGs are stored as relative API paths; prefix them for cross-origin web clients (CLI-C01). */
function withApiBase(url: string): string {
  if (!url || /^(https?:|data:|blob:)/i.test(url)) return url;
  return `${API_BASE}${url.startsWith("/") ? "" : "/"}${url}`;
}

const LOCATION_HINT_CODES = new Set([
  "TOP_LEFT",
  "TOP_CENTER",
  "TOP_RIGHT",
  "MIDDLE_LEFT",
  "MIDDLE_RIGHT",
  "CENTER_LEFT",
  "CENTER_RIGHT",
  "LEFT_CENTER",
  "RIGHT_CENTER",
  "BOTTOM_LEFT",
  "BOTTOM_CENTER",
  "BOTTOM_RIGHT",
  "CENTER",
  "MIDDLE",
  "CENTRE",
  "ARMY_VALUE_CLIFF",
]);

/** Known codes are localized via i18n; legacy readable hints are already display-ready. */
function resolveLocationHint(hint: string | undefined, loc: Locale): string {
  const code = String(hint || "")
    .trim()
    .toUpperCase()
    .replace(/[-\s/]+/g, "_");
  if (LOCATION_HINT_CODES.has(code)) return localizeLocationHint(code, loc);
  return hint || localizeLocationHint(undefined, loc);
}

const BADGE_TONES: Record<MatchBadgeCode, string> = {
  CLEAN_SUPPLY: "border-emerald-500/35 bg-emerald-500/10 text-emerald-200",
  WORKER_ENGINE: "border-sky-500/35 bg-sky-500/10 text-sky-200",
  ZERO_FLOAT: "border-amber-500/35 bg-amber-500/10 text-amber-200",
  TRADE_MASTER: "border-purple-500/35 bg-purple-500/10 text-purple-200",
  DRILL_PASSED: "border-teal-500/35 bg-teal-500/10 text-teal-200",
};

const SHARE_VISIBILITY_KEYS = {
  public: "share.public",
  unlisted: "share.unlisted",
  private: "share.private",
} as const;


function formatBadgeValue(code: MatchBadgeCode, value: number): string {
  switch (code) {
    case "CLEAN_SUPPLY":
      return `${Number.isFinite(value) ? value.toFixed(1) : 0}%`;
    case "WORKER_ENGINE":
      return `${Math.round(value)} workers`;
    case "ZERO_FLOAT":
      return `SQ ${Math.round(value)}`;
    case "TRADE_MASTER":
      return `${Number.isFinite(value) ? value.toFixed(2) : 0}x`;
    case "DRILL_PASSED":
      return `+${Math.round(value)}`;
    default:
      return String(value);
  }
}

function extractTimestampSec(text: string): number | null {
  const match = text.match(/\b(\d{1,2}):(\d{2})\b/);
  if (!match) return null;
  const mins = Number(match[1]);
  const secs = Number(match[2]);
  if (Number.isNaN(mins) || Number.isNaN(secs) || secs >= 60) return null;
  return mins * 60 + secs;
}

export function MatchDetailView({
  detail,
  onRefresh,
  readOnlyShare = false,
  localeSwitchPending = false,
}: MatchDetailViewProps) {
  const { user, locale, setLocale } = useAuth();
  const { isVi, t } = useI18n();

  const [activeTimestampSec, setActiveTimestampSec] = useState<number | null>(null);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [reanalyzeProgress, setReanalyzeProgress] = useState<{
    pct: number;
    message: string;
    error: string | null;
  }>({ pct: 0, message: "", error: null });
  const [showShareModal, setShowShareModal] = useState(false);
  const [showJumpGuide, setShowJumpGuide] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const actionErrorTimerRef = useRef<number | null>(null);

  const showActionError = (message: string) => {
    setActionError(message);
    if (actionErrorTimerRef.current !== null) {
      window.clearTimeout(actionErrorTimerRef.current);
    }
    actionErrorTimerRef.current = window.setTimeout(() => {
      setActionError(null);
      actionErrorTimerRef.current = null;
    }, 6000);
  };

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      if (actionErrorTimerRef.current !== null) window.clearTimeout(actionErrorTimerRef.current);
    };
  }, []);

  // Add Note form state
  const [noteMinSec, setNoteMinSec] = useState("04:43");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [localNotes, setLocalNotes] = useState<CoachNoteDTO[]>(detail.notes);

  // Phase 4: 2D Minimap active tab & Desktop SC2 launcher feedback
  const [activeMinimapIdx, setActiveMinimapIdx] = useState(0);
  const [openingInSc2, setOpeningInSc2] = useState(false);
  const [openedLocalPath, setOpenedLocalPath] = useState<string | null>(null);
  const [desktopLaunchMsg, setDesktopLaunchMsg] = useState<string | null>(null);

  const desktopBridge = getDesktopBridge();

  useEffect(() => {
    setLocalNotes(detail.notes);
  }, [detail.notes]);

  // Phase 4 + 2-Phase Streaming: Join match room for real-time Notes. Re-join on
  // every socket reconnect because Socket.io drops room memberships (CLI-R02).
  useEffect(() => {
    if (detail.isDemo) return;
    const socket = getSocket();
    const joinRoom = () => socket.emit("room:join_match", detail.userMatch.id);
    const unsubscribeConnect = onSocketConnect(joinRoom);

    const onNoteCreated = (payload: { userMatchId: string; note: CoachNoteDTO }) => {
      if (payload.userMatchId !== detail.userMatch.id) return;
      setLocalNotes((prev) => {
        if (prev.some((n) => n.id === payload.note.id)) return prev;
        return [...prev, payload.note].sort((a, b) => a.timestampSec - b.timestampSec);
      });
    };

    const onNoteDeleted = (payload: { userMatchId: string; noteId: string }) => {
      if (payload.userMatchId !== detail.userMatch.id) return;
      setLocalNotes((prev) => prev.filter((n) => n.id !== payload.noteId));
    };

    socket.on("note:created", onNoteCreated);
    socket.on("note:deleted", onNoteDeleted);

    return () => {
      unsubscribeConnect();
      socket.emit("room:leave_match", detail.userMatch.id);
      socket.off("note:created", onNoteCreated);
      socket.off("note:deleted", onNoteDeleted);
    };
  }, [detail.isDemo, detail.userMatch.id]);

  const chartsAnchorRef = useRef<HTMLDivElement | null>(null);

  const { match, userMatch, analysis } = detail;
  const report = analysis?.aiReport ?? null;
  const summary = analysis?.deterministicSummary ?? null;

  const targetPlayer =
    match.players.find((p) => p.slotId === userMatch.perspectivePlayerSlot) ?? match.players[0];
  const oppPlayer =
    match.players.find((p) => p.slotId !== userMatch.perspectivePlayerSlot) ?? match.players[1];

  const shareUrl = `${window.location.origin}/r/${userMatch.share.shareId}`;

  const jumpToTimestamp = (sec: number) => {
    setActiveTimestampSec(sec);
    chartsAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  // Single analysis-event subscription: handles explicit Re-analyze progress and
  // Phase 2 AI streaming fill (the two old `analysis:completed` listeners are
  // merged here), with a hard 3-minute poll ceiling (CLI-R07).
  const isQuotaSkipped =
    detail.coachSkippedReason === "BETA_DAILY_QUOTA_REACHED" ||
    analysis?.coachSkippedReason === "BETA_DAILY_QUOTA_REACHED";
  const isPendingAiFill =
    !readOnlyShare &&
    !detail.isDemo &&
    !isQuotaSkipped &&
    !analysis?.errorMessage &&
    (detail.processing === true ||
      detail.localizing === true ||
      (!report &&
        (analysis?.status === "QUEUED" ||
          analysis?.status === "PARSED_READY" ||
          analysis?.status === "AI_ANALYZING")));

  useEffect(() => {
    if (detail.isDemo) return;
    const socket = getSocket();
    const joinRoom = () => socket.emit("room:join_match", userMatch.id);
    const unsubscribeConnect = onSocketConnect(joinRoom);

    const onProgress = (payload: AnalysisProgressPayload) => {
      if (payload.userMatchId !== userMatch.id || !reanalyzing) return;
      setReanalyzeProgress({ pct: payload.progressPct, message: payload.message, error: null });
    };

    const onCompleted = (payload: { userMatchId: string }) => {
      if (payload.userMatchId !== userMatch.id) return;
      if (reanalyzing) {
        setReanalyzeProgress({
          pct: 100,
          message: isVi ? "Hoàn tất phân tích lại v2.0!" : "Re-analysis v2.0 complete!",
          error: null,
        });
        void onRefresh(locale).finally(() => setReanalyzing(false));
        return;
      }
      // Phase 2 streaming fill / background analysis for this match room.
      void onRefresh(locale);
    };

    const onFailed = (payload: { userMatchId: string; userMessage: string }) => {
      if (payload.userMatchId !== userMatch.id) return;
      if (reanalyzing) {
        setReanalyzeProgress({ pct: 0, message: "", error: payload.userMessage });
        setReanalyzing(false);
        return;
      }
      void onRefresh(locale);
    };

    socket.on("analysis:progress", onProgress);
    socket.on("analysis:completed", onCompleted);
    socket.on("analysis:failed", onFailed);

    // Fallback poll in case a Socket.io event arrived before room join or dropped
    // on Render Free during Phase 2 AI fill / background localization.
    let pollTimer: number | null = null;
    if (reanalyzing || isPendingAiFill) {
      const pollStartedAt = Date.now();
      pollTimer = window.setInterval(async () => {
        if (Date.now() - pollStartedAt > 180_000) {
          if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
          if (reanalyzing) {
            setReanalyzeProgress({
              pct: 0,
              message: "",
              error: isVi
                ? "Phân tích lại quá 3 phút — vui lòng thử lại sau hoặc tải lại trang."
                : "Re-analysis exceeded 3 minutes — please try again or reload the page.",
            });
            setReanalyzing(false);
          }
          return;
        }
        try {
          const fresh = await api.getMatchDetail(userMatch.id, locale);
          const freshQuotaSkipped =
            fresh.coachSkippedReason === "BETA_DAILY_QUOTA_REACHED" ||
            fresh.analysis?.coachSkippedReason === "BETA_DAILY_QUOTA_REACHED";
          const freshReady =
            fresh.analysis?.status === "COMPLETED" &&
            Boolean(fresh.analysis.aiReport) &&
            (!reanalyzing || !fresh.needsReanalysis);
          const freshSettledNonReanalyze =
            !reanalyzing &&
            (freshQuotaSkipped ||
              Boolean(fresh.analysis?.errorMessage) ||
              (fresh.processing === false && fresh.localizing === false));

          if (freshReady || freshSettledNonReanalyze) {
            if (pollTimer !== null) window.clearInterval(pollTimer);
            pollTimer = null;
            await onRefresh(locale);
            if (reanalyzing) setReanalyzing(false);
          } else if (fresh.analysis?.status === "FAILED") {
            if (pollTimer !== null) window.clearInterval(pollTimer);
            pollTimer = null;
            if (reanalyzing) {
              setReanalyzeProgress({
                pct: 0,
                message: "",
                error: fresh.analysis.errorMessage || "Re-analysis failed",
              });
              setReanalyzing(false);
            } else {
              await onRefresh(locale);
            }
          }
        } catch {
          // Ignore transient poll errors
        }
      }, 2500);
    }

    return () => {
      unsubscribeConnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      socket.off("analysis:progress", onProgress);
      socket.off("analysis:completed", onCompleted);
      socket.off("analysis:failed", onFailed);
    };
  }, [reanalyzing, isPendingAiFill, detail.isDemo, userMatch.id, isVi, locale, onRefresh]);

  const handleReanalyze = async () => {
    if (detail.isDemo) {
      await onRefresh(locale);
      return;
    }
    if (!user || readOnlyShare || reanalyzing) return;
    setReanalyzing(true);
    setReanalyzeProgress({
      pct: 15,
      message: isVi
        ? "Đang gửi lại file .SC2Replay vào pipeline v2.0 (Macro/Micro độc lập)..."
        : "Re-running .SC2Replay through v2.0 pipeline (independent Macro/Micro)...",
      error: null,
    });
    try {
      const socket = getSocket();
      socket.emit("room:join_match", userMatch.id);
      await api.reanalyzeReplay(userMatch.id, locale, user.sc2CharacterName);
    } catch (err) {
      setReanalyzeProgress({
        pct: 0,
        message: "",
        error: err instanceof Error ? err.message : "Failed to trigger re-analysis",
      });
      setReanalyzing(false);
    }
  };

  // Language switching has a single owner: MatchDetailPage calls
  // `POST /coach-locale` and soft-refreshes. Here we only update the locale, so
  // two requests can never race and the report is never unmounted (CLI-L02).
  const handleToggleReportLocale = (targetLoc: Locale) => {
    setLocale(targetLoc);
  };

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedLink(false);
        copiedTimerRef.current = null;
      }, 2000);
    } catch {
      showActionError(isVi ? "Không sao chép được liên kết." : "Could not copy the share link.");
    }
  };

  const handleUpdateVisibility = async (visibility: ShareVisibility) => {
    if (detail.isDemo || readOnlyShare) return;
    try {
      await api.updateShareSettings(userMatch.id, { visibility });
      await onRefresh();
    } catch (err) {
      showActionError(
        isVi
          ? `Không cập nhật được quyền chia sẻ: ${err instanceof Error ? err.message : "lỗi không xác định"}`
          : `Could not update share visibility: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    }
  };

  const handleDownloadReplay = async () => {
    if (detail.isDemo) return;
    try {
      const { downloadUrl } = await api.getDownloadUrl(userMatch.id);
      window.open(downloadUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      showActionError(
        isVi
          ? `Không tải được replay: ${err instanceof Error ? err.message : "lỗi không xác định"}`
          : `Could not download the replay: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    }
  };

  const handleOpenInSc2 = async () => {
    if (!desktopBridge || detail.isDemo || openingInSc2) return;
    setOpeningInSc2(true);
    setDesktopLaunchMsg(null);
    try {
      let downloadUrl: string | null = null;
      let filename = `TZP_${match.metadata.matchup}_${match.metadata.mapName.replace(/[^a-zA-Z0-9_-]/g, "_")}.SC2Replay`;
      if (userMatch.share.allowReplayDownload || !readOnlyShare) {
        try {
          const dl = await api.getDownloadUrl(userMatch.id);
          downloadUrl = dl.downloadUrl;
          filename = dl.filename || filename;
        } catch {
          // Local disk match by replayHash may still succeed
        }
      }
      const res = await desktopBridge.openReplayInGame({
        replayHash: match.replayHash,
        downloadUrl,
        filename,
        mapName: match.metadata.mapName,
      });
      if (res.opened && res.filePath) {
        setOpenedLocalPath(res.filePath);
        setDesktopLaunchMsg(
          isVi
            ? res.source === "downloaded_cache"
              ? "Đã tải file về cache tạm & đang khởi chạy StarCraft II! Xem nhanh các mốc giây quan trọng bên dưới."
              : "Đang mở trực tiếp băng trận đấu trong StarCraft II!"
            : res.source === "downloaded_cache"
              ? "Downloaded replay to cache & launching StarCraft II!"
              : "Launching replay directly in StarCraft II!",
        );
      } else {
        setDesktopLaunchMsg(
          res.error || (isVi ? "Không mở được file .SC2Replay." : "Failed to open .SC2Replay."),
        );
      }
    } catch (err) {
      showActionError(
        isVi
          ? `Không mở được replay trong SC2: ${err instanceof Error ? err.message : "lỗi không xác định"}`
          : `Could not launch the replay in SC2: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    } finally {
      setOpeningInSc2(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (detail.isDemo || readOnlyShare || !user) return;
    try {
      await api.deleteNote(noteId);
      setLocalNotes((prev) => prev.filter((n) => n.id !== noteId));
    } catch (err) {
      showActionError(
        isVi
          ? `Không xóa được ghi chú: ${err instanceof Error ? err.message : "lỗi không xác định"}`
          : `Could not delete the note: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim()) return;
    const parts = noteMinSec.split(":").map(Number);
    const tsSec =
      parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])
        ? parts[0] * 60 + parts[1]
        : 0;

    setSavingNote(true);
    try {
      const { note } = await api.createNote(userMatch.id, {
        timestampSec: Math.min(match.metadata.durationSec, Math.max(0, tsSec)),
        category: "decision",
        severity: "warning",
        title: noteTitle.trim(),
        body: noteBody.trim(),
      });
      setLocalNotes((prev) => {
        if (prev.some((n) => n.id === note.id)) return prev;
        return [...prev, note].sort((a, b) => a.timestampSec - b.timestampSec);
      });
      setNoteTitle("");
      setNoteBody("");
    } catch (err) {
      showActionError(
        isVi
          ? `Không lưu được ghi chú: ${err instanceof Error ? err.message : "lỗi không xác định"}`
          : `Could not save the note: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    } finally {
      setSavingNote(false);
    }
  };

  const notesToShow = localNotes;
  const minimapAssets = analysis?.minimapAssets ?? [];
  const positioningCritiques = report?.positioning_critique ?? [];
  const activeMinimap = minimapAssets[activeMinimapIdx] ?? minimapAssets[0] ?? null;
  const matchedCritique = activeMinimap
    ? positioningCritiques.find((c) => c.engagement_id === activeMinimap.engagementId) ??
      positioningCritiques[activeMinimapIdx] ??
      null
    : positioningCritiques[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Match Top Header */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#11192c] via-[#0e1526] to-[#0a0f1c] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {detail.isDemo && (
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/40">
                  LIVE DEMO REPORT
                </span>
              )}
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${
                  targetPlayer.result === "Win"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-rose-500/20 text-rose-300"
                }`}
              >
                {localizeResult(targetPlayer.result, locale)}
              </span>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono-tabular text-xs font-semibold text-sky-300">
                {match.metadata.matchup}
              </span>
              <span className="font-mono-tabular text-xs text-slate-400">
                <Clock className="mr-1 inline h-3.5 w-3.5" />
                {formatMmSs(match.metadata.durationSec)}
              </span>
              <span className="rounded bg-slate-900 px-2 py-0.5 text-[11px] text-slate-400">
                Engine: {match.parserEngine}
              </span>
            </div>

            <h1 className="text-2xl font-extrabold tracking-tight text-white">
              {match.metadata.mapName}
            </h1>

            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className={`rounded-lg border px-2.5 py-1 font-semibold ${raceBadgeClass(targetPlayer.race)}`}>
                {targetPlayer.name} ({targetPlayer.race}) · SQ {targetPlayer.spendingQuotient} ·{" "}
                {Math.round(targetPlayer.apm)} APM
              </span>
              <span className="text-xs font-bold text-slate-500">VS</span>
              <span className={`rounded-lg border px-2.5 py-1 font-medium ${raceBadgeClass(oppPlayer.race)}`}>
                {oppPlayer.name} ({oppPlayer.race}) · SQ {oppPlayer.spendingQuotient} ·{" "}
                {Math.round(oppPlayer.apm)} APM
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Re-analyze Button (Force refresh with latest schema v2.0 & AI Coach prompt) */}
            {!detail.isDemo && !readOnlyShare && user && (
              <button
                type="button"
                disabled={reanalyzing || localeSwitchPending}
                onClick={() => void handleReanalyze()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition disabled:opacity-50 ${
                  detail.needsReanalysis
                    ? "bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20 hover:bg-amber-300"
                    : "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                }`}
              >
                {reanalyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {reanalyzing
                  ? isVi
                    ? "Đang phân tích lại..."
                    : "Re-analyzing..."
                  : isVi
                    ? "Phân tích lại"
                    : "Re-analyze"}
              </button>
            )}

            {/* Switch AI Report Language VI <-> EN without re-parsing */}
            <button
              type="button"
              disabled={localeSwitchPending || reanalyzing}
              onClick={() => handleToggleReportLocale(locale === "vi" ? "en" : "vi")}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-sky-500/60 hover:text-white disabled:opacity-50"
            >
              {localeSwitchPending
                ? isVi
                  ? "Đang tạo báo cáo Tiếng Việt..."
                  : "Generating English report..."
                : locale === "vi"
                  ? "Xem báo cáo Tiếng Anh (EN)"
                  : "Switch Report to Vietnamese (VI)"}
            </button>

            <button
              type="button"
              onClick={() => setShowShareModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-300 ring-1 ring-sky-500/40 transition hover:bg-sky-500/25"
            >
              <Share2 className="h-3.5 w-3.5" />
              {isVi ? "Chia sẻ & Link" : "Share"}
            </button>

            {desktopBridge && !detail.isDemo && (
              <>
                <button
                  type="button"
                  disabled={openingInSc2}
                  onClick={() => void handleOpenInSc2()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-3.5 py-2 text-xs font-black text-white shadow-md shadow-sky-500/20 transition hover:from-sky-400 hover:to-indigo-400 disabled:opacity-50"
                >
                  {openingInSc2 ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  {isVi ? "Mở xem trong SC2" : "Open in SC2"}
                </button>
                {openedLocalPath && (
                  <button
                    type="button"
                    onClick={() => void desktopBridge.revealReplayInFolder(openedLocalPath)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                    {isVi ? "Mở thư mục" : "Reveal File"}
                  </button>
                )}
              </>
            )}

            {!detail.isDemo && userMatch.share.allowReplayDownload && (
              <button
                type="button"
                onClick={handleDownloadReplay}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                .SC2Replay
              </button>
            )}
          </div>
        </div>

        {/* Desktop Launch Status + Quick Timestamp Scrub Chips */}
        {desktopLaunchMsg && (
          <div className="mt-4 rounded-xl border border-sky-500/35 bg-sky-950/35 px-4 py-3 text-xs text-sky-100">
            <div className="font-bold text-sky-300">{desktopLaunchMsg}</div>
            {report && report.key_timestamps.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400">
                  {isVi ? "Các mốc tua nhanh trong SC2:" : "Quick SC2 scrub timestamps:"}
                </span>
                {report.key_timestamps.map((kt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => jumpToTimestamp(kt.timestamp_sec)}
                    className="font-mono-tabular rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-amber-300 ring-1 ring-amber-500/30 hover:bg-amber-500/20"
                  >
                    {formatMmSs(kt.timestamp_sec)} · {kt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {actionError && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/35 px-4 py-2.5 text-xs font-semibold text-rose-100">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="shrink-0 rounded px-1 text-rose-300 hover:text-white"
            aria-label={isVi ? "Đóng thông báo lỗi" : "Dismiss error"}
          >
            ×
          </button>
        </div>
      )}

      {/* A3 Post-Game Badges: language-neutral codes resolved client-side */}
      {summary?.badges && summary.badges.length > 0 && (
        <section className="rounded-2xl border border-amber-500/25 bg-gradient-to-r from-amber-950/25 via-[#111827] to-[#0b1220] p-4 sm:p-5">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-bold tracking-wider text-amber-300 uppercase">
            <Award className="h-4 w-4" />
            {t("badge.title")}
          </div>
          <div className="flex flex-wrap gap-2">
            {summary.badges.map((badge) => (
              <span
                key={badge.code}
                title={localizeBadgeDesc(badge.code, locale)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                  BADGE_TONES[badge.code] ?? "border-slate-700 bg-slate-900 text-slate-200"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {localizeBadge(badge.code, locale)}
                <span className="font-mono-tabular rounded bg-slate-950/50 px-1.5 py-0.5 text-[10px] text-slate-200">
                  {formatBadgeValue(badge.code, badge.value)}
                </span>
              </span>
            ))}
          </div>
        </section>
      )}

      {report ? (
        <>
          {/* AI Verdict Card + 4 Pillars */}
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-8">
              <div className="flex items-start gap-5">
                <div
                  className={`flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-2xl bg-gradient-to-br font-black shadow-lg ${gradeColorClass(
                    report.overall_grade,
                  )}`}
                >
                  <span className="text-3xl leading-none">{report.overall_grade}</span>
                  <span className="font-mono-tabular mt-1 text-xs font-bold opacity-80">
                    {report.overall_score}/100
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-bold tracking-wider text-sky-400 uppercase">
                      <Sparkles className="h-3.5 w-3.5" />
                      {t("match.verdictLabel")}
                    </span>
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-200">
                      {report.archetype_evaluation.detected_style}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                        report.archetype_evaluation.execution_fit === "On-Track"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {report.archetype_evaluation.execution_fit === "On-Track"
                        ? t("match.onTrack")
                        : t("match.needsAdjustment")}
                    </span>
                  </div>

                  <p className="text-base leading-relaxed font-semibold text-white">
                    {report.headline_verdict}
                  </p>
                  <p className="text-sm leading-relaxed text-slate-400">
                    {report.archetype_evaluation.summary}
                  </p>
                </div>
              </div>

              {/* Re-analysis Live Progress / Stale v1 Cache Warning */}
              {(reanalyzing || reanalyzeProgress.error) && (
                <div className="mt-4 rounded-xl border border-sky-500/35 bg-sky-950/30 p-3.5">
                  {reanalyzing ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="inline-flex items-center gap-1.5 text-sky-300">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {reanalyzeProgress.message}
                        </span>
                        <span className="font-mono-tabular text-sky-200">
                          {reanalyzeProgress.pct}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-300"
                          style={{ width: `${reanalyzeProgress.pct}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs font-medium text-rose-300">{reanalyzeProgress.error}</p>
                  )}
                </div>
              )}

              {/* 3-Card SC2 Performance Rank Badges (Overall = Avg(Macro, Micro)) */}
              {summary?.estimated_performance_rank && (() => {
                const est = summary.estimated_performance_rank;
                const hasSeparateRanks =
                  !detail.needsReanalysis &&
                  Boolean(est.overall_rank && est.macro_rank && est.micro_rank) &&
                  est.macro_rank?.reason !== est.micro_rank?.reason;

                if (!hasSeparateRanks) {
                  return (
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                        <div className="space-y-1">
                          <div className="text-xs font-bold text-amber-200">
                            {isVi
                              ? "Bản phân tích này dùng dữ liệu cache cũ (chưa tách điểm Macro & Micro v2.0)"
                              : "This match uses a legacy cached analysis (pre-v2.0 Macro/Micro breakdown)"}
                          </div>
                          <p className="text-xs text-amber-100/80">
                            {isVi
                              ? "Bấm \"Phân tích lại\" để tính độc lập Macro, Micro, Overall = Avg(Macro, Micro) và đồng bộ điểm Verdict mới nhất."
                              : "Click \"Re-analyze\" to compute independent Macro & Micro ranks and synchronize your AI Verdict score."}
                          </p>
                        </div>
                      </div>
                      {!detail.isDemo && !readOnlyShare && user && (
                        <button
                          type="button"
                          disabled={reanalyzing}
                          onClick={() => void handleReanalyze()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-black text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${reanalyzing ? "animate-spin" : ""}`} />
                          {isVi ? "Phân tích lại ngay" : "Re-analyze Now"}
                        </button>
                      )}
                    </div>
                  );
                }

                const overall = est.overall_rank!;
                const macro = est.macro_rank!;
                const micro = est.micro_rank!;
                const overallScoreVal = est.overall_score ?? Math.round(overall.score_index);
                const macroScoreVal = est.macro_score ?? Math.round(macro.score_index);
                const microScoreVal = est.micro_score ?? Math.round(micro.score_index);

                const pickReason = (item: typeof overall) =>
                  isVi
                    ? item.reason_vi || item.reason
                    : item.reason_en || item.reason;

                const rankCards = [
                  {
                    key: "overall",
                    title: isVi ? "Tổng thể" : "Overall",
                    subtitle: isVi
                      ? `Trung bình (${macroScoreVal} + ${microScoreVal}) / 2`
                      : `Avg (${macroScoreVal} + ${microScoreVal}) / 2`,
                    rank: overall,
                    scoreVal: overallScoreVal,
                    isPrimary: true,
                  },
                  {
                    key: "macro",
                    title: "Macro",
                    subtitle: isVi ? "Kinh tế & Sản xuất" : "Economy & Production",
                    rank: macro,
                    scoreVal: macroScoreVal,
                    isPrimary: false,
                  },
                  {
                    key: "micro",
                    title: "Micro",
                    subtitle: isVi ? "Điều quân & Giao tranh" : "Control & Engagements",
                    rank: micro,
                    scoreVal: microScoreVal,
                    isPrimary: false,
                  },
                ];

                return (
                  <div className="mt-5 border-t border-slate-800/80 pt-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-300 uppercase">
                        <Award className="h-4 w-4 text-amber-400" />
                        {isVi
                          ? "Dự đoán Bậc Rank Trận Đấu (Overall = Avg Macro & Micro)"
                          : "Estimated Match Rank Breakdown (Overall = Avg Macro & Micro)"}
                      </span>
                      <span className="font-mono-tabular rounded-full bg-slate-800/90 px-2.5 py-0.5 text-[11px] font-semibold text-slate-300">
                        {isVi ? "Độ tin cậy:" : "Confidence:"}{" "}
                        {Math.round(est.confidence * 100)}%
                      </span>
                    </div>

                    {est.one_sided_match && (
                      <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-100">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                        <div>
                          <span className="font-bold text-amber-300">
                            {isVi
                              ? "Chế độ Tự luyện Khách quan (Trận chênh lệch trình độ): "
                              : "Objective Self-Training Guard (One-Sided Match): "}
                          </span>
                          {(isVi
                            ? est.one_sided_reason_vi || est.one_sided_reason
                            : est.one_sided_reason_en || est.one_sided_reason) ||
                            (isVi
                              ? "Đã hãm nhẹ trần điểm Micro để tránh ảo giác trình độ; hãy ưu tiên soi các lỗi Macro nền tảng bên dưới."
                              : "Micro ceiling was moderated to avoid rank inflation; focus on foundational Macro habits below.")}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {rankCards.map((card) => {
                        const theme = getRankTheme(card.rank.display_label);
                        return (
                          <div
                            key={card.key}
                            className={`flex flex-col items-center rounded-xl border bg-gradient-to-b p-3.5 text-center transition ${theme.cardBorder} ${theme.cardBg} ${
                              card.isPrimary ? "ring-1 ring-white/10" : ""
                            }`}
                          >
                            <div className="mb-0.5 text-[11px] font-extrabold tracking-wider text-slate-100 uppercase">
                              {card.title}
                            </div>
                            <div className="mb-2 text-[10px] text-slate-400">
                              {card.subtitle}
                            </div>

                            <Sc2RankBadge
                              league={card.rank.display_label}
                              score={card.scoreVal}
                              size="md"
                            />

                            <div className="mt-2">
                              <span
                                className={`font-mono-tabular rounded-md px-2.5 py-0.5 text-xs font-black ${theme.pillBg}`}
                              >
                                {card.rank.display_label}
                              </span>
                            </div>

                            <p className="mt-2 text-[11px] leading-relaxed text-slate-300/90">
                              {pickReason(card.rank)}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* 4 Pillar Scores */}
            <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-4">
              <h3 className="mb-4 text-sm font-bold tracking-wider text-slate-300 uppercase">
                {isVi ? "4 Trụ cột Hiệu suất" : "4 Performance Pillars"}
              </h3>
              <div className="space-y-3.5">
                {[
                  {
                    label: isVi ? "Kinh tế & Macro" : "Macro Economy",
                    val: report.pillar_scores.macro_economy,
                    bar: "bg-sky-400",
                  },
                  {
                    label: isVi ? "Kiểm soát Supply" : "Supply Management",
                    val: report.pillar_scores.supply_management,
                    bar: "bg-emerald-400",
                  },
                  {
                    label: isVi ? "Hiệu suất Tiêu tiền (SQ)" : "Spending Efficiency",
                    val: report.pillar_scores.spending_efficiency,
                    bar: "bg-amber-400",
                  },
                  {
                    label: isVi ? "Giao tranh & Trade quân" : "Engagements",
                    val: report.pillar_scores.engagements,
                    bar: "bg-purple-400",
                  },
                ].map((item) => (
                  <div key={item.label}>
                    <div className="mb-1 flex justify-between text-xs font-semibold">
                      <span className="text-slate-300">{item.label}</span>
                      <span className="font-mono-tabular text-white">{item.val}/100</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${item.bar}`}
                        style={{ width: `${Math.min(100, item.val)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* CONSTRUCTIVE COACHING: Key Strengths Card (Placed ABOVE Root Cause Chain!) */}
          <section className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-950/35 via-[#0e1b1f] to-[#0f172a] p-6">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
                  <Award className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-emerald-200">
                    {isVi ? "Điểm sáng trận đấu (Key Strengths)" : "Key Strengths & Wins"}
                  </h2>
                  <p className="text-xs text-emerald-300/75">
                    {isVi
                      ? "Những điều bạn đã làm rất tốt trong trận này — hãy tiếp tục phát huy!"
                      : "Concrete things you executed well in this game — keep building on these habits!"}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {report.strengths.map((s, idx) => {
                const ts = extractTimestampSec(s.metric_or_timestamp);
                return (
                  <div
                    key={idx}
                    onClick={ts !== null ? () => jumpToTimestamp(ts) : undefined}
                    className={`rounded-xl border border-emerald-500/25 bg-emerald-950/30 p-4 transition ${
                      ts !== null ? "cursor-pointer hover:border-emerald-400/60 hover:bg-emerald-950/50" : ""
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="inline-block rounded-md bg-emerald-500/20 px-2 py-0.5 font-mono-tabular text-xs font-bold text-emerald-300">
                        {s.metric_or_timestamp}
                      </span>
                      {ts !== null && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-300">
                          <Clock className="h-3 w-3" />
                          {isVi ? "Soi biểu đồ" : "Inspect"}
                        </span>
                      )}
                    </div>
                    <h4 className="font-bold text-white">{s.title}</h4>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                      {s.encouragement_note}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Root Cause Snowball Chain & Primary Drill */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-8">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-lg font-bold text-white">
                  <TrendingUp className="h-5 w-5 text-sky-400" />
                  {isVi
                    ? "Cơ hội nâng tầm (Chuỗi Nhân Quả Snowball)"
                    : "Growth Opportunities (Snowball Root-Cause Chain)"}
                </h2>
                <span className="text-xs text-slate-400">
                  {isVi ? "Bấm mốc giây để soi trên biểu đồ" : "Click timestamp to inspect chart"}
                </span>
              </div>

              <div className="space-y-4">
                {report.root_cause_chain.map((link) => (
                  <div
                    key={link.linked_fault_id}
                    className="rounded-xl border border-slate-800 bg-[#0c1322] p-4 transition hover:border-sky-500/40"
                  >
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono-tabular text-xs font-bold text-amber-300">
                        {link.linked_fault_id}
                      </span>
                      <button
                        type="button"
                        onClick={() => jumpToTimestamp(link.timestamp_sec)}
                        className="font-mono-tabular inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-2.5 py-0.5 text-xs font-bold text-sky-300 hover:bg-sky-500/30"
                      >
                        <Clock className="h-3 w-3" />
                        {formatMmSs(link.timestamp_sec)}
                      </button>
                    </div>
                    <p className="text-sm font-semibold text-white">{link.cause}</p>
                    <div className="mt-2 flex items-start gap-2 text-sm text-slate-300">
                      <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                      <span>{link.snowball_effect}</span>
                    </div>
                    <div className="mt-3 rounded-lg border border-sky-500/20 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
                      <strong className="font-bold text-sky-300">
                        {isVi ? "Gợi ý thực hành: " : "Quick Habit Fix: "}
                      </strong>
                      {link.fix_action}
                    </div>
                  </div>
                ))}
              </div>

              {/* Chronological Major Engagements E1, E2 */}
              {summary && summary.layer3_snowball_analysis.major_engagements.length > 0 && (
                <div className="pt-2">
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-bold tracking-wider text-slate-300 uppercase">
                    <Swords className="h-4 w-4 text-purple-400" />
                    {isVi ? "Giao tranh lớn theo trình tự thời gian" : "Chronological Major Engagements"}
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {summary.layer3_snowball_analysis.major_engagements.map((eng) => (
                      <button
                        key={eng.engagement_id}
                        type="button"
                        onClick={() => jumpToTimestamp(eng.start_sec)}
                        className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-left transition hover:border-purple-500/50"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono-tabular text-xs font-bold text-purple-300">
                            {eng.engagement_id} · {formatMmSs(eng.start_sec)} – {formatMmSs(eng.end_sec)}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 font-mono-tabular text-xs font-bold ${
                              eng.trade_ratio >= 1.2
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-amber-500/20 text-amber-300"
                            }`}
                          >
                            Trade {eng.trade_ratio}x
                          </span>
                        </div>
                        <div className="mt-1.5 text-xs text-slate-400">
                          {isVi ? "Mất:" : "Lost:"} {eng.player_lost_value} vs{" "}
                          {isVi ? "Địch mất:" : "Opp lost:"} {eng.opponent_lost_value} ·{" "}
                          {resolveLocationHint(eng.location_hint, locale)}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Primary Drill & Secondary Tips */}
            <div className="space-y-4 lg:col-span-4">
              <div className="rounded-2xl border border-sky-500/30 bg-gradient-to-b from-sky-950/40 to-[#111827] p-6">
                <div className="mb-3 flex items-center gap-2 text-xs font-bold tracking-wider text-sky-400 uppercase">
                  <Target className="h-4 w-4" />
                  {isVi ? "Bài tập 3 trận tiếp theo" : "Next 3 Games Primary Drill"}
                </div>
                <h3 className="text-lg font-extrabold text-white">{report.primary_drill.title}</h3>
                <div className="mt-2 inline-block rounded-lg bg-sky-500/15 px-2.5 py-1 font-mono-tabular text-xs font-bold text-sky-300">
                  {isVi ? "Mục tiêu:" : "Target:"}{" "}
                  {formatDrillMetricTarget(
                    report.primary_drill.metric_key,
                    report.primary_drill.target_value,
                    locale,
                  )}
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-300">
                  {report.primary_drill.how_to_practice}
                </p>
                <div className="mt-4 rounded-xl border border-slate-700/80 bg-slate-900/80 p-3 text-xs text-slate-200">
                  <strong className="text-emerald-300">{isVi ? "Điều kiện Đạt: " : "Pass Goal: "}</strong>
                  {report.primary_drill.next_games_goal}
                </div>
              </div>

              {report.secondary_tips.length > 0 && (
                <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
                  <h4 className="mb-2.5 text-xs font-bold tracking-wider text-slate-400 uppercase">
                    {isVi ? "Mẹo bổ trợ nhẹ nhàng" : "Bonus Polish Tips"}
                  </h4>
                  <ul className="space-y-2 text-sm text-slate-300">
                    {report.secondary_tips.map((tip, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="text-sky-400">•</span>
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>
        </>
      ) : (
        <section className="space-y-5">
          {/* Phase 1 Instant Deterministic Fast-Pass: 3 Rank Badges + Streaming AI Banner */}
          <div className="rounded-2xl border border-sky-500/35 bg-gradient-to-r from-sky-950/40 via-[#111827] to-indigo-950/30 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Loader2 className="h-5 w-5 shrink-0 animate-spin text-sky-400" />
                <div>
                  <div className="text-xs font-black tracking-wider text-sky-300 uppercase">
                    {isVi
                      ? "AI Coach đang phân tích sâu & dựng bản đồ 2D..."
                      : "AI Coach is analyzing deeply & preparing 2D minimaps..."}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-300">
                    {isVi
                      ? "3 Huy hiệu Rank, chỉ số SQ/APM và biểu đồ ECharts bên dưới đã sẵn sàng — nhận xét chi tiết & bản đồ 2D sẽ tự điền ngay khi xong."
                      : "Your 3 Rank Badges, SQ/APM metrics, and ECharts below are ready now — AI coaching notes & 2D minimaps will stream in automatically."}
                  </p>
                </div>
              </div>
              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-300">
                {isVi ? "Pha 1 · Chỉ số tức thì" : "Phase 1 · Instant Telemetry"}
              </span>
            </div>
          </div>

          {summary?.estimated_performance_rank && (() => {
            const est = summary.estimated_performance_rank;
            return (
              <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold tracking-wider text-slate-300 uppercase">
                    {isVi
                      ? "Hiệu suất Rank định lượng (Overall = Avg Macro & Micro)"
                      : "Deterministic Performance Ranks (Overall = Avg Macro & Micro)"}
                  </span>
                  {summary.layer1_archetype?.player_archetype && (
                    <span className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-semibold text-sky-200">
                      {summary.layer1_archetype.player_archetype}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {(
                    [
                      {
                        key: "overall",
                        label: isVi ? "Tổng thể (Overall)" : "Overall",
                        sub: "Avg(Macro, Micro)",
                        data: est.overall_rank,
                        score: est.overall_score ?? est.score_index,
                      },
                      {
                        key: "macro",
                        label: "Macro",
                        sub: isVi ? "Kinh tế & Sản xuất" : "Economy & Production",
                        data: est.macro_rank,
                        score: est.macro_score,
                      },
                      {
                        key: "micro",
                        label: "Micro",
                        sub: isVi ? "Điều quân & Giao tranh" : "Control & Combat",
                        data: est.micro_rank,
                        score: est.micro_score,
                      },
                    ] as const
                  ).map((item) => {
                    const leagueStr = item.data?.display_label ?? est.display_label;
                    const reasonStr = isVi
                      ? item.data?.reason_vi || item.data?.reason || est.reason
                      : item.data?.reason_en || item.data?.reason || est.reason;
                    return (
                      <div
                        key={item.key}
                        className="flex flex-col items-center rounded-xl border border-slate-800 bg-[#0b1220] p-4 text-center"
                      >
                        <div className="mb-0.5 text-[11px] font-extrabold tracking-wider text-slate-100 uppercase">
                          {item.label}
                        </div>
                        <div className="mb-2 text-[10px] text-slate-400">{item.sub}</div>
                        <Sc2RankBadge league={leagueStr} score={item.score} size="md" />
                        <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                          {reasonStr}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {/* Phase 4: 2D Tactical Minimap Engagements & Gemini Multimodal Positioning Critique */}
      {(minimapAssets.length > 0 || positioningCritiques.length > 0) && (
        <section className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-[#111932] via-[#10172a] to-[#0b1020] p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold text-white">
                <Crosshair className="h-5 w-5 text-sky-400" />
                {isVi
                  ? "Bản đồ Tọa độ Giao tranh 2D & Nhận xét Vị trí AI"
                  : "2D Tactical Engagement Minimap & AI Positioning Critique"}
              </h2>
              <p className="text-xs text-slate-400">
                {isVi
                  ? "Chấm xanh lam = đơn vị quân bạn mất · Chấm đỏ cam = quân địch mất · Vòng vàng = tâm giao tranh."
                  : "Cyan dots = your lost units · Coral dots = enemy lost units · Yellow ring = clash centroid."}
              </p>
            </div>

            {minimapAssets.length > 1 && (
              <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs font-bold">
                {minimapAssets.map((asset, idx) => (
                  <button
                    key={asset.engagementId}
                    type="button"
                    onClick={() => setActiveMinimapIdx(idx)}
                    className={`rounded-md px-3 py-1.5 font-mono-tabular transition ${
                      activeMinimapIdx === idx
                        ? "bg-sky-500 text-slate-950"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {asset.engagementId} · {formatMmSs(asset.timestampSec)}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {activeMinimap ? (
              <div className="flex flex-col items-center rounded-xl border border-slate-800 bg-[#090e1c] p-3 lg:col-span-5">
                <img
                  src={withApiBase(activeMinimap.imageUrl)}
                  alt={`2D Tactical Minimap ${activeMinimap.engagementId}`}
                  className="aspect-square w-full max-w-[380px] rounded-lg border border-slate-800 object-contain shadow-xl"
                />
                <div className="mt-3 flex w-full flex-wrap items-center justify-between gap-2 px-1 text-xs">
                  <button
                    type="button"
                    onClick={() => jumpToTimestamp(activeMinimap.timestampSec)}
                    className="font-mono-tabular inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-2.5 py-1 font-bold text-sky-300 hover:bg-sky-500/25"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    {activeMinimap.engagementId} @ {formatMmSs(activeMinimap.timestampSec)}
                  </button>
                  <span
                    className={`font-mono-tabular rounded-md px-2.5 py-1 font-black ${
                      activeMinimap.tradeRatio >= 1
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {t("common.trade")} {activeMinimap.tradeRatio.toFixed(2)}x
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-[#090e1c] p-6 text-center text-xs text-slate-400 lg:col-span-5">
                <Crosshair className="mb-2 h-8 w-8 text-slate-600" />
                {isVi
                  ? "Bấm \"Phân tích lại\" trên trận thực tế để xuất ảnh bản đồ 2D PNG sắc nét."
                  : "Click \"Re-analyze\" on a real match to generate crisp 2D tactical PNGs."}
              </div>
            )}

            <div className="flex flex-col justify-between space-y-4 lg:col-span-7">
              {matchedCritique ? (
                <div className="space-y-3 rounded-xl border border-indigo-500/25 bg-[#0c1324] p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-bold text-indigo-300">
                      <Sparkles className="h-3.5 w-3.5" />
                      {t("match.visionCritiqueBadge")}
                    </span>
                    <span className="font-mono-tabular text-xs font-bold text-slate-400">
                      {matchedCritique.engagement_id} @ {formatMmSs(matchedCritique.timestamp_sec)}
                    </span>
                  </div>

                  <p className="text-sm font-bold leading-relaxed text-white">
                    {matchedCritique.verdict}
                  </p>

                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs leading-relaxed text-slate-300">
                    <div className="mb-1 text-[10px] font-bold tracking-wider text-sky-400 uppercase">
                      {isVi ? "Đánh giá đội hình & Góc giao tranh" : "Formation & Engagement Geometry"}
                    </div>
                    {matchedCritique.formation_note}
                  </div>

                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/25 p-3 text-xs leading-relaxed text-emerald-200">
                    <div className="mb-1 text-[10px] font-bold tracking-wider text-emerald-400 uppercase">
                      {isVi ? "Mẹo dàn quân lần sau" : "Positioning Adjustment Tip"}
                    </div>
                    {matchedCritique.improvement_tip}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-[#0c1324] p-5 text-xs text-slate-400">
                  {isVi
                    ? "Bấm \"Phân tích lại\" để Gemini Vision đọc ảnh 2D Minimap và bổ sung nhận xét cách dàn quân."
                    : "Click \"Re-analyze\" so Gemini Vision inspects the 2D minimap and adds positioning feedback."}
                </div>
              )}

              {activeMinimap && activeMinimap.topUnitsLost.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-[#0c1322] p-4 text-xs">
                  <div className="mb-2 font-bold text-slate-300">
                    {isVi ? "Đơn vị tổn thất chính trong pha này:" : "Key Units Lost in Engagement:"}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeMinimap.topUnitsLost.map((u, idx) => (
                      <span
                        key={idx}
                        className="font-mono-tabular rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-200"
                      >
                        {u}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Linked ECharts Telemetry */}
      <section
        ref={chartsAnchorRef}
        className="rounded-2xl border border-slate-800 bg-[#111827] p-6"
      >
        <LinkedTelemetryCharts
          telemetry={match.telemetrySeries}
          perspectiveSlot={userMatch.perspectivePlayerSlot}
          players={match.players}
          activeTimestampSec={activeTimestampSec}
          locale={locale}
        />
      </section>

      {/* Replay Notes & In-Game SC2 Jump Guide */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-bold text-white">
              {isVi ? "Ghi chú theo mốc giây (AI & Cá nhân)" : "Timestamped Replay Notes"}
            </h3>
            <button
              type="button"
              onClick={() => setShowJumpGuide((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:text-sky-300"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              {isVi ? "Cách tua nhanh trong SC2" : "In-Game SC2 Jump Guide"}
            </button>
          </div>

          {showJumpGuide && (
            <div className="mb-4 rounded-xl border border-sky-500/30 bg-sky-950/30 p-4 text-xs leading-relaxed text-slate-200">
              <p className="font-bold text-sky-300">
                {isVi ? "Hướng dẫn mở băng & tua đúng giây trong StarCraft II:" : "How to jump to exact timestamps in StarCraft II:"}
              </p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                <li>
                  {isVi
                    ? "Tải file .SC2Replay ở nút phía trên và chép vào Documents\\StarCraft II\\Accounts\\...\\Replays\\Multiplayer\\."
                    : "Download the .SC2Replay above into Documents\\StarCraft II\\Accounts\\...\\Replays\\Multiplayer\\."}
                </li>
                <li>
                  {isVi
                    ? "Nháy đúp file .SC2Replay (hoặc mở mục Replays trong game) rồi bấm vào thanh timeline ở đáy màn hình."
                    : "Double-click the .SC2Replay file and click the timeline bar at the bottom of the screen."}
                </li>
                <li>
                  {isVi
                    ? "Kéo tới đúng mốc giây (chuẩn Faster 22.4 loops/s — khớp 100% đồng hồ game) và nhấn phím D / U để bật bảng Production & Units."
                    : "Scrub to the exact mm:ss timestamp (Faster 22.4 loops/s — 100% matched) and press D / U for Production & Units tabs."}
                </li>
              </ol>
            </div>
          )}

          <div className="space-y-3">
            {notesToShow.map((note) => (
              <div
                key={note.id}
                className="flex items-start gap-3 rounded-xl border border-slate-800 bg-[#0c1322] p-3.5"
              >
                <button
                  type="button"
                  onClick={() => jumpToTimestamp(note.timestampSec)}
                  className="font-mono-tabular shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-sky-300 hover:bg-sky-500/20"
                >
                  {formatMmSs(note.timestampSec)}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{note.title}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          note.authorType === "ai"
                            ? "bg-sky-500/15 text-sky-300"
                            : note.authorType === "coach"
                              ? "bg-purple-500/20 text-purple-300"
                              : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {note.authorType === "coach" ? `Coach · ${note.authorName}` : note.authorName}
                      </span>
                    </div>
                    {!detail.isDemo && !readOnlyShare && user && note.authorType !== "ai" && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteNote(note.id)}
                        title={isVi ? "Xóa ghi chú" : "Delete note"}
                        className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">{note.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Add Personal Note Form */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-5">
          <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-white">
            <MessageSquarePlus className="h-4 w-4 text-emerald-400" />
            {isVi ? "Thêm ghi chú mổ băng cá nhân" : "Add Personal / Coach Note"}
          </h3>
          {user ? (
            <form onSubmit={handleAddNote} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    {isVi ? "Mốc (mm:ss)" : "Time (mm:ss)"}
                  </label>
                  <input
                    type="text"
                    value={noteMinSec}
                    onChange={(e) => setNoteMinSec(e.target.value)}
                    className="font-mono-tabular w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block text-xs text-slate-400">
                    {isVi ? "Tiêu đề ngắn" : "Short Title"}
                  </label>
                  <input
                    type="text"
                    required
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder={isVi ? "VD: Quên scan đường vào" : "e.g. Missed scout scan"}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  {isVi ? "Nội dung ghi chú" : "Note Details"}
                </label>
                <textarea
                  rows={3}
                  required
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder={isVi ? "Ghi lại điều cần nhớ ở mốc giây này..." : "Write a quick coaching reminder..."}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={savingNote}
                className="w-full rounded-lg bg-emerald-500 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {savingNote ? "..." : isVi ? "Lưu ghi chú" : "Save Note"}
              </button>
            </form>
          ) : (
            <p className="text-sm text-slate-400">
              {isVi
                ? "Đăng nhập nhanh ở thanh trên để thêm ghi chú mổ băng riêng cho trận đấu này."
                : "Use Quick Sign-In in the header to attach personal coaching notes."}
            </p>
          )}
        </div>
      </section>

      {/* Share Modal */}
      {showShareModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#111827] p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white">{t("share.title")}</h3>
            <p className="mt-1 text-xs text-slate-400">
              {isVi
                ? "Mỗi người chơi có link chia sẻ và quyền riêng tư độc lập — không ảnh hưởng đối thủ cùng trận."
                : "Each player owns an independent share link and privacy ACL without conflicting with their opponent."}
            </p>

            <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 p-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="font-mono-tabular flex-1 bg-transparent px-2 text-xs text-sky-300 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedLink ? (isVi ? "Đã chép" : "Copied") : t("common.copy")}
              </button>
            </div>

            {!detail.isDemo && !readOnlyShare && (
              <div className="mt-4">
                <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                  {isVi ? "Chế độ hiển thị" : "Visibility"}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(["public", "unlisted", "private"] as const).map((vis) => (
                    <button
                      key={vis}
                      type="button"
                      onClick={() => handleUpdateVisibility(vis)}
                      className={`rounded-lg border py-2 text-xs font-semibold capitalize ${
                        userMatch.share.visibility === vis
                          ? "border-sky-500 bg-sky-500/20 text-sky-300"
                          : "border-slate-700 bg-slate-900 text-slate-400"
                      }`}
                    >
                      {t(SHARE_VISIBILITY_KEYS[vis])}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
              >
                {isVi ? "Đóng" : "Close"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
