import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  KeyRound,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { AgentConnectionPayload, AgentDeviceDTO } from "@tzp/shared-types";
import { useAuth } from "../app/AuthContext";
import { api } from "../lib/api";
import { getSocket } from "../lib/socket";

export function DevicesPage() {
  const { user, locale } = useAuth();
  const isVi = locale === "vi";

  const [devices, setDevices] = useState<AgentDeviceDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [pairing, setPairing] = useState<{ code: string; expiresAt: number } | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [creatingCode, setCreatingCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await api.listAgentDevices();
      setDevices(res.devices);
    } catch {
      // Ignore if DB unavailable
    } finally {
      setLoading(false);
    }
  }, [user]);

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

  const handleInitPair = async () => {
    setCreatingCode(true);
    setError(null);
    try {
      const res = await api.initAgentPairing();
      setPairing({ code: res.code, expiresAt: new Date(res.expiresAt).getTime() });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create pairing code");
    } finally {
      setCreatingCode(false);
    }
  };

  const handleRevoke = async (tokenId: string) => {
    await api.revokeAgentDevice(tokenId);
    setDevices((prev) => prev.filter((d) => d.tokenId !== tokenId));
  };

  const handleCopyCode = async () => {
    if (!pairing) return;
    await navigator.clipboard.writeText(pairing.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-10 text-center">
        <h1 className="text-2xl font-black text-white">
          {isVi ? "Quản lý Thiết bị & Local Desktop Agent" : "Device Pairing & Local Desktop Agent"}
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          {isVi
            ? "Hãy đăng nhập ở góc trên phải để tạo mã ghép nối 6 ký tự cho máy tính của bạn."
            : "Sign in at the top right to generate a 6-character pairing code for your PC."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Device Pairing Card */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#121c33] via-[#0e1526] to-[#0a0f1c] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-sky-400 uppercase">
              <ShieldCheck className="h-4 w-4" />
              Scoped Agent Token (`agent:scout`, `agent:upload`) · Windows DPAPI
            </div>
            <h1 className="text-2xl font-black text-white">
              {isVi ? "Kết nối Máy tính (TZP Local Agent)" : "Pair Your PC (TZP Local Agent)"}
            </h1>
            <p className="text-sm text-slate-300">
              {isVi
                ? "Tạo mã ghép nối 6 ký tự (hết hạn sau 5 phút) để cấp Scoped Token tối thiểu quyền cho ứng dụng chạy ngầm Go Systray. Token chỉ lưu dạng băm SHA-256 trên server và có thể thu hồi tức thì."
                : "Generate a 6-character pairing code (5-minute expiry) to issue a least-privilege Scoped Token for the Go Systray Agent. Only the SHA-256 hash is stored on the server and can be revoked instantly."}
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
                  {copied ? (isVi ? "Đã chép" : "Copied") : "Copy"}
                </button>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-slate-800 bg-[#0b101d] p-3 text-xs text-slate-300">
              <div className="font-semibold text-slate-400">
                {isVi ? "Copy nguyên lệnh này chạy trong thư mục App/agent trên Windows:" : "Run this exact command in App/agent on Windows:"}
              </div>
              <code className="mt-1 block font-mono-tabular text-emerald-300">
                .\dist\tzp-agent-cli.exe pair --code {pairing.code} --server http://localhost:4000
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
              ? "Chưa có thiết bị nào được ghép nối. Bấm nút \"Kết nối máy tính\" ở trên để bắt đầu."
              : "No paired devices yet. Click \"Pair New PC\" above to connect your Local Desktop Agent."}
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
                        {dev.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span>Scopes: {dev.scopes.join(", ")}</span>
                      <span>·</span>
                      <span>
                        {isVi ? "Hoạt động cuối:" : "Last seen:"}{" "}
                        {new Date(dev.lastSeenAt).toLocaleString()}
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
