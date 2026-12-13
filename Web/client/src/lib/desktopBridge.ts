/**
 * Typed bridge for TZP.GG Desktop App (Electron preload `window.tzpDesktop`).
 * Gracefully returns safe no-ops when running in a standard web browser.
 */

export interface DesktopFolderStat {
  path: string;
  replayCount: number;
}

export interface DesktopUploadErrorInfo {
  message: string;
  authError: boolean;
  filename?: string;
  httpStatus?: number;
  at: string;
}

export interface DesktopStatusInfo {
  isDesktop: true;
  version: string;
  sc2State: "IDLE" | "LOADING" | "IN_GAME_PASSIVE" | "POST_GAME";
  lastTransitionAt?: string;
  replayFolders: string[];
  folderStats?: DesktopFolderStat[];
  includeUnsavedReplays?: boolean;
  sc2Installed?: boolean;
  sc2SwitcherPath?: string | null;
  autoUploadPaused: boolean;
  autoOpenReport?: boolean;
  lastUploadedFile?: string | null;
  lastUploadError?: DesktopUploadErrorInfo | null;
  pendingUploadCount?: number;
  pendingUploads?: Array<{ filename: string; attempts: number; lastError?: string }>;
}

export interface DesktopScanResult {
  scannedCount: number;
  uploadedCount: number;
  skippedCount: number;
  failedCount: number;
  authError?: boolean;
  errorSummary?: string | null;
  watchedFolderCount?: number;
  reasonCounts?: Record<string, number>;
  details: Array<{
    filename: string;
    filePath?: string;
    status: "uploaded" | "skipped" | "failed";
    reasonCode?: string;
    message?: string;
    code?: string;
    httpStatus?: number;
    authError?: boolean;
  }>;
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
  setPlayerContext?: (params: {
    locale?: "vi" | "en";
    playerNames?: string[];
    preferredRegion?: string;
    autoOpenReport?: boolean;
    popupDisplayId?: number | null;
    includeUnsavedReplays?: boolean;
  }) => Promise<{ ok: boolean }>;
  chooseReplayFolder: () => Promise<{ canceled: boolean; folders: string[] }>;
  toggleAutoUpload: () => Promise<{ autoUploadPaused: boolean }>;
  toggleIncludeUnsavedReplays?: () => Promise<{ includeUnsavedReplays: boolean; folders: string[] }>;
  scanAndUploadReplays: (params: {
    authToken: string;
    serverUrl: string;
    locale: "vi" | "en";
    maxFiles?: number;
    includeUnsaved?: boolean;
    forceRescan?: boolean;
  }) => Promise<DesktopScanResult>;
  openReplayInGame: (params: {
    replayHash?: string | null;
    downloadUrl?: string | null;
    filename?: string;
    mapName?: string;
  }) => Promise<DesktopOpenReplayResult>;
  revealReplayInFolder: (filePath: string) => Promise<{ ok: boolean }>;
  hideLoadingPopup?: () => Promise<{ ok: boolean }>;
  previewLoadingPopup?: (payload: unknown | null) => Promise<{ ok: boolean }>;
  notifyPostGameReportReady?: () => Promise<{ ok: boolean }>;
  onStatusChanged?: (cb: (status: DesktopStatusInfo) => void) => () => void;
  onPopupInstantData?: (cb: (payload: unknown) => void) => () => void;
  onPopupStatsEnriched?: (cb: (payload: unknown) => void) => () => void;
  onLoadingPopupData?: (cb: (payload: unknown) => void) => () => void;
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
