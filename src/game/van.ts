import { BOSS_RED, ORB_FLIGHT, alivePlayers, mark, summon, type BossAim, type BossContext, type Velocity } from "./bossMoves";
import { segmentHitsCollider } from "./collision";
import type { EnemyState, PlayerState } from "./types";

/**
 * Carul de Reportaj looks for you with the light on its roof. Whoever stays in it goes on air: the whole press runs to them,
 * more get out of the van, and every flash lands at their feet. Houses, columns and the ballot box stop the light. Damage
 * snaps its three antennas one by one; without the last of them it loses the connection and stands there for a while.
 */
export interface VanState {
  /** Where the light points. */
  beam: number;
  antennas: number;
  /** Health at which the next antenna goes. */
  nextSnap: number;
  /** Seconds until the antennas are up again, once it can drive; 0 = on air. */
  offAir: number;
  /** Where it last saw somebody: it searches around there. */
  lastSeen: number;
  /** It drives around you, one way or the other, for a while. */
  side: 1 | -1;
  turnIn: number;
  crewIn: number;
  flashIn: number;
}

export const BEAM_LENGTH = 22;
/** Half the angle of the light. */
export const BEAM_HALF = 0.3;
/** How fast the light turns (radians a second): slower than somebody running close by, faster than somebody far away. */
const BEAM_TURN = 0.85;
/** This long in the light and you are on air; this long after you are out of it, they lose you. */
const SEEN_SEC = 0.5;
export const LIVE_SEC = 1.8;
/** How much faster the press runs to somebody who is on air. */
export const LIVE_RUSH = 1.2;
const CREW_EVERY_SEC = 2.6;
const FLASH_EVERY_SEC = 1.6;
export const ANTENNAS = 3;
const ANTENNA_HP_SHARE = 0.085;
const LOST_SIGNAL_SEC = 4;
const REPAIR_SEC = 3;
/** It needs a moment to set up before it goes on air for the first time. */
const SETUP_SEC = 2.4;
/** It keeps this far away while it can see you. */
const CLOSEST = 6.5;
const FARTHEST = 14;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

function turnTo(from: number, to: number, most: number): number {
  return wrap(from + Math.max(-most, Math.min(most, wrap(to - from))));
}

function sees(ctx: BossContext, e: EnemyState, p: PlayerState): boolean {
  return Math.hypot(p.x - e.x, p.z - e.z) <= BEAM_LENGTH && !segmentHitsCollider(e.x, e.z, p.x, p.z, 0.1, ctx.colliders, true);
}

/** Is this player standing in the light? */
function inBeam(ctx: BossContext, e: EnemyState, p: PlayerState): boolean {
  return Math.abs(wrap(Math.atan2(p.x - e.x, p.z - e.z) - e.van!.beam)) <= BEAM_HALF && sees(ctx, e, p);
}

export function tickVan(ctx: BossContext, e: EnemyState, aim: BossAim): Velocity {
  const { state, events, dt } = ctx;
  const angle = Math.atan2(aim.dirX, aim.dirZ);
  const van = (e.van ??= {
    beam: angle + 1.2, antennas: ANTENNAS, nextSnap: 0, offAir: SETUP_SEC, lastSeen: angle, side: 1, turnIn: 5, crewIn: 0, flashIn: 0,
  });
  const angry = e.hp < e.maxHp * 0.5;
  const spotted = sees(ctx, e, aim.target);

  if (van.offAir > 0) {
    van.offAir = Math.max(0, van.offAir - dt);
    if (van.offAir > 0) return drive(ctx, e, aim, spotted);
    van.antennas = ANTENNAS;
    van.nextSnap = e.hp - e.maxHp * ANTENNA_HP_SHARE;
    van.beam = angle + van.side * 1.2;
    events.push({ kind: "sfx", sound: "news", x: e.x, z: e.z });
  }

  while (van.antennas > 0 && e.hp <= van.nextSnap) {
    van.antennas -= 1;
    van.nextSnap -= e.maxHp * ANTENNA_HP_SHARE;
    events.push({ kind: "burst", x: e.x, z: e.z, color: "#ffffff", count: 12, scale: 1.4 });
    events.push({ kind: "sfx", sound: "glass", x: e.x, z: e.z });
  }
  if (van.antennas === 0) return loseSignal(ctx, e);

  if (spotted) van.lastSeen = angle;
  const search = van.lastSeen + Math.sin(state.elapsed * 1.6) * 0.8;
  van.beam = turnTo(van.beam, spotted ? angle : search, BEAM_TURN * (angry ? 1.35 : 1) * dt);

  const live: PlayerState[] = [];
  for (const p of alivePlayers(state)) {
    const lit = inBeam(ctx, e, p);
    p.seen = Math.max(0, Math.min(SEEN_SEC, p.seen + (lit ? dt : -1.5 * dt)));
    if (lit && p.seen >= SEEN_SEC) {
      if (p.liveTimer <= 0) events.push({ kind: "sfx", sound: "news", x: p.x, z: p.z });
      p.liveTimer = LIVE_SEC;
    }
    if (p.liveTimer > 0) live.push(p);
  }
  van.crewIn = Math.max(0, van.crewIn - dt);
  van.flashIn = Math.max(0, van.flashIn - dt);
  if (live.length > 0 && van.crewIn === 0) {
    van.crewIn = CREW_EVERY_SEC;
    summon(ctx, e, ["reporter"], 2.6);
  }
  if (live.length > 0 && van.flashIn === 0) {
    van.flashIn = FLASH_EVERY_SEC;
    for (const p of live) mark(ctx, e, p.x + p.vx * 0.45, p.z + p.vz * 0.45, 2.1, 17, { kind: "news", flight: ORB_FLIGHT });
    events.push({ kind: "sfx", sound: "volley", x: e.x, z: e.z });
  }
  return drive(ctx, e, aim, spotted);
}

/** Comes closer until it can see you, then drives around you, so no column hides you for long. */
function drive(ctx: BossContext, e: EnemyState, { dirX, dirZ, goX, goZ, distance }: BossAim, spotted: boolean): Velocity {
  const van = e.van!;
  van.turnIn -= ctx.dt;
  if (van.turnIn <= 0) {
    van.turnIn = 4.5 + ctx.rand() * 3;
    van.side = van.side === 1 ? -1 : 1;
  }
  let x = goX;
  let z = goZ;
  if (spotted && distance < FARTHEST) {
    const back = distance < CLOSEST ? 0.5 : 0;
    x = (-dirZ * van.side) * 0.65 - dirX * back;
    z = dirX * van.side * 0.65 - dirZ * back;
  }
  e.yaw = turnTo(e.yaw, Math.atan2(x, z), 4 * ctx.dt);
  return { x: x * e.speed, z: z * e.speed };
}

function loseSignal(ctx: BossContext, e: EnemyState): Velocity {
  const { state, events } = ctx;
  e.van!.offAir = REPAIR_SEC;
  e.stunTimer = LOST_SIGNAL_SEC;
  leaveAir(state.playerOrder.map((id) => state.players[id]));
  events.push({ kind: "sfx", sound: "offAir", x: e.x, z: e.z });
  events.push({ kind: "shake", intensity: 0.7, x: e.x, z: e.z });
  events.push({ kind: "burst", x: e.x, z: e.z, color: BOSS_RED, count: 20, scale: 1.5 });
  events.push({ kind: "toast", message: "„Am pierdut legătura cu colegii de pe teren!” Acum lovește-l!", accent: "#ffd23f" });
  return { x: 0, z: 0 };
}

/** The cameras are off: nobody is on air any more. */
export function leaveAir(players: readonly (PlayerState | undefined)[]): void {
  for (const p of players) if (p) p.liveTimer = p.seen = 0;
}
