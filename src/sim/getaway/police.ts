import { Vector3 } from "three";
import { driveTowards } from "../ai/steering";
import { CAR, type Car, type CarInput, IDLE } from "../car";
import { waterAt } from "../level";
import { clamp } from "../random";
import type { Simulation } from "../simulation";
import type { Track, TrackSample } from "../track/track";
import type { Tuning } from "../tuning";
import { cornerSpeed, RoadFollower, roadGap } from "./road";
import type { HeatLevel } from "./rules";

const PARKED: CarInput = { ...IDLE, handbrake: true };
/** Physics steps between decisions. Each car takes its turn. */
const THINK_EVERY = 4;

/** Nobody appears or vanishes closer to the player than this, metres. */
const UNSEEN = 75;
/** The chase camera sees far down the road ahead. */
const UNSEEN_AHEAD = 115;
/** Further behind than this along the road, a car gives up. */
const GIVE_UP = 230;

/** Where the two cars of a roadblock stand, metres right of centre. Each layout leaves a gap of about 5 m. */
const BLOCK_LAYOUTS = [[-4.7, 4.7], [-4.7, 0.2], [-0.2, 4.7]] as const;

type Task =
  /** Not on the road at all. */
  | { readonly kind: "off" }
  | { readonly kind: "chase" }
  /** Half of a roadblock. */
  | { readonly kind: "block"; age: number }
  /** Pulling alongside to turn the player around by a rear corner. */
  | { readonly kind: "pit"; readonly side: number; age: number }
  | { readonly kind: "unstick"; left: number; readonly steer: number }
  /** Wrecked, on its roof or over the wall. Waits to be cleared away out of sight. */
  | { readonly kind: "out" };

interface Cop {
  readonly car: Car;
  readonly road: RoadFollower;
  readonly standard: Readonly<Tuning>;
  readonly lane: number;
  task: Task;
  input: CarInput;
  wanted: number;
  /** Seconds spent going nowhere. */
  still: number;
  /** Failed attempts to get loose since it last moved freely. */
  tries: number;
  flipped: number;
  farAway: number;
  pitRest: number;
  /** Seconds left of hanging back after a hit. */
  rest: number;
}

export class Police {
  private readonly cops: readonly Cop[];
  private spawnIn = 1;
  private blockIn = 6;
  private blockDue = false;
  private tick = 0;

  constructor(
    private readonly sim: Simulation,
    private readonly track: Track,
    private readonly player: RoadFollower,
    private readonly random: () => number,
    private readonly onJoin: (car: Car) => void,
  ) {
    this.cops = sim.cars.slice(1).map((car, i): Cop => {
      car.setActive(false);
      return {
        car, road: new RoadFollower(track, car), standard: { ...car.tuning }, lane: ((i % 3) - 1) * 2.4,
        task: { kind: "off" }, input: IDLE, wanted: 0, still: 0, tries: 0, flipped: 0, farAway: 0, pitRest: 0, rest: 0,
      };
    });
  }

  /** One input per police car, in the order of the simulation. */
  get inputs(): readonly CarInput[] {
    return this.cops.map((cop) => cop.input);
  }

  /** Cars taking part right now: on the road and able to drive. */
  get chasing(): readonly Car[] {
    return this.cops.filter(inPlay).map((cop) => cop.car);
  }

  countWithin(reach: number): number {
    return this.cops.filter((cop) => inPlay(cop) && cop.road.position.distanceTo(this.player.position) < reach).length;
  }

  /** Everyone stops where they are. */
  standDown(): void {
    for (const cop of this.cops) cop.input = PARKED;
  }

  /** `travel` is the direction the player is going along the lap, 1 or -1. */
  update(dt: number, level: HeatLevel, travel: number): void {
    this.tick++;
    for (const cop of this.cops) {
      if (cop.task.kind === "off") continue;
      cop.road.update();
      this.checkCondition(cop, dt, travel);
      this.climbDown(cop, dt);
    }
    for (const { car, other, strength } of this.sim.impacts) {
      const cop = car === this.player.car && strength > 1.5 ? this.cops.find((c) => c.car === other) : undefined;
      if (cop) cop.rest = level.rest;
    }
    this.dispatch(dt, level, travel);
    this.cops.forEach((cop, i) => {
      if (cop.task.kind !== "off" && (this.tick + i) % THINK_EVERY === 0) this.think(cop, level, travel);
    });
  }

  /* Joining and leaving ------------------------------------------------------------------------- */

  private dispatch(dt: number, level: HeatLevel, travel: number): void {
    this.spawnIn -= dt;
    this.blockIn -= dt;
    const free = this.cops.filter((cop) => cop.task.kind === "off");
    const busy = this.cops.filter(inPlay).length;
    this.blockDue = level.blockEvery !== null && this.blockIn < 0;
    if (level.blockEvery !== null && this.blockIn < 0 && free.length >= 2 && busy + 2 <= level.cops) {
      this.blockIn = this.setRoadblock(free, travel) ? level.blockEvery : 1;
      return;
    }
    // Two places are kept for the next roadblock.
    const places = level.cops - (level.blockEvery !== null && this.blockIn < 5 ? 2 : 0);
    const next = free[Math.floor(this.random() * free.length)];
    if (this.spawnIn > 0 || busy >= places || !next) return;
    this.spawnIn = this.join(next, level, travel) ? level.respawn : 0.5;
  }

  private join(cop: Cop, level: HeatLevel, travel: number): boolean {
    const ahead = this.random() < level.ahead;
    // From ahead they roll along in front of the player; from behind they give chase.
    const spot = this.findSpot(ahead ? travel : -travel, () => true);
    if (!spot) return false;
    const speed = Math.min(ahead ? 11 : 22, this.cornerSpeed(cop, level, spot.s, travel, 20));
    this.place(cop, spot, cop.lane, travel, speed);
    cop.task = { kind: "chase" };
    return true;
  }

  private setRoadblock(free: readonly Cop[], travel: number): boolean {
    const [first, second] = free;
    const layout = BLOCK_LAYOUTS[Math.floor(this.random() * BLOCK_LAYOUTS.length)] ?? BLOCK_LAYOUTS[0];
    const straight = (s: TrackSample) => [-3, 0, 3].every((k) => Math.abs(this.track.at(s.index + k).curvature) < 0.012);
    const spot = this.findSpot(travel, straight);
    if (!first || !second || !spot) return false;
    [first, second].forEach((cop, i) => {
      this.place(cop, spot, layout[i] ?? 0, travel, 0);
      const { position, heading } = this.track.pose(spot.s, layout[i], 0.6);
      cop.car.place(position, heading + (i === 0 ? 1 : -1) * (Math.PI / 2));
      cop.task = { kind: "block", age: 0 };
    });
    return true;
  }

  /** The nearest free piece of road in this direction that the player can't see. */
  private findSpot(direction: number, fits: (sample: TrackSample) => boolean): TrackSample | null {
    for (let d = UNSEEN; d < Math.min(300, this.track.length * 0.45); d += 6) {
      const sample = this.track.atDistance(this.player.here.s + direction * d);
      const level = [-4, -2, 0, 2, 4].every((k) => this.track.at(sample.index + k).lift === 0);
      if (!level || !fits(sample) || !this.unseen(sample.position)) continue;
      const taken = this.sim.cars.some((car) => car.active && sample.position.distanceTo(TMP.copy(car.body.translation())) < 14);
      if (!taken) return sample;
    }
    return null;
  }

  private place(cop: Cop, spot: TrackSample, lateral: number, direction: number, speed: number): void {
    const { car } = cop;
    car.setActive(true);
    const { position, heading } = this.track.pose(spot.s, lateral, 0.6);
    car.place(position, direction > 0 ? heading : heading + Math.PI);
    car.body.setLinvel(spot.forward.clone().multiplyScalar(direction * speed), true);
    for (const wheel of car.wheels) wheel.spin = speed / CAR.wheelRadius;
    cop.road.update();
    Object.assign(cop, { input: IDLE, wanted: 0, still: 0, tries: 0, flipped: 0, farAway: 0, pitRest: 1, rest: 0 });
    this.onJoin(car);
  }

  private leave(cop: Cop): void {
    cop.car.setActive(false);
    cop.task = { kind: "off" };
    cop.input = IDLE;
  }

  private unseen(point: Vector3): boolean {
    const { position, velocity, forward, car } = this.player;
    const away = TMP.copy(point).sub(position);
    const distance = away.length();
    if (distance < UNSEEN) return false;
    const seen = Math.max(away.dot(forward), car.speed > 5 ? away.dot(velocity) / car.speed : -distance) / distance;
    return seen < 0.6 || distance > UNSEEN_AHEAD;
  }

  /** Decides whether a car is still in the chase. */
  private checkCondition(cop: Cop, dt: number, travel: number): void {
    const { car, road } = cop;
    cop.pitRest -= dt;
    cop.rest -= dt;
    cop.flipped = car.isUpsideDown() ? cop.flipped + dt : 0;
    const { x, y, z } = road.position;
    const water = waterAt(this.sim.level, x, z);
    const sunk = water !== null && y < water - 0.3;
    // Flying over a wall is fine as long as it lands back on the road.
    const stranded = road.lost && (car.airTime === 0 || car.airTime > 3);
    if (cop.task.kind !== "out" && (car.health.power === 0 || cop.flipped > 1.5 || stranded || sunk)) {
      cop.task = { kind: "out" };
      cop.input = PARKED;
    }
    const gap = roadGap(this.track, this.player.here.s, road.here.s);
    // With a roadblock due, stragglers are sent there instead of trailing behind.
    const limit = cop.task.kind === "out" ? 0 : this.blockDue ? 90 : GIVE_UP;
    const abandoned = cop.task.kind === "block" ? cop.task.age > 20 || gap * travel < -40 : Math.abs(gap) > limit;
    cop.farAway = abandoned ? cop.farAway + dt : 0;
    // Nobody sees a car go that is already under water.
    if (cop.farAway > 2 && (sunk || this.unseen(road.position))) this.leave(cop);
  }

  /** Hard hits can leave one car on top of the other. Slides the police car off, so nobody stays pinned. */
  private climbDown(cop: Cop, dt: number): void {
    const { position, forward } = cop.road;
    const off = TMP.copy(position).sub(this.player.position);
    if (Math.abs(off.y) < 0.45 || Math.abs(off.y) > 2 || Math.hypot(off.x, off.z) > 2.6) return;
    off.setY(0);
    if (off.lengthSq() < 0.04) off.copy(forward).setY(0);
    cop.car.body.applyImpulse(off.normalize().multiplyScalar(cop.car.tuning.mass * 14 * dt), true);
  }

  /* Driving --------------------------------------------------------------------------------------- */

  private think(cop: Cop, level: HeatLevel, travel: number): void {
    const dt = THINK_EVERY / 120;
    const { task } = cop;
    switch (task.kind) {
      case "off":
      case "out":
        return;
      case "block":
        task.age += dt;
        cop.input = PARKED;
        if (this.blockIsOver(cop, travel)) cop.task = { kind: "chase" };
        return;
      case "unstick":
        task.left -= dt;
        cop.input = { throttle: 0, brake: 1, steer: task.steer, handbrake: false };
        if (task.left <= 0) cop.task = { kind: "chase" };
        return;
      case "pit":
        task.age += dt;
        this.pit(cop, task, level);
        break;
      case "chase":
        this.chase(cop, level, travel);
        break;
      default: {
        const unknown: never = task;
        throw new Error(`Unknown task ${String(unknown)}`);
      }
    }
    this.watchForStuck(cop, dt);
  }

  private blockIsOver(cop: Cop, travel: number): boolean {
    const gap = roadGap(this.track, this.player.here.s, cop.road.here.s) * travel;
    const { speed } = this.player.car;
    return cop.car.speed > 2.5 || (gap < -6 && gap > -60) || (Math.abs(gap) < 16 && speed < 6);
  }

  private chase(cop: Cop, level: HeatLevel, travel: number): void {
    const { road, car } = cop;
    const { player, track } = this;
    const gap = roadGap(track, road.here.s, player.here.s);
    const reach = Math.abs(gap);
    const distance = road.position.distanceTo(player.position);
    this.tune(cop, level, reach);

    if (distance < 16 && player.car.speed < 7) return this.boxIn(cop, level);

    const inFront = -gap * travel;
    const heading = road.forward.dot(road.here.sample.forward);
    if (inFront > 0 && heading * travel > 0.3 && player.car.speed > 6 && inFront < 200) {
      // Ahead and going the same way: slow down in front of the player until the others catch up.
      const slow = inFront < 25 ? clamp(player.car.speed * 0.72, 6, 20) : clamp(player.car.speed * 0.6, 7, 12);
      const lateral = inFront < 45 ? player.here.lateral * 0.85 : cop.lane;
      return this.follow(cop, level, travel, lateral, slow, Infinity);
    }

    if (cop.rest > 0 && reach < 30) {
      const back = reach < 13 ? player.car.speed * 0.8 - 1 : player.car.speed;
      return this.follow(cop, level, Math.sign(gap) || travel, cop.lane, Math.max(back, 5), Infinity);
    }

    if (distance < 12 && reach < 14) {
      const { x, behind } = this.fromPlayer(road.position);
      const straight = Math.abs(road.here.sample.curvature) < 0.02;
      if (level.pit && cop.pitRest <= 0 && straight && player.car.speed > 9 && behind > 1 && behind < 6 && Math.abs(x) < 4) {
        cop.task = { kind: "pit", side: Math.sign(x) || 1, age: 0 };
        return;
      }
      const target = player.position.clone().addScaledVector(player.velocity, 0.2 + distance * 0.015);
      const limit = this.cornerSpeed(cop, level, road.here.s, travel, car.speed);
      // Up to three stars it brakes along with the player. Otherwise it would push them right through the place they want to stop at.
      const pushy = level.blockEvery !== null || !player.car.braking || behind < 0;
      const speed = pushy ? Math.max(player.car.speed + level.closing, 9) : player.car.speed - 6;
      return this.head(cop, this.onRoad(target, cop), Math.min(limit * 1.1, speed));
    }

    const direction = Math.sign(gap) || travel;
    const oncoming = player.along * direction < -5 && reach < 60;
    const fastest = oncoming ? 9 : reach < 40 ? Math.max(player.car.speed + level.closing, 12) : Infinity;
    const lateral = reach < 30 ? player.here.lateral : cop.lane;
    this.follow(cop, level, direction, lateral, fastest, reach);
  }

  /** Drives along the road, never aiming further ahead than `reach`. */
  private follow(cop: Cop, level: HeatLevel, direction: number, lateral: number, fastest: number, reach: number): void {
    const { road, car } = cop;
    const look = Math.min(reach, clamp(5 + car.speed * 0.5, 7, 20));
    const ahead = this.track.atDistance(road.here.s + direction * look);
    const edge = ahead.halfWidth - 0.6;
    const target = this.track.point(ahead, clamp(lateral, -edge, edge));
    const limit = this.cornerSpeed(cop, level, road.here.s, direction, car.speed);
    this.head(cop, target, Math.min(limit, fastest, this.queueSpeed(cop)));
  }

  /** Beside the player's rear wheel, then through it. */
  private pit(cop: Cop, task: Extract<Task, { kind: "pit" }>, level: HeatLevel): void {
    const { player } = this;
    const { road } = cop;
    const { behind, distance } = this.fromPlayer(road.position);
    if (task.age > 2.4 || distance > 13 || player.car.speed < 6 || behind < -2.5) {
      cop.pitRest = 5;
      cop.task = { kind: "chase" };
      return;
    }
    const { speed } = player.car;
    const target =
      behind > 2.4
        ? this.besidePlayer(task.side * 2.1, behind - 9)
        : this.besidePlayer(-task.side * 2, behind - 5);
    this.head(cop, this.onRoad(target, cop), speed + (behind > 2.4 ? level.closing * 0.8 : 2.5));
  }

  /** Takes a place around a stopped player: nose, tail, then the doors. */
  private boxIn(cop: Cop, level: HeatLevel): void {
    const { player } = this;
    const { road } = cop;
    const toPlayer = (other: Cop) => other.road.position.distanceTo(player.position);
    // The closest one picks first. Otherwise it would head for the far side straight through the player, and push them along.
    const near = this.cops.filter((other) => inPlay(other) && toPlayer(other) < 16).sort((a, b) => toPlayer(a) - toPlayer(b));
    const rank = near.indexOf(cop);
    // Up to three stars it takes two of them to hold a player who is trying to get away, and not right after a hit.
    const trying = player.car.wheels.some((wheel) => Math.abs(wheel.spin) * CAR.wheelRadius > 1);
    const alone = near.length === 1;
    if (level.blockEvery === null && trying && toPlayer(cop) < (cop.rest > 0 ? 9 : 5.5) && (alone || cop.rest > 0)) {
      // Stays clear for a moment, or it would be back against the player at once.
      if (alone) cop.rest = Math.max(cop.rest, 2);
      return this.giveWay(cop);
    }
    const { x: aside, behind } = this.fromPlayer(road.position);
    // Before the roadblock stars they leave a player who is still moving some room to wriggle out.
    const slack = level.blockEvery === null && player.car.speed > 1 ? 1.2 : 0;
    const nose = 4.4 + slack;
    const door = 2.3 + slack;
    const places = [[0, behind > 0 ? nose : -nose], [0, -nose], [-door, 0], [door, 0]] as const;
    const [x, back] = places[rank] ?? [cop.lane, 8];
    // To the nose from behind goes round the side with more room.
    const roundIt = back < 0 && behind > 0;
    const { lateral, sample } = player.here;
    const room = Math.abs(lateral) < 1 ? Math.sign(aside) || 1 : -Math.sign(lateral * player.forward.dot(sample.forward));
    const spot = this.onRoad(roundIt ? this.besidePlayer(room * 3, -1) : this.besidePlayer(x, back), cop);
    const away = road.position.distanceTo(spot);
    if (away < 1.6 || (away < 3.5 && road.position.distanceTo(player.position) < 4.6)) {
      // Up to three stars the brakes come off once the player moves, so a determined one can shove a way out.
      cop.input = level.blockEvery === null && player.car.speed > 1 ? IDLE : PARKED;
      cop.wanted = 0;
      return;
    }
    this.head(cop, spot, clamp(away * 1.2, 3, 6 + level.closing / 2));
  }

  /** Rolls clear of a player who is stuck against this car but trying to drive on. */
  private giveWay(cop: Cop): void {
    const { road } = cop;
    const ahead = TMP.copy(road.position).sub(this.player.position).dot(road.forward) > 0;
    cop.input = { ...IDLE, throttle: ahead ? 0.5 : 0, brake: ahead ? 0 : 0.5 };
    cop.wanted = 0;
  }

  private head(cop: Cop, target: Vector3, wanted: number): void {
    const { road, car } = cop;
    const to = TMP.copy(target).sub(road.position);
    // Turning round needs a crawl.
    const facing = to.dot(road.forward) / Math.max(to.length(), 0.01);
    cop.wanted = facing < 0.2 ? Math.min(wanted, 6) : wanted;
    cop.input = driveTowards(car, target, cop.wanted);
    cop.input.steer = road.turnRound(facing) || cop.input.steer;
  }

  /** Leaves room behind a colleague straight ahead, most of the time. */
  private queueSpeed(cop: Cop): number {
    const { position, forward } = cop.road;
    for (const other of this.cops) {
      if (other === cop || other.task.kind === "off") continue;
      const to = TMP.copy(other.road.position).sub(position);
      const ahead = to.dot(forward);
      if (ahead > 2 && ahead < 8 && to.length() - ahead < 0.35) return Math.max(other.car.speed + 1, 5);
    }
    return Infinity;
  }

  private watchForStuck(cop: Cop, dt: number): void {
    if (cop.wanted < 2.5 || cop.car.speed > 1.5) {
      if (cop.car.speed > 5) cop.tries = 0;
      cop.still = 0;
      return;
    }
    cop.still += dt;
    if (cop.still < 0.8) return;
    cop.still = 0;
    cop.tries++;
    cop.task =
      cop.tries > 4
        ? { kind: "out" }
        : { kind: "unstick", left: 0.8 + this.random() * 0.7, steer: -Math.sign(cop.input.steer || this.random() - 0.5) };
  }

  /** A little extra engine keeps the pressure on, more so when far behind or chasing something fast. */
  private tune(cop: Cop, level: HeatLevel, reach: number): void {
    const { player } = this;
    const { tuning } = cop.car;
    const playerPull = player.car.tuning.power / player.car.tuning.mass;
    const match = clamp(playerPull / (cop.standard.power / cop.standard.mass), 0.8, 1.2);
    tuning.power = cop.standard.power * level.power * match * (reach > 60 ? 1.25 : 1);
    tuning.topSpeed = Math.max(cop.standard.topSpeed, player.car.tuning.topSpeed);
  }

  private cornerSpeed(cop: Cop, level: HeatLevel, from: number, direction: number, speed: number): number {
    const { gripFront, gripRear, gravity } = cop.standard;
    const grip = Math.min(gripFront, gripRear) * gravity * level.nerve;
    return cornerSpeed(this.track, this.sim.conditions.weather, cop.car.setup.tyres, from, direction, speed, grip);
  }

  /** A point given in the player's car space. */
  private besidePlayer(x: number, back: number): Vector3 {
    const { position, forward } = this.player;
    return new Vector3(position.x - forward.z * x - forward.x * back, position.y, position.z + forward.x * x - forward.z * back);
  }

  /** Where a point is in the player's car space. */
  private fromPlayer(point: Vector3): { x: number; behind: number; distance: number } {
    const { position, forward } = this.player;
    const dx = point.x - position.x;
    const dz = point.z - position.z;
    return { x: -forward.z * dx + forward.x * dz, behind: -(forward.x * dx + forward.z * dz), distance: Math.hypot(dx, dz) };
  }

  /** Pulls a target back between the walls. */
  private onRoad(target: Vector3, cop: Cop): Vector3 {
    const at = this.track.locate(target, cop.road.here.index);
    const edge = at.sample.halfWidth + 0.3;
    if (Math.abs(at.lateral) <= edge) return target;
    return target.addScaledVector(at.sample.right, clamp(at.lateral, -edge, edge) - at.lateral);
  }
}

const TMP = new Vector3();

function inPlay(cop: Cop): boolean {
  return cop.task.kind !== "off" && cop.task.kind !== "out";
}
