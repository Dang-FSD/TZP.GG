import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("tzpDesktop", {
  isDesktop: true as const,
  getStatus: () => ipcRenderer.invoke("tzp:get-status"),
  setAuthToken: (token: string | null, serverUrl: string) =>
    ipcRenderer.invoke("tzp:set-auth-token", { token, serverUrl }),
  chooseReplayFolder: () => ipcRenderer.invoke("tzp:choose-replay-folder"),
  toggleAutoUpload: () => ipcRenderer.invoke("tzp:toggle-auto-upload"),
  scanAndUploadReplays: (params: {
    authToken: string;
    serverUrl: string;
    locale: "vi" | "en";
    maxFiles?: number;
  }) => ipcRenderer.invoke("tzp:scan-and-upload", params),
  openReplayInGame: (params: {
    replayHash?: string | null;
    downloadUrl?: string | null;
    filename?: string;
    mapName?: string;
  }) => ipcRenderer.invoke("tzp:open-replay-in-game", params),
  revealReplayInFolder: (filePath: string) =>
    ipcRenderer.invoke("tzp:reveal-in-folder", filePath),
  onStatusChanged: (cb: (status: unknown) => void) => {
    const listener = (_ev: unknown, payload: unknown) => cb(payload);
    ipcRenderer.on("tzp:status-changed", listener);
    return () => ipcRenderer.removeListener("tzp:status-changed", listener);
  },
});
