import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("bear rendering visibility regression (Stage 3A Review Focus)", () => {
  it("renders idle territorial bears in syncEntities while still skipping them in computeThreatBleed", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "../main.ts"), "utf8");
    const syncStart = src.indexOf("function syncEntities(");
    const syncEnd = src.indexOf("function projectToScreenEdge(");
    expect(syncStart).toBeGreaterThan(-1);
    expect(syncEnd).toBeGreaterThan(syncStart);

    const syncBody = src.slice(syncStart, syncEnd);
    expect(syncBody).not.toContain('territorialState === "idle"');
    expect(syncBody).toContain("createBearRig()");
    expect(syncBody).toContain("updateBearRig(");

    const bleedStart = src.indexOf("function computeThreatBleed(");
    const bleedEnd = src.indexOf("function resolveTpsAim(");
    const bleedBody = src.slice(bleedStart, bleedEnd);
    expect(bleedBody).toContain('territorialState === "idle"');
  });
});
