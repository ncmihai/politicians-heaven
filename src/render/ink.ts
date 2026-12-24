import * as THREE from "three";
import { LAKE, RIVER, RIVER_HALF } from "../game/city";
import { INK } from "./palette";
import { peephole, raiseTheGround } from "./terrain";

// The printed world, brought over from Dragon Arena (src/core/ink.js) and adapted to a horde seen from above:
//  - inkShaders: toon materials print their shadows as ink dots that stick to the surface, not to the screen. Characters
//    (FLAT_INK) get a plain second tone instead: at the size they have here, dots on them would only be noise.
//  - PAPER_GRID: the ground carries a fine row of dots, so you can feel yourself moving on it from the isometric camera.
//  - InkPass: draws the scene onto a page, then pulls the outline wherever the depth breaks.

const CELL = 8; // distance between dots, in pixels on a screen 900 px tall

// The same two arrays in every material: Three.js copies its own vectors and colours, but passes a Float32Array on, so a
// change here shows everywhere.
/** [dot cell in pixels, from this distance the dots melt into a plain shadow, to this one, unused] */
const press = new Float32Array([0, 24, 60, 0]);
/** What the colour under a dot is multiplied with. */
const shade = new Float32Array(new THREE.Color("#8088cc").toArray());

/** Is this point of the ground in the water? The banks are cut out of the street pixel by pixel. */
function riverGlsl(): string {
  const v = (p: { x: number; z: number }): string => `vec2( ${p.x.toFixed(2)}, ${p.z.toFixed(2)} )`;
  const parts = RIVER.slice(1).map((b, i) => `d = min( d, toLine( p, ${v(RIVER[i]!)}, ${v(b)} ) );`);
  return `float toLine( vec2 p, vec2 a, vec2 b ) { vec2 ab = b - a; return length( p - a - ab * clamp( dot( p - a, ab ) / dot( ab, ab ), 0.0, 1.0 ) ); }
bool underWater( vec2 p ) {
	float d = 1e6;
	${parts.join("\n\t")}
	return d < ${RIVER_HALF.toFixed(2)} || length( ( p - ${v(LAKE)} ) / vec2( ${LAKE.rx.toFixed(2)}, ${LAKE.rz.toFixed(2)} ) ) < 1.0;
}`;
}

const TOON_PARS = `
varying vec3 vViewPosition;
varying vec3 vAt;
uniform vec4 press;
uniform vec3 shade;
#ifdef CITY
uniform vec4 peephole;
varying float vGlow;
#endif
#ifdef BAKED
varying vec3 vShine;
varying vec4 vTint;
#endif
float inked = 0.0, printed = 0.0; // ink in this pixel; is it inside a dotted area?
struct ToonMaterial { vec3 diffuseColor; };

// How much of this pixel the ink covers; dark = the share of the surface that has to be covered (0-1)
float raster( float dark ) {
	// dots lie in the plane of the face: two of the object's three axes
	vec3 px = dFdx( vAt ), py = dFdy( vAt ), n = abs( cross( px, py ) );
	if ( dark < 0.01 ) return 0.0;
	printed = 1.0;
	vec2 q = vAt.xy, a = px.xy, b = py.xy;
	if ( n.y >= n.x && n.y >= n.z ) { q = vAt.xz; a = px.xz; b = py.xz; }
	else if ( n.x >= n.z ) { q = vAt.zy; a = px.zy; b = py.zy; }
	// The grid follows the size of a pixel on the surface. Each step keeps half of the dots, the ones on the diagonals:
	// the same grid, turned by 45 degrees and sparser by the square root of 2. t = progress towards the next step
	float level = 2.0 * log2( press.x * sqrt( abs( a.x * b.y - a.y * b.x ) ) + 1e-9 ), whole = floor( level ), t = level - whole;
	float turn = 0.7853982 * mod( whole + 1.0, 8.0 );
	mat2 grid = 3.1415927 * exp2( - 0.5 * whole ) * mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) );
	q = grid * q; a = grid * a; b = grid * b;
	// a relief with its peaks on the grid; paper shows only above a threshold, chosen to leave exactly the right share bare
	vec2 c = cos( q ), s = sin( q ), slope = - s * mix( 2.0 * c, c.yx, t );
	float relief = mix( dot( c, c ) - 1.0, c.x * c.y, t ), less = min( dark, 1.0 - dark );
	float edge = ( 1.0 - less * ( 3.14159 - 2.283 * less ) ) * ( dark > 0.5 ? 1.0 : - 1.0 );
	float w = 0.75 * length( vec2( dot( slope, a ), dot( slope, b ) ) ) + 1e-3;
	float dots = 1.0 - smoothstep( edge - w, edge + w, relief );
	// far away, or on a face seen almost edge-on, dots would shimmer: only their tone stays
	float blend = max( smoothstep( 1.2, 2.6, max( length( a ), length( b ) ) ), smoothstep( press.y, press.z, vViewPosition.z ) );
	return mix( dots, dark, blend );
}

#ifdef PAPER_GRID
${riverGlsl()}
// The hills, drawn like on a map: a thin line for every metre and a half of climb
float contour() {
	float level = groundAt( vAt.xz ) / 1.5, w = max( fwidth( level ), 1e-4 );
	return level < 0.02 ? 0.0 : 1.0 - smoothstep( 0.7, 1.7, abs( fract( level + 0.5 ) - 0.5 ) / w );
}
// Small dots pressed into the ground, two metres apart, in staggered rows; they fade where they would shimmer
float paving() {
	float row = floor( vAt.z * 0.5 ), px = length( fwidth( vAt.xz ) );
	vec2 d = fract( vec2( vAt.x * 0.5 + 0.5 * mod( row, 2.0 ), vAt.z * 0.5 ) ) - 0.5;
	return ( 1.0 - smoothstep( 0.08 - px * 0.6, 0.08 + px * 0.6, length( d ) * 2.0 ) ) * ( 1.0 - smoothstep( 0.05, 0.16, px ) );
}
#endif

void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	#if NUM_DIR_LIGHTS > 0
		// three flat tones on the lit side, by how squarely the sun hits it; the rest is up to the ink
		float facing = dot( geometryNormal, directLight.direction );
		vec3 sun = directionalLights[ 0 ].color;
		float tone = 0.78 + 0.11 * smoothstep( 0.39, 0.41, facing ) + 0.11 * smoothstep( 0.69, 0.71, facing );
		reflectedLight.directDiffuse += tone * sun * BRDF_Lambert( material.diffuseColor );
		float dark = 1.0 - directLight.color.g / max( sun.g, 1e-4 ) * smoothstep( - 0.05, 0.3, facing );
		#ifdef FLAT_INK
			inked = 0.5 * smoothstep( 0.3, 0.7, dark );
		#else
			inked = max( raster( 0.9 * dark ), 0.45 * dark * dark ); // in full shadow, the paper between dots darkens too
		#endif
	#else
		reflectedLight.directDiffuse += getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color * BRDF_Lambert( material.diffuseColor );
	#endif
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct RE_Direct_Toon
#define RE_IndirectDiffuse RE_IndirectDiffuse_Toon
`;

let installed = false;

/** Has to run before the first toon material is compiled. */
export function inkShaders(): void {
  if (installed) return;
  installed = true;
  raiseTheGround();
  const toon = THREE.ShaderLib.toon as { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };
  const swap = (key: "vertexShader" | "fragmentShader", from: string, to: string): void => {
    if (!toon[key].includes(from)) throw new Error(`Three.js changed: "${from}" is gone from the toon shader`);
    toon[key] = toon[key].replace(from, to);
  };
  toon.uniforms.press = { value: press };
  toon.uniforms.shade = { value: shade };
  toon.uniforms.peephole = { value: peephole };
  // the place on the object, at its real size: this is what keeps the dots on it while it moves or turns
  swap(
    "vertexShader",
    "void main() {",
    `varying vec3 vAt;
#ifdef CITY
attribute float glow;
varying float vGlow;
#endif
#ifdef BAKED
attribute vec3 shine;
varying vec3 vShine;
varying vec4 vTint;
#ifdef USE_INSTANCING
attribute float coat;
attribute vec4 tint;
#endif
#endif
void main() {
#ifdef CITY
	vGlow = glow;
#endif
#ifdef BAKED
	vShine = shine;
	vTint = vec4( 0.0 );
	#ifdef USE_INSTANCING
		vTint = vec4( tint.rgb, tint.a * coat );
	#endif
#endif`,
  );
  // a coat takes the colour of what happens to its owner: up to 1 it still has light and shadow, at 2 it is flat
  swap("fragmentShader", "#include <color_fragment>", "#include <color_fragment>\n#ifdef BAKED\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, vTint.rgb, min( vTint.a, 1.0 ) );\n#endif\n#ifdef RED_INK\n\tfloat pale = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );\n\tdiffuseColor.rgb = pale > 0.5 ? vec3( 1.0 ) : pale > 0.035 ? vec3( 1.0, 0.07, 0.03 ) : vec3( 0.01, 0.01, 0.06 );\n#endif");
  // houses open a round window where they would hide the player; the river is cut out of the ground
  swap(
    "fragmentShader",
    "#include <clipping_planes_fragment>",
    `#ifdef CITY
		vec2 off = gl_FragCoord.xy - peephole.xy;
		if ( vViewPosition.z < peephole.w && dot( off, off ) < peephole.z * peephole.z ) discard;
	#endif
	#ifdef RIVERBED
		if ( underWater( vAt.xz ) ) discard;
	#endif
	#include <clipping_planes_fragment>`,
  );
  swap(
    "vertexShader",
    "#include <project_vertex>",
    `#include <project_vertex>
	#ifdef PAPER_GRID
		vAt = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
	#else
		vAt = position * vec3( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ), length( modelMatrix[ 2 ].xyz ) );
	#endif`,
  );
  swap("fragmentShader", "#include <lights_toon_pars_fragment>", TOON_PARS);
  swap(
    "fragmentShader",
    "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;",
    `#ifdef PAPER_GRID
		inked = max( inked, max( 0.42 * paving(), 0.4 * contour() ) );
	#endif
	vec3 outgoingLight = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * mix( vec3( 1.0 ), shade, inked ) + totalEmissiveRadiance;
	#ifdef CITY
		outgoingLight = mix( outgoingLight, diffuseColor.rgb, vGlow );
	#endif
	#ifdef BAKED
		outgoingLight = mix( outgoingLight + vShine, vTint.rgb, clamp( vTint.a - 1.0, 0.0, 1.0 ) );
	#endif`,
  );
  // a sign for InkPass: these pixels are dots, already smooth
  swap("fragmentShader", "#include <opaque_fragment>", "#include <opaque_fragment>\n#ifdef OPAQUE\n\tgl_FragColor.a = 1.0 - 0.02 * printed;\n#endif");
}

/** The sky: from the paper at the horizon to the ink above, through dots that grow and stick to the dome. */
export function createInkSky(): { mesh: THREE.Mesh; top: THREE.Color; bottom: THREE.Color } {
  const top = new THREE.Color();
  const bottom = new THREE.Color();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { top: { value: top }, bottom: { value: bottom }, press: { value: press } },
    vertexShader: `
      varying vec3 at;
      void main() {
        at = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: `
      uniform vec3 top, bottom; uniform vec4 press; varying vec3 at;
      const float AROUND = 6.2831853 / 204.0, ROW = AROUND * 0.5; // 204 dots in a row, rows staggered
      float to( vec2 a, float row, float wide ) {
        float shift = 0.5 * mod( row, 2.0 ), x = a.x / AROUND - shift;
        return length( vec2( ( x - floor( x + 0.5 ) ) * AROUND * wide, a.y - row * ROW ) );
      }
      void main() {
        vec3 n = normalize( at );
        vec2 a = vec2( atan( n.z, n.x ), asin( n.y ) );
        float tone = smoothstep( -0.02, 0.6, n.y ), row = floor( a.y / ROW ), wide = sqrt( max( 0.0, 1.0 - n.y * n.y ) );
        float w = 0.75 * length( vec2( dFdx( a.y ), dFdy( a.y ) ) ), r = 0.74 * 1.4142 * ROW * sqrt( tone );
        tone = 1.0 - smoothstep( r - w, r + w, min( to( a, row, wide ), to( a, row + 1.0, wide ) ) );
        gl_FragColor = vec4( mix( bottom, top, tone ), 0.98 ); // like the materials: dots, already smooth
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 16), mat);
  mesh.renderOrder = -1;
  return { mesh, top, bottom };
}

const PAGE = `
  uniform sampler2D page; uniform highp sampler2D depth;
  uniform vec2 pixel; uniform vec3 ink, paper, red; uniform float wide, stamp;
  varying vec2 at;
  // how close the thing seen is: 1 / distance. On any flat surface it grows evenly across the screen, so two opposite
  // neighbours minus twice the middle make zero; anywhere else, the depth breaks there
  float near( vec2 o ) { return 1.0 - texture2D( depth, at + o * pixel ).x; }
  float cut( float c, vec2 o ) {
    float a = near( o ), b = near( - o );
    return smoothstep( 0.04, 0.09, abs( a + b - 2.0 * c ) / max( max( a, b ), c ) );
  }
  // edges without an outline (doors, steps, the foot of a wall), smoothed along their length (Timothy Lottes' FXAA idea)
  float light( vec2 o ) { return dot( texture2D( page, at + o * pixel ).rgb, vec3( 0.3, 0.59, 0.11 ) ); }
  vec3 smoothed( vec3 color ) {
    float nw = light( vec2( - 1.0, 1.0 ) ), ne = light( vec2( 1.0, 1.0 ) ), sw = light( vec2( - 1.0, - 1.0 ) ), se = light( vec2( 1.0, - 1.0 ) );
    float mid = dot( color, vec3( 0.3, 0.59, 0.11 ) ), low = min( mid, min( min( nw, ne ), min( sw, se ) ) ), high = max( mid, max( max( nw, ne ), max( sw, se ) ) );
    if ( high - low < 0.06 ) return color;
    vec2 along = vec2( sw + se - nw - ne, nw + sw - ne - se );
    along *= pixel * min( 4.0 / max( abs( along.x ), abs( along.y ) ), 1.0 / ( min( abs( along.x ), abs( along.y ) ) + 0.03 ) );
    vec3 close = 0.5 * ( texture2D( page, at - along * 0.1667 ).rgb + texture2D( page, at + along * 0.1667 ).rgb );
    vec3 far = 0.5 * close + 0.25 * ( texture2D( page, at - along * 0.5 ).rgb + texture2D( page, at + along * 0.5 ).rgb );
    float l = dot( far, vec3( 0.3, 0.59, 0.11 ) );
    return l < low || l > high ? close : far;
  }
  void main() {
    vec4 color = texture2D( page, at );
    if ( color.a > 0.99 ) color.rgb = smoothed( color.rgb ); // not the dots, they would go soft
    if ( stamp > 0.0 ) { // somebody important is down (Impact.print): navy or paper, and what is red stays red
      vec3 two = mix( ink, paper, smoothstep( 0.545, 0.58, dot( color.rgb, vec3( 0.3, 0.59, 0.11 ) ) ) );
      color.rgb = mix( color.rgb, mix( two, red, smoothstep( 0.34, 0.42, color.r - max( color.g, color.b ) ) ), stamp );
    }
    float c = near( vec2( 0.0 ) ), w = wide * ( 1.0 + 0.7 * smoothstep( 0.006, 0.03, c ) ), d = w * 0.7071;
    float line = cut( c, vec2( w, 0.0 ) ) + cut( c, vec2( 0.0, w ) );
    if ( line > 0.0 ) line += cut( c, vec2( d, d ) ) + cut( c, vec2( d, - d ) ); // the diagonals only smooth the edge
    gl_FragColor = vec4( mix( color.rgb, ink, smoothstep( 0.4, 3.2, line ) * color.a ), 1.0 );
  }`;

type XrTarget = THREE.WebGLRenderTarget & { isXRRenderTarget: boolean };

export class InkPass {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly size = new THREE.Vector2();
  private readonly mat: THREE.ShaderMaterial;
  private readonly sheet = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  private target: XrTarget | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
      fragmentShader: PAGE,
      uniforms: {
        page: { value: null },
        depth: { value: null },
        pixel: { value: new THREE.Vector2() },
        ink: { value: new THREE.Color(INK.navy).convertLinearToSRGB() },
        paper: { value: new THREE.Color(INK.paper).convertLinearToSRGB() },
        red: { value: new THREE.Color(INK.red).convertLinearToSRGB() },
        wide: { value: 1 },
        stamp: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.sheet.add(quad);
    // what is see-through (smoke, labels, glass) also covers the outline behind it: alpha keeps how much of it still shows
    const gl = renderer.getContext();
    const blend = gl.blendFuncSeparate.bind(gl);
    gl.blendFuncSeparate = (a, b, c, d) =>
      a === gl.SRC_ALPHA && b === gl.ONE_MINUS_SRC_ALPHA && c === gl.ONE && d === b ? blend(a, b, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA) : blend(a, b, c, d);
  }

  /** The ink that fills shadows, a different one for each stage. */
  setShade(color: string): void {
    new THREE.Color(color).toArray(shade);
  }

  /** 0 to 1: how much of the page is printed in two inks. */
  set stamp(much: number) {
    this.mat.uniforms.stamp!.value = much;
  }

  private resize(w: number, h: number): void {
    this.target?.dispose();
    this.target?.depthTexture?.dispose();
    // written exactly like the screen (colours already corrected), so materials and blending come out the same
    this.target = new THREE.WebGLRenderTarget(w, h, {
      internalFormat: "RGBA8",
      colorSpace: THREE.SRGBColorSpace,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    }) as XrTarget;
    this.target.isXRRenderTarget = true;
    const u = this.mat.uniforms;
    u.page!.value = this.target.texture;
    u.depth!.value = this.target.depthTexture;
    (u.pixel!.value as THREE.Vector2).set(1 / w, 1 / h);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    const { x: w, y: h } = this.renderer.getDrawingBufferSize(this.size);
    if (this.target?.width !== w || this.target.height !== h) this.resize(w, h);
    const k = Math.max(0.75, h / 900);
    this.mat.uniforms.wide!.value = 1.2 * k;
    press[0] = CELL * k;
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.sheet, this.cam);
  }
}
