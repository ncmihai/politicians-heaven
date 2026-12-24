import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Debris } from "./debris";
import { Impact } from "./impact";
import { Editor, SAID, WORDS } from "./words";

/** How far the camera has turned: [up, over to the right side]. */
function turned(impact: Impact): [number, number] {
  const cam = new THREE.PerspectiveCamera();
  impact.apply(cam);
  return [cam.rotation.x, cam.rotation.z];
}

describe("render/impact", () => {
  it("throws your head the way you were hit", () => {
    const hit = (dx: number, dz: number): [number, number] => {
      const i = new Impact();
      i.blow(dx, dz, 0);
      for (let k = 0; k < 4; k++) i.update(1 / 60);
      return turned(i);
    };
    // Looking along +Z: a blow from the front comes along -Z and throws the head back
    expect(hit(0, -1)[0]).toBeGreaterThan(0.01);
    expect(hit(0, 1)[0]).toBeLessThan(-0.01);
    expect(Math.sign(hit(1, 0)[1])).toBe(-Math.sign(hit(-1, 0)[1]));
  });

  it("feels an explosion by how near it is, calms down, and does nothing when it is switched off", () => {
    const after = (strength: number, far: number, seconds: number, on = true): number => {
      const i = new Impact();
      i.enabled = on;
      i.shake(strength, far);
      let most = 0;
      for (let t = 0; t < seconds; t += 1 / 60) {
        i.update(1 / 60);
        most = Math.max(most, Math.abs(turned(i)[0]));
      }
      const [x] = turned(i);
      return seconds > 0.2 ? Math.abs(x) : most;
    };
    expect(after(0.9, 0, 0.1)).toBeGreaterThan(3 * after(0.9, 15, 0.1));
    expect(after(0.9, 60, 0.1)).toBe(0);
    expect(after(0.9, 0, 1.5)).toBeLessThan(0.0005);
    expect(after(0.9, 0, 0.1, false)).toBe(0);
  });

  it("prints a page in two inks for a blink, stops time only when you are alone, and not again at once", () => {
    const i = new Impact();
    expect(i.stamp).toBe(0);
    expect(i.print(true)).toBe(true);
    expect(i.stamp).toBe(1);
    expect(i.holding).toBe(true);
    i.update(0.05);
    expect(i.print(true)).toBe(false);
    for (let k = 0; k < 10; k++) i.update(1 / 60);
    expect(i.stamp).toBe(0);
    expect(i.holding).toBe(false);
    for (let k = 0; k < 40; k++) i.update(1 / 60);
    expect(i.print(false)).toBe(true);
    expect(i.holding).toBe(false);
    i.enabled = false;
    expect(i.stamp).toBe(0);
    expect(i.print(true)).toBe(false);
  });

  it("prints few words: one at a time, never the same one twice in a row, and a big one whenever it comes", () => {
    const e = new Editor();
    const printed: string[] = [];
    // A hundred explosions and as many flashes in five seconds
    for (let k = 0; k < 300; k++) {
      e.tick(1 / 60);
      for (const w of ["BUM!", "BLIȚ!"]) if (k % 3 === 0 && e.prints(w, 0)) printed.push(w);
    }
    expect(printed.length).toBeGreaterThan(4);
    expect(printed.length).toBeLessThan(10);
    expect(printed.some((w, k) => w === printed[k + 1])).toBe(false);
    e.tick(3);
    expect(e.prints("BUM!", 3)).toBe(false);
    expect(e.prints("TROSC!", 3, true)).toBe(true);
    for (const w of Object.values(SAID)) expect(w in WORDS).toBe(true);
  });

  it("keeps the flying bits few, and takes them away", () => {
    const debris = new Debris(new THREE.Group());
    for (let k = 0; k < 60; k++) debris.burst("spark", 0, 0, 20, "#ff0000");
    expect(debris.count("spark")).toBe(90);
    debris.burst("sheet", 0, 0, 5);
    for (let k = 0; k < 40; k++) debris.update(1 / 60);
    expect(debris.count("spark")).toBe(0);
    // Paper takes its time
    expect(debris.count("sheet")).toBe(5);
    for (let k = 0; k < 80; k++) debris.update(1 / 60);
    expect(debris.count("sheet")).toBe(0);
  });
});
