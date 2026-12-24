import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, RGBAFormat, UnsignedByteType } from "three";
import { clamp, mix, seeded } from "../../sim/random";
import { puddleNoise } from "../../sim/surfaces";
import type { Terrain } from "../../sim/track/terrain";

const SIZE = 512;

/** Value noise that repeats after `period` cells, sampled over the unit square. */
function tilingNoise(period: number, seed: number): (u: number, v: number) => number {
  const random = seeded(seed);
  const lattice = Float32Array.from({ length: period * period }, () => random());
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (u, v) => {
    const x = u * period;
    const y = v * period;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const at = (i: number, j: number) => lattice[(((yi + j) % period) * period + ((xi + i) % period)) | 0] ?? 0;
    const fx = fade(x - xi);
    return mix(mix(at(0, 0), at(1, 0), fx), mix(at(0, 1), at(1, 1), fx), fade(y - yi));
  };
}

function tilingFbm(period: number, octaves: number, seed: number): (u: number, v: number) => number {
  const layers = Array.from({ length: octaves }, (_, i) => tilingNoise(period * 2 ** i, seed + i));
  const total = 2 - 2 ** (1 - octaves);
  return (u, v) => layers.reduce((sum, layer, i) => sum + layer(u, v) / 2 ** i, 0) / total;
}

/** Distance to the nearest border between random cells, 0 on the border. Repeats after `period` cells. */
function tilingCells(period: number, seed: number): (u: number, v: number) => number {
  const random = seeded(seed);
  const points = Float32Array.from({ length: period * period * 2 }, () => random());
  return (u, v) => {
    const x = u * period;
    const y = v * period;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let first = 9;
    let second = 9;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const k = (((yi + j + period) % period) * period + ((xi + i + period) % period)) * 2;
        const d = Math.hypot(xi + i + (points[k] ?? 0) - x, yi + j + (points[k + 1] ?? 0) - y);
        if (d < first) {
          second = first;
          first = d;
        } else if (d < second) second = d;
      }
    }
    return clamp(second - first, 0, 1);
  };
}

function sampleGrid(at: (u: number, v: number) => number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) out[y * SIZE + x] = at(x / SIZE, y / SIZE);
  return out;
}

/** Stretches values to fill 0 to 1, so thresholds in shaders mean the same thing for every channel. */
function spread(values: Float32Array): Float32Array {
  const sorted = Float32Array.from(values).sort();
  const lo = sorted[Math.floor(sorted.length * 0.005)] ?? 0;
  const hi = sorted[Math.floor(sorted.length * 0.995)] ?? 1;
  return values.map((v) => clamp((v - lo) / (hi - lo), 0, 1));
}

interface NoiseData {
  readonly shades: Uint8Array<ArrayBuffer>;
  readonly slopes: Uint8Array<ArrayBuffer>;
}

function makeNoise(): NoiseData {
  const cloud = spread(sampleGrid(tilingFbm(8, 5, 11)));
  const grain = spread(sampleGrid(tilingFbm(96, 2, 31)));
  const cells = sampleGrid(tilingCells(14, 51));
  const blotch = spread(sampleGrid(tilingFbm(5, 6, 71)));
  const shades = new Uint8Array(SIZE * SIZE * 4);
  const slopes = new Uint8Array(SIZE * SIZE * 4);
  const slope = (values: Float32Array, x: number, y: number, dx: number, dy: number, gain: number) => {
    const at = (i: number, j: number) => values[((y + j + SIZE) % SIZE) * SIZE + ((x + i + SIZE) % SIZE)] ?? 0;
    return clamp(127.5 + (at(-dx, -dy) - at(dx, dy)) * gain, 0, 255);
  };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      shades.set([cloud, grain, cells, blotch].map((c) => (c[i] ?? 0) * 255), i * 4);
      slopes.set(
        [slope(cloud, x, y, 1, 0, 900), slope(cloud, x, y, 0, 1, 900), slope(grain, x, y, 1, 0, 160), slope(grain, x, y, 0, 1, 160)],
        i * 4,
      );
    }
  }
  return { shades, slopes };
}

/** Kept for the life of the page: it takes a while to make and every session needs the same one. */
let noiseData: NoiseData | null = null;

function noiseTexture(data: Uint8Array<ArrayBuffer>): DataTexture {
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Repeating noise, one kind per channel. Shades: soft cloud, fine grain, cell borders, large blotches.
 * Slopes: the x and y slope of the cloud, then of the grain, with 0.5 meaning flat.
 */
export function noiseTextures(): { shades: DataTexture; slopes: DataTexture } {
  noiseData ??= makeNoise();
  return { shades: noiseTexture(noiseData.shades), slopes: noiseTexture(noiseData.slopes) };
}

/** A rectangle of ground covered by a texture. */
export interface Area {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
}

const PUDDLE_TEXEL = 0.5;

/**
 * `puddleNoise` from sim/surfaces.ts, before it is cut off at the water line, so the
 * shader can cut it off itself and keep the edge sharp. 0 to 1 here means 0.5 to 0.8 there.
 */
export function puddleTexture(area: Area): DataTexture {
  const columns = Math.ceil(area.width / PUDDLE_TEXEL);
  const rows = Math.ceil(area.depth / PUDDLE_TEXEL);
  const data = new Uint8Array(columns * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const x = area.x + ((c + 0.5) / columns) * area.width;
      const z = area.z + ((r + 0.5) / rows) * area.depth;
      data[r * columns + c] = clamp((puddleNoise(x, z) - 0.5) / 0.3, 0, 1) * 255;
    }
  }
  return dataMap(new DataTexture(data, columns, rows, RedFormat, UnsignedByteType));
}

/** Stands in for the puddle map in dry weather. */
export function noPuddles(): DataTexture {
  return dataMap(new DataTexture(new Uint8Array([0]), 1, 1, RedFormat, UnsignedByteType));
}

/** Ground heights on the terrain's grid, for telling how deep the water is. */
export function heightTexture(terrain: Terrain, heights: Float32Array): DataTexture {
  const data = Uint16Array.from(heights, (h) => DataUtils.toHalfFloat(h));
  return dataMap(new DataTexture(data, terrain.columns, terrain.rows, RedFormat, HalfFloatType));
}

function dataMap(texture: DataTexture): DataTexture {
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.magFilter = texture.minFilter = LinearFilter;
  // Rows of single bytes are rarely a multiple of four long.
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
