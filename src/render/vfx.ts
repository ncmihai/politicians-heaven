import * as THREE from "three";
import { computePlayerStats } from "../game/items";
import { hasSynergy } from "../game/synergies";
import type { GroundZoneKind, ProjectileKind, RunState, SimEvent } from "../game/types";
import { SHARED_GEO, SHARED_MAT, toon } from "./materials";

const PROJ_MAT: Record<ProjectileKind, THREE.Material> = {
  nerf: new THREE.MeshBasicMaterial({ color: "#ffcf4d" }),
  muzzle: toon("#3b281c", { emissive: "#5c3b24", emissiveIntensity: 0.25 }),
  nokia: toon("#181c24", { emissive: "#48f5c2", emissiveIntensity: 0.35 }),
  whiskey: toon("#e08b28", { emissive: "#ffbe55", emissiveIntensity: 0.45 }),
  cross: toon("#ffd94a", { emissive: "#fff099", emissiveIntensity: 0.7 }),
  coin: toon("#ffd700", { emissive: "#ffaa00", emissiveIntensity: 0.75 }),
  butterfly: new THREE.MeshBasicMaterial({ color: "#e09eff" }),
  plic: toon("#f7f0d4", { emissive: "#78e06c", emissiveIntensity: 0.45 }),
  ordonanta: toon("#fff5dc", { emissive: "#ffd166", emissiveIntensity: 0.35 }),
};

const NOKIA_SCREEN_MAT = toon("#6effc8", { emissive: "#28d994", emissiveIntensity: 0.75 });
const WHISKEY_ICE_MAT = toon("#b5f0ff", { emissive: "#6be0ff", emissiveIntensity: 0.35 });
const MUZZLE_BAR_MAT = toon("#d9cdb4");
const BRIEFCASE_BODY_MAT = toon("#2a1e30");
const BRIEFCASE_GOLD_MAT = toon("#ffd45c", { emissive: "#d9921e", emissiveIntensity: 0.5 });
const SARMA_POT_MAT = toon("#b55635", { emissive: "#ff8c42", emissiveIntensity: 0.3 });
const SARMA_RING_MAT = new THREE.MeshBasicMaterial({
  color: "#ffae42",
  transparent: true,
  opacity: 0.55,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const CORUPTIA_DISC_MAT = new THREE.MeshBasicMaterial({
  color: "#6ad94a",
  transparent: true,
  opacity: 0.16,
  depthWrite: false,
});
const CORUPTIA_RING_MAT = new THREE.MeshBasicMaterial({
  color: "#b4ff5c",
  transparent: true,
  opacity: 0.58,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const CORUPTIA_PUFF_MAT = new THREE.MeshBasicMaterial({
  color: "#9d4edd",
  transparent: true,
  opacity: 0.34,
  depthWrite: false,
});

const ZONE_COLORS: Record<GroundZoneKind, { disc: THREE.MeshBasicMaterial; ring: THREE.MeshBasicMaterial }> = {
  whiskey: {
    disc: new THREE.MeshBasicMaterial({ color: "#ffb347", transparent: true, opacity: 0.24, depthWrite: false }),
    ring: new THREE.MeshBasicMaterial({ color: "#9be7ff", transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }),
  },
  holy: {
    disc: new THREE.MeshBasicMaterial({ color: "#fff2a8", transparent: true, opacity: 0.22, depthWrite: false }),
    ring: new THREE.MeshBasicMaterial({ color: "#ffd84d", transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
  },
  toxic: {
    disc: new THREE.MeshBasicMaterial({ color: "#8be04e", transparent: true, opacity: 0.24, depthWrite: false }),
    ring: new THREE.MeshBasicMaterial({ color: "#b75cff", transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
  },
  temporal: {
    disc: new THREE.MeshBasicMaterial({ color: "#ff3b30", transparent: true, opacity: 0.26, depthWrite: false }),
    ring: new THREE.MeshBasicMaterial({ color: "#ffd166", transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false }),
  },
};

const DROP_XP_MAT = new THREE.MeshBasicMaterial({ color: "#52f2e8" });
const DROP_GOLD_MAT = new THREE.MeshBasicMaterial({ color: "#ffd447" });
const DROP_HEAL_MAT = new THREE.MeshBasicMaterial({ color: "#4df07c" });
const TORNADO_MAT = new THREE.MeshBasicMaterial({
  color: "#f0c878",
  transparent: true,
  opacity: 0.52,
  side: THREE.DoubleSide,
  depthWrite: false,
});

interface Shockwave {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
  maxRadius: number;
}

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

interface MortarVisual {
  pot: THREE.Mesh;
  ring: THREE.Mesh;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
}

interface FireballVisual {
  ring: THREE.Mesh;
  fill: THREE.Mesh;
  orb: THREE.Mesh;
}

interface SweepBeamVisual {
  root: THREE.Group;
  beamA: THREE.Mesh;
  beamB: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

interface DamagePopup {
  el: HTMLDivElement;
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
  private readonly groundZoneVisuals = new Map<number, THREE.Group>();
  private readonly fireballVisuals = new Map<number, FireballVisual>();
  private readonly sweepBeamVisuals = new Map<number, SweepBeamVisual>();
  private readonly shockwaves: Shockwave[] = [];
  private readonly beams: SkyBeam[] = [];
  private readonly cones: ConeSlash[] = [];
  private readonly particles: Particle[] = [];
  private readonly popupContainer: HTMLDivElement;
  private readonly popups: DamagePopup[] = [];
  private popupCursor = 0;

  constructor(scene: THREE.Scene, hudRoot: HTMLElement) {
    scene.add(this.group);

    this.popupContainer = document.createElement("div");
    this.popupContainer.className = "ph-popups";
    hudRoot.appendChild(this.popupContainer);

    for (let i = 0; i < 36; i++) {
      const el = document.createElement("div");
      el.className = "ph-dmg";
      el.style.display = "none";
      this.popupContainer.appendChild(el);
      this.popups.push({ el, x: 0, y: 0, z: 0, age: 0, life: 0.65, active: false });
    }
  }

  private spawnShockwave(x: number, z: number, radius: number, color: string): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(SHARED_GEO.ring, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.14, z);
    mesh.scale.setScalar(0.5);
    this.group.add(mesh);
    this.shockwaves.push({ mesh, age: 0, duration: 0.42, maxRadius: radius });
  }

  private spawnBurst(x: number, z: number, color: string, count: number, scale = 1): void {
    const cap = Math.min(count, 24);
    const mat = toon(color);
    for (let i = 0; i < cap; i++) {
      if (this.particles.length > 140) break;
      const m = new THREE.Mesh(SHARED_GEO.octa, mat);
      m.position.set(x, 0.9, z);
      m.scale.setScalar((0.14 + Math.random() * 0.14) * scale);
      const ang = Math.random() * Math.PI * 2;
      const spd = (2.5 + Math.random() * 6.5) * Math.min(1.5, scale);
      this.group.add(m);
      this.particles.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: 3.5 + Math.random() * 4.5,
        vz: Math.sin(ang) * spd,
        age: 0,
        life: 0.35 + Math.random() * 0.25,
      });
    }
  }

  private spawnPopup(x: number, z: number, amount: number, crit?: boolean, playerHit?: boolean, heal?: boolean): void {
    const p = this.popups[this.popupCursor % this.popups.length]!;
    this.popupCursor += 1;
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
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(SHARED_GEO.cylinder8, mat);
    mesh.position.set(x, 7.5, z);
    mesh.scale.set(0.42, 15, 0.42);
    this.group.add(mesh);
    this.beams.push({ mesh, age: 0, duration: 0.28 });
  }

  private spawnCone(x: number, z: number, yaw: number, angleRad: number, radius: number, color: string): void {
    const geo = new THREE.CircleGeometry(radius, 18, -angleRad * 0.5, angleRad);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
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
      else if (ev.kind === "cone") this.spawnCone(ev.x, ev.z, ev.yaw, ev.angleRad, ev.radius, ev.color);
      else if (ev.kind === "beam") this.spawnBeam(ev.x, ev.z, ev.color);
      else if (ev.kind === "burst") this.spawnBurst(ev.x, ev.z, ev.color, ev.count, ev.scale);
      else if (ev.kind === "damageNumber") this.spawnPopup(ev.x, ev.z, ev.amount, ev.crit, ev.playerHit, ev.heal);
    }
  }

  sync(
    state: RunState,
    dt: number,
    elapsed: number,
    worldToScreen: (x: number, y: number, z: number) => { x: number; y: number; inFront: boolean },
  ): void {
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
          ring.scale.setScalar(0.55 + r * 0.35);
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
        const ring = new THREE.Mesh(SHARED_GEO.ring, isWhiskey ? ZONE_COLORS.whiskey.ring : SARMA_RING_MAT);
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
      const stats = computePlayerStats(p.items, state.teamLevel, p.characterId);
      const auraR = hasSynergy(p.synergies, "scutul_privilegiatilor") ? stats.coruptiaRadius * 1.18 : stats.coruptiaRadius;
      let g = this.coruptiaAuras.get(pid);
      if (!g) {
        g = new THREE.Group();
        const disc = new THREE.Mesh(SHARED_GEO.shadowDisc, CORUPTIA_DISC_MAT);
        disc.rotation.x = -Math.PI / 2;
        disc.position.y = 0.06;
        const ring = new THREE.Mesh(SHARED_GEO.ring, CORUPTIA_RING_MAT);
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

    // 3e. Persistent ground zones (whiskey puddle, holy consecration, toxic Duo cloud)
    const liveZones = new Set<number>();
    for (const z of state.groundZones) {
      liveZones.add(z.id);
      let g = this.groundZoneVisuals.get(z.id);
      if (!g) {
        const mats = ZONE_COLORS[z.kind];
        g = new THREE.Group();
        const disc = new THREE.Mesh(SHARED_GEO.shadowDisc, mats.disc);
        disc.rotation.x = -Math.PI / 2;
        disc.position.y = 0.065;
        const ring = new THREE.Mesh(SHARED_GEO.ring, mats.ring);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.08;
        g.add(disc, ring);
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
        const tint = fb.kind === "gavel" ? "#7ef9ff" : fb.kind === "clock" ? "#ffd166" : "#ff3b30";
        const ring = new THREE.Mesh(
          SHARED_GEO.ring,
          new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(fb.targetX, 0.09, fb.targetZ);
        ring.scale.setScalar(fb.radius);

        const fill = new THREE.Mesh(
          SHARED_GEO.shadowDisc,
          new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.25, depthWrite: false }),
        );
        fill.rotation.x = -Math.PI / 2;
        fill.position.set(fb.targetX, 0.08, fb.targetZ);
        fill.scale.setScalar(0.1);

        const orbMat = fb.kind === "gavel" ? WHISKEY_ICE_MAT : fb.kind === "clock" ? SHARED_MAT.fireCore : SHARED_MAT.fireGlow;
        const orb = new THREE.Mesh(SHARED_GEO.sphereLow, orbMat);
        orb.scale.setScalar(fb.fromBoss ? 0.52 : 0.36);
        orb.visible = false;

        this.group.add(ring, fill, orb);
        vis = { ring, fill, orb };
        this.fireballVisuals.set(fb.id, vis);
      }

      const total = fb.telegraphDuration + fb.flightDuration;
      const progress = Math.min(1, fb.elapsed / total);
      vis.fill.scale.setScalar(Math.max(0.1, fb.radius * progress));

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
        this.group.remove(vis.ring, vis.fill, vis.orb);
        (vis.ring.material as THREE.Material).dispose();
        (vis.fill.material as THREE.Material).dispose();
        this.fireballVisuals.delete(id);
      }
    }

    // 4b. Rotating boss sweep beams (Ion Iliescu Phase 2 "Limbile Ceasului")
    const liveSweep = new Set<number>();
    for (const sb of state.sweepBeams) {
      liveSweep.add(sb.id);
      let vis = this.sweepBeamVisuals.get(sb.id);
      if (!vis) {
        const root = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({
          color: "#ffd166",
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
        });
        const beamA = new THREE.Mesh(SHARED_GEO.box, mat);
        const beamB = new THREE.Mesh(SHARED_GEO.box, mat);
        root.add(beamA, beamB);
        this.group.add(root);
        vis = { root, beamA, beamB, mat };
        this.sweepBeamVisuals.set(sb.id, vis);
      }
      const active = sb.elapsed >= sb.telegraphDuration;
      // Local +Z rotated by rotation.y = sb.angle maps directly to (sin(angle), 0, cos(angle))
      vis.root.position.set(sb.x, active ? 0.9 : 0.2, sb.z);
      vis.root.rotation.y = sb.angle;
      const w = active ? sb.halfWidth * 1.85 : 0.24;
      const h = active ? 0.72 : 0.14;
      vis.beamA.position.set(0, 0, sb.length * 0.5);
      vis.beamA.scale.set(w, h, sb.length);
      vis.beamB.position.set(0, 0, -sb.length * 0.5);
      vis.beamB.scale.set(w, h, sb.length);
      if (active) {
        vis.mat.color.set(Math.sin(elapsed * 28) > 0 ? "#ff3b30" : "#ffd166");
        vis.mat.opacity = 0.88;
      } else {
        vis.mat.color.set("#ffd166");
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
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.85;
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
      bm.mesh.scale.set(0.45 * remain + 0.08, 15, 0.45 * remain + 0.08);
      (bm.mesh.material as THREE.MeshBasicMaterial).opacity = remain * 0.9;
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
      (cn.mesh.material as THREE.MeshBasicMaterial).opacity = remain * 0.48;
      cn.mesh.scale.setScalar(1 + (1 - remain) * 0.12);
    }

    // 6. Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i]!;
      pt.age += dt;
      if (pt.age >= pt.life) {
        this.group.remove(pt.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy -= 18 * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y = Math.max(0.1, pt.mesh.position.y + pt.vy * dt);
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.rotation.x += dt * 7;
      pt.mesh.rotation.y += dt * 5;
      const remain = 1 - pt.age / pt.life;
      pt.mesh.scale.multiplyScalar(0.96 + remain * 0.04);
    }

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

  clear(): void {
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
      this.group.remove(vis.ring, vis.fill, vis.orb);
      (vis.ring.material as THREE.Material).dispose();
      (vis.fill.material as THREE.Material).dispose();
    }
    this.fireballVisuals.clear();
    for (const vis of this.sweepBeamVisuals.values()) {
      this.group.remove(vis.root);
      vis.mat.dispose();
    }
    this.sweepBeamVisuals.clear();
    for (const sw of this.shockwaves) {
      this.group.remove(sw.mesh);
      (sw.mesh.material as THREE.Material).dispose();
    }
    this.shockwaves.length = 0;
    for (const pt of this.particles) this.group.remove(pt.mesh);
    this.particles.length = 0;
    for (const p of this.popups) {
      p.active = false;
      p.el.style.display = "none";
    }
  }
}
