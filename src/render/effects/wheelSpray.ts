import { type PerspectiveCamera, Vector3 } from "three";
import type { Car, Wheel } from "../../sim/car";
import { clamp } from "../../sim/random";
import { leafCover, puddleDepth, SURFACES, type SurfaceName, type Weather } from "../../sim/surfaces";
import type { Flakes } from "./flakes";
import { jitter, type Puffs, type PuffStyle } from "./puffs";
import type { Streaks } from "./streaks";
import { FLAKES, PUFFS, STREAKS } from "./styles";

/** Cars further from the camera than this don't throw anything up. */
const REACH = 105;
/** Furthest apart two puffs of tyre smoke start, metres. */
const SMOKE_GAP = 1.8;
/** Share of its smoke a tyre loses per second once it grips again. It stops in wisps, not at once. */
const COOLING = 2.6;
/** A wheel that moved further than this in one frame was teleported. */
const TELEPORT = 6;

export interface Pools {
  readonly puffs: Puffs;
  readonly streaks: Streaks;
  readonly flakes: Flakes;
}

const EMISSIONS = ["cloud", "drops", "bits", "sheet", "leaves"] as const;
type Emission = (typeof EMISSIONS)[number];
interface WheelState {
  readonly last: Vector3;
  fresh: boolean;
  /** How hard the tyre is smoking, 0 to 1. */
  heat: number;
  /** Fractions of particles owed from earlier frames. */
  readonly owed: Record<Emission, number>;
}

const ramp = (v: number, from: number, to: number) => clamp((v - from) / (to - from), 0, 1);

/** Everything that comes off the tyres: smoke, dust, snow, water and leaves. */
export class WheelSpray {
  private readonly states = new Map<Car, readonly WheelState[]>();
  private readonly velocity = new Vector3();
  private readonly thrown = new Vector3();
  private readonly at = new Vector3();

  constructor(
    private readonly pools: Pools,
    private readonly weather: Weather,
    private readonly leafy: boolean,
    /** What dirt and sand turn into behind a car. */
    private readonly dust: Readonly<Record<"dust" | "sand", PuffStyle>>,
  ) {}

  update(car: Car, dt: number, camera: PerspectiveCamera): void {
    let states = this.states.get(car);
    if (!states) {
      states = car.wheels.map(() => ({ last: new Vector3(), fresh: true, heat: 0, owed: { cloud: 0, drops: 0, bits: 0, sheet: 0, leaves: 0 } }));
      this.states.set(car, states);
    }
    const near = car.active && car.wheels[0].contact.distanceToSquared(camera.position) < REACH ** 2;
    if (near) this.velocity.copy(car.body.linvel());
    for (let i = 0; i < car.wheels.length; i++) {
      const wheel = car.wheels[i];
      const state = states[i];
      if (!wheel || !state) continue;
      if (!near || !wheel.grounded) {
        state.fresh = true;
        state.heat = 0;
        continue;
      }
      if (state.fresh || state.last.distanceToSquared(wheel.contact) > TELEPORT ** 2) state.last.copy(wheel.contact);
      state.fresh = false;
      this.throwUp(car, wheel, state, dt);
      if (this.leafy) this.kickLeaves(car, wheel, state, dt);
      state.last.copy(wheel.contact);
    }
  }

  lift(car: Car): void {
    this.states.delete(car);
  }

  private throwUp(car: Car, wheel: Wheel, state: WheelState, dt: number): void {
    const { streaks, flakes } = this.pools;
    const { slide, contact } = wheel;
    const rolling = wheel.front ? 0 : ramp(car.speed, 6, 32);
    const footing = footingOf(wheel.surface, this.weather);
    switch (footing) {
      case "smoke": {
        const amount = Math.max(ramp(slide, 3.2, 14), state.heat - COOLING * dt);
        state.heat = amount;
        if (amount <= 0) return;
        const steady = 5 + 13 * amount;
        const rate = Math.max(steady, car.speed / SMOKE_GAP);
        // More puffs than usual share the same smoke.
        this.cloud(PUFFS.smoke, car, wheel, state, rate, 0.24, 0.2, (0.35 + 0.65 * amount) * Math.min(1, amount * 8) * Math.sqrt(steady / rate), dt);
        return;
      }
      case "dust":
      case "sand": {
        const amount = Math.max(ramp(car.speed, 3, 20) * (wheel.front ? 0.15 : 0.7), ramp(slide, 2, 12));
        this.cloud(this.dust[footing], car, wheel, state, 20 * amount, 0.2, 0.3, 0.4 + 0.6 * amount, dt);
        for (let n = this.count(state, "bits", 40 * ramp(slide, 2, 12) + 8 * rolling, dt); n > 0; n--) {
          this.carry(state, wheel, 0.45, 2);
          streaks.emit(STREAKS.grit, this.at, this.thrown, contact.y);
        }
        return;
      }
      case "turf": {
        const amount = Math.max(rolling * 0.4, ramp(slide, 2, 12));
        this.cloud(PUFFS.turf, car, wheel, state, 16 * amount, 0.25, 0.3, 0.4 + 0.6 * amount, dt);
        for (let n = this.count(state, "bits", 26 * amount, dt); n > 0; n--) {
          this.carry(state, wheel, 0.45, 2.2);
          flakes.emit(FLAKES.clod, this.at, this.thrown, contact.y);
        }
        return;
      }
      case "snow": {
        const amount = Math.max(rolling * 0.5, ramp(slide, 1.5, 11));
        this.cloud(PUFFS.snow, car, wheel, state, 22 * amount, 0.34, 0.9 + 1.3 * amount, 0.35 + 0.65 * amount, dt);
        // A rooster tail of powder, close to the ground.
        for (let n = this.count(state, "drops", 60 * amount, dt); n > 0; n--) {
          this.carry(state, wheel, 0.4, 1 + 2.4 * amount);
          streaks.emit(STREAKS.powder, this.at, this.thrown, contact.y);
        }
        for (let n = this.count(state, "bits", 30 * ramp(slide, 2, 10), dt); n > 0; n--) {
          this.carry(state, wheel, 0.5, 2);
          flakes.emit(FLAKES.snowball, this.at, this.thrown, contact.y);
        }
        return;
      }
      case "water": {
        const depth = wheel.surface === "ford" ? 1 : puddleDepth(contact.x, contact.z, wheel.normal.y);
        const amount = Math.max(ramp(car.speed, 5, 28) * (wheel.front ? 0.35 : 1), ramp(slide, 3, 14)) * (0.45 + 0.75 * depth);
        for (let n = this.count(state, "drops", 130 * amount, dt); n > 0; n--) {
          this.carry(state, wheel, 0.42, 1.4 + 2.6 * depth);
          streaks.emit(STREAKS.drop, this.at, this.thrown, contact.y);
        }
        this.throwSheet(car, wheel, state, depth, dt);
        this.cloud(PUFFS.mist, car, wheel, state, 22 * amount, 0.3, 0.5, 0.4 + 0.6 * amount, dt);
        return;
      }
      case "none":
        return;
      default: {
        const unknown: never = footing;
        throw new Error(`Unknown footing ${String(unknown)}`);
      }
    }
  }

  /** Water that a tyre cutting into a puddle pushes out to both sides in a flat arc. */
  private throwSheet(car: Car, wheel: Wheel, state: WheelState, depth: number, dt: number): void {
    const force = ramp(depth, 0.1, 0.5) * ramp(car.speed, 9, 28);
    const { velocity, thrown } = this;
    const flat = Math.hypot(velocity.x, velocity.z);
    if (flat < 1) return;
    for (let n = this.count(state, "sheet", 85 * force, dt); n > 0; n--) {
      this.carry(state, wheel, 0.5, 2.2 + 1.6 * force);
      const sideways = (Math.random() < 0.5 ? -1 : 1) * (2.5 + 4.5 * force * Math.random());
      thrown.x += (velocity.z / flat) * sideways;
      thrown.z -= (velocity.x / flat) * sideways;
      this.pools.streaks.emit(STREAKS.drop, this.at, thrown, wheel.contact.y);
      if (n % 5 === 0) this.pools.puffs.emit(PUFFS.foam, this.at, thrown, wheel.contact.y, 0.5 * force);
    }
  }

  /** Soft puffs at `rate` per second, each long enough to reach the next one. */
  private cloud(style: PuffStyle, car: Car, wheel: Wheel, state: WheelState, rate: number, share: number, lift: number, strength: number, dt: number): void {
    const stretch = Math.min(2, (0.7 * car.speed) / Math.max(rate, 1));
    for (let n = this.count(state, "cloud", rate, dt); n > 0; n--) {
      this.carry(state, wheel, share, lift, 0.25);
      this.pools.puffs.emit(style, this.at, this.thrown, wheel.contact.y, strength, style.tint, stretch);
    }
  }

  private kickLeaves(car: Car, wheel: Wheel, state: WheelState, dt: number): void {
    const { contact } = wheel;
    const beside = wheel.surface === "kerb" || wheel.surface === "grass" ? 0.55 : 0;
    const lying = Math.max(beside, leafCover(contact.x, contact.z));
    const rate = lying * ramp(car.speed, 5, 20) * (this.weather === "rain" ? 26 : 60);
    for (let n = this.count(state, "leaves", rate, dt); n > 0; n--) {
      this.carry(state, wheel, 0.5, 2.4);
      this.at.x += jitter(0.9);
      this.at.z += jitter(0.9);
      this.pools.flakes.emit(FLAKES.leaf, this.at, this.thrown, contact.y);
    }
  }

  /** How many particles are due this frame at `rate` per second. */
  private count(state: WheelState, kind: Emission, rate: number, dt: number): number {
    const due = rate > 0 ? state.owed[kind] + rate * dt : 0;
    const whole = Math.floor(due);
    state.owed[kind] = due - whole;
    return whole;
  }

  /** Picks a spot the wheel passed over this frame, and a speed that is `share` of the car's, give or take `spread`, plus `lift` upwards. */
  private carry(state: WheelState, wheel: Wheel, share: number, lift: number, spread = 0.7): void {
    this.at.lerpVectors(state.last, wheel.contact, Math.random()).addScaledVector(wheel.normal, 0.12);
    this.at.x += jitter(0.14);
    this.at.z += jitter(0.14);
    this.thrown.copy(this.velocity).multiplyScalar(share * (0.95 + (Math.random() - 0.5) * spread));
    this.thrown.y += lift * (0.5 + Math.random());
  }
}

type Footing = "smoke" | "dust" | "sand" | "turf" | "snow" | "water" | "none";

function footingOf(surface: SurfaceName, weather: Weather): Footing {
  if (surface === "ford") return "water";
  const { marks } = SURFACES[surface];
  if (marks === "none") return "none";
  if (marks === "snow" || weather === "snow") return "snow";
  if (weather === "rain") return marks === "rubber" ? "water" : "turf";
  if (marks === "rubber") return "smoke";
  return surface === "dirt" ? "dust" : surface === "sand" ? "sand" : "turf";
}
