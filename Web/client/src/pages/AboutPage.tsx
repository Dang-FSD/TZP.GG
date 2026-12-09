import { Link } from "react-router-dom";
import {
  Briefcase,
  Code2,
  ExternalLink,
  Globe,
  Heart,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import { useAuth } from "../app/AuthContext";

const CREDITS = [
  {
    name: "SC2 Pulse",
    url: "https://sc2pulse.nephest.com/",
    categoryVi: "Dữ liệu Ladder & MMR",
    categoryEn: "Ladder & MMR Intelligence",
    descVi: "Cảm hứng về tra cứu MMR đa server/tộc theo thời gian thực và cung cấp API dữ liệu cộng đồng tuyệt vời.",
    descEn: "Inspiration for multi-region/race MMR tracking and generous community ladder APIs.",
  },
  {
    name: "SC2ReplayStats",
    url: "https://sc2replaystats.com/",
    categoryVi: "Phân tích Replay & Auto-Upload",
    categoryEn: "Replay Analytics & Auto-Upload",
    descVi: "Tiên phong chuẩn mực Spending Quotient (SQ), phân tích Supply Block và ứng dụng nền tự động đẩy replay.",
    descEn: "Pioneered Spending Quotient (SQ) dashboards, supply-block analysis, and automated replay sync.",
  },
  {
    name: "Drop.sc",
    url: "https://drop.sc/",
    categoryVi: "Chia sẻ Replay nhanh",
    categoryEn: "Instant Replay Sharing",
    descVi: "Truyền cảm hứng cho luồng chia sẻ link trận đấu gọn nhẹ `/r/:shareId` và tải file `.SC2Replay` an toàn.",
    descEn: "Inspired effortless replay share links (`/r/:shareId`) and frictionless `.SC2Replay` downloads.",
  },
  {
    name: "Spawning Tool",
    url: "https://lotv.spawningtool.com/",
    categoryVi: "Build Order & Archetype",
    categoryEn: "Build Orders & Archetypes",
    descVi: "Nguồn tham khảo chuẩn mực về mốc Build Order, phân loại lối đánh (Macro / Timing / All-in) cho cả 3 chủng tộc.",
    descEn: "Gold standard for build-order timings and opening archetype classification across all 3 races.",
  },
  {
    name: "Blizzard s2protocol",
    url: "https://github.com/Blizzard/s2protocol",
    categoryVi: "Mã nguồn mở Giải mã Replay",
    categoryEn: "Open-Source Replay Protocol",
    descVi: "Thư viện chính thức của Blizzard giúp cộng đồng giải mã chính xác định dạng nhị phân `.SC2Replay` qua từng bản vá.",
    descEn: "Official Blizzard library enabling accurate `.SC2Replay` binary decoding across every game patch.",
  },
  {
    name: "sc2reader & zephyrus",
    url: "https://github.com/ggtracker/sc2reader",
    categoryVi: "Hệ sinh thái Python SC2",
    categoryEn: "Python SC2 Ecosystem",
    descVi: "Nền tảng mã nguồn mở giúp trích xuất telemetry từng khung hình, sự kiện UnitDiedEvent và tài nguyên theo giây.",
    descEn: "Open-source Python foundation for frame-accurate telemetry, unit death coordinates, and economy series.",
  },
  {
    name: "ViBE (ViBElol)",
    url: "https://www.youtube.com/@ViBElol",
    categoryVi: "Triết lý Huấn luyện B2GM",
    categoryEn: "B2GM Coaching Philosophy",
    descVi: "Truyền cảm hứng sâu sắc cho triết lý kỷ luật Macro trước Micro và hệ thống mục tiêu từng bước trên TZP.GG.",
    descEn: "Deeply inspired TZP.GG's macro-first discipline and progressive rank benchmarks.",
  },
  {
    name: "PiG (PiG Coaching)",
    url: "https://www.youtube.com/@PiGCoaching",
    categoryVi: "Tư duy Chiến thuật & Coaching 1-1",
    categoryEn: "Strategic Mindset & 1-1 Coaching",
    descVi: "Truyền cảm hứng cho cách phân tích nguyên nhân gốc dễ hiểu, khích lệ và các bài tập 3 trận giàu tính thực chiến.",
    descEn: "Inspired constructive root-cause storytelling and actionable 3-game focused training drills.",
  },
];

export function AboutPage() {
  const { locale } = useAuth();
  const isVi = locale === "vi";

  return (
    <div className="space-y-8">
      {/* Author & Project Story */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-[#111930] via-[#0e1526] to-[#0a0f1c] p-6 sm:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-sky-500/15 blur-3xl"
        />

        <div className="relative grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-3 py-1 text-xs font-bold text-sky-300">
              <Terminal className="h-3.5 w-3.5" />
              {isVi ? "VỀ DỰ ÁN & TÁC GIẢ" : "ABOUT PROJECT & AUTHOR"}
            </div>
            <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">
              {isVi
                ? "Câu chuyện đằng sau TZP.GG"
                : "The Story Behind TZP.GG"}
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              {isVi
                ? "TZP.GG là một dự án độc lập được xây dựng từ hai niềm đam mê song song: tự rèn luyện leo rank StarCraft II một cách khoa học và thử thách bản thân với một hệ thống Full-Stack hoàn chỉnh (Python Binary Parsing + Multimodal AI + Node.js Real-Time WebSocket + React/ECharts + Electron Desktop App & Go Agent)."
                : "TZP.GG is an independent passion project born from two parallel goals: training systematically on the StarCraft II ladder and engineering a complete multi-runtime Full-Stack platform (Python Binary Parsing + Multimodal AI + Node.js WebSockets + React/ECharts + Electron Desktop & Go Agent)."}
            </p>
            <p className="text-sm leading-relaxed text-slate-400">
              {isVi
                ? "Mọi quyết định kỹ thuật — từ chuẩn đồng hồ 22.4 loops/s, công thức Overall = Avg(Macro, Micro), cơ chế chống lạm phát điểm ở trận chênh lệch, cho tới cam kết 100% Warden-Safe — đều xuất phát từ trải nghiệm thực tế của chính một người chơi ladder."
                : "Every engineering choice — from exact 22.4 loops/s timing, transparent Overall = Avg(Macro, Micro) scoring, and one-sided stomp protection to strict 100% Warden-Safe compliance — comes directly from real ladder experience."}
            </p>

            {/* Author Links (GitHub / Portfolio / Fiverr) */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href="https://github.com/Dang-FSD/TZP.GG"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-slate-200"
              >
                <Code2 className="h-4 w-4" />
                GitHub · Dang-FSD/TZP.GG
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href="https://github.com/Dang-FSD"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2.5 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25"
              >
                <Globe className="h-4 w-4 text-sky-400" />
                Portfolio
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href="https://www.fiverr.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
              >
                <Briefcase className="h-4 w-4 text-emerald-400" />
                Fiverr
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-950/75 p-5 lg:col-span-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-300 uppercase">
                <ShieldCheck className="h-4 w-4" />
                {isVi ? "Cam kết Cộng đồng" : "Community Principles"}
              </div>
              <ul className="space-y-2 text-xs leading-relaxed text-slate-300">
                <li>
                  •{" "}
                  {isVi
                    ? "100% Warden-Safe: không đọc bộ nhớ tiến trình SC2, không can thiệp trong trận."
                    : "100% Warden-Safe: zero process memory reads, strictly silent in-game."}
                </li>
                <li>
                  •{" "}
                  {isVi
                    ? "Minh bạch thuật toán: tách biệt số liệu định lượng và phần luận giải AI."
                    : "Transparent math: deterministic telemetry strictly separated from AI narrative."}
                </li>
                <li>
                  •{" "}
                  {isVi
                    ? "Song ngữ Việt / Anh chuẩn thuật ngữ StarCraft II."
                    : "Native Vietnamese / English coaching tailored to SC2 terminology."}
                </li>
              </ul>
            </div>

            <Link
              to="/demo"
              className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500/20 px-4 py-2.5 text-xs font-bold text-sky-300 ring-1 ring-sky-500/40 transition hover:bg-sky-500/30"
            >
              <Sparkles className="h-4 w-4" />
              {isVi ? "Trải nghiệm Trận mẫu (Demo)" : "Try Live Demo Report"}
            </Link>
          </div>
        </div>
      </section>

      {/* Credits & Acknowledgments */}
      <section className="rounded-3xl border border-slate-800 bg-[#111827] p-6 sm:p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-amber-300 uppercase">
              <Heart className="h-4 w-4 text-rose-400" />
              CREDITS &amp; ACKNOWLEDGMENTS
            </div>
            <h2 className="mt-1 text-2xl font-black text-white">
              {isVi
                ? "Lời cảm ơn tới Cộng đồng & Dự án Truyền cảm hứng"
                : "Standing on the Shoulders of the SC2 Community"}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {isVi
                ? "TZP.GG không thể hình thành nếu thiếu những nền tảng, dự án mã nguồn mở và nhà sáng tạo nội dung StarCraft II tuyệt vời dưới đây."
                : "TZP.GG wouldn't exist without these extraordinary StarCraft II platforms, open-source maintainers, and educators."}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CREDITS.map((item) => (
            <a
              key={item.name}
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#0b1220] p-4 transition hover:border-sky-500/50 hover:bg-[#0e172a]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-white group-hover:text-sky-300">
                    {item.name}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-sky-400" />
                </div>
                <div className="mt-1 text-[10px] font-bold tracking-wider text-sky-400/90 uppercase">
                  {isVi ? item.categoryVi : item.categoryEn}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">
                  {isVi ? item.descVi : item.descEn}
                </p>
              </div>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
