import { HANDCUFF_FUSE_DURATION } from "../game/director";
import { emptyItemBag } from "../game/items";
import type {
  BriefcaseState,
  CharacterId,
  DamageSource,
  DropState,
  EnemyKind,
  Killer,
  EnemyState,
  FireballTelegraph,
  GroundZoneKind,
  GroundZoneState,
  ItemId,
  NewsState,
  PlatformId,
  PlayerInput,
  PlayerMortarState,
  PlayerState,
  PlayerStatus,
  ProjectileKind,
  ProjectileState,
  PromiseId,
  RunPhase,
  RunState,
  SimEvent,
  SweepBeamState,
  SynergyId,
  TeleporterState,
  TornadoState,
  UpgradeChoice,
} from "../game/types";

import type { MetroId, PlaceId, StationId } from "../game/city";
import type { LawId } from "../game/laws";
import type { Rule, RuleKind } from "../game/court";
import type { PlacesState } from "../game/places";
import { APP_VERSION } from "../version";

export const PROTOCOL_VERSION = APP_VERSION;

export const VERSION_MISMATCH = "Jocul și serverul de coaliții au versiuni diferite. Reîncarcă pagina.";

export type HostAction = "advance_stage" | "restart_same_seed" | "new_run" | "return_lobby";

export interface RoomSummary {
  code: string;
  name: string;
  hostName: string;
  playerCount: number;
  maxPlayers: 4;
}

export interface LobbyMember {
  id: string;
  name: string;
  characterId: CharacterId;
  slot: 0 | 1 | 2 | 3;
  accentColor: string;
  ready: boolean;
  isHost: boolean;
}

export interface LobbySnapshot {
  code: string;
  name: string;
  hostId: string;
  isPublic: boolean;
  seed: string;
  status: "lobby" | "playing";
  members: LobbyMember[];
}

export interface NetPlayer {
  id: string;
  n: string;
  c: CharacterId;
  sl: 0 | 1 | 2 | 3;
  ac: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  y: number;
  hp: number;
  mh: number;
  bm: number;
  st: PlayerStatus;
  rp: number;
  g: number;
  co: number;
  ki: number;
  it: Partial<Record<ItemId, number>>;
  sy: SynergyId[];
  pl: UpgradeChoice[][];
  fc: number;
  mc: number;
  ma: number;
  dc: number;
  dt: number;
  dx: number;
  dz: number;
  iv: number;
  hf: number;
  slt: number;
  slf: number;
  seq: number;
  pf?: PlatformId;
  pm?: number;
  sp?: number;
  /** Băsescu: suspensions left, time left suspended. */
  sx?: number;
  su?: number;
  /** Sent only once the run is over: last enemy that hurt them, damage by source. */
  hb?: Killer;
  db?: Partial<Record<DamageSource, number>>;
  /** What the city gave them: law, pardon, places visited, seconds in the square, waiting for the metro. */
  lw?: LawId;
  gr?: 1;
  vi?: PlaceId[];
  ho?: number;
  ri?: { to: MetroId; left: number };
  /** Still on air, for Carul de Reportaj. */
  li?: number;
  /** Șpagă: given so far, for the cards on the table, and caught at it. */
  br?: number;
  bi?: number;
  bc?: 1;
}

export interface NetEnemy {
  id: number;
  k: EnemyKind;
  x: number;
  z: number;
  y: number;
  hp: number;
  mh: number;
  r: number;
  s: number;
  hf?: number;
  st?: number;
  sl?: number;
  co?: number;
  bp?: 2 | 3;
  /** Iliescu in the air: seconds until he lands. */
  lp?: number;
  /** A thief on the run. */
  fl?: 1;
  pt?: number;
  ct?: number;
  bg?: number;
  bt?: number;
  ts?: 1;
  ft?: number;
  cv?: number;
  /** The crowd (see crowd.ts): seconds until a blow lands, share of the desk that is left, who holds it up, reading. */
  wu?: number;
  gd?: number;
  hb?: number;
  rd?: 1;
  /** Carul de Reportaj: where the light points, antennas left, seconds until it is back on air. */
  vn?: [beam: number, antennas: number, offAir: number];
  /** Instanța Supremă: terms kept so far, and the order it is shouting. */
  ju?: { t: number; r?: [kind: RuleKind, left: number, total: number, x: number, z: number] };
}

export interface NetProjectile {
  id: number;
  k: ProjectileKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export interface NetDrop {
  id: number;
  k: "xp" | "gold" | "heal";
  x: number;
  z: number;
  v: number;
}

export interface NetBriefcase {
  id: number;
  o: string;
  a: number;
  x: number;
  z: number;
}

export interface NetTornado {
  id: number;
  o: string;
  x: number;
  z: number;
  a: number;
}

export interface NetMortar {
  id: number;
  k?: "sarma" | "whiskey";
  sx: number;
  sz: number;
  tx: number;
  tz: number;
  r: number;
  e: number;
  fd: number;
}

export interface NetFireball {
  id: number;
  k?: "news" | "gavel" | "clock" | "flash";
  sx: number;
  sz: number;
  tx: number;
  tz: number;
  r: number;
  e: number;
  td: number;
  fd: number;
  b?: 1;
}

export interface NetSweepBeam {
  id: number;
  x: number;
  z: number;
  a: number;
  w: number;
  l: number;
  hw: number;
  /** Arms. */
  n: 1 | 2 | 3;
  e: number;
  td: number;
  ad: number;
}

export interface NetGroundZone {
  id: number;
  k: GroundZoneKind;
  x: number;
  z: number;
  r: number;
  rem: number;
  dur: number;
}

export interface NetSnapshot {
  seed: number;
  seedLabel: string;
  baseSeedLabel: string;
  worldPlayerCount: number;
  stage: number;
  phase: RunPhase;
  elapsed: number;
  tick: number;
  hostId: string;
  playerOrder: string[];
  players: NetPlayer[];
  teamXp: number;
  teamLevel: number;
  xpToNext: number;
  totalKills: number;
  enemies: NetEnemy[];
  projectiles: NetProjectile[];
  fireballs: NetFireball[];
  sweepBeams: NetSweepBeam[];
  tornadoes: NetTornado[];
  briefcases: NetBriefcase[];
  mortars: NetMortar[];
  groundZones: NetGroundZone[];
  drops: NetDrop[];
  openedChestIds: string[];
  teleporter: TeleporterState;
  open: StationId[];
  voted: StationId[];
  places: PlacesState;
  promises: PromiseId[];
  promiseOffer: PromiseId[];
  news: NewsState | null;
}

// Note: intentionally zero pause message — multiplayer never pauses on the server.
export type ClientMessage =
  | { type: "list_rooms" }
  | { type: "create_room"; playerName: string; characterId: CharacterId; roomName?: string; isPublic: boolean; seed?: string; version?: string }
  | { type: "join_room"; code: string; playerName: string; characterId: CharacterId; version?: string }
  | { type: "leave_room" }
  | { type: "set_character"; characterId: CharacterId }
  | { type: "set_ready"; ready: boolean }
  | { type: "set_seed"; seed: string }
  | { type: "start_game" }
  | { type: "input"; input: PlayerInput }
  | { type: "host_action"; action: HostAction; promise?: PromiseId }
  | { type: "ping"; t: number };

export type ServerMessage =
  | { type: "welcome"; serverVersion: string }
  | { type: "room_list"; rooms: RoomSummary[] }
  | { type: "room_state"; room: LobbySnapshot; youId: string }
  | { type: "game_started"; youId: string; snapshot: NetSnapshot }
  | { type: "snapshot"; snapshot: NetSnapshot; events: SimEvent[] }
  | { type: "error"; code: string; message: string }
  | { type: "pong"; t: number };

export function round2(v: number): number {
  const r = Math.round(v * 100) / 100;
  return r === 0 ? 0 : r;
}

function wholeNumbers(from: PlayerState["damageBy"]): PlayerState["damageBy"] {
  return Object.fromEntries(Object.entries(from).map(([k, v]) => [k, Math.round(v)]));
}

function packPlayer(p: PlayerState, over = false): NetPlayer {
  const it: Partial<Record<ItemId, number>> = {};
  for (const key of Object.keys(p.items) as ItemId[]) {
    const lv = p.items[key];
    if (lv > 0) it[key] = lv;
  }
  return {
    id: p.id,
    n: p.name,
    c: p.characterId,
    sl: p.slot,
    ac: p.accentColor,
    x: round2(p.x),
    z: round2(p.z),
    vx: round2(p.vx),
    vz: round2(p.vz),
    y: round2(p.yaw),
    hp: round2(p.hp),
    mh: round2(p.maxHp),
    bm: round2(p.bonusMaxHp),
    st: p.status,
    rp: round2(p.reviveProgress),
    g: p.gold,
    co: p.chestsOpened,
    ki: p.kills,
    it,
    sy: p.synergies.slice(),
    pl: p.pendingLevelUps,
    fc: round2(p.fireCooldown),
    mc: round2(p.megaphoneCooldown),
    ma: round2(p.megaphoneAnimTimer),
    dc: round2(p.dashCooldown),
    dt: round2(p.dashTimer),
    dx: round2(p.dashDirX),
    dz: round2(p.dashDirZ),
    iv: round2(p.invulnTimer),
    hf: round2(p.hitFlashTimer),
    slt: round2(p.slowTimer),
    slf: round2(p.slowFactor),
    seq: p.lastInputSeq,
    ...(p.platform ? { pf: p.platform, pm: round2(p.platformMeter) } : {}),
    ...(p.sprintTimer > 0 ? { sp: round2(p.sprintTimer) } : {}),
    ...(p.suspensionsLeft > 0 ? { sx: p.suspensionsLeft } : {}),
    ...(p.suspendedTimer > 0 ? { su: round2(p.suspendedTimer) } : {}),
    ...(p.law ? { lw: p.law } : {}),
    ...(p.pardon ? { gr: 1 as const } : {}),
    ...(p.visited.length > 0 ? { vi: p.visited } : {}),
    ...(p.hold > 0 ? { ho: round2(p.hold) } : {}),
    ...(p.ride ? { ri: { to: p.ride.to, left: round2(p.ride.left) } } : {}),
    ...(p.liveTimer > 0 ? { li: round2(p.liveTimer) } : {}),
    ...(p.bribes > 0 ? { br: p.bribes } : {}),
    ...(p.insisted > 0 ? { bi: p.insisted } : {}),
    ...(p.caught ? { bc: 1 as const } : {}),
    ...(over ? { hb: p.hurtBy ?? undefined, db: wholeNumbers(p.damageBy) } : {}),
  };
}

function packEnemy(e: EnemyState): NetEnemy {
  const out: NetEnemy = {
    id: e.id,
    k: e.kind,
    x: round2(e.x),
    z: round2(e.z),
    y: round2(e.yaw),
    hp: round2(e.hp),
    mh: round2(e.maxHp),
    r: round2(e.radius),
    s: round2(e.scale),
  };
  if (e.hitFlashTimer > 0) out.hf = round2(e.hitFlashTimer);
  if (e.stunTimer > 0) out.st = round2(e.stunTimer);
  if (e.slowTimer > 0) out.sl = round2(e.slowTimer);
  if (e.corruptedTimer > 0) out.co = round2(e.corruptedTimer);
  if (e.bossPhase !== 1) out.bp = e.bossPhase;
  if (e.phaseTransitionTimer > 0) out.pt = round2(e.phaseTransitionTimer);
  if (e.calloutTimer > 0) out.ct = round2(e.calloutTimer);
  if (e.bossChargeTimer > 0) out.bg = round2(e.bossChargeTimer);
  if (e.bossChargeTelegraph > 0) out.bt = round2(e.bossChargeTelegraph);
  if (e.leapTimer) out.lp = round2(e.leapTimer);
  if (e.flee) out.fl = 1;
  if (e.territorialState === "aggro") out.ts = 1;
  if (e.fuseTimer > 0) out.ft = round2(e.fuseTimer);
  if (e.convincedTimer) out.cv = round2(e.convincedTimer);
  if (e.windup) out.wu = round2(e.windup);
  if (e.guard !== undefined) out.gd = round2(e.guard / e.maxHp);
  if (e.heldBy !== undefined) out.hb = e.heldBy;
  if (e.reading) out.rd = 1;
  if (e.van) out.vn = [round2(e.van.beam), e.van.antennas, round2(e.van.offAir)];
  if (e.court) {
    const { rule: r, terms } = e.court;
    out.ju = r ? { t: terms, r: [r.kind, round2(r.left), round2(r.total), round2(r.x), round2(r.z)] } : { t: terms };
  }
  return out;
}

function packPlaces(p: PlacesState): PlacesState {
  return {
    ...p,
    grill: round2(p.grill),
    shells: p.shells && { ...p.shells, timer: round2(p.shells.timer) },
    train: p.train && { ...p.train, warn: round2(p.train.warn), z: round2(p.train.z), hit: [], hitPlayers: [] },
    nextTrainAt: 0,
  };
}

export function packSnapshot(state: RunState, hostId: string): NetSnapshot {
  const over = state.phase === "victory" || state.phase === "defeat";
  const players: NetPlayer[] = [];
  for (let i = 0; i < state.playerOrder.length; i++) {
    const p = state.players[state.playerOrder[i]!];
    if (p) players.push(packPlayer(p, over));
  }
  const enemies: NetEnemy[] = new Array(state.enemies.length);
  for (let i = 0; i < state.enemies.length; i++) enemies[i] = packEnemy(state.enemies[i]!);

  const projectiles: NetProjectile[] = new Array(state.projectiles.length);
  for (let i = 0; i < state.projectiles.length; i++) {
    const pr = state.projectiles[i]!;
    projectiles[i] = { id: pr.id, k: pr.kind, x: round2(pr.x), z: round2(pr.z), vx: round2(pr.vx), vz: round2(pr.vz) };
  }

  const drops: NetDrop[] = new Array(state.drops.length);
  for (let i = 0; i < state.drops.length; i++) {
    const d = state.drops[i]!;
    drops[i] = { id: d.id, k: d.kind, x: round2(d.x), z: round2(d.z), v: d.value };
  }

  const briefcases: NetBriefcase[] = new Array(state.briefcases.length);
  for (let i = 0; i < state.briefcases.length; i++) {
    const b = state.briefcases[i]!;
    briefcases[i] = { id: b.id, o: b.ownerId, a: round2(b.angle), x: round2(b.x), z: round2(b.z) };
  }

  const tornadoes: NetTornado[] = new Array(state.tornadoes.length);
  for (let i = 0; i < state.tornadoes.length; i++) {
    const t = state.tornadoes[i]!;
    tornadoes[i] = { id: t.id, o: t.ownerId, x: round2(t.x), z: round2(t.z), a: round2(t.angle) };
  }

  const mortars: NetMortar[] = new Array(state.mortars.length);
  for (let i = 0; i < state.mortars.length; i++) {
    const m = state.mortars[i]!;
    const nm: NetMortar = {
      id: m.id,
      sx: round2(m.startX),
      sz: round2(m.startZ),
      tx: round2(m.targetX),
      tz: round2(m.targetZ),
      r: round2(m.radius),
      e: round2(m.elapsed),
      fd: round2(m.flightDuration),
    };
    if (m.kind) nm.k = m.kind;
    mortars[i] = nm;
  }

  const fireballs: NetFireball[] = new Array(state.fireballs.length);
  for (let i = 0; i < state.fireballs.length; i++) {
    const fb = state.fireballs[i]!;
    const nf: NetFireball = {
      id: fb.id,
      sx: round2(fb.startX),
      sz: round2(fb.startZ),
      tx: round2(fb.targetX),
      tz: round2(fb.targetZ),
      r: round2(fb.radius),
      e: round2(fb.elapsed),
      td: round2(fb.telegraphDuration),
      fd: round2(fb.flightDuration),
    };
    if (fb.kind) nf.k = fb.kind;
    if (fb.fromBoss) nf.b = 1;
    fireballs[i] = nf;
  }

  const groundZones: NetGroundZone[] = new Array(state.groundZones.length);
  for (let i = 0; i < state.groundZones.length; i++) {
    const gz = state.groundZones[i]!;
    groundZones[i] = {
      id: gz.id,
      k: gz.kind,
      x: round2(gz.x),
      z: round2(gz.z),
      r: round2(gz.radius),
      rem: round2(gz.remaining),
      dur: round2(gz.duration),
    };
  }

  const sweepBeams: NetSweepBeam[] = new Array(state.sweepBeams.length);
  for (let i = 0; i < state.sweepBeams.length; i++) {
    const sb = state.sweepBeams[i]!;
    sweepBeams[i] = {
      id: sb.id,
      x: round2(sb.x),
      z: round2(sb.z),
      a: round2(sb.angle),
      w: round2(sb.angularSpeed),
      l: round2(sb.length),
      hw: round2(sb.halfWidth),
      n: sb.armCount,
      e: round2(sb.elapsed),
      td: round2(sb.telegraphDuration),
      ad: round2(sb.activeDuration),
    };
  }

  return {
    seed: state.seed,
    seedLabel: state.seedLabel,
    baseSeedLabel: state.baseSeedLabel,
    worldPlayerCount: state.worldPlayerCount,
    stage: state.stage,
    phase: state.phase,
    elapsed: round2(state.elapsed),
    tick: state.tick,
    hostId,
    playerOrder: state.playerOrder.slice(),
    players,
    teamXp: round2(state.teamXp),
    teamLevel: state.teamLevel,
    xpToNext: state.xpToNext,
    totalKills: state.totalKills,
    enemies,
    projectiles,
    fireballs,
    sweepBeams,
    tornadoes,
    briefcases,
    mortars,
    groundZones,
    drops,
    openedChestIds: Object.keys(state.openedChestIds),
    teleporter: {
      ...state.teleporter,
      x: round2(state.teleporter.x),
      z: round2(state.teleporter.z),
      progress: round2(state.teleporter.progress),
      objX: round2(state.teleporter.objX),
      objZ: round2(state.teleporter.objZ),
      charge: round2(state.teleporter.charge),
      clockTimer: round2(state.teleporter.clockTimer),
      files: state.teleporter.files.map((f) => ({ x: round2(f.x), z: round2(f.z), left: round2(f.left) })),
    },
    open: state.open,
    voted: state.voted,
    places: packPlaces(state.places),
    promises: state.promises,
    promiseOffer: state.promiseOffer,
    news: state.news ? { kind: state.news.kind, remaining: round2(state.news.remaining) } : null,
  };
}

export function unpackPlayer(np: NetPlayer): PlayerState {
  const items = emptyItemBag();
  for (const key of Object.keys(np.it) as ItemId[]) {
    const lv = np.it[key];
    if (typeof lv === "number" && key in items) items[key] = lv;
  }
  return {
    id: np.id,
    name: np.n,
    characterId: np.c,
    slot: np.sl,
    accentColor: np.ac,
    x: np.x,
    z: np.z,
    vx: np.vx,
    vz: np.vz,
    yaw: np.y,
    hp: np.hp,
    maxHp: np.mh,
    bonusMaxHp: np.bm,
    status: np.st,
    reviveProgress: np.rp,
    gold: np.g,
    chestsOpened: np.co,
    items,
    synergies: np.sy.slice(),
    pendingLevelUps: np.pl,
    platform: np.pf ?? null,
    platformMeter: np.pm ?? 0,
    platformTimer: 0,
    immunityUsed: false,
    falls: 0,
    fireCooldown: np.fc,
    megaphoneCooldown: np.mc,
    megaphoneAnimTimer: np.ma,
    dashCooldown: np.dc,
    dashTimer: np.dt,
    sprintTimer: np.sp ?? 0,
    suspensionsLeft: np.sx ?? 0,
    law: np.lw ?? null,
    pardon: np.gr === 1,
    visited: np.vi ?? [],
    hold: np.ho ?? 0,
    ride: np.ri ?? null,
    liveTimer: np.li ?? 0,
    seen: 0,
    freeHitIn: 0,
    bribes: np.br ?? 0,
    insisted: np.bi ?? 0,
    caught: np.bc === 1,
    suspendedTimer: np.su ?? 0,
    hurtBy: np.hb ?? null,
    damageBy: np.db ?? {},
    dashDirX: np.dx,
    dashDirZ: np.dz,
    invulnTimer: np.iv,
    hitFlashTimer: np.hf,
    slowTimer: np.slt,
    slowFactor: np.slf,
    healBudget: 0,
    explodeCooldown: 0,
    ordonantaCastCount: 0,
    mitaCooldown: 0,
    offshoreCooldown: 0,
    furtunaCooldown: 0,
    bancomatCooldown: 0,
    fluturiCooldown: 0,
    plicCooldown: 0,
    ordonantaCooldown: 0,
    microfonCooldown: 0,
    sarmaCooldown: 0,
    coruptiaCooldown: 0,
    lastInputSeq: np.seq,
    interactConsumed: false,
    kills: np.ki,
  };
}

export function unpackEnemy(ne: NetEnemy): EnemyState {
  return {
    id: ne.id,
    kind: ne.k,
    x: ne.x,
    z: ne.z,
    vx: 0,
    vz: 0,
    knockVx: 0,
    knockVz: 0,
    yaw: ne.y,
    hp: ne.hp,
    maxHp: ne.mh,
    radius: ne.r,
    speed: 0,
    damage: 0,
    scale: ne.s,
    xpValue: 0,
    goldValue: 0,
    knockbackResist: 0,
    ignoreLow: false,
    stunTimer: ne.st ?? 0,
    primaryStunCooldown: 0,
    slowTimer: ne.sl ?? 0,
    slowFactor: 0,
    corruptedTimer: ne.co ?? 0,
    hitFlashTimer: ne.hf ?? 0,
    attackCooldown: 0,
    fuseTimer: ne.ft ?? 0,
    convincedTimer: ne.cv ?? 0,
    windup: ne.wu ?? 0,
    guard: ne.gd === undefined ? undefined : ne.gd * ne.mh,
    heldBy: ne.hb,
    reading: ne.rd === 1,
    fuseDuration: HANDCUFF_FUSE_DURATION,
    territorialState: ne.k === "bear" ? (ne.ts === 1 ? "aggro" : "idle") : undefined,
    bossPhase: ne.bp ?? 1,
    phaseTransitionTimer: ne.pt ?? 0,
    calloutTimer: ne.ct ?? 0,
    bossPhaseTimer: 0,
    bossChargeTimer: ne.bg ?? 0,
    bossChargeDirX: 0,
    bossChargeDirZ: 0,
    bossChargeTelegraph: ne.bt ?? 0,
    bossPatternIndex: 0,
    leapTimer: ne.lp ?? 0,
    flee: ne.fl === 1,
    van: ne.vn && { beam: ne.vn[0], antennas: ne.vn[1], offAir: ne.vn[2], nextSnap: 0, lastSeen: ne.vn[0], side: 1, turnIn: 0, crewIn: 0, flashIn: 0 },
    court: ne.ju && { rule: ne.ju.r ? unpackRule(ne.ju.r) : null, terms: ne.ju.t, nextIn: 0, throwIn: 0, bag: [], broken: [] },
  };
}

function unpackRule([kind, left, total, x, z]: NonNullable<NonNullable<NetEnemy["ju"]>["r"]>): Rule {
  return { kind, left, total, x, z };
}

export type UnpackedSnapshotEntities = Pick<
  RunState,
  | "players"
  | "enemies"
  | "projectiles"
  | "fireballs"
  | "sweepBeams"
  | "tornadoes"
  | "briefcases"
  | "mortars"
  | "groundZones"
  | "drops"
  | "openedChestIds"
>;

export function unpackSnapshotEntities(snap: NetSnapshot): UnpackedSnapshotEntities {
  const players: Record<string, PlayerState> = {};
  for (let i = 0; i < snap.players.length; i++) {
    const p = unpackPlayer(snap.players[i]!);
    players[p.id] = p;
  }

  const enemies: EnemyState[] = new Array(snap.enemies.length);
  for (let i = 0; i < snap.enemies.length; i++) enemies[i] = unpackEnemy(snap.enemies[i]!);

  const projectiles: ProjectileState[] = new Array(snap.projectiles.length);
  for (let i = 0; i < snap.projectiles.length; i++) {
    const pr = snap.projectiles[i]!;
    projectiles[i] = {
      id: pr.id,
      ownerId: "",
      kind: pr.k,
      x: pr.x,
      z: pr.z,
      vx: pr.vx,
      vz: pr.vz,
      damage: 0,
      radius: 0.3,
      life: 1,
      maxLife: 1,
      pierceLeft: 0,
      hitEnemyIds: [],
      homingTurnRate: 0,
      knockback: 0,
    };
  }

  const drops: DropState[] = new Array(snap.drops.length);
  for (let i = 0; i < snap.drops.length; i++) {
    const d = snap.drops[i]!;
    drops[i] = { id: d.id, kind: d.k, x: d.x, z: d.z, value: d.v, age: 0 };
  }

  const briefcases: BriefcaseState[] = new Array(snap.briefcases.length);
  for (let i = 0; i < snap.briefcases.length; i++) {
    const b = snap.briefcases[i]!;
    briefcases[i] = { id: b.id, ownerId: b.o, angle: b.a, orbitRadius: 2.5, x: b.x, z: b.z, damage: 0, hitCooldowns: {} };
  }

  const tornadoes: TornadoState[] = new Array(snap.tornadoes.length);
  for (let i = 0; i < snap.tornadoes.length; i++) {
    const t = snap.tornadoes[i]!;
    tornadoes[i] = { id: t.id, ownerId: t.o, angle: t.a, orbitRadius: 5, x: t.x, z: t.z, damage: 0, tickTimer: 0 };
  }

  const mortars: PlayerMortarState[] = new Array(snap.mortars.length);
  for (let i = 0; i < snap.mortars.length; i++) {
    const m = snap.mortars[i]!;
    mortars[i] = {
      id: m.id,
      ownerId: "",
      kind: m.k,
      startX: m.sx,
      startZ: m.sz,
      targetX: m.tx,
      targetZ: m.tz,
      radius: m.r,
      damage: 0,
      elapsed: m.e,
      flightDuration: m.fd,
    };
  }

  const fireballs: FireballTelegraph[] = new Array(snap.fireballs.length);
  for (let i = 0; i < snap.fireballs.length; i++) {
    const fb = snap.fireballs[i]!;
    fireballs[i] = {
      id: fb.id,
      kind: fb.k,
      startX: fb.sx,
      startZ: fb.sz,
      targetX: fb.tx,
      targetZ: fb.tz,
      radius: fb.r,
      damage: 0,
      elapsed: fb.e,
      telegraphDuration: fb.td,
      flightDuration: fb.fd,
      fromBoss: fb.b === 1,
    };
  }

  const groundZones: GroundZoneState[] = new Array(snap.groundZones.length);
  for (let i = 0; i < snap.groundZones.length; i++) {
    const gz = snap.groundZones[i]!;
    groundZones[i] = {
      id: gz.id,
      ownerId: "",
      kind: gz.k,
      x: gz.x,
      z: gz.z,
      radius: gz.r,
      remaining: gz.rem,
      duration: gz.dur,
      tickTimer: 0,
      tickInterval: 0.5,
      damagePerTick: 0,
      slowFactor: 0,
      healPerTick: 0,
    };
  }

  const sweepBeams: SweepBeamState[] = new Array(snap.sweepBeams.length);
  for (let i = 0; i < snap.sweepBeams.length; i++) {
    const sb = snap.sweepBeams[i]!;
    sweepBeams[i] = {
      id: sb.id,
      ownerEnemyId: 0,
      x: sb.x,
      z: sb.z,
      angle: sb.a,
      angularSpeed: sb.w,
      armCount: sb.n,
      length: sb.l,
      halfWidth: sb.hw,
      damage: 0,
      elapsed: sb.e,
      telegraphDuration: sb.td,
      activeDuration: sb.ad,
      playerHitCooldowns: {},
    };
  }

  const openedChestIds: Record<string, true> = {};
  for (let i = 0; i < snap.openedChestIds.length; i++) {
    openedChestIds[snap.openedChestIds[i]!] = true;
  }

  return { players, enemies, projectiles, fireballs, sweepBeams, tornadoes, briefcases, mortars, groundZones, drops, openedChestIds };
}
