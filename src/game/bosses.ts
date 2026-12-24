import { BOSS_RED, CHARGE_SEC, CHARGE_SPEED, ORB_FLIGHT, alivePlayers, crashed, mark, startCharge, summon, tickCharge, type BossAim, type BossContext, type Velocity } from "./bossMoves";
import { moveCircleSubstepped, resolveCircleWorld } from "./collision";
import { RAM_SPEED } from "./crowd";
import { tickCourt } from "./court";
import { ENEMY_ARCHETYPES, getStageMultipliers } from "./director";
import type { EnemyState, PlayerState } from "./types";
import { tickVan } from "./van";
import { spawnGroundZone } from "./zones";

/** Șmecherul: how much faster than a charge on foot, and how long he sits in the pillar he hit. */
const BMW_SPEED = 1.75;
const CRASH_SEC = 3.2;
/** Iliescu gets faster with each term. */
const TERM_SPEED = [1.12, 1.25, 1.35] as const;

/** Iliescu: seconds to smash the clocks. His clock hand makes one full turn in this time, so it is also the timer. */
export const REWIND_SEC = 11;
/** Each term is a third of his health, and all the clocks together can give one term back. */
export const TERMS = 3;
const CLOCK_RING = 9.5;
const CLOCK_HP_SHARE = 0.028;
const STUNNED_BY_CLOCKS_SEC = 3;
export const LEAP_SEC = 0.85;
/** How far back his "echo" repeats where you have been. */
const ECHO_STEPS = 7;
const ECHO_EVERY_SEC = 0.3;

/** Influencerul: how many fake accounts stand around with him, and how long until they all trade places. */
export const FAKE_ACCOUNTS = 3;
const SHUFFLE_SEC = 13;
const CIRCLE_RADIUS = 8.5;
const CLONE_HP_SHARE = 0.045;
/** With every fake account gone he freezes for a moment, then fights alone for a while before new ones show up. */
const EXPOSED_SEC = 2.5;
const ALONE_SEC = 3;
const SHOUT_SEC = 1.6;
/** They step in for a moment, then the flash goes off. */
const SELFIE_FLASH = 0.8;
const SELFIE_SEC = SELFIE_FLASH + 0.9;
const SELFIE_RING = 5.4;

/** How far a charge goes, so its path can be drawn before it starts. */
export function chargeReach(e: Pick<EnemyState, "kind" | "bossPhase" | "radius">): number {
  const pace = e.kind === "iliescu" ? TERM_SPEED[e.bossPhase - 1]! : e.kind === "smecher" ? BMW_SPEED : e.kind === "masked" ? RAM_SPEED : 1;
  return CHARGE_SPEED * CHARGE_SEC * pace + e.radius;
}

/** One step of a boss: attacks, and the velocity it wants. */
export function tickBoss(ctx: BossContext, e: EnemyState, aim: BossAim): Velocity {
  if (e.kind === "iliescu") return tickIliescu(ctx, e, aim);
  if (e.kind === "influencer") return tickInfluencer(ctx, e, aim);
  if (e.kind === "smecher") return tickSmecher(ctx, e, aim);
  return e.kind === "justiceBoss" ? tickCourt(ctx, e, aim) : tickVan(ctx, e, aim);
}

/**
 * Șmecherul din Berceni never leaves his BMW. He revs, you see where he will go, and he goes: twice as far as anyone else,
 * and into whatever stands there. Dodge at the last moment with a pillar behind you and he is stuck in it for a while.
 */
function tickSmecher(ctx: BossContext, e: EnemyState, { target, dirX, dirZ, goX, goZ }: BossAim): Velocity {
  const { events } = ctx;
  const angry = e.hp < e.maxHp * 0.5;
  if (e.bossChargeTimer > 0 && crashed(ctx, e)) {
    e.bossChargeTimer = 0;
    e.runs = 0;
    e.stunTimer = CRASH_SEC;
    e.bossPhaseTimer = 0.6;
    events.push({ kind: "sfx", sound: "crash", x: e.x, z: e.z });
    events.push({ kind: "shake", intensity: 0.9, x: e.x, z: e.z });
    events.push({ kind: "burst", x: e.x, z: e.z, color: "#ffd23f", count: 24, scale: 1.5 });
    events.push({ kind: "toast", message: "L-a băgat în stâlp! Acum lovește-l!", accent: "#ffd23f" });
    return { x: 0, z: 0 };
  }
  const running = tickCharge(ctx, e, BMW_SPEED, () => {
    // Smoke from the tyres, and firecrackers out of the window once he is losing
    mark(ctx, e, e.x, e.z, 4, 18, { kind: "news", delay: 0.6 });
    if (angry) for (let i = 0; i < 4; i++) mark(ctx, e, target.x + (ctx.rand() - 0.5) * 12, target.z + (ctx.rand() - 0.5) * 12, 2.1, 16, { kind: "news", flight: ORB_FLIGHT });
    if ((e.runs ?? 0) > 0) {
      e.runs! -= 1;
      const dx = target.x + target.vx * 0.35 - e.x;
      const dz = target.z + target.vz * 0.35 - e.z;
      const d = Math.hypot(dx, dz) || 1;
      startCharge(e, dx / d, dz / d, angry ? 0.6 : 0.75);
    }
  });
  if (running) return running;

  e.yaw = Math.atan2(dirX, dirZ);
  e.bossPhaseTimer -= ctx.dt;
  if (e.bossPhaseTimer <= 0) {
    const pattern = e.bossPatternIndex++ % 3;
    if (pattern < 2) {
      e.runs = angry ? 2 : pattern;
      startCharge(e, dirX, dirZ, 0.85);
      e.bossPhaseTimer = 1.5;
      events.push({ kind: "sfx", sound: "rev", x: e.x, z: e.z });
    } else {
      // Manele from the boot: rings of bass, then the boys
      for (const [radius, delay] of [[5, 0.7], [9, 1.1], [13, 1.5]] as const) mark(ctx, e, e.x, e.z, radius, 17, { kind: "news", delay });
      summon(ctx, e, angry ? ["cocalar", "cocalar", "cocalar", "cocalar", "cocalar"] : ["cocalar", "cocalar", "cocalar"], 5);
      e.bossPhaseTimer = 2.6;
    }
  }
  return { x: goX * e.speed, z: goZ * e.speed };
}

/**
 * Ion Iliescu holds three terms, like the real one: 1990, 1992 and, after losing in 1996, 2000.
 * Each term is a third of his health. Between them he turns back time (see endTerm and tickRewind).
 */
function tickIliescu(ctx: BossContext, e: EnemyState, aim: BossAim): Velocity {
  const { state, events } = ctx;
  const { target, dirX, dirZ } = aim;
  const term = e.bossPhase;
  const speedMult = TERM_SPEED[term - 1]!;
  const pause = term === 1 ? 0.9 : term === 2 ? 0.74 : 0.62;
  rememberSteps(ctx);

  if (e.leapTimer !== undefined && e.leapTimer > 0) return tickLeap(ctx, e);

  const charging = tickCharge(ctx, e, speedMult, () => {
    if (term === 1) {
      mark(ctx, e, e.x, e.z, 6.5, 31, { kind: "clock", delay: 0.65 });
    } else {
      mark(ctx, e, e.x, e.z, 6.5, 31, { kind: "clock", delay: 0.6 });
      mark(ctx, e, e.x, e.z, 10.5, 34, { kind: "clock", delay: 0.85 });
    }
  });
  if (charging) return charging;

  e.yaw = Math.atan2(dirX, dirZ);
  e.bossPhaseTimer -= ctx.dt;
  if (e.bossPhaseTimer <= 0) {
    const pattern = e.bossPatternIndex++;
    if (term === 1) {
      if (pattern % 3 === 0) clockBurst(ctx, e, dirX, dirZ, 8);
      else if (pattern % 3 === 1) startCharge(e, dirX, dirZ, 0.62);
      else summon(ctx, e, ["cameraman", "anchor", "cameraman", "anchor"], 4.5);
      e.bossPhaseTimer = 3.3 * pause;
    } else if (term === 2) {
      if (pattern % 4 === 0) {
        clockHands(ctx, e, Math.atan2(dirX, dirZ), 2, 1.15, 1.85);
        e.bossPhaseTimer = 3.1;
      } else if (pattern % 4 === 1) {
        echo(ctx, e);
        e.bossPhaseTimer = 3.4 * pause;
      } else if (pattern % 4 === 2) {
        frozenTime(ctx, target, dirX, dirZ);
        clockBurst(ctx, e, dirX, dirZ, 10);
        e.bossPhaseTimer = 3.4 * pause;
      } else {
        summon(ctx, e, ["handcuff", "handcuff", "handcuff", "cameraman", "cameraman"], 5);
        e.bossPhaseTimer = 3.4 * pause;
      }
    } else if (pattern % 4 === 0 || pattern % 4 === 2) {
      startLeap(ctx, e);
      e.bossPhaseTimer = 3.2 * pause;
    } else if (pattern % 4 === 1) {
      clockHands(ctx, e, Math.atan2(dirX, dirZ), 3, 0.95, 2.1);
      e.bossPhaseTimer = 3.2;
    } else {
      echo(ctx, e);
      startCharge(e, dirX, dirZ, 0.55);
      e.bossPhaseTimer = 3 * pause;
    }
    if (term > 1 && pattern % 4 === 0) events.push({ kind: "sfx", sound: "iliescu", x: e.x, z: e.z });
  }
  // The clock hands turn around him, so he slows down to let you run with them
  const turning = state.sweepBeams.some((b) => b.ownerEnemyId === e.id);
  const speed = e.speed * (turning ? 0.35 : speedMult);
  return { x: aim.goX * speed, z: aim.goZ * speed };
}

function clockBurst(ctx: BossContext, e: EnemyState, dirX: number, dirZ: number, orbs: number): void {
  for (let i = 0; i < orbs; i++) {
    const angle = Math.atan2(dirX, dirZ) + (i * Math.PI * 2) / orbs + (orbs > 8 ? 0.18 * (i % 2) : 0);
    const d = 7 + (i % (orbs / 2)) * 2.4;
    mark(ctx, e, e.x + Math.sin(angle) * d, e.z + Math.cos(angle) * d, 2.2, 26, { kind: "clock", flight: ORB_FLIGHT });
  }
  ctx.events.push({ kind: "sfx", sound: "volley", x: e.x, z: e.z });
}

function clockHands(ctx: BossContext, e: EnemyState, angle: number, arms: 1 | 2 | 3, speed: number, seconds: number, telegraph = 0.75): void {
  const { dmgMult } = getStageMultipliers(ctx.state.stage);
  ctx.state.sweepBeams.push({
    id: ctx.state.nextEntityId++,
    ownerEnemyId: e.id,
    x: e.x,
    z: e.z,
    angle,
    angularSpeed: speed,
    armCount: arms,
    length: 15.5,
    halfWidth: 0.85,
    damage: Math.round(24 * dmgMult),
    elapsed: 0,
    telegraphDuration: telegraph,
    activeDuration: seconds,
    playerHitCooldowns: {},
  });
}

/** Two patches of frozen time: one ahead of each of the first two players, or both around the only one. */
function frozenTime(ctx: BossContext, target: PlayerState, dirX: number, dirZ: number): void {
  const alive = alivePlayers(ctx.state);
  const spots =
    alive.length >= 2
      ? alive.slice(0, 2).map((p) => ({ x: p.x, z: p.z }))
      : [
          { x: target.x + dirX * 3.5, z: target.z + dirZ * 3.5 },
          { x: target.x - dirZ * 5, z: target.z + dirX * 5 },
        ];
  const { dmgMult } = getStageMultipliers(ctx.state.stage);
  for (const spot of spots) {
    spawnGroundZone(ctx.state, {
      ownerId: "enemy",
      kind: "temporal",
      ...spot,
      radius: 4.6,
      duration: 5.5,
      tickInterval: 0.65,
      damagePerTick: Math.round(8 * dmgMult),
      slowFactor: 0.4,
      healPerTick: 0,
    });
  }
}

/** Writes down where everyone walks, for the echo. */
function rememberSteps(ctx: BossContext): void {
  const { state } = ctx;
  if (Math.floor(state.elapsed / ECHO_EVERY_SEC) === Math.floor((state.elapsed - ctx.dt) / ECHO_EVERY_SEC)) return;
  for (const p of alivePlayers(state)) {
    const steps = (p.steps ??= []);
    steps.push({ x: p.x, z: p.z });
    if (steps.length > ECHO_STEPS) steps.shift();
  }
}

/** "Ecoul": time replays the path you just ran, from the oldest step to the newest. Keep going and it never reaches you. */
function echo(ctx: BossContext, e: EnemyState): void {
  for (const p of alivePlayers(ctx.state)) {
    (p.steps ?? []).forEach((step, i) => mark(ctx, e, step.x, step.z, 2.1, 26, { kind: "clock", delay: 0.75 + i * 0.13 }));
  }
  ctx.events.push({ kind: "sfx", sound: "iliescu", x: e.x, z: e.z });
}

/** "Aproape de oameni", his slogan from 2000: he lands right on top of one of you. */
function startLeap(ctx: BossContext, e: EnemyState): void {
  const alive = alivePlayers(ctx.state);
  const target = alive[Math.floor(ctx.rand() * alive.length)]!;
  const spot = resolveCircleWorld(target.x + target.vx * 0.3, target.z + target.vz * 0.3, e.radius, ctx.colliders, true);
  e.leapTimer = LEAP_SEC;
  e.leapX = spot.x;
  e.leapZ = spot.z;
  mark(ctx, e, spot.x, spot.z, 4.2, 36, { kind: "clock", delay: LEAP_SEC });
  ctx.events.push({ kind: "burst", x: e.x, z: e.z, color: BOSS_RED, count: 14, scale: 1.3 });
}

function tickLeap(ctx: BossContext, e: EnemyState): Velocity {
  const left = e.leapTimer!;
  e.leapTimer = Math.max(0, left - ctx.dt);
  const toX = e.leapX! - e.x;
  const toZ = e.leapZ! - e.z;
  if (Math.hypot(toX, toZ) > 0.2) e.yaw = Math.atan2(toX, toZ);
  if (e.leapTimer > 0) return { x: toX / left, z: toZ / left };
  mark(ctx, e, e.leapX!, e.leapZ!, 9, 29, { kind: "clock", delay: 0.9 });
  ctx.events.push({ kind: "shake", intensity: 0.5, x: e.x, z: e.z });
  return { x: 0, z: 0 };
}

/** Clocks to smash: three for one player, one more for each teammate. */
export function clocksFor(playerCount: number): number {
  return 2 + Math.max(1, Math.min(4, playerCount));
}

/** The health at which the current term ends; 0 in the last one. */
export function termEndsAt(e: EnemyState): number {
  return (e.maxHp * (TERMS - e.bossPhase)) / TERMS;
}

/**
 * Iliescu's term is over: clocks show up around the ballot box and he starts turning back time.
 * After the first one he stays, out of reach, and his clock hand sweeps the square. In 1996 he loses the elections and is
 * gone until 2000: the horde has the square to itself.
 */
export function endTerm(ctx: BossContext, e: EnemyState): void {
  const { state, events } = ctx;
  const tp = state.teleporter;
  const lost1996 = e.bossPhase === 2;
  e.hp = Math.max(1, Math.round(termEndsAt(e)));
  e.bossPhase = lost1996 ? 3 : 2;
  e.damage = Math.round(e.damage * 1.12);
  e.bossPatternIndex = 0;
  e.bossPhaseTimer = 0.8;
  e.bossChargeTelegraph = 0;
  e.bossChargeTimer = 0;
  e.leapTimer = 0;
  e.stunTimer = 0;
  e.x = tp.x;
  e.z = tp.z;
  e.knockVx = 0;
  e.knockVz = 0;
  state.sweepBeams = state.sweepBeams.filter((b) => b.ownerEnemyId !== e.id);

  const players = state.playerOrder.length;
  const count = clocksFor(players);
  const turn = ctx.rand() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const angle = turn + (i * Math.PI * 2) / count;
    const { radius } = ENEMY_ARCHETYPES.clock;
    const spot = resolveCircleWorld(tp.x + Math.cos(angle) * CLOCK_RING, tp.z + Math.sin(angle) * CLOCK_RING, radius, ctx.colliders, false);
    const clock = ctx.spawnEnemy("clock", spot.x, spot.z);
    clock.maxHp = Math.max(1, Math.round((e.maxHp * CLOCK_HP_SHARE * clocksFor(1)) / count));
    clock.hp = clock.maxHp;
    clock.yaw = Math.atan2(Math.cos(angle), Math.sin(angle)) + Math.PI;
  }
  tp.clocks = count;
  tp.clockTimer = REWIND_SEC;

  if (lost1996) {
    state.awayBoss = e;
    state.enemies = state.enemies.filter((other) => other !== e);
  } else {
    e.phaseTransitionTimer = REWIND_SEC;
    // From between two clocks, one full turn
    clockHands(ctx, e, Math.PI / 2 - turn - Math.PI / count, 1, (Math.PI * 2) / (REWIND_SEC - 1), REWIND_SEC - 1, 1);
  }

  for (const p of alivePlayers(state)) {
    const dx = p.x - tp.x;
    const dz = p.z - tp.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d > 5) continue;
    const pushed = moveCircleSubstepped(p.x, p.z, (dx / d) * 3, (dz / d) * 3, 0.72, ctx.colliders, false);
    p.x = pushed.x;
    p.z = pushed.z;
  }
  events.push({ kind: "sfx", sound: "iliescu", x: tp.x, z: tp.z });
  events.push({ kind: "sfx", sound: "blast", x: tp.x, z: tp.z });
  events.push({ kind: "shockwave", x: tp.x, z: tp.z, radius: 12, color: BOSS_RED });
  events.push({ kind: "burst", x: tp.x, z: tp.z, color: "#ffd23f", count: 22, scale: 1.5 });
  events.push({ kind: "shake", intensity: 1, x: tp.x, z: tp.z });
}

/** Counts down the rewind. Every clock still ticking at the end gives Iliescu its share of a term back. */
export function tickRewind(ctx: BossContext): void {
  const { state, events } = ctx;
  const tp = state.teleporter;
  if (tp.clockTimer <= 0) return;
  const ticking = state.enemies.filter((c) => c.kind === "clock" && c.hp > 0);
  const before = tp.clockTimer;
  tp.clockTimer = ticking.length > 0 ? Math.max(0, before - ctx.dt) : 0;
  if (tp.clockTimer > 0) {
    // Ticks once a second, twice as fast at the end
    const beat = before <= 3 ? 0.5 : 1;
    if (Math.floor(before / beat) !== Math.floor(tp.clockTimer / beat)) events.push({ kind: "sfx", sound: "tick" });
    return;
  }

  let boss = state.enemies.find((e) => e.id === tp.bossId);
  if (state.awayBoss) {
    boss = state.awayBoss;
    state.awayBoss = null;
    state.enemies.push(boss);
    events.push({ kind: "bossSpawned", x: boss.x, z: boss.z });
  }
  for (const c of ticking) {
    c.hp = 0;
    events.push({ kind: "beam", x: c.x, z: c.z, color: BOSS_RED });
  }
  if (!boss) return;
  state.sweepBeams = state.sweepBeams.filter((b) => b.ownerEnemyId !== boss.id);
  boss.phaseTransitionTimer = 0;
  const back = Math.round((boss.maxHp / TERMS) * (ticking.length / Math.max(1, tp.clocks)));
  if (back > 0) {
    boss.hp = Math.min(boss.maxHp, boss.hp + back);
    events.push({ kind: "damageNumber", x: boss.x, z: boss.z, amount: back, heal: true });
    events.push({ kind: "toast", message: `Timpul s-a întors: Iliescu primește ${Math.round((back / boss.maxHp) * 100)}% din viață înapoi!`, accent: BOSS_RED });
  } else {
    boss.stunTimer = STUNNED_BY_CLOCKS_SEC;
    events.push({ kind: "toast", message: "Ai spart toate ceasurile! Iliescu rămâne o clipă fără timp.", accent: "#ffd23f" });
  }
  events.push({ kind: "sfx", sound: "iliescu", x: boss.x, z: boss.z });
  events.push({ kind: "shake", intensity: 0.8, x: boss.x, z: boss.z });
}

/**
 * Influencerul: four identical figures circle you and do everything together, but only the real one casts a shadow.
 * Fake accounts have little health; when one goes down it blinds whoever stands close. With all of them gone he freezes.
 */
function tickInfluencer(ctx: BossContext, e: EnemyState, aim: BossAim): Velocity {
  const { state, events, dt } = ctx;
  let clones = state.enemies.filter((c) => c.kind === "clone" && c.hp > 0);
  e.shuffleTimer = (e.shuffleTimer ?? 0) - dt;
  if (e.shuffleTimer <= 0) {
    shuffle(ctx, e, clones, aim.target);
    clones = state.enemies.filter((c) => c.kind === "clone" && c.hp > 0);
  } else if (clones.length === 0 && !e.exposed) {
    e.exposed = true;
    e.stunTimer = EXPOSED_SEC;
    e.shuffleTimer = Math.min(e.shuffleTimer, ALONE_SEC);
    e.bossChargeTelegraph = 0;
    e.bossChargeTimer = 0;
    events.push({ kind: "toast", message: "Fără conturi false! Influencerul rămâne singur.", accent: "#ffd23f" });
    return { x: 0, z: 0 };
  }

  const group = [e, ...clones];
  e.bossPhaseTimer -= dt;
  if (e.bossPhaseTimer <= 0) {
    const pattern = e.bossPatternIndex++ % 3;
    if (pattern === 0) {
      // "Live": everyone throws at where you are going, and one step to the side
      const { target } = aim;
      const x = target.x + target.vx * 0.9;
      const z = target.z + target.vz * 0.9;
      const extra = Math.floor(ctx.rand() * group.length);
      group.forEach((m, i) => {
        const angle = (i * Math.PI) / 2 + state.elapsed;
        if (i === extra) mark(ctx, m, x, z, 2.1, 17, { kind: "news", flight: ORB_FLIGHT });
        mark(ctx, m, x + Math.cos(angle) * 4.4, z + Math.sin(angle) * 4.4, 2, 17, { kind: "news", flight: ORB_FLIGHT });
      });
      events.push({ kind: "sfx", sound: "volley", x: e.x, z: e.z });
      e.bossPhaseTimer = 3.1;
    } else if (pattern === 1) {
      // "Selfie": they step in and flash; the middle of the group stays safe
      e.selfieTimer = SELFIE_SEC;
      e.bossPhaseTimer = 3.4;
    } else {
      // "Duet": each one runs through the middle to the opposite side
      for (const m of group) {
        const dx = (e.circleX ?? e.x) - m.x;
        const dz = (e.circleZ ?? e.z) - m.z;
        const d = Math.hypot(dx, dz) || 1;
        startCharge(m, dx / d, dz / d, 0.75);
        m.slot = ((m.slot ?? 0) + 2) % 4;
      }
      e.bossPhaseTimer = 3.5;
    }
  }

  e.slotTurn = (e.slotTurn ?? 0) + dt * 0.35;
  const selfie = e.selfieTimer ?? 0;
  if (selfie > 0) {
    e.selfieTimer = Math.max(0, selfie - dt);
    if (selfie > SELFIE_FLASH && e.selfieTimer <= SELFIE_FLASH) {
      for (const m of group) mark(ctx, m, m.x, m.z, 3.6, 18, { kind: "flash", delay: SELFIE_FLASH, slow: { factor: 0.3, duration: 1 } });
    }
  }
  const ring = selfie > 0 ? SELFIE_RING : CIRCLE_RADIUS;
  for (const m of clones) {
    const run = tickCharge(ctx, m, 1) ?? toSlot(e, m, ring, selfie > 0 && selfie <= SELFIE_FLASH);
    m.steerX = run.x;
    m.steerZ = run.z;
  }
  return tickCharge(ctx, e, 1) ?? toSlot(e, e, ring, selfie > 0 && selfie <= SELFIE_FLASH);
}

function toSlot(leader: EnemyState, m: EnemyState, ring: number, still: boolean): Velocity {
  const cx = leader.circleX ?? leader.x;
  const cz = leader.circleZ ?? leader.z;
  m.yaw = Math.atan2(cx - m.x, cz - m.z);
  if (still) return { x: 0, z: 0 };
  const angle = (leader.slotTurn ?? 0) + ((m.slot ?? 0) * Math.PI) / 2;
  const dx = cx + Math.cos(angle) * ring - m.x;
  const dz = cz + Math.sin(angle) * ring - m.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return { x: 0, z: 0 };
  const speed = Math.min(leader.speed, d * 3);
  return { x: (dx / d) * speed, z: (dz / d) * speed };
}

/** Everyone vanishes and four new figures appear around the target, in a new order. */
function shuffle(ctx: BossContext, e: EnemyState, clones: EnemyState[], target: PlayerState): void {
  const { state, events, rand } = ctx;
  for (const c of clones) {
    c.hp = 0;
    events.push({ kind: "burst", x: c.x, z: c.z, color: "#ffffff", count: 8, scale: 1 });
  }
  const tp = state.teleporter;
  const dx = target.x - tp.x;
  const dz = target.z - tp.z;
  const away = Math.hypot(dx, dz) || 1;
  const keep = Math.min(away, tp.chargeRadius * 0.6) / away;
  e.circleX = tp.x + dx * keep;
  e.circleZ = tp.z + dz * keep;
  e.slotTurn = rand() * Math.PI * 2;
  e.slot = Math.floor(rand() * 4);
  e.shuffleTimer = SHUFFLE_SEC;
  e.exposed = false;
  e.selfieTimer = 0;
  e.bossChargeTelegraph = 0;
  e.bossChargeTimer = 0;
  e.bossPhaseTimer = Math.max(e.bossPhaseTimer, 1.6);
  const seat = (slot: number): { x: number; z: number } => {
    const angle = e.slotTurn! + (slot * Math.PI) / 2;
    return resolveCircleWorld(e.circleX! + Math.cos(angle) * CIRCLE_RADIUS, e.circleZ! + Math.sin(angle) * CIRCLE_RADIUS, e.radius, ctx.colliders, true);
  };
  events.push({ kind: "burst", x: e.x, z: e.z, color: "#ffffff", count: 8, scale: 1 });
  Object.assign(e, seat(e.slot));
  // A new id, like the others get: with the old one, clients would show him sliding to his new place
  e.id = state.nextEntityId++;
  tp.bossId = e.id;
  e.calloutTimer = SHOUT_SEC;
  e.hitFlashTimer = 0;
  for (let i = 1; i <= FAKE_ACCOUNTS; i++) {
    const slot = (e.slot + i) % 4;
    const at = seat(slot);
    const c = ctx.spawnEnemy("clone", at.x, at.z);
    c.slot = slot;
    c.maxHp = Math.max(1, Math.round(e.maxHp * CLONE_HP_SHARE));
    c.hp = c.maxHp;
    // The same size as the real one, or the count of pixels would give him away
    c.scale = e.scale;
    c.radius = e.radius;
    c.calloutTimer = SHOUT_SEC;
  }
  events.push({ kind: "sfx", sound: "flash", x: e.x, z: e.z });
}

/** A fake account goes down with a flash: a marked circle that blinds everyone still inside. */
export function popClone(ctx: BossContext, clone: EnemyState): void {
  mark(ctx, clone, clone.x, clone.z, 4.2, 13, { kind: "flash", delay: 0.85, slow: { factor: 0.35, duration: 1.2 } });
}
