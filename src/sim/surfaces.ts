import type { TyreKind } from "./parts";
import { noise, smoothstep } from "./random";

export const SURFACES = {
  asphalt: { grip: 1, rolling: 0.012, marks: "rubber" },
  concrete: { grip: 0.95, rolling: 0.012, marks: "rubber" },
  kerb: { grip: 0.95, rolling: 0.02, marks: "rubber" },
  grass: { grip: 0.58, rolling: 0.07, marks: "dirt" },
  /** A graded dirt road. */
  dirt: { grip: 0.74, rolling: 0.025, marks: "dirt" },
  sand: { grip: 0.5, rolling: 0.11, marks: "dirt" },
  snow: { grip: 0.42, rolling: 0.06, marks: "snow" },
  /** A road that has been ploughed but not cleared. */
  packedSnow: { grip: 0.62, rolling: 0.02, marks: "snow" },
  ice: { grip: 0.22, rolling: 0.006, marks: "none" },
  /** A road with a river running over it. The water drags at the wheels. */
  ford: { grip: 0.6, rolling: 0.2, marks: "none" },
} as const satisfies Record<string, { grip: number; rolling: number; marks: "rubber" | "dirt" | "snow" | "none" }>;

export type SurfaceName = keyof typeof SURFACES;

export const WEATHERS = ["clear", "rain", "snow", "fog"] as const;
export type Weather = (typeof WEATHERS)[number];
export const TIMES = ["day", "sunset", "night"] as const;
export type TimeOfDay = (typeof TIMES)[number];

export interface Conditions {
  readonly weather: Weather;
  readonly time: TimeOfDay;
}

const isSealed = (surface: SurfaceName) => surface === "asphalt" || surface === "concrete" || surface === "kerb";

/** Share of a surface's dry grip that is left in this weather, on street tyres. */
function weatherGrip(surface: SurfaceName, weather: Weather): number {
  if (weather === "rain") return isSealed(surface) ? 0.76 : 0.82;
  if (weather === "snow") return isSealed(surface) ? 0.62 : 0.8;
  return 1;
}

/** Grip compared with street tyres. The first three are tarmac, by weather. */
interface Tread {
  readonly dry: number;
  readonly wet: number;
  readonly snowy: number;
  /** Dirt, grass and sand. */
  readonly loose: number;
  /** Lying snow, fresh or ploughed. */
  readonly snow: number;
  readonly ice: number;
  /** Share of its grip a tyre keeps in the middle of a puddle, and of a frozen one. */
  readonly puddle: number;
  readonly frozenPuddle: number;
}

const TREADS: Readonly<Record<TyreKind, Tread>> = {
  street: { dry: 1, wet: 1, snowy: 1, loose: 1, snow: 1, ice: 1, puddle: 0.62, frozenPuddle: 0.62 },
  slick: { dry: 1.15, wet: 0.74, snowy: 0.66, loose: 0.7, snow: 0.66, ice: 0.8, puddle: 0.42, frozenPuddle: 0.55 },
  drift: { dry: 0.97, wet: 0.92, snowy: 0.9, loose: 0.88, snow: 0.85, ice: 0.9, puddle: 0.55, frozenPuddle: 0.6 },
  gravel: { dry: 0.88, wet: 0.95, snowy: 1.1, loose: 1.26, snow: 1.16, ice: 1, puddle: 0.72, frozenPuddle: 0.66 },
  studded: { dry: 0.84, wet: 0.88, snowy: 1.34, loose: 1.08, snow: 1.42, ice: 2, puddle: 0.66, frozenPuddle: 0.92 },
};

function treadGrip(surface: SurfaceName, weather: Weather, tyres: TyreKind): number {
  const tread = TREADS[tyres];
  switch (surface) {
    case "asphalt": case "concrete": case "kerb": return weather === "rain" ? tread.wet : weather === "snow" ? tread.snowy : tread.dry;
    case "dirt": case "grass": case "sand": case "ford": return tread.loose;
    case "snow": case "packedSnow": return tread.snow;
    case "ice": return tread.ice;
    default: {
      const unknown: never = surface;
      throw new Error(`Unknown surface ${String(unknown)}`);
    }
  }
}

/** Grip away from any puddles. */
export function plainGrip(surface: SurfaceName, weather: Weather, tyres: TyreKind): number {
  return SURFACES[surface].grip * weatherGrip(surface, weather) * treadGrip(surface, weather, tyres);
}

/** How far the ground can lean before no water stays on it, as 1 - the upward part of its normal. About one in five. */
export const DRY_LEAN = 0.02;
/** Water stands wherever `puddleNoise` is above this, and is at its deepest this much higher up. */
export const PUDDLES = { from: 0.535, rise: 0.2 } as const;

/** The unevenness that puddles gather in, 0 to 1. */
export function puddleNoise(x: number, z: number): number {
  return noise(x / 12, z / 12, 41) * 0.7 + noise(x / 4.3, z / 4.3, 42) * 0.3;
}

/**
 * How deep the standing water (or ice, when it snows) is at a point on the ground, 0 to 1.
 * `up` is the upward part of the ground's normal: water runs off a slope.
 * The renderer draws puddles from this same function, so what looks slippery is slippery.
 */
export function puddleDepth(x: number, z: number, up: number): number {
  const lean = Math.min(1, Math.max(0, (1 - up) / DRY_LEAN));
  return Math.min(1, Math.max(0, (puddleNoise(x, z) - PUDDLES.from - lean * lean * 0.5) / PUDDLES.rise));
}

/** Drifts of fallen leaves on the road, 0 to 1. */
export function leafCover(x: number, z: number): number {
  return smoothstep(0.52, 0.68, noise(x / 13, z / 13, 77)) * 0.9 + 0.06;
}

export function gripAt(surface: SurfaceName, weather: Weather, tyres: TyreKind, x: number, z: number, up: number): number {
  const base = plainGrip(surface, weather, tyres);
  if (weather !== "rain" && weather !== "snow") return base;
  if (surface !== "asphalt" && surface !== "concrete") return base;
  const kept = weather === "rain" ? TREADS[tyres].puddle : TREADS[tyres].frozenPuddle;
  return base * (1 - (1 - kept) * puddleDepth(x, z, up));
}
