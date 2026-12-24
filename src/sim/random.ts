/** Small seeded generator, so a track always grows the same trees. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lattice(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise, 0 to 1. */
export function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const top = mix(lattice(xi, yi, seed), lattice(xi + 1, yi, seed), u);
  const bottom = mix(lattice(xi, yi + 1, seed), lattice(xi + 1, yi + 1, seed), u);
  return mix(top, bottom, v);
}

/** Four octaves of noise, 0 to 1. */
export function fbm(x: number, y: number, seed: number): number {
  let sum = 0;
  let amplitude = 0.5;
  for (let i = 0; i < 4; i++) {
    sum += noise(x, y, seed + i) * amplitude;
    x *= 2.03;
    y *= 2.03;
    amplitude /= 2;
  }
  return sum / 0.9375;
}

const fade = (t: number) => t * t * (3 - 2 * t);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const smoothstep = (from: number, to: number, v: number) => fade(clamp((v - from) / (to - from), 0, 1));
