import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@tzp/shared-types";

const SOCKET_URL =
  ((import.meta.env.VITE_SOCKET_URL as string | undefined) || "").trim().replace(/\/+$/, "") ||
  ((import.meta.env.VITE_API_URL as string | undefined) || "").trim().replace(/\/+$/, "") ||
  undefined;

type TzpSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socketRef: TzpSocket | null = null;

export function getSocket(): TzpSocket {
  if (!socketRef) {
    socketRef = io(SOCKET_URL, {
      autoConnect: true,
      transports: ["websocket", "polling"],
      // socket.io-client v4 resolves `auth` through this callback: returning an object
      // is ignored, so the CONNECT packet would never carry the JWT (CLI-R01).
      auth: (cb) => cb({ token: localStorage.getItem("tzp_token") || undefined }),
    });
  }
  return socketRef;
}

/**
 * Run `fn` on every (re)connection of the shared socket — immediately when the
 * socket is already connected, then again after each reconnect.
 *
 * Pages must use this to re-join their rooms (`room:join_match`) because
 * Socket.io drops all room memberships when the transport reconnects (CLI-R02).
 * Returns an unsubscribe function for `useEffect` cleanup.
 */
export function onSocketConnect(fn: () => void): () => void {
  const socket = getSocket();
  const handler = () => fn();
  socket.on("connect", handler);
  if (socket.connected) fn();
  return () => {
    socket.off("connect", handler);
  };
}

export function reconnectSocketWithAuth(): void {
  if (socketRef) {
    socketRef.disconnect();
    socketRef.connect();
  }
}
