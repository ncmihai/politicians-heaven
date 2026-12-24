import { describe, expect, it } from "vitest";
import { castFor } from "./crowd";
import { ENEMY_ARCHETYPES, isBossKind } from "./director";
import { DOSSIERS, dossierOf } from "./dossiers";
import { idle } from "./fightKit";
import { createRunState, stepSimulation } from "./simulation";
import type { EnemyKind } from "./types";

const crowd = (Object.keys(ENEMY_ARCHETYPES) as EnemyKind[]).filter((k) => !isBossKind(k) && k !== "clone" && k !== "clock");

describe("game/dossiers", () => {
  it("knows everybody in the crowd, in Romanian with the right letters", () => {
    for (const kind of crowd) expect(dossierOf(kind), kind).toBeDefined();
    expect(DOSSIERS).toHaveLength(crowd.length);
    for (const d of DOSSIERS) {
      const text = `${d.where} ${d.does} ${d.answer} ${d.real}`;
      expect(text, d.kind).not.toMatch(/[\u015f\u0163\u015e\u0162"]|\d\.\d(?!\d\d)/);
      expect(d.answer.length, d.kind).toBeLessThan(130);
    }
  });

  it("a rehearsal brings only those invited, forever, and nobody falls or wins anything", () => {
    for (const kind of crowd.filter((k) => k !== "bear")) {
      const state = createRunState(`probe-${kind}`, [{ id: "p1", name: "A" }], { pauseOnLevelUp: true, rehearsal: kind });
      const invited = new Set(castFor(kind).who.map(([k]) => k));
      const p = state.players.p1!;
      const came = new Set<EnemyKind>();
      let met = 0;
      for (let i = 0; i < 60 * 14; i++) {
        stepSimulation(state, { p1: idle(i + 1, { fire: true, aimX: p.x + Math.sin(i / 40) * 9, aimZ: p.z + Math.cos(i / 40) * 9 }) }, 1 / 60);
        for (const e of state.enemies) came.add(e.kind);
        if (state.enemies.some((e) => e.kind === kind)) met++;
      }
      expect([...came].filter((k) => !invited.has(k)), kind).toEqual([]);
      expect(met, kind).toBeGreaterThan(60 * 8);
      expect(state.phase, kind).toBe("playing");
      expect(state.teamLevel, kind).toBe(1);
      expect(state.totalKills, kind).toBe(0);
    }
  });
});
