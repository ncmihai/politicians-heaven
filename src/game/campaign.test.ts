import { describe, expect, it } from "vitest";
import { COPY_SEC, makeStation, openDistricts, stationsFor } from "./campaign";
import { DISTRICTS, PLACES, STATIONS, type StationId } from "./city";
import { CONFERENCE_RADIUS, advanceStage, createRunState, stepSimulation } from "./simulation";
import type { PlayerInput, PlayerState, RunState, SimEvent } from "./types";

const idle = (seq: number, overrides: Partial<PlayerInput> = {}): PlayerInput => ({ seq, moveX: 0, moveZ: 0, aimX: 1e4, aimZ: 0, fire: false, megaphone: false, dash: false, interact: false, ...overrides });

interface Started {
  state: RunState;
  p1: PlayerState;
  run: (seconds: number, input?: Partial<PlayerInput>) => SimEvent[];
  /** Walks up to a ballot box and presses F. */
  signUp: (id: StationId) => SimEvent[];
}

function start(seed: string, players = 1): Started {
  const ids = Array.from({ length: players }, (_, i) => `p${i + 1}`);
  const state = createRunState(seed, ids.map((id) => ({ id, name: id })), { pauseOnLevelUp: false });
  state.nextEliteAtSec = state.nextNewsAtSec = state.places.nextTrainAt = Infinity;
  const run = (seconds: number, input: Partial<PlayerInput> = {}): SimEvent[] => {
    const events: SimEvent[] = [];
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
      state.spawnAccumulator = -1e9;
      for (const id of ids) state.players[id]!.invulnTimer = 5;
      events.push(...stepSimulation(state, Object.fromEntries(ids.map((id) => [id, idle(state.tick + 1, id === "p1" ? input : {})])), 1 / 60));
    }
    return events;
  };
  const signUp = (id: StationId): SimEvent[] => {
    go(state.players.p1!, id, 2.5);
    return [...run(1 / 60), ...run(1 / 60, { interact: true }), ...run(1 / 60)];
  };
  return { state, p1: state.players.p1!, run, signUp };
}

const go = (p: PlayerState, id: StationId, off = 6): void => void Object.assign(p, { x: STATIONS[id].x + off, z: STATIONS[id].z + off });

/** A seed where this district is open first. */
function seedWith(id: StationId): string {
  for (let i = 0; i < 100; i++) if (openDistricts(String(i), 1).includes(id as never)) return String(i);
  throw new Error("no seed");
}

describe("the campaign", () => {
  it("opens three of the four districts; the seed decides which one stays shut", () => {
    const shut = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const open = openDistricts(String(i), 1);
      expect(new Set(open).size).toBe(3);
      expect(openDistricts(String(i), 2)).toEqual(open); // the same all through the cycle
      shut.add(DISTRICTS.find((d) => !open.includes(d))!);
    }
    expect(shut.size).toBe(4);
  });

  it("goes through two districts, then the Parliament", () => {
    const [a, b, c] = openDistricts("7", 1);
    expect(stationsFor("7", 1, [])).toEqual([a, b, c]);
    expect(stationsFor("7", 2, [b!])).toEqual([a, c]);
    expect(stationsFor("7", 3, [b!, a!])).toEqual(["parlament"]);
  });

  it("lets you choose at the ballot box, not by walking past, and holds you to it", () => {
    const { state, p1, run, signUp } = start("9");
    const [first, second] = state.open;
    run(0.1);
    go(p1, first!, 12);
    run(0.1, { interact: true });
    expect(state.teleporter.chosen).toBe(false);
    const events = signUp(second!);
    expect(state.teleporter).toMatchObject({ chosen: true, station: second, bossKind: STATIONS[second!].boss });
    expect(events.some((e) => e.kind === "toast" && e.message.startsWith("Candidezi"))).toBe(true);
    signUp(first!);
    expect(state.teleporter.station).toBe(second);
  });

  it("keeps the city, the build and the place when a stage is won", () => {
    const { state, p1, run, signUp } = start("9");
    const won = state.open[0]!;
    signUp(won);
    Object.assign(state.teleporter, { activated: true, bossDefeated: true, charge: 1 });
    run(1 / 60);
    expect(state.phase).toBe("stageclear");
    const at = { x: p1.x, z: p1.z };
    p1.hp = 5;
    advanceStage(state);
    expect({ x: p1.x, z: p1.z }).toEqual(at);
    expect(p1.hp).toBe(p1.maxHp);
    expect(state.voted).toEqual([won]);
    expect(state.open).toHaveLength(2);
    expect(state.open).not.toContain(won);

    // The district just won cannot be won again
    signUp(won);
    expect(state.teleporter.chosen).toBe(false);
    signUp(state.open[1]!);
    Object.assign(state.teleporter, { activated: true, bossDefeated: true, charge: 1 });
    run(1 / 60);
    advanceStage(state);
    expect(state.open).toEqual(["parlament"]);
    go(p1, "parlament", 40);
    run(0.1);
    expect(state.teleporter).toMatchObject({ chosen: true, station: "parlament" });
  });

  it("never puts the press conference on top of the government's own desk", () => {
    for (let seed = 0; seed < 60; seed++) {
      const { objX, objZ } = makeStation(seed, 1, 1, "victoria", true);
      expect(Math.hypot(objX - STATIONS.victoria.x, objZ - STATIONS.victoria.z)).toBeGreaterThan(20);
      expect(Math.hypot(objX - PLACES.ordonanta.x, objZ - PLACES.ordonanta.z)).toBeGreaterThan(CONFERENCE_RADIUS + PLACES.ordonanta.radius);
    }
  });

  it("hides the files around the courts; each has to be copied to the end", () => {
    const { state, p1, run, signUp } = start(seedWith("justitie"));
    signUp("justitie");
    const { files, needed } = state.teleporter;
    expect(files).toHaveLength(needed);
    for (const f of files) expect(Math.hypot(f.x - STATIONS.justitie.x, f.z - STATIONS.justitie.z)).toBeLessThan(80);
    const [first, second] = files;
    const stand = (f: { x: number; z: number }): void => void Object.assign(p1, { x: f.x, z: f.z });
    stand(first!);
    run(COPY_SEC / 2);
    stand(second!);
    run(1);
    expect(state.teleporter.progress).toBe(0);
    // Walking away only pauses it
    stand(first!);
    run(COPY_SEC / 2 + 0.1);
    expect(state.teleporter.progress).toBe(1);
    expect(state.teleporter.files).toHaveLength(needed - 1);
    for (const f of [...state.teleporter.files]) {
      stand(f);
      run(COPY_SEC + 0.1);
    }
    expect(state.teleporter.progress).toBe(needed);
  });

  it("sends thieves in Berceni who run from you and count when they go down", () => {
    const { state, p1, run, signUp } = start(seedWith("berceni"));
    signUp("berceni");
    run(8);
    const thieves = state.enemies.filter((e) => e.flee);
    expect(thieves.length).toBeGreaterThan(0);
    expect(thieves.length).toBeLessThanOrEqual(3);
    const t = thieves[0]!;
    Object.assign(p1, { x: STATIONS.berceni.x + 8, z: STATIONS.berceni.z });
    Object.assign(t, { x: p1.x + 3, z: p1.z + 1, way: undefined, id: 0 });
    const before = Math.hypot(t.x - p1.x, t.z - p1.z);
    run(1);
    expect(Math.hypot(t.x - p1.x, t.z - p1.z)).toBeGreaterThan(before + 3);

    // However long you chase them, they stay around the ballot box
    for (let i = 0; i < 12; i++) {
      Object.assign(p1, { x: t.x - (t.x - STATIONS.berceni.x) * 0.1, z: t.z - (t.z - STATIONS.berceni.z) * 0.1 });
      run(1);
    }
    expect(Math.hypot(t.x - STATIONS.berceni.x, t.z - STATIONS.berceni.z)).toBeLessThan(55);

    t.hp = 1;
    p1.items.coruptia = 1;
    p1.coruptiaCooldown = 0;
    Object.assign(p1, { x: t.x + 1, z: t.z });
    const count = state.teleporter.progress;
    run(1 / 60);
    expect(state.teleporter.progress).toBe(count + 1);
  });
});
