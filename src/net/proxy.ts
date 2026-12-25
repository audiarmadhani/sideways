import { Quaternion, Vector3 } from "three";
import { type Car, type CarInput, IDLE } from "../sim/car";
import { clamp } from "../sim/random";
import type { Motion } from "./protocol";

/** How far back the car's own path is remembered, seconds. News is never older than this in practice. */
const MEMORY = 1.2;
/** Time in which most of a mistake is put right, seconds. */
const EASE = 0.11;
/** Slower just after a bump: our own physics may know better than news from before the hit. */
const EASE_AFTER_HIT = 0.3;
const HIT_LASTS = 0.35;
/** Further out than this the car is put down in the right place at once, metres. */
const JUMP = 5;
/** Without news for this long the car is on its own and lets the throttle go, seconds. */
const SILENT = 0.7;
/** Two cars whose middles are further apart than this can't touch, metres. */
const CLEAR = 5;

const PARKED: Readonly<CarInput> = { ...IDLE, handbrake: true };

interface Moment {
  time: number;
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly velocity: Vector3;
  readonly spin: Vector3;
}

/**
 * A car that is really being driven in someone else's browser. It runs on the same physics as every
 * other car, with the driver's own controls, so it can be bumped, heard and drawn like the rest.
 * Each message says where the car truly was a moment ago. That is compared with where we had it at
 * that same moment, and the difference is worked off over the next few steps.
 */
export class Proxy {
  input: CarInput = PARKED;
  /** The driver is not looking at the game. The car stands still and nobody can hit it. */
  away = false;
  /** Put down somewhere new, so it must not touch anyone until there is room. */
  private phased = false;
  private readonly path: Moment[] = [];
  /** What is still to be put right. */
  private readonly owed = { position: new Vector3(), rotation: new Quaternion(), velocity: new Vector3(), spin: new Vector3() };
  private heard = -Infinity;
  private newest = -Infinity;
  private hit = -Infinity;
  private readonly p = new Vector3();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly w = new Vector3();
  private readonly part = new Quaternion();

  constructor(readonly car: Car, private readonly touchable: (car: Car, on: boolean) => void) {}

  /** What the car's pedals and wheel do this step. */
  controls(now: number): CarInput {
    return this.away || now - this.heard > SILENT ? PARKED : this.input;
  }

  bumped(now: number): void {
    this.hit = now;
  }

  /** Somebody else decides about the car from here on, and their clock may be behind. */
  newDriver(): void {
    this.newest = -Infinity;
  }

  /** News from the driver: how the car was moving at `time`, which is a little before `now`. */
  hear(motion: Motion, time: number, now: number): void {
    if (time <= this.newest) return;
    this.newest = time;
    this.heard = now;
    this.input = { throttle: motion.throttle, brake: motion.brake, steer: motion.steer, handbrake: motion.handbrake };

    const { p, q, v, w } = this;
    const then = this.at(time);
    p.fromArray(motion.position).sub(then.position);
    v.fromArray(motion.velocity).sub(then.velocity);
    w.fromArray(motion.spin).sub(then.spin);
    // At another speed since then, it has also got somewhere else since then.
    p.addScaledVector(v, clamp(now - time, 0, 0.2) * 0.5);
    q.fromArray(motion.rotation).multiply(then.rotation.clone().invert());
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);

    if (p.length() > JUMP) {
      this.jump(motion, clamp(now - time, 0, 0.3));
      return;
    }
    this.owed.position.add(p);
    this.owed.rotation.premultiply(q);
    this.owed.velocity.add(v);
    this.owed.spin.add(w);
    // The past was off by as much, or the next message would count the same mistake again.
    for (const m of this.path) {
      m.position.add(p);
      m.rotation.premultiply(q);
      m.velocity.add(v);
      m.spin.add(w);
    }
  }

  /** Call after each physics step. */
  step(now: number, dt: number, others: readonly Car[]): void {
    const { body } = this.car;
    const { owed, p, q, v, w, part } = this;
    p.copy(body.translation());
    q.copy(body.rotation());
    v.copy(body.linvel());
    w.copy(body.angvel());

    const ease = 1 - Math.exp(-dt / (now - this.hit < HIT_LASTS ? EASE_AFTER_HIT : EASE));
    p.addScaledVector(owed.position, ease);
    owed.position.multiplyScalar(1 - ease);
    v.addScaledVector(owed.velocity, ease);
    owed.velocity.multiplyScalar(1 - ease);
    w.addScaledVector(owed.spin, ease);
    owed.spin.multiplyScalar(1 - ease);
    part.identity().slerp(owed.rotation, ease);
    q.premultiply(part).normalize();
    owed.rotation.multiply(part.invert()).normalize();
    body.setTranslation(p, true);
    body.setRotation(q, true);
    body.setLinvel(v, true);
    body.setAngvel(w, true);

    const spare = this.path.length > MEMORY / dt ? this.path.shift() : undefined;
    const moment = spare ?? { time: 0, position: new Vector3(), rotation: new Quaternion(), velocity: new Vector3(), spin: new Vector3() };
    moment.time = now;
    moment.position.copy(p).add(owed.position);
    moment.rotation.copy(owed.rotation).multiply(q);
    moment.velocity.copy(v).add(owed.velocity);
    moment.spin.copy(w).add(owed.spin);
    this.path.push(moment);

    this.keepClear(others);
  }

  /** How far the car is from where it should be, metres. */
  get error(): number {
    return this.owed.position.length();
  }

  /** The car is ours from here on. */
  release(): void {
    this.away = false;
    this.phased = false;
    this.touchable(this.car, true);
  }

  private jump(motion: Motion, age: number): void {
    const { body } = this.car;
    const { owed, p, v } = this;
    v.fromArray(motion.velocity);
    p.fromArray(motion.position).addScaledVector(v, age);
    body.setTranslation(p, true);
    body.setRotation(this.q.fromArray(motion.rotation), true);
    body.setLinvel(v, true);
    body.setAngvel(this.w.fromArray(motion.spin), true);
    owed.position.set(0, 0, 0);
    owed.rotation.identity();
    owed.velocity.set(0, 0, 0);
    owed.spin.set(0, 0, 0);
    this.path.length = 0;
    this.phased = true;
    this.touchable(this.car, false);
  }

  private keepClear(others: readonly Car[]): void {
    if (this.away !== this.phased && this.away) {
      this.phased = true;
      this.touchable(this.car, false);
    }
    if (!this.phased || this.away) return;
    this.p.copy(this.car.body.translation());
    const room = others.every((other) => {
      if (other === this.car || !other.active) return true;
      const o = other.body.translation();
      return Math.hypot(o.x - this.p.x, o.y - this.p.y, o.z - this.p.z) > CLEAR;
    });
    if (!room) return;
    this.phased = false;
    this.touchable(this.car, true);
  }

  /** Where we had the car at `time`. Outside what we remember, the nearest moment carried on at its own speed. */
  private at(time: number): Moment {
    const first = this.path[0];
    const last = this.path.at(-1);
    if (!first || !last) {
      const { body } = this.car;
      return { time, position: new Vector3().copy(body.translation()), rotation: new Quaternion().copy(body.rotation()), velocity: new Vector3().copy(body.linvel()), spin: new Vector3().copy(body.angvel()) };
    }
    let from = time < first.time ? first : last;
    let to = from;
    if (time >= first.time && time < last.time) {
      const i = this.path.findIndex((m) => m.time > time);
      from = this.path[i - 1] ?? first;
      to = this.path[i] ?? last;
    }
    const blend = to.time > from.time ? (time - from.time) / (to.time - from.time) : 0;
    const position = from === to ? from.position.clone().addScaledVector(from.velocity, clamp(time - from.time, -0.2, 0.2)) : from.position.clone().lerp(to.position, blend);
    return { time, position, rotation: from.rotation.clone().slerp(to.rotation, blend), velocity: from.velocity.clone().lerp(to.velocity, blend), spin: from.spin.clone().lerp(to.spin, blend) };
  }
}
