import { Quaternion, Vector3 } from "three";
import type { GameEvent } from "../../game/contracts";
import type { Car } from "../car";
import { clamp } from "../random";

/** Slides shallower than this are just cornering, degrees. */
const MIN_ANGLE = 12;
const MIN_SPEED = 6;
/** The slide may pause this long, to change direction or cross a kerb, seconds. */
const GRACE = 0.5;
const POINTS = 0.5;
/** Growth of the multiplier for each second of sliding and for each change of direction. */
const PER_SECOND = 0.4;
const PER_LINK = 0.5;
const MAX_MULTIPLIER = 6;
/** A knock that takes this much speed off in one step costs the slide in progress, m/s. Brushing a wall is fine. */
export const SPOILING_HIT = 3;
/** Anything smaller is dropped without a fuss. */
export const MIN_BANKED = 60;

/** Scores one car's slides: angle times speed, times a multiplier for keeping it going. */
export class DriftScorer {
  private points = 0;
  private multiplier = 1;
  private pause = 0;
  private side = 0;
  private banked = 0;
  private readonly nose = new Vector3();
  private readonly rotation = new Quaternion();

  constructor(private readonly car: Car) {}

  /** What the current slide is worth so far. 0 when not sliding. */
  get combo(): number {
    return Math.round(this.points * this.multiplier);
  }

  get total(): number {
    return this.banked;
  }

  /** Call once per physics step, after it. Reports a slide that was just banked. */
  step(dt: number): GameEvent | null {
    const { car } = this;
    const v = car.body.linvel();
    this.nose.set(0, 0, -1).applyQuaternion(this.rotation.copy(car.body.rotation()));
    const forward = this.nose.x * v.x + this.nose.y * v.y + this.nose.z * v.z;
    if (this.points > 0 && forward < -2) {
      // Spun right round.
      this.spoil();
      return null;
    }

    const angle = (Math.abs(car.driftAngle) * 180) / Math.PI;
    const planted = car.wheels.filter((w) => w.grounded).length >= 2;
    if (planted && forward > 0 && car.speed > MIN_SPEED && angle > MIN_ANGLE) {
      const side = Math.sign(car.driftAngle);
      if (this.points > 0 && side !== this.side) this.multiplier += PER_LINK;
      this.side = side;
      this.pause = 0;
      this.points += clamp(angle, 0, 70) * car.speed * POINTS * dt;
      this.multiplier = Math.min(MAX_MULTIPLIER, this.multiplier + PER_SECOND * dt);
      return null;
    }
    if (this.points === 0) return null;
    this.pause += dt;
    return this.pause < GRACE ? null : this.bank();
  }

  /** Ends the slide now and keeps its points. Reports it if it was worth anything. */
  bank(): GameEvent | null {
    const points = this.combo;
    this.spoil();
    if (points < MIN_BANKED) return null;
    this.banked += points;
    return { kind: "driftBanked", points };
  }

  /** Throws away the current slide, after a crash. */
  spoil(): void {
    this.points = 0;
    this.multiplier = 1;
    this.pause = 0;
  }
}
