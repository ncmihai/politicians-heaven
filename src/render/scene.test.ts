import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { computeTargetFog } from "./scene";

describe("scene atmospheric fog (Stage 3A)", () => {
  it("computes camera-aware near/far bounds for tps and iso", () => {
    expect(computeTargetFog("centru", 1, "tps")).toMatchObject({ near: 26, far: 74 });
    expect(computeTargetFog("centru", 1, "iso")).toMatchObject({ near: 42, far: 98 });
  });

  it("blends distinct biome tints while preserving stage theme distinction", () => {
    const city1 = computeTargetFog("centru", 1, "tps");
    const country1 = computeTargetFog("vile", 1, "tps");
    const mtn1 = computeTargetFog("padure", 1, "tps");

    expect(city1.colorHex).not.toBe(country1.colorHex);
    expect(city1.colorHex).not.toBe(mtn1.colorHex);
    expect(country1.colorHex).not.toBe(mtn1.colorHex);

    // The forest in the north looks cooler (more blue) than the old town
    const cCity = new THREE.Color(city1.colorHex);
    const cMtn = new THREE.Color(mtn1.colorHex);
    expect(cMtn.b).toBeGreaterThan(cCity.b);

    // Stages 1, 2, 3 remain distinct in the same biome
    const city2 = computeTargetFog("centru", 2, "tps");
    const city3 = computeTargetFog("centru", 3, "tps");
    expect(city1.colorHex).not.toBe(city2.colorHex);
    expect(city2.colorHex).not.toBe(city3.colorHex);
    expect(city1.colorHex).not.toBe(city3.colorHex);
  });
});
