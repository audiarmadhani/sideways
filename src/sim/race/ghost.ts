import { Quaternion, Vector3 } from "three";
import type { Car } from "../car";
import type { Weather } from "../surfaces";
import type { Pose } from "../track/track";
import { layoutKey } from "./layout";
import { readStored, writeStored } from "./storage";

const INTERVAL = 0.05;
/** Numbers per sample: distance, position and rotation. Kept as whole numbers to save space. */
const FIELDS = 8;
const CENTI = 100;
const TURN = 10000;

export interface GhostPose {
  readonly pose: Pose;
  readonly rotation: readonly [number, number, number, number];
}

/** A lap that can be played back. */
export class Ghost {
  private constructor(readonly time: number, private readonly data: readonly number[]) {}

  static key(track: string, weather: Weather): string {
    return `sideways.ghost.${layoutKey(track)}.${weather}`;
  }

  static load(track: string, weather: Weather): Ghost | null {
    const stored = readStored(Ghost.key(track, weather));
    if (typeof stored !== "object" || stored === null || !("time" in stored) || !("data" in stored)) return null;
    const { time, data } = stored;
    if (typeof time !== "number" || !(time > 0) || !Array.isArray(data)) return null;
    const numbers = data.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (numbers.length !== data.length || numbers.length < 2 * FIELDS || numbers.length % FIELDS !== 0) return null;
    return new Ghost(time, numbers);
  }

  static from(recording: Recording, time: number): Ghost {
    return new Ghost(time, recording.data);
  }

  save(track: string, weather: Weather): void {
    writeStored(Ghost.key(track, weather), { time: this.time, data: this.data });
  }

  /** Where the ghost was `time` seconds into its lap. Waits at the line once it has finished. */
  at(time: number): GhostPose {
    const last = this.data.length / FIELDS - 1;
    const place = Math.min(Math.max(time / INTERVAL, 0), last);
    const i = Math.min(Math.floor(place), last - 1);
    const k = place - i;
    const position = this.position(i).lerp(this.position(i + 1), k);
    const q = this.rotation(i).slerp(this.rotation(i + 1), k);
    const nose = new Vector3(0, 0, -1).applyQuaternion(q);
    return { pose: { position, heading: Math.atan2(-nose.x, -nose.z) }, rotation: [q.x, q.y, q.z, q.w] };
  }

  /** Seconds into its lap at which the ghost had come this far, metres past the line. */
  timeAt(distance: number): number {
    let low = 0;
    let high = this.data.length / FIELDS - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (this.read(middle, 0) / CENTI <= distance) low = middle;
      else high = middle;
    }
    const a = this.read(low, 0) / CENTI;
    const b = this.read(high, 0) / CENTI;
    const k = b > a ? Math.min(1, Math.max(0, (distance - a) / (b - a))) : 0;
    return (low + k) * INTERVAL;
  }

  private read(sample: number, field: number): number {
    return this.data[sample * FIELDS + field] ?? 0;
  }

  private position(i: number): Vector3 {
    return new Vector3(this.read(i, 1), this.read(i, 2), this.read(i, 3)).divideScalar(CENTI);
  }

  private rotation(i: number): Quaternion {
    return new Quaternion(this.read(i, 4), this.read(i, 5), this.read(i, 6), this.read(i, 7)).normalize();
  }
}

/** Writes down the lap being driven. */
export class Recording {
  readonly data: number[] = [];

  /** `distance` never goes down, so that a moment can be looked up by place. */
  step(car: Car, time: number, distance: number): void {
    if (time < (this.data.length / FIELDS) * INTERVAL) return;
    this.write(car, distance);
  }

  /** Closes the lap with a last sample on the line. */
  finish(car: Car, time: number, distance: number): void {
    if (time > (this.data.length / FIELDS - 1) * INTERVAL) this.write(car, distance);
  }

  private write(car: Car, distance: number): void {
    const p = car.body.translation();
    const q = car.body.rotation();
    this.data.push(
      Math.round(distance * CENTI),
      ...[p.x, p.y, p.z].map((v) => Math.round(v * CENTI)),
      ...[q.x, q.y, q.z, q.w].map((v) => Math.round(v * TURN)),
    );
  }
}
