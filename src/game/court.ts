import { BOSS_RED, ORB_FLIGHT, alivePlayers, mark, type BossAim, type BossContext, type Velocity } from "./bossMoves";
import { resolveCircleWorld, segmentHitsCollider } from "./collision";
import { standsFirm } from "./director";
import type { EnemyState, PlayerState } from "./types";

/**
 * Instanța Supremă shouts an order, then the gavel falls on everyone who did not follow it. After three orders in a row that
 * everybody kept, the case expires, as thousands did after 2022: "fapta s-a prescris". One order broken by anyone interrupts
 * the prescription, and the terms start over.
 */
export type RuleKind = "freeze" | "out" | "bar" | "pairs";

export interface Rule {
  kind: RuleKind;
  /** Seconds until the verdict, and how many there were at the start. */
  left: number;
  total: number;
  /** The circle to leave ("out") or to enter ("bar"). */
  x: number;
  z: number;
}

export interface CourtState {
  rule: Rule | null;
  /** Orders in a row that everybody kept. */
  terms: number;
  /** Seconds until the next order, and until the next gavel is thrown. */
  nextIn: number;
  throwIn: number;
  /** Orders still to come before any of them is repeated. */
  bag: RuleKind[];
  /** Players the gavel already fell on for this order. */
  broken: string[];
}

export const TERMS_TO_EXPIRE = 3;
/** "Nimeni nu mișcă!": the last part of it, when moving counts; the horde does not dare to move either. */
export const FREEZE_SEC = 1.5;
const WARN_SEC: Record<RuleKind, number> = { freeze: 1.3 + FREEZE_SEC, out: 1.9, bar: 2.6, pairs: 2.6 };
/** A moment to let go of the keys. */
const FREEZE_GRACE = 0.2;
export const OUT_RADIUS = 10.5;
export const BAR_RADIUS = 3.6;
export const PAIR_DISTANCE = 4.6;
const VERDICT_DAMAGE = 23;
const GAVEL_DAMAGE = 16;
const EXPIRED_SEC = 4.5;
const EXPIRED_HP_SHARE = 0.12;
const SLOWED = { factor: 0.35, duration: 1.8 };
/** He comes this close, and backs away from whoever comes closer. */
const FARTHEST = 7.5;
const CLOSEST = 5;

export function tickCourt(ctx: BossContext, e: EnemyState, aim: BossAim): Velocity {
  const { dt, events } = ctx;
  const court = (e.court ??= { rule: null, terms: 0, nextIn: 3, throwIn: 1.4, bag: [], broken: [] });
  e.yaw = Math.atan2(aim.dirX, aim.dirZ);
  if (court.rule) {
    tickRule(ctx, e, court);
    return { x: 0, z: 0 };
  }
  court.nextIn -= dt;
  if (court.nextIn <= 0) {
    shout(ctx, e, court, aim.target);
    return { x: 0, z: 0 };
  }
  // Nothing is thrown that would still be falling when the next order comes
  court.throwIn -= dt;
  if (court.throwIn <= 0 && court.nextIn > 1.2) {
    court.throwIn = 2.3;
    const { target } = aim;
    mark(ctx, e, target.x, target.z, 2.2, GAVEL_DAMAGE, { kind: "gavel", flight: ORB_FLIGHT, slow: SLOWED });
    mark(ctx, e, target.x + target.vx * 0.9, target.z + target.vz * 0.9, 2.2, GAVEL_DAMAGE, { kind: "gavel", flight: ORB_FLIGHT, slow: SLOWED });
    events.push({ kind: "sfx", sound: "volley", x: e.x, z: e.z });
  }
  // A judge keeps his distance: standing on somebody who may not move would be no trial at all
  if (aim.distance > FARTHEST) return { x: aim.goX * e.speed, z: aim.goZ * e.speed };
  return aim.distance < CLOSEST ? { x: -aim.dirX * e.speed, z: -aim.dirZ * e.speed } : { x: 0, z: 0 };
}

function shout(ctx: BossContext, e: EnemyState, court: CourtState, target: PlayerState): void {
  const together = alivePlayers(ctx.state).length > 1;
  court.bag = court.bag.filter((kind) => kind !== "pairs" || together);
  if (court.bag.length === 0) {
    const kinds: RuleKind[] = together ? ["freeze", "out", "bar", "pairs"] : ["freeze", "out", "bar"];
    while (kinds.length > 0) court.bag.push(kinds.splice(Math.floor(ctx.rand() * kinds.length), 1)[0]!);
  }
  const kind = court.bag.shift()!;
  const total = WARN_SEC[kind] * (e.hp < e.maxHp * 0.5 && kind !== "freeze" ? 0.85 : 1);
  const at = kind === "bar" ? barSpot(ctx, e, target) : { x: e.x, z: e.z };
  court.rule = { kind, left: total, total, ...at };
  court.broken = [];
  if (kind === "out") mark(ctx, e, e.x, e.z, OUT_RADIUS, VERDICT_DAMAGE, { kind: "gavel", delay: total, slow: SLOWED });
  ctx.events.push({ kind: "sfx", sound: "gavel", x: e.x, z: e.z });
}

/** The witness stand: a few steps away, with nothing in between, room for everyone, and not at the feet of the judge. */
function barSpot(ctx: BossContext, e: EnemyState, target: PlayerState): { x: number; z: number } {
  const tp = ctx.state.teleporter;
  let best = { x: target.x, z: target.z };
  let score = -Infinity;
  for (let i = 0; i < 24; i++) {
    const angle = ctx.rand() * Math.PI * 2;
    const away = 7 + ctx.rand() * 4;
    const x = target.x + Math.cos(angle) * away;
    const z = target.z + Math.sin(angle) * away;
    if (Math.hypot(x - e.x, z - e.z) < BAR_RADIUS + e.radius + 1.2) continue;
    if (resolveCircleWorld(x, z, BAR_RADIUS * 0.7, ctx.colliders, false).hit || segmentHitsCollider(target.x, target.z, x, z, 0.8, ctx.colliders)) continue;
    // Rather one that does not take anybody away from the ballot box, and that they are already looking towards
    const outside = Math.max(0, Math.hypot(x - tp.x, z - tp.z) - tp.chargeRadius + BAR_RADIUS);
    const fits = Math.cos(Math.atan2(x - target.x, z - target.z) - target.yaw) * 4 - outside;
    if (fits > score) [score, best] = [fits, { x, z }];
  }
  return best;
}

function tickRule(ctx: BossContext, e: EnemyState, court: CourtState): void {
  const rule = court.rule!;
  const before = rule.left;
  rule.left = Math.max(0, before - ctx.dt);
  const present = alivePlayers(ctx.state);
  // Nobody can judge a suspended president
  const bound = present.filter((p) => p.suspendedTimer <= 0);
  if (rule.kind === "freeze") {
    if (before > FREEZE_SEC && rule.left <= FREEZE_SEC) freezeHorde(ctx);
    if (rule.left <= FREEZE_SEC - FREEZE_GRACE) for (const p of bound) if (Math.hypot(p.vx, p.vz) > 0.8 || p.dashTimer > 0) strike(ctx, e, court, p);
  }
  if (rule.left > 0) return;

  for (const p of bound) {
    const d = Math.hypot(p.x - rule.x, p.z - rule.z);
    // Whoever is still inside "out" is already under a gavel of that size
    if (rule.kind === "out" && d < OUT_RADIUS) court.broken.push(p.id);
    if (rule.kind === "bar" && d > BAR_RADIUS) strike(ctx, e, court, p);
    // The last one standing has nobody to stand next to
    if (rule.kind === "pairs" && present.length > 1 && !present.some((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) <= PAIR_DISTANCE)) strike(ctx, e, court, p);
  }
  court.rule = null;
  court.nextIn = e.hp < e.maxHp * 0.5 ? 3.1 : 4.2;
  court.throwIn = 0.9;
  ctx.events.push({ kind: "sfx", sound: "gavel", x: e.x, z: e.z });
  if (court.broken.length > 0) {
    if (court.terms > 0) ctx.events.push({ kind: "toast", message: "Prescripția s-a întrerupt: termenele curg de la capăt.", accent: BOSS_RED });
    court.terms = 0;
    return;
  }
  court.terms += 1;
  if (court.terms >= TERMS_TO_EXPIRE) expire(ctx, e, court);
}

/** The gavel falls on one player, wherever they are, once for every order. */
function strike(ctx: BossContext, e: EnemyState, court: CourtState, p: PlayerState): void {
  if (court.broken.includes(p.id)) return;
  court.broken.push(p.id);
  mark(ctx, e, p.x, p.z, 2.2, VERDICT_DAMAGE, { kind: "gavel", delay: 0.12, slow: SLOWED });
  ctx.events.push({ kind: "beam", x: p.x, z: p.z, color: BOSS_RED });
}

/** Nobody moves means nobody: the horde stops, steps back from the players, and what it has thrown disappears. */
function freezeHorde(ctx: BossContext): void {
  const { state } = ctx;
  const players = alivePlayers(state);
  for (const o of state.enemies) {
    if (o.hp <= 0 || standsFirm(o.kind) || o.convincedTimer) continue;
    o.stunTimer = Math.max(o.stunTimer, FREEZE_SEC);
    o.fuseTimer = 0;
    for (const p of players) {
      const dx = o.x - p.x;
      const dz = o.z - p.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > 3) continue;
      o.knockVx += (dx / d) * 14;
      o.knockVz += (dz / d) * 14;
    }
  }
  state.fireballs = state.fireballs.filter((f) => f.fromBoss);
}

function expire(ctx: BossContext, e: EnemyState, court: CourtState): void {
  const { events } = ctx;
  court.terms = 0;
  e.stunTimer = EXPIRED_SEC;
  const lost = Math.round(e.maxHp * EXPIRED_HP_SHARE);
  e.hp = Math.max(1, e.hp - lost);
  events.push({ kind: "damageNumber", x: e.x, z: e.z, amount: lost, crit: true });
  events.push({ kind: "burst", x: e.x, z: e.z, color: "#ffd23f", count: 26, scale: 1.6 });
  events.push({ kind: "sfx", sound: "expired", x: e.x, z: e.z });
  events.push({ kind: "toast", message: "Trei termene respectate: fapta s-a prescris! Instanța nu mai are ce judeca.", accent: "#ffd23f" });
}
