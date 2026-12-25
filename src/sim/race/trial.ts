import type { GameEvent, ModeLogic, SessionConfig } from "../../game/contracts";
import { clamp } from "../random";
import { type Simulation, STEP } from "../simulation";
import { Ghost, Recording } from "./ghost";
import { Progress } from "./progress";
import { saveBestLap } from "./records";
import { rescueSpot } from "./rescue";

/** The first lap starts from here, so it is already a flying one. Metres before the line. */
const RUN_UP = 45;

/** Endless laps against the ghost of the best one. Moves the player to the run-up. */
export function createTrial(sim: Simulation, config: SessionConfig): ModeLogic {
  const { track } = sim.level;
  if (!track) throw new Error("A time trial needs a track");
  const { length } = track;
  const { weather } = sim.conditions;
  const car = sim.player;
  sim.recover(car, track.pose(-RUN_UP));
  const progress = new Progress(car, track);

  let best = Ghost.load(track.def.id, weather);
  /** Null until the player first crosses the line. */
  let recording: Recording | null = null;
  let time = 0;
  let lapStart = 0;
  let lastLap: number | null = null;
  let laps = 0;

  const alongLap = () => progress.furthest - Math.max(0, laps - 1) * length;

  return {
    inputs: (input) => [input],

    afterStep(dt) {
      const events: GameEvent[] = [];
      time += dt;
      const before = progress.furthest;
      progress.step(dt);
      if (progress.furthest >= laps * length) {
        const crossed = time - STEP * clamp((progress.furthest - laps * length) / Math.max(progress.furthest - before, 1e-6), 0, 1);
        if (recording) {
          const lap = crossed - lapStart;
          const isBest = lap < (best?.time ?? Infinity);
          lastLap = lap;
          recording.finish(car, lap, length);
          if (isBest) {
            best = Ghost.from(recording, lap);
            best.save(track.def.id, weather);
          }
          saveBestLap(track.def.id, lap);
          events.push({ kind: "lap", time: lap, best: isBest, last: false });
        }
        recording = new Recording();
        lapStart = crossed;
        laps++;
      }
      recording?.step(car, time - lapStart, alongLap());
      return events;
    },

    hud() {
      const p = car.body.translation();
      const now = recording ? time - lapStart : 0;
      const ghost = recording && best ? best.at(now).pose : null;
      return {
        countdown: null,
        wrongWay: progress.wrongWay,
        astray: progress.astray,
        dots: [
          { x: p.x, z: p.z, heading: car.heading(), colour: config.colour, role: "player" },
          ...(ghost ? [{ x: ghost.position.x, z: ghost.position.z, heading: ghost.heading, colour: "#ffffff", role: "ghost" as const }] : []),
        ],
        race: {
          lap: Math.max(1, laps),
          laps: null,
          position: 1,
          time,
          lapTime: now,
          lastLap,
          bestLap: best?.time ?? null,
          delta: recording && best ? now - best.timeAt(alongLap()) : null,
          lastCall: null,
          standings: [],
        },
        getaway: null,
      };
    },

    rescuePose: (which) => rescueSpot(track, progress.goodDistance, which, sim),
    ghost: () => (recording && best ? best.at(time - lapStart) : null),
    results: () => null,
    dispose() {},
  };
}
