import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Laptop,
  Loader2,
  Play,
  Radar,
  Radio,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  AgentConnectionPayload,
  AgentDeviceState,
  AnalysisCompletedPayload,
  AnalysisProgressPayload,
  LiveScoutingPayload,
} from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import { api } from "../lib/api";
import { raceBadgeClass } from "../lib/format";
import { getSocket } from "../lib/socket";

export function LiveHubPage() {
  const { user, locale } = useAuth();
  const navigate = useNavigate();
  const isVi = locale === "vi";

  const [agentState, setAgentState] = useState<AgentDeviceState>("OFFLINE");
  const [deviceName, setDeviceName] = useState<string>("");
  const [scouting, setScouting] = useState<LiveScoutingPayload | null>(null);
  const [progress, setProgress] = useState<AnalysisProgressPayload | null>(null);
  const [completed, setCompleted] = useState<AnalysisCompletedPayload | null>(null);
  const [autoOpen, setAutoOpen] = useState<boolean>(true);
  const [simBusy, setSimBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    api
      .listAgentDevices()
      .then((res) => {
        const online = res.devices.find((d) => d.status !== "OFFLINE") ?? res.devices[0];
        if (online) {
          setAgentState(online.status);
          setDeviceName(online.deviceName);
        }
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const socket = getSocket();

    const onConn = (payload: AgentConnectionPayload) => {
      setAgentState(payload.state);
      setDeviceName(payload.deviceName);
      if (payload.state === "IDLE") {
        setScouting(null);
      }
    };

    const onScout = (payload: LiveScoutingPayload) => {
      setAgentState("LOADING");
      setScouting(payload);
      setCompleted(null);
    };

    const onMatchStarted = () => {
      setAgentState("IN_GAME");
      setScouting(null);
    };

    const onProgress = (payload: AnalysisProgressPayload) => {
      setProgress(payload);
      setCompleted(null);
    };

    const onCompleted = (payload: AnalysisCompletedPayload) => {
      setProgress(null);
      setCompleted(payload);
      if (autoOpen && payload.autoOpen) {
        navigate(`/matches/${payload.userMatchId}`);
      }
    };

    socket.on("agent:connection_changed", onConn);
    socket.on("live:scouting", onScout);
    socket.on("live:match_started", onMatchStarted);
    socket.on("analysis:progress", onProgress);
    socket.on("analysis:completed", onCompleted);

    return () => {
      socket.off("agent:connection_changed", onConn);
      socket.off("live:scouting", onScout);
      socket.off("live:match_started", onMatchStarted);
      socket.off("analysis:progress", onProgress);
      socket.off("analysis:completed", onCompleted);
    };
  }, [user, autoOpen, navigate]);

  const runSim = async (state: "LOADING" | "IN_GAME_PASSIVE" | "IDLE") => {
    setSimBusy(true);
    try {
      await api.simulateLiveEvent({
        state,
        opponentName: "Serral",
        opponentRace: "Zerg",
        region: "EU",
        mapName: "Alcyone LE",
      });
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
            ? "Đăng nhập ở góc trên phải để bật chế độ Live Hub cho màn hình phụ."
            : "Sign in at the top right to activate the Second-Monitor Live Hub."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Live Hub Header */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#121c33] via-[#0e1526] to-[#0a0f1c] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-sky-400 uppercase">
              <Radio className="h-4 w-4" />
              TZP.GG Second-Monitor Live Hub · Warden-Safe 100%
            </div>
            <h1 className="text-2xl font-black text-white">
              {isVi ? "Trung tâm Đồng bộ Thời gian Thực" : "Real-time Match Sync Hub"}
            </h1>
            <p className="text-xs text-slate-400">
              {deviceName
                ? `${isVi ? "Thiết bị:" : "Device:"} ${deviceName} · ${agentState}`
                : isVi
                  ? "Chưa phát hiện Local Agent đang chạy — hãy ghép nối ở trang Thiết bị hoặc bấm mô phỏng bên dưới."
                  : "No active Local Agent detected — pair your PC in Devices or use the local simulator below."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200">
              <input
                type="checkbox"
                checked={autoOpen}
                onChange={(e) => setAutoOpen(e.target.checked)}
                className="accent-emerald-400"
              />
              {isVi ? "Tự mở Mổ băng khi xong trận" : "Auto-open report post-game"}
            </label>
            <Link
              to="/devices"
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-300 ring-1 ring-sky-500/40 hover:bg-sky-500/25"
            >
              <Laptop className="h-3.5 w-3.5" />
              {isVi ? "Cài đặt Thiết bị" : "Device Settings"}
            </Link>
          </div>
        </div>
      </section>

      {/* Main Live State Panel */}
      {agentState === "LOADING" && scouting && (
        <section className="rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-950/30 via-[#111827] to-[#0b1220] p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-black tracking-wider text-amber-300 uppercase">
              <Radar className="h-4 w-4 animate-pulse" />
              {isVi ? "MÀN HÌNH LOADING — LIVE PRE-GAME SCOUTING" : "LOADING SCREEN — LIVE PRE-GAME SCOUTING"}
            </span>
            {scouting.mapName && (
              <span className="rounded-md bg-slate-800 px-2.5 py-0.5 text-xs font-bold text-slate-200">
                {scouting.mapName}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-7">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-3xl font-black text-white">{scouting.opponentName}</h2>
                <span className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${raceBadgeClass(scouting.opponentRace)}`}>
                  {scouting.opponentRace}
                </span>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono-tabular text-xs font-bold text-sky-300">
                  {scouting.region}
                </span>
              </div>

              {scouting.scoutingReport ? (
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                    <div className="text-[10px] font-bold text-slate-400 uppercase">Current MMR</div>
                    <div className="font-mono-tabular mt-1 text-2xl font-black text-sky-300">
                      {scouting.scoutingReport.currentMmr ?? "—"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                    <div className="text-[10px] font-bold text-slate-400 uppercase">Peak MMR</div>
                    <div className="font-mono-tabular mt-1 text-2xl font-black text-amber-300">
                      {scouting.scoutingReport.peakMmr ?? "—"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                    <div className="text-[10px] font-bold text-slate-400 uppercase">Winrate</div>
                    <div className="font-mono-tabular mt-1 text-2xl font-black text-emerald-300">
                      {scouting.scoutingReport.winratePct}%
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-400">{scouting.note}</p>
              )}
            </div>

            {scouting.scoutingReport && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 lg:col-span-5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-200 uppercase">
                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                    Smurf Heuristic
                  </span>
                  <span
                    className={`font-mono-tabular rounded px-2 py-0.5 text-xs font-black ${
                      scouting.scoutingReport.smurfAssessment.level === "HIGH"
                        ? "bg-rose-500/20 text-rose-300"
                        : scouting.scoutingReport.smurfAssessment.level === "MEDIUM"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {scouting.scoutingReport.smurfAssessment.level} ({scouting.scoutingReport.smurfAssessment.score}/100)
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">
                  {scouting.scoutingReport.smurfAssessment.summary}
                </p>
                {scouting.scoutingReport.smurfAssessment.signals.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {scouting.scoutingReport.smurfAssessment.signals.map((sig) => (
                      <span
                        key={sig.code}
                        className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200"
                      >
                        {sig.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {agentState === "IN_GAME" && (
        <section className="rounded-2xl border border-emerald-500/35 bg-gradient-to-b from-emerald-950/30 to-[#111827] p-10 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300">
            <ShieldCheck className="h-8 w-8" />
          </div>
          <h2 className="mt-4 text-xl font-black text-white">
            {isVi ? "Đang trong trận đấu — Chế độ Yên Lặng (Warden-Safe 100%)" : "Match In Progress — Silent Warden-Safe Standby"}
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-300">
            {isVi
              ? "TZP.GG tuyệt đối không đọc bộ nhớ game và không hiển thị bất kỳ cảnh báo nhắc macro/supply nào trong khi thi đấu. Ngay khi trận kết thúc, Local Agent sẽ tự động tải file .SC2Replay lên và mổ băng cho bạn."
              : "TZP.GG never reads game memory and never displays in-game macro/supply alerts. As soon as the game ends, your Local Agent will automatically upload the replay and analyze it."}
          </p>
        </section>
      )}

      {/* Post-Game Auto-Upload & Analysis Progress */}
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
                {isVi ? "HOÀN TẤT MỔ BĂNG TỰ ĐỘNG" : "AUTO POST-GAME ANALYSIS COMPLETE"}
              </div>
              <p className="mt-1 text-base font-bold text-white">
                Grade {completed.overallGrade} ({completed.overallScore}/100) — {completed.headlineVerdict}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/matches/${completed.userMatchId}`)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-300"
          >
            <Sparkles className="h-4 w-4" />
            {isVi ? "Mở Báo cáo Mổ băng" : "Open Replay Report"}
          </button>
        </section>
      )}

      {agentState !== "LOADING" && agentState !== "IN_GAME" && !progress && !completed && (
        <section className="rounded-2xl border border-slate-800 bg-[#111827] p-8 text-center">
          <p className="text-base font-bold text-white">
            {isVi
              ? "Đang chờ tín hiệu từ StarCraft II (http://localhost:6119)..."
              : "Waiting for StarCraft II Client API signals (http://localhost:6119)..."}
          </p>
          <p className="mt-1.5 text-xs text-slate-400">
            {isVi
              ? "Mở trang này trên màn hình phụ khi đánh Ladder/Custom cùng TZP Local Agent."
              : "Keep this page open on a second monitor while playing Ladder/Custom with TZP Local Agent."}
          </p>
        </section>
      )}

      {/* Local Dev Simulator Controls */}
      <section className="rounded-2xl border border-slate-800 bg-[#0d1424] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-bold tracking-wider text-slate-300 uppercase">
              {isVi ? "Mô phỏng nhanh luồng Live Hub (Test không cần mở SC2)" : "Quick Live Hub Simulator (No SC2 required)"}
            </h3>
            <p className="text-[11px] text-slate-400">
              {isVi
                ? "Bấm thử từng giai đoạn để kiểm chứng Socket.io Pre-Game Scouting và chế độ Yên lặng trong trận."
                : "Simulate each state transition over Socket.io to verify Pre-Game Scouting and Silent In-Game mode."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={simBusy}
              onClick={() => void runSim("LOADING")}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-bold text-amber-200 ring-1 ring-amber-500/40 hover:bg-amber-500/30 disabled:opacity-50"
            >
              <Play className="h-3 w-3" />
              1. Loading Scout
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => void runSim("IN_GAME_PASSIVE")}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30 disabled:opacity-50"
            >
              <ShieldCheck className="h-3 w-3" />
              2. In-Game Silent
            </button>
            <button
              type="button"
              disabled={simBusy}
              onClick={() => void runSim("IDLE")}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white disabled:opacity-50"
            >
              3. Back to Idle
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
