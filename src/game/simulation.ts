import { CHARACTERS } from "./characters";
import { SpatialHashGrid, moveCircleSubstepped, resolveCircleWorld, segmentHitsCollider } from "./collision";
import {
  ENEMY_ARCHETYPES,
  MAX_LIVE_ENEMIES,
  getCoopMultipliers,
  getDifficultyTier,
  pickEnemyKind,
  pickSpawnPosition,
} from "./director";
import { ITEM_MAP, computePlayerStats, emptyItemBag, rollUpgradeChoices } from "./items";
import { normalizeSeed } from "./prng";
import type {
  CharacterId,
  Collider,
  EnemyKind,
  EnemyState,
  ItemId,
  PlayerInput,
  PlayerState,
  RunConfig,
  RunState,
  SimEvent,
} from "./types";
import { chunkKey, generateChunk, getTeleporterChunkCoord, getTeleporterWorldPos, worldToChunk } from "./worldGen";

const PLAYER_RADIUS = 0.72;
// Dark Souls / Elden Ring style dodge roll: snappy distance, full i-frames across roll + grace
const DASH_SPEED = 19.5;
export const DASH_DURATION = 0.32;
const DASH_INVULN = 0.42;
const HIT_INVULN = 0.45;
const PRIMARY_SPEED = 34;
const PRIMARY_RANGE = 28;
const REVIVE_RADIUS = 3.0;
const REVIVE_DURATION = 3.0;
const CHEST_INTERACT_RADIUS = 3.6;
const TELEPORTER_INTERACT_RADIUS = 4.2;
const TELEPORTER_CHARGE_DURATION = 45;
const TELEPORTER_CHARGE_RADIUS = 16;
const MAX_DROPS = 180;

export const PLAYER_ACCENT_COLORS = ["#ffd166", "#4cc9f0", "#ff6b6b", "#52d17a"] as const;

const enemyGrid = new SpatialHashGrid<EnemyState>(4);
const scratchNeighbors: EnemyState[] = [];

function nextRand(state: RunState): number {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = Math.imul(state.rngState ^ (state.rngState >>> 15), 1 | state.rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function xpNeededForLevel(level: number): number {
  const lv = Math.max(1, level);
  return Math.round(45 + (lv - 1) * 30 + (lv - 1) * (lv - 1) * 7);
}

export function chestCostForPlayer(player: PlayerState): number {
  return 25 + 15 * player.chestsOpened;
}

function makePlayer(id: string, name: string, slot: 0 | 1 | 2 | 3, characterId: CharacterId = "sosoaca"): PlayerState {
  const angle = (slot * Math.PI) / 2;
  const offset = slot === 0 ? 0 : 2.0;
  const char = CHARACTERS[characterId];
  return {
    id,
    name,
    characterId,
    slot,
    accentColor: PLAYER_ACCENT_COLORS[slot] ?? "#ffd166",
    x: Math.cos(angle) * offset,
    z: Math.sin(angle) * offset,
    vx: 0,
    vz: 0,
    yaw: 0,
    hp: char.maxHp,
    maxHp: char.maxHp,
    bonusMaxHp: 0,
    status: "alive",
    reviveProgress: 0,
    gold: 0,
    chestsOpened: 0,
    items: emptyItemBag(),
    synergies: [],
    pendingLevelUps: [],
    fireCooldown: 0,
    megaphoneCooldown: 0,
    megaphoneAnimTimer: 0,
    dashCooldown: 0,
    dashTimer: 0,
    dashDirX: 0,
    dashDirZ: 1,
    invulnTimer: 1.0,
    hitFlashTimer: 0,
    slowTimer: 0,
    slowFactor: 0,
    coruptiaHealBudget: 6,
    ordonantaCastCount: 0,
    mitaCooldown: 0,
    offshoreCooldown: 0,
    furtunaCooldown: 2.6,
    bancomatCooldown: 0.5,
    fluturiCooldown: 1.0,
    plicCooldown: 0.3,
    ordonantaCooldown: 0.4,
    microfonCooldown: 0.5,
    sarmaCooldown: 0.6,
    coruptiaCooldown: 0.2,
    lastInputSeq: 0,
    interactConsumed: false,
    kills: 0,
  };
}

function syncActiveChunks(state: RunState): Collider[] {
  const wanted = new Set<string>();
  const playerCount = Math.max(1, state.playerOrder.length);

  for (const id of state.playerOrder) {
    const p = state.players[id];
    if (!p) continue;
    const { cx, cz } = worldToChunk(p.x, p.z);
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const key = chunkKey(cx + dx, cz + dz);
        wanted.add(key);
        if (!state.activeChunks[key]) {
          const bp = generateChunk(state.seed, cx + dx, cz + dz, playerCount);
          state.activeChunks[key] = bp;
          for (const cb of bp.chests) {
            if (!state.chests[cb.id]) {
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
    }
  }

  // Unload chunks no longer near any player
  for (const key of Object.keys(state.activeChunks)) {
    if (!wanted.has(key)) {
      const old = state.activeChunks[key]!;
      for (const cb of old.chests) {
        delete state.chests[cb.id];
      }
      delete state.activeChunks[key];
    }
  }

  const colliders: Collider[] = [];
  for (const key of Object.keys(state.activeChunks)) {
    const chunk = state.activeChunks[key]!;
    for (let i = 0; i < chunk.colliders.length; i++) {
      colliders.push(chunk.colliders[i]!);
    }
  }
  return colliders;
}

export function createRunState(
  rawSeed: string | number | undefined,
  initialPlayers: { id: string; name: string; characterId?: CharacterId }[],
  config?: Partial<RunConfig>,
): RunState {
  const seed = normalizeSeed(rawSeed);
  const seedLabel = typeof rawSeed === "string" && rawSeed.trim() ? rawSeed.trim() : String(seed);
  const tpCoord = getTeleporterChunkCoord(seed);
  const tpPos = getTeleporterWorldPos(seed);

  const players: Record<string, PlayerState> = {};
  const playerOrder: string[] = [];
  initialPlayers.slice(0, 4).forEach((entry, idx) => {
    const slot = idx as 0 | 1 | 2 | 3;
    players[entry.id] = makePlayer(entry.id, entry.name, slot, entry.characterId ?? "sosoaca");
    playerOrder.push(entry.id);
  });

  const state: RunState = {
    seed,
    seedLabel,
    baseSeedLabel: seedLabel,
    stage: 1,
    phase: "playing",
    elapsed: 0,
    tick: 0,
    config: {
      pauseOnLevelUp: config?.pauseOnLevelUp ?? playerOrder.length <= 1,
    },
    players,
    playerOrder,
    teamXp: 0,
    teamLevel: 1,
    xpToNext: xpNeededForLevel(1),
    totalKills: 0,
    enemies: [],
    projectiles: [],
    fireballs: [],
    tornadoes: [],
    briefcases: [],
    mortars: [],
    groundZones: [],
    drops: [],
    activeChunks: {},
    chests: {},
    openedChestIds: {},
    teleporter: {
      x: tpPos.x,
      z: tpPos.z,
      cx: tpCoord.cx,
      cz: tpCoord.cz,
      activated: false,
      charge: 0,
      bossId: null,
      bossDefeated: false,
      chargeRadius: TELEPORTER_CHARGE_RADIUS,
    },
    spawnAccumulator: 0.4,
    spawnRoundRobin: 0,
    nextEliteAtSec: 120,
    nextEntityId: 1,
    rngState: seed ^ 0x9e3779b9,
  };

  syncActiveChunks(state);
  return state;
}

export function addPlayer(state: RunState, id: string, name: string, characterId: CharacterId = "sosoaca"): PlayerState | null {
  if (state.players[id]) return state.players[id]!;
  if (state.playerOrder.length >= 4) return null;
  const usedSlots = new Set(state.playerOrder.map((pid) => state.players[pid]?.slot));
  let slot: 0 | 1 | 2 | 3 = 0;
  for (const candidate of [0, 1, 2, 3] as const) {
    if (!usedSlots.has(candidate)) {
      slot = candidate;
      break;
    }
  }
  const p = makePlayer(id, name, slot, characterId);
  state.players[id] = p;
  state.playerOrder.push(id);
  syncActiveChunks(state);
  return p;
}

export function removePlayer(state: RunState, id: string): void {
  if (!state.players[id]) return;
  delete state.players[id];
  state.playerOrder = state.playerOrder.filter((pid) => pid !== id);
  state.tornadoes = state.tornadoes.filter((t) => t.ownerId !== id);
  state.briefcases = state.briefcases.filter((b) => b.ownerId !== id);
  if (state.phase === "levelup") {
    const anyPending = state.playerOrder.some((pid) => (state.players[pid]?.pendingLevelUps.length ?? 0) > 0);
    if (!anyPending) state.phase = "playing";
  }
  checkTeamDefeat(state);
}

function grantItem(state: RunState, player: PlayerState, itemId: ItemId, events?: SimEvent[]): void {
  player.items[itemId] = (player.items[itemId] ?? 0) + 1;
  const stats = computePlayerStats(player.items, state.teamLevel);
  player.maxHp = stats.maxHp;
  if (itemId === "vitalitate") {
    player.hp = Math.min(player.maxHp, player.hp + 25);
    events?.push({ kind: "sfx", sound: "heal", x: player.x, z: player.z });
  }
  if (events) {
    const def = ITEM_MAP[itemId];
    events.push({
      kind: "toast",
      playerId: player.id,
      message: `+1 ${def.name} (×${player.items[itemId]})`,
      accent: def.accent,
    });
  }
}

export function chooseUpgrade(state: RunState, playerId: string, cardIndex: 0 | 1 | 2): boolean {
  const player = state.players[playerId];
  if (!player || player.pendingLevelUps.length === 0) return false;
  const choices = player.pendingLevelUps[0]!;
  const choice = choices[cardIndex];
  if (!choice) return false;
  player.pendingLevelUps.shift();
  if (choice.kind === "item") grantItem(state, player, choice.itemId);
  if (state.phase === "levelup") {
    const anyPending = state.playerOrder.some((pid) => (state.players[pid]?.pendingLevelUps.length ?? 0) > 0);
    if (!anyPending) state.phase = "playing";
  }
  return true;
}

function spawnEnemy(state: RunState, kind: EnemyKind, x: number, z: number): EnemyState {
  const arch = ENEMY_ARCHETYPES[kind];
  const diff = getDifficultyTier(state.elapsed);
  const { hpMult } = getCoopMultipliers(state.playerOrder.length);
  const maxHp = Math.round(arch.baseHp * diff.hpScale * hpMult);

  const enemy: EnemyState = {
    id: state.nextEntityId++,
    kind,
    x,
    z,
    vx: 0,
    vz: 0,
    knockVx: 0,
    knockVz: 0,
    yaw: 0,
    hp: maxHp,
    maxHp,
    radius: arch.radius,
    speed: arch.speed,
    damage: arch.damage,
    scale: arch.scale,
    xpValue: arch.xpValue,
    goldValue: arch.goldValue,
    knockbackResist: arch.knockbackResist,
    ignoreLow: arch.ignoreLow,
    stunTimer: 0,
    primaryStunCooldown: 0,
    slowTimer: 0,
    slowFactor: 0,
    corruptedTimer: 0,
    hitFlashTimer: 0,
    attackCooldown: kind === "fire" ? 1.4 : kind === "boss" ? 1.8 : 0.8,
    bossPhase: 1,
    phaseTransitionTimer: 0,
    calloutTimer: 0,
    bossPhaseTimer: 2.2,
    bossChargeTimer: 0,
    bossChargeDirX: 0,
    bossChargeDirZ: 0,
    bossChargeTelegraph: 0,
    bossPatternIndex: 0,
  };
  state.enemies.push(enemy);
  return enemy;
}

function checkTeamDefeat(state: RunState): void {
  if (state.phase === "victory" || state.phase === "defeat") return;
  if (state.playerOrder.length === 0) {
    state.phase = "defeat";
    return;
  }
  const anyAlive = state.playerOrder.some((pid) => state.players[pid]?.status === "alive");
  if (!anyAlive) state.phase = "defeat";
}

function damagePlayer(state: RunState, player: PlayerState, amount: number, events: SimEvent[]): void {
  if (player.status !== "alive" || player.invulnTimer > 0) return;
  const dmg = Math.max(1, Math.round(amount));
  player.hp = Math.max(0, player.hp - dmg);
  player.invulnTimer = HIT_INVULN;
  player.hitFlashTimer = 0.22;
  events.push({ kind: "damageNumber", x: player.x, z: player.z, amount: dmg, playerHit: true });
  events.push({ kind: "shake", intensity: 0.35 });
  events.push({ kind: "sfx", sound: "puff", x: player.x, z: player.z });

  if (player.hp <= 0) {
    player.status = "downed";
    player.reviveProgress = 0;
    if (state.playerOrder.length <= 1) {
      state.phase = "defeat";
    } else {
      events.push({ kind: "toast", message: `${player.name} a căzut! Apropie-te 3s pentru revive.`, accent: "#ff595e" });
      checkTeamDefeat(state);
    }
  }
}

function damageEnemy(
  state: RunState,
  enemy: EnemyState,
  amount: number,
  ownerId: string | null,
  events: SimEvent[],
  crit = false,
): void {
  if (enemy.hp <= 0) return;
  const dmg = Math.max(1, Math.round(amount));
  enemy.hp -= dmg;
  enemy.hitFlashTimer = 0.14;
  events.push({ kind: "damageNumber", x: enemy.x, z: enemy.z, amount: dmg, crit });
  if (enemy.hp <= 0) {
    handleEnemyDeath(state, enemy, ownerId, events);
  }
}

function handleEnemyDeath(state: RunState, enemy: EnemyState, ownerId: string | null, events: SimEvent[]): void {
  state.totalKills += 1;
  if (ownerId && state.players[ownerId]) {
    state.players[ownerId]!.kills += 1;
  }

  // Team-fair gold bounty to every alive player (RoR2 style)
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (p && p.status === "alive") {
      p.gold += enemy.goldValue;
    }
  }

  // Drop XP crystal (merge or cap cleanly to keep FPS smooth)
  if (state.drops.length < MAX_DROPS) {
    state.drops.push({
      id: state.nextEntityId++,
      kind: "xp",
      x: enemy.x,
      z: enemy.z,
      value: enemy.xpValue,
      age: 0,
    });
  } else {
    // Directly merge XP into nearest crystal so XP is never lost at cap
    const last = state.drops[state.drops.length - 1];
    if (last && last.kind === "xp") last.value += enemy.xpValue;
  }

  events.push({
    kind: "burst",
    x: enemy.x,
    z: enemy.z,
    color:
      enemy.kind === "ice" || enemy.kind === "elite"
        ? "#8fd3ff"
        : enemy.kind === "sand"
          ? "#f1c232"
          : enemy.kind === "fire" || enemy.kind === "boss"
            ? "#ff7a2f"
            : "#6ad158",
    count: enemy.kind === "boss" ? 28 : enemy.kind === "elite" ? 16 : 7,
    scale: enemy.scale,
  });

  if (enemy.kind === "elite") {
    events.push({ kind: "sfx", sound: "score", x: enemy.x, z: enemy.z });
    events.push({ kind: "toast", message: "Dragon Elită învins! +1 item bonus pentru echipă!", accent: "#ffd166" });
    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p) continue;
      const roll = rollUpgradeChoices(() => nextRand(state));
      grantItem(state, p, roll[0], events);
    }
  }

  if (enemy.kind === "boss" || enemy.id === state.teleporter.bossId) {
    state.teleporter.bossDefeated = true;
    events.push({ kind: "sfx", sound: "boom", x: enemy.x, z: enemy.z });
    events.push({ kind: "shake", intensity: 0.9 });
    events.push({
      kind: "toast",
      message:
        state.teleporter.charge >= 1
          ? "Mega-Dragonul a fost învins!"
          : "Mega-Dragonul a fost învins! Încarcă Teleporterul la 100%!",
      accent: "#ffd166",
    });
  }
}

function awardTeamXp(state: RunState, amount: number, events: SimEvent[]): void {
  state.teamXp += amount;
  while (state.teamXp >= state.xpToNext) {
    state.teamXp -= state.xpToNext;
    state.teamLevel += 1;
    state.xpToNext = xpNeededForLevel(state.teamLevel);
    events.push({ kind: "sfx", sound: "powerup" });

    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p) continue;
      const choices = rollUpgradeChoices(() => nextRand(state)).map((itemId) => ({ kind: "item" as const, itemId }));
      p.pendingLevelUps.push(choices);
    }
    if (state.config.pauseOnLevelUp) {
      state.phase = "levelup";
    }
  }
}

function findNearestAlivePlayer(state: RunState, x: number, z: number): PlayerState | null {
  let best: PlayerState | null = null;
  let bestDistSq = Infinity;
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p || p.status !== "alive") continue;
    const dSq = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = p;
    }
  }
  return best;
}

function findNearestEnemy(state: RunState, x: number, z: number, maxRange: number): EnemyState | null {
  let best: EnemyState | null = null;
  let bestDistSq = maxRange * maxRange;
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    if (e.hp <= 0) continue;
    const dSq = (e.x - x) * (e.x - x) + (e.z - z) * (e.z - z);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = e;
    }
  }
  return best;
}

function activateTeleporter(state: RunState, colliders: readonly Collider[], events: SimEvent[]): void {
  const tp = state.teleporter;
  if (tp.activated) return;
  tp.activated = true;

  // Warp far teammates (> 22 u) gently to the Teleporter dome edge with 1.5s invuln
  let warpedAny = false;
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p) continue;
    const dist = Math.hypot(p.x - tp.x, p.z - tp.z);
    if (dist > 22) {
      const ang = (p.slot * Math.PI) / 2 + 0.4;
      const target = resolveCircleWorld(
        tp.x + Math.cos(ang) * 9.5,
        tp.z + Math.sin(ang) * 9.5,
        PLAYER_RADIUS,
        colliders,
        false,
      );
      p.x = target.x;
      p.z = target.z;
      p.invulnTimer = Math.max(p.invulnTimer, 1.5);
      warpedAny = true;
    }
  }

  // Spawn Mega-Dragon Boss near the Teleporter edge
  const bossPos = resolveCircleWorld(tp.x + 8.5, tp.z - 8.5, 1.4, colliders, true);
  const boss = spawnEnemy(state, "boss", bossPos.x, bossPos.z);
  tp.bossId = boss.id;

  events.push({ kind: "bossSpawned", x: boss.x, z: boss.z });
  events.push({ kind: "sfx", sound: "boom", x: boss.x, z: boss.z });
  events.push({ kind: "shake", intensity: 0.85 });
  events.push({
    kind: "toast",
    message: warpedAny
      ? "Teleporter activat — echipa adunată! Mega-Dragonul a sosit!"
      : "Teleporter activat! Învinge Mega-Dragonul și încarcă domul!",
    accent: "#ff6b35",
  });
}

function updatePlayerBriefcases(state: RunState, player: PlayerState, dt: number, events: SimEvent[]): void {
  const stats = computePlayerStats(player.items, state.teamLevel);
  const owned = state.briefcases.filter((b) => b.ownerId === player.id);

  if (owned.length < stats.valizaCount) {
    while (owned.length < stats.valizaCount) {
      const b = {
        id: state.nextEntityId++,
        ownerId: player.id,
        angle: 0,
        orbitRadius: 3.35,
        x: player.x,
        z: player.z,
        damage: stats.valizaDamage,
        hitCooldowns: {} as Record<number, number>,
      };
      state.briefcases.push(b);
      owned.push(b);
    }
    // Evenly space all briefcases around 2π whenever stack count increases
    const baseAngle = owned[0]?.angle ?? 0;
    for (let i = 0; i < owned.length; i++) {
      owned[i]!.angle = baseAngle + (i * Math.PI * 2) / owned.length;
    }
  }

  for (let i = 0; i < owned.length; i++) {
    const b = owned[i]!;
    b.damage = stats.valizaDamage;
    b.angle += dt * 3.6;
    b.x = player.x + Math.cos(b.angle) * b.orbitRadius;
    b.z = player.z + Math.sin(b.angle) * b.orbitRadius;

    for (const eidStr of Object.keys(b.hitCooldowns)) {
      const eid = Number(eidStr);
      const next = (b.hitCooldowns[eid] ?? 0) - dt;
      if (next <= 0) delete b.hitCooldowns[eid];
      else b.hitCooldowns[eid] = next;
    }

    const nearby = enemyGrid.query(b.x, b.z, 1.55, scratchNeighbors);
    for (let j = 0; j < nearby.length; j++) {
      const e = nearby[j]!;
      if (e.hp <= 0 || b.hitCooldowns[e.id]) continue;
      if (Math.hypot(e.x - b.x, e.z - b.z) <= e.radius + 0.72) {
        b.hitCooldowns[e.id] = 0.38;
        damageEnemy(state, e, b.damage, player.id, events);
        events.push({ kind: "sfx", sound: "hitConfirm", x: e.x, z: e.z });
        const dx = e.x - player.x;
        const dz = e.z - player.z;
        const d = Math.hypot(dx, dz) || 1;
        const resist = 1 - e.knockbackResist;
        e.knockVx += (dx / d) * 7.5 * resist;
        e.knockVz += (dz / d) * 7.5 * resist;
      }
    }
  }
}

function updatePlayerTornadoes(state: RunState, player: PlayerState, dt: number, events: SimEvent[]): void {
  const stats = computePlayerStats(player.items, state.teamLevel);
  const owned = state.tornadoes.filter((t) => t.ownerId === player.id);

  while (owned.length < stats.tornadoCount) {
    const idx = owned.length;
    const t = {
      id: state.nextEntityId++,
      ownerId: player.id,
      angle: (idx * Math.PI * 2) / Math.max(1, stats.tornadoCount),
      orbitRadius: 5.8 + (idx % 2) * 1.4,
      x: player.x,
      z: player.z,
      damage: stats.tornadoDamage,
      tickTimer: 0,
    };
    state.tornadoes.push(t);
    owned.push(t);
  }

  for (let i = 0; i < owned.length; i++) {
    const t = owned[i]!;
    t.damage = stats.tornadoDamage;
    t.angle += dt * 1.75;
    t.x = player.x + Math.cos(t.angle) * t.orbitRadius;
    t.z = player.z + Math.sin(t.angle) * t.orbitRadius;
    t.tickTimer -= dt;
    if (t.tickTimer <= 0) {
      t.tickTimer = 0.4;
      const nearby = enemyGrid.query(t.x, t.z, 2.3, scratchNeighbors);
      for (let j = 0; j < nearby.length; j++) {
        const e = nearby[j]!;
        if (e.hp <= 0) continue;
        damageEnemy(state, e, t.damage, player.id, events);
        const dx = e.x - t.x;
        const dz = e.z - t.z;
        const d = Math.hypot(dx, dz) || 1;
        const resist = 1 - e.knockbackResist;
        e.knockVx += (dx / d) * 5.5 * resist;
        e.knockVz += (dz / d) * 5.5 * resist;
      }
    }
  }
}

export function stepSimulation(
  state: RunState,
  inputsByPlayer: Record<string, PlayerInput>,
  rawDt: number,
): SimEvent[] {
  const events: SimEvent[] = [];
  if (state.phase !== "playing") {
    // Allow picking a level-up card via input while paused on levelup
    if (state.phase === "levelup") {
      for (const pid of state.playerOrder) {
        const inp = inputsByPlayer[pid];
        if (inp?.pickCardIndex !== undefined) {
          chooseUpgrade(state, pid, inp.pickCardIndex);
        }
      }
    }
    return events;
  }

  const dt = Math.min(0.05, Math.max(0, rawDt));
  if (dt <= 0) return events;

  state.elapsed += dt;
  state.tick += 1;

  const colliders = syncActiveChunks(state);

  // Build spatial hash of current living enemies for weapons & separation
  enemyGrid.clear();
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    if (e.hp > 0) enemyGrid.insert(e);
  }

  // 1. Update players
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p) continue;
    const inp = inputsByPlayer[pid];
    if (inp) {
      p.lastInputSeq = inp.seq;
      if (inp.pickCardIndex !== undefined && p.pendingLevelUps.length > 0) {
        chooseUpgrade(state, pid, inp.pickCardIndex);
      }
    }

    const stats = computePlayerStats(p.items, state.teamLevel);
    p.maxHp = Math.max(CHARACTERS[p.characterId].maxHp, stats.maxHp) + p.bonusMaxHp;

    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.megaphoneCooldown = Math.max(0, p.megaphoneCooldown - dt);
    p.megaphoneAnimTimer = Math.max(0, p.megaphoneAnimTimer - dt);
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.hitFlashTimer = Math.max(0, p.hitFlashTimer - dt);
    p.bancomatCooldown = Math.max(0, p.bancomatCooldown - dt);
    p.fluturiCooldown = Math.max(0, p.fluturiCooldown - dt);
    p.plicCooldown = Math.max(0, p.plicCooldown - dt);
    p.ordonantaCooldown = Math.max(0, p.ordonantaCooldown - dt);
    p.microfonCooldown = Math.max(0, p.microfonCooldown - dt);
    p.sarmaCooldown = Math.max(0, p.sarmaCooldown - dt);
    p.coruptiaCooldown = Math.max(0, p.coruptiaCooldown - dt);

    if (p.status !== "alive") {
      p.vx = 0;
      p.vz = 0;
      continue;
    }

    // Passive regen
    if (p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + stats.hpRegen * dt);
    }

    // Aiming yaw (+Z forward)
    const aimDx = (inp?.aimX ?? p.x) - p.x;
    const aimDz = (inp?.aimZ ?? p.z + 1) - p.z;
    if (aimDx * aimDx + aimDz * aimDz > 1e-4) {
      p.yaw = Math.atan2(aimDx, aimDz);
    }

    // Movement vector
    let mx = inp?.moveX ?? 0;
    let mz = inp?.moveZ ?? 0;
    const mLen = Math.hypot(mx, mz);
    if (mLen > 1e-4) {
      mx /= mLen;
      mz /= mLen;
    }

    // Dash trigger
    if (inp?.dash && p.dashCooldown <= 0 && p.dashTimer <= 0) {
      p.dashCooldown = stats.dashCooldown;
      p.dashTimer = DASH_DURATION;
      p.invulnTimer = Math.max(p.invulnTimer, DASH_INVULN);
      if (mLen > 0.1) {
        p.dashDirX = mx;
        p.dashDirZ = mz;
      } else {
        p.dashDirX = Math.sin(p.yaw);
        p.dashDirZ = Math.cos(p.yaw);
      }
      events.push({ kind: "sfx", sound: "slide", x: p.x, z: p.z });
      events.push({ kind: "burst", x: p.x, z: p.z, color: "#ffd98c", count: 8, scale: 0.7 });
    }

    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      p.vx = p.dashDirX * DASH_SPEED;
      p.vz = p.dashDirZ * DASH_SPEED;
    } else {
      p.vx = mx * stats.moveSpeed;
      p.vz = mz * stats.moveSpeed;
    }

    const moved = moveCircleSubstepped(p.x, p.z, p.vx * dt, p.vz * dt, PLAYER_RADIUS, colliders, false);
    p.x = moved.x;
    p.z = moved.z;

    // Primary fire
    if (inp?.fire && p.fireCooldown <= 0) {
      p.fireCooldown = 1 / stats.fireRate;
      const count = stats.projectileCount;
      const baseAngle = p.yaw;
      for (let i = 0; i < count; i++) {
        const frac = count === 1 ? 0 : i / (count - 1) - 0.5;
        const ang = baseAngle + frac * stats.multishotTotalArcRad;
        const dirX = Math.sin(ang);
        const dirZ = Math.cos(ang);
        state.projectiles.push({
          id: state.nextEntityId++,
          ownerId: p.id,
          kind: "nerf",
          x: p.x + dirX * 0.85,
          z: p.z + dirZ * 0.85,
          vx: dirX * PRIMARY_SPEED,
          vz: dirZ * PRIMARY_SPEED,
          damage: stats.primaryDamage,
          radius: 0.24,
          life: 0,
          maxLife: PRIMARY_RANGE / PRIMARY_SPEED,
          pierceLeft: stats.pierce,
          hitEnemyIds: [],
          explosiveRadius: stats.explosiveRadius,
          explosiveDamage: stats.primaryDamage * stats.explosiveDamageRatio,
          homingTurnRate: 0,
          knockback: 0,
        });
      }
      events.push({ kind: "sfx", sound: "nerf", x: p.x, z: p.z });
    }

    // Megafon AoE (RMB / E)
    if (inp?.megaphone && p.megaphoneCooldown <= 0) {
      p.megaphoneCooldown = stats.megaphoneCooldown;
      p.megaphoneAnimTimer = 0.95;
      events.push({ kind: "sfx", sound: "shout", x: p.x, z: p.z });
      events.push({ kind: "shockwave", x: p.x, z: p.z, radius: stats.megaphoneRadius, color: "#ff5a36" });
      events.push({ kind: "shake", intensity: 0.45 });

      const hitList = enemyGrid.query(p.x, p.z, stats.megaphoneRadius + 1.4, scratchNeighbors);
      for (let i = 0; i < hitList.length; i++) {
        const e = hitList[i]!;
        if (e.hp <= 0) continue;
        const dx = e.x - p.x;
        const dz = e.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= stats.megaphoneRadius + e.radius) {
          damageEnemy(state, e, stats.megaphoneDamage, p.id, events, true);
          const nx = dist > 1e-4 ? dx / dist : Math.sin(p.yaw);
          const nz = dist > 1e-4 ? dz / dist : Math.cos(p.yaw);
          const resist = 1 - e.knockbackResist;
          e.knockVx += nx * 14 * resist;
          e.knockVz += nz * 14 * resist;
          e.stunTimer = Math.max(e.stunTimer, e.kind === "boss" ? 0.2 : 0.75);
        }
      }
    }

    // Auto-weapons
    if (stats.bancomatInterval > 0 && p.bancomatCooldown <= 0) {
      const target = findNearestEnemy(state, p.x, p.z, 24);
      if (target) {
        p.bancomatCooldown = stats.bancomatInterval;
        const baseAng = Math.atan2(target.x - p.x, target.z - p.z);
        for (let i = 0; i < stats.bancomatCount; i++) {
          const offset = (i - (stats.bancomatCount - 1) / 2) * 0.14;
          const ang = baseAng + offset;
          state.projectiles.push({
            id: state.nextEntityId++,
            ownerId: p.id,
            kind: "coin",
            x: p.x,
            z: p.z,
            vx: Math.sin(ang) * 24,
            vz: Math.cos(ang) * 24,
            damage: stats.bancomatDamage,
            radius: 0.3,
            life: 0,
            maxLife: 1.4,
            pierceLeft: 0,
            hitEnemyIds: [],
            explosiveRadius: 0,
            explosiveDamage: 0,
            homingTurnRate: 6.5,
            knockback: 0,
          });
        }
        events.push({ kind: "sfx", sound: "coin", x: p.x, z: p.z });
      }
    }

    if (stats.fluturiInterval > 0 && p.fluturiCooldown <= 0) {
      const target = findNearestEnemy(state, p.x, p.z, 26);
      if (target) {
        p.fluturiCooldown = stats.fluturiInterval;
        for (let i = 0; i < stats.fluturiCount; i++) {
          const ang = (i * Math.PI * 2) / stats.fluturiCount + state.elapsed;
          state.projectiles.push({
            id: state.nextEntityId++,
            ownerId: p.id,
            kind: "butterfly",
            x: p.x + Math.cos(ang) * 0.6,
            z: p.z + Math.sin(ang) * 0.6,
            vx: Math.cos(ang) * 16,
            vz: Math.sin(ang) * 16,
            damage: stats.fluturiDamage,
            radius: 0.35,
            life: 0,
            maxLife: 2.6,
            pierceLeft: 0,
            hitEnemyIds: [],
            explosiveRadius: 0,
            explosiveDamage: 0,
            homingTurnRate: 8.5,
            knockback: 0,
          });
        }
        events.push({ kind: "sfx", sound: "powerup", x: p.x, z: p.z });
      }
    }

    if (stats.tornadoCount > 0) {
      updatePlayerTornadoes(state, p, dt, events);
    }

    // 5 new simultaneous politician weapons:
    // Directional 1: Plicul cu Șpagă (full-pierce heavy envelope along aim cursor)
    if (stats.plicInterval > 0 && p.plicCooldown <= 0) {
      p.plicCooldown = stats.plicInterval;
      for (let i = 0; i < stats.plicCount; i++) {
        const offset = (i - (stats.plicCount - 1) / 2) * 0.14;
        const ang = p.yaw + offset;
        const dx = Math.sin(ang);
        const dz = Math.cos(ang);
        state.projectiles.push({
          id: state.nextEntityId++,
          ownerId: p.id,
          kind: "plic",
          x: p.x + dx * 0.9,
          z: p.z + dz * 0.9,
          vx: dx * 26,
          vz: dz * 26,
          damage: stats.plicDamage,
          radius: 0.45,
          life: 0,
          maxLife: 1.15,
          pierceLeft: 99,
          hitEnemyIds: [],
          explosiveRadius: 0,
          explosiveDamage: 0,
          homingTurnRate: 0,
          knockback: 3.5,
        });
      }
      events.push({ kind: "sfx", sound: "slide", x: p.x, z: p.z });
    }

    // Directional 2: Ordonanța de Urgență (OUG fan shotgun along aim cursor with heavy knockback)
    if (stats.ordonantaInterval > 0 && p.ordonantaCooldown <= 0) {
      p.ordonantaCooldown = stats.ordonantaInterval;
      const fanArc = (42 * Math.PI) / 180;
      for (let i = 0; i < stats.ordonantaCount; i++) {
        const frac = stats.ordonantaCount === 1 ? 0 : i / (stats.ordonantaCount - 1) - 0.5;
        const ang = p.yaw + frac * fanArc;
        const dx = Math.sin(ang);
        const dz = Math.cos(ang);
        state.projectiles.push({
          id: state.nextEntityId++,
          ownerId: p.id,
          kind: "ordonanta",
          x: p.x + dx * 0.85,
          z: p.z + dz * 0.85,
          vx: dx * 22,
          vz: dz * 22,
          damage: stats.ordonantaDamage,
          radius: 0.42,
          life: 0,
          maxLife: 0.72,
          pierceLeft: 1,
          hitEnemyIds: [],
          explosiveRadius: 0,
          explosiveDamage: 0,
          homingTurnRate: 0,
          knockback: 11,
        });
      }
      events.push({ kind: "sfx", sound: "nerf", x: p.x, z: p.z });
    }

    // Orbital 2: Valiza cu Bani (tight rotating briefcases)
    if (stats.valizaCount > 0) {
      updatePlayerBriefcases(state, p, dt, events);
    }

    // Auto-aim 1: Microfonul de Presă (instant sky beam strike on nearest enemies + mini stun)
    if (stats.microfonInterval > 0 && p.microfonCooldown <= 0) {
      const candidates = state.enemies
        .filter((e) => e.hp > 0 && Math.hypot(e.x - p.x, e.z - p.z) <= 19)
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      if (candidates.length > 0) {
        p.microfonCooldown = stats.microfonInterval;
        const strikeCount = Math.min(stats.microfonTargets, candidates.length);
        for (let i = 0; i < strikeCount; i++) {
          const target = candidates[i]!;
          damageEnemy(state, target, stats.microfonDamage, p.id, events, true);
          target.stunTimer = Math.max(target.stunTimer, target.kind === "boss" ? 0.1 : 0.35);
          events.push({ kind: "beam", x: target.x, z: target.z, color: "#ff66c4" });
          events.push({ kind: "shockwave", x: target.x, z: target.z, radius: 1.5, color: "#ffd166" });
        }
        events.push({ kind: "sfx", sound: "score", x: p.x, z: p.z });
      }
    }

    // Auto-aim 2: Sarma de Protocol (parabolic mortar AoE onto nearest enemies)
    if (stats.sarmaInterval > 0 && p.sarmaCooldown <= 0) {
      const candidates = state.enemies
        .filter((e) => e.hp > 0 && Math.hypot(e.x - p.x, e.z - p.z) <= 22)
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      if (candidates.length > 0) {
        p.sarmaCooldown = stats.sarmaInterval;
        for (let i = 0; i < stats.sarmaCount; i++) {
          const target = candidates[i % candidates.length]!;
          state.mortars.push({
            id: state.nextEntityId++,
            ownerId: p.id,
            startX: p.x,
            startZ: p.z,
            targetX: target.x + target.vx * 0.35,
            targetZ: target.z + target.vz * 0.35,
            radius: stats.sarmaRadius,
            damage: stats.sarmaDamage,
            elapsed: 0,
            flightDuration: 0.72,
          });
        }
        events.push({ kind: "sfx", sound: "fire", x: p.x, z: p.z });
      }
    }

    // Aura: Corupția (Vampire Survivors garlic-style continuous toxic cloud)
    if (stats.coruptiaInterval > 0 && p.coruptiaCooldown <= 0) {
      p.coruptiaCooldown = stats.coruptiaInterval;
      const nearby = enemyGrid.query(p.x, p.z, stats.coruptiaRadius + 1.5, scratchNeighbors);
      for (let i = 0; i < nearby.length; i++) {
        const e = nearby[i]!;
        if (e.hp <= 0) continue;
        const dx = e.x - p.x;
        const dz = e.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= stats.coruptiaRadius + e.radius) {
          damageEnemy(state, e, stats.coruptiaDamage, p.id, events);
          const nx = dist > 1e-4 ? dx / dist : 1;
          const nz = dist > 1e-4 ? dz / dist : 0;
          const resist = 1 - e.knockbackResist;
          e.knockVx += nx * 5.8 * resist;
          e.knockVz += nz * 5.8 * resist;
        }
      }
    }

    // Contextual interaction [F]: Chest or Teleporter
    if (inp?.interact) {
      if (!p.interactConsumed) {
        let didInteract = false;
        // Priority 1: Teleporter activation
        if (
          !state.teleporter.activated &&
          Math.hypot(p.x - state.teleporter.x, p.z - state.teleporter.z) <= TELEPORTER_INTERACT_RADIUS
        ) {
          activateTeleporter(state, colliders, events);
          didInteract = true;
        }
        // Priority 2: Nearest unopened chest within range
        if (!didInteract) {
          let bestChestId: string | null = null;
          let bestDist = CHEST_INTERACT_RADIUS;
          for (const cid of Object.keys(state.chests)) {
            const chest = state.chests[cid]!;
            if (chest.opened) continue;
            const d = Math.hypot(p.x - chest.x, p.z - chest.z);
            if (d <= bestDist) {
              bestDist = d;
              bestChestId = cid;
            }
          }
          if (bestChestId) {
            const chest = state.chests[bestChestId]!;
            const cost = chestCostForPlayer(p);
            if (p.gold >= cost) {
              p.gold -= cost;
              p.chestsOpened += 1;
              chest.opened = true;
              state.openedChestIds[chest.id] = true;
              const roll = rollUpgradeChoices(() => nextRand(state));
              const itemId = roll[0];
              grantItem(state, p, itemId, events);
              events.push({ kind: "chestOpened", chestId: chest.id, playerId: p.id, itemId });
              events.push({ kind: "sfx", sound: "score", x: chest.x, z: chest.z });
              events.push({ kind: "burst", x: chest.x, z: chest.z, color: "#ffd966", count: 14, scale: 1.0 });
              didInteract = true;
            } else {
              events.push({
                kind: "toast",
                playerId: p.id,
                message: `Îți trebuie ${cost} aur (ai ${p.gold}).`,
                accent: "#ffd166",
              });
              didInteract = true;
            }
          }
        }
        if (didInteract) p.interactConsumed = true;
      }
    } else {
      p.interactConsumed = false;
    }
  }

  // 2. Co-op Revive check
  if (state.playerOrder.length > 1) {
    for (const downedId of state.playerOrder) {
      const downed = state.players[downedId];
      if (!downed || downed.status !== "downed") continue;
      let helperPresent = false;
      for (const helperId of state.playerOrder) {
        if (helperId === downedId) continue;
        const helper = state.players[helperId];
        if (!helper || helper.status !== "alive") continue;
        if (Math.hypot(helper.x - downed.x, helper.z - downed.z) <= REVIVE_RADIUS) {
          helperPresent = true;
          break;
        }
      }
      if (helperPresent) {
        downed.reviveProgress += dt;
        if (downed.reviveProgress >= REVIVE_DURATION) {
          downed.status = "alive";
          downed.hp = Math.round(downed.maxHp * 0.5);
          downed.invulnTimer = 2.0;
          downed.reviveProgress = 0;
          events.push({ kind: "sfx", sound: "heal", x: downed.x, z: downed.z });
          events.push({ kind: "toast", message: `${downed.name} a fost ridicat!`, accent: "#52d17a" });
        }
      } else {
        downed.reviveProgress = Math.max(0, downed.reviveProgress - dt * 0.5);
      }
    }
  }

  // 3. Update projectiles
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const proj = state.projectiles[i]!;
    proj.life += dt;
    if (proj.life >= proj.maxLife) {
      state.projectiles.splice(i, 1);
      continue;
    }

    // Homing steering for Bancomat coins & Fluturi butterflies
    if (proj.homingTurnRate > 0) {
      const target = findNearestEnemy(state, proj.x, proj.z, 22);
      if (target) {
        const speed = Math.hypot(proj.vx, proj.vz) || 18;
        const desiredAngle = Math.atan2(target.x - proj.x, target.z - proj.z);
        const curAngle = Math.atan2(proj.vx, proj.vz);
        let diff = desiredAngle - curAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const turn = Math.max(-proj.homingTurnRate * dt, Math.min(proj.homingTurnRate * dt, diff));
        const nextAngle = curAngle + turn;
        proj.vx = Math.sin(nextAngle) * speed;
        proj.vz = Math.cos(nextAngle) * speed;
      }
    }

    const nextX = proj.x + proj.vx * dt;
    const nextZ = proj.z + proj.vz * dt;

    // Obstacle hit (butterflies & heavy envelopes clear low cover)
    if (
      segmentHitsCollider(
        proj.x,
        proj.z,
        nextX,
        nextZ,
        proj.radius,
        colliders,
        proj.kind === "butterfly" || proj.kind === "plic",
      )
    ) {
      events.push({ kind: "burst", x: proj.x, z: proj.z, color: "#ffd27a", count: 4, scale: 0.45 });
      state.projectiles.splice(i, 1);
      continue;
    }

    proj.x = nextX;
    proj.z = nextZ;

    // Enemy hit check via spatial grid
    const nearby = enemyGrid.query(proj.x, proj.z, proj.radius + 1.8, scratchNeighbors);
    let consumed = false;
    for (let j = 0; j < nearby.length; j++) {
      const e = nearby[j]!;
      if (e.hp <= 0 || proj.hitEnemyIds.includes(e.id)) continue;
      const dist = Math.hypot(e.x - proj.x, e.z - proj.z);
      if (dist <= e.radius + proj.radius) {
        proj.hitEnemyIds.push(e.id);
        damageEnemy(state, e, proj.damage, proj.ownerId, events);
        events.push({ kind: "sfx", sound: "hitConfirm", x: e.x, z: e.z });
        if (proj.knockback > 0) {
          const speed = Math.hypot(proj.vx, proj.vz) || 1;
          const resist = 1 - e.knockbackResist;
          e.knockVx += (proj.vx / speed) * proj.knockback * resist;
          e.knockVz += (proj.vz / speed) * proj.knockback * resist;
        }

        // Explosive AoE splash
        if (proj.explosiveRadius > 0) {
          events.push({ kind: "shockwave", x: proj.x, z: proj.z, radius: proj.explosiveRadius, color: "#ff7a2f" });
          events.push({ kind: "sfx", sound: "boom", x: proj.x, z: proj.z });
          const splashTargets = enemyGrid.query(proj.x, proj.z, proj.explosiveRadius + 1.5, []);
          for (let s = 0; s < splashTargets.length; s++) {
            const se = splashTargets[s]!;
            if (se.id === e.id || se.hp <= 0) continue;
            if (Math.hypot(se.x - proj.x, se.z - proj.z) <= proj.explosiveRadius + se.radius) {
              damageEnemy(state, se, proj.explosiveDamage, proj.ownerId, events);
            }
          }
        }

        if (proj.pierceLeft > 0) {
          proj.pierceLeft -= 1;
        } else {
          consumed = true;
          break;
        }
      }
    }
    if (consumed) {
      state.projectiles.splice(i, 1);
    }
  }

  // 3b. Update player parabolic mortars (Sarma de Protocol)
  for (let i = state.mortars.length - 1; i >= 0; i--) {
    const m = state.mortars[i]!;
    m.elapsed += dt;
    if (m.elapsed >= m.flightDuration) {
      events.push({ kind: "shockwave", x: m.targetX, z: m.targetZ, radius: m.radius, color: "#ff9f43" });
      events.push({ kind: "burst", x: m.targetX, z: m.targetZ, color: "#ffb84d", count: 14, scale: 1.0 });
      events.push({ kind: "sfx", sound: "boom", x: m.targetX, z: m.targetZ });
      const hits = enemyGrid.query(m.targetX, m.targetZ, m.radius + 1.5, scratchNeighbors);
      for (let j = 0; j < hits.length; j++) {
        const e = hits[j]!;
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - m.targetX, e.z - m.targetZ) <= m.radius + e.radius) {
          damageEnemy(state, e, m.damage, m.ownerId, events, true);
        }
      }
      state.mortars.splice(i, 1);
    }
  }

  // 4. Update enemy parabolic fireballs & telegraphs
  for (let i = state.fireballs.length - 1; i >= 0; i--) {
    const fb = state.fireballs[i]!;
    fb.elapsed += dt;
    const totalDur = fb.telegraphDuration + fb.flightDuration;
    if (fb.elapsed >= totalDur) {
      events.push({ kind: "shockwave", x: fb.targetX, z: fb.targetZ, radius: fb.radius, color: "#ff4d2e" });
      events.push({ kind: "burst", x: fb.targetX, z: fb.targetZ, color: "#ff7a2f", count: 10, scale: 0.9 });
      events.push({ kind: "sfx", sound: "fire", x: fb.targetX, z: fb.targetZ });
      for (const pid of state.playerOrder) {
        const p = state.players[pid];
        if (!p || p.status !== "alive") continue;
        if (Math.hypot(p.x - fb.targetX, p.z - fb.targetZ) <= fb.radius + PLAYER_RADIUS) {
          damagePlayer(state, p, fb.damage, events);
        }
      }
      state.fireballs.splice(i, 1);
    }
  }

  // 5. Difficulty Director spawning
  const diff = getDifficultyTier(state.elapsed);
  const { spawnMult } = getCoopMultipliers(state.playerOrder.length);
  const alivePlayers = state.playerOrder.map((pid) => state.players[pid]).filter((p): p is PlayerState => p?.status === "alive");

  // Periodic Elite Mini-Boss (2:00 then every +3:00)
  if (state.elapsed >= state.nextEliteAtSec && alivePlayers.length > 0) {
    state.nextEliteAtSec += 180;
    const target = alivePlayers[0]!;
    const pos = pickSpawnPosition(() => nextRand(state), target.x, target.z, colliders);
    if (pos) {
      spawnEnemy(state, "elite", pos.x, pos.z);
      events.push({ kind: "sfx", sound: "boom", x: pos.x, z: pos.z });
      events.push({ kind: "toast", message: "Atenție! Un Dragon Elită a apărut pe hartă!", accent: "#6ec6ff" });
    }
  }

  if (alivePlayers.length > 0 && state.enemies.length < MAX_LIVE_ENEMIES) {
    const rate = diff.spawnsPerSec * spawnMult * (state.teleporter.activated && !state.teleporter.bossDefeated ? 1.25 : 1);
    state.spawnAccumulator += dt * rate;
    while (state.spawnAccumulator >= 1 && state.enemies.length < MAX_LIVE_ENEMIES) {
      state.spawnAccumulator -= 1;
      const target = alivePlayers[state.spawnRoundRobin % alivePlayers.length]!;
      state.spawnRoundRobin += 1;
      const kind = pickEnemyKind(() => nextRand(state), state.elapsed);
      const packSize = kind === "forest" ? 2 : 1;
      const pos = pickSpawnPosition(() => nextRand(state), target.x, target.z, colliders);
      if (pos) {
        for (let k = 0; k < packSize && state.enemies.length < MAX_LIVE_ENEMIES; k++) {
          const jitterX = k === 0 ? 0 : (nextRand(state) - 0.5) * 2.4;
          const jitterZ = k === 0 ? 0 : (nextRand(state) - 0.5) * 2.4;
          const clear = resolveCircleWorld(
            pos.x + jitterX,
            pos.z + jitterZ,
            ENEMY_ARCHETYPES[kind].radius,
            colliders,
            false,
          );
          spawnEnemy(state, kind, clear.x, clear.z);
        }
      }
    }
  }

  // 6. Update enemies (AI, separation, contact damage, ranged fireballs, boss patterns, despawn)
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i]!;
    if (e.hp <= 0) {
      state.enemies.splice(i, 1);
      continue;
    }

    e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);
    e.stunTimer = Math.max(0, e.stunTimer - dt);
    e.attackCooldown = Math.max(0, e.attackCooldown - dt);

    // Nearest player check (despawn non-boss far from ALL players)
    const target = findNearestAlivePlayer(state, e.x, e.z);
    if (!target) continue;

    let minDistAny = Infinity;
    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p) continue;
      const d = Math.hypot(p.x - e.x, p.z - e.z);
      if (d < minDistAny) minDistAny = d;
    }
    if (e.kind !== "boss" && e.kind !== "elite" && minDistAny > 52) {
      state.enemies.splice(i, 1);
      continue;
    }

    const toX = target.x - e.x;
    const toZ = target.z - e.z;
    const distToPlayer = Math.hypot(toX, toZ) || 1;
    const dirX = toX / distToPlayer;
    const dirZ = toZ / distToPlayer;

    // Knockback velocity decay
    const damp = Math.exp(-8 * dt);
    e.knockVx *= damp;
    e.knockVz *= damp;

    let steerX = 0;
    let steerZ = 0;

    if (e.stunTimer <= 0) {
      if (e.kind === "boss") {
        // Boss 3-pattern loop: (0) 5-fireball fan, (1) telegraphed charge dash, (2) summon 4 adds
        if (e.bossChargeTelegraph > 0) {
          e.bossChargeTelegraph = Math.max(0, e.bossChargeTelegraph - dt);
          e.yaw = Math.atan2(e.bossChargeDirX, e.bossChargeDirZ);
          if (e.bossChargeTelegraph === 0) {
            e.bossChargeTimer = 0.72;
            events.push({ kind: "sfx", sound: "fire", x: e.x, z: e.z });
          }
        } else if (e.bossChargeTimer > 0) {
          e.bossChargeTimer = Math.max(0, e.bossChargeTimer - dt);
          steerX = e.bossChargeDirX * 16.5;
          steerZ = e.bossChargeDirZ * 16.5;
        } else {
          steerX = dirX * e.speed;
          steerZ = dirZ * e.speed;
          e.yaw = Math.atan2(dirX, dirZ);
          e.bossPhaseTimer -= dt;
          if (e.bossPhaseTimer <= 0) {
            const pattern = e.bossPatternIndex % 3;
            e.bossPatternIndex += 1;
            if (pattern === 0) {
              // 5-fireball fan with ground telegraph rings
              const baseAng = Math.atan2(dirX, dirZ);
              for (let f = -2; f <= 2; f++) {
                const ang = baseAng + f * 0.28;
                const d = Math.min(18, Math.max(7, distToPlayer + (f % 2) * 2.5));
                state.fireballs.push({
                  id: state.nextEntityId++,
                  startX: e.x,
                  startZ: e.z,
                  targetX: e.x + Math.sin(ang) * d,
                  targetZ: e.z + Math.cos(ang) * d,
                  radius: 2.1,
                  damage: 20,
                  elapsed: 0,
                  telegraphDuration: 0.75,
                  flightDuration: 0.48,
                  fromBoss: true,
                });
              }
              events.push({ kind: "sfx", sound: "fire", x: e.x, z: e.z });
              e.bossPhaseTimer = 3.2;
            } else if (pattern === 1) {
              // Charge dash telegraph
              e.bossChargeDirX = dirX;
              e.bossChargeDirZ = dirZ;
              e.bossChargeTelegraph = 0.65;
              events.push({ kind: "shockwave", x: e.x, z: e.z, radius: 3.4, color: "#ff4d2e" });
              e.bossPhaseTimer = 3.0;
            } else {
              // Summon 4 swarmer adds around Boss (resolved outside solid colliders)
              for (let a = 0; a < 4 && state.enemies.length < MAX_LIVE_ENEMIES; a++) {
                const ang = (a * Math.PI) / 2 + state.elapsed;
                const addKind: EnemyKind = a % 2 === 0 ? "forest" : "sand";
                const clear = resolveCircleWorld(
                  e.x + Math.cos(ang) * 4.5,
                  e.z + Math.sin(ang) * 4.5,
                  ENEMY_ARCHETYPES[addKind].radius,
                  colliders,
                  false,
                );
                spawnEnemy(state, addKind, clear.x, clear.z);
              }
              events.push({ kind: "burst", x: e.x, z: e.z, color: "#ff9a1f", count: 14, scale: 1.5 });
              e.bossPhaseTimer = 3.4;
            }
          }
        }
      } else if (e.kind === "fire") {
        // Ranged Dragon de Foc: stops at 11–14 u and lobs telegraphed fireball if tall LOS clear
        e.yaw = Math.atan2(dirX, dirZ);
        if (distToPlayer > 13.5) {
          steerX = dirX * e.speed;
          steerZ = dirZ * e.speed;
        } else if (distToPlayer < 8.5) {
          steerX = -dirX * e.speed * 0.55;
          steerZ = -dirZ * e.speed * 0.55;
        }
        if (distToPlayer <= 16.5 && e.attackCooldown <= 0) {
          const blockedByTall = segmentHitsCollider(e.x, e.z, target.x, target.z, 0.2, colliders, true);
          if (!blockedByTall) {
            e.attackCooldown = 2.6;
            state.fireballs.push({
              id: state.nextEntityId++,
              startX: e.x,
              startZ: e.z,
              targetX: target.x + target.vx * 0.25,
              targetZ: target.z + target.vz * 0.25,
              radius: 1.85,
              damage: e.damage,
              elapsed: 0,
              telegraphDuration: 0.75,
              flightDuration: 0.45,
              fromBoss: false,
            });
          }
        }
      } else {
        steerX = dirX * e.speed;
        steerZ = dirZ * e.speed;
        e.yaw = Math.atan2(dirX, dirZ);
      }
    }

    // Soft enemy-enemy separation via spatial grid
    let sepX = 0;
    let sepZ = 0;
    const closePeers = enemyGrid.query(e.x, e.z, e.radius * 2.4, scratchNeighbors);
    for (let j = 0; j < closePeers.length; j++) {
      const other = closePeers[j]!;
      if (other.id === e.id || other.hp <= 0) continue;
      const dx = e.x - other.x;
      const dz = e.z - other.z;
      const minSep = e.radius + other.radius;
      const dSq = dx * dx + dz * dz;
      if (dSq > 1e-6 && dSq < minSep * minSep) {
        const d = Math.sqrt(dSq);
        const push = (minSep - d) * 3.8;
        sepX += (dx / d) * push;
        sepZ += (dz / d) * push;
      }
    }

    e.vx = steerX + sepX + e.knockVx;
    e.vz = steerZ + sepZ + e.knockVz;

    const moved = moveCircleSubstepped(e.x, e.z, e.vx * dt, e.vz * dt, e.radius, colliders, e.ignoreLow);
    e.x = moved.x;
    e.z = moved.z;

    // Contact damage against alive players
    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p || p.status !== "alive") continue;
      const contactDist = e.radius + PLAYER_RADIUS - 0.08;
      const dx = p.x - e.x;
      const dz = p.z - e.z;
      if (dx * dx + dz * dz <= contactDist * contactDist) {
        damagePlayer(state, p, e.damage, events);
      }
    }
  }

  // 7. Update XP / gold drops & magnet collection
  for (let i = state.drops.length - 1; i >= 0; i--) {
    const drop = state.drops[i]!;
    drop.age += dt;
    if (drop.age > 45) {
      state.drops.splice(i, 1);
      continue;
    }
    let collector: PlayerState | null = null;
    let bestDist = Infinity;
    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p || p.status !== "alive") continue;
      const stats = computePlayerStats(p.items, state.teamLevel);
      const d = Math.hypot(p.x - drop.x, p.z - drop.z);
      if (d <= stats.magnetRadius && d < bestDist) {
        bestDist = d;
        collector = p;
      }
    }
    if (collector) {
      const pull = 16 + (1 - Math.min(1, bestDist / 8)) * 12;
      const dx = collector.x - drop.x;
      const dz = collector.z - drop.z;
      const d = Math.hypot(dx, dz) || 1;
      drop.x += (dx / d) * Math.min(d, pull * dt);
      drop.z += (dz / d) * Math.min(d, pull * dt);
      if (d <= 0.95) {
        if (drop.kind === "xp") {
          awardTeamXp(state, drop.value, events);
        } else {
          collector.gold += drop.value;
          events.push({ kind: "sfx", sound: "coin", x: collector.x, z: collector.z });
        }
        state.drops.splice(i, 1);
      }
    }
  }

  // 8. Teleporter charge & Victory condition
  if (state.teleporter.activated && state.phase === "playing") {
    if (
      !state.teleporter.bossDefeated &&
      state.teleporter.bossId !== null &&
      !state.enemies.some((e) => e.id === state.teleporter.bossId && e.hp > 0)
    ) {
      state.teleporter.bossDefeated = true;
    }
    let playersInside = 0;
    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p || p.status !== "alive") continue;
      if (Math.hypot(p.x - state.teleporter.x, p.z - state.teleporter.z) <= state.teleporter.chargeRadius) {
        playersInside += 1;
      }
    }
    if (playersInside > 0 && state.teleporter.charge < 1) {
      const speedBonus = 1 + 0.15 * (playersInside - 1);
      state.teleporter.charge = Math.min(1, state.teleporter.charge + (dt * speedBonus) / TELEPORTER_CHARGE_DURATION);
    }
    if (state.teleporter.bossDefeated && state.teleporter.charge >= 1) {
      state.phase = "victory";
      events.push({ kind: "sfx", sound: "win" });
      events.push({ kind: "toast", message: "VICTORIE! Ai cucerit Politicians Heaven!", accent: "#ffd166" });
    }
  }

  return events;
}
