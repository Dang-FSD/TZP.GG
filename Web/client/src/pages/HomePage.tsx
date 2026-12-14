import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  FileUp,
  History,
  Loader2,
  MonitorDown,
  Sparkles,
  Target,
  XCircle,
  Zap,
} from "lucide-react";
import type {
  AnalysisProgressPayload,
  AnalysisTelemetryReadyPayload,
  DrillTrackerDTO,
  MatchListItemDTO,
} from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import { localizeMatchStatus, localizeResult, useI18n } from "../i18n";
import { api } from "../lib/api";
import {
  formatDrillMetricTarget,
  formatMmSs,
  gradeColorClass,
  raceBadgeClass,
  sha256File,
} from "../lib/format";
import { getSocket, onSocketConnect } from "../lib/socket";
import { getSwrCache, setSwrCache } from "../lib/swrCache";

export function HomePage() {
  const { user, locale, loginAsGuest, dbConnected, storageMode } = useAuth();
  const { isVi, t } = useI18n();
  const navigate = useNavigate();

  const [dragActive, setDragActive] = useState(false);
  const [guestPromptName, setGuestPromptName] = useState("");
  const [uploadState, setUploadState] = useState<{
    busy: boolean;
    step: string;
    progressPct: number;
    message: string;
    error: string | null;
  }>({
    busy: false,
    step: "",
    progressPct: 0,
    message: "",
    error: null,
  });

  const listCacheKey = user ? `upload_list:${user.userId}:${locale}` : null;
  const drillCacheKey = user ? `active_drill:${user.userId}:${locale}` : null;

  // Only the match started from THIS page may auto-navigate. Background jobs
  // (Desktop watcher / agent batch scan) finish with a toast instead.
  const trackedMatchIdRef = useRef<string | null>(null);
  const [backgroundToast, setBackgroundToast] = useState<string | null>(null);
  const backgroundToastTimerRef = useRef<number | null>(null);

  const [matches, setMatches] = useState<MatchListItemDTO[]>(
    () => (listCacheKey ? getSwrCache<MatchListItemDTO[]>(listCacheKey) : null) ?? [],
  );
  const [drill, setDrill] = useState<DrillTrackerDTO | null>(
    () => (drillCacheKey ? getSwrCache<DrillTrackerDTO | null>(drillCacheKey) : null),
  );

  const loadDashboard = useCallback(async () => {
    if (!user || !listCacheKey || !drillCacheKey) {
      setMatches([]);
      setDrill(null);
      return;
    }
    // Instant SWR hydration on tab switch
    const cachedMatches = getSwrCache<MatchListItemDTO[]>(listCacheKey);
    if (cachedMatches) setMatches(cachedMatches);
    const cachedDrill = getSwrCache<DrillTrackerDTO | null>(drillCacheKey);
    if (cachedDrill !== null) setDrill(cachedDrill);

    try {
      const [listRes, drillRes] = await Promise.all([api.listReplays(), api.getActiveDrill()]);
      setMatches(listRes.items);
      setDrill(drillRes.drill);
      setSwrCache(listCacheKey, listRes.items);
      setSwrCache(drillCacheKey, drillRes.drill);
    } catch {
      // Ignore if DB unavailable in demo-only mode
    }
  }, [user, listCacheKey, drillCacheKey]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    return () => {
      if (backgroundToastTimerRef.current !== null) {
        window.clearTimeout(backgroundToastTimerRef.current);
        backgroundToastTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const socket = getSocket();
    const unsubscribeConnect = onSocketConnect(() => {
      if (trackedMatchIdRef.current) {
        socket.emit("room:join_match", trackedMatchIdRef.current);
      }
    });

    const isTracked = (userMatchId: string) => trackedMatchIdRef.current === userMatchId;

    const showBackgroundToast = (message: string) => {
      setBackgroundToast(message);
      if (backgroundToastTimerRef.current !== null) {
        window.clearTimeout(backgroundToastTimerRef.current);
      }
      backgroundToastTimerRef.current = window.setTimeout(() => {
        setBackgroundToast(null);
        backgroundToastTimerRef.current = null;
      }, 6000);
    };

    const onProgress = (payload: AnalysisProgressPayload) => {
      if (!isTracked(payload.userMatchId)) return;
      setUploadState((prev) => ({
        ...prev,
        busy: true,
        step: payload.step,
        progressPct: payload.progressPct,
        message: payload.message,
        error: null,
      }));
    };

    const onTelemetryReady = (payload: AnalysisTelemetryReadyPayload) => {
      loadDashboard();
      if (!isTracked(payload.userMatchId)) return;
      trackedMatchIdRef.current = null;
      setUploadState({
        busy: false,
        step: "PARSED_READY",
        progressPct: 75,
        message: isVi
          ? "Đã có chỉ số & 3 Huy hiệu Rank! Đang mở ngay..."
          : "Ranks & charts ready! Opening report now...",
        error: null,
      });
      navigate(`/matches/${payload.userMatchId}`);
    };

    const onCompleted = (payload: { userMatchId: string }) => {
      loadDashboard();
      if (!isTracked(payload.userMatchId)) {
        showBackgroundToast(
          isVi
            ? "Đã phân tích xong 1 trận nền — xem trong lịch sử bên dưới."
            : "A background replay finished — find it in your history below.",
        );
        return;
      }
      trackedMatchIdRef.current = null;
      setUploadState({
        busy: false,
        step: "COMPLETED",
        progressPct: 100,
        message: isVi ? "Hoàn tất mổ băng! Đang mở báo cáo..." : "Analysis complete! Opening report...",
        error: null,
      });
      navigate(`/matches/${payload.userMatchId}`);
    };

    const onFailed = (payload: { userMatchId?: string; userMessage: string }) => {
      if (payload.userMatchId && !isTracked(payload.userMatchId)) return;
      trackedMatchIdRef.current = null;
      setUploadState({
        busy: false,
        step: "FAILED",
        progressPct: 0,
        message: "",
        error: payload.userMessage,
      });
    };

    socket.on("analysis:progress", onProgress);
    socket.on("analysis:telemetry_ready", onTelemetryReady);
    socket.on("analysis:completed", onCompleted);
    socket.on("analysis:failed", onFailed);

    return () => {
      unsubscribeConnect();
      socket.off("analysis:progress", onProgress);
      socket.off("analysis:telemetry_ready", onTelemetryReady);
      socket.off("analysis:completed", onCompleted);
      socket.off("analysis:failed", onFailed);
    };
  }, [isVi, loadDashboard, navigate]);

  // Fallback poll while waiting for a freshly uploaded replay on `/upload` so a
  // missed Socket.io event (e.g. Render cold-start reconnect) never stalls at 30%.
  useEffect(() => {
    if (!uploadState.busy || !trackedMatchIdRef.current) return;
    if (uploadState.step !== "QUEUED" && uploadState.step !== "PARSING" && uploadState.step !== "AI_COACHING") {
      return;
    }
    const targetId = trackedMatchIdRef.current;
    const pollStartedAt = Date.now();
    const timer = window.setInterval(async () => {
      if (trackedMatchIdRef.current !== targetId) {
        window.clearInterval(timer);
        return;
      }
      if (Date.now() - pollStartedAt > 180_000) {
        window.clearInterval(timer);
        trackedMatchIdRef.current = null;
        setUploadState({
          busy: false,
          step: "FAILED",
          progressPct: 0,
          message: "",
          error: isVi
            ? "Xử lý quá 3 phút — vui lòng tải lại trang hoặc kiểm tra lịch sử trận bên dưới."
            : "Processing exceeded 3 minutes — please reload or check your match history below.",
        });
        return;
      }
      try {
        const fresh = await api.getMatchDetail(targetId, locale);
        if (fresh.match.parseStatus === "FAILED" || fresh.analysis?.status === "FAILED") {
          window.clearInterval(timer);
          trackedMatchIdRef.current = null;
          setUploadState({
            busy: false,
            step: "FAILED",
            progressPct: 0,
            message: "",
            error: fresh.analysis?.errorMessage || fresh.match.parseError || "Processing failed",
          });
          return;
        }
        if (fresh.match.players.length > 0 || fresh.analysis?.status === "COMPLETED") {
          window.clearInterval(timer);
          trackedMatchIdRef.current = null;
          loadDashboard();
          setUploadState({
            busy: false,
            step: fresh.analysis?.status === "COMPLETED" ? "COMPLETED" : "PARSED_READY",
            progressPct: fresh.analysis?.status === "COMPLETED" ? 100 : 75,
            message: isVi
              ? "Đã có chỉ số & 3 Huy hiệu Rank! Đang mở ngay..."
              : "Ranks & charts ready! Opening report now...",
            error: null,
          });
          navigate(`/matches/${targetId}`);
        }
      } catch {
        // Ignore transient poll errors while server is warming up
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [uploadState.busy, uploadState.step, isVi, locale, loadDashboard, navigate]);

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".sc2replay")) {
      setUploadState({
        busy: false,
        step: "",
        progressPct: 0,
        message: "",
        error: isVi
          ? "Vui lòng chọn đúng file có đuôi .SC2Replay."
          : "Please select a valid .SC2Replay file.",
      });
      return;
    }

    if (!user) {
      setUploadState({
        busy: false,
        step: "",
        progressPct: 0,
        message: "",
        error: isVi
          ? "Hãy nhập tên nhân vật SC2 ở khung đăng nhập nhanh bên dưới trước khi upload nhé!"
          : "Enter your SC2 character name below before uploading a replay.",
      });
      return;
    }

    try {
      setUploadState({
        busy: true,
        step: "UPLOADING",
        progressPct: 10,
        message: isVi ? "Đang tính mã SHA-256 kiểm tra trùng lặp..." : "Hashing SHA-256 for deduplication...",
        error: null,
      });

      const hash = await sha256File(file);
      const init = await api.uploadInit({
        replayHash: hash,
        fileSizeBytes: file.size,
        perspectiveSlot: 1,
        locale,
      });

      if (init.deduplicated && !init.needsUpload) {
        setUploadState({
          busy: false,
          step: "COMPLETED",
          progressPct: 100,
          message: isVi
            ? "Phát hiện replay đã phân tích (Cache Hit — 0 token AI)! Đang mở..."
            : "Replay already analyzed (Instant Cache Hit)! Opening...",
          error: null,
        });
        navigate(`/matches/${init.userMatchId}`);
        return;
      }

      if (init.needsUpload && init.uploadUrl) {
        setUploadState({
          busy: true,
          step: "UPLOADING",
          progressPct: 20,
          message: isVi
            ? `Đang tải file lên kho lưu trữ (${init.storageMode})...`
            : `Uploading binary to storage (${init.storageMode})...`,
          error: null,
        });
        await api.uploadBinaryToUrl(init.uploadUrl, file);
      }

      trackedMatchIdRef.current = init.userMatchId;
      const socket = getSocket();
      socket.emit("room:join_match", init.userMatchId);

      await api.processReplay(init.userMatchId, locale, user.sc2CharacterName);
      setUploadState({
        busy: true,
        step: "QUEUED",
        progressPct: 30,
        message: isVi ? "Đã đẩy vào hàng đợi xử lý..." : "Queued for parsing & AI coaching...",
        error: null,
      });
    } catch (err) {
      setUploadState({
        busy: false,
        step: "FAILED",
        progressPct: 0,
        message: "",
        error: err instanceof Error ? err.message : "Upload failed",
      });
    }
  };

  return (
    <div className="space-y-8">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-[#121c33] via-[#0e1526] to-[#090d16] p-7 sm:p-10">
        <div className="max-w-3xl space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-bold text-sky-300">
            <Zap className="h-3.5 w-3.5" />
            {isVi
              ? "OP.GG kết hợp AI Coach thực chiến dành riêng cho StarCraft II"
              : "OP.GG + Grounded AI Coach Built for StarCraft II"}
          </div>
          <h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">
            {isVi ? (
              <>
                Mổ băng <span className="text-sky-400">.SC2Replay</span> chính xác từng giây —
                <span className="text-emerald-400"> hiểu điểm mạnh</span> &amp; sửa lỗi gốc
              </>
            ) : (
              <>
                Decode <span className="text-sky-400">.SC2Replay</span> to the exact second —
                <span className="text-emerald-400"> celebrate strengths</span> &amp; fix root habits
              </>
            )}
          </h1>
          <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
            {isVi
              ? "Tách biệt 100% tính toán toán học (chuẩn Faster 22.4 loops/s, Spending Quotient, Archetype) và AI luận giải chống ảo giác. Kéo-thả file replay hoặc mở ngay Trận mẫu thực tế."
              : "100% deterministic SC2 telemetry (Faster 22.4 loops/s, Spending Quotient, Archetype detection) paired with constructive, anti-hallucination Gemini coaching."}
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              to="/demo"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
            >
              <Sparkles className="h-4 w-4" />
              {isVi ? "Xem trận mẫu (Live Demo Report)" : "Explore Live Demo Report"}
            </Link>
            <Link
              to="/scouting"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-amber-500/50 hover:text-white"
            >
              {isVi ? "Tra cứu MMR & Soi Smurf" : "SC2 Pulse Scouting"}
            </Link>
          </div>
        </div>
      </section>

      {/* Upload Zone + Next 3 Games Drill Tracker */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">
              {isVi ? "Tải lên file .SC2Replay để mổ băng" : "Upload .SC2Replay for AI Coaching"}
            </h2>
            <span className="text-[11px] font-medium text-slate-400">
              {dbConnected === false
                ? isVi
                  ? "Chế độ Demo (Chưa bật MongoDB)"
                  : "Demo Mode (MongoDB offline)"
                : `${t("home.storageLabel")} ${
                    storageMode === "local"
                      ? t("home.storageLocal")
                      : storageMode === "r2"
                        ? t("home.storageR2")
                        : (storageMode ?? "...")
                  }`}
            </span>
          </div>

          <Link
            to="/download"
            className="mb-4 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-bold text-amber-200 transition hover:border-amber-400/50 hover:bg-amber-500/20 hover:text-white"
          >
            <MonitorDown className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            {t("download.ctaSecondary")}
            <ArrowRight className="h-3 w-3 shrink-0" />
          </Link>

          {!user && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (guestPromptName.trim().length >= 2) {
                  await loginAsGuest(guestPromptName.trim());
                  setGuestPromptName("");
                }
              }}
              className="mb-4 flex flex-col gap-2 rounded-xl border border-sky-500/30 bg-sky-950/25 p-3.5 sm:flex-row"
            >
              <input
                type="text"
                required
                minLength={2}
                value={guestPromptName}
                onChange={(e) => setGuestPromptName(e.target.value)}
                placeholder={
                  isVi
                    ? "Nhập tên nhân vật SC2 của bạn (VD: TLOU) để tự chọn góc nhìn..."
                    : "Enter your SC2 character name (e.g. TLOU) for auto POV..."
                }
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-sky-400"
              >
                {isVi ? "Xác nhận tên" : "Set SC2 Name"}
              </button>
            </form>
          )}

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition ${
              dragActive
                ? "border-sky-400 bg-sky-500/10"
                : "border-slate-700 bg-[#0b1220] hover:border-sky-500/60"
            }`}
          >
            <input
              type="file"
              accept=".SC2Replay,.sc2replay"
              className="hidden"
              disabled={uploadState.busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = "";
              }}
            />
            {uploadState.busy ? (
              <Loader2 className="mb-3 h-10 w-10 animate-spin text-sky-400" />
            ) : (
              <FileUp className="mb-3 h-10 w-10 text-sky-400" />
            )}
            <p className="text-sm font-bold text-white">
              {isVi
                ? "Kéo-thả file .SC2Replay vào đây hoặc bấm để chọn file"
                : "Drag & drop your .SC2Replay here or click to browse"}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {isVi
                ? "Tự động kiểm tra SHA-256 (trùng file không tốn token AI) · Hỗ trợ song ngữ VI / EN"
                : "Client-side SHA-256 deduplication · Bilingual VI / EN coaching"}
            </p>
          </label>

          {/* Real-time Socket.io Progress Bar */}
          {(uploadState.busy || uploadState.progressPct > 0) && (
            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-4">
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                <span className="text-sky-300">{uploadState.step}</span>
                <span className="font-mono-tabular text-slate-300">{uploadState.progressPct}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-300"
                  style={{ width: `${uploadState.progressPct}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-slate-300">{uploadState.message}</p>
            </div>
          )}

          {uploadState.error && (
            <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3.5 text-xs font-medium text-rose-200">
              {uploadState.error}
            </div>
          )}
        </div>

        {/* Next 3 Games Drill Tracker Widget */}
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Target className="h-5 w-5 text-emerald-400" />
              {t("home.drillTrackerTitle")}
            </h2>
            {drill && (
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono-tabular text-xs font-bold text-emerald-300">
                {3 - drill.remainingGames}/3
              </span>
            )}
          </div>

          {drill ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-extrabold text-sky-300">{drill.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">{drill.howToPractice}</p>
                {drill.metricKey && typeof drill.targetValue === "number" && (
                  <div className="mt-2 font-mono-tabular text-xs font-semibold text-emerald-300">
                    {isVi ? "Mục tiêu:" : "Target:"}{" "}
                    {formatDrillMetricTarget(drill.metricKey, drill.targetValue, locale)}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {[0, 1, 2].map((idx) => {
                  const entry = drill.history[idx];
                  return (
                    <div
                      key={idx}
                      className={`rounded-xl border p-3 text-center ${
                        entry
                          ? entry.passed
                            ? "border-emerald-500/40 bg-emerald-500/10"
                            : "border-amber-500/40 bg-amber-500/10"
                          : "border-slate-800 bg-slate-900/60"
                      }`}
                    >
                      <div className="text-[10px] font-bold text-slate-400 uppercase">
                        {t("home.gameSlot", { n: idx + 1 })}
                      </div>
                      {entry ? (
                        <>
                          <div className="mt-1 flex justify-center">
                            {entry.passed ? (
                              <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                            ) : (
                              <XCircle className="h-5 w-5 text-amber-400" />
                            )}
                          </div>
                          <div className="font-mono-tabular mt-1 text-xs font-bold text-white">
                            {entry.actualValue}
                          </div>
                        </>
                      ) : (
                        <div className="mt-2 text-xs text-slate-500">—</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-5 text-sm text-slate-400">
              {isVi
                ? "Upload trận đầu tiên của bạn để AI Coach chọn 1 bài tập trọng tâm và tự động chấm Đạt / Chưa đạt trong 3 trận ladder tiếp theo."
                : "Upload your first replay and AI Coach will assign ONE measurable habit drill and automatically score your next 3 games."}
            </div>
          )}
        </div>
      </section>

      {/* Match History Table */}
      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-bold text-white">
            <History className="h-5 w-5 text-sky-400" />
            {isVi ? "Lịch sử Mổ băng của bạn" : "Your Analyzed Replays"}
          </h2>
          <span className="text-xs text-slate-400">
            {matches.length} {t("common.games")}
          </span>
        </div>

        {matches.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-8 text-center text-sm text-slate-400">
            {isVi ? (
              <>
                Chưa có trận đấu nào trong lịch sử. Hãy kéo-thả file <code>.SC2Replay</code> ở trên hoặc{" "}
                <Link to="/demo" className="font-semibold text-emerald-400 underline">
                  xem Trận mẫu (Live Demo)
                </Link>
                .
              </>
            ) : (
              <>
                No analyzed replays yet. Drop a <code>.SC2Replay</code> above or{" "}
                <Link to="/demo" className="font-semibold text-emerald-400 underline">
                  open the Live Demo Report
                </Link>
                .
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs tracking-wider text-slate-400 uppercase">
                  <th className="py-2.5 pr-4">{t("upload.result")}</th>
                  <th className="py-2.5 pr-4">{t("upload.matchupMap")}</th>
                  <th className="py-2.5 pr-4">Archetype</th>
                  <th className="py-2.5 pr-4">SQ / APM</th>
                  <th className="py-2.5 pr-4">{isVi ? "Thời lượng" : "Duration"}</th>
                  <th className="py-2.5 text-right">{t("upload.aiGrade")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {matches.map((m) => (
                  <tr
                    key={m.userMatchId}
                    onClick={() => navigate(`/matches/${m.userMatchId}`)}
                    className="cursor-pointer transition hover:bg-slate-800/40"
                  >
                    <td className="py-3 pr-4">
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                          m.result === "Win"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {localizeResult(m.result, locale)}
                      </span>
                    </td>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-white">{m.mapName}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs">
                        <span className={`rounded border px-1.5 py-0.5 ${raceBadgeClass(m.playerRace)}`}>
                          {m.matchup}
                        </span>
                        <span className="text-slate-400">vs {m.opponentName}</span>
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-300">{m.archetype ?? "—"}</td>
                    <td className="font-mono-tabular py-3 pr-4 text-xs text-slate-200">
                      SQ {m.spendingQuotient} · {Math.round(m.apm)} APM
                    </td>
                    <td className="font-mono-tabular py-3 pr-4 text-xs text-slate-400">
                      {formatMmSs(m.durationSec)}
                    </td>
                    <td className="py-3 text-right">
                      {m.overallGrade ? (
                        <span
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br text-sm font-black ${gradeColorClass(
                            m.overallGrade,
                          )}`}
                        >
                          {m.overallGrade}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-slate-400">
                          {localizeMatchStatus(m.status, locale)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {backgroundToast && (
        <div
          role="status"
          className="fixed right-5 bottom-5 z-50 flex max-w-sm items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/95 px-4 py-3 text-xs font-semibold text-emerald-100 shadow-2xl backdrop-blur"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
          <span className="flex-1 leading-relaxed">{backgroundToast}</span>
          <button
            type="button"
            onClick={() => setBackgroundToast(null)}
            className="shrink-0 rounded px-1 text-emerald-300 hover:text-white"
            aria-label={isVi ? "Đóng thông báo" : "Dismiss notification"}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
