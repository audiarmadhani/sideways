import type { GameEvent, MapDot, ModeLogic, Results, SessionConfig, Standing } from "../../game/contracts";
import { SKILL } from "../ai/personality";
import type { CarInput } from "../car";
import { clamp } from "../random";
import { type Simulation, STEP } from "../simulation";
import { Field } from "./field";
import type { RaceLineup } from "./lineup";
import type { Progress } from "./progress";
import { saveBestLap } from "./records";

const COUNTDOWN = 3;
/** How long "go" stays up. */
const GO_FOR = 1;
/** Distance between the places where gaps are measured, metres. */
const GATE = 8;
const COOL_DOWN = 0.75;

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
export function createRace(sim: Simulation, config: SessionConfig, lineup: RaceLineup): ModeLogic {
  const { track } = sim.level;
  if (!track) throw new Error("A race needs a track");
  const { length } = track;
  const skill = SKILL[config.difficulty];
  const field = new Field(sim, track, config, lineup.drivers);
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
  for (const r of runners) if (r.index > 0) field.pilot(r.index);

  /** When the first car came through each gate. */
  const gates: number[] = [];
  /** Seconds since the lights went out, negative during the countdown. */
  let time = -COUNTDOWN;
  let announced = COUNTDOWN + 1;
  let playerPosition = 0;
  let results: Results | null = null;
  let resultsFor = 0;

  const order = () =>
    runners.toSorted((a, b) => {
      if (a.finish !== null && b.finish !== null) return a.finish - b.finish;
      if (a.finish !== null) return -1;
      if (b.finish !== null) return 1;
      return b.progress.distance - a.progress.distance;
    });

  const gapOf = (r: Runner, leader: Runner): number | null => {
    if (r === leader) return 0;
    if (r.finish !== null) return r.finish - (leader.finish ?? r.finish);
    const passed = gates[Math.floor(r.progress.furthest / GATE)];
    return passed === undefined ? null : Math.max(0, time - passed);
  };

  const estimate = (r: Runner): number => {
    if (r.finish !== null) return r.finish;
    const covered = Math.max(r.progress.distance, 1);
    const pace = clamp(covered / Math.max(time, 1), 5, 60);
    return time + (length * config.laps - covered) / pace;
  };

  const classify = (): Results => {
    const rows = runners
      .map((r) => ({ r, total: estimate(r) }))
      .toSorted((a, b) => a.total - b.total)
      .map(({ r, total }) => ({ name: r.name, colour: r.colour, player: r === player, total, estimated: r.finish === null, best: r.laps.length > 0 ? Math.min(...r.laps) : null }));
    return { kind: "race", position: playerPosition, rows, driftTotal: 0 };
  };

  /** Laps count when the car gets further than ever, so going back over the line earns nothing. */
  const countLaps = (r: Runner, before: number, events: GameEvent[]) => {
    const line = (r.laps.length + 1) * length;
    const after = r.progress.furthest;
    if (r.finish !== null || after < line) return;
    const crossed = time - STEP * clamp((after - line) / Math.max(after - before, 1e-6), 0, 1);
    const lap = crossed - r.lapStart;
    const best = lap < Math.min(Infinity, ...r.laps);
    r.laps.push(lap);
    r.lapStart = crossed;
    if (r.laps.length === config.laps) r.finish = crossed;
    if (r !== player) return;
    saveBestLap(track.def.id, lap);
    events.push({ kind: "lap", time: lap, best });
  };

  /** Easy and medium rivals ease off when far ahead of the player and try harder when behind. */
  const urgeOf = (r: Runner): number => {
    if (r.finish !== null) return COOL_DOWN;
    const lead = clamp((r.progress.distance - player.progress.distance - 10) / 120, -0.6, 1);
    return player.finish === null ? 1 - lead * skill.leash : 1;
  };

  return {
    inputs(input: CarInput) {
      return runners.map((r): CarInput => {
        if (time < 0) {
          // On the handbrake the engine is disconnected, so it can be revved. The foot brake alone would reverse.
          const throttle = r === player ? input.throttle : time > -1.2 ? 0.7 : 0;
          return { throttle, brake: throttle > 0 ? 1 : 0, steer: r === player ? input.steer : 0, handbrake: true };
        }
        if (r === player && r.finish === null) return input;
        const reaction = (lineup.drivers[r.index]?.reaction ?? 0) + skill.doze;
        if (time < reaction) return { throttle: 0.7, brake: 1, steer: 0, handbrake: true };
        const driver = field.pilot(r.index);
        driver.urge = urgeOf(r);
        return field.drive(r.index, STEP);
      });
    },

    afterStep(dt) {
      const events: GameEvent[] = [];
      time += dt;
      const left = Math.max(0, Math.ceil(-time - 1e-6));
      if (left < announced) {
        announced = left;
        events.push({ kind: "countdown", left });
      }
      const before = runners.map((r) => r.progress.furthest);
      field.step(dt);
      if (time <= 0) return events;
      const racing = player.finish === null;
      runners.forEach((r, i) => countLaps(r, before[i] ?? 0, events));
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
        countdown: time < 0 ? Math.ceil(-time) : time < GO_FOR ? 0 : null,
        wrongWay: time > 0 && player.finish === null && player.progress.wrongWay,
        dots: dotsOf(runners),
        race: {
          lap: Math.min(lap + 1, config.laps),
          laps: config.laps,
          position: player.finish === null ? ranked.indexOf(player) + 1 : playerPosition,
          time: racing,
          lapTime: racing - (player.finish === null ? player.lapStart : player.finish - (player.laps.at(-1) ?? 0)),
          lastLap: player.laps.at(-1) ?? null,
          bestLap: lap > 0 ? Math.min(...player.laps) : null,
          delta: null,
          standings: ranked.map((r): Standing => ({
            name: r.name, colour: r.colour, player: r === player, gap: time > 0 ? gapOf(r, leader) : null, finished: r.finish !== null,
          })),
        },
        getaway: null,
      };
    },

    rescuePose: (car) => field.rescuePose(car),
    ghost: () => null,

    results() {
      if (player.finish === null) return null;
      const home = runners.filter((r) => r.finish !== null).length;
      if (!results || home !== resultsFor) {
        results = classify();
        resultsFor = home;
      }
      return results;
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
