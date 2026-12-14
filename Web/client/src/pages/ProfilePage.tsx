import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  FolderSearch,
  Globe2,
  History,
  Laptop,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Swords,
  Target,
  TrendingUp,
  UploadCloud,
  XCircle,
} from "lucide-react";
import type {
  AgentConnectionPayload,
  AgentDeviceState,
  AnalysisCompletedPayload,
  LiveScoutingPayload,
  ProfileStatsDTO,
} from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import { ProfileTrendChart } from "../components/charts/ProfileTrendChart";
import { BetaSnapshotCard } from "../components/profile/BetaSnapshotCard";
import { Sc2RankBadge, getRankTheme } from "../components/rank/Sc2RankBadge";
import { localizeArchetype, localizeResult, useI18n } from "../i18n";
import { api } from "../lib/api";
import { getDesktopBridge } from "../lib/desktopBridge";
import { formatDrillMetricTarget, formatMmSs, raceBadgeClass } from "../lib/format";
import { getSocket } from "../lib/socket";
import { getSwrCache, setSwrCache } from "../lib/swrCache";

function agentStateMeta(state: AgentDeviceState, isVi: boolean) {
  switch (state) {
    case "LOADING":
      return {
        label: isVi ? "Đang vào trận (Live Scout)" : "Loading Match (Live Scout)",
        dot: "bg-amber-400 animate-pulse",
        badge: "border-amber-500/40 bg-amber-500/15 text-amber-200",
      };
    case "IN_GAME":
      return {
        label: isVi ? "Đang thi đấu (Yên lặng Warden-Safe)" : "In-Game (Warden-Safe Silent)",
        dot: "bg-emerald-400 animate-pulse",
        badge: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
      };
    case "IDLE":
    case "ONLINE":
      return {
        label: isVi ? "Đang chờ ở Sảnh (Agent Online)" : "Lobby Idle (Agent Online)",
        dot: "bg-sky-400",
        badge: "border-sky-500/40 bg-sky-500/15 text-sky-200",
      };
    default:
      return {
        label: isVi ? "Local Agent ngoại tuyến" : "Local Agent Offline",
        dot: "bg-slate-500",
        badge: "border-slate-700 bg-slate-900 text-slate-400",
      };
  }
}

function DeltaPill({ delta, lowerIsBetter = false, unit = "" }: { delta: number; lowerIsBetter?: boolean; unit?: string }) {
  if (Math.abs(delta) < 0.05) {
    return <span className="font-mono-tabular text-[11px] text-slate-500">0{unit}</span>;
  }
  const positive = lowerIsBetter ? delta < 0 : delta > 0;
  return (
    <span
      className={`font-mono-tabular inline-flex items-center gap-0.5 text-[11px] font-bold ${
        positive ? "text-emerald-400" : "text-rose-400"
      }`}
    >
      {delta > 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
      {delta > 0 ? `+${delta}` : delta}
      {unit}
    </span>
  );
}

function RaceTabIcon({ race }: { race: "ALL" | "Terran" | "Zerg" | "Protoss" }) {
  if (race === "Terran") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none">
        <path d="M12 2L4 6.5V15.5L12 22L20 15.5V6.5L12 2Z" stroke="currentColor" strokeWidth="1.8" />
        <path d="M12 6V18M7.5 10.5L12 13.5L16.5 10.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (race === "Zerg") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none">
        <path d="M19 6C15 4 9 5 6.5 9.5C4.5 13 6.5 18 11.5 19.5C15.5 20.5 19 18 19 14C19 11 16.5 9 13.5 9.5C11 10 10 12 11 14" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    );
  }
  if (race === "Protoss") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none">
        <path d="M12 2L17 9L12 22L7 9L12 2Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M7 9H17" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  return <Globe2 className="h-4 w-4 shrink-0" />;
}

type SessionRecap = NonNullable<ProfileStatsDTO["sessionRecap"]>;

function isSameLocalDay(iso: string, reference: Date): boolean {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  return (
    date.getFullYear() === reference.getFullYear() &&
    date.getMonth() === reference.getMonth() &&
    date.getDate() === reference.getDate()
  );
}

/**
 * A2 fallback: older cached stats payloads predate `sessionRecap`, so derive the
 * same summary from today's recent matches instead of hiding the card entirely.
 */
function deriveSessionRecap(stats: ProfileStatsDTO | null): SessionRecap | null {
  if (!stats) return null;
  if (stats.sessionRecap) return stats.sessionRecap;

  const now = new Date();
  const todayMatches = stats.recentMatches.filter((m) => isSameLocalDay(m.playedAt, now));
  if (todayMatches.length === 0) return null;

  const wins = todayMatches.filter((m) => m.result === "Win").length;
  const losses = todayMatches.filter((m) => m.result === "Loss").length;
  const scored = todayMatches.filter(
    (m) => m.result === "Win" || m.result === "Loss",
  ).length;
  const winratePct = scored > 0 ? Math.round((wins / scored) * 100) : 0;

  const streakType: "W" | "L" | "N" =
    todayMatches[0].result === "Win" ? "W" : todayMatches[0].result === "Loss" ? "L" : "N";
  let streakCount = 0;
  for (const match of todayMatches) {
    const type = match.result === "Win" ? "W" : match.result === "Loss" ? "L" : "N";
    if (type !== streakType) break;
    streakCount += 1;
  }

  const sqValues = todayMatches
    .map((m) => m.sq)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const apmValues = todayMatches
    .map((m) => m.apm)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

  const matchupStats = new Map<string, { games: number; wins: number }>();
  for (const match of todayMatches) {
    const entry = matchupStats.get(match.matchup) ?? { games: 0, wins: 0 };
    entry.games += 1;
    if (match.result === "Win") entry.wins += 1;
    matchupStats.set(match.matchup, entry);
  }
  let bestMatchup: string | null = null;
  let bestWinrate = -1;
  for (const [matchup, entry] of matchupStats) {
    const winrate = entry.wins / entry.games;
    if (winrate > bestWinrate) {
      bestWinrate = winrate;
      bestMatchup = matchup;
    }
  }

  return {
    date: now.toISOString().slice(0, 10),
    gamesPlayed: todayMatches.length,
    wins,
    losses,
    winratePct,
    mmrStart: null,
    mmrEnd: null,
    mmrDelta: 0,
    currentMmr: stats.profile.currentMmr ?? null,
    streak: { type: streakType, count: streakCount },
    avgSq: sqValues.length
      ? Math.round(sqValues.reduce((sum, v) => sum + v, 0) / sqValues.length)
      : undefined,
    avgApm: apmValues.length
      ? Math.round(apmValues.reduce((sum, v) => sum + v, 0) / apmValues.length)
      : undefined,
    bestMatchup,
  };
}

export function ProfilePage() {
  const { user, locale } = useAuth();
  const { isVi, t } = useI18n();
  const navigate = useNavigate();
  const desktopBridge = getDesktopBridge();

  const [range, setRange] = useState<10 | 20 | 50>(20);
  const [race, setRace] = useState<"ALL" | "Terran" | "Zerg" | "Protoss">("ALL");
  const [region, setRegion] = useState<"ALL" | "US" | "EU" | "KR">("ALL");
  const cacheKey = user ? `profile:${user.userId}:${range}:${race}:${region}:${locale}` : null;

  const [stats, setStats] = useState<ProfileStatsDTO | null>(() =>
    cacheKey ? getSwrCache<ProfileStatsDTO>(cacheKey) : null,
  );
  const [loading, setLoading] = useState(false);
  const [syncingPulse, setSyncingPulse] = useState(false);
  const [scanningLocal, setScanningLocal] = useState(false);
  const [liveState, setLiveState] = useState<AgentDeviceState>(() => {
    const cached = cacheKey ? getSwrCache<ProfileStatsDTO>(cacheKey) : null;
    return cached?.profile.agentLiveState ?? "OFFLINE";
  });
  const [liveScoutBanner, setLiveScoutBanner] = useState<LiveScoutingPayload | null>(null);
  const [toast, setToast] = useState<{ title: string; matchId?: string } | null>(null);
  const [syncWarnings, setSyncWarnings] = useState<string[]>([]);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((next: { title: string; matchId?: string }, ttlMs = 8000) => {
    setToast(next);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, ttlMs);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  // Never keep the previous account's dashboard on screen while the next
  // account's stats are loading (account switching / logout → guest login).
  const previousUserIdRef = useRef<string | null>(user?.userId ?? null);
  useEffect(() => {
    const nextUserId = user?.userId ?? null;
    if (previousUserIdRef.current === nextUserId) return;
    previousUserIdRef.current = nextUserId;
    setStats(null);
    setSyncWarnings([]);
    setToast(null);
    setLiveScoutBanner(null);
    setLiveState("OFFLINE");
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, [user?.userId]);

  const sessionRecap = useMemo(() => deriveSessionRecap(stats), [stats]);

  const loadStats = useCallback(async () => {
    if (!user || !cacheKey) return;
    // Stale-While-Revalidate: show cached profile immediately in 0ms, refresh silently in background
    const cached = getSwrCache<ProfileStatsDTO>(cacheKey);
    if (cached) {
      setStats(cached);
      setLiveState(cached.profile.agentLiveState);
    } else {
      setLoading(true);
    }
    try {
      const data = await api.getProfileStats(range, race, region, locale);
      setStats(data);
      setLiveState(data.profile.agentLiveState);
      setSwrCache(cacheKey, data);
    } catch (err) {
      showToast(
        {
          title: `${isVi ? "Không tải được thống kê hồ sơ." : "Failed to load profile stats."} ${
            err instanceof Error ? err.message : ""
          }`.trim(),
        },
        7000,
      );
    } finally {
      setLoading(false);
    }
  }, [user, cacheKey, range, race, region, locale, isVi, showToast]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  // Real-time Socket.io listeners (ZERO page reload!)
  useEffect(() => {
    if (!user) return;
    const socket = getSocket();

    const onStatsUpdated = (payload: ProfileStatsDTO) => {
      if (user) {
        setSwrCache(`profile:${user.userId}:20:ALL:ALL:${locale}`, payload);
      }
      if (range === 20 && race === "ALL" && region === "ALL") {
        setStats(payload);
        setLiveState(payload.profile.agentLiveState);
      } else {
        void loadStats();
      }
    };

    const onAgentConn = (payload: AgentConnectionPayload) => {
      setLiveState(payload.state);
      if (payload.state !== "LOADING") {
        setLiveScoutBanner(null);
      }
    };

    const onLiveScouting = (payload: LiveScoutingPayload) => {
      setLiveState("LOADING");
      setLiveScoutBanner(payload);
    };

    const onMatchStarted = () => {
      setLiveState("IN_GAME");
      setLiveScoutBanner(null);
    };

    const onTelemetryReady = () => {
      // Phase 1 deterministic parse is saved (parseStatus=PARSED): refresh
      // immediately so newly uploaded matches appear without waiting for Gemini.
      void loadStats();
    };

    const onFailed = (payload: { errorCode?: string; userMessage?: string }) => {
      const rawMsg = payload?.userMessage || "";
      if (
        payload?.errorCode === "TOO_SHORT" ||
        payload?.errorCode === "NOT_1V1" ||
        /\b(TOO_SHORT|NOT_1V1)\b/i.test(rawMsg)
      ) {
        // Ultra-short (<60s instant-leave) and non-1v1 replays are skipped by design, not errors.
        return;
      }
      const msg =
        rawMsg ||
        (isVi
          ? "Phân tích file Replay thất bại — hãy kiểm tra Python parser-service."
          : "Replay analysis failed — please check that Python parser-service is running.");
      setSyncWarnings((prev) => (prev.includes(msg) ? prev : [msg, ...prev].slice(0, 4)));
      showToast({ title: msg }, 9000);
    };

    const onCompleted = (payload: AnalysisCompletedPayload) => {
      showToast(
        {
          title: isVi
            ? `Đã phân tích xong trận mới (${t("common.grade")} ${payload.overallGrade} · ${payload.overallScore}/100) — Dashboard đã tự cập nhật!`
            : `New replay analyzed (Grade ${payload.overallGrade} · ${payload.overallScore}/100) — Stats updated live!`,
          matchId: payload.userMatchId,
        },
        9000,
      );
    };

    socket.on("profile:stats_updated", onStatsUpdated);
    socket.on("agent:connection_changed", onAgentConn);
    socket.on("live:scouting", onLiveScouting);
    socket.on("live:match_started", onMatchStarted);
    socket.on("analysis:telemetry_ready", onTelemetryReady);
    socket.on("analysis:failed", onFailed);
    socket.on("analysis:completed", onCompleted);

    return () => {
      socket.off("profile:stats_updated", onStatsUpdated);
      socket.off("agent:connection_changed", onAgentConn);
      socket.off("live:scouting", onLiveScouting);
      socket.off("live:match_started", onMatchStarted);
      socket.off("analysis:telemetry_ready", onTelemetryReady);
      socket.off("analysis:failed", onFailed);
      socket.off("analysis:completed", onCompleted);
    };
  }, [user, range, race, region, isVi, loadStats]);

  const handleScanLocalReplays = async () => {
    if (!desktopBridge || !user || scanningLocal) return;
    const token = localStorage.getItem("tzp_token");
    if (!token) {
      setSyncWarnings([
        isVi
          ? "Phiên đăng nhập chưa có token hợp lệ — vui lòng đăng nhập lại trước khi quét Replay."
          : "Missing authentication token — please sign in again before scanning replays.",
      ]);
      return;
    }
    setScanningLocal(true);
    setSyncWarnings([]);
    try {
      const serverUrl = ((import.meta.env.VITE_API_URL as string | undefined) || "")
        .trim()
        .replace(/\/+$/, "");
      const res = await desktopBridge.scanAndUploadReplays({
        authToken: token,
        serverUrl,
        locale,
        maxFiles: 15,
        forceRescan: true,
      });
      if (res.authError) {
        const authMsg =
          res.errorSummary ||
          (isVi
            ? "Phiên đăng nhập đã hết hạn (HTTP 401) — vui lòng đăng xuất và đăng nhập lại rồi quét lại."
            : "Authentication session expired (HTTP 401) — please sign in again and retry the scan.");
        setSyncWarnings([authMsg]);
        showToast({ title: authMsg }, 9000);
        return;
      }
      const failedDetails = res.details.filter((d) => d.status === "failed");
      if (res.failedCount > 0) {
        const failureLines = failedDetails
          .slice(0, 3)
          .map(
            (d) =>
              `${d.filename}${d.reasonCode ? ` [${d.reasonCode}]` : ""}: ${d.message || (isVi ? "Lỗi tải lên" : "Upload failed")}`,
          );
        setSyncWarnings(
          failureLines.length > 0
            ? failureLines
            : [
                res.errorSummary ||
                  (isVi
                    ? `Có ${res.failedCount} file Replay tải lên thất bại — hãy thử quét lại.`
                    : `${res.failedCount} replay file(s) failed to upload — please retry.`),
              ],
        );
      } else if (res.errorSummary) {
        setSyncWarnings([res.errorSummary]);
      }
      showToast(
        {
          title: isVi
            ? `Quét thư mục Replay hoàn tất: kiểm tra ${res.scannedCount} file · tải mới ${res.uploadedCount} · đã có ${res.skippedCount}${res.failedCount > 0 ? ` · lỗi ${res.failedCount}` : ""}`
            : `Local scan complete: checked ${res.scannedCount} files · uploaded ${res.uploadedCount} · skipped ${res.skippedCount}${res.failedCount > 0 ? ` · failed ${res.failedCount}` : ""}`,
        },
        8000,
      );
      void loadStats();
    } catch (err) {
      setSyncWarnings([
        isVi
          ? `Quét thư mục Replay lỗi: ${err instanceof Error ? err.message : String(err)}`
          : `Local replay scan failed: ${err instanceof Error ? err.message : String(err)}`,
      ]);
    } finally {
      setScanningLocal(false);
    }
  };

  const handleOpenRecentInSc2 = async (item: ProfileStatsDTO["recentMatches"][number]) => {
    if (!desktopBridge || !item.userMatchId) return;
    try {
      let downloadUrl: string | null = null;
      let filename = `TZP_${item.matchup}_${item.mapName.replace(/[^a-zA-Z0-9_-]/g, "_")}.SC2Replay`;
      try {
        const dl = await api.getDownloadUrl(item.userMatchId);
        downloadUrl = dl.downloadUrl;
        filename = dl.filename || filename;
      } catch {
        // Fallback to local hash search
      }
      const res = await desktopBridge.openReplayInGame({
        replayHash: item.replayHash ?? null,
        downloadUrl,
        filename,
        mapName: item.mapName,
      });
      showToast(
        {
          title: res.opened
            ? isVi
              ? `Đang mở trận ${item.mapName} trực tiếp trong StarCraft II!`
              : `Launching ${item.mapName} directly in StarCraft II!`
            : res.error || (isVi ? "Không mở được file Replay." : "Failed to open replay."),
        },
        6000,
      );
    } catch (err) {
      setSyncWarnings([err instanceof Error ? err.message : String(err)]);
    }
  };

  const handleSyncPulse = async () => {
    if (!user || syncingPulse) return;
    setSyncingPulse(true);
    setSyncWarnings([]);
    try {
      const res = await api.syncSc2PulseProfile(
        user.sc2CharacterName,
        region === "ALL" ? undefined : region,
      );
      if (res.stats) {
        if (range === 20 && race === "ALL" && region === "ALL") {
          setStats(res.stats);
        } else {
          void loadStats();
        }
        setLiveState(res.stats.profile.agentLiveState);
      }
      if (res.warnings && res.warnings.length > 0) {
        setSyncWarnings(res.warnings);
      }
      const claimed = res.claimSummary?.claimedMatches ?? 0;
      const queued = res.claimSummary?.queuedAnalyses ?? 0;
      const migratedDevices = res.claimSummary?.migratedAgentDevices ?? 0;
      const extCount = res.externalMatchesSynced ?? 0;
      const partsVi: string[] = [];
      const partsEn: string[] = [];
      if (res.pulseSynced) {
        partsVi.push("cập nhật MMR/Rank từ SC2 Pulse");
        partsEn.push("updated MMR/League from SC2 Pulse");
      }
      if (claimed > 0) {
        partsVi.push(`tự động gộp ${claimed} trận Replay đã upload`);
        partsEn.push(`auto-claimed ${claimed} existing replay(s)`);
      }
      if (migratedDevices > 0) {
        partsVi.push(`chuyển ${migratedDevices} thiết bị Agent sang Battle.net`);
        partsEn.push(`migrated ${migratedDevices} Agent device(s)`);
      }
      if (queued > 0) {
        partsVi.push(`đang phân tích v2.0 cho ${queued} trận`);
        partsEn.push(`queued v2.0 analysis for ${queued} match(es)`);
      }
      if (extCount > 0) {
        partsVi.push(`kéo ${extCount} trận Ladder gần nhất`);
        partsEn.push(`synced ${extCount} recent ladder matches`);
      }
      showToast(
        {
          title:
            partsVi.length > 0
              ? isVi
                ? `Đồng bộ hoàn tất: ${partsVi.join(" · ")}!`
                : `Sync complete: ${partsEn.join(" · ")}!`
              : isVi
                ? "Đã kiểm tra đồng bộ — tất cả dữ liệu tài khoản đều đang mới nhất."
                : "Sync checked — your profile and matches are up to date.",
        },
        8000,
      );
    } catch (err) {
      setSyncWarnings([
        isVi
          ? `Đồng bộ thất bại: ${err instanceof Error ? err.message : String(err)}`
          : `Sync failed: ${err instanceof Error ? err.message : String(err)}`,
      ]);
    } finally {
      setSyncingPulse(false);
    }
  };

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-10 text-center">
        <h1 className="text-2xl font-black text-white">
          {isVi ? "Bảng Thông số Tài khoản Thời gian Thực" : "Real-time Player Stats Dashboard"}
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          {isVi
            ? "Hãy đăng nhập bằng Battle.net hoặc nhập tên nhân vật SC2 ở góc trên phải để xem thống kê tài khoản, chuỗi trận và tiến độ nâng Rank."
            : "Sign in with Battle.net or your SC2 character name in the top-right header to unlock your live stats dashboard."}
        </p>
      </div>
    );
  }

  const stateUi = agentStateMeta(liveState, isVi);

  return (
    <div className="space-y-6">
      {/* Real-time Toast Notification */}
      {toast && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-950/70 px-4 py-3 text-sm text-emerald-100 shadow-lg">
          <span className="inline-flex items-center gap-2 font-semibold">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            {toast.title}
          </span>
          {toast.matchId && (
            <button
              type="button"
              onClick={() => navigate(`/matches/${toast.matchId}`)}
              className="rounded-lg bg-emerald-400 px-3 py-1 text-xs font-black text-slate-950 hover:bg-emerald-300"
            >
              {isVi ? "Mở Mổ Băng Ngay" : "Open Match Report"}
            </button>
          )}
        </div>
      )}

      {/* Sync Warnings Banner (Never swallow API errors) */}
      {syncWarnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/50 px-4 py-3 text-sm text-amber-100 shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 font-bold text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {isVi ? "Cảnh báo khi đồng bộ dữ liệu:" : "Sync warnings:"}
              </div>
              <ul className="list-disc space-y-0.5 pl-6 text-xs text-amber-100/90">
                {syncWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => setSyncWarnings([])}
              className="rounded-md px-2 py-1 text-xs font-bold text-amber-300 hover:bg-amber-900/60"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Live Pre-Game Banner when Agent is Loading or In-Game */}
      {(liveScoutBanner || liveState === "IN_GAME") && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-gradient-to-r from-amber-950/40 via-[#12192c] to-sky-950/40 p-4">
          <div className="flex items-center gap-3">
            <Radio className="h-5 w-5 animate-pulse text-amber-400" />
            {liveScoutBanner ? (
              <div>
                <div className="text-xs font-bold tracking-wider text-amber-300 uppercase">
                  {t("profile.livePreGameScouting")}
                </div>
                <div className="text-sm font-bold text-white">
                  vs {liveScoutBanner.opponentName} ({liveScoutBanner.opponentRace})
                  {liveScoutBanner.scoutingReport?.currentMmr
                    ? ` · ${liveScoutBanner.scoutingReport.currentMmr} MMR`
                    : ""}
                  {liveScoutBanner.scoutingReport
                    ? ` · Smurf: ${liveScoutBanner.scoutingReport.smurfAssessment.level}`
                    : ""}
                </div>
              </div>
            ) : (
              <div>
                <div className="text-xs font-bold tracking-wider text-emerald-300 uppercase">
                  {isVi ? "ĐANG THI ĐẤU — WARDEN-SAFE 100%" : "MATCH IN PROGRESS — WARDEN-SAFE"}
                </div>
                <div className="text-xs text-slate-300">
                  {isVi
                    ? "Chế độ yên lặng đang bật. Trận đấu sẽ tự động mổ băng ngay khi bạn thoát màn hình điểm."
                    : "Silent standby active. Replay will auto-upload & analyze as soon as the match finishes."}
                </div>
              </div>
            )}
          </div>
          <Link
            to="/live"
            className="rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
          >
            {isVi ? "Mở Live Hub" : "Open Live Hub"}
          </Link>
        </div>
      )}

      {/* Profile Header & Live Status */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#121c33] via-[#0e1526] to-[#0a0f1c] p-6">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <Sc2RankBadge
              league={stats?.profile.currentLeague || stats?.kpis.avgRanks.overall.displayLabel || "Gold 2"}
              size="md"
            />
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-black tracking-tight text-white">
                  {stats?.profile.battleTag || user.sc2CharacterName}
                </h1>
                <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono-tabular text-xs font-bold text-sky-300">
                  {stats?.profile.region || "US"}
                </span>
                <span
                  className={`rounded-md border px-2 py-0.5 text-xs font-bold ${raceBadgeClass(
                    stats?.profile.mainRace || "Random",
                  )}`}
                >
                  {stats?.profile.mainRace || "Random"}
                </span>
                <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[11px] font-bold text-indigo-300">
                  {user.authProvider === "battlenet"
                    ? t("profile.battleNetVerified")
                    : t("profile.quickDev")}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                <span className="font-mono-tabular">
                  MMR:{" "}
                  <strong className="text-white">
                    {stats?.profile.currentMmr ?? "—"}
                  </strong>
                  {stats?.profile.peakMmr ? ` (${t("common.peak")} ${stats.profile.peakMmr})` : ""}
                </span>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold ${stateUi.badge}`}>
                  <span className={`h-2 w-2 rounded-full ${stateUi.dot}`} />
                  {stateUi.label}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Multi-Region Server Switcher (US | EU | KR) */}
            <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-950/90 p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setRegion("ALL")}
                className={`rounded-md px-2.5 py-1.5 transition ${
                  region === "ALL" ? "bg-sky-500 text-slate-950" : "text-slate-300 hover:text-white"
                }`}
              >
                {t("common.all")}
              </button>
              {(["US", "EU", "KR"] as const).map((reg) => {
                const available = (stats?.profile.availableRegions ?? ["US"]).includes(reg);
                const active = region === reg;
                return (
                  <button
                    key={reg}
                    type="button"
                    disabled={!available}
                    onClick={() => setRegion(reg)}
                    title={
                      available
                        ? t("profile.serverLabel", { region: reg })
                        : isVi
                          ? `Tài khoản chưa có dữ liệu trên server ${reg}`
                          : `No SC2 profile on ${reg}`
                    }
                    className={`rounded-md px-2.5 py-1.5 transition ${
                      active
                        ? "bg-sky-500 text-slate-950 shadow"
                        : available
                          ? "text-sky-200 hover:bg-slate-800 hover:text-white"
                          : "cursor-not-allowed text-slate-600 opacity-50"
                    }`}
                  >
                    {reg}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={syncingPulse}
              onClick={() => void handleSyncPulse()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-sky-500/60 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingPulse ? "animate-spin" : ""}`} />
              {isVi ? "Đồng bộ SC2 Pulse" : "Sync SC2 Pulse"}
            </button>

            {desktopBridge && (
              <button
                type="button"
                disabled={scanningLocal}
                onClick={() => void handleScanLocalReplays()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 px-3.5 py-2 text-xs font-black text-slate-950 shadow-md shadow-emerald-500/20 transition hover:from-emerald-400 hover:to-teal-400 disabled:opacity-50"
              >
                <FolderSearch className={`h-3.5 w-3.5 ${scanningLocal ? "animate-pulse" : ""}`} />
                {scanningLocal
                  ? isVi
                    ? "Đang quét ổ cứng..."
                    : "Scanning..."
                  : isVi
                    ? "Quét thư mục Replay trên máy"
                    : "Scan Local Replays"}
              </button>
            )}

            <Link
              to="/devices"
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-300 ring-1 ring-sky-500/40 transition hover:bg-sky-500/25"
            >
              <Laptop className="h-3.5 w-3.5" />
              {isVi ? "Kết nối máy tính" : "Pair Desktop Agent"}
            </Link>
            <Link
              to="/live"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
            >
              <Radio className="h-3.5 w-3.5" />
              Live Hub
            </Link>
          </div>
        </div>

        {/* Prominent 3-Race Tab Bar (Tất cả | Terran | Zerg | Protoss) with Per-Race MMR */}
        <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-slate-800/80 pt-5 sm:grid-cols-4">
          {(
            [
              {
                key: "ALL" as const,
                label: isVi ? "Tất cả Chủng tộc" : "All Races",
                activeCls: "border-slate-400/60 bg-slate-800/90 text-white ring-1 ring-slate-400/30",
                idleCls: "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700",
                accent: "text-slate-200",
              },
              {
                key: "Terran" as const,
                label: "Terran",
                activeCls:
                  "border-sky-400/70 bg-gradient-to-br from-sky-950/80 to-blue-950/60 text-sky-100 ring-1 ring-sky-400/40 shadow-lg shadow-sky-500/10",
                idleCls: "border-slate-800 bg-slate-950/60 text-sky-300/80 hover:border-sky-500/40",
                accent: "text-sky-300",
              },
              {
                key: "Zerg" as const,
                label: "Zerg",
                activeCls:
                  "border-purple-400/70 bg-gradient-to-br from-purple-950/80 to-fuchsia-950/60 text-purple-100 ring-1 ring-purple-400/40 shadow-lg shadow-purple-500/10",
                idleCls: "border-slate-800 bg-slate-950/60 text-purple-300/80 hover:border-purple-500/40",
                accent: "text-purple-300",
              },
              {
                key: "Protoss" as const,
                label: "Protoss",
                activeCls:
                  "border-amber-400/70 bg-gradient-to-br from-amber-950/80 to-yellow-950/50 text-amber-100 ring-1 ring-amber-400/40 shadow-lg shadow-amber-500/10",
                idleCls: "border-slate-800 bg-slate-950/60 text-amber-300/80 hover:border-amber-500/40",
                accent: "text-amber-300",
              },
            ] as const
          ).map((tab) => {
            const raceEntry =
              tab.key === "ALL"
                ? null
                : (stats?.profile.activeRaceRanks ?? []).find(
                    (r) => r.race.toLowerCase() === tab.key.toLowerCase(),
                  ) ?? null;
            const isActive = race === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setRace(tab.key)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
                  isActive ? tab.activeCls : tab.idleCls
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={tab.accent}>
                    <RaceTabIcon race={tab.key} />
                  </span>
                  <div>
                    <div className="text-xs font-extrabold">{tab.label}</div>
                    <div className="font-mono-tabular text-[10px] text-slate-400">
                      {tab.key === "ALL"
                        ? `${stats?.profile.region || "US"} · ${stats?.profile.availableRegions?.join("/") || "US"}`
                        : raceEntry?.league
                          ? `${raceEntry.league}${raceEntry.wins + raceEntry.losses > 0 ? ` (${raceEntry.wins}W-${raceEntry.losses}L)` : ""}`
                          : isVi
                            ? "Chưa có rank 1v1"
                            : "Unranked 1v1"}
                    </div>
                  </div>
                </div>
                {tab.key !== "ALL" && (
                  <span className={`font-mono-tabular text-xs font-black ${tab.accent}`}>
                    {raceEntry?.mmr ? `${raceEntry.mmr}` : "—"}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* A2 "Today's Grind" Session Recap */}
      {stats && (
        <section className="rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-950/35 via-[#111827] to-[#0b1220] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-extrabold tracking-wider text-emerald-200 uppercase">
              <Sparkles className="h-4 w-4 text-emerald-400" />
              {t("session.title")}
            </h2>
            {sessionRecap?.date && (
              <span className="font-mono-tabular text-[11px] text-slate-400">{sessionRecap.date}</span>
            )}
          </div>

          {sessionRecap && (sessionRecap.gamesPlayed ?? 0) > 0 ? (
            <>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
                <div className="rounded-xl border border-slate-800 bg-[#0b1220] px-3 py-2.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                    {t("common.games")}
                  </div>
                  <div className="font-mono-tabular mt-1 text-lg font-black text-white">
                    {t("session.gamesPlayed", { count: sessionRecap.gamesPlayed ?? 0 })}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0b1220] px-3 py-2.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                    W – L
                  </div>
                  <div className="font-mono-tabular mt-1 text-lg font-black text-white">
                    {t("session.winLoss", {
                      wins: sessionRecap.wins ?? 0,
                      losses: sessionRecap.losses ?? 0,
                    })}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0b1220] px-3 py-2.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                    {t("common.winrate")}
                  </div>
                  <div className="font-mono-tabular mt-1 text-lg font-black text-emerald-300">
                    {sessionRecap.winratePct ?? 0}%
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0b1220] px-3 py-2.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">MMR</div>
                  <div className="font-mono-tabular mt-1 text-lg font-black text-sky-300">
                    {sessionRecap.mmrDelta
                      ? `${sessionRecap.mmrDelta > 0 ? "+" : ""}${sessionRecap.mmrDelta}`
                      : sessionRecap.currentMmr ?? "—"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0b1220] px-3 py-2.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                    {t("common.peak")}
                  </div>
                  <div className="font-mono-tabular mt-1 text-lg font-black text-amber-300">
                    {sessionRecap.streak && sessionRecap.streak.count > 0
                      ? sessionRecap.streak.type === "W"
                        ? t("session.streakWin", { count: sessionRecap.streak.count })
                        : sessionRecap.streak.type === "L"
                          ? t("session.streakLoss", { count: sessionRecap.streak.count })
                          : "—"
                      : "—"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0b1220] px-3 py-2.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                    SQ / APM
                  </div>
                  <div className="font-mono-tabular mt-1 text-lg font-black text-purple-300">
                    {sessionRecap.avgSq ?? "—"} / {sessionRecap.avgApm ?? "—"}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
                {sessionRecap.bestMatchup && (
                  <span>
                    {t("session.bestMatchup", { matchup: sessionRecap.bestMatchup })}
                  </span>
                )}
                {(isVi ? sessionRecap.summaryVi : sessionRecap.summaryEn) && (
                  <span className="text-slate-400">
                    {isVi ? sessionRecap.summaryVi : sessionRecap.summaryEn}
                  </span>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs leading-relaxed text-slate-400">{t("session.empty")}</p>
          )}
        </section>
      )}

      {/* DEPLOY-6: Closed Beta Before → After shareable snapshot */}
      <BetaSnapshotCard race={race} refreshKey={stats?.updatedAt} />

      {/* Race-Specific Macro Focus Strip (Terran SCV/MULE, Zerg Drone/Overlord, Protoss Probe/Chrono) */}
      {race !== "ALL" && (stats?.kpis.raceSpecificMetrics?.length ?? 0) > 0 && (
        <section
          className={`rounded-2xl border p-5 ${
            race === "Terran"
              ? "border-sky-500/35 bg-gradient-to-r from-sky-950/35 via-[#111827] to-[#0c1322]"
              : race === "Zerg"
                ? "border-purple-500/35 bg-gradient-to-r from-purple-950/35 via-[#111827] to-[#0c1322]"
                : "border-amber-500/35 bg-gradient-to-r from-amber-950/35 via-[#111827] to-[#0c1322]"
          }`}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-extrabold tracking-wider text-white uppercase">
              {isVi
                ? `Chỉ số Macro Đặc thù — Chủng tộc ${race}`
                : `Race-Specific Macro Metrics — ${race}`}
            </span>
            <span className="font-mono-tabular text-[11px] text-slate-400">
              {t("profile.serverLabel", { region: stats?.profile.region || "US" })}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {(stats?.kpis.raceSpecificMetrics ?? []).map((metric) => (
              <div
                key={metric.key}
                className="rounded-xl border border-slate-800/90 bg-[#0b1220] px-4 py-3"
              >
                <div className="text-[11px] font-semibold text-slate-400">
                  {isVi ? metric.labelVi : metric.labelEn}
                </div>
                <div className="font-mono-tabular mt-1 text-xl font-black text-white">
                  {metric.value}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  {isVi ? metric.hintVi : metric.hintEn}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4 Real-time Performance KPI Cards */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Winrate & Recent Form */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
          <div className="flex items-center justify-between text-xs font-bold tracking-wider text-slate-400 uppercase">
            <span>{isVi ? "Phong độ & Tỷ lệ thắng" : "Winrate & Streak"}</span>
            {stats && stats.kpis.streak.count > 0 && (
              <span
                className={`font-mono-tabular rounded px-2 py-0.5 text-xs font-black ${
                  stats.kpis.streak.type === "W"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-rose-500/20 text-rose-300"
                }`}
              >
                {stats.kpis.streak.type}
                {stats.kpis.streak.count}
              </span>
            )}
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono-tabular text-3xl font-black text-white">
              {stats ? `${stats.kpis.winratePct}%` : "—"}
            </span>
            <span className="font-mono-tabular text-xs text-slate-400">
              {stats ? `${stats.kpis.wins}W – ${stats.kpis.losses}L (${stats.kpis.totalMatches} ${isVi ? "trận" : "games"})` : ""}
            </span>
          </div>
          <div className="mt-3 flex items-center gap-1.5">
            {(stats?.kpis.recentForm ?? []).slice(0, 10).map((r, i) => (
              <span
                key={i}
                title={r === "W" ? "Win" : r === "L" ? "Loss" : "Tie"}
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-black ${
                  r === "W"
                    ? "bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-500/40"
                    : r === "L"
                      ? "bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/40"
                      : "bg-slate-700 text-slate-300"
                }`}
              >
                {r}
              </span>
            ))}
            {(stats?.kpis.recentForm.length ?? 0) === 0 && (
              <span className="text-xs text-slate-500">
                {isVi ? "Chưa có lịch sử trận" : "No games yet"}
              </span>
            )}
          </div>
        </div>

        {/* KPI 2: Avg Overall / Macro / Micro Rank Badges (with exact XX/100 score!) */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
          <div className="mb-2 text-xs font-bold tracking-wider text-slate-400 uppercase">
            {isVi ? "Rank Hiệu suất Trung bình" : "Avg Performance Ranks"}
          </div>
          {stats && stats.kpis.totalMatches > 0 ? (
            <div className="grid grid-cols-3 gap-1.5 pt-1 text-center">
              <Sc2RankBadge
                league={stats.kpis.avgRanks.overall.displayLabel}
                label={isVi ? "Tổng thể" : "Overall"}
                score={stats.kpis.avgRanks.overall.score}
                size="sm"
              />
              <Sc2RankBadge
                league={stats.kpis.avgRanks.macro.displayLabel}
                label="Macro"
                score={stats.kpis.avgRanks.macro.score}
                size="sm"
              />
              <Sc2RankBadge
                league={stats.kpis.avgRanks.micro.displayLabel}
                label="Micro"
                score={stats.kpis.avgRanks.micro.score}
                size="sm"
              />
            </div>
          ) : (
            <div className="mt-6 text-center text-xs text-slate-500">
              {isVi ? "Cần ít nhất 1 trận đã mổ băng" : "Analyze at least 1 match"}
            </div>
          )}
        </div>

        {/* KPI 3: Core Metrics with Delta vs Prior 5 Games */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
          <div className="mb-3 flex items-center justify-between gap-2 text-xs font-bold tracking-wider text-slate-400 uppercase">
            <span className="truncate">{isVi ? "Chỉ số lõi trung bình" : "Core Metrics Avg"}</span>
            <span className="shrink-0 whitespace-nowrap rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-medium normal-case text-slate-400">
              vs 5 {isVi ? "trận trước" : "prev"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-[#0c1322] p-2.5">
              <div className="text-[10px] text-slate-400">{t("profile.avgSq")}</div>
              <div className="mt-0.5 flex items-baseline justify-between">
                <span className="font-mono-tabular text-base font-black text-amber-300">
                  {stats?.kpis.coreMetrics.avgSq ?? "—"}
                </span>
                {stats && <DeltaPill delta={stats.kpis.coreMetrics.deltaSq} />}
              </div>
            </div>
            <div className="rounded-xl bg-[#0c1322] p-2.5">
              <div className="text-[10px] text-slate-400">{t("profile.avgApm")}</div>
              <div className="mt-0.5 flex items-baseline justify-between">
                <span className="font-mono-tabular text-base font-black text-purple-300">
                  {stats ? Math.round(stats.kpis.coreMetrics.avgApm) : "—"}
                </span>
                {stats && <DeltaPill delta={Math.round(stats.kpis.coreMetrics.deltaApm)} />}
              </div>
            </div>
            <div className="rounded-xl bg-[#0c1322] p-2.5">
              <div className="text-[10px] text-slate-400">{t("profile.supplyBlock")}</div>
              <div className="mt-0.5 flex items-baseline justify-between">
                <span className="font-mono-tabular text-base font-black text-rose-300">
                  {stats ? `${stats.kpis.coreMetrics.avgSupplyBlockPct}%` : "—"}
                </span>
                {stats && (
                  <DeltaPill delta={stats.kpis.coreMetrics.deltaSupplyBlockPct} lowerIsBetter unit="%" />
                )}
              </div>
            </div>
            <div className="rounded-xl bg-[#0c1322] p-2.5">
              <div className="text-[10px] text-slate-400">{t("profile.workersAt5m")}</div>
              <div className="mt-0.5 flex items-baseline justify-between">
                <span className="font-mono-tabular text-base font-black text-sky-300">
                  {stats?.kpis.coreMetrics.avgWorkersAt5m || "—"}
                </span>
                {stats && <DeltaPill delta={stats.kpis.coreMetrics.deltaWorkersAt5m} />}
              </div>
            </div>
          </div>
        </div>

        {/* KPI 4: Active Drill Tracker */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
          <div className="mb-2 flex items-center justify-between text-xs font-bold tracking-wider text-slate-400 uppercase">
            <span className="inline-flex items-center gap-1.5 text-emerald-300">
              <Target className="h-4 w-4" />
              {t("profile.activeDrillBadge")}
            </span>
            {stats?.kpis.activeDrill && (
              <span className="font-mono-tabular rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                {3 - stats.kpis.activeDrill.remainingGames}/3
              </span>
            )}
          </div>
          {stats?.kpis.activeDrill ? (
            <div className="space-y-2.5">
              <div className="line-clamp-1 text-sm font-bold text-white">
                {stats.kpis.activeDrill.title}
              </div>
              <div className="font-mono-tabular text-[11px] font-semibold text-sky-300">
                {formatDrillMetricTarget(
                  stats.kpis.activeDrill.metricKey,
                  stats.kpis.activeDrill.targetValue,
                  locale,
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[0, 1, 2].map((idx) => {
                  const item = stats.kpis.activeDrill?.history[idx];
                  return (
                    <div
                      key={idx}
                      className={`rounded-lg border p-2 text-center ${
                        item
                          ? item.passed
                            ? "border-emerald-500/40 bg-emerald-500/10"
                            : "border-amber-500/40 bg-amber-500/10"
                          : "border-slate-800 bg-slate-900/60"
                      }`}
                    >
                      <div className="text-[9px] font-bold text-slate-400">{t("common.gamesShort")}{idx + 1}</div>
                      {item ? (
                        <div className="mt-1 flex items-center justify-center gap-1">
                          {item.passed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-amber-400" />
                          )}
                          <span className="font-mono-tabular text-[11px] font-bold text-white">
                            {item.actualValue}
                          </span>
                        </div>
                      ) : (
                        <div className="mt-1 text-[11px] text-slate-500">—</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs leading-relaxed text-slate-400">
              {isVi
                ? "Upload hoặc đánh 1 trận với Local Agent để AI Coach giao bài tập trọng tâm 3 trận."
                : "Upload a replay or play with Local Agent to receive a tracked 3-game drill."}
            </p>
          )}
        </div>
      </section>

      {/* Real-time Progression Trend ECharts */}
      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <TrendingUp className="h-5 w-5 text-sky-400" />
              {isVi
                ? "Biểu đồ Xu hướng Tiến bộ Thời gian Thực (Overall / Macro / Micro / SQ)"
                : "Real-time Progression Trend (Overall / Macro / Micro / SQ)"}
            </h2>
            <p className="text-xs text-slate-400">
              {isVi
                ? "Tự động nối thêm điểm mới ngay khi trận vừa đánh xong — bấm vào bất kỳ điểm nào để mở báo cáo trận đó."
                : "Automatically appends new points after every analyzed match — click any point to open its report."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Range Filter */}
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs font-bold">
              {([10, 20, 50] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    range === r ? "bg-sky-500 text-slate-950" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {r} {isVi ? "trận" : "G"}
                </button>
              ))}
            </div>

            {/* Race Filter */}
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs font-bold">
              {(["ALL", "Terran", "Zerg", "Protoss"] as const).map((rc) => (
                <button
                  key={rc}
                  type="button"
                  onClick={() => setRace(rc)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    race === rc ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {rc === "ALL" ? t("common.all") : rc}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading && !stats ? (
          <div className="flex h-64 items-center justify-center text-sm text-slate-400">
            {isVi ? "Đang tải thống kê..." : "Loading statistics..."}
          </div>
        ) : (
          <ProfileTrendChart
            series={stats?.trendSeries ?? []}
            locale={locale}
            onSelectMatch={(id) => navigate(`/matches/${id}`)}
          />
        )}
      </section>

      {/* Matchup Matrix, Map Winrates & Archetype Breakdown */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Matchup Matrix */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-4">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold tracking-wider text-slate-200 uppercase">
            <Swords className="h-4 w-4 text-sky-400" />
            {isVi ? "Tỷ lệ thắng theo Kèo đấu" : "Matchup Winrates"}
          </h3>
          <div className="space-y-3">
            {(stats?.matchupMatrix ?? []).map((row) => (
              <div key={row.matchup}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-mono-tabular font-bold text-white">{row.matchup}</span>
                  <span className="font-mono-tabular text-slate-300">
                    <strong className={row.winratePct >= 50 ? "text-emerald-300" : "text-rose-300"}>
                      {row.winratePct}%
                    </strong>{" "}
                    ({row.wins}W-{row.losses}L)
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      row.winratePct >= 50 ? "bg-emerald-400" : "bg-rose-400"
                    }`}
                    style={{ width: `${Math.min(100, row.winratePct)}%` }}
                  />
                </div>
              </div>
            ))}
            {(stats?.matchupMatrix.length ?? 0) === 0 && (
              <p className="text-xs text-slate-500">
                {isVi ? "Chưa có dữ liệu kèo đấu." : "No matchup data yet."}
              </p>
            )}
          </div>
        </div>

        {/* Map Winrate Table */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-4">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold tracking-wider text-slate-200 uppercase">
            <Activity className="h-4 w-4 text-emerald-400" />
            {isVi ? "Tỷ lệ thắng theo Bản đồ" : "Map Winrates"}
          </h3>
          <div className="space-y-2.5">
            {(stats?.mapMatrix ?? []).slice(0, 8).map((row) => (
              <div
                key={row.mapName}
                className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-[#0c1322] px-3 py-2 text-xs"
              >
                <span className="truncate pr-2 font-semibold text-slate-100">{row.mapName}</span>
                <span className="font-mono-tabular shrink-0 text-slate-300">
                  <strong className={row.winratePct >= 50 ? "text-emerald-300" : "text-rose-300"}>
                    {row.winratePct}%
                  </strong>{" "}
                  <span className="text-slate-500">
                    ({row.wins}-{row.losses})
                  </span>
                </span>
              </div>
            ))}
            {(stats?.mapMatrix.length ?? 0) === 0 && (
              <p className="text-xs text-slate-500">
                {isVi ? "Chưa có dữ liệu bản đồ." : "No map data yet."}
              </p>
            )}
          </div>
        </div>

        {/* Archetype Breakdown */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-4">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold tracking-wider text-slate-200 uppercase">
            <ShieldCheck className="h-4 w-4 text-purple-400" />
            {isVi ? "Phân bổ Lối đánh (Archetype)" : "Archetype Breakdown"}
          </h3>
          <div className="space-y-2.5">
            {(stats?.archetypeBreakdown ?? []).slice(0, 6).map((row) => (
              <div
                key={row.archetype}
                className="rounded-xl border border-slate-800/80 bg-[#0c1322] px-3 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-bold text-white">{row.archetype}</span>
                  <span className="font-mono-tabular shrink-0 text-sky-300">{row.usagePct}%</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="uppercase">{localizeArchetype(row.category, locale)}</span>
                  <span className="font-mono-tabular">
                    {t("common.wrShort")}{" "}
                    <strong className={row.winratePct >= 50 ? "text-emerald-300" : "text-amber-300"}>
                      {row.winratePct}%
                    </strong>{" "}
                    ({row.games} {isVi ? "trận" : "G"})
                  </span>
                </div>
              </div>
            ))}
            {(stats?.archetypeBreakdown.length ?? 0) === 0 && (
              <p className="text-xs text-slate-500">
                {isVi ? "Chưa có dữ liệu lối đánh." : "No archetype data yet."}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Recent Ladder Match History (Merged Replays + Blizzard/SC2 Pulse Metadata) */}
      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-white">
              <History className="h-5 w-5 text-sky-400" />
              {isVi ? "Lịch sử trận Ladder gần đây" : "Recent Ladder Match History"}
            </h2>
            <p className="text-xs text-slate-400">
              {isVi
                ? "Kết hợp tự động giữa trận đã mổ băng (.SC2Replay) và lịch sử gần nhất từ Battle.net / SC2 Pulse."
                : "Automatically merges analyzed .SC2Replay matches with recent Battle.net / SC2 Pulse ladder history."}
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-slate-400">
            {stats?.recentMatches.length ?? 0} {isVi ? "trận" : "matches"}
          </span>
        </div>

        {(stats?.recentMatches.length ?? 0) === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-8 text-center text-sm text-slate-400">
            {isVi
              ? "Chưa có trận nào — bấm \"Đồng bộ SC2 Pulse\" ở trên để tự nhận các trận đã upload và kéo lịch sử Ladder gần đây."
              : "No matches yet — click \"Sync SC2 Pulse\" above to auto-claim existing replays and fetch recent ladder history."}
          </div>
        ) : (
          <div className="space-y-2.5">
            {(stats?.recentMatches ?? []).map((item) => {
              const macroTheme = item.macroRank ? getRankTheme(item.macroRank.displayLabel) : null;
              const microTheme = item.microRank ? getRankTheme(item.microRank.displayLabel) : null;
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800/90 bg-[#0c1322] px-4 py-3 transition hover:border-slate-700"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`w-14 shrink-0 rounded-md py-1 text-center text-xs font-black uppercase ${
                        item.result === "Win"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : item.result === "Loss"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {localizeResult(item.result, locale)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-bold text-white">{item.mapName}</span>
                        <span className="font-mono-tabular rounded bg-slate-800 px-1.5 py-0.5 text-[11px] font-bold text-sky-300">
                          {item.matchup}
                        </span>
                        {item.durationSec ? (
                          <span className="font-mono-tabular text-[11px] text-slate-400">
                            {formatMmSs(item.durationSec)}
                          </span>
                        ) : (
                          <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 uppercase">
                            {item.source === "blizzard" ? "Battle.net" : "SC2 Pulse"}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {new Date(item.playedAt).toLocaleString(locale === "vi" ? "vi-VN" : "en-US")}
                        {item.sq !== null && item.sq !== undefined && item.apm !== null && item.apm !== undefined && (
                          <span className="font-mono-tabular ml-2 text-slate-300">
                            · SQ {item.sq} · {Math.round(item.apm)} APM
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {item.hasReplay && item.userMatchId ? (
                      <>
                        {item.macroRank && macroTheme && (
                          <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1">
                            <Sc2RankBadge league={item.macroRank.displayLabel} size="sm" className="scale-75 -my-2 -mx-1" />
                            <div className="leading-tight">
                              <div className="text-[9px] font-bold text-slate-400 uppercase">Macro</div>
                              <div className={`font-mono-tabular text-[11px] font-extrabold ${macroTheme.textColor}`}>
                                {item.macroRank.displayLabel}
                              </div>
                            </div>
                          </div>
                        )}
                        {item.microRank && microTheme && (
                          <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1">
                            <Sc2RankBadge league={item.microRank.displayLabel} size="sm" className="scale-75 -my-2 -mx-1" />
                            <div className="leading-tight">
                              <div className="text-[9px] font-bold text-slate-400 uppercase">Micro</div>
                              <div className={`font-mono-tabular text-[11px] font-extrabold ${microTheme.textColor}`}>
                                {item.microRank.displayLabel}
                              </div>
                            </div>
                          </div>
                        )}
                        {desktopBridge && (
                          <button
                            type="button"
                            onClick={() => void handleOpenRecentInSc2(item)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500/20 px-3 py-2 text-xs font-bold text-indigo-200 ring-1 ring-indigo-500/40 transition hover:bg-indigo-500/30"
                          >
                            <Play className="h-3.5 w-3.5" />
                            {isVi ? "Mở trong SC2" : "Open in SC2"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => navigate(`/matches/${item.userMatchId}`)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/20 px-3.5 py-2 text-xs font-bold text-sky-300 ring-1 ring-sky-500/40 transition hover:bg-sky-500/30"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          {isVi ? "Xem mổ băng" : "View Report"}
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="rounded-md border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-400">
                          {isVi ? "Chưa có file Replay" : "No Replay File"}
                        </span>
                        <Link
                          to="/upload"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/25"
                        >
                          <UploadCloud className="h-3.5 w-3.5" />
                          {t("profile.uploadReplay")}
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
