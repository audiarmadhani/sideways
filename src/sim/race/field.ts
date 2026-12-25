import { Vector3, Quaternion } from "three";
import type { SessionConfig } from "../../game/contracts";
import { Driver, type Neighbour } from "../ai/driver";
import type { Personality } from "../ai/personality";
import { CAR, type Car, type CarInput, IDLE } from "../car";
import type { Simulation } from "../simulation";
import type { Track } from "../track/track";
import { Progress } from "./progress";
import { rescueSpot } from "./rescue";

const NOTICE_AHEAD = 90;
const NOTICE_BEHIND = 12;
/** The AI is put back on the road after making no headway for this long, seconds. */
const PATIENCE = 11;

/** Every car in a session, where it is on the track, and the AI that can drive it. */
export class Field {
  readonly progress: readonly Progress[];
  /** Times the AI had to be lifted back onto the road. */
  rescues = 0;
  private readonly pilots = new Map<number, Driver>();
  /** For each car, how far it had come when it last made headway, and how long ago that was. */
  private readonly headway: { distance: number; since: number }[];
  private readonly spans: number[];
  private readonly side = new Vector3();
  private readonly rotation = new Quaternion();

  constructor(
    private readonly sim: Pick<Simulation, "cars" | "conditions" | "props" | "recover">,
    private readonly track: Track,
    private readonly config: SessionConfig,
    private readonly drivers: readonly Personality[],
    /** Whether a person drives car `i`. */
    private readonly person: (i: number) => boolean = (i) => i === 0,
  ) {
    this.progress = sim.cars.map((car) => new Progress(car, track));
    this.spans = sim.cars.map(() => CAR.halfWidth);
    this.headway = this.progress.map((p) => ({ distance: p.distance, since: 0 }));
  }

  /** The AI for car `i`, made the first time it is needed. */
  pilot(i: number): Driver {
    const known = this.pilots.get(i);
    if (known) return known;
    const { sim, track, config } = this;
    const car = sim.cars[i];
    const personality = this.drivers[i];
    if (!car || !personality) throw new Error(`No driver for car ${i}`);
    const driver = new Driver({ car, track, weather: sim.conditions.weather, difficulty: config.difficulty, personality });
    this.pilots.set(i, driver);
    return driver;
  }

  /** What the AI does with car `i` this step. */
  drive(i: number, dt: number): CarInput {
    const mine = this.progress[i];
    if (!mine?.car.active) return IDLE;
    const driver = this.pilot(i);
    const headway = this.headway[i];
    if (!headway || mine.distance > headway.distance + 4) this.headway[i] = { distance: mine.distance, since: 0 };
    else headway.since += dt;
    if (driver.needsRescue || mine.astray || (mine.wrongWay && mine.offTrack) || (headway && headway.since > PATIENCE)) {
      this.headway[i] = { distance: mine.goodDistance - 20, since: 0 };
      this.rescues++;
      this.sim.recover(mine.car, this.rescuePose(mine.car));
      driver.reset();
      return IDLE;
    }
    return driver.drive(mine.here, this.around(i, mine), dt);
  }

  /** Call after each physics step. */
  step(dt: number): void {
    this.progress.forEach((p, i) => {
      if (!p.car.active) return;
      p.step(dt);
      this.side.set(1, 0, 0).applyQuaternion(this.rotation.copy(p.car.body.rotation()));
      const across = Math.min(1, Math.abs(this.side.dot(p.here.sample.right)));
      this.spans[i] = CAR.halfWidth * across + CAR.halfLength * Math.sqrt(1 - across * across);
    });
  }

  rescuePose(car: Car): ReturnType<typeof rescueSpot> {
    const mine = this.progress.find((p) => p.car === car);
    return rescueSpot(this.track, mine?.goodDistance ?? 0, car, this.sim);
  }

  private around(i: number, mine: Progress): Neighbour[] {
    const out: Neighbour[] = [];
    const { length } = this.track;
    this.progress.forEach((other, j) => {
      if (j === i || !other.car.active) return;
      let ahead = other.here.s - mine.here.s;
      if (ahead > length / 2) ahead -= length;
      else if (ahead < -length / 2) ahead += length;
      if (ahead > NOTICE_AHEAD || ahead < -NOTICE_BEHIND) return;
      out.push({ car: other.car, ahead, lateral: other.here.lateral, pace: other.pace, halfSpan: this.spans[j] ?? CAR.halfWidth, player: this.person(j) });
    });
    return out;
  }
}
