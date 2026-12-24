import * as THREE from "three";

const BLOB = new THREE.IcosahedronGeometry(1, 1).toNonIndexed();
const FACES: readonly { n: readonly [number, number, number]; c: readonly (readonly [number, number, number])[] }[] = [
  { n: [0, 0, 1], c: [[-1, 0, 1], [1, 0, 1], [1, 1, 1], [-1, 1, 1]] },
  { n: [0, 0, -1], c: [[1, 0, -1], [-1, 0, -1], [-1, 1, -1], [1, 1, -1]] },
  { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, -1], [1, 1, -1], [1, 1, 1]] },
  { n: [-1, 0, 0], c: [[-1, 0, -1], [-1, 0, 1], [-1, 1, 1], [-1, 1, -1]] },
  { n: [0, 1, 0], c: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
];

type Point = readonly [number, number, number];

/**
 * Draws many simple shapes into one geometry, each in its own colour, so a whole block of the city costs one draw call.
 * `origin` and `turn` place a group of shapes, like the parts of a car. Shapes stand on `y` and have no underside.
 */
export class Pen {
  private readonly at: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly glows: number[] = [];
  private readonly faces: number[] = [];
  private readonly color = new THREE.Color();
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private cos = 1;
  private sin = 0;

  origin(x: number, z: number, turn = 0, y = 0): this {
    this.ox = x;
    this.oy = y;
    this.oz = z;
    this.cos = Math.cos(turn);
    this.sin = Math.sin(turn);
    return this;
  }

  get empty(): boolean {
    return this.faces.length === 0;
  }

  private vertex(p: Point, n: Point, glow: number): void {
    const { cos, sin, color } = this;
    this.at.push(this.ox + p[0] * cos + p[2] * sin, this.oy + p[1], this.oz - p[0] * sin + p[2] * cos);
    this.normals.push(n[0] * cos + n[2] * sin, n[1], -n[0] * sin + n[2] * cos);
    this.colors.push(color.r, color.g, color.b);
    this.glows.push(glow);
  }

  /** Four corners, counter-clockwise as seen from outside. `glow` 1 = lit from inside: no shading, no dots. */
  quad(color: string, a: Point, b: Point, c: Point, d: Point, glow = 0): this {
    // From the diagonals, so that it also works for triangles (two corners in the same place)
    const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2];
    const vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const n: Point = [nx / len, ny / len, nz / len];
    const first = this.at.length / 3;
    this.color.set(color);
    for (const p of [a, b, c, d]) this.vertex(p, n, glow);
    this.faces.push(first, first + 1, first + 2, first, first + 2, first + 3);
    return this;
  }

  box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, glow = 0): this {
    this.color.set(color);
    for (const f of FACES) {
      const first = this.at.length / 3;
      for (const [cx, cy, cz] of f.c) this.vertex([x + (cx * w) / 2, y + cy * h, z + (cz * d) / 2], f.n, glow);
      this.faces.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    return this;
  }

  /** A column, cone or roof: `sides` flat faces from radius `r0` up to `r1`. Four sides stand like a box. */
  prism(color: string, sides: number, x: number, y: number, z: number, r0: number, r1: number, h: number, stretch = 1): this {
    const start = sides === 4 ? Math.PI / 4 : 0;
    const k = sides === 4 ? Math.SQRT2 : 1;
    const ring = (r: number, i: number): readonly [number, number] => {
      const a = start + (i * Math.PI * 2) / sides;
      return [x + Math.sin(a) * r * k, z + Math.cos(a) * r * k * stretch];
    };
    for (let i = 0; i < sides; i++) {
      const [ax, az] = ring(r0, i);
      const [bx, bz] = ring(r0, i + 1);
      const [cx, cz] = ring(r1, i + 1);
      const [dx, dz] = ring(r1, i);
      this.quad(color, [ax, y, az], [bx, y, bz], [cx, y + h, cz], [dx, y + h, dz]);
      if (r1 > 0.01) {
        const first = this.at.length / 3;
        this.color.set(color);
        for (const p of [[x, y + h, z], [dx, y + h, dz], [cx, y + h, cz]] as const) this.vertex(p, [0, 1, 0], 0);
        this.faces.push(first, first + 1, first + 2);
      }
    }
    return this;
  }

  /** A rounded lump: crowns of trees, bags. (x, y, z) is its middle. */
  blob(color: string, x: number, y: number, z: number, rx: number, ry: number, rz: number): this {
    const from = BLOB.getAttribute("position");
    const n = BLOB.getAttribute("normal");
    this.color.set(color);
    const first = this.at.length / 3;
    for (let i = 0; i < from.count; i++) {
      this.vertex([x + from.getX(i) * rx, y + from.getY(i) * ry, z + from.getZ(i) * rz], [n.getX(i), n.getY(i), n.getZ(i)], 0);
      this.faces.push(first + i);
    }
    return this;
  }

  /** A flat patch lying on the ground, cut into cells no larger than `cell` so it can bend over a hill. */
  floor(color: string, x: number, y: number, z: number, w: number, d: number, cell = Infinity): this {
    const nx = Math.max(1, Math.ceil(w / cell));
    const nz = Math.max(1, Math.ceil(d / cell));
    this.color.set(color);
    const first = this.at.length / 3;
    for (let iz = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++) this.vertex([x - w / 2 + (w * ix) / nx, y, z - d / 2 + (d * iz) / nz], [0, 1, 0], 0);
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const a = first + iz * (nx + 1) + ix;
        this.faces.push(a, a + nx + 1, a + nx + 2, a, a + nx + 2, a + 1);
      }
    }
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.at, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setAttribute("glow", new THREE.Float32BufferAttribute(this.glows, 1));
    geo.setIndex(this.faces);
    geo.computeBoundingSphere();
    return geo;
  }
}
