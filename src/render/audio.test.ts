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
  const mkParam = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
  const mkNode = () => ({
    connect: vi.fn().mockReturnThis(),
    start: vi.fn(),
    stop: vi.fn(),
    gain: mkParam(),
    frequency: mkParam(),
    detune: mkParam(),
    Q: mkParam(),
    pan: mkParam(),
    playbackRate: mkParam(),
    type: "sine",
    buffer: null as unknown,
    curve: null as unknown,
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
    createStereoPanner: vi.fn(mkNode),
    createWaveShaper: vi.fn(mkNode),
    createConvolver: vi.fn(mkNode),
    createBuffer: vi.fn((_c: number, length: number, sampleRate: number) => ({ length, sampleRate, getChannelData: () => new Float32Array(length) })),
    createDynamicsCompressor: vi.fn(() => ({
      connect: vi.fn(),
      threshold: mkParam(),
      knee: mkParam(),
      ratio: mkParam(),
      attack: mkParam(),
      release: mkParam(),
    })),
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn().mockResolvedValue({ duration: 1, sampleRate: 44100, getChannelData: () => new Float32Array(64) }),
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
    for (const s of ["vadim", "basescu", "becali", "iliescu", "throwCross", "glass"] as const) {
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

    const clip = (id: string, duration: number) => ({ id, duration, sampleRate: 44100, getChannelData: () => new Float32Array(64) });
    const buf1 = clip("v1", 7);
    const buf2 = clip("v2", 5);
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
        gain: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() },
        frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() },
        detune: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() },
        Q: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() },
        pan: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() },
        playbackRate: { value: 1, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() },
        curve: null as unknown,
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
      return clip("shout", 1);
    });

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
    fakeCtx.currentTime += 0.1;
    engine.play("vadim");
    fakeCtx.currentTime += 0.1;
    engine.play("vadim");

    expect(createdSources).toHaveLength(3);
    expect(createdSources[0]!.buffer).not.toBe(createdSources[1]!.buffer);
    expect(createdSources[1]!.buffer).not.toBe(createdSources[2]!.buffer);
    expect(createdSources[0]!.stop).toHaveBeenCalledTimes(1);
    expect(createdSources[1]!.stop).toHaveBeenCalledTimes(1);
  });

  it("makes a sound on the spot when it is needed before the workshop has got to it, and only once", async () => {
    const fakeCtx = makeFakeAudioContext();
    vi.stubGlobal("window", { AudioContext: vi.fn(() => fakeCtx) });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    const { SoundEngine } = await import("./audio");
    const engine = new SoundEngine();
    engine.unlock();
    const buffers = fakeCtx.createBuffer.mock.calls.length;
    for (const name of ["bearRoar", "flash", "fuse"] as const) {
      engine.play(name);
      expect(engine.getStatus().lastSound).toBe(name);
    }
    expect(fakeCtx.createBuffer.mock.calls.length).toBe(buffers + 3);
    // About a second and a half of bear
    expect(fakeCtx.createBuffer.mock.calls[buffers]![1]).toBeGreaterThan(44100);
    fakeCtx.currentTime += 1;
    engine.play("bearRoar");
    expect(fakeCtx.createBuffer.mock.calls.length).toBe(buffers + 3);
  });

  it("varies every sound a little, except for those that have to be in tune", async () => {
    const fakeCtx = makeFakeAudioContext();
    vi.stubGlobal("window", { AudioContext: vi.fn(() => fakeCtx) });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { SoundEngine } = await import("./audio");
    const engine = new SoundEngine();
    engine.unlock();
    const rates = (name: "score" | "flash"): number[] =>
      Array.from({ length: 5 }, () => {
        fakeCtx.currentTime += 1;
        engine.play(name);
        return (fakeCtx.createBufferSource.mock.results.at(-1)!.value as { playbackRate: { value: number } }).playbackRate.value;
      });
    // Untouched: the fake starts at 0, a real one at 1
    expect(rates("score")).toEqual([0, 0, 0, 0, 0]);
    expect(new Set(rates("flash")).size).toBe(5);
  });

  it("places a sound by where it happens: side, distance, and your own back in third person", async () => {
    const { placeOf } = await import("./audio");
    // Looking along +Z in third person, the right of the screen is -X (see screenRight)
    const ears = { x: 10, z: 10, rightX: -1, rightZ: 0, shoulder: true, echo: 0 };
    expect(placeOf(ears, 4, 10, 40).pan).toBeGreaterThan(0.7);
    expect(placeOf(ears, 16, 10, 40).pan).toBeLessThan(-0.7);
    expect(placeOf(ears, 10, 20, 40)).toMatchObject({ back: 0 });
    expect(placeOf(ears, 10, 0, 40).back).toBeGreaterThan(0.9);
    // From above you see everything, so nothing is behind you
    expect(placeOf({ ...ears, shoulder: false }, 10, 0, 40).back).toBe(0);
    const near = placeOf(ears, 10, 14, 40).gain;
    const far = placeOf(ears, 10, 40, 40).gain;
    expect(near).toBeGreaterThan(far * 3);
    expect(placeOf(ears, 10, 51, 40).gain).toBe(0);
  });

  it("plays a volley of hits as a few sounds instead of one each", async () => {
    const fakeCtx = makeFakeAudioContext();
    vi.stubGlobal("window", { AudioContext: vi.fn(() => fakeCtx) });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { SoundEngine } = await import("./audio");
    const engine = new SoundEngine();
    engine.unlock();
    const ears = { x: 0, z: 0, rightX: 1, rightZ: 0, shoulder: false, echo: 0.1 };
    // Forty hits a second for one second
    for (let i = 0; i < 60; i++) {
      fakeCtx.currentTime = 1 + i / 60;
      if (i % 3 !== 0) engine.play("hitPhone", { x: 3, z: 0 });
      engine.listen(ears);
    }
    const { playedCount } = engine.getStatus();
    expect(playedCount).toBeGreaterThan(7);
    expect(playedCount).toBeLessThan(14);
    // Out of earshot: not even started
    engine.play("hitPhone", { x: 300, z: 0 });
    expect(engine.getStatus().playedCount).toBe(playedCount);
  });
});
