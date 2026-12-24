import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CHARACTER_ORDER } from "../game/characters";
import { createRunState, DASH_DURATION } from "../game/simulation";
import type { CharacterId, PlayerState } from "../game/types";
import { createCharacterRig, updateCharacterRig, type CharacterRig } from "./characterModels";

const DT = 1 / 60;

// The name over the head is painted on a canvas; the rest of a figure needs no page
beforeAll(() => vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => null }) }));
afterAll(() => vi.unstubAllGlobals());

function candidate(id: CharacterId): { rig: CharacterRig; p: PlayerState } {
  const p = createRunState("motion", [{ id: "p", name: "", characterId: id }]).players.p!;
  Object.assign(p, { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, invulnTimer: 0 });
  return { rig: createCharacterRig(id, "#ffd166"), p };
}

/** The room the figure itself takes, without rings, names and strings. */
function room(rig: CharacterRig): THREE.Box3 {
  rig.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  rig.rig.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.parent !== rig.strings) box.expandByObject(o, true);
  });
  return box;
}

describe("render/characterMotion", () => {
  it("keeps the legs with the rest of the figure, so they blink, roll and fall together", () => {
    for (const id of CHARACTER_ORDER) {
      const { rig, p } = candidate(id);
      rig.root.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh || !o.castShadow) return;
        let inside = false;
        o.traverseAncestors((a) => (inside ||= a === rig.rig));
        expect(inside).toBe(true);
      });
      p.invulnTimer = 0.4;
      const seen = new Set<boolean>();
      for (let t = 0; t < 0.4; t += DT) {
        updateCharacterRig(rig, p, DT);
        seen.add(rig.rig.visible);
      }
      expect(seen).toEqual(new Set([true, false]));
    }
  });

  it("rolls over the ground during a Dodge, never through it", () => {
    for (const id of CHARACTER_ORDER) {
      for (let k = 0; k < 8; k++) {
        const { rig, p } = candidate(id);
        const a = (k * Math.PI) / 4;
        Object.assign(p, { dashDirX: Math.sin(a), dashDirZ: Math.cos(a) });
        for (let left = DASH_DURATION; left > 0; left -= DT) {
          p.dashTimer = left;
          updateCharacterRig(rig, p, DT);
          const box = room(rig);
          expect(box.min.y).toBeGreaterThan(-0.16);
          expect(box.max.y).toBeLessThan(3.2);
        }
      }
    }
  });

  it("steps sideways when the player goes sideways", () => {
    const swing = (vx: number, vz: number): { x: number; z: number } => {
      const { rig, p } = candidate("basescu");
      Object.assign(p, { vx, vz });
      const most = { x: 0, z: 0 };
      for (let i = 0; i < 90; i++) {
        updateCharacterRig(rig, p, DT);
        most.x = Math.max(most.x, Math.abs(rig.legs[0]!.rotation.x));
        most.z = Math.max(most.z, Math.abs(rig.legs[0]!.rotation.z));
      }
      return most;
    };
    const ahead = swing(0, 10);
    const aside = swing(10, 0);
    expect(ahead.x).toBeGreaterThan(0.6);
    expect(ahead.z).toBeLessThan(0.1);
    expect(aside.z).toBeGreaterThan(0.35);
    expect(aside.x).toBeLessThan(ahead.x);
  });

  it("lets go of what it throws and takes out the next one before the next throw", () => {
    const { rig, p } = candidate("vadim");
    p.fireCooldown = 0;
    updateCharacterRig(rig, p, DT);
    expect(rig.gun.visible).toBe(true);
    const back: boolean[] = [];
    for (let left = 0.4; left > 0; left -= DT) {
      p.fireCooldown = left;
      updateCharacterRig(rig, p, DT);
      back.push(rig.gun.visible);
    }
    expect(back[1]).toBe(false);
    expect(back.at(-3)).toBe(true);
  });

  it("falls away from whoever dealt the blow, lies on the ground, and gets up again", () => {
    const { rig, p } = candidate("becali");
    updateCharacterRig(rig, p, DT);
    const tall = room(rig).max.y;
    p.status = "downed";
    for (let t = 0; t < 1.5; t += DT) updateCharacterRig(rig, p, DT, { threat: { x: 0, z: 2 } });
    const lying = room(rig);
    expect(lying.max.y).toBeLessThan(tall * 0.75);
    expect(lying.min.y).toBeGreaterThan(-0.2);
    // The blow came from the front, so the head is behind
    rig.head.updateWorldMatrix(true, false);
    expect(rig.head.getWorldPosition(new THREE.Vector3()).z).toBeLessThan(-0.8);
    p.status = "alive";
    for (let t = 0; t < 0.6; t += DT) updateCharacterRig(rig, p, DT);
    expect(room(rig).max.y).toBeCloseTo(tall, 0);
  });
});
