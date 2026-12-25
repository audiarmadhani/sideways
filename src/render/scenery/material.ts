import { Color, DoubleSide, MeshDepthMaterial, MeshStandardMaterial, type Texture, Vector3, Vector4, type WebGLProgramParametersWithUniforms } from "three";
import type { ThemeName } from "../../sim/track/definition";
import type { Conditions } from "../../sim/surfaces";
import { lampPools, POOLS } from "../world/lampPools";
import { WIND, type WindUniforms, windUniforms } from "./wind";

/** Values every scenery material reads. Changing one here changes them all. */
export interface Shared extends WindUniforms {
  /** 0 bare, 1 buried. */
  readonly uSnow: { value: number };
  /** 0 by day, 1 at night: how strongly lamps and windows glow. */
  readonly uLamps: { value: number };
  /** The nearest pools of lamplight: centre and radius. A radius of 0 is off. */
  readonly uPools: { value: Vector4[] };
  readonly uFocus: { value: Vector3 };
  /** Two points along the road the player is about to drive. */
  readonly uAhead: { value: Vector3[] };
  readonly uEye: { value: Vector3 };
}

export function createShared(theme: ThemeName, conditions: Conditions): Shared {
  const { weather, time } = conditions;
  const snow = theme === "alpine" ? (weather === "snow" ? 1 : 0.8) : weather === "snow" ? 0.7 : 0;
  // Snow in the last of the sun is bright enough already.
  const lamps = time === "night" ? 1 : time === "sunset" ? (snow > 0 ? 0.35 : 0.6) : weather === "fog" ? 0.35 : 0;
  // The ground reads these too.
  lampPools.uPoolStrength.value = lamps ** 2;
  return {
    ...windUniforms(conditions),
    uSnow: { value: snow },
    uLamps: { value: lamps },
    uPools: lampPools.uPools,
    uFocus: { value: new Vector3() },
    uAhead: { value: [new Vector3(), new Vector3()] },
    uEye: { value: new Vector3(0, 1e4, 0) },
  };
}

const SIGHT = /* glsl */ `
uniform vec3 uFocus;
uniform vec3 uEye;
uniform vec3 uAhead[2];

float toSegment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  return length(p - a - ab * clamp(dot(p - a, ab) / max(dot(ab, ab), 0.01), 0.0, 1.0));
}

/** 1 where something at p, this wide, would cover the car or the road just ahead of it. */
float covers(vec3 p, float wide) {
  float ground = uFocus.y + 0.5;
  float drop = uEye.y - p.y;
  if (p.y < ground + 0.4 || drop < 0.3) return 0.0;
  // Where the line of sight through p comes down on the road.
  float stretch = (uEye.y - ground) / drop;
  vec2 hit = uEye.xz + (p.xz - uEye.xz) * stretch;
  float off = min(toSegment(hit, uFocus.xz, uAhead[0].xz), toSegment(hit, uAhead[0].xz, uAhead[1].xz));
  return 1.0 - smoothstep(2.3, 3.5, off - wide * stretch);
}
`;

const VERTEX_HEAD = /* glsl */ `
attribute vec3 trait;
/** The thing this vertex belongs to: middle x and z, half its width, and the height of its top. Half width 0 is none. */
attribute vec4 bulk;
uniform float uReach;
uniform float uSupple;
uniform float uLamps;
uniform vec4 uPools[${POOLS}];
varying vec3 vSpot;
varying float vGlow;
varying float vHold;
varying float vLamplit;
varying float vThin;
varying float vGone;
${WIND}
${SIGHT}

/** Things fade out as one, or a crown close to the camera becomes a sheet of dots. */
float goneWhole(vec3 crown, float girth) {
  float base = min(uFocus.y, crown.y - 1.0);
  float gone = 0.0;
  for (int i = 0; i < 5; i++) gone = max(gone, covers(vec3(crown.x, mix(base, crown.y, 0.18 + float(i) * 0.195), crown.z), girth * 0.6));
  vec3 nearest = vec3(crown.x, clamp(uEye.y, base, crown.y), crown.z);
  float close = (distance(nearest, uEye) - girth * 0.6) / distance(uEye, uFocus);
  return max(gone, 1.0 - smoothstep(0.26, 0.32, close));
}

/** Light from the street lamps, brightest in the middle of each pool. */
float lamplightAt(vec3 p) {
  float sum = 0.0;
  for (int i = 0; i < ${POOLS}; i++) {
    vec4 pool = uPools[i];
    if (pool.w <= 0.0) break;
    vec3 off = (p - pool.xyz) * vec3(1.0, 0.75, 1.0) / (pool.w * 1.15);
    float k = dot(off, off);
    float near = max(0.0, 1.0 - k);
    sum += near * near / (1.0 + 3.0 * k);
  }
  return sum;
}

/** The sway of a whole tree: stiff at the foot, loose at the top. */
vec3 treeSway(float gust, vec3 foot, float tall, float height) {
  float k = clamp(height / tall, 0.0, 1.1);
  float beat = uTime * 9.0 / (tall + 3.0) + dot(foot.xz, vec2(0.13, 0.09));
  vec2 lean = DOWNWIND * (gust * 0.8 + sin(beat * 1.5) * (0.22 + 0.4 * gust)) + CROSSWIND * sin(beat * 1.1 + 2.0) * (0.12 + 0.25 * gust);
  lean *= k * k * tall * uSupple * uWind;
  return vec3(lean.x, -0.5 * dot(lean, lean) / tall, lean.y);
}
`;

/** Replaces three's own chunk: the same sums, with wind and distance shrinking in between. */
const VERTEX_PLACE = /* glsl */ `
vec4 spot = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  if (uReach > 0.0) spot.xyz *= 1.0 - smoothstep(uReach * 0.72, uReach, distance(instanceMatrix[3].xz, uFocus.xz));
  spot = instanceMatrix * spot;
#endif
spot = modelMatrix * spot;
vec4 crown = vec4(bulk.x, bulk.w, bulk.y, 1.0);
float girth = bulk.z;
#ifdef USE_INSTANCING
  crown = instanceMatrix * crown;
  girth *= length(instanceMatrix[0].xyz);
#endif
SCENERY_MOVE
SCENERY_FADE
SCENERY_BLOW
vSpot = spot.xyz;
vec4 mvPosition = viewMatrix * spot;
gl_Position = projectionMatrix * mvPosition;
`;

/** What only the picture needs. Shadows go without. */
const VERTEX_FADE = /* glsl */ `
vGone = girth > 0.0 ? goneWhole(crown.xyz, girth) : -1.0;
vLamplit = uLamps > 0.0 ? lamplightAt(spot.xyz) : 0.0;
`;

const VERTEX_BLOW = /* glsl */ `
bool tree = uSupple > 0.0 && girth > 0.0;
if (tree || trait.x > 0.0) {
  // A tree feels one gust at a time, or the wind would tear its crown apart.
  float gust = gustAt(tree ? crown.xz : spot.xz);
  vec3 still = spot.xyz;
  float give = trait.x;
#ifdef USE_INSTANCING
  give *= length(instanceMatrix[0].xyz);
#endif
  if (give > 0.0) {
    spot.xyz += blownBy(gust, still, give);
    vec4 wake = wakeAt(still);
    spot.xyz += wake.xyz * give;
#ifdef USE_INSTANCING
    if (uReach > 0.0) spot.y = mix(spot.y, min(spot.y, instanceMatrix[3].y + 0.06), wake.w * 0.9);
#endif
  }
#ifdef USE_INSTANCING
  if (tree) spot.xyz += treeSway(gust, instanceMatrix[3].xyz, crown.y - instanceMatrix[3].y, still.y - instanceMatrix[3].y);
#endif
#ifdef USE_COLOR
  // Bent grass shows its pale side, and the gust runs over a field as a wave of light.
  if (uReach > 0.0) vColor.rgb *= 1.0 + (gust * 0.42 - 0.12) * min(1.0, trait.x * 5.0) * min(1.2, uWind);
#endif
}
`;

const VERTEX_COLOUR = /* glsl */ `
vColor = vec4(color, 1.0);
#ifdef USE_INSTANCING_COLOR
  // Leaves in the shade are deeper in colour, not just darker.
  vec3 dye = pow(instanceColor.rgb, vec3(1.0 + clamp(0.9 - color.g, 0.0, 0.7) * 0.35));
  vColor.rgb *= mix(vec3(1.0), dye, trait.y);
#endif
vGlow = trait.z;
vThin = trait.y * step(0.001, trait.x);
vHold = trait.y * step(0.001, trait.x) * (color.g - 1.0);
SCENERY_COLOUR
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float uSnow;
uniform float uLamps;
varying vec3 vSpot;
varying float vGlow;
/** How badly snow sticks: below 0 deep inside foliage. */
varying float vHold;
varying float vLamplit;
/** 1 for leaves, which let light through. */
varying float vThin;
/** How far the whole thing has faded, or -1 if it fades bit by bit. */
varying float vGone;
${SIGHT}
`;

const FRAGMENT_FADE = /* glsl */ `
float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
if ((vGone < 0.0 ? covers(vSpot, 0.0) * 0.94 : vGone * 1.01) > grain) discard;
`;

const FRAGMENT_LAMPS = /* glsl */ `
totalEmissiveRadiance += vColor.rgb * vGlow * uLamps;
float facingLamp = 0.75 + 0.45 * inverseTransformDirection(normal, viewMatrix).y;
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.75, 0.5) * vLamplit * uLamps * uLamps * facingLamp;
`;

const FRAGMENT_THROUGH = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
  // The sun is the last light three adds, so directLight still holds it, shadow and all.
  float behind = max(0.0, 0.25 - dot(geometryNormal, directLight.direction)) * 0.5;
  float towards = pow(max(0.0, -dot(geometryViewDir, directLight.direction)), 3.0);
  reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * vec3(1.15, 1.05, 0.6) * RECIPROCAL_PI * vThin * (behind + towards * 1.3);
#endif
`;

const FRAGMENT_SNOW = /* glsl */ `
if (uSnow > 0.0) {
  float upness = inverseTransformDirection(normalize(vNormal), viewMatrix).y;
  float patchy = sin(vSpot.x * 2.3 + sin(vSpot.z * 1.9)) * sin(vSpot.z * 2.7 + sin(vSpot.y * 3.1)) * 0.16;
  float cover = smoothstep(1.12 - uSnow * 0.75, 1.3 - uSnow * 0.75, upness + patchy + min(vHold, 0.12) * 1.1);
  // Blue where the lump of snow curves away at its rim, and a dark line under it, which is what makes it look thick.
  vec3 lump = mix(vec3(0.42, 0.52, 0.7), vec3(0.78, 0.82, 0.88), smoothstep(0.45, 1.0, cover));
  float beneath = smoothstep(0.0, 0.12, cover) * smoothstep(0.4, 0.12, cover);
  float bare = step(vGlow, 0.01);
  diffuseColor.rgb = mix(diffuseColor.rgb, lump, smoothstep(0.2, 0.5, cover) * 0.96 * bare) * (1.0 - 0.45 * beneath * bare);
}
`;

export interface Finish {
  /** Instances shrink to nothing at this distance from the player. Leave out for scenery that stays. */
  readonly reach?: number;
  /** Trees bend from the root: how far the top moves in a full gust, as a share of the height. */
  readonly supple?: number;
  /** Extra vertex code: declarations, moving the world position `spot`, and colouring `vColor`. The wind leaves these alone. */
  readonly pose?: { readonly name: string; readonly head: string; readonly bend: string; readonly move: string; readonly colour: string };
  /** A picture for signs, lit from within after dark. */
  readonly map?: Texture;
  readonly roughness?: number;
  /** Lies flat on the road, where the pools of lamplight drawn over it brighten it already. */
  readonly flat?: boolean;
}

export interface Dress {
  readonly surface: MeshStandardMaterial;
  /** The same movement, for shadows. */
  readonly shadow: MeshDepthMaterial;
}

export function createDress(shared: Shared, finish: Finish = {}): Dress {
  const { reach = 0, supple = 0, pose, map, roughness = 0.85, flat = false } = finish;
  const key = `scenery-${pose?.name ?? "plain"}`;
  const place = VERTEX_PLACE.replace("SCENERY_MOVE", pose?.move ?? "").replace("SCENERY_BLOW", pose ? "" : VERTEX_BLOW);
  const patchVertex = (shader: WebGLProgramParametersWithUniforms, fade = "") => {
    Object.assign(shader.uniforms, shared, { uReach: { value: reach }, uSupple: { value: supple } }, flat ? { uLamps: { value: 0 } } : {});
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_HEAD}\n${pose?.head ?? ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${pose?.bend ?? ""}`)
      .replace("#include <project_vertex>", place.replace("SCENERY_FADE", fade));
  };

  const surface = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness });
  if (map) {
    surface.map = map;
    surface.emissiveMap = map;
    surface.emissive = new Color("#ffffff");
    surface.emissiveIntensity = shared.uLamps.value * 0.55;
  }
  surface.onBeforeCompile = (shader) => {
    patchVertex(shader, VERTEX_FADE);
    shader.vertexShader = shader.vertexShader
      .replace("#include <color_vertex>", VERTEX_COLOUR.replace("SCENERY_COLOUR", pose?.colour ?? ""))
      // Shadows are looked up where the wind has moved the vertex to.
      .replace("#include <worldpos_vertex>", "vec4 worldPosition = spot;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_HEAD}`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${FRAGMENT_FADE}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FRAGMENT_SNOW}`)
      // Leaves are lit as part of a round crown, so a leaf seen from behind keeps its normal.
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);\nnonPerturbedNormal = normal;")
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${FRAGMENT_THROUGH}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${FRAGMENT_LAMPS}`);
  };
  surface.customProgramCacheKey = () => key;

  const shadow = new MeshDepthMaterial();
  shadow.onBeforeCompile = (shader) => patchVertex(shader);
  shadow.customProgramCacheKey = () => `${key}-shadow`;
  return { surface, shadow };
}
