import * as THREE from "three";
import { figure, SHARED_MAT } from "./materials";
import { GEO, INKS, part, Person, pointed, type PressFigure } from "./person";

/** Those you meet only in their own part of the city: Berceni, Pipera, Justiție, Victoriei, and two around the Parliament. */
export const LOCAL_KINDS = ["cocalar", "bot", "masked", "voter", "turncoat", "agent"] as const;
export type LocalKind = (typeof LOCAL_KINDS)[number];

const GOLD = SHARED_MAT.goldTrim;
const WHITE = SHARED_MAT.white;
const STEEL = figure("#8f98a8");
const BLACK = figure("#191b28");
const PADS = figure("#343952");
const PHONE_PINK = new THREE.MeshBasicMaterial({ color: "#ff2f6e" });
const PHONE_CYAN = new THREE.MeshBasicMaterial({ color: "#27e8e4" });
const PHONE_SCREEN = new THREE.MeshBasicMaterial({ color: "#23224a" });
const BLUE_EYES = new THREE.MeshBasicMaterial({ color: "#3fb8ff" });
const { box, ball, knob, cylinder, skirt, bucket, cone, torus } = GEO;

export function dressLocal(kind: LocalKind): PressFigure {
  switch (kind) {
    case "cocalar": {
      // Tracksuit with white stripes, sunglasses, gold chain, a pouch across the chest
      const p = new Person({ coat: figure("#2f9e6e"), width: 0.56, shoulders: 0.64, sleeves: 1, trousers: figure("#2f9e6e"), shoes: WHITE });
      p.face();
      p.cap(part(box, WHITE, 0, 1.82, -0.02, 0.5, 0.18, 0.5), part(box, WHITE, 0, 1.75, 0.31, 0.42, 0.05, 0.24), part(box, SHARED_MAT.dark, 0, 1.6, 0.27, 0.42, 0.11, 0.06));
      const chain = part(torus, GOLD, 0, 1.22, 0.13, 0.19, 0.22, 0.2);
      chain.rotation.x = -0.35;
      const strap = part(box, SHARED_MAT.darkTrim, 0, 1.02, 0.2, 0.07, 0.72, 0.03);
      strap.rotation.z = 0.7;
      p.wear(chain, strap, part(box, SHARED_MAT.darkTrim, 0.17, 0.84, 0.25, 0.28, 0.22, 0.12), ...[-1, 1].map((s) => part(box, WHITE, s * 0.33, 0.96, 0, 0.03, 0.7, 0.13)));
      for (const [arm, s] of [[p.right, -1], [p.left, 1]] as const) arm.add(part(box, WHITE, s * 0.1, -0.22, 0.02, 0.03, 0.44, 0.08));
      const sack = p.carry(0, 1.2, -0.5);
      sack.add(part(ball, GOLD, 0, 0, 0, 0.42, 0.46, 0.38), part(cone, GOLD, 0, 0.48, 0.08, 0.18, 0.24, 0.18));
      return p.done({ gear: sack });
    }
    case "bot": {
      // A telephone that learned to dance: one of twenty-five thousand, all of them the same
      const coat = figure("#14141f");
      const p = new Person({ coat, width: 0.02, depth: 0.02, sleeves: 0.8, limbs: 0.55, trousers: coat, shoes: WHITE, hands: WHITE });
      p.wear(
        part(box, coat, 0, 1.18, 0, 0.72, 1.16, 0.12),
        part(box, PHONE_CYAN, -0.05, 1.21, -0.03, 0.72, 1.16, 0.06),
        part(box, PHONE_PINK, 0.05, 1.15, -0.028, 0.72, 1.16, 0.05),
        part(box, coat, 0, 1.18, -0.07, 0.66, 1.1, 0.03),
        ...[1.6, 1.44].map((y) => part(ball, WHITE, -0.2, y, -0.09, 0.07, 0.07, 0.03)),
        part(box, PHONE_SCREEN, 0, 1.18, 0.065, 0.62, 1.02, 0.02),
        // A face, and a play button where the mouth would be
        ...[-0.14, 0.14].map((x) => part(ball, WHITE, x, 1.4, 0.08, 0.09, 0.12, 0.03)),
        ...[-0.14, 0.14].map((x) => part(knob, coat, x, 1.39, 0.105, 0.045, 0.06, 0.02)),
        part(box, WHITE, 0, 0.8, 0.08, 0.44, 0.05, 0.02),
        part(box, PHONE_PINK, -0.1, 0.8, 0.09, 0.24, 0.05, 0.02),
      );
      const mouth = part(cone, PHONE_PINK, 0, 1.11, 0.08, 0.13, 0.2, 0.03);
      mouth.rotation.z = -Math.PI / 2;
      p.wear(mouth);
      // Every one of them is liked
      const heart = p.stand(0, 2.05, 0);
      const tip = part(cone, PHONE_PINK, 0, -0.08, 0, 0.2, 0.26, 0.1);
      tip.rotation.z = Math.PI;
      heart.add(...[-0.09, 0.09].map((x) => part(ball, PHONE_PINK, x, 0.07, 0, 0.12, 0.12, 0.08)), tip);
      for (const arm of [p.right, p.left]) arm.position.x *= 4.6;
      return p.done({ prop: heart });
    }
    case "masked": {
      // Black from head to toe, a white label on the back, and the ram that opens doors at six in the morning
      const p = new Person({ coat: BLACK, width: 0.62, shoulders: 0.78, sleeves: 1, limbs: 1.2, trousers: BLACK, hands: PADS });
      p.cap(part(ball, BLACK, 0, 1.56, 0.02, 0.29, 0.31, 0.28), part(box, INKS.skin, 0, 1.59, 0.25, 0.36, 0.1, 0.08), ...[-0.09, 0.09].map((x) => part(knob, WHITE, x, 1.59, 0.29, 0.055, 0.045, 0.02)), part(ball, PADS, 0, 1.68, -0.02, 0.36, 0.28, 0.35), part(box, PADS, 0, 1.72, 0.3, 0.42, 0.05, 0.16), ...[-0.33, 0.33].map((x) => part(box, PADS, x, 1.55, 0, 0.07, 0.2, 0.18)));
      p.wear(part(box, PADS, 0, 1.06, 0, 0.7, 0.52, 0.46), part(box, WHITE, 0, 1.14, -0.24, 0.5, 0.17, 0.03), ...[-0.18, 0, 0.18].map((x) => part(box, BLACK, x, 0.9, 0.25, 0.13, 0.18, 0.06)));
      for (const leg of p.legs) leg.add(part(box, PADS, 0, -0.3, 0.12, 0.19, 0.16, 0.07));
      const ram = p.carry(0, 0.92, 0.5);
      ram.add(pointed(cylinder, STEEL, 0.05, 0.16, 1.15), pointed(cylinder, figure("#ff5a3c"), 0.6, 0.18, 0.16), ...[-0.25, 0.2].map((z) => part(box, BLACK, 0, 0.18, z, 0.06, 0.16, 0.2)));
      return p.done({ gear: ram, castShadow: true });
    }
    case "voter": {
      // Headscarf, cardigan, a skirt down to the ankles, and a bucket from the last campaign, still empty
      const scarf = figure("#d4568f");
      const coat = figure("#9b6b50");
      const p = new Person({ coat, width: 0.6, shoulders: 0.6, sleeves: 1, trousers: figure("#7a4e63") });
      p.face();
      p.cap(part(ball, scarf, 0, 1.6, -0.05, 0.35, 0.36, 0.33), part(cone, scarf, 0, 1.36, 0.14, 0.17, 0.16, 0.14), ...[[-0.2, 1.78, 0.12], [0.18, 1.84, 0.02], [0, 1.9, -0.14], [0.27, 1.62, -0.1], [-0.28, 1.6, -0.08]].map(([x, y, z]) => part(knob, WHITE, x!, y!, z!, 0.06, 0.06, 0.06)));
      p.cap(...[-0.1, 0.1].map((x) => part(box, WHITE, x, 1.58, 0.29, 0.13, 0.1, 0.02)), part(box, INKS.dark, 0, 1.58, 0.285, 0.34, 0.025, 0.03));
      p.wear(part(skirt, figure("#22308c"), 0, 0.42, 0, 0.5, 0.72, 0.42), part(box, WHITE, 0, 0.98, 0.18, 0.1, 0.62, 0.03));
      const pail = p.carry(-0.42, 0.72, 0.16);
      const yellow = figure("#ffd23f", { emissive: "#c98a00", emissiveIntensity: 0.25 });
      const handle = part(torus, STEEL, 0, 0.2, 0, 0.2, 0.22, 0.12);
      pail.add(part(bucket, yellow, 0, 0, 0, 0.24, 0.36, 0.24), part(cylinder, INKS.dark, 0, 0.17, 0, 0.21, 0.03, 0.21), part(box, INKS.navy, 0, 0, 0.21, 0.2, 0.16, 0.05), handle);
      return p.done({ gear: pail, castShadow: true });
    }
    case "turncoat": {
      // A suit in the colours of two parties, a packed suitcase, and a weathervane that knows before he does
      const coat = figure("#ee7a2b");
      const navy = figure("#22308c");
      const p = new Person({ coat, width: 0.58, shoulders: 0.66, sleeves: 1, trousers: navy });
      p.face().hair(INKS.dark, 0.3, 0.15);
      p.wear(part(box, navy, 0.165, 0.79, 0, 0.3, 0.41, 0.36), part(box, navy, 0.17, 1.14, 0, 0.33, 0.37, 0.38), part(box, WHITE, 0, 1.12, 0.19, 0.15, 0.38, 0.04), part(box, figure("#e63946"), 0, 1.06, 0.21, 0.07, 0.32, 0.04));
      const sleeve = part(cylinder, navy, 0, -0.23, 0.02, 0.105, 0.47, 0.105);
      p.left.add(sleeve, part(box, figure("#a8683a"), 0, -0.68, 0.02, 0.14, 0.32, 0.46), part(box, GOLD, 0, -0.68, 0.02, 0.15, 0.05, 0.47));
      const vane = p.stand(0, 2.02, 0);
      const tip = part(cone, GOLD, 0, 0.22, 0.36, 0.13, 0.26, 0.05);
      tip.rotation.x = Math.PI / 2;
      vane.add(part(cylinder, STEEL, 0, 0.06, 0, 0.025, 0.4, 0.025), part(box, GOLD, 0, 0.22, 0, 0.05, 0.05, 0.62), tip, part(box, GOLD, 0, 0.22, -0.32, 0.04, 0.22, 0.2));
      return p.done({ prop: vane });
    }
    case "agent": {
      // Trench coat, hat, and a newspaper with two holes in it
      const coat = figure("#cda873");
      const p = new Person({ coat, width: 0.58, shoulders: 0.66, sleeves: 1, trousers: figure("#5b4a3c") });
      p.hair(INKS.dark, 0.29, 0.2);
      p.cap(part(ball, INKS.skin, 0, 1.54, 0.04, 0.28, 0.27, 0.27), part(box, INKS.dark, 0, 1.64, 0.2, 0.44, 0.12, 0.16), ...[-0.1, 0.1].map((x) => part(ball, BLUE_EYES, x, 1.59, 0.285, 0.055, 0.055, 0.03)));
      const felt = figure("#6b4a34");
      p.cap(part(cylinder, felt, 0, 1.75, 0, 0.44, 0.05, 0.44), part(cylinder, felt, 0, 1.87, -0.02, 0.27, 0.24, 0.27), part(cylinder, INKS.dark, 0, 1.8, -0.02, 0.28, 0.06, 0.28));
      p.wear(part(skirt, coat, 0, 0.5, 0, 0.44, 0.5, 0.34), part(box, figure("#8a6a42"), 0, 0.84, 0, 0.62, 0.09, 0.38), ...[-0.17, 0.17].map((x) => {
        const collar = part(box, coat, x, 1.33, 0.1, 0.24, 0.2, 0.14);
        collar.rotation.z = x * 2;
        return collar;
      }));
      const paper = p.carry(0, 1.5, 0.52);
      for (const s of [-1, 1]) {
        const sheet = new THREE.Group();
        sheet.position.x = s * 0.27;
        sheet.rotation.y = -s * 0.28;
        sheet.add(part(box, WHITE, 0, 0, 0, 0.56, 0.74, 0.03), part(box, INKS.navy, 0, 0.27, 0.02, 0.44, 0.1, 0.02), ...[-0.1, -0.2, -0.3].map((y) => part(box, INKS.navy, 0, y, 0.02, 0.44, 0.035, 0.02)));
        // Somebody is looking through it
        sheet.add(part(ball, INKS.dark, -s * 0.12, 0.09, 0.012, 0.1, 0.085, 0.02), part(ball, BLUE_EYES, -s * 0.12, 0.09, 0.03, 0.055, 0.055, 0.02));
        paper.add(sheet);
      }
      return p.done({ gear: paper });
    }
  }
}
