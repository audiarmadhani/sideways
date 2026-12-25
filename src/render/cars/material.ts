import { type IUniform, MeshStandardMaterial } from "three";
import { createPalette, type Palette, SLOT_INDEX, SLOTS } from "./slots";

export interface CarMaterial {
  readonly material: MeshStandardMaterial;
  /** The same for the wheels, which are instances. A material that serves both has its program looked up again at every change. */
  readonly wheels: MeshStandardMaterial;
  readonly palette: Palette;
  /** 0 to 1: soot and dirt over everything. */
  readonly soot: IUniform<number>;
  /** 0 to 1: how far the glass has cracked. */
  readonly cracks: IUniform<number>;
  /** Extra light on the car itself, so it can be found in the dark. A share of its own colour, so it never glows. */
  readonly fill: IUniform<number>;
}

const VERTEX_HEAD = /* glsl */ `
attribute vec4 surface;
uniform vec3 uColours[${SLOTS.length}];
uniform vec3 uGlows[${SLOTS.length}];
uniform vec3 uFinishes[${SLOTS.length}];
varying vec3 vColour;
varying vec3 vGlow;
varying vec3 vFinish;
varying vec3 vBody;
varying float vScuff;
varying float vIsGlass;
varying float vUp;
`;
const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
int slot = int(surface.x + 0.5);
vColour = uColours[slot];
vGlow = uGlows[slot];
vFinish = uFinishes[slot];
vScuff = surface.y / 255.0;
vIsGlass = slot == ${SLOT_INDEX.glass} ? 1.0 : 0.0;
vBody = position;
vUp = normal.y;
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float uSoot;
uniform float uCracks;
uniform float uFill;
varying vec3 vColour;
varying vec3 vGlow;
varying vec3 vFinish;
varying vec3 vBody;
varying float vScuff;
varying float vIsGlass;
varying float vUp;

float carHash(vec3 p) {
  p = fract(p * 0.3183 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float carNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(carHash(i), carHash(i + vec3(1, 0, 0)), f.x), mix(carHash(i + vec3(0, 1, 0)), carHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(carHash(i + vec3(0, 0, 1)), carHash(i + vec3(1, 0, 1)), f.x), mix(carHash(i + vec3(0, 1, 1)), carHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
/** Lines running out from one stone chip, plus a few rings. */
float cracksAround(vec3 chip, float reach) {
  vec3 d = vBody - chip;
  vec2 p = vec2(d.x + d.z * 0.8, d.y * 1.4 + d.z * 0.25);
  float r = length(p);
  float turn = atan(p.y, p.x) * 1.9099 + carHash(floor(chip * 9.0)) * 3.0 + sin(r * 13.0) * 0.05;
  float ray = abs(fract(turn) - 0.5) * r * 0.55;
  float ring = abs(fract(r * 7.0 + sin(turn * 6.2832) * 0.18) - 0.5) / 7.0;
  float width = 0.0022 + fwidth(r) * 0.5;
  float lines = max(1.0 - smoothstep(0.0, width, ray), 0.4 * (1.0 - smoothstep(0.0, width, ring)) * step(r, reach * 0.4));
  return (lines + (1.0 - smoothstep(0.015, 0.05, r))) * (1.0 - smoothstep(reach * 0.6, reach, r));
}
`;

const FRAGMENT_COLOUR = /* glsl */ `
#include <color_fragment>
vec3 finish = vFinish;
float grime = 0.0;
{
  // Shade towards the sills, as if the ground blocked part of the sky.
  vec3 base = vColour * mix(0.62, 1.0, smoothstep(-0.32, 0.22, vBody.y));
  // Damage dirties the flanks. Roof and bonnet stay mostly clean, because from above they are what tells the cars apart.
  float flank = 1.0 - smoothstep(0.3, 0.8, vUp);
  if (vScuff > 0.004) {
    // Long thin noise along the car, like scrapes along a wall.
    float grain = carNoise(vBody * vec3(34.0, 85.0, 5.0)) * 0.6 + carNoise(vBody * vec3(60.0, 160.0, 17.0)) * 0.4;
    float worn = smoothstep(1.0 - vScuff * 0.95, 1.12 - vScuff * 0.6, grain + vScuff * 0.18);
    base *= 1.0 - 0.2 * vScuff;
    base = mix(base, mix(vec3(0.045), vec3(0.3, 0.29, 0.28), smoothstep(0.55, 0.8, grain)), worn * mix(0.45, 0.75, flank));
    grime = max(grime, vScuff * 0.8);
  }
  if (uSoot > 0.0) {
    // Soot gathers around the engine and thins out towards the tail.
    float cloud = carNoise(vBody * 2.3) * 0.5 + carNoise(vBody * 6.1) * 0.27 + carNoise(vBody * vec3(41.0, 9.0, 41.0)) * 0.23;
    float where = smoothstep(1.9, -1.6, vBody.z) * 0.5 + 0.3;
    float soot = smoothstep(0.55 - uSoot * where, 1.45 - uSoot * where, cloud + 0.12) * min(1.0, uSoot * 1.2);
    base = mix(base, vec3(0.018, 0.016, 0.015), soot * mix(0.24, 0.55, flank));
    grime = max(grime, soot);
  }
  if (vIsGlass > 0.5 && uCracks > 0.0) {
    float reach = 0.25 + uCracks * 0.75;
    float lines = cracksAround(vec3(0.24, 0.66, -0.45), reach)
      + step(0.3, uCracks) * cracksAround(vec3(-0.6, 0.62, 0.15), reach * 0.8)
      + step(0.45, uCracks) * cracksAround(vec3(0.62, 0.68, 0.9), reach * 0.8)
      + step(0.6, uCracks) * cracksAround(vec3(-0.25, 0.7, 1.55), reach);
    base = mix(base, vec3(0.5, 0.56, 0.58), min(1.0, lines) * 0.6);
    grime = max(grime, uCracks * 0.4);
  }
  diffuseColor.rgb = base;
  finish.x = mix(finish.x, 0.95, grime);
  finish.z *= 1.0 - grime;
}
`;

const FRAGMENT_REFLECTION = /* glsl */ `
#include <lights_fragment_end>
#if defined( RE_IndirectDiffuse ) && ! defined( USE_ENVMAP )
{
  // A cheap stand-in for a mirrored sky: ground, bright horizon, darker zenith. It follows the ambient light.
  vec3 mirrored = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
  float sky = mix(0.14, 1.35, smoothstep(-0.04, 0.1, mirrored.y)) * mix(1.0, 0.45, smoothstep(0.1, 0.85, mirrored.y));
  float grazing = pow(1.0 - saturate(dot(normal, geometryViewDir)), 5.0);
  float share = finish.z + (1.0 - finish.z) * grazing * (1.0 - finish.x) * step(0.001, finish.z);
  reflectedLight.indirectSpecular += irradiance * RECIPROCAL_PI * 1.6 * sky * share * mix(vec3(1.0), vColour, finish.y);
}
#endif
if (uFill > 0.0) {
  float facing = saturate(dot(normal, geometryViewDir));
  reflectedLight.indirectDiffuse += uFill * (diffuseColor.rgb * (0.6 + 0.4 * facing) + vec3(0.16, 0.21, 0.32) * pow(1.0 - facing, 3.0));
}
`;

/** Paint, glass, chrome, rubber and lamps in one material, told apart by the `surface` attribute. */
export function createCarMaterial(colour: string): CarMaterial {
  const palette = createPalette(colour);
  const soot = { value: 0 }, cracks = { value: 0 }, fill = { value: 0 };
  const build = () => {
    const material = new MeshStandardMaterial();
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        uColours: { value: palette.colours }, uGlows: { value: palette.glows }, uFinishes: { value: palette.finishes },
        uSoot: soot, uCracks: cracks, uFill: fill,
      });
      shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace("#include <begin_vertex>", VERTEX_BODY);
      shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader
        .replace("#include <color_fragment>", FRAGMENT_COLOUR)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = finish.x;")
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = finish.y;")
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vGlow;")
        .replace("#include <lights_fragment_end>", FRAGMENT_REFLECTION);
    };
    // All cars share one compiled program; only the uniforms differ.
    material.customProgramCacheKey = () => "sideways-car";
    return material;
  };
  return { material: build(), wheels: build(), palette, soot, cracks, fill };
}
