import { BufferAttribute, type BufferGeometry, CircleGeometry, Color, type DataTexture, type IUniform, type Material, Mesh, type Object3D, Vector2, Vector3, Vector4 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Level } from "../../sim/level";
import { clamp } from "../../sim/random";
import type { Lake, ThemeName } from "../../sim/track/definition";
import type { RiverCourse } from "../../sim/track/river";
import type { Stone } from "../../sim/track/stones";
import type { Terrain } from "../../sim/track/terrain";
import { buildFalls, fallReach } from "./falls";
import type { Look } from "./look";
import { type Data4, MeshBuilder } from "./mesh";
import { buildStones } from "./stones";
import { buildShore } from "./shore";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";
import { heightTexture } from "./textures";

const SEA_REACH = 1800;
/** Water is drawn this much too high, so that the shader decides where the shore runs and not the coarse triangles of the beach. */
const LIFT = 0.3;
/** Where a river runs into a lake or the sea, the wider water is drawn on top. */
const UNDER = 0.03;
/** Most falls whose foam the water shader can draw. */
const MAX_FALLS = 4;

export interface WaterColours {
  readonly deep: string;
  readonly shallow: string;
  readonly bed: string;
}
const COLOURS: Record<ThemeName, WaterColours> = {
  coast: { deep: "#1b7f86", shallow: "#6ccab8", bed: "#cdbd94" },
  autumn: { deep: "#245f5e", shallow: "#5aa694", bed: "#85745a" },
  alpine: { deep: "#0b4f73", shallow: "#4fb7cc", bed: "#8f9aa3" },
  docks: { deep: "#173f49", shallow: "#34706b", bed: "#3b4038" },
  forest: { deep: "#2a5a50", shallow: "#6b9c80", bed: "#7a6b52" },
  savanna: { deep: "#4b7568", shallow: "#a3b08a", bed: "#a47a55" },
};

/** Lakes, the sea, rivers and their falls, and what lies in and around them. */
export function buildWater(level: Level, terrain: Terrain, heights: Float32Array, theme: ThemeName, look: Look, context: SurfaceContext, trash: Trash): Object3D[] {
  const colours = COLOURS[theme];
  const uniforms = waterUniforms(level, terrain, trash.keep(heightTexture(terrain, floodedHeights(level, terrain, heights))), colours, look);
  const out: Object3D[] = [...buildFalls(level.rivers, colours, look, context, trash), ...buildStones(level.stones, theme, context, trash), ...buildShore(level, terrain, context, trash)];
  const add = (geometry: BufferGeometry, material: Material) => {
    const mesh = new Mesh(trash.keep(geometry), trash.keep(material));
    mesh.receiveShadow = true;
    out.push(mesh);
  };
  const addAll = (sheets: readonly BufferGeometry[], material: () => Material) => {
    if (sheets.length === 0) return;
    add(mergeGeometries([...sheets]), material());
    for (const sheet of sheets) sheet.dispose();
  };

  // A lake at sea level is a bay: the sea fills it.
  const lakes = level.lakes.filter((l) => l.level !== level.seaLevel);
  const still = lakes.filter((l) => !l.frozen).map((l) => disc(l.radius * 1.12, 64, l.x, l.level + LIFT, l.z, 0));
  if (level.seaLevel !== null) {
    const x = terrain.originX + ((terrain.columns - 1) * terrain.cell) / 2;
    const z = terrain.originZ + ((terrain.rows - 1) * terrain.cell) / 2;
    still.push(disc(SEA_REACH, 96, x, level.seaLevel + LIFT, z, 1));
  }
  addAll(still, () => waterMaterial("still", uniforms, context));
  addAll(lakes.filter((l) => l.frozen).map((l) => iceSheet(l)), () => iceMaterial("ice", context));

  const running = new MeshBuilder();
  const frozen = new MeshBuilder();
  for (const river of level.rivers) addRiver(river.frozen ? frozen : running, river, level.stones);
  if (!running.empty) add(running.build(), waterMaterial("river", uniforms, context));
  if (!frozen.empty) add(frozen.build(), iceMaterial("riverIce", context));
  return out;
}

/** The bed as the water shader sees it. Ground is sunk out of sight underneath a road, so a ford needs the road put back. */
function floodedHeights({ track, rivers }: Level, terrain: Terrain, heights: Float32Array): Float32Array {
  const out = Float32Array.from(heights);
  const { columns, cell, originX, originZ } = terrain;
  for (const s of track?.samples ?? []) {
    if (s.bridge || !rivers.some((river) => river.wets(s.position))) continue;
    const reach = Math.ceil(s.halfWidth / cell) + 1;
    const [c, r] = [Math.round((s.position.x - originX) / cell), Math.round((s.position.z - originZ) / cell)];
    for (let dr = -reach; dr <= reach; dr++) {
      for (let dc = -reach; dc <= reach; dc++) {
        const i = (r + dr) * columns + c + dc;
        if ((terrain.roadDistance[i] ?? 1) < 0.5) out[i] = Math.max(out[i] ?? 0, s.position.y);
      }
    }
  }
  return out;
}

/** vA.x of still water: how much of a sea it is. */
function disc(radius: number, segments: number, x: number, y: number, z: number, sea: number): BufferGeometry {
  const sheet = new CircleGeometry(radius, segments).rotateX(-Math.PI / 2).translate(x, y, z);
  const { count } = sheet.getAttribute("position");
  sheet.setAttribute("dataA", new BufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? sea : 0)), 4));
  return sheet;
}

const ACROSS = 10;
/** Metres the sheet of a river reaches past its edge. The shader finds the waterline within it. */
const OVERLAP = 2.4;

/** A ribbon along the course. It breaks off at each fall. */
function addRiver(mesh: MeshBuilder, river: RiverCourse, stones: readonly Stone[]): void {
  const { samples, falls } = river;
  const up = new Vector3(0, 1, 0);
  const inStream = stones.filter((s) => s.water !== null && Math.min(s.size.x, s.size.z) > 0.35);
  /** Seconds the water has been on its way. The pattern on it follows this, so it stretches where the river hurries. */
  let time = 0;
  let last: number[] | null = null;
  samples.forEach((s, i) => {
    const next = samples[i + 1];
    const before = samples[i - 1];
    if (before) time += (s.s - before.s) / s.speed;
    const turn = before && next ? Math.abs(before.alongX * next.alongZ - before.alongZ * next.alongX) : 0;
    const rough = clamp((s.speed - 1.6) * 0.3 + turn * 2.5, 0, 0.55);
    // Shallow water is drawn less high, or cars would look half drowned in a ford.
    const lift = river.frozen ? -UNDER : Math.min(LIFT - UNDER, s.depth * 0.2);
    const row = (ahead: number) => Array.from({ length: ACROSS + 1 }, (_, k) => {
      const lateral = (k / ACROSS - 0.5) * 2 * (s.halfWidth + OVERLAP);
      const p = new Vector3(s.x - s.alongZ * lateral + s.alongX * ahead, s.level + lift, s.z + s.alongX * lateral + s.alongZ * ahead);
      const place: Data4 = [Math.abs(lateral) / s.halfWidth, lateral, lift, time + ahead / s.speed];
      return mesh.vertex(p, up, place, [s.alongX, s.alongZ, s.speed, clamp(rough + wakeAt(inStream, s, p), 0, 1)]);
    });
    const join = (to: number[]) => {
      if (last) for (let k = 0; k < ACROSS; k++) mesh.quad(last[k] ?? 0, last[k + 1] ?? 0, to[k] ?? 0, to[k + 1] ?? 0);
      last = to;
    };
    join(row(0));
    if (!falls.some((fall) => fall.lip === s)) return;
    join(row(0.8));
    last = null;
  });
}

/** Foam that piles up against a rock and trails off behind it. */
function wakeAt(stones: readonly Stone[], { alongX, alongZ }: { readonly alongX: number; readonly alongZ: number }, p: Vector3): number {
  let most = 0;
  for (const { position, size } of stones) {
    const [dx, dz] = [p.x - position.x, p.z - position.z];
    const behind = dx * alongX + dz * alongZ;
    const beside = Math.abs(dz * alongX - dx * alongZ);
    const round = Math.max(size.x, size.z) + 0.5;
    if (behind < -round || behind > round + 3.5 || beside > round) continue;
    most = Math.max(most, 1 - Math.max(0, behind) / (round + 3.5));
  }
  return most * 0.75;
}

/** The shader is told how far out each point is, so snow can hide the rim. */
function iceSheet({ x, z, radius, level }: Lake): BufferGeometry {
  const sheet = new CircleGeometry(radius * 1.02, 64).rotateX(-Math.PI / 2);
  const position = sheet.getAttribute("position");
  const data = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) data[i * 4] = Math.hypot(position.getX(i), position.getZ(i)) / radius;
  sheet.setAttribute("dataA", new BufferAttribute(data, 4));
  return sheet.translate(x, level, z);
}

function waterUniforms({ rivers }: Level, terrain: Terrain, heights: DataTexture, colours: WaterColours, look: Look): Record<string, IUniform> {
  const { originX, originZ, cell, columns, rows } = terrain;
  const feet = rivers.filter((r) => !r.frozen).flatMap((r) => r.falls.map(({ lip, drop }) => {
    const out = fallReach(drop);
    return { place: new Vector4(lip.x + lip.alongX * out, lip.z + lip.alongZ * out, lip.halfWidth, drop), along: new Vector2(lip.alongX, lip.alongZ) };
  }));
  const none = { place: new Vector4(1e5, 1e5, 1, 0), along: new Vector2(1, 0) };
  const slots = Array.from({ length: MAX_FALLS }, (_, i) => feet[i] ?? none);
  return {
    uHeights: { value: heights },
    // Texel centres sit on the grid points.
    uHeightArea: { value: new Vector4(originX - cell / 2, originZ - cell / 2, 1 / (columns * cell), 1 / (rows * cell)) },
    uDeep: { value: new Color(colours.deep) },
    uShallow: { value: new Color(colours.shallow) },
    uBed: { value: new Color(colours.bed) },
    uGlint: { value: look.sunColour.clone().multiplyScalar(look.sunIntensity) },
    uSunDirection: { value: look.sunDirection },
    uFeet: { value: slots.map((s) => s.place) },
    uFeetAlong: { value: slots.map((s) => s.along) },
  };
}

function waterMaterial(kind: "still" | "river", uniforms: Record<string, IUniform>, context: SurfaceContext): Material {
  return surfaceMaterial(context, {
    name: `water:${kind}`,
    uniforms,
    functions: /* glsl */ `
      ${kind === "river" ? "#define RIVER" : ""}
      // Still water: vA.x is 1 for the sea.
      // Rivers: vA is |distance from the middle| in half widths, metres right of the middle, how much too high it is drawn, seconds on the way.
      // vB is the direction downstream, metres per second, and how much foam there is.
      uniform vec4 uFeet[${MAX_FALLS}];
      uniform vec2 uFeetAlong[${MAX_FALLS}];
      uniform sampler2D uHeights;
      uniform vec4 uHeightArea;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uBed;
      uniform vec3 uGlint;
      uniform vec3 uSunDirection;
      /** The height grid smoothed with a cubic curve, so the shore is a curve too and not a row of triangles. */
      float bedAt(vec2 p) {
        vec2 grid = 1.0 / vec2(textureSize(uHeights, 0));
        vec2 at = (p - uHeightArea.xy) * uHeightArea.zw / grid - 0.5;
        vec2 f = fract(at);
        vec2 cell = floor(at) + 0.5;
        vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
        vec2 w1 = 2.0 / 3.0 - f * f * (1.0 - f * 0.5);
        vec2 w3 = f * f * f / 6.0;
        vec2 w2 = 1.0 - w0 - w1 - w3;
        vec2 near = w0 + w1;
        vec2 a = (cell - 1.0 + w1 / near) * grid;
        vec2 b = (cell + 1.0 + w3 / (1.0 - near)) * grid;
        return mix(
          mix(texture2D(uHeights, b).r, texture2D(uHeights, vec2(a.x, b.y)).r, near.x),
          mix(texture2D(uHeights, vec2(b.x, a.y)).r, texture2D(uHeights, a).r, near.x), near.y);
      }

      /** White water where a fall comes down: x is how white, y how strongly it heaves. */
      vec2 boilAt(vec2 p) {
        vec2 most = vec2(0.0);
        for (int i = 0; i < ${MAX_FALLS}; i++) {
          vec2 away = p - uFeet[i].xy;
          vec2 along = uFeetAlong[i];
          // Distance from the line on which the water lands, shorter downstream.
          float ahead = dot(away, along);
          float beside = max(0.0, abs(away.y * along.x - away.x * along.y) - uFeet[i].z * 0.75);
          float d = length(vec2(beside, ahead * (ahead > 0.0 ? 0.6 : 1.0)));
          float size = 2.2 + uFeet[i].w * 0.42;
          if (d > size) continue;
          float turn = atan(away.y, away.x) / 6.28318;
          float churn = textureLod(uShades, vec2(turn * 2.0, d / 9.0 - uTime * 0.22), 1.0).r;
          float lumps = textureLod(uShades, p / 3.7 + churn * 0.12, 1.0).r;
          float near = 1.0 - d / size;
          most = max(most, vec2(smoothstep(0.55, 0.95, near * 1.15 + churn * 0.45 + lumps * 0.25), near));
        }
        return most;
      }`,
    surface: /* glsl */ `
      vec2 p = vWorld.xz;
      float t = uTime;
      #ifdef RIVER
        float depth = vWorld.y - vA.z - bedAt(p);
      #else
        // Waves run up the beach and slide back, each stretch in its own time.
        float surge = sin(t * 0.7 + shades(p / 97.0).r * 14.0) * 0.1 + sin(t * 0.43 + shades(turned(p) / 61.0).a * 9.0) * 0.06;
        float depth = vWorld.y - ${LIFT} - bedAt(p) + surge * vA.x;
      #endif
      if (depth < 0.0) discard;
      vec2 swell = cloudSlope(p / 61.0 + vec2(t * 0.011, t * 0.007)) + cloudSlope(turned(p) / 43.0 - vec2(t * 0.013, -t * 0.006));
      vec2 chop = cloudSlope(p / 17.0 + vec2(-t * 0.03, t * 0.024)) + cloudSlope(turned(p) / 11.0 + vec2(t * 0.034, t * 0.027));
      vec2 slope = swell * 0.13 + chop * 0.1;
      vec2 boil = boilAt(p);
      slope += grainSlope(p / 5.0 + vec2(t * 0.09, -t * 0.07)) * boil.y * 0.5;
      #ifdef RIVER
        // Metres across and seconds along, so that everything on the water moves with it.
        vec2 flow = vec2(vA.y + (shades(p / 23.0).r - 0.5) * 2.0, (vA.w - t) * 1.1);
        float hurry = smoothstep(0.7, 3.2, vB.z);
        vec2 riffle = cloudSlope(flow / 13.0) * 0.6 + cloudSlope(flow / 5.3 + 0.4) * 0.5;
        slope = slope * 0.35 + (riffle.x * vec2(-vB.y, vB.x) + riffle.y * vB.xy) * mix(0.1, 0.3, hurry);
      #endif
      #ifdef RAIN
        slope += (rainRings(p, 0.8) + rainRings(turned(p) + 5.1, 1.2)) * 0.22;
      #endif

      float murk = 1.0 - exp(-max(depth, 0.0) * 0.5);
      float body = smoothstep(0.0, 1.0, murk);
      vec3 water = mix(uShallow, uDeep, smoothstep(0.45, 1.0, murk));
      // Light lines dancing on the bed.
      vec2 bent = p + slope * 5.0;
      float net = min(shades(bent / 27.0 + t * 0.004).b, shades(turned(bent) / 35.0 - t * 0.005).b);
      float caustic = 1.0 - smoothstep(0.0, 0.16, net);
      vec3 bed = uBed * (0.62 + 0.3 * shades(p / 9.0).r) * (0.8 + 0.7 * caustic);
      #ifdef RIVER
        // Round pebbles, each its own shade.
        vec4 pebble = shades(bent / 8.0);
        bed *= mix(0.45, 1.15, smoothstep(0.02, 0.3, pebble.b)) * (0.7 + 0.6 * shades(bent / 5.3).a);
      #endif
      s.colour = mix(bed, water, clamp(body * 1.15, 0.0, 1.0));
      s.colour += uShallow * caustic * 0.16 * (1.0 - murk * 0.75);
      s.colour *= 0.86 + 0.4 * shades(p / 90.0 + t * 0.002).a;

      // Foam: a bright line where water meets land, then slower lines rolling in behind it.
      float lace = shades(p / 7.0 + swell * 0.02 + t * 0.012).b;
      float ragged = shades(p / 13.0 + vec2(t * 0.012, 0.0)).r;
      float wash = 0.10 + 0.13 * ragged + 0.05 * sin(t * 0.9 + ragged * 9.0);
      float foam = smoothstep(wash + 0.1, wash, depth);
      #ifdef RIVER
        // Streaks and broken caps where the bed is rough, and only scraps along the banks. A ford is shallow all the way across.
        float cells = shades(flow / 6.1 + riffle * 0.03).b;
        float streak = shades(flow / vec2(3.3, 11.0)).r;
        foam *= smoothstep(0.35, 0.65, streak) * 0.8 * smoothstep(0.6, 0.9, vA.x);
        foam = max(foam, smoothstep(0.75, 1.1, vB.w + streak * 0.55) * smoothstep(0.5, 0.12, cells));
        foam = max(foam, smoothstep(0.62, 0.78, streak) * (0.12 + 0.4 * hurry));
      #endif
      float roller = fract(depth * 1.05 + t * 0.09 + (ragged - 0.5) * 0.5);
      float rolling = smoothstep(0.78, 0.96, roller) * smoothstep(1.0, 0.985, roller) * smoothstep(1.9, 0.3, depth) * step(0.0, depth);
      #ifndef RIVER
        foam = max(foam, rolling * smoothstep(0.62, 0.2, lace) * mix(0.3, 0.85, vA.x));
      #endif
      foam = max(foam, boil.x);
      s.colour = mix(s.colour, vec3(0.86, 0.93, 0.92), clamp(foam, 0.0, 1.0) * 0.95);

      s.rough = mix(0.14, 0.8, foam);
      s.tilt = vec3(slope.x, 0.0, slope.y) * (1.0 - foam);
      vec3 look = normalize(vWorld - cameraPosition);
      float grazing = pow(1.0 - clamp(-look.y, 0.0, 1.0), 4.0);
      s.glow = reflection(look, slope * 0.6, 0.5, (uMirrorSteps + 1) / 2) * (0.2 + 0.6 * grazing) * (1.0 - foam);
      // Sparkles wherever a wavelet happens to face halfway between the sun and the eye.
      vec2 wavelet = slope + grainSlope(p / 13.0 + t * 0.02) * 0.55 + grainSlope(turned(p) / 9.0 - t * 0.023) * 0.55;
      vec3 facet = normalize(vec3(wavelet.x, 1.0, wavelet.y));
      float glint = pow(max(dot(reflect(look, facet), uSunDirection), 0.0), 220.0);
      s.glow += uGlint * glint * (1.0 - foam) * 1.6;`,
  });
}

/** Clear blue lake ice with deep cracks, scuffed white in places. */
export const ICE_SURFACE = /* glsl */ `
  vec2 p = vWorld.xz;
  vec3 look = normalize(vWorld - cameraPosition);
  // Cracks reach down into the ice, so the lower ones slide against the upper ones as you move.
  vec2 below = p + look.xz / max(-look.y, 0.2) * 0.5;
  vec2 warp = (shades(p / 17.0).ra - 0.5) * 2.6;
  float top = 1.0 - smoothstep(0.0, 0.022, shades((p + warp) / 88.0).b);
  float low = 1.0 - smoothstep(0.0, 0.05, shades((turned(below) + warp) / 61.0).b);
  float hair = 1.0 - smoothstep(0.0, 0.035, shades((p - warp) / 27.0).b);
  vec3 colour = mix(vec3(0.045, 0.115, 0.175), vec3(0.15, 0.30, 0.38), shades(p / 43.0).a * 0.6 + shades(below / 13.0).r * 0.4);
  colour = mix(colour, vec3(0.25, 0.42, 0.5), low * 0.5);
  colour = mix(colour, vec3(0.58, 0.72, 0.80), max(top * 0.85, hair * 0.3));
  float bubbles = smoothstep(0.5, 0.64, shades(below / 6.0).b) * smoothstep(0.55, 0.8, shades(p / 19.0).r);
  colour = mix(colour, vec3(0.55, 0.75, 0.84), bubbles * 0.5);
  // vA.x: share of the way out to the rim, where the snow piles up.
  float powder = smoothstep(0.62, 0.78, shades(turned(p) / 47.0).a * 0.7 + shades(p / 11.0).r * 0.3 + smoothstep(0.78, 1.0, vA.x) * 0.55);
  s = Surface(colour, 0.14, vec3(0.0), vec3(0.0), 1.0);
  vec2 bump = cloudSlope(p / 19.0) * 0.05;
  s.tilt = vec3(bump.x, 0.0, bump.y);
  s.glow = reflection(look, bump * 0.5, 1.0) * 0.32 * (1.0 - powder);
  coverInSnow(s, powder * 0.9);
  carve(s, vec3(0.12, 0.2, 0.27));
  #ifdef SNOW
    coverInSnow(s, smoothstep(0.45, 0.8, shades(p / 11.0).r) * 0.7);
  #endif`;

/** A river that froze as it ran: smoother than a lake, with snow blown in from both banks. vA.x is as on a running river. */
const RIVER_ICE = ICE_SURFACE.replace("smoothstep(0.78, 1.0, vA.x) * 0.55", "smoothstep(0.5, 1.0, vA.x) * 0.7");

function iceMaterial(name: "ice" | "riverIce", context: SurfaceContext): Material {
  return surfaceMaterial(context, { name, surface: name === "ice" ? ICE_SURFACE : RIVER_ICE });
}
