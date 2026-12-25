import { type Color, type DataTexture, type IUniform, MeshStandardMaterial, type MeshStandardMaterialParameters, Vector4 } from "three";
import { type Conditions, DRY_LEAN, PUDDLES } from "../../sim/surfaces";
import type { Look } from "./look";
import { LAMP_POOLS_GLSL, lampPools } from "./lampPools";
import { mirror, MIRROR_GLSL } from "./mirror";
import { type Area, noiseTextures, noPuddles, puddleTexture } from "./textures";
import { TRAILS_GLSL, type TrailUniforms } from "./trails";

/** Uniforms that every surface in the world reads. One set per session, passed around by reference. */
export interface WorldUniforms {
  readonly [name: string]: IUniform;
  readonly uTime: IUniform<number>;
  readonly uShades: IUniform<DataTexture>;
  readonly uSlopes: IUniform<DataTexture>;
  readonly uPuddles: IUniform<DataTexture>;
  readonly uPuddleArea: IUniform<Vector4>;
  /** Sky seen in puddles. */
  readonly uSkyTop: IUniform<Color>;
  readonly uSkyHorizon: IUniform<Color>;
  readonly uRoadTint: IUniform<Color>;
}

export interface SurfaceContext {
  readonly uniforms: WorldUniforms;
  readonly conditions: Conditions;
}

export function worldUniforms(area: Area, conditions: Conditions, look: Look, trails: TrailUniforms): WorldUniforms {
  const { shades, slopes } = noiseTextures();
  const wet = conditions.weather === "rain" || conditions.weather === "snow";
  return {
    uTime: { value: 0 },
    uShades: { value: shades },
    uSlopes: { value: slopes },
    uPuddles: { value: wet ? puddleTexture(area) : noPuddles() },
    uPuddleArea: { value: new Vector4(area.x, area.z, 1 / area.width, 1 / area.depth) },
    uSkyTop: { value: look.skyTop },
    uSkyHorizon: { value: look.skyHorizon },
    uRoadTint: { value: look.roadTint },
    ...mirror,
    ...lampPools,
    ...trails,
  };
}

const VARYINGS = /* glsl */ `
  varying vec4 vA;
  varying vec4 vB;
  varying vec3 vWorld;
  varying vec3 vUpward;
`;

const COMMON = /* glsl */ `
  ${VARYINGS}
  uniform float uTime;
  uniform sampler2D uShades;
  uniform sampler2D uSlopes;
  uniform sampler2D uPuddles;
  uniform vec4 uPuddleArea;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyHorizon;
  uniform vec3 uRoadTint;

  struct Surface {
    vec3 colour;
    float rough;
    /** Added to the normal, in world space. */
    vec3 tilt;
    /** Light given off, or a mirror image too strong for the lighting model to give. */
    vec3 glow;
    float alpha;
  };

  /** Multiplies the shine on a surface. */
  vec3 glint = vec3(1.0);

  /** As in sim/surfaces.ts: water runs off a slope. */
  float runOff(float up) {
    float lean = clamp((1.0 - up) / ${DRY_LEAN}, 0.0, 1.0);
    return lean * lean * 0.5;
  }
  ${MIRROR_GLSL}
  ${LAMP_POOLS_GLSL}
  ${TRAILS_GLSL}

  /** r soft cloud, g fine grain, b distance to cell borders, a large blotches */
  vec4 shades(vec2 p) { return texture2D(uShades, p); }
  /** Turned, so two layers of the same texture never line up. */
  vec2 turned(vec2 p) { return vec2(p.x * 0.788 - p.y * 0.616, p.x * 0.616 + p.y * 0.788); }
  vec2 cloudSlope(vec2 p) { return texture2D(uSlopes, p).rg * 2.0 - 1.0; }
  vec2 grainSlope(vec2 p) { return texture2D(uSlopes, p).ba * 2.0 - 1.0; }
  float hash1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  /** 1 within halfWidth of zero, with an edge one pixel soft. */
  float band(float x, float halfWidth) {
    float soft = max(fwidth(x), 1e-4);
    return clamp((halfWidth - abs(x)) / soft + 0.5, 0.0, 1.0);
  }

  /** Same edge as puddleDepth() in sim/surfaces.ts. */
  float puddleAt(vec2 p) {
    float n = texture2D(uPuddles, (p - uPuddleArea.xy) * uPuddleArea.zw).r * 0.3 + 0.5;
    return clamp((n - ${PUDDLES.from} - runOff(vUpward.y)) / ${PUDDLES.rise}, 0.0, 1.0);
  }

  /** Rings from raindrops, as a slope. */
  vec2 rainRings(vec2 p, float size) {
    vec2 q = p / size;
    vec2 cell = floor(q);
    float seed = hash2(cell);
    float age = fract(uTime * (0.9 + seed * 0.6) + seed * 7.0);
    float beat = floor(uTime * (0.9 + seed * 0.6) + seed * 7.0);
    vec2 centre = vec2(hash2(cell + beat * 1.7 + 3.1), hash2(cell - beat * 2.3 + 8.4)) * 0.5 + 0.25;
    vec2 away = q - cell - centre;
    float d = length(away);
    float ring = (d - age * 0.24) * 34.0;
    float wave = sin(ring) * exp(-ring * ring * 0.09) * (1.0 - age);
    return away / max(d, 0.02) * wave * smoothstep(0.26, 0.2, d);
  }

  /** The sky in one direction, clouds included. */
  vec3 skyAlong(vec3 bounce) {
    float up = clamp(bounce.y, 0.05, 1.0);
    vec2 overhead = vWorld.xz + bounce.xz / up * 38.0;
    float cloud = shades(overhead / 190.0 + uTime * 0.002).r * 0.65 + shades(turned(overhead) / 71.0).a * 0.35;
    vec3 sky = mix(uSkyHorizon, uSkyTop, pow(up, 0.6));
    return sky * (0.3 + 1.05 * smoothstep(0.3, 0.8, cloud)) * vec3(0.5, 0.56, 0.68);
  }

  /** The way a look bounces off the surface. The slope is added to its normal. */
  vec3 bounceOff(vec3 look, vec2 slope) {
    vec3 bounce = reflect(look, normalize(vUpward + vec3(slope.x, 0.0, slope.y)));
    bounce.y = max(bounce.y, 0.04);
    return normalize(bounce);
  }

  /**
   * Everything around, as seen in something shiny, such as water. The slope is added to the surface's
   * normal, more blur looks at a smaller picture, and 0 looks see the sky only.
   */
  vec3 reflection(vec3 look, vec2 slope, float blur, int looks) {
    vec3 bounce = bounceOff(look, slope);
    // From high up, a true reflection shows the sky and little else. A flatter ray reaches the walls, cars and trees.
    vec3 flatter = normalize(vec3(bounce.x, bounce.y / (1.0 + 2.6 * bounce.y), bounce.z));
    vec4 seen = mirrored(vWorld + vUpward * 0.02, flatter, blur, looks);
    return mix(skyAlong(bounce), seen.rgb, seen.a);
  }
  vec3 reflection(vec3 look, vec2 slope, float blur) { return reflection(look, slope, blur, uMirrorSteps); }

  /** What rain does to a surface, without the reflection. The puddle depth is 0 to 1. Returns the slope of the water. */
  vec2 dampen(inout Surface s, float puddle) {
    float film = smoothstep(0.015, 0.07, puddle);
    // Darkest at the rim, where the water soaks in.
    s.colour *= mix(0.6, 0.4, smoothstep(0.0, 0.02, puddle)) * mix(1.0, 0.72, smoothstep(0.1, 0.7, puddle));
    s.rough = mix(s.rough * 0.55, 0.05, smoothstep(0.0, 0.3, puddle));
    vec2 rings = (rainRings(vWorld.xz, 0.62) + rainRings(turned(vWorld.xz) + 3.3, 0.94)) * mix(0.05, 0.3, puddle);
    s.tilt = mix(s.tilt, vec3(rings.x, 0.0, rings.y), max(film, 0.25));
    return rings;
  }

  /** Rain on a surface, with the world mirrored in it. */
  void soak(inout Surface s, float puddle) {
    vec4 trail = trailAt(vWorld.xz);
    // Tyres sweep the water aside. It closes again behind them.
    puddle *= 1.0 - 0.96 * smoothstep(0.42, 0.85, trail.b);
    vec2 rings = dampen(s, puddle);
    float film = smoothstep(0.015, 0.07, puddle);
    vec3 look = normalize(vWorld - cameraPosition);
    float grazing = pow(1.0 - clamp(dot(-look, vUpward), 0.0, 1.0), 3.0);
    // Stronger than real water: from this high up a true reflection would hardly show.
    float share = mix(0.045 + 0.2 * grazing, 0.58 + 0.4 * grazing, film);
    vec2 slope = rings * 0.5;
    if (film > 0.0) {
      vec2 wave = vec2(trailAt(vWorld.xz + vec2(TRAIL_TEXEL, 0.0)).r, trailAt(vWorld.xz + vec2(0.0, TRAIL_TEXEL)).r) - trail.r;
      slope -= wave * 2.2 * film;
      s.tilt.xz -= wave * 2.0 * film;
      s.colour += uSkyHorizon * smoothstep(0.1, 0.45, length(wave)) * 0.2 * film;
    }
    s.colour *= 1.0 - share;
    // Most of the road is only damp, and shows the sky and the long smears of lamps.
    s.glow += reflection(look, slope, (1.0 - film) * 2.0, film > 0.0 ? uMirrorSteps : 0) * share;
    #ifdef LAMPS
    s.glow += smearedLamps(vWorld, rings.x * 0.05 + (shades(vWorld.xz / 2.1).r - 0.5) * 0.007) * (1.0 - 0.35 * film);
    // What is mirrored was lit already. Lit again, it would show up in the next picture brighter still, and so on until the road is white.
    // The same goes for the shine of the sun and the sky, which no lamp makes any stronger.
    vec3 gain = poolGain(vWorld);
    s.glow /= gain;
    glint /= gain;
    #ifdef TONE_MAPPING
    // On low quality the pools brighten a finished picture. The tone curve has hidden most of the step down by then, so take a larger one.
    glint /= gain;
    #endif
    #endif
  }

  /** Standing water that has frozen over. */
  void freeze(inout Surface s, float puddle) {
    if (puddle <= 0.015) return;
    float film = smoothstep(0.015, 0.1, puddle);
    float cracks = 1.0 - smoothstep(0.0, 0.07, shades((vWorld.xz + (shades(vWorld.xz / 9.0).ra - 0.5) * 3.0) / 57.0).b);
    vec3 ice = mix(vec3(0.15, 0.21, 0.26), vec3(0.36, 0.46, 0.53), shades(vWorld.xz / 9.0).r) + cracks * 0.12;
    float rime = film * (1.0 - smoothstep(0.1, 0.42, puddle));
    s.colour = mix(s.colour, mix(ice, vec3(0.62, 0.7, 0.78), rime), film * 0.88);
    s.rough = mix(s.rough, mix(0.12, 0.7, rime), film);
    s.tilt *= 1.0 - film * 0.8;
    float share = film * (1.0 - rime) * 0.3;
    s.glow += reflection(normalize(vWorld - cameraPosition), cloudSlope(vWorld.xz / 13.0) * 0.02, 1.0, share > 0.01 ? uMirrorSteps : 0) * share;
  }

  /** Soft drifts: white where they face up, blue in the hollows, with crystals that catch the light. */
  void coverInSnow(inout Surface s, float amount) {
    if (amount <= 0.0) return;
    vec4 fine = shades(vWorld.xz / 3.1);
    vec4 wide = shades(vWorld.xz / 19.0);
    vec3 snow = mix(vec3(0.34, 0.42, 0.56), vec3(0.68, 0.705, 0.74), clamp(0.12 + fine.r * 0.38 + wide.a * 0.5, 0.0, 1.0));
    s.colour = mix(s.colour, snow, amount);
    s.rough = mix(s.rough, 0.86, amount);
    vec2 soft = cloudSlope(vWorld.xz / 9.3) * 0.2 + cloudSlope(turned(vWorld.xz) / 3.7) * 0.1;
    s.tilt = mix(s.tilt, vec3(soft.x, 0.0, soft.y), amount);
    float sparkle = step(0.9, shades(vWorld.xz / 1.3).g) * step(0.86, shades(turned(vWorld.xz) / 1.9 + cameraPosition.xz * 0.005).g);
    s.glow = s.glow * (1.0 - amount) + sparkle * step(0.6, amount) * uSkyHorizon * 0.5;
  }

  /** Ruts that cars have carved into lying snow, down to what is under it. */
  void carve(inout Surface s, vec3 under) {
    #ifndef RAIN
    vec4 trail = trailAt(vWorld.xz);
    if (trail.r + trail.g < 0.002) return;
    float crumbs = shades(vWorld.xz / 1.7).r;
    vec4 east = trailAt(vWorld.xz + vec2(TRAIL_TEXEL * 1.5, 0.0));
    vec4 south = trailAt(vWorld.xz + vec2(0.0, TRAIL_TEXEL * 1.5));
    float lip = trail.g * (1.0 - trail.r);
    float height = lip * 0.6 - trail.r;
    vec2 slope = vec2(east.g * (1.0 - east.r) * 0.6 - east.r, south.g * (1.0 - south.r) * 0.6 - south.r) - height;
    s.colour = mix(s.colour, vec3(0.72, 0.755, 0.8), lip * 0.75);
    s.colour = mix(s.colour, under * (0.75 + 0.5 * crumbs), smoothstep(0.2, 0.85, trail.r + (crumbs - 0.5) * 0.35) * 0.88);
    s.tilt.xz -= slope * 1.2;
    s.glow *= 1.0 - trail.r;
    #endif
  }
`;

export interface SurfaceRecipe {
  /** Unique per shader. Materials with the same name share one program. */
  readonly name: string;
  /** Extra GLSL functions and names for the vertex data. */
  readonly functions?: string;
  /** GLSL that fills in the Surface called `s`. `vWorld`, `vUpward`, `vA` and `vB` are available. */
  readonly surface: string;
  readonly uniforms?: Readonly<Record<string, IUniform>>;
  readonly settings?: MeshStandardMaterialParameters;
}

/**
 * A lit material whose look is computed from world position and vertex data. Rain, snow and
 * lamplight are set as RAIN, SNOW and LAMPS defines, so a dry day pays nothing for them.
 */
export function surfaceMaterial(context: SurfaceContext, recipe: SurfaceRecipe): MeshStandardMaterial {
  const material = new MeshStandardMaterial(recipe.settings);
  const { weather, time } = context.conditions;
  material.defines = {
    ...material.defines,
    ...(weather === "rain" ? { RAIN: "" } : {}),
    ...(weather === "snow" ? { SNOW: "" } : {}),
    ...(time === "day" ? {} : { LAMPS: "" }),
  };
  material.customProgramCacheKey = () => `world:${recipe.name}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, context.uniforms, recipe.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec4 dataA;\nattribute vec4 dataB;\n${VARYINGS}`)
      .replace(
        "#include <fog_vertex>",
        /* glsl */ `#include <fog_vertex>
        vA = dataA;
        vB = dataB;
        mat4 toWorld = modelMatrix;
        #ifdef USE_INSTANCING
          toWorld = modelMatrix * instanceMatrix;
        #endif
        vWorld = (toWorld * vec4(transformed, 1.0)).xyz;
        vUpward = normalize(mat3(toWorld) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${COMMON}\n${recipe.functions ?? ""}`)
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        Surface s = Surface(diffuseColor.rgb, 0.9, vec3(0.0), vec3(0.0), 1.0);
        {
          ${recipe.surface}
        }
        diffuseColor = vec4(s.colour, s.alpha);`,
      )
      // Recipes use vColor themselves.
      .replace("#include <color_fragment>", "")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = s.rough;")
      .replace("#include <normal_fragment_maps>", "normal = normalize(normal + (viewMatrix * vec4(s.tilt, 0.0)).xyz);")
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directSpecular *= glint;\nreflectedLight.indirectSpecular *= glint;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += s.glow;");
  };
  return material;
}

/** Collects what has to be freed when a session ends. */
export class Trash {
  private readonly items: { dispose(): void }[] = [];

  keep<T extends { dispose(): void }>(item: T): T {
    this.items.push(item);
    return item;
  }

  empty(): void {
    for (const item of this.items) item.dispose();
    this.items.length = 0;
  }
}
