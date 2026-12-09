import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Cpu,
  Crosshair,
  Layers,
  Radio,
  Shield,
  ShieldCheck,
  Sparkles,
  Target,
  UploadCloud,
} from "lucide-react";
import { useAuth } from "../app/AuthContext";
import { Sc2RankBadge } from "../components/rank/Sc2RankBadge";

export function LandingPage() {
  const { user, locale, bnetOAuthEnabled } = useAuth();
  const isVi = locale === "vi";

  return (
    <div className="space-y-16 pb-8">
      {/* =================================================================== */}
      {/* HERO SECTION — Awwwards-Inspired Dark Esports Glassmorphism         */}
      {/* =================================================================== */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800/90 bg-[#0b1120] p-6 sm:p-10 lg:p-12">
        {/* Subtle Ambient Glow & Tactical Hairline Grid (Pure CSS, Zero Heavy Libs) */}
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
          {/* Left Editorial Pitch */}
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/10 px-3 py-1 text-[11px] font-bold tracking-wide text-sky-300 uppercase">
                <Sparkles className="h-3.5 w-3.5" />
                {isVi ? "StarCraft II AI Coach · Schema v2.0" : "StarCraft II AI Coach · Schema v2.0"}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                100% Warden-Safe
              </span>
            </div>

            <h1 className="text-3xl leading-[1.12] font-black tracking-tight text-white sm:text-5xl">
              {isVi ? (
                <>
                  Mổ băng{" "}
                  <span className="bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-400 bg-clip-text text-transparent">
                    .SC2Replay
                  </span>{" "}
                  bằng AI Coach định lượng &amp; Theo dõi leo rank thời gian thực.
                </>
              ) : (
                <>
                  Decode{" "}
                  <span className="bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-400 bg-clip-text text-transparent">
                    .SC2Replay
                  </span>{" "}
                  with Quantitative AI Coaching &amp; Real-Time Ladder Progression.
                </>
              )}
            </h1>

            <p className="max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
              {isVi
                ? "Tách bạch 100% toán học chuẩn Faster (22.4 loops/s) khỏi AI luận giải: chấm độc lập Macro & Micro Rank, truy vết chuỗi lỗi gốc từ phút 01:30, vẽ bản đồ giao tranh 2D và khóa đúng 1 bài tập mục tiêu qua 3 trận liên tiếp."
                : "100% deterministic Faster-speed math (22.4 loops/s) paired with Multimodal Gemini Vision: independent Macro & Micro ranks, root-cause snowball tracing, 2D engagement minimaps, and one focused 3-game drill."}
            </p>

            {/* Primary Dual CTAs */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/demo"
                className="group inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-5 py-3 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110"
              >
                <Sparkles className="h-4 w-4" />
                {isVi ? "Xem trận mẫu (Live Demo)" : "Explore Live Demo"}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>

              {user ? (
                <Link
                  to="/profile"
                  className="inline-flex items-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/15 px-5 py-3 text-sm font-bold text-sky-200 transition hover:bg-sky-500/25 hover:text-white"
                >
                  <Activity className="h-4 w-4 text-sky-400" />
                  {isVi ? "Mở Dashboard Hồ sơ" : "Open Player Dashboard"}
                </Link>
              ) : (
                <a
                  href={bnetOAuthEnabled ? "/api/v1/auth/bnet" : "/upload"}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0074E0] px-5 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition hover:bg-[#0086FF]"
                >
                  <Shield className="h-4 w-4" />
                  {isVi ? "Đăng nhập Battle.net / Dashboard" : "Sign in with Battle.net"}
                </a>
              )}

              <Link
                to="/upload"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-3 text-xs font-bold text-slate-300 transition hover:border-slate-500 hover:text-white"
              >
                <UploadCloud className="h-4 w-4 text-sky-400" />
                {isVi ? "Upload Replay ngay" : "Upload Replay"}
              </Link>
            </div>

            {/* Key Trust Numbers */}
            <div className="grid max-w-xl grid-cols-3 gap-4 border-t border-slate-800/80 pt-5">
              <div>
                <div className="font-mono-tabular text-lg font-black text-white">22.4/s</div>
                <div className="text-[11px] text-slate-400">
                  {isVi ? "Chuẩn Faster tuyệt đối" : "Exact Faster loop clock"}
                </div>
              </div>
              <div>
                <div className="font-mono-tabular text-lg font-black text-sky-300">US · EU · KR</div>
                <div className="text-[11px] text-slate-400">
                  {isVi ? "Đa server & 3 tộc T/Z/P" : "Multi-region & 3 races"}
                </div>
              </div>
              <div>
                <div className="font-mono-tabular text-lg font-black text-emerald-300">0 Token</div>
                <div className="text-[11px] text-slate-400">
                  {isVi ? "Định lượng 3 bậc Rank" : "Deterministic 3-way ranks"}
                </div>
              </div>
            </div>
          </div>

          {/* Right Live Visual Showcase — 3 SC2 Rank Badges + Simulated Root-Cause Chain */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-700/70 bg-slate-950/75 p-5 shadow-2xl shadow-black/60 backdrop-blur-xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <div className="text-[10px] font-bold tracking-widest text-sky-400 uppercase">
                    {isVi ? "MÔ PHỎNG BÁO CÁO TRẬN ĐẤU" : "LIVE REPORT PREVIEW"}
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

              {/* Simulated Root-Cause Snowball Trace */}
              <div className="mt-4 space-y-2">
                <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  {isVi ? "Chuỗi truy vết nguyên nhân gốc" : "Root-Cause Snowball Trace"}
                </div>
                <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/25 bg-amber-950/20 px-3 py-2 text-xs">
                  <span className="font-mono-tabular rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                    F1 · 01:29
                  </span>
                  <span className="truncate text-slate-200">
                    {isVi ? "Nhịp nghỉ đẻ SCV 48s → hụt 5 dân ở 05:00" : "48s SCV pause → -5 workers at 05:00"}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-3 py-2 text-xs">
                  <span className="font-mono-tabular rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-black text-emerald-300">
                    E1 · 04:43
                  </span>
                  <span className="truncate text-slate-200">
                    {isVi ? "2D Minimap: Góc flank Reaper trade 1.5x" : "2D Minimap: Clean flank 1.5x trade"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-sky-500/30 bg-sky-950/25 px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-sky-300">
                    <Target className="h-3.5 w-3.5" />
                    {isVi ? "Active Drill (3 trận):" : "Active Drill (3 games):"}
                  </span>
                  <span className="font-mono-tabular font-bold text-white">SCV @ 05:00 &gt;= 36</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 3-STEP WORKFLOW                                                     */}
      {/* =================================================================== */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-bold tracking-widest text-sky-400 uppercase">
              {isVi ? "QUY TRÌNH LUYỆN TẬP KHÉP KÍN" : "CLOSED-LOOP IMPROVEMENT WORKFLOW"}
            </div>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">
              {isVi ? "3 bước biến mỗi trận Ladder thành tiến bộ thật" : "3 steps from every ladder game to measurable rank gains"}
            </h2>
          </div>
          <Link
            to="/academy"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-300 hover:text-sky-200"
          >
            {isVi ? "Mới chơi StarCraft II? Vào Học viện SC2" : "New to StarCraft II? Visit SC2 Academy"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {[
            {
              step: "01",
              icon: <UploadCloud className="h-5 w-5 text-sky-400" />,
              accent: "border-sky-500/30 hover:border-sky-400/60",
              title: isVi ? "Đánh xong trận — Tự động đồng bộ" : "Finish a Match — Auto Sync",
              desc: isVi
                ? "Kéo-thả file .SC2Replay trên Web hoặc để TZP.GG Desktop App tự phát hiện thư mục Replay (kể cả OneDrive) và tải lên ngay sau màn hình điểm."
                : "Drop a .SC2Replay on the web or let TZP.GG Desktop watch your Documents/OneDrive Replay folders and upload automatically post-game.",
            },
            {
              step: "02",
              icon: <Crosshair className="h-5 w-5 text-purple-400" />,
              accent: "border-purple-500/30 hover:border-purple-400/60",
              title: isVi ? "Bóc tách lỗi gốc & Bản đồ 2D" : "Root-Cause & 2D Minimap AI",
              desc: isVi
                ? "Tách riêng Macro/Micro Rank theo đúng Archetype, chống lạm phát điểm ở trận chênh lệch, vẽ ảnh 2D giao tranh lớn và gọi Gemini Vision phân tích góc dàn quân."
                : "Computes archetype-aware Macro/Micro ranks with one-sided stomp protection, renders 2D engagement minimaps, and delivers Gemini Vision critique.",
            },
            {
              step: "03",
              icon: <Target className="h-5 w-5 text-emerald-400" />,
              accent: "border-emerald-500/30 hover:border-emerald-400/60",
              title: isVi ? "Khóa 1 bài tập qua 3 trận tiếp theo" : "Track 1 Drill Across 3 Games",
              desc: isVi
                ? "Không còn ngợp số liệu: tập trung sửa đúng 1 thói quen cốt lõi (Supply Block, nhịp Worker, SQ) với thẻ Active Drill tự chấm Đạt/Chưa đạt theo thời gian thực."
                : "Zero stat overload: lock in one measurable habit (supply blocks, worker pace, SQ) tracked automatically across your next 3 ladder matches.",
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
      {/* UNDER THE HOOD — Technical Architecture Showcase (Portfolio Grade)  */}
      {/* =================================================================== */}
      <section className="rounded-3xl border border-slate-800/90 bg-gradient-to-b from-[#0e1526] to-[#0a0f1c] p-6 sm:p-10">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-bold tracking-widest text-emerald-400 uppercase">
              UNDER THE HOOD · ENGINEERING ARCHITECTURE
            </div>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">
              {isVi ? "4 Trụ cột Kỹ thuật đằng sau TZP.GG" : "4 Technical Pillars Powering TZP.GG"}
            </h2>
          </div>
          <Link
            to="/about"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-sky-500/50 hover:text-white"
          >
            {isVi ? "Xem câu chuyện tác giả & Credits" : "Read Author Story & Credits"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[
            {
              icon: <Cpu className="h-5 w-5 text-sky-400" />,
              tag: "Python 3.12 · FastAPI · uv",
              title: isVi ? "Python Binary Replay Parser 3 Tầng" : "3-Tier Python Binary Replay Parser",
              body: isVi
                ? "Fallback tự động zephyrus → sc2reader → s2protocol kèm auto-patcher cho bản vá SC2 mới. Chuẩn hóa 100% đồng hồ Faster 22.4 loops/s và làm mượt APM đầu trận."
                : "Automatic zephyrus → sc2reader → s2protocol fallback with protocol auto-patching, strict 22.4 loops/s Faster timing, and early APM spike smoothing.",
            },
            {
              icon: <Layers className="h-5 w-5 text-purple-400" />,
              tag: "Pillow PNG · Gemini Multimodal",
              title: isVi
                ? "Deterministic 3-Layer + Gemini Structured Output"
                : "Deterministic 3-Layer + Gemini Multimodal",
              body: isVi
                ? "Nén telemetry thành JSON gọn nhẹ kèm ảnh PNG 2D Minimap 512×512 gửi Gemini; Post-Validator xác minh mọi timestamp <= thời lượng trận và khóa lệch điểm ±5."
                : "Compresses telemetry into compact 3-layer JSON + 512×512 2D engagement PNGs; deterministic Post-Validator clamps timestamps and locks Verdict scores within ±5.",
            },
            {
              icon: <Radio className="h-5 w-5 text-emerald-400" />,
              tag: "Socket.io · Electron · Go DPAPI",
              title: isVi
                ? "Real-Time WebSocket & Desktop App Warden-Safe"
                : "Real-Time WebSocket & Warden-Safe Desktop",
              body: isVi
                ? "Đồng bộ Live Hub, ghi chú Coaching thời gian thực và biểu đồ tiến bộ không cần F5. Poller localhost:6119 im lặng tuyệt đối khi vào trận và mở thẳng .SC2Replay trong SC2."
                : "Zero-reload Socket.io updates for Live Hub, collaborative coaching notes, and progression stats. Warden-safe localhost:6119 poller & direct SC2 replay launcher.",
            },
            {
              icon: <Activity className="h-5 w-5 text-amber-400" />,
              tag: "React · ECharts · MongoDB · Blizzard API",
              title: isVi
                ? "Apache ECharts Telemetry & Đa Server Battle.net"
                : "Apache ECharts Telemetry & Multi-Region Sync",
              body: isVi
                ? "Đồ thị tương tác đồng bộ trục giây với vùng Supply Block, tách biệt dữ liệu matches/user_matches theo SHA-256 và tự đồng bộ US / EU / KR cùng 3 chủng tộc T / Z / P."
                : "Interactive axis-linked ECharts telemetry with supply-block shading, SHA-256 deduplicated storage, and automated US/EU/KR + Terran/Zerg/Protoss ladder sync.",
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
                <span className="font-mono-tabular rounded-md bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-slate-400 ring-1 ring-slate-800">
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
      {/* QUICK PORTAL TO ACADEMY & COACHING                                  */}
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
                : "New to StarCraft II? Master fundamentals, 3 races & B2GM playlists"}
            </div>
            <p className="text-xs text-slate-400">
              {isVi
                ? "Gồm lộ trình ViBE B2GM 2027 (chuẩn Meta mới) & PiG B2GM 2023 kèm hướng dẫn kết hợp TZP.GG."
                : "Features ViBE B2GM 2027 (current meta) & PiG B2GM 2023 paired with TZP.GG Active Drills."}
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
                : "Track Top 3 recurring habits across 20 games or invite a 1-1 Coach"}
            </div>
            <p className="text-xs text-slate-400">
              {isVi
                ? "Chia sẻ mã COACH-XXXXXX cho huấn luyện viên và ghi chú trực tiếp theo mốc giây thời gian thực."
                : "Share a COACH-XXXXXX invite code and collaborate with real-time timestamped notes."}
            </p>
          </div>
          <ArrowRight className="h-5 w-5 shrink-0 text-emerald-400 transition-transform group-hover:translate-x-1" />
        </Link>
      </section>
    </div>
  );
}
