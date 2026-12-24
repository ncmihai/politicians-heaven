import type { BossContext } from "./bossMoves";
import { FLAGRANT_CUFFS, FLAGRANT_DISTANCE, bribePrice, bribeRisk, canBribe } from "./bribe";
import { endTerm, popClone, termEndsAt, tickBoss, tickRewind } from "./bosses";
import { BALLOT_RADIUS, makeStation, nearestStation, signUp, signUpAt, stationsFor, tickCampaign, type CampaignContext } from "./campaign";
import { APPLAUSE_HP, CHARACTERS, CONVINCED_SECONDS, MAX_CONVINCED, RAGE_PER_HIT, SUSPENDED_HP_SHARE, SUSPENDED_SECONDS, SUSPENSIONS } from "./characters";
import { STATIONS, WADE_SPEED, clampToCity, edgeShare, inWater } from "./city";
import {
  DESK_BROKEN_SEC,
  DESK_SHARE,
  SCOOTER_ROLLS,
  SQUADS,
  blowWind,
  castFor,
  deskStops,
  hasRoomFor,
  holdSurrounded,
  isHeld,
  isHidden,
  isUntouchable,
  localFor,
  tickCrowd,
  type CrowdContext,
} from "./crowd";
import { SpatialHashGrid, moveCircleSubstepped, resolveCircleWorld, segmentHitsCollider } from "./collision";
import {
  ENEMY_ARCHETYPES,
  ENEMY_DAMAGE,
  HANDCUFF_FUSE_DURATION,
  MAX_LIVE_ENEMIES,
  bossHpForStage,
  getCoopMultipliers,
  getDifficultyTier,
  getStageMultipliers,
  isBossKind,
  objectiveNeeded,
  pickEnemyKind,
  pickSpawnPosition,
  standsFirm,
} from "./director";
import {
  ITEM_MAP,
  MAX_ITEM_LEVEL,
  EVOLUTIONS,
  PIERCE_FALLOFF,
  type ComputedPlayerStats,
  dealAgain,
  emptyItemBag,
  handKey,
  isChestHand,
  isChoiceEligible,
  levelAfterPick,
  playerStats,
  rollChestChoices,
  rollUpgradeChoices,
} from "./items";
import { FlowField } from "./flow";
import { LAW_FREE_HIT_SEC, LAW_MAP, lawMods } from "./laws";
import { FIRST_NEWS_AT_SEC, NEWS, NEWS_GAP_SEC, newsOnAir, pickNews } from "./news";
import {
  BAIE_NEAR,
  BARICADA_REGEN,
  BARICADA_SHOVE_EVERY,
  BARICADA_SHOVE_RADIUS,
  FUGAR_GRAZE_RADIUS,
  PLATFORM_LEVEL,
  PLATFORM_MAP,
  platformArmor,
  platformDamageMult,
  rollPlatformOffer,
  stepPlatformMeter,
  tribunSpecialMult,
} from "./platforms";
import { type PlacesContext, boardMetro, freshPlaces, swapWeapon, tickPlaces, usePlace } from "./places";
import { PROMISE_MAP, promiseMods, rollPromiseOffer } from "./promises";
import { SCUT_RADIUS_MULT, SYNERGY_MAP, eligibleSynergies, hasSynergy } from "./synergies";
import { normalizeSeed } from "./prng";
import type {
  CharacterId,
  ChunkBlueprint,
  Collider,
  DamageSource,
  EnemyKind,
  EnemyState,
  Killer,
  ItemId,
  PlayerInput,
  PlayerState,
  ProjectileKind,
  PromiseId,
  RunConfig,
  RunState,
  SimEvent,
  SoundName,
  TeleporterState,
  UpgradeChoice,
} from "./types";
import { chunkKey, generateChunk, worldToChunk } from "./worldGen";
import { spawnGroundZone, tickGroundZones } from "./zones";
import { LIVE_RUSH, leaveAir } from "./van";

export const PLAYER_RADIUS = 0.72;
// Dark Souls / Elden Ring style dodge roll: snappy distance, full i-frames across roll + grace
export const DASH_SPEED = 19.5;
export const DASH_DURATION = 0.32;
const DASH_INVULN = 0.42;
const HIT_INVULN = 0.45;
export const SPRINT_SPEED_MULT = 1.35;
export const SPRINT_SETTLE = 0.2;
/** How far off a shot can go at full sprint, in radians to each side. */
const SPRINT_SPREAD = 0.3;
/** No single hit takes more than this share of max HP: dying takes several mistakes, never one. */
const MAX_HIT_SHARE = 0.4;
const REVIVE_RADIUS = 3.0;
export const REVIVE_DURATION = 3.0;
const CHEST_INTERACT_RADIUS = 3.6;
const TELEPORTER_CHARGE_DURATION = 75;
/** Share of max health the river gives back each second, and up to where. */
const RIVER_HEAL = 0.03;
const RIVER_HEALS_TO = 0.6;
/** While Iliescu is out of office (1996–2000) the horde comes faster. */
const AWAY_HORDE = 1.8;
const MAX_DROPS = 180;
export const CONFERENCE_RADIUS = 8;
const DUEL_GAP_SEC = 3;
/** Thieves run around their own neighbourhood: this far from the ballot box, in sprints with a pause to breathe. */
const THIEF_TURF = 40;
const THIEF_RUN_SEC = 5.5;
const THIEF_REST_SEC = 1.5;
/** Levels a team gains from all the thieves, or all the files, of a stage. */
const THIEF_LEVELS = 2;
const FILE_LEVELS = 2.4;
/** The horde is let go once it is this far from everyone. */
const LEFT_BEHIND = 52;
/** Those who hurt you by running into you. The others have to land a blow (see crowd.ts). */
const RUNS_INTO_YOU: ReadonlySet<EnemyKind> = new Set<EnemyKind>(["paparazzi", "cameraman", "editor", "cocalar", "bear", "bot"]);
const HOMING_RETARGET_TICKS = 6;
/** Co-op never pauses for cards, so a level-up shoves the horde back and buys time to choose. */
const COOP_LEVELUP_WAVE_RADIUS = 8;
const REHEARSAL_HP = 3;
/** Every weapon hit brings the Tribunul's Special closer by this much. */
const TRIBUN_CD_PER_HIT = 0.05;
/** Lingering zones left by the Tribunul's Special (Becali, Băsescu). */
const TRIBUN_ZONE_MULT = 3;
/** HP a Baia de mulțime player gets back for each enemy that falls next to them (within the shared heal budget). */
const BAIE_HEAL_PER_KILL = 1.5;

export const PLAYER_ACCENT_COLORS = ["#ffd166", "#4cc9f0", "#ff6b6b", "#52d17a"] as const;

const enemyGrid = new SpatialHashGrid<EnemyState>(4);
const scratchNeighbors: EnemyState[] = [];

function nextRand(state: RunState): number {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = Math.imul(state.rngState ^ (state.rngState >>> 15), 1 | state.rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Ground speed outside a Dodge. The co-op client predicts its own movement with the same rule. */
export function groundSpeed(p: Pick<PlayerState, "slowTimer" | "slowFactor" | "x" | "z">, stats: ComputedPlayerStats, sprinting: boolean): number {
  const slowMult = p.slowTimer > 0 ? Math.max(0.3, 1 - p.slowFactor) : 1;
  return stats.moveSpeed * slowMult * (sprinting ? SPRINT_SPEED_MULT : 1) * (inWater(p.x, p.z) ? WADE_SPEED : 1);
}

/** One step of a player through the city: around walls and never over its edge. The co-op client uses it too. */
export function walk(p: Pick<PlayerState, "x" | "z" | "vx" | "vz">, dt: number, colliders: readonly Collider[]): { x: number; z: number } {
  const moved = moveCircleSubstepped(p.x, p.z, p.vx * dt, p.vz * dt, PLAYER_RADIUS, colliders, false);
  return clampToCity(moved.x, moved.z, PLAYER_RADIUS);
}

/** 0 = steady aim, 1 = full sprint. */
export function aimSway(p: Pick<PlayerState, "sprintTimer">): number {
  return Math.min(1, p.sprintTimer / SPRINT_SETTLE);
}

/** Random angle added to a shot fired on the run. */
function swayAngle(state: RunState, p: PlayerState): number {
  return p.sprintTimer > 0 ? (nextRand(state) * 2 - 1) * SPRINT_SPREAD * aimSway(p) : 0;
}

const statsCache = new WeakMap<PlayerState, { tick: number; stats: ComputedPlayerStats }>();

/** Stats of a player, computed once per tick: hits, drops and zones all ask for them. */
function tickStats(state: RunState, player: PlayerState): ComputedPlayerStats {
  const cached = statsCache.get(player);
  if (cached && cached.tick === state.tick) return cached.stats;
  const stats = playerStats(state, player);
  statsCache.set(player, { tick: state.tick, stats });
  return stats;
}

export function xpNeededForLevel(level: number): number {
  const lv = Math.max(1, level);
  return Math.round(45 + (lv - 1) * 30 + (lv - 1) * (lv - 1) * 7);
}

export function chestCostForPlayer(player: PlayerState, promises: readonly PromiseId[]): number {
  return Math.round((70 + 80 * player.chestsOpened) * promiseMods(promises).chestCost * lawMods(player.law).chestCost);
}

export function isTeleporterSealed(tp: TeleporterState): boolean {
  return tp.progress < tp.needed;
}

function advanceObjective(state: RunState, amount: number, events: SimEvent[]): void {
  const tp = state.teleporter;
  if (!tp.chosen || tp.activated || !isTeleporterSealed(tp)) return;
  tp.progress = Math.min(tp.needed, tp.progress + amount);
  if (!isTeleporterSealed(tp)) {
    events.push({ kind: "sfx", sound: "score" });
    events.push({ kind: "toast", message: "Gata! Secția de votare te așteaptă.", accent: "#66f0ff" });
  }
}

/** Queues a 1-of-3 pick; Solo pauses for it, Co-op keeps running. */
function offerChoices(state: RunState, player: PlayerState, choices: UpgradeChoice[]): void {
  player.pendingLevelUps.push(choices);
  if (state.config.pauseOnLevelUp && state.phase === "playing") state.phase = "levelup";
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
    gold: char.startGold,
    chestsOpened: 0,
    items: emptyItemBag(),
    synergies: [],
    pendingLevelUps: [],
    platform: null,
    platformMeter: 0,
    platformTimer: 0,
    immunityUsed: false,
    falls: 0,
    fireCooldown: 0,
    megaphoneCooldown: 0,
    megaphoneAnimTimer: 0,
    dashCooldown: 0,
    dashTimer: 0,
    sprintTimer: 0,
    suspensionsLeft: characterId === "basescu" ? SUSPENSIONS : 0,
    suspendedTimer: 0,
    hurtBy: null,
    damageBy: {},
    dashDirX: 0,
    dashDirZ: 1,
    invulnTimer: 1.0,
    hitFlashTimer: 0,
    slowTimer: 0,
    slowFactor: 0,
    healBudget: 8,
    explodeCooldown: 0,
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
    law: null,
    pardon: false,
    visited: [],
    hold: 0,
    ride: null,
    freeHitIn: 0,
    bribes: 0,
    insisted: 0,
    caught: false,
    liveTimer: 0,
    seen: 0,
    kills: 0,
  };
}

interface MapCache {
  /** The chunk each player stood in, and the chunks that were active for it. */
  where: string;
  active: RunState["activeChunks"];
  chunks: ChunkBlueprint[];
  walls: Collider[];
  flows: Map<string, FlowField>;
}

const mapCache = new WeakMap<RunState, MapCache>();

/** Loads the map around the players and returns its walls: the same list for as long as nobody leaves their chunk. */
function syncActiveChunks(state: RunState): Collider[] {
  let where = "";
  for (const id of state.playerOrder) {
    const p = state.players[id];
    if (!p) continue;
    const { cx, cz } = worldToChunk(p.x, p.z);
    where += `${cx},${cz};`;
  }
  const cached = mapCache.get(state);
  if (!cached || cached.where !== where || cached.active !== state.activeChunks) loadChunks(state);
  const keys = Object.keys(state.activeChunks);
  if (cached && cached.chunks.length === keys.length && keys.every((k, i) => cached.chunks[i] === state.activeChunks[k])) {
    cached.where = where;
    cached.active = state.activeChunks;
    return cached.walls;
  }
  const chunks = keys.map((k) => state.activeChunks[k]!);
  const walls = chunks.flatMap((c) => c.colliders);
  mapCache.set(state, { where, active: state.activeChunks, chunks, walls, flows: new Map() });
  return walls;
}

/** How the horde walks to this player. */
function flowTo(state: RunState, player: PlayerState): FlowField {
  const cache = mapCache.get(state)!;
  let flow = cache.flows.get(player.id);
  const fresh = !flow;
  if (!flow) cache.flows.set(player.id, (flow = new FlowField()));
  flow.update(player.x, player.z, state.activeChunks, fresh);
  return flow;
}

function loadChunks(state: RunState): void {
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
}

function firstStations(seed: number, seedLabel: string, playerCount: number): Pick<RunState, "open" | "voted" | "teleporter"> {
  const open = stationsFor(seedLabel, 1, []);
  return { open, voted: [], teleporter: makeStation(seed, 1, playerCount, nearestStation(open, 0, 0), false) };
}

/** A bigger or smaller team is asked for more or less, as long as the polls are still closed. */
function teamChanged(state: RunState): void {
  const tp = state.teleporter;
  if (tp.activated) return;
  const count = state.playerOrder.length;
  if (!tp.chosen) state.teleporter = makeStation(state.seed, state.stage, count, tp.station, false);
  else if (tp.objective !== "files") tp.needed = objectiveNeeded(tp.objective, state.stage, count);
}

export function createRunState(
  rawSeed: string | number | undefined,
  initialPlayers: { id: string; name: string; characterId?: CharacterId }[],
  config?: Partial<RunConfig>,
): RunState {
  const seed = normalizeSeed(rawSeed);
  const seedLabel = typeof rawSeed === "string" && rawSeed.trim() ? rawSeed.trim() : String(seed);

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
      ...(config?.rehearsal ? { rehearsal: config.rehearsal } : {}),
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
    ...firstStations(seed, seedLabel, playerOrder.length),
    places: freshPlaces(0),
    awayBoss: null,
    promises: [],
    promiseOffer: [],
    news: null,
    nextNewsAtSec: FIRST_NEWS_AT_SEC,
    duelTimer: DUEL_GAP_SEC,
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
  teamChanged(state);
  syncActiveChunks(state);
  return p;
}

export function removePlayer(state: RunState, id: string): void {
  if (!state.players[id]) return;
  delete state.players[id];
  state.playerOrder = state.playerOrder.filter((pid) => pid !== id);
  state.tornadoes = state.tornadoes.filter((t) => t.ownerId !== id);
  state.briefcases = state.briefcases.filter((b) => b.ownerId !== id);
  teamChanged(state);
  if (state.phase === "levelup") {
    const anyPending = state.playerOrder.some((pid) => (state.players[pid]?.pendingLevelUps.length ?? 0) > 0);
    if (!anyPending) state.phase = "playing";
  }
  checkTeamDefeat(state);
}

/** Takes the hand on top off the pile. Nobody has been bribed for the next one yet. */
function nextHand(player: PlayerState): void {
  player.pendingLevelUps.shift();
  player.insisted = 0;
  player.caught = false;
}

function refreshStalePending(state: RunState, player: PlayerState): void {
  if (player.pendingLevelUps.length === 0) return;
  const head = player.pendingLevelUps[0]!;
  if (head.some((c) => c.kind === "swap")) {
    // At Obor nobody makes new offers: what you no longer have, you cannot give
    const left = head.filter((c) => isChoiceEligible(player, c));
    if (left.length > 1) {
      player.pendingLevelUps[0] = left;
      return;
    }
    nextHand(player);
    refreshStalePending(state, player);
    return;
  }
  if (head.some((c) => !isChoiceEligible(player, c))) {
    player.pendingLevelUps[0] = (isChestHand(head) ? rollChestChoices : rollUpgradeChoices)(() => nextRand(state), player);
  }
}

export function grantChoice(state: RunState, player: PlayerState, choice: UpgradeChoice, events?: SimEvent[]): void {
  if (choice.kind === "reserve") {
    player.bonusMaxHp += 5;
    const stats = playerStats(state, player);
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

  if (choice.kind === "platform") {
    const def = PLATFORM_MAP[choice.platformId];
    player.platform = def.id;
    const stats = playerStats(state, player);
    player.hp += Math.max(0, stats.maxHp + player.bonusMaxHp - player.maxHp);
    player.maxHp = stats.maxHp + player.bonusMaxHp;
    events?.push({ kind: "sfx", sound: "unlock", x: player.x, z: player.z });
    events?.push({ kind: "shockwave", x: player.x, z: player.z, radius: 8, color: def.accent });
    events?.push({ kind: "toast", playerId: player.id, message: `${def.icon} ${def.name}: ${def.play}`, accent: def.accent });
    return;
  }

  if (choice.kind === "keep") return;
  if (choice.kind === "metro") {
    boardMetro(player, choice.stop, events);
    return;
  }
  if (choice.kind === "law") {
    const law = LAW_MAP[choice.lawId];
    player.law = law.id;
    events?.push({ kind: "sfx", sound: "unlock", x: player.x, z: player.z });
    events?.push({ kind: "toast", playerId: player.id, message: `${law.icon} ${law.name}: ${law.effect}`, accent: "#ffd23f" });
    return;
  }
  if (choice.kind === "swap") {
    swapWeapon(player, choice.from, choice.to);
    // What circled around them goes with the old weapon; the new one brings its own
    state.briefcases = state.briefcases.filter((b) => b.ownerId !== player.id);
    state.tornadoes = state.tornadoes.filter((t) => t.ownerId !== player.id);
    events?.push({ kind: "sfx", sound: "cash", x: player.x, z: player.z });
    events?.push({ kind: "toast", playerId: player.id, message: `Ai dat ${ITEM_MAP[choice.from].name} pe ${ITEM_MAP[choice.to].name}, nivel ${player.items[choice.to]}.`, accent: ITEM_MAP[choice.to].accent });
    unlockDuos(player, events);
    return;
  }

  const itemId: ItemId = choice.itemId;
  const nextLv = levelAfterPick(player.items, choice);
  player.items[itemId] = nextLv;
  const stats = playerStats(state, player);
  player.maxHp = stats.maxHp + player.bonusMaxHp;
  if (itemId === "vitalitate") {
    player.hp = nextLv >= MAX_ITEM_LEVEL ? player.maxHp : Math.min(player.maxHp, player.hp + 25);
    events?.push({ kind: "sfx", sound: "heal", x: player.x, z: player.z });
  }
  const evo = choice.kind === "evolve" ? EVOLUTIONS[itemId] : undefined;
  if (evo) {
    events?.push({ kind: "sfx", sound: "unlock", x: player.x, z: player.z });
    events?.push({ kind: "shockwave", x: player.x, z: player.z, radius: 7, color: "#ffd700" });
    events?.push({ kind: "toast", playerId: player.id, message: `Evoluție: ${evo.icon} ${evo.name}!`, accent: "#ffd700" });
  } else if (events) {
    const def = ITEM_MAP[itemId];
    events.push({
      kind: "toast",
      playerId: player.id,
      message: `${def.name}, nivel ${nextLv}${nextLv >= MAX_ITEM_LEVEL ? ", maximul" : ""}`,
      accent: def.accent,
    });
  }
  unlockDuos(player, events);
}

/** Duos cost no pick: they switch on as soon as both items reach DUO_LEVEL. */
function unlockDuos(player: PlayerState, events?: SimEvent[]): void {
  for (const id of eligibleSynergies(player.items, player.synergies)) {
    player.synergies.push(id);
    const syn = SYNERGY_MAP[id];
    events?.push({ kind: "sfx", sound: "unlock", x: player.x, z: player.z });
    events?.push({ kind: "shockwave", x: player.x, z: player.z, radius: 6, color: syn.accent });
    events?.push({ kind: "toast", playerId: player.id, message: `Duo: ${syn.icon} ${syn.name}!`, accent: syn.accent });
  }
}

export function chooseUpgrade(state: RunState, playerId: string, cardIndex: 0 | 1 | 2, events?: SimEvent[]): boolean {
  const player = state.players[playerId];
  if (!player || player.pendingLevelUps.length === 0) return false;
  const choices = player.pendingLevelUps[0]!;
  const choice = choices[cardIndex];
  if (!choice || !isChoiceEligible(player, choice)) return false;
  nextHand(player);
  grantChoice(state, player, choice, events);
  // In co-op you may choose while lying on the ground, but only a teammate can get you up
  if (player.status !== "alive") player.hp = 0;
  refreshStalePending(state, player);

  if (state.phase === "levelup") {
    const anyPending = state.playerOrder.some((pid) => (state.players[pid]?.pendingLevelUps.length ?? 0) > 0);
    if (!anyPending) state.phase = "playing";
  }
  return true;
}

/** Șpagă: gold for other cards than the ones on the table. False if nobody takes it, or there is not enough gold. */
export function bribe(state: RunState, playerId: string, events?: SimEvent[]): boolean {
  const player = state.players[playerId];
  if (!player || !canBribe(player)) return false;
  const price = bribePrice(player);
  if (player.gold < price) return false;
  const risk = bribeRisk(player);
  player.insisted += 1;
  if (risk > 0 && nextRand(state) < risk) {
    catchInTheAct(state, player, events);
    return true;
  }
  player.gold -= price;
  player.bribes += 1;
  player.pendingLevelUps[0] = dealAgain(() => nextRand(state), player, player.pendingLevelUps[0]!);
  events?.push({ kind: "sfx", sound: "cash", x: player.x, z: player.z });
  return true;
}

/** Only for the hand they saw: pressing twice must not pay for the cards that just came. */
function bribeForHand(state: RunState, playerId: string, hand: string, events: SimEvent[]): void {
  const top = state.players[playerId]?.pendingLevelUps[0];
  if (top && handKey(top) === hand) bribe(state, playerId, events);
}

/** Flagrant: the cards stay as they are, the gold is gone, and the handcuffs come from where nothing tall is in their way. */
function catchInTheAct(state: RunState, player: PlayerState, events?: SimEvent[]): void {
  player.gold = 0;
  player.caught = true;
  const colliders = syncActiveChunks(state);
  const openAir = (x: number, z: number): boolean => !segmentHitsCollider(x, z, player.x, player.z, ENEMY_ARCHETYPES.handcuff.radius, colliders, true);
  for (let i = 0; i < FLAGRANT_CUFFS; i++) {
    const at = pickSpawnPosition(() => nextRand(state), player.x, player.z, colliders, FLAGRANT_DISTANCE, FLAGRANT_DISTANCE + 5, openAir);
    if (at) spawnEnemy(state, "handcuff", at.x, at.z);
  }
  events?.push({ kind: "sfx", sound: "lose", x: player.x, z: player.z });
  events?.push({ kind: "toast", playerId: player.id, message: "Flagrant! Banii rămân probă la dosar. Vin cătușele!", accent: "#ff595e" });
}

function spawnEnemy(state: RunState, kind: EnemyKind, x: number, z: number): EnemyState {
  const arch = ENEMY_ARCHETYPES[kind];
  const diff = getDifficultyTier(state.elapsed);
  const coop = getCoopMultipliers(state.playerOrder.length);
  const teamHp = isBossKind(kind) ? coop.bossHpMult : coop.hpMult;
  const stageMult = getStageMultipliers(state.stage);
  // Bosses grow half as fast with time: a slow run meets a harder horde, not an endless boss fight
  const timeScale = kind === "bear" ? 1 : isBossKind(kind) ? 1 + (diff.hpScale - 1) * 0.4 : diff.hpScale;
  const mods = promiseMods(state.promises);
  const promiseHp = isBossKind(kind) ? mods.bossHp : mods.enemyHp;
  const position = isBossKind(kind) ? bossHpForStage(state.stage) : 1;
  const maxHp = Math.round(arch.baseHp * position * timeScale * teamHp * stageMult.hpMult * promiseHp);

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
    speed: arch.speed * mods.enemySpeed * (isBossKind(kind) ? 1 : diff.speedScale),
    damage: Math.round(arch.damage * stageMult.dmgMult * diff.dmgScale),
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
  if (kind === "anchor") enemy.guard = Math.round(maxHp * DESK_SHARE);
  state.enemies.push(enemy);
  return enemy;
}

/** Some come alone, some in twos, some as a squad (see SQUADS). Returns how many of the usual ones they stand in for. */
export function spawnSquad(state: RunState, kind: EnemyKind, x: number, z: number, colliders: readonly Collider[]): number {
  const { size, cost } = SQUADS[kind] ?? { size: 1, cost: 1 };
  const { radius, ignoreLow } = ENEMY_ARCHETYPES[kind];
  let leader: number | undefined;
  for (let k = 0; k < size && state.enemies.length < MAX_LIVE_ENEMIES; k++) {
    const jitterX = k === 0 ? 0 : (nextRand(state) - 0.5) * 2.4;
    const jitterZ = k === 0 ? 0 : (nextRand(state) - 0.5) * 2.4;
    const clear = resolveCircleWorld(x + jitterX, z + jitterZ, radius, colliders, ignoreLow);
    const e = spawnEnemy(state, kind, clear.x, clear.z);
    if (size < 3) continue;
    leader ??= e.id;
    e.pack = leader;
    e.rank = k;
  }
  return cost;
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

/** Takes HP after armor; a lethal blow either spends Imunitate Parlamentară or downs the player. */
function hurtPlayer(state: RunState, player: PlayerState, amount: number, by: Killer, events: SimEvent[]): void {
  if (player.law === "abuz" && player.freeHitIn <= 0) {
    player.freeHitIn = LAW_FREE_HIT_SEC;
    events.push({ kind: "shockwave", x: player.x, z: player.z, radius: 2.2, color: "#7f9cf0" });
    return;
  }
  player.hurtBy = by;
  const taken = ENEMY_DAMAGE * CHARACTERS[player.characterId].damageTakenMult * promiseMods(state.promises).enemyDamage * platformArmor(player);
  const dmg = Math.max(1, Math.round(Math.min(amount * taken, player.maxHp * MAX_HIT_SHARE)));
  player.hp = Math.max(0, player.hp - dmg);
  events.push({ kind: "damageNumber", x: player.x, z: player.z, amount: dmg, playerHit: true });
  if (player.characterId === "sosoaca") player.megaphoneCooldown = Math.max(0, player.megaphoneCooldown - RAGE_PER_HIT);
  if (player.hp > 0) return;
  if (state.config.rehearsal) {
    player.hp = player.maxHp;
    player.invulnTimer = 1;
    events.push({ kind: "toast", message: "La probă nu cade nimeni. Încă o dată!", accent: "#ffd23f" });
    return;
  }

  if (!player.immunityUsed && tickStats(state, player).immunity) {
    player.immunityUsed = true;
    player.hp = Math.round(player.maxHp * 0.35);
    player.invulnTimer = 2;
    events.push({ kind: "sfx", sound: "saved", x: player.x, z: player.z });
    events.push({ kind: "shockwave", x: player.x, z: player.z, radius: 9, color: "#52d17a" });
    events.push({ kind: "toast", message: `🛡️ IMUNITATE PARLAMENTARĂ! ${player.name} scapă de data asta.`, accent: "#52d17a" });
    return;
  }
  if (player.suspensionsLeft > 0) {
    player.suspensionsLeft -= 1;
    player.suspendedTimer = SUSPENDED_SECONDS;
    player.invulnTimer = SUSPENDED_SECONDS + 0.5;
    player.hp = Math.round(player.maxHp * SUSPENDED_HP_SHARE);
    events.push({ kind: "sfx", sound: "gavel", x: player.x, z: player.z });
    events.push({ kind: "toast", playerId: player.id, message: "⛔ SUSPENDAT! Nu poți fi atins. Fugi!", accent: "#4cc9f0" });
    return;
  }
  if (player.pardon) {
    player.pardon = false;
    player.hp = Math.round(player.maxHp * 0.45);
    player.invulnTimer = 2;
    events.push({ kind: "sfx", sound: "saved", x: player.x, z: player.z });
    events.push({ kind: "shockwave", x: player.x, z: player.z, radius: 9, color: "#ffd23f" });
    events.push({ kind: "toast", message: `📜 GRAȚIAT! ${player.name} e liber din nou.`, accent: "#ffd23f" });
    return;
  }
  player.status = "downed";
  player.falls += 1;
  player.reviveProgress = 0;
  if (state.playerOrder.length <= 1) {
    state.phase = "defeat";
  } else {
    events.push({ kind: "toast", message: `${player.name} a căzut! Stați aproape ca să se ridice.`, accent: "#ff595e" });
    checkTeamDefeat(state);
  }
}

function damagePlayer(state: RunState, player: PlayerState, amount: number, by: Killer, events: SimEvent[]): void {
  if (player.status !== "alive" || player.invulnTimer > 0) return;
  hurtPlayer(state, player, amount, by, events);
  player.invulnTimer = Math.max(player.invulnTimer, HIT_INVULN);
  player.hitFlashTimer = 0.22;
  events.push({ kind: "sfx", sound: "hurt", x: player.x, z: player.z });
}

const POCKET_MONEY = 8;

/** Cocalarii live off other people's gold. It comes back doubled when one goes down (see handleEnemyDeath). */
function pickPocket(thief: EnemyState, player: PlayerState, events: SimEvent[]): void {
  const taken = Math.min(POCKET_MONEY, player.gold);
  if (taken <= 0) return;
  player.gold -= taken;
  thief.loot = (thief.loot ?? 0) + taken;
  events.push({ kind: "burst", x: player.x, z: player.z, color: "#ffd23f", count: 6, scale: 0.8 });
}

function edgeDistance(p: PlayerState, e: EnemyState): number {
  return Math.max(0, Math.hypot(e.x - p.x, e.z - p.z) - e.radius);
}

/** Lightning stuns, but the same enemy only once in a while: otherwise fast lightning would freeze the horde for good. */
function stunFromSky(e: EnemyState, seconds: number, bossSeconds: number): void {
  if (e.primaryStunCooldown > 0) return;
  e.stunTimer = Math.max(e.stunTimer, standsFirm(e.kind) ? bossSeconds : seconds);
  e.primaryStunCooldown = 1.6;
}

/** What each base weapon sounds like in the hand, and on a head. */
const THROWN: Partial<Record<ProjectileKind, SoundName>> = { muzzle: "throwMuzzle", nokia: "throwPhone", whiskey: "throwGlass", cross: "throwCross" };
const LANDED: Partial<Record<ProjectileKind, SoundName>> = { muzzle: "hitMuzzle", nokia: "hitPhone", whiskey: "hitGlass", cross: "hitCross" };

/** Everything else a player fires counts as their primary weapon. */
const PROJECTILE_SOURCE: Partial<Record<ProjectileKind, DamageSource>> = {
  coin: "bancomat",
  butterfly: "fluturi",
  plic: "plic",
  ordonanta: "ordonanta",
};

/** A weapon hit: its damage, plus Moțiune Explozivă's blast when it is ready. Blasts never set off other blasts. */
function weaponHit(
  state: RunState,
  enemy: EnemyState,
  amount: number,
  ownerId: string,
  source: DamageSource,
  events: SimEvent[],
  crit = false,
): void {
  const { x, z } = enemy;
  damageEnemy(state, enemy, amount, ownerId, source, events, crit);
  const owner = state.players[ownerId];
  if (!owner || owner.explodeCooldown > 0) return;
  const stats = tickStats(state, owner);
  if (stats.explodeEvery === 0) return;
  owner.explodeCooldown = stats.explodeEvery;
  events.push({ kind: "shockwave", x, z, radius: stats.explodeRadius, color: "#ff7a2f" });
  events.push({ kind: "sfx", sound: "blast", x, z });
  const around = enemyGrid.query(x, z, stats.explodeRadius + 1.5, []);
  for (let i = 0; i < around.length; i++) {
    const e = around[i]!;
    if (e.hp > 0 && Math.hypot(e.x - x, e.z - z) <= stats.explodeRadius + e.radius) {
      damageEnemy(state, e, stats.explodeDamage, ownerId, "explosive", events);
    }
  }
}

function bossContext(state: RunState, dt: number, colliders: readonly Collider[], events: SimEvent[]): BossContext {
  return { state, dt, colliders, events, rand: () => nextRand(state), spawnEnemy: (kind, x, z) => spawnEnemy(state, kind, x, z) };
}

function damageEnemy(
  state: RunState,
  enemy: EnemyState,
  amount: number,
  ownerId: string | null,
  source: DamageSource,
  events: SimEvent[],
  crit = false,
  fromSpecial = false,
): void {
  if (enemy.hp <= 0 || enemy.phaseTransitionTimer > 0 || isUntouchable(enemy)) return;
  const owner = ownerId ? state.players[ownerId] : undefined;
  const style = owner ? platformDamageMult(owner, edgeDistance(owner, enemy), fromSpecial) : 1;
  if (owner?.platform === "tribun" && !fromSpecial) owner.megaphoneCooldown = Math.max(0, owner.megaphoneCooldown - TRIBUN_CD_PER_HIT);
  const dmg = Math.max(1, Math.round(amount * promiseMods(state.promises).damage * style));
  if (owner) owner.damageBy[source] = (owner.damageBy[source] ?? 0) + Math.min(dmg, enemy.hp);
  enemy.hp -= dmg;
  enemy.hitFlashTimer = 0.14;
  // As long as somebody writes for him, he stays on his feet
  if (enemy.hp < 1 && isHeld(state, enemy)) {
    enemy.hp = 1;
    return;
  }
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
  if (enemy.kind === "iliescu" && enemy.bossPhase < 3 && enemy.hp <= termEndsAt(enemy)) {
    endTerm(bossContext(state, 0, syncActiveChunks(state), events), enemy);
    return;
  }
  if (enemy.hp <= 0) {
    handleEnemyDeath(state, enemy, ownerId, events);
  }
}

function healFromKill(p: PlayerState, amount: number): void {
  if (p.status !== "alive") return;
  const heal = Math.min(amount, p.healBudget, p.maxHp - p.hp);
  if (heal <= 0) return;
  p.healBudget -= heal;
  p.hp += heal;
}

/**
 * Copying files and chasing thieves leave little time to fight, so each one drops experience: together, `levels` levels of
 * it by the time the polls open. Otherwise their bosses would meet a weaker team than the others do.
 */
function dropObjectiveReward(state: RunState, x: number, z: number, levels: number): void {
  const value = Math.round((state.xpToNext * getCoopMultipliers(state.playerOrder.length).spawnMult * levels) / Math.max(1, state.teleporter.needed));
  state.drops.push({ id: state.nextEntityId++, kind: "xp", x, z, value, age: 0 });
}

/** Tells the screen that somebody falls, and which way: away from whoever did it. */
function announceFall(enemy: EnemyState, by: PlayerState | undefined, events: SimEvent[]): void {
  const dx = by ? enemy.x - by.x : 0;
  const dz = by ? enemy.z - by.z : 0;
  const far = Math.hypot(dx, dz) || 1;
  const two = (v: number): number => Math.round(v * 100) / 100;
  events.push({ kind: "fell", id: enemy.id, dx: two(dx / far), dz: two(dz / far), force: two(Math.min(1, -enemy.hp / Math.max(1, enemy.maxHp))) });
}

/** With the troll gone, whoever he was holding up feels all of it at once. */
function dropHeld(state: RunState, troll: EnemyState, ownerId: string | null, events: SimEvent[]): void {
  const held = state.enemies.filter((e) => e.heldBy === troll.id);
  for (const e of held) {
    e.heldBy = undefined;
    if (e.hp > 1) continue;
    e.hp = 0;
    handleEnemyDeath(state, e, ownerId, events);
  }
}

/** The scooter rolls on without its rider, and over whoever is in the way. */
function rollScooter(state: RunState, rider: EnemyState, ownerId: string | null): void {
  const by = ownerId ? state.players[ownerId] : undefined;
  const dx = by ? rider.x - by.x : rider.vx;
  const dz = by ? rider.z - by.z : rider.vz;
  const d = Math.hypot(dx, dz);
  if (d < 0.1) return;
  const nx = dx / d;
  const nz = dz / d;
  for (const e of state.enemies) {
    if (e === rider || e.hp <= 0 || standsFirm(e.kind) || isUntouchable(e) || isConvinced(e) || e.territorialState === "idle") continue;
    const along = (e.x - rider.x) * nx + (e.z - rider.z) * nz;
    if (along < 0 || along > SCOOTER_ROLLS || Math.abs((e.x - rider.x) * nz - (e.z - rider.z) * nx) > e.radius + 0.5) continue;
    e.stunTimer = Math.max(e.stunTimer, 0.9);
    e.knockVx += nx * 9 * (1 - e.knockbackResist);
    e.knockVz += nz * 9 * (1 - e.knockbackResist);
  }
}

function handleEnemyDeath(state: RunState, enemy: EnemyState, ownerId: string | null, events: SimEvent[]): void {
  announceFall(enemy, ownerId ? state.players[ownerId] : undefined, events);
  // A shared account is worth nothing: no signature, no gold. Neither is anything that falls in a rehearsal
  if (enemy.copy || state.config.rehearsal) {
    if (enemy.kind === "troll") dropHeld(state, enemy, ownerId, events);
    if (enemy.kind === "paparazzi") rollScooter(state, enemy, ownerId);
    return;
  }
  state.totalKills += 1;
  if (enemy.kind === "troll") dropHeld(state, enemy, ownerId, events);
  if (enemy.kind === "paparazzi") rollScooter(state, enemy, ownerId);
  const objective = state.teleporter.objective;
  if (objective === "signatures" || (objective === "editors" && enemy.kind === "editor") || (objective === "thieves" && enemy.flee)) advanceObjective(state, 1, events);
  if (ownerId && state.players[ownerId]) {
    const killer = state.players[ownerId]!;
    killer.kills += 1;
    if (killer.platform === "baie" && edgeDistance(killer, enemy) <= BAIE_NEAR + 0.5) healFromKill(killer, BAIE_HEAL_PER_KILL);
    if (hasSynergy(killer.synergies, "miting_fulger")) killer.megaphoneCooldown = Math.max(0, killer.megaphoneCooldown - 0.3);
    if (killer.status === "alive" && hasSynergy(killer.synergies, "scutul_privilegiatilor")) {
      const kStats = tickStats(state, killer);
      const inAura =
        enemy.corruptedTimer > 0 ||
        (kStats.coruptiaRadius > 0 && Math.hypot(enemy.x - killer.x, enemy.z - killer.z) <= kStats.coruptiaRadius * SCUT_RADIUS_MULT + enemy.radius);
      if (inAura && killer.healBudget > 0 && killer.hp < killer.maxHp) {
        healFromKill(killer, 3);
      }
    }
  }

  if (enemy.flee) dropObjectiveReward(state, enemy.x, enemy.z, THIEF_LEVELS);
  if (enemy.loot && ownerId && state.players[ownerId]) {
    state.players[ownerId]!.gold += enemy.loot * 2;
    events.push({ kind: "sfx", sound: "coin", x: enemy.x, z: enemy.z });
  }

  // Team-fair gold bounty to every alive player (RoR2 style)
  const bounty =
    (enemy.goldValue / getCoopMultipliers(state.playerOrder.length).spawnMult) *
    promiseMods(state.promises).gold *
    (newsOnAir(state.news, "pomana") ? 3 : 1) *
    (enemy.kind === "paparazzi" && newsOnAir(state.news, "editie") ? 2 : 1);
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (p && p.status === "alive") {
      p.gold += Math.round(bounty * CHARACTERS[p.characterId].goldMult * lawMods(p.law).gold);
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
    events.push({ kind: "toast", message: "Redactor-Șef învins! Alege un bonus de 2 niveluri.", accent: "#ffd166" });
    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p) continue;
      offerChoices(state, p, rollChestChoices(() => nextRand(state), p));
    }
  }

  if (enemy.kind === "clone") popClone(bossContext(state, 0, [], events), enemy);

  if (isBossKind(enemy.kind) || enemy.id === state.teleporter.bossId) {
    state.teleporter.bossDefeated = true;
    for (const c of state.enemies) if (c.kind === "clone") c.hp = 0;
    leaveAir(Object.values(state.players));
    // What it had announced dies with it
    state.fireballs = state.fireballs.filter((f) => !f.fromBoss);
    const bossName = ENEMY_ARCHETYPES[enemy.kind].name;
    events.push({ kind: "sfx", sound: "bossDown", x: enemy.x, z: enemy.z });
    events.push({ kind: "shake", intensity: 0.9, x: enemy.x, z: enemy.z });
    events.push({
      kind: "toast",
      message:
        state.teleporter.charge >= 1
          ? `${bossName} a fost învins!`
          : `${bossName} a pierdut! Rămâi lângă urnă până se numără toate voturile.`,
      accent: "#ffd166",
    });
  }
}

function awardTeamXp(state: RunState, amount: number, events: SimEvent[]): void {
  // A team meets a bigger horde; its XP and gold are shared out so nobody levels faster than a solo player would
  state.teamXp += (amount * (newsOnAir(state.news, "pana") ? 2 : 1)) / getCoopMultipliers(state.playerOrder.length).spawnMult;
  let leveled = false;
  while (state.teamXp >= state.xpToNext) {
    state.teamXp -= state.xpToNext;
    state.teamLevel += 1;
    leveled = true;
    state.xpToNext = xpNeededForLevel(state.teamLevel);
    events.push({ kind: "sfx", sound: "powerup" });

    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p) continue;
      const choices: UpgradeChoice[] =
        state.teamLevel === PLATFORM_LEVEL && !p.platform
          ? rollPlatformOffer(normalizeSeed(state.baseSeedLabel), p.slot).map((platformId) => ({ kind: "platform", platformId }))
          : rollUpgradeChoices(() => nextRand(state), p);
      p.pendingLevelUps.push(choices);
    }
    if (state.config.pauseOnLevelUp) {
      state.phase = "levelup";
    }
  }
  if (leveled && !state.config.pauseOnLevelUp) shoveHordeBack(state, events);
}

function shoveHordeBack(state: RunState, events: SimEvent[]): void {
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (p && p.status === "alive") shoveFrom(state, p, COOP_LEVELUP_WAVE_RADIUS, 22, 0.9, "#72fff2", events);
  }
}

const PRESS: ReadonlySet<EnemyKind> = new Set<EnemyKind>(["reporter", "paparazzi", "anchor", "cameraman"]);

function isConvinced(e: EnemyState): boolean {
  return (e.convincedTimer ?? 0) > 0;
}

/** Vadim's Tirada: the toughest survivors among the press fight for him for a while. */
function convince(state: RunState, p: PlayerState, heard: EnemyState[], events: SimEvent[]): void {
  let free = MAX_CONVINCED;
  for (const e of state.enemies) if (isConvinced(e) && e.convincedBy === p.id && PRESS.has(e.kind)) free -= 1;
  const willing = heard.filter((e) => e.hp > 0 && PRESS.has(e.kind)).sort((a, b) => b.hp - a.hp);
  for (const e of willing.slice(0, Math.max(0, free))) {
    e.heldBy = undefined;
    e.windup = 0;
    e.convincedTimer = CONVINCED_SECONDS;
    e.convincedBy = p.id;
    e.stunTimer = 0;
    e.knockVx = 0;
    e.knockVz = 0;
    events.push({ kind: "shockwave", x: e.x, z: e.z, radius: 1.6, color: "#ffd166" });
    p.hp = Math.min(p.maxHp, p.hp + APPLAUSE_HP);
  }
}

/** A convinced enemy runs at the nearest one still against you and hits it. Player weapons pass through it. */
function updateConvinced(state: RunState, e: EnemyState, dt: number, colliders: readonly Collider[], events: SimEvent[]): void {
  e.convincedTimer = Math.max(0, (e.convincedTimer ?? 0) - dt);
  e.vx = 0;
  e.vz = 0;
  let foe: EnemyState | null = null;
  let best = 14;
  const near = enemyGrid.query(e.x, e.z, best, scratchNeighbors);
  for (let i = 0; i < near.length; i++) {
    const c = near[i]!;
    if (c === e || c.hp <= 0 || c.territorialState === "idle" || isConvinced(c) || isUntouchable(c)) continue;
    const d = Math.hypot(c.x - e.x, c.z - e.z) - c.radius;
    if (d < best) {
      best = d;
      foe = c;
    }
  }
  if (!foe) return;
  const dx = foe.x - e.x;
  const dz = foe.z - e.z;
  const dist = Math.hypot(dx, dz) || 1;
  e.yaw = Math.atan2(dx, dz);
  if (best > e.radius + 0.4) {
    const speed = Math.max(8, e.speed);
    e.vx = (dx / dist) * speed;
    e.vz = (dz / dist) * speed;
    const moved = moveCircleSubstepped(e.x, e.z, e.vx * dt, e.vz * dt, e.radius, colliders, e.ignoreLow);
    e.x = moved.x;
    e.z = moved.z;
  } else if (e.attackCooldown <= 0) {
    e.attackCooldown = 0.5;
    const boss = isBossKind(foe.kind);
    damageEnemy(state, foe, e.maxHp * (boss ? 0.03 : 0.2), e.convincedBy ?? "", "convinced", events, false, true);
    foe.stunTimer = Math.max(foe.stunTimer, boss ? 0 : 0.35);
  }
}

/** Pushes and stuns every regular enemy around the player; bosses and sleeping bears do not care. */
function shoveFrom(state: RunState, p: PlayerState, radius: number, force: number, stun: number, color: string, events: SimEvent[]): void {
  events.push({ kind: "shockwave", x: p.x, z: p.z, radius, color });
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    if (e.hp <= 0 || standsFirm(e.kind) || e.territorialState === "idle" || isConvinced(e) || isUntouchable(e)) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d > radius) continue;
    const push = force * (1 - e.knockbackResist);
    e.knockVx += (dx / d) * push;
    e.knockVz += (dz / d) * push;
    e.stunTimer = Math.max(e.stunTimer, stun);
  }
}

/** Style meter plus the platform's own effect: Fugarul's burning trail, Baricada's shove. `speed` is real movement, not input. */
function updatePlatform(state: RunState, p: PlayerState, stats: ComputedPlayerStats, speed: number, dt: number, events: SimEvent[]): void {
  let grazed = 0;
  if (p.platform === "fugar") {
    const near = enemyGrid.query(p.x, p.z, FUGAR_GRAZE_RADIUS + 1.5, scratchNeighbors);
    for (let i = 0; i < near.length; i++) if (near[i]!.hp > 0 && edgeDistance(p, near[i]!) <= FUGAR_GRAZE_RADIUS) grazed += 1;
  }
  p.platformMeter = stepPlatformMeter(p.platform, p.platformMeter, speed, stats.moveSpeed, p.dashTimer > 0, grazed, dt);
  if (p.platform === "baricada" && p.platformMeter >= 0.95) p.hp = Math.min(p.maxHp, p.hp + BARICADA_REGEN * dt);
  p.platformTimer = Math.max(0, p.platformTimer - dt);
  if (p.platformTimer > 0) return;
  if (p.platform === "fugar" && p.platformMeter > 0.35) {
    p.platformTimer = 0.3;
    spawnGroundZone(state, {
      ownerId: p.id,
      kind: "trail",
      x: p.x,
      z: p.z,
      radius: 2.4 * stats.areaMult,
      duration: 2.6,
      tickInterval: 0.35,
      damagePerTick: 60 * stats.lvlMult,
      slowFactor: 0,
      healPerTick: 0,
    });
  } else if (p.platform === "baricada" && p.platformMeter >= 0.95) {
    p.platformTimer = BARICADA_SHOVE_EVERY;
    shoveFrom(state, p, BARICADA_SHOVE_RADIUS, 24, 0.6, "#ff9f43", events);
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

/** Somebody a weapon that aims by itself would go for. */
function isTarget(e: EnemyState): boolean {
  return e.hp > 0 && e.territorialState !== "idle" && !isConvinced(e) && !isUntouchable(e) && !isHidden(e);
}

function findNearestEnemy(state: RunState, x: number, z: number, maxRange: number): EnemyState | null {
  let best: EnemyState | null = null;
  let bestDistSq = maxRange * maxRange;
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    if (!isTarget(e)) continue;
    const dSq = (e.x - x) * (e.x - x) + (e.z - z) * (e.z - z);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = e;
    }
  }
  return best;
}

const SEALED_HINT: Record<TeleporterState["objective"], string> = {
  signatures: "Secția e închisă: strânge întâi semnături, doborând inamici!",
  conference: "Secția e închisă: ține întâi conferința de presă!",
  files: "Secția e închisă: xeroxează întâi toate dosarele!",
  thieves: "Secția e închisă: prinde întâi hoții!",
  editors: "Secția e închisă: învinge întâi Redactorii-Șefi!",
};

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

  const bossPos = resolveCircleWorld(tp.x + 8.5, tp.z - 8.5, 1.4, colliders, true);
  const boss = spawnEnemy(state, tp.bossKind, bossPos.x, bossPos.z);
  tp.bossId = boss.id;
  events.push({ kind: "bossSpawned", x: boss.x, z: boss.z });
  events.push({ kind: "sfx", sound: tp.bossKind === "iliescu" ? "iliescu" : "bossComes", x: boss.x, z: boss.z });
  events.push({ kind: "shake", intensity: 0.85, x: boss.x, z: boss.z });
  events.push({
    kind: "toast",
    message: warpedAny ? "Coaliția e adunată. Rămâneți lângă urnă cât se numără voturile." : "Rămâi lângă urnă cât se numără voturile.",
    accent: "#66f0ff",
  });
}

function updatePlayerBriefcases(state: RunState, player: PlayerState, dt: number, events: SimEvent[]): void {
  const stats = tickStats(state, player);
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
    b.orbitRadius = (stats.valizaTwoOrbits && i % 2 === 1 ? 5.6 : 3.35) * (0.5 + 0.5 * stats.areaMult);
    b.x = player.x + Math.cos(b.angle) * b.orbitRadius;
    b.z = player.z + Math.sin(b.angle) * b.orbitRadius;

    for (const eidStr of Object.keys(b.hitCooldowns)) {
      const eid = Number(eidStr);
      const next = (b.hitCooldowns[eid] ?? 0) - dt;
      if (next <= 0) delete b.hitCooldowns[eid];
      else b.hitCooldowns[eid] = next;
    }

    const reach = 0.72 * stats.areaMult;
    const nearby = enemyGrid.query(b.x, b.z, reach + 0.85, scratchNeighbors);
    for (let j = 0; j < nearby.length; j++) {
      const e = nearby[j]!;
      if (e.hp <= 0 || b.hitCooldowns[e.id]) continue;
      if (Math.hypot(e.x - b.x, e.z - b.z) <= e.radius + reach) {
        b.hitCooldowns[e.id] = stats.valizaHitEvery;
        weaponHit(state, e, b.damage, player.id, "valiza", events);
        events.push({ kind: "sfx", sound: "case", x: e.x, z: e.z });
        const dx = e.x - player.x;
        const dz = e.z - player.z;
        const d = Math.hypot(dx, dz) || 1;
        const resist = 1 - e.knockbackResist;
        e.knockVx += (dx / d) * 7.5 * resist;
        e.knockVz += (dz / d) * 7.5 * resist;
        // Duo: Cont Offshore (valiza + bancomat) -> launch homing coin on hit
        if (hasSynergy(player.synergies, "cont_offshore") && player.offshoreCooldown <= 0) {
          player.offshoreCooldown = 0.12;
          let nextTarget: EnemyState | null = null;
          let bestD = 22 * 22;
          for (let k = 0; k < state.enemies.length; k++) {
            const cand = state.enemies[k]!;
            if (cand.id === e.id || !isTarget(cand)) continue;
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
            damage: (stats.bancomatDamage > 0 ? stats.bancomatDamage : stats.valizaDamage) * 1.6,
            radius: 0.3,
            life: 0,
            maxLife: 1.4,
            pierceLeft: 0,
            hitEnemyIds: nextTarget ? [e.id] : [],
            homingTurnRate: 6.5,
            knockback: 0,
          });
        }
      }
    }
  }
}

function updatePlayerTornadoes(state: RunState, player: PlayerState, dt: number, events: SimEvent[]): void {
  const stats = tickStats(state, player);
  const owned = state.tornadoes.filter((t) => t.ownerId === player.id);

  if (owned.length < stats.tornadoCount) {
    while (owned.length < stats.tornadoCount) {
      const t = {
        id: state.nextEntityId++,
        ownerId: player.id,
        angle: 0,
        orbitRadius: 5.8 + (owned.length % 2) * 1.4,
        x: player.x,
        z: player.z,
        damage: stats.tornadoDamage,
        tickTimer: 0,
      };
      state.tornadoes.push(t);
      owned.push(t);
    }
    // Spread them evenly again whenever one is added
    const baseAngle = owned[0]!.angle;
    for (let i = 0; i < owned.length; i++) owned[i]!.angle = baseAngle + (i * Math.PI * 2) / owned.length;
  }

  for (let i = 0; i < owned.length; i++) {
    const t = owned[i]!;
    t.damage = stats.tornadoDamage;
    t.angle += dt * stats.tornadoSpinSpeed;
    t.x = player.x + Math.cos(t.angle) * t.orbitRadius;
    t.z = player.z + Math.sin(t.angle) * t.orbitRadius;
    t.tickTimer -= dt;
    if (t.tickTimer <= 0) {
      t.tickTimer = stats.tornadoTick;
      const nearby = enemyGrid.query(t.x, t.z, stats.tornadoRadius, scratchNeighbors);
      for (let j = 0; j < nearby.length; j++) {
        const e = nearby[j]!;
        if (e.hp <= 0) continue;
        weaponHit(state, e, t.damage, player.id, "tornada", events);
        const dx = e.x - t.x;
        const dz = e.z - t.z;
        const d = Math.hypot(dx, dz) || 1;
        const resist = 1 - e.knockbackResist;
        e.knockVx += (dx / d) * 5.5 * resist;
        e.knockVz += (dz / d) * 5.5 * resist;
      }
    }
  }

  // Duo: Furtună Electorală (tornada + fluturi) -> every 1.6 s release 4 butterflies per tornado
  if (hasSynergy(player.synergies, "furtuna_electorala") && player.furtunaCooldown <= 0 && owned.length > 0) {
    player.furtunaCooldown = 1.6;
    const dmg = (stats.fluturiDamage > 0 ? stats.fluturiDamage : stats.tornadoDamage) * 1.3;
    for (let i = 0; i < owned.length; i++) {
      const t = owned[i]!;
      for (let k = 0; k < 4; k++) {
        const ang = t.angle + (k * Math.PI) / 2 + state.elapsed;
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
          homingTurnRate: 8.5,
          knockback: 0,
        });
      }
    }
  }
}

/** Moves the team to the next stage. `promise` counts only if it is on the current offer; without it, none is made. */
export function advanceStage(state: RunState, promise?: PromiseId): SimEvent[] {
  if (state.phase !== "stageclear" && state.phase !== "victory") return [];
  const made = promise !== undefined && state.promiseOffer.includes(promise) ? promise : undefined;
  if (made) state.promises.push(made);
  state.stage += 1;
  state.voted = state.stage % 3 === 1 ? [] : [...state.voted, state.teleporter.station];
  state.open = stationsFor(state.baseSeedLabel, state.stage, state.voted);

  state.enemies = [];
  state.projectiles = [];
  state.fireballs = [];
  state.sweepBeams = [];
  state.mortars = [];
  state.groundZones = [];
  state.tornadoes = [];
  state.briefcases = [];
  // The city stays as the team left it; only the bears come back to their bins
  state.activeChunks = {};
  state.chests = {};
  const from = state.teleporter;
  state.teleporter = makeStation(state.seed, state.stage, state.playerOrder.length, nearestStation(state.open, from.x, from.z), false);
  state.awayBoss = null;
  const newCycle = state.stage % 3 === 1;
  if (newCycle) state.places = freshPlaces(state.elapsed);
  state.promiseOffer = [];
  state.news = null;
  state.nextNewsAtSec = state.elapsed + FIRST_NEWS_AT_SEC;
  state.duelTimer = DUEL_GAP_SEC;
  state.spawnAccumulator = 0.6;
  state.nextEliteAtSec = state.elapsed + 120;

  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p) continue;
    if (newCycle) p.visited = [];
    p.ride = null;
    p.hold = 0;
    p.platformMeter = 0;
    p.platformTimer = 0;
    p.immunityUsed = false;
    p.falls = 0;
    const stats = playerStats(state, p);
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
    p.sprintTimer = 0;
    p.suspendedTimer = 0;
    p.gold += 40;
    p.pendingLevelUps.push(rollUpgradeChoices(() => nextRand(state), p));
  }

  syncActiveChunks(state);
  state.phase = state.config.pauseOnLevelUp ? "levelup" : "playing";

  const next = state.open[0] === "parlament" ? "urmează Palatul Parlamentului" : "alege următorul cartier";
  return [
    { kind: "toast", message: `Ai primit 40 de aur și un upgrade. Acum, ${next}!`, accent: "#ffd166" },
    ...(made
      ? [{ kind: "toast" as const, message: `Ai promis: «${PROMISE_MAP[made].name}»`, accent: PROMISE_MAP[made].accent }]
      : []),
  ];
}

function tickNews(state: RunState, dt: number, alive: readonly PlayerState[], colliders: readonly Collider[], events: SimEvent[]): void {
  if (state.news && state.news.remaining > 0) {
    state.news.remaining = Math.max(0, state.news.remaining - dt);
    if (state.news.remaining === 0) state.nextNewsAtSec = state.elapsed + NEWS_GAP_SEC;
    return;
  }
  // Boss fights are busy enough: the next story waits until the Teleporter event is over
  if (state.elapsed < state.nextNewsAtSec || state.teleporter.activated || alive.length === 0) return;
  const kind = pickNews(() => nextRand(state), state.news?.kind ?? null);
  const def = NEWS[kind];
  state.news = { kind, remaining: def.duration };
  events.push({ kind: "sfx", sound: "news" });
  if (kind === "editie") {
    for (let i = 0; i < 8 + 2 * alive.length && state.enemies.length < MAX_LIVE_ENEMIES; i++) {
      const target = alive[i % alive.length]!;
      const pos = pickSpawnPosition(() => nextRand(state), target.x, target.z, colliders, 20, 28, (x, z) => reachable(state, x, z, target));
      if (pos) spawnEnemy(state, "paparazzi", pos.x, pos.z);
    }
  }
}

/** Streets the horde can come from: on foot, not through the river, and not from the other side of the city's edge. */
function reachable(state: RunState, x: number, z: number, player: PlayerState): boolean {
  return edgeShare(x, z) < 0.97 && !inWater(x, z) && flowTo(state, player).distance(x, z) < 70;
}

function spawnSpot(state: RunState, target: PlayerState, colliders: readonly Collider[]): { x: number; z: number } | null {
  return pickSpawnPosition(() => nextRand(state), target.x, target.z, colliders, 26, 36, (x, z) => reachable(state, x, z, target));
}

/** Keeps the invited ones on the stage: whoever falls is replaced after a moment. */
function rehearse(state: RunState, kind: EnemyKind, alive: readonly PlayerState[], colliders: readonly Collider[]): void {
  const target = alive[0];
  if (!target || state.tick % 45 !== 0) return;
  const { who, gold } = castFor(kind);
  if (target.gold < gold) target.gold = gold;
  for (const [each, squads] of who) {
    const here = state.enemies.filter((e) => e.kind === each && e.hp > 0 && !e.copy).length;
    if (here > (squads - 1) * (SQUADS[each]?.size ?? 1) || !hasRoomFor(state, each)) continue;
    const pos = pickSpawnPosition(() => nextRand(state), target.x, target.z, colliders, 14, 22, (x, z) => reachable(state, x, z, target));
    if (!pos) continue;
    const before = state.enemies.length;
    spawnSquad(state, each, pos.x, pos.z, colliders);
    // Long enough on their feet to show what they do
    if (each !== "bot") for (const e of state.enemies.slice(before)) Object.assign(e, { hp: e.hp * REHEARSAL_HP, maxHp: e.maxHp * REHEARSAL_HP, guard: e.guard && e.guard * REHEARSAL_HP });
  }
}

function crowdContext(state: RunState, dt: number, colliders: readonly Collider[], events: SimEvent[]): CrowdContext {
  return {
    ...bossContext(state, dt, colliders, events),
    hurt: (p, amount, by) => damagePlayer(state, p, amount, by, events),
    shove: (p, dx, dz) => {
      if (p.invulnTimer > HIT_INVULN) return;
      const at = moveCircleSubstepped(p.x, p.z, dx, dz, PLAYER_RADIUS, colliders, false);
      p.x = at.x;
      p.z = at.z;
    },
    slow: (p, factor, seconds) => {
      p.slowFactor = Math.max(p.slowFactor, factor);
      p.slowTimer = Math.max(p.slowTimer, seconds);
    },
  };
}

function campaignContext(state: RunState, dt: number, colliders: readonly Collider[], events: SimEvent[]): CampaignContext {
  return {
    ...bossContext(state, dt, colliders, events),
    reachable: (x, z, player) => reachable(state, x, z, player),
    advance: (amount) => advanceObjective(state, amount, events),
    reward: (x, z) => dropObjectiveReward(state, x, z, FILE_LEVELS),
  };
}

function placesContext(state: RunState, dt: number, colliders: readonly Collider[], events: SimEvent[]): PlacesContext {
  return {
    ...bossContext(state, dt, colliders, events),
    spawnSpot: (near) => spawnSpot(state, near, colliders),
    offer: (player, choices) => offerChoices(state, player, choices),
    refreshCards: (player) => refreshStalePending(state, player),
    hurtPlayer: (player, amount) => damagePlayer(state, player, amount, "train", events),
    hurtEnemy: (enemy, amount) => damageEnemy(state, enemy, isBossKind(enemy.kind) ? amount * 0.4 : amount, null, "primary", events),
    chestCost: (player) => chestCostForPlayer(player, state.promises),
  };
}

function tickObjective(state: RunState, dt: number, alive: readonly PlayerState[], colliders: readonly Collider[], events: SimEvent[]): void {
  const tp = state.teleporter;
  if (!tp.chosen || tp.activated || !isTeleporterSealed(tp) || alive.length === 0) return;
  if (tp.objective === "conference") {
    const inside = alive.filter((p) => Math.hypot(p.x - tp.objX, p.z - tp.objZ) <= CONFERENCE_RADIUS).length;
    if (inside > 0) advanceObjective(state, dt * (1 + 0.25 * (inside - 1)), events);
  } else if (tp.objective === "editors") {
    if (state.enemies.some((e) => e.kind === "editor" && e.hp > 0)) return;
    state.duelTimer -= dt;
    if (state.duelTimer > 0) return;
    const target = alive[Math.floor(nextRand(state) * alive.length)]!;
    const pos = spawnSpot(state, target, colliders);
    if (!pos) return;
    state.duelTimer = DUEL_GAP_SEC;
    spawnEnemy(state, "editor", pos.x, pos.z);
    events.push({ kind: "sfx", sound: "elite", x: pos.x, z: pos.z });
    events.push({ kind: "toast", message: `Duel ${tp.progress + 1}/${tp.needed}: un Redactor-Șef vine după tine!`, accent: "#ffd166" });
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
        if (inp?.pickCardIndex !== undefined) chooseUpgrade(state, pid, inp.pickCardIndex, events);
        if (inp?.bribeFor !== undefined) bribeForHand(state, pid, inp.bribeFor, events);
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
    if (e.hp > 0 && !isConvinced(e) && !isUntouchable(e)) enemyGrid.insert(e);
  }

  // 1. Update players
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p) continue;
    const inp = inputsByPlayer[pid];
    if (inp) {
      p.lastInputSeq = inp.seq;
      const hand = p.pendingLevelUps[0];
      if (inp.pickCardIndex !== undefined && hand && (inp.pickCardKind ?? hand[0]!.kind) === hand[0]!.kind) {
        chooseUpgrade(state, pid, inp.pickCardIndex, events);
      }
      if (inp.bribeFor !== undefined) bribeForHand(state, pid, inp.bribeFor, events);
    }

    const stats = tickStats(state, p);
    p.maxHp = stats.maxHp + p.bonusMaxHp;

    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.megaphoneCooldown = Math.max(0, p.megaphoneCooldown - dt);
    p.megaphoneAnimTimer = Math.max(0, p.megaphoneAnimTimer - dt);
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.hitFlashTimer = Math.max(0, p.hitFlashTimer - dt);
    p.slowTimer = Math.max(0, p.slowTimer - dt);
    if (p.slowTimer === 0) p.slowFactor = 0;
    p.healBudget = Math.min(8, p.healBudget + 8 * dt);
    p.explodeCooldown = Math.max(0, p.explodeCooldown - dt);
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
    p.freeHitIn = Math.max(0, p.freeHitIn - dt);
    p.liveTimer = Math.max(0, p.liveTimer - dt);

    if (p.status !== "alive") {
      p.vx = 0;
      p.vz = 0;
      continue;
    }

    // Passive regen
    if (p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + stats.hpRegen * dt);
    }
    // "Dâmboviță, apă dulce, cine-o bea nu se mai duce": it heals the badly hurt, but nobody walks fast in it
    if (p.hp < p.maxHp * RIVER_HEALS_TO && inWater(p.x, p.z)) p.hp += p.maxHp * RIVER_HEAL * dt;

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
      events.push({ kind: "sfx", sound: "dodge", x: p.x, z: p.z });
      events.push({ kind: "burst", x: p.x, z: p.z, color: "#ffd98c", count: 8, scale: 0.7 });
    }

    const suspended = p.suspendedTimer > 0;
    if (suspended) {
      p.suspendedTimer = Math.max(0, p.suspendedTimer - dt);
      if (p.suspendedTimer === 0) {
        shoveFrom(state, p, 8, 22, 0.9, "#4cc9f0", events);
        events.push({ kind: "sfx", sound: "saved", x: p.x, z: p.z });
        const left = p.suspensionsLeft === 1 ? "Mai ai o suspendare." : "A fost ultima.";
        events.push({ kind: "toast", playerId: p.id, message: `🗳️ REFERENDUM! Ai revenit. ${left}`, accent: "#4cc9f0" });
      }
    }

    const sprinting = Boolean(inp?.sprint) && mLen > 0.1;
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
    updatePlatform(state, p, stats, Math.hypot(moved.x - p.x, moved.z - p.z) / dt, dt, events);
    p.x = moved.x;
    p.z = moved.z;

    // On the run, homing shots barely steer
    const homing = 1 - 0.65 * aimSway(p);

    // Primary fire (character-specific)
    if (inp?.fire && p.fireCooldown <= 0 && !suspended) {
      const prim = CHARACTERS[p.characterId].primary;
      const projSpeed = prim.speed * stats.projectileSpeedMult;
      const column = hasSynergy(p.synergies, "coloana_oficiala") && p.dashCooldown > 0 ? 2 : 1;
      const rain = hasSynergy(p.synergies, "ploaie_de_amendamente");
      p.fireCooldown = 1 / (stats.primaryRate * column);
      const count = stats.projectileCount;
      const baseAngle = p.yaw;
      for (let i = 0; i < count; i++) {
        const frac = count === 1 ? 0 : i / (count - 1) - 0.5;
        const ang = baseAngle + frac * stats.multishotTotalArcRad + swayAngle(state, p);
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
          damage: stats.primaryDamage * (rain ? 1.6 : 1),
          radius: prim.radius * stats.areaMult,
          life: 0,
          maxLife: prim.range / projSpeed,
          pierceLeft: stats.pierce,
          hitEnemyIds: [],
          homingTurnRate: rain ? 5 * homing : 0,
          knockback: prim.knockback,
          stunDuration: prim.stun,
          splashRadius: prim.splashRadius * stats.areaMult,
          splashRatio: prim.splashRatio,
        });
      }
      events.push({ kind: "sfx", sound: THROWN[prim.kind] ?? "papers", x: p.x, z: p.z });
    }

    // Character-specific Active Special (RMB / E; keeps megaphone* field names)
    if (inp?.megaphone && p.megaphoneCooldown <= 0 && !suspended) {
      const spec = CHARACTERS[p.characterId].special;
      p.megaphoneCooldown = stats.specialCooldown;
      p.megaphoneAnimTimer = 0.95;
      events.push({ kind: "sfx", sound: spec.sound, x: p.x, z: p.z });
      events.push({ kind: "shake", intensity: 0.45, x: p.x, z: p.z });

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

      // Everyone the Special catches, with the direction to push them. Tribunul hits harder the more there are.
      const caught: { e: EnemyState; nx: number; nz: number }[] = [];
      if (spec.kind !== "whiskey") {
        const fx = Math.sin(p.yaw);
        const fz = Math.cos(p.yaw);
        const cosHalf = Math.cos(spec.angleRad * 0.5);
        const near = enemyGrid.query(p.x, p.z, stats.specialRadius + 1.5, scratchNeighbors);
        for (let i = 0; i < near.length; i++) {
          const e = near[i]!;
          const dx = e.x - p.x;
          const dz = e.z - p.z;
          const dist = Math.hypot(dx, dz);
          if (e.hp <= 0 || dist > stats.specialRadius + e.radius) continue;
          const nx = dist > 1e-4 ? dx / dist : fx;
          const nz = dist > 1e-4 ? dz / dist : fz;
          if (spec.kind === "cone" && dist > e.radius && nx * fx + nz * fz < cosHalf) continue;
          caught.push({ e, nx, nz });
        }
      }
      const tribun = p.platform === "tribun";

      if (spec.kind === "wave") {
        events.push({ kind: "shockwave", x: p.x, z: p.z, radius: stats.specialRadius, color: "#ff5a36" });
        healAllies(stats.specialRadius, spec.heal * stats.specialHealMult);
      } else if (spec.kind === "cone") {
        events.push({ kind: "cone", x: p.x, z: p.z, yaw: p.yaw, angleRad: spec.angleRad, radius: stats.specialRadius, color: "#ff4d5a" });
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
        spawnGroundZone(state, {
          ownerId: p.id,
          kind: "holy",
          x: p.x,
          z: p.z,
          radius: 6.2 * stats.specialRadiusMult,
          duration: 4.0,
          tickInterval: 0.5,
          damagePerTick: 14 * stats.specialDmgMult * (tribun ? TRIBUN_ZONE_MULT : 1),
          slowFactor: 0,
          healPerTick: 0.6 * stats.specialHealMult,
        });
      } else {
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

      const damage = stats.specialDamage * (tribun ? tribunSpecialMult(caught.length) : 1);
      for (const { e, nx, nz } of caught) {
        damageEnemy(state, e, damage, p.id, "special", events, true, true);
        const resist = 1 - e.knockbackResist;
        e.knockVx += nx * spec.knockback * resist;
        e.knockVz += nz * spec.knockback * resist;
        if (spec.stun > 0) e.stunTimer = Math.max(e.stunTimer, standsFirm(e.kind) ? 0.25 : spec.stun * stats.specialStunMult);
      }
      if (p.characterId === "vadim") convince(state, p, caught.map((c) => c.e), events);
    }

    // Auto-weapons
    if (stats.bancomatInterval > 0 && p.bancomatCooldown <= 0) {
      const target = findNearestEnemy(state, p.x, p.z, 24);
      if (target) {
        p.bancomatCooldown = stats.bancomatInterval;
        const baseAng = Math.atan2(target.x - p.x, target.z - p.z);
        for (let i = 0; i < stats.bancomatCount; i++) {
          const offset = (i - (stats.bancomatCount - 1) / 2) * 0.14;
          const ang = baseAng + offset + swayAngle(state, p);
          state.projectiles.push({
            id: state.nextEntityId++,
            ownerId: p.id,
            kind: "coin",
            x: p.x,
            z: p.z,
            vx: Math.sin(ang) * 24,
            vz: Math.cos(ang) * 24,
            damage: stats.bancomatDamage,
            radius: 0.3 * stats.areaMult,
            life: 0,
            maxLife: 1.4,
            pierceLeft: stats.homingPierce,
            hitEnemyIds: [],
            homingTurnRate: 6.5 * homing,
            knockback: 0,
          });
        }
        events.push({ kind: "sfx", sound: "atm", x: p.x, z: p.z });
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
            radius: 0.35 * stats.areaMult,
            life: 0,
            maxLife: 2.6,
            pierceLeft: stats.homingPierce,
            hitEnemyIds: [],
            homingTurnRate: 8.5 * homing,
            knockback: 0,
          });
        }
        events.push({ kind: "sfx", sound: "flutter", x: p.x, z: p.z });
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
        const ang = p.yaw + offset + swayAngle(state, p);
        const dx = Math.sin(ang);
        const dz = Math.cos(ang);
        state.projectiles.push({
          id: state.nextEntityId++,
          ownerId: p.id,
          kind: "plic",
          x: p.x + dx * 0.9,
          z: p.z + dz * 0.9,
          vx: dx * 26 * stats.projectileSpeedMult,
          vz: dz * 26 * stats.projectileSpeedMult,
          damage: stats.plicDamage,
          radius: 0.45 * stats.areaMult,
          life: 0,
          maxLife: 1.15,
          pierceLeft: 99,
          hitEnemyIds: [],
          homingTurnRate: 0,
          knockback: 3.5,
        });
      }
      events.push({ kind: "sfx", sound: "envelope", x: p.x, z: p.z });
    }

    // Directional 2: Ordonanța de Urgență (OUG fan shotgun along aim cursor with heavy knockback)
    if (stats.ordonantaInterval > 0 && p.ordonantaCooldown <= 0) {
      p.ordonantaCooldown = stats.ordonantaInterval;
      // Evolved: the volley covers the full circle
      const fanArc = stats.ordonantaFullCircle ? (2 * Math.PI * (stats.ordonantaCount - 1)) / stats.ordonantaCount : (42 * Math.PI) / 180;
      for (let i = 0; i < stats.ordonantaCount; i++) {
        const frac = stats.ordonantaCount === 1 ? 0 : i / (stats.ordonantaCount - 1) - 0.5;
        const ang = p.yaw + frac * fanArc + swayAngle(state, p);
        const dx = Math.sin(ang);
        const dz = Math.cos(ang);
        state.projectiles.push({
          id: state.nextEntityId++,
          ownerId: p.id,
          kind: "ordonanta",
          x: p.x + dx * 0.85,
          z: p.z + dz * 0.85,
          vx: dx * 22 * stats.projectileSpeedMult,
          vz: dz * 22 * stats.projectileSpeedMult,
          damage: stats.ordonantaDamage,
          radius: 0.42 * stats.areaMult,
          life: 0,
          maxLife: 0.72,
          pierceLeft: 1 + stats.weaponPierce,
          hitEnemyIds: [],
          homingTurnRate: 0,
          knockback: 11,
        });
      }
      events.push({ kind: "sfx", sound: "papers", x: p.x, z: p.z });
      p.ordonantaCastCount += 1;
      // Duo: Breaking News de Noapte (ordonanta + microfon) -> every 2nd cast triggers 5 sky beams
      if (hasSynergy(p.synergies, "breaking_news") && p.ordonantaCastCount % 2 === 0) {
        const cands = state.enemies
          .filter((e) => isTarget(e) && Math.hypot(e.x - p.x, e.z - p.z) <= 18)
          .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
        const beamDmg = (stats.microfonDamage > 0 ? stats.microfonDamage : stats.ordonantaDamage) * 1.5;
        for (let i = 0; i < Math.min(5, cands.length); i++) {
          const t = cands[i]!;
          damageEnemy(state, t, beamDmg, p.id, "breaking_news", events, true);
          stunFromSky(t, 0.5, 0.15);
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
        .filter((e) => isTarget(e) && Math.hypot(e.x - p.x, e.z - p.z) <= 19)
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      if (candidates.length > 0) {
        p.microfonCooldown = stats.microfonInterval;
        const strikeCount = Math.min(stats.microfonTargets, candidates.length);
        for (let i = 0; i < strikeCount; i++) {
          const target = candidates[i]!;
          // On the run, half of the strikes land next to their target
          const missed = p.sprintTimer > 0 && nextRand(state) < 0.5 * aimSway(p);
          const x = target.x + (missed ? 2.4 : 0);
          const z = target.z + (missed ? 1.2 : 0);
          if (!missed) {
            weaponHit(state, target, stats.microfonDamage, p.id, "microfon", events, true);
            stunFromSky(target, stats.microfonStun, 0.1);
          }
          events.push({ kind: "beam", x, z, color: "#ff66c4" });
          events.push({ kind: "shockwave", x, z, radius: 1.5, color: "#ffd166" });
        }
        events.push({ kind: "sfx", sound: "mic", x: p.x, z: p.z });
      }
    }

    // Auto-aim 2: Sarma de Protocol (parabolic mortar AoE onto nearest enemies)
    if (stats.sarmaInterval > 0 && p.sarmaCooldown <= 0) {
      const candidates = state.enemies
        .filter((e) => isTarget(e) && Math.hypot(e.x - p.x, e.z - p.z) <= 22)
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      if (candidates.length > 0) {
        p.sarmaCooldown = stats.sarmaInterval;
        const hasBanchet = hasSynergy(p.synergies, "banchet_de_criza");
        const sarmaRadius = hasBanchet ? stats.sarmaRadius * 1.6 : stats.sarmaRadius;
        for (let i = 0; i < stats.sarmaCount; i++) {
          const target = candidates[i % candidates.length]!;
          const off = 4.5 * aimSway(p);
          const strayX = off > 0 ? (nextRand(state) * 2 - 1) * off : 0;
          const strayZ = off > 0 ? (nextRand(state) * 2 - 1) * off : 0;
          state.mortars.push({
            id: state.nextEntityId++,
            ownerId: p.id,
            kind: "sarma",
            startX: p.x,
            startZ: p.z,
            targetX: target.x + target.vx * 0.35 + strayX,
            targetZ: target.z + target.vz * 0.35 + strayZ,
            radius: sarmaRadius,
            damage: stats.sarmaDamage,
            elapsed: 0,
            flightDuration: 0.72,
          });
        }
        events.push({ kind: "sfx", sound: "lob", x: p.x, z: p.z });
      }
    }

    // Aura: Corupția (Vampire Survivors garlic-style continuous toxic cloud)
    if (stats.coruptiaInterval > 0 && p.coruptiaCooldown <= 0) {
      p.coruptiaCooldown = stats.coruptiaInterval;
      const hasScut = hasSynergy(p.synergies, "scutul_privilegiatilor");
      const auraRadius = hasScut ? stats.coruptiaRadius * SCUT_RADIUS_MULT : stats.coruptiaRadius;
      const auraDmg = hasScut ? stats.coruptiaDamage * 1.6 : stats.coruptiaDamage;
      const nearby = enemyGrid.query(p.x, p.z, auraRadius + 1.5, scratchNeighbors);
      for (let i = 0; i < nearby.length; i++) {
        const e = nearby[i]!;
        if (e.hp <= 0) continue;
        const dx = e.x - p.x;
        const dz = e.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= auraRadius + e.radius) {
          e.corruptedTimer = Math.max(e.corruptedTimer, 0.6);
          weaponHit(state, e, auraDmg, p.id, "coruptia", events);
          const nx = dist > 1e-4 ? dx / dist : 1;
          const nz = dist > 1e-4 ? dz / dist : 0;
          const resist = 1 - e.knockbackResist;
          e.knockVx += nx * stats.coruptiaKnockback * resist;
          e.knockVz += nz * stats.coruptiaKnockback * resist;
        }
      }
    }

    // Contextual interaction [F]: Chest or Teleporter
    if (inp?.interact && !state.config.rehearsal) {
      if (!p.interactConsumed) {
        let didInteract = false;
        // Priority 1: the ballot box, to sign up and later to open the polls
        const signing = signUpAt(state, p.x, p.z);
        if (signing) {
          signUp(state, signing, events);
          didInteract = true;
        } else if (
          state.teleporter.chosen &&
          !state.teleporter.activated &&
          Math.hypot(p.x - state.teleporter.x, p.z - state.teleporter.z) <= BALLOT_RADIUS
        ) {
          if (!isTeleporterSealed(state.teleporter)) {
            activateTeleporter(state, colliders, events);
          } else {
            events.push({ kind: "toast", playerId: p.id, message: SEALED_HINT[state.teleporter.objective], accent: "#ffd166" });
          }
          didInteract = true;
        }
        // Priority 2: a place that gives something
        if (!didInteract) didInteract = usePlace(placesContext(state, dt, colliders, events), p);
        // Priority 3: Nearest unopened chest within range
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
            const cost = chestCostForPlayer(p, state.promises);
            if (p.gold >= cost) {
              p.gold -= cost;
              p.chestsOpened += 1;
              chest.opened = true;
              state.openedChestIds[chest.id] = true;
              offerChoices(state, p, rollChestChoices(() => nextRand(state), p));
              events.push({ kind: "chestOpened", chestId: chest.id, playerId: p.id });
              events.push({ kind: "sfx", sound: "chest", x: chest.x, z: chest.z });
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
        // Every fall in the same stage makes the next rescue slower
        downed.reviveProgress += dt / (1 + 0.6 * Math.max(0, downed.falls - 1));
        if (downed.reviveProgress >= REVIVE_DURATION) {
          downed.status = "alive";
          downed.hp = Math.round(downed.maxHp * 0.35);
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
      // Looking for the nearest enemy is the costly part, so each projectile does it in turn, or when its target dies
      if (!proj.target || proj.target.hp <= 0 || (state.tick + proj.id) % HOMING_RETARGET_TICKS === 0) {
        proj.target = findNearestEnemy(state, proj.x, proj.z, 22);
      }
      const target = proj.target;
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
        if (deskStops(e, proj.vx, proj.vz)) {
          // It stays in the desk, however far it would have gone
          e.guard! -= Math.max(1, proj.damage);
          const broken = e.guard! <= 0;
          if (broken) {
            e.guard = 0;
            e.stunTimer = Math.max(e.stunTimer, DESK_BROKEN_SEC);
          }
          events.push({ kind: "sfx", sound: broken ? "deskBreaks" : "desk", x: e.x, z: e.z });
          events.push({ kind: "burst", x: proj.x, z: proj.z, color: "#ffffff", count: broken ? 12 : 3, scale: broken ? 1.1 : 0.5 });
          consumed = true;
          break;
        }
        const wasCorrupted = e.corruptedTimer > 0;
        weaponHit(state, e, proj.damage, proj.ownerId, PROJECTILE_SOURCE[proj.kind] ?? "primary", events);
        events.push({ kind: "sfx", sound: LANDED[proj.kind] ?? "hit", x: e.x, z: e.z });
        // Duo: Mită Sistemică (coruptia + plic) -> toxic cloud on hitting corrupted enemy
        if (proj.kind === "plic") {
          const owner = state.players[proj.ownerId];
          if (owner && hasSynergy(owner.synergies, "mita_sistemica") && owner.mitaCooldown <= 0) {
            const oStats = tickStats(state, owner);
            const auraMult = hasSynergy(owner.synergies, "scutul_privilegiatilor") ? SCUT_RADIUS_MULT : 1;
            const inAura =
              wasCorrupted ||
              (oStats.coruptiaRadius > 0 && Math.hypot(e.x - owner.x, e.z - owner.z) <= oStats.coruptiaRadius * auraMult + e.radius);
            if (inAura) {
              owner.mitaCooldown = 0.25;
              spawnGroundZone(state, {
                ownerId: owner.id,
                kind: "toxic",
                x: e.x,
                z: e.z,
                radius: 4,
                duration: 3.5,
                tickInterval: 0.45,
                damagePerTick: 40 * oStats.lvlMult,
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

        if (proj.stunDuration && proj.stunDuration > 0 && !standsFirm(e.kind) && e.primaryStunCooldown <= 0) {
          const stunDur = e.kind === "editor" ? 0.1 : proj.stunDuration;
          e.stunTimer = Math.max(e.stunTimer, stunDur);
          e.primaryStunCooldown = 0.9;
        }

        // Innate splash (Becali's holy crosses)
        const splashR = proj.splashRadius ?? 0;
        const splashDmg = proj.damage * (proj.splashRatio ?? 0);
        if (splashR > 0 && splashDmg > 0) {
          events.push({ kind: "shockwave", x: proj.x, z: proj.z, radius: splashR, color: "#ffe875" });
          const splashTargets = enemyGrid.query(proj.x, proj.z, splashR + 1.5, []);
          for (let s = 0; s < splashTargets.length; s++) {
            const se = splashTargets[s]!;
            if (se.id !== e.id && se.hp > 0 && Math.hypot(se.x - proj.x, se.z - proj.z) <= splashR + se.radius) {
              damageEnemy(state, se, splashDmg, proj.ownerId, "primary", events);
            }
          }
        }

        if (proj.pierceLeft > 0) {
          proj.pierceLeft -= 1;
          if (proj.kind !== "plic") proj.damage *= PIERCE_FALLOFF;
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
      events.push({ kind: "sfx", sound: isWhiskey ? "glass" : "splat", x: m.targetX, z: m.targetZ });
      const hits = enemyGrid
        .query(m.targetX, m.targetZ, hitRadius + 1.5, scratchNeighbors)
        .filter((e) => e.hp > 0 && Math.hypot(e.x - m.targetX, e.z - m.targetZ) <= hitRadius + e.radius);
      const tribun = owner?.platform === "tribun";
      for (const e of hits) {
        if (!isWhiskey) {
          weaponHit(state, e, m.damage, m.ownerId, "sarma", events, true);
          continue;
        }
        damageEnemy(state, e, m.damage * (tribun ? tribunSpecialMult(hits.length) : 1), m.ownerId, "special", events, true, true);
        if (e.hp > 0) {
          e.slowFactor = Math.max(e.slowFactor, 0.55);
          e.slowTimer = Math.max(e.slowTimer, 0.8);
        }
      }
      if (hasBanchet) {
        for (let k = 0; k < 5; k++) {
          const ang = (k * Math.PI * 2) / 5;
          const bx = m.targetX + Math.cos(ang) * 3.4;
          const bz = m.targetZ + Math.sin(ang) * 3.4;
          events.push({ kind: "shockwave", x: bx, z: bz, radius: 2.2, color: "#ff6b35" });
          const sub = enemyGrid.query(bx, bz, 3.8, []);
          for (let j = 0; j < sub.length; j++) {
            const e = sub[j]!;
            if (e.hp > 0 && Math.hypot(e.x - bx, e.z - bz) <= 2.2 + e.radius) {
              damageEnemy(state, e, m.damage * 0.45, m.ownerId, "banchet_de_criza", events);
            }
          }
        }
      }
      if (isWhiskey) {
        const dmgMult = owner ? tickStats(state, owner).specialDmgMult : 1;
        spawnGroundZone(state, {
          ownerId: m.ownerId,
          kind: "whiskey",
          x: m.targetX,
          z: m.targetZ,
          radius: m.radius,
          duration: 4.2,
          tickInterval: 0.45,
          damagePerTick: 18 * dmgMult * (tribun ? TRIBUN_ZONE_MULT : 1),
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
    damageEnemy: (e, amount, ownerId, kind) => {
      const special = kind === "whiskey" || kind === "holy";
      damageEnemy(state, e, amount, ownerId, special ? "special" : kind === "trail" ? "trail" : "mita_sistemica", events, false, special);
    },
    healPlayer: (p, amount) => {
      if (p.hp < p.maxHp) {
        p.hp = Math.min(p.maxHp, p.hp + amount);
        zoneHealed = true;
      }
    },
    damagePlayerTemporal: (p, amount) => {
      // Respects Dodge i-frames (invulnTimer > 0) WITHOUT granting HIT_INVULN so players cannot face-tank boss bursts
      if (p.status !== "alive" || p.invulnTimer > 0) return;
      hurtPlayer(state, p, amount, "iliescu", events);
      p.hitFlashTimer = 0.14;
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
      const color = fb.kind === "gavel" ? "#8fd3ff" : fb.kind === "clock" ? "#ffd166" : fb.kind === "flash" ? "#ffffff" : "#ff4d2e";
      const burstColor = fb.kind === "gavel" ? "#d6f3ff" : fb.kind === "clock" ? "#ffae42" : fb.kind === "flash" ? "#ffffff" : "#ff7a2f";
      events.push({ kind: "shockwave", x: fb.targetX, z: fb.targetZ, radius: fb.radius, color });
      events.push({ kind: "burst", x: fb.targetX, z: fb.targetZ, color: burstColor, count: 10, scale: 0.9 });
      events.push({ kind: "sfx", sound: fb.kind === "clock" || fb.kind === "flash" ? fb.kind : "orb", x: fb.targetX, z: fb.targetZ });
      for (const pid of state.playerOrder) {
        const p = state.players[pid];
        if (!p || p.status !== "alive") continue;
        if (Math.hypot(p.x - fb.targetX, p.z - fb.targetZ) <= fb.radius + PLAYER_RADIUS) {
          if (fb.slow && p.invulnTimer <= 0) {
            p.slowFactor = Math.min(0.5, Math.max(p.slowFactor, fb.slow.factor));
            p.slowTimer = Math.max(p.slowTimer, fb.slow.duration);
          }
          if (fb.kind === "flash" && fb.by !== "paparazzi" && p.invulnTimer <= 0) events.push({ kind: "blind", playerId: pid });
          damagePlayer(state, p, fb.damage, fb.by ?? "cameraman", events);
        }
      }
      state.fireballs.splice(i, 1);
    }
  }

  // 4b. Iliescu's clock hands, turning around him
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
        const ang = sb.angle + (arm * Math.PI * 2) / sb.armCount;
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
            damagePlayer(state, p, sb.damage, owner.kind, events);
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
  const rehearsal = state.config.rehearsal;
  if (rehearsal) rehearse(state, rehearsal, alivePlayers, colliders);
  if (!rehearsal && state.elapsed >= state.nextEliteAtSec && alivePlayers.length > 0) {
    state.nextEliteAtSec += 180;
    const target = alivePlayers[0]!;
    const pos = spawnSpot(state, target, colliders);
    if (pos) {
      spawnEnemy(state, "editor", pos.x, pos.z);
      events.push({ kind: "sfx", sound: "elite", x: pos.x, z: pos.z });
      events.push({ kind: "toast", message: "Atenție! Un Redactor-Șef a apărut pe hartă!", accent: "#ffd166" });
    }
  }

  tickRewind(bossContext(state, dt, colliders, events));
  if (!rehearsal) tickNews(state, dt, alivePlayers, colliders, events);
  tickCampaign(campaignContext(state, dt, colliders, events), alivePlayers);
  tickPlaces(placesContext(state, dt, colliders, events), alivePlayers);
  tickObjective(state, dt, alivePlayers, colliders, events);

  if (!rehearsal && alivePlayers.length > 0 && state.enemies.length < MAX_LIVE_ENEMIES) {
    const calm = promiseMods(state.promises).spawn * (newsOnAir(state.news, "greva") ? 0.5 : 1);
    const rate = diff.spawnsPerSec * spawnMult * stageSpawnMult * calm * (state.awayBoss ? AWAY_HORDE : state.teleporter.activated && !state.teleporter.bossDefeated ? 1.25 : 1);
    state.spawnAccumulator += dt * rate;
    while (state.spawnAccumulator >= 1 && state.enemies.length < MAX_LIVE_ENEMIES) {
      state.spawnAccumulator -= 1;
      const target = alivePlayers[state.spawnRoundRobin % alivePlayers.length]!;
      state.spawnRoundRobin += 1;
      const usual = pickEnemyKind(() => nextRand(state), state.elapsed, state.stage);
      const kind = localFor(state, target, hasRoomFor(state, usual) ? usual : "reporter", () => nextRand(state));
      const pos = spawnSpot(state, target, colliders);
      if (pos) state.spawnAccumulator -= spawnSquad(state, kind, pos.x, pos.z, colliders) - 1;
    }
  }

  const strike = newsOnAir(state.news, "greva");

  // 6. Update enemies (AI, separation, contact damage, ranged fireballs, boss patterns, despawn)
  const crowd = crowdContext(state, dt, colliders, events);
  holdSurrounded(crowd, alivePlayers);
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

    if (e.kind === "clock" || e.phaseTransitionTimer > 0) continue;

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
    if (minDistAny > LEFT_BEHIND && e.kind !== "bear") {
      if (!isBossKind(e.kind) && e.kind !== "editor") {
        state.enemies.splice(i, 1);
        continue;
      }
      // Nobody wins without these two. Past the reach of the flow field they could stand behind a wall for good, so they
      // come back down another street; only Iliescu stays with his clocks while they are ticking
      const spot = state.teleporter.clockTimer > 0 || reachable(state, e.x, e.z, target) ? null : spawnSpot(state, target, colliders);
      if (spot) Object.assign(e, { x: spot.x, z: spot.z, vx: 0, vz: 0, knockVx: 0, knockVz: 0, way: undefined, bossChargeTelegraph: 0, bossChargeTimer: 0 });
    }

    if (e.kind === "turncoat") blowWind(state, e, target);
    if (isConvinced(e)) {
      updateConvinced(state, e, dt, colliders, events);
      // She has voted, and goes home
      if (e.kind === "voter" && !isConvinced(e)) {
        events.push({ kind: "burst", x: e.x, z: e.z, color: "#ffffff", count: 6, scale: 0.8 });
        state.enemies.splice(i, 1);
      }
      continue;
    }
    if (e.stunTimer > 0) e.windup = 0;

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

    // The way on foot, around houses and over bridges, looked up ten times a second. Winged handcuffs go straight.
    const flow = flowTo(state, target);
    if (e.way === undefined || (state.tick + e.id) % 6 === 0) e.way = e.kind === "handcuff" ? null : flow.towards(e.x, e.z, target.x, target.z);
    const goX = e.way ? e.way.x : dirX;
    const goZ = e.way ? e.way.z : dirZ;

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
            damagePlayer(state, p, e.damage, e.kind, events);
          }
        }
        events.push({ kind: "shockwave", x: e.x, z: e.z, radius: blastR, color: "#ff5c4d" });
        events.push({ kind: "burst", x: e.x, z: e.z, color: "#ffd86b", count: 16, scale: 1.3 });
        events.push({ kind: "sfx", sound: "cuffs", x: e.x, z: e.z });
        e.hp = 0;
        state.enemies.splice(i, 1);
        continue;
      }
    }

    if (e.stunTimer <= 0 && e.phaseTransitionTimer <= 0) {
      if (isBossKind(e.kind)) {
        const want = tickBoss(bossContext(state, dt, colliders, events), e, { target, dirX, dirZ, goX, goZ, distance: distToPlayer });
        steerX = want.x;
        steerZ = want.z;
      } else if (e.kind === "clone") {
        // Moved by the real one, so that all four do the same thing (see tickInfluencer)
        steerX = e.steerX ?? 0;
        steerZ = e.steerZ ?? 0;
      } else if (e.kind === "handcuff") {
        // Rare airborne kamikaze: flies over low cover, arms 0.52s fuse at <= 3.1u, slows to 30% while armed
        e.yaw = Math.atan2(dirX, dirZ);
        if (e.fuseTimer === 0 && distToPlayer <= 3.1) {
          e.fuseTimer = HANDCUFF_FUSE_DURATION;
          e.fuseDuration = HANDCUFF_FUSE_DURATION;
          events.push({ kind: "sfx", sound: "fuse", x: e.x, z: e.z });
        }
        const mult = e.fuseTimer > 0 ? 0.3 : 1;
        steerX = dirX * e.speed * mult;
        steerZ = dirZ * e.speed * mult;
      } else if (e.flee) {
        // A thief: full speed when you come close, but he stays in his neighbourhood and has to catch his breath
        const out = flow.away(e.x, e.z, { ...STATIONS[state.teleporter.station], radius: THIEF_TURF }) ?? { x: -dirX, z: -dirZ };
        const winded = (state.elapsed + e.id * 1.7) % THIEF_RUN_SEC > THIEF_RUN_SEC - THIEF_REST_SEC;
        const speed = e.speed * (winded ? 0.4 : distToPlayer < 13 ? 1.35 : 0.75);
        steerX = out.x * speed;
        steerZ = out.z * speed;
        e.yaw = Math.atan2(out.x, out.z);
      } else if (e.kind === "cameraman") {
        // Ranged Cameraman TV: kites at 8.5–13.5u and fires telegraphed "news" spotlight orb if tall LOS clear
        e.yaw = Math.atan2(dirX, dirZ);
        if (distToPlayer > 13.5) {
          steerX = goX * e.speed;
          steerZ = goZ * e.speed;
        } else if (distToPlayer < 8.5) {
          steerX = -dirX * e.speed * 0.55;
          steerZ = -dirZ * e.speed * 0.55;
        }
        if (!strike && distToPlayer <= 16.5 && e.attackCooldown <= 0) {
          const blockedByTall = segmentHitsCollider(e.x, e.z, target.x, target.z, 0.2, colliders, true);
          if (!blockedByTall) {
            e.attackCooldown = 2.5;
            state.fireballs.push({
              id: state.nextEntityId++,
              by: e.kind,
              kind: "news",
              startX: e.x,
              startZ: e.z,
              // Aims where you are heading, so running in a straight line gets you hit
              targetX: target.x + target.vx * 0.95,
              targetZ: target.z + target.vz * 0.95,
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
        steerX = goX * e.speed;
        steerZ = goZ * e.speed;
        e.yaw = Math.atan2(dirX, dirZ);
        if (!strike && distToPlayer <= 16.5 && e.attackCooldown <= 0) {
          const blockedByTall = segmentHitsCollider(e.x, e.z, target.x, target.z, 0.2, colliders, true);
          if (!blockedByTall) {
            e.attackCooldown = 3.2;
            const aheadX = toX + target.vx * 0.8;
            const aheadZ = toZ + target.vz * 0.8;
            const baseAng = Math.atan2(aheadX, aheadZ);
            const dist = Math.min(16, Math.max(6, Math.hypot(aheadX, aheadZ)));
            const orbDmg = Math.round(e.damage * 0.75);
            for (const offset of [-0.28, 0, 0.28]) {
              const ang = baseAng + offset;
              state.fireballs.push({
                id: state.nextEntityId++,
                by: e.kind,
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
            events.push({ kind: "sfx", sound: "volley", x: e.x, z: e.z });
          }
        }
      } else {
        const want = tickCrowd(crowd, e, { target, dirX, dirZ, goX, goZ, distance: distToPlayer }, strike);
        steerX = want.x;
        steerZ = want.z;
      }
    }

    // Somebody is on air: the whole press runs
    if (target.liveTimer > 0 && !standsFirm(e.kind) && !e.flee) {
      steerX *= LIVE_RUSH;
      steerZ *= LIVE_RUSH;
    }

    // A stunned Influencer would give himself away if the others went on without him
    if (e.kind === "influencer" && e.stunTimer > 0) for (const c of state.enemies) if (c.kind === "clone") c.steerX = c.steerZ = 0;

    // Momentum: enemies turn gradually, so a sharp change of direction shakes off the fast ones
    if (!standsFirm(e.kind)) {
      const k = 1 - Math.exp(-ENEMY_ARCHETYPES[e.kind].turnRate * dt);
      e.steerX = (e.steerX ?? 0) + (steerX - (e.steerX ?? 0)) * k;
      e.steerZ = (e.steerZ ?? 0) + (steerZ - (e.steerZ ?? 0)) * k;
      if (e.stunTimer <= 0) {
        steerX = e.steerX;
        steerZ = e.steerZ;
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

    const eSlow = (e.slowTimer > 0 ? Math.max(0.3, 1 - e.slowFactor) : 1) * (flow.isWet(e.x, e.z) && e.kind !== "handcuff" ? WADE_SPEED : 1);
    e.vx = (steerX + e.knockVx) * eSlow + sepX;
    e.vz = (steerZ + e.knockVz) * eSlow + sepZ;

    const moved = moveCircleSubstepped(e.x, e.z, e.vx * dt, e.vz * dt, e.radius, colliders, e.ignoreLow);
    const kept = clampToCity(moved.x, moved.z, e.radius);
    e.x = kept.x;
    e.z = kept.z;

    // Contact damage against alive players, from those who hurt by running into somebody
    const ramming = e.kind === "masked" && e.bossChargeTimer > 0;
    if (ramming || standsFirm(e.kind) || RUNS_INTO_YOU.has(e.kind)) {
      for (const pid of state.playerOrder) {
        const p = state.players[pid];
        if (!p || p.status !== "alive") continue;
        const contactDist = e.radius + PLAYER_RADIUS - 0.08;
        const dx = p.x - e.x;
        const dz = p.z - e.z;
        if (dx * dx + dz * dz <= contactDist * contactDist) {
          if (e.kind === "cocalar" && p.invulnTimer <= 0) pickPocket(e, p, events);
          if (ramming && p.invulnTimer <= 0) crowd.shove(p, e.bossChargeDirX * 2.2, e.bossChargeDirZ * 2.2);
          damagePlayer(state, p, e.damage, e.kind, events);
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
      const stats = tickStats(state, p);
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
      !state.awayBoss &&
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
        events.push({ kind: "toast", message: "Ai câștigat alegerile!", accent: "#ffd166" });
      } else {
        state.phase = "stageclear";
        state.promiseOffer = rollPromiseOffer(() => nextRand(state), state.promises);
        events.push({ kind: "toast", message: `Etapa ${state.stage}, câștigată!`, accent: "#52d17a" });
      }
    }
  }

  return events;
}
