import { Color, Mesh, type Object3D } from "three";
import type { Level } from "../../sim/level";
import type { ThemeName } from "../../sim/track/definition";
import type { Terrain } from "../../sim/track/terrain";
import { blur, type Track } from "../../sim/track/track";
import { vergeProfile } from "../../sim/track/verge";
import { groundMaterial, heightOverWater } from "./ground";
import { type Data4, MeshBuilder, sweep } from "./mesh";
import { racingLine } from "./racingLine";
import { ROAD_FUNCTIONS, skidMarks } from "./road";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";

/** The loose road of a rally stage, and the soft ground beside it. */

interface Earth {
  /** Swept clean and pressed down by tyres. */
  readonly packed: string;
  /** Stones lying on top. */
  readonly loose: string;
  readonly damp: string;
  readonly stone: string;
  /** What grows, or blows, along the middle and the edges. */
  readonly crown: string;
  readonly skid: Data4;
}
const FOREST: Earth = { packed: "#7d6b56", loose: "#9e8b73", damp: "#493b2d", stone: "#baa98f", crown: "#666843", skid: [0.055, 0.044, 0.033, 0.75] };
const SAVANNA: Earth = { packed: "#985e46", loose: "#ae7c61", damp: "#613829", stone: "#c29c82", crown: "#b09465", skid: [0.11, 0.045, 0.026, 0.75] };

/** The road is solid this far short of its edge, and frays over the rest and a little beyond. */
const FRAY = { inside: 1.1, outside: 1.15 } as const;

const GRAVEL_FUNCTIONS = /* glsl */ `
  uniform vec3 uPacked;
  uniform vec3 uLoose;
  uniform vec3 uDamp;
  uniform vec3 uStone;
  uniform vec3 uCrown;
  uniform float uLap;
  ${ROAD_FUNCTIONS}
  #define cornering vB.x
  #define hollowRoad vB.y
  #define onBridge vB.z
  #define braking vB.w

  /** How far a tyre track has been swept clean, 0 to 1. Two lines of traffic, drifting apart in corners. */
  float sweptBy(float off) {
    float beside = (abs(off) - 0.76) / mix(0.34, 0.6, cornering);
    return exp(-beside * beside);
  }

  Surface planks() {
    float board = roadS / 0.42;
    float tone = hash1(floor(board));
    vec3 colour = mix(vec3(0.13, 0.105, 0.08), vec3(0.27, 0.225, 0.18), tone * 0.6 + shades(vec2(lateral / 5.0, roadS / 0.9)).r * 0.4);
    colour *= 0.75 + 0.5 * shades(vec2(lateral / 9.0, roadS / 1.7)).g;
    colour *= 1.0 - 0.8 * band(abs(fract(board) - 0.5) - 0.5, 0.07);
    colour = mix(colour, uPacked * 0.8, 0.55 * sweptBy(lateral) * shades(vWorld.xz / 5.0).r);
    return Surface(colour, 0.85, vec3(0.0), vec3(0.0), 1.0);
  }

  Surface gravel() {
    vec2 p = vWorld.xz;
    vec4 broad = shades(p / 37.0);
    vec4 cloud = shades(turned(p) / 9.5);
    vec4 grit = shades(p / 3.7);
    vec4 fine = shades(turned(p) / 1.9);
    float off = lateral - line;
    // The tracks wander a little, as nobody drives the same line twice.
    float wander = (shades(vec2(roadS / 130.0, 0.31)).r - 0.5) * 1.5;
    float swept = max(sweptBy(off + wander * 0.4), 0.62 * sweptBy(off * 0.86 - wander - 0.5));
    float streaks = shades(vec2(roadS / 95.0, off / 3.1)).r * 0.6 + shades(vec2(roadS / 37.0 + off * 0.02, off / 1.3)).a * 0.4;
    float fan = cornering * exp(-off * off / 9.0);
    swept = clamp(max(swept, fan * 0.9) * (0.45 + 1.0 * streaks), 0.0, 1.0);

    float fromEdge = halfWidth - abs(lateral);
    // Loose stones pile up between the tracks, along the edges, and on the outside of bends.
    float heaped = max(smoothstep(2.0, 0.5, fromEdge + (cloud.r - 0.5) * 1.6), exp(-off * off / 0.16) * 0.85) * (1.0 - fan * 0.7);
    vec3 colour = mix(uLoose, uPacked, clamp(swept * 1.1 + 0.3 - heaped * 0.6, 0.0, 1.0));
    colour *= 0.8 + 0.42 * (broad.a * 0.55 + cloud.r * 0.45);
    colour *= mix(0.74 + 0.52 * grit.g, 0.88 + 0.24 * fine.g, swept);

    // Single stones, bright on top and dark below, washed out where tyres run.
    float loose = clamp(heaped * 1.2 + 0.35 - swept * 0.8, 0.0, 1.0);
    // Grit of a few centimetres, and here and there a stone as big as a fist.
    float grain = shades(p / 4.3).g;
    float fist = shades(turned(p) / 8.3).g;
    float stones = max(smoothstep(0.6, 0.85, grain) * 0.75, smoothstep(0.9, 0.96, fist));
    float shade = max(smoothstep(0.4, 0.15, grain) * 0.7, smoothstep(0.88, 0.95, shades((turned(p) + 0.035) / 8.3).g)) * (1.0 - stones);
    colour = mix(colour, uStone * (0.7 + 0.5 * fine.r), stones * loose * 0.6);
    colour *= 1.0 - shade * loose * 0.35;
    colour *= 1.0 - 0.24 * swept;

    // Damp ground lingers in dips and shade, darkest in the ruts.
    float wet = smoothstep(0.56, 0.78, broad.a * 0.6 + cloud.a * 0.4 + hollowRoad * 0.2);
    colour = mix(colour, uDamp * (0.75 + 0.5 * grit.g), wet * (0.5 + 0.4 * swept));
    // Ruts: thin dark lines cut by single passes.
    float cut = 0.0;
    for (int k = 0; k < 3; k++) {
      float lane = (float(k) - 1.0) * 1.7 + wander * (0.8 - 0.5 * float(k)) + (hash1(float(k) + 3.0) - 0.5);
      cut = max(cut, band(off - lane - (shades(vec2(roadS / 61.0, float(k) * 0.37)).r - 0.5) * 1.1, 0.07) * (0.4 + 0.6 * cornering));
    }
    colour *= 1.0 - 0.42 * cut * smoothstep(0.35, 0.6, streaks);

    // Washboard where everyone brakes.
    float rib = sin((roadS + (cloud.r - 0.5) * 0.5) * 7.4);
    float ribbed = braking * smoothstep(0.35, 0.65, cloud.r * 0.5 + swept * 0.45);
    colour *= 1.0 + 0.2 * rib * ribbed;

    // Something grows wherever tyres seldom go.
    float untouched = max(exp(-off * off / 0.09) * (1.0 - cornering), smoothstep(0.9, 0.0, fromEdge));
    float tufts = smoothstep(0.52, 0.72, untouched * 0.35 + broad.r * 0.35 + grit.g * 0.35);
    colour = mix(colour, uCrown * (0.6 + 0.7 * fine.g), tufts * untouched * 0.75);

    vec2 bump = grainSlope(p / 3.7) * mix(0.75, 0.25, swept) + cloudSlope(vec2(roadS / 26.0, off / 2.6)) * 0.3;
    return Surface(colour, 0.96, vec3(bump.x, 0.0, bump.y) + vec3(0.0, 0.0, rib * ribbed * 0.25), vec3(0.0), 1.0);
  }

  void stageWeather(inout Surface s) {
    #ifdef RAIN
      float ruts = sweptBy(lateral - line) * smoothstep(0.45, 0.75, shades(vWorld.xz / 21.0).r + hollowRoad * 0.2);
      soak(s, clamp(max(puddleAt(vWorld.xz), ruts * 0.5) * (1.0 - onBridge), 0.0, 1.0));
    #endif
    #ifdef SNOW
      freeze(s, puddleAt(vWorld.xz) * 0.8 * (1.0 - onBridge));
      float drift = shades(vWorld.xz / 9.0).r;
      float edge = smoothstep(halfWidth - 1.8, halfWidth - 0.6, abs(lateral) + (drift - 0.5) * 2.4);
      float dusting = smoothstep(0.5, 0.8, shades(vec2(roadS / 60.0, lateral / 9.0)).a * 0.6 + drift * 0.5) * (1.0 - 0.75 * sweptBy(lateral - line));
      coverInSnow(s, clamp(edge * 0.95 + dusting * 0.75, 0.0, 0.96));
      carve(s, mix(PACKED, uDamp, 0.6));
    #endif
  }

  /** The start line, brushed on with lime. */
  void startLine(inout Surface s) {
    float since = roadS > uLap * 0.5 ? roadS - uLap : roadS;
    float chalk = band(since, 0.22) * smoothstep(0.25, 0.5, shades(vWorld.xz / 2.3).r) * step(0.5, halfWidth - abs(lateral));
    s.colour = mix(s.colour, vec3(0.72, 0.7, 0.66), chalk * 0.85);
  }
`;

export function buildGravel(level: Level, track: Track, terrain: Terrain, theme: ThemeName, context: SurfaceContext, trash: Trash): Object3D[] {
  const earth = theme === "savanna" ? SAVANNA : FOREST;
  const worn = racingLine(track);
  const n = track.samples.length;
  const cornering = blur(track.samples.map((s) => Math.min(1, Math.max(0, (Math.abs(s.curvature) - 0.012) / 0.04))), 4);
  const dip = blur(track.samples.map((s) => Math.max(-1, Math.min(1, (track.at(s.index - 8).position.y + track.at(s.index + 8).position.y - 2 * s.position.y) / 1.6))), 3);
  const braking = blur(track.samples.map((s) => (Math.abs(s.curvature) < 0.02 && Math.abs(track.at(s.index + 9).curvature) > 0.035 ? 1 : 0)), 3);
  const data = (i: number, lateral: number): [Data4, Data4] => {
    const s = track.at(i);
    const k = i % n;
    return [
      [i * track.spacing, lateral, s.halfWidth, worn.offset[k] ?? 0],
      [cornering[k] ?? 0, dip[k] ?? 0, s.bridge ? 1 : 0, braking[k] ?? 0],
    ];
  };
  // The first cross-section again at the end, with its own distance, so nothing runs backwards at the seam.
  const stations = Array.from({ length: n + 1 }, (_, i) => track.at(i));

  const middle = new MeshBuilder();
  const inner = (s: (typeof stations)[number]) => s.halfWidth - FRAY.inside;
  const across = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1];
  sweep(middle, {
    rings: stations.map((s) => across.map((k) => track.point(s, k * inner(s)))),
    data: (i, j) => data(i, (across[j] ?? 0) * inner(track.at(i))),
  });

  const edges = new MeshBuilder();
  const verges = new MeshBuilder();
  for (const side of [-1, 1] as const) {
    const profiles = stations.map((s) => vergeProfile(track, terrain, s, side));
    // Follows the verge once it is past the road's own edge.
    const beyond = (i: number) => (track.at(i).bridge ? track.def.runoff : FRAY.outside);
    const outs = (i: number) => [-FRAY.inside, 0, beyond(i)];
    sweep(edges, {
      rings: stations.map((s, i) => {
        const [edge, next] = profiles[i] ?? [];
        const far = beyond(i);
        const last = edge && next ? edge.point.clone().lerp(next.point, s.bridge ? 1 : far / next.out) : s.position.clone();
        if (s.bridge) last.copy(track.point(s, side * (s.halfWidth + far)));
        return [track.point(s, side * inner(s)), track.point(s, side * s.halfWidth), last].map((p, j) => p.setY(p.y + (j === 0 ? 0 : 0.012)));
      }),
      flip: side < 0,
      data: (i, j) => data(i, side * (track.at(i).halfWidth + (outs(i)[j] ?? 0))),
    });
    sweep(verges, {
      rings: stations.map((s, i) => {
        const profile = (profiles[i] ?? []).map((v) => v.point.clone());
        return [track.point(s, side * (s.halfWidth - FRAY.inside - 0.1), -0.05), ...profile.map((p, j) => p.setY(p.y - (j === 0 ? 0.02 : 0)))];
      }),
      flip: side < 0,
      round: true,
      data: (i, j) => {
        const v = profiles[i]?.[Math.max(0, j - 1)];
        return [[v?.out ?? 0, v ? heightOverWater(level, v.point.x, v.point.y, v.point.z) : 0, 0, 0]];
      },
    });
  }

  const uniforms = {
    uPacked: { value: new Color(earth.packed) },
    uLoose: { value: new Color(earth.loose) },
    uDamp: { value: new Color(earth.damp) },
    uStone: { value: new Color(earth.stone) },
    uCrown: { value: new Color(earth.crown) },
    uLap: { value: track.length },
  };
  const solid = surfaceMaterial(context, {
    name: "gravel", functions: GRAVEL_FUNCTIONS, uniforms,
    surface: /* glsl */ `
      if (onBridge > 0.5) s = planks(); else s = gravel();
      startLine(s);
      stageWeather(s);`,
  });
  const frayed = surfaceMaterial(context, {
    name: "gravelEdge", functions: GRAVEL_FUNCTIONS, uniforms,
    settings: { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 },
    surface: /* glsl */ `
      if (onBridge > 0.5) s = planks(); else s = gravel();
      startLine(s);
      stageWeather(s);
      float past = abs(lateral) - halfWidth;
      vec2 at = vWorld.xz;
      float ragged = (shades(at / 11.0).r - 0.5) * 1.7 + (shades(turned(at) / 3.1).r - 0.5) * 0.9 + (shades(at / 1.3).g - 0.5) * 0.35;
      ragged += (shades(at / 4.3).g - 0.5) * 0.5;
      float thinning = max(smoothstep(0.5, -0.4, past + 0.1 + ragged), smoothstep(-0.7, -${FRAY.inside.toFixed(2)}, past));
      s.alpha = max(onBridge, thinning * smoothstep(${FRAY.outside.toFixed(2)}, 0.7, past));`,
  });
  const mesh = (builder: MeshBuilder, material: ReturnType<typeof surfaceMaterial>, order = 0) => {
    const out = new Mesh(trash.keep(builder.build()), trash.keep(material));
    out.receiveShadow = true;
    out.renderOrder = order;
    return out;
  };
  return [
    mesh(middle, solid),
    mesh(verges, groundMaterial(theme, context)),
    mesh(edges, frayed, 1),
    skidMarks(track, worn.offset, context, trash, earth.skid),
  ];
}
