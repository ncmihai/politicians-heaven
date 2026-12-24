import { CHARACTERS } from "../src/game/characters";
import { sanitizeLabel, sanitizePlayerName } from "../src/game/settings";
import { PLAYER_ACCENT_COLORS, advanceStage, createRunState, removePlayer, stepSimulation } from "../src/game/simulation";
import type { CharacterId, PlayerInput, PromiseId, RunState, SimEvent } from "../src/game/types";
import {
  PROTOCOL_VERSION,
  VERSION_MISMATCH,
  packSnapshot,
  type ClientMessage,
  type HostAction,
  type LobbySnapshot,
  type RoomSummary,
  type ServerMessage,
} from "../src/net/protocol";

export const MAX_ROOMS = 24;
export const MAX_PLAYERS = 4;
export const TICK_HZ = 60;
export const SNAPSHOT_EVERY_N_TICKS = 3;
export const MAX_INPUTS_PER_SEC = 75;
export const IDLE_LOBBY_TIMEOUT_MS = 10 * 60 * 1000;
/** A started run is dropped after this long with nobody playing (forgotten end screen, hidden tabs). */
export const IDLE_RUN_TIMEOUT_MS = 15 * 60 * 1000;
const LAUNCH_GAP_MS = 1000;
/** Clients send input at least every 2 ticks; after this much silence the player stops moving and shooting. */
export const INPUT_STALE_MS = 300;
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

const FIXED_DT = 1 / TICK_HZ;
const MAX_ROOM_NAME_LEN = 24;
const MAX_SEED_LEN = 24;

export interface ClientSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

interface ClientConn {
  id: string;
  socket: ClientSocket;
  roomCode: string | null;
  inputWindowStartMs: number;
  inputCount: number;
  lastInputMs: number;
}

interface RoomMember {
  id: string;
  name: string;
  characterId: CharacterId;
  slot: 0 | 1 | 2 | 3;
  ready: boolean;
}

interface Room {
  code: string;
  name: string;
  hostId: string;
  isPublic: boolean;
  seed: string;
  status: "lobby" | "playing";
  members: RoomMember[];
  state: RunState | null;
  pendingInputs: Map<string, PlayerInput>;
  pendingEvents: SimEvent[];
  ticksSinceSnapshot: number;
  lastActivityMs: number;
  launchedAtMs: number;
}

function isValidCharacterId(raw: unknown): raw is CharacterId {
  return typeof raw === "string" && Object.prototype.hasOwnProperty.call(CHARACTERS, raw);
}

function finiteOr(raw: unknown, fallback = 0): number {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
}

function sanitizeInput(raw: unknown): PlayerInput | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const seq = typeof o.seq === "number" && Number.isFinite(o.seq) && o.seq >= 0 ? Math.floor(o.seq) : 0;
  const pick = o.pickCardIndex === 0 || o.pickCardIndex === 1 || o.pickCardIndex === 2 ? o.pickCardIndex : undefined;
  return {
    seq,
    moveX: Math.max(-1.5, Math.min(1.5, finiteOr(o.moveX, 0))),
    moveZ: Math.max(-1.5, Math.min(1.5, finiteOr(o.moveZ, 0))),
    aimX: finiteOr(o.aimX, 0),
    aimZ: finiteOr(o.aimZ, 0),
    fire: o.fire === true,
    megaphone: o.megaphone === true,
    dash: o.dash === true,
    sprint: o.sprint === true,
    interact: o.interact === true,
    pickCardIndex: pick,
    pickCardKind: pick !== undefined && typeof o.pickCardKind === "string" ? (o.pickCardKind as PlayerInput["pickCardKind"]) : undefined,
    bribeFor: typeof o.bribeFor === "string" ? o.bribeFor : undefined,
  };
}

function isValidHostAction(raw: unknown): raw is HostAction {
  return raw === "advance_stage" || raw === "restart_same_seed" || raw === "new_run" || raw === "return_lobby";
}

export class RoomManager {
  private readonly rng: () => number;
  private readonly clients = new Map<string, ClientConn>();
  private readonly rooms = new Map<string, Room>();
  private nextClientNum = 1;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  getStats(): { rooms: number; players: number } {
    return { rooms: this.rooms.size, players: this.clients.size };
  }

  handleConnect(socket: ClientSocket, nowMs = Date.now()): string {
    const id = `c${this.nextClientNum++}`;
    this.clients.set(id, {
      id,
      socket,
      roomCode: null,
      inputWindowStartMs: nowMs,
      inputCount: 0,
      lastInputMs: nowMs,
    });
    this.sendMsg(socket, { type: "welcome", serverVersion: PROTOCOL_VERSION });
    return id;
  }

  handleDisconnect(clientId: string, nowMs = Date.now()): void {
    const client = this.clients.get(clientId);
    if (!client) return;
    if (client.roomCode) {
      this.removeClientFromRoom(client, nowMs);
    }
    this.clients.delete(clientId);
  }

  handleRawMessage(clientId: string, raw: string, nowMs = Date.now()): void {
    const client = this.clients.get(clientId);
    if (!client) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object") return;
    const msg = parsed as ClientMessage & { type?: unknown };
    if (typeof msg.type !== "string") return;

    switch (msg.type) {
      case "ping": {
        const t = typeof msg.t === "number" && Number.isFinite(msg.t) ? msg.t : nowMs;
        this.sendMsg(client.socket, { type: "pong", t });
        break;
      }
      case "list_rooms": {
        this.sendMsg(client.socket, { type: "room_list", rooms: this.buildRoomList() });
        break;
      }
      case "create_room":
      case "join_room": {
        // A tab left open across an update would join a game it cannot draw
        if (msg.version !== PROTOCOL_VERSION) {
          this.sendError(client.socket, "VERSION", VERSION_MISMATCH);
        } else if (msg.type === "create_room") {
          this.handleCreateRoom(client, msg as Extract<ClientMessage, { type: "create_room" }>, nowMs);
        } else {
          this.handleJoinRoom(client, msg as Extract<ClientMessage, { type: "join_room" }>, nowMs);
        }
        break;
      }
      case "leave_room": {
        if (client.roomCode) this.removeClientFromRoom(client, nowMs);
        break;
      }
      case "set_character": {
        const room = this.getClientRoom(client);
        if (!room || room.status !== "lobby") return;
        const rawChar = (msg as { characterId?: unknown }).characterId;
        if (!isValidCharacterId(rawChar)) return;
        const member = room.members.find((m) => m.id === client.id);
        if (!member) return;
        member.characterId = rawChar;
        room.lastActivityMs = nowMs;
        this.broadcastRoomState(room);
        break;
      }
      case "set_ready": {
        const room = this.getClientRoom(client);
        if (!room || room.status !== "lobby") return;
        const member = room.members.find((m) => m.id === client.id);
        if (!member || member.id === room.hostId) return;
        member.ready = (msg as { ready?: unknown }).ready === true;
        room.lastActivityMs = nowMs;
        this.broadcastRoomState(room);
        break;
      }
      case "set_seed": {
        const room = this.getClientRoom(client);
        if (!room || room.status !== "lobby" || room.hostId !== client.id) return;
        room.seed = sanitizeLabel((msg as { seed?: unknown }).seed, MAX_SEED_LEN, this.randomSeed());
        room.lastActivityMs = nowMs;
        this.broadcastRoomState(room);
        break;
      }
      case "start_game": {
        const room = this.getClientRoom(client);
        if (!room || room.status !== "lobby" || room.hostId !== client.id) return;
        if (room.members.length > 1 && room.members.some((m) => m.id !== room.hostId && !m.ready)) {
          this.sendError(client.socket, "NOT_READY", "Toți jucătorii trebuie să fie gata înainte de start.");
          return;
        }
        this.launchRun(room, room.seed, nowMs);
        break;
      }
      case "input": {
        const room = this.getClientRoom(client);
        if (!room || room.status !== "playing" || !room.state) return;
        if (nowMs - client.inputWindowStartMs >= 1000) {
          client.inputWindowStartMs = nowMs;
          client.inputCount = 0;
        }
        if (client.inputCount >= MAX_INPUTS_PER_SEC) return;
        client.inputCount += 1;

        const clean = sanitizeInput((msg as { input?: unknown }).input);
        if (!clean) return;
        client.lastInputMs = nowMs;
        if (room.state.phase === "playing") room.lastActivityMs = nowMs;
        const prev = room.pendingInputs.get(client.id);
        if (prev) {
          // Latch edge-triggered flags until the next 60 Hz simulation tick consumes them
          clean.dash = prev.dash || clean.dash;
          clean.megaphone = prev.megaphone || clean.megaphone;
          clean.interact = prev.interact || clean.interact;
          if (clean.pickCardIndex === undefined && prev.pickCardIndex !== undefined) {
            clean.pickCardIndex = prev.pickCardIndex;
            clean.pickCardKind = prev.pickCardKind;
          }
          clean.bribeFor ??= prev.bribeFor;
        }
        room.pendingInputs.set(client.id, clean);
        break;
      }
      case "host_action": {
        const room = this.getClientRoom(client);
        if (!room || room.status !== "playing" || !room.state || room.hostId !== client.id) return;
        const action = (msg as { action?: unknown }).action;
        if (!isValidHostAction(action)) return;
        // advanceStage only accepts a promise that is on the current offer, so the raw value needs no other check
        this.handleHostAction(room, action, nowMs, (msg as { promise?: PromiseId }).promise);
        break;
      }
      default:
        // Intentionally ignore unknown messages (including any hypothetical "pause")
        break;
    }
  }

  tickAll(nowMs: number): void {
    let listChanged = false;
    for (const [code, room] of Array.from(this.rooms.entries())) {
      const idleLimitMs = room.status === "lobby" ? IDLE_LOBBY_TIMEOUT_MS : IDLE_RUN_TIMEOUT_MS;
      if (nowMs - room.lastActivityMs > idleLimitMs) {
        for (const member of room.members) {
          const c = this.clients.get(member.id);
          if (c) {
            c.roomCode = null;
            this.sendError(c.socket, "ROOM_EXPIRED", "Camera a expirat din cauza inactivității.");
          }
        }
        this.rooms.delete(code);
        if (room.isPublic && room.status === "lobby") listChanged = true;
        continue;
      }
      if (room.status === "lobby") continue;

      const state = room.state;
      if (!state) continue;

      const inputs: Record<string, PlayerInput> = {};
      for (const member of room.members) {
        const inp = room.pendingInputs.get(member.id);
        if (inp) {
          const lastInputMs = this.clients.get(member.id)?.lastInputMs ?? 0;
          const silent = nowMs - lastInputMs > INPUT_STALE_MS;
          inputs[member.id] = silent ? { ...inp, moveX: 0, moveZ: 0, fire: false } : inp;
          // Preserve continuous movement/aim/fire across ticks; clear consumed edge flags
          room.pendingInputs.set(member.id, {
            seq: inp.seq,
            moveX: inp.moveX,
            moveZ: inp.moveZ,
            aimX: inp.aimX,
            aimZ: inp.aimZ,
            fire: inp.fire,
            megaphone: false,
            dash: false,
            sprint: inp.sprint,
            interact: false,
          });
        }
      }

      const prevPhase = state.phase;
      const prevStage = state.stage;
      const events = stepSimulation(state, inputs, FIXED_DT);
      if (events.length > 0) {
        for (let i = 0; i < events.length; i++) room.pendingEvents.push(events[i]!);
      }

      room.ticksSinceSnapshot += 1;
      const immediate = state.phase !== prevPhase || state.stage !== prevStage;
      if (immediate || (state.phase === "playing" && room.ticksSinceSnapshot >= SNAPSHOT_EVERY_N_TICKS)) {
        this.broadcastSnapshot(room);
      }
    }

    if (listChanged) this.broadcastRoomList();
  }

  private handleCreateRoom(client: ClientConn, msg: Extract<ClientMessage, { type: "create_room" }>, nowMs: number): void {
    if (client.roomCode) this.removeClientFromRoom(client, nowMs);
    if (this.rooms.size >= MAX_ROOMS) {
      this.sendError(client.socket, "MAX_ROOMS", "Serverul a atins limita de camere active.");
      return;
    }
    const code = this.generateCode();
    if (!code) {
      this.sendError(client.socket, "CODE_GEN", "Nu am putut genera un cod de cameră.");
      return;
    }
    const playerName = sanitizePlayerName(msg.playerName);
    const characterId: CharacterId = isValidCharacterId(msg.characterId) ? msg.characterId : "sosoaca";
    const roomName = sanitizeLabel(msg.roomName, MAX_ROOM_NAME_LEN, `Coaliția lui ${playerName}`);
    const isPublic = msg.isPublic === true;
    const seed = sanitizeLabel(msg.seed, MAX_SEED_LEN, this.randomSeed());

    const room: Room = {
      code,
      name: roomName,
      hostId: client.id,
      isPublic,
      seed,
      status: "lobby",
      members: [{ id: client.id, name: playerName, characterId, slot: 0, ready: true }],
      state: null,
      pendingInputs: new Map(),
      pendingEvents: [],
      ticksSinceSnapshot: 0,
      lastActivityMs: nowMs,
      launchedAtMs: -Infinity,
    };
    this.rooms.set(code, room);
    client.roomCode = code;
    this.broadcastRoomState(room);
    if (room.isPublic) this.broadcastRoomList();
  }

  private handleJoinRoom(client: ClientConn, msg: Extract<ClientMessage, { type: "join_room" }>, nowMs: number): void {
    const rawCode = typeof msg.code === "string" ? msg.code.trim().toUpperCase() : "";
    const room = this.rooms.get(rawCode);
    if (!room) {
      this.sendError(client.socket, "NOT_FOUND", "Cod inexistent.");
      return;
    }
    if (room.status !== "lobby") {
      this.sendError(client.socket, "ALREADY_STARTED", "Meciul a început deja.");
      return;
    }
    if (client.roomCode === room.code) {
      this.sendMsg(client.socket, { type: "room_state", room: this.toLobbySnapshot(room), youId: client.id });
      return;
    }
    if (room.members.length >= MAX_PLAYERS) {
      this.sendError(client.socket, "ROOM_FULL", "Camera e plină.");
      return;
    }
    if (client.roomCode) this.removeClientFromRoom(client, nowMs);

    const usedSlots = new Set(room.members.map((m) => m.slot));
    let slot: 0 | 1 | 2 | 3 = 0;
    for (const candidate of [0, 1, 2, 3] as const) {
      if (!usedSlots.has(candidate)) {
        slot = candidate;
        break;
      }
    }
    const playerName = sanitizePlayerName(msg.playerName);
    const characterId: CharacterId = isValidCharacterId(msg.characterId) ? msg.characterId : "sosoaca";
    room.members.push({ id: client.id, name: playerName, characterId, slot, ready: false });
    room.lastActivityMs = nowMs;
    client.roomCode = room.code;
    this.broadcastRoomState(room);
    if (room.isPublic) this.broadcastRoomList();
  }

  private removeClientFromRoom(client: ClientConn, nowMs: number): void {
    const code = client.roomCode;
    client.roomCode = null;
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room) return;

    const wasPublicLobby = room.isPublic && room.status === "lobby";
    room.members = room.members.filter((m) => m.id !== client.id);
    room.pendingInputs.delete(client.id);

    if (room.state) {
      removePlayer(room.state, client.id);
    }

    if (room.members.length === 0) {
      this.rooms.delete(code);
      if (wasPublicLobby) this.broadcastRoomList();
      return;
    }

    if (room.hostId === client.id) {
      const nextHost = room.members[0]!;
      room.hostId = nextHost.id;
      nextHost.ready = true;
    }
    room.lastActivityMs = nowMs;

    if (room.status === "lobby") {
      this.broadcastRoomState(room);
      if (wasPublicLobby) this.broadcastRoomList();
    } else if (room.state) {
      // Guarantee strict tick monotonicity even when disconnect triggers defeat or happens while tick is frozen
      room.state.tick += 1;
      this.broadcastSnapshot(room);
    }
  }

  private launchRun(room: Room, seed: string, nowMs: number): void {
    // Building a city takes a while: one host must not be able to keep every other room waiting
    if (nowMs - room.launchedAtMs < LAUNCH_GAP_MS) return;
    room.launchedAtMs = nowMs;
    const wasPublicLobby = room.isPublic && room.status === "lobby";
    room.seed = seed;
    room.status = "playing";
    room.pendingInputs.clear();
    room.pendingEvents = [];
    room.ticksSinceSnapshot = 0;
    room.lastActivityMs = nowMs;
    const roster = room.members.map((m) => ({ id: m.id, name: m.name, characterId: m.characterId }));
    room.state = createRunState(seed, roster, { pauseOnLevelUp: false });
    const snapshot = packSnapshot(room.state, room.hostId);
    for (const member of room.members) {
      const c = this.clients.get(member.id);
      if (c) this.sendMsg(c.socket, { type: "game_started", youId: member.id, snapshot });
    }
    if (wasPublicLobby) this.broadcastRoomList();
  }

  private handleHostAction(room: Room, action: HostAction, nowMs: number, promise?: PromiseId): void {
    const state = room.state;
    if (!state) return;
    if (action === "advance_stage") {
      const events = advanceStage(state, promise);
      if (events.length === 0) return;
      room.pendingInputs.clear();
      room.pendingEvents = events;
      room.lastActivityMs = nowMs;
      this.broadcastSnapshot(room);
    } else if (action === "restart_same_seed") {
      this.launchRun(room, state.baseSeedLabel, nowMs);
    } else if (action === "new_run") {
      this.launchRun(room, this.randomSeed(), nowMs);
    } else if (action === "return_lobby") {
      room.status = "lobby";
      room.state = null;
      room.pendingInputs.clear();
      room.pendingEvents = [];
      room.ticksSinceSnapshot = 0;
      room.lastActivityMs = nowMs;
      for (const m of room.members) {
        m.ready = m.id === room.hostId;
      }
      this.broadcastRoomState(room);
      if (room.isPublic) this.broadcastRoomList();
    }
  }

  private getClientRoom(client: ClientConn): Room | null {
    return client.roomCode ? (this.rooms.get(client.roomCode) ?? null) : null;
  }

  private toLobbySnapshot(room: Room): LobbySnapshot {
    return {
      code: room.code,
      name: room.name,
      hostId: room.hostId,
      isPublic: room.isPublic,
      seed: room.seed,
      status: room.status,
      members: room.members.map((m) => ({
        id: m.id,
        name: m.name,
        characterId: m.characterId,
        slot: m.slot,
        accentColor: PLAYER_ACCENT_COLORS[m.slot],
        ready: m.ready,
        isHost: m.id === room.hostId,
      })),
    };
  }

  private buildRoomList(): RoomSummary[] {
    const out: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (!room.isPublic || room.status !== "lobby" || room.members.length >= MAX_PLAYERS) continue;
      const host = room.members.find((m) => m.id === room.hostId) ?? room.members[0];
      out.push({
        code: room.code,
        name: room.name,
        hostName: host?.name ?? "Candidat",
        playerCount: room.members.length,
        maxPlayers: 4,
      });
    }
    return out;
  }

  private broadcastRoomState(room: Room): void {
    const snapshot = this.toLobbySnapshot(room);
    for (const member of room.members) {
      const c = this.clients.get(member.id);
      if (c) this.sendMsg(c.socket, { type: "room_state", room: snapshot, youId: member.id });
    }
  }

  private broadcastRoomList(): void {
    const payload = JSON.stringify({ type: "room_list", rooms: this.buildRoomList() } satisfies ServerMessage);
    for (const client of this.clients.values()) {
      const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
      if (room && room.status === "playing") continue;
      this.sendRaw(client.socket, payload);
    }
  }

  private broadcastSnapshot(room: Room): void {
    if (!room.state) return;
    const payload = JSON.stringify({
      type: "snapshot",
      snapshot: packSnapshot(room.state, room.hostId),
      events: room.pendingEvents,
    } satisfies ServerMessage);
    room.pendingEvents = [];
    room.ticksSinceSnapshot = 0;
    for (const member of room.members) {
      const c = this.clients.get(member.id);
      if (c) this.sendRaw(c.socket, payload);
    }
  }

  private sendError(socket: ClientSocket, code: string, message: string): void {
    this.sendMsg(socket, { type: "error", code, message });
  }

  private sendMsg(socket: ClientSocket, msg: ServerMessage): void {
    this.sendRaw(socket, JSON.stringify(msg));
  }

  private sendRaw(socket: ClientSocket, payload: string): void {
    try {
      socket.send(payload);
    } catch {
      // Ignore send errors on closing sockets; disconnect handler cleans up
    }
  }

  private generateCode(): string | null {
    for (let attempt = 0; attempt < 64; attempt++) {
      let code = "";
      for (let i = 0; i < 4; i++) {
        const idx = Math.floor(this.rng() * CODE_ALPHABET.length) % CODE_ALPHABET.length;
        code += CODE_ALPHABET[idx]!;
      }
      if (!this.rooms.has(code)) return code;
    }
    return null;
  }

  private randomSeed(): string {
    return String(Math.floor(100000 + this.rng() * 899999));
  }
}
