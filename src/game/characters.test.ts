import { describe, expect, it } from "vitest";
import {
  APPLAUSE_HP,
  CHARACTERS,
  CHARACTER_ORDER,
  CONVINCED_SECONDS,
  MAX_CONVINCED,
  RAGE_PER_HIT,
  SUSPENDED_HP_SHARE,
  SUSPENDED_SECONDS,
  SUSPENSIONS,
} from "./characters";

describe("characters", () => {
  it("defines the 4 playable characters in exact order with spec base stats", () => {
    expect(CHARACTER_ORDER).toEqual(["sosoaca", "vadim", "basescu", "becali"]);

    expect(CHARACTERS.sosoaca.maxHp).toBe(130);
    expect(CHARACTERS.sosoaca.moveSpeed).toBeCloseTo(10.0, 4);
    expect(CHARACTERS.sosoaca.damageTakenMult).toBeCloseTo(0.88, 4);
    expect(CHARACTERS.sosoaca.primary.kind).toBe("muzzle");
    expect(CHARACTERS.sosoaca.special.heal).toBe(9);
    expect(CHARACTERS.sosoaca.special.sound).toBe("shout");

    expect(CHARACTERS.vadim.maxHp).toBe(140);
    expect(CHARACTERS.vadim.moveSpeed).toBeCloseTo(10.2, 4);
    expect(CHARACTERS.vadim.primary.kind).toBe("nokia");
    expect(CHARACTERS.vadim.primary.stun).toBeCloseTo(0.2, 4);
    expect(CHARACTERS.vadim.special.stun).toBeCloseTo(0.9, 4);
    expect(CHARACTERS.vadim.special.sound).toBe("vadim");

    expect(CHARACTERS.basescu.maxHp).toBe(120);
    expect(CHARACTERS.basescu.moveSpeed).toBeCloseTo(11.0, 4);
    expect(CHARACTERS.basescu.primaryDamageMult).toBeCloseTo(1.15, 4);
    expect(CHARACTERS.basescu.primary.kind).toBe("whiskey");
    expect(CHARACTERS.basescu.primary.basePierce).toBe(1);
    expect(CHARACTERS.basescu.special.sound).toBe("basescu");

    expect(CHARACTERS.becali.maxHp).toBe(115);
    expect(CHARACTERS.becali.moveSpeed).toBeCloseTo(10.3, 4);
    expect(CHARACTERS.becali.goldMult).toBeCloseTo(1.2, 4);
    expect(CHARACTERS.becali.primary.kind).toBe("cross");
    expect(CHARACTERS.becali.primary.splashRadius).toBeCloseTo(1.8, 4);
    expect(CHARACTERS.becali.special.heal).toBe(4);
    expect(CHARACTERS.becali.special.sound).toBe("becali");
  });
});

describe("character traits", () => {
  it("gives everyone one, with the real numbers in its text", () => {
    for (const id of CHARACTER_ORDER) expect(CHARACTERS[id].trait.text.length, id).toBeGreaterThan(20);
    expect(CHARACTERS.sosoaca.trait.text).toContain(String(RAGE_PER_HIT).replace(".", ","));
    expect(CHARACTERS.vadim.trait.text).toContain(`${CONVINCED_SECONDS} s`);
    expect(CHARACTERS.vadim.trait.text).toContain(`cel mult ${MAX_CONVINCED}`);
    expect(CHARACTERS.vadim.trait.text).toContain(`+${APPLAUSE_HP} viață`);
    expect(CHARACTERS.basescu.trait.text).toContain(`${SUSPENDED_HP_SHARE * 100}% viață`);
    expect(CHARACTERS.basescu.trait.text).toContain(String(SUSPENDED_SECONDS).replace(".", ","));
    expect(SUSPENSIONS).toBe(2); // the text says "două"
    expect(CHARACTERS.becali.trait.text).toContain(`${Math.round((CHARACTERS.becali.goldMult - 1) * 100)}%`);
    expect(CHARACTERS.becali.trait.text).toContain(`${CHARACTERS.becali.startGold} de aur`);
  });
});
