import { CHARACTERS } from "./characters";
import { SpatialHashGrid, moveCircleSubstepped, resolveCircleWorld, segmentHitsCollider } from "./collision";
import {
  ENEMY_ARCHETYPES,
  HANDCUFF_FUSE_DURATION,
  MAX_LIVE_ENEMIES,
  getCoopMultipliers,
  getDifficultyTier,
  getStageConfig,
  getStageMultipliers,
  isBossKind,
  pickEnemyKind,
  pickSpawnPosition,
} from "./director";
import {
  ITEM_MAP,
  MAX_ITEM_LEVEL,
  computePlayerStats,
  emptyItemBag,
  isChoiceEligible,
  rollSingleChoice,
  rollUpgradeChoices,
} from "./items";
import { SYNERGY_MAP, hasSynergy } from "./synergies";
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
  UpgradeChoice,
} from "./types";
import { chunkKey, generateChunk, getTeleporterChunkCoord, getTeleporterWorldPos, worldToChunk } from "./worldGen";
import { spawnGroundZone, tickGroundZones } from "./zones";

export const PLAYER_RADIUS = 0.72;
// Dark Souls / Elden Ring style dodge roll: snappy distance, full i-frames across roll + grace
export const DASH_SPEED = 19.5;
export const DASH_DURATION = 0.32;
const DASH_INVULN = 0.42;
const HIT_INVULN = 0.45;
const REVIVE_RADIUS = 3.0;
export const REVIVE_DURATION = 3.0;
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
  const playerCount = Math.max(1, state.worldPlayerCount);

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
          for (const den of bp.bearDens) {
            if (state.clearedBearDenIds[den.id]) continue;
            if (state.enemies.some((e) => e.denId === den.id && e.hp > 0)) continue;
            const bear = spawnEnemy(state, "bear", den.x, den.z);
            bear.territorialState = "idle";
            bear.spawnX = den.x;
            bear.spawnZ = den.z;
            bear.homeX = den.homeX;
            bear.homeZ = den.homeZ;
            bear.denId = den.id;
            bear.denChunkKey = bp.key;
            bear.yaw = Math.atan2(den.homeX - den.x, den.homeZ - den.z);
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
      for (let i = state.enemies.length - 1; i >= 0; i--) {
        const e = state.enemies[i]!;
        if (e.kind === "bear" && e.territorialState === "idle" && e.denChunkKey === key) {
          state.enemies.splice(i, 1);
        }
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
    worldPlayerCount: Math.max(1, playerOrder.length),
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
    sweepBeams: [],
    tornadoes: [],
    briefcases: [],
    mortars: [],
    groundZones: [],
    drops: [],
    activeChunks: {},
    chests: {},
    openedChestIds: {},
    clearedBearDenIds: {},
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

function refreshStalePending(state: RunState, player: PlayerState): void {
  if (player.pendingLevelUps.length === 0) return;
  const head = player.pendingLevelUps[0]!;
  if (head.some((c) => !isChoiceEligible(player, c))) {
    player.pendingLevelUps[0] = rollUpgradeChoices(() => nextRand(state), player);
  }
}

export function grantChoice(state: RunState, player: PlayerState, choice: UpgradeChoice, events?: SimEvent[]): void {
  if (choice.kind === "reserve") {
    player.bonusMaxHp += 5;
    const stats = computePlayerStats(player.items, state.teamLevel, player.characterId);
    player.maxHp = stats.maxHp + player.bonusMaxHp;
    player.hp = Math.min(player.maxHp, player.hp + 40);
    player.gold += 35;
    events?.push({ kind: "sfx", sound: "heal", x: player.x, z: player.z });
    events?.push({
      kind: "toast",
      playerId: player.id,
      message: "Fond de Rezervă: +40 HP, +5 HP max, +35 aur",
      accent: "#ffd166",
    });
    return;
  }

  if (choice.kind === "synergy") {
    if (!player.synergies.includes(choice.synergyId)) {
      player.synergies.push(choice.synergyId);
      const syn = SYNERGY_MAP[choice.synergyId];
      events?.push({ kind: "sfx", sound: "win", x: player.x, z: player.z });
      events?.push({
        kind: "toast",
        playerId: player.id,
        message: `DUO DEBLOCAT: ${syn.icon} ${syn.name}!`,
        accent: syn.accent,
      });
      refreshStalePending(state, player);
    }
    return;
  }

  const itemId: ItemId = choice.itemId;
  const nextLv = Math.min(MAX_ITEM_LEVEL, (player.items[itemId] ?? 0) + 1);
  player.items[itemId] = nextLv;
  const stats = computePlayerStats(player.items, state.teamLevel, player.characterId);
  player.maxHp = stats.maxHp + player.bonusMaxHp;
  if (itemId === "vitalitate") {
    player.hp = nextLv >= MAX_ITEM_LEVEL ? player.maxHp : Math.min(player.maxHp, player.hp + 25);
    events?.push({ kind: "sfx", sound: "heal", x: player.x, z: player.z });
  }
  if (events) {
    const def = ITEM_MAP[itemId];
    events.push({
      kind: "toast",
      playerId: player.id,
      message: `+1 ${def.name} (Lv ${nextLv}${nextLv >= MAX_ITEM_LEVEL ? " MAX" : ""})`,
      accent: def.accent,
    });
  }
  refreshStalePending(state, player);
}

export function chooseUpgrade(state: RunState, playerId: string, cardIndex: 0 | 1 | 2): boolean {
  const player = state.players[playerId];
  if (!player || player.pendingLevelUps.length === 0) return false;
  const choices = player.pendingLevelUps[0]!;
  const choice = choices[cardIndex];
  if (!choice || !isChoiceEligible(player, choice)) return false;
  player.pendingLevelUps.shift();
  grantChoice(state, player, choice);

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
  const stageMult = getStageMultipliers(state.stage);
  const timeScale = kind === "bear" ? 1 : diff.hpScale;
  const maxHp = Math.round(arch.baseHp * timeScale * hpMult * stageMult.hpMult);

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
    damage: Math.round(arch.damage * stageMult.dmgMult),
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
    attackCooldown: kind === "cameraman" ? 1.4 : kind === "paparazzi" ? 1.0 : kind === "editor" ? 1.6 : isBossKind(kind) ? 1.8 : kind === "bear" ? 0 : 0.8,
    fuseTimer: 0,
    fuseDuration: HANDCUFF_FUSE_DURATION,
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
  if (state.phase === "victory" || state.phase === "defeat" || state.phase === "stageclear") return;
  if (state.playerOrder.length === 0) {
    state.phase = "defeat";
    return;
  }
  const anyAlive = state.playerOrder.some((pid) => state.players[pid]?.status === "alive");
  if (!anyAlive) state.phase = "defeat";
}

function damagePlayer(state: RunState, player: PlayerState, amount: number, events: SimEvent[]): void {
  if (player.status !== "alive" || player.invulnTimer > 0) return;
  const dmg = Math.max(1, Math.round(amount * CHARACTERS[player.characterId].damageTakenMult));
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
  if (enemy.hp <= 0 || enemy.phaseTransitionTimer > 0) return;
  const dmg = Math.max(1, Math.round(amount));
  enemy.hp -= dmg;
  enemy.hitFlashTimer = 0.14;
  events.push({ kind: "damageNumber", x: enemy.x, z: enemy.z, amount: dmg, crit });
  if (enemy.hp > 0 && enemy.kind === "bear" && enemy.territorialState === "idle") {
    const homeX = enemy.homeX ?? enemy.x;
    const homeZ = enemy.homeZ ?? enemy.z;
    const anyInTerritory = state.playerOrder.some((pid) => {
      const p = state.players[pid];
      return Boolean(p && p.status === "alive" && Math.hypot(p.x - homeX, p.z - homeZ) <= 25);
    });
    if (anyInTerritory) {
      enemy.territorialState = "aggro";
      enemy.calloutTimer = 1.4;
      events.push({ kind: "sfx", sound: "bearRoar", x: enemy.x, z: enemy.z });
      events.push({ kind: "shockwave", x: enemy.x, z: enemy.z, radius: 3.0, color: "#ff9248" });
    }
  }
  if (enemy.kind === "iliescu" && enemy.bossPhase === 1 && enemy.hp <= enemy.maxHp * 0.5) {
    const { dmgMult } = getStageMultipliers(state.stage);
    enemy.bossPhase = 2;
    enemy.hp = Math.max(1, enemy.hp);
    enemy.damage = Math.round(36 * dmgMult);
    enemy.phaseTransitionTimer = 1.2;
    enemy.calloutTimer = 2.6;
    enemy.bossPatternIndex = 0;
    enemy.bossChargeTelegraph = 0;
    enemy.bossChargeTimer = 0;
    enemy.bossPhaseTimer = 0.8;
    events.push({ kind: "sfx", sound: "iliescu", x: enemy.x, z: enemy.z });
    events.push({ kind: "sfx", sound: "boom", x: enemy.x, z: enemy.z });
    events.push({ kind: "shockwave", x: enemy.x, z: enemy.z, radius: 12, color: "#ff3b30" });
    events.push({ kind: "burst", x: enemy.x, z: enemy.z, color: "#ffd166", count: 22, scale: 1.5 });
    events.push({ kind: "shake", intensity: 1.0 });
    events.push({ kind: "toast", message: "Ion Iliescu: «Timpul este al meu!»", accent: "#ff4d4d" });
    const activeCols: Collider[] = [];
    for (const k of Object.keys(state.activeChunks)) {
      activeCols.push(...state.activeChunks[k]!.colliders);
    }
    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p || p.status !== "alive") continue;
      const dx = p.x - enemy.x;
      const dz = p.z - enemy.z;
      const d = Math.hypot(dx, dz);
      if (d < 14) {
        const nx = d > 1e-4 ? dx / d : 1;
        const nz = d > 1e-4 ? dz / d : 0;
        const pushed = moveCircleSubstepped(p.x, p.z, nx * 3.5, nz * 3.5, PLAYER_RADIUS, activeCols, false);
        p.x = pushed.x;
        p.z = pushed.z;
      }
    }
    return;
  }
  if (enemy.hp <= 0) {
    handleEnemyDeath(state, enemy, ownerId, events);
  }
}

function handleEnemyDeath(state: RunState, enemy: EnemyState, ownerId: string | null, events: SimEvent[]): void {
  state.totalKills += 1;
  if (ownerId && state.players[ownerId]) {
    const killer = state.players[ownerId]!;
    killer.kills += 1;
    if (killer.status === "alive" && hasSynergy(killer.synergies, "scutul_privilegiatilor")) {
      const kStats = computePlayerStats(killer.items, state.teamLevel, killer.characterId);
      const inAura =
        enemy.corruptedTimer > 0 ||
        (kStats.coruptiaRadius > 0 && Math.hypot(enemy.x - killer.x, enemy.z - killer.z) <= kStats.coruptiaRadius * 1.18 + enemy.radius);
      if (inAura && killer.coruptiaHealBudget > 0 && killer.hp < killer.maxHp) {
        const heal = Math.min(2, killer.coruptiaHealBudget);
        killer.coruptiaHealBudget -= heal;
        killer.hp = Math.min(killer.maxHp, killer.hp + heal);
      }
    }
  }

  // Team-fair gold bounty to every alive player (RoR2 style)
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (p && p.status === "alive") {
      p.gold += Math.round(enemy.goldValue * CHARACTERS[p.characterId].goldMult);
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
    // Directly merge XP into nearest/latest XP crystal so XP is never lost even if a heal orb sits at the tail
    for (let k = state.drops.length - 1; k >= 0; k--) {
      if (state.drops[k]!.kind === "xp") {
        state.drops[k]!.value += enemy.xpValue;
        break;
      }
    }
  }

  // Territorial bear defeat: mark den cleared & drop a guaranteed collectible heal orb (+15 HP)
  if (enemy.kind === "bear") {
    if (enemy.denId) state.clearedBearDenIds[enemy.denId] = true;
    state.drops.push({
      id: state.nextEntityId++,
      kind: "heal",
      x: enemy.x,
      z: enemy.z,
      value: 15,
      age: 0,
    });
  }

  events.push({
    kind: "burst",
    x: enemy.x,
    z: enemy.z,
    color:
      enemy.kind === "anchor" || enemy.kind === "justiceBoss"
        ? "#8fd3ff"
        : enemy.kind === "paparazzi" || enemy.kind === "iliescu" || enemy.kind === "handcuff"
          ? "#f1c232"
          : enemy.kind === "cameraman" || enemy.kind === "mediaBoss" || enemy.kind === "editor"
            ? "#ff7a2f"
            : enemy.kind === "bear"
              ? "#9c6239"
              : "#d4b483",
    count: isBossKind(enemy.kind) ? 28 : enemy.kind === "editor" ? 16 : 7,
    scale: enemy.scale,
  });

  if (enemy.kind === "editor") {
    events.push({ kind: "sfx", sound: "score", x: enemy.x, z: enemy.z });
    events.push({ kind: "toast", message: "Redactor-Șef învins! +1 item bonus pentru echipă!", accent: "#ffd166" });
    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p) continue;
      const picked = rollSingleChoice(() => nextRand(state), p);
      grantChoice(state, p, picked, events);
    }
  }

  if (isBossKind(enemy.kind) || enemy.id === state.teleporter.bossId) {
    state.teleporter.bossDefeated = true;
    const bossName = ENEMY_ARCHETYPES[enemy.kind].name;
    events.push({ kind: "sfx", sound: "boom", x: enemy.x, z: enemy.z });
    events.push({ kind: "shake", intensity: 0.9 });
    events.push({
      kind: "toast",
      message:
        state.teleporter.charge >= 1
          ? `${bossName} a fost învins!`
          : `${bossName} a fost învins! Încarcă Teleporterul la 100%!`,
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
      const choices = rollUpgradeChoices(() => nextRand(state), p);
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
    if (e.hp <= 0 || e.territorialState === "idle") continue;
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

  // Spawn stage-appropriate Boss near the Teleporter edge
  const stageCfg = getStageConfig(state.stage);
  const bossPos = resolveCircleWorld(tp.x + 8.5, tp.z - 8.5, 1.4, colliders, true);
  const boss = spawnEnemy(state, stageCfg.bossKind, bossPos.x, bossPos.z);
  if (stageCfg.bossKind === "iliescu") boss.calloutTimer = 2.4;
  tp.bossId = boss.id;
  const bossName = ENEMY_ARCHETYPES[stageCfg.bossKind].name;

  events.push({ kind: "bossSpawned", x: boss.x, z: boss.z });
  events.push({ kind: "sfx", sound: stageCfg.bossKind === "iliescu" ? "iliescu" : "boom", x: boss.x, z: boss.z });
  events.push({ kind: "shake", intensity: 0.85 });
  events.push({
    kind: "toast",
    message: warpedAny
      ? `Teleporter activat — echipa adunată! ${bossName} a sosit!`
      : `Teleporter activat! Învinge ${bossName} și încarcă domul!`,
    accent: stageCfg.bossKind === "justiceBoss" ? "#7ef9ff" : "#ff6b35",
  });
}

function updatePlayerBriefcases(state: RunState, player: PlayerState, dt: number, events: SimEvent[]): void {
  const stats = computePlayerStats(player.items, state.teamLevel, player.characterId);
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
    b.angle += dt * stats.valizaSpinSpeed;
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
        // Duo: Cont Offshore (valiza + bancomat) -> launch homing coin on hit
        if (hasSynergy(player.synergies, "cont_offshore") && player.offshoreCooldown <= 0) {
          player.offshoreCooldown = 0.35;
          let nextTarget: EnemyState | null = null;
          let bestD = 22 * 22;
          for (let k = 0; k < state.enemies.length; k++) {
            const cand = state.enemies[k]!;
            if (cand.hp <= 0 || cand.id === e.id || cand.territorialState === "idle") continue;
            const dSq = (cand.x - b.x) ** 2 + (cand.z - b.z) ** 2;
            if (dSq < bestD) {
              bestD = dSq;
              nextTarget = cand;
            }
          }
          const ang = nextTarget ? Math.atan2(nextTarget.x - b.x, nextTarget.z - b.z) : b.angle;
          state.projectiles.push({
            id: state.nextEntityId++,
            ownerId: player.id,
            kind: "coin",
            x: b.x,
            z: b.z,
            vx: Math.sin(ang) * 24,
            vz: Math.cos(ang) * 24,
            damage: (stats.bancomatDamage > 0 ? stats.bancomatDamage : stats.valizaDamage) * 0.9,
            radius: 0.3,
            life: 0,
            maxLife: 1.4,
            pierceLeft: 0,
            hitEnemyIds: nextTarget ? [e.id] : [],
            explosiveRadius: 0,
            explosiveDamage: 0,
            homingTurnRate: 6.5,
            knockback: 0,
          });
        }
      }
    }
  }
}

function updatePlayerTornadoes(state: RunState, player: PlayerState, dt: number, events: SimEvent[]): void {
  const stats = computePlayerStats(player.items, state.teamLevel, player.characterId);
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
      const nearby = enemyGrid.query(t.x, t.z, stats.tornadoRadius, scratchNeighbors);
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

  // Duo: Furtună Electorală (tornada + fluturi) -> every 2.6 s release 2 butterflies per tornado
  if (hasSynergy(player.synergies, "furtuna_electorala") && player.furtunaCooldown <= 0 && owned.length > 0) {
    player.furtunaCooldown = 2.6;
    const dmg = (stats.fluturiDamage > 0 ? stats.fluturiDamage : stats.tornadoDamage) * 0.85;
    for (let i = 0; i < owned.length; i++) {
      const t = owned[i]!;
      for (let k = 0; k < 2; k++) {
        const ang = t.angle + k * Math.PI + state.elapsed;
        state.projectiles.push({
          id: state.nextEntityId++,
          ownerId: player.id,
          kind: "butterfly",
          x: t.x,
          z: t.z,
          vx: Math.cos(ang) * 16,
          vz: Math.sin(ang) * 16,
          damage: dmg,
          radius: 0.35,
          life: 0,
          maxLife: 2.4,
          pierceLeft: 0,
          hitEnemyIds: [],
          explosiveRadius: 0,
          explosiveDamage: 0,
          homingTurnRate: 8.5,
          knockback: 0,
        });
      }
    }
  }
}

export function advanceStage(state: RunState): SimEvent[] {
  if (state.phase !== "stageclear" && state.phase !== "victory") return [];
  state.stage += 1;
  state.seed = normalizeSeed(`${state.baseSeedLabel}:s${state.stage}`);
  const tpCoord = getTeleporterChunkCoord(state.seed);
  const tpPos = getTeleporterWorldPos(state.seed);

  state.enemies = [];
  state.projectiles = [];
  state.fireballs = [];
  state.sweepBeams = [];
  state.mortars = [];
  state.groundZones = [];
  state.drops = [];
  state.tornadoes = [];
  state.briefcases = [];
  state.activeChunks = {};
  state.chests = {};
  state.openedChestIds = {};
  state.clearedBearDenIds = {};
  state.teleporter = {
    x: tpPos.x,
    z: tpPos.z,
    cx: tpCoord.cx,
    cz: tpCoord.cz,
    activated: false,
    charge: 0,
    bossId: null,
    bossDefeated: false,
    chargeRadius: TELEPORTER_CHARGE_RADIUS,
  };
  state.spawnAccumulator = 0.6;
  state.nextEliteAtSec = state.elapsed + 120;

  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p) continue;
    const angle = (p.slot * Math.PI) / 2;
    const offset = p.slot === 0 ? 0 : 2.0;
    const stats = computePlayerStats(p.items, state.teamLevel, p.characterId);
    p.x = Math.cos(angle) * offset;
    p.z = Math.sin(angle) * offset;
    p.vx = 0;
    p.vz = 0;
    p.maxHp = stats.maxHp + p.bonusMaxHp;
    p.hp = p.maxHp;
    p.status = "alive";
    p.reviveProgress = 0;
    p.invulnTimer = 2.0;
    p.slowTimer = 0;
    p.slowFactor = 0;
    p.dashTimer = 0;
    p.gold += 40;
    p.pendingLevelUps.push(rollUpgradeChoices(() => nextRand(state), p));
  }

  syncActiveChunks(state);
  state.phase = state.config.pauseOnLevelUp ? "levelup" : "playing";

  const cfg = getStageConfig(state.stage);
  return [
    {
      kind: "toast",
      message: state.stage > 3 ? `LOOP · Etapa ${state.stage} — ${cfg.name}! (+40 aur & upgrade)` : `Etapa ${state.stage}/3 — ${cfg.name}! (+40 aur & upgrade)`,
      accent: "#ffd166",
    },
  ];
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

    const stats = computePlayerStats(p.items, state.teamLevel, p.characterId);
    p.maxHp = stats.maxHp + p.bonusMaxHp;

    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.megaphoneCooldown = Math.max(0, p.megaphoneCooldown - dt);
    p.megaphoneAnimTimer = Math.max(0, p.megaphoneAnimTimer - dt);
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.hitFlashTimer = Math.max(0, p.hitFlashTimer - dt);
    p.slowTimer = Math.max(0, p.slowTimer - dt);
    if (p.slowTimer === 0) p.slowFactor = 0;
    p.coruptiaHealBudget = Math.min(6, p.coruptiaHealBudget + 6 * dt);
    p.mitaCooldown = Math.max(0, p.mitaCooldown - dt);
    p.offshoreCooldown = Math.max(0, p.offshoreCooldown - dt);
    p.furtunaCooldown = Math.max(0, p.furtunaCooldown - dt);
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
      p.invulnTimer = Math.max(p.invulnTimer, DASH_INVULN + stats.dodgeInvulnBonus);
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
      const slowMult = p.slowTimer > 0 ? Math.max(0.3, 1 - p.slowFactor) : 1;
      p.vx = mx * stats.moveSpeed * slowMult;
      p.vz = mz * stats.moveSpeed * slowMult;
    }

    const moved = moveCircleSubstepped(p.x, p.z, p.vx * dt, p.vz * dt, PLAYER_RADIUS, colliders, false);
    p.x = moved.x;
    p.z = moved.z;

    // Primary fire (character-specific)
    if (inp?.fire && p.fireCooldown <= 0) {
      const prim = CHARACTERS[p.characterId].primary;
      const projSpeed = prim.speed * stats.projectileSpeedMult;
      p.fireCooldown = 1 / stats.primaryRate;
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
          kind: prim.kind,
          x: p.x + dirX * 0.85,
          z: p.z + dirZ * 0.85,
          vx: dirX * projSpeed,
          vz: dirZ * projSpeed,
          damage: stats.primaryDamage,
          radius: prim.radius,
          life: 0,
          maxLife: prim.range / projSpeed,
          pierceLeft: stats.pierce,
          hitEnemyIds: [],
          explosiveRadius: stats.explosiveRadius,
          explosiveDamage: stats.primaryDamage * stats.explosiveDamageRatio,
          explosiveKnockback: stats.explosiveKnockback,
          homingTurnRate: 0,
          knockback: prim.knockback,
          stunDuration: prim.stun,
          splashRadius: prim.splashRadius,
          splashRatio: prim.splashRatio,
        });
      }
      events.push({ kind: "sfx", sound: prim.kind === "cross" ? "holy" : "nerf", x: p.x, z: p.z });
    }

    // Character-specific Active Special (RMB / E; keeps megaphone* field names)
    if (inp?.megaphone && p.megaphoneCooldown <= 0) {
      const spec = CHARACTERS[p.characterId].special;
      p.megaphoneCooldown = stats.specialCooldown;
      p.megaphoneAnimTimer = 0.95;
      events.push({ kind: "sfx", sound: spec.sound, x: p.x, z: p.z });
      events.push({ kind: "shake", intensity: 0.45 });

      const healAllies = (radius: number, amount: number): void => {
        if (amount <= 0) return;
        let healedAny = false;
        for (const aid of state.playerOrder) {
          const ally = state.players[aid];
          if (!ally || ally.status !== "alive") continue;
          if (Math.hypot(ally.x - p.x, ally.z - p.z) <= radius && ally.hp < ally.maxHp) {
            ally.hp = Math.min(ally.maxHp, ally.hp + amount);
            healedAny = true;
          }
        }
        if (healedAny) events.push({ kind: "sfx", sound: "heal", x: p.x, z: p.z });
      };

      if (spec.kind === "wave") {
        events.push({ kind: "shockwave", x: p.x, z: p.z, radius: stats.specialRadius, color: "#ff5a36" });
        healAllies(stats.specialRadius, spec.heal * stats.specialHealMult);
        const hitList = enemyGrid.query(p.x, p.z, stats.specialRadius + 1.4, scratchNeighbors);
        for (let i = 0; i < hitList.length; i++) {
          const e = hitList[i]!;
          if (e.hp <= 0) continue;
          const dx = e.x - p.x;
          const dz = e.z - p.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= stats.specialRadius + e.radius) {
            damageEnemy(state, e, stats.specialDamage, p.id, events, true);
            const nx = dist > 1e-4 ? dx / dist : Math.sin(p.yaw);
            const nz = dist > 1e-4 ? dz / dist : Math.cos(p.yaw);
            const resist = 1 - e.knockbackResist;
            e.knockVx += nx * spec.knockback * resist;
            e.knockVz += nz * spec.knockback * resist;
            e.stunTimer = Math.max(e.stunTimer, isBossKind(e.kind) ? 0.25 : spec.stun * stats.specialStunMult);
          }
        }
      } else if (spec.kind === "cone") {
        const halfAngle = spec.angleRad * 0.5;
        const cosHalf = Math.cos(halfAngle);
        const fx = Math.sin(p.yaw);
        const fz = Math.cos(p.yaw);
        events.push({ kind: "cone", x: p.x, z: p.z, yaw: p.yaw, angleRad: spec.angleRad, radius: stats.specialRadius, color: "#ff4d5a" });
        const hitList = enemyGrid.query(p.x, p.z, stats.specialRadius + 1.5, scratchNeighbors);
        for (let i = 0; i < hitList.length; i++) {
          const e = hitList[i]!;
          if (e.hp <= 0) continue;
          const dx = e.x - p.x;
          const dz = e.z - p.z;
          const dist = Math.hypot(dx, dz);
          if (dist > stats.specialRadius + e.radius) continue;
          const nx = dist > 1e-4 ? dx / dist : fx;
          const nz = dist > 1e-4 ? dz / dist : fz;
          if (dist > e.radius && nx * fx + nz * fz < cosHalf) continue;
          damageEnemy(state, e, stats.specialDamage, p.id, events, true);
          const resist = 1 - e.knockbackResist;
          e.knockVx += nx * spec.knockback * resist;
          e.knockVz += nz * spec.knockback * resist;
          e.stunTimer = Math.max(e.stunTimer, isBossKind(e.kind) ? 0.25 : spec.stun * stats.specialStunMult);
        }
      } else if (spec.kind === "holy") {
        events.push({ kind: "shockwave", x: p.x, z: p.z, radius: stats.specialRadius, color: "#ffe97a" });
        events.push({ kind: "beam", x: p.x, z: p.z, color: "#fff2a8" });
        healAllies(stats.specialRadius, spec.heal * stats.specialHealMult);
        // Pull nearby XP drops within 16 u straight into collection range
        for (let i = 0; i < state.drops.length; i++) {
          const d = state.drops[i]!;
          if (d.kind !== "xp") continue;
          if (Math.hypot(d.x - p.x, d.z - p.z) <= 16) {
            d.x = p.x + (d.x - p.x) * 0.04;
            d.z = p.z + (d.z - p.z) * 0.04;
          }
        }
        const hitList = enemyGrid.query(p.x, p.z, stats.specialRadius + 1.4, scratchNeighbors);
        for (let i = 0; i < hitList.length; i++) {
          const e = hitList[i]!;
          if (e.hp <= 0) continue;
          const dx = e.x - p.x;
          const dz = e.z - p.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= stats.specialRadius + e.radius) {
            damageEnemy(state, e, stats.specialDamage, p.id, events, true);
            const nx = dist > 1e-4 ? dx / dist : Math.sin(p.yaw);
            const nz = dist > 1e-4 ? dz / dist : Math.cos(p.yaw);
            const resist = 1 - e.knockbackResist;
            e.knockVx += nx * spec.knockback * resist;
            e.knockVz += nz * spec.knockback * resist;
          }
        }
        spawnGroundZone(state, {
          ownerId: p.id,
          kind: "holy",
          x: p.x,
          z: p.z,
          radius: 6.2 * stats.specialRadiusMult,
          duration: 4.0,
          tickInterval: 0.5,
          damagePerTick: 16 * stats.specialDmgMult,
          slowFactor: 0,
          healPerTick: 3 * stats.specialHealMult,
        });
      } else if (spec.kind === "whiskey") {
        const rawDx = (inp.aimX ?? p.x + Math.sin(p.yaw) * 8) - p.x;
        const rawDz = (inp.aimZ ?? p.z + Math.cos(p.yaw) * 8) - p.z;
        const rawDist = Math.hypot(rawDx, rawDz);
        const clamped = Math.max(3, Math.min(18, rawDist || 8));
        const ux = rawDist > 1e-4 ? rawDx / rawDist : Math.sin(p.yaw);
        const uz = rawDist > 1e-4 ? rawDz / rawDist : Math.cos(p.yaw);
        state.mortars.push({
          id: state.nextEntityId++,
          ownerId: p.id,
          kind: "whiskey",
          startX: p.x,
          startZ: p.z,
          targetX: p.x + ux * clamped,
          targetZ: p.z + uz * clamped,
          radius: 4.4 * stats.specialRadiusMult,
          damage: stats.specialDamage,
          elapsed: 0,
          flightDuration: 0.52,
        });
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
      p.ordonantaCastCount += 1;
      // Duo: Breaking News de Noapte (ordonanta + microfon) -> every 3rd cast triggers 2 sky beams
      if (hasSynergy(p.synergies, "breaking_news") && p.ordonantaCastCount % 3 === 0) {
        const cands = state.enemies
          .filter((e) => e.hp > 0 && e.territorialState !== "idle" && Math.hypot(e.x - p.x, e.z - p.z) <= 18)
          .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
        const beamDmg = (stats.microfonDamage > 0 ? stats.microfonDamage : stats.ordonantaDamage) * 0.8;
        for (let i = 0; i < Math.min(2, cands.length); i++) {
          const t = cands[i]!;
          damageEnemy(state, t, beamDmg, p.id, events, true);
          t.stunTimer = Math.max(t.stunTimer, isBossKind(t.kind) ? 0.15 : 0.5);
          events.push({ kind: "beam", x: t.x, z: t.z, color: "#ff70d9" });
        }
      }
    }

    // Orbital 2: Valiza cu Bani (tight rotating briefcases)
    if (stats.valizaCount > 0) {
      updatePlayerBriefcases(state, p, dt, events);
    }

    // Auto-aim 1: Microfonul de Presă (instant sky beam strike on nearest enemies + mini stun)
    if (stats.microfonInterval > 0 && p.microfonCooldown <= 0) {
      const candidates = state.enemies
        .filter((e) => e.hp > 0 && e.territorialState !== "idle" && Math.hypot(e.x - p.x, e.z - p.z) <= 19)
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      if (candidates.length > 0) {
        p.microfonCooldown = stats.microfonInterval;
        const strikeCount = Math.min(stats.microfonTargets, candidates.length);
        for (let i = 0; i < strikeCount; i++) {
          const target = candidates[i]!;
          damageEnemy(state, target, stats.microfonDamage, p.id, events, true);
          target.stunTimer = Math.max(target.stunTimer, isBossKind(target.kind) ? 0.1 : stats.microfonStun);
          events.push({ kind: "beam", x: target.x, z: target.z, color: "#ff66c4" });
          events.push({ kind: "shockwave", x: target.x, z: target.z, radius: 1.5, color: "#ffd166" });
        }
        events.push({ kind: "sfx", sound: "score", x: p.x, z: p.z });
      }
    }

    // Auto-aim 2: Sarma de Protocol (parabolic mortar AoE onto nearest enemies)
    if (stats.sarmaInterval > 0 && p.sarmaCooldown <= 0) {
      const candidates = state.enemies
        .filter((e) => e.hp > 0 && e.territorialState !== "idle" && Math.hypot(e.x - p.x, e.z - p.z) <= 22)
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      if (candidates.length > 0) {
        p.sarmaCooldown = stats.sarmaInterval;
        const hasBanchet = hasSynergy(p.synergies, "banchet_de_criza");
        const sarmaRadius = hasBanchet ? stats.sarmaRadius * 1.35 : stats.sarmaRadius;
        for (let i = 0; i < stats.sarmaCount; i++) {
          const target = candidates[i % candidates.length]!;
          state.mortars.push({
            id: state.nextEntityId++,
            ownerId: p.id,
            kind: "sarma",
            startX: p.x,
            startZ: p.z,
            targetX: target.x + target.vx * 0.35,
            targetZ: target.z + target.vz * 0.35,
            radius: sarmaRadius,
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
      const hasScut = hasSynergy(p.synergies, "scutul_privilegiatilor");
      const auraRadius = hasScut ? stats.coruptiaRadius * 1.18 : stats.coruptiaRadius;
      const auraDmg = hasScut && p.hp > p.maxHp * 0.75 ? stats.coruptiaDamage * 1.25 : stats.coruptiaDamage;
      const nearby = enemyGrid.query(p.x, p.z, auraRadius + 1.5, scratchNeighbors);
      for (let i = 0; i < nearby.length; i++) {
        const e = nearby[i]!;
        if (e.hp <= 0) continue;
        const dx = e.x - p.x;
        const dz = e.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= auraRadius + e.radius) {
          e.corruptedTimer = Math.max(e.corruptedTimer, 0.6);
          damageEnemy(state, e, auraDmg, p.id, events);
          const nx = dist > 1e-4 ? dx / dist : 1;
          const nz = dist > 1e-4 ? dz / dist : 0;
          const resist = 1 - e.knockbackResist;
          e.knockVx += nx * stats.coruptiaKnockback * resist;
          e.knockVz += nz * stats.coruptiaKnockback * resist;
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
              const picked = rollSingleChoice(() => nextRand(state), p);
              grantChoice(state, p, picked, events);
              if (picked.kind === "item") {
                events.push({ kind: "chestOpened", chestId: chest.id, playerId: p.id, itemId: picked.itemId });
              }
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
        const wasCorrupted = e.corruptedTimer > 0;
        damageEnemy(state, e, proj.damage, proj.ownerId, events);
        events.push({ kind: "sfx", sound: "hitConfirm", x: e.x, z: e.z });
        // Duo: Mită Sistemică (coruptia + plic) -> toxic cloud on hitting corrupted enemy
        if (proj.kind === "plic") {
          const owner = state.players[proj.ownerId];
          if (owner && hasSynergy(owner.synergies, "mita_sistemica") && owner.mitaCooldown <= 0) {
            const oStats = computePlayerStats(owner.items, state.teamLevel, owner.characterId);
            const auraMult = hasSynergy(owner.synergies, "scutul_privilegiatilor") ? 1.18 : 1;
            const inAura =
              wasCorrupted ||
              (oStats.coruptiaRadius > 0 && Math.hypot(e.x - owner.x, e.z - owner.z) <= oStats.coruptiaRadius * auraMult + e.radius);
            if (inAura) {
              owner.mitaCooldown = 0.4;
              spawnGroundZone(state, {
                ownerId: owner.id,
                kind: "toxic",
                x: e.x,
                z: e.z,
                radius: 2.6,
                duration: 3.0,
                tickInterval: 0.45,
                damagePerTick: 22 * oStats.lvlMult,
                slowFactor: 0,
                healPerTick: 0,
              });
            }
          }
        }
        if (proj.knockback > 0) {
          const speed = Math.hypot(proj.vx, proj.vz) || 1;
          const resist = 1 - e.knockbackResist;
          e.knockVx += (proj.vx / speed) * proj.knockback * resist;
          e.knockVz += (proj.vz / speed) * proj.knockback * resist;
        }

        if (proj.stunDuration && proj.stunDuration > 0 && !isBossKind(e.kind) && e.primaryStunCooldown <= 0) {
          const stunDur = e.kind === "editor" ? 0.1 : proj.stunDuration;
          e.stunTimer = Math.max(e.stunTimer, stunDur);
          e.primaryStunCooldown = 0.9;
        }

        // Explosive & innate Holy mini-splash AoE
        const splashR = Math.max(proj.explosiveRadius, proj.splashRadius ?? 0);
        const splashDmg = proj.explosiveDamage + (proj.splashRatio ? proj.damage * proj.splashRatio : 0);
        if (splashR > 0 && splashDmg > 0) {
          const isExp = proj.explosiveRadius > 0;
          events.push({ kind: "shockwave", x: proj.x, z: proj.z, radius: splashR, color: isExp ? "#ff7a2f" : "#ffe875" });
          if (isExp) events.push({ kind: "sfx", sound: "boom", x: proj.x, z: proj.z });
          const expKb = isExp ? (proj.explosiveKnockback ?? 0) : 0;
          const splashTargets = enemyGrid.query(proj.x, proj.z, splashR + 1.5, []);
          for (let s = 0; s < splashTargets.length; s++) {
            const se = splashTargets[s]!;
            if (se.id === e.id || se.hp <= 0) continue;
            const sdx = se.x - proj.x;
            const sdz = se.z - proj.z;
            const sd = Math.hypot(sdx, sdz);
            if (sd <= splashR + se.radius) {
              damageEnemy(state, se, splashDmg, proj.ownerId, events);
              if (expKb > 0) {
                const inv = sd > 1e-4 ? 1 / sd : 1;
                const resist = 1 - se.knockbackResist;
                se.knockVx += sdx * inv * expKb * resist;
                se.knockVz += sdz * inv * expKb * resist;
              }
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

  // 3b. Update player parabolic mortars (Sarma de Protocol & Băsescu's Două Cuburi whiskey)
  for (let i = state.mortars.length - 1; i >= 0; i--) {
    const m = state.mortars[i]!;
    m.elapsed += dt;
    if (m.elapsed >= m.flightDuration) {
      const isWhiskey = m.kind === "whiskey";
      const owner = state.players[m.ownerId];
      const hasBanchet = !isWhiskey && Boolean(owner && hasSynergy(owner.synergies, "banchet_de_criza"));
      const hitRadius = m.radius;
      events.push({ kind: "shockwave", x: m.targetX, z: m.targetZ, radius: hitRadius, color: isWhiskey ? "#ffc04d" : "#ff9f43" });
      events.push({ kind: "burst", x: m.targetX, z: m.targetZ, color: isWhiskey ? "#9be7ff" : "#ffb84d", count: 14, scale: hasBanchet ? 1.3 : 1.0 });
      events.push({ kind: "sfx", sound: isWhiskey ? "glass" : "boom", x: m.targetX, z: m.targetZ });
      const hits = enemyGrid.query(m.targetX, m.targetZ, hitRadius + 1.5, scratchNeighbors);
      for (let j = 0; j < hits.length; j++) {
        const e = hits[j]!;
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - m.targetX, e.z - m.targetZ) <= hitRadius + e.radius) {
          damageEnemy(state, e, m.damage, m.ownerId, events, true);
          if (isWhiskey && e.hp > 0) {
            e.slowFactor = Math.max(e.slowFactor, 0.55);
            e.slowTimer = Math.max(e.slowTimer, 0.8);
          }
        }
      }
      if (hasBanchet) {
        for (let k = 0; k < 3; k++) {
          const ang = (k * Math.PI * 2) / 3;
          const bx = m.targetX + Math.cos(ang) * 2.2;
          const bz = m.targetZ + Math.sin(ang) * 2.2;
          events.push({ kind: "shockwave", x: bx, z: bz, radius: 2.2, color: "#ff6b35" });
          const sub = enemyGrid.query(bx, bz, 3.8, []);
          for (let j = 0; j < sub.length; j++) {
            const e = sub[j]!;
            if (e.hp > 0 && Math.hypot(e.x - bx, e.z - bz) <= 2.2 + e.radius) {
              damageEnemy(state, e, m.damage * 0.55, m.ownerId, events);
            }
          }
        }
      }
      if (isWhiskey) {
        const dmgMult = owner ? computePlayerStats(owner.items, state.teamLevel, owner.characterId).specialDmgMult : 1;
        spawnGroundZone(state, {
          ownerId: m.ownerId,
          kind: "whiskey",
          x: m.targetX,
          z: m.targetZ,
          radius: m.radius,
          duration: 4.2,
          tickInterval: 0.45,
          damagePerTick: 18 * dmgMult,
          slowFactor: 0.55,
          healPerTick: 0,
        });
      }
      state.mortars.splice(i, 1);
    }
  }

  // 3c. Tick persistent ground zones (whiskey, holy, toxic, hostile temporal)
  let zoneHealed = false;
  tickGroundZones(state, dt, {
    damageEnemy: (e, amount, ownerId) => damageEnemy(state, e, amount, ownerId, events),
    healPlayer: (p, amount) => {
      if (p.hp < p.maxHp) {
        p.hp = Math.min(p.maxHp, p.hp + amount);
        zoneHealed = true;
      }
    },
    damagePlayerTemporal: (p, amount) => {
      // Respects Dodge i-frames (invulnTimer > 0) WITHOUT granting HIT_INVULN so players cannot face-tank boss bursts
      if (p.status !== "alive" || p.invulnTimer > 0) return;
      const dmg = Math.max(1, Math.round(amount * CHARACTERS[p.characterId].damageTakenMult));
      p.hp = Math.max(0, p.hp - dmg);
      p.hitFlashTimer = 0.14;
      events.push({ kind: "damageNumber", x: p.x, z: p.z, amount: dmg, playerHit: true });
      if (p.hp <= 0) {
        p.status = "downed";
        p.reviveProgress = 0;
        if (state.playerOrder.length <= 1) {
          state.phase = "defeat";
        } else {
          events.push({ kind: "toast", message: `${p.name} a căzut! Apropie-te 3s pentru revive.`, accent: "#ff595e" });
          checkTeamDefeat(state);
        }
      }
    },
    slowPlayer: (p, factor, duration) => {
      if (p.status !== "alive" || p.invulnTimer > 0) return;
      p.slowFactor = Math.min(0.5, Math.max(p.slowFactor, factor));
      p.slowTimer = Math.max(p.slowTimer, duration);
    },
  });
  if (zoneHealed) events.push({ kind: "sfx", sound: "heal" });

  // 4. Update enemy parabolic fireballs & telegraphs
  for (let i = state.fireballs.length - 1; i >= 0; i--) {
    const fb = state.fireballs[i]!;
    fb.elapsed += dt;
    const totalDur = fb.telegraphDuration + fb.flightDuration;
    if (fb.elapsed >= totalDur) {
      const color = fb.kind === "gavel" ? "#8fd3ff" : fb.kind === "clock" ? "#ffd166" : "#ff4d2e";
      const burstColor = fb.kind === "gavel" ? "#d6f3ff" : fb.kind === "clock" ? "#ffae42" : "#ff7a2f";
      events.push({ kind: "shockwave", x: fb.targetX, z: fb.targetZ, radius: fb.radius, color });
      events.push({ kind: "burst", x: fb.targetX, z: fb.targetZ, color: burstColor, count: 10, scale: 0.9 });
      events.push({ kind: "sfx", sound: fb.kind === "clock" ? "boom" : "fire", x: fb.targetX, z: fb.targetZ });
      for (const pid of state.playerOrder) {
        const p = state.players[pid];
        if (!p || p.status !== "alive") continue;
        if (Math.hypot(p.x - fb.targetX, p.z - fb.targetZ) <= fb.radius + PLAYER_RADIUS) {
          if (fb.slow && p.invulnTimer <= 0) {
            p.slowFactor = Math.min(0.5, Math.max(p.slowFactor, fb.slow.factor));
            p.slowTimer = Math.max(p.slowTimer, fb.slow.duration);
          }
          damagePlayer(state, p, fb.damage, events);
        }
      }
      state.fireballs.splice(i, 1);
    }
  }

  // 4b. Update rotating boss sweep beams (Ion Iliescu Phase 2 "Limbile Ceasului")
  for (let i = state.sweepBeams.length - 1; i >= 0; i--) {
    const sb = state.sweepBeams[i]!;
    const owner = state.enemies.find((e) => e.id === sb.ownerEnemyId && e.hp > 0);
    if (!owner) {
      state.sweepBeams.splice(i, 1);
      continue;
    }
    sb.x = owner.x;
    sb.z = owner.z;
    for (const pid of Object.keys(sb.playerHitCooldowns)) {
      const rem = sb.playerHitCooldowns[pid]! - dt;
      if (rem <= 0) delete sb.playerHitCooldowns[pid];
      else sb.playerHitCooldowns[pid] = rem;
    }

    const prevElapsed = sb.elapsed;
    sb.elapsed += dt;
    if (sb.elapsed >= sb.telegraphDuration + sb.activeDuration) {
      state.sweepBeams.splice(i, 1);
      continue;
    }
    if (sb.elapsed > sb.telegraphDuration) {
      const activeDt = Math.max(0, sb.elapsed - Math.max(prevElapsed, sb.telegraphDuration));
      sb.angle += sb.angularSpeed * activeDt;
      for (let arm = 0; arm < sb.armCount; arm++) {
        const ang = sb.angle + arm * Math.PI;
        const dx = Math.sin(ang);
        const dz = Math.cos(ang);
        for (const pid of state.playerOrder) {
          const p = state.players[pid];
          if (!p || p.status !== "alive" || p.invulnTimer > 0) continue;
          if ((sb.playerHitCooldowns[p.id] ?? 0) > 0) continue;
          const rx = p.x - sb.x;
          const rz = p.z - sb.z;
          const along = rx * dx + rz * dz;
          if (along < 0 || along > sb.length) continue;
          const perp = Math.abs(rx * -dz + rz * dx);
          if (perp <= sb.halfWidth + PLAYER_RADIUS) {
            sb.playerHitCooldowns[p.id] = 0.45;
            damagePlayer(state, p, sb.damage, events);
          }
        }
      }
    }
  }

  // 5. Difficulty Director spawning
  const diff = getDifficultyTier(state.elapsed);
  const { spawnMult } = getCoopMultipliers(state.playerOrder.length);
  const stageSpawnMult = getStageMultipliers(state.stage).spawnMult;
  const alivePlayers = state.playerOrder.map((pid) => state.players[pid]).filter((p): p is PlayerState => p?.status === "alive");

  // Periodic Elite Mini-Boss (2:00 then every +3:00)
  if (state.elapsed >= state.nextEliteAtSec && alivePlayers.length > 0) {
    state.nextEliteAtSec += 180;
    const target = alivePlayers[0]!;
    const pos = pickSpawnPosition(() => nextRand(state), target.x, target.z, colliders);
    if (pos) {
      spawnEnemy(state, "editor", pos.x, pos.z);
      events.push({ kind: "sfx", sound: "boom", x: pos.x, z: pos.z });
      events.push({ kind: "toast", message: "Atenție! Un Redactor-Șef a apărut pe hartă!", accent: "#ffd166" });
    }
  }

  if (alivePlayers.length > 0 && state.enemies.length < MAX_LIVE_ENEMIES) {
    const rate = diff.spawnsPerSec * spawnMult * stageSpawnMult * (state.teleporter.activated && !state.teleporter.bossDefeated ? 1.25 : 1);
    state.spawnAccumulator += dt * rate;
    while (state.spawnAccumulator >= 1 && state.enemies.length < MAX_LIVE_ENEMIES) {
      state.spawnAccumulator -= 1;
      const target = alivePlayers[state.spawnRoundRobin % alivePlayers.length]!;
      state.spawnRoundRobin += 1;
      const kind = pickEnemyKind(() => nextRand(state), state.elapsed, state.stage);
      const packSize = kind === "reporter" ? 2 : 1;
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
            ENEMY_ARCHETYPES[kind].ignoreLow,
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
    e.primaryStunCooldown = Math.max(0, e.primaryStunCooldown - dt);
    e.slowTimer = Math.max(0, e.slowTimer - dt);
    if (e.slowTimer === 0) e.slowFactor = 0;
    e.corruptedTimer = Math.max(0, e.corruptedTimer - dt);
    e.phaseTransitionTimer = Math.max(0, e.phaseTransitionTimer - dt);
    e.calloutTimer = Math.max(0, e.calloutTimer - dt);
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
    if (!isBossKind(e.kind) && e.kind !== "editor" && e.kind !== "bear" && minDistAny > 52) {
      state.enemies.splice(i, 1);
      continue;
    }

    // Territorial mountain bear lifecycle (idle foraging -> 9.5u aggro -> 26u leash -> unload cleanup)
    if (e.kind === "bear") {
      const homeX = e.homeX ?? e.x;
      const homeZ = e.homeZ ?? e.z;
      const spawnX = e.spawnX ?? homeX;
      const spawnZ = e.spawnZ ?? homeZ;

      if (e.territorialState !== "aggro") {
        // Despawn orphaned idle bear if its home chunk is no longer loaded
        if (e.denChunkKey && !state.activeChunks[e.denChunkKey]) {
          state.enemies.splice(i, 1);
          continue;
        }
        // Check if any alive player stepped inside 9.5u aggro radius AND within territory hysteresis (24u)
        // while the bear itself is not on leash-return cooldown or past 23u from home
        let provoked = false;
        if (e.attackCooldown <= 0 && Math.hypot(e.x - homeX, e.z - homeZ) <= 23) {
          for (const pid of state.playerOrder) {
            const p = state.players[pid];
            if (!p || p.status !== "alive") continue;
            if (Math.hypot(p.x - e.x, p.z - e.z) <= 9.5 && Math.hypot(p.x - homeX, p.z - homeZ) <= 24) {
              provoked = true;
              break;
            }
          }
        }
        if (provoked) {
          e.territorialState = "aggro";
          e.calloutTimer = 1.4;
          events.push({ kind: "sfx", sound: "bearRoar", x: e.x, z: e.z });
          events.push({ kind: "shockwave", x: e.x, z: e.z, radius: 3.0, color: "#ff9248" });
        }
      } else {
        // Check 26u leash against dumpster anchor
        const distFromHome = Math.hypot(e.x - homeX, e.z - homeZ);
        let anyPlayerNearHome = false;
        for (const pid of state.playerOrder) {
          const p = state.players[pid];
          if (!p || p.status !== "alive") continue;
          if (Math.hypot(p.x - homeX, p.z - homeZ) <= 26) {
            anyPlayerNearHome = true;
            break;
          }
        }
        if (distFromHome > 26 || !anyPlayerNearHome) {
          e.territorialState = "idle";
          e.attackCooldown = 1.8;
          if (e.denChunkKey && !state.activeChunks[e.denChunkKey]) {
            state.enemies.splice(i, 1);
            continue;
          }
        }
      }

      if (e.territorialState !== "aggro") {
        // Knockback decay + calm walk back to clear foraging spot (spawnX, spawnZ)
        const dampBear = Math.exp(-8 * dt);
        e.knockVx *= dampBear;
        e.knockVz *= dampBear;
        const toSpawnX = spawnX - e.x;
        const toSpawnZ = spawnZ - e.z;
        const distToSpawn = Math.hypot(toSpawnX, toSpawnZ);
        if (distToSpawn > 0.6 && e.stunTimer <= 0) {
          const spd = e.speed * 0.7;
          e.vx = (toSpawnX / distToSpawn) * spd + e.knockVx;
          e.vz = (toSpawnZ / distToSpawn) * spd + e.knockVz;
          e.yaw = Math.atan2(toSpawnX, toSpawnZ);
          const movedBear = moveCircleSubstepped(e.x, e.z, e.vx * dt, e.vz * dt, e.radius, colliders, false);
          e.x = movedBear.x;
          e.z = movedBear.z;
        } else {
          e.vx = 0;
          e.vz = 0;
          e.hp = e.maxHp;
          e.yaw = Math.atan2(homeX - e.x, homeZ - e.z);
        }
        continue;
      }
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

    // Kamikaze Winged Handcuffs fuse countdown (ticks outside stunTimer so stuns cannot freeze an armed fuse)
    if (e.kind === "handcuff" && e.fuseTimer > 0) {
      e.fuseTimer = Math.max(0, e.fuseTimer - dt);
      if (e.fuseTimer === 0) {
        const blastR = 3.6;
        for (const pid of state.playerOrder) {
          const p = state.players[pid];
          if (!p || p.status !== "alive") continue;
          const pdx = p.x - e.x;
          const pdz = p.z - e.z;
          const pd = Math.hypot(pdx, pdz);
          if (pd <= blastR + PLAYER_RADIUS) {
            if (p.invulnTimer <= 0) {
              const nx = pd > 1e-4 ? pdx / pd : 1;
              const nz = pd > 1e-4 ? pdz / pd : 0;
              const pushed = moveCircleSubstepped(p.x, p.z, nx * 1.4, nz * 1.4, PLAYER_RADIUS, colliders, false);
              p.x = pushed.x;
              p.z = pushed.z;
            }
            damagePlayer(state, p, e.damage, events);
          }
        }
        events.push({ kind: "shockwave", x: e.x, z: e.z, radius: blastR, color: "#ff5c4d" });
        events.push({ kind: "burst", x: e.x, z: e.z, color: "#ffd86b", count: 16, scale: 1.3 });
        events.push({ kind: "sfx", sound: "boom", x: e.x, z: e.z });
        e.hp = 0;
        state.enemies.splice(i, 1);
        continue;
      }
    }

    if (e.stunTimer <= 0 && e.phaseTransitionTimer <= 0) {
      if (isBossKind(e.kind)) {
        const { dmgMult } = getStageMultipliers(state.stage);
        const isIliescu = e.kind === "iliescu";
        const isPhase2 = isIliescu && e.bossPhase === 2;
        const speedMult = isPhase2 ? 1.32 : isIliescu ? 1.18 : 1;
        const cdMult = isPhase2 ? 0.66 : isIliescu ? 0.78 : 1;
        const hasActiveBeam = isPhase2 && state.sweepBeams.some((sb) => sb.ownerEnemyId === e.id);
        const spawnTelegraphBurst = (x: number, z: number, radius: number, damage: number, kind: "news" | "gavel" | "clock", delay = 0.65, slow?: { factor: number; duration: number }) => {
          state.fireballs.push({
            id: state.nextEntityId++,
            kind,
            slow,
            startX: x,
            startZ: z,
            targetX: x,
            targetZ: z,
            radius,
            damage: Math.round(damage),
            elapsed: 0,
            telegraphDuration: delay,
            flightDuration: 0,
            fromBoss: true,
          });
        };

        if (e.bossChargeTelegraph > 0) {
          e.bossChargeTelegraph = Math.max(0, e.bossChargeTelegraph - dt);
          e.yaw = Math.atan2(e.bossChargeDirX, e.bossChargeDirZ);
          if (e.bossChargeTelegraph === 0) {
            e.bossChargeTimer = 0.72;
            events.push({ kind: "sfx", sound: isIliescu ? "boom" : "fire", x: e.x, z: e.z });
          }
        } else if (e.bossChargeTimer > 0) {
          e.bossChargeTimer = Math.max(0, e.bossChargeTimer - dt);
          steerX = e.bossChargeDirX * 16.5 * speedMult;
          steerZ = e.bossChargeDirZ * 16.5 * speedMult;
          if (e.bossChargeTimer === 0 && isIliescu) {
            if (isPhase2) {
              // Phase 2: 3 staggered concentric clock shockwave bursts (5.5u, 9.5u, 13.5u)
              spawnTelegraphBurst(e.x, e.z, 5.5, 26 * dmgMult, "clock", 0.45);
              spawnTelegraphBurst(e.x, e.z, 9.5, 28 * dmgMult, "clock", 0.72);
              spawnTelegraphBurst(e.x, e.z, 13.5, 30 * dmgMult, "clock", 1.0);
            } else {
              // Phase 1 (promoted from old Phase 2): double concentric clock rings
              spawnTelegraphBurst(e.x, e.z, 6.5, 26 * dmgMult, "clock", 0.65);
              spawnTelegraphBurst(e.x, e.z, 10.5, 28 * dmgMult, "clock", 0.7);
            }
          }
        } else {
          const moveScale = hasActiveBeam ? 0.35 : speedMult;
          steerX = dirX * e.speed * moveScale;
          steerZ = dirZ * e.speed * moveScale;
          e.yaw = Math.atan2(dirX, dirZ);
          e.bossPhaseTimer -= dt;
          if (e.bossPhaseTimer <= 0) {
            if (isPhase2) {
              const p2Pattern = e.bossPatternIndex % 4;
              e.bossPatternIndex += 1;
              if (p2Pattern === 0) {
                // Limbile Ceasului: rotating 2-arm clock-hand sweep beam
                state.sweepBeams.push({
                  id: state.nextEntityId++,
                  ownerEnemyId: e.id,
                  x: e.x,
                  z: e.z,
                  angle: Math.atan2(dirX, dirZ),
                  angularSpeed: 1.15,
                  armCount: 2,
                  length: 15.5,
                  halfWidth: 0.85,
                  damage: Math.round(24 * dmgMult),
                  elapsed: 0,
                  telegraphDuration: 0.75,
                  activeDuration: 1.85,
                  playerHitCooldowns: {},
                });
                events.push({ kind: "sfx", sound: "iliescu", x: e.x, z: e.z });
                events.push({ kind: "shockwave", x: e.x, z: e.z, radius: 4.8, color: "#ff4d4d" });
                e.bossPhaseTimer = 3.1;
              } else if (p2Pattern === 1) {
                // Timp Înghețat: 2 hostile temporal slow zones + 10-orb spiral clock volley
                const zTargets: { x: number; z: number }[] = [];
                if (alivePlayers.length >= 2) {
                  zTargets.push({ x: alivePlayers[0]!.x, z: alivePlayers[0]!.z });
                  zTargets.push({ x: alivePlayers[1]!.x, z: alivePlayers[1]!.z });
                } else {
                  zTargets.push(
                    { x: target.x + dirX * 3.5, z: target.z + dirZ * 3.5 },
                    { x: target.x - dirZ * 5.0, z: target.z + dirX * 5.0 },
                  );
                }
                for (const zt of zTargets) {
                  spawnGroundZone(state, {
                    ownerId: "enemy",
                    kind: "temporal",
                    x: zt.x,
                    z: zt.z,
                    radius: 4.6,
                    duration: 5.5,
                    tickInterval: 0.65,
                    damagePerTick: Math.round(8 * dmgMult),
                    slowFactor: 0.4,
                    healPerTick: 0,
                  });
                }
                const baseAng = Math.atan2(dirX, dirZ);
                for (let f = 0; f < 10; f++) {
                  const ang = baseAng + (f * Math.PI * 2) / 10 + 0.18 * (f % 2);
                  const d = 7 + (f % 5) * 2.5;
                  state.fireballs.push({
                    id: state.nextEntityId++,
                    kind: "clock",
                    startX: e.x,
                    startZ: e.z,
                    targetX: e.x + Math.sin(ang) * d,
                    targetZ: e.z + Math.cos(ang) * d,
                    radius: 2.2,
                    damage: Math.round(22 * dmgMult),
                    elapsed: 0,
                    telegraphDuration: 0.72,
                    flightDuration: 0.48,
                    fromBoss: true,
                  });
                }
                events.push({ kind: "sfx", sound: "boom", x: e.x, z: e.z });
                e.bossPhaseTimer = 3.4 * cdMult;
              } else if (p2Pattern === 2) {
                // Șarja Eternă: fast 0.52s telegraph charge -> 3 staggered clock bursts on end
                e.bossChargeDirX = dirX;
                e.bossChargeDirZ = dirZ;
                e.bossChargeTelegraph = 0.52;
                events.push({ kind: "shockwave", x: e.x, z: e.z, radius: 4.6, color: "#ff3b30" });
                e.bossPhaseTimer = 3.0 * cdMult;
              } else {
                // Escorta Nemuririi: 3 Winged Handcuffs + 2 Cameramen
                const summonKinds: EnemyKind[] = ["handcuff", "handcuff", "handcuff", "cameraman", "cameraman"];
                for (let a = 0; a < summonKinds.length && state.enemies.length < MAX_LIVE_ENEMIES; a++) {
                  const addKind = summonKinds[a]!;
                  const ang = (a * Math.PI * 2) / summonKinds.length + state.elapsed;
                  const clear = resolveCircleWorld(
                    e.x + Math.cos(ang) * 5.0,
                    e.z + Math.sin(ang) * 5.0,
                    ENEMY_ARCHETYPES[addKind].radius,
                    colliders,
                    ENEMY_ARCHETYPES[addKind].ignoreLow,
                  );
                  spawnEnemy(state, addKind, clear.x, clear.z);
                }
                events.push({ kind: "burst", x: e.x, z: e.z, color: "#ff4d4d", count: 18, scale: 1.6 });
                e.bossPhaseTimer = 3.4 * cdMult;
              }
            } else {
              const pattern = e.bossPatternIndex % 3;
              e.bossPatternIndex += 1;
              if (pattern === 0) {
                const baseAng = Math.atan2(dirX, dirZ);
                const orbCount = isIliescu ? 8 : e.kind === "justiceBoss" ? 6 : 5;
                const orbKind: "news" | "gavel" | "clock" = e.kind === "justiceBoss" ? "gavel" : isIliescu ? "clock" : "news";
                const orbDmg = (e.kind === "justiceBoss" ? 19 : isIliescu ? 22 : 20) * dmgMult;
                const slow = e.kind === "justiceBoss" ? { factor: 0.35, duration: 1.8 } : undefined;
                const spread = isIliescu ? (Math.PI * 2) / orbCount : 0.26;
                for (let f = 0; f < orbCount; f++) {
                  const ang = isIliescu ? baseAng + f * spread : baseAng + (f - (orbCount - 1) / 2) * spread;
                  const d = Math.min(18, Math.max(7, distToPlayer + (f % 2) * 2.5));
                  state.fireballs.push({
                    id: state.nextEntityId++,
                    kind: orbKind,
                    slow,
                    startX: e.x,
                    startZ: e.z,
                    targetX: e.x + Math.sin(ang) * d,
                    targetZ: e.z + Math.cos(ang) * d,
                    radius: isIliescu ? 2.25 : 2.2,
                    damage: Math.round(orbDmg),
                    elapsed: 0,
                    telegraphDuration: 0.72,
                    flightDuration: 0.48,
                    fromBoss: true,
                  });
                }
                events.push({ kind: "sfx", sound: orbKind === "clock" ? "boom" : "fire", x: e.x, z: e.z });
                e.bossPhaseTimer = 3.2 * cdMult;
              } else if (pattern === 1) {
                e.bossChargeDirX = dirX;
                e.bossChargeDirZ = dirZ;
                e.bossChargeTelegraph = isIliescu ? 0.62 : 0.65;
                if (e.kind === "justiceBoss") {
                  spawnTelegraphBurst(e.x, e.z, 8.5, 24 * dmgMult, "gavel", 0.7, { factor: 0.35, duration: 2.0 });
                  events.push({ kind: "shockwave", x: e.x, z: e.z, radius: 4.0, color: "#8fd3ff" });
                } else if (isIliescu) {
                  spawnTelegraphBurst(e.x, e.z, 6.5, 26 * dmgMult, "clock", 0.65);
                  events.push({ kind: "shockwave", x: e.x, z: e.z, radius: 4.2, color: "#ffd166" });
                } else {
                  events.push({ kind: "shockwave", x: e.x, z: e.z, radius: 3.4, color: "#ff4d2e" });
                }
                e.bossPhaseTimer = 3.0 * cdMult;
              } else {
                const addCount = 4;
                for (let a = 0; a < addCount && state.enemies.length < MAX_LIVE_ENEMIES; a++) {
                  const ang = (a * Math.PI * 2) / addCount + state.elapsed;
                  const addKind: EnemyKind =
                    isIliescu
                      ? a % 2 === 0
                        ? "cameraman"
                        : "anchor"
                      : e.kind === "justiceBoss"
                        ? a % 2 === 0
                          ? "handcuff"
                          : "anchor"
                        : a % 2 === 0
                          ? "reporter"
                          : "paparazzi";
                  const clear = resolveCircleWorld(
                    e.x + Math.cos(ang) * 4.5,
                    e.z + Math.sin(ang) * 4.5,
                    ENEMY_ARCHETYPES[addKind].radius,
                    colliders,
                    ENEMY_ARCHETYPES[addKind].ignoreLow,
                  );
                  spawnEnemy(state, addKind, clear.x, clear.z);
                }
                events.push({
                  kind: "burst",
                  x: e.x,
                  z: e.z,
                  color: e.kind === "justiceBoss" ? "#8fd3ff" : isIliescu ? "#ffd166" : "#ff9a1f",
                  count: 14,
                  scale: 1.5,
                });
                e.bossPhaseTimer = 3.4 * cdMult;
              }
            }
          }
        }
      } else if (e.kind === "handcuff") {
        // Rare airborne kamikaze: flies over low cover, arms 0.52s fuse at <= 3.1u, slows to 30% while armed
        e.yaw = Math.atan2(dirX, dirZ);
        if (e.fuseTimer === 0 && distToPlayer <= 3.1) {
          e.fuseTimer = HANDCUFF_FUSE_DURATION;
          e.fuseDuration = HANDCUFF_FUSE_DURATION;
          events.push({ kind: "sfx", sound: "handcuffFuse", x: e.x, z: e.z });
        }
        const mult = e.fuseTimer > 0 ? 0.3 : 1;
        steerX = dirX * e.speed * mult;
        steerZ = dirZ * e.speed * mult;
      } else if (e.kind === "paparazzi") {
        // Fast flanker with periodic Camera Flash (slows before damagePlayer if tall LOS clear)
        steerX = dirX * e.speed;
        steerZ = dirZ * e.speed;
        e.yaw = Math.atan2(dirX, dirZ);
        if (distToPlayer <= 7.2 && e.attackCooldown <= 0) {
          const blockedByTall = segmentHitsCollider(e.x, e.z, target.x, target.z, 0.2, colliders, true);
          if (!blockedByTall) {
            e.attackCooldown = 3.6;
            const { dmgMult } = getStageMultipliers(state.stage);
            if (target.invulnTimer <= 0) {
              target.slowFactor = Math.min(0.5, Math.max(target.slowFactor, 0.22));
              target.slowTimer = Math.max(target.slowTimer, 0.8);
            }
            damagePlayer(state, target, Math.round(8 * dmgMult), events);
            events.push({ kind: "burst", x: e.x, z: e.z, color: "#ffffff", count: 10, scale: 1.2 });
            events.push({ kind: "sfx", sound: "flash", x: e.x, z: e.z });
          }
        }
      } else if (e.kind === "cameraman") {
        // Ranged Cameraman TV: kites at 8.5–13.5u and fires telegraphed "news" spotlight orb if tall LOS clear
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
            e.attackCooldown = 2.5;
            state.fireballs.push({
              id: state.nextEntityId++,
              kind: "news",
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
      } else if (e.kind === "editor") {
        // Elite Redactor-Șef: walks toward player while firing 3-orb "news" spread when LOS clear
        steerX = dirX * e.speed;
        steerZ = dirZ * e.speed;
        e.yaw = Math.atan2(dirX, dirZ);
        if (distToPlayer <= 16.5 && e.attackCooldown <= 0) {
          const blockedByTall = segmentHitsCollider(e.x, e.z, target.x, target.z, 0.2, colliders, true);
          if (!blockedByTall) {
            e.attackCooldown = 3.2;
            const baseAng = Math.atan2(dirX, dirZ);
            const dist = Math.min(16, Math.max(6, distToPlayer));
            const orbDmg = Math.round(e.damage * 0.75);
            for (const offset of [-0.28, 0, 0.28]) {
              const ang = baseAng + offset;
              state.fireballs.push({
                id: state.nextEntityId++,
                kind: "news",
                startX: e.x,
                startZ: e.z,
                targetX: e.x + Math.sin(ang) * dist,
                targetZ: e.z + Math.cos(ang) * dist,
                radius: 1.9,
                damage: orbDmg,
                elapsed: 0,
                telegraphDuration: 0.72,
                flightDuration: 0.48,
                fromBoss: false,
              });
            }
            events.push({ kind: "sfx", sound: "fire", x: e.x, z: e.z });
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

    const eSlow = e.slowTimer > 0 ? Math.max(0.3, 1 - e.slowFactor) : 1;
    e.vx = (steerX + e.knockVx) * eSlow + sepX;
    e.vz = (steerZ + e.knockVz) * eSlow + sepZ;

    const moved = moveCircleSubstepped(e.x, e.z, e.vx * dt, e.vz * dt, e.radius, colliders, e.ignoreLow);
    e.x = moved.x;
    e.z = moved.z;

    // Contact damage against alive players (handcuffs deal damage only via kamikaze detonation)
    if (e.kind !== "handcuff") {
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
      if (drop.kind === "heal" && p.hp >= p.maxHp) continue;
      const stats = computePlayerStats(p.items, state.teamLevel, p.characterId);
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
      const rawDist = Math.hypot(dx, dz);
      if (rawDist > 1e-4) {
        const step = Math.min(rawDist, pull * dt);
        drop.x += (dx / rawDist) * step;
        drop.z += (dz / rawDist) * step;
      }
      if (rawDist <= 0.95) {
        if (drop.kind === "xp") {
          awardTeamXp(state, drop.value, events);
        } else if (drop.kind === "heal") {
          const healed = Math.min(collector.maxHp - collector.hp, drop.value);
          if (healed > 0) {
            collector.hp = Math.min(collector.maxHp, collector.hp + healed);
            events.push({ kind: "damageNumber", x: collector.x, z: collector.z, amount: Math.round(healed), heal: true });
            events.push({ kind: "sfx", sound: "heal", x: collector.x, z: collector.z });
          }
        } else {
          collector.gold += Math.round(drop.value * CHARACTERS[collector.characterId].goldMult);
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
      events.push({ kind: "sfx", sound: "win" });
      if (state.stage % 3 === 0) {
        state.phase = "victory";
        events.push({ kind: "toast", message: "VICTORIE! Ai cucerit Politicians Heaven!", accent: "#ffd166" });
      } else {
        state.phase = "stageclear";
        events.push({ kind: "toast", message: `ETAPA ${state.stage} COMPLETĂ!`, accent: "#52d17a" });
      }
    }
  }

  return events;
}
