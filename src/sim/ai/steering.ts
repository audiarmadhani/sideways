import { Quaternion, Vector3 } from "three";
import type { Car, CarInput } from "../car";
import { clamp } from "../random";

/** Pedals and wheel to head for a point on the ground at a given speed. The basis of every AI driver. */
export function driveTowards(car: Car, target: Vector3, wantedSpeed: number): CarInput {
  const p = car.body.translation();
  const local = new Vector3(target.x - p.x, target.y - p.y, target.z - p.z).applyQuaternion(
    new Quaternion().copy(car.body.rotation()).invert(),
  );
  const angle = Math.atan2(local.x, -local.z);
  const excess = car.speed - wantedSpeed;
  return {
    throttle: excess < 0 ? clamp(-excess / 2.5, 0.25, 1) : 0,
    brake: excess > 1 ? clamp((excess - 1) / 5, 0.15, 1) : 0,
    steer: clamp(angle * 2.6, -1, 1),
    handbrake: false,
  };
}
