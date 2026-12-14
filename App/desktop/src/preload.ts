import { contextBridge, ipcRenderer } from "electron";
import type { DesktopUpdateAvailable } from "./config";

export interface PreloadDesktopStatusSnapshot {
  isDesktop: true;
  version: string;
  sc2State: "IDLE" | "LOADING" | "IN_GAME_PASSIVE" | "POST_GAME";
  updateAvailable?: DesktopUpdateAvailable | null;
  [key: string]: unknown;
}

contextBridge.exposeInMainWorld("tzpDesktop", {
  isDesktop: true as const,
  getStatus: (): Promise<PreloadDesktopStatusSnapshot> => ipcRenderer.invoke("tzp:get-status"),
  setAuthToken: (token: string | null, serverUrl: string) =>
    ipcRenderer.invoke("tzp:set-auth-token", { token, serverUrl }),
  setPlayerContext: (params: {
    locale?: "vi" | "en";
    playerNames?: string[];
    preferredRegion?: string;
    autoOpenReport?: boolean;
    popupDisplayId?: number | null;
    includeUnsavedReplays?: boolean;
  }) => ipcRenderer.invoke("tzp:set-player-context", params),
  chooseReplayFolder: () => ipcRenderer.invoke("tzp:choose-replay-folder"),
  toggleAutoUpload: () => ipcRenderer.invoke("tzp:toggle-auto-upload"),
  toggleIncludeUnsavedReplays: () => ipcRenderer.invoke("tzp:toggle-include-unsaved"),
  scanAndUploadReplays: (params: {
    authToken: string;
    serverUrl: string;
    locale: "vi" | "en";
    maxFiles?: number;
    includeUnsaved?: boolean;
    forceRescan?: boolean;
  }) => ipcRenderer.invoke("tzp:scan-and-upload", params),
  openReplayInGame: (params: {
    replayHash?: string | null;
    fileSizeBytes?: number | null;
    downloadUrl?: string | null;
    filename?: string;
    mapName?: string;
  }) => ipcRenderer.invoke("tzp:open-replay-in-game", params),
  revealReplayInFolder: (filePath: string) =>
    ipcRenderer.invoke("tzp:reveal-in-folder", filePath),
  hideLoadingPopup: () => ipcRenderer.invoke("tzp:hide-loading-popup"),
  previewLoadingPopup: (payload: unknown | null) =>
    ipcRenderer.invoke("tzp:preview-loading-popup", payload),
  notifyPostGameReportReady: () => ipcRenderer.invoke("tzp:post-game-report-ready"),
  onStatusChanged: (cb: (status: PreloadDesktopStatusSnapshot) => void) => {
    const listener = (_ev: unknown, payload: PreloadDesktopStatusSnapshot) => cb(payload);
    ipcRenderer.on("tzp:status-changed", listener);
    return () => {
      ipcRenderer.removeListener("tzp:status-changed", listener);
    };
  },
  /** Step 1: Instant zero-network local data from 127.0.0.1:6119/game (< 50ms) */
  onPopupInstantData: (cb: (payload: unknown) => void) => {
    const listener = (_ev: unknown, payload: unknown) => cb(payload);
    ipcRenderer.on("popup:instant-data", listener);
    return () => {
      ipcRenderer.removeListener("popup:instant-data", listener);
    };
  },
  /** Step 2: Async public Ladder stats enrichment from TZP.GG server */
  onPopupStatsEnriched: (cb: (payload: unknown) => void) => {
    const listener = (_ev: unknown, payload: unknown) => cb(payload);
    ipcRenderer.on("popup:stats-enriched", listener);
    return () => {
      ipcRenderer.removeListener("popup:stats-enriched", listener);
    };
  },
  /** Popup was hidden/reset — clear any stale opponent snapshot immediately. */
  onPopupReset: (cb: (payload: unknown) => void) => {
    const listener = (_ev: unknown, payload: unknown) => cb(payload);
    ipcRenderer.on("popup:reset", listener);
    return () => {
      ipcRenderer.removeListener("popup:reset", listener);
    };
  },
  /** Legacy compatibility listener */
  onLoadingPopupData: (cb: (payload: unknown) => void) => {
    const listener = (_ev: unknown, payload: unknown) => cb(payload);
    ipcRenderer.on("popup:instant-data", listener);
    ipcRenderer.on("popup:stats-enriched", listener);
    return () => {
      ipcRenderer.removeListener("popup:instant-data", listener);
      ipcRenderer.removeListener("popup:stats-enriched", listener);
    };
  },
});
