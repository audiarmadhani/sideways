import type { Difficulty } from "../../game/contracts";

/** Police cars there are to go round. */
export const POLICE_POOL = 6;

/** What the police are allowed to do at each number of stars. */
export interface HeatLevel {
  /** Police on the road at once. */
  readonly cops: number;
  /** Multiplies engine power. */
  readonly power: number;
  /** Share of the tyres' grip they dare to use in corners. */
  readonly nerve: number;
  /** How much faster than the player they come in, m/s. */
  readonly closing: number;
  /** Seconds before a lost police car is replaced. */
  readonly respawn: number;
  /** Chance that a new car joins from ahead instead of behind. */
  readonly ahead: number;
  readonly pit: boolean;
  /** Seconds between roadblocks. Null for none. */
  readonly blockEvery: number | null;
  /** Seconds a stopped player lasts before the arrest, with two or more police around. */
  readonly bust: number;
  /** Seconds a police car hangs back after hitting the player. The window to shake it off or make a stop. */
  readonly rest: number;
}

/** The police on medium. */
export const HEAT: readonly [HeatLevel, HeatLevel, HeatLevel, HeatLevel, HeatLevel] = [
  { cops: 1, power: 0.85, nerve: 0.58, closing: 3, respawn: 8, ahead: 0, pit: false, blockEvery: null, bust: 4.5, rest: 4.5 },
  { cops: 2, power: 0.95, nerve: 0.65, closing: 4, respawn: 6.5, ahead: 0, pit: false, blockEvery: null, bust: 3.8, rest: 3.8 },
  { cops: 3, power: 1.05, nerve: 0.72, closing: 5, respawn: 5, ahead: 0.35, pit: true, blockEvery: null, bust: 3.3, rest: 3.2 },
  { cops: 5, power: 1.15, nerve: 0.78, closing: 6.5, respawn: 4, ahead: 0.4, pit: true, blockEvery: 24, bust: 3, rest: 2.2 },
  { cops: 6, power: 1.25, nerve: 0.84, closing: 8, respawn: 3, ahead: 0.45, pit: true, blockEvery: 17, bust: 2.6, rest: 1.4 },
];

/** Before the first pickup nobody is looking for the player. */
export const QUIET: HeatLevel = { ...HEAT[0], cops: 0 };

export interface Challenge {
  /** Seconds added on top of the driving time of every job. */
  readonly slack: number;
  /** Average speed the clock expects, m/s. It grows with every delivery up to the limit. */
  readonly pace: number;
  readonly paceLimit: number;
  /** Seconds left over from a job that can be taken along to the next one. */
  readonly saved: number;
  /** Multiplies how fast the stars come. */
  readonly heat: number;
  /** Police cars more or fewer than on medium. */
  readonly cops: number;
  /** Multiplies the police's grip in corners, and how much faster than the player they come in. */
  readonly sharpness: number;
  /** Multiplies the time before an arrest, the time police hang back after a hit and the wait for new ones. */
  readonly mercy: number;
  /** Multiplies the pay, so that one best haul for a track says something on every level. */
  readonly pay: number;
}

export const CHALLENGES: Readonly<Record<Difficulty, Challenge>> = {
  easy: { slack: 20, pace: 11, paceLimit: 17, saved: 30, heat: 0.6, cops: -1, sharpness: 0.92, mercy: 2, pay: 0.5 },
  medium: { slack: 16, pace: 14, paceLimit: 23, saved: 25, heat: 1, cops: 0, sharpness: 1, mercy: 1, pay: 1 },
  hard: { slack: 12, pace: 17, paceLimit: 27, saved: 14, heat: 1.4, cops: 0, sharpness: 1.04, mercy: 0.75, pay: 1.75 },
  expert: { slack: 10, pace: 19, paceLimit: 30, saved: 10, heat: 1.8, cops: 1, sharpness: 1.08, mercy: 0.7, pay: 3 },
};

/** Heat only climbs. It gains one star per 1.0 of these. Contact counts at most once a second. */
export const HEAT_GAIN = { perSecond: 1 / 140, pickup: 0.25, delivery: 0.3, contact: 0.04 } as const;

export function heatAt(progress: number): number {
  return Math.min(HEAT.length, 1 + Math.floor(progress));
}

/** The police at a number of stars. */
export function heatLevel(stars: number, { cops, sharpness, mercy }: Challenge): HeatLevel {
  const level = HEAT[stars - 1] ?? HEAT[0];
  return {
    ...level,
    cops: Math.min(POLICE_POOL, Math.max(1, level.cops + cops)),
    nerve: level.nerve * sharpness,
    closing: level.closing * sharpness,
    respawn: level.respawn * mercy,
    bust: level.bust * mercy,
    rest: level.rest * mercy,
  };
}

export const JOB = {
  /** Shares of a lap to the crew and on to the safehouse. */
  pickup: [0.14, 0.3],
  dropoff: [0.24, 0.44],
  /** Chance that a stop needs no turning round. */
  onwards: 0.92,
  /** Extra road counted for a stop that needs a turn or the long way round, as a share of a lap. */
  detour: 0.3,
  radius: 7,
  /** Slow enough to climb in, m/s. */
  crawl: 5,
  /** Seconds to hold still for. */
  hold: 0.5,
} as const;

const PACE_GROWTH = 1.07;

/** `grip` is what the road offers in today's weather, 1 being dry asphalt. Corners are slower without it. */
export function jobTime(metres: number, deliveries: number, grip: number, { slack, pace, paceLimit }: Challenge): number {
  return slack + metres / (Math.min(paceLimit, pace * PACE_GROWTH ** deliveries) * Math.sqrt(grip));
}

/** The clock after a new job. It always holds the time the job needs. */
export function topUp(timeLeft: number, needed: number, { saved }: Challenge): number {
  return needed + Math.min(saved, timeLeft);
}

export function deliveryCash(timeLeft: number, stars: number, { pay }: Challenge): number {
  return Math.round(((500 + timeLeft * 10 + (stars - 1) * 200) * pay) / 10) * 10;
}

export const BUST = {
  /** Below this the player counts as stopped, m/s. */
  stopped: 1.8,
  /** Two or more police this close can hold a car that still rolls a little. */
  boxedIn: 3,
  reach: 6.5,
  /** One police car alone fills the bar at this share of the speed. */
  alone: 0.6,
  /** Seconds to empty a full bar after getting away. */
  drain: 1.5,
} as const;
