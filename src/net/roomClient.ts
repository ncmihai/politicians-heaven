import { PROTOCOL_VERSION, VERSION_MISMATCH, type ClientMessage, type ServerMessage } from "./protocol";

export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "offline";

export interface RoomClientCallbacks {
  onMessage: (msg: ServerMessage) => void;
  onStatusChange: (status: ConnectionStatus, latencyMs: number | null) => void;
  onUnexpectedClose?: () => void;
}

const BACKOFF_MS = [1500, 3000, 6000] as const;
const PING_INTERVAL_MS = 10_000;
const WS_OPEN = 1;
const WS_CONNECTING = 0;

export function resolveServerUrl(envUrl?: string, isDev?: boolean): string {
  const trimmed = envUrl?.trim();
  if (trimmed) return trimmed;
  return isDev ? "ws://127.0.0.1:3010" : "wss://heaven.ncmihai.dev";
}

export function formatHostLabel(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

export class RoomClient {
  private readonly cb: RoomClientCallbacks;
  private readonly url: string;
  private readonly hostLabel: string;
  private readonly wsCtor: typeof WebSocket;

  private ws: WebSocket | null = null;
  private status: ConnectionStatus = "disconnected";
  private latencyMs: number | null = null;
  private retryAttempt = 0;
  private intentionalClose = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(cb: RoomClientCallbacks, url?: string, wsCtor?: typeof WebSocket) {
    this.cb = cb;
    const metaEnv = (import.meta as { env?: { VITE_MP_SERVER_URL?: string; DEV?: boolean } }).env;
    this.url = url ?? resolveServerUrl(metaEnv?.VITE_MP_SERVER_URL, Boolean(metaEnv?.DEV));
    this.hostLabel = formatHostLabel(this.url);
    this.wsCtor = wsCtor ?? WebSocket;
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  getHostLabel(): string {
    return this.hostLabel;
  }

  getLatencyMs(): number | null {
    return this.latencyMs;
  }

  connect(): void {
    if (this.ws && (this.ws.readyState === WS_OPEN || this.ws.readyState === WS_CONNECTING)) {
      return;
    }
    this.clearTimers();
    this.intentionalClose = false;
    this.openSocket();
  }

  retry(): void {
    this.clearTimers();
    this.retryAttempt = 0;
    if (this.ws) {
      this.intentionalClose = true;
      try {
        this.ws.close();
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }
    this.intentionalClose = false;
    this.openSocket();
  }

  disconnect(): void {
    this.clearTimers();
    this.retryAttempt = 0;
    this.latencyMs = null;
    this.intentionalClose = true;
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.close();
      } catch {
        // Ignore close error
      }
    }
    this.setStatus("disconnected");
  }

  send(msg: ClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return false;
    try {
      const versioned = msg.type === "create_room" || msg.type === "join_room";
      this.ws.send(JSON.stringify(versioned ? { ...msg, version: PROTOCOL_VERSION } : msg));
      return true;
    } catch {
      return false;
    }
  }

  private openSocket(): void {
    this.setStatus("connecting");
    let sock: WebSocket;
    try {
      sock = new this.wsCtor(this.url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = sock;

    sock.onopen = () => {
      if (this.ws !== sock) return;
      this.retryAttempt = 0;
      this.setStatus("connected");
      this.send({ type: "list_rooms" });
      this.pingTimer = setInterval(() => {
        this.send({ type: "ping", t: Date.now() });
      }, PING_INTERVAL_MS);
    };

    sock.onmessage = (ev) => {
      if (this.ws !== sock || typeof ev.data !== "string") return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== "object") return;
      const msg = parsed as ServerMessage & { type?: unknown };
      if (msg.type === "welcome" && msg.serverVersion !== PROTOCOL_VERSION) {
        // Another version simulates another game: better no co-op than a broken one
        this.disconnect();
        this.cb.onMessage({ type: "error", code: "VERSION", message: VERSION_MISMATCH });
        return;
      }
      if (msg.type === "pong" && typeof msg.t === "number") {
        this.latencyMs = Math.max(0, Math.round(Date.now() - msg.t));
        this.cb.onStatusChange(this.status, this.latencyMs);
        return;
      }
      this.cb.onMessage(msg as ServerMessage);
    };

    sock.onerror = () => {
      // onclose drives status transition & retry cleanly
    };

    sock.onclose = () => {
      if (this.ws !== sock) return;
      this.ws = null;
      this.clearPing();
      this.latencyMs = null;
      const wasConnected = this.status === "connected";
      if (this.intentionalClose) {
        this.intentionalClose = false;
        this.setStatus("disconnected");
        return;
      }
      if (wasConnected) {
        this.cb.onUnexpectedClose?.();
      }
      this.scheduleRetry();
    };
  }

  private scheduleRetry(): void {
    if (this.retryAttempt >= BACKOFF_MS.length) {
      this.setStatus("offline");
      return;
    }
    const delay = BACKOFF_MS[this.retryAttempt]!;
    this.retryAttempt += 1;
    this.setStatus("connecting");
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.intentionalClose) this.openSocket();
    }, delay);
  }

  private setStatus(next: ConnectionStatus): void {
    if (this.status === next && next !== "connected") return;
    this.status = next;
    this.cb.onStatusChange(this.status, this.latencyMs);
  }

  private clearPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearPing();
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }
}
