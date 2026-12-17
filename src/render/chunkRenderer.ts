import * as THREE from "three";
import type { BiomeKind, ChestBlueprint, ChunkBlueprint, PropBlueprint, TeleporterState } from "../game/types";
import { CHUNK_SIZE } from "../game/worldGen";
import { SHARED_GEO, SHARED_MAT, toon } from "./materials";

const GROUND_GEO = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE);
GROUND_GEO.rotateX(-Math.PI / 2);

const BIOME_GROUND_COLOR: Record<BiomeKind, string> = {
  plaza: "#bfa27e",
  teleporter: "#b99c7b",
  city: "#867c74",
  countryside: "#8b9b4e",
  mountain: "#667c68",
};

interface ChestVisual {
  id: string;
  root: THREE.Group;
  lid: THREE.Group;
  glow: THREE.Mesh;
  opened: boolean;
}

interface GrazingAnimalVisual {
  head: THREE.Group;
  basePitch: number;
  phase: number;
}

interface ChunkVisual {
  key: string;
  group: THREE.Group;
  fadeables: THREE.Object3D[];
  chests: ChestVisual[];
  animals: GrazingAnimalVisual[];
  teleporterRing?: THREE.Mesh;
  teleporterDome?: THREE.Mesh;
  teleporterCrystal?: THREE.Mesh;
}

function addBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(SHARED_GEO.box, mat);
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  parent.add(m);
  return m;
}

function buildBuilding(p: PropBlueprint): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  const wallMat = toon(p.color);
  const roofMat = toon("#5a3b45");
  const plinthMat = toon("#685f66");

  // Ground-floor concrete plinth, main Bucharest apartment facade & parapet roof cornice
  addBox(g, plinthMat, 0, 0.35, 0, p.w + 0.12, 0.7, p.d + 0.12);
  addBox(g, wallMat, 0, p.h / 2, 0, p.w, p.h, p.d);
  addBox(g, roofMat, 0, p.h + 0.16, 0, p.w + 0.32, 0.32, p.d + 0.32);

  // Multi-row glowing Golden Hour windows on all 4 facades (visible in 3rd-Person & Isometric)
  const floors = Math.max(2, Math.min(3, Math.floor(p.h / 2.0)));
  const colsZ = Math.max(2, Math.floor(p.w / 1.75));
  const colsX = Math.max(2, Math.floor(p.d / 1.75));
  for (let f = 0; f < floors; f++) {
    const wy = 1.45 + ((f + 0.35) / floors) * (p.h - 1.9);
    for (let i = 0; i < colsZ; i++) {
      const wx = ((i + 0.5) / colsZ - 0.5) * (p.w - 0.9);
      addBox(g, SHARED_MAT.windowGlow, wx, wy, p.d / 2 + 0.025, 0.7, 0.78, 0.05, false, false);
      addBox(g, SHARED_MAT.windowGlow, wx, wy, -p.d / 2 - 0.025, 0.7, 0.78, 0.05, false, false);
    }
    for (let i = 0; i < colsX; i++) {
      const wz = ((i + 0.5) / colsX - 0.5) * (p.d - 0.9);
      addBox(g, SHARED_MAT.windowGlow, p.w / 2 + 0.025, wy, wz, 0.05, 0.78, 0.7, false, false);
      addBox(g, SHARED_MAT.windowGlow, -p.w / 2 - 0.025, wy, wz, 0.05, 0.78, 0.7, false, false);
    }
  }
  return g;
}

function buildCar(p: PropBlueprint): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.rotY;
  const bodyMat = toon(p.color);

  // Chassis + cabin
  addBox(g, bodyMat, 0, 0.44, 0, 2.5, 0.54, 1.24);
  addBox(g, bodyMat, -0.1, 0.9, 0, 1.35, 0.44, 1.1);
  // Windshield & rear glass
  addBox(g, SHARED_MAT.windshield, 0.58, 0.9, 0, 0.06, 0.34, 0.96, false, false);
  addBox(g, SHARED_MAT.windshield, -0.78, 0.9, 0, 0.06, 0.34, 0.96, false, false);
  // Wheels
  for (const wx of [-0.78, 0.78]) {
    for (const wz of [-0.62, 0.62]) {
      const wheel = new THREE.Mesh(SHARED_GEO.cylinder8, SHARED_MAT.tire);
      wheel.position.set(wx, 0.24, wz);
      wheel.rotation.x = Math.PI / 2;
      wheel.scale.set(0.24, 0.16, 0.24);
      g.add(wheel);
    }
  }
  // Glowing Golden Hour headlights & taillights
  for (const wz of [-0.4, 0.4]) {
    addBox(g, SHARED_MAT.headlight, 1.26, 0.46, wz, 0.06, 0.16, 0.22, false, false);
    addBox(g, SHARED_MAT.taillight, -1.26, 0.46, wz, 0.06, 0.16, 0.22, false, false);
  }
  return g;
}

function buildColumn(p: PropBlueprint): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  const stone = toon(p.color);
  addBox(g, stone, 0, 0.2, 0, 1.25, 0.4, 1.25);
  const shaft = new THREE.Mesh(SHARED_GEO.cylinder8, stone);
  shaft.position.y = 0.4 + (p.h - 0.5) / 2;
  shaft.scale.set(0.45, p.h - 0.5, 0.45);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  g.add(shaft);
  addBox(g, stone, 0, p.h - 0.12, 0, 1.25, 0.28, 1.25);
  return g;
}

function buildTree(p: PropBlueprint): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  const trunk = new THREE.Mesh(SHARED_GEO.cylinder8, toon(p.accent ?? "#6b4730"));
  trunk.position.y = p.h * 0.28;
  trunk.scale.set(0.28, p.h * 0.56, 0.28);
  trunk.castShadow = true;
  g.add(trunk);

  const leafMat = toon(p.color);
  const crown1 = new THREE.Mesh(SHARED_GEO.sphereLow, leafMat);
  crown1.position.set(0, p.h * 0.68, 0);
  crown1.scale.set(1.1, 0.9, 1.1);
  crown1.castShadow = true;
  g.add(crown1);

  const crown2 = new THREE.Mesh(SHARED_GEO.sphereLow, leafMat);
  crown2.position.set(0.45, p.h * 0.56, 0.3);
  crown2.scale.set(0.68, 0.6, 0.68);
  g.add(crown2);
  return g;
}

function buildHaystack(p: PropBlueprint): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.rotY;
  const hayMat = toon(p.color);
  const bandMat = toon(p.accent ?? "#b6842d");
  const r = p.w * 0.5;

  const base = new THREE.Mesh(SHARED_GEO.cylinder8, hayMat);
  base.position.y = p.h * 0.24;
  base.scale.set(r * 0.96, p.h * 0.48, r * 0.96);
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  const band = new THREE.Mesh(SHARED_GEO.cylinder8, bandMat);
  band.position.y = p.h * 0.42;
  band.scale.set(r * 0.99, 0.16, r * 0.99);
  g.add(band);

  const cap = new THREE.Mesh(SHARED_GEO.cone, hayMat);
  cap.position.y = p.h * 0.72;
  cap.scale.set(r * 1.02, p.h * 0.62, r * 1.02);
  cap.castShadow = true;
  g.add(cap);
  return g;
}

function buildCottage(p: PropBlueprint): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  const wallMat = toon(p.color);
  const roofMat = toon(p.accent ?? "#b84a36");
  const woodMat = toon("#6b4428");
  const wallH = p.h * 0.64;

  // Whitewashed walls + wooden plinth
  addBox(g, woodMat, 0, 0.16, 0, p.w + 0.1, 0.32, p.d + 0.1);
  addBox(g, wallMat, 0, wallH / 2 + 0.16, 0, p.w, wallH, p.d);

  // Steep terracotta pitched hip roof (4-sided pyramid cone rotated 45 deg)
  const roof = new THREE.Mesh(SHARED_GEO.cone4, roofMat);
  roof.position.y = wallH + 0.16 + p.h * 0.28;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set((p.w + 0.8) * 0.72, p.h * 0.56, (p.d + 0.8) * 0.72);
  roof.castShadow = true;
  g.add(roof);

  // Warm wood door + glowing windows on front/back & sides
  addBox(g, woodMat, 0, 0.88, p.d / 2 + 0.03, 0.85, 1.45, 0.08, false, false);
  for (const sx of [-1, 1]) {
    addBox(g, SHARED_MAT.windowGlow, sx * (p.w * 0.3), wallH * 0.62, p.d / 2 + 0.03, 0.68, 0.68, 0.06, false, false);
    addBox(g, SHARED_MAT.windowGlow, sx * (p.w * 0.3), wallH * 0.62, -p.d / 2 - 0.03, 0.68, 0.68, 0.06, false, false);
  }
  addBox(g, SHARED_MAT.windowGlow, p.w / 2 + 0.03, wallH * 0.62, 0, 0.06, 0.68, 0.72, false, false);
  addBox(g, SHARED_MAT.windowGlow, -p.w / 2 - 0.03, wallH * 0.62, 0, 0.06, 0.68, 0.72, false, false);
  return g;
}

function buildFence(p: PropBlueprint): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  const woodMat = toon(p.color);
  const horiz = p.w >= p.d;
  const span = horiz ? p.w : p.d;

  for (const frac of [-0.45, 0, 0.45]) {
    const ox = horiz ? frac * span : 0;
    const oz = horiz ? 0 : frac * span;
    addBox(g, woodMat, ox, p.h * 0.5, oz, 0.18, p.h, 0.18);
  }
  for (const ry of [0.35, 0.74]) {
    addBox(g, woodMat, 0, ry, 0, horiz ? span : 0.12, 0.12, horiz ? 0.12 : span);
  }
  return g;
}

function buildGrazingAnimal(p: PropBlueprint): { root: THREE.Group; anim: GrazingAnimalVisual } {
  const root = new THREE.Group();
  root.position.set(p.x, 0, p.z);
  root.rotation.y = p.rotY;

  const isCow = p.kind === "cow";
  const bodyMat = toon(p.color);
  const accentMat = toon(p.accent ?? (isCow ? "#5c3d28" : "#2f2c33"));
  const hornMat = toon("#e6d8b5");

  const bodyY = isCow ? 0.76 : 0.54;
  const bodyW = isCow ? 0.62 : 0.54;
  const bodyH = isCow ? 0.58 : 0.44;
  const bodyL = isCow ? 1.18 : 0.78;

  // Stylized low-poly torso
  if (isCow) {
    addBox(root, bodyMat, 0, bodyY, 0, bodyW, bodyH, bodyL);
    // Brown cow patches
    addBox(root, accentMat, 0.05, bodyY + 0.05, -0.1, bodyW + 0.04, bodyH * 0.65, bodyL * 0.42, false, false);
  } else {
    const wool = new THREE.Mesh(SHARED_GEO.sphereLow, bodyMat);
    wool.position.set(0, bodyY, 0);
    wool.scale.set(bodyW * 0.62, bodyH * 0.65, bodyL * 0.65);
    wool.castShadow = true;
    root.add(wool);
  }

  // 4 legs
  const legH = isCow ? 0.52 : 0.36;
  const lx = bodyW * 0.34;
  const lz = bodyL * 0.34;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(root, accentMat, sx * lx, legH / 2, sz * lz, 0.12, legH, 0.12);
    }
  }

  // Articulated grazing head group
  const head = new THREE.Group();
  head.position.set(0, bodyY + (isCow ? 0.12 : 0.08), bodyL * 0.5);
  const headMat = isCow ? bodyMat : accentMat;
  addBox(head, headMat, 0, -0.06, 0.2, isCow ? 0.36 : 0.26, isCow ? 0.34 : 0.24, isCow ? 0.42 : 0.32);
  if (isCow) {
    addBox(head, accentMat, 0, -0.14, 0.38, 0.32, 0.16, 0.14, false, false);
    for (const sx of [-1, 1]) {
      addBox(head, hornMat, sx * 0.18, 0.14, 0.14, 0.07, 0.16, 0.07, false, false);
    }
  } else {
    // Little wool cap on sheep's forehead
    const tuft = new THREE.Mesh(SHARED_GEO.sphereLow, bodyMat);
    tuft.position.set(0, 0.1, 0.14);
    tuft.scale.set(0.14, 0.11, 0.14);
    head.add(tuft);
  }
  const basePitch = 0.42;
  head.rotation.x = basePitch;
  root.add(head);

  return { root, anim: { head, basePitch, phase: p.x * 0.7 + p.z * 0.9 } };
}

function buildPine(p: PropBlueprint): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  const trunk = new THREE.Mesh(SHARED_GEO.cylinder8, toon(p.accent ?? "#593b28"));
  trunk.position.y = p.h * 0.16;
  trunk.scale.set(0.28, p.h * 0.32, 0.28);
  trunk.castShadow = true;
  g.add(trunk);

  const foliage = toon(p.color);
  const tiers: [number, number, number][] = [
    [0.4, 1.32, 0.38],
    [0.64, 1.02, 0.36],
    [0.85, 0.68, 0.32],
  ];
  for (const [yFrac, rScale, hFrac] of tiers) {
    const cone = new THREE.Mesh(SHARED_GEO.cone, foliage);
    cone.position.y = p.h * yFrac;
    cone.scale.set(rScale, p.h * hFrac, rScale);
    cone.castShadow = true;
    g.add(cone);
  }
  return g;
}

function buildCabin(p: PropBlueprint): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  const logMat = toon(p.color);
  const stoneMat = toon("#68707c");
  const roofMat = toon(p.accent ?? "#3e3a48");
  const snowMat = toon("#dce5ed");
  const wallH = p.h * 0.56;

  // Stone base + timber chalet walls
  addBox(g, stoneMat, 0, 0.25, 0, p.w + 0.16, 0.5, p.d + 0.16);
  addBox(g, logMat, 0, 0.5 + wallH / 2, 0, p.w, wallH, p.d);

  // Steep alpine roof + snow-dusted cap
  const roof = new THREE.Mesh(SHARED_GEO.cone4, roofMat);
  roof.position.y = 0.5 + wallH + p.h * 0.26;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set((p.w + 1.0) * 0.74, p.h * 0.54, (p.d + 1.0) * 0.74);
  roof.castShadow = true;
  g.add(roof);

  const snowCap = new THREE.Mesh(SHARED_GEO.cone4, snowMat);
  snowCap.position.y = 0.5 + wallH + p.h * 0.42;
  snowCap.rotation.y = Math.PI / 4;
  snowCap.scale.set((p.w + 0.3) * 0.42, p.h * 0.24, (p.d + 0.3) * 0.42);
  g.add(snowCap);

  // Glowing alpine windows on all 4 facades
  for (const sx of [-1, 1]) {
    addBox(g, SHARED_MAT.windowGlow, sx * (p.w * 0.28), 0.5 + wallH * 0.56, p.d / 2 + 0.03, 0.72, 0.72, 0.06, false, false);
    addBox(g, SHARED_MAT.windowGlow, sx * (p.w * 0.28), 0.5 + wallH * 0.56, -p.d / 2 - 0.03, 0.72, 0.72, 0.06, false, false);
  }
  addBox(g, SHARED_MAT.windowGlow, p.w / 2 + 0.03, 0.5 + wallH * 0.56, 0, 0.06, 0.72, 0.78, false, false);
  addBox(g, SHARED_MAT.windowGlow, -p.w / 2 - 0.03, 0.5 + wallH * 0.56, 0, 0.06, 0.72, 0.78, false, false);
  return g;
}

function buildDumpster(p: PropBlueprint): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.rotY;
  const binGreen = toon(p.color);
  const binGrey = toon(p.accent ?? "#4b5563");
  const lidDark = toon("#262b33");
  const bagMat = toon("#1f2229");

  // Left green municipal container (lid propped open for scavenging bears!)
  addBox(g, binGreen, -0.68, 0.62, 0, 1.2, 1.05, 1.15);
  const lid1 = addBox(g, lidDark, -0.68, 1.24, -0.45, 1.24, 0.12, 1.18);
  lid1.rotation.x = -0.58;

  // Right slate container (closed lid)
  addBox(g, binGrey, 0.68, 0.62, 0, 1.2, 1.05, 1.15);
  addBox(g, lidDark, 0.68, 1.18, 0, 1.24, 0.12, 1.18);

  // Scattered dark trash bags spilling around the bins
  const bags: [number, number, number, number][] = [
    [-0.95, 0.26, 0.76, 0.34],
    [-0.28, 0.24, 0.82, 0.29],
    [0.52, 0.22, 0.78, 0.26],
  ];
  for (const [bx, by, bz, bs] of bags) {
    const bag = new THREE.Mesh(SHARED_GEO.sphereLow, bagMat);
    bag.position.set(bx, by, bz);
    bag.scale.set(bs * 1.15, bs * 0.88, bs);
    bag.castShadow = true;
    g.add(bag);
  }
  return g;
}

function buildChest(cb: ChestBlueprint, opened: boolean): ChestVisual {
  const root = new THREE.Group();
  root.position.set(cb.x, 0, cb.z);
  root.rotation.y = cb.rotY;

  addBox(root, SHARED_MAT.chestWood, 0, 0.42, 0, 1.35, 0.78, 0.95);
  addBox(root, SHARED_MAT.goldTrim, 0, 0.42, 0, 1.42, 0.14, 1.0);

  const lid = new THREE.Group();
  lid.position.set(0, 0.82, -0.45);
  addBox(lid, SHARED_MAT.chestWood, 0, 0.18, 0.45, 1.36, 0.34, 0.96);
  addBox(lid, SHARED_MAT.goldTrim, 0, 0.18, 0.94, 0.24, 0.26, 0.08, false, false);
  lid.rotation.x = opened ? -1.4 : 0;
  root.add(lid);

  const glow = new THREE.Mesh(
    SHARED_GEO.ring,
    new THREE.MeshBasicMaterial({
      color: "#ffd966",
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.06;
  glow.scale.setScalar(1.35);
  glow.visible = !opened;
  root.add(glow);

  return { id: cb.id, root, lid, glow, opened };
}

export class ChunkRenderer {
  private readonly parent: THREE.Group;
  private readonly visuals = new Map<string, ChunkVisual>();
  private readonly chestIndex = new Map<string, ChestVisual>();

  constructor(scene: THREE.Scene) {
    this.parent = new THREE.Group();
    scene.add(this.parent);
  }

  private buildChunk(bp: ChunkBlueprint, openedChestIds: Record<string, true>): ChunkVisual {
    const group = new THREE.Group();
    const fadeables: THREE.Object3D[] = [];
    const chests: ChestVisual[] = [];
    const animals: GrazingAnimalVisual[] = [];
    let teleporterRing: THREE.Mesh | undefined;
    let teleporterDome: THREE.Mesh | undefined;
    let teleporterCrystal: THREE.Mesh | undefined;

    const cxWorld = bp.cx * CHUNK_SIZE;
    const czWorld = bp.cz * CHUNK_SIZE;

    const ground = new THREE.Mesh(GROUND_GEO, toon(BIOME_GROUND_COLOR[bp.biome]));
    ground.position.set(cxWorld, 0, czWorld);
    ground.receiveShadow = true;
    group.add(ground);

    for (const p of bp.props) {
      switch (p.kind) {
        case "plazaTile":
        case "road":
        case "dirtRoad": {
          addBox(group, toon(p.color), p.x, p.h / 2, p.z, p.w, p.h, p.d, false, true);
          if (p.accent && p.kind === "plazaTile") {
            addBox(group, toon(p.accent), p.x, p.h + 0.01, p.z, p.w - 1.4, 0.03, p.d - 1.4, false, true);
          }
          break;
        }
        case "crosswalk": {
          const horiz = p.w < p.d;
          for (let i = -2; i <= 2; i++) {
            const ox = horiz ? 0 : i * 1.25;
            const oz = horiz ? i * 1.25 : 0;
            addBox(
              group,
              toon(p.color),
              p.x + ox,
              p.h / 2 + 0.01,
              p.z + oz,
              horiz ? p.w : 0.65,
              0.04,
              horiz ? 0.65 : p.d,
              false,
              true,
            );
          }
          break;
        }
        case "building": {
          const b = buildBuilding(p);
          group.add(b);
          fadeables.push(b);
          break;
        }
        case "car": {
          group.add(buildCar(p));
          break;
        }
        case "streetlamp": {
          const lamp = new THREE.Group();
          lamp.position.set(p.x, 0, p.z);
          const pole = new THREE.Mesh(SHARED_GEO.cylinder8, SHARED_MAT.darkTrim);
          pole.position.y = p.h / 2;
          pole.scale.set(0.11, p.h, 0.11);
          pole.castShadow = true;
          lamp.add(pole);
          const bulb = new THREE.Mesh(SHARED_GEO.sphereLow, SHARED_MAT.lampGlow);
          bulb.position.y = p.h + 0.12;
          bulb.scale.setScalar(0.32);
          lamp.add(bulb);
          group.add(lamp);
          break;
        }
        case "column": {
          const col = buildColumn(p);
          group.add(col);
          fadeables.push(col);
          break;
        }
        case "tree": {
          const tree = buildTree(p);
          group.add(tree);
          fadeables.push(tree);
          break;
        }
        case "haystack": {
          group.add(buildHaystack(p));
          break;
        }
        case "cottage": {
          const cot = buildCottage(p);
          group.add(cot);
          fadeables.push(cot);
          break;
        }
        case "fence": {
          group.add(buildFence(p));
          break;
        }
        case "sheep":
        case "cow": {
          const built = buildGrazingAnimal(p);
          group.add(built.root);
          animals.push(built.anim);
          break;
        }
        case "pine": {
          const pine = buildPine(p);
          group.add(pine);
          fadeables.push(pine);
          break;
        }
        case "cabin": {
          const cab = buildCabin(p);
          group.add(cab);
          fadeables.push(cab);
          break;
        }
        case "dumpster": {
          group.add(buildDumpster(p));
          break;
        }
        case "rock": {
          const rock = new THREE.Mesh(SHARED_GEO.octa, toon(p.color));
          rock.position.set(p.x, p.h * 0.42, p.z);
          rock.rotation.y = p.rotY;
          rock.scale.set(p.w * 0.52, p.h * 0.58, p.d * 0.48);
          rock.castShadow = true;
          rock.receiveShadow = true;
          group.add(rock);
          break;
        }
        case "teleporter": {
          const tpGroup = new THREE.Group();
          tpGroup.position.set(p.x, 0, p.z);
          addBox(tpGroup, toon("#56436b"), 0, 0.3, 0, 3.2, 0.6, 3.2);
          addBox(tpGroup, SHARED_MAT.goldTrim, 0, 0.66, 0, 2.4, 0.16, 2.4);
          teleporterCrystal = new THREE.Mesh(SHARED_GEO.octa, new THREE.MeshBasicMaterial({ color: "#ffd966" }));
          teleporterCrystal.position.y = 2.6;
          teleporterCrystal.scale.set(0.75, 1.45, 0.75);
          tpGroup.add(teleporterCrystal);

          teleporterRing = new THREE.Mesh(
            new THREE.RingGeometry(15.5, 16.0, 56),
            new THREE.MeshBasicMaterial({
              color: "#ffd966",
              transparent: true,
              opacity: 0.48,
              side: THREE.DoubleSide,
              depthWrite: false,
            }),
          );
          teleporterRing.rotation.x = -Math.PI / 2;
          teleporterRing.position.y = 0.1;
          tpGroup.add(teleporterRing);

          teleporterDome = new THREE.Mesh(
            new THREE.SphereGeometry(16, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2),
            new THREE.MeshBasicMaterial({
              color: "#66f0ff",
              transparent: true,
              opacity: 0.11,
              side: THREE.DoubleSide,
              depthWrite: false,
            }),
          );
          teleporterDome.visible = false;
          tpGroup.add(teleporterDome);

          group.add(tpGroup);
          break;
        }
        default:
          break;
      }
    }

    for (const cb of bp.chests) {
      const cv = buildChest(cb, Boolean(openedChestIds[cb.id]));
      group.add(cv.root);
      chests.push(cv);
      this.chestIndex.set(cb.id, cv);
    }

    this.parent.add(group);
    return { key: bp.key, group, fadeables, chests, animals, teleporterRing, teleporterDome, teleporterCrystal };
  }

  sync(
    activeChunks: Record<string, ChunkBlueprint>,
    openedChestIds: Record<string, true>,
    teleporter: TeleporterState,
    elapsed: number,
  ): void {
    for (const key of Object.keys(activeChunks)) {
      if (!this.visuals.has(key)) {
        const vis = this.buildChunk(activeChunks[key]!, openedChestIds);
        this.visuals.set(key, vis);
      }
    }

    for (const [key, vis] of this.visuals) {
      if (!activeChunks[key]) {
        this.parent.remove(vis.group);
        for (const c of vis.chests) this.chestIndex.delete(c.id);
        vis.teleporterRing?.geometry.dispose();
        (vis.teleporterRing?.material as THREE.Material | undefined)?.dispose();
        vis.teleporterDome?.geometry.dispose();
        (vis.teleporterDome?.material as THREE.Material | undefined)?.dispose();
        (vis.teleporterCrystal?.material as THREE.Material | undefined)?.dispose();
        for (const c of vis.chests) (c.glow.material as THREE.Material).dispose();
        this.visuals.delete(key);
      }
    }

    for (const vis of this.visuals.values()) {
      for (let i = 0; i < vis.animals.length; i++) {
        const a = vis.animals[i]!;
        a.head.rotation.x = a.basePitch + Math.sin(elapsed * 2.1 + a.phase) * 0.24;
      }
      for (const c of vis.chests) {
        const isOpen = Boolean(openedChestIds[c.id]);
        if (isOpen && !c.opened) {
          c.opened = true;
          c.glow.visible = false;
        }
        const targetLid = c.opened ? -1.45 : 0;
        c.lid.rotation.x += (targetLid - c.lid.rotation.x) * 0.18;
        if (!c.opened) {
          const s = 1.25 + Math.sin(elapsed * 4.5 + c.root.position.x) * 0.12;
          c.glow.scale.setScalar(s);
        }
      }
      if (vis.teleporterCrystal) {
        vis.teleporterCrystal.rotation.y = elapsed * (teleporter.activated ? 2.6 : 0.9);
        vis.teleporterCrystal.position.y = 2.6 + Math.sin(elapsed * 2.5) * 0.25;
        const mat = vis.teleporterCrystal.material as THREE.MeshBasicMaterial;
        mat.color.set(teleporter.bossDefeated ? "#52d17a" : teleporter.activated ? "#66f0ff" : "#ffd966");
      }
      if (vis.teleporterDome) {
        vis.teleporterDome.visible = teleporter.activated;
        const dMat = vis.teleporterDome.material as THREE.MeshBasicMaterial;
        dMat.opacity = 0.08 + teleporter.charge * 0.12;
      }
      if (vis.teleporterRing) {
        const rMat = vis.teleporterRing.material as THREE.MeshBasicMaterial;
        rMat.color.set(teleporter.bossDefeated ? "#52d17a" : teleporter.activated ? "#66f0ff" : "#ffd966");
        rMat.opacity = teleporter.activated ? 0.72 : 0.32 + Math.sin(elapsed * 3) * 0.1;
      }
    }
  }

  getFadeables(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const vis of this.visuals.values()) {
      for (let i = 0; i < vis.fadeables.length; i++) out.push(vis.fadeables[i]!);
    }
    return out;
  }

  reset(): void {
    this.sync({}, {}, { x: 0, z: 0, cx: 0, cz: 0, activated: false, charge: 0, bossId: null, bossDefeated: false, chargeRadius: 16 }, 0);
  }
}
