import { type BufferGeometry, Mesh, type Object3D, Vector3 } from "three";
import type { Level } from "../../sim/level";
import { clamp, fbm, mix, smoothstep } from "../../sim/random";
import type { ThemeName } from "../../sim/track/definition";
import type { Terrain } from "../../sim/track/terrain";
import { buildCliffs, type Land, isCliff, reliefOf } from "./cliffs";
import { type Data4, MeshBuilder, sweep } from "./mesh";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";

/** Metres from the nearest road where the harbour ends. Just inside the drop in terrain.ts. */
const QUAY_EDGE = 32;
const DRY = 50;

/** Metres above the water at the nearest shore, or a large number well away from any. */
export function heightOverWater(level: Level, x: number, y: number, z: number): number {
  let out = level.seaLevel === null ? DRY : y - level.seaLevel;
  for (const lake of level.lakes) {
    const d = Math.hypot(x - lake.x, z - lake.z) / lake.radius;
    if (d < 1.7) out = mix(Math.min(out, y - lake.level), out, smoothstep(1.35, 1.7, d));
  }
  for (const river of level.rivers) {
    const place = river.locate(x, z);
    if (place && place.outside < 7) out = mix(Math.min(out, y - place.sample.level), out, smoothstep(3, 7, place.outside));
  }
  return clamp(out, -DRY, DRY);
}

/**
 * Heights as drawn. A lake can lie higher than the land next to it, so it gets a bank to hold the
 * water in, broken only where a river comes in or leaves. That is far from any road, so it doesn't matter that physics has no bank there.
 */
export function drawnHeights({ lakes, rivers, seaLevel }: Level, terrain: Terrain): Float32Array {
  const { columns, cell, originX, originZ, heights } = terrain;
  return heights.map((height, i) => {
    const x = originX + (i % columns) * cell;
    const z = originZ + Math.floor(i / columns) * cell;
    return lakes.reduce((h, lake) => {
      if (lake.level === seaLevel) return h;
      const d = Math.hypot(x - lake.x, z - lake.z) / lake.radius;
      const bank = smoothstep(0.93, 1.06, d) * smoothstep(1.6, 1.16, d);
      if (bank <= 0 || rivers.some((river) => (river.locate(x, z)?.outside ?? Infinity) < 1.6)) return h;
      return Math.max(h, mix(h, lake.level + 0.5, bank));
    }, height);
  });
}

export function buildGround(level: Level, terrain: Terrain, heights: Float32Array, theme: ThemeName, context: SurfaceContext, trash: Trash): Object3D[] {
  const material = trash.keep(groundMaterial(theme, context));
  const add = (geometry: BufferGeometry) => {
    const mesh = new Mesh(trash.keep(geometry), material);
    mesh.receiveShadow = true;
    return mesh;
  };
  if (theme === "docks") {
    const { ground, quay } = harbour(level, terrain);
    const wall = new Mesh(trash.keep(quay.build()), trash.keep(quayMaterial(context)));
    wall.castShadow = wall.receiveShadow = true;
    return [add(ground.build()), wall];
  }
  const land = landOf(level, terrain, heights);
  const relief = reliefOf(terrain, heights);
  const builder = new MeshBuilder();
  for (let i = 0; i < heights.length; i++) builder.vertex(land.point(i), land.normal(i), land.data(i));
  // Same triangles as physics uses, apart from the cliffs.
  const { indices } = terrain.surface();
  for (let t = 0; t < indices.length; t += 3) {
    const [a = 0, b = 0, c = 0] = [indices[t], indices[t + 1], indices[t + 2]];
    if (!isCliff(relief, a, b, c)) builder.triangle(a, b, c);
  }
  const out: Object3D[] = [add(builder.build()), ...buildCliffs(terrain, relief, land, trash.keep(cliffMaterial(theme, context)), trash)];
  if (level.seaLevel === null) out.push(add(horizon(terrain, theme).build()));
  return out;
}

function landOf(level: Level, { columns, rows, cell, originX, originZ, roadDistance }: Terrain, heights: Float32Array): Land {
  const height = (c: number, r: number) => heights[clamp(r, 0, rows - 1) * columns + clamp(c, 0, columns - 1)] ?? 0;
  const point = (i: number) => new Vector3(originX + (i % columns) * cell, heights[i] ?? 0, originZ + Math.floor(i / columns) * cell);
  return {
    point,
    toRiver: ({ x, z }) => Math.min(Infinity, ...level.rivers.map((river) => river.locate(x, z)?.outside ?? Infinity)),
    normal: (i) => {
      const [c, r] = [i % columns, Math.floor(i / columns)];
      return new Vector3(height(c - 1, r) - height(c + 1, r), 2 * cell, height(c, r - 1) - height(c, r + 1)).normalize();
    },
    data: (i): Data4 => {
      const { x, y, z } = point(i);
      return [roadDistance[i] ?? 0, heightOverWater(level, x, y, z), hollowAt(height, i % columns, Math.floor(i / columns)), 0];
    },
  };
}

/** How far a point lies below the land 7 m around it: 1 in a hollow, below 0 on a crest. */
function hollowAt(height: (c: number, r: number) => number, c: number, r: number): number {
  const around = height(c - 3, r) + height(c + 3, r) + height(c, r - 3) + height(c, r + 3) + height(c - 2, r - 2) + height(c + 2, r - 2) + height(c - 2, r + 2) + height(c + 2, r + 2);
  return clamp((around / 8 - height(c, r)) / 0.6, -0.4, 1);
}

/** Hills that carry on past the edge of the playable ground, so the world never just stops. */
function horizon(terrain: Terrain, theme: ThemeName): MeshBuilder {
  const { columns, rows, cell, originX, originZ } = terrain;
  const halfWidth = ((columns - 1) * cell) / 2;
  const halfDepth = ((rows - 1) * cell) / 2;
  const centre = { x: originX + halfWidth, z: originZ + halfDepth };
  const border: [number, number][] = [];
  for (let c = 0; c < columns - 1; c++) border.push([(c / (columns - 1)) * 2 - 1, -1]);
  for (let r = 0; r < rows - 1; r++) border.push([1, (r / (rows - 1)) * 2 - 1]);
  for (let c = columns - 1; c > 0; c--) border.push([(c / (columns - 1)) * 2 - 1, 1]);
  for (let r = rows - 1; r > 0; r--) border.push([-1, (r / (rows - 1)) * 2 - 1]);

  const peaks = theme === "alpine" ? 95 : 34;
  const rings = [0, 14, 32, 60, 100, 160, 260, 420, 700];
  const point = (ring: number, i: number) => {
    const [u, v] = border[(i + border.length) % border.length] ?? [0, 0];
    const out = rings[clamp(ring, 0, rings.length - 1)] ?? 0;
    const x = centre.x + u * (halfWidth + out);
    const z = centre.z + v * (halfDepth + out);
    const start = terrain.heightAt(x, z);
    const rise = smoothstep(0, 300, out) * peaks * (0.25 + 1.3 * fbm(x / 120, z / 120, 77)) + smoothstep(0, 60, out) * (fbm(x / 40, z / 40, 78) - 0.5) * 14;
    return new Vector3(x, start + rise, z);
  };
  const builder = new MeshBuilder();
  for (let ring = 0; ring < rings.length; ring++) {
    for (let i = 0; i <= border.length; i++) {
      const sideways = point(ring, i + 1).sub(point(ring, i - 1));
      const outwards = point(ring + 1, i).sub(point(ring === 0 ? 0 : ring - 1, i));
      builder.vertex(point(ring, i), outwards.cross(sideways).negate().normalize(), [80, DRY, 0, 0]);
      if (ring === 0 || i === 0) continue;
      const row = border.length + 1;
      const here = ring * row + i;
      builder.quad(here - row - 1, here - row, here - 1, here);
    }
  }
  return builder;
}

/** Ground cut off cleanly along the harbour edge, and the wall that stands there. */
function harbour(level: Level, terrain: Terrain): { ground: MeshBuilder; quay: MeshBuilder } {
  const { columns, cell, originX, originZ, heights, roadDistance } = terrain;
  const ground = new MeshBuilder();
  const up = new Vector3(0, 1, 0);
  /** Like the distance to the road, but it also passes QUAY_EDGE where a basin begins. */
  const reach = roadDistance.map((d, i) => {
    const [x, z] = [originX + (i % columns) * cell, originZ + Math.floor(i / columns) * cell];
    return Math.max(d, ...level.lakes.map((l) => QUAY_EDGE + l.radius - Math.max(Math.abs(x - l.x), Math.abs(z - l.z))));
  });
  const inside = (i: number) => (reach[i] ?? 0) < QUAY_EDGE;
  const top = level.track ? Math.min(...level.track.samples.map((s) => s.position.y)) - 0.1 : 0;
  /** 1 within 12 m of the water, where the cranes run, and 0 inland. */
  const waterside = (i: number) => {
    const [c, r] = [i % columns, Math.floor(i / columns)];
    for (let dr = -5; dr <= 5; dr++) {
      for (let dc = -5; dc <= 5; dc++) {
        const [cc, rr] = [c + dc, r + dr];
        if (dc * dc + dr * dr <= 25 && cc >= 0 && rr >= 0 && cc < columns && (reach[rr * columns + cc] ?? 0) >= QUAY_EDGE) return 1;
      }
    }
    return 0;
  };
  const corner = (i: number) => new Vector3(originX + (i % columns) * cell, inside(i) ? (heights[i] ?? 0) : top, originZ + Math.floor(i / columns) * cell);
  const made = new Map<number, number>();
  const vertexAt = (i: number) => {
    const known = made.get(i);
    if (known !== undefined) return known;
    const p = corner(i);
    const index = ground.vertex(p, up, [roadDistance[i] ?? 0, p.y - (level.seaLevel ?? 0), waterside(i), 0]);
    made.set(i, index);
    return index;
  };
  /** Pieces of the edge, from the border between two grid points to the next. Land is on the left. */
  const next = new Map<string, { to: string; from: Vector3 }>();

  const { indices } = terrain.surface();
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t] ?? 0, indices[t + 1] ?? 0, indices[t + 2] ?? 0];
    const kept = tri.filter(inside).length;
    if (kept === 0) continue;
    if (kept === 3) {
      ground.triangle(vertexAt(tri[0] ?? 0), vertexAt(tri[1] ?? 0), vertexAt(tri[2] ?? 0));
      continue;
    }
    const polygon: number[] = [];
    let leaving = { key: "", at: new Vector3() };
    let entering = "";
    for (let k = 0; k < 3; k++) {
      const a = tri[k] ?? 0;
      const b = tri[(k + 1) % 3] ?? 0;
      if (inside(a)) polygon.push(vertexAt(a));
      if (inside(a) === inside(b)) continue;
      const da = reach[a] ?? 0;
      const cut = corner(a).lerp(corner(b), (QUAY_EDGE - da) / ((reach[b] ?? 0) - da));
      polygon.push(ground.vertex(cut, up, [QUAY_EDGE, cut.y - (level.seaLevel ?? 0), 1, 0]));
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (inside(a)) leaving = { key, at: cut };
      else entering = key;
    }
    for (let k = 1; k < polygon.length - 1; k++) ground.triangle(polygon[0] ?? 0, polygon[k] ?? 0, polygon[k + 1] ?? 0);
    next.set(leaving.key, { to: entering, from: leaving.at });
  }
  return { ground, quay: quayWall(next) };
}

function quayWall(next: Map<string, { to: string; from: Vector3 }>): MeshBuilder {
  const quay = new MeshBuilder();
  while (next.size > 0) {
    const points: Vector3[] = [];
    let key = next.keys().next().value;
    while (key !== undefined) {
      const piece = next.get(key);
      if (!piece) break;
      next.delete(key);
      const last = points.at(-1);
      // The grid leaves some very short pieces, which would twist the wall.
      if (!last || last.distanceTo(piece.from) > 0.9) points.push(piece.from);
      key = piece.to;
    }
    const first = points[0];
    if (!first || points.length < 4) continue;
    points.push(first);
    addQuay(quay, points);
  }
  return quay;
}

function addQuay(quay: MeshBuilder, points: readonly Vector3[]): void {
  const n = points.length - 1;
  const point = (i: number) => points[((i % n) + n) % n] ?? new Vector3();
  const outwards = (i: number) => {
    const along = point(i + 1).clone().sub(point(i - 1)).setY(0).normalize();
    return new Vector3(-along.z, 0, along.x);
  };
  const profile: readonly (readonly [number, number])[] = [[-1.5, 0.015], [-0.52, 0.015], [-0.48, 0.24], [0.1, 0.24], [0.16, 0.18], [0.16, -0.6], [0.02, -0.66], [0.02, -7]];
  let total = 0;
  const along = points.map((p, i) => {
    const before = points[i - 1];
    if (before) total += p.distanceTo(before);
    return total;
  });
  sweep(quay, {
    rings: points.map((p, i) => profile.map(([over, up]) => p.clone().addScaledVector(outwards(i), over).setY(p.y + up))),
    data: (i, j) => {
      const [over, up] = profile[j] ?? [0, 0];
      return [[along[i] ?? 0, up, over, 0]];
    },
  });
  // Rubber fenders for boats to lean on.
  let due = 3;
  points.forEach((p, i) => {
    if ((along[i] ?? 0) < due) return;
    due += 6.5;
    const out = outwards(i);
    quay.box(p.clone().addScaledVector(out, 0.3).setY(p.y - 1.5), out.clone().multiplyScalar(0.24), new Vector3(0, 1.1, 0), new Vector3(-out.z, 0, out.x), [along[i] ?? 0, -1, 0, 1]);
  });
}

const GROUND_FUNCTIONS = /* glsl */ `
  #define roadDistance vA.x
  #define overWater vA.y
  #define hollow vA.z

  #ifdef CLIFF
    // vB: 0 in a crack to 1 on a slab, metres above the foot, metres below the rim, how level it lies
    #define levelness vB.w
    /** Rock seen from the side it faces, so nothing stretches down a wall. */
    vec4 rockShades(float size) {
      vec3 side = pow(abs(vUpward), vec3(3.0));
      side /= side.x + side.y + side.z;
      return shades(vWorld.zy / size) * side.x + shades(vWorld.xz / size + 0.3) * side.y + shades(vWorld.xy / size + 0.6) * side.z;
    }
    vec3 rock(vec3 dark, vec3 light) {
      vec4 broad = rockShades(23.0);
      vec4 near = rockShades(6.1);
      vec4 fine = rockShades(1.9);
      float split = 1.0 - smoothstep(0.0, 0.07, rockShades(29.0).b);
      vec3 colour = mix(dark, light, clamp(broad.a * 0.55 + near.r * 0.45 + (fine.g - 0.5) * 0.3, 0.0, 1.0));
      colour *= (0.72 + 0.5 * fine.g) * (1.0 - 0.55 * split * step(0.4, near.a));
      // Damp stains run down from the ledges.
      float stain = smoothstep(0.52, 0.8, shades(vec2((vWorld.x + vWorld.z) / 9.0, vWorld.y / 53.0)).r);
      colour *= 1.0 - 0.35 * stain;
      colour *= mix(0.42, 1.0, vB.x);
      return colour * mix(0.5, 1.0, smoothstep(-0.2, 2.2, vB.y));
    }
    /** Chips and hollows as a slope, in world space. */
    vec3 chips() {
      vec3 side = pow(abs(vUpward), vec3(3.0));
      side /= side.x + side.y + side.z;
      vec4 x = texture2D(uSlopes, vWorld.zy / 7.0) * 2.0 - 1.0;
      vec4 y = texture2D(uSlopes, vWorld.xz / 7.0) * 2.0 - 1.0;
      vec4 z = texture2D(uSlopes, vWorld.xy / 7.0) * 2.0 - 1.0;
      vec2 a = (x.xy + x.zw * 0.6) * side.x, b = (y.xy + y.zw * 0.6) * side.y, c = (z.xy + z.zw * 0.6) * side.z;
      return vec3(b.x + c.x, a.y + c.y, a.x + b.y) * 0.42;
    }
    /** Level ledges keep some of the ground, and tufts of it hang over the rim. */
    float steepness() {
      float ragged = shades(vWorld.xz / 9.0).r - 0.5;
      float ledge = smoothstep(0.9, 0.74, levelness + ragged * 0.2);
      float hanging = smoothstep(0.0, 0.3, vB.z - 0.25 - 1.9 * max(0.0, shades(vWorld.xz / 6.3).a - 0.35));
      return ledge * mix(1.0, hanging, smoothstep(0.2, 0.5, levelness));
    }
  #else
  #define levelness vUpward.y
  /** Banks too low for real rock. */
  vec3 rock(vec3 dark, vec3 light) {
    vec2 face = vec2((vWorld.x + vWorld.z) * 0.7, vWorld.y * 1.6);
    vec4 a = shades(face / 17.0);
    vec4 b = shades(turned(face) / 5.0);
    float split = 1.0 - smoothstep(0.0, 0.09, shades(face / 38.0 + a.rg * 0.03).b);
    vec3 colour = mix(dark, light, a.r * 0.6 + b.a * 0.4);
    return colour * (0.7 + 0.5 * b.g) * (1.0 - split * 0.6);
  }
  float steepness() { return smoothstep(0.93, 0.85, levelness + (shades(vWorld.xz / 9.0).r - 0.5) * 0.14); }
  #endif
  void bareRock(inout Surface s, vec3 dark, vec3 light, float amount) {
    if (amount <= 0.0) return;
    s.colour = mix(s.colour, rock(dark, light), amount);
    #ifdef CLIFF
      s.tilt = mix(s.tilt, chips(), amount);
      s.rough = mix(s.rough, 0.88, amount);
    #endif
  }
  /** Bare earth trodden along the foot of the wall. */
  float wallBase() { return smoothstep(4.6, 2.4, roadDistance + (shades(vWorld.xz / 23.0).a - 0.5) * 4.5 + (shades(vWorld.xz / 5.0).r - 0.5) * 0.9); }

  /** "green" is how much of the field is fresh rather than dry. */
  Surface meadow(vec3 deep, vec3 fresh, vec3 dry, vec3 earth, float green) {
    vec2 p = vWorld.xz;
    vec4 wide = shades(p / 83.0);
    vec4 near = shades(turned(p) / 19.0);
    vec4 tuft = shades(p / 4.7);
    vec4 clump = shades(turned(p) / 7.9);
    vec4 field = shades(p / 61.0 + 0.37);
    float blade = shades(turned(p) / vec2(4.7, 9.1)).g * 0.6 + shades(p / vec2(12.7, 6.3)).g * 0.4;
    // Water gathers in hollows and leaves crests and sunny slopes, which run to the south here.
    float moist = hollow * 0.3 - vUpward.z * 0.9;
    vec3 colour = mix(deep, fresh, smoothstep(0.1, 0.8, wide.r * 0.6 + near.r * 0.25 + clump.r * 0.15 - max(moist, 0.0) * 0.5));
    colour = mix(colour, dry, smoothstep(green, green + 0.3, wide.a * 0.6 + near.a * 0.4 - moist) * 0.85);
    colour *= 0.62 + 0.12 * clump.a + 0.8 * smoothstep(0.15, 0.85, blade);
    // Bare patches are few and large, with grass thinning out around them.
    float bare = field.a * 0.62 + near.r * 0.2 + tuft.a * 0.18 - hollow * 0.05;
    // A path that people have trodden along the track, coming and going.
    float path = abs(roadDistance - 8.5 - (wide.g - 0.5) * 0.4 - (field.r - 0.5) * 5.0) + (tuft.r - 0.5) * 0.8;
    float trodden = smoothstep(1.15, 0.45, path) * smoothstep(0.3, 0.5, wide.a + (near.a - 0.5) * 0.4);
    float soil = max(max(smoothstep(0.62, 0.74, bare), wallBase()), trodden * 0.85);
    vec3 ground = earth * (0.6 + 0.7 * tuft.g) * (0.8 + 0.4 * near.r) * (1.0 + 0.25 * trodden);
    colour = mix(colour, ground, soil);
    // Folds in the land, stronger than the light alone shows them from this high up.
    colour *= (1.0 - 0.34 * hollow) * (0.8 + 0.4 * field.g * 0.3 + 0.28 * wide.r) * clamp(1.0 - 1.1 * vUpward.x + 0.5 * vUpward.z, 0.6, 1.14);
    vec2 bump = grainSlope(p / 2.2) * 0.5 + cloudSlope(p / 6.0) * 0.22;
    return Surface(colour, 0.95, vec3(bump.x, 0.0, bump.y), vec3(0.0), 1.0);
  }

  /** "blown" is how high above the water loose sand still lies in patches. */
  void shore(inout Surface s, vec3 sand, float reach, float blown) {
    if (overWater > max(reach * 1.45, blown)) return;
    vec2 p = vWorld.xz;
    vec4 drift = shades(p / 23.0);
    float beach = smoothstep(reach, reach * 0.62, overWater + (drift.r - 0.5) * reach * 0.9);
    beach = max(beach, smoothstep(0.64, 0.82, drift.a * 0.65 + drift.r * 0.3 + shades(turned(p) / 3.3).r * 0.12 - smoothstep(reach, blown, overWater) * 0.5) * 0.8 * step(overWater, blown));
    float ripple = shades(p / 11.0).r;
    vec3 dry = sand * (0.78 + 0.34 * ripple) * (0.86 + 0.24 * shades(p / 2.1).g);
    float pebbles = smoothstep(0.5, 0.62, shades(turned(p) / 7.0).b) * smoothstep(0.5, 0.75, shades(p / 31.0).a);
    dry = mix(dry, vec3(0.30, 0.27, 0.24) * (0.6 + 0.8 * shades(p / 5.0).r), pebbles * 0.7);
    float damp = smoothstep(0.42, 0.1, overWater + (ripple - 0.5) * 0.25);
    dry = mix(dry, dry * vec3(0.48, 0.45, 0.42), damp);
    s.colour = mix(s.colour, dry, beach);
    s.rough = mix(s.rough, mix(0.95, 0.4, damp), beach);
    s.tilt *= 1.0 - beach * 0.6;
  }

  void groundWeather(inout Surface s, float amount) {
    #ifdef RAIN
      s.colour *= 0.66;
      s.rough = min(s.rough, 0.62);
    #endif
    #ifdef SNOW
      vec2 p = vWorld.xz;
      float peek = shades(p / 8.0).r * 0.5 + shades(turned(p) / 2.9).g * 0.3 + shades(p / 37.0).a * 0.25;
      float lying = smoothstep(0.24, 0.44, peek) * smoothstep(0.62, 0.86, levelness) * smoothstep(0.05, 0.5, overWater);
      coverInSnow(s, lying * amount);
    #endif
  }
`;

/** The harbour floor: paving, painted bays, stains and crane rails, all laid out on a grid of yards. */
const DOCK_FUNCTIONS = /* glsl */ `
  #define waterside step(0.5, vA.z)
  const vec2 YARD = vec2(37.0, 29.0);
  const vec2 YARD_ORIGIN = vec2(11.0, 8.0);
  struct Yard { float tone; float tarmac; float joint; float toJoint; };

  /** A line with a soft edge of one pixel. Unlike band() it stays clean where a pattern jumps. */
  float stroke(float x, float halfWidth) {
    float soft = max(length(fwidth(vWorld.xz)) * 0.7, 1e-4);
    // Thin lines fade with distance instead of breaking up.
    return clamp((halfWidth - abs(x)) / soft + 0.5, 0.0, 1.0) * min(1.0, halfWidth * 2.0 / soft);
  }

  Yard yardAt(vec2 p) {
    vec2 q = (p + YARD_ORIGIN) / YARD;
    vec2 cell = floor(q);
    vec2 at = fract(q) * YARD;
    float kind = hash2(cell);
    vec2 size = kind < 0.3 ? vec2(YARD.x / 5.0, YARD.y / 4.0) : kind < 0.55 ? vec2(YARD.x / 3.0, YARD.y / 7.0) : vec2(YARD.x / 8.0, YARD.y / 3.0);
    vec2 slab = at / size;
    // Every other row starts half a slab along.
    if (kind > 0.3 && kind < 0.55) slab.x += mod(floor(slab.y), 2.0) * 0.5;
    float luck = hash2(floor(slab) + cell * 17.0);
    // Now and then a slab was relaid, and is still pale, or has gone dark.
    float tone = luck * 0.6 + hash2(cell + 5.0) * 0.4 + step(0.93, luck) * 0.5 - step(luck, 0.08) * 0.5;
    vec2 gap = (0.5 - abs(fract(slab) - 0.5)) * size;
    vec2 rim = min(at, YARD - at);
    float tarmac = step(0.76, kind);
    float toJoint = mix(min(gap.x, gap.y), min(rim.x, rim.y), tarmac);
    float joint = stroke(toJoint, 0.045);
    return Yard(mix(tone, hash2(cell + 5.0), tarmac), tarmac, joint, toJoint);
  }

  /** Oil under where things were parked, and black rings where a truck or a fool turned round. */
  float yardStains(vec2 p, vec4 near, vec4 fine) {
    vec2 q = p / 6.2;
    vec2 cell = floor(q);
    float luck = hash2(cell + 2.7);
    vec2 away = (fract(q) - 0.35 - 0.3 * vec2(luck, hash2(cell + 9.1))) * 6.2;
    float size = 0.35 + 1.1 * fract(luck * 7.3);
    float oil = smoothstep(size, size * 0.35, length(away) + (fine.r - 0.5) * 0.9) * step(0.62, luck) * 0.75;
    vec2 yard = floor((p + YARD_ORIGIN) / YARD);
    vec2 centre = (yard + 0.3 + 0.4 * vec2(hash2(yard + 1.3), hash2(yard + 6.1))) * YARD - YARD_ORIGIN;
    vec2 out2 = p - centre;
    float ring = length(out2 + (near.ra - 0.5) * 0.5) - 4.5 - 3.5 * hash2(yard + 3.9);
    float tyres = max(stroke(ring, 0.14), stroke(ring - 1.5, 0.14));
    return max(oil, tyres * smoothstep(0.35, 0.7, near.g * 0.3 + near.r * 0.8) * 0.75);
  }

  /** Markings, as colour and strength. */
  vec4 yardPaint(vec2 p) {
    vec2 q = (p + YARD_ORIGIN) / YARD;
    vec2 cell = floor(q);
    vec2 at = fract(q) * YARD;
    float kind = hash2(cell + 21.0);
    float yellow = 0.0;
    float white = 0.0;
    if (kind < 0.7) {
      // Bays along one side: short ones for cars, long ones for containers.
      vec2 bay = kind < 0.35 ? vec2(3.3, 6.0) : vec2(4.1, 13.0);
      float count = floor((YARD.x - 5.0) / bay.x);
      vec2 b = at - vec2(2.5, 2.2);
      float inside = step(-0.09, b.x) * step(b.x, count * bay.x + 0.09);
      float across = (0.5 - abs(fract(b.x / bay.x) - 0.5)) * bay.x;
      white = stroke(across, 0.08) * step(0.0, b.y) * step(b.y, bay.y) * inside;
      white = max(white, stroke(b.y, 0.08) * inside);
    }
    // Keep clear: a hatched box.
    vec2 box = abs(at - vec2(9.0 + 18.0 * hash2(cell + 33.0), 21.5)) - vec2(5.0, 2.6);
    float edge = max(box.x, box.y);
    if (hash2(cell + 40.0) < 0.6) {
      float stripes = stroke((abs(fract((at.x + at.y) / 1.9) - 0.5) - 0.25) * 1.9 * 0.7, 0.13);
      yellow = max(stroke(edge, 0.09), stripes * step(edge, 0.0));
    }
    // The lane between yards.
    float lane = stroke(at.y - YARD.y * 0.6, 0.075) * step(fract(at.x / 4.6), 0.6) * step(kind, 0.8);
    white = max(white, lane);
    // One line keeps people back from the track, another from the water.
    yellow = max(yellow * step(5.4, roadDistance), stroke(roadDistance - 4.9, 0.09));
    yellow = max(yellow, stroke(roadDistance - 30.0, 0.14) * waterside);
    white *= step(5.4, roadDistance) * step(roadDistance, 29.0);
    return vec4(mix(vec3(0.5, 0.49, 0.45), vec3(0.46, 0.29, 0.05), step(white, yellow)), max(white, yellow));
  }

  /** A pair of rails sunk into the quay for the cranes. Returns how much is bare steel. */
  float craneRails(inout vec3 colour) {
    float off = min(abs(roadDistance - 27.6), abs(roadDistance - 22.4));
    colour = mix(colour, vec3(0.018), stroke(off, 0.17) * 0.85 * waterside);
    float steel = stroke(off, 0.055) * waterside;
    colour = mix(colour, vec3(0.24, 0.23, 0.22), steel);
    return steel;
  }
`;

const THEME_GROUND: Record<ThemeName, string> = {
  coast: /* glsl */ `
    s = meadow(vec3(0.045, 0.079, 0.034), vec3(0.096, 0.152, 0.060), vec3(0.16, 0.195, 0.105), vec3(0.20, 0.16, 0.112), 0.6);
    shore(s, vec3(0.56, 0.475, 0.34), 1.5, 4.5);
    bareRock(s, vec3(0.088, 0.075, 0.062), vec3(0.26, 0.225, 0.185), steepness());
    groundWeather(s, 0.95);`,
  autumn: /* glsl */ `
    s = meadow(vec3(0.062, 0.070, 0.027), vec3(0.168, 0.121, 0.054), vec3(0.275, 0.183, 0.094), vec3(0.125, 0.085, 0.058), 0.38);
    vec2 p = vWorld.xz;
    float drifts = smoothstep(0.5, 0.78, shades(p / 27.0).a * 0.6 + shades(turned(p) / 9.0).r * 0.4);
    vec3 leaf = mix(vec3(0.27, 0.115, 0.055), vec3(0.40, 0.235, 0.10), step(0.5, shades(p / 1.7).r));
    leaf = mix(leaf, vec3(0.16, 0.07, 0.042), step(0.62, shades(turned(p) / 2.3).a));
    float litter = smoothstep(0.34, 0.42, shades(p / 2.9).b) + smoothstep(0.4, 0.48, shades(turned(p) / 2.3).b);
    s.colour = mix(s.colour, leaf * (0.6 + 0.6 * shades(p / 3.0).g), clamp(litter, 0.0, 1.0) * (0.14 + 0.7 * drifts) * (1.0 - 0.3 * hollow));
    shore(s, vec3(0.30, 0.215, 0.13), 0.9, 0.9);
    bareRock(s, vec3(0.08, 0.068, 0.056), vec3(0.24, 0.205, 0.165), steepness());
    groundWeather(s, 0.92);`,
  alpine: /* glsl */ `
    vec2 p = vWorld.xz;
    float drift = shades(p / 33.0).a;
    float soft = shades(turned(p) / 9.0).r;
    vec3 snow = mix(vec3(0.38, 0.45, 0.58), vec3(0.65, 0.68, 0.725), smoothstep(0.0, 0.8, soft * 0.2 + drift * 0.5 + shades(p / 97.0).r * 0.3));
    vec2 roll = cloudSlope(p / 31.0) * 0.7 + cloudSlope(turned(p) / 9.0) * 0.24;
    s = Surface(snow * (0.95 + 0.08 * shades(p / 2.0).g), 0.82, vec3(roll.x, 0.0, roll.y), vec3(0.0), 1.0);
    float trodden = wallBase() * smoothstep(0.35, 0.7, soft);
    s.colour = mix(s.colour, vec3(0.30, 0.34, 0.41), trodden * 0.6);
    float cliff = smoothstep(0.80, 0.68, levelness + (soft - 0.5) * 0.24);
    s.tilt *= 1.0 - cliff;
    bareRock(s, vec3(0.05, 0.056, 0.07), vec3(0.19, 0.205, 0.235), cliff);
    // Loose crystals catch the light here and there.
    float glitter = step(0.93, shades(p / 1.1).g) * step(0.9, shades(turned(p) / 1.9 + cameraPosition.xz * 0.004).g);
    s.glow += glitter * (1.0 - cliff) * 0.35 * uSkyHorizon;`,
  docks: /* glsl */ `
    vec2 p = vWorld.xz;
    vec4 wide = shades(p / 57.0);
    vec4 near = shades(turned(p) / 13.0);
    vec4 fine = shades(p / 2.9);
    // The harbour was paved one yard at a time, each its own way.
    Yard yard = yardAt(p);
    vec3 colour = mix(vec3(0.105, 0.108, 0.112), vec3(0.225, 0.217, 0.2), yard.tone * 0.45 + near.r * 0.3 + wide.r * 0.25);
    vec3 tarmac = mix(vec3(0.046, 0.046, 0.048), vec3(0.085, 0.083, 0.08), near.r * 0.6 + yard.tone * 0.4);
    colour = mix(colour, tarmac, yard.tarmac);
    colour *= 0.78 + 0.42 * fine.g;
    // Damp and soot.
    colour = mix(colour, vec3(0.05, 0.048, 0.047), smoothstep(0.55, 0.85, near.a * 0.6 + wide.a * 0.4) * 0.7);
    colour = mix(colour, vec3(0.15, 0.085, 0.052), smoothstep(0.74, 0.96, shades(p / 33.0 + 0.4).a) * 0.4);
    colour = mix(colour, vec3(0.022), yard.joint * 0.8);
    float weeds = smoothstep(0.55, 0.8, near.r) * smoothstep(0.22, 0.05, yard.toJoint + fine.g * 0.12);
    colour = mix(colour, vec3(0.05, 0.075, 0.02), weeds * 0.8);
    colour = mix(colour, vec3(0.02, 0.019, 0.02), yardStains(p, near, fine));
    vec4 paint = yardPaint(p);
    float left = smoothstep(0.24, 0.62, fine.r * 0.5 + near.a * 0.35 + fine.g * 0.3) * 0.85;
    colour = mix(colour, paint.rgb, paint.a * left);
    colour *= 1.0 - 0.45 * wallBase();
    float rail = craneRails(colour);
    vec2 bump = grainSlope(p / 2.9) * 0.12;
    s = Surface(colour, mix(0.88, 0.42, rail), vec3(bump.x, 0.0, bump.y), vec3(0.0), 1.0);
    #ifdef RAIN
      soak(s, puddleAt(p));
    #endif
    #ifdef SNOW
      freeze(s, puddleAt(p));
      coverInSnow(s, smoothstep(0.4, 0.52, near.r * 0.5 + wide.a * 0.6) * 0.93);
    #endif`,
  forest: /* glsl */ `
    s = meadow(vec3(0.040, 0.054, 0.027), vec3(0.082, 0.098, 0.043), vec3(0.150, 0.124, 0.078), vec3(0.112, 0.086, 0.062), 0.42);
    vec2 p = vWorld.xz;
    vec4 wide = shades(p / 31.0);
    vec4 near = shades(turned(p) / 13.0);
    vec4 fine = shades(p / 2.3);
    // Pine needles over everything, then moss in cushions and blueberry scrub in thickets.
    float needles = shades(turned(p) / vec2(1.6, 5.3)).g;
    s.colour = mix(s.colour, mix(vec3(0.085, 0.058, 0.038), vec3(0.205, 0.142, 0.090), needles), 0.45 * smoothstep(0.3, 0.6, near.a));
    float cushion = smoothstep(0.02, 0.3, shades((p + near.ra * 2.0) / 21.0).b);
    float mossy = smoothstep(0.44, 0.6, wide.a * 0.62 + near.r * 0.38 + hollow * 0.06);
    s.colour = mix(s.colour, mix(vec3(0.052, 0.070, 0.026), vec3(0.150, 0.158, 0.062), cushion * 0.55 + fine.g * 0.45) * (0.65 + 0.45 * cushion), mossy * 0.92);
    float scrub = smoothstep(0.52, 0.63, shades(p / 27.0 + 0.4).a * 0.6 + shades(turned(p) / 5.7).r * 0.4) * (1.0 - mossy * 0.7);
    vec3 berry = mix(vec3(0.026, 0.042, 0.022), vec3(0.092, 0.110, 0.045), smoothstep(0.3, 0.8, shades(turned(p) / 1.7).g));
    berry = mix(berry, vec3(0.150, 0.062, 0.040), step(0.74, fine.r) * 0.7);
    s.colour = mix(s.colour, berry, scrub * 0.85);
    // Reindeer lichen on the dry ground.
    s.colour = mix(s.colour, vec3(0.285, 0.295, 0.245) * (0.7 + 0.5 * fine.g), smoothstep(0.66, 0.78, shades(turned(p) / 19.0 + 0.2).a * 0.7 + fine.r * 0.3) * (1.0 - scrub) * 0.75);
    float gravel = smoothstep(3.7, 0.5, roadDistance + (near.r - 0.5) * 3.0 + (fine.r - 0.5) * 1.6);
    vec3 grit = mix(vec3(0.150, 0.115, 0.080), vec3(0.360, 0.290, 0.210), shades(p / 4.3).g * 0.6 + near.a * 0.4);
    s.colour = mix(s.colour, grit, gravel * 0.9);
    shore(s, vec3(0.30, 0.255, 0.19), 0.9, 0.9);
    bareRock(s, vec3(0.082, 0.080, 0.076), vec3(0.265, 0.255, 0.240), steepness());
    groundWeather(s, 0.92);`,
  savanna: /* glsl */ `
    s = meadow(vec3(0.165, 0.118, 0.062), vec3(0.270, 0.204, 0.108), vec3(0.370, 0.295, 0.170), vec3(0.245, 0.135, 0.086), 0.45);
    vec2 p = vWorld.xz;
    vec4 wide = shades(p / 47.0);
    vec4 near = shades(turned(p) / 13.0);
    vec4 fine = shades(p / 2.3);
    // Baked earth, with the grass standing on it in islands.
    float baked = smoothstep(0.38, 0.56, wide.a * 0.55 + near.r * 0.3 + fine.a * 0.15);
    vec3 earth = mix(vec3(0.175, 0.090, 0.056), vec3(0.330, 0.192, 0.125), wide.r * 0.35 + near.a * 0.35 + fine.g * 0.3);
    float pan = smoothstep(0.58, 0.7, shades(turned(p) / 37.0).a);
    earth = mix(earth, vec3(0.385, 0.270, 0.190), pan * 0.55);
    earth *= 1.0 - 0.5 * pan * (1.0 - smoothstep(0.0, 0.07, shades(p / 19.0).b));
    s.colour = mix(s.colour, earth, baked * 0.94);
    float stones = smoothstep(0.40, 0.56, shades(turned(p) / 5.3).b + (fine.r - 0.5) * 0.2) * smoothstep(0.56, 0.74, shades(p / 29.0).a);
    s.colour = mix(s.colour, mix(vec3(0.060, 0.043, 0.036), vec3(0.165, 0.118, 0.096), fine.g), stones * 0.75);
    shore(s, vec3(0.43, 0.31, 0.21), 1.2, 1.6);
    bareRock(s, vec3(0.098, 0.060, 0.044), vec3(0.300, 0.195, 0.142), steepness());
    groundWeather(s, 0.95);`,
};

export function groundMaterial(theme: ThemeName, context: SurfaceContext) {
  return surfaceMaterial(context, { name: `ground:${theme}`, functions: theme === "docks" ? GROUND_FUNCTIONS + DOCK_FUNCTIONS : GROUND_FUNCTIONS, surface: THEME_GROUND[theme] });
}

/** The same ground with detailed rock wherever it is steep. */
function cliffMaterial(theme: ThemeName, context: SurfaceContext) {
  const material = groundMaterial(theme, context);
  material.defines = { ...material.defines, CLIFF: "" };
  return material;
}

function quayMaterial(context: SurfaceContext) {
  return surfaceMaterial(context, {
    name: "quay",
    surface: /* glsl */ `
      // vA: metres along, metres above the ground, metres out, 1 for rubber
      vec2 face = vec2(vA.x, vA.y + vA.z);
      float streak = shades(vec2(vA.x / 9.0, vA.y / 47.0)).r;
      vec3 stone = mix(vec3(0.13, 0.13, 0.125), vec3(0.32, 0.31, 0.29), streak * 0.55 + shades(face / 11.0).a * 0.45);
      stone *= 0.8 + 0.4 * shades(face / 2.7).g;
      stone *= 1.0 - 0.7 * band(abs(fract(vA.x / 5.0) - 0.5) * 5.0 - 2.5, 0.03);
      float paint = step(0.12, vA.y) * smoothstep(0.2, 0.36, shades(face / 3.7).r);
      stone = mix(stone, mix(vec3(0.62, 0.36, 0.035), vec3(0.014), step(0.5, fract(vA.x / 4.0))), paint * 0.92);
      // Weed and slime at the tide line.
      float slime = smoothstep(-1.3, -2.1, vA.y + (streak - 0.5) * 0.8);
      stone = mix(stone, vec3(0.018, 0.034, 0.014), slime * 0.9);
      s.colour = mix(stone, vec3(0.012), vA.w);
      s.rough = mix(0.85, 0.45, slime);
      #ifdef RAIN
        s.colour *= 0.65;
        s.rough = 0.4;
      #endif
      #ifdef SNOW
        coverInSnow(s, smoothstep(0.6, 0.95, vUpward.y) * 0.9);
      #endif`,
  });
}
