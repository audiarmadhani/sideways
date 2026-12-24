import { type BufferGeometry, type Material, Mesh, type Object3D, Vector3 } from "three";
import { clamp, mix, noise, smoothstep } from "../../sim/random";
import type { Terrain } from "../../sim/track/terrain";
import { type Data4, MeshBuilder } from "./mesh";
import type { Trash } from "./surface";

/** Metres of height gained per metre where ground starts to turn into rock, and where it is all rock. */
const STEEP = [0.6, 1.05] as const;
/** Smaller banks than this stay grass however steep they are. */
const TALL = [1.5, 2.9] as const;
/** Cliffs further from any road than this are left to the ground shader. */
const REACH = 80;
/** Longest side of a rock triangle. */
const GRAIN = 1.25;
/** Rock further under water than this can't be seen and is left out, metres. */
const SUNK = -1.2;
/** Slabs of rock: how wide and how tall they are, and how far they stand out. */
const SLAB = { width: 6.4, height: 5.2, out: 1.5, tilt: 0.75 } as const;
/** Smaller blocks within the slabs. */
const BLOCK = { width: 2.7, height: 2.1, out: 0.3 } as const;
const LAYER = { height: 4.6, out: 0.7 } as const;
/** Rock stays this far from the edges of roads and rivers, metres. */
const ROADSIDE = 3.6;
const WATERSIDE = 0.5;
/** Neighbouring rock is drawn together in squares of this size. */
const TILE = 96;

/** What the heights around each grid point look like. Same order as the terrain's own arrays. */
export interface Relief {
  /** 0 on ordinary ground, 1 on a cliff. */
  readonly steep: Float32Array;
  /** Lowest and highest ground within a few metres. */
  readonly foot: Float32Array;
  readonly rim: Float32Array;
}

export function reliefOf(terrain: Terrain, heights: Float32Array): Relief {
  const { columns, rows, cell, roadDistance } = terrain;
  const around = Math.ceil(5 / cell);
  const height = (c: number, r: number) => heights[clamp(r, 0, rows - 1) * columns + clamp(c, 0, columns - 1)] ?? 0;
  const foot = new Float32Array(heights.length);
  const rim = new Float32Array(heights.length);
  const steep = heights.map((h, i) => {
    const [c, r] = [i % columns, Math.floor(i / columns)];
    let [low, high] = [h, h];
    for (let dr = -around; dr <= around; dr++) {
      for (let dc = -around; dc <= around; dc++) {
        const other = height(c + dc, r + dr);
        low = Math.min(low, other);
        high = Math.max(high, other);
      }
    }
    foot[i] = low;
    rim[i] = high;
    if ((roadDistance[i] ?? 0) > REACH || (roadDistance[i] ?? 0) < 0) return 0;
    const climb = Math.max(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dc = 0, dr = 0]) => Math.abs(height(c + dc, r + dr) - h))) / cell;
    return smoothstep(...STEEP, climb) * smoothstep(...TALL, high - low);
  });
  return { steep, foot, rim };
}

/** Whether a triangle of the terrain is drawn as rock instead of ground. */
export function isCliff({ steep }: Relief, a: number, b: number, c: number): boolean {
  return (steep[a] ?? 0) + (steep[b] ?? 0) + (steep[c] ?? 0) > 0;
}

/** A point on the bare slope, before rock is added to it. */
interface Bare {
  readonly p: Vector3;
  readonly normal: Vector3;
  readonly steep: number;
  readonly road: number;
  readonly foot: number;
  readonly rim: number;
  /** The shader numbers of the ground, see groundData. */
  readonly ground: Data4;
}

function between(a: Bare, b: Bare): Bare {
  const half = (key: "steep" | "road" | "foot" | "rim") => (a[key] + b[key]) / 2;
  const [g, h] = [a.ground, b.ground];
  return {
    p: a.p.clone().add(b.p).multiplyScalar(0.5),
    normal: a.normal.clone().add(b.normal).normalize(),
    steep: half("steep"), road: half("road"), foot: half("foot"), rim: half("rim"),
    ground: [(g[0] + h[0]) / 2, (g[1] + h[1]) / 2, (g[2] + h[2]) / 2, (g[3] + h[3]) / 2],
  };
}

/** The land at each point of the height grid. */
export interface Land {
  point(i: number): Vector3;
  normal(i: number): Vector3;
  data(i: number): Data4;
  /** Metres to the edge of the nearest river. */
  toRiver(p: Vector3): number;
}

/**
 * Real rock for the steep parts of the land. The height grid has only a few stretched triangles
 * there, so they are cut up finely and pushed out into slabs and ledges. The rim of each patch stays
 * where it was, so it joins the ground around it without a gap.
 */
export function buildCliffs(terrain: Terrain, relief: Relief, land: Land, material: Material, trash: Trash): Object3D[] {
  const bare: Bare[] = [];
  const fromGrid = new Map<number, number>();
  const gridPoint = (i: number) => {
    let k = fromGrid.get(i);
    if (k === undefined) {
      k = bare.length;
      fromGrid.set(i, k);
      bare.push({
        p: land.point(i), normal: land.normal(i), ground: land.data(i),
        steep: relief.steep[i] ?? 0, road: terrain.roadDistance[i] ?? 0, foot: relief.foot[i] ?? 0, rim: relief.rim[i] ?? 0,
      });
    }
    return k;
  };
  const at = (k: number) => {
    const found = bare[k];
    if (!found) throw new Error("Rock without a slope");
    return found;
  };
  const middles = new Map<number, number>();
  const middle = (a: number, b: number) => {
    const key = Math.min(a, b) * 0x4000000 + Math.max(a, b);
    let k = middles.get(key);
    if (k === undefined) {
      k = bare.length;
      middles.set(key, k);
      bare.push(between(at(a), at(b)));
    }
    return k;
  };
  const triangles: (readonly [number, number, number])[] = [];
  // Every side is halved for as long as it is too long, so neighbours always agree on where to cut.
  const cut = (a: number, b: number, c: number): void => {
    const [ab, bc, ca] = [at(a).p.distanceTo(at(b).p), at(b).p.distanceTo(at(c).p), at(c).p.distanceTo(at(a).p)];
    const longest = Math.max(ab, bc, ca);
    if (longest <= GRAIN) triangles.push([a, b, c]);
    else if (longest === ab) halve(a, b, c);
    else if (longest === bc) halve(b, c, a);
    else halve(c, a, b);
  };
  const halve = (a: number, b: number, c: number) => {
    const m = middle(a, b);
    cut(a, m, c);
    cut(m, b, c);
  };
  const { indices } = terrain.surface();
  for (let t = 0; t < indices.length; t += 3) {
    const [a = 0, b = 0, c = 0] = [indices[t], indices[t + 1], indices[t + 2]];
    if (!isCliff(relief, a, b, c)) continue;
    const corners = [gridPoint(a), gridPoint(b), gridPoint(c)] as const;
    if (corners.some((k) => at(k).ground[1] > SUNK)) cut(...corners);
  }

  const rock = bare.map((b) => carve(b, land));
  const spot = (k: number) => rock[k] ?? carve(at(k), land);
  /** The way the rock faces around each point, breaks and all. Snow and grass lie by this, or they would pick out single triangles. */
  const lie = bare.map(() => new Vector3());
  /** One corner per point and slab: smooth across a slab, while the breaks between slabs keep hard edges. */
  const corners = new Map<string, { normal: Vector3; k: number; index: number }>();
  const tiles = new Map<string, { builder: MeshBuilder; faces: { index: number; normal: Vector3; k: number }[][] }>();
  for (const [a, b, c] of triangles) {
    const [pa, pb, pc] = [spot(a).p, spot(b).p, spot(c).p];
    const face = pb.clone().sub(pa).cross(pc.clone().sub(pa));
    const slab = spot(a).slab === spot(b).slab && spot(b).slab === spot(c).slab ? spot(a).slab : `${a},${b}`;
    const key = `${Math.floor(at(a).p.x / TILE)},${Math.floor(at(a).p.z / TILE)}`;
    let tile = tiles.get(key);
    if (!tile) tiles.set(key, (tile = { builder: new MeshBuilder(), faces: [] }));
    tile.faces.push([a, b, c].map((k) => {
      const name = `${key}:${k}:${slab}`;
      let corner = corners.get(name);
      if (!corner) corners.set(name, (corner = { normal: new Vector3(), k, index: -1 }));
      corner.normal.add(face);
      lie[k]?.add(face);
      return corner;
    }));
  }
  return [...tiles.values()].map(({ builder, faces }) => {
    for (const face of faces) {
      const [a = 0, b = 0, c = 0] = face.map((corner) => {
        if (corner.index < 0) {
          const { normal, steep, foot, rim, ground: data } = at(corner.k);
          const { p, crease } = spot(corner.k);
          const facing = normal.clone().lerp(corner.normal.normalize(), smoothstep(0, 0.35, steep)).normalize();
          corner.index = builder.vertex(p, facing, data, [crease, p.y - foot, rim - p.y, lie[corner.k]?.normalize().y ?? 1]);
        }
        return corner.index;
      });
      builder.triangle(a, b, c);
    }
    return cliffMesh(trash.keep(builder.build()), material);
  });
}

function cliffMesh(geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Where the rock surface lies in front of the bare slope, which slab that is, and how deep in a crack. */
function carve({ p, normal, steep, road }: Bare, land: Land): { p: Vector3; slab: number; crease: number } {
  const amount = smoothstep(0, 0.4, steep);
  if (amount === 0) return { p, slab: 0, crease: 1 };
  const large = slabAt(p.x / SLAB.width, p.y / SLAB.height, p.z / SLAB.width, 1);
  const small = slabAt(p.x / BLOCK.width, p.y / BLOCK.height, p.z / BLOCK.width, 2);
  const crease = Math.min(smoothstep(0, 0.16, large.gap), 0.72 + 0.28 * smoothstep(0, 0.2, small.gap));
  const layer = p.y / LAYER.height + noise(p.x / 9, p.z / 9, 17) * 1.6;
  let out = SLAB.out * large.out + BLOCK.out * small.out + LAYER.out * (layer - Math.floor(layer)) - 0.4 * (1 - crease);
  // On level ground above and below the face the rock only just shows.
  out *= amount * mix(1, 0.15, smoothstep(0.6, 0.95, normal.y));
  const direction = normal.clone().setY(normal.y * 0.6).normalize();
  const room = Math.max(0, Math.min(road - ROADSIDE, land.toRiver(p) - WATERSIDE));
  return { p: p.clone().addScaledVector(direction, Math.min(out, room)), slab: large.id, crease: mix(1, crease, amount) };
}

function hash(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 1911520717);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Space divided into irregular blocks, each with its own tilted face. `gap` is 0 on the border between two. */
function slabAt(x: number, y: number, z: number, seed: number): { id: number; out: number; gap: number } {
  const [xi, yi, zi] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  let first = Infinity;
  let second = Infinity;
  let id = 0;
  let out = 0;
  for (let k = -1; k <= 1; k++) {
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const h = hash(xi + i, yi + j, zi + k, seed);
        const dx = x - (xi + i + (h & 255) / 255);
        const dy = y - (yi + j + ((h >>> 8) & 255) / 255);
        const dz = z - (zi + k + ((h >>> 16) & 255) / 255);
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= second) continue;
        if (d >= first) {
          second = d;
          continue;
        }
        second = first;
        first = d;
        id = h;
        const lean = hash(h, seed, 3, 7);
        out = (h >>> 24) / 255 + SLAB.tilt * ((((lean & 255) / 127.5) - 1) * dx + (((lean >>> 8) & 255) / 127.5 - 1.3) * dy + ((((lean >>> 16) & 255) / 127.5) - 1) * dz);
      }
    }
  }
  return { id, out: Math.max(0, out), gap: second - first };
}
