import * as THREE from "three";
import { waterDepth } from "../game/city";
import type { EnemyKind, EnemyState, RunState } from "../game/types";
import { buildHandcuffFigure, HANDCUFF_HEIGHT, type HandcuffFigure } from "./handcuffModel";
import { BOT_BEAT, SCOOTER_ROLLS, windAt } from "../game/crowd";
import { buildBubble, buildPressFigure, buildScooter, PRESS_KINDS, type PressFigure, type PressKind } from "./journalistModels";
import { BAKED, SHARED_GEO, SHARED_MAT } from "./materials";
import { INK } from "./palette";
import { GEO } from "./person";
import { bake, clamp, lerp, partsOf, Spring, toward, turnToward } from "./rig";

// The whole crowd in about fifty draw calls. Every kind of enemy has one figure with joints; for each enemy it takes the
// pose of that enemy and leaves a print of it, joint by joint, in a mesh drawn once for everybody. So a crowd of 120 costs
// as much as an empty street, and there is room for poses: a walk of their own, a gesture before they shoot, a fall.

export type HordeKind = PressKind | "handcuff";
type Figure = PressFigure | HandcuffFigure;

/** Room for everyone alive at once, and for those still falling. */
const CAP = 200;
export const MAX_FALLEN = 48;
/** From the last hit until they are gone. Short: what lies on the ground hides the red circles. */
export const FALL_SEC = 0.85;
const VANISH_SEC = 0.13;
/** They keep the colour of the last blow for a moment: white, or red on the page printed for a Redactor-Șef (see impact.ts). */
const RED_SEC = 0.07;
const RED = new THREE.Color(INK.red);
/** Where the handcuffs go off (see simulation.ts). */
const BLAST_RADIUS = 3.6;

const isHorde = (kind: EnemyKind): kind is HordeKind => kind === "handcuff" || (PRESS_KINDS as readonly string[]).includes(kind);

/** Something an enemy lets out: when it reaches somebody, when it takes aim, when it goes down. */
export interface Voice {
  kind: HordeKind;
  what: "near" | "aim" | "fall";
  x: number;
  z: number;
}

/** How each kind walks: steps per metre, how far the legs swing, and what the rest of the body does meanwhile. */
interface Gait {
  pace: number;
  swing: number;
  bounce: number;
  /** Weight from one foot to the other, shoulders against the legs, and lean into the run. */
  sway: number;
  twist: number;
  lean: number;
  arms: number;
}

const GAITS: Record<PressKind, Gait> = {
  // Runs after an answer
  reporter: { pace: 2.5, swing: 0.8, bounce: 0.11, sway: 0.05, twist: 0.14, lean: 0.2, arms: 0.7 },
  // Creeps up, bent over the camera
  paparazzi: { pace: 2.0, swing: 0.95, bounce: 0.05, sway: 0.09, twist: 0.16, lean: 0.4, arms: 0 },
  // Waddles behind the desk
  anchor: { pace: 2.3, swing: 0.45, bounce: 0.05, sway: 0.17, twist: 0.06, lean: 0.1, arms: 0 },
  // Glides, so that the picture does not shake
  cameraman: { pace: 2.2, swing: 0.6, bounce: 0.03, sway: 0.03, twist: 0.05, lean: 0.06, arms: 0 },
  // Marches
  editor: { pace: 1.9, swing: 0.7, bounce: 0.13, sway: 0.08, twist: 0.12, lean: 0.1, arms: 0.3 },
  // Shuffles about in slippers
  troll: { pace: 2.6, swing: 0.4, bounce: 0.03, sway: 0.1, twist: 0.05, lean: 0.12, arms: 0 },
  // Struts
  cocalar: { pace: 1.9, swing: 0.75, bounce: 0.07, sway: 0.13, twist: 0.34, lean: -0.08, arms: 0.75 },
  // Hops; the beat comes from the game
  bot: { pace: 2.6, swing: 0.7, bounce: 0.1, sway: 0.2, twist: 0, lean: 0, arms: 0 },
  // Keeps step with the others
  masked: { pace: 2.0, swing: 0.7, bounce: 0.05, sway: 0.03, twist: 0.05, lean: 0.12, arms: 0 },
  // Small steps, and the bucket swings
  voter: { pace: 3.2, swing: 0.34, bounce: 0.03, sway: 0.13, twist: 0.1, lean: 0.24, arms: 0.4 },
  // Always in a hurry to be somewhere else
  turncoat: { pace: 2.2, swing: 0.8, bounce: 0.09, sway: 0.07, twist: 0.2, lean: 0.14, arms: 0.55 },
  // On tiptoe
  agent: { pace: 1.7, swing: 0.95, bounce: 0.13, sway: 0.05, twist: 0.1, lean: 0.3, arms: 0.25 },
};

/** What the eye remembers about an enemy: the state only says where it is now. */
interface Walker {
  id: number;
  kind: HordeKind;
  x: number;
  z: number;
  yaw: number;
  scale: number;
  sink: number;
  speed: number;
  /** -1 backs away, 1 comes on. */
  way: number;
  step: number;
  size: number;
  /** Blows push the figure over a little: forward or back, and to the side. */
  pitch: Spring;
  roll: Spring;
  wound: number;
  calm: number;
  dizzy: number;
  /** Shot being prepared: below 0 none, 0 to 1 the wind-up, then it is off. */
  aim: number;
  fired: boolean;
  /** 0 to 1: how much of the gesture is on show, and how close it is to somebody it wants something from. */
  act: number;
  near: number;
  /** An arm goes back while a blow is being prepared, then shoots out. */
  raise: number;
  jab: Spring;
  winding: boolean;
  /** Into a turn, on wheels. */
  bank: number;
  /** What was left of the desk when it was last looked at, and how it shakes when something hits it. */
  desk: number;
  jolt: Spring;
  /** 0 to 1, for those who have two ways of being: lining up, on your side, behind a newspaper. */
  mode: number;
  /** Seconds until it may talk again. */
  hush: number;
  seed: number;
}

interface Body {
  kind: HordeKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  sink: number;
  /** Where the blow sent them: in the figure's own space, then the slide over the ground. */
  lx: number;
  lz: number;
  vx: number;
  vz: number;
  vy: number;
  room: number;
  t: number;
  seed: number;
  red: boolean;
  /** Where they stood when it happened. */
  x0: number;
  z0: number;
}

interface Upload {
  attribute: THREE.InstancedBufferAttribute;
  size: number;
}

/** Sends the graphics card only what is in use, not all the room there is. */
function upload(count: number, ...what: Upload[]): void {
  for (const { attribute, size } of what) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * size);
    attribute.needsUpdate = true;
  }
}

/** The least a figure has to have to be printed. */
interface Printed {
  root: THREE.Group;
  coat: THREE.Material;
  castShadow: boolean;
}

/** One figure, and a mesh for each of its joints that holds every print of it. */
class Cast<F extends Printed> {
  private readonly prints: { group: THREE.Group; mesh: THREE.InstancedMesh; tint: THREE.InstancedBufferAttribute }[] = [];

  constructor(
    readonly figure: F,
    joints: readonly THREE.Group[],
    scene: THREE.Scene,
  ) {
    const all = new Set<THREE.Object3D>(joints);
    const melted = joints.map((group) => ({ group, parts: partsOf(group, all) })).filter(({ parts }) => parts.length > 0);
    for (const { group, parts } of melted) {
      const geometry = bake(parts, group, figure.coat);
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      geometry.setAttribute("tint", tint);
      const mesh = new THREE.InstancedMesh(geometry, BAKED, CAP);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = figure.castShadow;
      mesh.count = 0;
      mesh.visible = false;
      scene.add(mesh);
      this.prints.push({ group, mesh, tint });
    }
    for (const { parts } of melted) for (const m of parts) m.removeFromParent();
  }

  begin(): void {
    for (const p of this.prints) p.mesh.count = 0;
  }

  /** Leaves a print of the figure as it stands. `strength` is how much of `color` the coat takes; 2 is flat colour. */
  print(color: THREE.Color, strength: number): void {
    this.figure.root.updateMatrixWorld(true);
    for (const { group, mesh, tint } of this.prints) {
      if (!group.visible || mesh.count >= CAP) continue;
      mesh.setMatrixAt(mesh.count, group.matrixWorld);
      tint.setXYZW(mesh.count, color.r, color.g, color.b, strength);
      mesh.count += 1;
    }
  }

  end(): void {
    for (const { mesh, tint } of this.prints) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) upload(mesh.count, { attribute: mesh.instanceMatrix, size: 16 }, { attribute: tint, size: 4 });
    }
  }
}

/** Flat marks on the ground, and other small things that only need a place, a size and maybe a colour. */
class Marks {
  private readonly mesh: THREE.InstancedMesh;
  private readonly at = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly size = new THREE.Vector3();
  private readonly spot = new THREE.Vector3();

  constructor(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, room: number, flat = true, order = 0) {
    this.mesh = new THREE.InstancedMesh(geometry, material, room);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = order;
    this.mesh.setColorAt(0, new THREE.Color("#ffffff"));
    if (flat) this.turn.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    scene.add(this.mesh);
  }

  begin(): void {
    this.mesh.count = 0;
  }

  add(x: number, y: number, z: number, size: number, color: THREE.Color = WHITE): void {
    if (this.mesh.count >= this.mesh.instanceMatrix.count) return;
    this.mesh.setMatrixAt(this.mesh.count, this.at.compose(this.spot.set(x, y, z), this.turn, this.size.setScalar(size)));
    this.mesh.setColorAt(this.mesh.count, color);
    this.mesh.count += 1;
  }

  end(): void {
    this.mesh.visible = this.mesh.count > 0;
    if (this.mesh.visible) upload(this.mesh.count, { attribute: this.mesh.instanceMatrix, size: 16 }, { attribute: this.mesh.instanceColor!, size: 3 });
  }
}

const WHITE = new THREE.Color("#ffffff");
const CORRUPTED = new THREE.Color("#5db846");
/** Press that fights for Vadim. */
const CONVINCED = new THREE.Color("#ffd23f");
const ALARM = new THREE.Color("#ff4d3d");
const RING_RED = new THREE.Color("#ff3b30");
const RING_YELLOW = new THREE.Color("#ffd859");
const AXIS = new THREE.Vector3();

/** Where the thing in their hands is when they let go of it, from the hips. */
const HELD_AT: Partial<Record<PressKind, readonly [number, number, number]>> = {
  paparazzi: [0, 0.7, 0.4],
  anchor: [0, 0.26, 0.5],
  cameraman: [0.36, 0.88, 0.16],
  editor: [0, 1.56, 0.1],
  troll: [0, 0.4, 0.46],
  masked: [0, 0.3, 0.5],
  voter: [-0.42, 0.1, 0.16],
  agent: [0, 0.88, 0.5],
};

const see = (color: string, opacity: number): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });

export class Horde {
  private readonly press = {} as Record<PressKind, Cast<PressFigure>>;
  private readonly cuffs: Cast<HandcuffFigure>;
  private readonly shadows: Marks;
  private readonly auras: Marks;
  private readonly rings: Marks;
  private readonly fills: Marks;
  private readonly stars: Marks;
  /** The troll's comments on their way to those he holds up, and the bubble over their heads. */
  private readonly comments: Marks;
  private readonly bubbles: Cast<Printed>;
  /** Without their riders. */
  private readonly scooters: Cast<Printed>;
  private readonly walkers = new Map<number, Walker>();
  private readonly bodies: Body[] = [];
  /** Who is behind each shot that has been announced. */
  private readonly shots = new Map<number, number>();
  private time = 0;
  /** The clock of the run: whoever dances, dances to it. */
  private clock = 0;
  private windLeft = 0;
  private facing = 0;
  private won = false;
  private over = false;

  /** `onGone` hears where a body has just vanished; `roomTo` tells how far the first wall is; `onVoice` hears who says what. */
  constructor(
    scene: THREE.Scene,
    private readonly onGone: (x: number, z: number, scale: number) => void = () => {},
    private readonly roomTo: (x: number, z: number, dx: number, dz: number) => number = () => Infinity,
    private readonly onVoice: (v: Voice) => void = () => {},
  ) {
    for (const kind of PRESS_KINDS) {
      const f = buildPressFigure(kind);
      this.press[kind] = new Cast(f, [f.body, f.head, ...f.arms, ...f.legs, ...(f.gear ? [f.gear] : []), ...(f.prop ? [f.prop] : [])], scene);
    }
    const c = buildHandcuffFigure();
    this.cuffs = new Cast(c, [...c.cuffs, ...c.wings, c.halo], scene);
    this.shadows = new Marks(scene, SHARED_GEO.shadowDisc, SHARED_MAT.shadowBlob, CAP + MAX_FALLEN);
    this.auras = new Marks(scene, SHARED_GEO.ring, see("#b3203f", 0.72), 24);
    // Over the thickest floor tile, or the warning is invisible in the squares
    this.fills = new Marks(scene, SHARED_GEO.shadowDisc, see(INK.red, 0.3), 40, true, 6);
    this.rings = new Marks(scene, SHARED_GEO.ring, see("#ffffff", 0.9), 40, true, 6);
    this.stars = new Marks(scene, SHARED_GEO.octa, SHARED_MAT.white, CAP * 3, false);
    this.comments = new Marks(scene, GEO.knob, new THREE.MeshBasicMaterial({ color: "#8a63f0" }), 320, false);
    const single = (group: THREE.Group): Cast<Printed> => new Cast({ root: group, coat: SHARED_MAT.hitFlash, castShadow: false }, [group], scene);
    this.bubbles = single(buildBubble());
    this.scooters = single(buildScooter());
  }

  draws(kind: EnemyKind): boolean {
    return isHorde(kind);
  }

  /** The figure of a kind, for the tests. */
  figureOf(kind: HordeKind): Figure {
    return kind === "handcuff" ? this.cuffs.figure : this.press[kind].figure;
  }

  get fallen(): number {
    return this.bodies.length;
  }

  clear(): void {
    this.walkers.clear();
    this.bodies.length = 0;
    this.shots.clear();
    this.everyone((x) => x.begin());
    this.everyone((x) => x.end());
  }

  private everyone(visit: (x: { begin(): void; end(): void }) => void): void {
    for (const kind of PRESS_KINDS) visit(this.press[kind]);
    for (const x of [this.cuffs, this.shadows, this.auras, this.rings, this.fills, this.stars, this.comments, this.bubbles, this.scooters]) visit(x);
  }

  /** Who it is and where, as last seen on their feet; undefined if it is not one of the crowd. */
  who(id: number): Readonly<{ kind: HordeKind; x: number; z: number }> | undefined {
    return this.walkers.get(id);
  }

  /** Somebody goes down, pushed towards (dx, dz), for a moment in `red`. False if it is not one of the crowd. */
  fell(id: number, dx: number, dz: number, force: number, red = false): boolean {
    const w = this.walkers.get(id);
    if (!w) return false;
    this.walkers.delete(id);
    this.onVoice({ kind: w.kind, what: "fall", x: w.x, z: w.z });
    const far = Math.hypot(dx, dz);
    // No direction: whatever is behind them
    const nx = far > 0.01 ? dx / far : -Math.sin(w.yaw);
    const nz = far > 0.01 ? dz / far : -Math.cos(w.yaw);
    const s = Math.sin(w.yaw);
    const c = Math.cos(w.yaw);
    const push = 3.4 + 7 * force;
    if (this.bodies.length >= MAX_FALLEN) this.bodies.shift();
    this.bodies.push({
      kind: w.kind,
      x: w.x,
      y: 0,
      z: w.z,
      yaw: w.yaw,
      scale: w.scale,
      sink: w.sink,
      lx: nx * c - nz * s,
      lz: nx * s + nz * c,
      vx: nx * push,
      vz: nz * push,
      vy: 3 + 3.5 * force,
      // The head reaches further than the feet slide
      room: Math.max(0, this.roomTo(w.x, w.z, nx, nz) - 1.5 * w.scale),
      t: 0,
      seed: w.seed,
      red,
      x0: w.x,
      z0: w.z,
    });
    return true;
  }

  /**
   * `dt` is 0 while the game waits for a card or stands still. `sees` tells whether the camera could see somebody there, and
   * `facing` is the way a sign has to be turned to be read from it.
   */
  sync(state: RunState, dt: number, sees: (x: number, z: number) => boolean = () => true, facing = 0): void {
    this.time += dt;
    this.clock = state.elapsed;
    this.facing = facing;
    this.windLeft = windAt(state.elapsed).left;
    this.everyone((x) => x.begin());
    this.watchShots(state);
    const players = Object.values(state.players).filter((p) => p.status === "alive");
    const over = state.phase === "defeat";
    this.won = state.phase === "victory";
    this.over = over || this.won || state.phase === "stageclear";
    const seen = new Set<number>();
    for (const e of state.enemies) {
      if (e.hp <= 0 || !isHorde(e.kind)) continue;
      seen.add(e.id);
      const w = this.follow(e, dt);
      let near = Infinity;
      for (const p of players) near = Math.min(near, Math.hypot(p.x - e.x, p.z - e.z));
      w.near = toward(w.near, over ? 1 : clamp((3.4 - (near - e.radius)) / 2.2, 0, 1), 12, dt);
      // Whoever has a camera wants a picture of the candidate on the ground
      w.act = toward(w.act, over || (w.aim >= 0 && w.aim < 1) ? 1 : 0, w.aim >= 1 ? 9 : 14, dt);
      if (!sees(w.x, w.z)) continue;
      if (w.kind === "handcuff") this.flutter(w, e);
      else this.walk(w, e, w.kind);
    }
    for (const id of this.walkers.keys()) if (!seen.has(id)) this.walkers.delete(id);
    this.drop(dt);
    this.everyone((x) => x.end());
  }

  /** Finds out who is about to shoot. The game only says where each shot starts from. */
  private watchShots(state: RunState): void {
    for (const w of this.walkers.values()) w.aim = -1;
    const live = new Set<number>();
    for (const f of state.fireballs) {
      if (f.fromBoss || (f.kind !== "flash" && f.kind !== "news")) continue;
      live.add(f.id);
      let id = this.shots.get(f.id);
      if (id === undefined) {
        let best = 2;
        for (const w of this.walkers.values()) {
          if (f.kind === "flash" ? w.kind !== "paparazzi" : w.kind !== "cameraman" && w.kind !== "editor") continue;
          const d = Math.hypot(w.x - f.startX, w.z - f.startZ);
          if (d < best) {
            best = d;
            id = w.id;
          }
        }
        if (id === undefined) continue;
        this.shots.set(f.id, id);
      }
      const w = this.walkers.get(id);
      if (w) w.aim = Math.max(w.aim, f.elapsed / Math.max(0.05, f.telegraphDuration));
    }
    for (const id of this.shots.keys()) if (!live.has(id)) this.shots.delete(id);
  }

  /** Keeps up with an enemy: how fast it really goes, where it was hit from, whether it is dizzy. */
  private follow(e: EnemyState, dt: number): Walker {
    let w = this.walkers.get(e.id);
    if (!w || w.kind !== e.kind) {
      w = {
        id: e.id,
        kind: e.kind as HordeKind,
        x: e.x,
        z: e.z,
        yaw: e.yaw,
        scale: e.scale,
        sink: 0,
        speed: 0,
        way: 1,
        step: e.id * 1.7,
        size: 0.2,
        pitch: new Spring(210, 15),
        roll: new Spring(210, 15),
        wound: 0,
        calm: 0,
        dizzy: 0,
        aim: -1,
        fired: false,
        act: 0,
        near: 0,
        raise: 0,
        jab: new Spring(260, 17),
        winding: false,
        bank: 0,
        desk: e.guard ?? 0,
        jolt: new Spring(420, 16),
        mode: 0,
        hush: 0,
        seed: (e.id * 0.618) % 1,
      };
      this.walkers.set(e.id, w);
    }
    if (dt > 0) {
      const mx = e.x - w.x;
      const mz = e.z - w.z;
      const moved = Math.hypot(mx, mz);
      const s = Math.sin(e.yaw);
      const c = Math.cos(e.yaw);
      // Somebody left behind comes back down another street: that is not a step
      if (moved < 3) {
        w.speed = toward(w.speed, moved / dt, 12, dt);
        if (moved > 0.001) w.way = toward(w.way, (mx * s + mz * c) / moved < -0.25 ? -1 : 1, 10, dt);
        const gait = w.kind === "handcuff" ? 0 : GAITS[w.kind].pace;
        w.step += Math.min(moved * gait, 22 * dt) * Math.sign(w.way || 1) / Math.max(0.5, w.scale);
      }
      w.calm -= dt;
      if (e.hitFlashTimer > w.wound + 0.015 && w.calm <= 0) {
        // Blows come from the front more often than not; a little to one side or the other, so a crowd does not nod in step
        w.calm = 0.16;
        w.pitch.v -= 4.6;
        w.roll.v += (((w.seed * 97 + this.time * 7) % 1) - 0.5) * 6;
      }
      w.wound = e.hitFlashTimer;
      if (w.aim >= 1 && !w.fired) w.pitch.v -= 5;
      w.hush -= dt;
      if (w.aim >= 0 && w.hush <= 0) {
        w.hush = 1.4;
        this.onVoice({ kind: w.kind, what: "aim", x: e.x, z: e.z });
      } else if (w.near > 0.5 && w.hush <= 0 && !this.over) {
        w.hush = 4 + 3 * w.seed;
        this.onVoice({ kind: w.kind, what: "near", x: e.x, z: e.z });
      }
      w.fired = w.aim >= 1;
      w.pitch.step(dt);
      w.roll.step(dt);
      // A photographer who plants his feet is not dizzy
      w.dizzy = toward(w.dizzy, e.stunTimer > 0 && w.aim < 0 ? 1 : 0, e.stunTimer > 0 ? 18 : 9, dt);
      w.size = toward(w.size, 1, 12, dt);
      const winding = (e.windup ?? 0) > 0;
      if (w.winding && !winding && e.stunTimer <= 0) w.jab.v += 26;
      if (winding && !w.winding) this.onVoice({ kind: w.kind, what: "aim", x: e.x, z: e.z });
      w.winding = winding;
      if ((e.guard ?? 0) < w.desk - 0.5) w.jolt.v = -7;
      w.desk = e.guard ?? 0;
      w.jolt.step(dt);
      const mode = w.kind === "masked" ? e.bossChargeTelegraph > 0 : w.kind === "turncoat" ? (e.convincedTimer ?? 0) > 0 : Boolean(e.reading);
      w.mode = toward(w.mode, mode ? 1 : 0, 12, dt);
      w.raise = toward(w.raise, winding ? 1 : 0, winding ? 13 : 22, dt);
      w.jab.step(dt);
      const before = w.yaw;
      w.yaw = turnToward(w.yaw, e.yaw, w.kind === "paparazzi" ? 9 : 16, dt);
      const turned = w.yaw - before;
      w.bank = toward(w.bank, clamp((turned - Math.PI * 2 * Math.round(turned / (Math.PI * 2))) / dt / 5, -1, 1), 8, dt);
    }
    w.x = e.x;
    w.z = e.z;
    w.scale = e.scale;
    w.sink = e.kind === "handcuff" ? 0 : waterDepth(e.x, e.z);
    return w;
  }

  private place(f: Figure, w: Pick<Walker, "x" | "z" | "yaw" | "scale" | "sink">, y = 0, size = 1): void {
    f.root.position.set(w.x, y - w.sink, w.z);
    f.root.rotation.y = w.yaw;
    f.root.scale.setScalar(w.scale * size);
  }

  private walk(w: Walker, e: EnemyState, kind: PressKind): void {
    const cast = this.press[kind];
    const f = cast.figure;
    const gait = GAITS[kind];
    const t = this.time + w.seed * 9;
    const run = Math.min(1, w.speed / 2.2);
    const still = 1 - run;
    const step = Math.sin(w.step);
    const { act, near, dizzy } = w;
    this.place(f, w, 0, w.size);

    const reel = Math.sin(t * 5.5) * dizzy;
    f.rig.position.set(0, Math.abs(step) * gait.bounce * run, 0);
    f.rig.rotation.set(gait.lean * run * w.way + w.pitch.x + Math.cos(t * 5.5) * 0.12 * dizzy, 0, w.roll.x + step * gait.sway * run + reel * 0.2);
    f.body.rotation.set(Math.sin(t * 2.3) * 0.02 * still, -step * gait.twist * run, 0);
    f.head.rotation.set(-f.rig.rotation.x * 0.6 + 0.25 * dizzy, step * gait.twist * 0.7 * run + Math.sin(t * 1.3) * 0.12 * still, -f.rig.rotation.z * 0.5 + reel * 0.35);
    const [right, left] = f.arms;
    const [legR, legL] = f.legs;
    legR.rotation.set(step * gait.swing * run, 0, -0.05 - 0.05 * dizzy);
    legL.rotation.set(-step * gait.swing * run, 0, 0.05 + 0.05 * dizzy);
    right.rotation.set(-step * gait.arms * run, 0, -0.08);
    left.rotation.set(step * gait.arms * run, 0, 0.08);

    const { raise } = w;
    const jab = clamp(w.jab.x, -0.3, 1.2);
    const convinced = (e.convincedTimer ?? 0) > 0;
    switch (kind) {
      case "reporter": {
        // The microphone goes first; the closer the candidate, the further it is pushed in his face
        left.rotation.set(lerp(-0.85, -1.5, near) + 0.75 * raise - 0.45 * jab + Math.sin(t * 9) * lerp(0.16, 0.05, near), 0, -0.2 * near);
        f.body.rotation.y -= 0.34 * near - 0.5 * raise + 0.5 * jab;
        f.rig.rotation.x += 0.12 * near - 0.2 * raise + 0.34 * jab;
        break;
      }
      case "paparazzi": {
        // One hand on the bar, the other on the camera. He brakes hard and sideways, and both go to the lens
        const camera = f.gear!;
        const scooter = f.prop!;
        const skid = act * 0.95;
        f.rig.position.y = 0.21;
        f.rig.rotation.set(0.16 * run + w.pitch.x - 0.1 * act, 0, -w.bank * 0.42 * run + w.roll.x + skid * 0.2);
        f.body.rotation.set(0.12, -skid * 0.4, 0);
        legR.rotation.set(0.34, 0, -0.03);
        legL.rotation.set(-0.36, 0, 0.03);
        right.rotation.set(lerp(-1.28, -1.95, act), 0, lerp(0.05, 0.5, act));
        left.rotation.set(-1.95, 0, -0.5);
        camera.position.set(0, lerp(0.68, 0.96, act), 0.4);
        camera.rotation.set(0, skid * 0.4, 0);
        camera.scale.setScalar(1 + 0.2 * act);
        scooter.position.set(0, -0.21, 0);
        scooter.rotation.set(0, skid, 0);
        scooter.visible = true;
        break;
      }
      case "anchor": {
        // Pushes the desk; pulls it back, and rams
        const desk = f.gear!;
        desk.visible = (e.guard ?? 1) > 0;
        if (desk.visible) {
          for (const [arm, side] of [[right, 1], [left, -1]] as const) arm.rotation.set(-1.05 + 0.25 * raise - 0.3 * jab, 0, side * 0.1);
          desk.position.set(0, 0.26 + 0.1 * raise, 0.5 - 0.22 * raise + 0.6 * jab);
          desk.rotation.set(0.22 * raise - 0.3 * jab + w.jolt.x * 0.9, 0, w.jolt.x * 0.3);
        } else {
          // Without it he is only a man with a tie
          for (const [arm, side] of [[right, -1], [left, 1]] as const) arm.rotation.set(-1.9 - 0.7 * raise + 0.9 * jab + Math.sin(t * 11 + side) * 0.25 * run, 0, side * 0.35);
        }
        f.rig.rotation.x += 0.1 * near - 0.16 * raise + 0.3 * jab;
        break;
      }
      case "cameraman": {
        // The camera sits on the shoulder. Before the shot he spreads his feet and leans into the picture
        const camera = f.gear!;
        left.rotation.set(-2.35, 0, 0.12);
        right.rotation.set(lerp(-1.15, -1.5, act), 0, 0.7);
        camera.rotation.set(0.04 * step * run + 0.08 * act, -0.06, 0);
        camera.position.z = 0.16 + 0.12 * act;
        f.rig.position.y -= 0.07 * act;
        f.body.rotation.x += 0.2 * act;
        legR.rotation.x = lerp(legR.rotation.x, 0.5, act);
        legL.rotation.x = lerp(legL.rotation.x, -0.45, act);
        break;
      }
      case "editor": {
        // Tomorrow's front page over his head; it comes down with the shot
        const page = f.gear!;
        const slam = clamp(w.pitch.v * -0.12, 0, 1);
        const up = act * (w.aim < 0 ? 0.4 : 1);
        for (const [arm, side] of [[right, -1], [left, 1]] as const) arm.rotation.set(-2.75 + 0.35 * up + 1.3 * slam, 0, side * 0.42);
        page.position.set(0, 1.56 + 0.06 * Math.sin(t * 3) + 0.16 * up - 0.7 * slam, 0.1 - 0.35 * up + 0.8 * slam);
        page.rotation.set(-0.35 * up + 1.1 * slam, 0, step * 0.05 * run);
        this.auras.add(w.x, 0.06 - w.sink, w.z, 1.15 * w.scale);
        break;
      }
      case "troll": {
        // Types as he walks. He looks up only when you get close
        const laptop = f.gear!;
        for (const [arm, side, beat] of [[right, 1, 0], [left, -1, 2]] as const) arm.rotation.set(-1.12 + Math.sin(t * 23 + beat) * 0.09, 0, side * 0.32);
        laptop.position.set(0, 0.4, 0.46);
        laptop.rotation.set(0.05, 0, Math.sin(t * 1.7) * 0.03);
        f.head.rotation.x += 0.3 * (1 - near);
        break;
      }
      case "cocalar": {
        const sack = f.gear!;
        sack.visible = Boolean(e.flee);
        if (e.flee) {
          sack.position.set(0, 0.58 + Math.abs(step) * 0.08, -0.5);
          sack.rotation.set(0, 0, step * 0.18);
          f.rig.rotation.x = 0.3 * run + w.pitch.x;
        } else if (near > 0.01) {
          // A quick hand in your pocket
          right.rotation.x = lerp(right.rotation.x, -1.35 - 0.35 * Math.max(0, Math.sin(t * 13)), near);
        }
        break;
      }
      case "bot": {
        // All of them the same dance, on the same beat: up while they move, down while they wait
        const beat = (this.clock % BOT_BEAT) / BOT_BEAT;
        const up = Math.sin(Math.PI * Math.min(1, beat / 0.55));
        const side = Math.floor(this.clock / BOT_BEAT) % 2 ? 1 : -1;
        f.rig.position.y = 0.34 * up;
        f.rig.rotation.set(w.pitch.x, 0, side * 0.16 * (1 - up) + w.roll.x);
        f.rig.scale.set(1 + 0.07 * (1 - up), 1 - 0.09 * (1 - up), 1);
        right.rotation.set(0, 0, side > 0 ? -2.5 : -0.5);
        left.rotation.set(0, 0, side > 0 ? 0.5 : 2.5);
        legR.rotation.set(-0.5 * up, 0, -0.1);
        legL.rotation.set(0.5 * up, 0, 0.1);
        f.prop!.position.y = 2.05 + 0.12 * Math.sin(t * 5);
        f.prop!.rotation.y = t * 2.2;
        f.prop!.scale.setScalar(0.85 + 0.25 * up);
        break;
      }
      case "masked": {
        // The ram swings back while they line up, and leads the way when they go
        const ram = f.gear!;
        const going = e.bossChargeTimer > 0 ? 1 : 0;
        for (const [arm, side] of [[right, 1], [left, -1]] as const) arm.rotation.set(-0.95 + 0.5 * w.mode - 0.3 * going, 0, side * 0.42);
        ram.position.set(0, 0.3 + 0.04 * step * run, 0.5 - 0.42 * w.mode + 0.25 * going);
        f.rig.rotation.x += 0.34 * going + 0.14 * w.mode;
        f.rig.position.y -= 0.12 * w.mode;
        legR.rotation.x = lerp(legR.rotation.x, 0.5, w.mode);
        legL.rotation.x = lerp(legL.rotation.x, -0.5, w.mode);
        break;
      }
      case "voter": {
        // The bucket goes up, and comes down on somebody, or full
        const pail = f.gear!;
        const lift = raise * 1.5 - jab * 1.2;
        right.rotation.set(lerp(-0.35 - step * 0.35 * run, -2.6, clamp(lift, 0, 1)) - 0.6 * jab, 0, -0.12);
        const a = -right.rotation.x;
        pail.position.set(-0.46, 0.56 - Math.cos(a) * 0.66, 0.05 + Math.sin(a) * 0.62);
        pail.rotation.set(-0.5 * step * run, 0, 0.15 * step * run);
        left.rotation.set(-0.5 + 0.2 * step * run, 0, 0.1);
        f.body.rotation.x += 0.1;
        break;
      }
      case "turncoat": {
        // The arrow on his head points at whoever is out of luck; it starts to turn before he does
        const vane = f.prop!;
        const restless = this.windLeft < 1 ? Math.sin(this.clock * 26) * 0.5 * (1 - this.windLeft) : 0;
        vane.rotation.set(0, Math.PI * w.mode + restless + Math.sin(t * 1.4) * 0.1, 0);
        right.rotation.set(lerp(right.rotation.x, -0.7, raise) - 1.5 * jab, 0, -0.1 - 0.25 * raise);
        f.body.rotation.y += 0.45 * raise - 0.5 * jab;
        left.rotation.x *= 0.35;
        break;
      }
      case "agent": {
        // Nobody here, only a newspaper with blue eyes
        const paper = f.gear!;
        const read = w.mode;
        paper.position.set(lerp(-0.42, 0, read), lerp(0.22, 0.88, read), lerp(0.1, 0.5, read));
        paper.rotation.set(lerp(0.2, 0, read), lerp(1.5, 0, read), lerp(1.2, 0, read));
        paper.scale.setScalar(lerp(0.55, 1, read));
        right.rotation.set(lerp(-0.4 - 1.9 * raise + 1.1 * jab, -1.62, read), 0, lerp(-0.1, -0.12, read));
        left.rotation.set(lerp(-1.1 - 1.2 * raise + 1.1 * jab, -1.62, read), 0, lerp(0.1, 0.12, read));
        f.rig.rotation.x = lerp(f.rig.rotation.x + 0.1 * near, 0, read);
        break;
      }
    }

    if ((convinced && kind !== "voter" && kind !== "turncoat") || this.won) {
      // They clap for Vadim; once the elections are won, everybody was on your side all along
      const clap = 0.16 + 0.34 * Math.abs(Math.sin(t * 11));
      right.rotation.set(-2.7, 0, clap);
      left.rotation.set(-2.7, 0, -clap);
      f.rig.position.y += Math.abs(Math.sin(t * 5.5)) * 0.14;
    } else if (dizzy > 0.02) {
      right.rotation.x *= 1 - 0.7 * dizzy;
      left.rotation.x *= 1 - 0.7 * dizzy;
      for (let k = 0; k < 3; k++) {
        const a = t * 5 + (k * Math.PI * 2) / 3;
        this.stars.add(w.x + Math.sin(a) * 0.46 * w.scale, (2.16 + 0.05 * Math.sin(a * 2)) * w.scale - w.sink, w.z + Math.cos(a) * 0.46 * w.scale, 0.1 * dizzy * w.scale);
      }
    }

    if (e.heldBy !== undefined && !convinced) this.holdUp(w, e.heldBy);
    if (e.hitFlashTimer > 0 && !convinced && !this.over) cast.print(WHITE, 2);
    else if (convinced) cast.print(CONVINCED, 1);
    else cast.print(CORRUPTED, e.corruptedTimer > 0 ? 1 : 0);
    if (w.sink === 0) this.shadows.add(w.x, 0.04, w.z, (kind === "editor" ? 0.95 : 0.65) * w.scale * w.size);
  }

  /** Somebody who should have fallen long ago, and the one who keeps writing that he is fine. */
  private holdUp(w: Walker, by: number): void {
    const troll = this.walkers.get(by);
    if (!troll) return;
    const { root } = this.bubbles.figure;
    const top = 2.5 * w.scale - w.sink;
    root.position.set(w.x, top + 0.06 * Math.sin(this.time * 5 + w.seed * 6), w.z);
    root.rotation.y = this.facing;
    this.bubbles.print(WHITE, 0);
    const from = 1.25 * troll.scale - troll.sink;
    const dx = w.x - troll.x;
    const dz = w.z - troll.z;
    const n = Math.max(2, Math.min(18, Math.round(Math.hypot(dx, dz) / 1.1)));
    const flow = (this.time * 0.9) % (1 / n);
    for (let i = 0; i < n; i++) {
      const k = i / n + flow;
      this.comments.add(troll.x + dx * k, lerp(from, top, k) + 0.9 * Math.sin(k * Math.PI), troll.z + dz * k, 0.1);
    }
  }

  private flutter(w: Walker, e: EnemyState): void {
    const f = this.cuffs.figure;
    const t = this.time + w.seed * 9;
    const armed = e.fuseTimer > 0;
    const burnt = armed ? clamp(1 - e.fuseTimer / Math.max(0.05, e.fuseDuration || 0.52), 0, 1) : 0;
    this.place(f, w, 0, w.size);
    f.rig.position.set(0, HANDCUFF_HEIGHT + Math.sin(t * 6) * 0.16, 0);
    f.rig.rotation.set(0.28 * Math.min(1, w.speed / 5) + w.pitch.x, 0, w.roll.x + Math.sin(t * 3) * 0.12);
    f.rig.scale.setScalar(armed ? 1 + burnt * 0.35 + Math.sin(t * 45) * 0.06 : 1);
    const flap = Math.sin(t * (armed ? 26 : 14)) * 0.6;
    f.wings[0].rotation.set(0, -0.25 + flap, 0);
    f.wings[1].rotation.set(0, 0.25 - flap, 0);
    // Open while they look for you, wide open, then shut with a snap
    const open = armed ? (burnt < 0.7 ? 0.55 : -0.25) : 0.18 + Math.sin(t * 6) * 0.1;
    f.cuffs[0].rotation.set(0, 0, open);
    f.cuffs[1].rotation.set(0, 0, -open);
    f.halo.rotation.set(0, 0, Math.sin(t * 4) * 0.18);
    f.halo.position.y = 0.66 + 0.05 * Math.sin(t * 5);

    if (armed) {
      const x = w.x;
      const z = w.z;
      this.rings.add(x, 0.29, z, BLAST_RADIUS, Math.sin(t * 42) > 0 ? RING_RED : RING_YELLOW);
      this.fills.add(x, 0.27, z, Math.max(0.2, BLAST_RADIUS * burnt));
    }
    if (e.hitFlashTimer > 0 && !this.over) this.cuffs.print(WHITE, 2);
    else this.cuffs.print(ALARM, armed && Math.sin(t * 44) > 0 ? 2 : 0);
    this.shadows.add(w.x, 0.04, w.z, 0.55 * w.scale);
  }

  /** Those who went down: thrown over by the blow, a moment on the ground, then gone. */
  private drop(dt: number): void {
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i]!;
      b.t += dt;
      if (b.t >= FALL_SEC) {
        this.bodies.splice(i, 1);
        this.onGone(b.x, b.z, b.scale);
        continue;
      }
      b.vy -= 26 * dt;
      b.y += b.vy * dt;
      const down = b.y <= 0;
      if (down) {
        b.y = 0;
        b.vy = b.vy < -3 ? -0.28 * b.vy : 0;
      }
      const slide = Math.hypot(b.vx, b.vz) * dt;
      if (slide > b.room) b.vx = b.vz = 0;
      else b.room -= slide;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      const drag = Math.exp(-dt * (down ? 8 : 1.5));
      b.vx *= drag;
      b.vz *= drag;

      const size = clamp((FALL_SEC - b.t) / VANISH_SEC, 0, 1);
      const r = Math.min(1, b.t / 0.3);
      // Over the edge a little, then back
      const over = 1 + 2.2 * (r - 1) ** 3 + 1.2 * (r - 1) ** 2;
      const wave = Math.sin(b.t * 25 + b.seed * 6) * (1 - b.t / FALL_SEC);
      if (b.kind === "handcuff") {
        const f = this.cuffs.figure;
        this.place(f, b, b.y, size);
        f.rig.position.set(0, lerp(HANDCUFF_HEIGHT, 0.2, r * r), 0);
        f.rig.scale.setScalar(1);
        f.rig.rotation.set(-1.45 * over, b.t * 9 * (1 - r * 0.6), wave * 0.5);
        f.wings[0].rotation.set(0.9 * r, 0.5, 0);
        f.wings[1].rotation.set(0.9 * r, -0.5, 0);
        f.cuffs[0].rotation.set(0, 0, 0.7 * r);
        f.cuffs[1].rotation.set(0, 0, -0.7 * r);
        f.halo.position.y = 0.66 + 0.7 * Math.sin(r * Math.PI);
        this.cuffs.print(WHITE, b.t < 0.07 ? 2 : 0);
      } else {
        const cast = this.press[b.kind];
        const f = cast.figure;
        this.place(f, b, b.y, size);
        // The figure turns around its middle, so the feet leave the ground as the head goes down
        f.rig.quaternion.setFromAxisAngle(AXIS.set(b.lz, 0, -b.lx), 1.5 * over);
        f.rig.position.set(-b.lx * 0.7 * r, 0.24 * r, -b.lz * 0.7 * r);
        f.body.rotation.set(0, 0, 0);
        f.head.rotation.set(-0.3 * r, 0, wave * 0.3);
        f.legs[0].rotation.set(wave * 0.8 - 0.25, 0, -0.3 * r);
        f.legs[1].rotation.set(-wave * 0.8 - 0.25, 0, 0.3 * r);
        f.arms[0].rotation.set(-1.4 * r + wave * 0.5, 0, -1.1 * r);
        f.arms[1].rotation.set(-1.4 * r - wave * 0.5, 0, 1.1 * r);
        f.rig.scale.set(1, 1, 1);
        if (f.gear) this.letGo(b.kind, f.gear, r);
        if (f.prop) {
          f.prop.visible = b.kind !== "paparazzi";
          if (b.kind === "bot") f.prop.position.y = 2.05 + 1.2 * r;
          if (b.kind === "turncoat") f.prop.rotation.y = b.t * 18;
          if (b.kind === "paparazzi") this.rollOn(b);
        }
        cast.print(b.red ? RED : WHITE, b.t < RED_SEC ? 2 : 0);
      }
      this.shadows.add(b.x, 0.04, b.z, 0.8 * b.scale * size);
    }
  }

  /** The scooter goes on without him, in a straight line, then lies down. */
  private rollOn(b: Body): void {
    const { root } = this.scooters.figure;
    const far = Math.hypot(b.lx, b.lz) || 1;
    const s = Math.sin(b.yaw);
    const c = Math.cos(b.yaw);
    const nx = (b.lx * c + b.lz * s) / far;
    const nz = (b.lz * c - b.lx * s) / far;
    const gone = Math.min(SCOOTER_ROLLS, b.t * 9.5);
    const lies = clamp((b.t - 0.5) / 0.2, 0, 1);
    root.position.set(b.x0 + nx * gone, 0.06 * lies, b.z0 + nz * gone);
    root.rotation.set(0, Math.atan2(nx, nz) + Math.sin(b.t * 19) * 0.12, 1.45 * lies, "YXZ");
    root.scale.setScalar(b.scale * clamp((FALL_SEC - b.t) / VANISH_SEC, 0, 1));
    this.scooters.print(WHITE, 0);
  }

  /** What they carried flies out of their hands. */
  private letGo(kind: PressKind, gear: THREE.Group, r: number): void {
    gear.visible = kind !== "cocalar";
    const hop = Math.sin(r * Math.PI);
    const [x, y, z] = HELD_AT[kind] ?? [0, 0.62, 0.36];
    gear.scale.setScalar(1);
    gear.position.set(x, y + (kind === "editor" || kind === "agent" ? 1.1 : 0.5) * hop, z + 0.55 * r);
    gear.rotation.set(-1.9 * r, 0, 0.8 * r);
  }
}
