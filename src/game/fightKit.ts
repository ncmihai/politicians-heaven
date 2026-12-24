import { makeStation } from "./campaign";
import { STATIONS } from "./city";
import { createRunState, stepSimulation } from "./simulation";
import type { BossKind, EnemyState, PlayerInput, PlayerState, RunState, SimEvent } from "./types";

/** A boss fight for tests. */

export function idle(seq: number, overrides: Partial<PlayerInput> = {}): PlayerInput {
  return { seq, moveX: 0, moveZ: 0, aimX: 10, aimZ: 0, fire: false, megaphone: false, dash: false, interact: false, ...overrides };
}

/** A fight with only the boss: no horde, nobody can be hurt unless a test wants it. */
export function fight(kind: BossKind, players = 1): { state: RunState; p1: PlayerState; boss: EnemyState; run: (seconds: number, each?: () => void, input?: Partial<PlayerInput>) => SimEvent[] } {
  const ids = Array.from({ length: players }, (_, i) => `p${i + 1}`);
  const state = createRunState(`boss-${kind}`, ids.map((id) => ({ id, name: id })));
  state.stage = kind === "iliescu" ? 3 : 1;
  const station = Object.values(STATIONS).find((s) => s.boss === kind)!;
  state.open = [station.id];
  const tp = (state.teleporter = makeStation(state.seed, state.stage, players, station.id, true));
  tp.progress = tp.needed;
  state.nextEliteAtSec = state.nextNewsAtSec = state.places.nextTrainAt = Infinity;
  const inputs = (overrides: Partial<PlayerInput> = {}) => Object.fromEntries(ids.map((id) => [id, idle(state.tick + 1, overrides)]));
  for (const id of ids) Object.assign(state.players[id]!, { x: tp.x + 3, z: tp.z, invulnTimer: 1e6 });
  state.spawnAccumulator = -1e9;
  stepSimulation(state, inputs({ interact: true }), 1 / 60);
  state.enemies = state.enemies.filter((e) => e.id === tp.bossId || e.kind === "clone");
  const run = (seconds: number, each?: () => void, input: Partial<PlayerInput> = {}): SimEvent[] => {
    const events: SimEvent[] = [];
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
      each?.();
      state.spawnAccumulator = -1e9;
      events.push(...stepSimulation(state, inputs(input), 1 / 60));
    }
    return events;
  };
  return { state, p1: state.players.p1!, boss: state.enemies.find((e) => e.id === tp.bossId)!, run };
}

export const kinds = (state: RunState, kind: string): EnemyState[] => state.enemies.filter((e) => e.kind === kind && e.hp > 0);

/** Hits an enemy hard, through a real weapon: the aura around the player. */
export function hit(state: RunState, p: PlayerState, e: EnemyState): SimEvent[] {
  p.items.coruptia = 1;
  p.coruptiaCooldown = 0;
  Object.assign(p, { x: e.x + 1.5, z: e.z });
  const events = stepSimulation(state, { p1: idle(state.tick + 1) }, 1 / 60);
  p.items.coruptia = 0;
  return events;
}
