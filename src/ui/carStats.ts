import { CAR_SPECS, type CarSpec } from "../sim/carSpecs";
import { type CarSetup, PART_KINDS, PARTS, STOCK, setupTuning, type TyreKind } from "../sim/parts";
import { plainGrip, type SurfaceName, type Weather } from "../sim/surfaces";
import { straightRun } from "../sim/straight";
import type { Tuning } from "../sim/tuning";
import { fit } from "./config";
import { trackFor } from "./trackMap";

/** What a car is being judged on. */
export interface Road {
  readonly weather: Weather;
  /** How much of the lap is made of what. Adds up to 1. */
  readonly surfaces: ReadonlyMap<SurfaceName, number>;
}

/** Where cars are compared when no track is involved. */
export const DRY_ROAD: Road = { weather: "clear", surfaces: new Map([["asphalt", 1]]) };

export function roadOf(trackId: string, weather: Weather): Road {
  const track = trackFor(trackId);
  if (!track) return { ...DRY_ROAD, weather };
  const surfaces = new Map<SurfaceName, number>();
  for (const { surface } of track.samples) surfaces.set(surface, (surfaces.get(surface) ?? 0) + 1 / track.samples.length);
  return { weather, surfaces };
}

/** Average grip of these tyres around the lap, compared with street tyres on dry asphalt. */
export function roadGrip({ weather, surfaces }: Road, tyres: TyreKind): number {
  return [...surfaces].reduce((sum, [surface, share]) => sum + share * plainGrip(surface, weather, tyres), 0);
}

export interface TyreAdvice {
  readonly tyres: TyreKind;
  readonly name: string;
  /** How much more grip they have, 0.2 is a fifth more. */
  readonly gain: number;
}

/** The tyres that grip best here, compared with the ones fitted. Null if those are the ones. */
export function tyreAdvice(road: Road, fitted: TyreKind): TyreAdvice | null {
  const [best] = PARTS.tyres.map(({ id, name }) => ({ id, name, grip: roadGrip(road, id) })).toSorted((a, b) => b.grip - a.grip);
  if (!best || best.id === fitted) return null;
  return { tyres: best.id, name: best.name, gain: best.grip / roadGrip(road, fitted) - 1 };
}

/* Numbers ------------------------------------------------------------------------------------------ */

const HP_PER_KW = 1.341;
const KMH = 3.6;
const HUNDRED = 100 / KMH;
/** Share of the weight on the back wheels under power. */
const SQUAT = 0.56;
const SPEED_STEP = 0.25;
/** The last few centimetres of a stop take long to work out and don't matter, m/s. */
const WALKING = 0.5;

/** A number worked out from a car's tuning and the grip of the road under it. */
type Measure = (t: Tuning, ground: number) => number;

/** Forward pull at this speed on full throttle, N. Follows the wheels and the air in car.ts, without the gear changes. */
function pull(t: Tuning, ground: number, v: number): number {
  const load = t.mass * t.gravity + t.downforce * v * v;
  const engine = Math.min(t.driveForce, (t.power * 1000) / Math.max(v, 1)) * Math.min(1, (t.topSpeed - v) / 3);
  const rear = Math.min(engine * t.rearDrive, t.gripRear * ground * load * SQUAT);
  const front = Math.min(engine * (1 - t.rearDrive), t.gripFront * ground * load * (1 - SQUAT));
  return rear + front - t.drag * v * v;
}

/** In km/h. */
const topSpeed: Measure = (t, ground) => {
  let v = t.topSpeed;
  while (v > 0 && pull(t, ground, v) <= 0) v -= SPEED_STEP;
  return Math.max(0, v) * KMH;
};

/** Seconds from standstill to 100 km/h. */
const sprint: Measure = (t, ground) => straightRun(t, ground, 0, HUNDRED).seconds;

/** Seconds from 100 to 140 km/h. Strong cars spin their wheels up to 100, so it is here that a better engine shows. */
const overtake: Measure = (t, ground) => straightRun(t, ground, HUNDRED, 140 / KMH).seconds;

/** Sideways grip at 100 km/h, in g of the game's own gravity. */
const cornering: Measure = (t, ground) =>
  ((t.gripFront + t.gripRear) / 2) * ground * (1 + (t.downforce * HUNDRED ** 2) / (t.mass * t.gravity));

/** Metres to stop from 100 km/h. */
const braking: Measure = (t, ground) => straightRun(t, ground, HUNDRED, WALKING).metres;

/** Seconds from one speed to another, leaving out wheelspin and gear changes. */
const roughRun = (from: number, to: number): Measure => (t, ground) => {
  let seconds = 0;
  for (let v = from; v < to; v += SPEED_STEP * 2) seconds += (SPEED_STEP * 2 * t.mass) / Math.max(pull(t, ground, v), 1);
  return seconds;
};

/** Good enough to tell which part is the better one, at a fraction of the work. */
const ROUGH = new Map<Measure, Measure>([
  [sprint, roughRun(0, HUNDRED)],
  [overtake, roughRun(HUNDRED, 140 / KMH)],
  [braking, (t, ground) => HUNDRED ** 2 / Math.min(t.brakeForce / t.mass, cornering(t, ground) * t.gravity)],
]);

/** What the garage shows, with the way each number should go. */
export const FIGURES = {
  power: { better: "more", measure: (t) => t.power * HP_PER_KW },
  weight: { better: "less", measure: (t) => t.mass },
  topSpeed: { better: "more", measure: topSpeed },
  sprint: { better: "less", measure: sprint },
  overtake: { better: "less", measure: overtake },
  braking: { better: "less", measure: braking },
  grip: { better: "more", measure: cornering },
} as const satisfies Record<string, { readonly better: "more" | "less"; readonly measure: Measure }>;
export type FigureName = keyof typeof FIGURES;
export const FIGURE_NAMES = ["power", "weight", "topSpeed", "sprint", "overtake", "braking", "grip"] as const satisfies readonly FigureName[];

export function carFigure(name: FigureName, spec: CarSpec, setup: CarSetup, road: Road): number {
  return measured(FIGURES[name].measure, spec, setup, road);
}

function measured(measure: Measure, spec: CarSpec, setup: CarSetup, road: Road): number {
  return measure(setupTuning(spec, setup), roadGrip(road, setup.tyres));
}

export type DriveType = "front" | "rear" | "all";

export function driveType(spec: CarSpec, setup: CarSetup): DriveType {
  const { rearDrive } = setupTuning(spec, setup);
  return rearDrive > 0.95 ? "rear" : rearDrive < 0.05 ? "front" : "all";
}

/* Bars --------------------------------------------------------------------------------------------- */

/** The worst car still gets a visible bar. */
const SHORTEST = 0.12;

/** Turns a value into a bar length from 0 to 1. */
export type Scale = (value: number) => number;

/** Runs from the lowest to the highest value any car can reach with any parts. */
function scaleFor(measure: Measure, road: Road): Scale {
  const ends = CAR_SPECS.flatMap((spec) => {
    const value = (setup: CarSetup) => measured(measure, spec, setup, road);
    const rough = (setup: CarSetup) => measured(ROUGH.get(measure) ?? measure, spec, setup, road);
    let low = STOCK;
    let high = STOCK;
    // Parts hardly depend on each other, so the best of each kind makes the best build.
    for (const kind of PART_KINDS) {
      const options = PARTS[kind].map(({ id }) => ({ id, value: rough(fit(STOCK, kind, id)) })).toSorted((a, b) => a.value - b.value);
      low = fit(low, kind, options[0]?.id);
      high = fit(high, kind, options.at(-1)?.id);
    }
    return [value(STOCK), value(low), value(high)];
  });
  const min = Math.min(...ends);
  const max = Math.max(...ends);
  return (value) => SHORTEST + (1 - SHORTEST) * Math.min(1, Math.max(0, (value - min) / (max - min)));
}

type FigureScales = Readonly<Record<FigureName, Scale>>;
const garageScales = new Map<string, FigureScales>();

/** Bars for the garage. Kept, because it takes every car and every part to work out, and the menu stands still meanwhile. */
export function figureScales(road: Road): FigureScales {
  // The road only counts by its grip.
  const key = PARTS.tyres.map(({ id }) => roadGrip(road, id)).join();
  const known = garageScales.get(key);
  if (known) return known;
  const scale = (name: FigureName) => scaleFor(FIGURES[name].measure, road);
  const scales: FigureScales = { power: scale("power"), weight: scale("weight"), topSpeed: scale("topSpeed"), sprint: scale("sprint"), overtake: scale("overtake"), braking: scale("braking"), grip: scale("grip") };
  garageScales.set(key, scales);
  return scales;
}

export const STAT_NAMES = ["speed", "acceleration", "grip", "slide", "weight"] as const;
export type StatName = (typeof STAT_NAMES)[number];
export type CarStats = Readonly<Record<StatName, number>>;

const STATS: Readonly<Record<StatName, Measure>> = {
  speed: topSpeed,
  acceleration: (t, ground) => 1 / sprint(t, ground),
  grip: cornering,
  // A loose tail, a big angle before the catch, little grip once sliding, and rear drive.
  slide: (t) => t.gripFront - t.gripRear + t.driftLimit / 100 + (1 - t.slideRear) + t.rearDrive * 0.2,
  weight: (t) => t.mass,
};
const statScales = new Map<StatName, Scale>();

/** Bar lengths from 0 to 1 on a dry road, compared with every other car. */
export function carStats(spec: CarSpec, setup: CarSetup): CarStats {
  const bar = (name: StatName) => {
    const scale = statScales.get(name) ?? scaleFor(STATS[name], DRY_ROAD);
    statScales.set(name, scale);
    return scale(measured(STATS[name], spec, setup, DRY_ROAD));
  };
  return { speed: bar("speed"), acceleration: bar("acceleration"), grip: bar("grip"), slide: bar("slide"), weight: bar("weight") };
}
