import * as THREE from "three";
import { CHARACTERS } from "../game/characters";
import { REVIVE_DURATION } from "../game/simulation";
import type { CharacterId, PlayerState } from "../game/types";
import { createMotion, moveCandidate, type Around, type Motion } from "./characterMotion";
import { figure, makeTextSprite, SHARED_GEO, SHARED_MAT } from "./materials";
import { INK } from "./palette";
import { Arm, bakeJoints, mesh, sphere } from "./rig";
import { buildSosoaca } from "./sosoacaModel";

type Side = "left" | "right";
type Place = readonly [number, number, number];
/** The body turns around this height; the legs hang from it. */
const HIPS = 0.72;

/** What every candidate is built on. Parts are placed as seen from the ground between the feet. */
export class Skeleton {
  readonly root = new THREE.Group();
  /** The whole figure, legs included: what blinks, rolls and falls. */
  readonly rig = new THREE.Group();
  readonly body = new THREE.Group();
  readonly head = new THREE.Group();
  readonly legs: THREE.Group[] = [];
  readonly arms = {} as Record<Side, Arm>;
  readonly held = {} as Record<Side, THREE.Group>;

  constructor() {
    this.root.add(this.rig);
    this.rig.add(this.body);
    this.body.add(this.head);
  }

  arm(side: Side, shoulder: Place, hand: Place): Arm {
    const arm = new Arm(new THREE.Vector3(...shoulder), new THREE.Vector3(...hand));
    this.body.add(arm.root);
    this.arms[side] = arm;
    return arm;
  }

  /** `at` is measured from the hand. */
  holds(side: Side, what: THREE.Object3D, at: Place): void {
    const g = new THREE.Group();
    g.position.set(...at);
    g.add(what);
    this.arms[side].hand.add(g);
    this.held[side] = g;
  }

  /** Legs and shoes; the left one first. */
  stand(trousers: string, shoes = "#1f1d24", apart = 0.24, size = 1): void {
    for (const side of [1, -1]) {
      const leg = new THREE.Group();
      leg.position.set(side * apart, HIPS, 0);
      leg.add(mesh(new THREE.CylinderGeometry(0.17 * size, 0.15 * size, 0.62, 10), figure(trousers), 0, -0.3, 0));
      leg.add(mesh(new THREE.BoxGeometry(0.25 * size, 0.14, 0.42), figure(shoes), 0, -0.64, 0.07));
      this.rig.add(leg);
      this.legs.push(leg);
    }
  }

  /** Hangs the body from the hips and melts the parts of each joint together. */
  finish(): void {
    for (const o of this.body.children) o.position.y -= HIPS;
    this.body.position.y = HIPS;
    const { left, right } = this.arms;
    bakeJoints([this.body, this.head, ...this.legs, left.sleeve, left.hand, this.held.left, right.sleeve, right.hand, this.held.right]);
  }
}

export interface CharacterRig {
  characterId: CharacterId;
  root: THREE.Group;
  rig: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  /** Left, then right. */
  legs: THREE.Group[];
  left: Arm;
  right: Arm;
  hips: number;
  /** The next thing to throw, in the right hand; and what the Special needs, in the left. */
  gun: THREE.Group;
  megaphone: THREE.Group;
  /** Băsescu hangs from these while he is suspended. */
  strings: THREE.Group;
  motion: Motion;
  shoutMark: THREE.Sprite;
  accentRing: THREE.Mesh;
  nameplate?: THREE.Sprite;
  nameplateText?: string;
  reviveBeam: THREE.Mesh;
  reviveRing: THREE.Mesh;
}

const REVIVE_BEAM_MAT = new THREE.MeshBasicMaterial({
  color: "#ff5a5f",
  transparent: true,
  opacity: 0.26,
  side: THREE.DoubleSide,
  depthWrite: false,
});

const REVIVE_RING_MAT = new THREE.MeshBasicMaterial({
  color: "#52ffb8",
  transparent: true,
  opacity: 0.9,
  side: THREE.DoubleSide,
  depthWrite: false,
});

// Module-level emissive materials (never allocated per rig)
const NOKIA_SCREEN_MAT = figure("#6effc8", { emissive: "#28d994", emissiveIntensity: 0.75 });
const WHISKEY_AMBER_MAT = figure("#d97b1e", { emissive: "#ff9f2e", emissiveIntensity: 0.35 });
const WHISKEY_GLASS_MAT = figure("#e6f6ff", { transparent: true, opacity: 0.72 });
const ICE_CUBE_MAT = figure("#a6ecff", { emissive: "#5cd6ff", emissiveIntensity: 0.3 });
const HOLY_GOLD_MAT = figure("#ffe159", { emissive: "#ffb703", emissiveIntensity: 0.65 });
const SUNGLASS_LENS_MAT = figure("#10131c", { emissive: "#1f2942", emissiveIntensity: 0.25 });
const STRING_MAT = new THREE.MeshBasicMaterial({ color: INK.navy });

function makeAccentRing(accentColor: string): THREE.Mesh {
  const ring = new THREE.Mesh(
    SHARED_GEO.ring,
    new THREE.MeshBasicMaterial({ color: accentColor, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.26; // above the plaza tiles
  ring.scale.setScalar(1.05);
  return ring;
}

function makeCallout(characterId: CharacterId): THREE.Sprite {
  const def = CHARACTERS[characterId];
  const stroke = characterId === "sosoaca" ? "#8a1c1c" : characterId === "vadim" ? "#7a0c18" : characterId === "basescu" ? "#0d3b66" : "#4a2c00";
  const color = characterId === "becali" ? "#fff08a" : "#ffd23f";
  const sprite = makeTextSprite(def.special.callout, color, stroke);
  sprite.scale.set(4.8, 1.15, 1);
  sprite.position.set(0, 3.65, 0);
  sprite.visible = false;
  return sprite;
}

function buildVadim(sk: Skeleton): void {
  const { body, head } = sk;
  const suit = figure("#191b22");
  const white = SHARED_MAT.white;
  const tieBlue = figure("#1e56c5");
  const skin = figure("#efc1a8");
  const hair = figure("#9a9791");

  // Sturdy black tailored suit torso + jacket skirt + gold lapel pin
  body.add(sphere(0.62, suit, 0, 1.12, 0, 1.12, 1.04, 0.88));
  body.add(mesh(new THREE.CylinderGeometry(0.58, 0.64, 0.46, 16), suit, 0, 0.62, 0));
  // Crisp white shirt V-insert & white-and-blue diagonal striped tie
  body.add(mesh(new THREE.BoxGeometry(0.32, 0.56, 0.12), white, 0, 1.28, 0.48));
  body.add(mesh(new THREE.BoxGeometry(0.14, 0.52, 0.15), white, 0, 1.22, 0.51));
  for (let i = 0; i < 4; i++) {
    const stripe = mesh(new THREE.BoxGeometry(0.16, 0.055, 0.165), tieBlue, 0, 1.4 - i * 0.12, 0.51);
    stripe.rotation.z = 0.48;
    body.add(stripe);
  }
  body.add(mesh(new THREE.BoxGeometry(0.08, 0.09, 0.05), SHARED_MAT.goldTrim, -0.34, 1.36, 0.48));

  // Signature crimson-red knit scarf: plush collar wrap, knot, draped front tail & trailing back end
  const scarfRed = figure("#c81d25");
  const scarfDark = figure("#8f1119");
  const collar = mesh(new THREE.TorusGeometry(0.36, 0.125, 10, 20), scarfRed, 0, 1.62, 0.04);
  collar.rotation.x = Math.PI / 2;
  collar.scale.set(1.12, 0.96, 0.92);
  body.add(collar);
  const knot = sphere(0.14, scarfRed, 0.2, 1.54, 0.42, 1.15, 0.85, 0.95);
  body.add(knot);
  const frontTail = mesh(new THREE.BoxGeometry(0.24, 0.62, 0.08), scarfRed, 0.24, 1.22, 0.52);
  frontTail.rotation.set(-0.22, -0.18, -0.06);
  body.add(frontTail);
  for (let i = -1; i <= 1; i++) {
    body.add(mesh(new THREE.BoxGeometry(0.045, 0.1, 0.06), scarfDark, 0.26 + i * 0.075, 0.88, 0.58));
  }
  const backTail = mesh(new THREE.BoxGeometry(0.24, 0.54, 0.08), scarfRed, -0.2, 1.28, -0.44);
  backTail.rotation.set(0.28, 0.14, 0.08);
  body.add(backTail);
  for (let i = -1; i <= 1; i++) {
    body.add(mesh(new THREE.BoxGeometry(0.045, 0.1, 0.06), scarfDark, -0.22 + i * 0.075, 0.98, -0.5));
  }

  // Head: swept-back salt-and-pepper hair & wide black wrap sunglasses
  head.position.set(0, 2.02, 0.06);
  head.add(sphere(0.52, skin, 0, 0, 0, 1.02, 1.02, 0.94));
  head.add(sphere(0.55, hair, 0, 0.18, -0.06, 1.06, 0.86, 1.04));
  head.add(sphere(0.42, hair, 0, 0.34, -0.02, 1.12, 0.55, 0.92));
  // Sleek wrap-around sunglasses
  head.add(mesh(new THREE.BoxGeometry(0.84, 0.22, 0.14), SUNGLASS_LENS_MAT, 0, 0.06, 0.45));
  head.add(mesh(new THREE.BoxGeometry(0.92, 0.055, 0.16), SHARED_MAT.dark, 0, 0.15, 0.45));
  for (const side of [-1, 1]) {
    head.add(mesh(new THREE.BoxGeometry(0.06, 0.06, 0.42), SHARED_MAT.dark, side * 0.46, 0.08, 0.24));
  }
  // Stern smile
  head.add(mesh(new THREE.BoxGeometry(0.24, 0.045, 0.04), figure("#8f4b44"), 0, -0.2, 0.46));

  for (const [side, shoulder, hand] of [
    ["right", [-0.6, 1.42, 0.02], [-0.56, 1.06, 0.48]],
    ["left", [0.6, 1.42, 0.02], [0.52, 0.98, 0.4]],
  ] as const) {
    sk.arm(side, shoulder, hand).cover(0, 1, 0.145, suit).hand.add(sphere(0.115, skin, 0, 0, 0));
  }

  // Right hand: black Nokia 1330 brick phone with glowing cyan-green screen
  const gun = new THREE.Group();
  gun.add(mesh(new THREE.BoxGeometry(0.22, 0.46, 0.12), figure("#14171f")));
  gun.add(mesh(new THREE.BoxGeometry(0.15, 0.14, 0.02), NOKIA_SCREEN_MAT, 0, 0.09, 0.065));
  gun.add(mesh(new THREE.BoxGeometry(0.14, 0.18, 0.02), figure("#4c5568"), 0, -0.1, 0.065));
  sk.holds("right", gun, [0, 0.04, 0.14]);

  // Left hand: retro broadcast mic raised during Tirada de Studio
  const megaphone = new THREE.Group();
  megaphone.add(mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.44, 10), figure("#2b2f3a"), 0, -0.04, 0));
  megaphone.add(sphere(0.14, figure("#cfd6e3"), 0, 0.24, 0));
  megaphone.add(mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 14), figure("#e03b3b"), 0, 0.24, 0));
  sk.holds("left", megaphone, [0, 0.04, 0.1]);

  sk.stand("#15171e");
}

function makeWhiskeyGlass(scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.28, 12), WHISKEY_GLASS_MAT, 0, 0, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.115, 0.1, 0.15, 12), WHISKEY_AMBER_MAT, 0, -0.04, 0));
  g.add(mesh(new THREE.BoxGeometry(0.065, 0.065, 0.065), ICE_CUBE_MAT, -0.035, 0.02, 0.02));
  g.add(mesh(new THREE.BoxGeometry(0.065, 0.065, 0.065), ICE_CUBE_MAT, 0.035, 0.04, -0.02));
  g.scale.setScalar(scale);
  return g;
}

function buildBasescu(sk: Skeleton): void {
  const { body, head } = sk;
  const shirt = figure("#f5f7fa");
  const navy = figure("#16233d");
  const skin = figure("#c97e56"); // tanned sea-captain skin
  const hair = figure("#b8bcc4");

  // Crisp white short-sleeve captain uniform shirt + chest pin + pockets + gold epaulettes
  body.add(mesh(new THREE.CylinderGeometry(0.5, 0.56, 0.96, 16), shirt, 0, 1.12, 0));
  for (const side of [-1, 1]) {
    body.add(mesh(new THREE.BoxGeometry(0.22, 0.22, 0.04), figure("#e3e8f0"), side * 0.24, 1.24, 0.49));
    // Black epaulette with 4 gold bars
    body.add(mesh(new THREE.BoxGeometry(0.28, 0.07, 0.18), navy, side * 0.52, 1.59, 0));
    for (let b = 0; b < 4; b++) {
      body.add(mesh(new THREE.BoxGeometry(0.03, 0.08, 0.19), SHARED_MAT.goldTrim, side * (0.42 + b * 0.065), 1.6, 0));
    }
  }
  body.add(mesh(new THREE.BoxGeometry(0.09, 0.07, 0.05), SHARED_MAT.goldTrim, -0.24, 1.26, 0.52));
  body.add(mesh(new THREE.BoxGeometry(0.06, 0.72, 0.05), figure("#dfe5ee"), 0, 1.15, 0.5));
  // Belt
  body.add(mesh(new THREE.CylinderGeometry(0.565, 0.565, 0.12, 16), navy, 0, 0.68, 0));
  body.add(mesh(new THREE.BoxGeometry(0.16, 0.11, 0.06), SHARED_MAT.goldTrim, 0, 0.68, 0.56));

  // Head + white peaked captain's cap with black band & gold anchor emblem
  head.position.set(0, 2.0, 0.05);
  head.add(sphere(0.49, skin, 0, 0, 0, 0.98, 1.04, 0.94));
  head.add(sphere(0.5, hair, 0, 0.12, -0.06, 1.0, 0.72, 0.98));
  for (const side of [-1, 1]) {
    head.add(sphere(0.08, SHARED_MAT.white, side * 0.17, 0.06, 0.43));
    head.add(sphere(0.045, navy, side * 0.17, 0.06, 0.48));
  }
  head.add(mesh(new THREE.BoxGeometry(0.24, 0.06, 0.05), SHARED_MAT.white, 0, -0.18, 0.44));
  // Captain peaked cap
  head.add(mesh(new THREE.CylinderGeometry(0.52, 0.49, 0.16, 16), navy, 0, 0.34, 0.02));
  head.add(mesh(new THREE.CylinderGeometry(0.62, 0.5, 0.24, 16), shirt, 0, 0.52, 0.0));
  const visor = mesh(new THREE.CylinderGeometry(0.44, 0.48, 0.05, 16, 1, false, -Math.PI * 0.45, Math.PI * 0.9), navy, 0, 0.27, 0.34);
  visor.rotation.x = 0.22;
  head.add(visor);
  head.add(mesh(new THREE.BoxGeometry(0.42, 0.04, 0.06), SHARED_MAT.goldTrim, 0, 0.3, 0.54));
  head.add(mesh(new THREE.BoxGeometry(0.18, 0.2, 0.06), SHARED_MAT.goldTrim, 0, 0.46, 0.5));

  // Short sleeves, tanned forearms
  for (const [side, shoulder, hand] of [
    ["right", [-0.54, 1.44, 0.02], [-0.56, 1.08, 0.5]],
    ["left", [0.54, 1.44, 0.02], [0.52, 1.02, 0.46]],
  ] as const) {
    sk.arm(side, shoulder, hand).cover(0, 0.46, 0.145, shirt).cover(0.46, 1, 0.115, skin).hand.add(sphere(0.11, skin, 0, 0, 0));
  }
  sk.holds("right", makeWhiskeyGlass(1.1), [0, 0.04, 0.14]);
  // The big one, for "Două Cuburi!"
  sk.holds("left", makeWhiskeyGlass(1.45), [0, 0.06, 0.1]);

  sk.stand("#16233d", "#141821");
}

function makeGoldCross(scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.1, 0.48, 0.06), HOLY_GOLD_MAT, 0, 0, 0));
  g.add(mesh(new THREE.BoxGeometry(0.32, 0.1, 0.06), HOLY_GOLD_MAT, 0, 0.09, 0));
  g.scale.setScalar(scale);
  return g;
}

function buildBecali(sk: Skeleton): void {
  const { body, head } = sk;
  const black = figure("#121318");
  const skin = figure("#e8bca2");
  const beard = figure("#d2d5dc");

  // All-black coat/sweatshirt with bold stitched gold geometric cross on chest
  body.add(mesh(new THREE.CylinderGeometry(0.52, 0.6, 1.02, 16), black, 0, 1.1, 0));
  body.add(mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.24, 16), black, 0, 0.54, 0));
  const chestCross = new THREE.Group();
  chestCross.position.set(0, 1.18, 0.55);
  chestCross.add(mesh(new THREE.BoxGeometry(0.14, 0.54, 0.04), HOLY_GOLD_MAT, 0, 0, 0));
  chestCross.add(mesh(new THREE.BoxGeometry(0.42, 0.14, 0.04), HOLY_GOLD_MAT, 0, 0.08, 0));
  // Subtle corner square accents evoking embroidered Byzantine motif
  for (const sx of [-0.14, 0.14]) {
    for (const sy of [-0.08, 0.22]) {
      chestCross.add(mesh(new THREE.BoxGeometry(0.06, 0.06, 0.03), SHARED_MAT.goldTrim, sx, sy, 0));
    }
  }
  body.add(chestCross);

  // Head: black knitted beanie, oversized square dark glasses with thick gold top brow-bar, short grey beard
  head.position.set(0, 2.0, 0.06);
  head.add(sphere(0.5, skin, 0, 0, 0, 0.98, 1.04, 0.94));
  // Grey-white beard/stubble
  head.add(sphere(0.46, beard, 0, -0.22, 0.08, 1.0, 0.66, 0.92));
  head.add(mesh(new THREE.BoxGeometry(0.24, 0.07, 0.08), beard, 0, -0.1, 0.44));
  // Oversized square glasses + thick gold top brow bar
  head.add(mesh(new THREE.BoxGeometry(0.82, 0.28, 0.12), SUNGLASS_LENS_MAT, 0, 0.05, 0.44));
  head.add(mesh(new THREE.BoxGeometry(0.88, 0.07, 0.15), HOLY_GOLD_MAT, 0, 0.19, 0.45));
  // Black knit beanie
  head.add(sphere(0.53, black, 0, 0.26, -0.02, 1.02, 0.92, 1.02));
  const cuff = mesh(new THREE.TorusGeometry(0.47, 0.09, 8, 18), figure("#1c1e26"), 0, 0.22, 0);
  cuff.rotation.x = Math.PI / 2;
  head.add(cuff);

  for (const [side, shoulder, hand] of [
    ["right", [-0.56, 1.42, 0.02], [-0.54, 1.08, 0.5]],
    ["left", [0.56, 1.42, 0.02], [0.52, 1.06, 0.44]],
  ] as const) {
    sk.arm(side, shoulder, hand).cover(0, 1, 0.145, black).hand.add(sphere(0.115, skin, 0, 0, 0));
  }
  sk.holds("right", makeGoldCross(1.0), [0, 0.08, 0.12]);
  sk.holds("left", makeGoldCross(1.3), [0, 0.06, 0.1]);

  sk.stand("#101116");
}

const BUILD: Record<CharacterId, (sk: Skeleton) => void> = { sosoaca: buildSosoaca, vadim: buildVadim, basescu: buildBasescu, becali: buildBecali };

export function createCharacterRig(
  characterId: CharacterId,
  accentColor: string,
  nameplateText?: string,
): CharacterRig {
  const sk = new Skeleton();
  BUILD[characterId](sk);
  sk.finish();
  const { root, rig } = sk;

  const shoutMark = makeCallout(characterId);
  root.add(shoutMark);
  const accentRing = makeAccentRing(accentColor);
  root.add(accentRing);

  const strings = new THREE.Group();
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(SHARED_GEO.cylinder8, STRING_MAT);
    line.scale.set(0.022, 14, 0.022);
    line.position.set(side * 1.02, 8.7, 0.12);
    strings.add(line);
  }
  strings.visible = false;
  rig.add(strings);

  const reviveBeam = new THREE.Mesh(SHARED_GEO.cylinder8, REVIVE_BEAM_MAT);
  reviveBeam.scale.set(0.42, 12, 0.42);
  reviveBeam.position.set(0, 6, 0);
  reviveBeam.visible = false;
  root.add(reviveBeam);

  const reviveRing = new THREE.Mesh(SHARED_GEO.ring, REVIVE_RING_MAT);
  reviveRing.rotation.x = -Math.PI / 2;
  reviveRing.position.set(0, 0.29, 0);
  reviveRing.visible = false;
  root.add(reviveRing);

  let nameplate: THREE.Sprite | undefined;
  if (nameplateText) {
    nameplate = makeTextSprite(nameplateText, accentColor, "#180d28");
    nameplate.scale.set(3.4, 0.82, 1);
    nameplate.position.set(0, 2.95, 0);
    root.add(nameplate);
  }

  const { left, right } = sk.arms;
  return {
    characterId,
    root,
    rig,
    body: sk.body,
    head: sk.head,
    legs: sk.legs,
    left,
    right,
    hips: HIPS,
    gun: sk.held.right,
    megaphone: sk.held.left,
    strings,
    motion: createMotion(right.shoulder.clone().add(right.rest), left.shoulder.clone().add(left.rest)),
    shoutMark,
    accentRing,
    nameplate,
    nameplateText,
    reviveBeam,
    reviveRing,
  };
}

export function updateCharacterRig(rig: CharacterRig, player: PlayerState, dt: number, around: Around = {}): void {
  rig.root.position.set(player.x, 0, player.z);
  rig.root.rotation.y = player.yaw;
  moveCandidate(rig, player, dt, around);
  const time = rig.motion.clock;

  const downed = player.status === "downed";
  const dodging = player.dashTimer > 0;
  // Untouchable: the whole figure blinks, legs included. Hanging by a thread already says it for Băsescu
  const blinks = !downed && !around.won && player.invulnTimer > 0 && !dodging && player.suspendedTimer <= 0;
  rig.rig.visible = !blinks || (time * 12) % 1 > 0.34;
  rig.strings.visible = rig.motion.hang > 0.05;

  const ringMat = rig.accentRing.material as THREE.MeshBasicMaterial;
  const safe = player.invulnTimer > 0;
  ringMat.color.set(dodging ? "#72fff2" : safe ? "#a8ffef" : player.accentColor);
  ringMat.opacity = dodging ? 0.95 : safe ? 0.9 : 0.7;
  rig.accentRing.scale.setScalar(dodging ? 1.38 : safe ? 1.2 : 1.05);

  rig.shoutMark.visible = !downed && player.megaphoneAnimTimer > 0;
  if (rig.shoutMark.visible) rig.shoutMark.scale.set(4.5 + Math.sin(time * 25) * 0.35, 1.1 + Math.sin(time * 25) * 0.1, 1);

  const waits = downed && !around.lost;
  rig.reviveBeam.visible = waits;
  rig.reviveRing.visible = waits;
  if (waits) {
    const progress = Math.max(0, Math.min(1, player.reviveProgress / REVIVE_DURATION));
    rig.reviveRing.scale.setScalar(0.7 + 1.5 * progress);
    const pulse = 0.88 + Math.sin(time * 6) * 0.12;
    rig.reviveBeam.scale.set(0.42 * pulse, 12, 0.42 * pulse);
  }
}

/** Frees what belongs to this rig alone. */
export function disposeCharacterRig(rig: CharacterRig): void {
  const shared = new Set<THREE.BufferGeometry>(Object.values(SHARED_GEO));
  rig.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !shared.has(m.geometry)) m.geometry.dispose();
  });
  (rig.accentRing.material as THREE.Material).dispose();
  for (const sprite of [rig.shoutMark, rig.nameplate]) {
    sprite?.material.map?.dispose();
    sprite?.material.dispose();
  }
}
