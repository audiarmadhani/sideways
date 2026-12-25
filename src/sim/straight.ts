import { CAR, gripCurve, restingWheel, SHIFT_POWER, SHIFT_TIME, SLIP_SPEED_FLOOR, upshiftSpeed, WHEEL_INERTIA } from "./car";
import { SURFACES } from "./surfaces";
import type { Tuning } from "./tuning";

const STEP = 1 / 120;
/** Longer than any car needs, s. A run that takes more stops there. */
const PATIENCE = 40;

/**
 * A car going straight ahead with one pedal on the floor, from one speed to another, m/s. Follows
 * Car.step with the two wheels of an axle taken together and without the springs, which makes it
 * quick enough to compare every car with every part.
 */
export function straightRun(t: Tuning, ground: number, from: number, to: number): { seconds: number; metres: number } {
  const r = CAR.wheelRadius;
  const base = CAR.halfBase * 2;
  const tip = ((r + t.comHeight - restingWheel(t)) * t.bodyRoll) / base;
  const onFront = 0.5 + t.comForward / base;
  const braking = to < from;
  const stiffest = (0.7 * (t.mass / 2)) / STEP;
  const inertia = WHEEL_INERTIA * 2;
  let v = from;
  let seconds = 0;
  let metres = 0;
  let push = 0;
  let gear = 1;
  let sinceShift = 1;
  while (v > upshiftSpeed(gear, t.topSpeed)) gear++;

  /** Moves the wheels of one axle on by a step and gives their force on the road. */
  const axle = (peak: number, slideShare: number, drive: number, brake: number) => {
    let spin = from / r;
    return (load: number) => {
      const stiffnessAt = (w: number) => {
        const slide = Math.max(Math.abs(w * r - v), 1e-3);
        return Math.min((peak * ground * load * gripCurve(slide / Math.max(v, SLIP_SPEED_FLOOR) / t.peakSlip, slideShare, t.falloff)) / slide, stiffest);
      };
      const wheelSpeed = Math.abs(spin * r);
      const engine = braking ? 0 : Math.min(t.driveForce, (t.power * 1000) / Math.max(wheelSpeed, 1)) * (sinceShift < SHIFT_TIME ? SHIFT_POWER : 1);
      const force = engine * drive * Math.min(1, Math.max(0, (t.topSpeed - wheelSpeed) / 3));
      const stiffness = stiffnessAt(spin);
      const grab = 1 + (STEP / inertia) * r * r * stiffness;
      spin = (spin + (STEP / inertia) * r * (force + stiffness * v)) / grab;
      const drag = (braking ? brake : 0) + load * SURFACES.asphalt.rolling;
      spin = Math.max(0, spin - ((STEP / inertia) * r * drag) / grab);
      return stiffnessAt(spin) * (spin * r - v);
    };
  };
  const front = axle(t.gripFront, t.slideFront, 1 - t.rearDrive, t.brakeForce * t.brakeBias);
  const rear = axle(t.gripRear, t.slideRear, t.rearDrive, t.brakeForce * (1 - t.brakeBias));

  while ((braking ? v > to : v < to) && seconds < PATIENCE) {
    sinceShift += STEP;
    if (v > upshiftSpeed(gear, t.topSpeed)) {
      gear++;
      sinceShift = 0;
    }
    const weight = t.mass * t.gravity + t.downforce * v * v;
    push = front(Math.max(0, weight * onFront - push * tip)) + rear(Math.max(0, weight * (1 - onFront) + push * tip));
    v = Math.max(0, v + ((push - t.drag * v * v) / t.mass) * STEP);
    seconds += STEP;
    metres += v * STEP;
  }
  return { seconds, metres };
}
