import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Award,
  Briefcase,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Heart,
  Instagram,
  Mail,
  MessageCircle,
  MessageSquareHeart,
  Share2,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import { useAuth } from "../app/AuthContext";
import { SITE_LINKS } from "../config/siteLinks";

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
    descVi: "Truyền cảm hứng cho luồng chia sẻ link trận đấu gọn nhẹ và tải file .SC2Replay an toàn.",
    descEn: "Inspired effortless replay share links and frictionless .SC2Replay downloads.",
  },
  {
    name: "Spawning Tool",
    url: "https://lotv.spawningtool.com/",
    categoryVi: "Build Order & Lối đánh",
    categoryEn: "Build Orders & Openers",
    descVi: "Nguồn tham khảo chuẩn mực về mốc Build Order và các lối đánh đặc trưng cho cả 3 chủng tộc.",
    descEn: "Gold standard for build-order timings and opening styles across all 3 races.",
  },
  {
    name: "Blizzard s2protocol",
    url: "https://github.com/Blizzard/s2protocol",
    categoryVi: "Giải mã Replay cộng đồng",
    categoryEn: "Open-Source Replay Protocol",
    descVi: "Thư viện chính thức của Blizzard giúp cộng đồng đọc chính xác dữ liệu từ file .SC2Replay qua mọi bản vá.",
    descEn: "Official Blizzard library enabling accurate .SC2Replay decoding across every game patch.",
  },
  {
    name: "sc2reader & zephyrus",
    url: "https://github.com/ggtracker/sc2reader",
    categoryVi: "Hệ sinh thái SC2 mã nguồn mở",
    categoryEn: "Open-Source SC2 Ecosystem",
    descVi: "Nền tảng mã nguồn mở quý giá giúp trích xuất chính xác từng mốc tài nguyên, giao tranh và tọa độ trận đấu.",
    descEn: "Open-source foundation powering accurate economy timelines, unit losses, and battle coordinates.",
  },
  {
    name: "ViBE (ViBElol)",
    url: "https://www.youtube.com/@ViBElol",
    categoryVi: "Triết lý Huấn luyện B2GM",
    categoryEn: "B2GM Coaching Philosophy",
    descVi: "Truyền cảm hứng sâu sắc cho triết lý kỷ luật Macro trước Micro và lộ trình mục tiêu từng bậc rank.",
    descEn: "Deeply inspired TZP.GG's macro-first discipline and progressive rank benchmarks.",
  },
  {
    name: "PiG (PiG Coaching)",
    url: "https://www.youtube.com/@PiGCoaching",
    categoryVi: "Tư duy Chiến thuật & Coaching 1-1",
    categoryEn: "Strategic Mindset & 1-1 Coaching",
    descVi: "Truyền cảm hứng cho cách phân tích nguyên nhân gốc dễ hiểu, khích lệ và các bài tập 3 trận thực chiến.",
    descEn: "Inspired constructive root-cause storytelling and actionable 3-game focused training drills.",
  },
];

export function AboutPage() {
  const { locale } = useAuth();
  const location = useLocation();
  const isVi = locale === "vi";
  const [copiedKey, setCopiedKey] = useState<"email" | "discord" | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  // The shipped Discord invite is still a placeholder — never render a dead link.
  const showDiscord =
    !SITE_LINKS.discord.includes("your-invite") &&
    !SITE_LINKS.discord.includes("your-") &&
    !SITE_LINKS.discord.includes("placeholder");

  const showToast = (message: string, ttlMs = 5000) => {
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
    };
  }, []);

  // `key` is included so clicking "/about#contact" again from the same page
  // re-scrolls instead of silently doing nothing.
  useEffect(() => {
    if (location.hash !== "#contact") return;
    const raf = window.requestAnimationFrame(() => {
      document.getElementById("contact")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [location.hash, location.key]);

  const handleCopy = async (key: "email" | "discord", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
        copiedTimerRef.current = null;
      }, 2200);
    } catch {
      showToast(
        isVi
          ? "Trình duyệt chặn clipboard — hãy chọn và sao chép thủ công."
          : "Clipboard access was blocked — please select and copy manually.",
      );
    }
  };

  return (
    <div className="space-y-8">
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 max-w-sm rounded-xl border border-amber-500/40 bg-amber-950/95 px-4 py-3 text-xs font-semibold text-amber-100 shadow-2xl backdrop-blur">
          {toast}
        </div>
      )}
      {/* =================================================================== */}
      {/* 1. CALLING GRANDMASTERS, COACHES & HIGH-MMR VETERANS (#contact)     */}
      {/* =================================================================== */}
      <section
        id="contact"
        className="relative overflow-hidden rounded-3xl border border-amber-500/40 bg-gradient-to-br from-amber-950/35 via-[#131a2e] to-[#0b1120] p-6 sm:p-10"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-20 h-72 w-72 rounded-full bg-amber-500/15 blur-3xl"
        />

        <div className="relative space-y-5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-black text-amber-200 uppercase">
            <Award className="h-3.5 w-3.5 text-amber-400" />
            {isVi
              ? "LỜI MỜI GRANDMASTER, MASTER & COACH STARCRAFT II"
              : "CALLING GRANDMASTERS, COACHES & HIGH-MMR VETERANS"}
          </div>

          <h1 className="max-w-3xl text-2xl font-black tracking-tight text-white sm:text-4xl">
            {isVi
              ? "Cùng chung tay tinh chỉnh hệ thống chấm điểm chuẩn Meta SC2 thực tế!"
              : "Help us tune TZP.GG's benchmarks to match real high-level SC2 meta!"}
          </h1>

          <p className="max-w-3xl text-sm leading-relaxed text-slate-200 sm:text-base">
            {isVi
              ? "TZP.GG là một dự án cộng đồng mở đang trong giai đoạn hoàn thiện công thức chấm điểm kỹ năng: từ ngưỡng Macro/Micro từng bậc rank, cách nhận diện các bài đánh dị / off-meta cho tới chuẩn mục tiêu theo từng kèo đấu (TvZ, ZvP, PvT...). Nếu bạn là Grandmaster, Master, Coach 1-1 — hoặc đơn giản là người chơi đam mê muốn đóng góp dịch ngôn ngữ & góp ý — hãy nhắn tin trực tiếp cho mình!"
              : "TZP.GG is an open community project actively refining how we grade gameplay: Macro/Micro rank thresholds, off-meta build recognition, and matchup-specific targets across Terran, Zerg, and Protoss. If you're a Grandmaster, Master, SC2 Coach — or want to help translate another language — we'd love to hear from you directly!"}
          </p>

          <div className="rounded-xl border border-amber-400/25 bg-slate-950/60 px-4 py-3 text-xs text-amber-100/95">
            <strong className="text-amber-300">
              {isVi ? "Vinh danh đóng góp: " : "Advisory & Credits Recognition: "}
            </strong>
            {isVi
              ? "Mọi cao thủ, Coach và cộng tác viên góp ý hoàn thiện thuật toán hoặc bản dịch sẽ được ghi nhận trang trọng (kèm link kênh YouTube / Twitch / Coaching) ngay trong mục Advisory & Credits bên dưới."
              : "Every GM, Master, Coach, or translator who helps refine our scoring logic or localizations will be credited prominently (with your YouTube, Twitch, or Coaching link) in our Advisory & Credits section below."}
          </div>

          {/* Direct Contact Buttons + One-Click Copy */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <a
              href={`mailto:${SITE_LINKS.email}?subject=${encodeURIComponent("TZP.GG Feedback / GM Advisory")}`}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-black text-slate-950 shadow-md shadow-amber-500/20 transition hover:bg-amber-300"
            >
              <Mail className="h-4 w-4" />
              Email (Gmail)
            </a>
            <button
              type="button"
              onClick={() => void handleCopy("email", SITE_LINKS.email)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3 py-2.5 font-mono-tabular text-xs font-semibold text-slate-200 transition hover:border-amber-500/50 hover:text-white"
            >
              {copiedKey === "email" ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-slate-400" />
              )}
              {copiedKey === "email" ? (isVi ? "Đã chép Email!" : "Copied Email!") : SITE_LINKS.email}
            </button>

            {showDiscord && (
              <>
                <a
                  href={SITE_LINKS.discord}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#5865F2] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#6875F5]"
                >
                  <MessageCircle className="h-4 w-4" />
                  Discord
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopy("discord", SITE_LINKS.discordHandle)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3 py-2.5 font-mono-tabular text-xs font-semibold text-slate-200 transition hover:border-indigo-400/60 hover:text-white"
                >
                  {copiedKey === "discord" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-slate-400" />
                  )}
                  {copiedKey === "discord"
                    ? isVi
                      ? "Đã chép Discord!"
                      : "Copied Handle!"
                    : `@${SITE_LINKS.discordHandle}`}
                </button>
              </>
            )}

            <a
              href={SITE_LINKS.reddit}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3.5 py-2.5 text-xs font-bold text-slate-200 transition hover:border-orange-400/60 hover:text-white"
            >
              <Share2 className="h-3.5 w-3.5 text-orange-400" />
              Reddit
            </a>

            <a
              href={SITE_LINKS.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3.5 py-2.5 text-xs font-bold text-slate-200 transition hover:border-pink-400/60 hover:text-white"
            >
              <Instagram className="h-3.5 w-3.5 text-pink-400" />
              Instagram
            </a>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 2. AUTHOR STORY (Warm, Relatable Gamer Story)                       */}
      {/* =================================================================== */}
      <section className="rounded-3xl border border-slate-800 bg-gradient-to-br from-[#111930] via-[#0e1526] to-[#0a0f1c] p-6 sm:p-9">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-3 py-1 text-xs font-bold text-sky-300">
              <MessageSquareHeart className="h-3.5 w-3.5" />
              {isVi ? "CÂU CHUYỆN TÁC GIẢ" : "OUR STORY"}
            </div>
            <h2 className="text-2xl font-black tracking-tight text-white">
              {isVi
                ? "Từ một người chơi ladder muốn leo rank sạch hơn, tới công cụ dành cho cả cộng đồng"
                : "Built by a ladder player who just wanted clearer replay reviews"}
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              {isVi
                ? "Mình là một người chơi StarCraft II bình thường giống như bạn — thích cảm giác đánh ladder mỗi tối, nhưng rất hay xem lại replay mà vẫn không chắc mình thực sự thua vì Macro chậm, quên đẻ dân, hay thua vì góc dàn quân giao tranh. Những công cụ có sẵn cho rất nhiều con số, nhưng ít khi chỉ ra đúng 1 thói quen cần tập trong 3 trận tới."
                : "I'm a StarCraft II ladder player just like you — loving evening 1v1 sessions, yet often watching my own replays unsure whether I lost because of a minute-2 macro slip or a bad fight angle at minute 8. Existing replay sites gave tons of numbers, but rarely told me the single habit to practice in my next 3 games."}
            </p>
            <p className="text-sm leading-relaxed text-slate-400">
              {isVi
                ? "Thế là mình bắt tay tự làm TZP.GG: vừa để tự rèn luyện nghiêm túc cho chính mình trên cả 3 chủng tộc Terran, Zerg, Protoss, vừa tạo một cánh cửa thân thiện (kèm Học viện nhập môn & B2GM) giúp những bạn mới dễ dàng bước vào thế giới RTS tuyệt vời nhất mọi thời đại này."
                : "So I started building TZP.GG: first as a personal training companion to track my own Terran, Zerg, and Protoss progress honestly, and now as an open community hub with a Beginner Academy & B2GM guide to welcome more players into the greatest RTS ever made."}
            </p>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-950/75 p-5 lg:col-span-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-300 uppercase">
                <ShieldCheck className="h-4 w-4" />
                {isVi ? "Lời hứa với người chơi" : "Our Promise to Players"}
              </div>
              <ul className="space-y-2 text-xs leading-relaxed text-slate-300">
                <li>
                  •{" "}
                  {isVi
                    ? "100% Warden-Safe: không đọc bộ nhớ game, không vẽ overlay trong trận."
                    : "100% Warden-Safe: never reads game memory, zero in-game overlays."}
                </li>
                <li>
                  •{" "}
                  {isVi
                    ? "Khách quan & khích lệ: khen đúng điểm sáng, chỉ rõ lỗi gốc để sửa."
                    : "Honest & encouraging: celebrates real strengths while spotlighting fixable habits."}
                </li>
                <li>
                  •{" "}
                  {isVi
                    ? "Dự án cộng đồng mở, liên tục cập nhật theo góp ý thực tế của người chơi."
                    : "Open community project actively improved from real player & coach feedback."}
                </li>
              </ul>
            </div>

            <Link
              to="/demo"
              className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500/20 px-4 py-2.5 text-xs font-bold text-sky-300 ring-1 ring-sky-500/40 transition hover:bg-sky-500/30"
            >
              <Sparkles className="h-4 w-4" />
              {isVi ? "Xem thử Trận mẫu (Demo)" : "Explore Live Demo Report"}
            </Link>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 3. ADVISORY, CREDITS & ACKNOWLEDGMENTS                              */}
      {/* =================================================================== */}
      <section className="rounded-3xl border border-slate-800 bg-[#111827] p-6 sm:p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-amber-300 uppercase">
              <Heart className="h-4 w-4 text-rose-400" />
              ADVISORY, CREDITS &amp; ACKNOWLEDGMENTS
            </div>
            <h2 className="mt-1 text-2xl font-black text-white">
              {isVi
                ? "Lời cảm ơn tới Cộng đồng & Dự án Truyền cảm hứng"
                : "Standing on the Shoulders of the SC2 Community"}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {isVi
                ? "TZP.GG không thể hình thành nếu thiếu những nền tảng, tác giả mã nguồn mở và huấn luyện viên StarCraft II tuyệt vời dưới đây."
                : "TZP.GG wouldn't exist without these extraordinary StarCraft II platforms, open-source maintainers, and coaches."}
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

      {/* =================================================================== */}
      {/* 4. FOR DEVELOPERS & CLIENTS (Cleanly separated from Gamer copy)     */}
      {/* =================================================================== */}
      <section className="rounded-3xl border border-slate-800/90 bg-[#0b1120] p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-400 uppercase">
              <Terminal className="h-3.5 w-3.5 text-sky-400" />
              {isVi ? "Dành cho Lập trình viên & Khách hàng" : "For Developers & Clients"}
            </div>
            <h3 className="text-lg font-extrabold text-white">
              {isVi ? "Kiến trúc mã nguồn mở & Liên hệ hợp tác" : "Open-Source Architecture & Collaboration"}
            </h3>
            <p className="text-xs leading-relaxed text-slate-400">
              {isVi
                ? "Quan tâm đến cách TZP.GG được xây dựng hoặc muốn hợp tác phát triển sản phẩm Web / Desktop / AI? Toàn bộ kiến trúc gồm Python FastAPI replay parser + Pillow 2D vision + Gemini Multimodal, Node.js/Express/Socket.io + MongoDB, React/TypeScript/ECharts, Electron Desktop App và Go Systray Agent đều được công khai trên GitHub."
                : "Curious about how TZP.GG works under the hood or looking to collaborate on a Full-Stack / AI / Desktop project? The full monorepo — Python FastAPI replay parser, Pillow 2D rendering, Gemini Multimodal structured output, Node.js/Socket.io + MongoDB, React/TypeScript/ECharts, Electron Desktop App, and Go Systray Agent — is open on GitHub."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={SITE_LINKS.github}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-slate-200"
            >
              <Code2 className="h-4 w-4" />
              GitHub
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={SITE_LINKS.portfolio}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2.5 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25"
            >
              <Globe className="h-4 w-4 text-sky-400" />
              Portfolio
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href={SITE_LINKS.fiverr}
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
      </section>
    </div>
  );
}
