import { type BufferGeometry, Color, InstancedMesh, LatheGeometry, type Material, Matrix4, Mesh, type Object3D, Vector2, Vector3 } from "three";
import type { Barrier } from "../../sim/level";
import { clamp, noise, seeded } from "../../sim/random";
import type { ThemeName } from "../../sim/track/definition";
import { blur, type Track } from "../../sim/track/track";
import { MeshBuilder, sweep } from "./mesh";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";

/** Same shape as barrierSolid in sim/track/trackLevel.ts. */
export const WALL = { height: 0.95, thickness: 0.5 } as const;
/** How far the rounded top edge reaches down and in. */
const ROUND = 0.14;
const TYRE_RADIUS = 0.27;
/** Stacks further apart than this on the map go in separate batches, so the camera only draws nearby ones. */
const BATCH = 42;

/** A stretch of barrier that is all bridge or all solid ground. */
interface Run {
  readonly side: -1 | 1;
  readonly bridge: boolean;
  /** Bottom road-facing edge. A closed run repeats its first point at the end. */
  readonly points: readonly Vector3[];
  /** Unit vector from the road through the wall, per point. */
  readonly across: readonly Vector3[];
  /** How sharply the road bends beside each point, 0 to 1. */
  readonly bend: readonly number[];
}

function runsOf(barrier: Barrier, track: Track): Run[] {
  const { points, side, loop, bridge } = barrier;
  const n = points.length;
  const point = (i: number) => points[loop ? (i + n) % n : clamp(i, 0, n - 1)] ?? new Vector3();
  const across = points.map((_, i) => {
    const along = point(i + 1).clone().sub(point(i - 1)).setY(0).normalize();
    return new Vector3(-along.z, 0, along.x).multiplyScalar(side);
  });
  let near: number | undefined;
  const bend = blur(
    points.map((p) => {
      const at = track.locate(p, near);
      near = at.index;
      return Math.abs(at.sample.curvature) > 0.03 ? 1 : 0;
    }),
    3,
  );
  const count = loop ? n + 1 : n;
  const cut: { bridge: boolean; members: number[] }[] = [];
  for (let k = 0; k < count; k++) {
    const i = k % n;
    const on = bridge[i] ?? false;
    const current = cut.at(-1);
    if (current && current.bridge === on) current.members.push(i);
    else {
      // The new stretch starts where the last one ended, so there is no gap between them.
      current?.members.push(i);
      cut.push({ bridge: on, members: [i] });
    }
  }
  return cut
    .filter(({ members }) => members.length > 1)
    .map(({ bridge: on, members }) => ({
      side,
      bridge: on,
      points: members.map((i) => points[i] ?? new Vector3()),
      across: members.map((i) => across[i] ?? new Vector3()),
      bend: members.map((i) => bend[i] ?? 0),
    }));
}

export function buildWalls(track: Track, barriers: readonly Barrier[], context: SurfaceContext, trash: Trash): Object3D[] {
  const { theme } = track.def;
  const walls = new MeshBuilder();
  const steel = new MeshBuilder();
  const wood = new MeshBuilder();
  const out: Object3D[] = [];
  const tyreSpots: { position: Vector3; bend: number }[] = [];

  for (const barrier of barriers) {
    for (const run of runsOf(barrier, track)) {
      if (theme === "forest") addFence(wood, run);
      else if (run.bridge) addParapet(walls, steel, run);
      else if (theme === "autumn") collectTyreSpots(run, tyreSpots);
      else addWall(walls, run, theme === "alpine" || context.conditions.weather === "snow");
    }
  }
  const add = (builder: MeshBuilder, material: Material) => {
    if (builder.empty) return;
    const mesh = new Mesh(trash.keep(builder.build()), trash.keep(material));
    mesh.castShadow = mesh.receiveShadow = true;
    out.push(mesh);
  };
  add(walls, wallMaterial(theme, context));
  add(steel, steelMaterial(context));
  add(wood, woodMaterial(context));
  if (tyreSpots.length > 0) out.push(...tyreStacks(tyreSpots, track.def.terrain.seed, context, trash));
  return out;
}

function distancesAlong(points: readonly Vector3[]): number[] {
  let total = 0;
  return points.map((p, i) => {
    const before = points[i - 1];
    if (before) total += p.distanceTo(before);
    return total;
  });
}

const at = (run: Run, i: number, over: number, up: number) => {
  const p = run.points[i] ?? new Vector3();
  return p.clone().addScaledVector(run.across[i] ?? new Vector3(), over).setY(p.y + up);
};

function addWall(builder: MeshBuilder, run: Run, snowCap: boolean): void {
  const { height, thickness } = WALL;
  const profile: readonly (readonly [number, number])[] = [
    [0, -1], [0, height - ROUND], [ROUND * 0.3, height - ROUND * 0.3], [ROUND, height],
    [thickness - ROUND, height], [thickness - ROUND * 0.3, height - ROUND * 0.3], [thickness, height - ROUND], [thickness, -1],
  ];
  const along = distancesAlong(run.points);
  sweep(builder, {
    rings: run.points.map((_, i) => profile.map(([over, up]) => at(run, i, over, up))),
    flip: run.side < 0,
    round: true,
    data: (i, j) => {
      const [over, up] = profile[j] ?? [0, 0];
      return [[along[i] ?? 0, up, over, run.bend[i] ?? 0]];
    },
  });
  addEnds(builder, run, profile, along);
  if (snowCap) addSnowCap(builder, run, along);
}

/** Closes the wall where it stops for another road. */
function addEnds(builder: MeshBuilder, run: Run, profile: readonly (readonly [number, number])[], along: readonly number[]): void {
  const last = run.points.length - 1;
  if (run.points[0]?.equals(run.points[last] ?? new Vector3())) return;
  for (const i of [0, last]) {
    const outwards = at(run, i, 0, 0).sub(at(run, i === 0 ? 1 : last - 1, 0, 0)).normalize();
    const corners = profile.map(([over, up]) => builder.vertex(at(run, i, over, up), outwards, [along[i] ?? 0, up, over, 0]));
    const forward = (i === 0) === run.side < 0;
    for (let k = 1; k < corners.length - 1; k++) {
      const [a = 0, b = 0, c = 0] = [corners[0], corners[k], corners[k + 1]];
      if (forward) builder.triangle(a, b, c);
      else builder.triangle(a, c, b);
    }
  }
}

/** A soft lump of snow along the top. Its shader number of 2 for height marks it as snow. */
function addSnowCap(builder: MeshBuilder, run: Run, along: readonly number[]): void {
  const { height, thickness } = WALL;
  const shape: readonly (readonly [number, number])[] = [[-0.05, -0.12], [-0.06, 0.4], [0.03, 0.8], [0.17, 1], [0.34, 0.98], [0.5, 0.72], [0.57, 0.3], [0.54, -0.12]];
  sweep(builder, {
    rings: run.points.map((p, i) => {
      const deep = 0.09 + 0.24 * noise(p.x / 3.1, p.z / 3.1, 5) + 0.07 * noise(p.x / 0.9, p.z / 0.9, 6);
      return shape.map(([over, up]) => at(run, i, (over * thickness) / 0.5, height - 0.02 + up * deep));
    }),
    flip: run.side < 0,
    round: true,
    data: (i) => [[along[i] ?? 0, 2, 0.25, 0]],
  });
}

/** A bridge rail: a concrete upstand with steel posts and two tubes on top, as tall as the wall. */
function addParapet(walls: MeshBuilder, steel: MeshBuilder, run: Run): void {
  const { height, thickness } = WALL;
  const upstand = 0.34;
  const profile: readonly (readonly [number, number])[] = [[0, -1], [0, upstand - 0.03], [0.03, upstand], [thickness - 0.03, upstand], [thickness, upstand - 0.03], [thickness, -1]];
  const along = distancesAlong(run.points);
  sweep(walls, {
    rings: run.points.map((_, i) => profile.map(([over, up]) => at(run, i, over, up))),
    flip: run.side < 0,
    data: (i, j) => {
      const [over, up] = profile[j] ?? [0, 0];
      return [[along[i] ?? 0, up, over, 0]];
    },
  });
  const middle = thickness / 2;
  const tube = (centre: number, half: number, wide: number) => {
    const ring: readonly (readonly [number, number])[] = [
      [-wide, -half], [-wide, half * 0.5], [-wide * 0.6, half], [wide * 0.6, half], [wide, half * 0.5], [wide, -half], [-wide, -half],
    ];
    sweep(steel, {
      rings: run.points.map((_, i) => ring.map(([over, up]) => at(run, i, middle + over, centre + up))),
      flip: run.side < 0,
      data: (i) => [[along[i] ?? 0, centre, 0, 0]],
    });
  };
  tube(height - 0.07, 0.07, 0.13);
  tube(0.6, 0.045, 0.05);
  for (let i = 0; i < run.points.length; i++) {
    const across = run.across[i] ?? new Vector3(1, 0, 0);
    const forward = new Vector3(across.z, 0, -across.x);
    const tall = (height - 0.1 - upstand) / 2;
    steel.box(at(run, i, middle, upstand + tall), across.clone().multiplyScalar(0.05), new Vector3(0, tall, 0), forward.clone().multiplyScalar(-0.05), [along[i] ?? 0, 0.6, 0, 0]);
  }
}

/** Posts with rough poles nailed across. On a bridge the poles sit closer and the posts stand proud of the deck. */
function addFence(wood: MeshBuilder, run: Run): void {
  const { height, thickness } = WALL;
  const middle = thickness / 2;
  const along = distancesAlong(run.points);
  const uneven = (i: number, k: number) => (run.bridge ? 0 : (noise(i * 1.7, k * 5.3, 12) - 0.5) * 0.16);
  const poles = run.bridge ? [0.3, 0.6, height - 0.07] : [0.42, height - 0.14];
  poles.forEach((up, k) => {
    const thick = run.bridge && k === poles.length - 1 ? 0.1 : 0.065;
    const ring = Array.from({ length: 7 }, (_, j) => {
      const a = (-j / 6) * Math.PI * 2;
      return [Math.cos(a) * thick, Math.sin(a) * thick] as const;
    });
    sweep(wood, {
      rings: run.points.map((_, i) => ring.map(([over, rise]) => at(run, i, middle + over, up + uneven(i, k) + rise))),
      flip: run.side < 0,
      round: true,
      data: (i, j) => [[along[i] ?? 0, j / 6 + k * 3, 0, 0]],
    });
  });
  run.points.forEach((_, i) => {
    if (!run.bridge && i % 2 === 1 && i < run.points.length - 1) return;
    const across = run.across[i] ?? new Vector3(1, 0, 0);
    const forward = new Vector3(across.z, 0, -across.x);
    const tall = (height + 0.55) / 2;
    const lean = run.bridge ? new Vector3() : across.clone().multiplyScalar((noise(i * 3.1, 2, 7) - 0.5) * 0.18);
    wood.box(at(run, i, middle + 0.1, tall - 0.5), across.clone().multiplyScalar(0.075), new Vector3(0, tall, 0).add(lean), forward.multiplyScalar(-0.075), [i * 2.3, 0.5, 1, 0]);
  });
}

function woodMaterial(context: SurfaceContext): Material {
  return surfaceMaterial(context, {
    name: "fence",
    surface: /* glsl */ `
      // vA: metres along a pole, its number and how far round, 1 for a post
      float grain = shades(mix(vec2(vA.x / 4.0, vA.y / 1.3), vec2(vA.x, vWorld.y / 3.0), vA.z)).r;
      vec4 broad = shades(vWorld.xz / 5.0);
      s.colour = mix(vec3(0.125, 0.105, 0.085), vec3(0.34, 0.31, 0.27), grain * 0.65 + broad.r * 0.35);
      // Moss on the weather side.
      s.colour = mix(s.colour, vec3(0.09, 0.105, 0.045), smoothstep(0.55, 0.8, broad.a) * smoothstep(-0.2, 0.6, vUpward.y) * 0.6);
      s.rough = 0.92;
      #ifdef RAIN
        s.colour *= 0.62;
        s.rough = 0.55;
      #endif
      #ifdef SNOW
        coverInSnow(s, smoothstep(0.3, 0.8, vUpward.y) * 0.95);
      #endif`,
  });
}

const WALL_SURFACES: Record<ThemeName, string> = {
  coast: /* glsl */ `s.colour = plain(vec3(0.13, 0.13, 0.135), vec3(0.235, 0.232, 0.225));`,
  // Only bridges, since the rest is tyres.
  autumn: /* glsl */ `s.colour = plain(vec3(0.19, 0.185, 0.17), vec3(0.32, 0.30, 0.26));`,
  alpine: /* glsl */ `
    s.colour = plain(vec3(0.20, 0.22, 0.25), vec3(0.32, 0.34, 0.37));
    if (up > 1.5) { s.colour = vec3(0.0); coverInSnow(s, 1.0); }
    else coverInSnow(s, smoothstep(0.5, 0.75, shades(vWorld.xz / 5.0 + up * 0.1).r) * smoothstep(0.45, 0.0, up) * 0.85);`,
  docks: /* glsl */ `
    s.colour = plain(vec3(0.21, 0.21, 0.21), vec3(0.36, 0.355, 0.34));
    float paint = smoothstep(0.24, 0.4, shades(vec2(alongWall / 5.0, up / 3.0)).r * 0.6 + shades(vWorld.xz / 1.7).g * 0.4);
    // Hazard stripes round the corners, a plain yellow top edge everywhere else.
    float corner = step(0.5, vA.w);
    float slant = (alongWall + (up + over) * 0.9) / 1.5;
    float black = clamp((abs(fract(slant) - 0.5) - 0.25) / max(fwidth(slant), 1e-3) + 0.5, 0.0, 1.0);
    vec3 yellow = vec3(0.62, 0.36, 0.035);
    vec3 hazard = mix(yellow, vec3(0.012), black);
    float reach = mix(step(0.86, up), step(0.42, up), corner);
    s.colour = mix(s.colour, mix(yellow, hazard, corner), reach * paint * 0.95);`,
  // All wood there.
  forest: "",
  savanna: /* glsl */ `
    // Field stones stacked without mortar.
    vec2 face = vec2(alongWall, up + over) / 5.2;
    float joint = smoothstep(0.02, 0.12, shades(face).b);
    float each = shades(face * 0.37 + 0.2).a;
    s.colour = mix(vec3(0.20, 0.125, 0.085), vec3(0.42, 0.31, 0.23), each * 0.6 + shades(face * 3.1).g * 0.4);
    s.colour *= mix(0.32, 1.0, joint) * mix(0.6, 1.0, smoothstep(-0.05, 0.4, up));`,
};

function wallMaterial(theme: ThemeName, context: SurfaceContext): Material {
  return surfaceMaterial(context, {
    name: `wall:${theme}`,
    functions: /* glsl */ `
      #define alongWall vA.x
      #define up vA.y
      #define over vA.z
      /** Cast concrete: panels, rain streaks, grime at the foot and a pale worn edge on top. */
      vec3 plain(vec3 dark, vec3 light) {
        vec4 broad = shades(vWorld.xz / 23.0 + up * 0.02);
        float streak = shades(vec2(alongWall / 6.0, up / 26.0)).r;
        float grain = shades(vec2(alongWall, up + over) / 2.1).g;
        float panel = hash1(floor(alongWall / 4.0));
        vec3 colour = mix(dark, light, broad.a * 0.45 + panel * 0.25 + streak * 0.3) * (0.82 + 0.36 * grain);
        float side = step(up, 0.93);
        colour *= mix(1.0, 0.62, side * smoothstep(0.45, 0.85, streak));
        colour *= mix(1.0, 0.5, smoothstep(0.35, -0.1, up));
        colour = mix(colour, light * 1.35, smoothstep(0.87, 0.93, up) * 0.55);
        colour *= 1.0 - 0.7 * band(abs(fract(alongWall / 4.0) - 0.5) * 4.0 - 2.0, 0.018);
        return colour;
      }`,
    surface: /* glsl */ `
      ${WALL_SURFACES[theme]}
      s.rough = up > 1.5 ? 0.88 : 0.82;
      #ifdef RAIN
        if (up < 1.5) { s.colour *= 0.62; s.rough = 0.38; }
      #endif
      #ifdef SNOW
        if (up > 1.5) coverInSnow(s, 1.0);
        else coverInSnow(s, smoothstep(0.5, 0.95, vUpward.y) * smoothstep(0.25, 0.45, shades(vWorld.xz / 4.0).r) * 0.95);
      #endif`,
  });
}

function steelMaterial(context: SurfaceContext): Material {
  return surfaceMaterial(context, {
    name: "steel",
    settings: { metalness: 0.15 },
    surface: /* glsl */ `
      float rust = smoothstep(0.66, 0.85, shades(vec2(vA.x / 5.0, vA.y * 2.0 + vWorld.y / 3.0)).r);
      s.colour = mix(vec3(0.62, 0.64, 0.64), vec3(0.16, 0.06, 0.025), rust * 0.8);
      s.rough = mix(0.36, 0.85, rust);
      #ifdef SNOW
        coverInSnow(s, smoothstep(0.6, 0.95, vUpward.y) * 0.95);
      #endif`,
  });
}

/* Tyres ------------------------------------------------------------------------------------------- */

function collectTyreSpots(run: Run, out: { position: Vector3; bend: number }[]): void {
  const along = distancesAlong(run.points);
  const total = along.at(-1) ?? 0;
  const count = Math.max(1, Math.floor(total / (TYRE_RADIUS * 2 - 0.01)));
  let i = 0;
  for (let k = 0; k < count; k++) {
    const d = ((k + 0.5) / count) * total;
    while (i < run.points.length - 2 && (along[i + 1] ?? 0) < d) i++;
    const from = along[i] ?? 0;
    const t = (d - from) / Math.max(1e-6, (along[i + 1] ?? from) - from);
    out.push({
      position: at(run, i, WALL.thickness / 2, 0).lerp(at(run, i + 1, WALL.thickness / 2, 0), t),
      bend: run.bend[i] ?? 0,
    });
  }
}

/** Four tyres on top of each other as one turned shape, sunk a little into the ground. */
function stackGeometry(): BufferGeometry {
  const levels = 4;
  const foot = 0.12;
  const thick = (WALL.height + foot) / levels;
  const points: Vector2[] = [];
  for (let level = 0; level < levels; level++) {
    const y = level * thick - foot;
    points.push(new Vector2(TYRE_RADIUS * 0.82, y), new Vector2(TYRE_RADIUS * 1.03, y + thick * 0.5));
  }
  const top = WALL.height;
  points.push(
    new Vector2(TYRE_RADIUS * 0.8, top), new Vector2(TYRE_RADIUS * 0.56, top - 0.01), new Vector2(TYRE_RADIUS * 0.5, top - 0.18), new Vector2(0, top - 0.18),
  );
  return new LatheGeometry(points, 10);
}

function tyreStacks(spots: readonly { position: Vector3; bend: number }[], seed: number, context: SurfaceContext, trash: Trash): Object3D[] {
  const geometry = trash.keep(stackGeometry());
  const material = trash.keep(
    surfaceMaterial(context, {
      name: "tyres",
      settings: { color: "#ffffff" },
      surface: /* glsl */ `
        float worn = shades(vWorld.xz / 2.7 + vWorld.y * 0.3).r;
        // Painted stacks have a bright instance colour, which reaches here through vColor.
        s.colour = vColor.rgb * (0.65 + 0.7 * worn);
        float painted = step(0.1, max(vColor.r, vColor.b));
        s.colour = mix(s.colour, vec3(0.02), painted * smoothstep(0.6, 0.78, worn));
        s.colour = mix(s.colour, vec3(0.13, 0.085, 0.045), smoothstep(0.55, 0.9, shades(vWorld.xz / 11.0).a) * 0.4 * (1.0 - painted));
        s.rough = 0.78;
        #ifdef RAIN
          s.colour *= 0.7;
          s.rough = 0.35;
        #endif
        #ifdef SNOW
          coverInSnow(s, smoothstep(0.35, 0.8, vUpward.y) * smoothstep(0.15, 0.4, worn) * 0.95);
        #endif`,
    }),
  );
  const batches = new Map<string, { position: Vector3; bend: number }[]>();
  for (const spot of spots) {
    const key = `${Math.floor(spot.position.x / BATCH)},${Math.floor(spot.position.z / BATCH)}`;
    const batch = batches.get(key);
    if (batch) batch.push(spot);
    else batches.set(key, [spot]);
  }
  const random = seeded(seed);
  const rubber = new Color("#26272a");
  const paints = [new Color("#c2602a"), new Color("#ddd4c0")];
  const matrix = new Matrix4();
  const colour = new Color();
  return [...batches.values()].map((batch) => {
    const mesh = trash.keep(new InstancedMesh(geometry, material, batch.length));
    batch.forEach(({ position, bend }, i) => {
      matrix.makeRotationY(random() * 6.28).setPosition(position.x + (random() - 0.5) * 0.04, position.y, position.z + (random() - 0.5) * 0.04);
      mesh.setMatrixAt(i, matrix);
      // Every few stacks in the corners are painted, in pairs of orange and cream.
      const painted = bend > 0.5 && Math.floor(i / 3) % 3 === 0;
      mesh.setColorAt(i, painted ? (paints[Math.floor(i / 9) % 2] ?? rubber) : colour.copy(rubber).multiplyScalar(0.7 + random() * 0.6));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  });
}
