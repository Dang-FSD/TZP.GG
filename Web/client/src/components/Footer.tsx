import { Link } from "react-router-dom";
import { BookOpen, GraduationCap, HeartHandshake, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth } from "../app/AuthContext";

export function Footer() {
  const { locale } = useAuth();
  const isVi = locale === "vi";

  return (
    <footer className="mt-16 border-t border-slate-800/80 bg-[#070b13]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-sky-500 via-indigo-500 to-purple-600 text-[11px] font-black text-white">
                TZP
              </div>
              <span className="text-base font-extrabold tracking-tight text-white">
                TZP<span className="text-sky-400">.GG</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                <ShieldCheck className="h-3 w-3" />
                100% Warden-Safe
              </span>
            </div>
            <p className="max-w-md text-xs text-slate-400">
              {isVi
                ? "Nền tảng phân tích .SC2Replay định lượng & AI Coach dành cho cộng đồng StarCraft II. Dự án cộng đồng độc lập, không trực thuộc Blizzard Entertainment."
                : "Deterministic .SC2Replay analytics & Multimodal AI Coach for StarCraft II. Independent community project — not affiliated with Blizzard Entertainment."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-slate-300">
            <Link to="/academy" className="inline-flex items-center gap-1.5 hover:text-sky-300">
              <BookOpen className="h-3.5 w-3.5 text-sky-400" />
              {isVi ? "Học viện SC2 & B2GM" : "SC2 Academy & B2GM"}
            </Link>
            <Link to="/demo" className="inline-flex items-center gap-1.5 hover:text-emerald-300">
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              {isVi ? "Trận mẫu (Demo)" : "Live Demo"}
            </Link>
            <Link to="/coaching" className="inline-flex items-center gap-1.5 hover:text-purple-300">
              <GraduationCap className="h-3.5 w-3.5 text-purple-400" />
              Coaching 1-1
            </Link>
            <Link to="/about" className="inline-flex items-center gap-1.5 hover:text-amber-300">
              <HeartHandshake className="h-3.5 w-3.5 text-amber-400" />
              {isVi ? "Giới thiệu & Credits" : "About & Credits"}
            </Link>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-4 text-[11px] text-slate-500">
          <span>
            © {new Date().getFullYear()} TZP.GG ·{" "}
            {isVi
              ? "Dự án mã nguồn mở — Đang trong giai đoạn phát triển tích cực (Active Development)"
              : "Open-Source Project — Currently under Active Development (Beta)"}
          </span>
          <span>
            {isVi
              ? "Tuân thủ tuyệt đối Warden-Safe · Không đọc bộ nhớ game · Không overlay trong trận"
              : "Strictly Warden-Safe · Zero process memory reading · Zero in-game overlays"}
          </span>
        </div>
      </div>
    </footer>
  );
}
