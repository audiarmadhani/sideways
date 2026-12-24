import { seeded } from "../sim/random";
import type { BodyStyle } from "../sim/carSpecs";
import type { PartId } from "../sim/parts";

/** What makes one engine sound different from another. */
export interface EngineProfile {
  /** Revolutions per minute at the red line. */
  readonly redline: number;
  /**
   * Loudness of each multiple of half the crank speed, which is how often one cylinder fires.
   * A four-cylinder is strongest at 4, 8, 12; uneven firing fills in the numbers between.
   */
  readonly orders: (n: number) => number;
  /** Fixed resonances of exhaust and body, [Hz, dB, width]. */
  readonly body: readonly [readonly [number, number, number], readonly [number, number, number]];
  /** Low-pass corner at idle, and how much the revs add, Hz. */
  readonly dull: number;
  readonly bright: number;
  /** How hard the waveform is squashed under load. */
  readonly growl: number;
  readonly level: number;
  /** 0 to 1. */
  readonly turbo: number;
  /** Chance of pops when lifting off, 0 to 1. */
  readonly pops: number;
  /** Intake roar, 0 to 1. */
  readonly breath: number;
}

const every = (n: number, step: number) => n % step === 0;

const BASE = {
  // A busy little four.
  hatch: {
    redline: 7400, dull: 420, bright: 1900, growl: 1.7, level: 1, turbo: 0, pops: 0.45, breath: 0.6,
    orders: (n) => (every(n, 4) ? 1 : every(n, 2) ? 0.24 : 0.05),
    body: [[150, 5, 1.1], [620, 4, 1.4]],
  },
  // A smooth six with a turbo.
  coupe: {
    redline: 7200, dull: 380, bright: 1800, growl: 1.9, level: 0.95, turbo: 1, pops: 0.75, breath: 0.5,
    orders: (n) => (every(n, 6) ? 1 : every(n, 3) ? 0.42 : 0.05),
    body: [[130, 5, 1], [480, 5, 1.3]],
  },
  // A big eight that fires unevenly from each side, hence the burble.
  muscle: {
    redline: 5900, dull: 330, bright: 1500, growl: 2.4, level: 1.05, turbo: 0, pops: 0.6, breath: 0.45,
    orders: (n) => (every(n, 8) ? 1 : every(n, 4) ? 0.72 : every(n, 2) ? 0.42 : 0.13),
    body: [[92, 7, 1], [310, 4, 1.2]],
  },
  // An old lorry engine.
  van: {
    redline: 4700, dull: 420, bright: 1300, growl: 2.1, level: 0.95, turbo: 0.35, pops: 0, breath: 0.8,
    orders: (n) => (every(n, 4) ? 1 : every(n, 2) ? 0.34 : 0.17),
    body: [[110, 5, 0.9], [760, 5, 1.6]],
  },
  // Not far from a motorbike.
  roadster: {
    redline: 9200, dull: 460, bright: 2200, growl: 1.6, level: 0.85, turbo: 0, pops: 0.35, breath: 0.7,
    orders: (n) => (every(n, 4) ? 1 : every(n, 2) ? 0.36 : 0.07),
    body: [[210, 4, 1.2], [840, 3, 1.4]],
  },
  sedan: {
    redline: 6300, dull: 360, bright: 1600, growl: 2, level: 0.95, turbo: 0.25, pops: 0.2, breath: 0.5,
    orders: (n) => (every(n, 6) ? 1 : every(n, 3) ? 0.3 : every(n, 2) ? 0.1 : 0.04),
    body: [[120, 5, 1], [420, 4, 1.3]],
  },
  // Five cylinders fire out of step with the crank, which gives the warble.
  vierrad: {
    redline: 7700, dull: 400, bright: 2000, growl: 2.2, level: 1, turbo: 1, pops: 1, breath: 0.55,
    orders: (n) => (every(n, 5) ? 1 : n % 5 === 2 || n % 5 === 3 ? 0.36 : 0.09),
    body: [[165, 6, 1], [560, 6, 1.2]],
  },
  // A small V6 right behind the seats, breathing through open trumpets.
  strada: {
    redline: 8000, dull: 440, bright: 2300, growl: 1.8, level: 0.95, turbo: 0, pops: 0.55, breath: 1,
    orders: (n) => (every(n, 6) ? 1 : every(n, 3) ? 0.62 : every(n, 2) ? 0.16 : 0.05),
    body: [[190, 5, 1.1], [760, 5, 1.2]],
  },
  // A racing four that only wakes up near the red line.
  bahn: {
    redline: 8600, dull: 400, bright: 2400, growl: 1.75, level: 0.95, turbo: 0, pops: 0.4, breath: 0.95,
    orders: (n) => (every(n, 4) ? 1 : every(n, 2) ? 0.15 : 0.03),
    body: [[175, 4, 1.1], [980, 5, 1.3]],
  },
  // A small old four with a tin exhaust.
  pip: {
    redline: 6600, dull: 480, bright: 1700, growl: 1.5, level: 0.85, turbo: 0, pops: 0.3, breath: 0.4,
    orders: (n) => (every(n, 4) ? 1 : every(n, 2) ? 0.52 : 0.12),
    body: [[250, 7, 1.3], [540, 5, 1.4]],
  },
  // A light twin-cam four that lives at the top of its revs.
  touge: {
    redline: 8100, dull: 450, bright: 2150, growl: 1.6, level: 0.95, turbo: 0, pops: 0.6, breath: 0.9,
    orders: (n) => (every(n, 4) ? 1 : every(n, 2) ? 0.18 : 0.08),
    body: [[185, 5, 1.2], [700, 5, 1.3]],
  },
  // A straight six with two turbos and a wide exhaust.
  ronin: {
    redline: 8000, dull: 370, bright: 1950, growl: 2.2, level: 1, turbo: 1, pops: 0.7, breath: 0.6,
    orders: (n) => (every(n, 6) ? 1 : every(n, 3) ? 0.52 : 0.03),
    body: [[112, 6, 1], [580, 6, 1.2]],
  },
  // Two rotors: perfectly even, no low rumble, and nothing to stop it revving.
  kitsune: {
    redline: 9800, dull: 430, bright: 2700, growl: 2.8, level: 0.9, turbo: 0.7, pops: 0.95, breath: 0.4,
    orders: (n) => (every(n, 4) ? 1 : 0.012),
    body: [[230, 5, 1.4], [1150, 6, 1.1]],
  },
  // A big straight six behind one huge turbo.
  shogun: {
    redline: 6900, dull: 340, bright: 1700, growl: 2.3, level: 1, turbo: 1, pops: 0.85, breath: 0.35,
    orders: (n) => (every(n, 6) ? 1 : every(n, 3) ? 0.3 : every(n, 2) ? 0.16 : 0.05),
    body: [[98, 7, 1], [410, 5, 1.3]],
  },
  // A flat four with pipes of unequal length, so its beats come in pairs.
  hayate: {
    redline: 7300, dull: 360, bright: 1600, growl: 2.3, level: 1, turbo: 0.85, pops: 0.8, breath: 0.45,
    orders: (n) => (every(n, 4) ? 1 : every(n, 2) ? 0.7 : 0.3),
    body: [[105, 7, 1], [360, 5, 1.2]],
  },
  // A flat-crank eight, two fours sharing a gearbox, with a turbo on each.
  veloce: {
    redline: 7750, dull: 360, bright: 2100, growl: 2.2, level: 1, turbo: 1, pops: 0.95, breath: 0.6,
    orders: (n) => (every(n, 8) ? 1 : every(n, 4) ? 0.62 : every(n, 2) ? 0.08 : 0.04),
    body: [[140, 6, 1], [700, 5, 1.3]],
  },
  // Twelve small cylinders and six carburettors: a scream with no gaps in it.
  toro: {
    redline: 8200, dull: 430, bright: 2900, growl: 1.8, level: 0.95, turbo: 0, pops: 0.6, breath: 1,
    orders: (n) => (every(n, 12) ? 1 : every(n, 6) ? 0.48 : every(n, 3) ? 0.18 : 0.03),
    body: [[185, 4, 1.1], [1150, 6, 1.3]],
  },
  // An air-cooled flat six: rasp, chatter and a fan.
  elfer: {
    redline: 6900, dull: 480, bright: 2000, growl: 2.3, level: 0.98, turbo: 0.5, pops: 0.8, breath: 0.75,
    orders: (n) => (every(n, 6) ? 1 : every(n, 3) ? 0.7 : every(n, 2) ? 0.3 : 0.12),
    body: [[230, 6, 1.3], [880, 6, 1.5]],
  },
  // A ten that howls, smoothed over by two small turbos.
  nova: {
    redline: 8900, dull: 390, bright: 2600, growl: 1.7, level: 0.95, turbo: 0.45, pops: 0.7, breath: 0.85,
    orders: (n) => (every(n, 10) ? 1 : every(n, 5) ? 0.55 : every(n, 2) ? 0.1 : 0.04),
    body: [[125, 6, 0.9], [1300, 5, 1.2]],
  },
} satisfies Partial<Record<BodyStyle, EngineProfile>>;

export const ENGINES: Record<BodyStyle, EngineProfile> = {
  ...BASE,
};

export const IDLE_REVS = 0.14;
const PARTIALS = 56;

const BITE: Readonly<Record<PartId<"engine">, number>> = { stock: 0, street: 0.35, sport: 0.7, race: 1 };

/** The same engine after a visit to the garage: rawer, sharper and quicker to spit. */
export function tunedEngine(style: BodyStyle, engine: PartId<"engine">): EngineProfile {
  const own = ENGINES[style];
  const bite = BITE[engine];
  return {
    ...own,
    bright: own.bright * (1 + 0.35 * bite), growl: own.growl * (1 + 0.4 * bite), level: own.level * (1 + 0.08 * bite),
    pops: Math.min(1, own.pops + 0.3 * bite), breath: Math.min(1, own.breath + 0.3 * bite),
  };
}

/** Half the crank speed in Hz, the pitch every partial is a multiple of. `revs` is a share of the red line. */
export function basePitch(profile: EngineProfile, revs: number): number {
  return (profile.redline * revs) / 120;
}

/**
 * One engine cycle as a set of partials. `rich` is the sound under load; without it only the low
 * partials are left, as on a closed throttle.
 */
export function engineWave(style: BodyStyle, rich: boolean): { real: Float32Array<ArrayBuffer>; imag: Float32Array<ArrayBuffer> } {
  const { orders } = ENGINES[style];
  const random = seeded(style.length * 13 + style.charCodeAt(1));
  const real = new Float32Array(PARTIALS + 1);
  const imag = new Float32Array(PARTIALS + 1);
  let power = 0;
  for (let n = 1; n <= PARTIALS; n++) {
    const falloff = rich ? (4 / Math.max(4, n)) ** 0.75 : (4 / Math.max(4, n)) ** 1.9;
    const size = orders(n) * falloff;
    // Scattered phases keep the peaks low for the same loudness.
    const phase = random() * Math.PI * 2;
    real[n] = Math.cos(phase) * size;
    imag[n] = Math.sin(phase) * size;
    power += (size * size) / 2;
  }
  const scale = 0.25 / Math.sqrt(power);
  for (let n = 1; n <= PARTIALS; n++) {
    real[n] = (real[n] ?? 0) * scale;
    imag[n] = (imag[n] ?? 0) * scale;
  }
  return { real, imag };
}
