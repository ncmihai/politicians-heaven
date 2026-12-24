import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRIBE_STEP } from "../game/bribe";
import { emptyItemBag } from "../game/items";
import { platformDamageMult } from "../game/platforms";
import { bossDoing, bribeView, describeCard, platformView, resolveHostControls, resolvePauseView } from "./hud";

describe("render/hud (Review Focus 4)", () => {
  it("shows a frozen pause in Solo and a live, non-pausing menu in Co-op", () => {
    expect(
      resolvePauseView({ mode: "solo", isHost: true, localPauseOpen: false, downedAllies: [] }, "paused"),
    ).toEqual({ visible: true, title: "Pauză publicitară", showLiveBadge: false, isCoop: false });

    expect(
      resolvePauseView({ mode: "solo", isHost: true, localPauseOpen: true, downedAllies: [] }, "playing"),
    ).toEqual({ visible: false, title: "Pauză publicitară", showLiveBadge: false, isCoop: false });

    expect(
      resolvePauseView({ mode: "coop", isHost: false, localPauseOpen: true, downedAllies: [] }, "playing"),
    ).toEqual({ visible: true, title: "Meniu", showLiveBadge: true, isCoop: true });
  });

  it("flips host-only end/stage controls immediately on mid-modal host transfer", () => {
    expect(resolveHostControls("solo", true, "victory")).toEqual({
      canAct: true,
      showWaiting: false,
      showReturnLobby: false,
    });
    expect(resolveHostControls("coop", false, "victory")).toEqual({
      canAct: false,
      showWaiting: true,
      showReturnLobby: false,
    });
    expect(resolveHostControls("coop", true, "victory")).toEqual({
      canAct: true,
      showWaiting: false,
      showReturnLobby: true,
    });
  });

  it("never interpolates downed ally names or seed labels inside innerHTML", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "hud.ts"), "utf8");
    const blocks = src.match(/\.innerHTML\s*=\s*`[\s\S]*?`;/g) ?? [];
    for (const block of blocks) {
      expect(block).not.toMatch(/\$\{[^}]*(ally\.name|downed\.name|seedLabel)[^}]*\}/);
    }
  });

  it("says what the two bosses with a counter are up to", () => {
    const van = { beam: 0, antennas: 3, offAir: 0, nextSnap: 0, lastSeen: 0, side: 1 as const, turnIn: 0, crewIn: 0, flashIn: 0 };
    const court = { rule: null, terms: 2, nextIn: 0, throwIn: 0, bag: [], broken: [] };
    expect(bossDoing({ stunTimer: 0, van })).toBe("3 antene");
    expect(bossDoing({ stunTimer: 0, van: { ...van, antennas: 1 } })).toBe("o antenă");
    expect(bossDoing({ stunTimer: 2, van: { ...van, antennas: 0 } })).toBe("fără semnal");
    expect(bossDoing({ stunTimer: 0, van: { ...van, offAir: 1 } })).toBe("se instalează");
    expect(bossDoing({ stunTimer: 0, court })).toBe("termen 2 din 3");
    expect(bossDoing({ stunTimer: 3, court: { ...court, terms: 0 } })).toBe("s-a prescris");
    expect(bossDoing({ stunTimer: 3 })).toBeNull();
  });

  it("puts the price and the risk on the envelope, and hides it when nobody would take it", () => {
    const p = { gold: 3.4 * BRIBE_STEP, bribes: 0, insisted: 0, caught: false, items: emptyItemBag(), pendingLevelUps: [[{ kind: "item" as const, itemId: "plic" as const }]] };
    expect(bribeView(p)).toMatchObject({ look: "safe", title: `Șpagă: ${BRIBE_STEP} aur`, text: expect.stringContaining(`Ai ${p.gold} aur`) });
    expect(bribeView({ ...p, bribes: 2, insisted: 2 })).toMatchObject({ look: "risky", title: `Mai insiști? ${3 * BRIBE_STEP} aur`, text: expect.stringContaining("50%"), short: expect.stringContaining("50%") });
    expect(bribeView({ ...p, bribes: 3 })).toMatchObject({ look: "poor", title: `Șpagă: ${4 * BRIBE_STEP} aur`, short: `ai numai ${p.gold}` });
    expect(bribeView({ ...p, gold: 0, insisted: 2, caught: true })).toMatchObject({ look: "caught", title: "Flagrant!" });
    expect(bribeView({ ...p, pendingLevelUps: [[{ kind: "reserve" }]] })).toBeNull();
    expect(bribeView({ ...p, pendingLevelUps: [] })).toBeNull();
  });

  it("tells the player whether they are playing their platform's style", () => {
    const foe = (x: number, z = 0) => ({ x, z, hp: 10, radius: 0.7 });
    const p = { platformMeter: 0, x: 0, z: 0, yaw: 0, characterId: "sosoaca" as const, megaphoneCooldown: 0 };
    const stats = { specialRadius: 8, specialCooldown: 6.5 };
    expect(platformView({ ...p, platform: null }, stats, [])).toBeNull();
    expect(platformView({ ...p, platform: "baricada" }, stats, [])).toMatchObject({ fill: 0, good: false });
    expect(platformView({ ...p, platform: "baricada", platformMeter: 1 }, stats, [])).toMatchObject({ fill: 1, good: true, text: "damage ×2.5" });
    expect(platformView({ ...p, platform: "baie" }, stats, [foe(12)])).toMatchObject({ good: false, text: "nimeni lângă tine · ×0.35" });
    expect(platformView({ ...p, platform: "baie" }, stats, [foe(2), foe(3), foe(12)])!.text).toBe(`2 lângă tine · ×${platformDamageMult({ platform: "baie", platformMeter: 0 }, 0, false)}`);
    const crowd = [foe(2), foe(3), foe(4), foe(5), foe(6), foe(20)];
    expect(platformView({ ...p, platform: "tribun" }, stats, crowd)).toMatchObject({ fill: 1, good: true });
    expect(platformView({ ...p, platform: "tribun" }, stats, crowd)!.text).toContain("5 prinși");
    expect(platformView({ ...p, platform: "tribun", megaphoneCooldown: 3.25 }, stats, crowd)).toMatchObject({ fill: 0.5, good: false });
    // Vadim's Special is a cone: only enemies in front of him count
    expect(platformView({ ...p, platform: "tribun", characterId: "vadim" }, stats, [foe(0, 4), foe(0, -4)])!.text).toContain("1 prinși");
  });

  it("shows what a platform rewards and punishes on its card", () => {
    const card = describeCard({ items: emptyItemBag(), synergies: [] }, { kind: "platform", platformId: "baie" });
    expect(card).toMatchObject({ name: "Baia de mulțime", levels: "Toată partida" });
    expect(card.good).toBeTruthy();
    expect(card.bad).toBeTruthy();
  });
});
