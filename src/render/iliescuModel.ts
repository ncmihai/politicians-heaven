import * as THREE from "three";
import type { EnemyState } from "../game/types";
import { SHARED_GEO, SHARED_MAT, makeTextSprite, toon } from "./materials";

export interface IliescuRig {
  kind: "iliescu";
  root: THREE.Group;
  groundGroup: THREE.Group;
  body: THREE.Group;
  halo: THREE.Group;
  ground: THREE.Mesh;
  calloutP1: THREE.Sprite;
  calloutP2: THREE.Sprite;
  bodyMeshes: THREE.Mesh[];
  baseSuitMat: THREE.Material;
  flashing: boolean;
}

const SUIT_MAT = toon("#262832");
const TIE_MAT = toon("#7c1d2e");
const SKIN_MAT = toon("#efc2a6");
const WHITE_HAIR_MAT = toon("#e8ebf0");
const WIRE_MAT = toon("#d8c27a");
const HALO_MAT = toon("#ffd859", { emissive: "#ffae19", emissiveIntensity: 0.8 });
const HALO_P2_MAT = toon("#ff4d4d", { emissive: "#ff9f1c", emissiveIntensity: 1.0 });
const GROUND_P1_MAT = new THREE.MeshBasicMaterial({
  color: "#ffd166",
  transparent: true,
  opacity: 0.72,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const GROUND_P2_MAT = new THREE.MeshBasicMaterial({
  color: "#ff3b30",
  transparent: true,
  opacity: 0.9,
  side: THREE.DoubleSide,
  depthWrite: false,
});

function part(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, cast = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  return m;
}

/** Giant stylized toon figurine for Stage 3 Final Boss: Ion Iliescu — Nemuritorul (no commercial branding). */
export function createIliescuRig(): IliescuRig {
  const root = new THREE.Group();
  const groundGroup = new THREE.Group();
  const body = new THREE.Group();
  root.add(groundGroup, body);
  const bodyMeshes: THREE.Mesh[] = [];

  // Ground blob + rotating clockwork ring with 12 hour-tick markers
  const blob = new THREE.Mesh(SHARED_GEO.shadowDisc, SHARED_MAT.shadowBlob);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.04;
  blob.scale.setScalar(1.05);
  groundGroup.add(blob);

  const ground = new THREE.Mesh(SHARED_GEO.ring, GROUND_P1_MAT);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.07;
  ground.scale.setScalar(1.35);
  groundGroup.add(ground);

  const ticks = new THREE.Group();
  for (let i = 0; i < 12; i++) {
    const ang = (i * Math.PI * 2) / 12;
    const tick = new THREE.Mesh(SHARED_GEO.box, HALO_MAT);
    tick.position.set(Math.cos(ang) * 1.18, 0.08, Math.sin(ang) * 1.18);
    tick.rotation.y = -ang;
    tick.scale.set(i % 3 === 0 ? 0.22 : 0.13, 0.02, 0.05);
    ticks.add(tick);
  }
  groundGroup.add(ticks);

  // Dark charcoal tailored suit + crisp white collar + burgundy tie
  const torso = part(new THREE.CylinderGeometry(0.54, 0.62, 1.05, 16), SUIT_MAT, 0, 1.12, 0);
  body.add(torso);
  bodyMeshes.push(torso);
  body.add(part(new THREE.BoxGeometry(0.3, 0.52, 0.12), SHARED_MAT.white, 0, 1.32, 0.49, false));
  body.add(part(new THREE.BoxGeometry(0.13, 0.48, 0.14), TIE_MAT, 0, 1.24, 0.52, false));

  // Round warm face, white swept hair around crown, thin wireframe glasses, serene wide smile
  const head = new THREE.Group();
  head.position.set(0, 2.02, 0.05);
  body.add(head);
  const cranium = part(new THREE.SphereGeometry(0.52, 16, 12), SKIN_MAT, 0, 0, 0);
  cranium.scale.set(1.02, 1.04, 0.96);
  head.add(cranium);
  // White hair ring on sides and back (receding high forehead)
  const hairCrown = part(new THREE.TorusGeometry(0.42, 0.13, 8, 18, Math.PI * 1.45), WHITE_HAIR_MAT, 0, 0.16, -0.06, false);
  hairCrown.rotation.set(Math.PI / 2, 0, Math.PI * 0.78);
  head.add(hairCrown);
  const hairBack = part(new THREE.SphereGeometry(0.44, 12, 10), WHITE_HAIR_MAT, 0, 0.02, -0.22, false);
  hairBack.scale.set(1.05, 0.92, 0.65);
  head.add(hairBack);

  // Eyes & thin wireframe glasses
  for (const side of [-1, 1]) {
    const sclera = part(SHARED_GEO.sphereLow, SHARED_MAT.white, side * 0.18, 0.06, 0.45, false);
    sclera.scale.setScalar(0.085);
    head.add(sclera);
    const pupil = part(SHARED_GEO.sphereLow, SHARED_MAT.dark, side * 0.18, 0.06, 0.51, false);
    pupil.scale.setScalar(0.045);
    head.add(pupil);
    const frame = part(new THREE.TorusGeometry(0.125, 0.015, 6, 16), WIRE_MAT, side * 0.18, 0.06, 0.5, false);
    head.add(frame);
  }
  head.add(part(new THREE.BoxGeometry(0.12, 0.018, 0.02), WIRE_MAT, 0, 0.07, 0.5, false));
  // Serene wide smile
  const smile = part(new THREE.TorusGeometry(0.19, 0.04, 6, 16, Math.PI), SHARED_MAT.white, 0, -0.1, 0.45, false);
  smile.rotation.z = Math.PI;
  head.add(smile);

  // Arms & legs
  for (const side of [-1, 1]) {
    const arm = part(new THREE.CylinderGeometry(0.15, 0.13, 0.78, 10), SUIT_MAT, side * 0.64, 1.15, 0.12);
    arm.rotation.set(-0.35, 0, side * 0.18);
    body.add(arm);
    bodyMeshes.push(arm);
    const hand = part(SHARED_GEO.sphereLow, SKIN_MAT, side * 0.7, 0.78, 0.25, false);
    hand.scale.setScalar(0.12);
    body.add(hand);
    const leg = part(new THREE.CylinderGeometry(0.18, 0.16, 0.62, 10), SUIT_MAT, side * 0.24, 0.36, 0);
    root.add(leg);
    bodyMeshes.push(leg);
  }

  // Rotating golden clockwork halo behind head & shoulders
  const halo = new THREE.Group();
  halo.position.set(0, 1.95, -0.52);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.06, 8, 28), HALO_MAT);
  halo.add(ring);
  const handLong = new THREE.Mesh(SHARED_GEO.box, HALO_MAT);
  handLong.scale.set(0.06, 0.78, 0.04);
  handLong.position.y = 0.28;
  const handShort = new THREE.Mesh(SHARED_GEO.box, HALO_MAT);
  handShort.scale.set(0.55, 0.07, 0.04);
  handShort.position.x = 0.2;
  halo.add(handLong, handShort);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const spoke = new THREE.Mesh(SHARED_GEO.box, HALO_MAT);
    spoke.position.set(Math.cos(a) * 1.05, Math.sin(a) * 1.05, 0);
    spoke.rotation.z = a;
    spoke.scale.set(0.18, 0.06, 0.04);
    halo.add(spoke);
  }
  body.add(halo);

  // Floating Phase 1 & Phase 2 callout sprites
  const calloutP1 = makeTextSprite("NU MOR NICIODATĂ!", "#ffe66d", "#4a1525");
  calloutP1.scale.set(3.2, 0.8, 1);
  calloutP1.position.set(0, 3.15, 0);
  calloutP1.visible = false;
  root.add(calloutP1);

  const calloutP2 = makeTextSprite("TIMPUL ESTE AL MEU!", "#ff595e", "#3d0610");
  calloutP2.scale.set(3.4, 0.85, 1);
  calloutP2.position.set(0, 3.25, 0);
  calloutP2.visible = false;
  root.add(calloutP2);

  return {
    kind: "iliescu",
    root,
    groundGroup,
    body,
    halo,
    ground,
    calloutP1,
    calloutP2,
    bodyMeshes,
    baseSuitMat: SUIT_MAT,
    flashing: false,
  };
}

export function updateIliescuRig(rig: IliescuRig, enemy: EnemyState, elapsed: number): void {
  const isP2 = enemy.bossPhase === 2;
  const rise = enemy.phaseTransitionTimer > 0 ? Math.sin(((1.2 - enemy.phaseTransitionTimer) / 1.2) * Math.PI) * 1.4 : 0;
  const hover = 0.45 + Math.sin(elapsed * (isP2 ? 5.8 : 3.8)) * 0.18 + rise;
  rig.root.position.set(enemy.x, hover, enemy.z);
  rig.root.rotation.y = enemy.yaw;
  rig.root.scale.setScalar(enemy.scale);

  rig.halo.rotation.z = -elapsed * (isP2 ? 3.2 : 1.4);
  rig.groundGroup.position.y = -hover / Math.max(0.1, enemy.scale);
  rig.ground.material = isP2 ? GROUND_P2_MAT : GROUND_P1_MAT;
  rig.ground.scale.setScalar(isP2 ? 1.85 + Math.sin(elapsed * 8) * 0.08 : 1.35);

  const wantHaloMat = isP2 ? HALO_P2_MAT : HALO_MAT;
  for (let i = 0; i < rig.halo.children.length; i++) {
    const child = rig.halo.children[i] as THREE.Mesh;
    if (child.isMesh && child.material !== wantHaloMat) child.material = wantHaloMat;
  }

  rig.body.position.x = enemy.bossChargeTelegraph > 0 || enemy.phaseTransitionTimer > 0 ? Math.sin(elapsed * 50) * 0.12 : 0;
  const showCallout = enemy.calloutTimer > 0;
  rig.calloutP1.visible = showCallout && !isP2;
  rig.calloutP2.visible = showCallout && isP2;
  if (showCallout) {
    const active = isP2 ? rig.calloutP2 : rig.calloutP1;
    const baseW = isP2 ? 3.4 : 3.2;
    const baseH = isP2 ? 0.85 : 0.8;
    active.scale.set(baseW + Math.sin(elapsed * 18) * 0.25, baseH + Math.sin(elapsed * 18) * 0.08, 1);
  }

  const wantFlash = enemy.hitFlashTimer > 0;
  if (wantFlash !== rig.flashing) {
    rig.flashing = wantFlash;
    const mat = wantFlash ? SHARED_MAT.hitFlash : rig.baseSuitMat;
    for (let i = 0; i < rig.bodyMeshes.length; i++) rig.bodyMeshes[i]!.material = mat;
  }
}

export function disposeIliescuRig(rig: IliescuRig): void {
  const sharedGeos = new Set<THREE.BufferGeometry>(Object.values(SHARED_GEO));
  rig.root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh && m.geometry && !sharedGeos.has(m.geometry)) {
      m.geometry.dispose();
    }
  });
  rig.calloutP1.material.map?.dispose();
  rig.calloutP1.material.dispose();
  rig.calloutP2.material.map?.dispose();
  rig.calloutP2.material.dispose();
}
