import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { emptyItemBag } from "../game/items";
import { SYNERGY_MAP } from "../game/synergies";
import type { CharacterId } from "../game/types";
import { MenuUi, getDuoCodexStatus } from "./menuUi";

describe("render/menuUi (Review Focus 4)", () => {
  it("classifies Duo Codex readiness accurately across locked, partial, ready, and unlocked states", () => {
    const syn = SYNERGY_MAP.mita_sistemica; // requires coruptia + plic at Lv >= 2
    expect(getDuoCodexStatus(syn, null)).toBe("locked");

    const items = emptyItemBag();
    expect(getDuoCodexStatus(syn, { items, synergies: [] })).toBe("locked");

    items.coruptia = 2;
    expect(getDuoCodexStatus(syn, { items, synergies: [] })).toBe("partial");

    items.plic = 2;
    expect(getDuoCodexStatus(syn, { items, synergies: [] })).toBe("ready");

    expect(getDuoCodexStatus(syn, { items, synergies: ["mita_sistemica"] })).toBe("unlocked");
  });

  it("syncs single-player seed input via setSeed and wraps cycleCharacter across CHARACTER_ORDER", () => {
    const singleSeedInput = { value: "111111" };
    const onSelectCharacter = vi.fn();
    const setSelectedCharacter = vi.fn();
    const stateBag = {
      singleSeedInput,
      selectedCharacter: "sosoaca" as CharacterId,
      cb: { onSelectCharacter },
      setSelectedCharacter,
    };
    const stub = Object.assign(Object.create(MenuUi.prototype), stateBag) as MenuUi;

    stub.setSeed("999888");
    expect(singleSeedInput.value).toBe("999888");

    expect(stub.cycleCharacter(-1)).toBe("becali");
    expect(setSelectedCharacter).toHaveBeenCalledWith("becali");
    expect(onSelectCharacter).toHaveBeenCalledWith("becali");

    Object.assign(stub, { selectedCharacter: "becali" });
    expect(stub.cycleCharacter(1)).toBe("sosoaca");
    expect(onSelectCharacter).toHaveBeenCalledWith("sosoaca");
  });

  it("never interpolates user-supplied room/member/player/host/seed/error strings inside innerHTML", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "menuUi.ts"), "utf8");
    const forbidden = /\$\{[^}]*(room\.name|room\.code|room\.seed|member\.name|hostName|playerName|seed|error|message)[^}]*\}/;
    // Check all template literals assigned to .innerHTML
    const blocks = src.match(/\.innerHTML\s*=\s*`[\s\S]*?`;/g) ?? [];
    for (const block of blocks) {
      expect(block).not.toMatch(forbidden);
    }
  });
});
