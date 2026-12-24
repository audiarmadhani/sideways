import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from "three";
import { clamp, fbm, noise, smoothstep } from "../../sim/random";

const CELL = 128;
/** Puffs turn within their cell, so they have to fit in the circle that stays inside it. */
const INNER = 0.7;
export const PUFF_VARIANTS = 2;
const ATLAS = CELL * PUFF_VARIANTS;
const STREAKS = 64;

/** Slow to paint, and every session needs them. */
let puffs: Uint8Array | null = null;
let streaks: Uint8Array | null = null;

/**
 * Four different puffs of smoke in a 2 x 2 grid. Red and green hold the direction the surface
 * faces, so puffs can be lit; blue holds how thick the smoke is. Each is a plain soft haze:
 * the wisps come from alpha, a tileable noise that belongs to the place and not to the puff,
 * so that overlapping puffs read as one cloud.
 */
export function puffAtlas(): DataTexture {
  puffs ??= paintPuffs();
  return repeating(puffs, ATLAS);
}

function paintPuffs(): Uint8Array {
  const size = ATLAS;
  const data = new Uint8Array(size * size * 4);
  for (let cell = 0; cell < PUFF_VARIANTS ** 2; cell++) {
    const thickness = (x: number, y: number) => {
      const u = ((x / (CELL - 1)) * 2 - 1) / INNER;
      const v = ((y / (CELL - 1)) * 2 - 1) / INNER;
      const bend = (fbm(u * 1.3 + 20, v * 1.3 + 20, cell * 9 + 1) - 0.5) * 0.7;
      const out = Math.hypot(u + bend, v - bend);
      const billow = 0.6 + 0.8 * fbm(u * 1.8 + 40, v * 1.8 + 40, cell * 9 + 5);
      return clamp(Math.exp(-out * out * 3.2) * billow, 0, 1) * smoothstep(1, 0.45, Math.hypot(u, v));
    };
    const height = Float32Array.from({ length: CELL * CELL }, (_, i) => thickness(i % CELL, Math.floor(i / CELL)));
    const at = (x: number, y: number) => height[clamp(y, 0, CELL - 1) * CELL + clamp(x, 0, CELL - 1)] ?? 0;
    const left = (cell % PUFF_VARIANTS) * CELL;
    const top = Math.floor(cell / PUFF_VARIANTS) * CELL;
    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        const steep = CELL * 0.08;
        const nx = (at(x - 6, y) - at(x + 6, y)) * steep;
        const ny = (at(x, y - 6) - at(x, y + 6)) * steep;
        const length = Math.hypot(nx, ny, 1);
        data.set([(nx / length) * 127 + 128, (ny / length) * 127 + 128, at(x, y) * 255], ((top + y) * size + left + x) * 4);
      }
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wisp = tiled(x, y, size, (px, py) => fbm(px / 48, py / 48, 61));
      data[(y * size + x) * 4 + 3] = clamp((wisp - 0.5) * 1.9 + 0.5, 0, 1) * 255;
    }
  }
  return data;
}

/** Blends a pattern with shifted copies of itself, so that opposite edges of the tile meet. */
function tiled(x: number, y: number, size: number, pattern: (x: number, y: number) => number): number {
  const u = x / size;
  const v = y / size;
  return (pattern(x, y) * (1 - u) + pattern(x - size, y) * u) * (1 - v) + (pattern(x, y - size) * (1 - u) + pattern(x - size, y - size) * u) * v;
}

/** Tileable speckle, stretched along the marks so they look like they were dragged on. */
export function streakNoise(): DataTexture {
  streaks ??= paintStreaks();
  return repeating(streaks, STREAKS);
}

function paintStreaks(): Uint8Array {
  const size = STREAKS;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fine = tiled(x, y, size, (px, py) => noise(px / 1.6, py / 1.6, 3));
      const coarse = tiled(x, y, size, (px, py) => noise(px / 9, py / 9, 4));
      data.set([fine * 255, coarse * 255, 0, 255], (y * size + x) * 4);
    }
  }
  return data;
}

function repeating(data: Uint8Array, size: number): DataTexture {
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
