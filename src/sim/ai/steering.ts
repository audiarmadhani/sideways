import { Quaternion, Vector3 } from "three";
import type { Car, CarInput } from "../car";
import { clamp } from "../random";

/** Pedal for a push, given as a share of what the car has at low speed. At speed the engine has less to give, so the same push takes more pedal. */
export function pedalFor({ speed, tuning }: Car, push: number): number {
  return Math.min(1, push * Math.max(1, (tuning.driveForce * speed) / (tuning.power * 1000)));
}

/** Pedals and wheel to head for a point on the ground at a given speed. The basis of every AI driver. */
export function driveTowards(car: Car, target: Vector3, wantedSpeed: number): CarInput {
  const p = car.body.translation();
  const local = new Vector3(target.x - p.x, target.y - p.y, target.z - p.z).applyQuaternion(
    new Quaternion().copy(car.body.rotation()).invert(),
  );
  const angle = Math.atan2(local.x, -local.z);
  const excess = car.speed - wantedSpeed;
  return {
    throttle: excess < 0 ? pedalFor(car, clamp(-excess / 2.5, 0.25, 1)) : 0,
    brake: excess > 1 ? clamp((excess - 1) / 5, 0.15, 1) : 0,
    steer: clamp(angle * 2.6, -1, 1),
    handbrake: false,
  };
}
