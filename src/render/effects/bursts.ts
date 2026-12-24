import { Color, Quaternion, Vector3 } from "three";
import { type Struck, struckBy } from "../../audio/struck";
import type { DamageState } from "../../game/contracts";
import type { Car } from "../../sim/car";
import { type Level, waterAt } from "../../sim/level";
import { clamp } from "../../sim/random";
import type { Impact } from "../../sim/simulation";
import type { FlakeStyle } from "./flakes";
import { jitter } from "./puffs";
import { FLAKES, PUFFS, STREAKS } from "./styles";
import type { Pools } from "./wheelSpray";

/** Where the engine is, in car space. */
const BONNET = new Vector3(0, 0.42, -1.35);
const SMOKES_FROM = 0.55;
/** Most sparks and splinters started in one frame, however many cars pile up. */
const FRAME_LIMIT = 90;

const BITS: Record<Struck, FlakeStyle | null> = {
  car: FLAKES.shard, concrete: FLAKES.concrete, container: null, tyre: FLAKES.rubber, plastic: FLAKES.plastic, wood: FLAKES.splinter, straw: FLAKES.straw,
};
const SPARKING: Record<Struck, boolean> = { car: true, concrete: true, container: true, tyre: false, plastic: false, wood: false, straw: false };

/** Crashes, splashes, landings, and cars that are falling apart. */
export class Bursts {
  private readonly at = new Vector3();
  private readonly velocity = new Vector3();
  private readonly turn = new Quaternion();
  private readonly tint = new Color();
  private readonly paint = new Map<Car, Color>();
  private readonly owed = new Map<Car, number>();
  private left = FRAME_LIMIT;

  constructor(private readonly pools: Pools, private readonly level: Level) {}

  /** Starts a new frame's allowance. */
  update(): void {
    this.left = FRAME_LIMIT;
  }

  impact(impact: Impact): void {
    const { car, point, push, strength } = impact;
    if (this.left <= 0) return;
    const struck = struckBy(impact);
    this.velocity.copy(car.body.linvel());
    // Speed along the thing that was hit is what throws sparks. Leaning on it does nothing.
    this.velocity.addScaledVector(push, -this.velocity.dot(push));
    const rubbing = clamp(this.velocity.length() / 8, 0, 1);
    const force = strength * Math.max(rubbing, clamp(strength - 0.5, 0, 1));
    const ground = car.wheels[0].contact.y;
    this.velocity.multiplyScalar(0.6).addScaledVector(push, 1.2 + Math.min(5, strength));
    this.velocity.y += 1.2 + Math.min(3, strength * 0.6);

    if (SPARKING[struck]) {
      for (let n = this.some(force * 5, 34); n > 0; n--) {
        this.spread(point, 0.25);
        this.pools.streaks.emit(STREAKS.spark, this.at, this.velocity, ground);
      }
    }
    const bits = BITS[struck];
    if (bits) {
      for (let n = this.some((strength - 0.8) * 3, 18); n > 0; n--) {
        this.spread(point, 0.3);
        const painted = struck === "car" && Math.random() < 0.5;
        this.pools.flakes.emit(bits, this.at, this.velocity, ground, painted ? this.paintOf(car) : undefined);
      }
    }
    if (struck === "wood" && impact.against === "world" && strength > 1.5) this.shakeTree(point, ground);
  }

  splash(car: Car): void {
    const { x, y, z } = car.body.translation();
    const surface = waterAt(this.level, x, z) ?? y;
    const speed = clamp(car.speed / 15, 0.5, 1.4);
    for (let n = 0; n < 130; n++) {
      const angle = Math.random() * Math.PI * 2;
      const out = Math.random();
      this.at.set(x + Math.cos(angle) * (0.6 + out * 1.2), surface + 0.05, z + Math.sin(angle) * (0.6 + out * 1.6));
      this.velocity.set(Math.cos(angle) * 3.4, 4 + Math.random() * 5.5, Math.sin(angle) * 3.4).multiplyScalar(speed);
      this.pools.streaks.emit(STREAKS.splash, this.at, this.velocity, surface);
    }
    for (let n = 0; n < 26; n++) {
      this.at.set(x + jitter(1.4), surface + 0.1, z + jitter(1.8));
      this.velocity.set(jitter(2), 1.5 + Math.random() * 3, jitter(2));
      this.pools.puffs.emit(PUFFS.foam, this.at, this.velocity, surface, 1);
    }
  }

  landed(car: Car, airTime: number): void {
    const strength = clamp(airTime / 1.2, 0, 1);
    if (strength < 0.15) return;
    for (const wheel of car.wheels) {
      for (let n = 0; n < Math.round(3 + strength * 7); n++) {
        const angle = Math.random() * Math.PI * 2;
        this.at.copy(wheel.contact).setY(wheel.contact.y + 0.1);
        this.velocity.set(Math.cos(angle) * 3, 0.4, Math.sin(angle) * 3);
        this.pools.puffs.emit(PUFFS.smoke, this.at, this.velocity, wheel.contact.y, 0.2 + 0.4 * strength);
      }
    }
  }

  partLost(car: Car): void {
    this.scatter(car, 14, 3);
  }

  wrecked(car: Car): void {
    this.inCar(car, BONNET);
    const ground = car.wheels[0].contact.y;
    const { x, z } = car.body.linvel();
    const flung = (spread: number, up: number) => this.velocity.set(x * 0.5 + jitter(spread), up, z * 0.5 + jitter(spread));
    for (let n = 0; n < 16; n++) this.pools.puffs.emit(PUFFS.fireball, this.at, flung(2, 2), ground, 1);
    for (let n = 0; n < 14; n++) this.pools.puffs.emit(PUFFS.soot, this.at, flung(3, 2.5), ground, 1);
    for (let n = 0; n < 45; n++) this.pools.streaks.emit(STREAKS.spark, this.at, flung(7, 3 + Math.random() * 6), ground);
    this.scatter(car, 30, 5);
  }

  /** Smoke from under the bonnet of a badly damaged car, and flames once it is wrecked. */
  burn(car: Car, damage: DamageState, dt: number): void {
    if (damage.total <= SMOKES_FROM && !damage.wrecked) return;
    const bad = clamp((damage.total - SMOKES_FROM) / (1 - SMOKES_FROM), 0, 1);
    const due = (this.owed.get(car) ?? 0) + dt * (9 + 13 * bad);
    const whole = Math.floor(due);
    this.owed.set(car, due - whole);
    if (whole === 0) return;
    const ground = car.wheels[0].contact.y;
    this.inCar(car, BONNET);
    const { x, y, z } = this.at;
    this.velocity.copy(car.body.linvel()).multiplyScalar(0.55);
    // Pale steam first, black smoke later.
    this.tint.copy(PUFFS.steam.tint).multiplyScalar(0.7).lerp(PUFFS.soot.tint, bad ** 0.6);
    for (let n = 0; n < whole; n++) {
      this.at.set(x + jitter(0.35), y, z + jitter(0.35));
      this.pools.puffs.emit(bad > 0.4 ? PUFFS.soot : PUFFS.steam, this.at, this.velocity, ground, 0.55 + 0.45 * bad, this.tint);
      if (!damage.wrecked) continue;
      this.pools.puffs.emit(PUFFS.flame, this.at, this.velocity, ground, 1);
      this.at.x += jitter(0.3);
      this.pools.puffs.emit(PUFFS.flame, this.at, this.velocity, ground, 1);
    }
  }

  private scatter(car: Car, count: number, speed: number): void {
    const { x, y, z } = car.body.translation();
    const ground = car.wheels[0].contact.y;
    for (let n = 0; n < count; n++) {
      this.at.set(x + jitter(0.9), y + 0.3, z + jitter(1.4));
      this.velocity.copy(car.body.linvel()).multiplyScalar(0.6);
      this.velocity.x += jitter(speed);
      this.velocity.y += Math.random() * speed;
      this.velocity.z += jitter(speed);
      this.pools.flakes.emit(FLAKES.shard, this.at, this.velocity, ground, n % 2 === 0 ? this.paintOf(car) : undefined);
    }
  }

  /** What falls out of a tree when a car runs into it. */
  private shakeTree(point: Vector3, ground: number): void {
    const { theme } = this.level;
    if (theme !== "autumn" && theme !== "alpine") return;
    for (let n = this.some(40, 40); n > 0; n--) {
      this.at.set(point.x + jitter(2.2), ground + 2.5 + Math.random() * 2.5, point.z + jitter(2.2));
      this.velocity.set(0, 0, 0);
      if (theme === "autumn") this.pools.flakes.emit(FLAKES.leaf, this.at, this.velocity, ground);
      else if (n % 3 === 0) this.pools.puffs.emit(PUFFS.snow, this.at, this.velocity.setY(-4), ground, 0.8);
      else this.pools.flakes.emit(FLAKES.snowball, this.at, this.velocity, ground);
    }
  }

  /** A whole number that averages out to `wanted`, within this frame's allowance. */
  private some(wanted: number, most: number): number {
    const n = Math.min(most, this.left, Math.floor(Math.max(0, wanted) + Math.random()));
    this.left -= n;
    return n;
  }

  private spread(point: Vector3, size: number): void {
    this.at.set(point.x + jitter(size), point.y + jitter(size * 0.5), point.z + jitter(size));
  }

  private inCar(car: Car, spot: Vector3): void {
    this.at.copy(spot).applyQuaternion(this.turn.copy(car.body.rotation())).add(car.body.translation());
  }

  private paintOf(car: Car): Color {
    let colour = this.paint.get(car);
    if (!colour) {
      colour = new Color(car.spec.colour);
      this.paint.set(car, colour);
    }
    return colour;
  }
}
