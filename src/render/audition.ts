import * as THREE from "three";
import { WIND_SEC } from "../game/crowd";
import { ENEMY_ARCHETYPES } from "../game/director";
import { createRunState } from "../game/simulation";
import type { EnemyKind, EnemyState, FireballTelegraph, RunState } from "../game/types";
import { createBearRig, updateBearRig, type BearRig } from "./bearModel";
import { Horde } from "./horde";

/** One of the crowd alone on a stage, going through what they do: walks, takes aim, strikes, and walks again. */
const TURN_SEC = 4.2;
const AIMS_AT = 2.2;
const STRIKES_AT = 2.75;

/** What each of them needs to fit on a poster: the middle, the height and the width. */
const ROOM: Partial<Record<EnemyKind, readonly [number, number, number]>> = {
  anchor: [1.35, 3.1, 2.6],
  editor: [2.1, 5, 3.2],
  bot: [1.15, 2.5, 1.8],
  bear: [1, 2.8, 3.4],
  handcuff: [1.65, 2.3, 2.4],
  turncoat: [1.3, 2.9, 1.9],
};

export class Audition {
  time = 0;
  private readonly group = new THREE.Group();
  private readonly horde: Horde;
  private readonly state: RunState;
  private bear: BearRig | null = null;
  private kind: EnemyKind | null = null;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.horde = new Horde(this.group as unknown as THREE.Scene);
    this.state = createRunState("audition", [{ id: "p", name: "" }]);
    Object.assign(this.state.players.p!, { x: 0, z: 40 });
  }

  set visible(on: boolean) {
    this.group.visible = on;
  }

  show(kind: EnemyKind, dt: number): { middle: number; height: number; width: number } {
    const { state } = this;
    if (kind !== this.kind) {
      this.kind = kind;
      this.time = 0;
      this.horde.clear();
      state.enemies = [somebody(kind)];
    }
    this.time += dt;
    const e = state.enemies[0]!;
    const t = this.time % TURN_SEC;
    const aims = t > AIMS_AT && t < STRIKES_AT;
    // Walks on the spot: the ground moves under him
    const pace = t < AIMS_AT - 0.2 || t > STRIKES_AT + 0.7 ? 1 : 0;
    state.elapsed = kind === "turncoat" ? this.time + WIND_SEC / 2 : this.time;
    e.windup = aims ? 0.2 : 0;
    e.reading = kind === "agent" && this.time % (2 * TURN_SEC) < TURN_SEC;
    e.convincedTimer = kind === "turncoat" && Math.floor(state.elapsed / WIND_SEC) % 2 === 1 ? 1 : 0;
    e.bossChargeTelegraph = kind === "masked" && aims ? 0.5 : 0;
    e.bossChargeTimer = kind === "masked" && t >= STRIKES_AT && t < STRIKES_AT + 0.5 ? 0.3 : 0;
    e.fuseTimer = kind === "handcuff" && aims ? STRIKES_AT - t : 0;
    const shot: FireballTelegraph = { id: 1 + Math.floor(this.time / TURN_SEC), kind: kind === "paparazzi" ? "flash" : "news", startX: 0, startZ: e.z, targetX: 0, targetZ: 9, radius: 1, damage: 0, elapsed: t - AIMS_AT, telegraphDuration: STRIKES_AT - AIMS_AT, flightDuration: 0, fromBoss: false };
    state.fireballs = aims && (kind === "paparazzi" || kind === "cameraman" || kind === "editor") ? [shot] : [];
    state.players.p!.z = aims || (t >= STRIKES_AT && t < STRIKES_AT + 0.6) ? e.z + 2.4 : e.z + 40;

    this.bear ??= kind === "bear" ? createBearRig() : null;
    if (this.bear) {
      this.bear.root.visible = kind === "bear";
      if (!this.bear.root.parent) this.group.add(this.bear.root);
      if (kind === "bear") updateBearRig(this.bear, e, this.time);
    }
    const step = 3.4 * dt * pace;
    e.z += step;
    this.horde.sync(state, dt, () => true);
    // and is brought back to the middle of the sheet
    this.group.rotation.y = 0.42 + Math.sin(this.time * 0.7) * 0.22;
    const back = new THREE.Vector3(-e.x, 0, -e.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.group.rotation.y);
    this.group.position.copy(back);
    this.group.updateMatrixWorld(true);
    const [middle, height, width] = ROOM[kind] ?? [1.12, 2.5, 2];
    return { middle, height, width };
  }
}

function somebody(kind: EnemyKind): EnemyState {
  const a = ENEMY_ARCHETYPES[kind];
  return {
    id: 7, kind, x: 0, z: 0, vx: 0, vz: 3, knockVx: 0, knockVz: 0, yaw: 0, hp: 100, maxHp: 100, radius: a.radius, speed: a.speed, damage: 0, scale: 1, xpValue: 0, goldValue: 0, knockbackResist: 0, ignoreLow: false,
    stunTimer: 0, primaryStunCooldown: 0, slowTimer: 0, slowFactor: 0, corruptedTimer: 0, hitFlashTimer: 0, attackCooldown: 0, fuseTimer: 0, fuseDuration: STRIKES_AT - AIMS_AT, bossPhase: 1, phaseTransitionTimer: 0, calloutTimer: 0, bossPhaseTimer: 0, bossChargeTimer: 0,
    bossChargeDirX: 0, bossChargeDirZ: 1, bossChargeTelegraph: 0, bossPatternIndex: 0, territorialState: "aggro", ...(kind === "anchor" ? { guard: 1 } : {}),
  };
}
