import { describe, expect, it } from "vitest";
import { HudController } from "./hud";

describe("HudController.setSeed", () => {
  it("syncs the Title seed input value so returning from Partidă nouă keeps the new seed", () => {
    const seedInput = { value: "111111" };
    const stub = Object.assign(Object.create(HudController.prototype), { seedInput }) as HudController & {
      setSeed: (seed: string) => void;
    };
    stub.setSeed("999888");
    expect(seedInput.value).toBe("999888");
  });
});
