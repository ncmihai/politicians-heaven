import { createRng, hashChunk, randRange } from "./prng";
import type { BiomeKind, ChestBlueprint, ChunkBlueprint, Collider, PropBlueprint } from "./types";

export const CHUNK_SIZE = 32;
export const HALF_CHUNK = CHUNK_SIZE / 2;
export const MIN_CORRIDOR_GAP = 4.2;
const BORDER_MARGIN = MIN_CORRIDOR_GAP / 2;

const TELEPORTER_CANDIDATES: readonly { cx: number; cz: number }[] = (() => {
  const list: { cx: number; cz: number }[] = [];
  for (let cx = -3; cx <= 3; cx++) {
    for (let cz = -3; cz <= 3; cz++) {
      const d = Math.hypot(cx, cz);
      if (d >= 2.2 && d <= 3.2) list.push({ cx, cz });
    }
  }
  return list;
})();

const BUILDING_PALETTE = ["#d98a5b", "#c96f4d", "#e3b27c", "#b56558", "#d49a6a"];
const CAR_PALETTE = ["#e04b43", "#3d85c6", "#f2c14e", "#4ca973", "#e8833a", "#d9d2c5"];

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function worldToChunk(x: number, z: number): { cx: number; cz: number } {
  return {
    cx: Math.floor((x + HALF_CHUNK) / CHUNK_SIZE),
    cz: Math.floor((z + HALF_CHUNK) / CHUNK_SIZE),
  };
}

export function getTeleporterChunkCoord(worldSeed: number): { cx: number; cz: number } {
  const rng = createRng(hashChunk(worldSeed, 0, 0, 9001));
  const idx = Math.floor(rng() * TELEPORTER_CANDIDATES.length);
  return TELEPORTER_CANDIDATES[idx]!;
}

export function getTeleporterWorldPos(worldSeed: number): { x: number; z: number } {
  const { cx, cz } = getTeleporterChunkCoord(worldSeed);
  return { x: cx * CHUNK_SIZE, z: cz * CHUNK_SIZE };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function colliderGap(a: Collider, b: Collider): number {
  if (a.kind === "circle" && b.kind === "circle") {
    return Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r;
  }
  if (a.kind === "aabb" && b.kind === "aabb") {
    const dx = Math.max(0, Math.max(a.minX - b.maxX, b.minX - a.maxX));
    const dz = Math.max(0, Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ));
    return Math.hypot(dx, dz);
  }
  const circle = a.kind === "circle" ? a : (b as Extract<Collider, { kind: "circle" }>);
  const box = a.kind === "aabb" ? a : (b as Extract<Collider, { kind: "aabb" }>);
  const cx = clamp(circle.x, box.minX, box.maxX);
  const cz = clamp(circle.z, box.minZ, box.maxZ);
  return Math.hypot(circle.x - cx, circle.z - cz) - circle.r;
}

function withinChunkBorder(c: Collider, centerX: number, centerZ: number): boolean {
  const minX = centerX - HALF_CHUNK + BORDER_MARGIN;
  const maxX = centerX + HALF_CHUNK - BORDER_MARGIN;
  const minZ = centerZ - HALF_CHUNK + BORDER_MARGIN;
  const maxZ = centerZ + HALF_CHUNK - BORDER_MARGIN;
  if (c.kind === "circle") {
    return c.x - c.r >= minX && c.x + c.r <= maxX && c.z - c.r >= minZ && c.z + c.r <= maxZ;
  }
  return c.minX >= minX && c.maxX <= maxX && c.minZ >= minZ && c.maxZ <= maxZ;
}

function tryAddCollider(colliders: Collider[], candidate: Collider, centerX: number, centerZ: number): boolean {
  if (!withinChunkBorder(candidate, centerX, centerZ)) return false;
  for (let i = 0; i < colliders.length; i++) {
    if (colliderGap(colliders[i]!, candidate) < MIN_CORRIDOR_GAP) return false;
  }
  colliders.push(candidate);
  return true;
}

function isClearForChest(x: number, z: number, colliders: readonly Collider[], existing: readonly ChestBlueprint[]): boolean {
  const probe: Collider = { kind: "circle", x, z, r: 0.9, heightClass: "low" };
  for (let i = 0; i < colliders.length; i++) {
    if (colliderGap(colliders[i]!, probe) < 1.2) return false;
  }
  for (let i = 0; i < existing.length; i++) {
    if (Math.hypot(existing[i]!.x - x, existing[i]!.z - z) < 5.0) return false;
  }
  return true;
}

function pickStandardBiome(rng: () => number): Exclude<BiomeKind, "plaza" | "teleporter"> {
  const r = rng();
  if (r < 0.38) return "city";
  if (r < 0.66) return "temple";
  return "park";
}

function tryPlaceChests(
  rng: () => number,
  cx: number,
  cz: number,
  centerX: number,
  centerZ: number,
  count: number,
  colliders: readonly Collider[],
  chests: ChestBlueprint[],
): void {
  for (let slot = 0; slot < count; slot++) {
    for (let attempt = 0; attempt < 18; attempt++) {
      const lx = randRange(rng, -11.5, 11.5);
      const lz = randRange(rng, -11.5, 11.5);
      const wx = centerX + lx;
      const wz = centerZ + lz;
      if (!isClearForChest(wx, wz, colliders, chests)) continue;
      chests.push({
        id: `${cx}:${cz}:${chests.length}`,
        x: wx,
        z: wz,
        rotY: randRange(rng, 0, Math.PI * 2),
      });
      break;
    }
  }
}

export function generateChunk(worldSeed: number, cx: number, cz: number, playerCount = 1): ChunkBlueprint {
  const key = chunkKey(cx, cz);
  const centerX = cx * CHUNK_SIZE;
  const centerZ = cz * CHUNK_SIZE;
  const colliders: Collider[] = [];
  const chests: ChestBlueprint[] = [];
  const props: PropBlueprint[] = [];

  const tp = getTeleporterChunkCoord(worldSeed);
  const rng = createRng(hashChunk(worldSeed, cx, cz, 101));
  const extraCoopChests = playerCount >= 2 ? Math.floor(playerCount / 2) : 0;

  if (cx === 0 && cz === 0) {
    // Spawn Plaza: open cobblestone square, corner lanterns outside radius 9, 1 starter chest
    props.push({
      kind: "plazaTile",
      x: centerX,
      z: centerZ,
      w: 24,
      h: 0.14,
      d: 24,
      rotY: 0,
      color: "#d9c2a3",
      accent: "#b59673",
    });
    const corners: [number, number][] = [
      [-11.5, -11.5],
      [11.5, -11.5],
      [-11.5, 11.5],
      [11.5, 11.5],
    ];
    for (const [lx, lz] of corners) {
      const wx = centerX + lx;
      const wz = centerZ + lz;
      if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 0.45, heightClass: "tall" }, centerX, centerZ)) {
        props.push({
          kind: "streetlamp",
          x: wx,
          z: wz,
          w: 0.4,
          h: 3.8,
          d: 0.4,
          rotY: 0,
          color: "#3b3248",
          accent: "#ffe296",
          heightClass: "tall",
        });
      }
    }
    // Starter chest visibly nearby in Spawn Plaza
    chests.push({ id: "0:0:0", x: centerX + 7.5, z: centerZ - 6.5, rotY: -Math.PI * 0.25 });
    if (extraCoopChests > 0) {
      chests.push({ id: "0:0:1", x: centerX - 7.5, z: centerZ + 6.5, rotY: Math.PI * 0.75 });
    }
    return { key, cx, cz, biome: "plaza", colliders, chests, props };
  }

  if (cx === tp.cx && cz === tp.cz) {
    // Teleporter Temple: open 26x26 stone arena with monolith at center and 4 outer corner columns/braziers
    props.push({
      kind: "plazaTile",
      x: centerX,
      z: centerZ,
      w: 26,
      h: 0.18,
      d: 26,
      rotY: 0,
      color: "#d8bd97",
      accent: "#f4b961",
    });
    tryAddCollider(colliders, { kind: "circle", x: centerX, z: centerZ, r: 1.4, heightClass: "tall" }, centerX, centerZ);
    props.push({
      kind: "teleporter",
      x: centerX,
      z: centerZ,
      w: 2.8,
      h: 4.1,
      d: 2.8,
      rotY: 0,
      color: "#43335a",
      accent: "#ffd966",
      heightClass: "tall",
    });

    const outerCorners: [number, number][] = [
      [-12.2, -12.2],
      [12.2, -12.2],
      [-12.2, 12.2],
      [12.2, 12.2],
    ];
    for (const [lx, lz] of outerCorners) {
      const wx = centerX + lx;
      const wz = centerZ + lz;
      if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 0.7, heightClass: "tall" }, centerX, centerZ)) {
        props.push({
          kind: "column",
          x: wx,
          z: wz,
          w: 1.2,
          h: 3.9,
          d: 1.2,
          rotY: 0,
          color: "#e6d2b5",
          accent: "#ff9b42",
          heightClass: "tall",
        });
      }
    }
    tryPlaceChests(rng, cx, cz, centerX, centerZ, 1 + extraCoopChests, colliders, chests);
    return { key, cx, cz, biome: "teleporter", colliders, chests, props };
  }

  const biome = pickStandardBiome(rng);

  if (biome === "city") {
    // Road strip (horizontal or vertical) + crosswalk stripes
    const horiz = rng() < 0.5;
    props.push({
      kind: "road",
      x: centerX,
      z: centerZ,
      w: horiz ? CHUNK_SIZE : 8.5,
      h: 0.08,
      d: horiz ? 8.5 : CHUNK_SIZE,
      rotY: 0,
      color: "#4b4453",
      accent: "#f3c777",
    });
    props.push({
      kind: "crosswalk",
      x: centerX,
      z: centerZ,
      w: horiz ? 2.6 : 7.2,
      h: 0.09,
      d: horiz ? 7.2 : 2.6,
      rotY: 0,
      color: "#f2e5d0",
    });

    // 2–3 low stylized buildings off the road
    const bCount = 2 + (rng() < 0.55 ? 1 : 0);
    for (let i = 0; i < bCount; i++) {
      for (let attempt = 0; attempt < 16; attempt++) {
        const bw = randRange(rng, 4.4, 6.2);
        const bd = randRange(rng, 4.2, 5.8);
        const bh = randRange(rng, 3.0, 4.1);
        const side = rng() < 0.5 ? -1 : 1;
        const along = randRange(rng, -9.5, 9.5);
        const across = side * randRange(rng, 8.2, 10.6);
        const wx = centerX + (horiz ? along : across);
        const wz = centerZ + (horiz ? across : along);
        const col: Collider = {
          kind: "aabb",
          minX: wx - bw / 2,
          maxX: wx + bw / 2,
          minZ: wz - bd / 2,
          maxZ: wz + bd / 2,
          heightClass: "tall",
        };
        if (tryAddCollider(colliders, col, centerX, centerZ)) {
          const color = BUILDING_PALETTE[Math.floor(rng() * BUILDING_PALETTE.length)]!;
          props.push({
            kind: "building",
            x: wx,
            z: wz,
            w: bw,
            h: bh,
            d: bd,
            rotY: 0,
            color,
            accent: "#ffe08a",
            heightClass: "tall",
          });
          break;
        }
      }
    }

    // 2–4 parked low-poly cars along road shoulders
    const carCount = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < carCount; i++) {
      for (let attempt = 0; attempt < 14; attempt++) {
        const side = rng() < 0.5 ? -1 : 1;
        const along = randRange(rng, -11.5, 11.5);
        const across = side * randRange(rng, 2.2, 3.3);
        const wx = centerX + (horiz ? along : across);
        const wz = centerZ + (horiz ? across : along);
        const cw = horiz ? 2.6 : 1.35;
        const cd = horiz ? 1.35 : 2.6;
        const col: Collider = {
          kind: "aabb",
          minX: wx - cw / 2,
          maxX: wx + cw / 2,
          minZ: wz - cd / 2,
          maxZ: wz + cd / 2,
          heightClass: "low",
        };
        if (tryAddCollider(colliders, col, centerX, centerZ)) {
          const color = CAR_PALETTE[Math.floor(rng() * CAR_PALETTE.length)]!;
          props.push({
            kind: "car",
            x: wx,
            z: wz,
            w: cw,
            h: 1.15,
            d: cd,
            rotY: horiz ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2,
            color,
            accent: "#fff1b8",
            heightClass: "low",
          });
          break;
        }
      }
    }

    // 1–2 streetlamps
    for (let i = 0; i < 2; i++) {
      for (let attempt = 0; attempt < 10; attempt++) {
        const side = i === 0 ? -1 : 1;
        const along = randRange(rng, -11, 11);
        const across = side * 4.8;
        const wx = centerX + (horiz ? along : across);
        const wz = centerZ + (horiz ? across : along);
        if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 0.4, heightClass: "tall" }, centerX, centerZ)) {
          props.push({
            kind: "streetlamp",
            x: wx,
            z: wz,
            w: 0.4,
            h: 3.7,
            d: 0.4,
            rotY: 0,
            color: "#3b3248",
            accent: "#ffe296",
            heightClass: "tall",
          });
          break;
        }
      }
    }

    const chestCount = (rng() < 0.34 ? 1 : 0) + (extraCoopChests > 0 && rng() < 0.5 ? 1 : 0);
    tryPlaceChests(rng, cx, cz, centerX, centerZ, chestCount, colliders, chests);
  } else if (biome === "temple") {
    // Sandstone sanctuary plaza + classical columns, broken stumps, braziers & high chest chance
    props.push({
      kind: "plazaTile",
      x: centerX,
      z: centerZ,
      w: 22,
      h: 0.14,
      d: 22,
      rotY: 0,
      color: "#dfc59e",
      accent: "#c99b63",
    });

    // Optional central altar
    if (rng() < 0.65) {
      const col: Collider = {
        kind: "aabb",
        minX: centerX - 1.4,
        maxX: centerX + 1.4,
        minZ: centerZ - 1.0,
        maxZ: centerZ + 1.0,
        heightClass: "low",
      };
      if (tryAddCollider(colliders, col, centerX, centerZ)) {
        props.push({
          kind: "altar",
          x: centerX,
          z: centerZ,
          w: 2.8,
          h: 1.2,
          d: 2.0,
          rotY: 0,
          color: "#e8d6b9",
          accent: "#ffb347",
          heightClass: "low",
        });
      }
    }

    // 4–6 columns (mix of intact tall and broken low)
    const colCount = 4 + Math.floor(rng() * 3);
    for (let i = 0; i < colCount; i++) {
      for (let attempt = 0; attempt < 16; attempt++) {
        const wx = centerX + randRange(rng, -11.5, 11.5);
        const wz = centerZ + randRange(rng, -11.5, 11.5);
        const broken = rng() < 0.4;
        const heightClass = broken ? "low" : "tall";
        if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 0.68, heightClass }, centerX, centerZ)) {
          props.push({
            kind: broken ? "brokenColumn" : "column",
            x: wx,
            z: wz,
            w: 1.2,
            h: broken ? randRange(rng, 1.1, 1.8) : randRange(rng, 3.2, 4.0),
            d: 1.2,
            rotY: randRange(rng, 0, Math.PI * 2),
            color: "#e6d2b5",
            accent: "#ff9b42",
            heightClass,
          });
          break;
        }
      }
    }

    // 2 glowing braziers
    for (let i = 0; i < 2; i++) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const wx = centerX + randRange(rng, -10.5, 10.5);
        const wz = centerZ + randRange(rng, -10.5, 10.5);
        if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 0.55, heightClass: "low" }, centerX, centerZ)) {
          props.push({
            kind: "brazier",
            x: wx,
            z: wz,
            w: 0.9,
            h: 1.35,
            d: 0.9,
            rotY: 0,
            color: "#57485d",
            accent: "#ff8c38",
            heightClass: "low",
          });
          break;
        }
      }
    }

    const baseChests = rng() < 0.65 ? (rng() < 0.3 ? 2 : 1) : 0;
    tryPlaceChests(rng, cx, cz, centerX, centerZ, baseChests + extraCoopChests, colliders, chests);
  } else {
    // Park / Outskirts: sunlit paths, low trees, boulders, occasional bench or parked car
    const pathHoriz = rng() < 0.5;
    props.push({
      kind: "plazaTile",
      x: centerX,
      z: centerZ,
      w: pathHoriz ? CHUNK_SIZE : 4.2,
      h: 0.06,
      d: pathHoriz ? 4.2 : CHUNK_SIZE,
      rotY: 0,
      color: "#c9aa7c",
    });

    const treeCount = 3 + Math.floor(rng() * 3);
    for (let i = 0; i < treeCount; i++) {
      for (let attempt = 0; attempt < 14; attempt++) {
        const wx = centerX + randRange(rng, -12, 12);
        const wz = centerZ + randRange(rng, -12, 12);
        if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 0.65, heightClass: "tall" }, centerX, centerZ)) {
          props.push({
            kind: "tree",
            x: wx,
            z: wz,
            w: 2.2,
            h: randRange(rng, 2.9, 3.8),
            d: 2.2,
            rotY: randRange(rng, 0, Math.PI * 2),
            color: rng() < 0.5 ? "#7a9e48" : "#c78b3b",
            accent: "#6b4730",
            heightClass: "tall",
          });
          break;
        }
      }
    }

    const rockCount = 2 + Math.floor(rng() * 2);
    for (let i = 0; i < rockCount; i++) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const wx = centerX + randRange(rng, -11.5, 11.5);
        const wz = centerZ + randRange(rng, -11.5, 11.5);
        const r = randRange(rng, 0.7, 1.15);
        if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r, heightClass: "low" }, centerX, centerZ)) {
          props.push({
            kind: "rock",
            x: wx,
            z: wz,
            w: r * 2,
            h: randRange(rng, 0.8, 1.4),
            d: r * 2,
            rotY: randRange(rng, 0, Math.PI * 2),
            color: "#8e7b74",
            heightClass: "low",
          });
          break;
        }
      }
    }

    if (rng() < 0.45) {
      for (let attempt = 0; attempt < 10; attempt++) {
        const wx = centerX + randRange(rng, -10, 10);
        const wz = centerZ + randRange(rng, -10, 10);
        const col: Collider = {
          kind: "aabb",
          minX: wx - 1.3,
          maxX: wx + 1.3,
          minZ: wz - 0.68,
          maxZ: wz + 0.68,
          heightClass: "low",
        };
        if (tryAddCollider(colliders, col, centerX, centerZ)) {
          props.push({
            kind: "car",
            x: wx,
            z: wz,
            w: 2.6,
            h: 1.15,
            d: 1.35,
            rotY: randRange(rng, -0.2, 0.2),
            color: CAR_PALETTE[Math.floor(rng() * CAR_PALETTE.length)]!,
            accent: "#fff1b8",
            heightClass: "low",
          });
          break;
        }
      }
    }

    const chestCount = rng() < 0.3 ? 1 : 0;
    tryPlaceChests(rng, cx, cz, centerX, centerZ, chestCount, colliders, chests);
  }

  return { key, cx, cz, biome, colliders, chests, props };
}
