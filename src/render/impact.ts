import type * as THREE from "three";
import { clamp, Spring } from "./rig";

// What a blow does to the picture: the camera trembles, your head goes the way you were hit, and when somebody important goes
// down, everything is for a moment a page printed in two inks. From Dragon Arena (src/player/impact.js).

/** An explosion further away than this is not felt. */
const REACH = 34;
/** The page in two inks: how long, how long it takes to give the colours back, and how long at least until the next one. */
const STAMP_SEC = 0.1;
const FADE_SEC = 0.07;
const REST_SEC = 0.6;
/** Alone, time stops for this long with it. */
const HOLD_SEC = 0.08;

export class Impact {
  /** 0 to 1. Felt squared, so small knocks are barely noticed. */
  private shaking = 0;
  /** Up and down, and to one side. */
  private readonly nod = new Spring(300, 21);
  private readonly roll = new Spring(420, 22);
  private time = 0;
  private stampLeft = -1;
  private rest = 0;
  private held = 0;
  private on = true;

  set enabled(on: boolean) {
    this.on = on;
    if (!on) this.reset();
  }

  reset(): void {
    this.shaking = 0;
    for (const s of [this.nod, this.roll]) s.x = s.v = 0;
    this.stampLeft = -1;
    this.held = 0;
  }

  /** Something shook the ground, `far` units away from you. */
  shake(strength: number, far = 0): void {
    if (this.on) this.shaking = Math.min(1, this.shaking + strength * clamp(1 - far / REACH, 0, 1) ** 1.5);
  }

  /** You were hit by something that came along (dx, dz), while looking towards `yaw`. */
  blow(dx: number, dz: number, yaw: number): void {
    if (!this.on) return;
    this.shake(0.3);
    const d = Math.hypot(dx, dz);
    if (d < 0.01) return;
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    // From the front, the head goes back; from the side, over
    this.nod.v -= ((dx * s + dz * c) / d) * 0.62;
    this.roll.v += ((dx * c - dz * s) / d) * 1.05;
  }

  /** Somebody important is down. With `hold`, time stops for a moment too. False if it is too soon after the last one. */
  print(hold: boolean): boolean {
    if (!this.on || this.rest > 0) return false;
    this.rest = REST_SEC;
    this.stampLeft = STAMP_SEC;
    if (hold) this.held = HOLD_SEC;
    return true;
  }

  /** How much of the page is printed in two inks. */
  get stamp(): number {
    return clamp(1 + this.stampLeft / FADE_SEC, 0, 1);
  }

  /** True while time stands still. */
  get holding(): boolean {
    return this.held > 0;
  }

  update(dt: number): void {
    this.time += dt;
    this.held -= dt;
    this.rest -= dt;
    this.stampLeft -= dt;
    this.shaking = Math.max(0, this.shaking - dt * 1.7);
    this.nod.step(dt);
    this.roll.step(dt);
  }

  /** Turns the camera away from where it should be. The caller puts it back. */
  apply(camera: THREE.Camera): void {
    if (!this.on) return;
    const s = this.shaking ** 2;
    const t = this.time;
    const wave = (a: number, b: number): number => (Math.sin(t * 61 + a) + Math.sin(t * 97 + b)) * 0.5;
    camera.rotateX(this.nod.x + wave(0, 2) * s * 0.024);
    camera.rotateY(wave(4, 1) * s * 0.026);
    camera.rotateZ(this.roll.x + wave(1, 5) * s * 0.042);
  }
}
