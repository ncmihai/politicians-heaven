import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  sanitizePlayerName,
  sanitizeSettings,
  saveSettings,
} from "./settings";

describe("settings (Review Focus 1)", () => {
  it("returns DEFAULT_SETTINGS for null, undefined, or empty objects", () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it("clamps numeric bounds, rejects invalid enums/booleans, and strips control chars from playerName", () => {
    const out = sanitizeSettings({
      masterVolume: 99,
      musicVolume: -3,
      mouseSensitivity: -2,
      defaultCamera: "vr",
      muted: "yes",
      defaultAutoFire: 0,
      threatBleed: false,
      screenShake: false,
      atmosphericFog: "yes",
      playerName: "  Ion\u0000\n   Popescu123456789 ",
    });
    expect(out).toEqual({
      masterVolume: 1,
      musicVolume: 0,
      muted: false,
      defaultCamera: "tps",
      mouseSensitivity: 0.5,
      defaultAutoFire: true,
      threatBleed: false,
      screenShake: false,
      atmosphericFog: true,
      playerName: "Ion Popescu12345",
    });
    expect(out.playerName).toHaveLength(16);
  });

  it("rejects NaN/Infinity and falls back to Candidat for blank/control-only names", () => {
    const out = sanitizeSettings({
      masterVolume: Number.NaN,
      mouseSensitivity: Number.POSITIVE_INFINITY,
      defaultCamera: "iso",
      playerName: "\t\u0007  ",
    });
    expect(out.masterVolume).toBe(0.78);
    expect(out.mouseSensitivity).toBe(1.0);
    expect(out.defaultCamera).toBe("iso");
    expect(out.playerName).toBe("Candidat");
    expect(sanitizePlayerName(12345, "Anon")).toBe("Anon");
  });

  it("handles corrupted JSON and storage SecurityError/QuotaExceededError safely", () => {
    expect(loadSettings({ getItem: () => "{bad json" })).toEqual(DEFAULT_SETTINGS);
    expect(
      loadSettings({
        getItem: () => {
          throw new Error("SecurityError");
        },
      }),
    ).toEqual(DEFAULT_SETTINGS);

    const okFail = saveSettings(
      { ...DEFAULT_SETTINGS },
      {
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      },
    );
    expect(okFail).toBe(false);

    const bag = new Map<string, string>();
    const stub = {
      getItem: (k: string) => bag.get(k) ?? null,
      setItem: (k: string, v: string) => {
        bag.set(k, v);
      },
    };
    const custom = {
      ...DEFAULT_SETTINGS,
      masterVolume: 0.42,
      defaultCamera: "tps" as const,
      atmosphericFog: false,
      playerName: "Mihai",
    };
    expect(saveSettings(custom, stub)).toBe(true);
    expect(bag.has(SETTINGS_STORAGE_KEY)).toBe(true);
    expect(loadSettings(stub)).toEqual(custom);
  });

  it("defaults atmosphericFog to true and sanitizes boolean values", () => {
    expect(DEFAULT_SETTINGS.atmosphericFog).toBe(true);
    expect(sanitizeSettings({ atmosphericFog: false }).atmosphericFog).toBe(false);
    expect(sanitizeSettings({ atmosphericFog: 0 }).atmosphericFog).toBe(true);
  });
});
