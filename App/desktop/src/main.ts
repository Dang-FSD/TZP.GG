import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import zlib from "node:zlib";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  shell,
  Tray,
} from "electron";
import {
  discoverSc2ReplayFolders,
  getWatchedFolderStats,
  normalizeServerUrl,
  ReplayFolderWatcher,
  ReplayUploadQueue,
  scanAndUploadLocalReplays,
  uploadSingleReplay,
  type PendingUploadEntry,
} from "./replayWatcher";

// Single-instance lock: a second launch must never spawn a second poller /
// watcher pair (duplicate uploads). The running instance just surfaces.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}
app.setAppUserModelId("gg.tzp.desktop");
import {
  fetchDesktopUpdateAvailable,
  isAllowedInAppAuthUrl as checkAllowedInAppAuthUrl,
  resolveRuntimeUrls,
  sanitizeConfiguredApiUrl,
  type DesktopUpdateAvailable,
} from "./config";
import { getSc2InstallInfo, openReplayInSc2, revealReplayInFolder } from "./sc2Launcher";
import { Sc2ClientPoller, type Sc2LiveState, type Sc2PollerEvent } from "./sc2Poller";

// Packaged .exe defaults to Production URLs (config.ts); dev mode defaults to localhost/127.0.0.1.
// Runtime env vars TZP_WEB_URL / TZP_API_URL always override for local debugging.
const RUNTIME_URLS = resolveRuntimeUrls(app.isPackaged, process.env);
const DEFAULT_WEB_URL = RUNTIME_URLS.webUrl;
const DEFAULT_API_URL = RUNTIME_URLS.apiUrl;

interface DesktopConfig {
  customReplayFolders: string[];
  includeUnsavedReplays: boolean;
  autoUploadPaused: boolean;
  autoOpenReport: boolean;
  serverUrl: string;
  authToken?: string | null;
  locale: "vi" | "en";
  playerNames: string[];
  preferredRegion: string;
  /** Display id pinned from /devices; null = follow the mouse cursor display. */
  popupDisplayId?: number | null;
  /** A1 persistent retry queue (replays that failed to upload). */
  pendingUploads?: PendingUploadEntry[];
}

interface DesktopUploadErrorInfo {
  message: string;
  authError: boolean;
  filename?: string;
  httpStatus?: number;
  at: string;
}

let mainWindow: BrowserWindow | null = null;
let loadingPopupWindow: BrowserWindow | null = null;
let loadingPopupReady = false;
let pendingPopupPayload: unknown | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let lastUploadedFile: string | null = null;
let currentSc2State: Sc2LiveState = "IDLE";
let lastTransitionAt: string = new Date().toISOString();
let watchedFolders: string[] = [];

// Popup lifecycle: epoch guard + per-loading manual-dismiss flag (DSK-P10).
let loadingEpoch = 0;
let dismissedLoadingKey = "";
let currentLoadingKey = "";
let countdownFallbackTimer: NodeJS.Timeout | null = null;
let popupLoadRetryCount = 0;
let popupReloadTimer: NodeJS.Timeout | null = null;
let pendingPopupLocale: "vi" | "en" | null = null;
let pendingPopupToken: string | null | undefined = undefined;

// Cached status inputs (no sync fs/network work on the popup hot path).
let folderStatsCache: { atMs: number; value: ReturnType<typeof getWatchedFolderStats> } | null = null;
let sc2InstallCache: ReturnType<typeof getSc2InstallInfo> | null = null;

// Session counters & upload error state surfaced in tray menu and UI.
let sessionPostGameCount = 0;
let sessionUploadedCount = 0;
let lastUploadError: DesktopUploadErrorInfo | null = null;
let authErrorNotified = false;
let updateAvailable: DesktopUpdateAvailable | null = null;
let updateCheckTimer: NodeJS.Timeout | null = null;

const watcher = new ReplayFolderWatcher();

/**
 * A1 persistent upload queue shared by the folder watcher: failures
 * (EBUSY/network/signed-out) retry at 2s → 5s → 15s and then park in the
 * config file until the next retryNow() (sign-in / resume). HTTP 401 errors
 * park immediately and surface a clear re-login prompt.
 */
const uploadQueue = new ReplayUploadQueue({
  upload: async (filePath) => {
    if (config.autoUploadPaused) {
      return { status: "failed", message: "Auto-upload paused" };
    }
    if (!config.authToken) {
      return {
        status: "failed",
        code: "AUTH_UNAUTHORIZED",
        httpStatus: 401,
        authError: true,
        message:
          config.locale === "vi"
            ? "Chưa đăng nhập — vui lòng đăng nhập để tự động tải Replay."
            : "Not signed in — please sign in to auto-upload replays.",
      };
    }
    const res = await uploadSingleReplay({
      filePath,
      authToken: config.authToken,
      serverUrl: config.serverUrl,
      locale: config.locale || "en",
      playerName: config.playerNames[0],
    });
    if (res.status === "uploaded" || res.status === "skipped") {
      lastUploadError = null;
      authErrorNotified = false;
    }
    if (res.status === "uploaded") {
      lastUploadedFile = path.basename(filePath);
      sessionUploadedCount += 1;
      // Warden-safe: NEVER toast during LOADING / IN_GAME_PASSIVE.
      if (
        currentSc2State !== "IN_GAME_PASSIVE" &&
        currentSc2State !== "LOADING" &&
        Notification.isSupported()
      ) {
        new Notification({
          title:
            config.locale === "vi"
              ? "TZP.GG · Đã tự tải lên Replay mới"
              : "TZP.GG · Post-Game Replay Uploaded",
          body:
            config.locale === "vi"
              ? `Đã tự động tải lên ${lastUploadedFile} — đang phân tích trận đấu!`
              : `Auto-uploaded ${lastUploadedFile} — analyzing your match now!`,
        }).show();
      }
    } else if (res.status === "failed") {
      const isAuth = Boolean(res.authError || res.httpStatus === 401);
      lastUploadError = {
        message: res.message || "Replay upload failed",
        authError: isAuth,
        filename: path.basename(filePath),
        httpStatus: res.httpStatus,
        at: new Date().toISOString(),
      };
      console.warn(
        `[TZP.GG Queue] Upload failed for ${lastUploadError.filename} (authError=${isAuth}): ${lastUploadError.message}`,
      );
      if (
        isAuth &&
        !authErrorNotified &&
        currentSc2State !== "IN_GAME_PASSIVE" &&
        currentSc2State !== "LOADING" &&
        Notification.isSupported()
      ) {
        authErrorNotified = true;
        new Notification({
          title:
            config.locale === "vi"
              ? "TZP.GG · Phiên đăng nhập đã hết hạn (401)"
              : "TZP.GG · Sign-In Session Expired (401)",
          body:
            config.locale === "vi"
              ? `Không thể tải lên ${lastUploadError.filename}. Hãy đăng nhập lại trên TZP.GG để tự động gửi lại.`
              : `Could not upload ${lastUploadError.filename}. Sign in again on TZP.GG to resume automatically.`,
        }).show();
      }
      broadcastStatus();
    }
    return res;
  },
  persist: (entries) => {
    config.pendingUploads = entries;
    saveConfig();
  },
  loadPersisted: () => config.pendingUploads ?? [],
  onQueueChanged: () => broadcastStatus(),
});
let config: DesktopConfig = {
  customReplayFolders: [],
  includeUnsavedReplays: false,
  autoUploadPaused: false,
  autoOpenReport: true,
  serverUrl: DEFAULT_API_URL,
  authToken: null,
  locale: "en",
  playerNames: [],
  preferredRegion: "US",
};

function getConfigPath(): string {
  return path.join(app.getPath("userData"), "tzp-desktop-config.json");
}

function parseConfigFile(filePath: string): Partial<DesktopConfig> {
  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as Partial<DesktopConfig>;
}

function loadConfig(): void {
  let parsed: Partial<DesktopConfig> | null = null;
  try {
    parsed = parseConfigFile(getConfigPath());
  } catch {
    // Corrupt/missing main file: fall back to the .bak snapshot (DSK-C03).
    try {
      parsed = parseConfigFile(`${getConfigPath()}.bak`);
    } catch {
      parsed = null;
    }
  }
  if (!parsed) return;
  config = {
    customReplayFolders: parsed.customReplayFolders ?? [],
    includeUnsavedReplays: Boolean(parsed.includeUnsavedReplays),
    autoUploadPaused: Boolean(parsed.autoUploadPaused),
    autoOpenReport: parsed.autoOpenReport ?? true,
    serverUrl: sanitizeConfiguredApiUrl({
      candidateUrl: parsed.serverUrl,
      defaultApiUrl: DEFAULT_API_URL,
      defaultWebUrl: DEFAULT_WEB_URL,
      isPackaged: app.isPackaged,
      hasExplicitApiEnv: RUNTIME_URLS.hasExplicitApiEnv,
    }),
    authToken: parsed.authToken ?? null,
    locale: parsed.locale === "vi" ? "vi" : "en",
    playerNames: Array.isArray(parsed.playerNames) ? parsed.playerNames : [],
    preferredRegion: parsed.preferredRegion || "US",
    popupDisplayId:
      typeof parsed.popupDisplayId === "number" ? parsed.popupDisplayId : null,
    pendingUploads: Array.isArray(parsed.pendingUploads) ? parsed.pendingUploads : [],
  };
}

function saveConfig(): void {
  // Atomic write: tmp file + .bak snapshot of the previous file + rename,
  // so a crash mid-write can never corrupt the stored token/folders.
  const target = getConfigPath();
  const tmpPath = `${target}.tmp-${process.pid}`;
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2), "utf-8");
    try {
      if (fs.existsSync(target)) fs.copyFileSync(target, `${target}.bak`);
    } catch {
      // Backup is best-effort; the rename below is the atomic step.
    }
    fs.renameSync(tmpPath, target);
  } catch (err) {
    console.warn(
      "[TZP.GG Desktop] Failed to save config:",
      err instanceof Error ? err.message : err,
    );
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Nothing to clean up
    }
  }
}

/** Generate a crisp 32x32 cyan/indigo Esports shield PNG icon in memory (zero external asset deps). */
function createAppIcon() {
  const w = 32;
  const h = 32;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const rowStart = y * (w * 4 + 1);
    raw[rowStart] = 0; // filter byte
    for (let x = 0; x < w; x++) {
      const px = rowStart + 1 + x * 4;
      const dx = x - 15.5;
      const dy = y - 15.5;
      const dist = Math.hypot(dx, dy);
      if (dist <= 14.5) {
        const isBorder = dist > 12.2;
        const isCore = Math.abs(dx) < 3.2 && y >= 8 && y <= 23 || Math.abs(dy + 5) < 2.4 && Math.abs(dx) < 8.5;
        raw[px] = isBorder ? 56 : isCore ? 248 : 15; // R
        raw[px + 1] = isBorder ? 189 : isCore ? 250 : 23; // G
        raw[px + 2] = isBorder ? 248 : isCore ? 252 : 52; // B
        raw[px + 3] = 255; // A
      } else {
        raw[px + 3] = 0;
      }
    }
  }

  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return nativeImage.createFromBuffer(png);
}

function getFolderStatsCached() {
  const now = Date.now();
  if (!folderStatsCache || now - folderStatsCache.atMs > 30_000) {
    folderStatsCache = { atMs: now, value: getWatchedFolderStats(watchedFolders) };
  }
  return folderStatsCache.value;
}

function getSc2InstallCached() {
  if (!sc2InstallCache) sc2InstallCache = getSc2InstallInfo();
  return sc2InstallCache;
}

function getStatusSnapshot() {
  const sc2Info = getSc2InstallCached();
  return {
    isDesktop: true as const,
    version: app.getVersion(),
    sc2State: currentSc2State,
    lastTransitionAt,
    replayFolders: watchedFolders,
    folderStats: getFolderStatsCached(),
    includeUnsavedReplays: Boolean(config.includeUnsavedReplays),
    sc2Installed: sc2Info.installed,
    sc2SwitcherPath: sc2Info.switcherPath,
    autoUploadPaused: config.autoUploadPaused,
    autoOpenReport: config.autoOpenReport,
    lastUploadedFile,
    lastUploadError,
    pendingUploadCount: uploadQueue.size,
    pendingUploads: uploadQueue.list().map((entry) => ({
      filename: path.basename(entry.filePath),
      attempts: entry.attempts,
      lastError: entry.lastError,
    })),
    sessionPostGameCount,
    sessionUploadedCount,
    updateAvailable,
  };
}

function broadcastStatus(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("tzp:status-changed", getStatusSnapshot());
  }
  rebuildTrayMenu();
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const isVi = config.locale === "vi";
  const stateLabels: Record<Sc2LiveState, string> = isVi
    ? {
        IDLE: "CHỜ SẢNH · Đang chờ ngoài sảnh StarCraft II",
        LOADING: "TẢI TRẬN · Soi đối thủ công khai",
        IN_GAME_PASSIVE: "TRONG TRẬN · Yên lặng 100%",
        POST_GAME: "SAU TRẬN · Tự tải & phân tích Replay",
      }
    : {
        IDLE: "IDLE · Waiting in StarCraft II Lobby",
        LOADING: "LOADING · Pre-Game Public Scout",
        IN_GAME_PASSIVE: "IN_GAME_PASSIVE · 100% Silent",
        POST_GAME: "POST_GAME · Auto-Upload & Analysis",
      };
  const folderSummary =
    watchedFolders.length > 0
      ? isVi
        ? `Đang theo dõi ${watchedFolders.length} thư mục Replay`
        : `Watching ${watchedFolders.length} Replay folder(s)`
      : isVi
        ? "Chưa thấy thư mục Replay SC2"
        : "No SC2 Replay folder detected";
  const sessionSummary = isVi
    ? `Phiên này: ${sessionPostGameCount} trận sau trận · ${sessionUploadedCount} replay đã tải`
    : `This session: ${sessionPostGameCount} post-game(s) · ${sessionUploadedCount} replay(s) uploaded`;
  const pendingCount = uploadQueue.size;
  const pendingSummary =
    pendingCount > 0
      ? isVi
        ? `⏳ ${pendingCount} replay đang chờ gửi`
        : `⏳ ${pendingCount} replay(s) waiting to upload`
      : isVi
        ? "Hàng đợi tải lên: trống"
        : "Upload queue: empty";
  const menu = Menu.buildFromTemplate([
    { label: `TZP.GG · ${stateLabels[currentSc2State]}`, enabled: false },
    { label: folderSummary, enabled: false },
    { label: sessionSummary, enabled: false },
    { label: pendingSummary, enabled: false },
    { type: "separator" },
    {
      label: isVi ? "Mở Dashboard TZP.GG" : "Open TZP.GG Dashboard",
      click: () => presentMainWindowInactive(),
    },
    {
      label: isVi ? "Chọn thư mục Replay SC2..." : "Select SC2 Replay Folder...",
      click: () => void handleChooseFolder(),
    },
    {
      label: config.autoUploadPaused
        ? isVi
          ? "Tiếp tục Tự động tải Replay"
          : "Resume Auto-Upload Replays"
        : isVi
          ? "Tạm dừng Tự động tải Replay"
          : "Pause Auto-Upload Replays",
      click: () => {
        config.autoUploadPaused = !config.autoUploadPaused;
        saveConfig();
        broadcastStatus();
      },
    },
    { type: "separator" },
    {
      label: isVi ? "Thoát hoàn toàn TZP.GG" : "Quit TZP.GG Completely",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(`TZP.GG Desktop — ${stateLabels[currentSc2State]}`);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setTitle(
      isVi
        ? "TZP.GG Desktop — Nền tảng Phân tích StarCraft II"
        : "TZP.GG Desktop — StarCraft II Analysis Platform",
    );
  }
}

async function handleChooseFolder(): Promise<{ canceled: boolean; folders: string[] }> {
  const res = await dialog.showOpenDialog({
    title:
      config.locale === "vi"
        ? "Chọn thư mục chứa file .SC2Replay (Replays\\Multiplayer)"
        : "Select StarCraft II .SC2Replay Folder (Replays\\Multiplayer)",
    properties: ["openDirectory"],
  });
  if (res.canceled || res.filePaths.length === 0) {
    return { canceled: true, folders: watchedFolders };
  }
  const chosen = path.resolve(res.filePaths[0]);
  if (!config.customReplayFolders.includes(chosen)) {
    config.customReplayFolders.unshift(chosen);
    saveConfig();
  }
  refreshWatchedFolders();
  return { canceled: false, folders: watchedFolders };
}

function presentMainWindowInactive(): void {
  // Never focus() while SC2 may be running — surface without stealing focus.
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.showInactive();
    mainWindow.flashFrame(true);
  }
}

function discoverCurrentReplayFolders(includeUnsavedOverride?: boolean): string[] {
  // Self-healing config: drop non-existent saved custom folders so a stale/moved
  // path never blocks multi-region auto-discovery.
  const validCustom = config.customReplayFolders.filter((folder) => {
    if (!folder) return false;
    try {
      return fs.existsSync(folder) && fs.statSync(folder).isDirectory();
    } catch {
      return false;
    }
  });
  if (validCustom.length !== config.customReplayFolders.length) {
    console.warn(
      `[TZP.GG Desktop] Pruned ${config.customReplayFolders.length - validCustom.length} stale customReplayFolder(s) and falling back to multi-region auto-discovery.`,
    );
    config.customReplayFolders = validCustom;
    saveConfig();
  }

  const extraAccountRoots: string[] = [];
  try {
    const docsPath = app.getPath("documents");
    if (docsPath) {
      extraAccountRoots.push(path.join(docsPath, "StarCraft II", "Accounts"));
    }
  } catch {
    // Fallback to default os.homedir() / OneDrive roots inside discoverSc2ReplayFolders
  }
  return discoverSc2ReplayFolders(validCustom, {
    includeUnsaved: includeUnsavedOverride ?? Boolean(config.includeUnsavedReplays),
    extraAccountRoots,
  });
}

function refreshWatchedFolders(): void {
  watchedFolders = discoverCurrentReplayFolders();
  folderStatsCache = null;
  watcher.start(watchedFolders, (filePath) => uploadQueue.enqueue(filePath));
  uploadQueue.restorePersisted();
  broadcastStatus();
}

function isAllowedInAppAuthUrl(rawUrl: string): boolean {
  return checkAllowedInAppAuthUrl(rawUrl, {
    webUrl: DEFAULT_WEB_URL,
    apiUrls: [DEFAULT_API_URL, config.serverUrl].filter(Boolean),
    allowFileProtocol: process.env.TZP_USE_DIST === "1",
  });
}

function openExternalSafe(rawUrl: string): void {
  if (/^https?:|^mailto:/i.test(rawUrl.trim())) {
    void shell.openExternal(rawUrl).catch(() => undefined);
  }
}

function guardMainWindowNavigation(win: BrowserWindow): void {
  // Keep TZP Web UI, backend OAuth endpoints (/api/v1/auth/*), and Battle.net /
  // Blizzard login pages inside mainWindow so the full OAuth round-trip stays
  // in Electron; all other external links (GitHub, Discord, Feedback...) still
  // open in the system browser.
  win.webContents.on("will-navigate", (event, url) => {
    if (!isAllowedInAppAuthUrl(url)) {
      event.preventDefault();
      openExternalSafe(url);
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedInAppAuthUrl(url)) {
      void win.loadURL(url).catch(() => undefined);
      return { action: "deny" };
    }
    openExternalSafe(url);
    return { action: "deny" };
  });
}

function guardExternalNavigation(win: BrowserWindow): void {
  // Block navigation/window.open to foreign origins (they would inherit the
  // preload bridge); real external links go to the system browser instead.
  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(DEFAULT_WEB_URL).origin);
  } catch {
    // DEFAULT_WEB_URL is a build-time constant; ignore parse failures.
  }
  const isAllowed = (rawUrl: string): boolean => {
    try {
      const url = new URL(rawUrl);
      if (url.protocol === "file:") return process.env.TZP_USE_DIST === "1";
      return allowedOrigins.has(url.origin);
    } catch {
      return false;
    }
  };
  win.webContents.on("will-navigate", (event, url) => {
    if (!isAllowed(url)) {
      event.preventDefault();
      void shell.openExternal(url).catch(() => undefined);
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isAllowed(url)) {
      void shell.openExternal(url).catch(() => undefined);
    }
    return { action: "deny" };
  });
}

function createWindow(): void {
  const icon = createAppIcon();
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    title: "TZP.GG Desktop — StarCraft II Analysis Platform",
    backgroundColor: "#090d16",
    icon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  guardMainWindowNavigation(mainWindow);

  // Load local dev server (or built client dist when packaged)
  const localDistIndex = path.resolve(__dirname, "..", "..", "..", "Web", "client", "dist", "index.html");
  if (process.env.TZP_USE_DIST === "1" && fs.existsSync(localDistIndex)) {
    void mainWindow.loadFile(localDistIndex);
  } else {
    void mainWindow.loadURL(`${DEFAULT_WEB_URL}/profile`);
  }

  // Minimize to Windows System Tray when user clicks Close
  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  tray = new Tray(icon);
  tray.on("double-click", () => presentMainWindowInactive());
  rebuildTrayMenu();
  createLoadingPopupWindow();
}

const POPUP_WIDTH = 420;
const POPUP_HEIGHT = 260;

function resolvePopupDisplay(): Electron.Display {
  // Configured display (from /devices) wins; otherwise the display under the
  // mouse cursor — where the player is looking while SC2 loads.
  if (config.popupDisplayId != null) {
    const configured = screen.getAllDisplays().find((d) => d.id === config.popupDisplayId);
    if (configured) return configured;
  }
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

function positionLoadingPopup(win: BrowserWindow): void {
  const { workArea } = resolvePopupDisplay();
  const x = Math.max(
    workArea.x,
    Math.round(workArea.x + workArea.width - POPUP_WIDTH - 20),
  );
  const y = Math.round(workArea.y + 20);
  win.setBounds({ x, y, width: POPUP_WIDTH, height: POPUP_HEIGHT }, false);
}

function isExpectedPopupUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === "file:") return process.env.TZP_USE_DIST === "1";
    return url.pathname.includes("/live");
  } catch {
    return false;
  }
}

function syncPopupLocalStorage(): void {
  if (!loadingPopupWindow || loadingPopupWindow.isDestroyed() || !loadingPopupReady) return;
  const scripts: string[] = [];
  if (pendingPopupLocale) {
    scripts.push(
      `localStorage.setItem('tzp_locale', ${JSON.stringify(pendingPopupLocale)}); window.dispatchEvent(new StorageEvent('storage', { key: 'tzp_locale', newValue: ${JSON.stringify(pendingPopupLocale)} }));`,
    );
  }
  if (pendingPopupToken !== undefined) {
    scripts.push(
      pendingPopupToken
        ? `localStorage.setItem('tzp_token', ${JSON.stringify(pendingPopupToken)});`
        : `localStorage.removeItem('tzp_token');`,
    );
  }
  if (scripts.length === 0) return;
  void loadingPopupWindow.webContents
    .executeJavaScript(scripts.join("\n"))
    .then(() => {
      pendingPopupLocale = null;
      pendingPopupToken = undefined;
    })
    .catch((err) => {
      // Not swallowed silently: stays pending and is retried on the next
      // did-finish-load / context change (DSK-L02).
      console.warn(
        "[TZP.GG Desktop] Popup localStorage sync failed; will retry:",
        err instanceof Error ? err.message : err,
      );
    });
}

function schedulePopupReload(reason: string): void {
  if (!loadingPopupWindow || loadingPopupWindow.isDestroyed()) return;
  if (popupReloadTimer) return;
  const delays = [1000, 2000, 4000];
  const delay = delays[Math.min(popupLoadRetryCount, delays.length - 1)];
  popupLoadRetryCount += 1;
  console.warn(`[TZP.GG Desktop] Reloading loading popup (${reason}) in ${delay}ms...`);
  popupReloadTimer = setTimeout(() => {
    popupReloadTimer = null;
    if (loadingPopupWindow && !loadingPopupWindow.isDestroyed()) {
      void loadingPopupWindow.loadURL(`${DEFAULT_WEB_URL}/live?mode=popup`).catch(() => {
        schedulePopupReload("loadURL rejected");
      });
    }
  }, delay);
  popupReloadTimer.unref?.();
}

/**
 * Compact, frameless, non-focus-stealing Loading Screen Popup (top-right corner).
 * Strictly visible ONLY during `LOADING`; immediately hidden on `IN_GAME_PASSIVE` / `IDLE` / `POST_GAME`.
 */
function createLoadingPopupWindow(): void {
  if (loadingPopupWindow && !loadingPopupWindow.isDestroyed()) return;

  loadingPopupWindow = new BrowserWindow({
    width: POPUP_WIDTH,
    height: POPUP_HEIGHT,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    hasShadow: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  loadingPopupWindow.setAlwaysOnTop(true, "screen-saver");
  loadingPopupWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  positionLoadingPopup(loadingPopupWindow);
  guardExternalNavigation(loadingPopupWindow);

  loadingPopupReady = false;
  popupLoadRetryCount = 0;
  loadingPopupWindow.webContents.on("did-finish-load", () => {
    if (!loadingPopupWindow || loadingPopupWindow.isDestroyed()) return;
    // Only a correct popup URL counts as ready — an error page or a stray
    // redirect must not be treated as a loaded popup (DSK-P07).
    if (!isExpectedPopupUrl(loadingPopupWindow.webContents.getURL())) {
      loadingPopupReady = false;
      schedulePopupReload("unexpected URL after load");
      return;
    }
    loadingPopupReady = true;
    popupLoadRetryCount = 0;
    syncPopupLocalStorage();
    if (pendingPopupPayload !== null) {
      loadingPopupWindow.webContents.send("popup:instant-data", pendingPopupPayload);
    }
  });
  loadingPopupWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, _url, isMainFrame) => {
    if (!isMainFrame) return;
    loadingPopupReady = false;
    console.warn(`[TZP.GG Desktop] Popup load failed (${errorCode} ${errorDescription}); scheduling retry.`);
    schedulePopupReload("did-fail-load");
  });
  loadingPopupWindow.webContents.on("render-process-gone", (_event, details) => {
    loadingPopupReady = false;
    if (details.reason !== "clean-exit") {
      schedulePopupReload(`render-process-gone (${details.reason})`);
    }
  });
  void loadingPopupWindow.loadURL(`${DEFAULT_WEB_URL}/live?mode=popup`).catch(() => {
    schedulePopupReload("initial loadURL rejected");
  });

  loadingPopupWindow.on("closed", () => {
    loadingPopupWindow = null;
    loadingPopupReady = false;
  });
}

function showLoadingPopupInstant(payload: unknown, detectedAtMs?: number): number {
  if (!loadingPopupWindow || loadingPopupWindow.isDestroyed()) {
    createLoadingPopupWindow();
  }
  if (!loadingPopupWindow || loadingPopupWindow.isDestroyed()) return performance.now();

  positionLoadingPopup(loadingPopupWindow);
  pendingPopupPayload = payload;
  if (loadingPopupReady) {
    loadingPopupWindow.webContents.send("popup:instant-data", payload);
  }
  // Never steal focus from StarCraft II Windowed Fullscreen!
  if (!loadingPopupWindow.isVisible()) {
    loadingPopupWindow.showInactive();
  }
  const shownAtMs = performance.now();
  if (typeof detectedAtMs === "number") {
    console.log(
      `[LIVE_SCOUT_TIMING] T0 -> T1 (127.0.0.1:6119 detected -> popup.showInactive): ${(shownAtMs - detectedAtMs).toFixed(1)}ms`,
    );
  }
  return shownAtMs;
}

function pushLoadingPopupEnriched(payload: unknown, shownAtMs?: number): void {
  if (!loadingPopupWindow || loadingPopupWindow.isDestroyed()) return;
  if (currentSc2State !== "LOADING") return;
  pendingPopupPayload = payload;
  if (loadingPopupReady) {
    loadingPopupWindow.webContents.send("popup:stats-enriched", payload);
  }
  if (typeof shownAtMs === "number") {
    console.log(
      `[LIVE_SCOUT_TIMING] T1 -> T2 (popup visible -> Ladder stats enriched): ${Math.round(performance.now() - shownAtMs)}ms`,
    );
  }
}

function hideLoadingPopup(): void {
  pendingPopupPayload = null;
  if (countdownFallbackTimer) {
    clearTimeout(countdownFallbackTimer);
    countdownFallbackTimer = null;
  }
  if (loadingPopupWindow && !loadingPopupWindow.isDestroyed()) {
    loadingPopupWindow.setIgnoreMouseEvents(false);
    // Reset the popup UI so neither the previous opponent nor a stale
    // skeleton can flash on the next show.
    if (loadingPopupReady) {
      loadingPopupWindow.webContents.send("popup:reset", null);
    }
    if (loadingPopupWindow.isVisible()) {
      // Keep pre-warmed window alive (hide only, never destroy) for < 50ms reopen next game
      loadingPopupWindow.hide();
    }
  }
}

const ENRICH_TIMEOUT_MS = 3000;

async function notifyBackendLiveState(
  ev: Sc2PollerEvent,
  timeoutMs = ENRICH_TIMEOUT_MS,
): Promise<{ ok: boolean; scouting: unknown | null; timedOut: boolean; enrichState?: string }> {
  if (!config.authToken) return { ok: false, scouting: null, timedOut: false };
  const base = normalizeServerUrl(config.serverUrl || DEFAULT_API_URL);
  try {
    // `wait=1`: the server holds the HTTP response up to ~2.5s for the real
    // ladder report instead of answering `scoutingReport: null` in ~5ms and
    // forcing the popup into a socket-only wait that can spin forever.
    const resp = await fetch(`${base}/api/v1/agent/desktop-live-match?wait=1`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.authToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        state: ev.state,
        opponentName: ev.opponentName || "",
        opponentRace: ev.opponentRace || "Random",
        opponentType: ev.opponentType || "user",
        aiDifficulty: ev.aiDifficulty,
        region: config.preferredRegion || "US",
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) return { ok: false, scouting: null, timedOut: false };
    const json = (await resp.json()) as { scouting?: unknown; enrichState?: unknown };
    return {
      ok: true,
      scouting: json.scouting ?? null,
      timedOut: false,
      enrichState: typeof json.enrichState === "string" ? json.enrichState : undefined,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return { ok: false, scouting: null, timedOut: isTimeout };
  }
}

const poller = new Sc2ClientPoller({
  getSelfNames: () => config.playerNames,
  onTransition: (ev) => {
    const previousState = currentSc2State;
    currentSc2State = ev.state;
    lastTransitionAt = new Date().toISOString();

    if (ev.state === "LOADING") {
      const isVi = config.locale === "vi";
      const isComputer = ev.opponentType === "computer";
      const opponentUnknown = !isComputer && ev.opponentKnown === false;
      const loadingKey = `${ev.opponentName || "?"}|${ev.opponentRace || "?"}|${ev.opponentType || "?"}`;
      currentLoadingKey = loadingKey;

      // Countdown hold (3-2-1): once ScreenLoading is gone the poller keeps
      // LOADING with popupPassthrough until displayTime >= 0.5 or the 3.5s
      // cap hits. Mirror that here: mouse-transparent popup + a hard 3.5s
      // fallback timer in case a poller tick is ever lost.
      const applyPassthrough = (passthrough: boolean) => {
        if (!loadingPopupWindow || loadingPopupWindow.isDestroyed()) return;
        loadingPopupWindow.setIgnoreMouseEvents(passthrough);
        if (passthrough) {
          if (countdownFallbackTimer) clearTimeout(countdownFallbackTimer);
          countdownFallbackTimer = setTimeout(() => {
            countdownFallbackTimer = null;
            if (currentSc2State === "LOADING") hideLoadingPopup();
          }, 3500);
          countdownFallbackTimer.unref?.();
        } else if (countdownFallbackTimer) {
          clearTimeout(countdownFallbackTimer);
          countdownFallbackTimer = null;
        }
      };

      // Manual dismiss (the popup's ×) sticks for this loading screen: later
      // LOADING re-emissions for the same opponent must not re-show it.
      if (dismissedLoadingKey && dismissedLoadingKey === loadingKey) {
        applyPassthrough(false);
        broadcastStatus();
        return;
      }

      // New loading screen (or a genuinely new opponent): start a fresh epoch
      // so any in-flight enrichment from the previous screen is dropped.
      const epoch = ++loadingEpoch;

      // STEP 1 (Zero-Network Instant Popup < 50ms): show local :6119 data
      // immediately — BEFORE any status broadcast or enrichment request.
      const signedOut = !config.authToken && !isComputer;
      const instantPayload = {
        opponentName:
          ev.opponentName ||
          (isComputer
            ? "A.I. 1"
            : opponentUnknown
              ? isVi
                ? "Đối thủ chưa xác định"
                : "Opponent not identified yet"
              : isVi
                ? "Đang tải đối thủ…"
                : "Loading opponent…"),
        opponentRace: ev.opponentRace || "Random",
        opponentType: ev.opponentType || "user",
        aiDifficulty: ev.aiDifficulty,
        playerName: ev.playerName,
        playerRace: ev.playerRace,
        region: isComputer ? "CUSTOM" : config.preferredRegion || "US",
        detectedAt: lastTransitionAt,
        fairPlayPublicOnly: true as const,
        scoutingReport: null,
        enrichState: isComputer
          ? ("ready" as const)
          : opponentUnknown
            ? ("unavailable" as const)
            : signedOut
              ? ("signed_out" as const)
              : ("loading" as const),
        note: isComputer
          ? isVi
            ? "Đối thủ AI luyện tập — trận Custom / Vs. A.I."
            : "AI Practice Opponent — Custom / Vs. A.I. match detected."
          : opponentUnknown
            ? isVi
              ? "Không xác định được đối thủ — sẽ không tra cứu MMR."
              : "Opponent could not be identified — MMR lookup skipped."
            : signedOut
              ? isVi
                ? "Đăng nhập để xem MMR đối thủ"
                : "Sign in to view opponent MMR"
              : undefined,
      };
      const shownAtMs = showLoadingPopupInstant(instantPayload, ev.detectedAtMs);
      applyPassthrough(ev.popupPassthrough === true);
      broadcastStatus();

      // STEP 2 (Async Background Enrichment via ?wait=1, max 3s — skip SC2
      // Pulse for AI opponents and for opponents we could not identify).
      if (isComputer) {
        console.log(`[LIVE_SCOUT_TIMING] T1 -> T2 (AI Practice local skip): 0ms`);
        void notifyBackendLiveState(ev, 2000);
        return;
      }
      if (opponentUnknown || signedOut) return;

      void notifyBackendLiveState(ev, ENRICH_TIMEOUT_MS).then((res) => {
        if (epoch !== loadingEpoch || currentSc2State !== "LOADING") return;
        if (res.ok && res.scouting) {
          pushLoadingPopupEnriched(
            {
              ...(res.scouting as Record<string, unknown>),
              enrichState: res.enrichState || "ready",
            },
            shownAtMs,
          );
        } else {
          // Never spin forever: cleanly mark as unavailable / unranked.
          pushLoadingPopupEnriched(
            {
              ...instantPayload,
              enrichState: res.enrichState || "unavailable",
              note: res.timedOut
                ? isVi
                  ? "Tra cứu Ladder công khai quá hạn — Unranked hoặc SC2 Pulse đang bận."
                  : "Public ladder lookup timed out — Unranked or SC2 Pulse busy."
                : isVi
                  ? "Không tìm thấy dữ liệu Ladder công khai / Unranked."
                  : "No public Ladder data found / Unranked.",
            },
            shownAtMs,
          );
        }
      });
      return;
    }

    // Leaving LOADING (IN_GAME_PASSIVE incl. countdown end / POST_GAME / IDLE):
    // invalidate in-flight enrichment, hide + reset the popup, re-enable mouse.
    loadingEpoch += 1;
    dismissedLoadingKey = "";
    currentLoadingKey = "";
    if (ev.state === "POST_GAME" && previousState !== "POST_GAME") {
      sessionPostGameCount += 1;
    }
    hideLoadingPopup();
    broadcastStatus();
    void notifyBackendLiveState(ev, 2500);
  },
});

/** Normalize any client-supplied server URL to the backend API base (DSK-C03). */
function normalizeApiUrl(serverUrl: string): string {
  const sanitized = sanitizeConfiguredApiUrl({
    candidateUrl: serverUrl,
    defaultApiUrl: config.serverUrl || DEFAULT_API_URL,
    defaultWebUrl: DEFAULT_WEB_URL,
    isPackaged: app.isPackaged,
    hasExplicitApiEnv: RUNTIME_URLS.hasExplicitApiEnv,
  });
  return normalizeServerUrl(sanitized);
}

// Register IPC Bridge handlers
ipcMain.handle("tzp:get-status", () => getStatusSnapshot());

ipcMain.handle("tzp:hide-loading-popup", () => {
  // Manual dismiss sticks for the rest of this loading screen (epoch guard
  // in the poller transition handler compares against currentLoadingKey).
  dismissedLoadingKey = currentLoadingKey;
  hideLoadingPopup();
  return { ok: true };
});

ipcMain.handle("tzp:preview-loading-popup", (_ev, payload: unknown | null) => {
  if (!payload || currentSc2State === "IN_GAME_PASSIVE") {
    hideLoadingPopup();
  } else {
    showLoadingPopupInstant(payload, performance.now());
  }
  return { ok: true };
});

ipcMain.handle("tzp:post-game-report-ready", () => {
  // Auto-open surfaces the window WITHOUT focus (never focus() while SC2 is
  // running) and only outside IN_GAME_PASSIVE.
  if (config.autoOpenReport && currentSc2State !== "IN_GAME_PASSIVE") {
    presentMainWindowInactive();
  }
  return { ok: true };
});

ipcMain.handle(
  "tzp:set-player-context",
  (
    _ev,
    payload: {
      locale?: "vi" | "en";
      playerNames?: string[];
      preferredRegion?: string;
      autoOpenReport?: boolean;
      popupDisplayId?: number | null;
    },
  ) => {
    if (payload.locale === "vi" || payload.locale === "en") {
      const changed = config.locale !== payload.locale;
      config.locale = payload.locale;
      if (changed) {
        rebuildTrayMenu();
        // Queue the popup sync: applied on did-finish-load when the popup
        // is not ready yet, retried (never silently swallowed) on failure.
        pendingPopupLocale = payload.locale;
        syncPopupLocalStorage();
      }
    }
    if (Array.isArray(payload.playerNames)) {
      config.playerNames = payload.playerNames.filter(Boolean);
    }
    if (payload.preferredRegion) {
      config.preferredRegion = payload.preferredRegion.toUpperCase();
    }
    if (typeof payload.autoOpenReport === "boolean") {
      config.autoOpenReport = payload.autoOpenReport;
    }
    if (payload.popupDisplayId !== undefined) {
      config.popupDisplayId =
        typeof payload.popupDisplayId === "number" ? payload.popupDisplayId : null;
    }
    if (typeof (payload as { includeUnsavedReplays?: unknown }).includeUnsavedReplays === "boolean") {
      const nextUnsaved = (payload as { includeUnsavedReplays: boolean }).includeUnsavedReplays;
      const changed = config.includeUnsavedReplays !== nextUnsaved;
      config.includeUnsavedReplays = nextUnsaved;
      saveConfig();
      if (changed) refreshWatchedFolders();
      return { ok: true };
    }
    saveConfig();
    return { ok: true };
  },
);

ipcMain.handle(
  "tzp:set-auth-token",
  (_ev, payload: { token: string | null; serverUrl: string }) => {
    config.authToken = payload.token;
    if (payload.serverUrl && payload.serverUrl.startsWith("http")) {
      config.serverUrl = normalizeApiUrl(payload.serverUrl);
    }
    saveConfig();
    // Keep the popup's stored token in sync (queued until the popup loads),
    // and retry any parked replay uploads now that we are signed in again.
    pendingPopupToken = payload.token;
    syncPopupLocalStorage();
    if (payload.token) {
      if (lastUploadError?.authError) lastUploadError = null;
      authErrorNotified = false;
      uploadQueue.retryNow();
      broadcastStatus();
    }
    return { ok: true };
  },
);

ipcMain.handle("tzp:choose-replay-folder", () => handleChooseFolder());

ipcMain.handle("tzp:toggle-auto-upload", () => {
  config.autoUploadPaused = !config.autoUploadPaused;
  saveConfig();
  if (!config.autoUploadPaused) uploadQueue.retryNow();
  broadcastStatus();
  return { autoUploadPaused: config.autoUploadPaused };
});

ipcMain.handle("tzp:toggle-include-unsaved", () => {
  config.includeUnsavedReplays = !config.includeUnsavedReplays;
  saveConfig();
  refreshWatchedFolders();
  return { includeUnsavedReplays: config.includeUnsavedReplays, folders: watchedFolders };
});

ipcMain.handle(
  "tzp:scan-and-upload",
  async (
    _ev,
    params: {
      authToken: string;
      serverUrl: string;
      locale: "vi" | "en";
      maxFiles?: number;
      includeUnsaved?: boolean;
      forceRescan?: boolean;
    },
  ) => {
    if (params.forceRescan !== false) {
      // Manual scans default to clearing local watcher `seen` cache so any
      // previously unconfirmed/failed match is re-verified with the server.
      watcher.clearSeen();
    }
    // Re-discover folders before scanning so newly created SC2 Account/Region
    // or Unsaved directories are immediately included.
    const discoveredFolders = discoverCurrentReplayFolders(params.includeUnsaved);
    if (
      params.includeUnsaved === undefined &&
      (discoveredFolders.length !== watchedFolders.length ||
        discoveredFolders.some((f, idx) => watchedFolders[idx] !== f))
    ) {
      watchedFolders = discoveredFolders;
      watcher.start(watchedFolders, (filePath) => uploadQueue.enqueue(filePath));
    }

    const apiBase = normalizeApiUrl(params.serverUrl);
    const report = await scanAndUploadLocalReplays({
      folders: discoveredFolders,
      authToken: params.authToken,
      serverUrl: apiBase,
      locale: params.locale || "en",
      maxFiles: params.maxFiles ?? 15,
      playerName: config.playerNames[0],
      forceRescan: params.forceRescan,
    });
    if (report.authError) {
      lastUploadError = {
        message:
          report.errorSummary ||
          (params.locale === "vi"
            ? "Phiên đăng nhập đã hết hạn (HTTP 401). Vui lòng đăng nhập lại."
            : "Authentication session expired (HTTP 401). Please sign in again."),
        authError: true,
        httpStatus: 401,
        at: new Date().toISOString(),
      };
    } else if (report.failedCount > 0) {
      lastUploadError = {
        message: report.errorSummary || "One or more replays failed to upload.",
        authError: false,
        at: new Date().toISOString(),
      };
    } else if (report.uploadedCount > 0) {
      lastUploadError = null;
      authErrorNotified = false;
    }
    folderStatsCache = null;
    broadcastStatus();
    return report;
  },
);

ipcMain.handle(
  "tzp:open-replay-in-game",
  async (
    _ev,
    params: {
      replayHash?: string | null;
      fileSizeBytes?: number | null;
      downloadUrl?: string | null;
      filename?: string;
      mapName?: string;
    },
  ) => {
    return openReplayInSc2({
      watchedFolders,
      replayHash: params.replayHash,
      fileSizeBytes: params.fileSizeBytes,
      downloadUrl: params.downloadUrl,
      filename: params.filename,
      mapName: params.mapName,
      serverUrl: config.serverUrl || DEFAULT_API_URL,
    });
  },
);

ipcMain.handle("tzp:reveal-in-folder", (_ev, filePath: string) =>
  revealReplayInFolder(filePath),
);

app.on("second-instance", () => {
  // Surface the existing window without stealing focus from SC2.
  presentMainWindowInactive();
});

function scheduleStartupUpdateCheck(): void {
  if (updateCheckTimer) clearTimeout(updateCheckTimer);
  updateCheckTimer = setTimeout(() => {
    updateCheckTimer = null;
    void fetchDesktopUpdateAvailable({
      currentVersion: app.getVersion(),
      githubRepo: RUNTIME_URLS.githubRepo,
      timeoutMs: 4000,
    }).then((found) => {
      if (!found || isQuitting) return;
      updateAvailable = found;
      // Stay completely out of LOADING popup hot-path and IN_GAME_PASSIVE silence.
      if (currentSc2State !== "LOADING" && currentSc2State !== "IN_GAME_PASSIVE") {
        broadcastStatus();
      }
    });
  }, 4000);
  updateCheckTimer.unref?.();
}

app.whenReady().then(() => {
  loadConfig();
  pendingPopupToken = config.authToken ?? null;
  createWindow();
  refreshWatchedFolders();
  poller.start();
  scheduleStartupUpdateCheck();
});

app.on("before-quit", () => {
  isQuitting = true;
  if (updateCheckTimer) {
    clearTimeout(updateCheckTimer);
    updateCheckTimer = null;
  }
  poller.stop();
  watcher.stop();
  uploadQueue.stop();
  if (loadingPopupWindow && !loadingPopupWindow.isDestroyed()) {
    loadingPopupWindow.destroy();
    loadingPopupWindow = null;
  }
});

app.on("window-all-closed", () => {
  // Keep alive in System Tray on Windows
});
