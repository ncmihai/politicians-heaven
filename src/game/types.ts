/**
 * Pure simulation contracts for Politicians Heaven.
 * Shared across Stage 1 local Solo and Stage 2 authoritative Co-op (1–4 players).
 * Zero Three.js or DOM imports allowed inside src/game/.
 */

export type CharacterId = "sosoaca" | "vadim" | "basescu" | "becali";

export type SynergyId =
  | "mita_sistemica"
  | "breaking_news"
  | "cont_offshore"
  | "furtuna_electorala"
  | "banchet_de_criza"
  | "scutul_privilegiatilor";

export type ItemId =
  | "cadenta"
  | "multishot"
  | "pierce"
  | "explosive"
  | "viteza"
  | "megafon"
  | "vitalitate"
  | "bancomat"
  | "tornada"
  | "fluturi"
  | "plic"
  | "ordonanta"
  | "valiza"
  | "microfon"
  | "sarma"
  | "coruptia";

export type UpgradeChoice =
  | { kind: "item"; itemId: ItemId }
  | { kind: "synergy"; synergyId: SynergyId }
  | { kind: "reserve" };

export type GroundZoneKind = "whiskey" | "holy" | "toxic" | "temporal";

export interface GroundZoneState {
  id: number;
  ownerId: string;
  kind: GroundZoneKind;
  x: number;
  z: number;
  radius: number;
  remaining: number;
  duration: number;
  tickTimer: number;
  tickInterval: number;
  damagePerTick: number;
  slowFactor: number; // 0..0.7
  healPerTick: number;
}

export type EnemyKind =
  | "reporter"
  | "paparazzi"
  | "anchor"
  | "cameraman"
  | "editor"
  | "handcuff"
  | "bear"
  | "mediaBoss"
  | "justiceBoss"
  | "iliescu";

export type BiomeKind = "plaza" | "teleporter" | "city" | "countryside" | "mountain";

export type DifficultyTierId = "usor" | "mediu" | "greu" | "haos";

export type HeightClass = "low" | "tall";

export type Collider =
  | { kind: "circle"; x: number; z: number; r: number; heightClass: HeightClass }
  | { kind: "aabb"; minX: number; maxX: number; minZ: number; maxZ: number; heightClass: HeightClass };

export type PropKind =
  | "road"
  | "dirtRoad"
  | "crosswalk"
  | "building"
  | "car"
  | "streetlamp"
  | "column"
  | "bench"
  | "tree"
  | "rock"
  | "plazaTile"
  | "teleporter"
  | "haystack"
  | "cottage"
  | "fence"
  | "sheep"
  | "cow"
  | "pine"
  | "cabin"
  | "dumpster";

export interface PropBlueprint {
  kind: PropKind;
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  color: string;
  accent?: string;
  heightClass?: HeightClass;
}

export interface ChestBlueprint {
  id: string;
  x: number;
  z: number;
  rotY: number;
}

export interface BearDenBlueprint {
  id: string;
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
}

export interface ChunkBlueprint {
  key: string;
  cx: number;
  cz: number;
  biome: BiomeKind;
  colliders: Collider[];
  chests: ChestBlueprint[];
  props: PropBlueprint[];
  bearDens: BearDenBlueprint[];
}

export interface PlayerInput {
  seq: number;
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  fire: boolean;
  megaphone: boolean;
  dash: boolean;
  interact: boolean;
  pickCardIndex?: 0 | 1 | 2;
}

export type PlayerStatus = "alive" | "downed";

export interface PlayerState {
  id: string;
  name: string;
  characterId: CharacterId;
  slot: 0 | 1 | 2 | 3;
  accentColor: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  bonusMaxHp: number;
  status: PlayerStatus;
  reviveProgress: number;
  gold: number;
  chestsOpened: number;
  items: Record<ItemId, number>;
  synergies: SynergyId[];
  pendingLevelUps: UpgradeChoice[][];
  fireCooldown: number;
  megaphoneCooldown: number;
  megaphoneAnimTimer: number;
  dashCooldown: number;
  dashTimer: number;
  dashDirX: number;
  dashDirZ: number;
  invulnTimer: number;
  hitFlashTimer: number;
  slowTimer: number;
  slowFactor: number;
  coruptiaHealBudget: number;
  ordonantaCastCount: number;
  mitaCooldown: number;
  offshoreCooldown: number;
  furtunaCooldown: number;
  bancomatCooldown: number;
  fluturiCooldown: number;
  plicCooldown: number;
  ordonantaCooldown: number;
  microfonCooldown: number;
  sarmaCooldown: number;
  coruptiaCooldown: number;
  lastInputSeq: number;
  interactConsumed: boolean;
  kills: number;
}

export interface EnemyState {
  id: number;
  kind: EnemyKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  knockVx: number;
  knockVz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  radius: number;
  speed: number;
  damage: number;
  scale: number;
  xpValue: number;
  goldValue: number;
  knockbackResist: number;
  ignoreLow: boolean;
  stunTimer: number;
  primaryStunCooldown: number;
  slowTimer: number;
  slowFactor: number;
  corruptedTimer: number;
  hitFlashTimer: number;
  attackCooldown: number;
  // Kamikaze handcuff fuse countdown (0 = chasing, > 0 = armed fuse)
  fuseTimer: number;
  fuseDuration: number;
  // Territorial enemy fields (mountain bears)
  territorialState?: "idle" | "aggro";
  spawnX?: number;
  spawnZ?: number;
  homeX?: number;
  homeZ?: number;
  denId?: string;
  denChunkKey?: string;
  // Boss state machine
  bossPhase: 1 | 2;
  phaseTransitionTimer: number;
  calloutTimer: number;
  bossPhaseTimer: number;
  bossChargeTimer: number;
  bossChargeDirX: number;
  bossChargeDirZ: number;
  bossChargeTelegraph: number;
  bossPatternIndex: number;
}

export type ProjectileKind =
  | "nerf"
  | "muzzle"
  | "nokia"
  | "whiskey"
  | "cross"
  | "coin"
  | "butterfly"
  | "plic"
  | "ordonanta";

export interface ProjectileState {
  id: number;
  ownerId: string;
  kind: ProjectileKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  damage: number;
  radius: number;
  life: number;
  maxLife: number;
  pierceLeft: number;
  hitEnemyIds: number[];
  explosiveRadius: number;
  explosiveDamage: number;
  explosiveKnockback?: number;
  homingTurnRate: number;
  knockback: number;
  stunDuration?: number;
  splashRadius?: number;
  splashRatio?: number;
}

export interface BriefcaseState {
  id: number;
  ownerId: string;
  angle: number;
  orbitRadius: number;
  x: number;
  z: number;
  damage: number;
  hitCooldowns: Record<number, number>;
}

export interface PlayerMortarState {
  id: number;
  ownerId: string;
  kind?: "sarma" | "whiskey";
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  radius: number;
  damage: number;
  elapsed: number;
  flightDuration: number;
}

export interface FireballTelegraph {
  id: number;
  kind?: "news" | "gavel" | "clock";
  slow?: { factor: number; duration: number };
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  radius: number;
  damage: number;
  elapsed: number;
  telegraphDuration: number;
  flightDuration: number;
  fromBoss: boolean;
}

export interface SweepBeamState {
  id: number;
  ownerEnemyId: number;
  x: number;
  z: number;
  angle: number;
  angularSpeed: number;
  armCount: 2;
  length: number;
  halfWidth: number;
  damage: number;
  elapsed: number;
  telegraphDuration: number;
  activeDuration: number;
  playerHitCooldowns: Record<string, number>;
}

export interface TornadoState {
  id: number;
  ownerId: string;
  angle: number;
  orbitRadius: number;
  x: number;
  z: number;
  damage: number;
  tickTimer: number;
}

export interface DropState {
  id: number;
  kind: "xp" | "gold" | "heal";
  x: number;
  z: number;
  value: number;
  age: number;
}

export interface ChestState {
  id: string;
  x: number;
  z: number;
  rotY: number;
  opened: boolean;
}

export interface TeleporterState {
  x: number;
  z: number;
  cx: number;
  cz: number;
  activated: boolean;
  charge: number; // 0..1
  bossId: number | null;
  bossDefeated: boolean;
  chargeRadius: number;
}

export type RunPhase = "playing" | "levelup" | "stageclear" | "paused" | "victory" | "defeat";

export interface RunConfig {
  pauseOnLevelUp: boolean;
}

export interface RunState {
  seed: number;
  seedLabel: string;
  baseSeedLabel: string;
  worldPlayerCount: number;
  stage: number;
  phase: RunPhase;
  elapsed: number;
  tick: number;
  config: RunConfig;
  players: Record<string, PlayerState>;
  playerOrder: string[];
  teamXp: number;
  teamLevel: number;
  xpToNext: number;
  totalKills: number;
  enemies: EnemyState[];
  projectiles: ProjectileState[];
  fireballs: FireballTelegraph[];
  sweepBeams: SweepBeamState[];
  tornadoes: TornadoState[];
  briefcases: BriefcaseState[];
  mortars: PlayerMortarState[];
  groundZones: GroundZoneState[];
  drops: DropState[];
  activeChunks: Record<string, ChunkBlueprint>;
  chests: Record<string, ChestState>;
  openedChestIds: Record<string, true>;
  clearedBearDenIds: Record<string, true>;
  teleporter: TeleporterState;
  spawnAccumulator: number;
  spawnRoundRobin: number;
  nextEliteAtSec: number;
  nextEntityId: number;
  rngState: number;
}

export type SoundName =
  | "nerf"
  | "shout"
  | "slide"
  | "hitConfirm"
  | "boom"
  | "coin"
  | "tornado"
  | "powerup"
  | "heal"
  | "score"
  | "fire"
  | "puff"
  | "win"
  | "vadim"
  | "basescu"
  | "becali"
  | "iliescu"
  | "holy"
  | "glass"
  | "bearRoar"
  | "handcuffFuse"
  | "flash";

export type SimEvent =
  | { kind: "sfx"; sound: SoundName; x?: number; z?: number }
  | { kind: "shockwave"; x: number; z: number; radius: number; color: string }
  | { kind: "cone"; x: number; z: number; yaw: number; angleRad: number; radius: number; color: string }
  | { kind: "beam"; x: number; z: number; color: string }
  | { kind: "burst"; x: number; z: number; color: string; count: number; scale?: number }
  | { kind: "damageNumber"; x: number; z: number; amount: number; crit?: boolean; playerHit?: boolean; heal?: boolean }
  | { kind: "toast"; playerId?: string; message: string; accent?: string }
  | { kind: "shake"; intensity: number }
  | { kind: "chestOpened"; chestId: string; playerId: string; itemId: ItemId }
  | { kind: "bossSpawned"; x: number; z: number };
