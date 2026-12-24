import * as THREE from "three";
import { HILLS, groundAt } from "../game/city";

/**
 * Hills, only for the eyes. The game itself is flat; every material raises what it draws by the height of the ground under
 * it, so people, houses, shadows and danger marks climb together. The ground under the player stays at zero and the world
 * moves up and down around them: the camera, the crosshair and the culling never have to know.
 */

/** [height under the player, how much tall houses are pressed down for the view from above, unused, unused] */
const terrain = new Float32Array([0, 0, 0, 0]);
/** A round window through the houses in front of the player: [x, y, radius in pixels, distance from the camera]. */
export const peephole = new Float32Array([0, 0, 0, 0]);

const n = (v: number): string => v.toFixed(4);

const PARS = `
uniform vec4 terrain;
float groundAt( vec2 p ) {
	float h = 0.0, d;
	${HILLS.map((hill) => `d = clamp( ( 1.0 - length( ( p - vec2( ${n(hill.x)}, ${n(hill.z)} ) ) / vec2( ${n(hill.rx)}, ${n(hill.rz)} ) ) ) / ${n(1 - hill.top)}, 0.0, 1.0 ); h += ${n(hill.h)} * d * d * ( 3.0 - 2.0 * d );`).join("\n\t")}
	return h;
}
float lifted( vec2 p ) { return groundAt( p ) - terrain.x; }
`;

/** Houses taller than this are pressed down when seen from above, so they do not hide the fight. */
const LOW_ROOF = 5.5;
const PRESS = `
#ifdef TALL
	if ( transformed.y > ${n(LOW_ROOF)} ) transformed.y = ${n(LOW_ROOF)} + ( transformed.y - ${n(LOW_ROOF)} ) * mix( 1.0, 0.12, terrain.y );
#endif`;

let installed = false;

/** Has to run before the first material is compiled. */
export function raiseTheGround(): void {
  if (installed) return;
  installed = true;
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
  const swap = (key: string, from: string, to: string): void => {
    if (!chunks[key]!.includes(from)) throw new Error(`Three.js changed: "${from}" is gone from ${key}`);
    chunks[key] = chunks[key]!.replace(from, to);
  };
  chunks.common = `${chunks.common}\n${PARS}`;
  swap("begin_vertex", "vec3 transformed = vec3( position );", `vec3 transformed = vec3( position );${PRESS}`);
  swap(
    "project_vertex",
    "mvPosition = modelViewMatrix * mvPosition;",
    "vec4 raised = modelMatrix * mvPosition;\nraised.y += lifted( raised.xz );\nmvPosition = viewMatrix * raised;",
  );
  swap("worldpos_vertex", "worldPosition = modelMatrix * worldPosition;", "worldPosition = modelMatrix * worldPosition;\n\tworldPosition.y += lifted( worldPosition.xz );");
  const sprite = THREE.ShaderLib.sprite as { vertexShader: string };
  const flat = "vec4 mvPosition = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );";
  if (!sprite.vertexShader.includes(flat)) throw new Error("Three.js changed: sprites are placed in another way");
  sprite.vertexShader = sprite.vertexShader.replace(flat, "vec4 spot = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );\n\tspot.y += lifted( spot.xz );\n\tvec4 mvPosition = viewMatrix * spot;");
  // Three.js copies vectors into every material, but passes a Float32Array on: one change here shows everywhere
  for (const lib of Object.values(THREE.ShaderLib) as { uniforms: Record<string, THREE.IUniform> }[]) lib.uniforms.terrain = { value: terrain };
}

/** For our own shaders: declares groundAt() and lifted(). */
export const TERRAIN_PARS = PARS;
export const terrainUniform = { value: terrain };

let under = 0;

/** Once a frame: the player's own ground becomes height zero. `fromAbove` presses tall houses down. */
export function standOn(x: number, z: number, fromAbove: boolean, dt: number): void {
  under = groundAt(x, z);
  terrain[0] = under;
  terrain[1] = terrain[1]! + ((fromAbove ? 1 : 0) - terrain[1]!) * (1 - Math.exp(-9 * dt));
}

/** Shots fly at the height of the chest. */
const CHEST = 1.1;
const FARTHEST = 150;

/**
 * Where a ray from the camera meets the chest of somebody standing on the ground there, hills included: walks along the
 * ray until it dips under that height, then narrows it down. Null if it goes over everything.
 */
export function aimOnGround(ray: THREE.Ray): { x: number; z: number } | null {
  const { origin, direction } = ray;
  const above = (t: number): boolean => origin.y + direction.y * t > CHEST + raisedBy(origin.x + direction.x * t, origin.z + direction.z * t);
  let near = 0;
  for (let far = 1.5; far < FARTHEST; far += 1.5) {
    if (above(far) || !above(near)) {
      near = far;
      continue;
    }
    for (let i = 0; i < 10; i++) {
      const middle = (near + far) / 2;
      if (above(middle)) near = middle;
      else far = middle;
    }
    return { x: origin.x + direction.x * near, z: origin.z + direction.z * near };
  }
  return null;
}

/** Draws something that does not belong to the city, like a portrait, as if on flat ground: wherever the run ended. */
export function onFlatGround(draw: () => void): void {
  const height = terrain[0]!;
  const above = terrain[1]!;
  terrain[0] = groundAt(0, 0);
  terrain[1] = 0;
  draw();
  terrain[0] = height;
  terrain[1] = above;
}

/** How far above the player's feet the ground at (x, z) is drawn. */
export function raisedBy(x: number, z: number): number {
  return groundAt(x, z) - under;
}
