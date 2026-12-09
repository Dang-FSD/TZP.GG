import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Tray,
} from "electron";
import {
  discoverSc2ReplayFolders,
  ReplayFolderWatcher,
  scanAndUploadLocalReplays,
  uploadSingleReplay,
} from "./replayWatcher";
import { openReplayInSc2, revealReplayInFolder } from "./sc2Launcher";
import { Sc2ClientPoller, type Sc2LiveState } from "./sc2Poller";

const DEFAULT_WEB_URL = process.env.TZP_WEB_URL || "http://localhost:5173";
const DEFAULT_API_URL = process.env.TZP_API_URL || "http://localhost:4000";

interface DesktopConfig {
  customReplayFolders: string[];
  autoUploadPaused: boolean;
  serverUrl: string;
  authToken?: string | null;
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let lastUploadedFile: string | null = null;
let currentSc2State: Sc2LiveState = "IDLE";
let watchedFolders: string[] = [];

const watcher = new ReplayFolderWatcher();
let config: DesktopConfig = {
  customReplayFolders: [],
  autoUploadPaused: false,
  serverUrl: DEFAULT_API_URL,
  authToken: null,
};

function getConfigPath(): string {
  return path.join(app.getPath("userData"), "tzp-desktop-config.json");
}

function loadConfig(): void {
  try {
    const raw = fs.readFileSync(getConfigPath(), "utf-8");
    const parsed = JSON.parse(raw) as Partial<DesktopConfig>;
    config = {
      customReplayFolders: parsed.customReplayFolders ?? [],
      autoUploadPaused: Boolean(parsed.autoUploadPaused),
      serverUrl: parsed.serverUrl || DEFAULT_API_URL,
      authToken: parsed.authToken ?? null,
    };
  } catch {
    // Use defaults on first launch
  }
}

function saveConfig(): void {
  try {
    fs.mkdirSync(path.dirname(getConfigPath()), { recursive: true });
    fs.writeFileSync(getConfigPath(), JSON.stringify(config, null, 2), "utf-8");
  } catch {
    // Non-fatal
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

function getStatusSnapshot() {
  return {
    isDesktop: true as const,
    version: app.getVersion(),
    sc2State: currentSc2State,
    replayFolders: watchedFolders,
    autoUploadPaused: config.autoUploadPaused,
    lastUploadedFile,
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
  const stateLabels: Record<Sc2LiveState, string> = {
    IDLE: "Sảnh chờ (SC2 Idle)",
    LOADING: "Đang vào trận (Live Scout)",
    IN_GAME_PASSIVE: "Đang thi đấu (Yên lặng 100%)",
    POST_GAME: "Vừa hết trận (Chuẩn bị Upload)",
  };
  const menu = Menu.buildFromTemplate([
    { label: `TZP.GG Desktop · ${stateLabels[currentSc2State]}`, enabled: false },
    { type: "separator" },
    {
      label: "Mở Dashboard TZP.GG",
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: "Chọn thư mục Replay SC2...",
      click: () => void handleChooseFolder(),
    },
    {
      label: config.autoUploadPaused ? "Tiếp tục Auto-Upload Replay" : "Tạm dừng Auto-Upload Replay",
      click: () => {
        config.autoUploadPaused = !config.autoUploadPaused;
        saveConfig();
        broadcastStatus();
      },
    },
    { type: "separator" },
    {
      label: "Thoát hoàn toàn TZP.GG",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(`TZP.GG Desktop — ${stateLabels[currentSc2State]}`);
}

async function handleChooseFolder(): Promise<{ canceled: boolean; folders: string[] }> {
  const res = await dialog.showOpenDialog({
    title: "Chọn thư mục chứa file .SC2Replay (Replays\\Multiplayer)",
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

function refreshWatchedFolders(): void {
  watchedFolders = discoverSc2ReplayFolders(config.customReplayFolders);
  watcher.start(watchedFolders, (filePath) => {
    if (config.autoUploadPaused || !config.authToken) return;
    void uploadSingleReplay({
      filePath,
      authToken: config.authToken,
      serverUrl: config.serverUrl,
      locale: "vi",
    }).then((res) => {
      if (res.status === "uploaded") {
        lastUploadedFile = path.basename(filePath);
        broadcastStatus();
      }
    });
  });
  broadcastStatus();
}

function createWindow(): void {
  const icon = createAppIcon();
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    title: "TZP.GG Desktop — StarCraft II AI Coach",
    backgroundColor: "#090d16",
    icon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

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
  tray.on("double-click", () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
  rebuildTrayMenu();
}

const poller = new Sc2ClientPoller({
  onTransition: (ev) => {
    currentSc2State = ev.state;
    broadcastStatus();
    // Auto-focus Live Hub only on LOADING screen (NEVER pop up during IN_GAME_PASSIVE!)
    if (ev.state === "LOADING" && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.executeJavaScript(
        `window.dispatchEvent(new CustomEvent('tzp:sc2-loading', { detail: ${JSON.stringify(ev)} }));`,
      ).catch(() => {});
    }
  },
});

// Register IPC Bridge handlers
ipcMain.handle("tzp:get-status", () => getStatusSnapshot());

ipcMain.handle(
  "tzp:set-auth-token",
  (_ev, payload: { token: string | null; serverUrl: string }) => {
    config.authToken = payload.token;
    if (payload.serverUrl && payload.serverUrl.startsWith("http")) {
      // Map Vite dev proxy URL to backend API port when running locally
      config.serverUrl = payload.serverUrl.includes(":5173")
        ? DEFAULT_API_URL
        : payload.serverUrl;
    }
    saveConfig();
    return { ok: true };
  },
);

ipcMain.handle("tzp:choose-replay-folder", () => handleChooseFolder());

ipcMain.handle("tzp:toggle-auto-upload", () => {
  config.autoUploadPaused = !config.autoUploadPaused;
  saveConfig();
  broadcastStatus();
  return { autoUploadPaused: config.autoUploadPaused };
});

ipcMain.handle(
  "tzp:scan-and-upload",
  async (
    _ev,
    params: { authToken: string; serverUrl: string; locale: "vi" | "en"; maxFiles?: number },
  ) => {
    const apiBase = params.serverUrl.includes(":5173") ? DEFAULT_API_URL : params.serverUrl;
    return scanAndUploadLocalReplays({
      folders: watchedFolders,
      authToken: params.authToken,
      serverUrl: apiBase,
      locale: params.locale || "vi",
      maxFiles: params.maxFiles ?? 15,
    });
  },
);

ipcMain.handle(
  "tzp:open-replay-in-game",
  async (
    _ev,
    params: {
      replayHash?: string | null;
      downloadUrl?: string | null;
      filename?: string;
      mapName?: string;
    },
  ) => {
    return openReplayInSc2({
      watchedFolders,
      replayHash: params.replayHash,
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

app.whenReady().then(() => {
  loadConfig();
  createWindow();
  refreshWatchedFolders();
  poller.start();
});

app.on("before-quit", () => {
  isQuitting = true;
  poller.stop();
  watcher.stop();
});

app.on("window-all-closed", () => {
  // Keep alive in System Tray on Windows
});
