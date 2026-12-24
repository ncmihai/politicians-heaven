import * as THREE from "three";
import { chargeReach } from "../game/bosses";
import { bucketPrice } from "../game/crowd";
import { playerStats } from "../game/items";
import { CHARACTERS } from "../game/characters";
import { BAIE_NEAR, BARICADA_SHOVE_RADIUS } from "../game/platforms";
import { CONFERENCE_RADIUS, isTeleporterSealed } from "../game/simulation";
import { SCUT_RADIUS_MULT, hasSynergy } from "../game/synergies";
import type { GroundZoneKind, PlatformId, PlayerState, ProjectileKind, RunState, SimEvent } from "../game/types";
import { Debris, type DebrisKind } from "./debris";
import { SHARED_GEO, SHARED_MAT, figure } from "./materials";
import { INK, isDanger } from "./palette";
import { setInk } from "./print";
import { TERRAIN_PARS, terrainUniform } from "./terrain";

const PROJ_MAT: Record<ProjectileKind, THREE.Material> = {
  nerf: new THREE.MeshBasicMaterial({ color: "#ffcf4d" }),
  muzzle: figure("#3b281c", { emissive: "#5c3b24", emissiveIntensity: 0.25 }),
  nokia: figure("#181c24", { emissive: "#48f5c2", emissiveIntensity: 0.35 }),
  whiskey: figure("#e08b28", { emissive: "#ffbe55", emissiveIntensity: 0.45 }),
  cross: figure("#ffd94a", { emissive: "#fff099", emissiveIntensity: 0.7 }),
  coin: figure("#ffd700", { emissive: "#ffaa00", emissiveIntensity: 0.75 }),
  butterfly: new THREE.MeshBasicMaterial({ color: "#e09eff" }),
  plic: figure("#f7f0d4", { emissive: "#78e06c", emissiveIntensity: 0.45 }),
  ordonanta: figure("#fff5dc", { emissive: "#ffd166", emissiveIntensity: 0.35 }),
};

const NOKIA_SCREEN_MAT = figure("#6effc8", { emissive: "#28d994", emissiveIntensity: 0.75 });
const WHISKEY_ICE_MAT = figure("#b5f0ff", { emissive: "#6be0ff", emissiveIntensity: 0.35 });
const MUZZLE_BAR_MAT = figure("#d9cdb4");
const BRIEFCASE_BODY_MAT = figure("#2a1e30");
const BRIEFCASE_GOLD_MAT = figure("#ffd45c", { emissive: "#d9921e", emissiveIntensity: 0.5 });
const SARMA_POT_MAT = figure("#b55635", { emissive: "#ff8c42", emissiveIntensity: 0.3 });

/** See-through ink on the ground. Yours stay thin and blue, so the red of a warning is never lost under them. */
function wash(color: string, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
}

const SARMA_RING_MAT = wash(INK.blue, 0.45);
const CORUPTIA_DISC_MAT = wash(INK.blue, 0.07);
const CORUPTIA_RING_MAT = wash(INK.blue, 0.5);
const CORUPTIA_PUFF_MAT = wash(INK.navy, 0.28);

const ZONE_INK: Record<Exclude<GroundZoneKind, "temporal">, { disc: THREE.MeshBasicMaterial; ring: THREE.MeshBasicMaterial }> = {
  whiskey: { disc: wash(INK.blue, 0.14), ring: wash(INK.blue, 0.6) },
  holy: { disc: wash(INK.yellow, 0.3), ring: wash("#e0a800", 0.7) },
  toxic: { disc: wash(INK.navy, 0.13), ring: wash(INK.navy, 0.5) },
  trail: { disc: wash(INK.yellow, 0.42), ring: wash(INK.blue, 0.3) },
};

/**
 * Danger on the ground: red dots that swell as the hit comes closer, inside a solid rim. The only red ink on the floor.
 * `fill` runs from 0 (just announced) to 1 (hits now). A circle of `radius`, or with `lane` a strip of that half size.
 */
function dangerMaterial(lane?: { halfWidth: number; halfLength: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: lane ? { LANE: "" } : {},
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      fill: { value: 0 },
      radius: { value: 1 },
      size: { value: new THREE.Vector2(lane?.halfWidth ?? 1, lane?.halfLength ?? 1) },
      ink: { value: new THREE.Color(INK.red) },
      terrain: terrainUniform,
    },
    vertexShader: `
      ${TERRAIN_PARS}
      varying vec2 at; varying vec3 world;
      void main() {
        at = position.xy;
        world = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
        world.y += lifted( world.xz );
        gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
      }`,
    fragmentShader: `
      uniform float fill, radius; uniform vec2 size; uniform vec3 ink; varying vec2 at; varying vec3 world;
      void main() {
        #ifdef LANE
          vec2 edge = ( 1.0 - abs( at ) ) * size; // units left to the sides and to the ends
          float d = 1.0 - min( edge.x, edge.y ), w = fwidth( d ), rim = 0.22;
        #else
          float d = length( at ), w = fwidth( d ), rim = 0.22 / radius;
        #endif
        vec2 q = world.xz * mat2( 0.7071, 0.7071, - 0.7071, 0.7071 ) / 0.42;
        float dots = length( fract( q ) - 0.5 ), px = fwidth( q.x ) * 0.8, r = 0.2 + 0.36 * fill;
        float a = max( 0.2, 0.85 * ( 1.0 - smoothstep( r - px, r + px, dots ) ) );
        a = mix( a, 1.0, smoothstep( 1.0 - rim - w, 1.0 - rim + w, d ) ) * ( 1.0 - smoothstep( 1.0 - w, 1.0, d ) );
        gl_FragColor = vec4( ink, a );
        #include <colorspace_fragment>
      }`,
  });
}

/** Warnings are drawn after every effect of yours. */
const DANGER_ORDER = 6;
/** The shader cuts the shape out of a plain square, so big circles stay round. */
const DANGER_GEO = new THREE.PlaneGeometry(2, 2, 8, 8);

/** A strip of danger that is there for longer than one attack: the railway before a train. */
export function dangerStrip(): { mesh: THREE.Mesh; place: (x: number, z: number, yaw: number, halfWidth: number, halfLength: number, fill: number) => void } {
  const mat = dangerMaterial({ halfWidth: 1, halfLength: 1 });
  const mesh = new THREE.Mesh(DANGER_GEO, mat);
  mesh.rotation.order = "YXZ";
  mesh.renderOrder = DANGER_ORDER;
  mesh.visible = false;
  return {
    mesh,
    place: (x, z, yaw, halfWidth, halfLength, fill) => {
      mesh.position.set(x, 0.3, z);
      mesh.rotation.set(-Math.PI / 2, yaw, 0);
      mesh.scale.set(halfWidth, halfLength, 1);
      (mat.uniforms.size!.value as THREE.Vector2).set(halfWidth, halfLength);
      mat.uniforms.fill!.value = fill;
    },
  };
}

const DANGER_ORB_MAT = new THREE.MeshBasicMaterial({ color: INK.red });
const DROP_XP_MAT = new THREE.MeshBasicMaterial({ color: "#5f7ef0" });
const DROP_GOLD_MAT = new THREE.MeshBasicMaterial({ color: INK.yellow });
const DROP_HEAL_MAT = new THREE.MeshBasicMaterial({ color: "#ffffff" });
const TORNADO_MAT = wash(INK.blue, 0.5);

/** Raises ground markings above the thickest floor tile (see also the reticle and Teleporter ring). */
export const GROUND_FX_LIFT = 0.2;

/** Lectern with a bank of press microphones, inside the ring the team has to hold. */
function buildConference(): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    g.add(m);
    return m;
  };
  add(SHARED_GEO.box, figure("#6b4428"), 0, 0.6, 0, 1.3, 1.2, 0.7);
  add(SHARED_GEO.box, SHARED_MAT.goldTrim, 0, 1.24, 0, 1.5, 0.1, 0.9);
  for (let i = -2; i <= 2; i++) {
    add(SHARED_GEO.cylinder8, SHARED_MAT.dark, i * 0.24, 1.5, 0.1, 0.04, 0.5, 0.04);
    add(SHARED_GEO.box, figure(["#e23b3b", "#3d85c6", "#f2c14e", "#4ca973", "#c77dff"][i + 2]!), i * 0.24, 1.78, 0.1, 0.16, 0.16, 0.16);
  }
  const ring = add(SHARED_GEO.thinRing, ZONE_INK.holy.ring, 0, 0.12, 0, CONFERENCE_RADIUS, CONFERENCE_RADIUS, 1);
  ring.rotation.x = -Math.PI / 2;
  const disc = add(SHARED_GEO.shadowDisc, ZONE_INK.holy.disc, 0, 0.1, 0, CONFERENCE_RADIUS, CONFERENCE_RADIUS, 1);
  disc.rotation.x = -Math.PI / 2;
  g.visible = false;
  return g;
}

interface Shockwave {
  mesh: THREE.Mesh;
  strength: number;
  age: number;
  duration: number;
  maxRadius: number;
}

/** A bolt of lightning cut out of paper: a zigzag from the sky, white inside its ink, twice, crosswise, to be seen from any side. */
function bolt(seed: number): THREE.BufferGeometry {
  const steps = 7;
  const tall = 13;
  const path = Array.from({ length: steps + 1 }, (_, i) => ({ x: i === 0 ? 0 : (i % 2 ? 0.5 : -0.5) * (0.6 + 0.5 * Math.sin(seed * 9 + i * 2.3)), y: (tall * i) / steps }));
  const at: number[] = [];
  const colors: number[] = [];
  for (const cross of [0, 1]) {
    for (const [width, out, shade] of [[0.24, 0, [1, 1, 1]], [0.08, 0.012, [22, 22, 22]]] as const) {
      const side = (i: number, s: number): [number, number, number] => {
        const { x, y } = path[i]!;
        // A point where it strikes
        const off = x + s * width * (i === 0 ? 0.15 : 1);
        return cross ? [out, y, off] : [off, y, out];
      };
      for (let i = 0; i < steps; i++) {
        for (const v of [side(i, -1), side(i, 1), side(i + 1, 1), side(i, -1), side(i + 1, 1), side(i + 1, -1)]) at.push(...v);
        for (let k = 0; k < 6; k++) colors.push(...shade);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}
const BOLTS = [bolt(1), bolt(2), bolt(3)];

interface SkyBeam {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
}

interface ConeSlash {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
}

/** What a platform looks like around its player: a reach ring, plus a wall of sandbags that rises for Baricada. */
interface PlatformVisual {
  platform: PlatformId;
  root: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  wall: THREE.Group | null;
}

/** Radius and opacity of the ring: how far the platform reaches, brighter when it is working. */
function platformRing(state: RunState, p: PlayerState): [number, number] {
  switch (p.platform) {
    case "baricada":
      return [BARICADA_SHOVE_RADIUS, 0.08 + 0.5 * p.platformMeter];
    case "baie":
      return [BAIE_NEAR + 0.7, 0.6];
    case "tribun":
      // Băsescu throws his Special, so a circle around him would mislead
      if (CHARACTERS[p.characterId].special.kind === "whiskey") return [1.2, p.megaphoneCooldown <= 0.05 ? 0.8 : 0.15];
      return [playerStats(state, p).specialRadius, p.megaphoneCooldown <= 0.05 ? 0.65 : 0.12];
    default:
      return [1.1, 0.75 * p.platformMeter];
  }
}

const SANDBAG_MAT = figure("#b99a63");

function buildPlatformVisual(platform: PlatformId): PlatformVisual {
  const root = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: INK.navy,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(SHARED_GEO.thinRing, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.11;
  root.add(ring);
  let wall: THREE.Group | null = null;
  if (platform === "baricada") {
    wall = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const ang = (i * Math.PI * 2) / 9;
      const bag = new THREE.Mesh(SHARED_GEO.box, SANDBAG_MAT);
      bag.position.set(Math.cos(ang) * 1.5, 0.35, Math.sin(ang) * 1.5);
      bag.scale.set(0.42, 0.7, 0.9);
      bag.rotation.y = -ang;
      wall.add(bag);
    }
    root.add(wall);
  }
  return { platform, root, ring, ringMat, wall };
}

interface MortarVisual {
  pot: THREE.Mesh;
  ring: THREE.Mesh;
}

interface FireballVisual {
  mark: THREE.Mesh;
  orb: THREE.Mesh;
}

interface SweepBeamVisual {
  root: THREE.Group;
  arms: THREE.Mesh[];
  mat: THREE.MeshBasicMaterial;
}

interface DamagePopup {
  el: HTMLDivElement;
  /** Damage added up so far, and where; 0 for heals and hits you take, which never add up. */
  sum: number;
  baseX: number;
  baseZ: number;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  active: boolean;
}

/**
 * Renders projectiles, orbiting tornadoes, parabolic fireballs + ground telegraphs,
 * expanding shockwaves, hit particles, magnetic XP/gold crystals, and pooled damage popups.
 */
export class VfxRenderer {
  private readonly group = new THREE.Group();
  private readonly projMeshes = new Map<number, THREE.Object3D>();
  private readonly dropMeshes = new Map<number, THREE.Mesh>();
  private readonly tornadoMeshes = new Map<number, THREE.Group>();
  private readonly briefcaseMeshes = new Map<number, THREE.Group>();
  private readonly mortarVisuals = new Map<number, MortarVisual>();
  private readonly coruptiaAuras = new Map<string, THREE.Group>();
  private readonly platformVisuals = new Map<string, PlatformVisual>();
  private readonly groundZoneVisuals = new Map<number, THREE.Group>();
  private readonly fireballVisuals = new Map<number, FireballVisual>();
  private readonly sweepBeamVisuals = new Map<number, SweepBeamVisual>();
  private readonly laneVisuals = new Map<number, { mesh: THREE.Mesh; total: number }>();
  private readonly shockwaves: Shockwave[] = [];
  private readonly beams: SkyBeam[] = [];
  private readonly cones: ConeSlash[] = [];
  private readonly debris: Debris;
  private readonly popupContainer: HTMLDivElement;
  private readonly popups: DamagePopup[] = [];
  private popupCursor = 0;
  /** What the voters with buckets ask for. */
  private readonly prices: HTMLDivElement[] = [];
  private readonly conference = buildConference();

  constructor(scene: THREE.Scene, hudRoot: HTMLElement) {
    // Plaza tiles are up to 0.225 thick: without this lift every warning circle at the Teleporter is buried under them
    this.group.position.y = GROUND_FX_LIFT;
    this.debris = new Debris(this.group);
    scene.add(this.group);
    scene.add(this.conference);

    this.popupContainer = document.createElement("div");
    this.popupContainer.className = "ph-popups";
    hudRoot.appendChild(this.popupContainer);

    for (let i = 0; i < 36; i++) {
      const el = document.createElement("div");
      el.className = "ph-dmg";
      el.style.display = "none";
      this.popupContainer.appendChild(el);
      this.popups.push({ el, sum: 0, baseX: 0, baseZ: 0, x: 0, y: 0, z: 0, age: 0, life: 0.65, active: false });
    }
  }

  /** Over the head of whoever comes with a bucket: how much of your gold will do. */
  showPrices(state: RunState, me: PlayerState | undefined, toScreen: (x: number, y: number, z: number) => { x: number; y: number; inFront: boolean }): void {
    const asking = me?.status === "alive" ? state.enemies.filter((e) => e.kind === "voter" && e.hp > 0 && !e.convincedTimer && Math.hypot(e.x - me.x, e.z - me.z) < 16) : [];
    for (let i = this.prices.length; i < asking.length; i++) {
      const el = document.createElement("div");
      el.className = "ph-price";
      this.popupContainer.appendChild(el);
      this.prices.push(el);
    }
    this.prices.forEach((el, i) => {
      const e = asking[i];
      const at = e && toScreen(e.x, 2.35 * e.scale, e.z);
      el.style.display = at?.inFront ? "block" : "none";
      if (!at?.inFront || !me) return;
      const price = bucketPrice(me.gold);
      setInk(el, `💰 ${price}`);
      el.classList.toggle("ph-price--broke", me.gold < price);
      el.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, -100%)`;
    });
  }

  private spawnShockwave(x: number, z: number, radius: number, color: string): void {
    const danger = isDanger(color);
    const mesh = new THREE.Mesh(danger ? SHARED_GEO.ring : SHARED_GEO.thinRing, wash(danger ? INK.red : INK.navy, 0));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.14, z);
    mesh.scale.setScalar(0.5);
    if (danger) mesh.renderOrder = DANGER_ORDER;
    this.group.add(mesh);
    this.shockwaves.push({ mesh, age: 0, duration: 0.42, maxRadius: radius, strength: danger ? 0.9 : 0.55 });
  }

  /** Something flies off at (x, z). */
  scatter(kind: DebrisKind, x: number, z: number, count: number, color?: string, scale = 1, y = 0.9): void {
    this.debris.burst(kind, x, z, count, color, scale, y);
  }

  private spawnPopup(x: number, z: number, amount: number, crit?: boolean, playerHit?: boolean, heal?: boolean): void {
    if (!heal && !playerHit) {
      const same = this.popups.find((o) => o.active && o.sum > 0 && o.age < 0.28 && Math.abs(o.baseX - x) < 0.9 && Math.abs(o.baseZ - z) < 0.9);
      if (same) {
        same.sum += amount;
        same.el.textContent = String(same.sum);
        if (crit) same.el.className = "ph-dmg ph-dmg--crit";
        return;
      }
    }
    const p = this.popups[this.popupCursor % this.popups.length]!;
    this.popupCursor += 1;
    p.sum = heal || playerHit ? 0 : amount;
    p.baseX = x;
    p.baseZ = z;
    p.x = x + (Math.random() - 0.5) * 0.7;
    p.y = 2.1;
    p.z = z + (Math.random() - 0.5) * 0.7;
    p.age = 0;
    p.life = 0.62;
    p.active = true;
    p.el.textContent = heal ? `+${amount}` : playerHit ? `-${amount}` : String(amount);
    p.el.className = heal
      ? "ph-dmg ph-dmg--heal"
      : playerHit
        ? "ph-dmg ph-dmg--player"
        : crit
          ? "ph-dmg ph-dmg--crit"
          : "ph-dmg";
    p.el.style.display = "block";
  }

  private spawnBeam(x: number, z: number, color: string): void {
    const mesh = new THREE.Mesh(BOLTS[Math.floor(Math.random() * BOLTS.length)]!, new THREE.MeshBasicMaterial({ color: isDanger(color) ? INK.red : INK.blue, vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false }));
    mesh.position.set(x, 0, z);
    mesh.rotation.y = Math.random() * Math.PI;
    this.group.add(mesh);
    this.beams.push({ mesh, age: 0, duration: 0.26 });
  }

  private spawnCone(x: number, z: number, yaw: number, angleRad: number, radius: number): void {
    const geo = new THREE.CircleGeometry(radius, 18, -angleRad * 0.5, angleRad);
    const m = new THREE.Mesh(geo, wash(INK.blue, 0.3));
    m.rotation.order = "YXZ";
    m.rotation.x = -Math.PI / 2;
    // CircleGeometry 0-angle lies along +X; rotate around Y so center aligns with +Z-based yaw = atan2(dx, dz)
    m.rotation.y = yaw - Math.PI / 2;
    m.position.set(x, 0.16, z);
    this.group.add(m);
    this.cones.push({ mesh: m, age: 0, duration: 0.35 });
  }

  consumeEvents(events: readonly SimEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      if (ev.kind === "shockwave") this.spawnShockwave(ev.x, ev.z, ev.radius, ev.color);
      else if (ev.kind === "cone") this.spawnCone(ev.x, ev.z, ev.yaw, ev.angleRad, ev.radius);
      else if (ev.kind === "beam") this.spawnBeam(ev.x, ev.z, ev.color);
      else if (ev.kind === "burst") this.debris.burst("spark", ev.x, ev.z, ev.count, ev.color, ev.scale);
      else if (ev.kind === "damageNumber") this.spawnPopup(ev.x, ev.z, ev.amount, ev.crit, ev.playerHit, ev.heal);
    }
  }

  sync(
    state: RunState,
    dt: number,
    elapsed: number,
    worldToScreen: (x: number, y: number, z: number) => { x: number; y: number; inFront: boolean },
  ): void {
    // 0. Press conference spot, while it is still the objective
    const tp = state.teleporter;
    this.conference.visible = tp.chosen && tp.objective === "conference" && !tp.activated && isTeleporterSealed(tp);
    if (this.conference.visible) this.conference.position.set(tp.objX, 0, tp.objZ);

    // 1. Projectiles
    const liveProj = new Set<number>();
    for (const p of state.projectiles) {
      liveProj.add(p.id);
      let mesh = this.projMeshes.get(p.id);
      if (!mesh) {
        if (p.kind === "nokia") {
          const g = new THREE.Group();
          const phone = new THREE.Mesh(SHARED_GEO.box, PROJ_MAT.nokia);
          phone.scale.set(0.28, 0.14, 0.5);
          const screen = new THREE.Mesh(SHARED_GEO.box, NOKIA_SCREEN_MAT);
          screen.position.set(0, 0.08, 0.09);
          screen.scale.set(0.18, 0.02, 0.16);
          g.add(phone, screen);
          mesh = g;
        } else if (p.kind === "whiskey") {
          const g = new THREE.Group();
          const glass = new THREE.Mesh(SHARED_GEO.cylinder8, PROJ_MAT.whiskey);
          glass.scale.set(0.2, 0.34, 0.2);
          const ice = new THREE.Mesh(SHARED_GEO.box, WHISKEY_ICE_MAT);
          ice.position.set(0, 0.12, 0);
          ice.scale.set(0.16, 0.14, 0.16);
          g.add(glass, ice);
          mesh = g;
        } else if (p.kind === "cross") {
          const g = new THREE.Group();
          const vBar = new THREE.Mesh(SHARED_GEO.box, PROJ_MAT.cross);
          vBar.scale.set(0.12, 0.12, 0.58);
          const hBar = new THREE.Mesh(SHARED_GEO.box, PROJ_MAT.cross);
          hBar.position.set(0, 0, 0.1);
          hBar.scale.set(0.4, 0.12, 0.12);
          g.add(vBar, hBar);
          mesh = g;
        } else if (p.kind === "muzzle") {
          const g = new THREE.Group();
          const cup = new THREE.Mesh(SHARED_GEO.cylinder8, PROJ_MAT.muzzle);
          cup.scale.set(0.26, 0.2, 0.26);
          const strap = new THREE.Mesh(SHARED_GEO.box, MUZZLE_BAR_MAT);
          strap.scale.set(0.44, 0.08, 0.12);
          g.add(cup, strap);
          mesh = g;
        } else {
          const geo = p.kind === "coin" ? SHARED_GEO.cylinder8 : p.kind === "butterfly" ? SHARED_GEO.octa : SHARED_GEO.box;
          mesh = new THREE.Mesh(geo, PROJ_MAT[p.kind]);
        }
        this.group.add(mesh);
        this.projMeshes.set(p.id, mesh);
      }
      mesh.position.set(p.x, p.kind === "butterfly" ? 1.45 + Math.sin(elapsed * 16 + p.id) * 0.25 : 1.05, p.z);
      if (p.kind === "nerf") {
        mesh.scale.set(0.18, 0.18, 0.78);
        mesh.rotation.y = Math.atan2(p.vx, p.vz);
      } else if (p.kind === "nokia") {
        mesh.rotation.set(elapsed * 14, elapsed * 18 + p.id, 0);
      } else if (p.kind === "whiskey") {
        mesh.rotation.set(elapsed * 12, Math.atan2(p.vx, p.vz), elapsed * 7);
      } else if (p.kind === "cross") {
        mesh.rotation.set(0, Math.atan2(p.vx, p.vz), elapsed * 10);
      } else if (p.kind === "muzzle") {
        mesh.rotation.set(elapsed * 11, elapsed * 15 + p.id, 0);
      } else if (p.kind === "coin") {
        mesh.scale.set(0.32, 0.08, 0.32);
        mesh.rotation.z = Math.PI / 2;
        mesh.rotation.y = elapsed * 12;
      } else if (p.kind === "plic") {
        // Thick glowing envelope flying flat along cursor direction
        mesh.scale.set(0.75, 0.14, 0.52);
        mesh.rotation.y = Math.atan2(p.vx, p.vz);
      } else if (p.kind === "ordonanta") {
        // Spinning Official Gazette sheet
        mesh.scale.set(0.68, 0.07, 0.86);
        mesh.rotation.y = elapsed * 14 + p.id;
      } else {
        mesh.scale.set(0.36, 0.18, 0.36);
        mesh.rotation.y = Math.atan2(p.vx, p.vz);
      }
    }
    for (const [id, mesh] of this.projMeshes) {
      if (!liveProj.has(id)) {
        this.group.remove(mesh);
        this.projMeshes.delete(id);
      }
    }

    // 2. XP, gold & heal drops
    const liveDrops = new Set<number>();
    for (const d of state.drops) {
      liveDrops.add(d.id);
      let mesh = this.dropMeshes.get(d.id);
      if (!mesh) {
        const mat = d.kind === "xp" ? DROP_XP_MAT : d.kind === "heal" ? DROP_HEAL_MAT : DROP_GOLD_MAT;
        mesh = new THREE.Mesh(SHARED_GEO.octa, mat);
        this.group.add(mesh);
        this.dropMeshes.set(d.id, mesh);
      }
      mesh.position.set(d.x, 0.55 + Math.sin(elapsed * 5 + d.id) * 0.16, d.z);
      const s = d.kind === "heal" ? 0.34 : d.value >= 30 ? 0.34 : 0.24;
      mesh.scale.set(s, s * 1.35, s);
      mesh.rotation.y = elapsed * 3.5 + d.id;
    }
    for (const [id, mesh] of this.dropMeshes) {
      if (!liveDrops.has(id)) {
        this.group.remove(mesh);
        this.dropMeshes.delete(id);
      }
    }

    // 3. Orbiting tornadoes
    const liveTorn = new Set<number>();
    for (const t of state.tornadoes) {
      liveTorn.add(t.id);
      let g = this.tornadoMeshes.get(t.id);
      if (!g) {
        g = new THREE.Group();
        for (let r = 0; r < 3; r++) {
          const ring = new THREE.Mesh(SHARED_GEO.torus, TORNADO_MAT);
          ring.rotation.x = Math.PI / 2;
          ring.position.y = 0.5 + r * 0.85;
          ring.scale.set(0.5 + r * 0.32, 0.5 + r * 0.32, 0.22);
          g.add(ring);
        }
        this.group.add(g);
        this.tornadoMeshes.set(t.id, g);
      }
      g.position.set(t.x, 0, t.z);
      g.rotation.y = elapsed * 9 + t.id;
    }
    for (const [id, g] of this.tornadoMeshes) {
      if (!liveTorn.has(id)) {
        this.group.remove(g);
        this.tornadoMeshes.delete(id);
      }
    }

    // 3b. Orbiting diplomatic briefcases (Valiza cu Bani)
    const liveCases = new Set<number>();
    for (const b of state.briefcases) {
      liveCases.add(b.id);
      let g = this.briefcaseMeshes.get(b.id);
      if (!g) {
        g = new THREE.Group();
        const body = new THREE.Mesh(SHARED_GEO.box, BRIEFCASE_BODY_MAT);
        body.scale.set(0.78, 0.56, 0.28);
        const clasp = new THREE.Mesh(SHARED_GEO.box, BRIEFCASE_GOLD_MAT);
        clasp.position.set(0, 0.06, 0.16);
        clasp.scale.set(0.22, 0.12, 0.06);
        const handle = new THREE.Mesh(SHARED_GEO.box, BRIEFCASE_GOLD_MAT);
        handle.position.set(0, 0.34, 0);
        handle.scale.set(0.34, 0.1, 0.08);
        g.add(body, clasp, handle);
        this.group.add(g);
        this.briefcaseMeshes.set(b.id, g);
      }
      g.position.set(b.x, 1.05 + Math.sin(elapsed * 7 + b.id) * 0.12, b.z);
      g.rotation.y = -b.angle + Math.PI / 2;
    }
    for (const [id, g] of this.briefcaseMeshes) {
      if (!liveCases.has(id)) {
        this.group.remove(g);
        this.briefcaseMeshes.delete(id);
      }
    }

    // 3c. Player parabolic mortars (Sarma de Protocol)
    const liveMortars = new Set<number>();
    for (const m of state.mortars) {
      liveMortars.add(m.id);
      let vis = this.mortarVisuals.get(m.id);
      if (!vis) {
        const isWhiskey = m.kind === "whiskey";
        const pot = new THREE.Mesh(isWhiskey ? SHARED_GEO.cylinder8 : SHARED_GEO.sphereLow, isWhiskey ? PROJ_MAT.whiskey : SARMA_POT_MAT);
        pot.scale.set(isWhiskey ? 0.42 : 0.46, isWhiskey ? 0.62 : 0.38, isWhiskey ? 0.42 : 0.46);
        const ring = new THREE.Mesh(SHARED_GEO.thinRing, SARMA_RING_MAT);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(m.targetX, 0.09, m.targetZ);
        ring.scale.setScalar(m.radius);
        this.group.add(pot, ring);
        vis = { pot, ring };
        this.mortarVisuals.set(m.id, vis);
      }
      const ft = Math.min(1, m.elapsed / Math.max(0.05, m.flightDuration));
      const px = m.startX + (m.targetX - m.startX) * ft;
      const pz = m.startZ + (m.targetZ - m.startZ) * ft;
      const py = 1.2 + Math.sin(ft * Math.PI) * 6.0;
      vis.pot.position.set(px, py, pz);
      vis.pot.rotation.x = elapsed * 8;
      vis.pot.rotation.z = elapsed * 5;
    }
    for (const [id, vis] of this.mortarVisuals) {
      if (!liveMortars.has(id)) {
        this.group.remove(vis.pot, vis.ring);
        this.mortarVisuals.delete(id);
      }
    }

    // 3d. Corupția garlic-style toxic cloud aura around players holding stacks
    const liveAuras = new Set<string>();
    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p || p.status !== "alive" || (p.items.coruptia ?? 0) <= 0) continue;
      liveAuras.add(pid);
      const stats = playerStats(state, p);
      const auraR = hasSynergy(p.synergies, "scutul_privilegiatilor") ? stats.coruptiaRadius * SCUT_RADIUS_MULT : stats.coruptiaRadius;
      let g = this.coruptiaAuras.get(pid);
      if (!g) {
        g = new THREE.Group();
        const disc = new THREE.Mesh(SHARED_GEO.shadowDisc, CORUPTIA_DISC_MAT);
        disc.rotation.x = -Math.PI / 2;
        disc.position.y = 0.06;
        const ring = new THREE.Mesh(SHARED_GEO.thinRing, CORUPTIA_RING_MAT);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.075;
        g.add(disc, ring);
        for (let k = 0; k < 6; k++) {
          const ang = (k * Math.PI * 2) / 6;
          const puff = new THREE.Mesh(SHARED_GEO.sphereLow, CORUPTIA_PUFF_MAT);
          puff.position.set(Math.cos(ang) * 0.72, 0.45, Math.sin(ang) * 0.72);
          puff.scale.set(0.24, 0.16, 0.24);
          g.add(puff);
        }
        this.group.add(g);
        this.coruptiaAuras.set(pid, g);
      }
      const pulse = 1 + Math.sin(elapsed * 5.2) * 0.035;
      g.position.set(p.x, 0, p.z);
      g.scale.set(auraR * pulse, 1, auraR * pulse);
      g.rotation.y = elapsed * 0.85;
    }
    for (const [pid, g] of this.coruptiaAuras) {
      if (!liveAuras.has(pid)) {
        this.group.remove(g);
        this.coruptiaAuras.delete(pid);
      }
    }

    // 3d-bis. Platform style around each player
    for (const pid of state.playerOrder) {
      const p = state.players[pid];
      if (!p?.platform || p.status !== "alive") continue;
      let vis = this.platformVisuals.get(pid);
      if (!vis || vis.platform !== p.platform) {
        if (vis) this.removePlatformVisual(pid, vis);
        vis = buildPlatformVisual(p.platform);
        this.group.add(vis.root);
        this.platformVisuals.set(pid, vis);
      }
      vis.root.position.set(p.x, 0, p.z);
      const [radius, opacity] = platformRing(state, p);
      vis.ring.scale.setScalar(radius);
      vis.ringMat.opacity = opacity;
      if (vis.wall) {
        vis.wall.visible = p.platformMeter > 0.05;
        vis.wall.scale.y = Math.max(0.05, p.platformMeter);
      }
    }
    for (const [pid, vis] of this.platformVisuals) {
      const p = state.players[pid];
      if (!p?.platform || p.status !== "alive") this.removePlatformVisual(pid, vis);
    }

    // 3e. Persistent ground zones (whiskey puddle, holy consecration, toxic Duo cloud)
    const liveZones = new Set<number>();
    for (const z of state.groundZones) {
      liveZones.add(z.id);
      let g = this.groundZoneVisuals.get(z.id);
      if (!g) {
        g = new THREE.Group();
        if (z.kind === "temporal") {
          const mat = dangerMaterial();
          mat.uniforms.radius!.value = z.radius;
          mat.uniforms.fill!.value = 0.35;
          const mark = new THREE.Mesh(DANGER_GEO, mat);
          mark.rotation.x = -Math.PI / 2;
          mark.position.y = 0.07;
          mark.renderOrder = DANGER_ORDER;
          g.add(mark);
        } else {
          const mats = ZONE_INK[z.kind];
          const disc = new THREE.Mesh(SHARED_GEO.shadowDisc, mats.disc);
          disc.rotation.x = -Math.PI / 2;
          disc.position.y = 0.065;
          const ring = new THREE.Mesh(SHARED_GEO.thinRing, mats.ring);
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.08;
          g.add(disc, ring);
        }
        this.group.add(g);
        this.groundZoneVisuals.set(z.id, g);
      }
      const fadeScale = z.remaining < 0.4 ? Math.max(0.2, z.remaining / 0.4) : 1;
      const pulse = 1 + Math.sin(elapsed * 6 + z.id) * 0.03;
      g.position.set(z.x, 0, z.z);
      g.scale.set(z.radius * pulse * fadeScale, 1, z.radius * pulse * fadeScale);
    }
    for (const [id, g] of this.groundZoneVisuals) {
      if (!liveZones.has(id)) {
        this.group.remove(g);
        this.groundZoneVisuals.delete(id);
      }
    }

    // 4. Enemy parabolic fireballs + glowing red ground telegraph rings
    const liveFb = new Set<number>();
    for (const fb of state.fireballs) {
      liveFb.add(fb.id);
      let vis = this.fireballVisuals.get(fb.id);
      if (!vis) {
        const mark = new THREE.Mesh(DANGER_GEO, dangerMaterial());
        mark.rotation.x = -Math.PI / 2;
        mark.position.set(fb.targetX, 0.09, fb.targetZ);
        mark.scale.setScalar(fb.radius);
        mark.renderOrder = DANGER_ORDER;
        (mark.material as THREE.ShaderMaterial).uniforms.radius!.value = fb.radius;

        const orb = new THREE.Mesh(SHARED_GEO.sphereLow, DANGER_ORB_MAT);
        orb.scale.setScalar(fb.fromBoss ? 0.52 : 0.36);
        orb.visible = false;

        this.group.add(mark, orb);
        vis = { mark, orb };
        this.fireballVisuals.set(fb.id, vis);
      }

      const total = fb.telegraphDuration + fb.flightDuration;
      const progress = Math.min(1, fb.elapsed / total);
      (vis.mark.material as THREE.ShaderMaterial).uniforms.fill!.value = progress;

      if (fb.flightDuration > 0 && fb.elapsed >= fb.telegraphDuration) {
        const ft = Math.min(1, (fb.elapsed - fb.telegraphDuration) / Math.max(0.05, fb.flightDuration));
        const px = fb.startX + (fb.targetX - fb.startX) * ft;
        const pz = fb.startZ + (fb.targetZ - fb.startZ) * ft;
        const py = 1.6 + Math.sin(ft * Math.PI) * (fb.fromBoss ? 6.5 : 4.8) - ft * 1.2;
        vis.orb.position.set(px, Math.max(0.3, py), pz);
        vis.orb.visible = true;
      }
    }
    for (const [id, vis] of this.fireballVisuals) {
      if (!liveFb.has(id)) {
        this.group.remove(vis.mark, vis.orb);
        (vis.mark.material as THREE.Material).dispose();
        this.fireballVisuals.delete(id);
      }
    }

    // 4a. The path of a charge, from the moment the boss braces for it
    const liveLanes = new Set<number>();
    for (const e of state.enemies) {
      if (e.bossChargeTelegraph <= 0 && e.bossChargeTimer <= 0) continue;
      let vis = this.laneVisuals.get(e.id);
      if (!vis && e.bossChargeTelegraph <= 0) continue;
      liveLanes.add(e.id);
      if (!vis) {
        const reach = chargeReach(e);
        const mesh = new THREE.Mesh(DANGER_GEO, dangerMaterial({ halfWidth: e.radius, halfLength: reach / 2 }));
        mesh.rotation.order = "YXZ";
        mesh.rotation.set(-Math.PI / 2, e.yaw, 0);
        mesh.position.set(e.x + (Math.sin(e.yaw) * reach) / 2, 0.1, e.z + (Math.cos(e.yaw) * reach) / 2);
        mesh.scale.set(e.radius, reach / 2, 1);
        mesh.renderOrder = DANGER_ORDER;
        this.group.add(mesh);
        vis = { mesh, total: e.bossChargeTelegraph };
        this.laneVisuals.set(e.id, vis);
      }
      (vis.mesh.material as THREE.ShaderMaterial).uniforms.fill!.value = 1 - e.bossChargeTelegraph / vis.total;
    }
    for (const [id, vis] of this.laneVisuals) {
      if (liveLanes.has(id)) continue;
      this.group.remove(vis.mesh);
      (vis.mesh.material as THREE.Material).dispose();
      this.laneVisuals.delete(id);
    }

    // 4b. Iliescu's clock hands, turning around him
    const liveSweep = new Set<number>();
    for (const sb of state.sweepBeams) {
      liveSweep.add(sb.id);
      let vis = this.sweepBeamVisuals.get(sb.id);
      if (!vis) {
        const root = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({
          color: INK.red,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
        });
        const arms = Array.from({ length: sb.armCount }, (_, i) => {
          const pivot = new THREE.Group();
          pivot.rotation.y = (i * Math.PI * 2) / sb.armCount;
          const arm = new THREE.Mesh(SHARED_GEO.box, mat);
          arm.renderOrder = DANGER_ORDER;
          pivot.add(arm);
          root.add(pivot);
          return arm;
        });
        this.group.add(root);
        vis = { root, arms, mat };
        this.sweepBeamVisuals.set(sb.id, vis);
      }
      const active = sb.elapsed >= sb.telegraphDuration;
      // Local +Z rotated by rotation.y = sb.angle maps directly to (sin(angle), 0, cos(angle))
      vis.root.position.set(sb.x, active ? 0.9 : 0.2, sb.z);
      vis.root.rotation.y = sb.angle;
      const w = active ? sb.halfWidth * 1.85 : 0.24;
      const h = active ? 0.72 : 0.14;
      for (const arm of vis.arms) {
        arm.position.z = sb.length * 0.5;
        arm.scale.set(w, h, sb.length);
      }
      if (active) {
        vis.mat.opacity = 0.9;
      } else {
        vis.mat.opacity = 0.28 + Math.sin(elapsed * 22) * 0.18;
      }
    }
    for (const [id, vis] of this.sweepBeamVisuals) {
      if (!liveSweep.has(id)) {
        this.group.remove(vis.root);
        vis.mat.dispose();
        this.sweepBeamVisuals.delete(id);
      }
    }

    // 5. Shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i]!;
      sw.age += dt;
      if (sw.age >= sw.duration) {
        this.group.remove(sw.mesh);
        (sw.mesh.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const k = sw.age / sw.duration;
      const eased = 1 - (1 - k) * (1 - k);
      sw.mesh.scale.setScalar(0.5 + eased * sw.maxRadius);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * sw.strength;
    }

    // 5b. Sky beams (Microfonul de Presă)
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const bm = this.beams[i]!;
      bm.age += dt;
      if (bm.age >= bm.duration) {
        this.group.remove(bm.mesh);
        (bm.mesh.material as THREE.Material).dispose();
        this.beams.splice(i, 1);
        continue;
      }
      const remain = 1 - bm.age / bm.duration;
      // It strikes twice
      (bm.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, remain * 1.6) * (bm.age > 0.07 && bm.age < 0.11 ? 0.25 : 1);
      bm.mesh.scale.set(0.5 + 0.7 * remain, 1, 0.5 + 0.7 * remain);
    }

    // 5c. Cone slash sectors (Vadim Tirada de Studio)
    for (let i = this.cones.length - 1; i >= 0; i--) {
      const cn = this.cones[i]!;
      cn.age += dt;
      if (cn.age >= cn.duration) {
        this.group.remove(cn.mesh);
        cn.mesh.geometry.dispose();
        (cn.mesh.material as THREE.Material).dispose();
        this.cones.splice(i, 1);
        continue;
      }
      const remain = 1 - cn.age / cn.duration;
      (cn.mesh.material as THREE.MeshBasicMaterial).opacity = remain * 0.34;
      cn.mesh.scale.setScalar(1 + (1 - remain) * 0.12);
    }

    // 6. Particles
    this.debris.update(dt);

    // 7. Pooled screen-projected damage numbers
    for (let i = 0; i < this.popups.length; i++) {
      const p = this.popups[i]!;
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.el.style.display = "none";
        continue;
      }
      p.y += dt * 2.2;
      const scr = worldToScreen(p.x, p.y, p.z);
      if (!scr.inFront) {
        p.el.style.opacity = "0";
      } else {
        p.el.style.opacity = String(1 - p.age / p.life);
        p.el.style.transform = `translate3d(${Math.round(scr.x)}px, ${Math.round(scr.y)}px, 0) translate(-50%, -50%)`;
      }
    }
  }

  private removePlatformVisual(pid: string, vis: PlatformVisual): void {
    this.group.remove(vis.root);
    vis.ringMat.dispose();
    this.platformVisuals.delete(pid);
  }

  clear(): void {
    for (const [pid, vis] of this.platformVisuals) this.removePlatformVisual(pid, vis);
    for (const m of this.projMeshes.values()) this.group.remove(m);
    this.projMeshes.clear();
    for (const m of this.dropMeshes.values()) this.group.remove(m);
    this.dropMeshes.clear();
    for (const g of this.tornadoMeshes.values()) this.group.remove(g);
    this.tornadoMeshes.clear();
    for (const g of this.briefcaseMeshes.values()) this.group.remove(g);
    this.briefcaseMeshes.clear();
    for (const vis of this.mortarVisuals.values()) this.group.remove(vis.pot, vis.ring);
    this.mortarVisuals.clear();
    for (const g of this.coruptiaAuras.values()) this.group.remove(g);
    this.coruptiaAuras.clear();
    for (const g of this.groundZoneVisuals.values()) this.group.remove(g);
    this.groundZoneVisuals.clear();
    for (const cn of this.cones) {
      this.group.remove(cn.mesh);
      cn.mesh.geometry.dispose();
      (cn.mesh.material as THREE.Material).dispose();
    }
    this.cones.length = 0;
    for (const bm of this.beams) {
      this.group.remove(bm.mesh);
      (bm.mesh.material as THREE.Material).dispose();
    }
    this.beams.length = 0;
    for (const vis of this.fireballVisuals.values()) {
      this.group.remove(vis.mark, vis.orb);
      (vis.mark.material as THREE.Material).dispose();
    }
    this.fireballVisuals.clear();
    for (const vis of this.sweepBeamVisuals.values()) {
      this.group.remove(vis.root);
      vis.mat.dispose();
    }
    this.sweepBeamVisuals.clear();
    for (const vis of this.laneVisuals.values()) {
      this.group.remove(vis.mesh);
      (vis.mesh.material as THREE.Material).dispose();
    }
    this.laneVisuals.clear();
    for (const sw of this.shockwaves) {
      this.group.remove(sw.mesh);
      (sw.mesh.material as THREE.Material).dispose();
    }
    this.shockwaves.length = 0;
    this.debris.clear();
    for (const p of this.popups) {
      p.active = false;
      p.el.style.display = "none";
    }
  }
}
