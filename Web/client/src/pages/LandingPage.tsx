import { Link } from "react-router-dom";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Award,
  BarChart2,
  BookOpen,
  CheckCircle2,
  Crosshair,
  HelpCircle,
  MessageSquareHeart,
  MonitorDown,
  Radio,
  RefreshCcw,
  Scale,
  Shield,
  ShieldCheck,
  Sparkles,
  Target,
  UploadCloud,
} from "lucide-react";
import { useAuth } from "../app/AuthContext";
import { Sc2RankBadge } from "../components/rank/Sc2RankBadge";
import { translate } from "../i18n";
import { getBnetLoginUrl } from "../lib/api";

export function LandingPage() {
  const { user, locale, bnetOAuthEnabled } = useAuth();
  const isVi = locale === "vi";

  return (
    <div className="space-y-16 pb-8">
      {/* =================================================================== */}
      {/* HERO SECTION — 100% Player-First OP.GG / Esports Coach Experience   */}
      {/* =================================================================== */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800/90 bg-[#0b1120] p-6 sm:p-10 lg:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -left-24 h-80 w-80 rounded-full bg-sky-500/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -bottom-28 h-80 w-80 rounded-full bg-indigo-500/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              "linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />

        <div className="relative grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          {/* Left Player Pitch */}
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/10 px-3 py-1 text-[11px] font-bold tracking-wide text-sky-300 uppercase">
                <Sparkles className="h-3.5 w-3.5" />
                {isVi ? "NỀN TẢNG PHÂN TÍCH STARCRAFT II" : "STARCRAFT II ANALYSIS PLATFORM"}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                {isVi ? "Miễn phí 100% · An toàn chuẩn Blizzard" : "100% Free & Blizzard-Safe"}
              </span>
            </div>

            <h1 className="text-3xl leading-[1.12] font-black tracking-tight text-white sm:text-5xl">
              {isVi ? (
                <>
                  Biết chính xác lý do thua trận.{" "}
                  <span className="bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-400 bg-clip-text text-transparent">
                    Leo rank StarCraft II
                  </span>{" "}
                  nhanh hơn.
                </>
              ) : (
                <>
                  Stop guessing why you lost.{" "}
                  <span className="bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-400 bg-clip-text text-transparent">
                    Climb the SC2 ladder
                  </span>{" "}
                  faster.
                </>
              )}
            </h1>

            <p className="max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
              {isVi
                ? "Xem ngay trình độ Macro & Micro Rank riêng cho từng ván đấu, truy ra sai lầm gốc từ những phút đầu tiên, soi lại vị trí giao tranh trên bản đồ 2D và nhận đúng 1 bài tập trọng tâm cho 3 trận tiếp theo."
                : "Get separate Macro & Micro rank ratings for every match, pinpoint the early mistake that snowballed your loss, review key battle positioning on a 2D fight map, and focus on one clear habit across your next 3 ladder games."}
            </p>

            {/* Primary Dual CTAs */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/demo"
                className="group inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-5 py-3 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110"
              >
                <Sparkles className="h-4 w-4" />
                {isVi ? "Xem trận mẫu (Live Demo)" : "Try Live Demo Report"}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>

              {user ? (
                <Link
                  to="/profile"
                  className="inline-flex items-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/15 px-5 py-3 text-sm font-bold text-sky-200 transition hover:bg-sky-500/25 hover:text-white"
                >
                  <Activity className="h-4 w-4 text-sky-400" />
                  {isVi ? "Mở Dashboard Hồ sơ" : "Open My Dashboard"}
                </Link>
              ) : (
                <a
                  href={bnetOAuthEnabled ? getBnetLoginUrl() : "/upload"}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0074E0] px-5 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition hover:bg-[#0086FF]"
                >
                  <Shield className="h-4 w-4" />
                  {isVi ? "Đăng nhập Battle.net / Mở Dashboard" : "Sign in with Battle.net"}
                </a>
              )}

              <Link
                to="/upload"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-3 text-xs font-bold text-slate-300 transition hover:border-slate-500 hover:text-white"
              >
                <UploadCloud className="h-4 w-4 text-sky-400" />
                {isVi ? "Upload Replay ngay" : "Upload a Replay"}
              </Link>

              <Link
                to="/download"
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs font-bold text-amber-200 transition hover:border-amber-400/60 hover:bg-amber-500/20 hover:text-white"
              >
                <MonitorDown className="h-4 w-4 text-amber-300" />
                {translate(locale, "download.ctaSecondary")}
              </Link>
            </div>

            {/* 3 Gamer-Focused Highlights */}
            <div className="grid max-w-xl grid-cols-3 gap-4 border-t border-slate-800/80 pt-5">
              <div>
                <div className="font-mono-tabular text-lg font-black text-white">US · EU · KR</div>
                <div className="text-[11px] text-slate-400">
                  {isVi ? "Mọi cụm máy chủ Ladder" : "All Ladder Regions"}
                </div>
              </div>
              <div>
                <div className="font-mono-tabular text-lg font-black text-sky-300">T · Z · P</div>
                <div className="text-[11px] text-slate-400">
                  {isVi ? "Chuẩn mục tiêu theo từng tộc" : "Race-Specific Benchmarks"}
                </div>
              </div>
              <div>
                <div className="font-mono-tabular text-lg font-black text-emerald-300">
                  {isVi ? "Miễn phí 100%" : "100% Free"}
                </div>
                <div className="text-[11px] text-slate-400">
                  {isVi ? "Không overlay trong trận • An toàn" : "No In-Game Overlays • Warden-Safe"}
                </div>
              </div>
            </div>
          </div>

          {/* Right Match Report Preview — Visual 3-Rank Breakdown & Plain-Language Trace */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-700/70 bg-slate-950/75 p-5 shadow-2xl shadow-black/60 backdrop-blur-xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <div className="text-[10px] font-bold tracking-widest text-sky-400 uppercase">
                    {isVi ? "XEM TRƯỚC BÁO CÁO TRẬN ĐẤU" : "SAMPLE MATCH REPORT"}
                  </div>
                  <div className="mt-0.5 text-sm font-extrabold text-white">
                    Fear and Faith LE · TvT · <span className="text-emerald-400">WIN</span>
                  </div>
                </div>
                <span className="font-mono-tabular rounded-lg bg-sky-500/15 px-2.5 py-1 text-xs font-black text-sky-300 ring-1 ring-sky-500/30">
                  SQ 79 · 158 APM
                </span>
              </div>

              {/* 3-Card Rank Emblems */}
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-800/80 bg-[#0c1322] p-3 text-center">
                <Sc2RankBadge
                  league="Platinum 1"
                  label={isVi ? "Tổng thể" : "Overall"}
                  score={70}
                  size="sm"
                />
                <Sc2RankBadge league="Platinum 2" label="Macro" score={67} size="sm" />
                <Sc2RankBadge league="Platinum 1" label="Micro" score={72} size="sm" />
              </div>

              {/* Plain-Language Root Cause & Habit Preview */}
              <div className="mt-4 space-y-2">
                <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  {isVi ? "Điểm mấu chốt của trận đấu" : "Key Turning Points"}
                </div>
                <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/25 bg-amber-950/20 px-3 py-2 text-xs">
                  <span className="font-mono-tabular shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                    01:29
                  </span>
                  <span className="truncate text-slate-200">
                    {isVi
                      ? "Hụt nhịp đẻ SCV 48 giây → thiếu 5 dân ở phút 05:00"
                      : "48s worker pause → 5 SCVs behind by 05:00"}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-3 py-2 text-xs">
                  <span className="font-mono-tabular shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-black text-emerald-300">
                    04:43
                  </span>
                  <span className="truncate text-slate-200">
                    {isVi
                      ? "Bản đồ 2D: Góc đánh bọc sườn giúp đổi quân lời 1.5x"
                      : "2D Fight Map: Clean flank angle won a 1.5x trade"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-sky-500/30 bg-sky-950/25 px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-sky-300">
                    <Target className="h-3.5 w-3.5" />
                    {isVi ? "Bài tập 3 trận tới:" : "Next 3-Game Focus:"}
                  </span>
                  <span className="font-mono-tabular font-bold text-white">
                    {isVi ? "36+ SCV ở 05:00" : "36+ SCVs by 05:00"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* PROBLEM -> AGITATION: THE 3 LADDER TRAPS                            */}
      {/* =================================================================== */}
      <section className="space-y-8">
        <div className="mx-auto max-w-3xl space-y-3 text-center">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-[11px] font-bold tracking-wider text-rose-300 uppercase">
            <AlertCircle className="h-3.5 w-3.5" />
            {isVi ? "VÌ SAO NHIỀU NGƯỜI CHƠI MÃI KẸT RANK?" : "WHY MOST LADDER GRINDS STALL"}
          </div>
          <h2 className="text-2xl font-black tracking-tight text-white sm:text-4xl">
            {isVi
              ? "Đã soi chỉ số ở đủ mọi web — nhưng sao vẫn kẹt mãi ở một bậc rank?"
              : "Already checking replay stats — yet still stuck in the same league?"}
          </h2>
          <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
            {isVi ? (
              <>
                Những công cụ cộng đồng tuyệt vời như{" "}
                <span className="font-semibold text-white">SC2ReplayStats</span>,{" "}
                <span className="font-semibold text-white">SC2 Pulse</span>,{" "}
                <span className="font-semibold text-white">Drop.sc</span> hay bảng điểm trong game
                đều làm rất tốt việc lưu trữ hàng chục biểu đồ. Nhưng ai leo ladder cũng gặp một sự
                thật:{" "}
                <span className="font-semibold text-sky-300">
                  dữ liệu thô chỉ cho bạn biết bạn thua — chứ không chỉ cho bạn cách sửa để thắng ván sau.
                </span>
              </>
            ) : (
              <>
                Great community tools like{" "}
                <span className="font-semibold text-white">SC2ReplayStats</span>,{" "}
                <span className="font-semibold text-white">SC2 Pulse</span>,{" "}
                <span className="font-semibold text-white">Drop.sc</span>, and the in-game score
                screen do an awesome job storing graphs and numbers. Yet every climber hits the same
                wall:{" "}
                <span className="font-semibold text-sky-300">
                  raw stats tell you that you lost — not what to change to win your next match.
                </span>
              </>
            )}
          </p>
        </div>

        {/* 3 Ladder Traps */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {[
            {
              icon: <BarChart2 className="h-5 w-5 text-rose-400" />,
              badge: isVi ? "CÁI BẪY #1" : "TRAP #1",
              title: isVi
                ? "Ngợp số liệu, mù nguyên nhân gốc"
                : "Drowning in numbers, blind to the root cause",
              body: isVi
                ? "Bạn thấy mình thua giao tranh phút thứ 8 và bị kẹt Supply 45 giây — nhưng không nhận ra chính cú dừng đẻ dân ở phút 01:30 mới là hiệu ứng domino làm sập cả ván đấu."
                : "You see a lost fight at 08:00 and 45 seconds of supply block — without realizing a quiet worker pause back at 01:30 triggered the whole domino effect.",
            },
            {
              icon: <Scale className="h-5 w-5 text-amber-400" />,
              badge: isVi ? "CÁI BẪY #2" : "TRAP #2",
              title: isVi ? "Một thước đo áp cho mọi lối đánh" : "One-size-fits-all benchmarks",
              body: isVi
                ? "Bạn đánh bài Timing Attack hay All-in ép sớm đúng kế hoạch, nhưng các bảng chỉ số thông thường vẫn chấm điểm thấp chỉ vì số công nhân của bạn ít hơn lối đánh Macro 3 mỏ."
                : "You execute a crisp Timing Attack or early All-in, yet generic stat trackers grade you poorly just because you didn't build 3-base Macro worker counts.",
            },
            {
              icon: <RefreshCcw className="h-5 w-5 text-purple-400" />,
              badge: isVi ? "CÁI BẪY #3" : "TRAP #3",
              title: isVi ? "Xem xong gật gù, trận sau quên sạch" : "Insight without a habit loop",
              body: isVi
                ? "Mở báo cáo thấy 10 thứ cần sửa cùng lúc → bấm Play Again → bị cuốn vào nhịp trận và lặp lại đúng thói quen cũ vì không có 1 mục tiêu duy nhất để bám theo."
                : "You spot 10 flaws in a report, hit Play Again, get swept up in the game's pace, and repeat the exact same habit because you didn't lock in one focus.",
            },
          ].map((trap) => (
            <div
              key={trap.badge}
              className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#111827]/90 p-6 transition hover:border-slate-700"
            >
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-950 ring-1 ring-slate-800">
                    {trap.icon}
                  </div>
                  <span className="font-mono-tabular rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                    {trap.badge}
                  </span>
                </div>
                <h3 className="text-base font-extrabold text-white">{trap.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{trap.body}</p>
              </div>
            </div>
          ))}
        </div>

        {/* ================================================================= */}
        {/* VISUAL COMPARISON: RAW STAT TRACKERS vs. TZP.GG COACH             */}
        {/* ================================================================= */}
        <div className="rounded-3xl border border-slate-800 bg-[#0b1120] p-5 sm:p-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold tracking-widest text-sky-400 uppercase">
                {isVi ? "CÙNG MỘT TRẬN ĐẤU · KHÁC BIỆT HOÀN TOÀN" : "SAME REPLAY · COMPLETELY DIFFERENT CLARITY"}
              </div>
              <h3 className="mt-1 text-xl font-black text-white sm:text-2xl">
                {isVi
                  ? "Bảng số liệu thông thường vs. TZP.GG Coach"
                  : "Raw Stat Trackers vs. TZP.GG Coach"}
              </h3>
            </div>
            <span className="font-mono-tabular rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1 text-xs font-semibold text-slate-400">
              TvT · Fear and Faith LE (08:48)
            </span>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Left: Dry Raw Stat Trackers */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-800/80 bg-slate-950/70 p-6">
              <div>
                <div className="mb-4 flex items-center justify-between border-b border-slate-800/80 pb-3">
                  <span className="text-xs font-bold tracking-wider text-slate-400 uppercase">
                    {isVi ? "Bảng số liệu rời rạc thông thường" : "What raw stat trackers show you"}
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                    {isVi ? "Chỉ có con số" : "Numbers only"}
                  </span>
                </div>

                <div className="space-y-2.5 font-mono-tabular text-xs text-slate-400">
                  <div className="flex items-center justify-between rounded-xl border border-slate-800/70 bg-slate-900/50 px-4 py-3">
                    <span>{isVi ? "Số dân phút 05:00" : "Workers @ 05:00"}</span>
                    <span className="font-bold text-slate-300">25</span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-slate-800/70 bg-slate-900/50 px-4 py-3">
                    <span>{isVi ? "Kẹt Supply" : "Supply Block"}</span>
                    <span className="font-bold text-slate-300">{isVi ? "67 giây" : "67s"}</span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-slate-800/70 bg-slate-900/50 px-4 py-3">
                    <span>{isVi ? "Tổn thất quân lúc 07:35" : "Army Lost at 07:35"}</span>
                    <span className="font-bold text-slate-300">
                      {isVi ? "1,300 khoáng sản" : "1,300 minerals"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center gap-2 rounded-xl border border-dashed border-slate-800 bg-slate-900/40 px-4 py-3 text-xs italic text-slate-500">
                <HelpCircle className="h-4 w-4 shrink-0 text-slate-600" />
                <span>
                  {isVi
                    ? "“Rồi sao nữa? Trận sau mình nên sửa cái gì trước?”"
                    : "“Okay... so what do I actually fix next game?”"}
                </span>
              </div>
            </div>

            {/* Right: TZP.GG AI Coach */}
            <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-sky-500/40 bg-gradient-to-br from-sky-950/45 via-[#10182d] to-indigo-950/35 p-6 shadow-xl shadow-sky-950/30">
              <div>
                <div className="mb-4 flex items-center justify-between border-b border-sky-500/20 pb-3">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-sky-300 uppercase">
                    <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                    {isVi ? "Cách TZP.GG biến nó thành lộ trình sửa lỗi" : "What TZP.GG turns it into"}
                  </span>
                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                    {isVi ? "Rõ việc cần làm" : "Actionable plan"}
                  </span>
                </div>

                <div className="space-y-3 text-xs">
                  <div className="rounded-xl border border-sky-500/25 bg-slate-950/65 p-3.5">
                    <div className="text-[10px] font-bold tracking-wider text-sky-400 uppercase">
                      {isVi ? "1. Chẩn đoán đúng lối đánh" : "1. Playstyle-Aware Diagnosis"}
                    </div>
                    <div className="mt-1 font-bold text-white">
                      Late-Expand Timing ·{" "}
                      <span className="text-amber-300">Macro Gold 1</span> /{" "}
                      <span className="text-cyan-300">Micro Platinum 1</span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-purple-500/25 bg-slate-950/65 p-3.5">
                    <div className="text-[10px] font-bold tracking-wider text-purple-300 uppercase">
                      {isVi ? "2. Chuỗi nhân quả rõ ràng" : "2. Exact Cause-and-Effect Chain"}
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-200">
                      {isVi
                        ? "“01:29 dừng mua SCV 61s → hụt 5 dân → thiếu quân cho pha đẩy 07:35 (đã chỉ rõ góc dàn quân trên bản đồ 2D).”"
                        : "“01:29 61s SCV pause → 5 workers behind → under-sized army for the 07:35 push (with fight angle mapped in 2D).”"}
                    </p>
                  </div>

                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/30 p-3.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-emerald-300 uppercase">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {isVi ? "3. Đúng 1 bài tập cho 3 trận tới" : "3. One Focused Drill for Your Next 3 Games"}
                    </div>
                    <p className="mt-1 font-semibold leading-relaxed text-emerald-100">
                      {isVi
                        ? "“Đạt ≥ 35 SCV ở phút 05:00 — tự động chấm Đạt/Chưa đạt sau mỗi trận.”"
                        : "“Hit ≥ 35 SCVs by 05:00 — automatically graded Pass/Fail after every match.”"}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 3-STEP WORKFLOW (Natural Gamer Language)                            */}
      {/* =================================================================== */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-bold tracking-widest text-sky-400 uppercase">
              {isVi ? "CÁCH HOẠT ĐỘNG" : "HOW IT WORKS"}
            </div>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">
              {isVi
                ? "3 bước biến mỗi trận Ladder thành tiến bộ thật"
                : "3 simple steps to turn every ladder game into MMR"}
            </h2>
          </div>
          <Link
            to="/academy"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-300 hover:text-sky-200"
          >
            {isVi ? "Mới chơi StarCraft II? Vào Học viện SC2" : "New to StarCraft II? Start at SC2 Academy"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {[
            {
              step: "01",
              icon: <UploadCloud className="h-5 w-5 text-sky-400" />,
              accent: "border-sky-500/30 hover:border-sky-400/60",
              title: isVi ? "Đánh xong trận — Tự động lên báo cáo" : "Finish Your Match — Instant Sync",
              desc: isVi
                ? "Kéo-thả file replay trên Web hoặc mở TZP.GG Desktop App để tự bắt trận mới vừa đánh xong mà không cần tìm thư mục thủ công."
                : "Drop a replay on the web or keep the TZP.GG Desktop App running in the tray to automatically sync every game the moment you type GG.",
            },
            {
              step: "02",
              icon: <Crosshair className="h-5 w-5 text-purple-400" />,
              accent: "border-purple-500/30 hover:border-purple-400/60",
              title: isVi ? "Nhìn rõ lỗi gốc & Bản đồ giao tranh 2D" : "Spot Root Mistakes & 2D Fight Maps",
              desc: isVi
                ? "Biết ngay pha kẹt Supply hay dừng đẻ dân nào từ đầu trận đã kéo sập giao tranh phút thứ 8, kèm bản đồ 2D soi lại góc dàn quân ở những pha combat lớn."
                : "See which early supply block or worker gap cost you the mid-game fight, alongside a 2D battle map reviewing your concave and positioning.",
            },
            {
              step: "03",
              icon: <Target className="h-5 w-5 text-emerald-400" />,
              accent: "border-emerald-500/30 hover:border-emerald-400/60",
              title: isVi ? "Sửa đúng 1 thói quen trong 3 trận tới" : "Fix 1 Habit Across Your Next 3 Games",
              desc: isVi
                ? "Không còn choáng ngợp bởi hàng chục biểu đồ rời rạc: khóa đúng 1 mục tiêu cụ thể và theo dõi thanh Đạt/Chưa đạt cập nhật tự động sau từng ván."
                : "Skip stat overload: lock in one concrete goal (workers at 5:00, supply block time, or spending) and watch your progress tick up game by game.",
            },
          ].map((item) => (
            <div
              key={item.step}
              className={`group rounded-2xl border bg-[#111827]/90 p-6 transition ${item.accent}`}
            >
              <div className="mb-4 flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 ring-1 ring-slate-800">
                  {item.icon}
                </div>
                <span className="font-mono-tabular text-2xl font-black text-slate-700 transition group-hover:text-slate-500">
                  {item.step}
                </span>
              </div>
              <h3 className="text-base font-extrabold text-white">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* =================================================================== */}
      {/* BUILT FOR LADDER CLIMBERS — 4 Player-Benefit Feature Cards          */}
      {/* =================================================================== */}
      <section className="rounded-3xl border border-slate-800/90 bg-gradient-to-b from-[#0e1526] to-[#0a0f1c] p-6 sm:p-10">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-bold tracking-widest text-emerald-400 uppercase">
              {isVi ? "TÍNH NĂNG SINH RA CHO NGƯỜI LEO RANK" : "BUILT FOR LADDER CLIMBERS"}
            </div>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">
              {isVi
                ? "Mọi thứ bạn cần để hiểu trận đấu và lên trình nhanh hơn"
                : "Everything you need to read your games and rank up faster"}
            </h2>
          </div>
          <Link
            to="/about#contact"
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-500/20"
          >
            <MessageSquareHeart className="h-3.5 w-3.5 text-amber-400" />
            {isVi ? "Bạn là Master / GM? Góp ý giúp TZP.GG" : "Master / GM? Help tune our benchmarks"}
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[
            {
              icon: <Award className="h-5 w-5 text-sky-400" />,
              tag: isVi ? "Tách Macro vs. Micro" : "Overall = Avg(Macro, Micro)",
              title: isVi ? "Tách biệt Macro & Micro Rank" : "Macro vs. Micro Rank Split",
              body: isVi
                ? "Biết chính xác bạn đang thua vì nhịp kinh tế, đẻ dân hay vì điều quân giao tranh. Tự động điều chỉnh chuẩn đánh giá cho cả lối đánh Macro lẫn Timing Attack / All-in / Cheese — và tự cân bằng điểm ở những trận thắng áp đảo."
                : "Know instantly whether economy or army control held you back. Benchmarks automatically adapt to Macro, Timing Attack, and All-in/Cheese playstyles — with objective protection against inflated scores in one-sided stomps.",
            },
            {
              icon: <Crosshair className="h-5 w-5 text-purple-400" />,
              tag: isVi ? "Bản đồ 2D & Chuỗi lỗi gốc" : "2D Fight Map & Replay Review",
              title: isVi ? "Bản đồ Giao tranh 2D & Truy vết Lỗi gốc" : "2D Fight Map & Root-Cause Replay",
              body: isVi
                ? "Tìm đúng lỗi khởi nguồn từ phút thứ 2 đã kéo sập pha giao tranh phút thứ 8, kèm bản đồ 2D soi lại đội hình, góc dàn quân và các mốc giây tua nhanh ngay trong StarCraft II."
                : "Trace how a minute-2 slip snowballed into a minute-8 defeat, review your army spread and flank angle on a 2D fight map, and jump straight to exact timestamps inside StarCraft II.",
            },
            {
              icon: <Radio className="h-5 w-5 text-emerald-400" />,
              tag: isVi ? "Desktop App · 100% An toàn" : "Desktop Companion · Warden-Safe",
              title: isVi
                ? "Tự động đồng bộ Desktop App & Soi đối thủ Live"
                : "Auto-Sync Desktop App & Live Scouting",
              body: isVi
                ? "Tự động soi MMR, phong độ và độ nghi vấn Smurf của đối thủ ngay màn hình Loading, giữ im lặng tuyệt đối trong trận và tự bật báo cáo mổ băng ngay khi vừa gõ GG."
                : "Scout your opponent's MMR, winrate, and Smurf risk on the Loading screen, stay 100% silent while playing, and auto-open your post-match breakdown the second the game ends.",
            },
            {
              icon: <Target className="h-5 w-5 text-amber-400" />,
              tag: isVi ? "Bài tập 3 trận & Học viện" : "3-Game Drills & B2GM Academy",
              title: isVi
                ? "Theo dõi Thói quen 3 Trận & Học viện SC2"
                : "3-Game Habit Tracker & SC2 Academy",
              body: isVi
                ? "Thay vì bị ngợp bởi hàng chục con số, chỉ tập trung sửa đúng 1 thói quen cốt lõi qua 3 trận liên tiếp — kèm Học viện nhập môn 3 chủng tộc và thư viện B2GM chọn lọc cho người mới."
                : "Instead of drowning in raw charts, fix one core habit across 3 games with live pass/fail tracking — paired with a complete 3-race Beginner Academy and curated B2GM video library.",
            },
          ].map((card) => (
            <div
              key={card.title}
              className="rounded-2xl border border-slate-800/90 bg-[#0b1120]/90 p-5 transition hover:border-slate-700"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 ring-1 ring-slate-800">
                  {card.icon}
                </div>
                <span className="rounded-md bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-slate-400 ring-1 ring-slate-800">
                  {card.tag}
                </span>
              </div>
              <h3 className="mt-4 text-base font-extrabold text-white">{card.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{card.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* =================================================================== */}
      {/* QUICK PORTALS TO ACADEMY & 1-1 COACHING                             */}
      {/* =================================================================== */}
      <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Link
          to="/academy"
          className="group flex items-center justify-between gap-4 rounded-2xl border border-indigo-500/30 bg-gradient-to-r from-indigo-950/40 via-[#111827] to-[#0c1322] p-6 transition hover:border-indigo-400/60"
        >
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-300 uppercase">
              <BookOpen className="h-4 w-4" />
              {isVi ? "Học viện Nhập môn SC2 & B2GM" : "SC2 Academy & B2GM Library"}
            </div>
            <div className="text-lg font-extrabold text-white">
              {isVi
                ? "Mới làm quen StarCraft II? Bắt đầu từ luật chơi, 3 tộc & thư viện B2GM"
                : "New to StarCraft II? Learn fundamentals, all 3 races & top B2GM series"}
            </div>
            <p className="text-xs text-slate-400">
              {isVi
                ? "Gồm lộ trình ViBE B2GM 2027 (chuẩn Meta mới) & PiG B2GM 2023 kèm hướng dẫn kết hợp bài tập TZP.GG."
                : "Includes ViBE B2GM 2027 (current meta) & PiG B2GM 2023 paired with TZP.GG 3-game habits."}
            </p>
          </div>
          <ArrowRight className="h-5 w-5 shrink-0 text-indigo-400 transition-transform group-hover:translate-x-1" />
        </Link>

        <Link
          to="/coaching"
          className="group flex items-center justify-between gap-4 rounded-2xl border border-emerald-500/30 bg-gradient-to-r from-emerald-950/35 via-[#111827] to-[#0c1322] p-6 transition hover:border-emerald-400/60"
        >
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 uppercase">
              <Sparkles className="h-4 w-4" />
              {isVi ? "Không gian Tiến bộ & Coaching 1-1" : "Progression & 1-1 Coaching Space"}
            </div>
            <div className="text-lg font-extrabold text-white">
              {isVi
                ? "Theo dõi Top 3 lỗi gốc lặp lại qua 20 trận hoặc mời Coach 1-1"
                : "Track your Top 3 recurring habits over 20 games or invite a 1-1 Coach"}
            </div>
            <p className="text-xs text-slate-400">
              {isVi
                ? "Chia sẻ mã học viên cho huấn luyện viên và ghi chú trực tiếp theo từng mốc giây trong trận."
                : "Share your student code with a coach and collaborate with live timestamped replay notes."}
            </p>
          </div>
          <ArrowRight className="h-5 w-5 shrink-0 text-emerald-400 transition-transform group-hover:translate-x-1" />
        </Link>
      </section>
      {/* =================================================================== */}
      {/* FINAL CTA BANNER (Right above Footer)                               */}
      {/* =================================================================== */}
      <section className="relative overflow-hidden rounded-3xl border border-sky-500/35 bg-gradient-to-r from-sky-950/60 via-[#101930] to-indigo-950/60 p-7 text-center sm:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 left-1/2 h-56 w-96 -translate-x-1/2 rounded-full bg-sky-500/15 blur-3xl"
        />
        <div className="relative mx-auto max-w-2xl space-y-4">
          <h2 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
            {isVi
              ? "Đừng chỉ cày thêm hàng trăm trận vô định. Hãy biến 3 trận tiếp theo thành bước nhảy vọt thật sự."
              : "Don't just play more games. Make your next 3 games count."}
          </h2>
          <p className="text-sm text-slate-300">
            {isVi
              ? "Mở thử báo cáo mẫu không cần đăng nhập, hoặc thả ngay 1 file replay gần nhất để xem Macro & Micro Rank thật của bạn."
              : "Explore a real match report with zero sign-up, or drop your latest replay to see your true Macro & Micro ranks in seconds."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              to="/demo"
              className="group inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-5 py-3 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110"
            >
              <Sparkles className="h-4 w-4" />
              {isVi ? "Xem trận mẫu (Live Demo)" : "Try Live Demo Report"}
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </Link>

            {user ? (
              <Link
                to="/upload"
                className="inline-flex items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/15 px-5 py-3 text-sm font-bold text-sky-100 transition hover:bg-sky-500/25"
              >
                <UploadCloud className="h-4 w-4 text-sky-400" />
                {isVi ? "Thử ngay với 1 file Replay" : "Analyze Your Latest Replay"}
              </Link>
            ) : (
              <a
                href={bnetOAuthEnabled ? getBnetLoginUrl() : "/upload"}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0074E0] px-5 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition hover:bg-[#0086FF]"
              >
                <Shield className="h-4 w-4" />
                {isVi
                  ? "Đăng nhập Battle.net / Thử ngay với 1 file Replay"
                  : "Sign in with Battle.net / Try 1 Replay"}
              </a>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
