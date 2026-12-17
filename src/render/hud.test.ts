import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveHostControls, resolvePauseView } from "./hud";

describe("render/hud (Review Focus 4)", () => {
  it("shows frozen PAUZĂ in Solo and live non-pausing MENIU badge in Co-op", () => {
    expect(
      resolvePauseView({ mode: "solo", isHost: true, localPauseOpen: false, downedAllies: [] }, "paused"),
    ).toEqual({ visible: true, title: "PAUZĂ", showLiveBadge: false, isCoop: false });

    expect(
      resolvePauseView({ mode: "solo", isHost: true, localPauseOpen: true, downedAllies: [] }, "playing"),
    ).toEqual({ visible: false, title: "PAUZĂ", showLiveBadge: false, isCoop: false });

    expect(
      resolvePauseView({ mode: "coop", isHost: false, localPauseOpen: true, downedAllies: [] }, "playing"),
    ).toEqual({ visible: true, title: "MENIU", showLiveBadge: true, isCoop: true });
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
});
