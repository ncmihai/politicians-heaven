import { DISTRICT_RADIUS, DISTRICTS, PLACES, STATIONS, type DistrictId, type Spot, type StationId } from "./city";
import { objectiveNeeded, pickSpawnPosition } from "./director";
import { createRng, normalizeSeed, randInt, randRange } from "./prng";
import type { CaseFile, Collider, EnemyKind, EnemyState, PlayerState, RunState, SimEvent, TeleporterState } from "./types";
import { CHUNK_SIZE, openSpotNear } from "./worldGen";

/**
 * The run as a campaign through the city: win the vote in two districts of your choice, then at the Parliament.
 * A stage starts without a district. Whoever signs up at an open ballot box chooses for everyone; just walking through a
 * district decides nothing, because the way to one often leads through another.
 */

const CHARGE_RADIUS = 16;
/** The press conference is the widest of the rings that could end up on top of a place. */
const CLEAR_OF_PLACES = 9;
/** How close to a ballot box you have to stand to use it. */
export const BALLOT_RADIUS = 4.2;
/** Stand this close to a file to copy it, for this many seconds. Walking away pauses it. */
export const FILE_RADIUS = 3;
export const COPY_SEC = 3;
const THIEVES_AT_ONCE = 3;
const THIEF_GAP_SEC = 1.2;
/** Thieves take more to stop than the rest of the horde, or nobody would have to run after them. */
const THIEF_TOUGHNESS = 4;

export interface CampaignContext {
  state: RunState;
  dt: number;
  colliders: readonly Collider[];
  events: SimEvent[];
  rand: () => number;
  spawnEnemy: (kind: EnemyKind, x: number, z: number) => EnemyState;
  /** Can the horde walk from here to that player? */
  reachable: (x: number, z: number, player: PlayerState) => boolean;
  advance: (amount: number) => void;
  /** Experience for a finished file. */
  reward: (x: number, z: number) => void;
}

/** The three districts open in this cycle of stages; the seed keeps one shut. */
export function openDistricts(baseSeedLabel: string, stage: number): DistrictId[] {
  const cycle = Math.floor((Math.max(1, stage) - 1) / 3);
  const shut = DISTRICTS[randInt(createRng(normalizeSeed(`${baseSeedLabel}:sectii${cycle}`)), 0, DISTRICTS.length - 1)];
  return DISTRICTS.filter((d) => d !== shut);
}

/** Where people can vote in a stage: the districts not won yet, and the Parliament at the end of the cycle. */
export function stationsFor(baseSeedLabel: string, stage: number, voted: readonly StationId[]): StationId[] {
  if (stage % 3 === 0) return ["parlament"];
  return openDistricts(baseSeedLabel, stage).filter((d) => !voted.includes(d));
}

/** Around a station, on open ground and clear of the places that have their own ring; always the same for a seed. */
function spotsAround(seed: number, id: StationId, stage: number, count: number, from: number, to: number, apart: number): Spot[] {
  const { x, z } = STATIONS[id];
  const rng = createRng(normalizeSeed(`${seed}:${id}:${stage}`));
  const spots: Spot[] = [];
  for (let attempt = 0; attempt < 200 && spots.length < count; attempt++) {
    const angle = randRange(rng, 0, Math.PI * 2);
    const distance = randRange(rng, from, to);
    const spot = openSpotNear(seed, x + Math.cos(angle) * distance, z + Math.sin(angle) * distance, 1.2);
    if (Object.values(PLACES).some((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < p.radius + CLEAR_OF_PLACES)) continue;
    // Asking for less room each time always ends with enough spots
    if (spots.every((s) => Math.hypot(s.x - spot.x, s.z - spot.z) >= apart * (1 - attempt / 200))) spots.push(spot);
  }
  return spots;
}

/** A closed polling station with what it asks for before it opens. */
export function makeStation(seed: number, stage: number, playerCount: number, id: StationId, chosen: boolean): TeleporterState {
  const s = STATIONS[id];
  const needed = objectiveNeeded(s.objective, stage, playerCount);
  const spot = s.objective === "conference" ? spotsAround(seed, id, stage, 1, 34, 46, 0)[0]! : { x: 0, z: 0 };
  return {
    station: id,
    chosen,
    x: s.x,
    z: s.z,
    cx: s.x / CHUNK_SIZE,
    cz: s.z / CHUNK_SIZE,
    objective: s.objective,
    progress: 0,
    needed,
    objX: spot.x,
    objZ: spot.z,
    files: s.objective === "files" ? spotsAround(seed, id, stage, needed, 24, 56, 16).map((f) => ({ ...f, left: COPY_SEC })) : [],
    activated: false,
    charge: 0,
    bossKind: s.boss,
    bossId: null,
    bossDefeated: false,
    clockTimer: 0,
    clocks: 0,
    chargeRadius: CHARGE_RADIUS,
  };
}

/** Before a district is chosen, the station of the run is simply the nearest one that is open. */
export function nearestStation(open: readonly StationId[], x: number, z: number): StationId {
  let best = open[0]!;
  for (const id of open) if (distanceTo(id, x, z) < distanceTo(best, x, z)) best = id;
  return best;
}

export function distanceTo(id: StationId, x: number, z: number): number {
  return Math.hypot(STATIONS[id].x - x, STATIONS[id].z - z);
}

const FIRST_WORDS: Record<TeleporterState["objective"], string> = {
  signatures: "strânge semnături, doborând inamici",
  conference: "ține conferința de presă",
  files: "xeroxează dosarele ascunse prin cartier",
  thieves: "prinde hoții de buzunare",
  editors: "treci de Redactorii-Șefi",
};

/** The open ballot box you can sign up at from here, while the stage has no district yet. */
export function signUpAt(state: RunState, x: number, z: number): StationId | null {
  if (state.teleporter.chosen) return null;
  const id = nearestStation(state.open, x, z);
  return distanceTo(id, x, z) <= BALLOT_RADIUS ? id : null;
}

export function signUpPrompt(id: StationId): string {
  const { at, objective } = STATIONS[id];
  return `[F] Candidează ${at}: ${FIRST_WORDS[objective]}`;
}

export function signUp(state: RunState, id: StationId, events: SimEvent[]): void {
  state.teleporter = makeStation(state.seed, state.stage, state.playerOrder.length, id, true);
  const { at, objective } = STATIONS[id];
  events.push({ kind: "sfx", sound: "stamp" });
  events.push({ kind: "toast", message: `Candidezi ${at}: ${FIRST_WORDS[objective]}!`, accent: "#ffd166" });
}

export function tickCampaign(ctx: CampaignContext, alive: readonly PlayerState[]): void {
  const { state, events } = ctx;
  if (alive.length === 0) return;
  if (!state.teleporter.chosen) {
    // The Parliament is the only one left at the end: coming close is enough
    const only = state.open.length === 1 ? state.open[0]! : null;
    if (only && alive.some((p) => distanceTo(only, p.x, p.z) <= DISTRICT_RADIUS)) {
      signUp(state, only, events);
      return;
    }
    const id = nearestStation(state.open, alive[0]!.x, alive[0]!.z);
    if (id !== state.teleporter.station) state.teleporter = makeStation(state.seed, state.stage, state.playerOrder.length, id, false);
    return;
  }
  const tp = state.teleporter;
  if (tp.activated || tp.progress >= tp.needed) return;
  if (tp.objective === "files") copyFiles(ctx, alive);
  else if (tp.objective === "thieves") sendThieves(ctx, alive);
}

function copyFiles(ctx: CampaignContext, alive: readonly PlayerState[]): void {
  const tp = ctx.state.teleporter;
  for (const f of tp.files) {
    if (!alive.some((p) => Math.hypot(f.x - p.x, f.z - p.z) <= FILE_RADIUS)) continue;
    f.left -= ctx.dt;
    if (f.left > 0) continue;
    ctx.advance(1);
    ctx.reward(f.x, f.z);
    ctx.events.push({ kind: "sfx", sound: "xerox", x: f.x, z: f.z });
    ctx.events.push({ kind: "burst", x: f.x, z: f.z, color: "#ffd23f", count: 12, scale: 1 });
  }
  const left = tp.files.filter((f) => f.left > 0);
  if (left.length === tp.files.length) return;
  tp.files = left;
  if (left.length > 0) ctx.events.push({ kind: "toast", message: `Dosar xeroxat! Mai sunt ${left.length}.`, accent: "#ffd166" });
}

/** The file being copied by someone who stands here, if any. */
export function fileAt(state: RunState, x: number, z: number): CaseFile | null {
  const tp = state.teleporter;
  if (!tp.chosen || tp.activated) return null;
  return tp.files.find((f) => Math.hypot(f.x - x, f.z - z) <= FILE_RADIUS) ?? null;
}

/** Pickpockets who grabbed something and run: a few at a time, always near someone who can chase them. */
function sendThieves(ctx: CampaignContext, alive: readonly PlayerState[]): void {
  const { state, rand, events } = ctx;
  const out = state.enemies.filter((e) => e.flee && e.hp > 0).length;
  if (out >= Math.min(THIEVES_AT_ONCE, state.teleporter.needed - state.teleporter.progress)) return;
  state.duelTimer -= ctx.dt;
  if (state.duelTimer > 0) return;
  const target = alive[Math.floor(rand() * alive.length)]!;
  const pos = pickSpawnPosition(rand, target.x, target.z, ctx.colliders, 14, 22, (x, z) => ctx.reachable(x, z, target));
  if (!pos) return;
  state.duelTimer = THIEF_GAP_SEC;
  const thief = ctx.spawnEnemy("cocalar", pos.x, pos.z);
  thief.flee = true;
  thief.maxHp *= THIEF_TOUGHNESS;
  thief.hp = thief.maxHp;
  events.push({ kind: "shockwave", x: pos.x, z: pos.z, radius: 2.4, color: "#ffd166" });
}
