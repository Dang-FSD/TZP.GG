import React, { createContext, useContext, useEffect, useState } from "react";
import type { Locale, Sc2ProfileDTO } from "@tzp/shared-types";
import { api } from "../lib/api";
import { getDesktopBridge } from "../lib/desktopBridge";
import { reconnectSocketWithAuth } from "../lib/socket";

export interface SessionUser {
  userId: string;
  displayName: string;
  sc2CharacterName: string;
  battleTag?: string | null;
  authProvider: "guest" | "battlenet";
  preferredLocale: Locale;
  sc2Profiles?: Sc2ProfileDTO[];
}

interface AuthContextValue {
  user: SessionUser | null;
  locale: Locale;
  setLocale: (loc: Locale) => void;
  loginAsGuest: (characterName: string) => Promise<void>;
  logout: () => void;
  dbConnected: boolean | null;
  storageMode: string | null;
  bnetOAuthEnabled: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = localStorage.getItem("tzp_locale");
    return saved === "en" ? "en" : "vi";
  });
  const [dbConnected, setDbConnected] = useState<boolean | null>(null);
  const [storageMode, setStorageMode] = useState<string | null>(null);
  const [bnetOAuthEnabled, setBnetOAuthEnabled] = useState<boolean>(false);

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

    // Support Battle.net OAuth2 callback ?token=
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get("token");
    if (urlToken) {
      localStorage.setItem("tzp_token", urlToken);
      window.history.replaceState({}, "", window.location.pathname);
    }

    const token = localStorage.getItem("tzp_token");
    if (token) {
      api
        .getMe()
        .then((res) => {
          setBnetOAuthEnabled(res.bnetOAuthEnabled);
          if (res.user) {
            setUser(res.user);
            reconnectSocketWithAuth();
            const bridge = getDesktopBridge();
            if (bridge) {
              const serverUrl = (import.meta.env.VITE_API_URL as string | undefined) || window.location.origin;
              void bridge.setAuthToken(token, serverUrl);
            }
          }
        })
        .catch(() => localStorage.removeItem("tzp_token"));
    }
  }, []);

  const setLocale = (loc: Locale) => {
    setLocaleState(loc);
    localStorage.setItem("tzp_locale", loc);
  };

  const loginAsGuest = async (characterName: string) => {
    const res = await api.guestLogin(characterName, locale);
    localStorage.setItem("tzp_token", res.token);
    setUser(res.user);
    reconnectSocketWithAuth();
    const bridge = getDesktopBridge();
    if (bridge) {
      const serverUrl = (import.meta.env.VITE_API_URL as string | undefined) || window.location.origin;
      void bridge.setAuthToken(res.token, serverUrl);
    }
  };

  const logout = () => {
    localStorage.removeItem("tzp_token");
    setUser(null);
    reconnectSocketWithAuth();
    const bridge = getDesktopBridge();
    if (bridge) {
      void bridge.setAuthToken(null, window.location.origin);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        locale,
        setLocale,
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
