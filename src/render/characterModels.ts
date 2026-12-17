import * as THREE from "three";
import { CHARACTERS } from "../game/characters";
import { REVIVE_DURATION } from "../game/simulation";
import type { CharacterId, PlayerState } from "../game/types";
import { SHARED_GEO, SHARED_MAT, makeTextSprite, toon } from "./materials";
import {
  createSosoacaModel,
  disposeSosoacaRig,
  limb,
  mesh,
  sphere,
  updateSosoacaRig,
  type SosoacaRig,
} from "./sosoacaModel";

interface BaseCharacterRig extends SosoacaRig {
  characterId: CharacterId;
}

export interface CharacterRig extends BaseCharacterRig {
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
const NOKIA_SCREEN_MAT = toon("#6effc8", { emissive: "#28d994", emissiveIntensity: 0.75 });
const WHISKEY_AMBER_MAT = toon("#d97b1e", { emissive: "#ff9f2e", emissiveIntensity: 0.35 });
const WHISKEY_GLASS_MAT = toon("#e6f6ff", { transparent: true, opacity: 0.72 });
const ICE_CUBE_MAT = toon("#a6ecff", { emissive: "#5cd6ff", emissiveIntensity: 0.3 });
const HOLY_GOLD_MAT = toon("#ffe159", { emissive: "#ffb703", emissiveIntensity: 0.65 });
const SUNGLASS_LENS_MAT = toon("#10131c", { emissive: "#1f2942", emissiveIntensity: 0.25 });

function makeAccentRing(accentColor: string): THREE.Mesh {
  const ring = new THREE.Mesh(
    SHARED_GEO.ring,
    new THREE.MeshBasicMaterial({ color: accentColor, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  ring.scale.setScalar(1.05);
  return ring;
}

function makeLegs(root: THREE.Group, trouserColor: string, shoeColor = "#1f1d24"): THREE.Group[] {
  const legs: THREE.Group[] = [];
  const trouser = toon(trouserColor);
  const shoe = toon(shoeColor);
  for (const side of [1, -1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.24, 0.72, 0);
    leg.add(mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.62, 10), trouser, 0, -0.3, 0));
    leg.add(mesh(new THREE.BoxGeometry(0.25, 0.14, 0.42), shoe, 0, -0.64, 0.07));
    root.add(leg);
    legs.push(leg);
  }
  return legs;
}

function makeCallout(characterId: CharacterId): THREE.Sprite {
  const def = CHARACTERS[characterId];
  const stroke = characterId === "vadim" ? "#7a0c18" : characterId === "basescu" ? "#0d3b66" : "#4a2c00";
  const color = characterId === "becali" ? "#fff08a" : "#ffd23f";
  const sprite = makeTextSprite(def.special.callout, color, stroke);
  sprite.scale.set(4.8, 1.15, 1);
  sprite.position.set(0, 3.65, 0);
  sprite.visible = false;
  return sprite;
}

function buildVadim(accentColor: string): BaseCharacterRig {
  const suit = toon("#191b22");
  const white = SHARED_MAT.white;
  const tieBlue = toon("#1e56c5");
  const skin = toon("#efc1a8");
  const hair = toon("#9a9791");

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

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
  const scarfRed = toon("#c81d25");
  const scarfDark = toon("#8f1119");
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
  const head = new THREE.Group();
  head.position.set(0, 2.02, 0.06);
  body.add(head);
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
  head.add(mesh(new THREE.BoxGeometry(0.24, 0.045, 0.04), toon("#8f4b44"), 0, -0.2, 0.46));

  // Arms
  body.add(limb(new THREE.Vector3(-0.6, 1.42, 0.02), new THREE.Vector3(-0.56, 1.06, 0.48), 0.145, suit));
  body.add(sphere(0.115, skin, -0.56, 1.06, 0.48));
  body.add(limb(new THREE.Vector3(0.6, 1.42, 0.02), new THREE.Vector3(0.52, 0.98, 0.4), 0.145, suit));
  body.add(sphere(0.115, skin, 0.52, 0.98, 0.4));

  // Right hand: black Nokia 1330 brick phone with glowing cyan-green screen
  const gun = new THREE.Group();
  gun.position.set(-0.56, 1.1, 0.62);
  gun.add(mesh(new THREE.BoxGeometry(0.22, 0.46, 0.12), toon("#14171f")));
  gun.add(mesh(new THREE.BoxGeometry(0.15, 0.14, 0.02), NOKIA_SCREEN_MAT, 0, 0.09, 0.065));
  gun.add(mesh(new THREE.BoxGeometry(0.14, 0.18, 0.02), toon("#4c5568"), 0, -0.1, 0.065));
  body.add(gun);

  // Left hand: retro broadcast mic raised during Tirada de Studio
  const megaphone = new THREE.Group();
  megaphone.add(mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.44, 10), toon("#2b2f3a"), 0, -0.04, 0));
  megaphone.add(sphere(0.14, toon("#cfd6e3"), 0, 0.24, 0));
  megaphone.add(mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 14), toon("#e03b3b"), 0, 0.24, 0));
  const megaphoneBase = new THREE.Vector3(0.52, 1.02, 0.5);
  megaphone.position.copy(megaphoneBase);
  body.add(megaphone);

  const legs = makeLegs(root, "#15171e");
  const shoutMark = makeCallout("vadim");
  root.add(shoutMark);
  const accentRing = makeAccentRing(accentColor);
  root.add(accentRing);

  return { characterId: "vadim", root, body, head, legs, gun, megaphone, megaphoneBase, shoutMark, accentRing, walkPhase: 0 };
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

function buildBasescu(accentColor: string): BaseCharacterRig {
  const shirt = toon("#f5f7fa");
  const navy = toon("#16233d");
  const skin = toon("#c97e56"); // tanned sea-captain skin
  const hair = toon("#b8bcc4");

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Crisp white short-sleeve captain uniform shirt + chest pin + pockets + gold epaulettes
  body.add(mesh(new THREE.CylinderGeometry(0.5, 0.56, 0.96, 16), shirt, 0, 1.12, 0));
  for (const side of [-1, 1]) {
    body.add(mesh(new THREE.BoxGeometry(0.22, 0.22, 0.04), toon("#e3e8f0"), side * 0.24, 1.24, 0.49));
    // Black epaulette with 4 gold bars
    body.add(mesh(new THREE.BoxGeometry(0.28, 0.07, 0.18), navy, side * 0.52, 1.59, 0));
    for (let b = 0; b < 4; b++) {
      body.add(mesh(new THREE.BoxGeometry(0.03, 0.08, 0.19), SHARED_MAT.goldTrim, side * (0.42 + b * 0.065), 1.6, 0));
    }
  }
  body.add(mesh(new THREE.BoxGeometry(0.09, 0.07, 0.05), SHARED_MAT.goldTrim, -0.24, 1.26, 0.52));
  body.add(mesh(new THREE.BoxGeometry(0.06, 0.72, 0.05), toon("#dfe5ee"), 0, 1.15, 0.5));
  // Belt
  body.add(mesh(new THREE.CylinderGeometry(0.565, 0.565, 0.12, 16), navy, 0, 0.68, 0));
  body.add(mesh(new THREE.BoxGeometry(0.16, 0.11, 0.06), SHARED_MAT.goldTrim, 0, 0.68, 0.56));

  // Head + white peaked captain's cap with black band & gold anchor emblem
  const head = new THREE.Group();
  head.position.set(0, 2.0, 0.05);
  body.add(head);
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

  // Short-sleeve arms (white upper + tanned forearm)
  for (const [side, handPos] of [
    [-1, new THREE.Vector3(-0.56, 1.08, 0.5)],
    [1, new THREE.Vector3(0.52, 1.02, 0.46)],
  ] as const) {
    const sh = new THREE.Vector3(side * 0.54, 1.44, 0.02);
    const mid = sh.clone().lerp(handPos, 0.46);
    body.add(limb(sh, mid, 0.145, shirt));
    body.add(limb(mid, handPos, 0.115, skin));
    body.add(sphere(0.11, skin, handPos.x, handPos.y, handPos.z));
  }

  const gun = makeWhiskeyGlass(1.1);
  gun.position.set(-0.56, 1.12, 0.64);
  body.add(gun);

  // Larger whiskey glass / decanter raised during "Două Cuburi!"
  const megaphone = makeWhiskeyGlass(1.45);
  const megaphoneBase = new THREE.Vector3(0.52, 1.08, 0.56);
  megaphone.position.copy(megaphoneBase);
  body.add(megaphone);

  const legs = makeLegs(root, "#16233d", "#141821");
  const shoutMark = makeCallout("basescu");
  root.add(shoutMark);
  const accentRing = makeAccentRing(accentColor);
  root.add(accentRing);

  return { characterId: "basescu", root, body, head, legs, gun, megaphone, megaphoneBase, shoutMark, accentRing, walkPhase: 0 };
}

function makeGoldCross(scale = 1): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.1, 0.48, 0.06), HOLY_GOLD_MAT, 0, 0, 0));
  g.add(mesh(new THREE.BoxGeometry(0.32, 0.1, 0.06), HOLY_GOLD_MAT, 0, 0.09, 0));
  g.scale.setScalar(scale);
  return g;
}

function buildBecali(accentColor: string): BaseCharacterRig {
  const black = toon("#121318");
  const skin = toon("#e8bca2");
  const beard = toon("#d2d5dc");

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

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
  const head = new THREE.Group();
  head.position.set(0, 2.0, 0.06);
  body.add(head);
  head.add(sphere(0.5, skin, 0, 0, 0, 0.98, 1.04, 0.94));
  // Grey-white beard/stubble
  head.add(sphere(0.46, beard, 0, -0.22, 0.08, 1.0, 0.66, 0.92));
  head.add(mesh(new THREE.BoxGeometry(0.24, 0.07, 0.08), beard, 0, -0.1, 0.44));
  // Oversized square glasses + thick gold top brow bar
  head.add(mesh(new THREE.BoxGeometry(0.82, 0.28, 0.12), SUNGLASS_LENS_MAT, 0, 0.05, 0.44));
  head.add(mesh(new THREE.BoxGeometry(0.88, 0.07, 0.15), HOLY_GOLD_MAT, 0, 0.19, 0.45));
  // Black knit beanie
  head.add(sphere(0.53, black, 0, 0.26, -0.02, 1.02, 0.92, 1.02));
  const cuff = mesh(new THREE.TorusGeometry(0.47, 0.09, 8, 18), toon("#1c1e26"), 0, 0.22, 0);
  cuff.rotation.x = Math.PI / 2;
  head.add(cuff);

  // Arms
  body.add(limb(new THREE.Vector3(-0.56, 1.42, 0.02), new THREE.Vector3(-0.54, 1.08, 0.5), 0.145, black));
  body.add(sphere(0.115, skin, -0.54, 1.08, 0.5));
  body.add(limb(new THREE.Vector3(0.56, 1.42, 0.02), new THREE.Vector3(0.52, 1.06, 0.44), 0.145, black));
  body.add(sphere(0.115, skin, 0.52, 1.06, 0.44));

  // Right hand: glowing golden cross
  const gun = makeGoldCross(1.0);
  gun.position.set(-0.54, 1.16, 0.62);
  body.add(gun);

  // Left hand: raised golden cross / blessing aura during "Băi Hahalelor!"
  const megaphone = makeGoldCross(1.3);
  const megaphoneBase = new THREE.Vector3(0.52, 1.12, 0.54);
  megaphone.position.copy(megaphoneBase);
  body.add(megaphone);

  const legs = makeLegs(root, "#101116");
  const shoutMark = makeCallout("becali");
  root.add(shoutMark);
  const accentRing = makeAccentRing(accentColor);
  root.add(accentRing);

  return { characterId: "becali", root, body, head, legs, gun, megaphone, megaphoneBase, shoutMark, accentRing, walkPhase: 0 };
}

export function createCharacterRig(
  characterId: CharacterId,
  accentColor: string,
  nameplateText?: string,
): CharacterRig {
  let base: BaseCharacterRig;
  switch (characterId) {
    case "vadim":
      base = buildVadim(accentColor);
      break;
    case "basescu":
      base = buildBasescu(accentColor);
      break;
    case "becali":
      base = buildBecali(accentColor);
      break;
    case "sosoaca":
    default:
      base = { characterId: "sosoaca", ...createSosoacaModel(accentColor) };
      break;
  }

  const reviveBeam = new THREE.Mesh(SHARED_GEO.cylinder8, REVIVE_BEAM_MAT);
  reviveBeam.scale.set(0.42, 12, 0.42);
  reviveBeam.position.set(0, 6, 0);
  reviveBeam.visible = false;
  base.root.add(reviveBeam);

  const reviveRing = new THREE.Mesh(SHARED_GEO.ring, REVIVE_RING_MAT);
  reviveRing.rotation.x = -Math.PI / 2;
  reviveRing.position.set(0, 0.08, 0);
  reviveRing.visible = false;
  base.root.add(reviveRing);

  let nameplate: THREE.Sprite | undefined;
  if (nameplateText) {
    nameplate = makeTextSprite(nameplateText, accentColor, "#180d28");
    nameplate.scale.set(3.4, 0.82, 1);
    nameplate.position.set(0, 2.95, 0);
    base.root.add(nameplate);
  }

  return { ...base, nameplate, nameplateText, reviveBeam, reviveRing };
}

export function updateCharacterRig(rig: CharacterRig, player: PlayerState, dt: number, elapsed: number): void {
  updateSosoacaRig(rig, player, dt, elapsed);
  const downed = player.status === "downed";
  rig.reviveBeam.visible = downed;
  rig.reviveRing.visible = downed;
  if (downed) {
    // updateSosoacaRig returns early on downed; keep body visible (never stuck mid-blink)
    rig.body.visible = true;
    rig.body.position.x = 0;
    const progress = Math.max(0, Math.min(1, player.reviveProgress / REVIVE_DURATION));
    rig.reviveRing.scale.setScalar(0.7 + 1.5 * progress);
    const pulse = 0.88 + Math.sin(elapsed * 6) * 0.12;
    rig.reviveBeam.scale.set(0.42 * pulse, 12, 0.42 * pulse);
  }
}

export function disposeCharacterRig(rig: CharacterRig): void {
  if (rig.nameplate) {
    rig.nameplate.material.map?.dispose();
    rig.nameplate.material.dispose();
  }
  disposeSosoacaRig(rig);
}
