import * as THREE from "three";
import { LEAP_SEC } from "../game/bosses";
import type { EnemyState } from "../game/types";
import { bossFlash } from "./bossModels";
import { figure, SHARED_GEO, SHARED_MAT } from "./materials";
import { INK } from "./palette";

export interface IliescuRig {
  kind: "iliescu";
  root: THREE.Group;
  groundGroup: THREE.Group;
  body: THREE.Group;
  halo: THREE.Group;
  ground: THREE.Mesh;
  /** On his lapel in the third term. */
  roses: THREE.Group;
  bodyMeshes: THREE.Mesh[];
  baseSuitMat: THREE.Material;
  flashing: boolean;
}

const LEAP_HEIGHT = 5;
/** Between terms he stands above the ballot box. */
const ABOVE_BALLOT_BOX = 3.6;

const SUIT_MAT = figure("#20285c");
const TIE_MAT = figure("#c8243f");
const SKIN_MAT = figure("#efc2a6");
const WHITE_HAIR_MAT = figure("#e8ebf0");
const WIRE_MAT = figure("#d8c27a");
const HALO_MAT = figure("#ffd859", { emissive: "#ffae19", emissiveIntensity: 0.8 });
const HALO_LATE_MAT = figure(INK.red, { emissive: "#ff7a1c", emissiveIntensity: 0.6 });
const ROSE_MAT = figure(INK.red);
const LEAF_MAT = figure("#3f9d4d");
const GROUND_MAT = new THREE.MeshBasicMaterial({
  color: INK.navy,
  transparent: true,
  opacity: 0.6,
  side: THREE.DoubleSide,
  depthWrite: false,
});
function part(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, cast = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  return m;
}

/** Ion Iliescu, the last boss: suit, glasses, smile, and a clock behind his head instead of a halo. */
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

  const ground = new THREE.Mesh(SHARED_GEO.ring, GROUND_MAT);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.12;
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

  // Three roses, the sign of his party in 2000
  const roses = new THREE.Group();
  roses.position.set(-0.3, 1.42, 0.52);
  for (const [x, y] of [[-0.09, 0], [0.09, 0], [0, 0.13]] as const) {
    const rose = part(SHARED_GEO.sphereLow, ROSE_MAT, x, y, 0.02, false);
    rose.scale.setScalar(0.09);
    roses.add(rose);
  }
  const stem = part(SHARED_GEO.box, LEAF_MAT, 0, -0.14, 0, false);
  stem.scale.set(0.05, 0.2, 0.04);
  roses.add(stem);
  roses.visible = false;
  body.add(roses);

  return {
    kind: "iliescu",
    root,
    groundGroup,
    body,
    halo,
    ground,
    roses,
    bodyMeshes,
    baseSuitMat: SUIT_MAT,
    flashing: false,
  };
}

export function updateIliescuRig(rig: IliescuRig, enemy: EnemyState, elapsed: number): void {
  const term = enemy.bossPhase;
  const rewinding = enemy.phaseTransitionTimer > 0;
  const leap = enemy.leapTimer ?? 0;
  const jump = leap > 0 ? Math.sin(Math.PI * Math.min(1, 1 - leap / LEAP_SEC)) * LEAP_HEIGHT : 0;
  const hover = 0.45 + Math.sin(elapsed * (2.8 + term)) * 0.18 + jump + (rewinding ? ABOVE_BALLOT_BOX : 0);
  rig.root.position.set(enemy.x, hover, enemy.z);
  rig.root.rotation.y = enemy.yaw;
  rig.root.scale.setScalar(enemy.scale);

  // His clock runs faster with each term, and backwards while he gets his time back
  rig.halo.rotation.z = elapsed * (rewinding ? 9 : -0.4 - term);
  rig.halo.scale.setScalar(0.9 + term * 0.12);
  rig.roses.visible = term === 3;
  rig.groundGroup.position.y = -hover / Math.max(0.1, enemy.scale);
  rig.ground.scale.setScalar(1.35 + (term - 1) * 0.2);

  const haloMat = term === 1 ? HALO_MAT : HALO_LATE_MAT;
  for (const child of rig.halo.children as THREE.Mesh[]) if (child.material !== haloMat) child.material = haloMat;

  rig.body.position.x = enemy.bossChargeTelegraph > 0 ? Math.sin(elapsed * 50) * 0.12 : 0;

  const wantFlash = bossFlash(enemy, elapsed);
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
}
