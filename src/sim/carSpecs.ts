import { defaultTuning, type Tuning } from "./tuning";

export const BODY_STYLES = ["hatch", "coupe", "muscle", "van", "roadster", "sedan",
  "touge", "ronin", "kitsune", "shogun", "hayate", "veloce", "toro", "elfer", "nova", "vierrad", "strada", "bahn", "pip"] as const;
export type BodyStyle = (typeof BODY_STYLES)[number];

/** How the menu sorts the cars. */
export const CAR_GROUPS = ["originals", "japanese", "exotics", "rally"] as const;
export type CarGroup = (typeof CAR_GROUPS)[number];

export interface CarSpec {
  readonly id: string;
  readonly name: string;
  readonly group: CarGroup;
  readonly blurb: string;
  readonly body: BodyStyle;
  /** Default paint, as a CSS hex colour. */
  readonly colour: string;
  /** Changes from the default tuning. */
  readonly tuning: Partial<Tuning>;
  /** Hits this many times harder to dent and wreck. */
  readonly toughness: number;
}

export const CAR_SPECS = [
  {
    id: "pocket", name: "Pocket GT", group: "originals", body: "hatch", colour: "#e8492e", toughness: 1, tuning: {},
    blurb: "Rear-driven hot hatch. Slides when asked, forgives when not.",
  },
  {
    id: "sabre", name: "Sabre", group: "originals", body: "coupe", colour: "#2f7de1", toughness: 0.95,
    tuning: { power: 310, driveForce: 19000, mass: 1220, gripFront: 2, gripRear: 1.54, driftLimit: 50, steerLow: 44, counterSteer: 0.82, brakeForce: 25000, topSpeed: 56 },
    blurb: "Built to go sideways. Long, wide, smoky slides.",
  },
  {
    id: "bruiser", name: "Bruiser", group: "originals", body: "muscle", colour: "#f2b01e", toughness: 1.25,
    tuning: { power: 410, driveForce: 23000, mass: 1520, gripRear: 1.52, slideRear: 0.82, topSpeed: 60, springRate: 56000, bodyRoll: 0.55, brakeForce: 29000 },
    blurb: "All engine. Fastest on a straight, busiest in a corner.",
  },
  {
    id: "wasp", name: "Wasp", group: "originals", body: "roadster", colour: "#33c26b", toughness: 0.75,
    tuning: { power: 205, driveForce: 12500, mass: 780, gripFront: 2.1, gripRear: 1.8, springRate: 36000, damping: 3000, antiRoll: 11000, topSpeed: 50, steerRate: 330, brakeForce: 17500 },
    blurb: "Tiny, light and glued down. Hates being hit.",
  },
  {
    id: "breadbox", name: "Breadbox", group: "originals", body: "van", colour: "#f4efe2", toughness: 1.6,
    tuning: { power: 250, driveForce: 22000, mass: 1750, gripFront: 1.82, gripRear: 1.52, comHeight: 0.02, bodyRoll: 0.75, topSpeed: 46, springRate: 62000, damping: 5600, brakeForce: 32000 },
    blurb: "A delivery van with somewhere to be. Everyone else moves.",
  },
  {
    id: "interceptor", name: "Interceptor", group: "originals", body: "sedan", colour: "#f5f7fa", toughness: 1.4,
    tuning: { power: 310, driveForce: 20000, mass: 1420, rearDrive: 0.75, gripFront: 1.92, gripRear: 1.6, topSpeed: 58, springRate: 54000, brakeForce: 28000 },
    blurb: "Ex-police. All four wheels pull, sirens included.",
  },
  {
    id: "touge", name: "Touge", group: "japanese", body: "touge", colour: "#f3f1ea", toughness: 0.8,
    tuning: { power: 160, driveForce: 14500, mass: 900, gripFront: 1.98, gripRear: 1.5, slideRear: 0.88, driftLimit: 46, steerRate: 310, springRate: 38000, damping: 3300, antiRoll: 10500, bodyRoll: 0.55, topSpeed: 48, brakeForce: 19000 },
    blurb: "Not much power. Never lift and you won't notice.",
  },
  {
    id: "ronin", name: "Ronin", group: "japanese", body: "ronin", colour: "#4f466f", toughness: 1.25,
    tuning: { power: 345, driveForce: 22500, mass: 1540, rearDrive: 0.7, gripFront: 2.05, gripRear: 1.74, driftLimit: 36, springRate: 60000, damping: 5200, antiRoll: 20000, bodyRoll: 0.35, topSpeed: 60, downforce: 1.6, brakeForce: 31000 },
    blurb: "Four driven wheels and a lot of maths. Hard to upset.",
  },
  {
    id: "kitsune", name: "Kitsune", group: "japanese", body: "kitsune", colour: "#e3b21c", toughness: 0.85,
    tuning: { power: 270, driveForce: 17500, mass: 1110, gripFront: 2.1, gripRear: 1.64, comHeight: -0.17, comForward: 0, bodyRoll: 0.35, steerRate: 320, driftLimit: 44, topSpeed: 57, drag: 0.6 },
    blurb: "No pistons, no weight, no patience below eight thousand.",
  },
  {
    id: "shogun", name: "Shogun", group: "japanese", body: "shogun", colour: "#9aa2aa", toughness: 1.2,
    tuning: { power: 430, driveForce: 22500, mass: 1500, gripFront: 1.98, gripRear: 1.5, slideRear: 0.84, driftLimit: 52, driftCarry: 0.78, counterSteer: 0.82, springRate: 56000, damping: 4900, topSpeed: 62, brakeForce: 29000 },
    blurb: "The turbo wakes up late. Then so does everyone else.",
  },
  {
    id: "hayate", name: "Hayate", group: "japanese", body: "hayate", colour: "#294b8c", toughness: 1.15,
    tuning: { power: 285, driveForce: 20500, mass: 1270, rearDrive: 0.6, gripFront: 1.98, gripRear: 1.66, slideFront: 0.94, slideRear: 0.9, travel: 0.42, springRate: 46000, damping: 4600, airLevel: 3.2, topSpeed: 54, brakeForce: 26000 },
    blurb: "Road car on paper. Would rather be on gravel.",
  },
  {
    id: "veloce", name: "Veloce", group: "exotics", body: "veloce", colour: "#c8201c", toughness: 0.8,
    tuning: { power: 410, driveForce: 20500, mass: 1080, gripFront: 2.02, gripRear: 1.76, slideRear: 0.82, falloff: 1, comForward: -0.1, comHeight: -0.15, downforce: 1.8, steerRate: 300, driftLimit: 44, springRate: 52000, damping: 4400, antiRoll: 17000, bodyRoll: 0.35, topSpeed: 63, brakeForce: 26000 },
    blurb: "Nothing, nothing, then all of the boost at once. Carpets were not fitted.",
  },
  {
    id: "toro", name: "Toro", group: "exotics", body: "toro", colour: "#e9e6da", toughness: 0.95,
    tuning: { power: 345, driveForce: 19000, mass: 1320, gripFront: 1.88, gripRear: 1.72, peakSlip: 0.15, comForward: -0.05, comHeight: -0.14, steerLow: 39, steerRate: 230, yawDamping: 1.8, driftLimit: 40, springRate: 55000, damping: 4700, bodyRoll: 0.38, topSpeed: 61, brakeForce: 27000 },
    blurb: "Twelve cylinders, no rear view. Heavy to turn, hard to stop looking at.",
  },
  {
    id: "elfer", name: "Elfer", group: "exotics", body: "elfer", colour: "#7f8c93", toughness: 1.05,
    tuning: { power: 300, driveForce: 20500, mass: 1130, gripFront: 1.96, gripRear: 1.8, slideRear: 0.84, falloff: 0.95, comForward: -0.2, steerLow: 44, counterSteer: 0.8, yawDamping: 1.45, driftLimit: 47, driftCatch: 24, brakeBias: 0.56, topSpeed: 57, brakeForce: 26500 },
    blurb: "The engine is in the wrong place. Stay on the throttle and it never matters.",
  },
  {
    id: "nova", name: "Nova", group: "exotics", body: "nova", colour: "#ff7a1f", toughness: 0.85,
    tuning: { power: 500, driveForce: 25500, mass: 1220, rearDrive: 0.7, gripFront: 2.1, gripRear: 1.98, slideRear: 0.9, falloff: 0.55, comHeight: -0.18, downforce: 3, steerRate: 320, yawDamping: 2.3, driftLimit: 32, driftCatch: 26, springRate: 60000, damping: 5200, antiRoll: 20000, bodyRoll: 0.25, topSpeed: 66, brakeForce: 30000 },
    blurb: "Fastest thing here, and it knows. Refuses to slide unless you insist.",
  },
  {
    id: "vierrad", name: "Vierrad", group: "rally", body: "vierrad", colour: "#f2f0e8", toughness: 1.15,
    tuning: { power: 390, driveForce: 26000, mass: 1180, rearDrive: 0.58, gripFront: 1.94, gripRear: 1.6, slideRear: 0.84, falloff: 0.6, driftLimit: 48, steerLow: 44, counterSteer: 0.8, travel: 0.42, springRate: 44000, damping: 4400, bodyRoll: 0.55, comForward: 0.12, topSpeed: 57, brakeForce: 26000 },
    blurb: "Homologated by mistake. All four wheels argue about the gravel.",
  },
  {
    id: "strada", name: "Strada", group: "rally", body: "strada", colour: "#2d8f5b", toughness: 0.8,
    tuning: { power: 235, driveForce: 15500, mass: 900, gripFront: 2.1, gripRear: 1.66, slideRear: 0.83, peakSlip: 0.12, falloff: 1, steerLow: 45, steerRate: 400, yawDamping: 1.1, driftLimit: 50, driftCatch: 24, comForward: -0.12, springRate: 40000, damping: 3500, antiRoll: 12000, topSpeed: 53, brakeForce: 19500 },
    blurb: "Shorter than its own shadow. Turns before you ask, then keeps turning.",
  },
  {
    id: "bahn", name: "Bahn", group: "rally", body: "bahn", colour: "#c4283a", toughness: 1.05,
    tuning: { power: 265, driveForce: 17500, mass: 1090, gripFront: 1.98, gripRear: 1.7, slideFront: 0.94, slideRear: 0.9, falloff: 0.6, steerRate: 300, yawDamping: 1.9, driftLimit: 38, springRate: 56000, damping: 4900, travel: 0.31, antiRoll: 18000, bodyRoll: 0.32, topSpeed: 54, brakeForce: 25500 },
    blurb: "Does everything well and mentions it to nobody.",
  },
  {
    id: "pip", name: "Pip", group: "rally", body: "pip", colour: "#a51f2b", toughness: 0.8,
    tuning: { power: 140, driveForce: 8400, mass: 660, rearDrive: 0, diffLock: 0.45, gripFront: 2.15, gripRear: 1.7, slideRear: 0.8, steerLow: 40, steerRate: 340, comForward: 0.2, yawDamping: 1.3, springRate: 32000, damping: 2700, antiRoll: 9000, handbrake: 12000, brakeForce: 14500, topSpeed: 47 },
    blurb: "Pulled along by its front wheels. Lift off, or pull the lever, and the back joins in.",
  },
] as const satisfies readonly CarSpec[];

export type CarId = (typeof CAR_SPECS)[number]["id"];

export function carSpec(id: CarId): CarSpec {
  const found = CAR_SPECS.find((s) => s.id === id);
  if (!found) throw new Error(`Unknown car ${id}`);
  return found;
}

export function tuningFor(spec: CarSpec): Tuning {
  return { ...defaultTuning(), ...spec.tuning };
}
