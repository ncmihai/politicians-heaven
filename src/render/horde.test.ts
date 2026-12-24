import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createRunState } from "../game/simulation";
import type { EnemyKind, EnemyState, RunState } from "../game/types";
import { FALL_SEC, Horde, MAX_FALLEN } from "./horde";
import { PRESS_KINDS, type PressFigure } from "./journalistModels";

const DT = 1 / 60;
const KINDS: EnemyKind[] = [...PRESS_KINDS, "handcuff"];

let nextId = 100;
function enemy(kind: EnemyKind, x: number, z: number, more: Partial<EnemyState> = {}): EnemyState {
  return {
    id: nextId++, kind, x, z, vx: 0, vz: 0, knockVx: 0, knockVz: 0, yaw: 0, hp: 50, maxHp: 50, radius: 0.7, speed: 5, damage: 5, scale: 1, xpValue: 1, goldValue: 1,
    knockbackResist: 0, ignoreLow: false, stunTimer: 0, primaryStunCooldown: 0, slowTimer: 0, slowFactor: 0, corruptedTimer: 0, hitFlashTimer: 0, attackCooldown: 0,
    fuseTimer: 0, fuseDuration: 0.52, bossPhase: 1, phaseTransitionTimer: 0, calloutTimer: 0, bossPhaseTimer: 0, bossChargeTimer: 0, bossChargeDirX: 0, bossChargeDirZ: 0,
    bossChargeTelegraph: 0, bossPatternIndex: 0, ...more,
  };
}

function setup(roomTo?: () => number): { state: RunState; horde: Horde; scene: THREE.Scene; gone: [number, number][] } {
  const scene = new THREE.Scene();
  const gone: [number, number][] = [];
  const state = createRunState("horde", [{ id: "p1", name: "A" }]);
  // Far from the crowd, so that nobody reaches for anybody
  Object.assign(state.players.p1!, { x: 60, z: 60 });
  return { state, scene, gone, horde: new Horde(scene, (x, z) => gone.push([x, z]), roomTo) };
}

const drawn = (scene: THREE.Scene): THREE.InstancedMesh[] => scene.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.visible);
/** Every place written this frame, to compare two frames. */
const prints = (scene: THREE.Scene): string => drawn(scene).map((m) => Array.from(m.instanceMatrix.array.slice(0, m.count * 16), (v) => v.toFixed(4)).join()).join("|");

describe("render/horde", () => {
  it("draws a crowd of 120 with about as many calls as one of each kind", () => {
    const { state, horde, scene } = setup();
    state.enemies = KINDS.map((k, i) => enemy(k, i * 2, 0));
    horde.sync(state, DT);
    const few = drawn(scene).length;
    state.enemies = Array.from({ length: 120 }, (_, i) => enemy(KINDS[i % KINDS.length]!, (i % 12) * 2, Math.floor(i / 12) * 2));
    horde.sync(state, DT);
    expect(drawn(scene).length).toBe(few);
    // Twelve kinds never meet in one street: each part of the city has its own
    expect(few).toBeLessThan(115);
    expect(Math.max(...drawn(scene).map((m) => m.count))).toBeGreaterThanOrEqual(120);
  });

  it("moves the legs only of those who walk, and holds everybody still while the game waits", () => {
    const { state, horde, scene } = setup();
    const e = enemy("reporter", 0, 0);
    state.enemies = [e];
    const legs = (horde.figureOf("reporter") as PressFigure).legs;
    for (let i = 0; i < 60; i++) horde.sync(state, DT);
    expect(Math.abs(legs[0].rotation.x)).toBeLessThan(0.01);
    // Dizzy on the spot: still no steps
    e.stunTimer = 1;
    for (let i = 0; i < 20; i++) horde.sync(state, DT);
    expect(Math.abs(legs[0].rotation.x)).toBeLessThan(0.01);
    e.stunTimer = 0;
    let most = 0;
    for (let i = 0; i < 40; i++) {
      e.z += 5 * DT;
      horde.sync(state, DT);
      most = Math.max(most, Math.abs(legs[0].rotation.x));
    }
    expect(most).toBeGreaterThan(0.5);
    const before = prints(scene);
    horde.sync(state, 0);
    expect(prints(scene)).toBe(before);
  });

  it("throws whoever goes down away from the blow, and clears the ground quickly", () => {
    const { state, horde, gone } = setup();
    const e = enemy("anchor", 10, 10);
    state.enemies = [e];
    horde.sync(state, DT);
    // By the time the screen hears of it, the simulation has forgotten them
    state.enemies = [];
    expect(horde.who(e.id)).toMatchObject({ kind: "anchor", x: 10, z: 10 });
    expect(horde.fell(e.id, 1, 0, 0.5)).toBe(true);
    expect(horde.who(e.id)).toBeUndefined();
    for (let t = 0; t < FALL_SEC - 0.05; t += DT) horde.sync(state, DT);
    expect(horde.fallen).toBe(1);
    expect(gone).toEqual([]);
    for (let i = 0; i < 8; i++) horde.sync(state, DT);
    expect(horde.fallen).toBe(0);
    expect(gone).toHaveLength(1);
    expect(gone[0]![0]).toBeGreaterThan(10.5);
    expect(gone[0]![1]).toBeCloseTo(10, 5);
    // Strangers, and those already down, do not fall
    expect(horde.fell(e.id, 1, 0, 0)).toBe(false);
  });

  it("does not throw anybody through a wall, and never leaves more than a few dozen on the ground", () => {
    const { state, horde, gone } = setup(() => 1.8);
    state.enemies = Array.from({ length: 90 }, (_, i) => enemy("reporter", i * 3, 0));
    horde.sync(state, DT);
    for (const e of state.enemies) horde.fell(e.id, 0, 1, 1);
    state.enemies = [];
    expect(horde.fallen).toBe(MAX_FALLEN);
    for (let t = 0; t < 1; t += DT) horde.sync(state, DT);
    expect(gone).toHaveLength(MAX_FALLEN);
    expect(Math.max(...gone.map(([, z]) => z))).toBeLessThan(0.5);
  });

  it("lifts the camera of the photographer who has announced a flash, and nobody else's", () => {
    const { state, horde } = setup();
    const camera = (horde.figureOf("paparazzi") as PressFigure).gear!;
    const heightOf = (e: EnemyState, others: EnemyState[]): number => {
      state.enemies = [...others, e]; // the figure keeps the pose of the last one drawn
      for (let i = 0; i < 25; i++) horde.sync(state, DT);
      return camera.position.y;
    };
    const shooting = enemy("paparazzi", 0, 0, { stunTimer: 0.65 });
    const other = enemy("paparazzi", 8, 0);
    state.fireballs = [{ id: 1, kind: "flash", startX: 0, startZ: 0, targetX: 0, targetZ: 0, radius: 3, damage: 0, elapsed: 0.2, telegraphDuration: 0.65, flightDuration: 0, fromBoss: false }];
    const down = heightOf(other, [shooting]);
    const up = heightOf(shooting, [other]);
    expect(up - down).toBeGreaterThan(0.25);
  });

  it("draws nothing of the old crowd after clear()", () => {
    const { state, horde, scene } = setup();
    state.enemies = [enemy("reporter", 0, 0), enemy("handcuff", 3, 0, { fuseTimer: 0.3 })];
    horde.sync(state, DT);
    horde.fell(state.enemies[0]!.id, 0, 1, 0);
    horde.clear();
    expect(drawn(scene)).toEqual([]);
    expect(horde.fallen).toBe(0);
  });

  it("raises an arm before the blow, and stretches it when the blow lands", () => {
    const { state, horde } = setup();
    const e = enemy("reporter", 0, 0);
    state.enemies = [e];
    const arm = (horde.figureOf("reporter") as PressFigure).arms[1];
    const run = (frames: number): number => {
      for (let i = 0; i < frames; i++) horde.sync(state, DT);
      return arm.rotation.x;
    };
    const rest = run(40);
    e.windup = 0.3;
    const back = run(16);
    e.windup = 0;
    const out = run(5);
    expect(back - rest).toBeGreaterThan(0.4);
    expect(out).toBeLessThan(rest);
  });

  it("draws a bubble over whoever the troll holds up, and a trail of comments from him", () => {
    const { state, horde, scene } = setup();
    const troll = enemy("troll", 0, 0);
    const held = enemy("cameraman", 10, 0);
    state.enemies = [troll, held];
    horde.sync(state, DT);
    const before = drawn(scene).length;
    held.heldBy = troll.id;
    horde.sync(state, DT);
    expect(drawn(scene).length).toBe(before + 2);
  });

  it("lets the scooter roll on without its rider, away from the blow", () => {
    const { state, horde, scene } = setup();
    const e = enemy("paparazzi", 0, 0);
    state.enemies = [e];
    horde.sync(state, DT);
    const before = new Set(drawn(scene));
    horde.fell(e.id, 1, 0, 0.5);
    state.enemies = [];
    for (let i = 0; i < 30; i++) horde.sync(state, DT);
    const scooter = drawn(scene).filter((m) => !before.has(m));
    expect(scooter).toHaveLength(1);
    const at = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(scooter[0]!.instanceMatrix.array as Float32Array));
    expect(at.x).toBeGreaterThan(4);
    expect(Math.abs(at.z)).toBeLessThan(0.1);
  });

  it("hides behind the newspaper only while it is being read", () => {
    const { state, horde } = setup();
    const e = enemy("agent", 0, 0, { reading: true });
    state.enemies = [e];
    const paper = (horde.figureOf("agent") as PressFigure).gear!;
    for (let i = 0; i < 40; i++) horde.sync(state, DT);
    const read = paper.position.y;
    e.reading = false;
    for (let i = 0; i < 40; i++) horde.sync(state, DT);
    expect(read - paper.position.y).toBeGreaterThan(0.5);
  });
});
