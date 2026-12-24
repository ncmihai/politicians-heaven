import { edgeShare, inWater } from "./city";
import { segmentHitsCollider } from "./collision";
import type { ChunkBlueprint, Collider } from "./types";
import { CHUNK_SIZE, HALF_CHUNK, chunkKey } from "./worldGen";

/**
 * How the horde finds its way through the streets. Around every player there is a grid that knows, for each cell, how far
 * it is on foot; an enemy that cannot see the player walks to whichever neighbour is closer. Wading costs more than
 * walking, so at the river they crowd onto the bridges on their own.
 */
const CELL = 2;
const PER_CHUNK = CHUNK_SIZE / CELL;
/** Cells on each side of the player: past this the horde is let go anyway (see the 52 m limit in simulation.ts). */
const REACH = 29;
const SIDE = REACH * 2 + 1;
const MIDDLE = REACH * SIDE + REACH;
/** Fewer cells than this around the player mean they are closed in; then look this many cells further for a way out. */
const OPEN_GROUND = 60;
const REACH_OUT = 3;
const WALL = 0;
const GROUND = 1;
const WATER = 3;
const FAR = 0xffff;
/** How close to a wall the middle of an enemy may come. */
const SHOULDER = 0.55;

const costs = new WeakMap<ChunkBlueprint, Uint8Array>();

function touches(c: Collider, x: number, z: number): boolean {
  if (c.kind === "circle") return Math.hypot(x - c.x, z - c.z) < c.r + SHOULDER;
  return x > c.minX - SHOULDER && x < c.maxX + SHOULDER && z > c.minZ - SHOULDER && z < c.maxZ + SHOULDER;
}

/** What it costs to cross each cell of a chunk. Chunks never change, so this is worked out once. */
function costsOf(chunk: ChunkBlueprint): Uint8Array {
  let grid = costs.get(chunk);
  if (grid) return grid;
  grid = new Uint8Array(PER_CHUNK * PER_CHUNK);
  for (let iz = 0; iz < PER_CHUNK; iz++) {
    for (let ix = 0; ix < PER_CHUNK; ix++) {
      const x = chunk.cx * CHUNK_SIZE - HALF_CHUNK + (ix + 0.5) * CELL;
      const z = chunk.cz * CHUNK_SIZE - HALF_CHUNK + (iz + 0.5) * CELL;
      const wall = edgeShare(x, z) > 0.99 || chunk.colliders.some((c) => touches(c, x, z));
      grid[iz * PER_CHUNK + ix] = wall ? WALL : inWater(x, z) ? WATER : GROUND;
    }
  }
  costs.set(chunk, grid);
  return grid;
}

/** World metres to the cell they fall in. Cells line up with the chunks. */
const cellOf = (v: number): number => Math.floor((v + HALF_CHUNK) / CELL);
const middleOf = (cell: number): number => (cell + 0.5) * CELL - HALF_CHUNK;

const STEPS = [[1, 0, 2], [-1, 0, 2], [0, 1, 2], [0, -1, 2], [1, 1, 3], [1, -1, 3], [-1, 1, 3], [-1, -1, 3]] as const;
const LONGEST_STEP = 3 * WATER;

export class FlowField {
  /** The cell in the corner of the window. */
  private left = NaN;
  private top = NaN;
  private midX = NaN;
  private midZ = NaN;
  private readonly cost = new Uint8Array(SIDE * SIDE);
  private readonly dist = new Uint16Array(SIDE * SIDE);
  private readonly queue: number[][] = Array.from({ length: LONGEST_STEP + 1 }, () => []);

  /** Brings the grid to where the player is now. Cheap when they are still in the same cell. */
  update(x: number, z: number, chunks: Record<string, ChunkBlueprint>, moved: boolean): void {
    const mx = cellOf(x);
    const mz = cellOf(z);
    if (!moved && mx === this.midX && mz === this.midZ) return;
    this.midX = mx;
    this.midZ = mz;
    this.left = mx - REACH;
    this.top = mz - REACH;
    this.readCosts(chunks);
    this.dist.fill(FAR);
    if (this.flood([[MIDDLE, 0]]) < OPEN_GROUND) this.flood(this.waysOut(x, z, chunks));
  }

  /**
   * A player fits closer to a wall than the paths of the horde go, into a cell that counts as wall itself or is closed in
   * by such cells. Then the horde heads for the free cells around it that nothing separates from the player.
   */
  private waysOut(x: number, z: number, chunks: Record<string, ChunkBlueprint>): [cell: number, distance: number][] {
    const walls = Object.values(chunks).flatMap((c) => c.colliders);
    const out: [number, number][] = [];
    for (let dz = -REACH_OUT; dz <= REACH_OUT; dz++) {
      for (let dx = -REACH_OUT; dx <= REACH_OUT; dx++) {
        const cell = MIDDLE + dz * SIDE + dx;
        if (cell === MIDDLE || this.cost[cell] === WALL || segmentHitsCollider(x, z, this.worldX(cell), this.worldZ(cell), 0.2, walls)) continue;
        out.push([cell, Math.round(Math.hypot(dx, dz) * 2)]);
      }
    }
    return out;
  }

  private readCosts(chunks: Record<string, ChunkBlueprint>): void {
    this.cost.fill(WALL);
    const firstCx = Math.floor(this.left / PER_CHUNK);
    const lastCx = Math.floor((this.left + SIDE - 1) / PER_CHUNK);
    const firstCz = Math.floor(this.top / PER_CHUNK);
    const lastCz = Math.floor((this.top + SIDE - 1) / PER_CHUNK);
    for (let cx = firstCx; cx <= lastCx; cx++) {
      for (let cz = firstCz; cz <= lastCz; cz++) {
        const chunk = chunks[chunkKey(cx, cz)];
        if (!chunk) continue;
        const grid = costsOf(chunk);
        for (let iz = 0; iz < PER_CHUNK; iz++) {
          const wz = cz * PER_CHUNK + iz - this.top;
          if (wz < 0 || wz >= SIDE) continue;
          for (let ix = 0; ix < PER_CHUNK; ix++) {
            const wx = cx * PER_CHUNK + ix - this.left;
            if (wx >= 0 && wx < SIDE) this.cost[wz * SIDE + wx] = grid[iz * PER_CHUNK + ix]!;
          }
        }
      }
    }
    // The player may stand closer to a wall than an enemy would
    this.cost[MIDDLE] ||= GROUND;
  }

  /**
   * Walking distances outwards from where they start (Dial's algorithm: Dijkstra with a bucket for each distance). Returns
   * how many cells it got to.
   */
  private flood(starts: readonly [cell: number, distance: number][]): number {
    const { cost, dist, queue } = this;
    let waiting = 0;
    let reached = 0;
    for (const [cell, d] of starts) {
      if (d >= dist[cell]!) continue;
      dist[cell] = d;
      queue[d]!.push(cell);
      waiting++;
    }
    for (let d = 0; waiting > 0; d++) {
      const bucket = queue[d % queue.length]!;
      while (bucket.length > 0) {
        const at = bucket.pop()!;
        waiting--;
        if (dist[at] !== d) continue;
        reached++;
        const ix = at % SIDE;
        const iz = (at - ix) / SIDE;
        for (const [dx, dz, step] of STEPS) {
          const nx = ix + dx;
          const nz = iz + dz;
          if (nx < 0 || nz < 0 || nx >= SIDE || nz >= SIDE) continue;
          const to = nz * SIDE + nx;
          const c = cost[to]!;
          if (c === WALL) continue;
          // No cutting corners: both cells beside a slanted step have to be free
          if (step === 3 && (cost[iz * SIDE + nx] === WALL || cost[nz * SIDE + ix] === WALL)) continue;
          const nd = d + step * c;
          if (nd >= dist[to]!) continue;
          dist[to] = nd;
          queue[nd % queue.length]!.push(to);
          waiting++;
        }
      }
    }
    return reached;
  }

  private index(x: number, z: number): number {
    const ix = cellOf(x) - this.left;
    const iz = cellOf(z) - this.top;
    return ix < 0 || iz < 0 || ix >= SIDE || iz >= SIDE ? -1 : iz * SIDE + ix;
  }

  /** Dry, open ground all the way between two points. */
  private clear(ax: number, az: number, bx: number, bz: number): boolean {
    const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL * 0.7));
    for (let i = 1; i < steps; i++) {
      const at = this.index(ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps);
      if (at < 0 || this.cost[at] !== GROUND) return false;
    }
    return true;
  }

  isWet(x: number, z: number): boolean {
    const at = this.index(x, z);
    return at >= 0 && this.cost[at] === WATER;
  }

  /** Metres on foot from a point to the player; Infinity if there is no way. */
  distance(x: number, z: number): number {
    const at = this.index(x, z);
    return at < 0 || this.dist[at] === FAR ? Infinity : (this.dist[at]! / 2) * CELL;
  }

  /** The direction to walk in from (x, z) to reach the player at (px, pz), or null for "straight ahead". */
  towards(x: number, z: number, px: number, pz: number): { x: number; z: number } | null {
    if (this.clear(x, z, px, pz)) return null;
    let at = this.index(x, z);
    if (at < 0) return null;
    // Pushed against a wall: start from the best cell around
    if (this.dist[at] === FAR) at = this.bestAround(at, -1);
    if (at < 0) return null;
    let goal = at;
    for (let i = 0; i < 5; i++) {
      const next = this.bestAround(goal, this.dist[goal]!);
      if (next < 0 || (i > 0 && !this.clear(x, z, this.worldX(next), this.worldZ(next)))) break;
      goal = next;
    }
    // Nowhere closer to walk to: the player is right here, against a wall
    if (goal === this.index(x, z)) return null;
    const dx = this.worldX(goal) - x;
    const dz = this.worldZ(goal) - z;
    const d = Math.hypot(dx, dz);
    return d < 0.05 ? null : { x: dx / d, z: dz / d };
  }

  /**
   * The direction that leads away from the player fastest, for whoever runs from them. Whoever does it stays on their own
   * turf: at its edge they run along it, and can be cornered.
   */
  away(x: number, z: number, turf: { x: number; z: number; radius: number }): { x: number; z: number } | null {
    let at = this.index(x, z);
    if (at < 0 || this.dist[at] === FAR) return null;
    const safety = (cell: number): number =>
      (this.dist[cell]! / 2) * CELL - 3 * Math.max(0, Math.hypot(this.worldX(cell) - turf.x, this.worldZ(cell) - turf.z) - turf.radius);
    for (let i = 0; i < 3; i++) {
      let best = -1;
      let safest = safety(at);
      for (const n of this.around(at)) {
        if (this.dist[n] === FAR || safety(n) <= safest) continue;
        best = n;
        safest = safety(n);
      }
      if (best < 0) break;
      at = best;
    }
    const dx = this.worldX(at) - x;
    const dz = this.worldZ(at) - z;
    const d = Math.hypot(dx, dz);
    return d < 0.05 ? null : { x: dx / d, z: dz / d };
  }

  private worldX(at: number): number {
    return middleOf(this.left + (at % SIDE));
  }

  private worldZ(at: number): number {
    return middleOf(this.top + Math.floor(at / SIDE));
  }

  private around(at: number): number[] {
    const ix = at % SIDE;
    const iz = (at - ix) / SIDE;
    const out: number[] = [];
    for (const [dx, dz, step] of STEPS) {
      const nx = ix + dx;
      const nz = iz + dz;
      if (nx < 0 || nz < 0 || nx >= SIDE || nz >= SIDE) continue;
      if (step === 3 && (this.cost[iz * SIDE + nx] === WALL || this.cost[nz * SIDE + ix] === WALL)) continue;
      out.push(nz * SIDE + nx);
    }
    return out;
  }

  /** The neighbour closest to the player, if it is closer than `than` (-1: any that can reach them). */
  private bestAround(at: number, than: number): number {
    let best = -1;
    for (const n of this.around(at)) {
      const d = this.dist[n]!;
      if (d === FAR || (than >= 0 && d >= than)) continue;
      if (best < 0 || d < this.dist[best]!) best = n;
    }
    return best;
  }
}
