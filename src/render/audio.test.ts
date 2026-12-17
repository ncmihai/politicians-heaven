import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockManifest = vi.hoisted(() => ({ files: ["shout.mp3"] as string[] }));

vi.mock("virtual:sound-manifest", () => ({
  get AVAILABLE_SOUNDS() {
    return mockManifest.files;
  },
}));

function makeFakeAudioContext() {
  const mkParam = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() });
  const mkNode = () => ({
    connect: vi.fn().mockReturnThis(),
    start: vi.fn(),
    stop: vi.fn(),
    gain: mkParam(),
    frequency: mkParam(),
    type: "sine",
    buffer: null as unknown,
  });
  return {
    state: "running",
    currentTime: 1,
    sampleRate: 44100,
    destination: {},
    createGain: vi.fn(mkNode),
    createOscillator: vi.fn(mkNode),
    createBufferSource: vi.fn(mkNode),
    createBiquadFilter: vi.fn(mkNode),
    createBuffer: vi.fn((_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) })),
    createDynamicsCompressor: vi.fn(() => ({
      connect: vi.fn(),
      threshold: mkParam(),
      knee: mkParam(),
      ratio: mkParam(),
      attack: mkParam(),
      release: mkParam(),
    })),
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn().mockResolvedValue({ duration: 1 }),
  };
}

describe("SoundEngine manifest gating (Review Focus 6)", () => {
  afterEach(() => {
    mockManifest.files = ["shout.mp3"];
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("fetches only files present in virtual:sound-manifest and falls back to synth for missing voices", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: (h: string) => (h.toLowerCase() === "content-type" ? "audio/mpeg" : null) },
      arrayBuffer: async () => new ArrayBuffer(16),
    });
    const fakeCtx = makeFakeAudioContext();
    const AudioCtxCtor = vi.fn(() => fakeCtx);
    vi.stubGlobal("window", { AudioContext: AudioCtxCtor });
    vi.stubGlobal("fetch", fetchMock);

    const { SoundEngine } = await import("./audio");
    const engine = new SoundEngine();
    engine.unlock();
    await Promise.resolve();
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("sounds/shout.mp3");

    const viteCfg = readFileSync(path.resolve(import.meta.dirname, "../../vite.config.ts"), "utf8");
    expect(viteCfg).toMatch(/base:\s*["']\.\/["']/);

    // Playing any of the new sounds works via synth without throwing or fetching
    for (const s of ["vadim", "basescu", "becali", "iliescu", "holy", "glass"] as const) {
      expect(() => engine.play(s)).not.toThrow();
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(engine.getStatus().samples.vadim).toBe("synth");
    await vi.waitFor(() => {
      expect(engine.getStatus().samples.shout).toBe("loaded");
    });
  });

  it("supports programmatic setVolume/setMuted without playing a chime and clamps 0..1", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => "audio/mpeg" },
      arrayBuffer: async () => new ArrayBuffer(16),
    });
    const fakeCtx = makeFakeAudioContext();
    const masterGainNode = fakeCtx.createGain();
    fakeCtx.createGain.mockReturnValueOnce(masterGainNode);
    vi.stubGlobal("window", { AudioContext: vi.fn(() => fakeCtx) });
    vi.stubGlobal("fetch", fetchMock);

    const { SoundEngine } = await import("./audio");
    const engine = new SoundEngine();
    engine.setVolume(0.4);
    engine.setMuted(true);
    engine.unlock();
    expect(masterGainNode.gain.value).toBe(0);
    expect(engine.getVolume()).toBe(0.4);

    engine.setMuted(false);
    expect(masterGainNode.gain.setTargetAtTime).toHaveBeenLastCalledWith(0.4, 1, 0.015);
    expect(engine.getStatus().playedCount).toBe(0);

    engine.setVolume(2);
    expect(engine.getVolume()).toBe(1);
    engine.setVolume(-1);
    expect(engine.getVolume()).toBe(0);
  });

  it("loads multiple vadim variants without 404s, alternates without immediate repeat, and stops overlapping playback", async () => {
    mockManifest.files = ["shout.mp3", "vadim.mp3", "vadim2.mp3"];
    vi.resetModules();

    const buf1 = { id: "v1", duration: 7 };
    const buf2 = { id: "v2", duration: 5 };
    const fetchMock = vi.fn().mockImplementation(async (url: string) => ({
      ok: true,
      headers: { get: () => "audio/mpeg" },
      arrayBuffer: async () => new TextEncoder().encode(url).buffer,
    }));
    const createdSources: Array<{ buffer: unknown; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended?: (() => void) | null }> = [];
    const fakeCtx = makeFakeAudioContext();
    fakeCtx.createBufferSource.mockImplementation(() => {
      const node = {
        connect: vi.fn().mockReturnThis(),
        start: vi.fn(),
        stop: vi.fn(),
        gain: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
        frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
        type: "sine",
        buffer: null as unknown,
        onended: null as (() => void) | null,
      };
      createdSources.push(node);
      return node;
    });
    fakeCtx.decodeAudioData.mockImplementation(async (ab: ArrayBuffer) => {
      const label = new TextDecoder().decode(new Uint8Array(ab));
      if (label.includes("vadim2.mp3")) return buf2;
      if (label.includes("vadim.mp3")) return buf1;
      return { id: "shout", duration: 1 };
    });

    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("window", { AudioContext: vi.fn(() => fakeCtx) });
    vi.stubGlobal("fetch", fetchMock);

    const { SoundEngine } = await import("./audio");
    const engine = new SoundEngine();
    engine.unlock();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledWith("sounds/vadim.mp3");
    expect(fetchMock).toHaveBeenCalledWith("sounds/vadim2.mp3");

    await vi.waitFor(() => {
      expect(fakeCtx.decodeAudioData).toHaveBeenCalledTimes(3);
    });
    // Flush final microtask storing the decoded buffers
    await Promise.resolve();
    expect(engine.getStatus().samples.vadim).toBe("loaded");

    engine.play("vadim");
    now += 100;
    engine.play("vadim");
    now += 100;
    engine.play("vadim");

    expect(createdSources).toHaveLength(3);
    expect(createdSources[0]!.buffer).not.toBe(createdSources[1]!.buffer);
    expect(createdSources[1]!.buffer).not.toBe(createdSources[2]!.buffer);
    expect(createdSources[0]!.stop).toHaveBeenCalledTimes(1);
    expect(createdSources[1]!.stop).toHaveBeenCalledTimes(1);
  });

  it("synthesizes bearRoar with low growl oscillator and noise burst", async () => {
    const fakeCtx = makeFakeAudioContext();
    vi.stubGlobal("window", { AudioContext: vi.fn(() => fakeCtx) });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        headers: { get: () => "audio/mpeg" },
        arrayBuffer: async () => new ArrayBuffer(16),
      }),
    );

    const { SoundEngine } = await import("./audio");
    const engine = new SoundEngine();
    engine.unlock();
    const oscBefore = fakeCtx.createOscillator.mock.calls.length;
    const srcBefore = fakeCtx.createBufferSource.mock.calls.length;
    engine.play("bearRoar");

    expect(engine.getStatus().lastSound).toBe("bearRoar");
    expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThan(oscBefore);
    expect(fakeCtx.createBufferSource.mock.calls.length).toBeGreaterThan(srcBefore);
  });

  it("synthesizes handcuffFuse and flash SFX for Stage 3B enemies", async () => {
    const fakeCtx = makeFakeAudioContext();
    vi.stubGlobal("window", { AudioContext: vi.fn(() => fakeCtx) });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        headers: { get: () => "audio/mpeg" },
        arrayBuffer: async () => new ArrayBuffer(16),
      }),
    );

    const { SoundEngine } = await import("./audio");
    const engine = new SoundEngine();
    engine.unlock();

    const osc0 = fakeCtx.createOscillator.mock.calls.length;
    engine.play("handcuffFuse");
    expect(engine.getStatus().lastSound).toBe("handcuffFuse");
    expect(fakeCtx.createOscillator.mock.calls.length).toBeGreaterThan(osc0);

    const src0 = fakeCtx.createBufferSource.mock.calls.length;
    engine.play("flash");
    expect(engine.getStatus().lastSound).toBe("flash");
    expect(fakeCtx.createBufferSource.mock.calls.length).toBeGreaterThan(src0);
  });
});
