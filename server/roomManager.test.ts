import { describe, expect, it } from "vitest";
import { BRIBE_STEP } from "../src/game/bribe";
import type { RunState } from "../src/game/types";
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from "../src/net/protocol";
import {
  IDLE_LOBBY_TIMEOUT_MS,
  IDLE_RUN_TIMEOUT_MS,
  INPUT_STALE_MS,
  MAX_INPUTS_PER_SEC,
  MAX_PLAYERS,
  MAX_ROOMS,
  RoomManager,
  type ClientSocket,
} from "./roomManager";

function makeFakeSocket() {
  const rawSent: string[] = [];
  let closed = false;
  const socket: ClientSocket = {
    send(data: string) {
      rawSent.push(data);
    },
    close() {
      closed = true;
    },
  };
  return {
    socket,
    rawSent,
    isClosed: () => closed,
    messages: (): ServerMessage[] => rawSent.map((s) => JSON.parse(s) as ServerMessage),
    last: <T extends ServerMessage["type"]>(type: T): Extract<ServerMessage, { type: T }> | undefined => {
      for (let i = rawSent.length - 1; i >= 0; i--) {
        const m = JSON.parse(rawSent[i]!) as ServerMessage;
        if (m.type === type) return m as Extract<ServerMessage, { type: T }>;
      }
      return undefined;
    },
    clear: () => {
      rawSent.length = 0;
    },
  };
}

function send(mgr: RoomManager, id: string, msg: ClientMessage, nowMs = 1000): void {
  const versioned = msg.type === "create_room" || msg.type === "join_room";
  mgr.handleRawMessage(id, JSON.stringify(versioned ? { version: PROTOCOL_VERSION, ...msg } : msg), nowMs);
}

describe("RoomManager", () => {
  it("turns away a page of another version, and one too old to say its version", () => {
    const mgr = new RoomManager();
    const { socket, messages } = makeFakeSocket();
    const id = mgr.handleConnect(socket, 1000);
    const create = { type: "create_room", playerName: "Old", characterId: "vadim", isPublic: true };
    mgr.handleRawMessage(id, JSON.stringify(create), 1000);
    mgr.handleRawMessage(id, JSON.stringify({ ...create, version: "0.4.0" }), 1000);
    const errors = messages().filter((m) => m.type === "error");
    expect(errors.map((e) => e.code)).toEqual(["VERSION", "VERSION"]);
    expect(messages().some((m) => m.type === "room_state")).toBe(false);
  });

  it("sends welcome on connect and supports create/list/join/validation including private rooms", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    expect(s1.messages()[0]).toEqual({ type: "welcome", serverVersion: PROTOCOL_VERSION });

    send(mgr, c1, {
      type: "create_room",
      playerName: "  Host\u0000OneExtraLongName ",
      characterId: "vadim",
      roomName: "Sala\nParlamentului1234567890",
      isPublic: true,
      seed: "123456",
    });
    const rs = s1.last("room_state")!;
    expect(rs.youId).toBe(c1);
    expect(rs.room.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
    expect(rs.room.name).toHaveLength(24);
    expect(rs.room.members[0]!.name).toBe("Host OneExtraLon");
    expect(rs.room.members[0]!.isHost).toBe(true);
    expect(rs.room.members[0]!.ready).toBe(true);

    const s2 = makeFakeSocket();
    const c2 = mgr.handleConnect(s2.socket, 1000);
    send(mgr, c2, { type: "list_rooms" });
    expect(s2.last("room_list")!.rooms).toHaveLength(1);
    expect(s2.last("room_list")!.rooms[0]!.code).toBe(rs.room.code);

    // Private room is hidden from list_rooms
    const sPriv = makeFakeSocket();
    const cPriv = mgr.handleConnect(sPriv.socket, 1000);
    send(mgr, cPriv, { type: "create_room", playerName: "Secret", characterId: "sosoaca", isPublic: false });
    send(mgr, c2, { type: "list_rooms" });
    expect(s2.last("room_list")!.rooms).toHaveLength(1);

    // Join unknown code
    send(mgr, c2, { type: "join_room", code: "ZZZZ", playerName: "Guest", characterId: "basescu" });
    expect(s2.last("error")!.message).toContain("inexistent");

    // Lowercase code succeeds
    send(mgr, c2, { type: "join_room", code: rs.room.code.toLowerCase(), playerName: "Guest", characterId: "basescu" });
    expect(s2.last("room_state")!.room.members).toHaveLength(2);

    // Fill remaining 2 slots up to MAX_PLAYERS = 4
    for (let i = 3; i <= MAX_PLAYERS; i++) {
      const sx = makeFakeSocket();
      const cx = mgr.handleConnect(sx.socket, 1000);
      send(mgr, cx, { type: "join_room", code: rs.room.code, playerName: `P${i}`, characterId: "becali" });
      expect(sx.last("room_state")!.room.members).toHaveLength(i);
    }
    const s5 = makeFakeSocket();
    const c5 = mgr.handleConnect(s5.socket, 1000);
    send(mgr, c5, { type: "join_room", code: rs.room.code, playerName: "P5", characterId: "sosoaca" });
    expect(s5.last("error")!.message).toContain("plină");
  });

  it("enforces MAX_ROOMS = 24", () => {
    const mgr = new RoomManager();
    for (let i = 0; i < MAX_ROOMS; i++) {
      const s = makeFakeSocket();
      const c = mgr.handleConnect(s.socket, 1000);
      send(mgr, c, { type: "create_room", playerName: `H${i}`, characterId: "sosoaca", isPublic: true });
      expect(s.last("room_state")).toBeDefined();
    }
    const over = makeFakeSocket();
    const cOver = mgr.handleConnect(over.socket, 1000);
    send(mgr, cOver, { type: "create_room", playerName: "Over", characterId: "sosoaca", isPublic: true });
    expect(over.last("error")).toBeDefined();
    expect(mgr.getStats().rooms).toBe(MAX_ROOMS);
  });

  it("allows solo host start, requires guest ready for 2+, rejects mid-run join, and broadcasts shared 20 Hz snapshot", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    send(mgr, c1, { type: "create_room", playerName: "Host", characterId: "sosoaca", isPublic: true, seed: "777" });
    const code = s1.last("room_state")!.room.code;

    const s2 = makeFakeSocket();
    const c2 = mgr.handleConnect(s2.socket, 1000);
    send(mgr, c2, { type: "join_room", code, playerName: "Guest", characterId: "becali" });

    // Guest cannot change seed
    send(mgr, c2, { type: "set_seed", seed: "999" });
    expect(s1.last("room_state")!.room.seed).toBe("777");

    // Host cannot start until guest is ready
    send(mgr, c1, { type: "start_game" });
    expect(s1.last("game_started")).toBeUndefined();
    expect(s1.last("error")).toBeDefined();

    send(mgr, c2, { type: "set_character", characterId: "basescu" });
    send(mgr, c2, { type: "set_ready", ready: true });
    send(mgr, c1, { type: "start_game" });

    const gs1 = s1.last("game_started")!;
    const gs2 = s2.last("game_started")!;
    expect(gs1.youId).toBe(c1);
    expect(gs2.youId).toBe(c2);
    expect(gs1.snapshot.worldPlayerCount).toBe(2);

    // Mid-run join rejected & playing room removed from public list
    const s3 = makeFakeSocket();
    const c3 = mgr.handleConnect(s3.socket, 1000);
    send(mgr, c3, { type: "list_rooms" });
    expect(s3.last("room_list")!.rooms).toHaveLength(0);
    send(mgr, c3, { type: "join_room", code, playerName: "Late", characterId: "vadim" });
    expect(s3.last("error")!.message).toContain("început");

    // Snapshot cadence: 3 ticks emit 1 shared serialized string
    s1.clear();
    s2.clear();
    mgr.tickAll(1016);
    mgr.tickAll(1033);
    expect(s1.rawSent).toHaveLength(0);
    mgr.tickAll(1050);
    expect(s1.rawSent).toHaveLength(1);
    expect(s1.rawSent[0]).toBe(s2.rawSent[0]);

    // Solo host start works in another room
    const sSolo = makeFakeSocket();
    const cSolo = mgr.handleConnect(sSolo.socket, 1050);
    send(mgr, cSolo, { type: "create_room", playerName: "Solo", characterId: "vadim", isPublic: false });
    send(mgr, cSolo, { type: "start_game" });
    expect(sSolo.last("game_started")!.snapshot.worldPlayerCount).toBe(1);
  });

  it("latches edge-triggered inputs, clears them after tick, and tolerates malformed/rate-limited frames (Review Focus 3)", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    send(mgr, c1, { type: "create_room", playerName: "H", characterId: "sosoaca", isPublic: false });
    send(mgr, c1, { type: "start_game" });
    s1.clear();

    // Two inputs before a single tick: second clears dash, latch must keep it!
    send(
      mgr,
      c1,
      {
        type: "input",
        input: { seq: 1, moveX: 1, moveZ: 0, aimX: 5, aimZ: 0, fire: false, megaphone: false, dash: true, interact: false },
      },
      1001,
    );
    send(
      mgr,
      c1,
      {
        type: "input",
        input: { seq: 2, moveX: 0, moveZ: 0, aimX: 5, aimZ: 0, fire: false, megaphone: false, dash: false, interact: false },
      },
      1002,
    );
    mgr.tickAll(1016);
    mgr.tickAll(1033);
    mgr.tickAll(1050);
    const snap = s1.last("snapshot")!.snapshot;
    const p1 = snap.players[0]!;
    expect(p1.dt).toBeGreaterThan(0); // dashTimer active from latched packet
    expect(p1.seq).toBe(2);

    // Malformed frames & unknown pause message & NaN inputs
    expect(() => mgr.handleRawMessage(c1, "{not json", 1060)).not.toThrow();
    expect(() => mgr.handleRawMessage(c1, JSON.stringify({ type: "pause" }), 1061)).not.toThrow();
    send(
      mgr,
      c1,
      {
        type: "input",
        input: {
          seq: 3,
          moveX: Number.NaN,
          moveZ: Number.POSITIVE_INFINITY,
          aimX: Number.NaN,
          aimZ: 0,
          fire: false,
          megaphone: false,
          dash: false,
          interact: false,
          pickCardIndex: 9 as unknown as 0,
        },
      },
      1062,
    );

    // Rate-limit flood (> MAX_INPUTS_PER_SEC inside 1 second)
    for (let i = 0; i < MAX_INPUTS_PER_SEC + 30; i++) {
      send(
        mgr,
        c1,
        {
          type: "input",
          input: { seq: 100 + i, moveX: 1, moveZ: 0, aimX: 5, aimZ: 0, fire: false, megaphone: false, dash: false, interact: false },
        },
        2000 + i,
      );
    }
    mgr.tickAll(2200);
    mgr.tickAll(2216);
    mgr.tickAll(2233);
    const after = s1.last("snapshot")!.snapshot;
    expect(after.phase).toBe("playing");
    expect(Number.isFinite(after.players[0]!.x)).toBe(true);
    expect(after.players[0]!.seq).toBeLessThan(100 + MAX_INPUTS_PER_SEC);
  });

  it("transfers host on disconnect in lobby and playing, supports host_action, and evicts idle lobbies (Review Focus 4)", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    send(mgr, c1, { type: "create_room", playerName: "Host", characterId: "sosoaca", isPublic: true, seed: "abc" }, 1000);
    const code = s1.last("room_state")!.room.code;

    const s2 = makeFakeSocket();
    const c2 = mgr.handleConnect(s2.socket, 1000);
    send(mgr, c2, { type: "join_room", code, playerName: "Guest", characterId: "vadim" }, 1000);

    // Disconnect host in lobby -> guest becomes host and can start
    mgr.handleDisconnect(c1, 1100);
    expect(s2.last("room_state")!.room.hostId).toBe(c2);
    expect(s2.last("room_state")!.room.members[0]!.isHost).toBe(true);
    expect(s2.last("room_state")!.room.members[0]!.ready).toBe(true);

    // Add third player, start, then disconnect c2 while playing -> c3 becomes host and runs return_lobby
    const s3 = makeFakeSocket();
    const c3 = mgr.handleConnect(s3.socket, 1200);
    send(mgr, c3, { type: "join_room", code, playerName: "P3", characterId: "becali" }, 1200);
    send(mgr, c3, { type: "set_ready", ready: true }, 1200);
    send(mgr, c2, { type: "start_game" }, 1300);

    // While c2/c3 are playing, creating another public lobby does NOT spam them with room_list
    s3.clear();
    const sIdle = makeFakeSocket();
    const cIdle = mgr.handleConnect(sIdle.socket, 1400);
    send(mgr, cIdle, { type: "create_room", playerName: "Idle", characterId: "basescu", isPublic: true }, 1400);
    expect(s3.last("room_list")).toBeUndefined();

    // Guest host_action ignored
    send(mgr, c3, { type: "host_action", action: "return_lobby" }, 1500);
    expect(s3.last("room_state")).toBeUndefined();

    // Host c2 disconnects mid-run -> c3 promoted, snapshot immediately reflects hostId & 1 player
    mgr.handleDisconnect(c2, 1600);
    const snap = s3.last("snapshot")!.snapshot;
    expect(snap.hostId).toBe(c3);
    expect(snap.playerOrder).toEqual([c3]);

    // New host returns to lobby & restarts
    send(mgr, c3, { type: "host_action", action: "return_lobby" }, 1700);
    expect(s3.last("room_state")!.room.status).toBe("lobby");
    send(mgr, c3, { type: "start_game" }, 2400);
    s3.clear();
    // One run a second at most: building a city keeps every other room waiting
    for (let ms = 2401; ms < 3400; ms += 20) send(mgr, c3, { type: "host_action", action: "new_run" }, ms);
    expect(s3.last("game_started")).toBeUndefined();
    send(mgr, c3, { type: "host_action", action: "new_run" }, 3500);
    expect(s3.last("game_started")).toBeDefined();
    send(mgr, c3, { type: "host_action", action: "restart_same_seed" }, 4600);
    expect(s3.last("game_started")!.snapshot.baseSeedLabel).toBeDefined();

    // Ping/pong
    send(mgr, c3, { type: "ping", t: 4242 }, 4700);
    expect(s3.last("pong")).toEqual({ type: "pong", t: 4242 });

    // Idle lobby evicted after IDLE_LOBBY_TIMEOUT_MS
    mgr.tickAll(1400 + IDLE_LOBBY_TIMEOUT_MS + 100);
    expect(sIdle.last("error")).toBeDefined();
    expect(mgr.getStats().rooms).toBe(1);

    // Last player leaves -> room deleted
    mgr.handleDisconnect(c3, 1400 + IDLE_LOBBY_TIMEOUT_MS + 200);
    expect(mgr.getStats().rooms).toBe(0);
  });

  it("increments snapshot tick on disconnect (even when phase becomes defeat) and stops 20 Hz ticks once not playing", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    send(mgr, c1, { type: "create_room", playerName: "H", characterId: "sosoaca", isPublic: false }, 1000);
    const code = s1.last("room_state")!.room.code;

    const s2 = makeFakeSocket();
    const c2 = mgr.handleConnect(s2.socket, 1000);
    send(mgr, c2, { type: "join_room", code, playerName: "G", characterId: "vadim" }, 1000);
    send(mgr, c2, { type: "set_ready", ready: true }, 1000);
    send(mgr, c1, { type: "start_game" }, 1000);

    // Advance 3 ticks so snapshot at tick 3 is broadcast
    mgr.tickAll(1016);
    mgr.tickAll(1033);
    mgr.tickAll(1050);
    const tickBefore = s2.last("snapshot")!.snapshot.tick;

    // Down c2 inside room state, then disconnect c1 right after tick 3 broadcast (before tick 4)
    const roomsMap = (mgr as unknown as { rooms: Map<string, { state: { players: Record<string, { status: string }> } }> }).rooms;
    roomsMap.get(code)!.state.players[c2]!.status = "downed";

    s2.clear();
    mgr.handleDisconnect(c1, 1051);
    const defeatSnap = s2.last("snapshot")!.snapshot;
    expect(defeatSnap.phase).toBe("defeat");
    expect(defeatSnap.tick).toBeGreaterThan(tickBefore);
    expect(defeatSnap.hostId).toBe(c2);

    // Subsequent ticks while in defeat must NOT keep emitting idle 20 Hz snapshots
    s2.clear();
    for (let i = 0; i < 12; i++) mgr.tickAll(1067 + i * 16);
    expect(s2.rawSent).toHaveLength(0);
  });

  it("latches interact edge flag across packets before tickAll and clears it afterward", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    send(mgr, c1, { type: "create_room", playerName: "H", characterId: "sosoaca", isPublic: false }, 1000);
    const code = s1.last("room_state")!.room.code;
    send(mgr, c1, { type: "start_game" }, 1000);

    send(mgr, c1, { type: "input", input: { seq: 1, moveX: 0, moveZ: 0, aimX: 5, aimZ: 0, fire: false, megaphone: false, dash: false, interact: true } }, 1001);
    send(mgr, c1, { type: "input", input: { seq: 2, moveX: 0, moveZ: 0, aimX: 5, aimZ: 0, fire: false, megaphone: false, dash: false, interact: false } }, 1002);

    const roomsMap = (mgr as unknown as { rooms: Map<string, { pendingInputs: Map<string, { interact: boolean }> }> }).rooms;
    expect(roomsMap.get(code)!.pendingInputs.get(c1)!.interact).toBe(true);
    mgr.tickAll(1016);
    expect(roomsMap.get(code)!.pendingInputs.get(c1)!.interact).toBe(false);
  });

  it("takes a bribe once, keeps it across packets until the next tick, and ignores anything that is not a hand", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    send(mgr, c1, { type: "create_room", playerName: "H", characterId: "sosoaca", isPublic: false }, 1000);
    const code = s1.last("room_state")!.room.code;
    send(mgr, c1, { type: "start_game" }, 1000);
    const { state } = (mgr as unknown as { rooms: Map<string, { state: RunState }> }).rooms.get(code)!;
    const p = Object.values(state.players)[0]!;
    p.gold = 1000;
    p.pendingLevelUps = [[{ kind: "item", itemId: "plic" }, { kind: "item", itemId: "sarma" }, { kind: "item", itemId: "viteza" }]];
    const input = (seq: number, bribeFor?: unknown) => ({ seq, moveX: 0, moveZ: 0, aimX: 5, aimZ: 0, fire: false, megaphone: false, dash: false, interact: false, bribeFor: bribeFor as string });

    send(mgr, c1, { type: "input", input: input(1, { plic: 1 }) }, 1001);
    mgr.tickAll(1016);
    expect(p.bribes).toBe(0);

    send(mgr, c1, { type: "input", input: input(2, "item:plic,item:sarma,item:viteza") }, 1020);
    send(mgr, c1, { type: "input", input: input(3) }, 1021);
    mgr.tickAll(1033);
    expect(p.bribes).toBe(1);
    expect(p.gold).toBe(1000 - BRIBE_STEP);

    // The hand comes round again: the old request is gone
    p.pendingLevelUps = [[{ kind: "item", itemId: "plic" }, { kind: "item", itemId: "sarma" }, { kind: "item", itemId: "viteza" }]];
    mgr.tickAll(1050);
    expect(p.bribes).toBe(1);
  });

  it("stops a player whose client went silent, and lets them move again on the next input", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    send(mgr, c1, { type: "create_room", playerName: "H", characterId: "sosoaca", isPublic: false }, 1000);
    const code = s1.last("room_state")!.room.code;
    send(mgr, c1, { type: "start_game" }, 1000);

    type Player = { x: number; vx: number; yaw: number; fireCooldown: number };
    const rooms = (mgr as unknown as { rooms: Map<string, { state: { players: Record<string, Player> } }> }).rooms;
    const me = (): Player => rooms.get(code)!.state.players[c1]!;
    const run = (seq: number) => ({ seq, moveX: 1, moveZ: 0, aimX: 500, aimZ: 0, fire: true, megaphone: false, dash: false, interact: false });

    // Held input still covers short network gaps
    send(mgr, c1, { type: "input", input: run(1) }, 1000);
    mgr.tickAll(1000 + INPUT_STALE_MS);
    expect(me().vx).toBeGreaterThan(0);
    expect(me().fireCooldown).toBeGreaterThan(0);

    // Silent for longer: no walking, no shooting, still facing the same way
    const { x, yaw } = me();
    for (let i = 1; i <= 120; i++) mgr.tickAll(1000 + INPUT_STALE_MS + i * 17);
    expect(me().x).toBeCloseTo(x, 5);
    expect(me().yaw).toBeCloseTo(yaw, 1);
    expect(me().fireCooldown).toBe(0);

    send(mgr, c1, { type: "input", input: run(2) }, 9000);
    mgr.tickAll(9001);
    expect(me().vx).toBeGreaterThan(0);
  });

  it("evicts a run nobody plays any more (end screen or silent clients) and frees its slot", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    const idle = { moveX: 0, moveZ: 0, aimX: 5, aimZ: 0, fire: false, megaphone: false, dash: false, interact: false };
    send(mgr, c1, { type: "create_room", playerName: "H", characterId: "sosoaca", isPublic: false }, 1000);
    const code = s1.last("room_state")!.room.code;
    send(mgr, c1, { type: "start_game" }, 1000);

    // A client that keeps sending input keeps its run
    const played = 1000 + IDLE_RUN_TIMEOUT_MS;
    send(mgr, c1, { type: "input", input: { seq: 1, ...idle } }, played);
    mgr.tickAll(played + 100);
    expect(mgr.getStats().rooms).toBe(1);

    // On the end screen stray input no longer counts as playing
    const rooms = (mgr as unknown as { rooms: Map<string, { state: { phase: string } }> }).rooms;
    rooms.get(code)!.state.phase = "defeat";
    send(mgr, c1, { type: "input", input: { seq: 2, ...idle } }, played + 5000);
    mgr.tickAll(played + IDLE_RUN_TIMEOUT_MS);
    expect(mgr.getStats().rooms).toBe(1);
    mgr.tickAll(played + IDLE_RUN_TIMEOUT_MS + 1);
    expect(mgr.getStats().rooms).toBe(0);
    expect(s1.last("error")!.code).toBe("ROOM_EXPIRED");

    // The same connection can open a new room straight away
    send(mgr, c1, { type: "create_room", playerName: "H", characterId: "sosoaca", isPublic: false }, played + IDLE_RUN_TIMEOUT_MS + 2);
    expect(mgr.getStats().rooms).toBe(1);
  });

  it("lets only the host make a promise at stage clear, and ignores one that is not on offer", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    send(mgr, c1, { type: "create_room", playerName: "H", characterId: "sosoaca", isPublic: false }, 1000);
    const code = s1.last("room_state")!.room.code;
    const s2 = makeFakeSocket();
    const c2 = mgr.handleConnect(s2.socket, 1000);
    send(mgr, c2, { type: "join_room", code, playerName: "G", characterId: "vadim" }, 1000);
    send(mgr, c2, { type: "set_ready", ready: true }, 1000);
    send(mgr, c1, { type: "start_game" }, 1000);
    const state = (mgr as unknown as { rooms: Map<string, { state: RunState }> }).rooms.get(code)!.state;
    state.phase = "stageclear";
    state.promiseOffer = ["pensii", "taxe", "aparat"];

    send(mgr, c2, { type: "host_action", action: "advance_stage", promise: "pensii" }, 1100);
    expect(state.stage).toBe(1);
    send(mgr, c1, { type: "host_action", action: "advance_stage", promise: "spitale" }, 1200);
    expect(state.stage).toBe(2);
    expect(state.promises).toEqual([]);

    state.phase = "stageclear";
    state.promiseOffer = ["pensii", "taxe", "aparat"];
    send(mgr, c1, { type: "host_action", action: "advance_stage", promise: "taxe" }, 1300);
    expect(s2.last("snapshot")!.snapshot).toMatchObject({ stage: 3, promises: ["taxe"], promiseOffer: [] });
  });

  it("keeps a player sprinting until their next input says otherwise", () => {
    const mgr = new RoomManager();
    const s1 = makeFakeSocket();
    const c1 = mgr.handleConnect(s1.socket, 1000);
    send(mgr, c1, { type: "create_room", playerName: "H", characterId: "sosoaca", isPublic: false }, 1000);
    const code = s1.last("room_state")!.room.code;
    send(mgr, c1, { type: "start_game" }, 1000);
    const state = (mgr as unknown as { rooms: Map<string, { state: RunState }> }).rooms.get(code)!.state;
    const me = Object.values(state.players)[0]!;
    const input = { moveX: 1, moveZ: 0, aimX: 50, aimZ: 0, fire: false, megaphone: false, dash: false, interact: false };
    send(mgr, c1, { type: "input", input: { seq: 1, ...input, sprint: true } }, 1010);
    for (let i = 1; i <= 5; i++) mgr.tickAll(1010 + i * 17);
    const sprintSpeed = me.vx;
    expect(me.sprintTimer).toBeGreaterThan(0);
    send(mgr, c1, { type: "input", input: { seq: 2, ...input } }, 1100);
    for (let i = 1; i <= 5; i++) mgr.tickAll(1100 + i * 17);
    expect(me.vx).toBeLessThan(sprintSpeed);
    expect(me.vx).toBeGreaterThan(0);
  });
});
