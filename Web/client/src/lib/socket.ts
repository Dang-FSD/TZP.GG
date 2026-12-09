import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@tzp/shared-types";

const SOCKET_URL = (import.meta.env.VITE_API_URL as string | undefined) || undefined;

let socketRef: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;

export function getSocket(): Socket<ServerToClientEvents, ClientToServerEvents> {
  if (!socketRef) {
    socketRef = io(SOCKET_URL, {
      autoConnect: true,
      transports: ["websocket", "polling"],
      auth: () => ({ token: localStorage.getItem("tzp_token") || undefined }),
    });
  }
  return socketRef;
}

export function reconnectSocketWithAuth(): void {
  if (socketRef) {
    socketRef.disconnect();
    socketRef.connect();
  }
}
