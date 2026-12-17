import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { PROTOCOL_VERSION, type ServerMessage } from "../src/net/protocol";
import { startGameServer, type RunningGameServer } from "./index";

let active: RunningGameServer | null = null;

afterEach(async () => {
  if (active) {
    await active.close();
    active = null;
  }
});

describe("server/index", () => {
  it("serves /health, enforces Origin allowlist, and exchanges welcome + ping/pong", async () => {
    active = await startGameServer({ host: "127.0.0.1", port: 0, allowedOrigins: ["http://127.0.0.1:5174"] });
    const base = `http://127.0.0.1:${active.port}`;

    const h1 = (await (await fetch(`${base}/health`)).json()) as { ok: boolean; rooms: number; players: number; uptimeSec: number };
    expect(h1.ok).toBe(true);
    expect(h1.rooms).toBe(0);
    expect(h1.players).toBe(0);
    expect(typeof h1.uptimeSec).toBe("number");

    // Disallowed origin rejected
    await expect(
      new Promise<void>((resolve, reject) => {
        const bad = new WebSocket(`ws://127.0.0.1:${active!.port}`, { origin: "https://evil.example" });
        bad.once("open", () => {
          bad.close();
          resolve();
        });
        bad.once("error", (err) => reject(err));
      }),
    ).rejects.toThrow();

    // Allowed origin accepted
    const ws = new WebSocket(`ws://127.0.0.1:${active.port}`, { origin: "http://127.0.0.1:5174" });
    const welcome = await new Promise<ServerMessage>((resolve, reject) => {
      ws.once("message", (data) => resolve(JSON.parse(data.toString()) as ServerMessage));
      ws.once("error", reject);
    });
    expect(welcome).toEqual({ type: "welcome", serverVersion: PROTOCOL_VERSION });

    const h2 = (await (await fetch(`${base}/health`)).json()) as { players: number };
    expect(h2.players).toBe(1);

    const pong = await new Promise<ServerMessage>((resolve, reject) => {
      ws.once("message", (data) => resolve(JSON.parse(data.toString()) as ServerMessage));
      ws.once("error", reject);
      ws.send(JSON.stringify({ type: "ping", t: 12345 }));
    });
    expect(pong).toEqual({ type: "pong", t: 12345 });

    ws.close();
  });
});
