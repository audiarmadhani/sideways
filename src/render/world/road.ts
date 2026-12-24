import { Color, type Material, Mesh, type Object3D, Vector3 } from "three";
import { seeded } from "../../sim/random";
import type { SurfaceName } from "../../sim/surfaces";
import { KERB_HEIGHT } from "../../sim/track/trackLevel";
import { blur, type Track } from "../../sim/track/track";
import type { ThemeName } from "../../sim/track/definition";
import { type Data4, MeshBuilder, sweep } from "./mesh";
import { racingLine } from "./racingLine";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";

interface RoadColours {
  /** Two colours that take turns along the kerb. */
  readonly kerb: readonly [string, string];
  readonly line: string;
  readonly accent: string;
}

/** Rally stages have nothing painted on them: see gravel.ts. */
const COLOURS: Partial<Record<ThemeName, RoadColours>> = {
  coast: { kerb: ["#b81c26", "#e6e2d6"], line: "#dcd9cf", accent: "#e4e1d6" },
  autumn: { kerb: ["#bf4f1c", "#e4d9c2"], line: "#cf7f38", accent: "#e2dac8" },
  alpine: { kerb: ["#2c5690", "#e2e6ea"], line: "#3f6da6", accent: "#2f5a94" },
  docks: { kerb: ["#d3a01c", "#1b1b1c"], line: "#cda02c", accent: "#dedace" },
};

/** Metres along the kerb for one block of colour. */
const KERB_BLOCK = 1.9;

/** Which GLSL paints each kind of road. */
const ROAD_KINDS: Partial<Record<SurfaceName, string>> = { asphalt: "asphalt", concrete: "concrete", packedSnow: "packedSnow", dirt: "dirt" };

/** Road surfaces as GLSL functions. They expect the vertex data from roadGeometry. */
export const ROAD_FUNCTIONS = /* glsl */ `
  #define roadS vA.x
  #define lateral vA.y
  #define halfWidth vA.z
  #define line vA.w
  #define rubberHere vB.x
  #define dirtHere vB.y
  #define dashes vB.z

  /** Where tyres have been: two wheel tracks, wider and darker with every pass. 0 to 1. */
  float wear(float strength) {
    float off = lateral - line;
    float streaks = shades(vec2(roadS / 210.0, off / 7.3)).r * 0.6 + shades(vec2(roadS / 77.0 + off * 0.012, off / 2.9)).a * 0.6;
    float beside = (abs(off) - 0.75) / 0.62;
    float tracks = exp(-beside * beside);
    float swath = exp(-off * off / 11.0);
    return clamp(strength * (0.6 * tracks + 1.25 * swath) * smoothstep(0.12, 0.8, streaks) * 1.35, 0.0, 1.0);
  }

  Surface asphalt() {
    vec2 p = vWorld.xz;
    float blotch = shades(p / 47.0).a;
    float cloud = shades(turned(p) / 13.0).r;
    float grain = shades(p / 6.1).g;
    float grit = shades(turned(p) / 5.3).g;
    vec3 colour = mix(vec3(0.0165, 0.0165, 0.0175), vec3(0.046, 0.0455, 0.046), blotch * 0.55 + cloud * 0.45);
    colour *= 0.72 + 0.56 * grain;
    colour += smoothstep(0.86, 0.98, grit) * 0.022;

    // Square repairs, laid later and a shade darker, with a tar seam around them.
    float slot = floor(roadS / 13.0);
    float side = hash1(slot + 4.0) < 0.5 ? -1.0 : 1.0;
    vec2 inPatch = vec2(mod(roadS, 13.0) - 6.5, lateral - side * halfWidth * 0.45);
    vec2 reach = vec2(1.6 + 3.4 * hash1(slot + 9.0), 1.1 + 1.0 * hash1(slot + 17.0));
    vec2 past = abs(inPatch) - reach;
    float outside = max(past.x, past.y) + (cloud - 0.5) * 0.14;
    float repaired = step(hash1(slot), 0.3);
    colour = mix(colour, colour * 0.62 + 0.002, repaired * smoothstep(0.03, -0.03, outside));
    colour = mix(colour, vec3(0.009), repaired * band(outside, 0.055) * 0.85);

    vec2 warp = (shades(p / 6.0).ra - 0.5) * 1.4;
    float cracked = smoothstep(0.62, 0.8, shades(turned(p) / 71.0).a);
    float crack = 1.0 - smoothstep(0.0, 0.028, shades((p + warp) / 44.0).b);
    colour = mix(colour, vec3(0.007), crack * cracked * 0.85);

    Surface s = Surface(colour, 0.86 - 0.12 * grain, vec3(0.0), vec3(0.0), 1.0);
    float rubber = wear(rubberHere);
    s.colour = mix(s.colour, vec3(0.0055, 0.0055, 0.0065), rubber * 0.92);
    s.rough = mix(s.rough, 0.6, rubber);
    s.colour *= uRoadTint;
    glint = uRoadTint;
    vec2 bump = grainSlope(p / 6.1) * 0.05 + grainSlope(p / 2.3) * 0.07;
    s.tilt = vec3(bump.x, 0.0, bump.y);
    return s;
  }

  Surface concrete() {
    vec2 p = vWorld.xz;
    float blotch = shades(p / 41.0).a;
    float cloud = shades(turned(p) / 9.0).r;
    float grain = shades(p / 6.3).g;
    // Slabs: 5 m long, two across.
    vec2 slab = vec2(roadS / 5.0, lateral / halfWidth + 1.0);
    float tone = hash2(floor(slab));
    vec3 colour = mix(vec3(0.10, 0.104, 0.108), vec3(0.17, 0.17, 0.165), tone * 0.55 + cloud * 0.45);
    colour *= 0.8 + 0.4 * grain;
    colour *= mix(1.0, 0.62, smoothstep(0.5, 0.9, blotch));
    float joint = max(band(abs(fract(slab.x) - 0.5) * 5.0 - 2.5, 0.045), band(lateral, 0.045));
    colour = mix(colour, vec3(0.02), joint * 0.85);
    vec2 warp = (shades(p / 6.0).ra - 0.5) * 1.2;
    float crack = 1.0 - smoothstep(0.0, 0.024, shades((p + warp) / 52.0).b);
    colour = mix(colour, vec3(0.025), crack * smoothstep(0.55, 0.75, shades(turned(p) / 53.0).a) * 0.8);
    Surface s = Surface(colour, 0.84, vec3(0.0), vec3(0.0), 1.0);
    float rubber = wear(rubberHere);
    s.colour = mix(s.colour, vec3(0.011, 0.011, 0.013), rubber * 0.9);
    s.rough = mix(s.rough, 0.6, rubber);
    s.colour *= uRoadTint;
    glint = uRoadTint;
    vec2 bump = grainSlope(p / 6.3) * 0.04 + grainSlope(p / 2.3) * 0.05;
    s.tilt = vec3(bump.x, 0.0, bump.y);
    return s;
  }

  Surface packedSnow() {
    vec2 p = vWorld.xz;
    float blotch = shades(p / 31.0).a;
    float cloud = shades(turned(p) / 7.0).r;
    vec3 colour = mix(vec3(0.27, 0.32, 0.39), vec3(0.46, 0.505, 0.57), cloud * 0.6 + blotch * 0.4);
    // Ruts pressed in by tyres, down to old ice and in places to the tarmac.
    float off = lateral - line;
    float wander = (shades(vec2(roadS / 160.0, 0.37)).r - 0.5) * 1.5;
    float ruts = 0.0;
    for (int k = 0; k < 4; k++) {
      float lane = (float(k) - 1.5) * 1.35 + wander * (0.6 + 0.3 * float(k));
      float beside = (off - lane) / 0.3;
      ruts = max(ruts, exp(-beside * beside) * (0.65 + 0.35 * hash1(float(k))));
    }
    float strip = shades(vec2(roadS / 95.0, off / 4.0)).r;
    float pressed = clamp(max(ruts, wear(0.35 + 0.65 * rubberHere)) * (0.5 + strip), 0.0, 1.0);
    colour = mix(colour, vec3(0.125, 0.155, 0.2), pressed * 0.8);
    float bare = smoothstep(0.55, 0.8, pressed * 0.75 + strip * 0.45 + rubberHere * 0.18 - 0.12);
    colour = mix(colour, vec3(0.045, 0.052, 0.066) * (0.7 + 0.6 * shades(p / 3.0).g), bare * 0.85);
    // Loose snow thrown to the sides.
    float berm = smoothstep(halfWidth - 1.1, halfWidth - 0.6, abs(lateral) + (cloud - 0.5) * 1.5);
    colour = mix(colour, mix(vec3(0.5, 0.57, 0.69), vec3(0.72, 0.75, 0.79), cloud), berm * 0.95);
    vec2 bump = cloudSlope(vec2(roadS / 19.0, lateral / 3.6)) * 0.08 + cloudSlope(p / 9.0) * 0.08;
    return Surface(colour, mix(0.85, 0.34, pressed * (1.0 - bare)), vec3(bump.x, 0.0, bump.y), vec3(0.0), 1.0);
  }

  Surface dirt() {
    vec2 p = vWorld.xz;
    float blotch = shades(p / 29.0).a;
    float cloud = shades(turned(p) / 8.0).r;
    float grain = shades(p / 7.1).g;
    vec3 colour = mix(vec3(0.125, 0.08, 0.05), vec3(0.27, 0.19, 0.125), blotch * 0.5 + cloud * 0.5);
    colour *= 0.72 + 0.56 * grain;
    float ploughed = shades(vec2(roadS / 120.0, (lateral - line) / 3.4)).r;
    float pressed = wear(0.45 + 0.55 * rubberHere);
    colour = mix(colour, vec3(0.07, 0.044, 0.028), pressed * 0.75);
    colour = mix(colour, colour * 1.5, smoothstep(0.6, 0.9, ploughed) * 0.45);
    float pebbles = smoothstep(0.72, 0.8, shades(turned(p) / 11.0).g) * smoothstep(0.45, 0.7, cloud);
    colour = mix(colour, vec3(0.42, 0.33, 0.24), pebbles * 0.8);
    float verge = smoothstep(halfWidth - 1.3, halfWidth, abs(lateral) + (cloud - 0.5) * 1.4);
    colour = mix(colour, vec3(0.30, 0.22, 0.145), verge * 0.5);
    vec2 bump = cloudSlope(vec2(roadS / 30.0, lateral / 2.4)) * 0.3 + grainSlope(p / 7.1) * 0.4;
    return Surface(colour, 0.95, vec3(bump.x, 0.0, bump.y), vec3(0.0), 1.0);
  }

  /** Paint worn thin by tyres and time. */
  float paintLeft() {
    float chips = shades(vWorld.xz / 4.1).r * 0.55 + shades(turned(vWorld.xz) / 1.7).g * 0.45;
    return smoothstep(0.1, 0.3, chips - wear(rubberHere) * 0.12);
  }

  /** Snow that tyres have pressed hard. */
  const vec3 PACKED = vec3(0.15, 0.185, 0.245);

  void weather(inout Surface s, float sealed) {
    #ifdef RAIN
      soak(s, puddleAt(vWorld.xz) * sealed);
    #endif
    #ifdef SNOW
      freeze(s, puddleAt(vWorld.xz) * sealed);
      float drift = shades(vWorld.xz / 9.0).r;
      float edge = smoothstep(halfWidth - 1.6, halfWidth - 0.7, abs(lateral) + (drift - 0.5) * 2.4);
      float dusting = smoothstep(0.62, 0.86, shades(vec2(roadS / 60.0, lateral / 9.0)).a * 0.7 + drift * 0.4) * (1.0 - 0.8 * wear(1.0));
      float lying = shades(turned(vWorld.xz) / 23.0).a * 0.6 + drift * 0.4;
      coverInSnow(s, clamp(max(edge * 0.98, smoothstep(0.22, 0.6, lying) * 0.9 * (1.0 - 0.45 * wear(1.0)) + dusting * 0.3), 0.0, 0.97));
      carve(s, mix(PACKED, vec3(0.05, 0.058, 0.072), sealed));
    #endif
  }
`;

const roadSurface = (kind: string, mixed: boolean) => /* glsl */ `
  s = ${kind}();
  ${
    mixed
      ? /* glsl */ `
  float ragged = shades(vWorld.xz / 7.0).r * 0.6 + shades(vec2(roadS / 40.0, lateral / 5.0)).a * 0.4;
  float earth = smoothstep(0.42, 0.58, dirtHere + (ragged - 0.5) * 0.9 * (1.0 - abs(dirtHere * 2.0 - 1.0)));
  Surface loose = dirt();
  s.colour = mix(s.colour, loose.colour, earth);
  s.rough = mix(s.rough, loose.rough, earth);
  s.tilt = mix(s.tilt, loose.tilt, earth);`
      : "float earth = 0.0;"
  }
  float fromEdge = halfWidth - abs(lateral);
  float left = paintLeft() * (1.0 - earth);
  s.colour = mix(s.colour, uLine, band(fromEdge - 0.34, 0.075) * left);
  float dash = band(lateral, 0.085) * step(mod(roadS, 9.0), 3.4) * step(0.5, dashes);
  s.colour = mix(s.colour, uAccent, dash * left);
  float sinceStart = roadS > uLap * 0.5 ? roadS - uLap : roadS;
  if (abs(sinceStart) < 1.05) {
    vec2 square = floor(vec2(sinceStart, lateral) / 0.7 + 0.5);
    float white = mod(square.x + square.y, 2.0);
    s.colour = mix(s.colour, mix(vec3(0.012), vec3(0.72), white), (0.45 + 0.5 * paintLeft()) * step(0.5, fromEdge));
  }
  // The concrete lip the kerb is set into.
  s.colour = mix(s.colour, vec3(0.2, 0.2, 0.195) * (0.7 + 0.5 * shades(vWorld.xz / 3.0).r), step(fromEdge, 0.16) * (1.0 - earth * 0.8));
  weather(s, ${kind === "packedSnow" ? "0.0" : "1.0 - earth"});
  ${
    kind === "packedSnow"
      ? /* glsl */ `
  #ifndef SNOW
    carve(s, PACKED);
  #endif`
      : ""
  }
`;

export function buildRoad(track: Track, context: SurfaceContext, trash: Trash): Object3D[] {
  const { def, samples } = track;
  const colours = COLOURS[def.theme];
  if (!colours) throw new Error(`No paint for ${def.theme}`);
  const main = ROAD_KINDS[def.road] ?? "asphalt";
  const mixed = samples.some((s) => s.surface === "dirt") && main !== "dirt";
  const uniforms = {
    uLine: { value: new Color(colours.line) },
    uAccent: { value: new Color(colours.accent) },
    uLap: { value: track.length },
  };
  const worn = racingLine(track);
  const functions = `uniform vec3 uLine;\nuniform vec3 uAccent;\nuniform float uLap;\n${ROAD_FUNCTIONS}`;

  const surface = trash.keep(surfaceMaterial(context, { name: `road:${main}:${mixed}`, functions, uniforms, surface: roadSurface(main, mixed) }));
  const road = mesh(roadGeometry(track, worn), surface, trash);

  const kerbs = new MeshBuilder();
  for (const side of [-1, 1] as const) addKerb(kerbs, track, side);
  const kerbMaterial = trash.keep(kerbSurface(context, colours, def.road === "packedSnow"));

  const paint = new MeshBuilder();
  addGrid(paint, track, new Color(colours.accent));
  addChevrons(paint, track, new Color(colours.line), new Color(colours.accent));
  addSkids(paint, track, worn.offset, (surface) => SKID_TONES[surface] ?? SKID_TONES.asphalt);
  const painted = mesh(paint.build(), trash.keep(paintMaterial(context)), trash);
  painted.renderOrder = 1;
  return [road, mesh(kerbs.build(), kerbMaterial, trash), painted];
}

/** Old tyre marks alone, for a road with nothing painted on it. */
export function skidMarks(track: Track, line: readonly number[], context: SurfaceContext, trash: Trash, tone: Data4): Mesh {
  const builder = new MeshBuilder();
  addSkids(builder, track, line, () => tone);
  const marks = mesh(builder.build(), trash.keep(paintMaterial(context)), trash);
  marks.renderOrder = 2;
  return marks;
}

function paintMaterial(context: SurfaceContext): Material {
  return surfaceMaterial(context, {
    name: "roadPaint",
    settings: { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
    surface: /* glsl */ `
      // vA: along and across the shape, strength, 1 for rubber. vB: colour.
      float chips = shades(vWorld.xz / 4.1).r * 0.55 + shades(turned(vWorld.xz) / 1.7).g * 0.45;
      float painted = smoothstep(0.2, 0.42, chips);
      float across = 1.0 - smoothstep(0.55, 1.0, abs(vA.y));
      float smeared = across * (0.35 + 0.9 * shades(vec2(vA.x / 23.0, vA.y * 0.05 + vB.w)).r);
      s.colour = vB.rgb;
      glint = mix(glint, uRoadTint, vA.w);
      s.alpha = vA.z * mix(painted, smeared, vA.w);
      s.rough = 0.75;
      #ifdef RAIN
        float puddle = puddleAt(vWorld.xz);
        dampen(s, puddle);
        // The road underneath shows the reflection.
        s.colour *= 0.9;
        s.alpha *= 1.0 - 0.72 * smoothstep(0.015, 0.09, puddle);
      #endif
      #ifdef SNOW
        s.alpha *= 1.0 - 0.8 * smoothstep(0.35, 0.8, shades(vWorld.xz / 9.0).r);
      #endif`,
  });
}

function mesh(geometry: ReturnType<MeshBuilder["build"]>, material: Material, trash: Trash): Mesh {
  const out = new Mesh(trash.keep(geometry), material);
  out.receiveShadow = true;
  return out;
}

function roadGeometry(track: Track, worn: ReturnType<typeof racingLine>) {
  const { samples } = track;
  const n = samples.length;
  const across = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
  const dirt = blur(samples.map((s) => (s.surface === "dirt" ? 1 : 0)), 3);
  const dashed = samples.map((s) => {
    const straight = Array.from({ length: 13 }, (_, k) => track.at(s.index + k - 6)).every((t) => Math.abs(t.curvature) < 0.004 && t.lift === 0);
    // Not on every straight, and not under the starting grid.
    return straight && s.surface !== "packedSnow" && s.s > 12 && s.s < track.length - 60 ? 1 : 0;
  });
  const builder = new MeshBuilder();
  // The first cross-section again at the end, with its own distance, so nothing runs backwards at the seam.
  const stations = Array.from({ length: n + 1 }, (_, i) => track.at(i));
  sweep(builder, {
    rings: stations.map((s) => across.map((k) => track.point(s, k * s.halfWidth))),
    data: (i, j) => {
      const s = track.at(i);
      const k = i % n;
      return [
        [i * track.spacing, (across[j] ?? 0) * s.halfWidth, s.halfWidth, worn.offset[k] ?? 0],
        [worn.rubber[k] ?? 0, dirt[k] ?? 0, dashed[k] ?? 0, 0],
      ];
    },
  });
  return builder.build();
}

/** Follows the profile of kerbSolid in sim/track/trackLevel.ts, so wheels sit on what you see. */
function addKerb(builder: MeshBuilder, track: Track, side: -1 | 1): void {
  const { samples, def } = track;
  const out = def.runoff + 0.1;
  const across = [-0.05, 0.14, out * 0.5, out];
  const height = (lateral: number) => 0.01 + ((lateral + 0.05) / (out + 0.05)) * (KERB_HEIGHT - 0.01);
  const rings = Array.from({ length: samples.length + 1 }, (_, i) => {
    const s = track.at(i);
    return across.map((lateral) => track.point(s, side * (s.halfWidth + lateral), height(lateral)));
  });
  // Blocks are measured along the kerb itself, so they keep their length in tight corners.
  let total = 0;
  const along = rings.map((ring, i) => {
    const here = ring[2];
    const before = rings[i - 1]?.[2];
    if (here && before) total += here.distanceTo(before);
    return total;
  });
  const blocks = Math.round(total / KERB_BLOCK / 2) * 2;
  sweep(builder, {
    rings,
    flip: side < 0,
    data: (i, j) => [[((along[i] ?? 0) / total) * blocks, across[j] ?? 0, total / blocks, 0]],
  });
}

function kerbSurface(context: SurfaceContext, colours: RoadColours, snowy: boolean): Material {
  return surfaceMaterial(context, {
    name: `kerb:${snowy}`,
    uniforms: { uOne: { value: new Color(colours.kerb[0]) }, uTwo: { value: new Color(colours.kerb[1]) } },
    functions: "uniform vec3 uOne;\nuniform vec3 uTwo;",
    surface: /* glsl */ `
      // vA: block number, metres from the road edge, metres per block
      float inBlock = fract(vA.x);
      float toJoint = min(inBlock, 1.0 - inBlock) * vA.z;
      vec4 broad = shades(vWorld.xz / 7.0);
      vec4 fine = shades(turned(vWorld.xz) / 2.3);
      s.colour = mix(uOne, uTwo, step(1.0, mod(vA.x, 2.0)));
      float chipped = smoothstep(0.78, 0.9, fine.r * 0.6 + fine.g * 0.5);
      s.colour = mix(s.colour, vec3(0.19, 0.185, 0.175), chipped * 0.65);
      s.colour *= 0.82 + 0.26 * broad.r;
      // Rubber from cars that ran wide, and dirt that gathers against the wall.
      float scuffs = smoothstep(0.56, 0.82, shades(vec2(vA.x * vA.z / 31.0, vA.y / 6.0)).r) * smoothstep(1.1, 0.1, vA.y);
      s.colour = mix(s.colour, vec3(0.03), scuffs * 0.55);
      s.colour = mix(s.colour, vec3(0.07, 0.06, 0.045), smoothstep(1.0, 1.38, vA.y + (broad.a - 0.5) * 0.3) * 0.6);
      s.rough = 0.58 + 0.25 * fine.r;
      float lip = step(vA.y, 0.13);
      s.colour = mix(s.colour, vec3(0.26, 0.26, 0.25) * (0.75 + 0.4 * fine.r), lip);
      s.colour *= 1.0 - 0.8 * band(vA.y - 0.13, 0.022);
      s.colour *= 1.0 - 0.75 * band(toJoint, 0.02) * (1.0 - lip);
      s.rough = mix(s.rough, 0.85, lip);
      ${
        snowy
          ? /* glsl */ `
      float blown = smoothstep(0.62, 0.7, shades(vWorld.xz / 6.1).r * 0.6 + shades(turned(vWorld.xz) / 21.0).a * 0.4 + smoothstep(0.6, 1.4, vA.y) * 0.22);
      coverInSnow(s, blown * 0.94);`
          : ""
      }
      #ifdef RAIN
        soak(s, 0.0);
        s.rough = max(s.rough, 0.22);
      #endif
      #ifdef SNOW
        coverInSnow(s, smoothstep(0.48, 0.57, shades(vWorld.xz / 6.1).r * 0.6 + shades(turned(vWorld.xz) / 21.0).a * 0.4 + smoothstep(0.3, 1.4, vA.y) * 0.24) * 0.94);
      #endif`,
  });
}

/* Things painted on top of the road ---------------------------------------------------------------- */

/** A point on the road surface at any distance along the lap, just above it. */
function onRoad(track: Track, s: number, lateral: number, above = 0.012): Vector3 {
  const at = (((s % track.length) + track.length) % track.length) / track.spacing;
  const i = Math.floor(at);
  return track.point(track.at(i), lateral, above).lerp(track.point(track.at(i + 1), lateral, above), at - i);
}

const UP = new Vector3(0, 1, 0);
const LIP_ORANGE = new Color("#d8651d");
const LIP_BLACK = new Color("#0c0c0d");

/** A painted four-cornered shape given in road coordinates: [distance, metres right of centre]. */
function addPaint(builder: MeshBuilder, track: Track, corners: readonly (readonly [number, number])[], colour: Color): void {
  const data: Data4 = [colour.r, colour.g, colour.b, 0];
  const [a = 0, b = 0, c = 0, d = 0] = corners.map(([s, lateral]) => builder.vertex(onRoad(track, s, lateral), UP, [0, 0, 0.95, 0], data));
  builder.quad(a, b, d, c);
}

function addGrid(builder: MeshBuilder, track: Track, colour: Color): void {
  const quarter = track.at(0).halfWidth * 0.42;
  for (let slot = 0; slot < 8; slot++) {
    const front = -6 - slot * 5.4 + 2.7;
    const middle = slot % 2 === 0 ? -quarter : quarter;
    const bar = (s0: number, s1: number, x0: number, x1: number) =>
      addPaint(builder, track, [[s0, middle + x0], [s0, middle + x1], [s1, middle + x1], [s1, middle + x0]], colour);
    bar(front - 0.16, front, -1.25, 1.25);
    bar(front - 1.5, front - 0.16, -1.25, -1.09);
    bar(front - 1.5, front - 0.16, 1.09, 1.25);
  }
}

/** One arrow head pointing down the road. */
function addChevron(builder: MeshBuilder, track: Track, s: number, lateral: number, halfWidth: number, colour: Color): void {
  const thick = halfWidth * 0.62;
  const rise = halfWidth * 0.75;
  for (const side of [-1, 1]) {
    const corners: [number, number][] = [[s, lateral + side * halfWidth], [s + rise, lateral], [s + rise + thick, lateral], [s + thick, lateral + side * halfWidth]];
    addPaint(builder, track, side < 0 ? corners : corners.toReversed(), colour);
  }
}

function addChevrons(builder: MeshBuilder, track: Track, bold: Color, plain: Color): void {
  const { samples } = track;
  const snowy = track.def.road === "packedSnow";
  const straight = (i: number) => Math.abs(track.at(i).curvature) < 0.006;
  let last = -1e9;
  for (const s of samples) {
    const ahead = 9;
    const before = Array.from({ length: 12 }, (_, k) => s.index - k).every(straight);
    const turn = track.at(s.index + ahead + 4).curvature;
    if (!before || straight(s.index + ahead) || Math.abs(turn) < 0.03 || s.s - last < 40 || s.surface === "dirt" || s.s < 30) continue;
    last = s.s;
    // On the outside of the coming corner, clear of the racing line.
    const lateral = -Math.sign(turn) * s.halfWidth * 0.4;
    for (let k = 0; k < 3; k++) addChevron(builder, track, s.s - 4 + k * 2.1, lateral, 1.05, snowy ? bold : plain);
  }
  for (const ramp of track.def.ramps ?? []) {
    const lip = ramp.at * track.length;
    for (let k = 0; k < 3; k++) addChevron(builder, track, lip - ramp.length - 1.5 + k * 3, 0, 1.7, plain);
    // Orange and black bands warn of the lip.
    const half = track.atDistance(lip).halfWidth - 0.45;
    for (let k = 0; k < 5; k++) {
      const from = lip - 0.2 - (k + 1) * 0.62;
      addPaint(builder, track, [[from, -half], [from, half], [from + 0.62, half], [from + 0.62, -half]], k % 2 === 0 ? LIP_ORANGE : LIP_BLACK);
    }
  }
}

/** Long black arcs left by earlier races, a pair of tyres at a time. */
function addSkids(builder: MeshBuilder, track: Track, line: readonly number[], toneOf: (surface: SurfaceName) => Data4): void {
  const { samples } = track;
  const random = seeded(track.def.terrain.seed);
  for (const s of samples) {
    const sharp = Math.abs(s.curvature);
    if (sharp < 0.02 || random() > 0.5) continue;
    const length = 12 + random() * 26;
    const start = s.s - length * (0.35 + random() * 0.4);
    const away = -Math.sign(s.curvature);
    const swing = away * (0.4 + random() * 2.4);
    const shift = (random() - 0.5) * 3.4;
    const strength = 0.35 + random() * 0.6;
    const gauge = 1.1 + random() * 0.6;
    const steps = Math.ceil(length / 1.6);
    for (const wheel of [-0.5, 0.5]) {
      const seed = random();
      let last: [number, number] | null = null;
      for (let i = 0; i <= steps; i++) {
        const k = i / steps;
        const at = start + k * length;
        const sample = track.atDistance(at);
        const lane = (line[sample.index] ?? 0) + shift + swing * k * k + wheel * gauge;
        const limit = sample.halfWidth - 0.25;
        const middle = Math.max(-limit, Math.min(limit, lane));
        const fade = Math.sin(Math.PI * Math.min(1, k * 1.15)) ** 0.7 * strength;
        const tone = toneOf(sample.surface);
        const data: Data4 = [tone[0], tone[1], tone[2], seed];
        const half = 0.15 + 0.06 * strength;
        const a = builder.vertex(onRoad(track, at, middle - half, 0.008), UP, [at, -1, fade * tone[3], 1], data);
        const b = builder.vertex(onRoad(track, at, middle + half, 0.008), UP, [at, 1, fade * tone[3], 1], data);
        if (last) builder.quad(last[0], last[1], a, b);
        last = [a, b];
      }
    }
  }
}

/** Colour and strength of a skid on each kind of road. */
const SKID_TONES: Partial<Record<SurfaceName, Data4>> & { readonly asphalt: Data4 } = {
  asphalt: [0.003, 0.003, 0.004, 1],
  concrete: [0.006, 0.006, 0.007, 0.95],
  packedSnow: [0.12, 0.145, 0.185, 0.6],
  dirt: [0.07, 0.035, 0.016, 0.7],
};
