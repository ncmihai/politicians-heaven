import { playerStats, type ComputedPlayerStats } from "../game/items";
import { DASH_DURATION, DASH_SPEED, groundSpeed, SPRINT_SETTLE, walk } from "../game/simulation";
import type { Collider, PlayerInput, PlayerState, RunState } from "../game/types";
import { chunkKey, generateChunk, worldToChunk } from "../game/worldGen";
import { unpackSnapshotEntities, type NetSnapshot } from "./protocol";

const FIXED_DT = 1 / 60;
const MAX_PENDING_INPUTS = 90;
const LOCAL_SNAP_DIST = 3.0;
const REMOTE_SNAP_DIST = 8.0;
const ERR_DECAY_RATE = 14;
const REMOTE_INTERP_RATE = 15;
/** Never predict an enemy further ahead than this, nor faster than any enemy runs. */
const MAX_ENEMY_LEAD_SEC = 0.3;
const MAX_ENEMY_LEAD_SPEED = 9;

export interface CoopSyncState {
  lastTick: number;
  lastStage: number;
  lastSeed: number;
  initialized: boolean;
  pendingInputs: PlayerInput[];
  authX: number;
  authZ: number;
  errX: number;
  errZ: number;
  remoteTargets: Map<string, { x: number; z: number; yaw: number }>;
  /** Latest server position of each enemy plus its measured velocity. */
  enemyTargets: Map<number, { x: number; z: number; yaw: number; vx: number; vz: number; beam?: number }>;
}

export function createCoopSyncState(): CoopSyncState {
  return {
    lastTick: -1,
    lastStage: 0,
    lastSeed: 0,
    initialized: false,
    pendingInputs: [],
    authX: 0,
    authZ: 0,
    errX: 0,
    errZ: 0,
    remoteTargets: new Map(),
    enemyTargets: new Map(),
  };
}

export function resetCoopSync(sync: CoopSyncState): void {
  sync.lastTick = -1;
  sync.lastStage = 0;
  sync.lastSeed = 0;
  sync.initialized = false;
  sync.pendingInputs.length = 0;
  sync.authX = 0;
  sync.authZ = 0;
  sync.errX = 0;
  sync.errZ = 0;
  sync.remoteTargets.clear();
  sync.enemyTargets.clear();
}

export function recordLocalInput(sync: CoopSyncState, input: PlayerInput): void {
  sync.pendingInputs.push({
    seq: input.seq,
    moveX: input.moveX,
    moveZ: input.moveZ,
    aimX: input.aimX,
    aimZ: input.aimZ,
    fire: input.fire,
    megaphone: input.megaphone,
    dash: input.dash,
    sprint: input.sprint,
    interact: input.interact,
    pickCardIndex: input.pickCardIndex,
    pickCardKind: input.pickCardKind,
  });
  if (sync.pendingInputs.length > MAX_PENDING_INPUTS) {
    sync.pendingInputs.splice(0, sync.pendingInputs.length - MAX_PENDING_INPUTS);
  }
}

function collectLocalColliders(state: RunState, centerX: number, centerZ: number): Collider[] {
  const { cx, cz } = worldToChunk(centerX, centerZ);
  const out: Collider[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const chunk = state.activeChunks[chunkKey(cx + dx, cz + dz)];
      if (!chunk) continue;
      for (let i = 0; i < chunk.colliders.length; i++) out.push(chunk.colliders[i]!);
    }
  }
  return out;
}

function predictPlayerMove(
  p: PlayerState,
  input: PlayerInput,
  dt: number,
  stats: ComputedPlayerStats,
  colliders: readonly Collider[],
): void {
  p.dashCooldown = Math.max(0, p.dashCooldown - dt);
  p.slowTimer = Math.max(0, p.slowTimer - dt);
  if (p.status !== "alive") {
    p.vx = 0;
    p.vz = 0;
    return;
  }

  const aimDx = input.aimX - p.x;
  const aimDz = input.aimZ - p.z;
  if (aimDx * aimDx + aimDz * aimDz > 1e-4) {
    p.yaw = Math.atan2(aimDx, aimDz);
  }

  let mx = input.moveX;
  let mz = input.moveZ;
  const mLen = Math.hypot(mx, mz);
  if (mLen > 1e-4) {
    mx /= mLen;
    mz /= mLen;
  }

  if (input.dash && p.dashCooldown <= 0 && p.dashTimer <= 0) {
    p.dashCooldown = stats.dashCooldown;
    p.dashTimer = DASH_DURATION;
    if (mLen > 0.1) {
      p.dashDirX = mx;
      p.dashDirZ = mz;
    } else {
      p.dashDirX = Math.sin(p.yaw);
      p.dashDirZ = Math.cos(p.yaw);
    }
  }

  const sprinting = Boolean(input.sprint) && mLen > 0.1;
  p.sprintTimer = sprinting ? SPRINT_SETTLE : Math.max(0, p.sprintTimer - dt);
  if (p.dashTimer > 0) {
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.vx = p.dashDirX * DASH_SPEED;
    p.vz = p.dashDirZ * DASH_SPEED;
  } else {
    const speed = groundSpeed(p, stats, sprinting);
    p.vx = mx * speed;
    p.vz = mz * speed;
  }

  const moved = walk(p, dt, colliders);
  p.x = moved.x;
  p.z = moved.z;
}

function syncClientChunks(state: RunState, centerX: number, centerZ: number, clearFirst: boolean): void {
  if (clearFirst) {
    state.activeChunks = {};
    state.chests = {};
  }
  const { cx, cz } = worldToChunk(centerX, centerZ);
  const wanted = new Set<string>();
  const playerCount = Math.max(1, state.worldPlayerCount);

  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      const key = chunkKey(cx + dx, cz + dz);
      wanted.add(key);
      if (!state.activeChunks[key]) {
        const bp = generateChunk(state.seed, cx + dx, cz + dz, playerCount);
        state.activeChunks[key] = bp;
        for (const cb of bp.chests) {
          state.chests[cb.id] = {
            id: cb.id,
            x: cb.x,
            z: cb.z,
            rotY: cb.rotY,
            opened: Boolean(state.openedChestIds[cb.id]),
          };
        }
      }
    }
  }

  for (const key of Object.keys(state.activeChunks)) {
    if (!wanted.has(key)) {
      const old = state.activeChunks[key]!;
      for (const cb of old.chests) delete state.chests[cb.id];
      delete state.activeChunks[key];
    }
  }

  // Ensure existing cached chests reflect newly opened IDs
  for (const cid of Object.keys(state.chests)) {
    state.chests[cid]!.opened = Boolean(state.openedChestIds[cid]);
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function shouldSendCoopInput(prev: PlayerInput | null, next: PlayerInput, ticksSinceSend: number): boolean {
  if (!prev) return true;
  if (next.dash || next.megaphone || next.interact || next.pickCardIndex !== undefined || next.bribeFor !== undefined) return true;
  if (ticksSinceSend >= 2) return true;
  return (
    Math.abs(prev.moveX - next.moveX) > 0.01 ||
    Math.abs(prev.moveZ - next.moveZ) > 0.01 ||
    Math.abs(prev.aimX - next.aimX) > 0.08 ||
    Math.abs(prev.aimZ - next.aimZ) > 0.08 ||
    prev.fire !== next.fire ||
    Boolean(prev.sprint) !== Boolean(next.sprint) ||
    prev.interact !== next.interact
  );
}

export function applySnapshot(
  state: RunState,
  sync: CoopSyncState,
  snapshot: NetSnapshot,
  localPlayerId: string,
): { accepted: boolean; stageChanged: boolean; pendingDropped: boolean } {
  const stageChanged = sync.initialized && snapshot.stage !== sync.lastStage;
  const seedChanged = sync.initialized && snapshot.seed !== sync.lastSeed;
  const worldCountChanged = sync.initialized && snapshot.worldPlayerCount !== state.worldPlayerCount;

  if (sync.initialized && !stageChanged && !seedChanged) {
    if (snapshot.tick < sync.lastTick) {
      return { accepted: false, stageChanged: false, pendingDropped: false };
    }
    const sameTickTransition =
      snapshot.tick === sync.lastTick &&
      (snapshot.phase !== state.phase || snapshot.playerOrder.length !== state.playerOrder.length);
    if (snapshot.tick === sync.lastTick && !sameTickTransition) {
      return { accepted: false, stageChanged: false, pendingDropped: false };
    }
  }

  const prevLocal = state.players[localPlayerId];
  const prevVisualX = prevLocal ? prevLocal.x : 0;
  const prevVisualZ = prevLocal ? prevLocal.z : 0;
  const prevPendingLen = prevLocal ? prevLocal.pendingLevelUps.length : 0;
  const prevPlayers = state.players;
  const prevEnemies = new Map<number, { x: number; z: number; yaw: number; beam?: number }>();
  if (!stageChanged && sync.initialized) {
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i]!;
      prevEnemies.set(e.id, { x: e.x, z: e.z, yaw: e.yaw, beam: e.van?.beam });
    }
  }

  const entities = unpackSnapshotEntities(snapshot);
  state.seed = snapshot.seed;
  state.seedLabel = snapshot.seedLabel;
  state.baseSeedLabel = snapshot.baseSeedLabel;
  state.worldPlayerCount = Math.max(1, snapshot.worldPlayerCount);
  state.stage = snapshot.stage;
  state.phase = snapshot.phase;
  state.elapsed = snapshot.elapsed;
  state.tick = snapshot.tick;
  state.config.pauseOnLevelUp = false;
  state.playerOrder = snapshot.playerOrder.slice();
  state.players = entities.players;
  state.teamXp = snapshot.teamXp;
  state.teamLevel = snapshot.teamLevel;
  state.xpToNext = snapshot.xpToNext;
  state.totalKills = snapshot.totalKills;
  state.enemies = entities.enemies;
  state.projectiles = entities.projectiles;
  state.fireballs = entities.fireballs;
  state.sweepBeams = entities.sweepBeams;
  state.tornadoes = entities.tornadoes;
  state.briefcases = entities.briefcases;
  state.mortars = entities.mortars;
  state.groundZones = entities.groundZones;
  state.drops = entities.drops;
  state.openedChestIds = entities.openedChestIds;
  state.teleporter = { ...snapshot.teleporter };
  state.open = snapshot.open;
  state.voted = snapshot.voted;
  state.places = snapshot.places;
  state.promises = snapshot.promises;
  state.promiseOffer = snapshot.promiseOffer;
  state.news = snapshot.news;

  const local = state.players[localPlayerId];
  const centerX = local ? local.x : 0;
  const centerZ = local ? local.z : 0;
  const mustClearChunks = !sync.initialized || seedChanged || worldCountChanged;
  syncClientChunks(state, centerX, centerZ, mustClearChunks);

  // Reconcile local player
  if (local) {
    if (!sync.initialized || stageChanged || seedChanged) {
      sync.pendingInputs.length = 0;
      sync.authX = local.x;
      sync.authZ = local.z;
      sync.errX = 0;
      sync.errZ = 0;
    } else {
      let dropCount = 0;
      while (dropCount < sync.pendingInputs.length && sync.pendingInputs[dropCount]!.seq <= local.lastInputSeq) {
        dropCount += 1;
      }
      if (dropCount > 0) sync.pendingInputs.splice(0, dropCount);

      if (state.phase === "playing" && sync.pendingInputs.length > 0) {
        const stats = playerStats(state, local);
        const colliders = collectLocalColliders(state, local.x, local.z);
        for (let i = 0; i < sync.pendingInputs.length; i++) {
          predictPlayerMove(local, sync.pendingInputs[i]!, FIXED_DT, stats, colliders);
        }
      }

      const dx = prevVisualX - local.x;
      const dz = prevVisualZ - local.z;
      const errDist = Math.hypot(dx, dz);
      sync.authX = local.x;
      sync.authZ = local.z;
      if (errDist >= LOCAL_SNAP_DIST) {
        sync.errX = 0;
        sync.errZ = 0;
      } else {
        sync.errX = dx;
        sync.errZ = dz;
        local.x = sync.authX + sync.errX;
        local.z = sync.authZ + sync.errZ;
      }
    }
  }

  // Record interpolation targets for remote players
  sync.remoteTargets.clear();
  for (const pid of state.playerOrder) {
    if (pid === localPlayerId) continue;
    const next = state.players[pid];
    if (!next) continue;
    sync.remoteTargets.set(pid, { x: next.x, z: next.z, yaw: next.yaw });
    const prev = !stageChanged && sync.initialized ? prevPlayers[pid] : undefined;
    if (prev && Math.hypot(next.x - prev.x, next.z - prev.z) <= REMOTE_SNAP_DIST) {
      next.x = prev.x;
      next.z = prev.z;
      next.yaw = prev.yaw;
    }
  }

  // Record interpolation targets for enemies
  const prevTargets = stageChanged || !sync.initialized ? new Map<number, never>() : sync.enemyTargets;
  const snapDt = (snapshot.tick - sync.lastTick) * FIXED_DT;
  sync.enemyTargets = new Map();
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    const before = prevTargets.get(e.id);
    let vx = before && snapDt > 0 ? (e.x - before.x) / snapDt : 0;
    let vz = before && snapDt > 0 ? (e.z - before.z) / snapDt : 0;
    const speed = Math.hypot(vx, vz);
    if (speed > MAX_ENEMY_LEAD_SPEED) {
      vx *= MAX_ENEMY_LEAD_SPEED / speed;
      vz *= MAX_ENEMY_LEAD_SPEED / speed;
    }
    sync.enemyTargets.set(e.id, { x: e.x, z: e.z, yaw: e.yaw, vx, vz, beam: e.van?.beam });
    const prev = prevEnemies.get(e.id);
    if (prev && Math.hypot(e.x - prev.x, e.z - prev.z) <= REMOTE_SNAP_DIST) {
      e.x = prev.x;
      e.z = prev.z;
      e.yaw = prev.yaw;
      if (e.van && prev.beam !== undefined) e.van.beam = prev.beam;
    }
  }

  const pendingDropped = Boolean(
    sync.initialized && !stageChanged && !seedChanged && local && local.pendingLevelUps.length < prevPendingLen,
  );

  sync.lastTick = snapshot.tick;
  sync.lastStage = snapshot.stage;
  sync.lastSeed = snapshot.seed;
  sync.initialized = true;

  return { accepted: true, stageChanged, pendingDropped };
}

export function stepCoopPrediction(
  state: RunState,
  sync: CoopSyncState,
  dt: number,
  localPlayerId: string,
  input: PlayerInput,
): void {
  if (!sync.initialized || state.phase !== "playing") return;
  const local = state.players[localPlayerId];
  if (!local) return;
  local.x = sync.authX;
  local.z = sync.authZ;
  const stats = playerStats(state, local);
  const colliders = collectLocalColliders(state, local.x, local.z);
  predictPlayerMove(local, input, dt, stats, colliders);
  sync.authX = local.x;
  sync.authZ = local.z;
  local.x = sync.authX + sync.errX;
  local.z = sync.authZ + sync.errZ;
}

export function stepCoopInterpolation(state: RunState, sync: CoopSyncState, dt: number, localPlayerId: string): void {
  if (!sync.initialized || dt <= 0) return;

  // Decay local visual reconciliation offset smoothly
  const local = state.players[localPlayerId];
  if (local) {
    const decay = Math.exp(-ERR_DECAY_RATE * dt);
    sync.errX *= decay;
    sync.errZ *= decay;
    if (Math.hypot(sync.errX, sync.errZ) < 0.002) {
      sync.errX = 0;
      sync.errZ = 0;
    }
    local.x = sync.authX + sync.errX;
    local.z = sync.authZ + sync.errZ;
  }

  const alpha = 1 - Math.exp(-REMOTE_INTERP_RATE * dt);
  for (const [pid, target] of sync.remoteTargets) {
    const p = state.players[pid];
    if (!p) continue;
    p.x += (target.x - p.x) * alpha;
    p.z += (target.z - p.z) * alpha;
    p.yaw = lerpAngle(p.yaw, target.yaw, alpha);
  }

  // The local player is drawn where the server will see it once the pending inputs arrive. Draw enemies at that same
  // moment (plus the smoothing delay), otherwise they hit you while they still look a step away.
  const lead = Math.min(MAX_ENEMY_LEAD_SEC, sync.pendingInputs.length * FIXED_DT + 1 / REMOTE_INTERP_RATE);
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    const target = sync.enemyTargets.get(e.id);
    if (!target) continue;
    e.x += (target.x + target.vx * lead - e.x) * alpha;
    e.z += (target.z + target.vz * lead - e.z) * alpha;
    e.yaw = lerpAngle(e.yaw, target.yaw, alpha);
    if (e.van && target.beam !== undefined) e.van.beam = lerpAngle(e.van.beam, target.beam, alpha);
    if (e.court?.rule) e.court.rule.left = Math.max(0, e.court.rule.left - dt);
  }

  for (let i = 0; i < state.projectiles.length; i++) {
    const pr = state.projectiles[i]!;
    pr.x += pr.vx * dt;
    pr.z += pr.vz * dt;
  }
  for (let i = 0; i < state.mortars.length; i++) {
    const m = state.mortars[i]!;
    m.elapsed = Math.min(m.flightDuration, m.elapsed + dt);
  }
  for (let i = 0; i < state.fireballs.length; i++) {
    const fb = state.fireballs[i]!;
    fb.elapsed = Math.min(fb.telegraphDuration + fb.flightDuration, fb.elapsed + dt);
  }
  for (let i = 0; i < state.sweepBeams.length; i++) {
    const sb = state.sweepBeams[i]!;
    const total = sb.telegraphDuration + sb.activeDuration;
    const prevElapsed = sb.elapsed;
    sb.elapsed = Math.min(total, sb.elapsed + dt);
    if (sb.elapsed > sb.telegraphDuration) {
      const activeDt = Math.max(0, sb.elapsed - Math.max(prevElapsed, sb.telegraphDuration));
      sb.angle += sb.angularSpeed * activeDt;
    }
  }
}
