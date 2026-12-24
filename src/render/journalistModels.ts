import * as THREE from "three";
import { dressLocal, LOCAL_KINDS, type LocalKind } from "./localModels";
import { figure, SHARED_MAT } from "./materials";
import { GEO, INKS, part, Person, pointed, type PressFigure } from "./person";

/** The press: there from the first minute to the last, wherever you are. */
const EVERYWHERE = ["reporter", "paparazzi", "anchor", "cameraman", "editor", "troll"] as const;
type Everywhere = (typeof EVERYWHERE)[number];

/** Everybody in the crowd who goes on two legs: the press, and the people of each neighbourhood (see localModels.ts). */
export const PRESS_KINDS = [...EVERYWHERE, ...LOCAL_KINDS] as const;
export type PressKind = Everywhere | LocalKind;
export type { PressFigure } from "./person";

const isLocal = (kind: PressKind): kind is LocalKind => (LOCAL_KINDS as readonly string[]).includes(kind);

const FLASH_GLOW = new THREE.MeshBasicMaterial({ color: "#fff6c8" });
const REC_GLOW = new THREE.MeshBasicMaterial({ color: "#ff2a2a" });
const SCREEN_GLOW = new THREE.MeshBasicMaterial({ color: "#a9f3ff" });
const PRESS_RED = figure("#e63946", { emissive: "#b81d29", emissiveIntensity: 0.4 });
const METAL = figure("#2b303a");
const SCOOTER = figure("#35c7a4");
const VEST = figure("#cdd5f3");
const VISOR = figure("#2fa866");
const SLIPPERS = figure("#ff8fb1");
const COMMENT = figure("#8a63f0");
const { box, ball, cylinder, torus } = GEO;

/** Built once per kind. Places are measured from the ground between the feet. */
export function buildPressFigure(kind: PressKind): PressFigure {
  return isLocal(kind) ? dressLocal(kind) : dressPress(kind);
}

function dressPress(kind: Everywhere): PressFigure {
  switch (kind) {
    case "reporter": {
      // Sleeves rolled up, tie over the shoulder, and a microphone with the cube of the channel on it
      const p = new Person({ coat: figure("#7f93ee"), width: 0.52, sleeves: 0.5 });
      p.face().hair(INKS.dark, 0.3, 0.17);
      const tie = part(box, PRESS_RED, 0.05, 1.08, 0.21, 0.1, 0.4, 0.04);
      tie.rotation.z = 0.28;
      p.wear(tie, part(box, SHARED_MAT.white, -0.13, 0.9, 0.2, 0.13, 0.18, 0.03), part(box, PRESS_RED, -0.13, 0.95, 0.215, 0.13, 0.04, 0.03));
      p.left.add(part(cylinder, METAL, 0, -0.5, 0.2, 0.04, 0.34, 0.04), part(box, PRESS_RED, 0, -0.52, 0.36, 0.25, 0.25, 0.25), part(box, SHARED_MAT.white, 0, -0.52, 0.36, 0.26, 0.08, 0.26), part(ball, METAL, 0, -0.52, 0.53, 0.09, 0.09, 0.09));
      p.right.add(part(box, SHARED_MAT.white, 0, -0.52, 0.1, 0.17, 0.05, 0.24));
      return p.done();
    }
    case "paparazzi": {
      // Hood up, long lens, and a rented scooter
      const coat = figure("#17646c");
      const p = new Person({ coat, width: 0.5, sleeves: 1 });
      p.face();
      p.cap(part(ball, coat, 0, 1.63, -0.05, 0.34, 0.33, 0.32), part(box, SHARED_MAT.darkTrim, 0, 1.71, 0.24, 0.3, 0.06, 0.2));
      p.wear(part(box, SHARED_MAT.darkTrim, 0, 1.0, -0.25, 0.36, 0.42, 0.16));
      const camera = p.carry(0, 1.24, 0.36);
      camera.add(part(box, METAL, 0, 0, 0, 0.36, 0.25, 0.2), pointed(cylinder, SHARED_MAT.darkTrim, 0.24, 0.1, 0.34), pointed(cylinder, VEST, 0.42, 0.115, 0.05), part(box, FLASH_GLOW, 0, 0.18, 0.04, 0.24, 0.13, 0.08));
      const scooter = p.stand(0, 0, 0);
      scooter.add(...scooterParts());
      return p.done({ gear: camera, prop: scooter });
    }
    case "anchor": {
      // Shoulders, hair and teeth, all of them too big; and the studio desk, pushed ahead like a wall
      const coat = figure("#22308c");
      const p = new Person({ coat, width: 0.62, shoulders: 0.86, sleeves: 1 });
      p.face().hair(INKS.silver, 0.34, 0.2);
      p.cap(part(ball, INKS.silver, 0, 1.86, 0.1, 0.27, 0.14, 0.22), part(box, SHARED_MAT.white, 0, 1.45, 0.25, 0.2, 0.07, 0.05));
      p.wear(part(box, SHARED_MAT.white, 0, 1.08, 0.2, 0.24, 0.42, 0.04), part(box, PRESS_RED, 0, 1.02, 0.225, 0.1, 0.36, 0.04));
      const desk = p.carry(0, 0.88, 0.5);
      desk.add(
        part(box, SHARED_MAT.white, 0, -0.06, 0, 1.5, 0.82, 0.22),
        part(box, coat, 0, 0.38, -0.04, 1.62, 0.1, 0.42),
        part(box, PRESS_RED, 0, 0.1, 0.13, 0.82, 0.22, 0.05),
        part(box, SHARED_MAT.white, 0, 0.1, 0.16, 0.56, 0.07, 0.03),
        part(box, coat, 0, -0.32, 0.12, 1.5, 0.12, 0.04),
        part(cylinder, PRESS_RED, 0.56, 0.5, -0.04, 0.07, 0.15, 0.07),
        part(box, VEST, -0.42, 0.45, -0.04, 0.34, 0.05, 0.26),
      );
      return p.done({ gear: desk, castShadow: true });
    }
    case "cameraman": {
      // Broad, vest full of pockets, headphones, and half a television on his shoulder
      const p = new Person({ coat: figure("#4a56b8"), width: 0.62, sleeves: 0.6, trousers: figure("#3a3f5c") });
      p.face().hair(INKS.dark, 0.29, 0.13);
      p.cap(part(torus, METAL, 0, 1.6, 0, 0.3, 0.29, 0.3), ...[-0.29, 0.29].map((x) => part(ball, METAL, x, 1.56, 0, 0.08, 0.12, 0.12)));
      p.wear(...[-0.18, 0.18].map((x) => part(box, VEST, x, 0.98, 0.2, 0.22, 0.6, 0.05)), part(box, VEST, 0, 0.98, -0.2, 0.56, 0.6, 0.05), ...[-0.18, 0.18].map((x) => part(box, METAL, x, 0.84, 0.235, 0.15, 0.13, 0.04)));
      const camera = p.carry(0.36, 1.5, 0.16);
      camera.add(
        part(box, METAL, 0, 0, 0, 0.3, 0.36, 0.84),
        pointed(cylinder, SHARED_MAT.darkTrim, 0.52, 0.13, 0.26),
        part(box, SHARED_MAT.darkTrim, 0, 0, 0.66, 0.36, 0.28, 0.06),
        pointed(cylinder, VEST, 0.18, 0.07, 0.44, 0.27),
        part(ball, REC_GLOW, 0.1, 0.21, -0.2, 0.07, 0.07, 0.07),
        part(box, VEST, 0.16, 0, -0.1, 0.03, 0.2, 0.4),
      );
      return p.done({ gear: camera });
    }
    case "editor": {
      // Belly, visor, moustache, and tomorrow's front page held over his head
      const coat = figure("#b3203f");
      const p = new Person({ coat, width: 0.72, shoulders: 0.76, sleeves: 0.55 });
      p.face().hair(INKS.silver, 0.3, 0.13);
      p.cap(part(box, VISOR, 0, 1.68, 0.26, 0.5, 0.05, 0.3), part(box, VISOR, 0, 1.71, 0, 0.6, 0.08, 0.56), part(box, INKS.silver, 0, 1.47, 0.27, 0.26, 0.07, 0.07));
      p.wear(part(ball, coat, 0, 0.86, 0.12, 0.36, 0.3, 0.26), part(box, SHARED_MAT.white, 0, 1.14, 0.2, 0.22, 0.3, 0.05), part(box, INKS.navy, 0, 1.1, 0.225, 0.09, 0.3, 0.05));
      const page = p.carry(0, 2.35, 0.1);
      page.add(part(box, SHARED_MAT.white, 0, 0, 0, 1.25, 0.86, 0.05), ...[-1, 1].flatMap((s) => frontPage(s * 0.035)));
      return p.done({ gear: page, castShadow: true });
    }
    case "troll": {
      // Never leaves the house: hood, slippers, headphones, and a screen that lights up his face
      const coat = figure("#6f5fb0");
      const p = new Person({ coat, width: 0.56, sleeves: 1, trousers: figure("#8d93ab"), shoes: SLIPPERS });
      p.face(figure("#cfeef2"));
      p.cap(part(ball, coat, 0, 1.62, -0.06, 0.36, 0.36, 0.33), ...[-0.1, 0.1].map((x) => part(box, SCREEN_GLOW, x, 1.6, 0.285, 0.14, 0.1, 0.03)));
      p.cap(part(torus, METAL, 0, 1.63, -0.04, 0.37, 0.36, 0.32), ...[-0.36, 0.36].map((x) => part(ball, METAL, x, 1.58, 0, 0.09, 0.14, 0.14)));
      const laptop = p.carry(0, 1.02, 0.46);
      const lid = part(box, METAL, 0, 0.23, 0.2, 0.68, 0.46, 0.04);
      const screen = part(box, SCREEN_GLOW, 0, 0.23, 0.175, 0.6, 0.38, 0.02);
      lid.rotation.x = screen.rotation.x = 0.22;
      // The thumb on the lid
      const thumb = [part(box, SHARED_MAT.white, 0.04, 0.19, 0.243, 0.2, 0.17, 0.03), part(box, SHARED_MAT.white, 0, 0.31, 0.27, 0.075, 0.14, 0.03), part(box, COMMENT, -0.11, 0.19, 0.243, 0.06, 0.17, 0.03)];
      laptop.add(part(box, METAL, 0, 0, 0, 0.68, 0.05, 0.42), lid, screen, ...thumb, part(cylinder, VISOR, 0.27, 0.1, -0.08, 0.05, 0.16, 0.05));
      return p.done({ gear: laptop });
    }
  }
}

/** Headline, picture and columns, printed on both sides. */
function frontPage(z: number): THREE.Mesh[] {
  return [
    part(box, INKS.navy, 0, 0.3, z, 1.08, 0.15, 0.02),
    part(box, PRESS_RED, -0.3, -0.06, z, 0.46, 0.42, 0.02),
    ...[0.12, 0, -0.12, -0.24].map((y) => part(box, INKS.navy, 0.28, y, z, 0.5, 0.045, 0.02)),
  ];
}

function scooterParts(): THREE.Mesh[] {
  const stem = part(cylinder, SCOOTER, 0, 0.7, 0.55, 0.04, 1.05, 0.04);
  stem.rotation.x = -0.16;
  const wheels = [-0.55, 0.62].map((z) => {
    const wheel = part(cylinder, METAL, 0, 0.15, z, 0.15, 0.09, 0.15);
    wheel.rotation.z = Math.PI / 2;
    return wheel;
  });
  return [part(box, SCOOTER, 0, 0.17, 0, 0.3, 0.09, 1.1), stem, part(box, METAL, 0, 1.2, 0.46, 0.62, 0.06, 0.06), part(box, FLASH_GLOW, 0, 1.06, 0.53, 0.1, 0.1, 0.05), ...wheels];
}

/** Left behind on the pavement, like all of them. */
export function buildScooter(): THREE.Group {
  const g = new THREE.Group();
  g.add(...scooterParts());
  return g;
}

/** Somebody is writing a comment... */
export function buildBubble(): THREE.Group {
  const g = new THREE.Group();
  const tail = part(GEO.cone, SHARED_MAT.white, -0.12, -0.24, 0, 0.1, 0.22, 0.08);
  tail.rotation.z = Math.PI - 0.35;
  g.add(part(ball, SHARED_MAT.white, 0, 0, 0, 0.42, 0.25, 0.14), tail, ...[-0.19, 0, 0.19].map((x) => part(ball, COMMENT, x, 0, 0.12, 0.07, 0.07, 0.04)));
  return g;
}
