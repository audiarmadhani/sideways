import { STOCK } from "../src/sim/parts";
/** Headless test drives for the AI, shared by tests/ai.test.ts and dev/ai-sweep.test.ts. */
import type { Difficulty, SessionConfig } from "../src/game/contracts";
import { type Personality, STAND_IN } from "../src/sim/ai/personality";
import { carSpec, tuningFor } from "../src/sim/carSpecs";
import type { Level } from "../src/sim/level";
import { createRace, raceEntries } from "../src/sim/race";
import { Field } from "../src/sim/race/field";
import { type CarEntry, Simulation, STEP } from "../src/sim/simulation";
import type { Weather } from "../src/sim/surfaces";
import { TRACKS } from "../src/sim/track/tracks";

export const AVERAGE: Personality = { ...STAND_IN, name: "Test", flair: 0 };

export interface Drive {
  /** Seconds for each full lap. */
  readonly laps: readonly number[];
  readonly rescues: number;
  /** Speed lost in knocks, m/s, added up. */
  readonly knocks: number;
  /** Where along the lap the knocks were: metres, rounded to 10, to speed lost. */
  readonly knockedAt: ReadonlyMap<number, number>;
  readonly widestSlide: number;
  /** Share of the time spent more than 12 degrees sideways. */
  readonly sliding: number;
}

export function config(level: Level, weather: Weather, difficulty: Difficulty, more: Partial<SessionConfig> = {}): SessionConfig {
  return {
    mode: "race", track: TRACKS.find((t) => t.id === level.id)?.id ?? "testpad", car: "pocket", colour: "#123456", setup: STOCK, laps: 3, rivals: 7,
    difficulty, conditions: { weather, time: "day" }, damage: false, ...more,
  };
}

/** Shells of this group only touch the world, so cars drive through each other. */
const LONERS = (0x0001 << 16) | 0xfffe;

/** AI cars that each have the track to themselves, sharing one physics world to save time. */
export function soloDrives(
  level: Level, cars: readonly Pick<CarEntry, "spec" | "setup">[], weather: Weather, difficulty: Difficulty, laps: number,
  { driver = AVERAGE }: { driver?: Personality } = {},
): readonly Drive[] {
  const { track } = level;
  if (!track) throw new Error("No track to drive");
  const session = config(level, weather, difficulty);
  // From a rolling start just before the line.
  const sim = new Simulation(level, cars.map((car) => ({ ...car, pose: track.pose(-30) })), session.conditions);
  const runs = sim.cars.map((car) => {
    for (const part of car.shell) part.setCollisionGroups(LONERS);
    // The simulation settles once while it is built, which has just thrown the overlapping cars apart.
    car.place(track.pose(-30).position, track.pose(-30).heading);
    const field = new Field({ cars: [car], conditions: sim.conditions, props: sim.props, recover: (c, pose) => sim.recover(c, pose) }, track, session, [driver]);
    const [progress] = field.progress;
    if (!progress) throw new Error("No car to follow");
    return { car, field, progress, laps: new Array<number>(), knockedAt: new Map<number, number>(), knocks: 0, widestSlide: 0, sideways: 0, steps: 0, crossed: -1 };
  });
  const limit = (laps * 140 + 30) / STEP;
  for (let step = 0; step < limit && runs.some((r) => r.laps.length < laps); step++) {
    sim.step(runs.map((r) => r.field.drive(0, STEP)));
    for (const r of runs) {
      r.field.step(STEP);
      if (r.laps.length === laps) continue;
      r.steps++;
      const slide = (Math.abs(r.car.driftAngle) * 180) / Math.PI;
      r.widestSlide = Math.max(r.widestSlide, slide);
      if (slide > 12) r.sideways++;
      for (const hit of sim.impacts) {
        if (hit.car !== r.car) continue;
        r.knocks += hit.strength;
        const at = Math.round(r.progress.here.s / 10) * 10;
        r.knockedAt.set(at, (r.knockedAt.get(at) ?? 0) + hit.strength);
      }
      if (r.progress.furthest < (r.crossed < 0 ? 0 : (r.laps.length + 1) * track.length)) continue;
      if (r.crossed >= 0) r.laps.push((step - r.crossed) * STEP);
      r.crossed = step;
    }
  }
  sim.dispose();
  return runs.map((r) => ({
    laps: r.laps, rescues: r.field.rescues, knocks: r.knocks, knockedAt: r.knockedAt, widestSlide: r.widestSlide, sliding: r.sideways / r.steps,
  }));
}

export interface RaceRun {
  /** Seconds, in finishing order. Cars that never came home have an estimate. */
  readonly rows: readonly { readonly name: string; readonly total: number; readonly best: number | null; readonly finished: boolean }[];
  readonly playerPosition: number;
  readonly rescues: number;
  readonly rescuedAt: readonly string[];
  /** Speed lost by all cars together, m/s: against each other and against the walls. */
  readonly contact: number;
  readonly walls: number;
  /** Cars going slower than walking pace 14 seconds after the start. */
  readonly stoppedEarly: number;
  readonly seconds: number;
}

/** A full race with an average driver in the player's seat, run until everyone is home. */
export function fullRace(level: Level, weather: Weather, difficulty: Difficulty, laps: number, rivals = 7): RaceRun {
  const { track } = level;
  if (!track) throw new Error("No track to race on");
  const session = config(level, weather, difficulty, { laps, rivals });
  const lineup = raceEntries(session, level, tuningFor(carSpec(session.car)));
  const sim = new Simulation(level, lineup.entries, session.conditions);
  const race = createRace(sim, session, lineup);
  const seat = new Field(sim, track, session, lineup.drivers);

  const rescuedAt: string[] = [];
  const recover = sim.recover.bind(sim);
  sim.recover = (car, pose) => {
    const i = sim.cars.indexOf(car);
    rescuedAt.push(`${lineup.drivers[i]?.name} at ${seat.progress[i]?.here.s.toFixed(0)} m${car.isUpsideDown() ? ", upside down" : ""}`);
    recover(car, pose);
  };

  let contact = 0;
  let walls = 0;
  let stoppedEarly = 0;
  let step = 0;
  const limit = (laps * 110 + 60) / STEP;
  const home = () => race.hud().race?.standings.filter((s) => s.finished).length ?? 0;
  while (step < limit) {
    sim.step(race.inputs(step > 3.3 / STEP ? seat.drive(0, STEP) : { throttle: 1, brake: 0, steer: 0, handbrake: false }));
    race.afterStep(STEP);
    seat.step(STEP);
    for (const hit of sim.impacts) {
      if (hit.against === "car") contact += hit.strength;
      if (hit.against === "world") walls += hit.strength;
    }
    step++;
    if (step === 14 / STEP) stoppedEarly = sim.cars.filter((c) => c.speed < 1.5).length;
    if (step % 120 === 0 && home() === sim.cars.length) break;
  }
  const finished = new Set(race.hud().race?.standings.filter((s) => s.finished).map((s) => s.name));
  const results = race.results();
  race.dispose();
  sim.dispose();
  return {
    rows: results?.kind === "race"
      ? results.rows.map((r) => ({ name: r.name, total: r.total ?? Infinity, best: r.best, finished: finished.has(r.name) }))
      : [],
    playerPosition: results?.kind === "race" ? results.position : 0,
    rescues: rescuedAt.length,
    rescuedAt, contact, walls, stoppedEarly,
    seconds: step * STEP,
  };
}
