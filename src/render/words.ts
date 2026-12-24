import * as THREE from "three";
import type { SoundName } from "../game/types";
import { INK } from "./palette";
import { clamp } from "./rig";
import { raisedBy } from "./terrain";

// Words printed over what has just happened, as in a comic strip. From Dragon Arena (src/ui/burst.js and the Words of
// src/player/impact.js), for a street with a hundred people in it: few at a time, above the heads, and never red, because
// red down there means danger.

interface Art {
  /** Points of the star behind the word; 0 for a cloud. */
  points: number;
  back: string;
  dots: string;
  /** Width, in units; how much it grows with the distance, so that it can be read from above too. */
  size: number;
  far: number;
  /** How high above the ground. */
  up: number;
  life: number;
}

const STAR: Art = { points: 15, back: INK.yellow, dots: "#f0a800", size: 2.9, far: 0.17, up: 3.4, life: 0.75 };
const CLOUD: Art = { ...STAR, points: 0, back: INK.paper, dots: INK.wash };
const COLD: Art = { ...STAR, back: "#ffffff", dots: "#9db2f2" };

export const WORDS = {
  "BUM!": STAR,
  "BUF!": { ...CLOUD, size: 3.6 },
  "PLEOSC!": { ...CLOUD, back: "#dfe6fb", dots: "#8fa5ef" },
  "ZDRANG!": { ...COLD, points: 19, size: 3.3 },
  "CLIC!": { ...COLD, points: 9, size: 2.1 },
  "BLIȚ!": { ...COLD, points: 21, size: 2.4 },
  "TROSC!": { ...STAR, points: 11, size: 3.8, far: 0.2, life: 0.9 },
  "POC!": { ...STAR, points: 9, size: 3, far: 0.2 },
  "VRUUM!": { ...CLOUD, size: 3.2 },
  "MOR!": { ...CLOUD, size: 3.2 },
  "TUUUT!": { ...CLOUD, size: 4.2, far: 0.2, life: 1.1 },
  "FÂȘȘȘ!": { ...COLD, size: 3.8, far: 0.2, life: 0.95 },
} as const satisfies Record<string, Art>;
export type Word = keyof typeof WORDS;

/** What each sound looks like in print. Most of them have no word: they happen all the time. */
export const SAID: Partial<Record<SoundName, Word>> = {
  blast: "BUM!",
  splat: "PLEOSC!",
  glass: "ZDRANG!",
  cuffs: "CLIC!",
  flash: "BLIȚ!",
  crash: "TROSC!",
  deskBreaks: "TROSC!",
  ram: "BUF!",
  bucket: "POC!",
  gavel: "POC!",
  rev: "VRUUM!",
  bearRoar: "MOR!",
  horn: "TUUUT!",
  offAir: "FÂȘȘȘ!",
};

/** At most one new word in this many seconds, the same one again after so many, and no more than three on the screen. */
const APART = 0.35;
const AGAIN = 1.5;
const AT_ONCE = 3;
/** Closer to the camera than this, there is no room for a word; and none is wider than this share of its distance. */
const TOO_CLOSE = 3.5;
const WIDEST = 0.21;
/** From how many beaten at once their number is printed. */
export const MANY = 6;

const _at = new THREE.Vector3();

const W = 384;
const H = 264;

/** A word on its star or cloud, in the inks of the menu. The font has to be there. */
function draw(word: string, { points, back, dots }: Art): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  const shape = new Path2D();
  if (points) {
    for (let i = 0; i < points * 2; i++) {
      const a = (i / points) * Math.PI;
      const r = i % 2 ? 0.72 : 0.94 + 0.06 * Math.sin(i * 7);
      const x = W / 2 + Math.cos(a) * r * W * 0.46;
      const y = H / 2 + Math.sin(a) * r * H * 0.45;
      if (i) shape.lineTo(x, y);
      else shape.moveTo(x, y);
    }
    shape.closePath();
  } else {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const x = W / 2 + Math.cos(a) * W * 0.29;
      const y = H / 2 + Math.sin(a) * H * 0.22;
      shape.moveTo(x + 55, y);
      shape.arc(x, y, 55 + 8 * Math.sin(i * 5), 0, Math.PI * 2);
    }
    shape.rect(W * 0.25, H * 0.25, W * 0.5, H * 0.5);
  }
  // The outline first, so that the puffs of a cloud join into one
  c.lineJoin = "round";
  c.fillStyle = c.strokeStyle = INK.navy;
  c.lineWidth = 15;
  c.save();
  c.translate(6, 8);
  c.fill(shape);
  c.stroke(shape);
  c.restore();
  c.stroke(shape);
  c.fillStyle = back;
  c.fill(shape);
  c.save();
  c.clip(shape);
  c.fillStyle = dots;
  // Dots that grow towards the bottom corner
  for (let j = 0; j < 34; j++) {
    for (let i = 0; i < 26; i++) {
      const x = i * 16 + (j % 2) * 8;
      const y = j * 8;
      const r = 8 * Math.max(0, (x / W + (y / H) * 1.6) / 2.6 - 0.28) * 1.25;
      if (r <= 0) continue;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
  c.translate(W / 2, H / 2 + 3);
  c.rotate(-0.09);
  c.font = `900 90px "Anybody"`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const fit = Math.min(1.25, (W * 0.68) / c.measureText(word).width);
  c.scale(fit * 1.05, fit * 1.12);
  c.lineWidth = 15;
  c.strokeStyle = INK.paper;
  c.strokeText(word, 0, 0);
  c.fillStyle = INK.navy;
  c.fillText(word, 0, 0);
  return canvas;
}

interface Shown {
  sprite: THREE.Sprite;
  age: number;
  life: number;
  size: number;
}

/** Decides which words are printed, so that they stay a surprise. Kept apart from the drawing, so it can be tested. */
export class Editor {
  private time = 0;
  private lastAt = -9;
  private readonly said = new Map<string, number>();

  tick(dt: number): void {
    this.time += dt;
  }

  /** `now` is how many words are on the screen; a big one does not have to wait for its turn. */
  prints(word: string, now: number, big = false): boolean {
    if (now >= AT_ONCE && !big) return false;
    if (this.time - this.lastAt < APART && !big) return false;
    if (this.time - (this.said.get(word) ?? -9) < AGAIN) return false;
    this.lastAt = this.time;
    this.said.set(word, this.time);
    return true;
  }
}

export class Words {
  private readonly editor = new Editor();
  private readonly maps = new Map<string, THREE.Texture>();
  private readonly pool: Shown[];
  private ready = false;

  constructor(
    scene: THREE.Scene,
    private readonly renderer: THREE.WebGLRenderer,
  ) {
    this.pool = Array.from({ length: AT_ONCE + 1 }, () => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false }));
      sprite.visible = false;
      sprite.renderOrder = 9;
      scene.add(sprite);
      return { sprite, age: 9, life: 0, size: 1 };
    });
    // Drawn while the menu is open: the first explosion is no time to draw a picture
    void document.fonts.load(`900 90px "Anybody"`).then(() => {
      for (const [word, art] of Object.entries(WORDS)) this.renderer.initTexture(this.texture(word, art));
      this.ready = true;
    });
  }

  private texture(word: string, art: Art): THREE.Texture {
    let map = this.maps.get(word);
    if (!map) {
      map = new THREE.CanvasTexture(draw(word, art));
      map.colorSpace = THREE.SRGBColorSpace;
      this.maps.set(word, map);
    }
    return map;
  }

  /** Something happened at (x, z). */
  say(word: Word, x: number, z: number, camera: THREE.Camera): void {
    const art: Art = WORDS[word];
    this.show(word, art, x, z, camera, art.life > 0.8);
  }

  /** So many went down at once. */
  count(n: number, x: number, z: number, camera: THREE.Camera): void {
    this.show(`×${Math.min(99, n)}`, { ...STAR, points: 17, size: 3 + Math.min(1.6, n * 0.05), up: 4.2, life: 1 }, x, z, camera, true);
  }

  private show(word: string, art: Art, x: number, z: number, camera: THREE.Camera, big: boolean): void {
    if (!this.ready || camera.position.distanceTo(_at.set(x, art.up + raisedBy(x, z), z)) < TOO_CLOSE) return;
    const now = this.pool.filter((w) => w.sprite.visible).length;
    if (!this.editor.prints(word, now, big)) return;
    const w = this.pool.reduce((a, b) => (b.age > a.age ? b : a));
    const { sprite } = w;
    const at = sprite.position.copy(_at);
    // A little towards you, so that it does not cut through whoever it is about
    at.lerp(camera.position, Math.min(0.3, 1 / camera.position.distanceTo(at)));
    const far = camera.position.distanceTo(at);
    const mat = sprite.material;
    if (!mat.map) mat.needsUpdate = true;
    mat.map = this.texture(word, art);
    mat.rotation = (Math.random() - 0.5) * 0.36;
    // Close by, a word as big as a person would hide them all
    Object.assign(w, { age: 0, life: art.life, size: Math.max(Math.min(art.size, far * WIDEST), far * art.far) });
    this.update(0);
  }

  /** They jump off the page, stay for a moment, and fade. */
  update(dt: number): void {
    this.editor.tick(dt);
    for (const w of this.pool) {
      w.age += dt;
      const { sprite, age, life } = w;
      sprite.visible = age < life;
      if (!sprite.visible) continue;
      const k = Math.min(1, age / 0.13) - 1;
      const pop = Math.max(0.05, 1 + 2.7 * k ** 3 + 1.7 * k ** 2);
      sprite.material.opacity = clamp((life - age) / 0.14, 0, 1);
      sprite.scale.set(w.size * pop, (w.size * pop * H) / W, 1);
      sprite.position.y += dt * 0.7;
    }
  }

  clear(): void {
    for (const w of this.pool) {
      w.age = 9;
      w.sprite.visible = false;
    }
  }
}
