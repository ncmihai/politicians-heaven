import * as THREE from "three";
import type { BiomeKind, ChestBlueprint, ChunkBlueprint, PropBlueprint, TeleporterState } from "../game/types";
import { CHUNK_SIZE } from "../game/worldGen";
import { SHARED_GEO, SHARED_MAT, toon } from "./materials";

const GROUND_GEO = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE);
GROUND_GEO.rotateX(-Math.PI / 2);

const BIOME_GROUND_COLOR: Record<BiomeKind, string> = {
  plaza: "#bfa27e",
  teleporter: "#b99c7b",
  city: "#8f8378",
  temple: "#c7ad84",
  park: "#8d9c52",
};

interface ChestVisual {
  id: string;
  root: THREE.Group;
  lid: THREE.Group;
  glow: THREE.Mesh;
  opened: boolean;
}

interface ChunkVisual {
  key: string;
  group: THREE.Group;
  fadeables: THREE.Object3D[];
  chests: ChestVisual[];
  teleporterRing?: THREE.Mesh;
  teleporterDome?: THREE.Mesh;
  teleporterCrystal?: THREE.Mesh;
  braziers: THREE.Mesh[];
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
  const roofMat = toon("#6b3c46");

  // Main facade + cornice roof trim
  addBox(g, wallMat, 0, p.h / 2, 0, p.w, p.h, p.d);
  addBox(g, roofMat, 0, p.h + 0.14, 0, p.w + 0.3, 0.28, p.d + 0.3);

  // Glowing Golden Hour windows on front (+Z) and right (+X) visible to isometric camera
  const colsZ = Math.max(2, Math.floor(p.w / 1.8));
  for (let i = 0; i < colsZ; i++) {
    const wx = ((i + 0.5) / colsZ - 0.5) * (p.w - 0.9);
    addBox(g, SHARED_MAT.windowGlow, wx, p.h * 0.62, p.d / 2 + 0.02, 0.72, 0.85, 0.05, false, false);
  }
  const colsX = Math.max(2, Math.floor(p.d / 1.8));
  for (let i = 0; i < colsX; i++) {
    const wz = ((i + 0.5) / colsX - 0.5) * (p.d - 0.9);
    addBox(g, SHARED_MAT.windowGlow, p.w / 2 + 0.02, p.h * 0.62, wz, 0.05, 0.85, 0.72, false, false);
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

function buildColumn(p: PropBlueprint, broken: boolean): THREE.Group {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  const stone = toon(p.color);
  // Plinth base
  addBox(g, stone, 0, 0.2, 0, 1.25, 0.4, 1.25);
  // Fluted shaft
  const shaft = new THREE.Mesh(SHARED_GEO.cylinder8, stone);
  shaft.position.y = 0.4 + (p.h - 0.5) / 2;
  shaft.scale.set(0.45, p.h - 0.5, 0.45);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  g.add(shaft);
  if (!broken) {
    // Capital
    addBox(g, stone, 0, p.h - 0.12, 0, 1.25, 0.28, 1.25);
  }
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

function buildChest(cb: ChestBlueprint, opened: boolean): ChestVisual {
  const root = new THREE.Group();
  root.position.set(cb.x, 0, cb.z);
  root.rotation.y = cb.rotY;

  // Wooden base + gold bands
  addBox(root, SHARED_MAT.chestWood, 0, 0.42, 0, 1.35, 0.78, 0.95);
  addBox(root, SHARED_MAT.goldTrim, 0, 0.42, 0, 1.42, 0.14, 1.0);

  // Hinged lid group
  const lid = new THREE.Group();
  lid.position.set(0, 0.82, -0.45);
  addBox(lid, SHARED_MAT.chestWood, 0, 0.18, 0.45, 1.36, 0.34, 0.96);
  addBox(lid, SHARED_MAT.goldTrim, 0, 0.18, 0.94, 0.24, 0.26, 0.08, false, false);
  lid.rotation.x = opened ? -1.4 : 0;
  root.add(lid);

  // Golden pulsing ground highlight ring (hidden once opened)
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
    const braziers: THREE.Mesh[] = [];
    let teleporterRing: THREE.Mesh | undefined;
    let teleporterDome: THREE.Mesh | undefined;
    let teleporterCrystal: THREE.Mesh | undefined;

    const cxWorld = bp.cx * CHUNK_SIZE;
    const czWorld = bp.cz * CHUNK_SIZE;

    // Ground plane
    const ground = new THREE.Mesh(GROUND_GEO, toon(BIOME_GROUND_COLOR[bp.biome]));
    ground.position.set(cxWorld, 0, czWorld);
    ground.receiveShadow = true;
    group.add(ground);

    for (const p of bp.props) {
      switch (p.kind) {
        case "plazaTile":
        case "road": {
          const m = addBox(group, toon(p.color), p.x, p.h / 2, p.z, p.w, p.h, p.d, false, true);
          if (p.accent && p.kind === "plazaTile") {
            addBox(group, toon(p.accent), p.x, p.h + 0.01, p.z, p.w - 1.4, 0.03, p.d - 1.4, false, true);
          }
          void m;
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
        case "column":
        case "brokenColumn": {
          const col = buildColumn(p, p.kind === "brokenColumn");
          group.add(col);
          if (p.kind === "column") fadeables.push(col);
          break;
        }
        case "brazier": {
          const bowl = new THREE.Mesh(SHARED_GEO.cylinder8, toon(p.color));
          bowl.position.set(p.x, 0.6, p.z);
          bowl.scale.set(0.42, 1.15, 0.42);
          bowl.castShadow = true;
          group.add(bowl);
          const flame = new THREE.Mesh(SHARED_GEO.octa, SHARED_MAT.fireGlow);
          flame.position.set(p.x, 1.38, p.z);
          flame.scale.set(0.32, 0.48, 0.32);
          group.add(flame);
          braziers.push(flame);
          break;
        }
        case "altar": {
          addBox(group, toon(p.color), p.x, 0.55, p.z, p.w, 1.1, p.d);
          addBox(group, SHARED_MAT.goldTrim, p.x, 1.15, p.z, p.w * 0.72, 0.12, p.d * 0.72);
          break;
        }
        case "tree": {
          const tree = buildTree(p);
          group.add(tree);
          fadeables.push(tree);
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
          // Stepped pedestal
          addBox(tpGroup, toon("#56436b"), 0, 0.3, 0, 3.2, 0.6, 3.2);
          addBox(tpGroup, SHARED_MAT.goldTrim, 0, 0.66, 0, 2.4, 0.16, 2.4);
          // Floating glowing crystal monolith
          teleporterCrystal = new THREE.Mesh(
            SHARED_GEO.octa,
            new THREE.MeshBasicMaterial({ color: "#ffd966" }),
          );
          teleporterCrystal.position.y = 2.6;
          teleporterCrystal.scale.set(0.75, 1.45, 0.75);
          tpGroup.add(teleporterCrystal);

          // 16u Charge zone ring on ground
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

          // Translucent dome visible once activated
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
    return { key: bp.key, group, fadeables, chests, teleporterRing, teleporterDome, teleporterCrystal, braziers };
  }

  sync(
    activeChunks: Record<string, ChunkBlueprint>,
    openedChestIds: Record<string, true>,
    teleporter: TeleporterState,
    elapsed: number,
  ): void {
    // Add newly entered chunks
    for (const key of Object.keys(activeChunks)) {
      if (!this.visuals.has(key)) {
        const vis = this.buildChunk(activeChunks[key]!, openedChestIds);
        this.visuals.set(key, vis);
      }
    }

    // Remove exited chunks
    for (const [key, vis] of this.visuals) {
      if (!activeChunks[key]) {
        this.parent.remove(vis.group);
        for (const c of vis.chests) this.chestIndex.delete(c.id);
        // Dispose only per-chunk non-shared materials/geometries (teleporter dome/ring/crystal, chest glow)
        vis.teleporterRing?.geometry.dispose();
        (vis.teleporterRing?.material as THREE.Material | undefined)?.dispose();
        vis.teleporterDome?.geometry.dispose();
        (vis.teleporterDome?.material as THREE.Material | undefined)?.dispose();
        (vis.teleporterCrystal?.material as THREE.Material | undefined)?.dispose();
        for (const c of vis.chests) (c.glow.material as THREE.Material).dispose();
        this.visuals.delete(key);
      }
    }

    // Animate chests, braziers, and Teleporter
    for (const vis of this.visuals.values()) {
      for (const f of vis.braziers) {
        const pulse = 0.88 + Math.sin(elapsed * 11 + f.position.x) * 0.16;
        f.scale.set(0.3 * pulse, 0.48 * pulse, 0.3 * pulse);
        f.rotation.y = elapsed * 2;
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
