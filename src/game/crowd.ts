import { startCharge, tickCharge, crashed, type BossAim, type BossContext, type Velocity } from "./bossMoves";
import { DISTRICT_RADIUS, STATIONS, areaAt, type StationId } from "./city";
import { segmentHitsCollider } from "./collision";
import { DISASTER_AT_MIN, ENEMY_ARCHETYPES, getDifficultyTier } from "./director";
import type { EnemyKind, EnemyState, Killer, PlayerState, RunState } from "./types";

/**
 * What the horde does. Nobody in it simply runs at you: each kind asks a question of its own, and its answer is short.
 *  - Reporters come from all sides and close a circle. Do not let them.
 *  - Paparazzi ride scooters around you, brake, flash and leave.
 *  - The host pushes his desk ahead, and what you throw from the front stays in it. Go around.
 *  - The troll holds up those he writes for: they cannot fall while he does. Find him.
 * Then there are those you meet only in one part of the city (see LOCALS).
 */

/** What the crowd needs from the simulation, on top of what the bosses get. */
export interface CrowdContext extends BossContext {
  hurt: (p: PlayerState, amount: number, by: Killer) => void;
  /** Moves a player by (dx, dz), as far as the walls allow. */
  shove: (p: PlayerState, dx: number, dz: number) => void;
  slow: (p: PlayerState, factor: number, seconds: number) => void;
}

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
/** The shortest way from one angle to another. */
const wrap = (a: number): number => a - TAU * Math.round(a / TAU);
const STAY: Velocity = { x: 0, z: 0 };

/** Between two middles: close enough to be touched by somebody who stretches an arm out. */
const REACH = 2.75;

// --- Reporters --------------------------------------------------------------------------------------------------------------

/** How far from you they stand, and from where on they stop walking and look for a free place in the circle. */
const RING = 2.25;
const CLOSING_IN = 8;
const POKE_SEC = 0.38;
const POKE_EVERY = 1.4;
/** With this many around you there is no way to run. */
export const SURROUNDED = 5;
const SURROUND_SLOW = 0.24;

// --- Paparazzi --------------------------------------------------------------------------------------------------------------

const RIDE_RADIUS = 10.5;
/** They turn towards you this long before they may flash again. */
const RUN_IN_SEC = 1.3;
/** A scooter whose rider is gone rolls on this far, and over whoever stands there. */
export const SCOOTER_ROLLS = 7;

// --- The host ---------------------------------------------------------------------------------------------------------------

/** What the desk takes, as a share of his own health, and how fast he can turn it, in radians a second. */
export const DESK_SHARE = 0.7;
const DESK_TURN = 1.5;
/** Half of the angle the desk covers. */
const DESK_COVERS = 1.15;
export const DESK_BROKEN_SEC = 1.7;
/** He pushes it into you: how long you see it coming, and how far it throws you. */
const DESK_REACH = REACH + 0.35;
const DESK_PUSH_SEC = 0.5;
const DESK_THROWS = 2.4;

// --- The troll --------------------------------------------------------------------------------------------------------------

export const TROLL_HOLDS = 4;
/** How far he can be from those he holds up, and how often he takes on another. */
const TROLL_REACH = 22;
const TROLL_EVERY = 0.7;

// --- Locals -----------------------------------------------------------------------------------------------------------------

/** Bots hop, all of them on the same beat; each one that is left alone for this long is shared. */
export const BOT_BEAT = 0.56;
export const BOT_SHARED_AFTER = 6;
const BOT_JUMP = 0.55;

/** The masked squad: how far apart they stand, from how far they charge, how long you see where, and how a wall feels. */
const SQUAD_GAP = 1.5;
const SQUAD_CHARGES_FROM = 10;
const SQUAD_AIMS_SEC = 0.85;
const SQUAD_REST_SEC = 3;
const WALL_SEC = 2.4;
/** Enough to carry them well past you, into whatever is behind you. */
export const RAM_SPEED = 1.12;

/** The voter with the bucket: what she takes, and how long she is on your side for it. */
export const BUCKET_SHARE = 0.08;
export const BUCKET_LEAST = 15;
export const BUCKET_MOST = 150;
export const VOTER_SEC = 18;
const BUCKET_SEC = 0.6;

/** The wind turns every so many seconds, for all the turncoats at once. */
export const WIND_SEC = 4.5;
const TURNED_SEC = 0.8;

/** The man with the newspaper: he stands still only while somebody looks his way. */
const LOOK_HALF = 0.95;
const LOOK_FAR = 28;
const AGENT_STRIKES_SEC = 0.4;

/** How much faster than at the start they are when DEZASTRU begins. */
const CALM_PACE = getDifficultyTier(DISASTER_AT_MIN * 60).speedScale;

const FLASH_RADIUS = 4.6;
const FLASH_WINDUP = 0.65;

/** Kinds that player weapons do not touch at all. */
export function isUntouchable(e: Pick<EnemyState, "kind">): boolean {
  return e.kind === "voter";
}

/** Hidden behind a newspaper: weapons that aim by themselves do not notice him. */
export function isHidden(e: Pick<EnemyState, "reading">): boolean {
  return e.reading === true;
}

/** Which way the wind blows, and for how long still. */
export function windAt(elapsed: number): { withYou: boolean; left: number } {
  const turns = elapsed / WIND_SEC;
  return { withYou: Math.floor(turns) % 2 === 1, left: WIND_SEC * (1 - (turns % 1)) };
}

export function bucketPrice(gold: number): number {
  return Math.round(clamp(gold * BUCKET_SHARE, BUCKET_LEAST, BUCKET_MOST));
}

/** Would something flying along (vx, vz) hit the desk instead of the man behind it? */
export function deskStops(e: Pick<EnemyState, "guard" | "yaw">, vx: number, vz: number): boolean {
  if (!e.guard || e.guard <= 0) return false;
  return Math.abs(wrap(Math.atan2(-vx, -vz) - e.yaw)) < DESK_COVERS;
}

// --- Who comes --------------------------------------------------------------------------------------------------------------

/** How many come at once, and how many of the usual ones they take the place of. */
export const SQUADS: Partial<Record<EnemyKind, { size: number; cost: number }>> = {
  reporter: { size: 2, cost: 1 },
  bot: { size: 5, cost: 1.2 },
  masked: { size: 4, cost: 3 },
};

/** Never more than this many of a kind at once: one more for each extra player. */
const AT_MOST: Partial<Record<EnemyKind, number>> = { troll: 2, voter: 1, masked: 8, agent: 3, bot: 30 };

export function hasRoomFor(state: Pick<RunState, "enemies" | "playerOrder">, kind: EnemyKind): boolean {
  const most = AT_MOST[kind];
  if (most === undefined) return true;
  const extra = Math.max(0, state.playerOrder.length - 1) * (SQUADS[kind]?.size ?? 1);
  let alive = 0;
  for (const e of state.enemies) if (e.kind === kind && e.hp > 0) alive++;
  return alive + (SQUADS[kind]?.size ?? 1) <= most + extra;
}

/**
 * A rehearsal: whom to invite so that somebody can show what he does, how many squads of each, and what the candidate has in
 * his pockets.
 */
export function castFor(kind: EnemyKind): { who: readonly (readonly [EnemyKind, number])[]; gold: number } {
  switch (kind) {
    case "reporter":
      return { who: [[kind, 4]], gold: 0 };
    case "paparazzi":
      return { who: [[kind, 3], ["cameraman", 1]], gold: 0 };
    case "anchor":
      return { who: [[kind, 1], ["cameraman", 2]], gold: 0 };
    case "troll":
      return { who: [[kind, 1], ["cameraman", 3], ["reporter", 1]], gold: 0 };
    case "bot":
      return { who: [[kind, 1]], gold: 0 };
    case "masked":
      return { who: [[kind, 1]], gold: 0 };
    case "voter":
      return { who: [[kind, 1], ["reporter", 2]], gold: 200 };
    case "cocalar":
      return { who: [[kind, 4]], gold: 200 };
    case "turncoat":
      return { who: [[kind, 5], ["cameraman", 2]], gold: 0 };
    case "agent":
      return { who: [[kind, 1], ["reporter", 1]], gold: 0 };
    default:
      return { who: [[kind, kind === "editor" ? 1 : 3]], gold: 0 };
  }
}

interface Local {
  kind: EnemyKind;
  /** Share of the usual press they stand in for. */
  share: number;
}

/** Every part of the city has its own people. The route you choose decides whom you meet. */
const LOCALS: Record<StationId, readonly Local[]> = {
  victoria: [{ kind: "voter", share: 0.14 }],
  pipera: [{ kind: "bot", share: 0.34 }],
  justitie: [{ kind: "masked", share: 0.2 }],
  berceni: [{ kind: "cocalar", share: 0.5 }],
  parlament: [{ kind: "turncoat", share: 0.42 }, { kind: "agent", share: 0.12 }],
};

/** Whose neighbourhood is this? */
export function turfAt(x: number, z: number): StationId | null {
  if (areaAt(x, z).name === "Berceni") return "berceni";
  let mine: StationId | null = null;
  let near = DISTRICT_RADIUS + 14;
  for (const s of Object.values(STATIONS)) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d >= near) continue;
    near = d;
    mine = s.id;
  }
  return mine;
}

/** Locals take the place of the light press: reporters and paparazzi. */
export function localFor(state: RunState, target: PlayerState, kind: EnemyKind, rand: () => number): EnemyKind {
  if (kind !== "reporter" && kind !== "paparazzi") return kind;
  const turf = turfAt(target.x, target.z);
  if (!turf) return kind;
  let r = rand();
  for (const local of LOCALS[turf]) {
    if (r < local.share) return hasRoomFor(state, local.kind) ? local.kind : kind;
    r -= local.share;
  }
  return kind;
}

// --- What they do -----------------------------------------------------------------------------------------------------------

/** One step of somebody in the crowd: attacks, and the velocity they want. */
export function tickCrowd(ctx: CrowdContext, e: EnemyState, aim: BossAim, onStrike: boolean): Velocity {
  switch (e.kind) {
    case "reporter":
      return surround(ctx, e, aim);
    case "paparazzi":
      return ride(ctx, e, aim, onStrike);
    case "anchor":
      return pushDesk(ctx, e, aim);
    case "troll":
      return write(ctx, e, aim);
    case "bot":
      return hop(ctx, e, aim);
    case "masked":
      return raid(ctx, e, aim);
    case "voter":
      return askForSomething(ctx, e, aim);
    case "turncoat":
      return turnCoat(ctx, e, aim);
    case "agent":
      return follow(ctx, e, aim);
    default:
      e.yaw = Math.atan2(aim.dirX, aim.dirZ);
      return { x: aim.goX * e.speed, z: aim.goZ * e.speed };
  }
}

/** Is there a clear line to the target? Looked up ten times a second: with a crowd, walls are the costly part. */
function hasClearLine(ctx: CrowdContext, e: EnemyState, target: PlayerState): boolean {
  if (e.clear === undefined || (ctx.state.tick + e.id) % 6 === 0) e.clear = !segmentHitsCollider(e.x, e.z, target.x, target.z, 0.3, ctx.colliders, true);
  return e.clear;
}

const towards = ({ goX, goZ }: BossAim, speed: number): Velocity => ({ x: goX * speed, z: goZ * speed });

/**
 * A blow you can see coming: the arm goes back, then it lands if you are still there. Returns null while nothing is being
 * prepared, and true on the step in which the blow lands.
 */
function windUp(ctx: CrowdContext, e: EnemyState): boolean | null {
  if (!e.windup || e.windup <= 0) return null;
  e.windup = Math.max(0, e.windup - ctx.dt);
  return e.windup === 0;
}

/** 1 until DEZASTRU. Then, the faster the horde gets, the less time it leaves you: a run has to end (see getDifficultyTier). */
function hurry(e: EnemyState): number {
  return Math.max(1, e.speed / ENEMY_ARCHETYPES[e.kind].speed / CALM_PACE);
}

function prepare(e: EnemyState, seconds: number, again: number): void {
  e.windup = seconds / hurry(e);
  // Not all of them at the same time
  e.attackCooldown = again + (e.id % 5) * 0.15;
}

/** They come along while the arm goes back: a step to the side is enough, a walk is not. */
function comeAlong(e: EnemyState, { dirX, dirZ, distance }: BossAim): Velocity {
  const pace = clamp((distance - 2) * 6, 0, e.speed * 0.75);
  return { x: dirX * pace, z: dirZ * pace };
}

/** Reporters cut you off, then take a place around you, each on a side of their own, and push the microphone in your face. */
function surround(ctx: CrowdContext, e: EnemyState, aim: BossAim): Velocity {
  const { target, dirX, dirZ, distance } = aim;
  e.yaw = Math.atan2(dirX, dirZ);
  const lands = windUp(ctx, e);
  if (lands !== null) {
    if (lands && distance <= REACH) ctx.hurt(target, e.damage, e.kind);
    return lands ? STAY : comeAlong(e, aim);
  }
  const straight = aim.goX * dirX + aim.goZ * dirZ > 0.98;
  if (distance > CLOSING_IN || !straight) {
    if (!straight) return towards(aim, e.speed);
    // Where you will be, not where you are
    const lead = Math.min(1.1, distance / (e.speed + 8));
    const x = target.x + target.vx * lead - e.x;
    const z = target.z + target.vz * lead - e.z;
    const d = Math.hypot(x, z) || 1;
    return { x: (x / d) * e.speed, z: (z / d) * e.speed };
  }
  if (distance <= RING + 0.45 && e.attackCooldown <= 0) {
    prepare(e, POKE_SEC, POKE_EVERY);
    return STAY;
  }
  const at = Math.atan2(-dirX, -dirZ);
  const turn = wrap(e.id * 2.39996 - at);
  // Around you, not through you: further out while there is still far to go
  const want = RING + 1.2 * Math.min(1.7, Math.abs(turn));
  const round = clamp(turn * 2.2, -1, 1);
  const inward = clamp((distance - want) * 1.4, -1, 1);
  const x = Math.cos(at) * round - Math.sin(at) * inward;
  const z = -Math.sin(at) * round - Math.cos(at) * inward;
  const d = Math.max(1, Math.hypot(x, z));
  return { x: (x / d) * e.speed, z: (z / d) * e.speed };
}

/** With enough microphones around, nobody runs. Once per step and player. */
export function holdSurrounded(ctx: CrowdContext, players: readonly PlayerState[]): void {
  for (const p of players) {
    let around = 0;
    for (const e of ctx.state.enemies) if (e.kind === "reporter" && e.hp > 0 && !e.convincedTimer && Math.hypot(e.x - p.x, e.z - p.z) < REACH + 0.5) around++;
    if (around >= SURROUNDED && p.dashTimer <= 0) ctx.slow(p, SURROUND_SLOW, 0.2);
  }
}

/** Paparazzi circle on their scooters, cut in, brake, mark a circle, flash whoever is still in it, and ride off. */
function ride(ctx: CrowdContext, e: EnemyState, aim: BossAim, onStrike: boolean): Velocity {
  const { state } = ctx;
  const { target, dirX, dirZ, distance } = aim;
  if (!onStrike && distance <= FLASH_RADIUS * 0.8 && e.attackCooldown <= 0) {
    if (hasClearLine(ctx, e, target)) {
      const warning = FLASH_WINDUP / hurry(e);
      e.attackCooldown = 4.4;
      e.stunTimer = Math.max(e.stunTimer, warning);
      e.yaw = Math.atan2(dirX, dirZ);
      ctx.events.push({ kind: "sfx", sound: "skid", x: e.x, z: e.z });
      state.fireballs.push({
        id: state.nextEntityId++,
        by: e.kind,
        kind: "flash",
        slow: { factor: 0.22, duration: 0.8 },
        startX: e.x,
        startZ: e.z,
        targetX: e.x,
        targetZ: e.z,
        radius: FLASH_RADIUS,
        damage: Math.round(e.damage * 1.1),
        elapsed: 0,
        telegraphDuration: warning,
        flightDuration: 0,
        fromBoss: false,
      });
      return STAY;
    }
  }
  const straight = aim.goX * dirX + aim.goZ * dirZ > 0.9;
  let want = towards(aim, e.speed * 1.1);
  if (e.attackCooldown > RUN_IN_SEC && distance < 20 && straight) {
    const side = e.id % 2 === 0 ? 1 : -1;
    const inward = clamp((distance - RIDE_RADIUS) / 4, -1, 1);
    const x = -dirZ * side + dirX * inward * 1.2;
    const z = dirX * side + dirZ * inward * 1.2;
    const d = Math.hypot(x, z) || 1;
    want = { x: (x / d) * e.speed * 1.15, z: (z / d) * e.speed * 1.15 };
  }
  // A scooter points where it goes
  if (Math.hypot(e.vx, e.vz) > 1) e.yaw = Math.atan2(e.vx, e.vz);
  return want;
}

/** The host walks behind his desk and turns it towards you, but not as fast as you can go around it. */
function pushDesk(ctx: CrowdContext, e: EnemyState, aim: BossAim): Velocity {
  const { target, distance } = aim;
  const want = Math.atan2(aim.dirX, aim.dirZ);
  const behindDesk = (e.guard ?? 0) > 0;
  const lands = windUp(ctx, e);
  if (lands !== null) {
    // Only those in front of him
    if (lands && distance <= DESK_REACH && Math.abs(wrap(want - e.yaw)) < 1.1) {
      ctx.hurt(target, e.damage, e.kind);
      if (behindDesk) ctx.shove(target, aim.dirX * DESK_THROWS, aim.dirZ * DESK_THROWS);
    }
    return lands ? STAY : comeAlong(e, aim);
  }
  e.yaw = behindDesk ? wrap(e.yaw + clamp(wrap(want - e.yaw), -DESK_TURN * ctx.dt, DESK_TURN * ctx.dt)) : want;
  if (distance <= DESK_REACH - 0.5 && e.attackCooldown <= 0 && Math.abs(wrap(want - e.yaw)) < 0.8) {
    prepare(e, DESK_PUSH_SEC, 1.4);
    return STAY;
  }
  return distance < e.radius + 0.95 ? STAY : towards(aim, behindDesk ? e.speed : e.speed * 1.25);
}

/** The troll stays behind the others with his laptop, and backs away when you come for him. */
function write(ctx: CrowdContext, e: EnemyState, aim: BossAim): Velocity {
  const { state } = ctx;
  const { target, dirX, dirZ, distance } = aim;
  e.yaw = Math.atan2(dirX, dirZ);
  let held = 0;
  for (const o of state.enemies) {
    if (o.heldBy !== e.id) continue;
    if (o.hp > 0 && !o.convincedTimer && Math.hypot(o.x - e.x, o.z - e.z) < TROLL_REACH + 5) held++;
    else o.heldBy = undefined;
  }
  if (held < TROLL_HOLDS && e.attackCooldown <= 0 && distance < 26) {
    // Whoever is closest to you needs it most
    let best: EnemyState | null = null;
    let near = Infinity;
    for (const o of state.enemies) {
      if (o.hp <= 0 || o.heldBy !== undefined || o.convincedTimer || !HELD.has(o.kind)) continue;
      if (Math.hypot(o.x - e.x, o.z - e.z) > TROLL_REACH) continue;
      const d = Math.hypot(o.x - target.x, o.z - target.z);
      if (d >= near) continue;
      near = d;
      best = o;
    }
    e.attackCooldown = TROLL_EVERY;
    if (best) {
      best.heldBy = e.id;
      ctx.events.push({ kind: "sfx", sound: "typing", x: e.x, z: e.z });
    }
  }
  if (distance > 17) return towards(aim, e.speed);
  if (distance < 9) return { x: -dirX * e.speed * 1.15, z: -dirZ * e.speed * 1.15 };
  if (distance < 13) return { x: -dirX * e.speed * 0.6, z: -dirZ * e.speed * 0.6 };
  return STAY;
}

/** Whom a troll writes for. */
const HELD: ReadonlySet<EnemyKind> = new Set<EnemyKind>(["reporter", "paparazzi", "anchor", "cameraman", "cocalar", "masked", "turncoat"]);

/** Is somebody holding this one up? Then it cannot fall, whatever hits it. */
export function isHeld(state: Pick<RunState, "enemies">, e: EnemyState): boolean {
  if (e.heldBy === undefined) return false;
  if (state.enemies.some((o) => o.id === e.heldBy && o.hp > 0)) return true;
  e.heldBy = undefined;
  return false;
}

/** Bots hop towards you, all on the same beat. One that nobody hits is shared, and then there are two. */
function hop(ctx: CrowdContext, e: EnemyState, aim: BossAim): Velocity {
  const { state } = ctx;
  e.yaw = Math.atan2(aim.dirX, aim.dirZ);
  e.share = (e.share ?? BOT_SHARED_AFTER + (e.id % 4) * 0.4) - ctx.dt;
  if (e.share <= 0) {
    e.share = BOT_SHARED_AFTER + (e.id % 4) * 0.4;
    if (hasRoomFor(state, "bot") && aim.distance < 40) {
      const a = e.id * 2.4;
      const copy = ctx.spawnEnemy("bot", e.x + Math.sin(a) * 0.9, e.z + Math.cos(a) * 0.9);
      Object.assign(copy, { copy: true, xpValue: 0, goldValue: 0, yaw: e.yaw });
      ctx.events.push({ kind: "sfx", sound: "viral", x: e.x, z: e.z });
    }
  }
  const beat = (state.elapsed % BOT_BEAT) / BOT_BEAT;
  return beat < BOT_JUMP ? towards(aim, e.speed / BOT_JUMP) : STAY;
}

/** The squad walks in line behind whoever leads it, stops, shows you where it will go, and goes, all at once. */
function raid(ctx: CrowdContext, e: EnemyState, aim: BossAim): Velocity {
  const { state, events } = ctx;
  if (e.bossChargeTimer > 0 && crashed(ctx, e)) {
    e.bossChargeTimer = 0;
    e.stunTimer = WALL_SEC;
    e.attackCooldown = WALL_SEC + 1.2;
    events.push({ kind: "sfx", sound: "ram", x: e.x, z: e.z });
    events.push({ kind: "burst", x: e.x, z: e.z, color: "#e8d3b0", count: 8, scale: 1 });
    return STAY;
  }
  const running = tickCharge(ctx, e, RAM_SPEED);
  if (running) return running;

  const { target, dirX, dirZ, distance } = aim;
  const squad = state.enemies.filter((o) => o.kind === "masked" && o.hp > 0 && o.pack === e.pack && !o.convincedTimer).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  const leader = squad[0] ?? e;
  if (e === leader) {
    e.yaw = Math.atan2(dirX, dirZ);
    // Something in the way: they come round the corner, however close you are behind it
    if (!hasClearLine(ctx, e, target)) return towards(aim, e.speed);
    if (distance < SQUAD_CHARGES_FROM && e.attackCooldown <= 0) {
      events.push({ kind: "sfx", sound: "boots", x: e.x, z: e.z });
      for (const o of squad) {
        o.attackCooldown = SQUAD_REST_SEC;
        if (o.stunTimer <= 0 && Math.hypot(o.x - e.x, o.z - e.z) < 7) startCharge(o, dirX, dirZ, SQUAD_AIMS_SEC);
      }
      return STAY;
    }
    // Close, but not ready: they keep their distance and wait for the order
    if (distance < 7) return { x: -dirX * e.speed * 0.7, z: -dirZ * e.speed * 0.7 };
    return distance < 9 ? STAY : towards(aim, e.speed);
  }
  // The others keep their places to the left and right of the leader
  const i = squad.indexOf(e);
  const side = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * SQUAD_GAP;
  const x = leader.x + Math.cos(leader.yaw) * side - e.x;
  const z = leader.z - Math.sin(leader.yaw) * side - e.z;
  const d = Math.hypot(x, z);
  e.yaw = d < 1.5 ? leader.yaw : Math.atan2(dirX, dirZ);
  // Too far to see the line, or left behind a corner: everybody finds the way alone
  if (d > 9 || (leader.clear && !hasClearLine(ctx, e, target))) return towards(aim, e.speed);
  const pace = Math.min(e.speed * 1.35, d * 4);
  return d < 0.1 ? STAY : { x: (x / d) * pace, z: (z / d) * pace };
}

/** She does not run and nothing stops her. With gold in her bucket she votes for you, with nothing in it you get the bucket. */
function askForSomething(ctx: CrowdContext, e: EnemyState, aim: BossAim): Velocity {
  const { target, distance } = aim;
  e.yaw = Math.atan2(aim.dirX, aim.dirZ);
  const lands = windUp(ctx, e);
  if (lands !== null) {
    if (!lands || distance > REACH + 0.2) return STAY;
    const price = bucketPrice(target.gold);
    if (target.gold < price) {
      ctx.hurt(target, e.damage, e.kind);
      ctx.shove(target, aim.dirX * 1.6, aim.dirZ * 1.6);
      ctx.events.push({ kind: "sfx", sound: "bucket", x: e.x, z: e.z });
      return STAY;
    }
    target.gold -= price;
    e.convincedTimer = VOTER_SEC;
    e.convincedBy = target.id;
    e.attackCooldown = 0.6;
    ctx.events.push({ kind: "sfx", sound: "cash", x: e.x, z: e.z });
    ctx.events.push({ kind: "burst", x: e.x, z: e.z, color: "#ffd23f", count: 10, scale: 0.9 });
    ctx.events.push({ kind: "toast", playerId: target.id, message: `Ți-a luat ${price} de aur și te votează. Deocamdată.`, accent: "#ffd23f" });
    return STAY;
  }
  if (distance <= REACH - 0.4 && e.attackCooldown <= 0) {
    prepare(e, BUCKET_SEC, 1.3);
    return STAY;
  }
  return distance < 1.7 ? STAY : towards(aim, e.speed);
}

/** While the wind is with you he fights for you (see blowWind); when it turns, he is standing next to you. */
function turnCoat(ctx: CrowdContext, e: EnemyState, aim: BossAim): Velocity {
  e.yaw = Math.atan2(aim.dirX, aim.dirZ);
  const lands = windUp(ctx, e);
  if (lands !== null) {
    if (lands && aim.distance <= REACH) ctx.hurt(aim.target, e.damage, e.kind);
    return lands ? STAY : comeAlong(e, aim);
  }
  if (aim.distance <= RING + 0.3 && e.attackCooldown <= 0) {
    prepare(e, POKE_SEC + 0.06, 1.3);
    return STAY;
  }
  return aim.distance < RING ? STAY : towards(aim, e.speed);
}

/** All turncoats turn together. Returns true for one that is on your side now. */
export function blowWind(state: RunState, e: EnemyState, target: PlayerState): boolean {
  const { withYou, left } = windAt(state.elapsed);
  if (withYou) {
    if (!e.convincedTimer) {
      e.windup = 0;
      e.convincedBy = target.id;
    }
    e.convincedTimer = left;
    return true;
  }
  if (e.convincedTimer) {
    // Back on the other side, with a moment to notice
    e.convincedTimer = 0;
    e.convincedBy = undefined;
    e.attackCooldown = Math.max(e.attackCooldown, TURNED_SEC);
  }
  return false;
}

/** He reads his newspaper as long as somebody looks at him. Turn your back and he is behind you. */
function follow(ctx: CrowdContext, e: EnemyState, aim: BossAim): Velocity {
  const { target, distance } = aim;
  e.yaw = Math.atan2(aim.dirX, aim.dirZ);
  const watched = distance < LOOK_FAR && Math.abs(wrap(Math.atan2(-aim.dirX, -aim.dirZ) - target.yaw)) < LOOK_HALF && hasClearLine(ctx, e, target);
  const lands = windUp(ctx, e);
  if (lands !== null && !watched) {
    if (lands && distance <= REACH) ctx.hurt(target, e.damage, e.kind);
    return lands ? STAY : comeAlong(e, aim);
  }
  if (watched) {
    if (!e.reading) ctx.events.push({ kind: "sfx", sound: "newspaper", x: e.x, z: e.z });
    e.reading = true;
    e.windup = 0;
    e.steerX = e.steerZ = 0;
    return STAY;
  }
  e.reading = false;
  if (distance <= RING + 0.2) {
    if (e.attackCooldown > 0) return STAY;
    prepare(e, AGENT_STRIKES_SEC, 1.9);
    return STAY;
  }
  return towards(aim, e.speed);
}
