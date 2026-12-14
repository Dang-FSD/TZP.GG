import { Component, lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { AlertTriangle, Loader2 } from "lucide-react";
import type {
  AnalysisCompletedPayload,
  AnalysisTelemetryReadyPayload,
  Locale,
} from "@tzp/shared-types";
import { AuthProvider, useAuth } from "./app/AuthContext";
import { BetaFeedbackFab } from "./components/BetaFeedbackFab";
import { ColdStartBanner } from "./components/ColdStartBanner";
import { DesktopStatusBar } from "./components/DesktopStatusBar";
import { Footer } from "./components/Footer";
import { Navbar } from "./components/Navbar";
import { translate, useI18n } from "./i18n";
import { getDesktopBridge } from "./lib/desktopBridge";
import { LandingPage } from "./pages/LandingPage";
import { LiveHubPage } from "./pages/LiveHubPage";
import { getSocket } from "./lib/socket";

// Code-split heavy / secondary routes & Apache ECharts bundles for fast cold startup
const ProfilePage = lazy(() => import("./pages/ProfilePage").then((m) => ({ default: m.ProfilePage })));
const HomePage = lazy(() => import("./pages/HomePage").then((m) => ({ default: m.HomePage })));
const DownloadPage = lazy(() =>
  import("./pages/DownloadPage").then((m) => ({ default: m.DownloadPage })),
);
const MatchDetailPage = lazy(() =>
  import("./pages/MatchDetailPage").then((m) => ({ default: m.MatchDetailPage })),
);
const AcademyPage = lazy(() => import("./pages/AcademyPage").then((m) => ({ default: m.AcademyPage })));
const AboutPage = lazy(() => import("./pages/AboutPage").then((m) => ({ default: m.AboutPage })));
const CoachingPage = lazy(() => import("./pages/CoachingPage").then((m) => ({ default: m.CoachingPage })));
const DevicesPage = lazy(() => import("./pages/DevicesPage").then((m) => ({ default: m.DevicesPage })));
const ScoutingPage = lazy(() => import("./pages/ScoutingPage").then((m) => ({ default: m.ScoutingPage })));

function storedLocale(): Locale {
  try {
    return localStorage.getItem("tzp_locale") === "vi" ? "vi" : "en";
  } catch {
    return "en";
  }
}

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error("[TZP] Unhandled render error:", error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    const locale = storedLocale();
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#090d16] px-4 text-center text-slate-100">
        <AlertTriangle className="h-8 w-8 text-amber-400" />
        <h1 className="text-lg font-bold">{translate(locale, "app.errorTitle")}</h1>
        <p className="max-w-md text-sm text-slate-400">{translate(locale, "app.errorDesc")}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-2 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
        >
          {translate(locale, "app.reload")}
        </button>
      </div>
    );
  }
}

function ScrollToTop() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      const timer = window.setTimeout(() => {
        document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
      }, 50);
      return () => window.clearTimeout(timer);
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [pathname, hash]);

  return null;
}

/**
 * Desktop-only global post-game bridge.
 *
 * The Loading Popup only exists while a match is loading, so once a live replay
 * finishes the report must be able to auto-open from *any* route (not just
 * `/live`). The Electron main process decides whether to surface the window
 * (`presentMainWindowInactive`, never `focus()` while SC2 runs); the client only
 * navigates, and never steals focus from an in-progress note draft.
 */
function DesktopPostGameBridge() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;
  const handledRef = useRef<Set<string>>(new Set());
  // Only a *live* match that just ended may auto-open. Desktop watcher batch
  // scans also emit `autoOpen: true` (source = local_agent), so gating on a
  // recent POST_GAME transition keeps old-replay imports from yanking the page.
  const lastPostGameAtRef = useRef(0);
  const autoOpenEnabledRef = useRef(true);

  useEffect(() => {
    handledRef.current.clear();
    lastPostGameAtRef.current = 0;
  }, [user?.userId]);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge || !user) return;

    let active = true;
    const applyStatus = (status: { sc2State: string; autoOpenReport?: boolean }) => {
      if (!active) return;
      autoOpenEnabledRef.current = status.autoOpenReport !== false;
      if (status.sc2State === "POST_GAME") lastPostGameAtRef.current = Date.now();
    };
    const unsubscribeStatus = bridge.onStatusChanged?.(applyStatus);
    void bridge
      .getStatus()
      .then(applyStatus)
      .catch((err) => console.warn("[TZP] desktop getStatus failed:", err));

    const openReport = (payload: { userMatchId?: string; autoOpen?: boolean }) => {
      const id = payload?.userMatchId;
      if (!id || payload.autoOpen === false) return;
      if (!autoOpenEnabledRef.current) return;
      if (Date.now() - lastPostGameAtRef.current > 10 * 60_000) return;
      if (handledRef.current.has(id)) return;
      const { pathname } = locationRef.current;
      // `/live` keeps its own auto-open handler; the popup window must stay silent.
      if (pathname.startsWith("/live")) return;
      handledRef.current.add(id);

      const notify = bridge.notifyPostGameReportReady?.();
      if (notify) {
        void notify.catch((err) =>
          console.warn("[TZP] notifyPostGameReportReady failed:", err),
        );
      }

      const activeEl = document.activeElement;
      const typing =
        activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement;
      if (typing) return;
      if (pathname !== `/matches/${id}`) navigate(`/matches/${id}`);
    };

    const socket = getSocket();
    const onTelemetry = (payload: AnalysisTelemetryReadyPayload) => openReport(payload);
    const onCompleted = (payload: AnalysisCompletedPayload) => openReport(payload);
    socket.on("analysis:telemetry_ready", onTelemetry);
    socket.on("analysis:completed", onCompleted);
    return () => {
      active = false;
      unsubscribeStatus?.();
      socket.off("analysis:telemetry_ready", onTelemetry);
      socket.off("analysis:completed", onCompleted);
    };
  }, [user, navigate]);

  return null;
}

function NotFoundPage() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-center">
      <div className="text-5xl font-black text-slate-700">404</div>
      <h1 className="text-lg font-bold text-white">{t("app.notFoundTitle")}</h1>
      <p className="max-w-md text-sm text-slate-400">{t("app.notFoundDesc")}</p>
      <Link
        to="/"
        className="mt-2 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
      >
        {t("app.goHome")}
      </Link>
    </div>
  );
}

function RouteFallback() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2.5 text-xs font-semibold text-slate-400">
      <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
      <span>{t("common.loading")}</span>
    </div>
  );
}

function AppShell() {
  const location = useLocation();
  const isPopupMode =
    location.pathname === "/live" &&
    new URLSearchParams(location.search).get("mode") === "popup";

  if (isPopupMode) {
    return (
      <div className="min-h-screen bg-transparent text-slate-100">
        <LiveHubPage />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#090d16] text-slate-100">
      <DesktopPostGameBridge />
      <Navbar />
      <ColdStartBanner />
      <DesktopStatusBar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/upload" element={<HomePage />} />
            <Route path="/academy" element={<AcademyPage />} />
            <Route path="/download" element={<DownloadPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/coaching" element={<CoachingPage />} />
            <Route path="/live" element={<LiveHubPage />} />
            <Route path="/devices" element={<DevicesPage />} />
            <Route path="/demo" element={<MatchDetailPage mode="demo" />} />
            <Route path="/matches/:userMatchId" element={<MatchDetailPage mode="owned" />} />
            <Route path="/r/:shareId" element={<MatchDetailPage mode="shared" />} />
            <Route path="/scouting" element={<ScoutingPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
      <BetaFeedbackFab />
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <ScrollToTop />
          <AppShell />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
