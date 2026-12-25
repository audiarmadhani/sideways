import type { GameEvent, MapDot, ModeLogic, Results, SessionConfig, Standing } from "../../game/contracts";
import { SKILL } from "../ai/personality";
import type { CarInput } from "../car";
import { clamp } from "../random";
import { type Simulation, STEP } from "../simulation";
import { Field } from "./field";
import type { RaceLineup } from "./lineup";
import type { Progress } from "./progress";
import { readBestLaps, saveBestLap } from "./records";

const COUNTDOWN = 3;
/** How long "go" stays up. */
const GO_FOR = 1;
/** Distance between the places where gaps are measured, metres. Further apart, and the gaps on screen flicker. */
const GATE = 1;
const COOL_DOWN = 0.75;

/**
 * The people in a race over the network. Without one, everything happens here: the player is the
 * only person and the AI drives the rest. Cars go by their place in the line-up; 0 is the player.
 */
export interface Company {
  /** Seconds since the lights went out, by the clock everybody shares. */
  time(): number;
  /** Whether this browser drives the car, as opposed to hearing about it. */
  mine(i: number): boolean;
  person(i: number): boolean;
  /** What a car that isn't ours is doing with its pedals and wheel. */
  controls(i: number): CarInput;
  /** Finished, according to its driver. */
  finish(i: number): { readonly total: number; readonly best: number } | null;
  /** Left before the end. */
  out(i: number): boolean;
  /** Seconds until the race ends for whoever is still driving. Null while nobody is home. */
  lastCall(): number | null;
  /** How it ended, the same for everybody. Null while the race is on. */
  ending(): Ending | null;
}

export interface Ending {
  /** Seconds since the lights went out. */
  readonly time: number;
  /** By place in the line-up. `total` is null for a car that didn't get home. */
  readonly cars: ReadonlyMap<number, { readonly total: number | null; readonly best: number | null; readonly distance: number }>;
}

/** The rules of a race, and what whoever runs it needs to see of them. */
export interface RaceLogic extends ModeLogic {
  readonly field: Field;
  /** Set once the car is home, by our own count. */
  finished(i: number): { readonly total: number; readonly best: number } | null;
  /** Quickest lap so far, by our own count. */
  best(i: number): number | null;
}

type RaceResults = Extract<Results, { kind: "race" }>;

interface Runner {
  readonly index: number;
  readonly name: string;
  readonly colour: string;
  readonly progress: Progress;
  readonly laps: number[];
  lapStart: number;
  finish: number | null;
}

/**
 * A race over `config.laps` laps. The session is over when the player finishes; the AI then
 * drives the player's car while the others come home, and estimated times turn into real ones.
 */
export function createRace(sim: Simulation, config: SessionConfig, lineup: RaceLineup, company: Company | null = null): RaceLogic {
  const { track } = sim.level;
  if (!track) throw new Error("A race needs a track");
  const { length } = track;
  const skill = SKILL[config.difficulty];
  const person = (i: number) => company?.person(i) ?? i === 0;
  const mine = (i: number) => company?.mine(i) ?? true;
  const out = (i: number) => company?.out(i) ?? false;
  const field = new Field(sim, track, config, lineup.drivers, person);
  const runners = field.progress.map((progress, index): Runner => ({
    index,
    name: lineup.drivers[index]?.name ?? `Car ${index + 1}`,
    colour: lineup.drivers[index]?.colour ?? progress.car.spec.colour,
    progress,
    laps: [],
    lapStart: 0,
    finish: null,
  }));
  const [player] = runners;
  if (!player) throw new Error("A race needs a player");
  const bots = runners.filter((r) => !person(r.index));
  for (const r of bots) field.pilot(r.index);

  /** When the first car came through each gate. */
  const gates: number[] = [];
  /** Seconds since the lights went out, negative during the countdown. */
  let time = -COUNTDOWN;
  let announced = COUNTDOWN + 1;
  let playerPosition = 0;
  let results: RaceResults | null = null;
  let resultsFor = 0;
  /** The player did a lap better than any before on this track. */
  let newBest = false;

  const order = () =>
    runners.toSorted((a, b) => {
      if (a.finish !== null && b.finish !== null) return a.finish - b.finish;
      if (a.finish !== null) return -1;
      if (b.finish !== null) return 1;
      if (out(a.index) !== out(b.index)) return out(a.index) ? 1 : -1;
      return b.progress.distance - a.progress.distance;
    });

  const gapOf = (r: Runner, leader: Runner): number | null => {
    if (r === leader) return 0;
    if (r.finish !== null) return r.finish - (leader.finish ?? r.finish);
    const passed = gates[Math.floor(r.progress.furthest / GATE)];
    return passed === undefined ? null : Math.max(0, time - passed);
  };

  /** When a car that has covered this much by `now` should get home. */
  const estimate = (distance: number, now: number): number => {
    const covered = Math.max(distance, 1);
    const pace = clamp(covered / Math.max(now, 1), 5, 60);
    // It can be called off before the start, for someone whose browser took too long to load.
    return Math.max(now, 0) + Math.max(0, length * config.laps - covered) / pace;
  };

  /** The race between people is over. The cars drive on for show, and nothing they do counts any more. */
  const over = () => (company?.ending() ?? null) !== null;
  /** Didn't get home: left early, or still on the road when the race was called off. */
  const lost = (r: Runner) => r.finish === null && (out(r.index) || (person(r.index) && over()));
  const ownBest = (r: Runner) => (r.laps.length > 0 ? Math.min(...r.laps) : null);

  /** What the results say about a car: by our own count while the race is on, and by the server's once it is over. */
  const account = (r: Runner) => {
    const ending = company?.ending();
    if (!ending) return { total: r.finish, distance: r.progress.distance, now: time, best: company?.finish(r.index)?.best ?? ownBest(r), out: lost(r) };
    const { total, distance, best } = ending.cars.get(r.index) ?? { total: null, distance: 0, best: null };
    return { total, distance, now: ending.time, best, out: total === null && person(r.index) };
  };

  const classify = (): RaceResults => {
    const rows = runners
      .map((r) => {
        const { total, distance, now, best, out } = account(r);
        return { distance, row: { name: r.name, colour: r.colour, player: r === player, total: total ?? estimate(distance, now), estimated: total === null, best, out } };
      })
      .toSorted((a, b) => Number(a.row.out) - Number(b.row.out) || (a.row.out ? b.distance - a.distance : a.row.total - b.row.total))
      .map(({ row }) => row);
    // Someone else may have been home first without us knowing yet.
    const position = company ? rows.findIndex((row) => row.player) + 1 : playerPosition;
    return { kind: "race", position, rows, lastCall: null, over: over(), newBest, driftTotal: 0 };
  };

  /** Laps count when the car gets further than ever, so going back over the line earns nothing. */
  const countLaps = (r: Runner, before: number, events: GameEvent[]) => {
    if (over()) return;
    const line = (r.laps.length + 1) * length;
    const after = r.progress.furthest;
    if (r.laps.length >= config.laps || after < line) return;
    // Past the line already before this step: it was crossed while this window was hidden. Then the best guess is an even speed since the lap before.
    const crossed = before < line ? time - STEP * clamp((after - line) / Math.max(after - before, 1e-6), 0, 1) : r.lapStart + ((time - r.lapStart) * length) / (after - line + length);
    const lap = crossed - r.lapStart;
    r.laps.push(lap);
    r.lapStart = crossed;
    if (r !== player) return;
    const best = lap < Math.min(readBestLaps()[track.def.id] ?? Infinity, ...r.laps.slice(0, -1));
    newBest ||= best;
    saveBestLap(track.def.id, lap);
    events.push({ kind: "lap", time: lap, best, last: r.laps.length === config.laps });
  };

  /** Our own cars are home when they have done their laps, the others when their drivers say so. */
  const countFinish = (r: Runner) => {
    if (r.finish !== null) return;
    // What a driver said still holds when the race ended right after it.
    r.finish = company?.finish(r.index)?.total ?? null;
    if (r.finish === null && mine(r.index) && !over() && r.laps.length >= config.laps) r.finish = r.lapStart;
  };

  /** The person furthest ahead that the rivals should keep company. */
  const quarry = () => runners.reduce((best, r) => (person(r.index) && !out(r.index) && r.finish === null && r.progress.distance > best.progress.distance ? r : best), player);

  /**
   * Easy and medium rivals wait for the player when ahead and try harder when behind. Those from the
   * back of the grid already wait when level with the player, so that there is always someone to catch.
   * A lone rival doesn't: it would never put up a fight.
   */
  const urgeOf = (r: Runner): number => {
    if (r.finish !== null) return COOL_DOWN;
    const chased = quarry();
    if (chased.finish !== null) return 1;
    const lead = r.progress.distance - chased.progress.distance - 25 + (bots.length > 1 ? (75 * (bots.indexOf(r) + 1)) / bots.length : 0);
    return 1 - (lead > 0 ? Math.min(lead / 80, 1) * skill.patience : Math.max(lead / 120, -0.6) * skill.leash);
  };

  return {
    field,
    finished: (i) => {
      const r = runners[i];
      return r && r.finish !== null ? { total: r.finish, best: Math.min(...r.laps) } : null;
    },
    best: (i) => {
      const r = runners[i];
      return r ? ownBest(r) : null;
    },

    inputs(input: CarInput) {
      return runners.map((r): CarInput => {
        if (company && !mine(r.index)) return company.controls(r.index);
        if (time < 0) {
          // On the handbrake the engine is disconnected, so it can be revved. The foot brake alone would reverse.
          const throttle = r === player ? input.throttle : time > -1.2 ? 0.7 : 0;
          return { throttle, brake: throttle > 0 ? 1 : 0, steer: r === player ? input.steer : 0, handbrake: true };
        }
        if (r === player && r.finish === null && !over()) return input;
        const reaction = (lineup.drivers[r.index]?.reaction ?? 0) + skill.doze;
        if (time < reaction) return { throttle: 0.7, brake: 1, steer: 0, handbrake: true };
        const driver = field.pilot(r.index);
        driver.urge = urgeOf(r);
        return field.drive(r.index, STEP);
      });
    },

    afterStep(dt) {
      const events: GameEvent[] = [];
      time = company ? company.time() : time + dt;
      const left = Math.max(0, Math.ceil(-time - 1e-6));
      if (left < announced) {
        announced = left;
        events.push({ kind: "countdown", left });
      }
      const before = runners.map((r) => r.progress.furthest);
      field.step(dt);
      if (time <= 0) return events;
      const racing = player.finish === null;
      runners.forEach((r, i) => {
        countLaps(r, before[i] ?? 0, events);
        countFinish(r);
      });
      if (racing && player.finish !== null) {
        playerPosition = order().indexOf(player) + 1;
        events.push({ kind: "finish", position: playerPosition });
      }
      for (const r of runners) {
        while (gates.length * GATE <= r.progress.furthest) gates.push(time);
      }
      return events;
    },

    hud() {
      const ranked = order();
      const leader = ranked[0] ?? player;
      const lap = player.laps.length;
      const racing = player.finish ?? Math.max(0, time);
      return {
        countdown: time < -COUNTDOWN ? null : time < 0 ? Math.ceil(-time) : time < GO_FOR ? 0 : null,
        wrongWay: time > 0 && player.finish === null && player.progress.wrongWay,
        astray: time > 0 && player.finish === null && player.progress.astray,
        dots: dotsOf(runners),
        race: {
          lap: Math.min(lap + 1, config.laps),
          laps: config.laps,
          position: player.finish === null || company ? ranked.indexOf(player) + 1 : playerPosition,
          time: racing,
          lapTime: racing - (player.finish === null ? player.lapStart : player.finish - (player.laps.at(-1) ?? 0)),
          lastLap: player.laps.at(-1) ?? null,
          bestLap: lap > 0 ? Math.min(...player.laps) : null,
          delta: null,
          lastCall: player.finish === null ? (company?.lastCall() ?? null) : null,
          standings: ranked.map((r): Standing => ({
            id: r.index, name: r.name, colour: r.colour, player: r === player, gap: time > 0 && !out(r.index) ? gapOf(r, leader) : null, finished: r.finish !== null, out: lost(r),
          })),
        },
        getaway: null,
      };
    },

    rescuePose: (car) => field.rescuePose(car),
    ghost: () => null,

    results() {
      const ended = over();
      if (player.finish === null && !ended) return null;
      const home = runners.filter((r) => r.finish !== null || lost(r)).length + (ended ? 0.5 : 0);
      if (!results || home !== resultsFor) {
        results = classify();
        resultsFor = home;
      }
      return { ...results, lastCall: company?.lastCall() ?? null };
    },

    dispose() {},
  };
}

export function dotsOf(cars: readonly { readonly progress: Progress; readonly colour: string }[]): MapDot[] {
  return cars.flatMap(({ progress, colour }, i): MapDot[] => {
    if (!progress.car.active) return [];
    const { x, z } = progress.car.body.translation();
    return [{ x, z, heading: progress.car.heading(), colour, role: i === 0 ? "player" : "rival" }];
  });
}
