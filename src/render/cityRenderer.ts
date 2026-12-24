import * as THREE from "three";
import { STATIONS, type StationId } from "../game/city";
import { isTeleporterSealed } from "../game/simulation";
import type { ChestBlueprint, ChunkBlueprint, RunState } from "../game/types";
import { CHUNK_SIZE } from "../game/worldGen";
import { drawBlock, drawGround, touchesCity } from "./blocks";
import { buildCityStatic } from "./cityStatic";
import { Landmarks } from "./landmarks";
import { GROUND, HOUSES, HOUSE_SHADOWS, SHARED_GEO, SHARED_MAT, figure, makeTextSprite, toon } from "./materials";
import { Pen } from "./meshPen";
import { INK } from "./palette";

interface ChestVisual {
  id: string;
  root: THREE.Group;
  lid: THREE.Group;
  glow: THREE.Mesh;
  opened: boolean;
}

interface ChunkVisual {
  meshes: THREE.Mesh[];
  chests: ChestVisual[];
}

function addBox(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, castShadow = true): THREE.Mesh {
  const m = new THREE.Mesh(SHARED_GEO.box, mat);
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

const flatInk = (color: string, opacity: number): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });

function buildChest(cb: ChestBlueprint, opened: boolean): ChestVisual {
  const root = new THREE.Group();
  root.position.set(cb.x, 0, cb.z);
  root.rotation.y = cb.rotY;
  addBox(root, SHARED_MAT.chestWood, 0, 0.42, 0, 1.35, 0.78, 0.95);
  addBox(root, SHARED_MAT.goldTrim, 0, 0.42, 0, 1.42, 0.14, 1.0);

  const lid = new THREE.Group();
  lid.position.set(0, 0.82, -0.45);
  addBox(lid, SHARED_MAT.chestWood, 0, 0.18, 0.45, 1.36, 0.34, 0.96);
  addBox(lid, SHARED_MAT.goldTrim, 0, 0.18, 0.94, 0.24, 0.26, 0.08, false);
  lid.rotation.x = opened ? -1.4 : 0;
  root.add(lid);

  const glow = new THREE.Mesh(SHARED_GEO.ring, flatInk(INK.yellow, 0.9));
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.28; // chests also stand on plaza tiles
  glow.scale.setScalar(1.35);
  glow.visible = !opened;
  root.add(glow);
  return { id: cb.id, root, lid, glow, opened };
}

/** The polling station: a giant ballot box with a tricolour ribbon, the ring to stay in, and a board with the news. */
class StationVisual {
  readonly root = new THREE.Group();
  private readonly ballot: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private readonly dome: THREE.Mesh;
  private readonly shut: THREE.Sprite;
  private readonly won: THREE.Sprite;

  constructor(readonly id: StationId) {
    const { x, z } = STATIONS[id];
    const root = this.root;
    root.position.set(x, 0, z);
    addBox(root, toon("#b9c2e8"), 0, 0.3, 0, 3.2, 0.6, 3.2);
    addBox(root, figure("#ffffff"), 0, 1.7, 0, 2.2, 2.2, 2.2);
    [INK.blue, INK.yellow, INK.red].forEach((color, i) => addBox(root, figure(color), 0, 1.75 - i * 0.24, 0, 2.26, 0.24, 2.26, false));
    addBox(root, figure(INK.navy), 0, 2.88, 0, 2.4, 0.18, 2.4);
    addBox(root, figure("#ffffff"), 0, 2.98, 0, 1.3, 0.04, 0.26, false);
    this.ballot = new THREE.Mesh(SHARED_GEO.box, new THREE.MeshBasicMaterial({ color: INK.yellow }));
    this.ballot.scale.set(0.95, 1.25, 0.08);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(15.5, 16, 56), flatInk(INK.yellow, 0.48));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.28; // above the plaza tile it is drawn on
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(16, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), flatInk(INK.blue, 0.05));
    this.shut = makeTextSprite("ÎNCHIS", "#ffffff", INK.navy);
    this.won = makeTextSprite("VOTAT", INK.red, "#ffffff");
    for (const sprite of [this.shut, this.won]) {
      sprite.scale.set(4.4, 1.1, 1);
      sprite.position.y = 4.4;
    }
    root.add(this.ballot, this.ring, this.dome, this.shut, this.won);
  }

  /** Pale while it is not your turn there, yellow when you can use it, blue while the votes are being counted. */
  sync(state: RunState, elapsed: number): void {
    const tp = state.teleporter;
    const here = tp.station === this.id && tp.chosen;
    const counting = here && tp.activated;
    const won = state.voted.includes(this.id) || (here && state.phase === "stageclear");
    const open = here || (!tp.chosen && state.open.includes(this.id));
    const color = counting && !tp.bossDefeated ? INK.blue : here && isTeleporterSealed(tp) && !tp.activated ? "#aab5e2" : INK.yellow;
    this.won.visible = won;
    this.shut.visible = !won && !open;
    this.ballot.visible = !won && open;
    const drop = counting ? (elapsed * 0.9) % 1 : 0;
    this.ballot.rotation.y = counting ? 0 : elapsed * 0.9;
    this.ballot.position.y = counting ? 4.6 - drop * drop * 1.7 : 4.2 + Math.sin(elapsed * 2.5) * 0.18;
    (this.ballot.material as THREE.MeshBasicMaterial).color.set(color);
    this.dome.visible = counting;
    (this.dome.material as THREE.MeshBasicMaterial).opacity = 0.03 + tp.charge * 0.05;
    this.ring.visible = open && !won;
    const ink = this.ring.material as THREE.MeshBasicMaterial;
    ink.color.set(color);
    ink.opacity = counting ? 0.8 : 0.45 + Math.sin(elapsed * 3) * 0.12;
  }
}

/** Chunks drawn in one frame once a run is going: walking into new streets must never make the game stutter. */
const CHUNKS_PER_FRAME = 1;

export class CityRenderer {
  private readonly parent = new THREE.Group();
  private readonly chunks = new Map<string, ChunkVisual>();
  private readonly stations = (Object.keys(STATIONS) as StationId[]).map((id) => new StationVisual(id));
  private readonly landmarks = new Landmarks();

  constructor(scene: THREE.Scene) {
    this.parent.add(buildCityStatic(), this.landmarks.group, ...this.stations.map((s) => s.root));
    scene.add(this.parent);
  }

  private drawChunk(chunk: ChunkBlueprint, opened: Record<string, true>): ChunkVisual {
    const visual: ChunkVisual = { meshes: [], chests: [] };
    const add = (pen: Pen, material: THREE.Material, shadows: boolean): void => {
      if (pen.empty) return;
      const mesh = new THREE.Mesh(pen.geometry(), material);
      mesh.receiveShadow = true;
      mesh.castShadow = shadows;
      if (shadows) mesh.customDepthMaterial = HOUSE_SHADOWS;
      // Hills raise things past what the camera thinks they reach
      mesh.geometry.boundingSphere!.radius += 8;
      this.parent.add(mesh);
      visual.meshes.push(mesh);
    };
    if (touchesCity(chunk.cx, chunk.cz)) {
      const ground = new Pen();
      const block = new Pen();
      drawGround(ground, chunk);
      drawBlock(block, chunk);
      add(ground, GROUND, false);
      add(block, HOUSES, true);
    }
    for (const cb of chunk.chests) {
      const chest = buildChest(cb, Boolean(opened[cb.id]));
      this.parent.add(chest.root);
      visual.chests.push(chest);
    }
    return visual;
  }

  private dropChunk(key: string): void {
    const visual = this.chunks.get(key)!;
    for (const m of visual.meshes) {
      this.parent.remove(m);
      m.geometry.dispose();
    }
    for (const c of visual.chests) {
      this.parent.remove(c.root);
      (c.glow.material as THREE.Material).dispose();
    }
    this.chunks.delete(key);
  }

  sync(state: RunState, elapsed: number, focus: { x: number; z: number }): void {
    for (const key of this.chunks.keys()) if (!state.activeChunks[key]) this.dropChunk(key);
    const missing = Object.values(state.activeChunks).filter((c) => !this.chunks.has(c.key));
    if (missing.length > 0) {
      const far = (c: ChunkBlueprint): number => Math.hypot(c.cx * CHUNK_SIZE - focus.x, c.cz * CHUNK_SIZE - focus.z);
      missing.sort((a, b) => far(a) - far(b));
      // Right around the player nothing may be missing; the rest is still hidden by the fog
      missing.forEach((c, i) => {
        if (i < CHUNKS_PER_FRAME || far(c) < CHUNK_SIZE * 1.7) this.chunks.set(c.key, this.drawChunk(c, state.openedChestIds));
      });
    }
    for (const visual of this.chunks.values()) {
      for (const c of visual.chests) {
        if (!c.opened && state.openedChestIds[c.id]) {
          c.opened = true;
          c.glow.visible = false;
        }
        c.lid.rotation.x += ((c.opened ? -1.45 : 0) - c.lid.rotation.x) * 0.18;
        if (!c.opened) c.glow.scale.setScalar(1.25 + Math.sin(elapsed * 4.5 + c.root.position.x) * 0.12);
      }
    }
    for (const s of this.stations) s.sync(state, elapsed);
  }

  /** After the camera has moved: the Parliament on the horizon. */
  syncHorizon(camera: THREE.Vector3, paper: THREE.Color, foggy: boolean): void {
    this.landmarks.sync(camera, paper, foggy);
  }

  reset(): void {
    for (const key of [...this.chunks.keys()]) this.dropChunk(key);
  }
}
