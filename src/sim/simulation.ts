import RAPIER from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3 } from "three";
import { Car, type CarInput, IDLE } from "./car";
import type { CarSpec } from "./carSpecs";
import { isDoubleStack, type Level, type Piece, PROPS, type PropKind, type PropSpawn, SCATTER_SHAPES, type ScatterItem, type ScatterKind, type SurfaceMap } from "./level";
import { type CarSetup, setupTuning, STOCK } from "./parts";
import type { Conditions } from "./surfaces";
import type { Pose } from "./track/track";
import type { Tuning } from "./tuning";

/** The simulation always advances by this much, whatever the frame rate. */
export const STEP = 1 / 120;
/** Knocks smaller than this change of speed in one step are not reported, m/s. */
const MIN_IMPACT = 0.12;
/** Scenery further from the road than this gets no collider. */
const SCATTER_REACH = 48;

export interface Prop {
  readonly kind: PropKind;
  readonly body: RAPIER.RigidBody;
  readonly spawn: PropSpawn;
}

/** One physics step of a car hitting something. A crash usually spans several steps in a row. */
export interface Impact {
  readonly car: Car;
  readonly against: "car" | "prop" | "world";
  /** The other car, when `against` is "car". */
  readonly other: Car | null;
  /** The kind of prop or scenery it was. Null for cars, walls and the ground. */
  readonly thing: PropKind | ScatterKind | null;
  /** Speed the hit took off the car during this step, m/s. */
  readonly strength: number;
  /** Speed the car lost during this step to everything it hit together, m/s. */
  readonly change: number;
  readonly point: Vector3;
  /** Unit vector pushing the car away from what it hit. */
  readonly push: Vector3;
}

export interface CarEntry {
  readonly spec: CarSpec;
  /** Defaults to a stock car. */
  readonly setup?: CarSetup;
  /** Defaults to what the setup makes of the car. Kept by reference, so it can be edited live. */
  readonly tuning?: Tuning;
  /** Defaults to the level's spawn. */
  readonly pose?: Pose;
}

export const CLEAR_DAY: Conditions = { weather: "clear", time: "day" };

export class Simulation {
  readonly world: RAPIER.World;
  readonly cars: readonly Car[];
  readonly props: readonly Prop[];
  /** Hits from the latest step. Replaced every step. */
  impacts: readonly Impact[] = [];

  private readonly events = new RAPIER.EventQueue(true);
  private readonly carOf = new Map<number, Car>();
  private readonly propOf = new Map<number, PropKind>();
  private readonly scatterOf = new Map<number, ScatterKind>();
  /** How fast each car was going just before the latest step. */
  private readonly before = new Map<Car, Vector3>();

  /** `await RAPIER.init()` must have finished first. */
  constructor(
    readonly level: Level,
    entries: readonly CarEntry[],
    readonly conditions: Conditions = CLEAR_DAY,
  ) {
    const cars = entries.map(({ spec, setup = STOCK, tuning = setupTuning(spec, setup), pose = level.spawn }) => ({ spec, setup, tuning, pose }));
    this.world = new RAPIER.World({ x: 0, y: -(cars[0]?.tuning.gravity ?? 13), z: 0 });
    this.world.timestep = STEP;
    // Looks through every body and collider after each step for pieces of torn soft bodies. There are none here.
    this.world.mapNewSoftBodies = () => {};

    const surfaceOf = new Map<number, SurfaceMap>();
    for (const piece of level.pieces) {
      const collider = this.world.createCollider(shape(piece).setFriction(0.4));
      surfaceOf.set(collider.handle, piece.surface);
    }
    for (const item of level.scatter) this.addScatter(item, surfaceOf);
    this.props = level.props.map((spawn) => this.addProp(spawn));
    this.cars = cars.map(({ spec, setup, tuning, pose }) => {
      const car = new Car(this.world, surfaceOf, spec, setup, tuning, conditions.weather);
      for (const part of car.shell) {
        this.carOf.set(part.handle, car);
        part.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
        part.setContactForceEventThreshold((MIN_IMPACT * tuning.mass) / STEP);
      }
      car.place(pose.position, pose.heading);
      this.before.set(car, new Vector3());
      return car;
    });
    // Ray casts only see colliders once the world has stepped.
    this.world.step();
  }

  /** The car the player drives. */
  get player(): Car {
    const car = this.cars[0];
    if (!car) throw new Error("The simulation has no cars");
    return car;
  }

  /** `inputs[i]` drives `cars[i]`. Missing inputs idle. */
  step(inputs: readonly CarInput[]): void {
    this.cars.forEach((car, i) => car.step(inputs[i] ?? IDLE, STEP));
    for (const car of this.cars) this.before.get(car)?.copy(car.body.linvel());
    this.world.step(this.events);
    this.impacts = this.collectImpacts();
  }

  /** Call after changing the player's tuning values. */
  retune(): void {
    this.world.gravity = { x: 0, y: -this.player.tuning.gravity, z: 0 };
    for (const car of this.cars) car.applyMass();
  }

  /** Puts a car back on its wheels: at `pose`, or on whatever is directly below it. */
  recover(car: Car, pose?: Pose): void {
    if (pose) {
      car.place(pose.position, pose.heading);
      return;
    }
    const p = car.body.translation();
    const ray = new RAPIER.Ray({ x: p.x, y: p.y + 0.5, z: p.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, 100, false, RAPIER.QueryFilterFlags.ONLY_FIXED);
    const ground = hit ? ray.origin.y - hit.timeOfImpact : p.y;
    car.place(new Vector3(p.x, ground + 0.8, p.z), car.heading());
  }

  resetProps(): void {
    for (const { body, spawn } of this.props) {
      body.setTranslation(spawn.position, true);
      body.setRotation(spawn.rotation, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  /** Frees the physics world. The simulation can't be used afterwards. */
  dispose(): void {
    this.events.free();
    this.world.free();
  }

  private collectImpacts(): Impact[] {
    const out: Impact[] = [];
    this.events.drainContactForceEvents((event) => {
      const a = event.collider1();
      const b = event.collider2();
      const force = event.totalForceMagnitude();
      for (const [mine, theirs] of [[a, b], [b, a]] as const) {
        const car = this.carOf.get(mine);
        if (!car) continue;
        // Contact forces overstate long scrapes. No hit can cost more than the car's change of speed.
        const now = new Vector3().copy(car.body.linvel());
        const change = this.before.get(car)?.distanceTo(now) ?? 0;
        const strength = Math.min((force * STEP) / car.tuning.mass, change);
        if (strength < MIN_IMPACT) continue;
        const other = this.carOf.get(theirs) ?? null;
        const centre = new Vector3().copy(car.body.translation());
        const point = this.contactPoint(mine, theirs) ?? centre.clone();
        const direction = new Vector3().copy(event.maxForceDirection());
        // Rapier doesn't say which body the direction belongs to; it must push the car away.
        if (direction.dot(centre.sub(point)) < 0) direction.negate();
        const prop = this.propOf.get(theirs);
        const thing = prop ?? this.scatterOf.get(theirs) ?? null;
        out.push({ car, against: other ? "car" : prop ? "prop" : "world", other, thing, strength, change, point, push: direction });
      }
    });
    return out;
  }

  /** The middle of where two colliders touch. */
  private contactPoint(a: number, b: number): Vector3 | null {
    const sum = new Vector3();
    let count = 0;
    const first = this.world.getCollider(a);
    const second = this.world.getCollider(b);
    if (!first || !second) return null;
    this.world.contactPair(first, second, (manifold) => {
      for (let i = 0; i < manifold.numSolverContacts(); i++) {
        const p = manifold.solverContactPoint(i);
        if (!p) continue;
        sum.add(p);
        count++;
      }
    });
    return count > 0 ? sum.divideScalar(count) : null;
  }

  private addScatter(item: ScatterItem, surfaceOf: Map<number, SurfaceMap>): void {
    const { terrain } = this.level;
    if (terrain && terrain.distanceToRoad(item.position.x, item.position.z) > SCATTER_REACH) return;
    const size = SCATTER_SHAPES[item.kind];
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), item.yaw);
    const { x, y, z } = item.position;
    let desc: RAPIER.ColliderDesc;
    if ("half" in size) {
      const tall = size.half.y * (isDoubleStack(item) ? 2 : 1) * item.scale;
      desc = RAPIER.ColliderDesc.cuboid(size.half.x * item.scale, tall, size.half.z * item.scale).setTranslation(x, y + tall, z);
    } else {
      const tall = (size.height * item.scale) / 2;
      desc = RAPIER.ColliderDesc.cylinder(tall, size.radius * item.scale).setTranslation(x, y + tall, z);
    }
    const { handle } = this.world.createCollider(desc.setRotation(turn).setFriction(0.4));
    surfaceOf.set(handle, "concrete");
    this.scatterOf.set(handle, item.kind);
  }

  private addProp(spawn: PropSpawn): Prop {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.position.x, spawn.position.y, spawn.position.z)
        .setRotation(spawn.rotation)
        .setLinearDamping(0.15)
        .setAngularDamping(0.4),
    );
    this.propOf.set(this.world.createCollider(propShape(spawn.kind), body).handle, spawn.kind);
    return { kind: spawn.kind, body, spawn };
  }
}

function shape(piece: Piece): RAPIER.ColliderDesc {
  switch (piece.kind) {
    case "box":
      return RAPIER.ColliderDesc.cuboid(piece.half.x, piece.half.y, piece.half.z).setTranslation(
        piece.center.x,
        piece.center.y,
        piece.center.z,
      );
    case "solid":
      return RAPIER.ColliderDesc.trimesh(
        piece.solid.vertices,
        piece.solid.indices,
        RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
      );
    default: {
      const unknown: never = piece;
      throw new Error(`Unknown piece ${String(unknown)}`);
    }
  }
}

const PROP_FEEL: Record<PropKind, { friction: number; bounce: number }> = {
  tyre: { friction: 0.8, bounce: 0.4 },
  cone: { friction: 0.7, bounce: 0.3 },
  block: { friction: 0.5, bounce: 0.2 },
  barrel: { friction: 0.5, bounce: 0.3 },
  crate: { friction: 0.6, bounce: 0.15 },
  bale: { friction: 0.9, bounce: 0.05 },
};

function propShape(kind: PropKind): RAPIER.ColliderDesc {
  const size = PROPS[kind];
  const desc =
    "half" in size ? RAPIER.ColliderDesc.cuboid(size.half.x, size.half.y, size.half.z)
    : kind === "cone" ? RAPIER.ColliderDesc.cone(size.halfHeight, size.radius)
    : RAPIER.ColliderDesc.cylinder(size.halfHeight, size.radius);
  return desc.setMass(size.mass).setFriction(PROP_FEEL[kind].friction).setRestitution(PROP_FEEL[kind].bounce);
}
