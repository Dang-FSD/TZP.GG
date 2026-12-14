import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale, Sc2ProfileDTO } from "@tzp/shared-types";
import { api } from "../lib/api";
import { persistLocale, resolveInitialLocale } from "../i18n/languages";
import { getDesktopBridge } from "../lib/desktopBridge";
import { reconnectSocketWithAuth } from "../lib/socket";
import { clearSwrCache, setSwrCacheIdentity } from "../lib/swrCache";

export interface SessionUser {
  userId: string;
  displayName: string;
  sc2CharacterName: string;
  battleTag?: string | null;
  authProvider: "guest" | "battlenet";
  preferredLocale: Locale;
  sc2Profiles?: Sc2ProfileDTO[];
}

export const SCOUT_REGIONS = ["ALL", "US", "EU", "KR", "CN"] as const;
export type ScoutRegion = (typeof SCOUT_REGIONS)[number];

const SCOUT_REGION_STORAGE_KEY = "tzp_scout_region";
const ACTIVE_USER_STORAGE_KEY = "tzp_active_user_id";
/** Backend API base URL passed to Electron preload (never pass Vercel frontend origin). */
const DESKTOP_API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) || "")
  .trim()
  .replace(/\/+$/, "");

interface AuthContextValue {
  user: SessionUser | null;
  locale: Locale;
  setLocale: (loc: Locale) => void;
  /** Region currently selected for live opponent scouting (Desktop popup). */
  scoutRegion: ScoutRegion;
  setScoutRegion: (region: string) => void;
  loginAsGuest: (
    characterName: string,
    inviteCode?: string,
  ) => Promise<{ inviteRedeemStatus?: "applied" | "invalid" | "none" }>;
  logout: () => void;
  dbConnected: boolean | null;
  storageMode: string | null;
  bnetOAuthEnabled: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeScoutRegion(value: string | null | undefined): ScoutRegion | null {
  if (!value) return null;
  const upper = value.trim().toUpperCase();
  return (SCOUT_REGIONS as readonly string[]).includes(upper) ? (upper as ScoutRegion) : null;
}

function readStoredScoutRegion(): ScoutRegion | null {
  try {
    return normalizeScoutRegion(localStorage.getItem(SCOUT_REGION_STORAGE_KEY));
  } catch {
    return null;
  }
}

function readActiveUserId(): string | null {
  try {
    return sessionStorage.getItem(ACTIVE_USER_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeActiveUserId(userId: string | null): void {
  try {
    if (userId) sessionStorage.setItem(ACTIVE_USER_STORAGE_KEY, userId);
    else sessionStorage.removeItem(ACTIVE_USER_STORAGE_KEY);
  } catch {
    // Non-fatal — only used to detect account switches across reloads
  }
}

function syncedAtMs(profile: Sc2ProfileDTO): number {
  if (!profile.lastSyncedAt) return 0;
  const value = Date.parse(profile.lastSyncedAt);
  return Number.isFinite(value) ? value : 0;
}

/**
 * DSK-P13: never hardcode `sc2Profiles[0].region`. The selected region wins,
 * then the most recently synced profile, so EU/KR opponents are still scouted.
 */
function resolveScoutRegion(
  profiles: Sc2ProfileDTO[] | undefined,
  selected: ScoutRegion | null,
): ScoutRegion {
  // The explicit selection always wins (including "ALL"), even when the account
  // has no linked profile in that region yet. Falling back to `sc2Profiles[0]`
  // silently skipped EU/KR opponents (DSK-P13).
  if (selected) return selected;

  const available = (profiles ?? [])
    .map((profile) => normalizeScoutRegion(profile.region))
    .filter((region): region is ScoutRegion => region !== null);

  const mostRecent = [...(profiles ?? [])]
    .filter((profile) => normalizeScoutRegion(profile.region) !== null)
    .sort((a, b) => syncedAtMs(b) - syncedAtMs(a))[0];

  return normalizeScoutRegion(mostRecent?.region) ?? available[0] ?? "US";
}

/**
 * `api.ts` turns non-2xx responses into a plain `Error` whose message comes from
 * the server body (e.g. "Session expired or invalid token.") and leaves network /
 * gateway failures as "Failed to fetch" / "HTTP 502". Only a real HTTP 401 may
 * invalidate the stored session (CLI-R06).
 */
function isHttpUnauthorizedError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown };
    message?: unknown;
  };

  if (
    candidate.status === 401 ||
    candidate.statusCode === 401 ||
    candidate.response?.status === 401
  ) {
    return true;
  }

  if (typeof candidate.message !== "string") return false;
  const message = candidate.message;
  return (
    /\bHTTP\s*401\b/i.test(message) ||
    /\b401\b/.test(message) ||
    /session expired or invalid token/i.test(message) ||
    /session migrated/i.test(message) ||
    /invalid[_\s-]?(?:token|session)/i.test(message) ||
    /missing bearer token/i.test(message) ||
    /please sign in again/i.test(message)
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [locale, setLocaleState] = useState<Locale>(() => resolveInitialLocale());
  const [scoutRegion, setScoutRegionState] = useState<ScoutRegion>(() =>
    resolveScoutRegion(undefined, readStoredScoutRegion()),
  );
  const [dbConnected, setDbConnected] = useState<boolean | null>(null);
  const [storageMode, setStorageMode] = useState<string | null>(null);
  const [bnetOAuthEnabled, setBnetOAuthEnabled] = useState<boolean>(false);
  const activeUserIdRef = useRef<string | null>(readActiveUserId());

  // Keep the SWR cache namespaced by account + locale. Layout effect runs before
  // child passive effects, so pages hydrate from the correct namespace (CLI-R05).
  useLayoutEffect(() => {
    setSwrCacheIdentity({ userId: user?.userId ?? null, locale });
    if (user?.userId) {
      activeUserIdRef.current = user.userId;
      writeActiveUserId(user.userId);
    }
  }, [user?.userId, locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
    const bridge = getDesktopBridge();
    if (bridge?.setPlayerContext) {
      void bridge.setPlayerContext({ locale });
    }
  }, [locale]);

  // Keep pre-warmed Loading Popup window synced immediately when main window changes language / scout region
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === "tzp_locale" && (e.newValue === "vi" || e.newValue === "en")) {
        setLocaleState(e.newValue);
      }
      if (e.key === SCOUT_REGION_STORAGE_KEY) {
        const nextRegion = normalizeScoutRegion(e.newValue);
        if (nextRegion) setScoutRegionState(nextRegion);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Adopt the persisted/selected region whenever the signed-in profile list changes.
  useEffect(() => {
    if (!user) return;
    setScoutRegionState(resolveScoutRegion(user.sc2Profiles, readStoredScoutRegion()));
  }, [user]);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge?.setPlayerContext || !user) return;
    const names = new Set<string>();
    if (user.sc2CharacterName) names.add(user.sc2CharacterName);
    if (user.battleTag) names.add(user.battleTag);
    for (const p of user.sc2Profiles ?? []) {
      if (p.characterName) names.add(p.characterName);
    }
    void bridge.setPlayerContext({
      locale,
      playerNames: Array.from(names),
      preferredRegion: scoutRegion,
    });
  }, [user, locale, scoutRegion]);

  useEffect(() => {
    // Dual Cold-Start Wake-up: warms Node.js + Python parser-service immediately on app load
    api
      .pingHealth()
      .then((h) => {
        setDbConnected(h.dbConnected);
        setStorageMode(h.storageMode);
        if (typeof h.bnetOAuthEnabled === "boolean") {
          setBnetOAuthEnabled(h.bnetOAuthEnabled);
        }
      })
      .catch(() => setDbConnected(false));

    // Support Battle.net OAuth2 callback via URL fragment (#token=...) or legacy ?token=...
    const hashRaw = window.location.hash.startsWith("#")
      ? window.location.hash.slice(1)
      : window.location.hash;
    const hashParams = new URLSearchParams(hashRaw);
    const searchParams = new URLSearchParams(window.location.search);
    const urlToken = hashParams.get("token") || searchParams.get("token");
    if (urlToken) {
      // A fresh OAuth login may belong to a different account: drop cached pages.
      clearSwrCache();
      activeUserIdRef.current = null;
      writeActiveUserId(null);
      localStorage.setItem("tzp_token", urlToken);
      searchParams.delete("token");
      const remainingSearch = searchParams.toString();
      const cleanUrl = `${window.location.pathname}${remainingSearch ? `?${remainingSearch}` : ""}`;
      window.history.replaceState({}, "", cleanUrl);
    }

    const token = localStorage.getItem("tzp_token");
    if (token) {
      api
        .getMe()
        .then((res) => {
          setBnetOAuthEnabled(res.bnetOAuthEnabled);
          if (res.user) {
            const sessionUser = res.user;
            const previousUserId = activeUserIdRef.current;
            if (previousUserId && previousUserId !== sessionUser.userId) {
              clearSwrCache();
            }
            activeUserIdRef.current = sessionUser.userId;
            writeActiveUserId(sessionUser.userId);
            const nextLocale =
              sessionUser.preferredLocale === "vi" || sessionUser.preferredLocale === "en"
                ? sessionUser.preferredLocale
                : locale;
            setSwrCacheIdentity({ userId: sessionUser.userId, locale: nextLocale });
            setUser(sessionUser);
            if (nextLocale !== locale) {
              setLocaleState(nextLocale);
              persistLocale(nextLocale);
            }
            setScoutRegionState(
              resolveScoutRegion(sessionUser.sc2Profiles, readStoredScoutRegion()),
            );
            reconnectSocketWithAuth();
            const bridge = getDesktopBridge();
            if (bridge) {
              void bridge.setAuthToken(token, DESKTOP_API_BASE);
            }
          }
        })
        .catch((err: unknown) => {
          if (!isHttpUnauthorizedError(err)) {
            // Network outage / 502 / 503: keep the token so a retry can restore the session.
            console.warn(
              "[TZP.GG] Session check failed temporarily — keeping stored token:",
              err instanceof Error ? err.message : err,
            );
            return;
          }
          localStorage.removeItem("tzp_token");
          activeUserIdRef.current = null;
          writeActiveUserId(null);
          clearSwrCache();
          setSwrCacheIdentity({ userId: null, locale });
          setUser(null);
          reconnectSocketWithAuth();
          const bridge = getDesktopBridge();
          if (bridge) {
            void bridge.setAuthToken(null, DESKTOP_API_BASE);
          }
        });
    }
    // Run once on mount; `locale` is only used as a fallback value here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setLocale = (loc: Locale) => {
    setSwrCacheIdentity({ userId: user?.userId ?? null, locale: loc });
    setLocaleState(loc);
    persistLocale(loc);
    if (user) {
      void api.updatePreferredLocale(loc).catch((err: unknown) => {
        console.warn(
          "[TZP.GG] Could not save the preferred language to the account:",
          err instanceof Error ? err.message : err,
        );
      });
    }
  };

  const setScoutRegion = (region: string) => {
    const next = normalizeScoutRegion(region);
    if (!next) return;
    setScoutRegionState(next);
    try {
      localStorage.setItem(SCOUT_REGION_STORAGE_KEY, next);
    } catch {
      // Non-fatal — the region still applies to the current session
    }
  };

  const loginAsGuest = async (characterName: string, inviteCode?: string) => {
    const res = await api.guestLogin(characterName, locale, inviteCode);
    if (res.inviteRedeemStatus === "applied") {
      try {
        localStorage.removeItem("tzp_invite_code");
      } catch {
        // Non-fatal
      }
    }
    // New sign-in (possibly a new account): never hydrate from previous data.
    clearSwrCache();
    localStorage.setItem("tzp_token", res.token);
    activeUserIdRef.current = res.user.userId;
    writeActiveUserId(res.user.userId);
    setSwrCacheIdentity({ userId: res.user.userId, locale: res.user.preferredLocale });
    setUser(res.user);
    setLocaleState(res.user.preferredLocale);
    setScoutRegionState(resolveScoutRegion(res.user.sc2Profiles, readStoredScoutRegion()));
    persistLocale(res.user.preferredLocale);
    reconnectSocketWithAuth();
    const bridge = getDesktopBridge();
    if (bridge) {
      void bridge.setAuthToken(res.token, DESKTOP_API_BASE);
    }
    return { inviteRedeemStatus: res.inviteRedeemStatus };
  };

  const logout = () => {
    localStorage.removeItem("tzp_token");
    activeUserIdRef.current = null;
    writeActiveUserId(null);
    clearSwrCache();
    setSwrCacheIdentity({ userId: null, locale });
    setUser(null);
    reconnectSocketWithAuth();
    const bridge = getDesktopBridge();
    if (bridge) {
      void bridge.setAuthToken(null, DESKTOP_API_BASE);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        locale,
        setLocale,
        scoutRegion,
        setScoutRegion,
        loginAsGuest,
        logout,
        dbConnected,
        storageMode,
        bnetOAuthEnabled,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
