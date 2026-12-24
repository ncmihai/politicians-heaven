import type { MetroId, PlaceId, Spot, StationId } from "./city";
import type { CourtState } from "./court";
import type { LawId } from "./laws";
import type { PlacesState } from "./places";
import type { VanState } from "./van";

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
  | "scutul_privilegiatilor"
  | "ploaie_de_amendamente"
  | "coloana_oficiala"
  | "miting_fulger";

/** The play style a player commits to for the whole run. */
export type PlatformId = "fugar" | "baricada" | "baie" | "tribun";

export type PromiseId = "pensii" | "taxe" | "autostrazi" | "anticoruptie" | "aparat" | "spitale";

export type NewsKind = "pomana" | "greva" | "pana" | "editie";

export interface NewsState {
  kind: NewsKind;
  remaining: number;
}

/** What opens the polls: defeat enemies, hold the press conference, copy the files, catch the thieves, or beat the Redactori-Șefi. */
export type ObjectiveKind = "signatures" | "conference" | "files" | "thieves" | "editors";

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
  | { kind: "item"; itemId: ItemId; levels?: 2 } // chests grant 2 levels at once
  | { kind: "evolve"; itemId: ItemId }
  | { kind: "platform"; platformId: PlatformId }
  /** Palatul Victoria, Obor and the metro ask with the same ballots. */
  | { kind: "law"; lawId: LawId }
  | { kind: "swap"; from: ItemId; to: ItemId }
  | { kind: "keep" }
  | { kind: "metro"; stop: MetroId }
  | { kind: "reserve" };

export type GroundZoneKind = "whiskey" | "holy" | "toxic" | "temporal" | "trail";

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

/** Something that can hurt a player: an enemy, or the train. */
export type Killer = EnemyKind | "train";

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
  | "influencer"
  /** One of Influencerul's fake accounts. */
  | "clone"
  /** Șmecherul din Berceni, in his BMW, and the boys who work for him. */
  | "smecher"
  | "cocalar"
  /** Postacul: those he writes for cannot fall. */
  | "troll"
  // Met only in their own part of the city (see crowd.ts): Pipera, Justiție, Victoriei, and the Parliament for the last two
  | "bot"
  | "masked"
  | "voter"
  | "turncoat"
  | "agent"
  | "iliescu"
  /** Iliescu's clocks: they stand still and do no harm, but he gets health back for each one left ticking. */
  | "clock";

export type BossKind = Extract<EnemyKind, "mediaBoss" | "justiceBoss" | "influencer" | "smecher" | "iliescu">;

/** What a 32 m square of the city looks like: a square people meet in, a polling station, or one of its neighbourhoods. */
export type BiomeKind = "plaza" | "teleporter" | "centru" | "birouri" | "blocuri" | "vile" | "parc" | "padure" | "afara";

export type DifficultyTierId = "usor" | "mediu" | "greu" | "haos" | "dezastru";

export type HeightClass = "low" | "tall";

export type Collider =
  | { kind: "circle"; x: number; z: number; r: number; heightClass: HeightClass }
  | { kind: "aabb"; minX: number; maxX: number; minZ: number; maxZ: number; heightClass: HeightClass };

export type PropKind =
  | "house"
  | "tower"
  | "slab"
  | "cottage"
  | "garage"
  | "kiosk"
  | "car"
  | "streetlamp"
  | "bench"
  | "column"
  | "tree"
  | "pine"
  | "rock"
  | "fence"
  | "dumpster"
  | "roadworks"
  | "plazaTile"
  | "teleporter";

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
  /** Held: move faster, but everything aimed goes astray. */
  sprint?: boolean;
  interact: boolean;
  pickCardIndex?: 0 | 1 | 2;
  /** What was on the cards when they chose: in co-op another hand may already be on top. */
  pickCardKind?: UpgradeChoice["kind"];
  /** Șpagă for other cards: the hand it is meant for (see handKey). */
  bribeFor?: string;
}

export type PlayerStatus = "alive" | "downed";

/** Where a player's damage comes from, for the end of the run. */
export type DamageSource = ItemId | SynergyId | "primary" | "special" | "trail" | "convinced";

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
  platform: PlatformId | null;
  /** 0..1: momentum for Fugarul, how firmly planted for Baricada (see stepPlatformMeter). */
  platformMeter: number;
  /** Seconds until the platform's next trail patch or shove (server only). */
  platformTimer: number;
  /** Imunitate Parlamentară Lv 5 already saved this player in the current stage (server only). */
  immunityUsed: boolean;
  /** Times downed in the current stage; each one slows the next revive (server only). */
  falls: number;
  fireCooldown: number;
  megaphoneCooldown: number;
  megaphoneAnimTimer: number;
  dashCooldown: number;
  dashTimer: number;
  /** Above 0 while sprinting and until the aim settles again (SPRINT_SETTLE seconds). */
  sprintTimer: number;
  /** Last enemy that hurt them, and the damage dealt so far by each source: the front page at the end needs both. */
  hurtBy: Killer | null;
  damageBy: Partial<Record<DamageSource, number>>;
  /** Băsescu: lethal blows he can still survive this run, and time left untouchable after the last one. */
  suspensionsLeft: number;
  suspendedTimer: number;
  dashDirX: number;
  dashDirZ: number;
  invulnTimer: number;
  hitFlashTimer: number;
  slowTimer: number;
  slowFactor: number;
  /** HP that kills may still restore this second (server only). */
  healBudget: number;
  explodeCooldown: number;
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
  /** The law they signed, a pardon not used yet, and the places that already gave them something. */
  law: LawId | null;
  pardon: boolean;
  visited: PlaceId[];
  /** Seconds spent holding the square at Palatul Victoria. */
  hold: number;
  /** Waiting for the metro. */
  ride: { to: MetroId; left: number } | null;
  /** Seconds they are still on air: Carul de Reportaj has them in its light. */
  liveTimer: number;
  /** Seconds spent in that light, up to the moment they go on air (server only). */
  seen: number;
  /** "Ordonanța 13": seconds until the next hit that does not count (server only). */
  freeHitIn: number;
  /** Șpagă: how many they gave in this run, how many for the cards on the table, and whether those ended in a flagrant. */
  bribes: number;
  insisted: number;
  caught: boolean;
  /** The last places they walked through, for Iliescu's echo (server only). */
  steps?: { x: number; z: number }[];
}

export interface EnemyState {
  /** Smoothed steering, so fast enemies overshoot when you change direction (server only). */
  steerX?: number;
  steerZ?: number;
  /** The way around the houses, from the flow field; null = straight ahead (server only). */
  way?: { x: number; z: number } | null;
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
  /** Above 0 while it fights for Vadim (`convincedBy`) instead of chasing players. */
  convincedTimer?: number;
  convincedBy?: string;
  // Kamikaze handcuff fuse countdown (0 = chasing, > 0 = armed fuse)
  fuseTimer: number;
  fuseDuration: number;
  /** Seconds until the blow it is preparing lands; see crowd.ts for all of these. */
  windup?: number;
  /** What is left of the desk it pushes ahead, in health; 0 once it is broken. */
  guard?: number;
  /** The troll that keeps it on its feet. */
  heldBy?: number;
  /** An agent behind his newspaper. */
  reading?: boolean;
  /** Nothing tall between it and the player it is after, when it last looked (server only). */
  clear?: boolean;
  /** Its squad, and its place in it (server only). */
  pack?: number;
  rank?: number;
  /** A bot: seconds until somebody shares it, and whether it is a copy itself (server only). */
  share?: number;
  copy?: boolean;
  /** A thief: runs away instead of attacking. */
  flee?: boolean;
  /** Gold it took from players; whoever takes it down gets it back, with interest. */
  loot?: number;
  // Territorial enemy fields (mountain bears)
  territorialState?: "idle" | "aggro";
  spawnX?: number;
  spawnZ?: number;
  homeX?: number;
  homeZ?: number;
  denId?: string;
  denChunkKey?: string;
  // Boss state machine
  /** Iliescu's current term; 1 for everyone else. */
  bossPhase: 1 | 2 | 3;
  phaseTransitionTimer: number;
  calloutTimer: number;
  bossPhaseTimer: number;
  bossChargeTimer: number;
  bossChargeDirX: number;
  bossChargeDirZ: number;
  bossChargeTelegraph: number;
  bossPatternIndex: number;
  /** Iliescu's leap: time until he lands, and where (the spot is server only). */
  leapTimer?: number;
  leapX?: number;
  leapZ?: number;
  // Influencerul and his fake accounts, a group of four on a circle (server only)
  slot?: number;
  slotTurn?: number;
  circleX?: number;
  circleZ?: number;
  shuffleTimer?: number;
  selfieTimer?: number;
  /** Șmecherul: runs still to come before he rests. */
  runs?: number;
  /** Carul de Reportaj: its light and its antennas. */
  van?: VanState;
  /** Instanța Supremă: the order being shouted, and the terms kept so far. */
  court?: CourtState;
  /** All his fake accounts are gone and he already froze for it. */
  exposed?: boolean;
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
  homingTurnRate: number;
  /** Enemy a homing projectile is chasing, refreshed a few times a second. Simulation only: never sent to clients. */
  target?: EnemyState | null;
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
  kind?: "news" | "gavel" | "clock" | "flash";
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
  /** Who threw it (server only). */
  by?: EnemyKind;
}

export interface SweepBeamState {
  id: number;
  ownerEnemyId: number;
  x: number;
  z: number;
  angle: number;
  angularSpeed: number;
  armCount: 1 | 2 | 3;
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

/** A file at the courts. Somebody has to stand next to it while it goes through the photocopier. */
export interface CaseFile extends Spot {
  /** Seconds of copying left. */
  left: number;
}

/** The polling station of the stage. It is called a Teleporter only in the code: it was one, once. */
export interface TeleporterState {
  station: StationId;
  /** False until somebody signs up at an open ballot box; until then this is just the nearest open station. */
  chosen: boolean;
  x: number;
  z: number;
  cx: number;
  cz: number;
  /** The Teleporter stays sealed until progress (enemies, seconds or editors, per objective) reaches needed. */
  objective: ObjectiveKind;
  progress: number;
  needed: number;
  /** Center of the press conference; (0, 0) for the other objectives. */
  objX: number;
  objZ: number;
  /** The files not copied yet ("files" only). */
  files: CaseFile[];
  activated: boolean;
  charge: number; // 0..1
  bossKind: BossKind;
  bossId: number | null;
  bossDefeated: boolean;
  /** Iliescu turning back time: seconds left to smash the clocks (0 = he is not), and how many there were. */
  clockTimer: number;
  clocks: number;
  chargeRadius: number;
}

export type RunPhase = "playing" | "levelup" | "stageclear" | "paused" | "victory" | "defeat";

export interface RunConfig {
  pauseOnLevelUp: boolean;
  /** A rehearsal: only this kind comes, nobody can fall, nothing is won. */
  rehearsal?: EnemyKind;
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
  /** Stations where people can vote in this stage, and the ones won since the last time at the Parliament. */
  open: StationId[];
  voted: StationId[];
  places: PlacesState;
  /** Iliescu between 1996 and 2000: out of the game until the clocks stop (server only). */
  awayBoss: EnemyState | null;
  /** Promises made so far, and the ones on offer at the current stage-clear screen. */
  promises: PromiseId[];
  promiseOffer: PromiseId[];
  news: NewsState | null;
  nextNewsAtSec: number;
  /** Seconds until the next Redactor-Șef of the "editors" objective shows up. */
  duelTimer: number;
  spawnAccumulator: number;
  spawnRoundRobin: number;
  nextEliteAtSec: number;
  nextEntityId: number;
  rngState: number;
}

/** What can be heard of what happens in the game (see render/sound/foley.ts). The rest is up to whoever draws it. */
export type SoundName =
  // Thrown by the candidates, and landing
  | "throwMuzzle"
  | "throwPhone"
  | "throwGlass"
  | "throwCross"
  | "hitMuzzle"
  | "hitPhone"
  | "hitGlass"
  | "hitCross"
  | "hit"
  // The other weapons
  | "case"
  | "atm"
  | "flutter"
  | "envelope"
  | "papers"
  | "mic"
  | "lob"
  | "splat"
  | "blast"
  | "glass"
  // Specials
  | "shout"
  | "vadim"
  | "basescu"
  | "becali"
  // The players
  | "hurt"
  | "dodge"
  | "heal"
  | "saved"
  | "coin"
  | "cash"
  | "powerup"
  | "unlock"
  | "stamp"
  // Enemies
  | "volley"
  | "orb"
  | "flash"
  | "fuse"
  | "cuffs"
  | "bearRoar"
  // What the crowd brings along
  | "skid"
  | "desk"
  | "deskBreaks"
  | "typing"
  | "viral"
  | "boots"
  | "ram"
  | "bucket"
  | "newspaper"
  | "elite"
  // Bosses
  | "bossComes"
  | "bossDown"
  | "charge"
  | "rev"
  | "crash"
  | "news"
  | "offAir"
  | "gavel"
  | "expired"
  | "iliescu"
  | "clock"
  | "tick"
  // The city
  | "score"
  | "chest"
  | "xerox"
  | "grill"
  | "horn"
  | "metro"
  | "lose"
  | "win";

export type SimEvent =
  | { kind: "sfx"; sound: SoundName; x?: number; z?: number }
  | { kind: "shockwave"; x: number; z: number; radius: number; color: string }
  | { kind: "cone"; x: number; z: number; yaw: number; angleRad: number; radius: number; color: string }
  | { kind: "beam"; x: number; z: number; color: string }
  | { kind: "burst"; x: number; z: number; color: string; count: number; scale?: number }
  | { kind: "damageNumber"; x: number; z: number; amount: number; crit?: boolean; playerHit?: boolean; heal?: boolean }
  | { kind: "toast"; playerId?: string; message: string; accent?: string }
  /** The ground shook at (x, z). */
  | { kind: "shake"; intensity: number; x: number; z: number }
  | { kind: "chestOpened"; chestId: string; playerId: string }
  | { kind: "bossSpawned"; x: number; z: number }
  /** An enemy goes down, pushed towards (dx, dz). `force` (0 to 1) grows with how much harder the last blow was than needed. */
  | { kind: "fell"; id: number; dx: number; dz: number; force: number }
  /** A flash went off in this player's face. */
  | { kind: "blind"; playerId: string };
