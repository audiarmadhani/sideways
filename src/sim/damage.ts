import RAPIER from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3 } from "three";
import { CAR_PARTS, type CarPart, type DamageState, type GameEvent } from "../game/contracts";
import type { Car } from "./car";
import { clamp } from "./random";
import type { Impact, Simulation } from "./simulation";

const ZONES = ["front", "rear", "left", "right"] as const;
type Zone = (typeof ZONES)[number];

/** Losing this much speed in one blow costs nothing, m/s. Walls line every track, so brushes are free. */
const FREE_BLOW = 3.5;
/** A head-on crash into a wall at 80 km/h loses this much speed, m/s, and costs `BIG_COST` of the car. */
const BIG_BLOW = 22.5;
const BIG_COST = 0.14;
/** A zone suffers more than the car as a whole, so one battered end shows before the car is finished. */
const ZONE_SHARE = 1.6;
/** Landing on the wheels or roof is softer than a crash. */
const VERTICAL_SHARE = 0.35;
/** How long the steps of one crash keep adding up, seconds. */
const BLOW_FADE = 0.08;

const MIN_REPORT = 0.4;
const REPORT_GAP = 0.12;
/** A follow-up this many times harder than the last report is a new hit, not an echo. */
const NEW_HIT = 1.5;

const PART_RULES: Record<CarPart, { zone: Zone; level: number; blow: number; at: Vector3; half: Vector3 }> = {
  frontBumper: { zone: "front", level: 0.28, blow: 8, at: new Vector3(0, -0.05, -2), half: new Vector3(0.8, 0.13, 0.12) },
  bonnet: { zone: "front", level: 0.6, blow: 9, at: new Vector3(0, 0.38, -1.35), half: new Vector3(0.66, 0.04, 0.5) },
  rearBumper: { zone: "rear", level: 0.24, blow: 6, at: new Vector3(0, -0.05, 2), half: new Vector3(0.8, 0.13, 0.12) },
  spoiler: { zone: "rear", level: 0.45, blow: 7, at: new Vector3(0, 0.62, 1.85), half: new Vector3(0.66, 0.06, 0.16) },
  leftDoor: { zone: "left", level: 0.26, blow: 6, at: new Vector3(-0.88, 0.2, 0.1), half: new Vector3(0.05, 0.32, 0.5) },
  rightDoor: { zone: "right", level: 0.26, blow: 6, at: new Vector3(0.88, 0.2, 0.1), half: new Vector3(0.05, 0.32, 0.5) },
};
const PART_MASS = 6;
const MAX_DEBRIS = 18;
/** A loose part ignores cars this long, so it doesn't fight the body it just came off. */
const CLEAR_TIME = 0.4;
const FALLEN = -30;

/** Collision groups: membership in the high half, what it collides with in the low half. */
const CAR_BIT = 0x0002;
const EVERYTHING = 0xffff;
const CAR_GROUPS = (CAR_BIT << 16) | EVERYTHING;
const DEBRIS_CLEAR_OF_CARS = (0x0001 << 16) | (EVERYTHING & ~CAR_BIT);
const DEBRIS_GROUPS = (0x0001 << 16) | EVERYTHING;

/** A car that may not touch other cars still stands on the road and hits walls. */
export function letTouch(car: Car, on: boolean): void {
  for (const collider of car.shell) collider.setCollisionGroups(on ? CAR_GROUPS : (CAR_BIT << 16) | (EVERYTHING & ~CAR_BIT));
}

export interface Debris {
  readonly car: Car;
  readonly part: CarPart;
  readonly body: RAPIER.RigidBody;
}
type LiveDebris = Debris & { readonly collider: RAPIER.Collider; age: number };

interface Wear {
  total: number;
  readonly zones: Record<Zone, number>;
  readonly lost: Set<CarPart>;
  wrecked: boolean;
}

interface CarRecord {
  readonly car: Car;
  readonly wear: Wear;
  /** Speed lost lately in each direction, m/s. */
  readonly blow: Record<Zone, number>;
  sinceReport: number;
  reported: number;
}

/** Turns crashes into worn-out cars and loose parts. Call `afterStep` once per physics step. */
export class DamageModel {
  private readonly records = new Map<Car, CarRecord>();
  private readonly loose: LiveDebris[] = [];

  /** With `enabled` false, hits are still reported but nothing wears. */
  constructor(
    private readonly sim: Simulation,
    private readonly enabled: boolean,
    /** Cars driven in another browser make noise and get dented here, but only their driver counts the damage. */
    private readonly counts: (car: Car) => boolean = () => true,
  ) {
    for (const car of sim.cars) {
      for (const collider of car.shell) collider.setCollisionGroups(CAR_GROUPS);
      this.records.set(car, {
        car,
        wear: { total: 0, zones: zeros(), lost: new Set(), wrecked: false },
        blow: zeros(),
        sinceReport: REPORT_GAP,
        reported: 0,
      });
    }
  }

  get debris(): readonly Debris[] {
    return this.loose;
  }

  /** The live state: the same object every time, changing as the car does. */
  state(car: Car): DamageState {
    return this.record(car).wear;
  }

  /** At most one impact per car and moment. In a crash between two cars, each gets its own. */
  afterStep(dt: number): GameEvent[] {
    const events: GameEvent[] = [];
    const fade = Math.exp(-dt / BLOW_FADE);
    for (const record of this.records.values()) {
      record.sinceReport += dt;
      for (const zone of ZONES) record.blow[zone] *= fade;
      const impacts = this.sim.impacts.filter((impact) => impact.car === record.car);
      const hardest = impacts.reduce<Impact | null>((most, impact) => (impact.strength > (most?.strength ?? 0) ? impact : most), null);
      // Wedged between two things, a car can get the whole loss of speed reported by both. It only pays for it once.
      const share = Math.min(1, (hardest?.change ?? 0) / impacts.reduce((sum, impact) => sum + impact.strength, 0));
      for (const impact of impacts) {
        if (this.enabled && !record.wear.wrecked && this.counts(record.car)) this.wearDown(record, impact, impact.strength * share, events);
      }
      if (hardest && this.worthReporting(record, hardest.strength)) events.push({ kind: "impact", impact: hardest });
    }
    this.ageDebris(dt);
    return events;
  }

  /** Mends `share` of the damage. Lost parts only come back with a full repair. */
  repair(car: Car, share = 1): void {
    const { wear, blow } = this.record(car);
    const left = 1 - clamp(share, 0, 1);
    wear.total *= left;
    for (const zone of ZONES) {
      wear.zones[zone] *= left;
      blow[zone] = 0;
    }
    if (left === 0) {
      wear.lost.clear();
      for (const item of this.loose.filter((d) => d.car === car)) this.discard(item);
    }
    wear.wrecked = false;
    this.applyWear(car, wear);
  }

  /** Takes over the damage another car's driver has counted. Returns true if the car is as new again. */
  impose(car: Car, { total, zones, lost, wrecked }: DamageState): { readonly renewed: boolean; readonly events: GameEvent[] } {
    const { wear } = this.record(car);
    // Damage only goes down when a car is as new. It may have had another knock before we heard of it.
    // What we counted ourselves, before someone else took the car over, is not rounded like the news is.
    const renewed = total < wear.total - 0.01;
    if (renewed) this.repair(car);
    const events: GameEvent[] = [];
    if (wrecked && !wear.wrecked) events.push({ kind: "wrecked", car });
    wear.total = total;
    wear.wrecked = wrecked;
    Object.assign(wear.zones, zones);
    for (const part of CAR_PARTS) {
      if (!lost.has(part) || wear.lost.has(part)) continue;
      wear.lost.add(part);
      this.breakOff(car, part, new Vector3());
      events.push({ kind: "partLost", car, part });
    }
    this.applyWear(car, wear);
    return { renewed, events };
  }

  dispose(): void {
    for (const item of [...this.loose]) this.discard(item);
    this.records.clear();
  }

  private record(car: Car): CarRecord {
    const found = this.records.get(car);
    if (!found) throw new Error("This car is not part of the simulation");
    return found;
  }

  private wearDown(record: CarRecord, impact: Impact, strength: number, events: GameEvent[]): void {
    const { car, wear, blow } = record;
    const shares = zoneShares(impact);
    for (const zone of ZONES) {
      const added = strength * shares[zone];
      if (added === 0) continue;
      const before = blow[zone];
      blow[zone] += added;
      const cost = (costOf(blow[zone]) - costOf(before)) / car.spec.toughness;
      wear.zones[zone] = Math.min(1, wear.zones[zone] + cost * ZONE_SHARE);
      wear.total = Math.min(1, wear.total + cost);
    }
    for (const part of CAR_PARTS) {
      const rule = PART_RULES[part];
      if (wear.lost.has(part) || wear.zones[rule.zone] < rule.level || blow[rule.zone] < rule.blow) continue;
      wear.lost.add(part);
      this.breakOff(car, part, impact.push);
      events.push({ kind: "partLost", car, part });
      // One part per blow: the rest of the crash has to start building up again.
      blow[rule.zone] = 0;
    }
    if (wear.total >= 1) {
      wear.wrecked = true;
      events.push({ kind: "wrecked", car });
    }
    this.applyWear(car, wear);
  }

  private applyWear(car: Car, { total, zones, wrecked }: Wear): void {
    car.health.power = wrecked ? 0 : 1 - 0.45 * zones.front;
    car.health.pull = 3 * (zones.right - zones.left);
    car.health.grip = 1 - 0.12 * clamp((total - 0.5) / 0.5, 0, 1);
  }

  private worthReporting(record: CarRecord, strength: number): boolean {
    if (strength < MIN_REPORT) return false;
    if (record.sinceReport < REPORT_GAP && strength < record.reported * NEW_HIT) return false;
    record.sinceReport = 0;
    record.reported = strength;
    return true;
  }

  private breakOff(car: Car, part: CarPart, push: Vector3): void {
    const { at, half } = PART_RULES[part];
    const { world } = this.sim;
    const rotation = new Quaternion().copy(car.body.rotation());
    const offset = at.clone().applyQuaternion(rotation);
    const outwards = offset.clone().setY(0).normalize();
    // The car's speed at that corner, plus a kick away from the bodywork.
    const velocity = new Vector3()
      .copy(car.body.angvel())
      .cross(offset)
      .add(new Vector3().copy(car.body.linvel()))
      .addScaledVector(outwards, 1.2)
      .addScaledVector(push, 1.5);
    velocity.y += 3 + Math.random() * 1.5;
    const spin = () => (Math.random() - 0.5) * 9;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(...offset.add(new Vector3().copy(car.body.translation())).toArray())
        .setRotation(rotation)
        .setLinvel(...velocity.toArray())
        .setAngvel({ x: spin(), y: spin(), z: spin() })
        .setLinearDamping(0.2)
        .setAngularDamping(0.8)
        .setCcdEnabled(true)
        // Cars shove loose parts about, but a part can never move a car.
        .setDominanceGroup(-1),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
        .setMass(PART_MASS)
        .setFriction(0.5)
        .setRestitution(0.25)
        .setCollisionGroups(DEBRIS_CLEAR_OF_CARS),
      body,
    );
    this.loose.push({ car, part, body, collider, age: 0 });
    const oldest = this.loose[0];
    if (this.loose.length > MAX_DEBRIS && oldest) this.discard(oldest);
  }

  private ageDebris(dt: number): void {
    for (const item of [...this.loose]) {
      const before = item.age;
      item.age += dt;
      if (before < CLEAR_TIME && item.age >= CLEAR_TIME) item.collider.setCollisionGroups(DEBRIS_GROUPS);
      if (item.body.translation().y < FALLEN) this.discard(item);
    }
  }

  private discard(item: LiveDebris): void {
    this.sim.world.removeRigidBody(item.body);
    this.loose.splice(this.loose.indexOf(item), 1);
  }
}

const zeros = (): Record<Zone, number> => ({ front: 0, rear: 0, left: 0, right: 0 });

/** Share of the car used up by one blow. */
function costOf(blow: number): number {
  return BIG_COST * (Math.max(0, blow - FREE_BLOW) / (BIG_BLOW - FREE_BLOW)) ** 1.5;
}

/** Splits a hit over the zones by the direction it pushes. A corner hit hurts both sides of the corner. */
function zoneShares({ car, point, push }: Impact): Record<Zone, number> {
  const toCar = new Quaternion().copy(car.body.rotation()).invert();
  const p = push.clone().applyQuaternion(toCar);
  const shares = zeros();
  shares[p.z > 0 ? "front" : "rear"] = p.z * p.z;
  shares[p.x > 0 ? "left" : "right"] = p.x * p.x;
  // Landings push up or down, so where they hit is the only clue to which end took it.
  const local = point.clone().sub(new Vector3().copy(car.body.translation())).applyQuaternion(toCar);
  shares[local.z < 0 ? "front" : "rear"] += p.y * p.y * VERTICAL_SHARE;
  return shares;
}
