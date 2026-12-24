import { Vector3 } from "three";
import type { Solid } from "../loft";
import { clamp, fbm, mix, smoothstep } from "../random";
import type { RiverCourse } from "./river";
import type { Track, TrackSample } from "./track";
import { roadsideRelief } from "./verge";

const CELL = 2;
const MARGIN = 105;
/** Ground beside the road sits this far below it. */
const SHOULDER_DROP = 0.1;
/** Ground hidden underneath the road is pushed down so it can't poke through. */
const UNDER_ROAD = 0.55;
/** Under a bridge it leaves room for the deck. */
const UNDER_BRIDGE = 1.7;

/** A square grid of heights that hugs the roads and turns into scenery further out. */
export class Terrain {
  constructor(
    readonly originX: number,
    readonly originZ: number,
    /** Vertices along X and Z. */
    readonly columns: number,
    readonly rows: number,
    readonly cell: number,
    readonly heights: Float32Array,
    /** Per vertex: metres to the nearest road edge, negative on the road. */
    readonly roadDistance: Float32Array,
  ) {}

  heightAt(x: number, z: number): number {
    return this.interpolate(this.heights, x, z);
  }

  /** Metres from a point to the nearest road edge, bridges included. */
  distanceToRoad(x: number, z: number): number {
    return this.interpolate(this.roadDistance, x, z);
  }

  normalAt(x: number, z: number): Vector3 {
    const e = this.cell;
    return new Vector3(
      this.heightAt(x - e, z) - this.heightAt(x + e, z),
      2 * e,
      this.heightAt(x, z - e) - this.heightAt(x, z + e),
    ).normalize();
  }

  /** Vertex and index buffers, wound to face up. Shared by physics and rendering. */
  surface(): Omit<Solid, "along"> {
    const { columns, rows, cell } = this;
    const vertices = new Float32Array(columns * rows * 3);
    const indices = new Uint32Array((columns - 1) * (rows - 1) * 6);
    let k = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const i = r * columns + c;
        vertices.set([this.originX + c * cell, this.heights[i] ?? 0, this.originZ + r * cell], i * 3);
        if (r < rows - 1 && c < columns - 1) {
          indices.set([i, i + columns, i + 1, i + 1, i + columns, i + columns + 1], k);
          k += 6;
        }
      }
    }
    return { vertices, indices };
  }

  /** Matches the triangles from `surface`, so objects sit exactly on the ground. */
  private interpolate(values: Float32Array, x: number, z: number): number {
    const fx = clamp((x - this.originX) / this.cell, 0, this.columns - 1.001);
    const fz = clamp((z - this.originZ) / this.cell, 0, this.rows - 1.001);
    const c = Math.floor(fx);
    const r = Math.floor(fz);
    const u = fx - c;
    const v = fz - r;
    const at = (cc: number, rr: number) => values[rr * this.columns + cc] ?? 0;
    const b = at(c + 1, r);
    const d = at(c, r + 1);
    if (u + v <= 1) {
      const a = at(c, r);
      return a + (b - a) * u + (d - a) * v;
    }
    const e = at(c + 1, r + 1);
    return e + (d - e) * (1 - u) + (b - e) * (1 - v);
  }
}

export function buildTerrain(track: Track, rivers: readonly RiverCourse[]): Terrain {
  const { def, samples } = track;
  const xs = samples.map((s) => s.position.x);
  const zs = samples.map((s) => s.position.z);
  const originX = Math.min(...xs) - MARGIN;
  const originZ = Math.min(...zs) - MARGIN;
  const columns = Math.ceil((Math.max(...xs) + MARGIN - originX) / CELL) + 1;
  const rows = Math.ceil((Math.max(...zs) + MARGIN - originZ) / CELL) + 1;
  const heights = new Float32Array(columns * rows);
  const roadDistance = new Float32Array(columns * rows);

  const { edge, hills, seed } = def.terrain;
  const roads = new RoadLevels(track);
  const quayTop = Math.min(...samples.map((s) => s.position.y - s.lift)) - SHOULDER_DROP;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const k = r * columns + c;
      const x = originX + c * CELL;
      const z = originZ + r * CELL;
      const { nearest, grounded, ceiling } = roads.measure(x, z);
      roadDistance[k] = nearest;
      if (edge === "quay") {
        const basin = def.lakes?.some((l) => Math.max(Math.abs(x - l.x), Math.abs(z - l.z)) < l.radius) ?? false;
        heights[k] = Math.min(nearest > 31 || basin ? (def.seaLevel ?? 0) - 5 : quayTop, ceiling);
        continue;
      }

      // Away from the road the line between two levels wanders, or every cliff would be a straight wall.
      const wander = smoothstep(5, 16, grounded) * 15;
      const aside = (salt: number) => (wander > 0 ? (fbm(x / 21, z / 21, seed + salt) - 0.5) * wander : 0);
      let height = roads.shelf(x + aside(21), z + aside(27), grounded);
      const shoulder = height;
      height += (fbm(x / 46, z / 46, seed) - 0.42) * 2 * hills * smoothstep(5, 34, grounded);

      if (edge === "sea") {
        const sea = def.seaLevel ?? 0;
        // Low ground runs out in a beach. High ground breaks off in a cliff.
        const reach = mix(30, 11, smoothstep(5, 12, height - sea));
        const start = mix(16, 13, smoothstep(5, 12, height - sea));
        height = mix(height, sea - 5, smoothstep(start, start + reach, grounded + (fbm(x / 30, z / 30, seed + 9) - 0.5) * 16));
      } else {
        height += smoothstep(38, 100, nearest) * (12 + 16 * fbm(x / 38, z / 38, seed + 5));
      }
      for (const river of rivers) height = river.carve(x, z, height, def.seaLevel ?? -Infinity);
      for (const lake of def.lakes ?? []) {
        const d = Math.hypot(x - lake.x, z - lake.z) / lake.radius;
        // A bank just above the waterline, then down to the bed.
        height = mix(height, Math.min(height, lake.level + 0.5), smoothstep(1.35, 1, d));
        height = mix(height, Math.min(height, lake.level - lake.depth), smoothstep(1, 0.6, d));
      }

      height = mix(height, shoulder, 1 - smoothstep(SHELF, SHELF + 6, grounded));
      if (def.style === "rally") height += roadsideRelief(x, z, grounded, seed);
      heights[k] = Math.min(height - SHOULDER_DROP, ceiling);
    }
  }
  return new Terrain(originX, originZ, columns, rows, CELL, heights, roadDistance);
}

/** The level strip beside every road, wide enough for the grid to meet the wall. */
const SHELF = 5;
/** Slopes are only followed this far from the road before the ground stays at its level, metres. */
const FOLLOW = 13;
/** The ground this close to a road never stands above it, not even inside a corner on a slope. */
const BESIDE = 2;

interface Nearby {
  /** Metres to the nearest road edge, negative on the road. */
  readonly nearest: number;
  /** The same, leaving out bridges. */
  readonly grounded: number;
  /** The ground has to stay below this to be hidden by the road above it. */
  readonly ceiling: number;
}

/** Answers how far away the roads are and which one the ground belongs to, in plain arrays because it is asked so often. */
class RoadLevels {
  private readonly n: number;
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  private readonly z: Float64Array;
  private readonly half: Float64Array;
  private readonly forwardX: Float64Array;
  private readonly forwardZ: Float64Array;
  private readonly slopeX: Float64Array;
  private readonly slopeZ: Float64Array;
  private readonly bridge: Uint8Array;
  /** Furthest any point of one piece of road is from its middle. */
  private readonly widest: number;

  constructor(track: Track) {
    const { samples } = track;
    const pick = (read: (s: TrackSample) => number) => Float64Array.from(samples, read);
    this.n = samples.length;
    this.x = pick((s) => s.position.x);
    this.y = pick((s) => s.position.y - s.lift);
    this.z = pick((s) => s.position.z);
    this.half = pick((s) => s.halfWidth);
    this.forwardX = pick((s) => s.forward.x / Math.hypot(s.forward.x, s.forward.z));
    this.forwardZ = pick((s) => s.forward.z / Math.hypot(s.forward.x, s.forward.z));
    this.slopeX = pick((s) => -s.up.x / s.up.y);
    this.slopeZ = pick((s) => -s.up.z / s.up.y);
    this.bridge = Uint8Array.from(samples, (s) => (s.bridge ? 1 : 0));
    this.widest = Math.max(...this.half) + 1;
  }

  measure(x: number, z: number): Nearby {
    let nearest = Infinity;
    let grounded = Infinity;
    let ceiling = Infinity;
    for (let i = 0; i < this.n; i++) {
      if (this.beyond(i, x, z, Math.max(grounded, BESIDE))) continue;
      const edge = this.edgeDistance(i, x, z);
      if (edge < nearest) nearest = edge;
      const bridge = this.bridge[i] === 1;
      if (!bridge && edge < grounded) grounded = edge;
      if (edge < 0.4) ceiling = Math.min(ceiling, this.plane(i, x, z) - (bridge ? UNDER_BRIDGE : UNDER_ROAD));
      else if (edge < BESIDE && !bridge) ceiling = Math.min(ceiling, this.plane(i, x, z) - SHOULDER_DROP);
    }
    return { nearest, grounded, ceiling };
  }

  /**
   * Height of the ground at a point: that of the nearest road on the ground. The weights fall off
   * so fast that between two roads there is a level shelf next to each and a cliff in the middle.
   * `nearest` is roughly how far away that road is.
   */
  shelf(x: number, z: number, nearest: number): number {
    const reach = Math.max(0, nearest) * 3 + 20;
    let sum = 0;
    let total = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.bridge[i] === 1 || this.beyond(i, x, z, reach)) continue;
      const near = Math.max(0, this.edgeDistance(i, x, z)) + 0.6;
      const squared = near * near;
      const weight = 1 / (squared * squared * squared * squared);
      sum += this.plane(i, x, z) * weight;
      total += weight;
    }
    return sum / total;
  }

  /** A cheap way to rule out most pieces of road: true only if the edge is further away than `reach`. */
  private beyond(i: number, x: number, z: number, reach: number): boolean {
    const far = reach + this.widest;
    return (x - this.x[i]!) ** 2 + (z - this.z[i]!) ** 2 > far * far;
  }

  /** Metres from a point to the edge of one piece of road, which is as long as the gap between samples. */
  private edgeDistance(i: number, x: number, z: number): number {
    const dx = x - this.x[i]!;
    const dz = z - this.z[i]!;
    const along = Math.max(0, Math.abs(dx * this.forwardX[i]! + dz * this.forwardZ[i]!) - 1);
    const across = Math.abs(dx * this.forwardZ[i]! - dz * this.forwardX[i]!) - this.half[i]!;
    return across > 0 ? Math.sqrt(across * across + along * along) : along > 0 ? along : across;
  }

  /** Height of the road surface, carried on past its edges for a short way. */
  private plane(i: number, x: number, z: number): number {
    const dx = x - this.x[i]!;
    const dz = z - this.z[i]!;
    const reach = Math.min(1, FOLLOW / Math.max(FOLLOW, Math.sqrt(dx * dx + dz * dz)));
    return this.y[i]! + (dx * this.slopeX[i]! + dz * this.slopeZ[i]!) * reach;
  }
}
