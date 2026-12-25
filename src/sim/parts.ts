import { CAR, restingWheel } from "./car";
import { type CarSpec, tuningFor } from "./carSpecs";
import { KNOBS, parseTuning, type Tuning } from "./tuning";

/** One thing that can be bolted onto a car. The first of each kind is what the car comes with. */
export interface Part {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
  /** What it changes, given the numbers so far. */
  readonly tune: (t: Tuning) => Partial<Tuning>;
}

const nothing = () => ({});

/** How far a parked car sinks into its springs, m. */
const sag = (t: Tuning, springRate = t.springRate) => (t.mass * t.gravity) / 4 / springRate;

/** Other springs, with the body `lift` metres higher than before. */
function springs(t: Tuning, stiffer: number, lift: number): Pick<Tuning, "springRate" | "travel"> {
  const springRate = t.springRate * stiffer;
  return { springRate, travel: t.travel + lift - sag(t) + sag(t, springRate) };
}

/** The most the brakes can do on dry tarmac before a wheel locks, N, and the front share that needs. */
function brakingLimit(t: Tuning): { force: number; bias: number } {
  const height = CAR.wheelRadius + t.comHeight - restingWheel(t);
  const base = CAR.halfBase * 2;
  const tip = (height * t.bodyRoll) / base;
  const weight = t.mass * t.gravity;
  const front = weight * (0.5 + t.comForward / base);
  const force = (t.gripFront * front + t.gripRear * (weight - front)) / (1 - (t.gripFront - t.gripRear) * tip);
  return { force, bias: (t.gripFront * (front + force * tip)) / force };
}

/** Better brakes go part of the way to the limit. Cars that already lock their wheels gain a little bite and a better balance. */
function brakes(t: Tuning, share: number): Partial<Tuning> {
  const { force, bias } = brakingLimit(t);
  return { brakeForce: t.brakeForce + Math.max(force - t.brakeForce, t.brakeForce * 0.03) * share, brakeBias: bias };
}

/** A lighter car, with the pedal eased so that the same brakes don't lock its wheels. */
function lighter(t: Tuning, share: number): Partial<Tuning> {
  const mass = t.mass * share;
  return { mass, brakeForce: Math.min(t.brakeForce, brakingLimit({ ...t, mass }).force * 0.93) };
}

/** The most a car may lean when it is raised, and on slicks. Any more and the tall ones trip over their own tyres. */
const RAISED_LEAN = 0.4;
const SLICK_LEAN = 0.45;

/** Downforce for a car of average weight: less for a small car with its smaller wing. `cost` is top speed, m/s. */
function wings(t: Tuning, downforce: number, drag: number, cost: number): Partial<Tuning> {
  return { downforce: t.downforce + (downforce * t.mass) / KNOBS.mass.value, drag: t.drag + drag, topSpeed: t.topSpeed - cost };
}

/** Every part in the garage, by where it goes. Everything fits every car. */
export const PARTS = {
  engine: [
    { id: "stock", name: "Stock", blurb: "As it left the factory.", tune: nothing },
    { id: "street", name: "Street tune", blurb: "Intake, exhaust and a bold remap.", tune: (t) => ({ power: t.power * 1.14, driveForce: t.driveForce * 1.05, topSpeed: t.topSpeed + 2 }) },
    { id: "sport", name: "Sport build", blurb: "Forged insides and a bigger turbo.", tune: (t) => ({ power: t.power * 1.3, driveForce: t.driveForce * 1.1, topSpeed: t.topSpeed + 4.5 }) },
    { id: "race", name: "Race engine", blurb: "Loud, angry and rebuilt every Monday.", tune: (t) => ({ power: t.power * 1.5, driveForce: t.driveForce * 1.16, topSpeed: t.topSpeed + 7 }) },
  ],
  drivetrain: [
    { id: "stock", name: "Stock", blurb: "Drives the wheels it always did.", tune: nothing },
    { id: "locked", name: "Welded diff", blurb: "Driven wheels in lockstep. Slides on demand, for a few tenths a lap.", tune: (t) => ({ diffLock: 1, gripRear: t.gripRear * 0.97, driftLimit: t.driftLimit + 5, driftCarry: Math.min(1, t.driftCarry + 0.1) }) },
    { id: "rear", name: "Rear-wheel drive", blurb: "Front shafts in the bin. Changes nothing if there were none.", tune: () => ({ rearDrive: 1 }) },
    { id: "all", name: "All-wheel drive", blurb: "Pulls out of anything, gravel most of all.", tune: (t) => ({ rearDrive: 0.6, mass: t.mass + 45 }) },
  ],
  tyres: [
    { id: "street", name: "Street", blurb: "Fine everywhere, and the ones to have in the rain.", tune: nothing },
    { id: "slick", name: "Slicks", blurb: "Glue on dry tarmac. Hopeless on anything else.", tune: (t) => ({ brakeForce: t.brakeForce * 1.14, bodyRoll: Math.min(SLICK_LEAN, t.bodyRoll) }) },
    { id: "drift", name: "Drift", blurb: "Hard rears that let go early and smoke for miles. Slow, and worth it.", tune: (t) => ({ gripRear: t.gripRear * 0.94, slideRear: Math.min(0.95, t.slideRear + 0.05), peakSlip: t.peakSlip * 1.2, falloff: t.falloff * 0.6, driftLimit: t.driftLimit + 6, brakeForce: t.brakeForce * 0.93 }) },
    { id: "gravel", name: "Gravel", blurb: "Chunky blocks that dig into dirt, sand and grass.", tune: (t) => ({ brakeForce: t.brakeForce * 0.92 }) },
    { id: "studded", name: "Studded", blurb: "Spikes for snow and ice.", tune: (t) => ({ brakeForce: t.brakeForce * 0.88 }) },
  ],
  suspension: [
    { id: "stock", name: "Stock", blurb: "Soft enough for speed bumps.", tune: nothing },
    { id: "sport", name: "Lowered", blurb: "Shorter, stiffer springs.", tune: (t) => ({ ...springs(t, 1.25, -0.03), damping: t.damping * 1.22, antiRoll: t.antiRoll * 1.25, bodyRoll: t.bodyRoll * 0.88, gripFront: t.gripFront * 1.02, gripRear: t.gripRear * 1.02 }) },
    { id: "race", name: "Coilovers", blurb: "Flat through corners, harsh over kerbs.", tune: (t) => ({ ...springs(t, 1.6, -0.04), damping: t.damping * 1.5, antiRoll: t.antiRoll * 1.6, bodyRoll: t.bodyRoll * 0.72, gripFront: t.gripFront * 1.045, gripRear: t.gripRear * 1.045, steerRate: t.steerRate * 1.12 }) },
    { id: "rally", name: "Long travel", blurb: "Sits high and shrugs off jumps.", tune: (t) => ({ ...springs(t, 0.92, 0.075), damping: t.damping * 1.35, bodyRoll: Math.min(RAISED_LEAN, t.bodyRoll * 1.2), airLevel: t.airLevel * 1.5, gripFront: t.gripFront * 0.99, gripRear: t.gripRear * 0.99 }) },
  ],
  brakes: [
    { id: "stock", name: "Stock", blurb: "They work, eventually.", tune: nothing },
    { id: "sport", name: "Sport", blurb: "Bigger discs, better pads.", tune: (t) => brakes(t, 0.6) },
    { id: "race", name: "Race", blurb: "Brake late. Then later.", tune: (t) => brakes(t, 1) },
  ],
  aero: [
    { id: "none", name: "Stock", blurb: "Whatever the designer drew.", tune: nothing },
    { id: "street", name: "Lip kit", blurb: "Front lip, skirts and a small spoiler.", tune: (t) => wings(t, 0.8, 0.04, 0.5) },
    { id: "track", name: "Track wing", blurb: "Splitter, diffuser and a proper wing.", tune: (t) => wings(t, 1.9, 0.14, 2) },
    { id: "wild", name: "Time attack", blurb: "More wing than car.", tune: (t) => wings(t, 3.4, 0.32, 5) },
  ],
  weight: [
    { id: "stock", name: "Stock", blurb: "Seats, carpets, radio.", tune: nothing },
    { id: "light", name: "Lightened", blurb: "Goodbye rear seats.", tune: (t) => lighter(t, 0.93) },
    { id: "race", name: "Stripped", blurb: "One seat, a cage and carbon panels.", tune: (t) => lighter(t, 0.86) },
  ],
} as const satisfies Record<string, readonly Part[]>;

export type PartKind = keyof typeof PARTS;
export type PartId<K extends PartKind> = (typeof PARTS)[K][number]["id"];
export type TyreKind = PartId<"tyres">;

/** In the order they are shown. */
export const PART_KINDS = ["engine", "drivetrain", "tyres", "suspension", "brakes", "aero", "weight"] as const satisfies readonly PartKind[];

/** What is fitted to one car. */
export type CarSetup = { readonly [K in PartKind]: PartId<K> };

export const STOCK: CarSetup = { engine: "stock", drivetrain: "stock", tyres: "street", suspension: "stock", brakes: "stock", aero: "none", weight: "stock" };

export function partOf(setup: CarSetup, kind: PartKind): Part {
  return PARTS[kind].find((p) => p.id === setup[kind]) ?? PARTS[kind][0];
}

/** The brakes are matched to the car's weight and springs, and the tyres to its brakes. */
const FITTING_ORDER = ["weight", "suspension", "brakes", "tyres", "drivetrain", "engine", "aero"] as const satisfies readonly PartKind[];

/** The car's own numbers with every fitted part applied. */
export function setupTuning(spec: CarSpec, setup: CarSetup): Tuning {
  let tuning = tuningFor(spec);
  for (const kind of FITTING_ORDER) tuning = { ...tuning, ...partOf(setup, kind).tune(tuning) };
  return parseTuning(tuning);
}
