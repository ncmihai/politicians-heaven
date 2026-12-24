import { resolveCircleWorld } from "./collision";
import { ENEMY_ARCHETYPES, MAX_LIVE_ENEMIES, getStageMultipliers } from "./director";
import type { Collider, EnemyKind, EnemyState, FireballTelegraph, PlayerState, RunState, SimEvent } from "./types";

/** The moves that more than one boss makes, and what a boss gets to work with. */

/** What the boss moves need from the simulation. */
export interface BossContext {
  state: RunState;
  dt: number;
  colliders: readonly Collider[];
  events: SimEvent[];
  rand: () => number;
  spawnEnemy: (kind: EnemyKind, x: number, z: number) => EnemyState;
}

/** The player a boss is after, seen from the boss. */
export interface BossAim {
  target: PlayerState;
  dirX: number;
  dirZ: number;
  /** The way to walk there, which is not always straight. */
  goX: number;
  goZ: number;
  distance: number;
}

export interface Velocity {
  x: number;
  z: number;
}

export const CHARGE_SPEED = 16.5;
export const CHARGE_SEC = 0.72;
export const BOSS_RED = "#ff4d2e";

export function alivePlayers(state: RunState): PlayerState[] {
  return state.playerOrder.map((id) => state.players[id]).filter((p): p is PlayerState => p?.status === "alive");
}

/** Marks a circle on the ground that hits after `delay` seconds; with `flight`, an orb is seen flying to it. */
export function mark(
  ctx: BossContext,
  by: EnemyState,
  x: number,
  z: number,
  radius: number,
  damage: number,
  opts: { kind: NonNullable<FireballTelegraph["kind"]>; delay?: number; flight?: number; slow?: FireballTelegraph["slow"] },
): void {
  const flight = opts.flight ?? 0;
  const { dmgMult } = getStageMultipliers(ctx.state.stage);
  ctx.state.fireballs.push({
    id: ctx.state.nextEntityId++,
    by: by.kind,
    kind: opts.kind,
    slow: opts.slow,
    startX: flight > 0 ? by.x : x,
    startZ: flight > 0 ? by.z : z,
    targetX: x,
    targetZ: z,
    radius,
    damage: Math.round(damage * dmgMult),
    elapsed: 0,
    telegraphDuration: opts.delay ?? 0.72,
    flightDuration: flight,
    fromBoss: true,
  });
}

export const ORB_FLIGHT = 0.48;

export function summon(ctx: BossContext, e: EnemyState, kinds: readonly EnemyKind[], distance: number): void {
  for (let i = 0; i < kinds.length && ctx.state.enemies.length < MAX_LIVE_ENEMIES; i++) {
    const kind = kinds[i]!;
    const angle = (i * Math.PI * 2) / kinds.length + ctx.state.elapsed;
    const { radius, ignoreLow } = ENEMY_ARCHETYPES[kind];
    const clear = resolveCircleWorld(e.x + Math.cos(angle) * distance, e.z + Math.sin(angle) * distance, radius, ctx.colliders, ignoreLow);
    ctx.spawnEnemy(kind, clear.x, clear.z);
  }
  ctx.events.push({ kind: "burst", x: e.x, z: e.z, color: BOSS_RED, count: 16, scale: 1.5 });
}

export function startCharge(e: EnemyState, dirX: number, dirZ: number, telegraph: number): void {
  e.bossChargeDirX = dirX;
  e.bossChargeDirZ = dirZ;
  e.bossChargeTelegraph = telegraph;
}

/** Runs a charge that was started; returns null when there is none. */
export function tickCharge(ctx: BossContext, e: EnemyState, speedMult: number, onEnd?: () => void): Velocity | null {
  if (e.bossChargeTelegraph > 0) {
    e.bossChargeTelegraph = Math.max(0, e.bossChargeTelegraph - ctx.dt);
    e.yaw = Math.atan2(e.bossChargeDirX, e.bossChargeDirZ);
    if (e.bossChargeTelegraph === 0) {
      e.bossChargeTimer = CHARGE_SEC;
      ctx.events.push({ kind: "sfx", sound: "charge", x: e.x, z: e.z });
    }
    return { x: 0, z: 0 };
  }
  if (e.bossChargeTimer > 0) {
    e.bossChargeTimer = Math.max(0, e.bossChargeTimer - ctx.dt);
    if (e.bossChargeTimer === 0) onEnd?.();
    return { x: e.bossChargeDirX * CHARGE_SPEED * speedMult, z: e.bossChargeDirZ * CHARGE_SPEED * speedMult };
  }
  return null;
}

/** Did somebody in the middle of a charge just run into something that does not move? Houses count, and so do pillars. */
export function crashed(ctx: BossContext, e: EnemyState): boolean {
  const ahead = e.radius + 0.55;
  const x = e.x + e.bossChargeDirX * ahead;
  const z = e.z + e.bossChargeDirZ * ahead;
  return resolveCircleWorld(x, z, 0.35, ctx.colliders, true).hit;
}
