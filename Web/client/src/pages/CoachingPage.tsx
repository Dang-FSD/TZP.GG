import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  GraduationCap,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import type { CoachingOverviewDTO, Locale } from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import { ProfileTrendChart } from "../components/charts/ProfileTrendChart";
import { Sc2RankBadge } from "../components/rank/Sc2RankBadge";
import { localizeResult, useI18n } from "../i18n";
import { api } from "../lib/api";
import { formatMmSs, raceBadgeClass } from "../lib/format";

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || "";

/**
 * `api.getCoachingOverview` does not forward `locale` yet, so the server always
 * answered in VI and EN coaches saw Vietnamese fault labels. This page-local
 * call keeps the shared API client untouched (P8 scope lock) while sending the
 * active locale so labels/faults match the UI language.
 */
async function fetchCoachingOverview(
  range: number,
  shareCode: string | undefined,
  locale: Locale,
): Promise<CoachingOverviewDTO> {
  const params = new URLSearchParams({ range: String(range), locale });
  if (shareCode && shareCode.trim()) params.set("shareCode", shareCode.trim());
  const token = localStorage.getItem("tzp_token");
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const resp = await fetch(`${API_BASE}/api/v1/coaching/overview?${params.toString()}`, {
    headers,
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) {
    const body = (await resp.json().catch(() => null)) as
      | { message?: string; error?: string }
      | null;
    throw new Error(body?.message || body?.error || `HTTP ${resp.status}`);
  }
  return (await resp.json()) as CoachingOverviewDTO;
}

function DeltaBadge({ val }: { val: number }) {
  if (Math.abs(val) < 0.1) {
    return <span className="font-mono-tabular text-xs text-slate-500">0</span>;
  }
  const positive = val > 0;
  return (
    <span
      className={`font-mono-tabular inline-flex items-center gap-0.5 text-xs font-bold ${
        positive ? "text-emerald-400" : "text-rose-400"
      }`}
    >
      {positive ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
      {positive ? `+${val}` : val}
    </span>
  );
}

export function CoachingPage() {
  const { user, locale } = useAuth();
  const { isVi, t } = useI18n();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialCode = searchParams.get("code") || "";
  const [range, setRange] = useState<10 | 20>(20);
  const [shareCodeInput, setShareCodeInput] = useState(initialCode);
  const [activeCode, setActiveCode] = useState(initialCode);
  const [overview, setOverview] = useState<CoachingOverviewDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  const showToast = (message: string, ttlMs = 6000) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, ttlMs);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      toastTimerRef.current = null;
      copiedTimerRef.current = null;
    };
  }, []);

  const loadOverview = useCallback(async () => {
    if (!user && !activeCode) {
      // Leaving a student view while signed out must not keep stale data on screen.
      setOverview(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchCoachingOverview(range, activeCode || undefined, locale);
      setOverview(data);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : locale === "vi"
            ? "Không tải được dữ liệu Coaching. Vui lòng thử lại."
            : "Failed to load coaching overview. Please try again.",
      );
      setOverview(null);
    } finally {
      setLoading(false);
    }
  }, [user, range, activeCode, locale]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleLoadStudent = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = shareCodeInput.trim().toUpperCase();
    setActiveCode(clean);
    if (clean) {
      setSearchParams({ code: clean });
    } else {
      setSearchParams({});
    }
  };

  const handleBackToSelf = () => {
    setShareCodeInput("");
    setActiveCode("");
    setSearchParams({});
  };

  const handleCopyInvite = async () => {
    const code = overview?.student.coachingShareCode;
    if (!code) return;
    const shareLink = `${window.location.origin}/coaching?code=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopiedCode(true);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedCode(false);
        copiedTimerRef.current = null;
      }, 2500);
    } catch {
      showToast(
        isVi
          ? "Không sao chép được link mời. Hãy chọn mã và copy thủ công."
          : "Could not copy the invite link. Please copy the code manually.",
      );
    }
  };

  const handleRegenerateCode = async () => {
    if (!user || regenerating) return;
    setRegenerating(true);
    try {
      await api.getCoachingShareCode(true);
      await loadOverview();
      showToast(isVi ? "Đã tạo mã mời Coaching mới." : "Coaching invite code rotated.");
    } catch (err) {
      showToast(
        `${isVi ? "Không tạo được mã mời mới." : "Failed to rotate the invite code."} ${
          err instanceof Error ? err.message : ""
        }`.trim(),
      );
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 max-w-sm rounded-xl border border-purple-500/40 bg-purple-950/95 px-4 py-3 text-xs font-semibold text-purple-100 shadow-2xl backdrop-blur">
          {toast}
        </div>
      )}
      {/* Header + Coach 1-1 Student Code Lookup */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#131b30] via-[#0e1526] to-[#0a0f1c] p-6">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-purple-500/40 bg-purple-500/15 px-3 py-1 text-xs font-bold text-purple-200">
              <GraduationCap className="h-4 w-4" />
              {t("coaching.badge")}
            </div>
            <h1 className="mt-2.5 text-2xl font-black tracking-tight text-white">
              {isVi
                ? "Phân tích Chuỗi Trận & Top 3 Lỗi Gốc Lặp Lại"
                : "Multi-Game Progression & Top 3 Recurring Root Faults"}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {isVi
                ? "Theo dõi tốc độ lên trình Macro vs Micro qua 10–20 trận gần nhất, hoặc nhập mã chia sẻ để xem hồ sơ học viên 1-1."
                : "Track Macro vs Micro Rank progression across your last 10–20 games, or enter a student share code for 1-1 coaching."}
            </p>
          </div>

          {/* Coach Mode: Load Student by Code */}
          <form onSubmit={handleLoadStudent} className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={shareCodeInput}
                onChange={(e) => setShareCodeInput(e.target.value)}
                placeholder={isVi ? "Mã học viên (COACH-XXXXXX)" : "Student code (COACH-XXXXXX)"}
                className="w-56 rounded-lg border border-slate-700 bg-slate-950 py-2 pr-3 pl-8 font-mono-tabular text-xs text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-purple-500 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-purple-400"
            >
              {isVi ? "Xem học viên" : "Inspect Student"}
            </button>
            {activeCode && user && (
              <button
                type="button"
                onClick={handleBackToSelf}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white"
              >
                {isVi ? "Về hồ sơ của tôi" : "My Profile"}
              </button>
            )}
          </form>
        </div>

        {/* Shareable Coach Invite Strip (Self Mode) */}
        {overview?.mode === "self" && overview.student.coachingShareCode && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0b1120] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
              <Users className="h-4 w-4 text-sky-400" />
              <span>{isVi ? "Mã mời Coach 1-1 của bạn:" : "Your 1-1 Coach Invite Code:"}</span>
              <span className="font-mono-tabular rounded-md bg-sky-500/15 px-2.5 py-0.5 text-sm font-black tracking-wider text-sky-300 ring-1 ring-sky-500/30">
                {overview.student.coachingShareCode}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-bold text-sky-300 hover:bg-sky-500/30"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCode
                  ? isVi
                    ? "Đã chép link Coaching!"
                    : "Copied Coaching Link!"
                  : isVi
                    ? "Chép link mời Coach"
                    : "Copy Coach Link"}
              </button>
              <button
                type="button"
                disabled={regenerating}
                onClick={() => void handleRegenerateCode()}
                title={isVi ? "Tạo mã mới" : "Rotate invite code"}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:text-white disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${regenerating ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>
        )}
      </section>

      {!user && !activeCode && (
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-10 text-center text-sm text-slate-400">
          {isVi
            ? "Hãy đăng nhập ở góc trên phải để theo dõi tiến bộ cá nhân, hoặc nhập mã học viên (COACH-XXXXXX) ở ô tìm kiếm phía trên."
            : "Sign in at the top-right to track your own progression, or enter a student code (COACH-XXXXXX) above."}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading && !overview && (
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-10 text-center text-sm text-slate-400">
          {isVi ? "Đang tổng hợp dữ liệu Coaching..." : "Aggregating coaching telemetry..."}
        </div>
      )}

      {overview && (
        <>
          {/* Student Banner + Macro/Micro Rank Summary */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 lg:col-span-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-wider text-slate-400 uppercase">
                  {overview.mode === "coach_view"
                    ? isVi
                      ? "Đang xem hồ sơ học viên"
                      : "Inspecting Student Profile"
                    : isVi
                      ? "Hồ sơ tập luyện"
                      : "Training Profile"}
                </span>
                <span className="font-mono-tabular rounded bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                  {overview.analyzedGames} {isVi ? "trận đã mổ băng" : "analyzed"}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xl font-black text-white">
                  {overview.student.battleTag || overview.student.sc2CharacterName}
                </span>
                <span className={`rounded-md border px-2 py-0.5 text-xs font-bold ${raceBadgeClass(overview.student.mainRace)}`}>
                  {overview.student.mainRace}
                </span>
                {overview.student.currentMmr && (
                  <span className="font-mono-tabular text-xs font-bold text-amber-300">
                    {overview.student.currentMmr} MMR
                  </span>
                )}
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-[#0c1322] p-2.5">
                  <div className="text-[10px] text-slate-400">{t("coaching.macroDelta")}</div>
                  <div className="mt-1 flex items-center justify-center gap-1">
                    <span className="font-mono-tabular text-base font-black text-sky-300">
                      {overview.summary.avgMacroScore}
                    </span>
                    <DeltaBadge val={overview.summary.macroDelta} />
                  </div>
                </div>
                <div className="rounded-xl bg-[#0c1322] p-2.5">
                  <div className="text-[10px] text-slate-400">{t("coaching.microDelta")}</div>
                  <div className="mt-1 flex items-center justify-center gap-1">
                    <span className="font-mono-tabular text-base font-black text-purple-300">
                      {overview.summary.avgMicroScore}
                    </span>
                    <DeltaBadge val={overview.summary.microDelta} />
                  </div>
                </div>
                <div className="rounded-xl bg-[#0c1322] p-2.5">
                  <div className="text-[10px] text-slate-400">{t("coaching.sqDelta")}</div>
                  <div className="mt-1 flex items-center justify-center gap-1">
                    <span className="font-mono-tabular text-base font-black text-amber-300">
                      {overview.summary.avgSq}
                    </span>
                    <DeltaBadge val={overview.summary.sqDelta} />
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 lg:col-span-7">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-bold tracking-wider text-slate-400 uppercase">
                  {isVi ? "Mặt bằng Rank Trung bình qua chuỗi trận" : "Average Rank Performance Window"}
                </span>
                <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs font-bold">
                  {([10, 20] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`rounded-md px-2.5 py-1 transition ${
                        range === r ? "bg-purple-500 text-white" : "text-slate-400 hover:text-white"
                      }`}
                    >
                      {r} {isVi ? "trận" : "G"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <Sc2RankBadge
                  league={overview.summary.avgRanks.overall.displayLabel}
                  label={isVi ? "Tổng thể" : "Overall"}
                  score={overview.summary.avgOverallScore}
                  size="sm"
                />
                <Sc2RankBadge
                  league={overview.summary.avgRanks.macro.displayLabel}
                  label="Macro"
                  score={overview.summary.avgMacroScore}
                  size="sm"
                />
                <Sc2RankBadge
                  league={overview.summary.avgRanks.micro.displayLabel}
                  label="Micro"
                  score={overview.summary.avgMicroScore}
                  size="sm"
                />
              </div>
            </div>
          </section>

          {/* Top 3 Recurring Root Faults */}
          <section className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-950/20 via-[#111827] to-[#0c1322] p-6">
            <div className="mb-4 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-400" />
              <div>
                <h2 className="text-lg font-bold text-white">
                  {isVi
                    ? `Top 3 Lỗi Gốc Lặp Lại Nhiều Nhất (${overview.analyzedGames} trận gần nhất)`
                    : `Top 3 Recurring Root Faults (Last ${overview.analyzedGames} Analyzed Games)`}
                </h2>
                <p className="text-xs text-slate-400">
                  {isVi
                    ? "Ưu tiên sửa dứt điểm từng thói quen lặp lại thay vì sửa vụn vặt từng trận lẻ."
                    : "Fix recurring root habits systematically instead of chasing isolated match mistakes."}
                </p>
              </div>
            </div>

            {overview.topRecurringFaults.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-6 text-center text-sm text-slate-400">
                {isVi
                  ? "Chưa đủ dữ liệu lỗi lặp lại — hãy mổ băng thêm vài trận .SC2Replay để hệ thống thống kê thói quen gốc."
                  : "Analyze more .SC2Replay matches to surface recurring root habits."}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {overview.topRecurringFaults.map((fault, idx) => (
                  <div
                    key={fault.faultType}
                    className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0c1322] p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-md bg-amber-500/20 px-2 py-0.5 font-mono-tabular text-xs font-black text-amber-300">
                          #{idx + 1}
                        </span>
                        <span className="font-mono-tabular text-xs font-bold text-rose-300">
                          {fault.matchPct}% {isVi ? "số trận" : "of games"} ({fault.occurrences}x)
                        </span>
                      </div>
                      <h3 className="mt-2.5 text-sm font-extrabold text-white">
                        {isVi ? fault.labelVi : fault.labelEn}
                      </h3>
                      <div className="mt-1 font-mono-tabular text-[11px] text-slate-400">
                        {isVi ? "Mốc xuất hiện TB:" : "Avg onset:"} {formatMmSs(fault.avgStartSec)} ·{" "}
                        {isVi ? "Mức độ:" : "Severity:"} {fault.avgSeverity}/100
                      </div>
                    </div>

                    <div className="mt-3 rounded-lg border border-emerald-500/25 bg-emerald-950/25 p-2.5 text-xs leading-relaxed text-emerald-200">
                      <div className="mb-0.5 inline-flex items-center gap-1 text-[10px] font-bold tracking-wider text-emerald-400 uppercase">
                        <Sparkles className="h-3 w-3" />
                        {isVi ? "Bài tập khắc phục" : "Coach Focus"}
                      </div>
                      <div>{isVi ? fault.recommendedFocusVi : fault.recommendedFocusEn}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Macro Rank vs Micro Rank & SQ Progression ECharts */}
          <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <TrendingUp className="h-5 w-5 text-sky-400" />
                  {isVi
                    ? "Biểu đồ Tiến bộ: Macro Rank vs Micro Rank & SQ"
                    : "Progression Chart: Macro vs Micro Rank & SQ"}
                </h2>
                <p className="text-xs text-slate-400">
                  {overview.mode === "coach_view"
                    ? isVi
                      ? "Chế độ Coach: chỉ xem tiến bộ của học viên — không mở được báo cáo chi tiết từng trận."
                      : "Coach mode: read-only progression view — individual match reports stay private to the student."
                    : isVi
                      ? "Bấm trực tiếp vào từng điểm trên biểu đồ để nhảy vào trang Mổ băng trận đó."
                      : "Click any point to open that match's full replay report."}
                </p>
              </div>
            </div>
            <ProfileTrendChart
              series={overview.progressionSeries}
              locale={locale}
              onSelectMatch={
                overview.mode === "self" ? (id) => navigate(`/matches/${id}`) : undefined
              }
            />
          </section>

          {/* Recent Analyzed Matches Quick Jump */}
          <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
            <h2 className="mb-3 text-base font-bold text-white">
              {isVi ? "Danh sách trận trong chu kỳ Coaching" : "Matches in Coaching Window"}
            </h2>
            {overview.recentAnalyzedMatches.length === 0 ? (
              <p className="text-xs text-slate-400">
                {isVi ? "Chưa có trận đã mổ băng nào." : "No analyzed matches yet."}
              </p>
            ) : (
              <div className="space-y-2">
                {overview.recentAnalyzedMatches.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0c1322] px-4 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`w-14 rounded py-0.5 text-center font-black uppercase ${
                          m.result === "Win"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {localizeResult(m.result, locale)}
                      </span>
                      <span className="font-bold text-white">{m.mapName}</span>
                      <span className="font-mono-tabular rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">
                        {m.matchup}
                      </span>
                      <span className="font-mono-tabular text-slate-400">
                        SQ {m.sq ?? "—"} · Macro {m.macroRank?.displayLabel ?? "—"} · Micro{" "}
                        {m.microRank?.displayLabel ?? "—"}
                      </span>
                    </div>
                    {m.userMatchId && overview.mode === "self" && (
                      <Link
                        to={`/matches/${m.userMatchId}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-3 py-1.5 font-bold text-sky-300 hover:bg-sky-500/30"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {isVi ? "Mổ băng" : "Review"}
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
