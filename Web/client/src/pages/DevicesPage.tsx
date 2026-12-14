import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FolderOpen,
  FolderSearch,
  KeyRound,
  Laptop,
  Monitor,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { AgentConnectionPayload, AgentDeviceDTO } from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import { translate, useI18n, localizeDeviceStatus } from "../i18n";

const SC2_PHASE_LABELS: Record<string, { vi: string; en: string }> = {
  IDLE: { vi: "Ngoài sảnh", en: "Lobby" },
  LOADING: { vi: "Đang tải trận", en: "Match loading" },
  IN_GAME_PASSIVE: { vi: "Đang thi đấu", en: "In game" },
  POST_GAME: { vi: "Xong trận", en: "Post-game" },
};
import { api } from "../lib/api";
import { getDesktopBridge, type DesktopStatusInfo } from "../lib/desktopBridge";
import { getSocket } from "../lib/socket";

export function DevicesPage() {
  const { user, locale } = useAuth();
  const { isVi, t } = useI18n();
  const desktopBridge = getDesktopBridge();

  const [desktopStatus, setDesktopStatus] = useState<DesktopStatusInfo | null>(null);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [scanTone, setScanTone] = useState<"ok" | "warn" | "error">("ok");
  const [scanFailures, setScanFailures] = useState<Array<{ filename: string; message: string }>>([]);
  const [scanning, setScanning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Desktop `getStatusSnapshot` does not expose `popupDisplayId` yet, so mirror
  // the chosen display locally to keep the picker stable across reloads.
  const [popupDisplayInput, setPopupDisplayInput] = useState<string>(() => {
    try {
      return localStorage.getItem("tzp_popup_display_id") ?? "";
    } catch {
      return "";
    }
  });
  const toastTimerRef = useRef<number | null>(null);

  const [devices, setDevices] = useState<AgentDeviceDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [pairing, setPairing] = useState<{ code: string; expiresAt: number } | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [creatingCode, setCreatingCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showToast = (message: string, ttlMs = 6000) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, ttlMs);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  // Desktop App status & watched replay folders
  useEffect(() => {
    if (!desktopBridge) return;
    let active = true;
    desktopBridge
      .getStatus()
      .then((s) => {
        if (active) {
          setDesktopStatus(s);
          const ext = s as DesktopStatusInfo & { popupDisplayId?: number | null };
          if (typeof ext.popupDisplayId === "number") {
            setPopupDisplayInput(String(ext.popupDisplayId));
          }
        }
      })
      .catch(() => {
        if (active) setError(translate(locale, "devices.errorLoadFailed"));
      });

    const unsub = desktopBridge.onStatusChanged?.((s) => {
      if (!active) return;
      setDesktopStatus(s);
      const ext = s as DesktopStatusInfo & { popupDisplayId?: number | null };
      if (typeof ext.popupDisplayId === "number") {
        setPopupDisplayInput(String(ext.popupDisplayId));
      }
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, [desktopBridge, locale]);

  const loadDevices = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await api.listAgentDevices();
      setDevices(res.devices);
      setError(null);
    } catch {
      setError(translate(locale, "devices.errorLoadFailed"));
    } finally {
      setLoading(false);
    }
  }, [user, locale]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  // Countdown timer for 6-char pairing code
  useEffect(() => {
    if (!pairing) return;
    const tick = () => {
      const left = Math.max(0, Math.floor((pairing.expiresAt - Date.now()) / 1000));
      setRemainingSec(left);
      if (left === 0) setPairing(null);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [pairing]);

  // Live device status updates over Socket.io
  useEffect(() => {
    if (!user) return;
    const socket = getSocket();
    const onConn = (payload: AgentConnectionPayload) => {
      setDevices((prev) => {
        const exists = prev.some((d) => d.tokenId === payload.tokenId);
        if (!exists) {
          void loadDevices();
          return prev;
        }
        return prev.map((d) =>
          d.tokenId === payload.tokenId
            ? { ...d, status: payload.state, lastSeenAt: payload.updatedAt }
            : d,
        );
      });
    };
    socket.on("agent:connection_changed", onConn);
    return () => {
      socket.off("agent:connection_changed", onConn);
    };
  }, [user, loadDevices]);

  const handleChooseReplayFolder = async () => {
    if (!desktopBridge) return;
    try {
      const res = await desktopBridge.chooseReplayFolder();
      if (!res.canceled) {
        const updated = await desktopBridge.getStatus();
        setDesktopStatus(updated);
        showToast(
          isVi ? "Đã thêm thư mục Replay vào danh sách theo dõi." : "Replay folder added to the watch list.",
        );
      }
    } catch (err) {
      showToast(
        `${t("devices.errorAddFolderFailed")} ${err instanceof Error ? err.message : ""}`.trim(),
      );
    }
  };

  const handleToggleAutoUpload = async () => {
    if (!desktopBridge) return;
    try {
      await desktopBridge.toggleAutoUpload();
      const updated = await desktopBridge.getStatus();
      setDesktopStatus(updated);
    } catch (err) {
      showToast(`${t("devices.errorGeneric")} ${err instanceof Error ? err.message : ""}`.trim());
    }
  };

  const handleToggleIncludeUnsaved = async () => {
    if (!desktopBridge?.toggleIncludeUnsavedReplays) return;
    try {
      const res = await desktopBridge.toggleIncludeUnsavedReplays();
      const updated = await desktopBridge.getStatus();
      setDesktopStatus(updated);
      showToast(
        res.includeUnsavedReplays
          ? isVi
            ? "Đã bật quét thêm thư mục luyện tập / AI (Replays\\Unsaved)."
            : "Practice / AI folder scanning (Replays\\Unsaved) enabled."
          : isVi
            ? "Đã tắt quét Replays\\Unsaved — chỉ quét Replays\\Multiplayer."
            : "Disabled Replays\\Unsaved — watching Replays\\Multiplayer only.",
      );
    } catch (err) {
      showToast(`${t("devices.errorGeneric")} ${err instanceof Error ? err.message : ""}`.trim());
    }
  };

  const handleSetPopupDisplay = async (displayId: number | null) => {
    if (!desktopBridge?.setPlayerContext) return;
    try {
      const bridge = desktopBridge as unknown as {
        setPlayerContext?: (params: { popupDisplayId?: number | null }) => Promise<unknown>;
      };
      await bridge.setPlayerContext?.({ popupDisplayId: displayId });
      setPopupDisplayInput(displayId === null ? "" : String(displayId));
      try {
        if (displayId === null) localStorage.removeItem("tzp_popup_display_id");
        else localStorage.setItem("tzp_popup_display_id", String(displayId));
      } catch {
        // Private-mode storage failures must not block the pin action.
      }
      showToast(
        displayId === null
          ? isVi
            ? "Loading Popup sẽ theo màn hình chứa con trỏ chuột."
            : "The Loading Popup will follow the display under your mouse cursor."
          : isVi
            ? `Đã ghim Loading Popup vào màn hình #${displayId}.`
            : `Loading Popup pinned to display #${displayId}.`,
      );
    } catch (err) {
      showToast(`${t("devices.errorGeneric")} ${err instanceof Error ? err.message : ""}`.trim());
    }
  };

  const handleScanLocalReplays = async () => {
    if (!desktopBridge) return;
    const token = localStorage.getItem("tzp_token");
    if (!token) {
      setScanTone("error");
      setScanFailures([]);
      setScanMsg(isVi ? "Hãy đăng nhập trước khi quét Replay." : "Please sign in before scanning replays.");
      return;
    }
    setScanning(true);
    setScanMsg(null);
    setScanFailures([]);
    try {
      const serverUrl = ((import.meta.env.VITE_API_URL as string | undefined) || "")
        .trim()
        .replace(/\/+$/, "");
      const report = await desktopBridge.scanAndUploadReplays({
        authToken: token,
        serverUrl,
        locale,
        maxFiles: 15,
        forceRescan: true,
      });
      const failedItems = report.details
        .filter((d) => d.status === "failed")
        .map((d) => ({
          filename: d.filename,
          message: `${d.reasonCode ? `[${d.reasonCode}] ` : ""}${d.message || (isVi ? "Tải lên thất bại" : "Upload failed")}`,
        }));
      setScanFailures(failedItems);
      if (report.authError) {
        setScanTone("error");
        setScanMsg(
          report.errorSummary ||
            (isVi
              ? "Phiên đăng nhập đã hết hạn (HTTP 401). Vui lòng đăng xuất và đăng nhập lại rồi quét lại."
              : "Authentication session expired (HTTP 401). Please sign out and sign in again before scanning."),
        );
      } else if (report.failedCount > 0) {
        setScanTone("warn");
        setScanMsg(
          isVi
            ? `Đã quét ${report.scannedCount} file · Tải lên mới: ${report.uploadedCount} · Đã có sẵn: ${report.skippedCount} · Lỗi: ${report.failedCount}${report.errorSummary ? ` (${report.errorSummary})` : ""}`
            : `Scanned ${report.scannedCount} files · Uploaded: ${report.uploadedCount} · Already synced: ${report.skippedCount} · Failed: ${report.failedCount}${report.errorSummary ? ` (${report.errorSummary})` : ""}`,
        );
      } else if (report.errorSummary) {
        setScanTone("warn");
        setScanMsg(report.errorSummary);
      } else {
        setScanTone("ok");
        setScanMsg(
          isVi
            ? `Đã quét ${report.scannedCount} file mới nhất từ ${report.watchedFolderCount ?? folderStats.length} thư mục · Tải lên mới: ${report.uploadedCount} · Đã có sẵn: ${report.skippedCount}`
            : `Scanned ${report.scannedCount} newest files across ${report.watchedFolderCount ?? folderStats.length} folder(s) · Uploaded: ${report.uploadedCount} · Already synced: ${report.skippedCount}`,
        );
      }
      const refreshed = await desktopBridge.getStatus().catch(() => null);
      if (refreshed) setDesktopStatus(refreshed);
    } catch (err) {
      const msg = `${t("devices.errorScanFailed")} ${err instanceof Error ? err.message : ""}`.trim();
      setScanTone("error");
      setScanMsg(msg);
      showToast(msg);
    } finally {
      setScanning(false);
    }
  };

  const handleInitPair = async () => {
    setCreatingCode(true);
    setError(null);
    try {
      const res = await api.initAgentPairing();
      setPairing({ code: res.code, expiresAt: new Date(res.expiresAt).getTime() });
    } catch (err) {
      setError(
        `${t("devices.errorGeneric")} ${err instanceof Error ? err.message : ""}`.trim(),
      );
    } finally {
      setCreatingCode(false);
    }
  };

  const handleRevoke = async (tokenId: string) => {
    try {
      await api.revokeAgentDevice(tokenId);
      setDevices((prev) => prev.filter((d) => d.tokenId !== tokenId));
    } catch (err) {
      showToast(`${t("devices.errorRevokeFailed")} ${err instanceof Error ? err.message : ""}`.trim());
    }
  };

  const handleCopyCode = async () => {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(pairing.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast(t("error.actionFailed"));
    }
  };

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-10 text-center">
        <h1 className="text-2xl font-black text-white">
          {isVi ? "Cài đặt Desktop App & Thiết bị" : "Desktop App Settings & Devices"}
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          {isVi
            ? "Hãy đăng nhập ở góc trên phải để quản lý thư mục Replay và ghép nối thiết bị."
            : "Sign in at the top right to manage your Replay folders and paired devices."}
        </p>
      </div>
    );
  }

  const folderStats =
    desktopStatus?.folderStats ??
    (desktopStatus?.replayFolders ?? []).map((p) => ({ path: p, replayCount: 0 }));
  const desktopStatusExt = desktopStatus as
    | (DesktopStatusInfo & { pendingUploadCount?: number; popupDisplayId?: number | null })
    | null;
  const pendingUploadCount = desktopStatusExt?.pendingUploadCount ?? 0;
  const pairingServerUrl =
    (import.meta.env.VITE_API_URL as string | undefined) || window.location.origin;

  return (
    <div className="space-y-6">
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 max-w-sm rounded-xl border border-sky-500/40 bg-sky-950/95 px-4 py-3 text-xs font-semibold text-sky-100 shadow-2xl backdrop-blur">
          {toast}
        </div>
      )}
      {/* TZP.GG Desktop App Settings & Watched OneDrive/Documents Replay Folders */}
      <section className="rounded-2xl border border-sky-500/35 bg-gradient-to-br from-[#0f1c33] via-[#0d1526] to-[#0a0f1c] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-sky-400 uppercase">
              <Monitor className="h-4 w-4" />
              {desktopBridge
                ? t("devices.desktopBadgeActive", { version: desktopStatus?.version ?? "0.4.0" })
                : t("devices.desktopBadgeWeb")}
            </div>
            <h1 className="text-2xl font-black text-white">
              {isVi
                ? "Cài đặt Thư mục Replay & Mở trực tiếp trong SC2"
                : "Replay Folder Watcher & Direct SC2 Launcher"}
            </h1>
            <p className="max-w-2xl text-xs text-slate-300">
              {desktopBridge
                ? isVi
                  ? "Desktop App tự động dò toàn bộ thư mục StarCraft II trên Windows & OneDrive, theo dõi 4 pha trạng thái từ localhost:6119 và hỗ trợ mở thẳng file .SC2Replay trong game."
                  : "Desktop App automatically detects Windows & OneDrive StarCraft II folders, tracks the 4-phase localhost:6119 state machine, and launches .SC2Replay files directly in StarCraft II."
                : isVi
                  ? "Bạn đang xem trên trình duyệt web. Hãy mở ứng dụng TZP.GG Desktop (App/desktop) để bật tự động theo dõi thư mục OneDrive/Documents, Live Scouting 4 pha và nút Mở xem trong SC2."
                  : "You are currently in a standard web browser. Launch TZP.GG Desktop (App/desktop) to enable automatic OneDrive/Documents replay watching, 4-phase Live Scouting, and direct SC2 replay launch."}
            </p>
          </div>

          {desktopBridge && desktopStatus && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleChooseReplayFolder()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-sky-500/60 hover:text-white"
              >
                <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
                {isVi ? "Chọn thêm thư mục Replay" : "Add Replay Folder"}
              </button>
              <button
                type="button"
                onClick={() => void handleToggleAutoUpload()}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                  desktopStatus.autoUploadPaused
                    ? "border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                    : "border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                }`}
              >
                {desktopStatus.autoUploadPaused ? (
                  <>
                    <PlayCircle className="h-3.5 w-3.5" />
                    {isVi ? "Tiếp tục Auto-Upload" : "Resume Auto-Upload"}
                  </>
                ) : (
                  <>
                    <PauseCircle className="h-3.5 w-3.5" />
                    {isVi ? "Auto-Upload: Đang bật" : "Auto-Upload: Active"}
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleScanLocalReplays()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-black text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
              >
                <FolderSearch className="h-3.5 w-3.5" />
                {scanning
                  ? isVi
                    ? "Đang quét..."
                    : "Scanning..."
                  : isVi
                    ? "Quét & Tải Replay lên"
                    : "Scan & Upload Replays"}
              </button>
            </div>
          )}
        </div>

        {desktopBridge && desktopStatus && (
          <div className="mt-5 space-y-3">
            {/* SC2 Client & Live State Summary Row */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  {isVi ? "Trạng thái SC2 (localhost:6119)" : "SC2 Live Phase (localhost:6119)"}
                </div>
                <div className="font-mono-tabular mt-1 text-sm font-black text-sky-300">
                  {SC2_PHASE_LABELS[desktopStatus.sc2State]?.[isVi ? "vi" : "en"] ??
                    localizeDeviceStatus(desktopStatus.sc2State, locale)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  {isVi ? "Client StarCraft II trên máy" : "Local StarCraft II Client"}
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {desktopStatus.sc2Installed
                      ? isVi
                        ? "Đã sẵn sàng mở trực tiếp .SC2Replay"
                        : "Ready for direct .SC2Replay launch"
                      : isVi
                        ? "Dùng trình liên kết .SC2Replay của Windows"
                        : "Uses Windows .SC2Replay file association"}
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  {isVi ? "File tự tải gần nhất" : "Last Auto-Uploaded Replay"}
                </div>
                <div className="mt-1 truncate font-mono-tabular text-xs font-semibold text-slate-200">
                  {desktopStatus.lastUploadedFile || (isVi ? "Chưa có trận mới" : "No new match yet")}
                </div>
              </div>
            </div>

            {/* Loading Popup monitor + persistent retry queue (A1) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  {isVi ? "Màn hình hiển thị Loading Popup" : "Loading Popup Display"}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    value={popupDisplayInput}
                    onChange={(e) => setPopupDisplayInput(e.target.value)}
                    placeholder={isVi ? "Tự động (theo con trỏ)" : "Auto (cursor)"}
                    className="font-mono-tabular w-36 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
                  />
                  <button
                    type="button"
                    disabled={!popupDisplayInput.trim()}
                    onClick={() => {
                      const parsed = Number.parseInt(popupDisplayInput, 10);
                      if (Number.isFinite(parsed)) void handleSetPopupDisplay(parsed);
                    }}
                    className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                  >
                    {isVi ? "Ghim" : "Pin"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSetPopupDisplay(null)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:text-white"
                  >
                    {isVi ? "Theo con trỏ" : "Follow cursor"}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  {isVi
                    ? "Mặc định popup nằm trên màn hình đang chứa con trỏ chuột. Nhập Display ID (trống = tự động) để ghim cố định."
                    : "By default the popup appears on the display under your mouse cursor. Enter a Display ID (empty = auto) to pin it."}
                </p>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
                <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  {isVi ? "Replay chờ gửi lại (A1)" : "Pending Replay Uploads (A1)"}
                </div>
                <div className="font-mono-tabular mt-1 flex items-baseline gap-2 text-sm font-black text-amber-300">
                  {pendingUploadCount}
                  <span className="text-[11px] font-medium text-slate-400">
                    {isVi ? "file đang chờ" : "queued files"}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  {isVi
                    ? "File lỗi được thử lại 2s → 5s → 15s rồi giữ lại tới lần đăng nhập / tiếp tục kế tiếp."
                    : "Failed files retry at 2s → 5s → 15s, then stay parked until the next sign-in / resume."}
                </p>
              </div>
            </div>

            {/* Watched Replay Folders List */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-300">
                <span>
                  {isVi
                    ? `Đường dẫn thư mục Replay đang theo dõi (${folderStats.length})`
                    : `Watched Replay Folder Paths (${folderStats.length})`}
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  {desktopBridge.toggleIncludeUnsavedReplays && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                      <input
                        type="checkbox"
                        checked={Boolean(desktopStatus.includeUnsavedReplays)}
                        onChange={() => void handleToggleIncludeUnsaved()}
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-sky-500"
                      />
                      <span>
                        {isVi
                          ? "Quét thêm trận luyện tập / AI (Replays\\Unsaved)"
                          : "Include practice / AI (Replays\\Unsaved)"}
                      </span>
                    </label>
                  )}
                  <span className="text-[11px] font-normal text-slate-400">
                    {isVi ? "Đệ quy đa tài khoản · Documents & OneDrive" : "Multi-account recursive · Documents & OneDrive"}
                  </span>
                </div>
              </div>
              {folderStats.length === 0 ? (
                <p className="text-xs text-amber-300">
                  {isVi
                    ? "Chưa tìm thấy thư mục Replays\\Multiplayer mặc định. Hãy bấm 'Chọn thêm thư mục Replay' ở trên."
                    : "No default Replays\\Multiplayer folder found. Click 'Add Replay Folder' above."}
                </p>
              ) : (
                <div className="space-y-2">
                  {folderStats.map((f) => (
                    <div
                      key={f.path}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0b1220] px-3 py-2 text-xs"
                    >
                      <span className="break-all font-mono-tabular text-emerald-300">{f.path}</span>
                      <span className="font-mono-tabular shrink-0 rounded bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-200">
                        {f.replayCount} .SC2Replay
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {desktopStatus.lastUploadError && (
              <div
                className={`rounded-xl border px-4 py-2.5 text-xs ${
                  desktopStatus.lastUploadError.authError
                    ? "border-rose-500/50 bg-rose-950/40 text-rose-100"
                    : "border-amber-500/45 bg-amber-950/35 text-amber-100"
                }`}
              >
                <div className="flex items-start gap-2 font-bold">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <div>
                      {desktopStatus.lastUploadError.authError
                        ? isVi
                          ? "Lỗi xác thực khi đẩy Replay (HTTP 401)"
                          : "Replay Upload Authentication Error (HTTP 401)"
                        : isVi
                          ? "Lỗi tải Replay gần nhất"
                          : "Latest Replay Upload Error"}
                    </div>
                    <p className="mt-0.5 font-normal opacity-90">
                      {desktopStatus.lastUploadError.filename
                        ? `${desktopStatus.lastUploadError.filename}: `
                        : ""}
                      {desktopStatus.lastUploadError.message}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {scanMsg && (
              <div
                className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
                  scanTone === "error"
                    ? "border-rose-500/50 bg-rose-950/40 text-rose-100"
                    : scanTone === "warn"
                      ? "border-amber-500/45 bg-amber-950/35 text-amber-100"
                      : "border-emerald-500/35 bg-emerald-950/30 text-emerald-200"
                }`}
              >
                <div>{scanMsg}</div>
                {scanFailures.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t border-white/10 pt-2 font-mono-tabular text-[11px] font-normal">
                    {scanFailures.slice(0, 5).map((item) => (
                      <li key={`${item.filename}-${item.message}`} className="break-all">
                        • {item.filename}: {item.message}
                      </li>
                    ))}
                    {scanFailures.length > 5 && (
                      <li className="opacity-75">
                        {isVi
                          ? `…và ${scanFailures.length - 5} file lỗi khác (sẽ tự thử lại ở lần quét sau).`
                          : `…and ${scanFailures.length - 5} more failed file(s) (eligible for retry on next scan).`}
                      </li>
                    )}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Go Local Agent Device Pairing Card */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#121c33] via-[#0e1526] to-[#0a0f1c] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-sky-400 uppercase">
              <ShieldCheck className="h-4 w-4" />
              {t("devices.scopedTokenBadge")}
            </div>
            <h2 className="text-xl font-black text-white">
              {isVi ? "Ghép nối Agent chạy ngầm nhẹ (Go Systray)" : "Pair Lightweight Background Agent (Go Systray)"}
            </h2>
            <p className="text-sm text-slate-300">
              {isVi
                ? "Tạo mã ghép nối 6 ký tự (hết hạn sau 5 phút) nếu bạn muốn dùng bản Agent chạy ngầm siêu nhẹ riêng biệt thay cho Desktop App. Token lưu dạng băm SHA-256 và có thể thu hồi tức thì."
                : "Generate a 6-character pairing code (5-minute expiry) if you prefer the standalone lightweight Go Systray Agent. Tokens are stored as SHA-256 hashes and can be revoked instantly."}
            </p>
          </div>

          <button
            type="button"
            disabled={creatingCode}
            onClick={() => void handleInitPair()}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-3 text-sm font-black text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            {creatingCode
              ? "..."
              : isVi
                ? "Kết nối máy tính (Tạo mã 6 ký tự)"
                : "Pair New PC (Generate 6-Char Code)"}
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {pairing && (
          <div className="mt-6 rounded-2xl border border-sky-500/40 bg-slate-950/80 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold tracking-wider text-sky-300 uppercase">
                  {isVi ? "Mã ghép nối thiết bị của bạn" : "Your 6-Character Pairing Code"}
                </div>
                <div className="font-mono-tabular mt-1 text-4xl font-black tracking-[0.28em] text-white">
                  {pairing.code}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono-tabular inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-300">
                  <Clock className="h-3.5 w-3.5" />
                  {Math.floor(remainingSec / 60)}:{String(remainingSec % 60).padStart(2, "0")}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-700"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? t("common.copied") : t("common.copy")}
                </button>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-slate-800 bg-[#0b101d] p-3 text-xs text-slate-300">
              <div className="font-semibold text-slate-400">
                {isVi ? "Copy nguyên lệnh này chạy trong thư mục App/agent trên Windows:" : "Run this exact command in App/agent on Windows:"}
              </div>
              <code className="mt-1 block font-mono-tabular text-emerald-300">
                .\dist\tzp-agent-cli.exe pair --code {pairing.code} --server {pairingServerUrl}
              </code>
            </div>
          </div>
        )}
      </section>

      {/* Paired Devices Table */}
      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-bold text-white">
            <Laptop className="h-5 w-5 text-sky-400" />
            {isVi ? "Thiết bị đã ghép nối" : "Paired Devices"}
          </h2>
          <button
            type="button"
            onClick={() => void loadDevices()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {isVi ? "Làm mới" : "Refresh"}
          </button>
        </div>

        {devices.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-8 text-center text-sm text-slate-400">
            {isVi
              ? "Chưa có thiết bị Go Agent nào được ghép nối. (Nếu bạn dùng TZP.GG Desktop App thì không cần bước ghép nối mã 6 ký tự)."
              : "No standalone Go Agent devices paired yet. (TZP.GG Desktop App works automatically upon sign-in without manual pairing)."}
          </div>
        ) : (
          <div className="space-y-3">
            {devices.map((dev) => {
              const statusColor =
                dev.status === "IN_GAME"
                  ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                  : dev.status === "LOADING"
                    ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                    : dev.status === "ONLINE" || dev.status === "IDLE"
                      ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                      : "bg-slate-800 text-slate-400";
              return (
                <div
                  key={dev.tokenId}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0c1322] p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-white">{dev.deviceName}</span>
                      <span className={`font-mono-tabular rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusColor}`}>
                        {localizeDeviceStatus(dev.status, locale)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span>
                        {t("devices.scopesLabel")} {dev.scopes.join(", ")}
                      </span>
                      <span>·</span>
                      <span>
                        {isVi ? "Hoạt động cuối:" : "Last seen:"}{" "}
                        {new Date(dev.lastSeenAt).toLocaleString(isVi ? "vi-VN" : "en-US")}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleRevoke(dev.tokenId)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {isVi ? "Thu hồi (Revoke)" : "Revoke"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
