import { afterEach, describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION, type ServerMessage } from "./protocol";
import { RoomClient, formatHostLabel, resolveServerUrl, type ConnectionStatus } from "./roomClient";

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly url: string;
  readyState = FakeWebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }

  emitOpen(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  emitMessage(data: string): void {
    this.onmessage?.({ data });
  }

  emitDrop(): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }
}

afterEach(() => {
  FakeWebSocket.instances = [];
  vi.useRealTimers();
});

describe("net/roomClient", () => {
  it("resolves default dev/prod URLs and host labels cleanly", () => {
    expect(resolveServerUrl("", true)).toBe("ws://127.0.0.1:3010");
    expect(resolveServerUrl("", false)).toBe("wss://heaven.ncmihai.dev");
    expect(resolveServerUrl("wss://custom.dev ", false)).toBe("wss://custom.dev");
    expect(formatHostLabel("ws://127.0.0.1:3010")).toBe("127.0.0.1:3010");
    expect(formatHostLabel("wss://heaven.ncmihai.dev")).toBe("heaven.ncmihai.dev");
  });

  it("connects lazily, sends list_rooms & 10s ping heartbeat, tracks latency, and ignores malformed JSON", () => {
    vi.useFakeTimers();
    const statuses: ConnectionStatus[] = [];
    const received: ServerMessage[] = [];
    const client = new RoomClient(
      {
        onMessage: (m) => received.push(m),
        onStatusChange: (s) => statuses.push(s),
      },
      "ws://127.0.0.1:3010",
      FakeWebSocket as unknown as typeof WebSocket,
    );
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(client.getStatus()).toBe("disconnected");

    client.connect();
    expect(FakeWebSocket.instances).toHaveLength(1);
    const ws = FakeWebSocket.instances[0]!;
    ws.emitOpen();
    expect(client.getStatus()).toBe("connected");
    expect(JSON.parse(ws.sent[0]!)).toEqual({ type: "list_rooms" });

    ws.emitMessage("{bad json");
    expect(received).toHaveLength(0);
    ws.emitMessage(JSON.stringify({ type: "welcome", serverVersion: PROTOCOL_VERSION }));
    expect(received).toHaveLength(1);

    vi.advanceTimersByTime(10_000);
    const pingMsg = JSON.parse(ws.sent[1]!) as { type: string; t: number };
    expect(pingMsg.type).toBe("ping");
    vi.advanceTimersByTime(45);
    ws.emitMessage(JSON.stringify({ type: "pong", t: pingMsg.t }));
    expect(client.getLatencyMs()).toBe(45);
    expect(statuses).toEqual(["connecting", "connected", "connected"]);
  });

  it("sends its version with create and join, and drops a server of another version", () => {
    const received: ServerMessage[] = [];
    const client = new RoomClient(
      { onMessage: (m) => received.push(m), onStatusChange: () => {} },
      "ws://127.0.0.1:3010",
      FakeWebSocket as unknown as typeof WebSocket,
    );
    client.connect();
    const ws = FakeWebSocket.instances[0]!;
    ws.emitOpen();
    client.send({ type: "join_room", code: "ABCD", playerName: "P", characterId: "vadim" });
    expect(JSON.parse(ws.sent.at(-1)!)).toMatchObject({ version: PROTOCOL_VERSION });

    ws.emitMessage(JSON.stringify({ type: "welcome", serverVersion: "0.4.0" }));
    expect(received).toEqual([expect.objectContaining({ type: "error", code: "VERSION" })]);
    expect(client.getStatus()).toBe("disconnected");
  });

  it("retries with 1500/3000/6000 ms backoff then enters offline, supports retry(), and never reconnects after disconnect()", () => {
    vi.useFakeTimers();
    let unexpected = 0;
    const client = new RoomClient(
      {
        onMessage: () => {},
        onStatusChange: () => {},
        onUnexpectedClose: () => {
          unexpected += 1;
        },
      },
      "ws://127.0.0.1:3010",
      FakeWebSocket as unknown as typeof WebSocket,
    );

    client.connect();
    FakeWebSocket.instances[0]!.emitDrop(); // attempt 1 -> wait 1500
    vi.advanceTimersByTime(1499);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);

    FakeWebSocket.instances[1]!.emitDrop(); // attempt 2 -> wait 3000
    vi.advanceTimersByTime(3000);
    expect(FakeWebSocket.instances).toHaveLength(3);

    FakeWebSocket.instances[2]!.emitDrop(); // attempt 3 -> wait 6000
    vi.advanceTimersByTime(6000);
    expect(FakeWebSocket.instances).toHaveLength(4);

    FakeWebSocket.instances[3]!.emitDrop(); // exhausted -> offline
    expect(client.getStatus()).toBe("offline");
    vi.advanceTimersByTime(30_000);
    expect(FakeWebSocket.instances).toHaveLength(4);
    expect(unexpected).toBe(0); // never reached "connected"

    client.retry();
    expect(FakeWebSocket.instances).toHaveLength(5);
    FakeWebSocket.instances[4]!.emitOpen();
    FakeWebSocket.instances[4]!.emitDrop();
    expect(unexpected).toBe(1);

    client.disconnect();
    expect(client.getStatus()).toBe("disconnected");
    vi.advanceTimersByTime(30_000);
    expect(FakeWebSocket.instances).toHaveLength(5);
    expect(unexpected).toBe(1);
  });
});
