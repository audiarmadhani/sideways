import RAPIER from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3 } from "three";
import type { CarSpec } from "./carSpecs";
import type { SurfaceMap } from "./level";
import type { CarSetup } from "./parts";
import { gripAt, SURFACES, type SurfaceName, type Weather } from "./surfaces";
import type { Tuning } from "./tuning";

/** Car space: -Z is the nose, +X is the right-hand side, +Y is up. */
export const CAR = {
  halfTrack: 0.78,
  halfBase: 1.25,
  wheelRadius: 0.34,
  wheelWidth: 0.24,
  /** Height of the spring mounts above the body centre. */
  mountY: 0.1,
  halfWidth: 0.85,
  halfLength: 2.02,
} as const;

/** Height of the wheel centres in car space when the car is parked. */
export function restingWheel(t: Tuning): number {
  return CAR.mountY - t.travel + (t.mass * t.gravity) / 4 / t.springRate;
}

export const WHEEL_INERTIA = 1.6;
const RAY_LIFT = 0.4;
/** Below this speed slip is measured against a fixed speed, so a parked car doesn't jitter. */
export const SLIP_SPEED_FLOOR = 3;

/** How much of the stability help remains while the handbrake is on. */
const HANDBRAKE_ASSIST = 0.25;
/** Top of each gear as a share of top speed. */
const GEAR_TOPS = [0.24, 0.4, 0.58, 0.78, 1.02] as const;
export const SHIFT_TIME = 0.09;
/** Share of the power that is left during an upshift. */
export const SHIFT_POWER = 0.55;
/** Where the revs are heading, from where the road would have them, while the driven wheels spin. Short of the red line, so that the shift light stays off. */
const SPINNING_REVS = 0.9;
/** The driven wheels are this much faster than the road when they count as spinning freely, m/s. */
const SPINNING_FREE = 6;

/** Road speed at which a gear hands over to the next one, m/s. The top gear never does. */
export function upshiftSpeed(gear: number, topSpeed: number): number {
  return gear < GEAR_TOPS.length ? (GEAR_TOPS[gear - 1] ?? 1) * topSpeed * 0.97 : Infinity;
}

export interface CarInput {
  /** 0 to 1 */
  throttle: number;
  /** 0 to 1. Becomes reverse once the car has stopped. */
  brake: number;
  /** -1 left to 1 right */
  steer: number;
  handbrake: boolean;
}

export const IDLE: Readonly<CarInput> = { throttle: 0, brake: 0, steer: 0, handbrake: false };

export interface Wheel {
  readonly mount: Vector3;
  readonly front: boolean;
  /** Wheel speed, rad/s. */
  spin: number;
  angle: number;
  steer: number;
  /** Spring compression in m, 0 when hanging. */
  compression: number;
  grounded: boolean;
  surface: SurfaceName;
  readonly contact: Vector3;
  readonly normal: Vector3;
  load: number;
  /** Speed of the tyre patch across the ground, m/s. */
  slide: number;
  /** Forces from the last step, kept for the debug view. */
  readonly suspensionForce: Vector3;
  readonly tyreForce: Vector3;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const towards = (v: number, target: number, step: number) => v + clamp(target - v, -step, step);

/** Grip as a fraction of peak. Climbs to 1 at x = 1, then decays to `slide`. */
export function gripCurve(x: number, slide: number, falloff: number): number {
  if (x < 1) return 1 - (1 - x) ** 3;
  return slide + (1 - slide) * Math.exp(-(x - 1) * falloff);
}

export class Car {
  readonly body: RAPIER.RigidBody;
  readonly wheels: readonly [Wheel, Wheel, Wheel, Wheel];
  /** Angle between where the nose points and where the car is going, radians. */
  driftAngle = 0;
  speed = 0;
  airTime = 0;
  braking = false;
  reversing = false;
  /** 1 to 5, or 0 in reverse. For sound and the dashboard. */
  gear = 1;
  /** Engine speed as a share of the red line, 0 to 1. */
  rpm = 0;
  /** What damage has done to the car. 1 and 0 mean nothing. */
  readonly health = { power: 1, grip: 1, pull: 0 };
  private steer = 0;
  private driftRate = 0;
  private sinceShift = 1;

  readonly shell: readonly RAPIER.Collider[];
  private readonly pos = new Vector3();
  private readonly rot = new Quaternion();
  private readonly com = new Vector3();
  private readonly vel = new Vector3();
  private readonly spinRate = new Vector3();
  private readonly fwd = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly inertia = new Vector3();

  constructor(
    private readonly world: RAPIER.World,
    private readonly surfaceOf: ReadonlyMap<number, SurfaceMap>,
    readonly spec: CarSpec,
    /** The parts it was built with. Their effect on the handling is already in `tuning`. */
    readonly setup: CarSetup,
    readonly tuning: Tuning,
    private readonly weather: Weather,
  ) {
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setCanSleep(false),
    );
    this.shell = [
      RAPIER.ColliderDesc.roundCuboid(CAR.halfWidth - 0.08, 0.2, CAR.halfLength - 0.08, 0.08).setTranslation(0, 0.07, 0),
      RAPIER.ColliderDesc.roundCuboid(0.62, 0.18, 0.95, 0.06).setTranslation(0, 0.62, 0.35),
    ].map((desc) => world.createCollider(desc.setDensity(0).setFriction(0.25).setRestitution(0.15), this.body));

    const wheel = (side: number, end: number): Wheel => ({
      mount: new Vector3(side * CAR.halfTrack, CAR.mountY, end * CAR.halfBase),
      front: end < 0,
      spin: 0,
      angle: 0,
      steer: 0,
      compression: 0,
      grounded: false,
      surface: "asphalt",
      contact: new Vector3(),
      normal: new Vector3(0, 1, 0),
      load: 0,
      slide: 0,
      suspensionForce: new Vector3(),
      tyreForce: new Vector3(),
    });
    this.wheels = [wheel(-1, -1), wheel(1, -1), wheel(-1, 1), wheel(1, 1)];
    this.applyMass();
  }

  /** Call after changing mass or centre of mass. */
  applyMass(): void {
    const { mass, comHeight, comForward } = this.tuning;
    const w = 1.8, h = 1.2, l = 4.1;
    this.inertia.set(h * h + l * l, w * w + l * l, w * w + h * h).multiplyScalar(mass / 12);
    this.body.setAdditionalMassProperties(
      mass,
      { x: 0, y: comHeight, z: -comForward },
      this.inertia,
      { x: 0, y: 0, z: 0, w: 1 },
      true,
    );
    this.body.recomputeMassPropertiesFromColliders();
  }

  place(position: Vector3, heading: number): void {
    this.body.setTranslation(position, true);
    this.body.setRotation(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), heading), true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steer = 0;
    this.driftAngle = 0;
    this.driftRate = 0;
    this.airTime = 0;
    this.reversing = false;
    this.gear = 1;
    this.rpm = 0;
    for (const w of this.wheels) w.spin = 0;
  }

  /** Heading around +Y, 0 when the nose points down -Z. */
  heading(): number {
    this.readBody();
    return Math.atan2(-this.fwd.x, -this.fwd.z);
  }

  isUpsideDown(): boolean {
    this.readBody();
    return this.up.y < 0.25;
  }

  /** Off its wheels: on its roof or side, or leaning against something. */
  isTipped(): boolean {
    this.readBody();
    return this.up.y < 0.55;
  }

  /** A parked-away car: no physics, no collisions, should not be drawn. */
  get active(): boolean {
    return this.body.isEnabled();
  }

  setActive(on: boolean): void {
    this.body.setEnabled(on);
  }

  /** Adds this step's forces to the body. Call once before each world step. */
  step(input: CarInput, dt: number): void {
    if (!this.active) return;
    const t = this.tuning;
    this.readBody();

    const forwardSpeed = this.vel.dot(this.fwd);
    const sideSpeed = this.vel.dot(this.right);
    this.speed = this.vel.length();
    const lastDrift = this.driftAngle;
    this.driftAngle = this.speed > 3 ? Math.atan2(sideSpeed, Math.abs(forwardSpeed)) : 0;
    this.driftRate += ((this.driftAngle - lastDrift) / dt - this.driftRate) * 0.2;

    this.updateSteering(input, forwardSpeed, dt);
    const { drive, brake } = this.pedals(input, forwardSpeed);
    this.braking = brake > 0;

    this.castWheels();
    const grounded = this.wheels.filter((w) => w.grounded).length;
    this.applySuspension(dt);
    this.updateEngine(input.throttle, dt);
    this.applyTyres(drive, brake, input.handbrake, dt);

    const v2 = this.speed * this.speed;
    if (this.speed > 0.1) this.push(this.vel.clone().multiplyScalar((-t.drag * v2 * dt) / this.speed), this.com);

    if (grounded > 0) {
      this.airTime = 0;
      this.push(this.up.clone().multiplyScalar(-t.downforce * v2 * dt), this.com);
      const damping = -this.spinRate.dot(this.up) * t.yawDamping * (input.handbrake ? HANDBRAKE_ASSIST : 1);
      const caught = forwardSpeed > 0 && !input.handbrake ? this.catchSlide(input.steer) : 0;
      this.twist(this.up.clone().multiplyScalar((damping + caught) * (grounded / 4)), dt);
      if (forwardSpeed > 0 && !input.handbrake && !this.braking) this.carrySlide(input.throttle, dt);
    } else if (this.bodyTouches()) {
      this.airTime = 0;
    } else {
      this.airTime += dt;
      this.steerInAir(input, dt);
    }
  }

  private readBody(): void {
    this.pos.copy(this.body.translation());
    this.rot.copy(this.body.rotation());
    this.vel.copy(this.body.linvel());
    this.spinRate.copy(this.body.angvel());
    this.com.set(0, this.tuning.comHeight, -this.tuning.comForward).applyQuaternion(this.rot).add(this.pos);
    this.fwd.set(0, 0, -1).applyQuaternion(this.rot);
    this.right.set(1, 0, 0).applyQuaternion(this.rot);
    this.up.set(0, 1, 0).applyQuaternion(this.rot);
  }

  /**
   * Yaw acceleration that stops a slide from becoming a spin. Steering into the corner allows the
   * full drift limit; centring the wheel or steering out of it asks the car to straighten up.
   */
  private catchSlide(steer: number): number {
    const t = this.tuning;
    const side = Math.sign(this.driftAngle);
    const into = clamp(-side * steer, 0, 1);
    const allowed = ((t.driftLimit * Math.PI) / 180) * (0.15 + 0.85 * into);
    const past = Math.max(0, Math.abs(this.driftAngle) - allowed);
    const damping = Math.sqrt(t.driftCatch) * this.driftRate * Math.min(1, past / 0.15);
    return -(side * past * t.driftCatch + damping) * Math.min(1, this.speed / 8);
  }

  /** Tyres that slide sideways also slow the car. On the throttle, part of that loss is given back. */
  private carrySlide(throttle: number, dt: number): void {
    const sliding = clamp((Math.abs(this.driftAngle) - 0.12) / 0.25, 0, 1) * clamp((this.speed - 5) / 5, 0, 1);
    if (sliding === 0 || throttle === 0) return;
    const heading = this.vel.clone().divideScalar(this.speed);
    const scrub = this.wheels.reduce((sum, w) => sum - w.tyreForce.dot(heading), 0);
    this.push(heading.multiplyScalar(Math.max(0, scrub) * this.tuning.driftCarry * sliding * throttle * dt), this.com);
  }

  private updateSteering(input: CarInput, forwardSpeed: number, dt: number): void {
    const t = this.tuning;
    const deg = Math.PI / 180;
    const k = clamp(Math.abs(forwardSpeed) / t.topSpeed, 0, 1);
    const reach = t.steerLow + (t.steerHigh - t.steerLow) * Math.sqrt(k);
    const follow = forwardSpeed > 4 ? this.driftAngle * t.counterSteer * (input.handbrake ? HANDBRAKE_ASSIST : 1) : 0;
    const limit = 50 * deg;
    this.steer = towards(this.steer, clamp((input.steer * reach + this.health.pull) * deg + follow, -limit, limit), t.steerRate * deg * dt);
  }

  /** What the pedals ask for: `drive` as a share of what the engine has, negative in reverse, and `brake` in newtons. The brake pedal is also reverse. */
  private pedals(input: CarInput, forwardSpeed: number): { drive: number; brake: number } {
    const t = this.tuning;
    // Reverse only engages from a standstill, so the pedal still brakes in the middle of a spin.
    this.reversing = input.brake > 0 && input.throttle === 0 && (this.reversing || this.speed < 1);
    if (this.reversing) {
      return { drive: forwardSpeed > -12 ? -input.brake * 0.6 : 0, brake: 0 };
    }
    return { drive: input.throttle, brake: input.brake * t.brakeForce };
  }

  /** The gear follows the road speed, and the revs rise above it while the driven wheels spin. Upshifts briefly ease the power. */
  private updateEngine(throttle: number, dt: number): void {
    const [fl, fr, rl, rr] = this.wheels;
    const rear = this.tuning.rearDrive;
    const spin = ((rl.spin + rr.spin) * rear + (fl.spin + fr.spin) * (1 - rear)) / 2;
    const wheelSpeed = spin * CAR.wheelRadius;
    this.sinceShift += dt;
    if (wheelSpeed < -0.5) {
      this.gear = 0;
      this.rpm += (clamp(0.2 - wheelSpeed / 16, 0, 1) - this.rpm) * Math.min(1, dt * 12);
      return;
    }
    if (this.gear === 0) this.gear = 1;
    const topOf = (gear: number) => (GEAR_TOPS[gear - 1] ?? 1) * this.tuning.topSpeed;
    if (this.sinceShift > 0.4) {
      const before = this.gear;
      while (this.speed > upshiftSpeed(this.gear, this.tuning.topSpeed)) this.gear++;
      while (this.gear > 1 && this.speed < topOf(this.gear - 1) * 0.72) this.gear--;
      if (this.gear !== before) this.sinceShift = 0;
    }
    const rolling = Math.min(wheelSpeed, this.speed) / topOf(this.gear);
    const spinning = clamp((wheelSpeed - this.speed) / SPINNING_FREE, 0, 1);
    const idle = 0.14 + throttle * 0.1;
    const target = clamp(Math.max(idle, rolling + Math.max(0, SPINNING_REVS - rolling) * 0.7 * spinning), 0, 1);
    this.rpm += (target - this.rpm) * Math.min(1, dt * 14);
  }

  private castWheels(): void {
    const t = this.tuning;
    const down = this.up.clone().negate();
    const reach = RAY_LIFT + t.travel + CAR.wheelRadius;
    for (const w of this.wheels) {
      const origin = w.mount.clone().applyQuaternion(this.rot).add(this.pos).addScaledVector(this.up, RAY_LIFT);
      const hit = this.world.castRayAndGetNormal(
        new RAPIER.Ray(origin, down),
        reach,
        false,
        RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        undefined,
        this.body,
      );
      w.steer = w.front ? this.steer : 0;
      w.grounded = hit !== null && this.up.dot(hit.normal) > 0.3;
      if (hit && w.grounded) {
        w.compression = reach - hit.timeOfImpact;
        w.contact.copy(origin).addScaledVector(down, hit.timeOfImpact);
        w.normal.copy(hit.normal);
        const surface = this.surfaceOf.get(hit.collider.handle) ?? "asphalt";
        w.surface = typeof surface === "function" ? surface(w.contact) : surface;
      } else {
        w.compression = 0;
        w.load = 0;
        w.slide = 0;
        w.suspensionForce.set(0, 0, 0);
        w.tyreForce.set(0, 0, 0);
      }
    }
  }

  private applySuspension(dt: number): void {
    const t = this.tuning;
    const [fl, fr, rl, rr] = this.wheels;
    for (const [w, partner] of [[fl, fr], [fr, fl], [rl, rr], [rr, rl]] as const) {
      if (!w.grounded) continue;
      const closing = -this.velocityAt(w.contact).dot(w.normal);
      const bump = Math.max(0, w.compression - t.travel * 0.8) * t.springRate * 4;
      const spring = t.springRate * w.compression + bump + t.antiRoll * (w.compression - partner.compression);
      w.load = clamp(spring + t.damping * closing, 0, t.mass * t.gravity * 2.5);
      w.suspensionForce.copy(w.normal).multiplyScalar(w.load);
      this.push(w.suspensionForce.clone().multiplyScalar(dt), w.contact);
    }
  }

  /**
   * Combined-slip tyres. The patch slides in one direction (wheelspin and sideways slip together)
   * and friction opposes that slide, so locking or spinning a wheel also costs it cornering grip.
   */
  private applyTyres(drive: number, brake: number, handbrake: boolean, dt: number): void {
    const t = this.tuning;
    const r = CAR.wheelRadius;
    // Any stiffer and a single step would overshoot, leaving a parked car buzzing on the spot.
    const stiffest = (0.7 * (t.mass / 4)) / dt;

    const patches = this.wheels.map((w) => {
      const heading = this.fwd.clone().multiplyScalar(Math.cos(w.steer)).addScaledVector(this.right, Math.sin(w.steer));
      const along = heading.addScaledVector(w.normal, -heading.dot(w.normal)).normalize();
      const across = along.clone().cross(w.normal);
      const v = this.velocityAt(w.contact);
      const vAlong = v.dot(along);
      const vAcross = v.dot(across);

      const surface = SURFACES[w.surface];
      const ground = gripAt(w.surface, this.weather, this.setup.tyres, w.contact.x, w.contact.z, w.normal.y);
      const peak = (w.front ? t.gripFront : t.gripRear) * ground * this.health.grip;
      const slideShare = w.front ? t.slideFront : t.slideRear;
      const stiffnessAt = (spin: number) => {
        if (!w.grounded) return 0;
        const slide = Math.max(Math.hypot(spin * r - vAlong, vAcross), 1e-3);
        const ref = Math.max(Math.abs(vAlong), SLIP_SPEED_FLOOR);
        const stiffness = (peak * w.load * gripCurve(slide / ref / t.peakSlip, slideShare, t.falloff)) / slide;
        return Math.min(stiffness, stiffest);
      };

      const share = (w.front ? 1 - t.rearDrive : t.rearDrive) / 2;
      const wheelSpeed = Math.abs(w.spin * r);
      const pull = Math.min(t.driveForce * this.health.power, (t.power * 1000) / Math.max(wheelSpeed, 1));
      const cut = clamp((t.topSpeed - wheelSpeed) / 3, 0, 1) * (this.sinceShift < SHIFT_TIME ? SHIFT_POWER : 1);
      const clutch = handbrake ? 0 : 1;
      const wheelDrive = drive * pull * share * cut * clutch;

      // Implicit in spin: an explicit step is unstable here because the wheel is so light.
      const stiffness = stiffnessAt(w.spin);
      const spinUp = w.spin + (dt / WHEEL_INERTIA) * r * (wheelDrive + stiffness * vAlong);
      const spin = spinUp / (1 + (dt / WHEEL_INERTIA) * r * r * stiffness);

      const footBrake = (brake * (w.front ? t.brakeBias : 1 - t.brakeBias)) / 2;
      const handForce = handbrake && !w.front ? t.handbrake / 2 : 0;
      const rolling = w.load * surface.rolling;
      const brakeStep = ((footBrake + handForce + rolling) * r * dt) / (WHEEL_INERTIA + dt * r * r * stiffness);
      return { w, along, across, vAlong, vAcross, peak, stiffnessAt, spin: towards(spin, 0, brakeStep) };
    });

    const [fl, fr, rl, rr] = patches;
    if (fl && fr && rl && rr) {
      for (const [a, b, driven] of [[fl, fr, 1 - t.rearDrive], [rl, rr, t.rearDrive]] as const) {
        const mean = (a.spin + b.spin) / 2;
        const lock = t.diffLock * driven;
        a.spin += (mean - a.spin) * lock;
        b.spin += (mean - b.spin) * lock;
      }
    }

    for (const p of patches) {
      const { w } = p;
      w.spin = p.spin;
      w.angle += p.spin * dt;
      if (!w.grounded) continue;
      const slip = p.spin * r - p.vAlong;
      w.slide = Math.hypot(slip, p.vAcross);
      const stiffness = p.stiffnessAt(p.spin);
      w.tyreForce.copy(p.along).multiplyScalar(stiffness * slip).addScaledVector(p.across, -stiffness * p.vAcross);

      const lift = this.com.clone().sub(w.contact).dot(this.up) * (1 - t.bodyRoll);
      const point = w.contact.clone().addScaledVector(this.up, lift);
      this.push(w.tyreForce.clone().multiplyScalar(dt), point);
    }
  }

  /** True when the bodywork itself is resting on or scraping something. */
  private bodyTouches(): boolean {
    let touching = false;
    for (const part of this.shell) {
      this.world.contactPairsWith(part, (other) =>
        this.world.contactPair(part, other, (manifold) => {
          touching ||= manifold.numContacts() > 0;
        }),
      );
    }
    return touching;
  }

  private steerInAir(input: CarInput, dt: number): void {
    const t = this.tuning;
    const accel = new Vector3()
      .addScaledVector(this.right, -input.brake * t.airControl)
      .addScaledVector(this.up, -input.steer * t.airControl)
      .addScaledVector(this.spinRate, -t.airDamping)
      .addScaledVector(this.up.clone().cross(new Vector3(0, 1, 0)), t.airLevel);
    this.twist(accel, dt);
  }

  private velocityAt(point: Vector3): Vector3 {
    return this.spinRate.clone().cross(point.clone().sub(this.com)).add(this.vel);
  }

  private push(impulse: Vector3, at: Vector3): void {
    this.body.applyImpulseAtPoint(impulse, at, true);
  }

  /** Applies an angular acceleration given in world axes. */
  private twist(accel: Vector3, dt: number): void {
    const toBody = this.rot.clone().invert();
    const torque = accel.applyQuaternion(toBody).multiply(this.inertia).applyQuaternion(this.rot);
    this.body.applyTorqueImpulse(torque.multiplyScalar(dt), true);
  }
}
