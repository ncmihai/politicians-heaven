import * as THREE from "three";
import { COPY_SEC, FILE_RADIUS } from "../game/campaign";
import { METRO, METRO_RADIUS, PLACES, RAIL, type PlaceId } from "../game/city";
import { GRILL_SEC, LAW_SEC, TRAIN_LENGTH, TRAIN_WARN_SEC, boxSpot } from "../game/places";
import type { RunState } from "../game/types";
import { HOUSES, HOUSE_SHADOWS, SHARED_GEO, SHARED_MAT, figure, makeTextSprite } from "./materials";
import { Pen } from "./meshPen";
import { INK } from "./palette";
import { dangerStrip } from "./vfx";

/** Everything you can do something with in the city, apart from fighting in it. Yellow rings: this one is still for you. */

const FILES_MAX = 8;

const wash = (color: string, opacity: number): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });

function ring(x: number, z: number, radius: number, material: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(SHARED_GEO.thinRing, material);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.24, z);
  m.scale.setScalar(radius);
  return m;
}

function scenery(pen: Pen): THREE.Mesh {
  const mesh = new THREE.Mesh(pen.geometry(), HOUSES);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = HOUSE_SHADOWS;
  mesh.geometry.boundingSphere!.radius += 8;
  return mesh;
}

/** The desk of the government, the stalls, the tables in the park: what stands around the rings. */
function drawFurniture(): THREE.Mesh {
  const pen = new Pen();
  const law = PLACES.ordonanta;
  pen.origin(law.x, law.z);
  pen.box("#6b4428", 0, 0, -1.2, 2.2, 1, 0.9).box("#8a5a38", 0, 1, -1.2, 2.4, 0.12, 1.1).box("#ffffff", 0.2, 1.12, -1.1, 0.7, 0.04, 0.5, 1).box(INK.navy, -0.7, 1.12, -1.2, 0.5, 0.18, 0.36);

  const pardon = PLACES.cotroceni;
  pen.origin(pardon.x, pardon.z);
  pen.box("#e4e8f8", 0, 0, 0, 1.2, 0.3, 1.2).box("#fff8ea", 0, 0.3, 0, 0.8, 1, 0.8).box(INK.yellow, 0, 1.3, 0, 1, 0.12, 0.8, 1);

  const park = PLACES.carol;
  pen.origin(park.x, park.z);
  for (const [x, z] of [[-3.6, -2.4], [3.6, -2.4], [-3.6, 2.6], [3.6, 2.6]] as const) {
    pen.box("#d3b290", x, 0.72, z, 2.4, 0.12, 1).box("#8f9bd0", x, 0, z, 0.2, 0.72, 0.6);
    for (const s of [-1, 1]) pen.box("#d3b290", x, 0.4, z + s * 0.95, 2.4, 0.1, 0.4);
    pen.box("#f4c95d", x - 0.5, 0.84, z, 0.2, 0.36, 0.2, 1).box("#f4c95d", x + 0.5, 0.84, z + 0.2, 0.2, 0.36, 0.2, 1);
  }
  // A barrel cut in half: the national grill
  pen.box("#3b4478", -1, 0, 0, 0.14, 0.9, 0.14).box("#3b4478", 1, 0, 0, 0.14, 0.9, 0.14).box("#2b3166", 0, 0.7, 0, 2.6, 0.5, 1).box("#5a6399", 0, 1.2, 0, 2.7, 0.06, 1.1);

  const con = PLACES.alba;
  pen.origin(con.x, con.z);
  pen.box("#d9b48c", 0, 0, -3, 3, 0.9, 1).box("#c39a6e", 0, 0.9, -3, 3.2, 0.1, 1.2);
  return scenery(pen);
}

function drawTrain(): THREE.Group {
  const group = new THREE.Group();
  const pen = new Pen();
  const car = 13.6;
  pen.origin(0, 0);
  for (let i = 0; i < 4; i++) {
    const z = -(i * (TRAIN_LENGTH / 4)) - car / 2;
    const engine = i === 0;
    pen.box(engine ? INK.red : INK.blue, 0, 0.7, z, 3, 2.9, car);
    pen.box("#ffffff", 0, 1.5, z, 3.06, 0.3, car + 0.02);
    pen.box(engine ? "#c93a22" : "#8f9bd8", 0, 3.6, z, 2.6, 0.4, car - 0.6);
    pen.box("#2a2f55", 0, 0.1, z, 2.4, 0.7, car - 2);
    for (let k = 0; k < 6; k++) for (const s of [-1, 1]) pen.box("#ffe9a0", s * 1.51, 2.1, z + (k - 2.5) * 2, 0.05, 0.9, 1.2, 1);
    if (engine) pen.box("#ffe9a0", 0, 2.2, z + car / 2, 2.4, 1, 0.08, 1).box("#ffffff", -0.9, 1, z + car / 2, 0.5, 0.4, 0.1, 1).box("#ffffff", 0.9, 1, z + car / 2, 0.5, 0.4, 0.1, 1);
  }
  group.add(scenery(pen));
  return group;
}

function drawFile(): THREE.Group {
  const group = new THREE.Group();
  const add = (color: string, x: number, y: number, w: number, h: number, d: number): void => {
    const m = new THREE.Mesh(SHARED_GEO.box, figure(color));
    m.position.set(x, y, 0);
    m.scale.set(w, h, d);
    m.castShadow = true;
    group.add(m);
  };
  add(INK.yellow, 0, 0, 1.1, 0.8, 0.16);
  add("#ffffff", 0, 0.1, 0.95, 0.78, 0.1);
  add("#e0a800", -0.3, 0.44, 0.42, 0.14, 0.16);
  add(INK.red, 0.24, -0.1, 0.36, 0.2, 0.19);
  return group;
}

export class PlacesRenderer {
  private readonly root = new THREE.Group();
  private readonly rings = new Map<PlaceId, THREE.Mesh>();
  private readonly metroRings: THREE.Mesh[];
  private readonly files: THREE.Group[] = [];
  private readonly boxes: THREE.Group[] = [];
  private readonly prize: THREE.Mesh;
  private readonly smoke: THREE.Mesh[] = [];
  private readonly train = drawTrain();
  private readonly warning = dangerStrip();
  private readonly law: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    this.root.add(drawFurniture(), this.train, this.warning.mesh);
    for (const place of Object.values(PLACES)) {
      const r = ring(place.x, place.z, place.radius, wash(INK.yellow, 0.75));
      this.rings.set(place.id, r);
      this.root.add(r);
    }
    this.law = ring(PLACES.ordonanta.x, PLACES.ordonanta.z, 1, wash(INK.blue, 0.4));
    this.law.geometry = SHARED_GEO.shadowDisc;
    this.root.add(this.law);
    this.metroRings = METRO.map((m) => {
      const r = ring(m.x, m.z, METRO_RADIUS, wash(INK.blue, 0.5));
      this.root.add(r);
      return r;
    });
    for (let i = 0; i < FILES_MAX; i++) {
      const file = drawFile();
      const copied = ring(0, 0, 1, wash(INK.blue, 0.4));
      copied.geometry = SHARED_GEO.shadowDisc;
      const holder = new THREE.Group();
      holder.add(file, copied, ring(0, 0, FILE_RADIUS, wash(INK.yellow, 0.9)));
      this.files.push(holder);
      this.root.add(holder);
    }
    for (let i = 0; i < 3; i++) {
      const box = new THREE.Group();
      const body = new THREE.Mesh(SHARED_GEO.box, figure("#c4702f"));
      body.scale.set(1.3, 0.9, 1.1);
      body.position.y = 0.45;
      body.castShadow = true;
      const band = new THREE.Mesh(SHARED_GEO.box, SHARED_MAT.white);
      band.scale.set(1.34, 0.18, 1.14);
      band.position.y = 0.5;
      box.add(body, band);
      this.boxes.push(box);
      this.root.add(box);
    }
    this.prize = new THREE.Mesh(SHARED_GEO.octa, new THREE.MeshBasicMaterial({ color: INK.yellow }));
    this.prize.scale.set(0.34, 0.5, 0.34);
    this.root.add(this.prize);
    for (let i = 0; i < 5; i++) {
      const puff = new THREE.Mesh(SHARED_GEO.sphereLow, wash("#ffffff", 0.5));
      this.smoke.push(puff);
      this.root.add(puff);
    }
    const sign = makeTextSprite("MICI ȘI BERE", INK.yellow, INK.navy);
    sign.position.set(PLACES.carol.x, 4.4, PLACES.carol.z);
    sign.scale.set(5, 1.25, 1);
    this.root.add(sign);
    scene.add(this.root);
  }

  sync(state: RunState, localId: string, elapsed: number): void {
    const p = state.players[localId];
    const { places, teleporter: tp } = state;
    const pulse = 0.6 + Math.sin(elapsed * 3.2) * 0.2;
    for (const [id, mesh] of this.rings) {
      const open = id === "carol" ? !places.grillUsed || places.grill > 0 : id === "alba" ? places.shellGames < 3 : !p?.visited.includes(id);
      mesh.visible = open;
      (mesh.material as THREE.MeshBasicMaterial).opacity = pulse;
    }
    const held = p ? p.hold / LAW_SEC : 0;
    this.law.visible = held > 0;
    this.law.scale.setScalar(Math.max(0.01, held * PLACES.ordonanta.radius));
    this.metroRings.forEach((r) => {
      const ink = r.material as THREE.MeshBasicMaterial;
      ink.opacity = p?.ride ? 0.95 : 0.45;
    });

    const files = tp.chosen && !tp.activated ? tp.files : [];
    this.files.forEach((holder, i) => {
      const f = files[i];
      holder.visible = Boolean(f);
      if (!f) return;
      holder.position.set(f.x, 0, f.z);
      const [file, copied] = holder.children as [THREE.Object3D, THREE.Object3D];
      copied.scale.setScalar(Math.max(0.01, (1 - f.left / COPY_SEC) * FILE_RADIUS));
      file.position.y = 1.25 + Math.sin(elapsed * 3 + i) * 0.14;
      file.rotation.y = elapsed * 1.6 + i;
    });

    this.syncShells(state, elapsed);
    this.smoke.forEach((puff, i) => {
      const t = (elapsed * 0.5 + i / this.smoke.length) % 1;
      puff.visible = places.grill > 0;
      puff.position.set(PLACES.carol.x + Math.sin(i * 2.4 + elapsed) * 0.5, 1.5 + t * 4.5, PLACES.carol.z);
      puff.scale.setScalar(0.3 + t * (1 + 0.6 * (1 - places.grill / GRILL_SEC)));
      (puff.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t);
    });
    this.syncTrain(state);
  }

  private syncShells(state: RunState, elapsed: number): void {
    const game = state.places.shells;
    const { z } = PLACES.alba;
    this.boxes.forEach((box, id) => {
      const spot = game ? game.order.indexOf(id) : id;
      let x = boxSpot(spot).x;
      let slide = 0;
      if (game?.swap?.includes(spot)) {
        // Two boxes trade places, one passing in front of the other
        const [a, b] = game.swap;
        const to = spot === a ? b : a;
        const t = 1 - game.timer / game.pace;
        const s = t * t * (3 - 2 * t);
        x += (boxSpot(to).x - x) * s;
        slide = Math.sin(Math.PI * s) * (spot === a ? 1.3 : -1.3);
      }
      const showing = game && ((game.phase === "show" && id === game.prize) || (game.phase === "reveal" && (id === game.prize || spot === game.picked)));
      box.position.set(x, showing ? 1.7 : 0.05, z + slide);
      box.rotation.z = showing ? 0.35 : 0;
      if (game && id === game.prize) this.prize.position.set(x, 0.55, z + slide);
    });
    this.prize.visible = Boolean(game && (game.phase === "show" || game.phase === "reveal"));
    this.prize.rotation.y = elapsed * 4;
  }

  private syncTrain(state: RunState): void {
    const { train } = state.places;
    this.train.visible = Boolean(train && train.warn <= 0);
    this.warning.mesh.visible = Boolean(train);
    if (!train) return;
    this.train.position.set(RAIL.x, 0.1, train.z);
    this.train.rotation.y = train.dir > 0 ? 0 : Math.PI;
    const length = 150;
    const middle = train.warn > 0 ? train.z + train.dir * 95 : train.z + train.dir * (length / 2);
    this.warning.place(RAIL.x, middle, 0, 1.9, length / 2, 1 - train.warn / TRAIN_WARN_SEC);
  }
}
