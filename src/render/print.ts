import * as THREE from "three";
import { createRunState } from "../game/simulation";
import type { CharacterId, EnemyKind } from "../game/types";
import { Audition } from "./audition";
import { createCharacterRig, updateCharacterRig, type CharacterRig } from "./characterModels";
import { INK } from "./palette";
import { onFlatGround } from "./terrain";

// Printed portraits and icons, brought over from Dragon Arena (src/ui/print.js). A candidate is drawn once in 3D, then a
// second pass prints it: the whole figure in one ink, and dots of the other, larger where it is darker.

export interface PosterLook {
  /** Paper and the rays behind the figure. */
  back: string;
  rays: string;
  /** Ink that fills the figure. */
  figure: string;
}

/** Every candidate campaigns on their own colours. */
export const POSTER_LOOK: Record<CharacterId, PosterLook> = {
  sosoaca: { back: INK.yellow, rays: "#ffe38a", figure: INK.red },
  vadim: { back: INK.red, rays: "#ff6e55", figure: INK.paper },
  basescu: { back: "#8fa8f4", rays: "#a9bdf8", figure: "#ffffff" },
  becali: { back: INK.paper, rays: "#ffe9a0", figure: INK.yellow },
};

/** Whoever hunts them gets a wanted poster. */
const HUNTER_LOOK: PosterLook = { back: "#ffffff", rays: "#eef0fa", figure: "#9db2f2" };

// Poster colours are written exactly as they are, without the colour corrections of the 3D scene
const flat = (hex: string): THREE.Vector3 => {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const HALFTONE = `
  uniform sampler2D src;
  uniform vec2 size, figureAt, inkAt;  // in pixels: size, and how far each ink has slipped
  uniform vec3 back, rays, figure, navy;
  uniform float cell, spin;            // distance between dots; how far the rays have turned
  varying vec2 at;
  const mat2 TURN = mat2( 0.809, 0.588, -0.588, 0.809 ); // the grid of dots is turned by 36 degrees
  void main() {
    vec2 p = at * size, mid = size * vec2( 0.5, 0.42 ), d = p - mid;
    float k = abs( fract( ( atan( d.y, d.x ) + spin ) * 20.0 / 6.28318 ) - 0.5 ), w = 20.0 / 6.28318 / max( length( d ), 1.0 );
    vec3 c = mix( back, rays, smoothstep( 0.25 - w, 0.25 + w, k ) );
    c = mix( c, figure, texture2D( src, ( p - figureAt ) / size ).a );
    vec2 here = p - inkAt, base = floor( TURN * ( here - mid ) / cell );
    float dots = 0.0;
    for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ ) {
      vec2 dot0 = ( base + vec2( float( x ), float( y ) ) + 0.5 ) * cell * TURN + mid; // TURN transposed = turned back
      vec4 s = texture2D( src, dot0 / size );
      if ( s.a < 0.5 ) continue;
      float light = dot( pow( s.rgb / s.a, vec3( 0.4545 ) ), vec3( 0.3, 0.59, 0.11 ) );
      float r = cell * 0.74 * sqrt( max( 0.0, 1.0 - pow( light, 0.9 ) ) );
      if ( r > cell * 0.08 ) dots = max( dots, smoothstep( r + 0.7, r - 0.7, distance( here, dot0 ) ) );
    }
    gl_FragColor = vec4( c * mix( vec3( 1.0 ), navy, dots ), 1.0 );
  }`;

export class Printer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera(24, 1, 0.1, 60);
  private readonly cast = new Map<CharacterId, CharacterRig>();
  private readonly page = new THREE.Scene();
  private readonly mat: THREE.ShaderMaterial;
  private target: THREE.WebGLRenderTarget | null = null;
  private stage: Audition | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    const sun = new THREE.DirectionalLight("#fff4e0", 2.4);
    const rim = new THREE.DirectionalLight("#bcd8ff", 1.4);
    sun.position.set(3, 6, 6);
    rim.position.set(-5, 4, -5);
    this.scene.add(new THREE.HemisphereLight("#e8f4ff", "#8a7f90", 1.6), sun, rim);
    const u = <T>(value: T): THREE.IUniform<T> => ({ value });
    this.mat = new THREE.ShaderMaterial({
      vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
      fragmentShader: HALFTONE,
      uniforms: {
        src: u<THREE.Texture | null>(null),
        size: u(new THREE.Vector2()),
        figureAt: u(new THREE.Vector2()),
        inkAt: u(new THREE.Vector2()),
        back: u(flat(INK.paper)),
        rays: u(flat(INK.paper)),
        figure: u(flat(INK.red)),
        navy: u(flat(INK.navy)),
        cell: u(5),
        spin: u(0),
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    sheet.frustumCulled = false;
    this.page.add(sheet);
  }

  private actor(id: CharacterId): CharacterRig {
    let rig = this.cast.get(id);
    if (!rig) {
      rig = createCharacterRig(id, INK.yellow);
      // stand still, facing the camera, without the ring and shadow that belong to the arena
      const p = createRunState("poster", [{ id: "p", name: "", characterId: id }]).players.p!;
      Object.assign(p, { invulnTimer: 0, x: 0, z: 0, yaw: 0 });
      updateCharacterRig(rig, p, 0);
      rig.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && (m.material as THREE.Material).transparent && (m.material as THREE.MeshBasicMaterial).isMeshBasicMaterial) m.visible = false;
      });
      this.cast.set(id, rig);
    }
    return rig;
  }

  /**
   * Prints a candidate onto `canvas`, at the size it has on the page. `time` makes them sway, `slip` (1 to 0) lets the
   * two inks slide into place.
   */
  portrait(canvas: HTMLCanvasElement, id: CharacterId, time = 0, slip = 0): void {
    const { W, H } = this.fit(canvas);
    const rig = this.actor(id);
    rig.root.rotation.y = 0.32 + Math.sin(time * 0.9) * 0.16;
    rig.rig.position.y = Math.abs(Math.sin(time * 1.9)) * 0.05;
    this.scene.add(rig.root);
    // from the knees up on a tall sheet, closer on a wide one
    const tall = H / W > 1.1;
    this.frame(tall ? 1.38 : 1.5, tall ? 2.35 : 2, tall ? 1.75 : 2.2, W / H);
    this.print(canvas, W, H, POSTER_LOOK[id], time, slip);
    this.scene.remove(rig.root);
  }

  /** Prints somebody from the crowd onto `canvas`, `dt` seconds after the last time: walking, taking aim, striking. */
  hunter(canvas: HTMLCanvasElement, kind: EnemyKind, dt: number): void {
    const { W, H } = this.fit(canvas);
    this.stage ??= new Audition(this.scene);
    this.stage.visible = true;
    const { middle, height, width } = this.stage.show(kind, dt);
    this.frame(middle, height, width, W / H);
    this.print(canvas, W, H, HUNTER_LOOK, this.stage.time * 0.4, 0);
    this.stage.visible = false;
  }

  /** Builds the stage and its shaders while nothing else is going on, so that the first picture does not stop a fight. */
  warmUp(): void {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    this.hunter(canvas, "reporter", 0.1);
  }

  /** The size the picture has on the page, in pixels. */
  private fit(canvas: HTMLCanvasElement): { W: number; H: number } {
    const el = this.renderer.domElement;
    const k = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.isConnected ? canvas.clientWidth : canvas.width / k;
    const cssH = canvas.isConnected ? canvas.clientHeight : canvas.height / k;
    const W = Math.max(8, Math.min(el.width, Math.round(cssW * k)));
    const H = Math.max(8, Math.min(el.height, Math.round(cssH * k)));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    return { W, H };
  }

  /** Puts the camera where `height` by `width` units around `middle` fill the sheet. */
  private frame(middle: number, height: number, width: number, aspect: number): void {
    const far = Math.max(height, width / aspect) / 2 / Math.tan((this.cam.fov * Math.PI) / 360) + 0.6;
    this.cam.aspect = aspect;
    this.cam.position.set(0, middle + 0.25, far);
    this.cam.lookAt(0, middle, 0);
    this.cam.updateProjectionMatrix();
  }

  private print(canvas: HTMLCanvasElement, W: number, H: number, look: PosterLook, time: number, slip: number): void {
    const r = this.renderer;
    const el = r.domElement;
    const scale = Math.max(0.9, H / 420);
    const uni = this.mat.uniforms;
    (uni.size!.value as THREE.Vector2).set(W, H);
    (uni.figureAt!.value as THREE.Vector2).set(-3 - slip * 60, -2 - slip * 18).multiplyScalar(scale);
    (uni.inkAt!.value as THREE.Vector2).set(3 + slip * 75, 2 + slip * 22).multiplyScalar(scale);
    uni.back!.value = flat(look.back);
    uni.rays!.value = flat(look.rays);
    uni.figure!.value = flat(look.figure);
    uni.cell!.value = 3.9 * scale;
    uni.spin!.value = time * 0.08;

    if (this.target?.width !== W || this.target.height !== H) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
    }
    const pr = r.getPixelRatio();
    const alpha = r.getClearAlpha();
    const shadows = r.shadowMap.enabled;
    r.shadowMap.enabled = false;
    r.setRenderTarget(this.target);
    r.setClearAlpha(0);
    onFlatGround(() => r.render(this.scene, this.cam));
    r.setRenderTarget(null);
    r.setClearAlpha(alpha);
    uni.src!.value = this.target.texture;
    r.setViewport(0, 0, (W + 0.01) / pr, (H + 0.01) / pr);
    r.setScissor(0, 0, (W + 0.01) / pr, (H + 0.01) / pr);
    r.setScissorTest(true);
    r.render(this.page, this.cam);
    r.setScissorTest(false);
    r.setViewport(0, 0, el.width / pr, el.height / pr);
    r.shadowMap.enabled = shadows;
    canvas.getContext("2d")?.drawImage(el, 0, el.height - H, W, H, 0, 0, W, H);
  }
}

// ---------- Emoji printed in one ink ----------

const EMOJI = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\uFE0F\u200D)*/gu;
const printed = new Map<string, string>();

/** An emoji in a single ink (navy on light paper, paper on dark), so it looks the same on every computer. */
export function inkEmoji(emoji: string, color: string = INK.navy, size = 96): string {
  const key = emoji + color + size;
  const done = printed.get(key);
  if (done !== undefined) return done;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d", { willReadFrequently: true });
  let url = "";
  if (c) {
    c.font = `${Math.round(size * 0.78)}px serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(emoji, size / 2, size * 0.555);
    const im = c.getImageData(0, 0, size, size);
    const d = im.data;
    const v = parseInt(color.slice(1), 16);
    const onLight = ((v >> 16) + ((v >> 8) & 255) + (v & 255)) / 3 < 128;
    const light = (i: number): number => 0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]!;
    const tones: number[] = [];
    for (let i = 0; i < d.length; i += 16) if (d[i + 3]! > 200) tones.push(light(i));
    // its own shades, stretched from solid to bare, so pale emoji keep their contrast too
    tones.sort((a, b) => a - b);
    const low = tones[Math.floor(tones.length * 0.08)] ?? 0;
    const high = Math.max(low + 40, tones[Math.floor(tones.length * 0.92)] ?? 255);
    for (let i = 0; i < d.length; i += 4) {
      const t = Math.max(0, Math.min(1, (light(i) - low) / (high - low)));
      d[i + 3] = d[i + 3]! * (onLight ? 1 - t * 0.78 : 0.25 + t * 0.75);
      d[i] = v >> 16;
      d[i + 1] = (v >> 8) & 255;
      d[i + 2] = v & 255;
    }
    c.putImageData(im, 0, 0);
    url = canvas.toDataURL();
  }
  printed.set(key, url);
  return url;
}

/** Text with its emoji printed in ink. Built from nodes, so player names stay plain text. */
export function inkNodes(text: string, color: string = INK.navy): (Node | string)[] {
  const out: (Node | string)[] = [];
  let from = 0;
  for (const m of text.matchAll(EMOJI)) {
    if (m.index > from) out.push(text.slice(from, m.index));
    const img = document.createElement("img");
    img.className = "em";
    img.alt = m[0];
    img.src = inkEmoji(m[0], color);
    out.push(img);
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

const shown = new WeakMap<Element, string>();

/** Like textContent, for elements refreshed every frame: does nothing while the text stays the same. */
export function setInk(el: Element, text: string, color: string = INK.navy): void {
  const key = color + text;
  if (shown.get(el) === key) return;
  shown.set(el, key);
  el.replaceChildren(...inkNodes(text, color));
}

/** For markup we write ourselves (never for names typed by players). */
export function inkHtml(html: string, color: string = INK.navy): string {
  return html.replace(EMOJI, (e) => `<img class="em" alt="${e}" src="${inkEmoji(e, color)}">`);
}
