import { describe, expect, it } from "vitest";
import { CHARACTERS, CHARACTER_ORDER } from "./characters";

describe("characters", () => {
  it("defines the 4 playable characters in exact order with spec base stats", () => {
    expect(CHARACTER_ORDER).toEqual(["sosoaca", "vadim", "basescu", "becali"]);

    expect(CHARACTERS.sosoaca.maxHp).toBe(130);
    expect(CHARACTERS.sosoaca.moveSpeed).toBeCloseTo(9.0, 4);
    expect(CHARACTERS.sosoaca.damageTakenMult).toBeCloseTo(0.88, 4);
    expect(CHARACTERS.sosoaca.primary.kind).toBe("muzzle");
    expect(CHARACTERS.sosoaca.special.heal).toBe(14);
    expect(CHARACTERS.sosoaca.special.sound).toBe("shout");

    expect(CHARACTERS.vadim.maxHp).toBe(120);
    expect(CHARACTERS.vadim.moveSpeed).toBeCloseTo(9.2, 4);
    expect(CHARACTERS.vadim.primary.kind).toBe("nokia");
    expect(CHARACTERS.vadim.primary.stun).toBeCloseTo(0.2, 4);
    expect(CHARACTERS.vadim.special.stun).toBeCloseTo(0.9, 4);
    expect(CHARACTERS.vadim.special.sound).toBe("vadim");

    expect(CHARACTERS.basescu.maxHp).toBe(90);
    expect(CHARACTERS.basescu.moveSpeed).toBeCloseTo(10.0, 4);
    expect(CHARACTERS.basescu.primaryDamageMult).toBeCloseTo(1.15, 4);
    expect(CHARACTERS.basescu.primary.kind).toBe("whiskey");
    expect(CHARACTERS.basescu.primary.basePierce).toBe(1);
    expect(CHARACTERS.basescu.special.sound).toBe("basescu");

    expect(CHARACTERS.becali.maxHp).toBe(115);
    expect(CHARACTERS.becali.moveSpeed).toBeCloseTo(9.3, 4);
    expect(CHARACTERS.becali.goldMult).toBeCloseTo(1.2, 4);
    expect(CHARACTERS.becali.primary.kind).toBe("cross");
    expect(CHARACTERS.becali.primary.splashRadius).toBeCloseTo(1.8, 4);
    expect(CHARACTERS.becali.special.heal).toBe(16);
    expect(CHARACTERS.becali.special.sound).toBe("becali");
  });
});
