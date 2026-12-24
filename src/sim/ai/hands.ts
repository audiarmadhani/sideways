import { Vector3, Quaternion } from "three";
import { CAR, type Car, type CarInput } from "../car";
import { clamp, smoothstep } from "../random";
import { gripAt, type Weather } from "../surfaces";
import { AXLE, corneringLimit } from "./pace";

/** What a driver can feel from the seat. Refreshed once per step. */
export interface Feel {
  readonly position: Vector3;
  readonly velocity: Vector3;
  /** Compass direction of the nose, radians clockwise from -Z. */
  readonly nose: number;
  /** Compass direction of travel. Follows the nose at walking pace, where travel says little. */
  readonly course: number;
  /** m/s along the nose. */
  readonly forward: number;
  /** Turning speed, rad/s, clockwise. */
  readonly turning: number;
  /** How slippery the ground under the car is, as in gripAt. */
  readonly ground: number;
}

const AIRBORNE_GROUND = 0.7;
/** How quickly the tail is brought out, 1/s. */
const SLIDE_EAGERNESS = 3;

export function feel(car: Car, weather: Weather): Feel {
  const position = new Vector3().copy(car.body.translation());
  const velocity = new Vector3().copy(car.body.linvel());
  const rotation = new Quaternion().copy(car.body.rotation());
  const ahead = new Vector3(0, 0, -1).applyQuaternion(rotation);
  const nose = Math.atan2(ahead.x, -ahead.z);
  const flat = Math.hypot(velocity.x, velocity.z);
  const [a, b] = [car.wheels[0], car.wheels[1]];
  const under = (w: typeof a) => (w.grounded ? gripAt(w.surface, weather, car.setup.tyres, w.contact.x, w.contact.z, w.normal.y) : AIRBORNE_GROUND);
  return {
    position,
    velocity,
    nose,
    course: flat > 2.5 ? Math.atan2(velocity.x, -velocity.z) : nose,
    forward: velocity.dot(ahead),
    turning: -car.body.angvel().y,
    ground: (under(a) + under(b)) / 2,
  };
}

export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Turns the path and speed a driver wants into wheel and pedals, feeling for the grip on the way. */
export class Hands {
  /** Share of the pedal that is left after easing off for wheelspin or a locking wheel. */
  private gas = 1;
  private bite = 1;

  /**
   * @param slip How far past the peak of grip the driven wheels may go; 1 is the peak itself.
   *   More makes for showier, slower exits.
   */
  constructor(private readonly car: Car, private readonly slip: number) {}

  /**
   * Wheel position that bends the car's path by `curvature`, 1/m, positive to the right, with the
   * tail hanging out by up to `slide` radians in hard corners.
   */
  steer(now: Feel, curvature: number, slide = 0): number {
    const { tuning, driftAngle, health } = this.car;
    const speed = Math.max(this.car.speed, 0.5);
    const share = clamp(Math.abs(now.forward) / tuning.topSpeed, 0, 1);
    const reach = ((tuning.steerLow + (tuning.steerHigh - tuning.steerLow) * Math.sqrt(share)) * Math.PI) / 180;
    if (now.forward < 4) {
      const wheel = Math.atan(2 * AXLE * curvature) * (now.forward < -0.5 ? -1 : 1);
      return clamp((wheel * 1.15) / reach, -1, 1);
    }
    // The front tyres make the car turn by pointing a few degrees away from where they are going.
    const limit = corneringLimit(tuning, now.ground, speed, tuning.gravity + (tuning.downforce / tuning.mass) * speed * speed) * health.grip;
    const wanted = clamp(curvature * speed, -limit / speed, limit / speed);
    const effort = Math.abs(wanted * speed) / limit;
    const angle = -Math.sign(wanted) * slide * smoothstep(0.35, 0.8, effort) * smoothstep(7, 12, now.forward);
    // In a slide the nose turns faster than the path until the tail is out as far as it should be.
    const turning = wanted + clamp(driftAngle - angle, -0.35, 0.35) * (angle === 0 ? 0 : SLIDE_EAGERNESS);
    const push = clamp((wanted * speed + (turning - now.turning) * 5.5) / limit, -1.2, 1.2);
    const bend = Math.min(1, Math.abs(push));
    const slip = Math.sign(push) * tuning.peakSlip * (1 - Math.cbrt(1 - bend) + Math.max(0, Math.abs(push) - 1));
    const travel = driftAngle + Math.atan((now.turning * AXLE) / speed);
    const helped = driftAngle * tuning.counterSteer + (health.pull * Math.PI) / 180;
    const wheel = clamp((travel + slip - helped) / reach, -1, 1);
    // The car's own slide control straightens it up unless the wheel is held into the corner.
    const hold = angle === 0 || Math.abs(driftAngle) < 0.08 || driftAngle * angle < 0 ? 0 : (Math.abs(angle) / ((tuning.driftLimit * Math.PI) / 180) - 0.15) / 0.85;
    return hold > 0 && Math.abs(driftAngle) < Math.abs(angle) * 1.25 ? Math.sign(wanted) * Math.max(Math.sign(wanted) * wheel, Math.min(1, hold)) : wheel;
  }

  /** Pedals for an acceleration in m/s², negative to slow down. */
  pedals(now: Feel, acceleration: number, dt: number): Pick<CarInput, "throttle" | "brake"> {
    const { tuning, wheels, speed } = this.car;
    const roll = Math.max(Math.abs(now.forward), 3);
    let spinning = 0;
    let locking = 0;
    for (const w of wheels) {
      if (!w.grounded) continue;
      const slide = w.slide / roll / tuning.peakSlip;
      const slipping = w.spin * CAR.wheelRadius - now.forward;
      const driven = w.front ? tuning.rearDrive < 0.95 : tuning.rearDrive > 0.05;
      if (driven && slipping > 0.2) spinning = Math.max(spinning, slide);
      if (slipping < -0.2) locking = Math.max(locking, slide);
    }
    const ease = (held: number, slide: number, limit: number) =>
      clamp(held + (slide > limit ? (limit - slide) * 14 : 3.5) * dt, 0.12, 1);
    this.gas = ease(this.gas, spinning, this.slip);
    this.bite = ease(this.bite, locking, 1.1);

    if (acceleration >= -0.3) {
      const pull = Math.min(tuning.driveForce, (tuning.power * 1000) / Math.max(speed, 1)) / tuning.mass;
      return { throttle: clamp((acceleration + 0.5) / pull, 0, 1) * this.gas, brake: 0 };
    }
    const full = tuning.brakeForce / tuning.mass;
    return { throttle: 0, brake: clamp(-acceleration / full, 0, 1) * this.bite };
  }
}
