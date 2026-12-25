import type { Difficulty } from "../../game/contracts";
import { CAR, type Car, type CarInput } from "../car";
import { clamp, mix, seeded } from "../random";
import type { Weather } from "../surfaces";
import type { Track, TrackPosition } from "../track/track";
import { Hands, type Feel, feel, wrapAngle } from "./hands";
import { speedProfile } from "./pace";
import { type Personality, SKILL, type Skill } from "./personality";
import { type LineSet, linesFor, type RacingLine } from "./racingLine";
import { pedalFor } from "./steering";

/** Another car as a driver sees it. */
export interface Neighbour {
  readonly car: Car;
  /** Metres ahead along the road, negative when behind. */
  readonly ahead: number;
  readonly lateral: number;
  /** Speed along the road, m/s. */
  readonly pace: number;
  /** Half the road width it takes up. More when it has spun across the road. */
  readonly halfSpan: number;
  readonly player: boolean;
}

export interface DriverSetup {
  readonly car: Car;
  readonly track: Track;
  readonly weather: Weather;
  readonly difficulty: Difficulty;
  readonly personality: Personality;
}

/** The path to follow at one point, somewhere between the three racing lines. */
interface Guide {
  readonly lateral: number;
  readonly bearing: number;
  readonly curvature: number;
  readonly speed: number;
}

interface Lane {
  readonly line: RacingLine;
  readonly speed: Float64Array;
}

const LENGTH = CAR.halfLength * 2;
/** Lines to choose from in traffic, as lane numbers. */
const CHOICES = [-1, -0.5, 0, 0.5, 1] as const;
/** Traffic is looked at this often. Steering happens every step. */
const THINK_EVERY = 0.1;
/** Sideways acceleration of the path that counts as being in a corner, m/s². */
const CORNERING = 5;
/** Going nowhere for this long means something is in the way. */
const STUCK_AFTER = 0.9;
/** Seconds without getting anywhere before asking to be put back on the road. */
const GIVE_UP_AFTER = 7;

/** Drives one car around a track with the same pedals and wheel the player has. */
export class Driver {
  /** Set when the driver can't get going again alone and needs putting back on the road. */
  needsRescue = false;
  /** Pace asked for by the race, 1 being the driver's own. Used for catching up and cruising. */
  urge = 1;

  private readonly car: Car;
  private readonly track: Track;
  private readonly weather: Weather;
  private readonly personality: Personality;
  private readonly skill: Skill;
  private readonly lanes: Readonly<Record<keyof LineSet, Lane>>;
  private readonly hands: Hands;
  /** How far the tail comes out in a hard corner, radians. */
  private readonly slide: number;
  private readonly random: () => number;

  /** -1 is the left-hand line, 0 the ideal one, 1 the right-hand line. */
  private lane: number;
  private laneGoal: number;
  /** Speed limit set by traffic. */
  private queue = Infinity;
  private sinceThought = 0;
  /** Sideways limits set by cars alongside, metres right of the centre line. */
  private room = { low: -Infinity, high: Infinity };
  private stuckFor = 0;
  private lostFor = 0;
  private reverseFor = 0;
  private slipUp = { left: 0, speed: 1, lane: 0 };

  constructor(setup: DriverSetup) {
    const { car, track, weather, difficulty, personality } = setup;
    this.car = car;
    this.track = track;
    this.weather = weather;
    this.personality = personality;
    this.skill = SKILL[difficulty];
    const lines = linesFor(track);
    const effort = {
      corner: this.skill.corner * personality.pace,
      brake: this.skill.brake * personality.bravery,
    };
    const lane = (line: RacingLine): Lane => ({ line, speed: speedProfile(track, line, car.tuning, car.setup.tyres, weather, effort) });
    this.lanes = { ideal: lane(lines.ideal), left: lane(lines.left), right: lane(lines.right) };
    this.slide = ((this.skill.slide + personality.flair * 10) * Math.PI) / 180;
    this.hands = new Hands(car, this.skill.slip + personality.flair);
    this.random = seeded(personality.seed);
    this.lane = this.laneGoal = personality.lane;
  }

  /** Call after the car has been put somewhere else. */
  reset(): void {
    this.needsRescue = false;
    this.stuckFor = this.lostFor = this.reverseFor = 0;
    this.queue = Infinity;
    this.room = { low: -Infinity, high: Infinity };
  }

  /** `here` is where the car is on the track, `others` the cars nearby. */
  drive(here: TrackPosition, others: readonly Neighbour[], dt: number): CarInput {
    const now = feel(this.car, this.weather);
    this.sinceThought += dt;
    if (this.sinceThought >= THINK_EVERY) {
      this.watchTraffic(here, others, now);
      this.maybeSlipUp(this.sinceThought);
      this.sinceThought = 0;
    }
    this.lane += clamp(this.laneGoal + this.slipUp.lane - this.lane, -0.9 * dt, 0.9 * dt);

    const guide = this.guideAt(here.s + now.forward * 0.02);
    const facing = Math.abs(wrapAngle(guide.bearing - now.nose));
    this.watchTrouble(now, facing, dt);
    if (this.reverseFor > 0) {
      this.reverseFor -= dt;
      const swing = wrapAngle(guide.bearing - now.nose);
      return { throttle: 0, brake: 0.8, steer: -clamp(swing * 2, -1, 1), handbrake: false };
    }

    const steer = this.hands.steer(now, this.pathCurvature(here, now, guide), this.slide);
    const { throttle, brake } = this.hands.pedals(now, this.wantedAcceleration(here, now, facing), dt);
    // The brake pedal turns into reverse at a standstill.
    if (brake > 0 && this.car.speed < 1.2) return { throttle: 0, brake: 0, steer, handbrake: true };
    const cornering = Math.abs(guide.curvature) * now.forward * now.forward > CORNERING;
    return { throttle: cornering ? throttle : Math.min(throttle, pedalFor(this.car, this.skill.throttle)), brake, steer, handbrake: false };
  }

  /** Bends back towards the guide like a damped spring, on top of the bend of the road itself. */
  private pathCurvature(here: TrackPosition, now: Feel, guide: Guide): number {
    const ahead = this.guideAt(here.s + now.forward * 0.11);
    const stiffness = 1 / clamp(now.forward * 0.36, 3.2, 14);
    const { low, high } = this.room;
    const off = clamp(here.lateral - clamp(guide.lateral, low, high), -3, 3);
    const course = now.forward < -0.5 ? now.nose : now.course;
    const astray = clamp(wrapAngle(course - guide.bearing), -1.4, 1.4);
    return ahead.curvature - stiffness * stiffness * off - 1.8 * stiffness * astray;
  }

  private wantedAcceleration(here: TrackPosition, now: Feel, facing: number): number {
    const bend = this.guideAt(here.s);
    // Running wide of the line in a corner: lift, or the wall is next.
    const wide = Math.abs(bend.curvature) > 0.012 ? -Math.sign(bend.curvature) * (here.lateral - bend.lateral) : 0;
    const factor = this.urge * this.slipUp.speed * (1 - clamp((wide - 0.5) * 0.12, 0, 0.35));
    const speedAt = (s: number) => this.guideAt(s).speed * factor;
    const soon = here.s + now.forward * 0.07;
    const target = speedAt(soon);
    const further = speedAt(soon + 4);
    // What it takes to stay on the profile, plus a correction for being off it.
    const slope = clamp((further * further - target * target) / 8, -30, 0);
    let wanted = slope * clamp((now.forward - target + 2) / 2, 0, 1) + (target - now.forward) * 5;
    if (facing > 0.9) wanted = Math.min(wanted, (7 - now.forward) * 3);
    return Math.min(wanted, (this.queue - now.forward) * 4);
  }

  private guideAt(s: number, lane = this.lane): Guide {
    const n = this.track.samples.length;
    const place = (((s / this.track.spacing) % n) + n) % n;
    const i = Math.floor(place) % n;
    const j = (i + 1) % n;
    const k = place - Math.floor(place);
    const side = lane < 0 ? this.lanes.left : this.lanes.right;
    const share = Math.abs(lane);
    const read = (pick: (lane: Lane, at: number) => number) =>
      mix(mix(pick(this.lanes.ideal, i), pick(this.lanes.ideal, j), k), mix(pick(side, i), pick(side, j), k), share);
    const base = this.lanes.ideal.line.bearing[i] ?? 0;
    return {
      lateral: read((l, at) => l.line.lateral[at] ?? 0),
      bearing: base + read((l, at) => wrapAngle((l.line.bearing[at] ?? 0) - base)),
      curvature: read((l, at) => l.line.curvature[at] ?? 0),
      speed: read((l, at) => l.speed[at] ?? 0),
    };
  }

  /** Picks a line past the cars around, and a speed for when there isn't one. */
  private watchTraffic(here: TrackPosition, others: readonly Neighbour[], now: Feel): void {
    const pace = Math.max(now.forward, 0);
    const sight = 12 + pace * 1.7;
    const near = others.filter((o) => o.ahead > -LENGTH - 1.5 && o.ahead < sight);
    this.queue = Infinity;
    this.room = { low: -Infinity, high: Infinity };
    if (near.length === 0) {
      this.laneGoal = this.personality.lane;
      return;
    }

    let best = Infinity;
    for (const choice of CHOICES) {
      const lane = choice === 0 ? this.personality.lane : choice;
      const cost = this.costOf(lane, here, near, pace);
      if (cost < best) {
        best = cost;
        this.laneGoal = lane;
      }
    }
    for (const other of near) this.makeRoom(other, here, pace);
  }

  private costOf(lane: number, here: TrackPosition, near: readonly Neighbour[], pace: number): number {
    // Slower lines and changes of mind cost a little; a car in the way costs a lot.
    let cost = Math.abs(lane - this.laneGoal) * 0.25 + Math.abs(lane - this.personality.lane) * 0.2;
    const ideal = this.guideAt(here.s + pace, this.personality.lane).speed;
    cost += Math.max(0, 1 - this.guideAt(here.s + pace, lane).speed / Math.max(ideal, 1)) * 2.5 * (1 - this.personality.aggression * 0.5);
    for (const other of near) {
      const closing = this.guideAt(here.s + Math.max(0, other.ahead), lane).speed * this.urge - other.pace;
      if (other.ahead > LENGTH + 2 && closing < 0.4) continue;
      const mine = this.guideAt(here.s + Math.max(2, other.ahead), lane).lateral;
      const overlap = clamp((this.gapTo(other) - Math.abs(mine - other.lateral)) / 1.2, 0, 1);
      const urgency = other.ahead < LENGTH + 1 ? 3 : clamp(closing / Math.max(1, other.ahead - LENGTH), 0.12, 2);
      cost += overlap * urgency * 2;
      // Changing sides means driving through a car that is alongside.
      const beside = Math.abs(other.ahead) < LENGTH + 0.5;
      if (beside && Math.sign(mine - other.lateral) !== Math.sign(here.lateral - other.lateral)) cost += 6;
    }
    return cost;
  }

  /** Metres to keep between the middles of the two cars when side by side. */
  private gapTo(other: Neighbour): number {
    const spare = other.player && this.skill.leans ? 0.12 : 0.6 - this.personality.aggression * 0.25;
    return CAR.halfWidth + other.halfSpan + spare;
  }

  private makeRoom(other: Neighbour, here: TrackPosition, pace: number): void {
    const apart = here.lateral - other.lateral;
    const gap = this.gapTo(other);
    if (Math.abs(other.ahead) < LENGTH + 0.8 && Math.abs(apart) > gap * 0.55) {
      const edge = here.sample.halfWidth + 0.2;
      if (apart > 0) this.room.low = Math.min(edge, Math.max(this.room.low, other.lateral + gap));
      else this.room.high = Math.max(-edge, Math.min(this.room.high, other.lateral - gap));
      return;
    }
    if (other.ahead <= 0) return;
    const space = other.ahead - LENGTH - 1.4 + this.personality.aggression * 0.8;
    const arrival = space / Math.max(pace - other.pace, 0.5);
    const goal = this.guideAt(here.s + other.ahead, this.laneGoal).lateral;
    const then = mix(here.lateral, goal, clamp(arrival / 1.1, 0, 1));
    if (Math.abs(then - other.lateral) > gap - 0.3) return;
    const limit = space > 0 ? Math.sqrt(Math.max(other.pace, 0) ** 2 + 2 * 5 * space) : Math.max(0, other.pace - 1.5);
    this.queue = Math.min(this.queue, limit);
  }

  private maybeSlipUp(dt: number): void {
    const { slipUp } = this;
    if (slipUp.left > 0) {
      slipUp.left -= dt;
      if (slipUp.left <= 0) this.slipUp = { left: 0, speed: 1, lane: 0 };
      return;
    }
    if (this.random() < dt * this.skill.mistakes * (1 - this.personality.consistency)) {
      this.slipUp = { left: 0.6 + this.random() * 0.9, speed: 1.05 + this.random() * 0.08, lane: (this.random() - 0.5) * 0.7 };
    }
  }

  private watchTrouble(now: Feel, facing: number, dt: number): void {
    const flipped = this.car.isUpsideDown();
    const slow = this.car.speed < 1.5;
    // Behind a car that doesn't move there is more patience, but not for ever.
    this.stuckFor = slow ? this.stuckFor + dt * (this.queue > 1 ? 1 : 0.4) : 0;
    this.lostFor = slow || flipped || facing > 2 ? this.lostFor + dt : Math.max(0, this.lostFor - dt * 0.6);
    if (flipped && this.lostFor > 2.5) this.needsRescue = true;
    if (this.lostFor > GIVE_UP_AFTER) this.needsRescue = true;
    if (this.stuckFor > STUCK_AFTER && this.reverseFor <= 0) {
      this.reverseFor = 1.1 + this.random() * 0.6;
      this.stuckFor = -0.6;
    }
    if (this.reverseFor > 0 && now.forward < -7) this.reverseFor = 0;
  }
}
