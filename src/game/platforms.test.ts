import { describe, expect, it } from "vitest";
import { PLATFORMS, platformArmor, platformDamageMult, rollPlatformOffer, stepPlatformMeter, tribunSpecialMult } from "./platforms";
import type { PlatformId } from "./types";

const DT = 1 / 60;

function runMeter(platform: "fugar" | "baricada", start: number, seconds: number, over: { speed?: number; dashing?: boolean; grazed?: number } = {}): number {
  let m = start;
  for (let t = 0; t < seconds; t += DT) m = stepPlatformMeter(platform, m, over.speed ?? 0, 10, over.dashing ?? false, over.grazed ?? 0, DT);
  return m;
}

describe("platforms", () => {
  it("offers 3 different platforms that depend only on seed and slot", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const offer = rollPlatformOffer(seed, 0);
      expect(new Set(offer).size).toBe(3);
      expect(rollPlatformOffer(seed, 0)).toEqual(offer);
      for (const id of offer) seen.add(id);
    }
    expect(seen.size).toBe(PLATFORMS.length);
  });

  it("charges Fugarul only by running past enemies; fleeing drains it slowly, stopping drains it fast", () => {
    expect(runMeter("fugar", 0, 1, { speed: 10, grazed: 1 })).toBeGreaterThan(0.9);
    expect(runMeter("fugar", 0, 2, { speed: 10 })).toBe(0);
    expect(runMeter("fugar", 1, 1, { speed: 10 })).toBeGreaterThan(0.7);
    expect(runMeter("fugar", 1, 0.8, { grazed: 3 })).toBeLessThan(0.05);
  });

  it("plants Baricada in under a second, forgives a side step, uproots it on the run, and lets a Dodge carry it along", () => {
    expect(runMeter("baricada", 0, 0.8)).toBe(1);
    expect(runMeter("baricada", 1, 0.25, { speed: 10 })).toBeGreaterThan(0.7);
    expect(runMeter("baricada", 1, 1, { speed: 10 })).toBe(0);
    expect(runMeter("baricada", 1, 0.32, { speed: 19, dashing: true })).toBe(1);
  });

  it("pays the right style and punishes the wrong one, for every platform", () => {
    const near = 1;
    const far = 14;
    const right = [
      platformDamageMult({ platform: "fugar", platformMeter: 1 }, far, false),
      platformDamageMult({ platform: "baricada", platformMeter: 1 }, far, false),
      platformDamageMult({ platform: "baie", platformMeter: 0 }, near, false),
      platformDamageMult({ platform: "tribun", platformMeter: 0 }, far, true) * tribunSpecialMult(1),
    ];
    const wrong = [
      platformDamageMult({ platform: "fugar", platformMeter: 0 }, far, false),
      platformDamageMult({ platform: "baricada", platformMeter: 0 }, far, false),
      platformDamageMult({ platform: "baie", platformMeter: 0 }, far, false),
      platformDamageMult({ platform: "tribun", platformMeter: 0 }, far, false),
    ];
    for (const m of right) expect(m).toBeGreaterThanOrEqual(1.8);
    for (const m of wrong) expect(m).toBeLessThanOrEqual(0.5);
    expect(platformDamageMult({ platform: null, platformMeter: 0 }, far, false)).toBe(1);
  });

  it("caps the Tribunul's crowd bonus and gives each platform its own armor", () => {
    expect(tribunSpecialMult(10)).toBeGreaterThan(tribunSpecialMult(3));
    expect(tribunSpecialMult(100)).toBe(tribunSpecialMult(16));
    expect(tribunSpecialMult(0)).toBe(tribunSpecialMult(1));
    const shield = platformArmor({ platform: "baricada", platformMeter: 1 });
    expect(PLATFORMS.find((p) => p.id === "baricada")!.good).toContain(`${Math.round((1 - shield) * 100)}% mai puțin`);
    expect(platformArmor({ platform: "baricada", platformMeter: 0 })).toBe(1);
    expect(platformArmor({ platform: "fugar", platformMeter: 1 })).toBeGreaterThan(1);
    expect(platformArmor({ platform: null, platformMeter: 0 })).toBe(1);
  });

  it("promises on the cards exactly what the rules do", () => {
    const card = (id: PlatformId) => PLATFORMS.find((p) => p.id === id)!;
    const best = (text: string) => Number(/damage ×([\d.]+)/.exec(text)![1]);
    const worst = (text: string) => Number(/(\d+)% damage/.exec(text)![1]) / 100;
    for (const id of ["fugar", "baricada"] as const) {
      expect(platformDamageMult({ platform: id, platformMeter: 1 }, 5, false), id).toBeCloseTo(best(card(id).good), 5);
      expect(platformDamageMult({ platform: id, platformMeter: 0 }, 5, false), id).toBeCloseTo(worst(card(id).bad), 5);
    }
    expect(platformDamageMult({ platform: "baie", platformMeter: 0 }, 0, false)).toBeCloseTo(best(card("baie").good), 5);
    expect(platformDamageMult({ platform: "baie", platformMeter: 0 }, 30, false)).toBeCloseTo(worst(card("baie").bad), 5);
    expect(platformDamageMult({ platform: "tribun", platformMeter: 0 }, 5, false)).toBeCloseTo(worst(card("tribun").bad), 5);
    const quick = (id: PlatformId) => [...card(id).short.matchAll(/×(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
    for (const id of ["fugar", "baricada", "baie"] as const) expect(quick(id), id).toEqual([best(card(id).good), worst(card(id).bad)]);
    expect(quick("tribun")).toEqual([worst(card("tribun").bad)]);
    expect(card("fugar").bad).toContain(`${Math.round((platformArmor({ platform: "fugar", platformMeter: 0 }) - 1) * 100)}% mai tare`);
  });
});
