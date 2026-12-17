import * as THREE from "three";
import type { EnemyKind, EnemyState } from "../game/types";
import { SHARED_GEO, SHARED_MAT, toon } from "./materials";

interface DragonPalette {
  body: string;
  belly: string;
  accent: string;
  wing: string;
  eye: string;
  emissiveEye?: boolean;
}

export type DragonKind = Exclude<EnemyKind, "bear">;

const PALETTES: Record<DragonKind, DragonPalette> = {
  forest: { body: "#5bb84a", belly: "#8a5b3a", accent: "#f2d24a", wing: "#3f9a3a", eye: "#2b5a1e" },
  sand: { body: "#f1c232", belly: "#fff0c2", accent: "#c98f2a", wing: "#e8b860", eye: "#6b4511" },
  ice: { body: "#5fb4f5", belly: "#e6f5ff", accent: "#ffffff", wing: "#a6dcff", eye: "#1b4f8f" },
  fire: { body: "#e8433a", belly: "#ffc070", accent: "#ff9a1f", wing: "#ff7b4a", eye: "#f5b400", emissiveEye: true },
  elite: { body: "#3598e6", belly: "#dff4ff", accent: "#ffd966", wing: "#88d0ff", eye: "#ffea70", emissiveEye: true },
  boss: { body: "#cc2229", belly: "#ffb347", accent: "#ffd700", wing: "#ff5c33", eye: "#ffe866", emissiveEye: true },
  iceBoss: { body: "#2f8fe0", belly: "#e6f8ff", accent: "#7ef9ff", wing: "#88d8ff", eye: "#ffffff", emissiveEye: true },
  iliescu: { body: "#2c2e38", belly: "#e8e8ee", accent: "#ffd700", wing: "#5c1b29", eye: "#ffe866", emissiveEye: true },
};

// Shared bat-wing ShapeGeometry created ONCE across all dragons
const WING_GEO = (() => {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(0.5, 0.55);
  s.lineTo(1.25, 0.75);
  s.quadraticCurveTo(1.0, 0.35, 1.15, 0.05);
  s.quadraticCurveTo(0.85, -0.05, 0.85, -0.3);
  s.quadraticCurveTo(0.5, -0.2, 0.35, -0.45);
  s.lineTo(0, -0.15);
  return new THREE.ShapeGeometry(s);
})();

interface MaterialSet {
  body: THREE.MeshToonMaterial;
  belly: THREE.MeshToonMaterial;
  accent: THREE.MeshToonMaterial;
  wing: THREE.MeshToonMaterial;
  eye: THREE.MeshToonMaterial;
}

const MAT_SETS = new Map<DragonKind, MaterialSet>();

const ELITE_AURA_MAT = new THREE.MeshBasicMaterial({
  color: "#6ec6ff",
  transparent: true,
  opacity: 0.72,
  side: THREE.DoubleSide,
  depthWrite: false,
});

const BOSS_AURA_MAT = new THREE.MeshBasicMaterial({
  color: "#ff4d2e",
  transparent: true,
  opacity: 0.72,
  side: THREE.DoubleSide,
  depthWrite: false,
});

function getMaterialSet(kind: DragonKind): MaterialSet {
  let set = MAT_SETS.get(kind);
  if (set) return set;
  const p = PALETTES[kind];
  set = {
    body: toon(p.body),
    belly: toon(p.belly),
    accent: toon(p.accent),
    wing: toon(p.wing, { side: THREE.DoubleSide }),
    eye: toon(p.eye, p.emissiveEye ? { emissive: p.eye, emissiveIntensity: 0.65 } : {}),
  };
  MAT_SETS.set(kind, set);
  return set;
}

function part(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  castShadow: boolean,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = castShadow;
  return m;
}

export interface DragonRig {
  kind: DragonKind;
  root: THREE.Group;
  groundGroup: THREE.Group;
  body: THREE.Group;
  wings: THREE.Group[];
  tail: THREE.Group;
  legs: THREE.Group[];
  bodyMeshes: THREE.Mesh[];
  baseBodyMat: THREE.Material;
  flashing: boolean;
  phaseOffset: number;
}

/**
 * Horde-optimized port of dragon-arena/src/dragons/dragonModel.js.
 * Reuses module-level unit BufferGeometries & per-archetype cached toon materials;
 * only Boss and Elite cast real shadow-map shadows (swarmers use lightweight blob discs).
 */
const ICE_BOSS_CROWN_MAT = toon("#7ef9ff", { emissive: "#38d9ff", emissiveIntensity: 0.55 });
const ICE_BOSS_AURA_MAT = new THREE.MeshBasicMaterial({
  color: "#7ef9ff",
  transparent: true,
  opacity: 0.78,
  side: THREE.DoubleSide,
  depthWrite: false,
});

export function createDragonRig(kind: DragonKind): DragonRig {
  const mats = getMaterialSet(kind);
  const isBoss = kind === "boss" || kind === "iceBoss";
  const castShadow = isBoss || kind === "elite";
  const bodyMeshes: THREE.Mesh[] = [];

  const root = new THREE.Group();
  const groundGroup = new THREE.Group();
  const body = new THREE.Group();
  root.add(groundGroup, body);

  // Ground blob shadow disc for crisp isometric grounding
  const blob = new THREE.Mesh(SHARED_GEO.shadowDisc, SHARED_MAT.shadowBlob);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.04;
  blob.scale.setScalar(0.85);
  groundGroup.add(blob);

  // Elite / Boss aura ring under feet (shared module-level materials)
  if (isBoss || kind === "elite") {
    const auraMat = kind === "boss" ? BOSS_AURA_MAT : kind === "iceBoss" ? ICE_BOSS_AURA_MAT : ELITE_AURA_MAT;
    const aura = new THREE.Mesh(SHARED_GEO.ring, auraMat);
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.06;
    aura.scale.setScalar(1.15);
    groundGroup.add(aura);
  }

  // Torso + belly
  const torso = part(SHARED_GEO.sphereLow, mats.body, 0, 0.95, 0, 0.7, 0.74, 0.74, castShadow);
  body.add(torso);
  bodyMeshes.push(torso);
  body.add(part(SHARED_GEO.sphereLow, mats.belly, 0, 0.9, 0.33, 0.52, 0.58, 0.33, false));

  // Chibi head + snout + eyes + horns
  const head = new THREE.Group();
  head.position.set(0, 1.85, 0.2);
  body.add(head);
  const cranium = part(SHARED_GEO.sphereLow, mats.body, 0, 0, 0, 0.62, 0.62, 0.62, castShadow);
  head.add(cranium);
  bodyMeshes.push(cranium);
  head.add(part(SHARED_GEO.sphereLow, mats.belly, 0, -0.15, 0.48, 0.38, 0.27, 0.36, false));

  for (const side of [1, -1]) {
    head.add(part(SHARED_GEO.sphereLow, SHARED_MAT.white, side * 0.25, 0.12, 0.45, 0.2, 0.2, 0.2, false));
    head.add(part(SHARED_GEO.sphereLow, mats.eye, side * 0.27, 0.12, 0.6, 0.12, 0.12, 0.12, false));
    head.add(part(SHARED_GEO.sphereLow, SHARED_MAT.dark, side * 0.28, 0.12, 0.69, 0.055, 0.055, 0.055, false));
    const horn = part(SHARED_GEO.cone, mats.accent, side * 0.27, 0.55, -0.1, 0.1, 0.42, 0.1, false);
    horn.rotation.set(-0.45, 0, side * -0.25);
    head.add(horn);
  }

  // Boss golden / frost crown spikes
  if (isBoss) {
    const crownMat = kind === "iceBoss" ? ICE_BOSS_CROWN_MAT : SHARED_MAT.goldTrim;
    for (let i = -1; i <= 1; i++) {
      const spike = part(SHARED_GEO.cone4, crownMat, i * 0.22, 0.72, 0.05, 0.11, 0.38, 0.11, false);
      spike.rotation.z = -i * 0.22;
      head.add(spike);
    }
  }

  // Spine crest (3 shared pieces)
  const crestGeo = kind === "ice" || kind === "elite" || kind === "iceBoss" ? SHARED_GEO.octa : SHARED_GEO.cone4;
  for (let i = 0; i < 3; i++) {
    const t = i / 2;
    const c = part(crestGeo, mats.accent, 0, 1.5 - t * 0.75, -0.56 - Math.sin(t * Math.PI) * 0.15, 0.14, 0.34, 0.14, false);
    c.rotation.x = -0.65 - t * 0.45;
    body.add(c);
  }

  // Bat wings
  const wings: THREE.Group[] = [];
  for (const side of [1, -1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.3, 1.35, -0.45);
    const w = new THREE.Mesh(WING_GEO, mats.wing);
    w.scale.set(side, 1, 1);
    w.castShadow = castShadow;
    pivot.add(w);
    pivot.userData.side = side;
    body.add(pivot);
    wings.push(pivot);
  }

  // Tail
  const tail = new THREE.Group();
  tail.position.set(0, 0.55, -0.55);
  body.add(tail);
  const tailCone = part(SHARED_GEO.cone, mats.body, 0, 0, -0.48, 0.26, 1.05, 0.26, false);
  tailCone.rotation.x = -Math.PI / 2 - 0.25;
  tail.add(tailCone);
  bodyMeshes.push(tailCone);
  tail.add(part(SHARED_GEO.octa, mats.accent, 0, -0.12, -1.0, 0.18, 0.1, 0.24, false));

  // Short legs
  const legs: THREE.Group[] = [];
  for (const side of [1, -1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.35, 0.42, 0);
    leg.add(part(SHARED_GEO.sphereLow, mats.body, 0, -0.14, 0, 0.24, 0.3, 0.24, false));
    root.add(leg);
    legs.push(leg);
  }

  return {
    kind,
    root,
    groundGroup,
    body,
    wings,
    tail,
    legs,
    bodyMeshes,
    baseBodyMat: mats.body,
    flashing: false,
    phaseOffset: Math.random() * Math.PI * 2,
  };
}

export function updateDragonRig(rig: DragonRig, enemy: EnemyState, elapsed: number): void {
  const isBoss = enemy.kind === "boss" || enemy.kind === "iceBoss";
  const hoverY = isBoss ? 0.55 + Math.sin(elapsed * 4.5) * 0.22 : 0;
  rig.root.position.set(enemy.x, hoverY, enemy.z);
  rig.root.rotation.y = enemy.yaw;
  rig.root.scale.setScalar(enemy.scale);
  // Keep ground shadow & boss aura pinned to the floor regardless of hover height
  rig.groundGroup.position.y = -hoverY / Math.max(0.1, enemy.scale);

  const t = elapsed * (enemy.kind === "sand" ? 13 : isBoss ? 7 : 9) + rig.phaseOffset;

  // Wing flap
  const flapAmp = isBoss ? 0.65 : 0.45;
  const flap = Math.sin(t) * flapAmp;
  for (const w of rig.wings) {
    const side = w.userData.side as number;
    w.rotation.y = side * (0.28 + flap);
    w.rotation.z = side * (flap * 0.4);
  }

  // Waddle / stun wobble
  if (enemy.stunTimer > 0) {
    rig.body.rotation.z = Math.sin(elapsed * 26) * 0.26;
    rig.body.position.y = 0;
  } else {
    rig.body.rotation.z = Math.sin(t) * 0.08;
    rig.body.position.y = Math.abs(Math.sin(t)) * 0.08;
    rig.legs[0]!.rotation.x = Math.sin(t) * 0.5;
    rig.legs[1]!.rotation.x = -Math.sin(t) * 0.5;
  }
  rig.tail.rotation.y = Math.sin(t * 0.8) * 0.25;

  // Boss charge telegraph shake
  if (enemy.bossChargeTelegraph > 0) {
    rig.body.position.x = Math.sin(elapsed * 55) * 0.14;
  } else {
    rig.body.position.x = 0;
  }

  // Hit flash material swap (zero allocations)
  const wantFlash = enemy.hitFlashTimer > 0;
  if (wantFlash !== rig.flashing) {
    rig.flashing = wantFlash;
    const mat = wantFlash ? SHARED_MAT.hitFlash : rig.baseBodyMat;
    for (let i = 0; i < rig.bodyMeshes.length; i++) {
      rig.bodyMeshes[i]!.material = mat;
    }
  }
}
