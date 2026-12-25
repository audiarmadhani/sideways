import { Vector3 } from "three";
import type { GameEvent, HudState, MapDot, ModeLogic, Results, SessionConfig } from "../../game/contracts";
import { type Car, type CarInput, IDLE } from "../car";
import { carSpec } from "../carSpecs";
import type { Level } from "../level";
import { LOST_AFTER } from "../race/progress";
import { rescueSpot } from "../race/rescue";
import { seeded } from "../random";
import type { CarEntry, Simulation } from "../simulation";
import { STOCK } from "../parts";
import { bestTyres } from "../setups";
import { plainGrip } from "../surfaces";
import type { Pose, Track } from "../track/track";
import type { Tuning } from "../tuning";
import { readBestCash, saveBestCash } from "./bestCash";
import { type Job, nextJob, type Stop } from "./jobs";
import { Police } from "./police";
import { crossesRampBack, RoadFollower, roadGap } from "./road";
import { BUST, type Challenge, CHALLENGES, deliveryCash, HEAT_GAIN, heatAt, type HeatLevel, heatLevel, JOB, jobTime, POLICE_POOL, QUIET, topUp } from "./rules";

export { readBestCash } from "./bestCash";

const SAFEHOUSE_COLOUR = "#4be08a";
const CREW_COLOUR = "#ffd23f";
const POLICE_COLOUR = "#4a7dff";
const STOPPED: CarInput = { ...IDLE, handbrake: true };

export interface Marker {
  readonly position: Vector3;
  readonly radius: number;
  readonly kind: "pickup" | "dropoff";
}

export interface Getaway extends ModeLogic {
  /** Where to stop next. Null once the run is over. */
  marker(): Marker | null;
  /** Police with their sirens on. */
  sirens(): readonly Car[];
}

export interface GetawayOptions {
  /** A job was finished. The place to repair the player's car a little. */
  readonly onDelivery?: () => void;
  /** A police car is about to drive out of the station again and should be as good as new. */
  readonly onPoliceJoin?: (car: Car) => void;
  /** Fixes where jobs and police turn up. Random when left out. */
  readonly seed?: number;
}

/** The player, then the pool of police cars that `createGetaway` parks away until they are needed. */
export function getawayEntries(config: SessionConfig, level: Level, playerTuning: Tuning): CarEntry[] {
  const track = trackOf(level);
  const setup = { ...STOCK, tyres: bestTyres(track.def, config.conditions.weather, false) };
  const police = Array.from({ length: POLICE_POOL }, (_, i): CarEntry => ({ spec: carSpec("interceptor"), setup, pose: track.gridSlot(i + 1) }));
  return [{ spec: carSpec(config.car), setup: config.setup, tuning: playerTuning, pose: level.spawn }, ...police];
}

/** `sim` must have been built from `getawayEntries`. */
export function createGetaway(sim: Simulation, config: SessionConfig, options: GetawayOptions = {}): Getaway {
  return new GetawayRun(sim, config, options);
}

function trackOf(level: Level): Track {
  if (!level.track) throw new Error("A getaway needs a track");
  return level.track;
}

class GetawayRun implements Getaway {
  private readonly track: Track;
  private readonly road: RoadFollower;
  private readonly police: Police;
  private readonly random: () => number;
  private readonly roadGrip: number;
  private readonly challenge: Challenge;
  private law: HeatLevel;
  /** Direction the player is going along the lap. */
  private travel = 1;
  private job: Job;
  private carrying = false;
  /** The police only take an interest once the first crew is aboard. */
  private alarmed = false;
  private held = 0;
  private lostFor = 0;
  private timeLeft: number;
  private cash = 0;
  private deliveries = 0;
  private progress = 0;
  private sinceContact = 0;
  private stars = 1;
  private busted = 0;
  private result: Results | null = null;

  constructor(
    private readonly sim: Simulation,
    private readonly config: SessionConfig,
    private readonly options: GetawayOptions,
  ) {
    this.track = trackOf(sim.level);
    const { road } = this.track.def;
    this.challenge = CHALLENGES[config.difficulty];
    this.law = heatLevel(this.stars, this.challenge);
    this.roadGrip = plainGrip(road, sim.conditions.weather, "street");
    this.random = seeded(options.seed ?? Math.floor(Math.random() * 2 ** 32));
    this.road = new RoadFollower(this.track, sim.player);
    this.police = new Police(sim, this.track, this.road, this.random, (car) => options.onPoliceJoin?.(car));
    this.job = nextJob(this.track, this.road.here.s, this.travel, this.random);
    this.timeLeft = jobTime(this.job.metres, 0, this.roadGrip, this.challenge);
  }

  inputs(player: CarInput): readonly CarInput[] {
    return [this.result ? STOPPED : player, ...this.police.inputs];
  }

  afterStep(dt: number): readonly GameEvent[] {
    if (this.result) return [];
    this.road.update();
    this.lostFor = this.road.lost ? this.lostFor + dt : 0;
    if (Math.abs(this.road.along) > 3) this.travel = Math.sign(this.road.along);

    const events: GameEvent[] = [];
    this.visitStop(dt, events);
    if (this.alarmed) this.raiseHeat(dt, events);
    this.police.update(dt, this.alarmed ? this.law : QUIET, this.travel);
    this.updateBust(dt);
    this.timeLeft = Math.max(0, this.timeLeft - dt);

    if (this.sim.player.health.power === 0) this.finish("wrecked");
    else if (this.busted >= 1) {
      events.push({ kind: "busted" });
      this.finish("busted");
    } else if (this.timeLeft === 0) {
      events.push({ kind: "timeUp" });
      this.finish("time");
    }
    return events;
  }

  hud(): Pick<HudState, "countdown" | "wrongWay" | "astray" | "dots" | "race" | "getaway"> {
    const dot = (car: Car, colour: string, role: MapDot["role"]): MapDot => {
      const { x, z } = car.body.translation();
      return { x, z, heading: car.heading(), colour, role };
    };
    const dots = this.police.chasing.map((car) => dot(car, POLICE_COLOUR, "police"));
    const marker = this.marker();
    if (marker) {
      const { x, z } = marker.position;
      dots.push({ x, z, heading: 0, colour: this.carrying ? SAFEHOUSE_COLOUR : CREW_COLOUR, role: "target" });
    }
    dots.push(dot(this.sim.player, this.config.colour, "player"));
    const way = this.wayToStop();
    return {
      countdown: null,
      wrongWay: false,
      astray: this.lostFor > LOST_AFTER,
      dots,
      race: null,
      getaway: {
        cash: this.cash,
        deliveries: this.deliveries,
        heat: this.alarmed ? this.stars : 0,
        busted: this.busted,
        timeLeft: this.timeLeft,
        distance: Math.abs(way),
        behind: way * this.travel < -JOB.radius,
        carrying: this.carrying,
        police: this.police.chasing.length,
      },
    };
  }

  marker(): Marker | null {
    if (this.result) return null;
    return { position: this.stop.position, radius: JOB.radius, kind: this.carrying ? "dropoff" : "pickup" };
  }

  sirens(): readonly Car[] {
    return this.police.chasing;
  }

  /** A free spot on the road near where the car left it, facing the way it was going. */
  rescuePose(car: Car): Pose {
    const { s } = car === this.sim.player ? this.road.here : this.track.locate(new Vector3().copy(car.body.translation()));
    const { position, heading } = rescueSpot(this.track, s, car, this.sim);
    return { position, heading: this.travel > 0 ? heading : heading + Math.PI };
  }

  ghost(): null {
    return null;
  }

  results(): Results | null {
    return this.result;
  }

  dispose(): void {
    saveBestCash(this.track.def.id, this.cash);
  }

  private get stop(): Stop {
    return this.carrying ? this.job.dropoff : this.job.pickup;
  }

  /** Metres along the road, negative against the lap. Usually the shorter way, but never into the back of a ramp. */
  private wayToStop(): number {
    const { s } = this.road.here;
    const short = roadGap(this.track, s, this.stop.s);
    return crossesRampBack(this.track, s, short) ? short + this.track.length : short;
  }

  private visitStop(dt: number, events: GameEvent[]): void {
    const inside = this.road.position.distanceTo(this.stop.position) < JOB.radius && this.sim.player.speed < JOB.crawl;
    this.held = inside ? this.held + dt : 0;
    if (this.held < JOB.hold) return;
    this.held = 0;
    if (!this.carrying) {
      this.carrying = true;
      this.alarmed = true;
      this.heatUp(HEAT_GAIN.pickup);
      events.push({ kind: "pickup" });
      return;
    }
    const cash = deliveryCash(this.timeLeft, this.stars, this.challenge);
    this.cash += cash;
    this.deliveries++;
    this.heatUp(HEAT_GAIN.delivery);
    this.carrying = false;
    this.job = nextJob(this.track, this.road.here.s, this.travel, this.random);
    this.timeLeft = topUp(this.timeLeft, jobTime(this.job.metres, this.deliveries, this.roadGrip, this.challenge), this.challenge);
    events.push({ kind: "delivery", cash });
    this.options.onDelivery?.();
  }

  private raiseHeat(dt: number, events: GameEvent[]): void {
    this.heatUp(HEAT_GAIN.perSecond * dt);
    const rammed = this.sim.impacts.some((i) => i.car === this.sim.player && i.against === "car" && i.strength > 5);
    this.sinceContact += dt;
    if (rammed && this.sinceContact > 1) {
      this.sinceContact = 0;
      this.heatUp(HEAT_GAIN.contact);
    }
    const stars = heatAt(this.progress);
    if (stars === this.stars) return;
    this.stars = stars;
    this.law = heatLevel(stars, this.challenge);
    events.push({ kind: "heat", level: stars });
  }

  private heatUp(by: number): void {
    this.progress += by * this.challenge.heat;
  }

  private updateBust(dt: number): void {
    const { speed } = this.sim.player;
    const near = this.police.countWithin(BUST.reach);
    const caught = (near >= 1 && speed < BUST.stopped) || (near >= 2 && speed < BUST.boxedIn);
    const fill = (near > 1 ? 1 : BUST.alone) / this.law.bust;
    this.busted = Math.min(1, Math.max(0, this.busted + dt * (caught ? fill : -1 / BUST.drain)));
  }

  private finish(reason: "busted" | "wrecked" | "time"): void {
    const before = readBestCash()[this.track.def.id] ?? 0;
    saveBestCash(this.track.def.id, this.cash);
    this.police.standDown();
    this.result = {
      kind: "getaway",
      reason,
      cash: this.cash,
      deliveries: this.deliveries,
      bestCash: Math.max(before, this.cash),
      newBest: this.cash > before,
      driftTotal: 0,
    };
  }
}
