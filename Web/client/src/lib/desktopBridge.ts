/**
 * Typed bridge for TZP.GG Desktop App (Electron preload `window.tzpDesktop`).
 * Gracefully returns safe no-ops when running in a standard web browser.
 */

export interface DesktopStatusInfo {
  isDesktop: true;
  version: string;
  sc2State: "IDLE" | "LOADING" | "IN_GAME_PASSIVE" | "POST_GAME";
  replayFolders: string[];
  autoUploadPaused: boolean;
  lastUploadedFile?: string | null;
}

export interface DesktopScanResult {
  scannedCount: number;
  uploadedCount: number;
  skippedCount: number;
  failedCount: number;
  details: Array<{ filename: string; status: "uploaded" | "skipped" | "failed"; message?: string }>;
}

export interface DesktopOpenReplayResult {
  opened: boolean;
  filePath?: string;
  source?: "local" | "downloaded_cache";
  error?: string;
}

export interface TzpDesktopBridge {
  isDesktop: true;
  getStatus: () => Promise<DesktopStatusInfo>;
  setAuthToken: (token: string | null, serverUrl: string) => Promise<void>;
  chooseReplayFolder: () => Promise<{ canceled: boolean; folders: string[] }>;
  toggleAutoUpload: () => Promise<{ autoUploadPaused: boolean }>;
  scanAndUploadReplays: (params: {
    authToken: string;
    serverUrl: string;
    locale: "vi" | "en";
    maxFiles?: number;
  }) => Promise<DesktopScanResult>;
  openReplayInGame: (params: {
    replayHash?: string | null;
    downloadUrl?: string | null;
    filename?: string;
    mapName?: string;
  }) => Promise<DesktopOpenReplayResult>;
  revealReplayInFolder: (filePath: string) => Promise<{ ok: boolean }>;
  onStatusChanged?: (cb: (status: DesktopStatusInfo) => void) => () => void;
}

declare global {
  interface Window {
    tzpDesktop?: TzpDesktopBridge;
  }
}

export function getDesktopBridge(): TzpDesktopBridge | null {
  if (typeof window !== "undefined" && window.tzpDesktop?.isDesktop) {
    return window.tzpDesktop;
  }
  return null;
}

export function isDesktopApp(): boolean {
  return Boolean(getDesktopBridge());
}
