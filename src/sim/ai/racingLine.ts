import type { Track } from "../track/track";
import { clamp } from "../random";

/** A path around the track with one entry for each track sample. */
export interface RacingLine {
  /** Metres right of the centre line. */
  readonly lateral: Float64Array;
  /** Signed, 1/m. Positive turns right, like TrackSample.curvature. */
  readonly curvature: Float64Array;
  /** Compass direction of the path on the ground, radians, clockwise seen from above; 0 faces -Z. */
  readonly bearing: Float64Array;
  /** Metres along the path to the next entry. */
  readonly step: Float64Array;
}

/** The ideal line, and what is left of it when another car takes up the other side of the road. */
export interface LineSet {
  readonly ideal: RacingLine;
  readonly left: RacingLine;
  readonly right: RacingLine;
}

/** How far past the edge of the road the middle of the car may go. Negative stays inside. */
const EDGE = -1;
/** On a rally stage nothing holds a car that slides wide, so its line keeps this much more in hand. */
const RALLY_MARGIN = 0.4;
/** Two cars holding the inner limits of the left and right lines pass without touching. */
const SPLIT = 1.15;
const SWEEPS = 260;
const ROUNDS = 7;

const cache = new WeakMap<Track, LineSet>();

export function linesFor(track: Track): LineSet {
  const known = cache.get(track);
  if (known) return known;
  const margin = track.def.style === "rally" ? RALLY_MARGIN : 0;
  const edge = track.samples.map((s) => s.halfWidth + EDGE - margin);
  const lines: LineSet = {
    ideal: smoothest(track, edge.map((e) => -e), edge),
    left: smoothest(track, edge.map((e) => -e), edge.map(() => -SPLIT)),
    right: smoothest(track, edge.map(() => SPLIT), edge),
  };
  cache.set(track, lines);
  return lines;
}

/**
 * The path with the least total bending between two limits, which gives wide-apex-wide through
 * corners. Each round straightens the equations around the current path; each sweep then moves one
 * point at a time to where it bends the path least.
 */
function smoothest(track: Track, low: readonly number[], high: readonly number[]): RacingLine {
  const { samples } = track;
  const n = samples.length;
  const e = Float64Array.from(samples, (_, i) => ((low[i] ?? 0) + (high[i] ?? 0)) / 2);
  const x = new Float64Array(n);
  const z = new Float64Array(n);
  const nx = new Float64Array(n);
  const nz = new Float64Array(n);
  const weight = new Float64Array(n);
  const place = (i: number) => {
    const s = samples[i];
    if (!s) return;
    x[i] = s.position.x + s.right.x * (e[i] ?? 0);
    z[i] = s.position.z + s.right.z * (e[i] ?? 0);
  };
  const at = (a: Float64Array, i: number) => a[i < 0 ? i + n : i >= n ? i - n : i] ?? 0;
  const bend = (i: number) => nx[i]! * (at(x, i - 1) - 2 * x[i]! + at(x, i + 1)) + nz[i]! * (at(z, i - 1) - 2 * z[i]! + at(z, i + 1));

  for (let i = 0; i < n; i++) place(i);
  for (let round = 0; round < ROUNDS; round++) {
    for (let i = 0; i < n; i++) {
      const dx = at(x, i + 1) - at(x, i - 1);
      const dz = at(z, i + 1) - at(z, i - 1);
      const along = Math.hypot(dx, dz) || 1;
      nx[i] = -dz / along;
      nz[i] = dx / along;
      weight[i] = 1 / (along / 2) ** 3;
    }
    for (let sweep = 0; sweep < SWEEPS; sweep++) {
      for (let i = 0; i < n; i++) {
        const s = samples[i];
        if (!s) continue;
        let slope = 0;
        let stiffness = 1e-9;
        for (let k = -1; k <= 1; k++) {
          const j = (i + k + n) % n;
          const effect = (nx[j]! * s.right.x + nz[j]! * s.right.z) * (k === 0 ? -2 : 1);
          slope += weight[j]! * bend(j) * effect;
          stiffness += weight[j]! * effect * effect;
        }
        // Over-relaxed: a bit further than ideal, because the neighbours are about to follow.
        e[i] = clamp(e[i]! - (1.6 * slope) / stiffness, low[i] ?? 0, high[i] ?? 0);
        place(i);
      }
    }
  }
  return measure(e, x, z);
}

function measure(lateral: Float64Array, x: Float64Array, z: Float64Array): RacingLine {
  const n = lateral.length;
  const wrap = (i: number) => (i + n) % n;
  const chord = (i: number) => ({ dx: x[wrap(i + 1)]! - x[wrap(i)]!, dz: z[wrap(i + 1)]! - z[wrap(i)]! });
  const step = new Float64Array(n);
  const bearing = new Float64Array(n);
  const curvature = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = chord(i - 1);
    const b = chord(i);
    const before = Math.hypot(a.dx, a.dz);
    const after = Math.hypot(b.dx, b.dz);
    step[i] = after;
    bearing[i] = Math.atan2(a.dx + b.dx, -(a.dz + b.dz));
    curvature[i] = Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz) / ((before + after) / 2);
  }
  return { lateral, curvature: Float64Array.from(curvature, (k, i) => (curvature[wrap(i - 1)]! + 2 * k + curvature[wrap(i + 1)]!) / 4), bearing, step };
}
