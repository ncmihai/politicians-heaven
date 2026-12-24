import { describe, expect, it } from "vitest";
import { CHARACTERS, CHARACTER_ORDER } from "../game/characters";
import { ENEMY_ARCHETYPES } from "../game/director";
import { EVOLUTIONS, EVOLVED_LEVEL, emptyItemBag } from "../game/items";
import type { EnemyKind } from "../game/types";
import { damageRanking, writeStory } from "./gazette";

describe("Gazeta Raiului", () => {
  it("has its own story for every enemy that can end a run, with a tip to try next", () => {
    const titles = new Set<string>();
    const killers = (Object.keys(ENEMY_ARCHETYPES) as EnemyKind[]).filter((kind) => ENEMY_ARCHETYPES[kind].damage > 0);
    for (const killer of killers) {
      const story = writeStory({ won: false, killer, characterId: "vadim" });
      expect(story.tip.length, killer).toBeGreaterThan(20);
      titles.add(story.title);
    }
    expect(titles.size).toBe(killers.length);
  });

  it("names the candidate and leaves no blanks behind", () => {
    for (const characterId of CHARACTER_ORDER) {
      for (const killer of [null, ...(Object.keys(ENEMY_ARCHETYPES) as EnemyKind[])]) {
        for (const won of [true, false]) {
          const { title, lead, tip } = writeStory({ won, killer, characterId });
          expect(`${title} ${lead} ${tip}`).not.toMatch(/[{}]|undefined/);
        }
      }
      expect(writeStory({ won: true, killer: null, characterId }).title).toContain(CHARACTERS[characterId].name);
    }
  });

  it("ranks what the build did, by its evolved name once it evolved", () => {
    const items = { ...emptyItemBag(), bancomat: EVOLVED_LEVEL };
    const ranking = damageRanking({ characterId: "becali", items, damageBy: { primary: 100, bancomat: 300, special: 50, mita_sistemica: 50 } }, 3);
    expect(ranking.map((r) => r.name)).toEqual([EVOLUTIONS.bancomat!.name, CHARACTERS.becali.primary.name, CHARACTERS.becali.special.name]);
    expect(ranking[0]!.share).toBeCloseTo(0.6, 5);
    expect(damageRanking({ characterId: "becali", items, damageBy: {} })).toEqual([]);
  });
});
