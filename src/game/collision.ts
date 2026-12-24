import type { Collider } from "./types";

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

const BUCKET = 8;
/** How far outside its bucket something may still be: the widest walker, plus what a wall can push it by. */
const BUCKET_REACH = 5;
/** Below this many walls, going through all of them is faster than looking them up. */
const WORTH_SORTING = 64;
const buckets = new WeakMap<readonly Collider[], Map<number, Collider[]>>();

/** The walls near a point. A list must not change once it was used here: make a new one instead. */
function wallsNear(colliders: readonly Collider[], x: number, z: number): readonly Collider[] {
  if (colliders.length < WORTH_SORTING) return colliders;
  let sorted = buckets.get(colliders);
  if (!sorted) buckets.set(colliders, (sorted = new Map()));
  const cx = Math.floor(x / BUCKET);
  const cz = Math.floor(z / BUCKET);
  const key = cellKey(cx, cz);
  let near = sorted.get(key);
  if (!near) {
    const left = cx * BUCKET - BUCKET_REACH;
    const right = left + BUCKET + 2 * BUCKET_REACH;
    const top = cz * BUCKET - BUCKET_REACH;
    const bottom = top + BUCKET + 2 * BUCKET_REACH;
    near = colliders.filter((c) =>
      c.kind === "circle"
        ? c.x + c.r >= left && c.x - c.r <= right && c.z + c.r >= top && c.z - c.r <= bottom
        : c.maxX >= left && c.minX <= right && c.maxZ >= top && c.minZ <= bottom,
    );
    sorted.set(key, near);
  }
  return near;
}

/**
 * Multi-pass circle vs static colliders push-out.
 * Set `ignoreLow = true` for flying bosses that glide over cars and low ruins.
 */
export function resolveCircleWorld(
  startX: number,
  startZ: number,
  radius: number,
  walls: readonly Collider[],
  ignoreLow = false,
): { x: number; z: number; hit: boolean } {
  const colliders = wallsNear(walls, startX, startZ);
  let x = startX;
  let z = startZ;
  let hit = false;

  for (let iter = 0; iter < 3; iter++) {
    let movedThisPass = false;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i]!;
      if (ignoreLow && c.heightClass === "low") continue;

      if (c.kind === "circle") {
        const dx = x - c.x;
        const dz = z - c.z;
        const minDist = radius + c.r;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          hit = true;
          movedThisPass = true;
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const push = minDist - dist;
            x += (dx / dist) * push;
            z += (dz / dist) * push;
          } else {
            x += minDist;
          }
        }
      } else {
        const closestX = clamp(x, c.minX, c.maxX);
        const closestZ = clamp(z, c.minZ, c.maxZ);
        const dx = x - closestX;
        const dz = z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          hit = true;
          movedThisPass = true;
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            x += (dx / dist) * push;
            z += (dz / dist) * push;
          } else {
            // Center is inside the AABB: push out through the nearest face
            const left = Math.abs(x - c.minX);
            const right = Math.abs(c.maxX - x);
            const top = Math.abs(z - c.minZ);
            const bottom = Math.abs(c.maxZ - z);
            const m = Math.min(left, right, top, bottom);
            if (m === left) x = c.minX - radius;
            else if (m === right) x = c.maxX + radius;
            else if (m === top) z = c.minZ - radius;
            else z = c.maxZ + radius;
          }
        }
      }
    }
    if (!movedThisPass) break;
  }

  return { x, z, hit };
}

/**
 * Sub-stepped circle movement preventing high-speed dashes from tunneling through thin AABBs.
 */
export function moveCircleSubstepped(
  startX: number,
  startZ: number,
  dx: number,
  dz: number,
  radius: number,
  colliders: readonly Collider[],
  ignoreLow = false,
): { x: number; z: number; hit: boolean } {
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-7) {
    return resolveCircleWorld(startX, startZ, radius, colliders, ignoreLow);
  }
  const maxStep = Math.max(0.2, radius * 0.55);
  const steps = Math.min(16, Math.max(1, Math.ceil(dist / maxStep)));
  const stepX = dx / steps;
  const stepZ = dz / steps;

  let x = startX;
  let z = startZ;
  let hit = false;
  for (let s = 0; s < steps; s++) {
    const res = resolveCircleWorld(x + stepX, z + stepZ, radius, colliders, ignoreLow);
    x = res.x;
    z = res.z;
    if (res.hit) hit = true;
  }
  return { x, z, hit };
}

function segmentHitsCircle(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  r: number,
): boolean {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = clamp(((cx - ax) * vx + (cz - az) * vz) / lenSq, 0, 1);
  }
  const px = ax + vx * t;
  const pz = az + vz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz <= r * r;
}

function segmentHitsAabb(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (ax < minX || ax > maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ax) * inv;
    let t2 = (maxX - ax) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-8) {
    if (az < minZ || az > maxZ) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - az) * inv;
    let t2 = (maxZ - az) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return true;
}

export function segmentHitsCollider(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
  colliders: readonly Collider[],
  ignoreLow = false,
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i]!;
    if (ignoreLow && c.heightClass === "low") continue;
    if (c.kind === "circle") {
      if (segmentHitsCircle(ax, az, bx, bz, c.x, c.z, c.r + radius)) return true;
    } else {
      if (segmentHitsAabb(ax, az, bx, bz, c.minX - radius, c.maxX + radius, c.minZ - radius, c.maxZ + radius)) {
        return true;
      }
    }
  }
  return false;
}

/** Distance along a unit direction to the first house, or, with `columns`, to anything else that is tall; cars and fences do not count. */
export function distanceToWall(x: number, z: number, dx: number, dz: number, colliders: readonly Collider[], columns = false): number {
  let best = Infinity;
  for (const c of colliders) {
    if (c.heightClass !== "tall") continue;
    if (c.kind === "circle") {
      const along = (c.x - x) * dx + (c.z - z) * dz;
      const aside = Math.abs((c.x - x) * dz - (c.z - z) * dx);
      if (columns && along > 0 && aside < c.r) best = Math.min(best, Math.max(0, along - Math.sqrt(c.r * c.r - aside * aside)));
      continue;
    }
    const tx1 = dx === 0 ? (x >= c.minX && x <= c.maxX ? -Infinity : Infinity) : (c.minX - x) / dx;
    const tx2 = dx === 0 ? (x >= c.minX && x <= c.maxX ? Infinity : -Infinity) : (c.maxX - x) / dx;
    const tz1 = dz === 0 ? (z >= c.minZ && z <= c.maxZ ? -Infinity : Infinity) : (c.minZ - z) / dz;
    const tz2 = dz === 0 ? (z >= c.minZ && z <= c.maxZ ? Infinity : -Infinity) : (c.maxZ - z) / dz;
    const enter = Math.max(Math.min(tx1, tx2), Math.min(tz1, tz2));
    const leave = Math.min(Math.max(tx1, tx2), Math.max(tz1, tz2));
    if (enter <= leave && leave > 0) best = Math.min(best, Math.max(0, enter));
  }
  return best;
}

/** One number per cell (valid within ±32768 cells): looking up numbers is much cheaper than building strings. */
function cellKey(cx: number, cz: number): number {
  return (cx + 32768) * 65536 + (cz + 32768);
}

/** O(1) cell lookup spatial hash grid for soft enemy-enemy separation and fast queries. */
export class SpatialHashGrid<T extends { x: number; z: number }> {
  private readonly cellSize: number;
  private readonly cells = new Map<number, T[]>();

  constructor(cellSize = 4) {
    this.cellSize = cellSize;
  }

  clear(): void {
    // Drop the cells too: the server shares one grid across all rooms, so kept cells would pile up for as long as it runs
    this.cells.clear();
  }

  insert(item: T): void {
    const cx = Math.floor(item.x / this.cellSize);
    const cz = Math.floor(item.z / this.cellSize);
    const key = cellKey(cx, cz);
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }
    bucket.push(item);
  }

  query(x: number, z: number, radius: number, out: T[]): T[] {
    out.length = 0;
    const minCx = Math.floor((x - radius) / this.cellSize);
    const maxCx = Math.floor((x + radius) / this.cellSize);
    const minCz = Math.floor((z - radius) / this.cellSize);
    const maxCz = Math.floor((z + radius) / this.cellSize);
    const rSq = radius * radius;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.cells.get(cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i]!;
          const dx = item.x - x;
          const dz = item.z - z;
          if (dx * dx + dz * dz <= rSq) out.push(item);
        }
      }
    }
    return out;
  }
}
