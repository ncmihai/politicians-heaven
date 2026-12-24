import { describe, expect, it } from "vitest";
import { dailySeed, describeBest, formatDailyResult, isDailySeed, recordDaily, type DailyResult } from "./daily";

function memoryStore() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

const run = (over: Partial<DailyResult> = {}): DailyResult => ({
  characterId: "becali",
  platform: "baricada",
  won: true,
  stage: 3,
  seconds: 454.4,
  level: 22,
  kills: 812,
  ...over,
});

describe("daily seed", () => {
  it("changes at midnight in Romania, not in UTC", () => {
    expect(dailySeed(new Date("2026-12-23T21:59:00Z"))).toBe("zi-2026-12-23");
    expect(dailySeed(new Date("2026-12-23T22:01:00Z"))).toBe("zi-2026-12-24");
    expect(isDailySeed("zi-2026-12-23")).toBe(true);
    expect(isDailySeed("zi-ua mea")).toBe(false);
  });

  it("keeps the best run of the day: any win over a loss, then the faster win", () => {
    const store = memoryStore();
    expect(recordDaily("zi-2026-12-23", run({ won: false, stage: 2, seconds: 300 }), store).isRecord).toBe(true);
    expect(recordDaily("zi-2026-12-23", run({ won: false, stage: 1, seconds: 900 }), store)).toMatchObject({ isRecord: false, best: { stage: 2 } });
    expect(recordDaily("zi-2026-12-23", run(), store).isRecord).toBe(true);
    const slower = recordDaily("zi-2026-12-23", run({ seconds: 600 }), store);
    expect(slower.isRecord).toBe(false);
    expect(describeBest(slower.best)).toBe("victorie în 7:34");
    expect(recordDaily("zi-2026-12-24", run({ won: false }), store).isRecord).toBe(true);
    expect(recordDaily("zi-2026-12-24", run(), null).isRecord).toBe(true);
  });

  it("formats a result to share", () => {
    expect(formatDailyResult("zi-2026-12-23", run())).toBe(
      "Politicians Heaven · seed-ul zilei 23.12\n✝️ Gigi Becali · 🧱 Baricada\n🏆 Victorie în 7:34 · nivel 22 · 812 inamici",
    );
  });
});
