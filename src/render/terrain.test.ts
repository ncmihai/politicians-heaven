import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { STATIONS, groundAt } from "../game/city";
import { aimOnGround, onFlatGround, raisedBy, standOn, terrainUniform } from "./terrain";

describe("hills", () => {
  it("move the world around the player: their own ground is height zero", () => {
    const { x, z } = STATIONS.parlament;
    standOn(x, z, true, 1);
    expect(terrainUniform.value[0]).toBeCloseTo(groundAt(x, z), 5);
    expect(raisedBy(x, z)).toBeCloseTo(0, 5);
    expect(raisedBy(0, 0)).toBeLessThan(-4);
  });

  it("do not lead shots astray: aiming at somebody higher or lower points at them", () => {
    for (const [px, pz, ex, ez] of [[135, 120, 140, 107], [150, 210, 138, 222], [64, 300, 64, 318], [160, 160, 170, 150]] as const) {
      standOn(px, pz, true, 1);
      const camera = new THREE.Vector3(px + 17, 23, pz + 17);
      const chest = new THREE.Vector3(ex, 1.1 + raisedBy(ex, ez), ez);
      const hit = aimOnGround(new THREE.Ray(camera, chest.clone().sub(camera).normalize()))!;
      expect(Math.hypot(hit.x - ex, hit.z - ez), `${ex},${ez}`).toBeLessThan(0.1);
    }
    expect(aimOnGround(new THREE.Ray(new THREE.Vector3(0, 5, 0), new THREE.Vector3(1, 0.2, 0).normalize()))).toBeNull();
  });

  it("do not sink the portrait on the front page when a run ends on top of one", () => {
    const { x, z } = STATIONS.parlament;
    standOn(x, z, true, 1);
    const before = [...terrainUniform.value];
    let during: number[] = [];
    onFlatGround(() => (during = [...terrainUniform.value]));
    expect(during.slice(0, 2)).toEqual([0, 0]);
    expect([...terrainUniform.value]).toEqual(before);
  });
});
