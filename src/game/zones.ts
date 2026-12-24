import type { EnemyState, GroundZoneKind, GroundZoneState, PlayerState, RunState } from "./types";

export const MAX_GROUND_ZONES = 40;
const MAX_SLOW_FACTOR = 0.7;
const ZONE_SLOW_DURATION = 0.8;

export interface ZoneInit {
  ownerId: string;
  kind: GroundZoneKind;
  x: number;
  z: number;
  radius: number;
  duration: number;
  tickInterval: number;
  damagePerTick: number;
  slowFactor: number;
  healPerTick: number;
}

export interface ZoneHooks {
  damageEnemy(e: EnemyState, amount: number, ownerId: string, kind: GroundZoneKind): void;
  healPlayer(p: PlayerState, amount: number): void;
  damagePlayerTemporal?(p: PlayerState, amount: number): void;
  slowPlayer?(p: PlayerState, factor: number, duration: number): void;
}

/** Spawns a persistent ground zone, evicting the oldest if MAX_GROUND_ZONES is exceeded. */
export function spawnGroundZone(state: RunState, init: ZoneInit): GroundZoneState {
  while (state.groundZones.length >= MAX_GROUND_ZONES) {
    state.groundZones.shift();
  }
  const zone: GroundZoneState = {
    id: state.nextEntityId++,
    ownerId: init.ownerId,
    kind: init.kind,
    x: init.x,
    z: init.z,
    radius: init.radius,
    remaining: init.duration,
    duration: init.duration,
    tickTimer: init.kind === "temporal" ? init.tickInterval : 0,
    tickInterval: init.tickInterval,
    damagePerTick: init.damagePerTick,
    slowFactor: Math.max(0, Math.min(MAX_SLOW_FACTOR, init.slowFactor)),
    healPerTick: init.healPerTick,
  };
  state.groundZones.push(zone);
  return zone;
}

/** Ticks active ground zones (DoT, max-clamped enemy slow, ally healing) and removes expired ones. */
export function tickGroundZones(state: RunState, dt: number, hooks: ZoneHooks): void {
  for (let i = state.groundZones.length - 1; i >= 0; i--) {
    const z = state.groundZones[i]!;
    z.remaining -= dt;
    if (z.remaining <= 0) {
      state.groundZones.splice(i, 1);
      continue;
    }

    z.tickTimer -= dt;
    if (z.tickTimer > 0) continue;
    z.tickTimer = z.tickInterval;

    if (z.kind === "temporal") {
      for (let j = 0; j < state.playerOrder.length; j++) {
        const p = state.players[state.playerOrder[j]!];
        if (!p || p.status !== "alive") continue;
        if (Math.hypot(p.x - z.x, p.z - z.z) <= z.radius) {
          if (z.slowFactor > 0) hooks.slowPlayer?.(p, z.slowFactor, 0.75);
          if (z.damagePerTick > 0) hooks.damagePlayerTemporal?.(p, z.damagePerTick);
        }
      }
      continue;
    }

    if (z.damagePerTick > 0 || z.slowFactor > 0) {
      for (let j = 0; j < state.enemies.length; j++) {
        const e = state.enemies[j]!;
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - z.x, e.z - z.z) <= z.radius + e.radius) {
          if (z.damagePerTick > 0) {
            hooks.damageEnemy(e, z.damagePerTick, z.ownerId, z.kind);
          }
          if (z.slowFactor > 0 && e.hp > 0) {
            e.slowFactor = Math.min(MAX_SLOW_FACTOR, Math.max(e.slowFactor, z.slowFactor));
            e.slowTimer = Math.max(e.slowTimer, ZONE_SLOW_DURATION);
          }
        }
      }
    }

    if (z.healPerTick > 0) {
      for (let j = 0; j < state.playerOrder.length; j++) {
        const p = state.players[state.playerOrder[j]!];
        if (!p || p.status !== "alive") continue;
        if (Math.hypot(p.x - z.x, p.z - z.z) <= z.radius) {
          hooks.healPlayer(p, z.healPerTick);
        }
      }
    }
  }
}
