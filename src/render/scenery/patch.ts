import { fbm, mix } from "../../sim/random";
import type { Site } from "./site";

/** Terrain cells along one side of a patch. */
const CELLS = 4;
const ROW = CELLS + 1;
/** Closer to the waterline than this, the exact shore matters, metres. */
const SHORE = 2.5;
/** Rivers further off than this don't matter, metres. */
const FAR_BANK = 20;

/**
 * A square of ground that lines up with the terrain grid. Its facts are looked up once per corner,
 * so asking about thousands of points inside it costs next to nothing.
 */
export class Patch {
  /** Length of a side, metres. */
  static size(site: Site): number {
    return site.terrain.cell * CELLS;
  }

  readonly x: number;
  readonly z: number;
  /** Largest distance to a road edge in this patch. */
  readonly furthest: number;
  private readonly heights: Float32Array;
  private readonly roads: Float32Array;
  private readonly slopeX: Float32Array;
  private readonly slopeZ: Float32Array;
  private readonly lushness: Float32Array;
  private readonly thickness: Float32Array;
  private readonly crests: Float32Array;
  private readonly banks: Float32Array | null;
  private readonly nearWater: boolean;
  // Where the last `look` was.
  private corner = 0;
  private u = 0;
  private v = 0;

  constructor(private readonly site: Site, column: number, row: number) {
    const { terrain, track } = site;
    this.x = terrain.originX + column * Patch.size(site);
    this.z = terrain.originZ + row * Patch.size(site);
    const sample = (value: (x: number, z: number) => number) =>
      Float32Array.from({ length: ROW * ROW }, (_, i) => value(this.x + (i % ROW) * terrain.cell, this.z + Math.floor(i / ROW) * terrain.cell));
    this.heights = sample((x, z) => terrain.heightAt(x, z));
    this.roads = sample((x, z) => terrain.distanceToRoad(x, z));
    const e = terrain.cell;
    this.slopeX = sample((x, z) => (terrain.heightAt(x - e, z) - terrain.heightAt(x + e, z)) / (2 * e));
    this.slopeZ = sample((x, z) => (terrain.heightAt(x, z - e) - terrain.heightAt(x, z + e)) / (2 * e));
    this.lushness = sample((x, z) => fbm(x / 30, z / 30, track.def.terrain.seed + 61));
    this.thickness = sample((x, z) => site.thickness(x, z));
    this.crests = sample((x, z) => {
      const here = terrain.heightAt(x, z);
      const around = [terrain.heightAt(x - e, z), terrain.heightAt(x + e, z), terrain.heightAt(x, z - e), terrain.heightAt(x, z + e)];
      // Halfway up a cliff the ground climbs on behind, and that is no lip.
      return Math.max(0, here - Math.min(...around) - 2 * Math.max(0, Math.max(...around) - here));
    });
    const { rivers } = site.level;
    this.banks = rivers.length > 0 ? sample((x, z) => Math.min(...rivers.map((r) => Math.min(FAR_BANK, r.locate(x, z)?.outside ?? FAR_BANK)))) : null;
    this.furthest = this.roads.reduce((a, b) => Math.max(a, b));
    this.nearWater = this.heights.some((y, i) => site.aboveWater(this.x + (i % ROW) * e, this.z + Math.floor(i / ROW) * e, y) < SHORE);
  }

  /** Moves to a point, 0 to 1 along each side. The other questions are about this point. */
  look(u: number, v: number): void {
    const [c, r] = [Math.floor(u * CELLS), Math.floor(v * CELLS)];
    this.corner = r * ROW + c;
    this.u = u * CELLS - c;
    this.v = v * CELLS - r;
  }

  /** Follows the terrain's own triangles, so things sit exactly on the ground. */
  height(): number {
    const { heights, corner, u, v } = this;
    const b = heights[corner + 1] ?? 0;
    const d = heights[corner + ROW] ?? 0;
    if (u + v <= 1) {
      const a = heights[corner] ?? 0;
      return a + (b - a) * u + (d - a) * v;
    }
    const e = heights[corner + ROW + 1] ?? 0;
    return e + (d - e) * (1 - u) + (b - e) * (1 - v);
  }

  road(): number {
    return this.blend(this.roads);
  }
  lush(): number {
    return this.blend(this.lushness);
  }
  thick(): number {
    return this.blend(this.thickness);
  }
  /** Slope of the ground: x and z of the upward normal while y is 1. */
  leanX(): number {
    return this.blend(this.slopeX);
  }
  leanZ(): number {
    return this.blend(this.slopeZ);
  }
  /** Metres the ground falls right in front of here, on the lip of a cliff. */
  crest(): number {
    return this.blend(this.crests);
  }
  /** Metres to the edge of the nearest river. */
  bank(): number {
    return this.banks ? this.blend(this.banks) : FAR_BANK;
  }
  dry(x: number, z: number, y: number): number {
    return this.nearWater ? this.site.aboveWater(x, z, y) : Infinity;
  }

  private blend(values: Float32Array): number {
    const { corner, u, v } = this;
    return mix(mix(values[corner] ?? 0, values[corner + 1] ?? 0, u), mix(values[corner + ROW] ?? 0, values[corner + ROW + 1] ?? 0, u), v);
  }
}
