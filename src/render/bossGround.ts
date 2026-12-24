import * as THREE from "three";
import { distanceToWall } from "../game/collision";
import { BAR_RADIUS, FREEZE_SEC, PAIR_DISTANCE } from "../game/court";
import type { Collider, EnemyState, RunState } from "../game/types";
import { BEAM_HALF, BEAM_LENGTH } from "../game/van";
import { SHARED_GEO } from "./materials";
import { INK } from "./palette";
import { TERRAIN_PARS, terrainUniform } from "./terrain";

/**
 * What the reporter van and the Supreme Court draw on the ground: the light that looks for you, cut off by whatever stops
 * it, so you can see where to hide; and the circles of the orders. Red is where the hit comes, yellow is where to stand.
 */

/** Under the warnings of single hits, over everything of yours. */
const ORDER = 5;
const LIFT = 0.27;
const RAYS = 36;
const RINGS = 5;

const DOTS = `
  float dots( vec2 at, float r ) {
    vec2 q = at * mat2( 0.7071, 0.7071, - 0.7071, 0.7071 ) / 0.42;
    float d = length( fract( q ) - 0.5 ), px = fwidth( q.x ) * 0.8;
    return 1.0 - smoothstep( r - px, r + px, d );
  }`;

const VERTEX = `
  ${TERRAIN_PARS}
  varying vec3 world;
  void main() {
    world = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
    world.y += lifted( world.xz );
    gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
  }`;

function redInk(fragment: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { ink: { value: new THREE.Color(INK.red) }, terrain: terrainUniform, ...uniforms },
    vertexShader: VERTEX,
    fragmentShader: `uniform vec3 ink; varying vec3 world; ${DOTS} ${fragment}`,
  });
}

/** The light: thin dots while it searches, fat ones once it has somebody. */
class Beam {
  readonly mesh: THREE.Mesh;
  private readonly at = new Float32Array((RAYS + 1) * (RINGS + 1) * 3);
  private readonly mat = redInk(
    `uniform vec2 from; uniform float beam, half_, reach, caught;
    void main() {
      vec2 v = world.xz - from;
      float dist = length( v ), off = abs( atan( v.x * cos( beam ) - v.y * sin( beam ), v.x * sin( beam ) + v.y * cos( beam ) ) );
      float side = ( half_ - off ) * dist, w = fwidth( side );
      float a = 0.1 + 0.08 * caught + dots( world.xz, 0.15 + 0.24 * caught ) * 0.6;
      a = max( a, 0.85 * ( 1.0 - smoothstep( 0.16 - w, 0.16 + w, side ) ) );
      a = max( a, 0.85 * ( 1.0 - smoothstep( 0.16 - w, 0.16 + w, reach - dist ) ) );
      gl_FragColor = vec4( ink, a * smoothstep( 1.6, 3.0, dist ) );
      #include <colorspace_fragment>
    }`,
    { from: { value: new THREE.Vector2() }, beam: { value: 0 }, half_: { value: BEAM_HALF }, reach: { value: BEAM_LENGTH }, caught: { value: 0 } },
  );

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < RAYS; i++) {
      for (let k = 0; k < RINGS; k++) {
        const a = i * (RINGS + 1) + k;
        index.push(a, a + 1, a + RINGS + 1, a + 1, a + RINGS + 2, a + RINGS + 1);
      }
    }
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = ORDER;
  }

  place(e: EnemyState, walls: readonly Collider[], caught: boolean, dt: number): void {
    const { beam } = e.van!;
    let n = 0;
    for (let i = 0; i <= RAYS; i++) {
      const angle = beam + BEAM_HALF * ((i * 2) / RAYS - 1);
      const dx = Math.sin(angle);
      const dz = Math.cos(angle);
      const reach = Math.min(BEAM_LENGTH, distanceToWall(e.x, e.z, dx, dz, walls, true));
      for (let k = 0; k <= RINGS; k++) {
        this.at[n++] = e.x + (dx * reach * k) / RINGS;
        this.at[n++] = LIFT;
        this.at[n++] = e.z + (dz * reach * k) / RINGS;
      }
    }
    this.mesh.geometry.getAttribute("position").needsUpdate = true;
    const u = this.mat.uniforms;
    (u.from!.value as THREE.Vector2).set(e.x, e.z);
    u.beam!.value = beam;
    u.caught!.value += ((caught ? 1 : 0) - u.caught!.value) * (1 - Math.exp(-9 * dt));
  }
}

const wash = (color: string, opacity: number): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });

function flat(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.rotation.x = -Math.PI / 2;
  m.position.y = LIFT;
  m.renderOrder = ORDER;
  m.visible = false;
  return m;
}

/** How far around the witness stand the ground turns red. The gavel reaches everybody, however far they are. */
const RED_FIELD = 24;

export class BossGround {
  private readonly group = new THREE.Group();
  private readonly beam = new Beam();
  private readonly field: THREE.Mesh;
  private readonly fieldMat = redInk(
    `uniform vec2 from; uniform float hole, field, fill;
    void main() {
      float dist = length( world.xz - from );
      float a = max( 0.14, dots( world.xz, 0.14 + 0.36 * fill ) * 0.8 ) * ( 1.0 - smoothstep( field * 0.55, field, dist ) );
      gl_FragColor = vec4( ink, a * step( hole, dist ) );
      #include <colorspace_fragment>
    }`,
    { from: { value: new THREE.Vector2() }, hole: { value: BAR_RADIUS }, field: { value: RED_FIELD }, fill: { value: 0 } },
  );
  private readonly stand: THREE.Mesh;
  private readonly standRing: THREE.Mesh;
  private readonly rings: THREE.Mesh[] = [];

  constructor(scene: THREE.Scene) {
    this.field = flat(new THREE.PlaneGeometry(2, 2, 12, 12), this.fieldMat);
    this.field.scale.setScalar(RED_FIELD);
    this.stand = flat(SHARED_GEO.shadowDisc, wash(INK.yellow, 0.4));
    this.stand.scale.setScalar(BAR_RADIUS);
    this.standRing = flat(SHARED_GEO.thinRing, wash(INK.yellow, 1));
    this.standRing.scale.setScalar(BAR_RADIUS);
    for (let i = 0; i < 4; i++) this.rings.push(flat(SHARED_GEO.thinRing, wash(INK.yellow, 1)));
    this.group.add(this.beam.mesh, this.field, this.stand, this.standRing, ...this.rings);
    scene.add(this.group);
  }

  sync(state: RunState, dt: number): void {
    const boss = state.enemies.find((e) => e.id === state.teleporter.bossId && e.hp > 0);
    const players = state.playerOrder.map((id) => state.players[id]).filter((p) => p?.status === "alive");
    const onAir = Boolean(boss?.van && boss.van.antennas > 0 && boss.van.offAir <= 0 && boss.stunTimer <= 0);
    this.beam.mesh.visible = onAir;
    if (onAir) {
      const walls = Object.values(state.activeChunks).flatMap((c) => c.colliders).filter((c) => c.heightClass === "tall");
      this.beam.place(boss!, walls, players.some((p) => p!.liveTimer > 0), dt);
    }

    const rule = boss?.court?.rule ?? null;
    const bar = rule?.kind === "bar";
    this.field.visible = this.stand.visible = this.standRing.visible = bar;
    if (rule && bar) {
      for (const m of [this.field, this.stand, this.standRing]) m.position.set(rule.x, m === this.field ? LIFT - 0.02 : LIFT, rule.z);
      (this.fieldMat.uniforms.from!.value as THREE.Vector2).set(rule.x, rule.z);
      this.fieldMat.uniforms.fill!.value = 1 - rule.left / rule.total;
    }

    // "Nimeni nu mișcă!": a ring closes in on your feet and stays there. "Doi câte doi!": the rings have to meet
    this.rings.forEach((ring, i) => {
      const p = players[i];
      ring.visible = Boolean(p && rule && (rule.kind === "freeze" || rule.kind === "pairs"));
      if (!p || !rule) return;
      const closing = Math.max(0, (rule.left - FREEZE_SEC) / Math.max(0.1, rule.total - FREEZE_SEC));
      ring.position.set(p.x, LIFT, p.z);
      ring.scale.setScalar(rule.kind === "pairs" ? PAIR_DISTANCE / 2 : 1.1 + 3.2 * closing);
    });
  }
}
