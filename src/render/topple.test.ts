import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBossRig } from "./bossModels";
import { SHARED_MAT } from "./materials";
import { rememberColours, Topple, TOPPLE_SEC } from "./topple";

const DT = 1 / 60;

describe("render/topple", () => {
  it("tips a boss away from the blow, lands once and is gone before the page opens", () => {
    const { root } = createBossRig("justiceBoss");
    root.position.set(5, 0, 5);
    root.scale.setScalar(2.5);
    const lands: number[] = [];
    let gone = 0;
    const fall = new Topple(root, "justiceBoss", 1, 0, { onLand: (x) => lands.push(x), onGone: () => (gone += 1) });
    const up = new THREE.Vector3();
    let furthest = 0;
    let t = 0;
    while (fall.step(DT)) {
      t += DT;
      furthest = Math.max(furthest, up.set(0, 1, 0).applyQuaternion(root.quaternion).x);
      expect(t).toBeLessThan(TOPPLE_SEC + 0.1);
    }
    expect(furthest).toBeGreaterThan(0.98);
    expect(lands).toHaveLength(1);
    expect(lands[0]).toBeGreaterThan(5);
    expect(gone).toBe(1);
  });

  it("leaves the marks on the ground behind, and puts the van on its side whichever way it was pushed", () => {
    const { root } = createBossRig("mediaBoss");
    const fall = new Topple(root, "mediaBoss", 0, 1, { onLand: () => {}, onGone: () => {} });
    root.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (mat instanceof THREE.MeshBasicMaterial && mat.transparent) expect(o.visible).toBe(false);
    });
    for (let t = 0; t < 1.2; t += DT) fall.step(DT);
    expect(Math.abs(new THREE.Vector3(0, 1, 0).applyQuaternion(root.quaternion).x)).toBeGreaterThan(0.9);
  });

  it("falls in its own colours even when the last hit had just turned it white", () => {
    const rig = createBossRig("mediaBoss");
    rememberColours(rig.root);
    for (const m of rig.bodyMeshes) m.material = SHARED_MAT.hitFlash;
    new Topple(rig.root, "mediaBoss", 0, 1, { onLand: () => {}, onGone: () => {} });
    for (const m of rig.bodyMeshes) expect(m.material).toBe(rig.baseBodyMat);
  });
});
