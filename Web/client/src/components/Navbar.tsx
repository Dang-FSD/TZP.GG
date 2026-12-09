import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  BarChart3,
  Globe,
  GraduationCap,
  Laptop,
  LogOut,
  Radar,
  Radio,
  Shield,
  Sparkles,
  UploadCloud,
  User,
} from "lucide-react";
import { useAuth } from "../app/AuthContext";

export function Navbar() {
  const { user, locale, setLocale, loginAsGuest, logout, bnetOAuthEnabled } = useAuth();
  const location = useLocation();
  const [showQuickLogin, setShowQuickLogin] = useState(false);
  const [charInput, setCharInput] = useState("");
  const [busy, setBusy] = useState(false);

  const isVi = locale === "vi";

  const handleQuickLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (charInput.trim().length < 2) return;
    setBusy(true);
    try {
      await loginAsGuest(charInput.trim());
      setShowQuickLogin(false);
      setCharInput("");
    } finally {
      setBusy(false);
    }
  };

  const navLinkClass = (path: string) =>
    `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition xl:px-3 xl:text-[13px] ${
      location.pathname === path
        ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30"
        : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
    }`;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#090d16]/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3 xl:gap-5">
          <Link to="/" className="flex shrink-0 items-center gap-2 whitespace-nowrap">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 via-indigo-500 to-purple-600 text-xs font-black tracking-tighter text-white shadow-lg shadow-sky-500/20">
              TZP
            </div>
            <span className="text-base font-extrabold tracking-tight text-white">
              TZP<span className="text-sky-400">.GG</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            <Link to="/" className={navLinkClass("/")}>
              <UploadCloud className="h-3.5 w-3.5 shrink-0" />
              {isVi ? "Upload" : "Upload"}
            </Link>
            <Link to="/profile" className={navLinkClass("/profile")}>
              <BarChart3 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              {isVi ? "Hồ sơ" : "Profile"}
            </Link>
            <Link to="/coaching" className={navLinkClass("/coaching")}>
              <GraduationCap className="h-3.5 w-3.5 shrink-0 text-purple-400" />
              Coaching
            </Link>
            <Link to="/live" className={navLinkClass("/live")}>
              <Radio className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              Live
            </Link>
            <Link to="/devices" className={navLinkClass("/devices")}>
              <Laptop className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              {isVi ? "Thiết bị" : "Devices"}
            </Link>
            <Link to="/scouting" className={navLinkClass("/scouting")}>
              <Radar className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              {isVi ? "Soi MMR" : "Scout"}
            </Link>
            <Link to="/demo" className={navLinkClass("/demo")}>
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              Demo
            </Link>
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          {/* Bilingual VI / EN Switcher */}
          <div className="inline-flex shrink-0 items-center rounded-lg border border-slate-800 bg-slate-900/90 p-0.5 text-xs font-semibold">
            <Globe className="mx-1.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <button
              type="button"
              onClick={() => setLocale("vi")}
              className={`rounded-md px-2 py-1 transition ${
                locale === "vi" ? "bg-sky-500 text-slate-950" : "text-slate-400 hover:text-white"
              }`}
            >
              VI
            </button>
            <button
              type="button"
              onClick={() => setLocale("en")}
              className={`rounded-md px-2 py-1 transition ${
                locale === "en" ? "bg-sky-500 text-slate-950" : "text-slate-400 hover:text-white"
              }`}
            >
              EN
            </button>
          </div>

          {user ? (
            <div className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-xs sm:text-sm">
              <Link to="/profile" className="inline-flex items-center gap-1.5 hover:text-sky-300">
                <User className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span className="max-w-[140px] truncate font-semibold text-slate-100">
                  {user.battleTag || user.sc2CharacterName}
                </span>
              </Link>
              <button
                type="button"
                onClick={logout}
                title={isVi ? "Đăng xuất" : "Sign out"}
                className="ml-0.5 shrink-0 text-slate-400 hover:text-rose-400"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex shrink-0 items-center gap-2">
              <a
                href="/api/v1/auth/bnet"
                onClick={(e) => {
                  if (!bnetOAuthEnabled) {
                    e.preventDefault();
                    setShowQuickLogin(true);
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0074E0] px-3 py-1.5 text-xs font-bold text-white shadow-md shadow-blue-600/25 transition hover:bg-[#0086FF]"
              >
                <Shield className="h-3.5 w-3.5 shrink-0" />
                {isVi ? "Battle.net" : "Battle.net"}
              </a>
              <button
                type="button"
                onClick={() => setShowQuickLogin(true)}
                className="hidden shrink-0 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-slate-500 hover:text-white sm:inline-block"
              >
                {isVi ? "Guest" : "Guest"}
              </button>
            </div>
          )}
        </div>
        </div>
      </header>

      {showQuickLogin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#111827] p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white">
              {isVi ? "Đăng nhập TZP.GG" : "Sign In to TZP.GG"}
            </h3>

            {/* Official Battle.net OAuth2 Primary Button (always prominently visible) */}
            <div className="mt-4 space-y-2">
              <a
                href="/api/v1/auth/bnet"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0074E0] px-4 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition hover:bg-[#0086FF]"
              >
                <Shield className="h-4 w-4" />
                {isVi ? "Đăng nhập với Battle.net" : "Sign in with Battle.net"}
              </a>
              {!bnetOAuthEnabled && (
                <p className="text-center text-[11px] text-amber-300/80">
                  {isVi
                    ? "Lưu ý dev: điền BNET_CLIENT_ID & BNET_CLIENT_SECRET trong Web/server/.env rồi restart server để kích hoạt OAuth2."
                    : "Dev note: configure BNET_CLIENT_ID & BNET_CLIENT_SECRET in Web/server/.env and restart server to activate OAuth2."}
                </p>
              )}
            </div>

            <div className="my-4 flex items-center gap-3 text-[11px] font-bold text-slate-500 uppercase">
              <div className="h-px flex-1 bg-slate-800" />
              <span>{isVi ? "Hoặc dùng thử nhanh (Guest)" : "Or Quick Guest Trial"}</span>
              <div className="h-px flex-1 bg-slate-800" />
            </div>

            <p className="text-xs text-slate-400">
              {isVi
                ? "Nhập tên nhân vật StarCraft II của bạn để tự nhận diện góc nhìn (POV), xem thống kê tài khoản và theo dõi bài tập 3 trận."
                : "Enter your StarCraft II character name for automatic POV detection, profile stats, and Next 3 Games Drill tracking."}
            </p>
            <form onSubmit={handleQuickLogin} className="mt-3 space-y-4">
              <input
                type="text"
                required
                minLength={2}
                maxLength={32}
                value={charInput}
                onChange={(e) => setCharInput(e.target.value)}
                placeholder={isVi ? "VD: TLOU, Maru, KuroSC2..." : "e.g. TLOU, Maru, KuroSC2..."}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickLogin(false)}
                  className="rounded-lg px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
                >
                  {isVi ? "Hủy" : "Cancel"}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-sky-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  {busy ? "..." : isVi ? "Bắt đầu ngay" : "Continue"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
