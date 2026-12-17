import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { computeTargetFog } from "./scene";

describe("scene atmospheric fog (Stage 3A)", () => {
  it("computes camera-aware near/far bounds for tps, iso, and menu", () => {
    expect(computeTargetFog("city", 1, "tps", false)).toMatchObject({ near: 26, far: 74 });
    expect(computeTargetFog("city", 1, "iso", false)).toMatchObject({ near: 42, far: 98 });
    expect(computeTargetFog("plaza", 1, "tps", true)).toMatchObject({ near: 28, far: 82 });
  });

  it("blends distinct biome tints while preserving stage theme distinction", () => {
    const city1 = computeTargetFog("city", 1, "tps");
    const country1 = computeTargetFog("countryside", 1, "tps");
    const mtn1 = computeTargetFog("mountain", 1, "tps");

    expect(city1.colorHex).not.toBe(country1.colorHex);
    expect(city1.colorHex).not.toBe(mtn1.colorHex);
    expect(country1.colorHex).not.toBe(mtn1.colorHex);

    // Mountain alpine mist shifts visibly cooler (higher blue channel) than warm Bucharest city
    const cCity = new THREE.Color(city1.colorHex);
    const cMtn = new THREE.Color(mtn1.colorHex);
    expect(cMtn.b).toBeGreaterThan(cCity.b);

    // Stages 1, 2, 3 remain distinct in the same biome
    const city2 = computeTargetFog("city", 2, "tps");
    const city3 = computeTargetFog("city", 3, "tps");
    expect(city1.colorHex).not.toBe(city2.colorHex);
    expect(city2.colorHex).not.toBe(city3.colorHex);
    expect(city1.colorHex).not.toBe(city3.colorHex);
  });
});
