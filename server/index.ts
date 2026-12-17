import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { RoomManager, TICK_HZ } from "./roomManager";

export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  "https://cumvoteaza.ncmihai.dev",
  "https://heaven.ncmihai.dev",
  "http://localhost:5174",
  "http://127.0.0.1:5174",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://localhost:3000",
];

export interface GameServerOptions {
  host?: string;
  port?: number;
  allowedOrigins?: readonly string[];
}

export interface RunningGameServer {
  port: number;
  close(): Promise<void>;
}

const MAX_PAYLOAD_BYTES = 4096;
const HEARTBEAT_MS = 30_000;
const STEP_MS = 1000 / TICK_HZ;
const MAX_CATCHUP_TICKS = 3;

function rawDataToString(data: RawData): string {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.from(data).toString("utf8");
}

export async function startGameServer(opts: GameServerOptions = {}): Promise<RunningGameServer> {
  const host = opts.host ?? process.env.HOST ?? "127.0.0.1";
  const envPort = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : Number.NaN;
  const port = opts.port ?? (Number.isFinite(envPort) ? envPort : 3010);
  const envOrigins = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
  const allowedSet = new Set(opts.allowedOrigins ?? envOrigins ?? DEFAULT_ALLOWED_ORIGINS);

  const manager = new RoomManager();
  const startedAt = Date.now();
  const isAlive = new WeakMap<WebSocket, boolean>();

  const server = http.createServer((req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && urlPath === "/health") {
      const stats = manager.getStats();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(
        JSON.stringify({
          ok: true,
          rooms: stats.rooms,
          players: stats.players,
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
        }),
      );
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  });

  const wss = new WebSocketServer({
    server,
    maxPayload: MAX_PAYLOAD_BYTES,
    perMessageDeflate: {
      threshold: 1024,
      zlibDeflateOptions: { level: 1 },
    },
    verifyClient: (info, done) => {
      const origin = info.origin;
      if (!origin || allowedSet.has(origin)) {
        done(true);
      } else {
        done(false, 403, "Forbidden origin");
      }
    },
  });

  wss.on("connection", (ws: WebSocket) => {
    isAlive.set(ws, true);
    const clientId = manager.handleConnect(
      {
        send(data: string) {
          if (ws.readyState === WebSocket.OPEN) ws.send(data);
        },
        close(code?: number, reason?: string) {
          ws.close(code, reason);
        },
      },
      Date.now(),
    );

    ws.on("pong", () => {
      isAlive.set(ws, true);
    });

    ws.on("message", (data: RawData, isBinary: boolean) => {
      if (isBinary) return;
      manager.handleRawMessage(clientId, rawDataToString(data), Date.now());
    });

    ws.on("close", () => {
      manager.handleDisconnect(clientId, Date.now());
    });

    ws.on("error", () => {
      manager.handleDisconnect(clientId, Date.now());
    });
  });

  // Drift-compensating 60 Hz fixed-timestep accumulator (clamped catch-up prevents GC spiral of death)
  let lastPerf = performance.now();
  let accumulator = 0;
  const tickTimer = setInterval(() => {
    const nowPerf = performance.now();
    accumulator += Math.max(0, Math.min(STEP_MS * MAX_CATCHUP_TICKS * 2, nowPerf - lastPerf));
    lastPerf = nowPerf;
    let ran = 0;
    const wallNow = Date.now();
    while (accumulator >= STEP_MS && ran < MAX_CATCHUP_TICKS) {
      accumulator -= STEP_MS;
      ran += 1;
      manager.tickAll(wallNow);
    }
    if (ran === MAX_CATCHUP_TICKS && accumulator > STEP_MS) {
      accumulator = 0;
    }
  }, 8);

  const heartbeatTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (isAlive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      isAlive.set(ws, false);
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }, HEARTBEAT_MS);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const boundPort = typeof addr === "object" && addr ? addr.port : port;

  let closed = false;
  return {
    port: boundPort,
    async close() {
      if (closed) return;
      closed = true;
      clearInterval(tickTimer);
      clearInterval(heartbeatTimer);
      for (const ws of wss.clients) {
        try {
          ws.close(1001, "Server shutting down");
        } catch {
          ws.terminate();
        }
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

const isMain =
  typeof process.argv[1] === "string" && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  startGameServer()
    .then((running) => {
      console.log(`[politicians-heaven] Co-op server listening on ${process.env.HOST ?? "127.0.0.1"}:${running.port}`);
      const shutdown = () => {
        void running.close().finally(() => process.exit(0));
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    })
    .catch((err) => {
      console.error("[politicians-heaven] Failed to start server:", err);
      process.exit(1);
    });
}
