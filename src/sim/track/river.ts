import { clamp, fbm, mix, smoothstep } from "../random";
import type { River, RiverPoint } from "./definition";

const SPACING = 1;
/** Samples in a bend are a little further apart, but never as much as this. */
const WIDEST_STEP = 1.8;
/** Banks end this far from the water's edge, metres. */
const VALLEY = 16;
/** Water stands this far below the lip of its bank. */
const FREEBOARD = 0.55;
/** Reach of the rock mass that a waterfall comes down from, past the edge of the water. */
const BLUFF = 13;

/** One cross-section of a river, a metre from the next. */
export interface RiverSample {
  readonly x: number;
  readonly z: number;
  /** Unit vector pointing downstream. */
  readonly alongX: number;
  readonly alongZ: number;
  readonly halfWidth: number;
  readonly depth: number;
  /** Height of the water. */
  readonly level: number;
  /** Metres from the source. */
  readonly s: number;
  /** Metres per second. */
  readonly speed: number;
}

/** A place where the water drops: the sample at the lip, and the level it lands on. */
export interface Fall {
  readonly lip: RiverSample;
  readonly foot: number;
  readonly drop: number;
}

export interface RiverPlace {
  readonly sample: RiverSample;
  /** Metres from the middle of the stream, positive on the right looking downstream. */
  readonly lateral: number;
  /** Metres from the water's edge, negative in the water. */
  readonly outside: number;
}

/** A river worked out metre by metre: a smooth curve through the points of its definition. */
export class RiverCourse {
  readonly samples: readonly RiverSample[];
  readonly falls: readonly Fall[];
  readonly frozen: boolean;
  private readonly minX: number;
  private readonly maxX: number;
  private readonly minZ: number;
  private readonly maxZ: number;

  constructor(readonly def: River) {
    this.samples = trace(def.points);
    this.falls = fallsOf(def.points, this.samples);
    this.frozen = def.frozen ?? false;
    const reach = VALLEY + BLUFF + Math.max(...this.samples.map((s) => s.halfWidth));
    const xs = this.samples.map((s) => s.x);
    const zs = this.samples.map((s) => s.z);
    this.minX = Math.min(...xs) - reach;
    this.maxX = Math.max(...xs) + reach;
    this.minZ = Math.min(...zs) - reach;
    this.maxZ = Math.max(...zs) + reach;
  }

  /** The cross-section a point belongs to, or null well away from the river. */
  locate(x: number, z: number): RiverPlace | null {
    if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) return null;
    let best = this.samples[0];
    let nearest = Infinity;
    for (let i = 0; i < this.samples.length; ) {
      const s = this.samples[i];
      if (!s) break;
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < nearest) {
        nearest = d;
        best = s;
      }
      // Samples further along can't be closer than this one by more than the way there.
      i += Math.max(1, Math.floor((d - nearest) / WIDEST_STEP));
    }
    if (!best) return null;
    const lateral = (z - best.z) * best.alongX - (x - best.x) * best.alongZ;
    return { sample: best, lateral, outside: nearest - best.halfWidth };
  }

  /** Whether nothing big may grow here: in the water, or where it would hide a fall from the south. */
  keepsClear(x: number, z: number): boolean {
    const near = this.locate(x, z);
    if (!near) return false;
    if (near.outside < 1.5) return true;
    return this.falls.some(({ lip, drop }) => {
      const ahead = (x - lip.x) * lip.alongX + (z - lip.z) * lip.alongZ;
      return ahead > -2 && ahead < drop + 9 && near.outside < 6;
    });
  }

  /** Whether a wheel standing here is in the water. */
  wets({ x, y, z }: { readonly x: number; readonly y: number; readonly z: number }): boolean {
    const place = this.frozen ? null : this.locate(x, z);
    return place !== null && place.outside < 0 && place.sample.level > y + 0.03;
  }

  /** Height of the ground after the river has run through it. */
  carve(x: number, z: number, height: number, seaLevel: number): number {
    const place = this.locate(x, z);
    if (!place) return height;
    let ground = height;
    for (const { lip } of this.falls) ground = bluff(lip, x, z, ground);
    const { sample, outside } = place;
    if (outside > VALLEY) return ground;
    if (outside > 0) {
      // Away from the water, the line where the level drops wanders, or a fall would stand in a straight wall.
      const wander = smoothstep(0.5, 6, outside) * 9;
      const land = this.locate(x + (fbm(x / 8, z / 8, 93) - 0.5) * wander, z + (fbm(x / 8, z / 8, 94) - 0.5) * wander)?.sample ?? sample;
      const bank = land.level + FREEBOARD;
      ground = Math.min(ground, bank + outside * (this.def.banks ?? 0.8));
      // Where the land lies lower than the water, it is built up to hold the water in.
      if (land.level > seaLevel + 1) ground = Math.max(ground, bank - Math.max(0, outside - 3.5) * 1.5);
    }
    if (outside > 1.6) return ground;
    return mix(sample.level + FREEBOARD, sample.level - sample.depth, smoothstep(1.6, -Math.min(2.5, sample.halfWidth * 0.6), outside));
  }
}

/** The rock mass a waterfall comes down from: broken high ground around and behind the lip. */
function bluff(lip: RiverSample, x: number, z: number, height: number): number {
  const behind = (lip.x - x) * lip.alongX + (lip.z - z) * lip.alongZ;
  const beside = Math.max(0, Math.abs((z - lip.z) * lip.alongX - (x - lip.x) * lip.alongZ) - lip.halfWidth);
  const ragged = (fbm(x / 9, z / 9, 91) - 0.5) * 6;
  const mass = smoothstep(-1.2, 0.8, behind + ragged * 0.35 * smoothstep(0, 4, beside)) * smoothstep(BLUFF, BLUFF * 0.45, Math.hypot(Math.max(0, behind), beside) + ragged);
  return mix(height, Math.max(height, lip.level + 0.9 + 2.2 * fbm(x / 7, z / 7, 92)), mass);
}

function trace(points: readonly RiverPoint[]): RiverSample[] {
  const point = (i: number) => {
    const p = points[clamp(i, 0, points.length - 1)];
    if (!p) throw new Error("A river needs points");
    return p;
  };
  const out: RiverSample[] = [];
  let travelled = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [before, from, to, after] = [point(i - 1), point(i), point(i + 1), point(i + 2)];
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.max(1, Math.round(length / SPACING));
    const curve = (a: number, b: number, c: number, d: number, t: number) =>
      0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
    const slope = (a: number, b: number, c: number, d: number, t: number) =>
      0.5 * (c - a + 2 * (2 * a - 5 * b + 4 * c - d) * t + 3 * (3 * b - a - 3 * c + d) * t * t);
    const start = from.level - (from.fall ?? 0);
    // The lip belongs to the water above it, so a fall starts one step along.
    for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
      const t = k / steps;
      const dx = slope(before.x, from.x, to.x, after.x, t);
      const dz = slope(before.z, from.z, to.z, after.z, t);
      const d = Math.hypot(dx, dz) || 1;
      const halfWidth = mix(from.width, to.width, fadeIn(t)) / 2;
      const depth = mix(from.depth ?? 1.4, to.depth ?? 1.4, t);
      const steepness = (start - to.level) / length;
      out.push({
        x: curve(before.x, from.x, to.x, after.x, t),
        z: curve(before.z, from.z, to.z, after.z, t),
        alongX: dx / d, alongZ: dz / d, halfWidth, depth,
        level: mix(start, to.level, t),
        s: travelled + t * length,
        speed: clamp(5.5 / halfWidth + steepness * 22, 0.5, 5),
      });
    }
    travelled += length;
  }
  return out;
}

const fadeIn = (t: number) => t * t * (3 - 2 * t);

function fallsOf(points: readonly RiverPoint[], samples: readonly RiverSample[]): Fall[] {
  return points.flatMap(({ x, z, level, fall }) => {
    if (!fall) return [];
    const lip = samples.reduce((best, s) => (Math.hypot(s.x - x, s.z - z) < Math.hypot(best.x - x, best.z - z) ? s : best));
    return [{ lip, foot: level - fall, drop: fall }];
  });
}
