import { describe, expect, it } from "vitest";
import type { EnemyKind, EnemyState } from "../../game/types";
import { moodFor, pace, Tension } from "./music";

const enemy = (kind: EnemyKind, hp = 10): EnemyState => ({ kind, hp }) as EnemyState;
const street = { enemies: [enemy("reporter")], awayBoss: null };

describe("render/music", () => {
  it("gets louder at once when they come, and calms down one step at a time", () => {
    const t = new Tension();
    expect(t.update(street, 0, false, 0.1)).toBe("calm");
    expect(t.update(street, 1.5, false, 0.1)).toBe("street");
    expect(t.update(street, 6, false, 0.1)).toBe("fight");
    // They thin out, but the band goes on for a while
    for (let i = 0; i < 60; i++) expect(t.update(street, 0, false, 0.1)).toBe("fight");
    for (let i = 0; i < 20; i++) t.update(street, 0, false, 0.1);
    expect(t.update(street, 0, false, 0.1)).toBe("street");
    // A blow is a fight, whoever dealt it
    expect(t.update(street, 0, true, 0.1)).toBe("fight");
  });

  it("does not calm down while the game is stopped", () => {
    const t = new Tension();
    t.update(street, 6, false, 0.1);
    for (let i = 0; i < 500; i++) t.update(street, 0, false, 0);
    expect(t.update(street, 0, false, 0)).toBe("fight");
  });

  it("knows a boss, even when Iliescu is away between 1996 and 2000", () => {
    const t = new Tension();
    expect(t.update({ enemies: [enemy("iliescu")], awayBoss: null }, 0, false, 0.1)).toBe("boss");
    expect(t.update({ enemies: [], awayBoss: enemy("iliescu") }, 0, false, 0.1)).toBe("boss");
    // Beaten: back to the street at once
    expect(t.update({ enemies: [enemy("smecher", 0)], awayBoss: null }, 1.5, false, 0.1)).toBe("street");
    expect(new Tension().update({ enemies: [enemy("editor")], awayBoss: null }, 0, false, 0.1)).toBe("calm");
  });

  it("fills up with the lobby, and goes faster and higher from one stage to the next", () => {
    expect(moodFor({ at: "lobby", friends: 1 })).toBe("page");
    expect(moodFor({ at: "lobby", friends: 2 })).toBe("lobby");
    expect(moodFor({ at: "lobby", friends: 4 })).toBe("menu");
    expect(moodFor({ at: "run", stage: 1, mood: "boss", hush: "no" })).toBe("boss");
    expect(pace(1)).toEqual({ tempo: 1, shift: 0 });
    expect(pace(3).tempo).toBeGreaterThan(pace(2).tempo);
    expect(pace(3).shift).toBe(2);
  });
});
