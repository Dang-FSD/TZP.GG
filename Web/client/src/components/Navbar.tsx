import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  Download,
  Globe,
  GraduationCap,
  HeartHandshake,
  Home,
  Laptop,
  LogOut,
  Menu,
  Radar,
  Radio,
  Shield,
  Sparkles,
  UploadCloud,
  User,
  X,
} from "lucide-react";
import { useAuth } from "../app/AuthContext";
import { useI18n } from "../i18n";
import { COMING_SOON_LANGUAGES, SUPPORTED_LANGUAGES } from "../i18n/languages";
import { getBnetLoginUrl } from "../lib/api";

const INVITE_STORAGE_KEY = "tzp_invite_code";

function readStoredInviteCode(): string {
  try {
    return (localStorage.getItem(INVITE_STORAGE_KEY) || "").trim().toUpperCase();
  } catch {
    return "";
  }
}

function buildBnetHref(inviteCode: string): string {
  const base = getBnetLoginUrl();
  const clean = inviteCode.trim().toUpperCase();
  return clean ? `${base}?invite=${encodeURIComponent(clean)}` : base;
}

function getRedeemInviteUrl(): string {
  return getBnetLoginUrl().replace(/\/bnet$/, "/redeem-invite");
}

export function Navbar() {
  const { user, locale, setLocale, loginAsGuest, logout, bnetOAuthEnabled } = useAuth();
  const { t } = useI18n();
  const location = useLocation();
  const [showQuickLogin, setShowQuickLogin] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [charInput, setCharInput] = useState("");
  const [inviteInput, setInviteInput] = useState<string>(() => readStoredInviteCode());
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const langRef = useRef<HTMLDivElement | null>(null);
  const autoRedeemedRef = useRef<string>("");

  const currentLang =
    SUPPORTED_LANGUAGES.find((l) => l.code === locale) ?? SUPPORTED_LANGUAGES[0];

  useEffect(() => {
    setShowMoreMenu(false);
    setShowLangMenu(false);
    setShowMobileMenu(false);
  }, [location.pathname]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
      if (langRef.current && !langRef.current.contains(e.target as Node)) {
        setShowLangMenu(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const inviteParam = params.get("invite")?.trim().toUpperCase();
    if (!inviteParam) return;
    try {
      localStorage.setItem(INVITE_STORAGE_KEY, inviteParam);
    } catch {
      // Ignore storage errors in restricted browsing modes
    }
    setInviteInput(inviteParam);
    setInviteError(null);
    params.delete("invite");
    const nextSearch = params.toString();
    const cleanUrl = `${location.pathname}${nextSearch ? `?${nextSearch}` : ""}${location.hash}`;
    window.history.replaceState({}, "", cleanUrl);
  }, [location.pathname, location.search, location.hash]);

  useEffect(() => {
    if (!user?.userId) return;
    const storedCode = readStoredInviteCode();
    if (!storedCode) return;
    const attemptKey = `${user.userId}:${storedCode}`;
    if (autoRedeemedRef.current === attemptKey) return;
    autoRedeemedRef.current = attemptKey;

    const token = localStorage.getItem("tzp_token");
    if (!token) return;
    void fetch(getRedeemInviteUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ inviteCode: storedCode }),
    })
      .then((resp) => {
        if (resp.ok) {
          localStorage.removeItem(INVITE_STORAGE_KEY);
        }
      })
      .catch(() => {
        // Non-blocking background invite redemption
      });
  }, [user?.userId, inviteInput]);

  const handleInviteChange = (value: string) => {
    const cleaned = value.toUpperCase();
    setInviteInput(cleaned);
    setInviteError(null);
    try {
      if (cleaned.trim()) {
        localStorage.setItem(INVITE_STORAGE_KEY, cleaned.trim());
      } else {
        localStorage.removeItem(INVITE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const handleQuickLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (charInput.trim().length < 2) return;
    setBusy(true);
    setInviteError(null);
    try {
      await loginAsGuest(charInput.trim());
      const trimmedInvite = inviteInput.trim().toUpperCase();
      if (trimmedInvite) {
        const token = localStorage.getItem("tzp_token");
        if (token) {
          const resp = await fetch(getRedeemInviteUrl(), {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ inviteCode: trimmedInvite }),
          });
          if (resp.ok) {
            localStorage.removeItem(INVITE_STORAGE_KEY);
          } else {
            setInviteError(t("beta.inviteInvalid"));
            return;
          }
        }
      }
      setShowQuickLogin(false);
      setCharInput("");
    } finally {
      setBusy(false);
    }
  };

  const navLinkClass = (path: string) =>
    `inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold transition xl:gap-1.5 xl:px-3 xl:py-1.5 xl:text-[13px] ${
      location.pathname === path
        ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30"
        : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
    }`;

  const morePaths = ["/download", "/scouting", "/coaching", "/live", "/devices", "/demo", "/about"];
  const moreActive = morePaths.includes(location.pathname);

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
              <span
                title={t("beta.tooltip")}
                className="shrink-0 rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-black tracking-wider text-amber-300 uppercase"
              >
                {t("beta.badge")}
              </span>
            </Link>

            {/* Primary Navigation: Strictly 1 horizontal row at 1024px–1366px+ */}
            <nav className="hidden items-center gap-1 md:flex">
              <Link to="/" className={navLinkClass("/")}>
                <Home className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                {t("nav.home")}
              </Link>
              <Link to="/profile" className={navLinkClass("/profile")}>
                <BarChart3 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                {t("nav.profile")}
              </Link>
              <Link to="/upload" className={navLinkClass("/upload")}>
                <UploadCloud className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                {t("nav.upload")}
              </Link>
              <Link to="/academy" className={navLinkClass("/academy")}>
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                {t("nav.academy")}
              </Link>
              <Link to="/scouting" className={`${navLinkClass("/scouting")} hidden xl:inline-flex`}>
                <Radar className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                {t("nav.scouting")}
              </Link>

              {/* Secondary Tools Dropdown ("Explore" / "Khám phá") */}
              <div ref={moreRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu((v) => !v);
                    setShowLangMenu(false);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold transition xl:px-3 xl:py-1.5 xl:text-[13px] ${
                    moreActive || showMoreMenu
                      ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30"
                      : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
                  }`}
                >
                  {t("nav.explore")}
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                      showMoreMenu ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {showMoreMenu && (
                  <div className="absolute left-0 mt-2 w-56 rounded-xl border border-slate-800 bg-[#0e1526]/98 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl">
                    <Link
                      to="/download"
                      className="flex items-center gap-2.5 rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-100 ring-1 ring-inset ring-amber-500/25 transition hover:bg-amber-500/20 hover:text-white"
                    >
                      <Download className="h-4 w-4 text-amber-300" />
                      <div>
                        <div>{t("nav.download")}</div>
                        <div className="text-[10px] font-normal text-amber-200/70">
                          {t("nav.downloadDesc")}
                        </div>
                      </div>
                    </Link>
                    <Link
                      to="/scouting"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800/80 hover:text-white xl:hidden"
                    >
                      <Radar className="h-4 w-4 text-amber-400" />
                      <div>{t("nav.scouting")}</div>
                    </Link>
                    <Link
                      to="/coaching"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800/80 hover:text-white"
                    >
                      <GraduationCap className="h-4 w-4 text-purple-400" />
                      <div>
                        <div>{t("nav.coaching")}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          {t("nav.coachingDesc")}
                        </div>
                      </div>
                    </Link>
                    <Link
                      to="/live"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800/80 hover:text-white"
                    >
                      <Radio className="h-4 w-4 text-rose-400" />
                      <div>
                        <div>{t("nav.liveHub")}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          {t("nav.liveHubDesc")}
                        </div>
                      </div>
                    </Link>
                    <Link
                      to="/devices"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800/80 hover:text-white"
                    >
                      <Laptop className="h-4 w-4 text-sky-400" />
                      <div>
                        <div>{t("nav.devices")}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          {t("nav.devicesDesc")}
                        </div>
                      </div>
                    </Link>
                    <Link
                      to="/demo"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800/80 hover:text-white"
                    >
                      <Sparkles className="h-4 w-4 text-emerald-400" />
                      <div>
                        <div>{t("nav.demo")}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          {t("nav.demoDesc")}
                        </div>
                      </div>
                    </Link>
                    <div className="my-1 border-t border-slate-800/80" />
                    <Link
                      to="/about"
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800/80 hover:text-white"
                    >
                      <HeartHandshake className="h-4 w-4 text-amber-400" />
                      <div>
                        <div>{t("nav.about")}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          {t("nav.aboutDesc")}
                        </div>
                      </div>
                    </Link>
                  </div>
                )}
              </div>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
            {/* Mobile hamburger (<768px): opens navigation drawer */}
            <button
              type="button"
              onClick={() => setShowMobileMenu(true)}
              aria-label={t("nav.openMenu")}
              className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/90 p-2 text-slate-200 transition hover:border-slate-700 hover:text-white md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* Extensible Language Dropdown (🌐 EN ▾) */}
            <div ref={langRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowLangMenu((v) => !v);
                  setShowMoreMenu(false);
                }}
                aria-label="Select Language"
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                  showLangMenu
                    ? "border-sky-500/60 bg-sky-500/15 text-sky-200"
                    : "border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-700 hover:text-white"
                }`}
              >
                <Globe className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span>{currentLang.shortLabel}</span>
                <ChevronDown
                  className={`h-3 w-3 shrink-0 text-slate-400 transition-transform ${
                    showLangMenu ? "rotate-180" : ""
                  }`}
                />
              </button>

              {showLangMenu && (
                <div className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-800 bg-[#0e1526]/98 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl">
                  <div className="px-2.5 py-1 text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                    {t("nav.languageHeader")}
                  </div>
                  {SUPPORTED_LANGUAGES.map((lang) => {
                    const active = locale === lang.code;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => {
                          setLocale(lang.code);
                          setShowLangMenu(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                          active
                            ? "bg-sky-500/15 text-sky-200"
                            : "text-slate-200 hover:bg-slate-800/80 hover:text-white"
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <span>{lang.flag}</span>
                          <span>{lang.nativeLabel}</span>
                          {lang.badge && (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-bold text-slate-400 uppercase">
                              {t("nav.defaultBadge")}
                            </span>
                          )}
                        </span>
                        {active && <Check className="h-3.5 w-3.5 text-sky-400" />}
                      </button>
                    );
                  })}

                  <div className="my-1.5 border-t border-slate-800/80" />
                  <div className="space-y-0.5">
                    {COMING_SOON_LANGUAGES.map((soon) => (
                      <div
                        key={soon.code}
                        className="flex cursor-not-allowed items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-slate-500"
                      >
                        <span className="inline-flex items-center gap-2">
                          <span className="opacity-65">{soon.flag}</span>
                          <span>{soon.nativeLabel}</span>
                        </span>
                        <span className="text-[10px] font-semibold uppercase text-slate-600">
                          {t("nav.comingSoon")}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-1.5 border-t border-slate-800/80 pt-1.5">
                    <Link
                      to="/about#contact"
                      onClick={() => setShowLangMenu(false)}
                      className="block rounded-lg px-2.5 py-1.5 text-center text-[11px] font-semibold text-sky-400 transition hover:bg-sky-500/10 hover:text-sky-300"
                    >
                      {t("nav.helpTranslate")}
                    </Link>
                  </div>
                </div>
              )}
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
                  title={t("nav.signOut")}
                  className="ml-0.5 shrink-0 text-slate-400 hover:text-rose-400"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex shrink-0 items-center gap-2">
                <a
                  href={buildBnetHref(inviteInput)}
                  onClick={(e) => {
                    if (!bnetOAuthEnabled) {
                      e.preventDefault();
                      setShowQuickLogin(true);
                    }
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0074E0] px-3 py-1.5 text-xs font-bold text-white shadow-md shadow-blue-600/25 transition hover:bg-[#0086FF]"
                >
                  <Shield className="h-3.5 w-3.5 shrink-0" />
                  Battle.net
                </a>
                <button
                  type="button"
                  onClick={() => setShowQuickLogin(true)}
                  className="hidden shrink-0 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-slate-500 hover:text-white sm:inline-block"
                >
                  {t("nav.guest")}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {showMobileMenu && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label={t("nav.closeMenu")}
            onClick={() => setShowMobileMenu(false)}
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
          />
          <div className="absolute inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col border-l border-slate-800 bg-[#0e1526] p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-bold text-white">{t("nav.menu")}</span>
              <button
                type="button"
                onClick={() => setShowMobileMenu(false)}
                aria-label={t("nav.closeMenu")}
                className="rounded-lg border border-slate-800 bg-slate-900/90 p-1.5 text-slate-300 transition hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex flex-col gap-1 overflow-y-auto">
              <Link
                to="/download"
                onClick={() => setShowMobileMenu(false)}
                className={`${navLinkClass("/download")} bg-amber-500/10 text-amber-200 ring-1 ring-inset ring-amber-500/25`}
              >
                <Download className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                {t("nav.download")}
              </Link>
              <Link to="/" onClick={() => setShowMobileMenu(false)} className={navLinkClass("/")}>
                <Home className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                {t("nav.home")}
              </Link>
              <Link to="/profile" onClick={() => setShowMobileMenu(false)} className={navLinkClass("/profile")}>
                <BarChart3 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                {t("nav.profile")}
              </Link>
              <Link to="/upload" onClick={() => setShowMobileMenu(false)} className={navLinkClass("/upload")}>
                <UploadCloud className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                {t("nav.upload")}
              </Link>
              <Link to="/academy" onClick={() => setShowMobileMenu(false)} className={navLinkClass("/academy")}>
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                {t("nav.academy")}
              </Link>
              <Link to="/scouting" onClick={() => setShowMobileMenu(false)} className={navLinkClass("/scouting")}>
                <Radar className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                {t("nav.scouting")}
              </Link>
              <Link to="/coaching" onClick={() => setShowMobileMenu(false)} className={navLinkClass("/coaching")}>
                <GraduationCap className="h-3.5 w-3.5 shrink-0 text-purple-400" />
                {t("nav.coaching")}
              </Link>
              <Link to="/live" onClick={() => setShowMobileMenu(false)} className={navLinkClass("/live")}>
                <Radio className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                {t("nav.liveHub")}
              </Link>
              <Link to="/devices" onClick={() => setShowMobileMenu(false)} className={navLinkClass("/devices")}>
                <Laptop className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                {t("nav.devices")}
              </Link>
              <Link to="/demo" onClick={() => setShowMobileMenu(false)} className={navLinkClass("/demo")}>
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                {t("nav.demo")}
              </Link>
              <Link to="/about" onClick={() => setShowMobileMenu(false)} className={navLinkClass("/about")}>
                <HeartHandshake className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                {t("nav.about")}
              </Link>
            </nav>
            <div className="mt-4 border-t border-slate-800/80 pt-3">
              <div className="mb-2 px-1 text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                {t("nav.languageHeader")}
              </div>
              <div className="flex gap-2">
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => setLocale(lang.code)}
                    className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                      locale === lang.code
                        ? "border-sky-500/60 bg-sky-500/15 text-sky-200"
                        : "border-slate-800 bg-slate-900/90 text-slate-200 hover:border-slate-700 hover:text-white"
                    }`}
                  >
                    <span>{lang.flag}</span>
                    <span>{lang.shortLabel}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {showQuickLogin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#111827] p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white">{t("nav.signInTitle")}</h3>

            <div className="mt-4 space-y-2">
              {bnetOAuthEnabled ? (
                <a
                  href={buildBnetHref(inviteInput)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0074E0] px-4 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition hover:bg-[#0086FF]"
                >
                  <Shield className="h-4 w-4" />
                  {t("nav.signInBattleNet")}
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  title={t("nav.battleNetUnavailable")}
                  className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-[#0074E0]/40 px-4 py-3 text-sm font-bold text-white/60 opacity-60"
                >
                  <Shield className="h-4 w-4" />
                  {t("nav.signInBattleNet")}
                </button>
              )}
              {!bnetOAuthEnabled && (
                <p className="text-center text-[11px] text-amber-300/80">
                  {t("nav.battleNetUnavailable")}
                </p>
              )}
            </div>

            <div className="my-4 flex items-center gap-3 text-[11px] font-bold text-slate-500 uppercase">
              <div className="h-px flex-1 bg-slate-800" />
              <span>{t("nav.orGuestTrial")}</span>
              <div className="h-px flex-1 bg-slate-800" />
            </div>

            <p className="text-xs text-slate-400">{t("nav.guestHint")}</p>
            <form onSubmit={handleQuickLogin} className="mt-3 space-y-4">
              <input
                type="text"
                required
                minLength={2}
                maxLength={32}
                value={charInput}
                onChange={(e) => setCharInput(e.target.value)}
                placeholder={t("nav.guestPlaceholder")}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-400">
                  {t("beta.inviteLabel")}
                </label>
                <input
                  type="text"
                  maxLength={64}
                  value={inviteInput}
                  onChange={(e) => handleInviteChange(e.target.value)}
                  placeholder={t("beta.invitePlaceholder")}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-mono tracking-wide text-amber-200 uppercase placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
                {inviteError ? (
                  <p className="text-[11px] font-medium text-rose-400">{inviteError}</p>
                ) : inviteInput.trim() ? (
                  <p className="text-[11px] text-emerald-400">
                    {t("beta.inviteApplied", { code: inviteInput.trim().toUpperCase() })}
                  </p>
                ) : null}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickLogin(false);
                    setInviteError(null);
                  }}
                  className="rounded-lg px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-sky-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  {busy ? "..." : t("nav.startNow")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
