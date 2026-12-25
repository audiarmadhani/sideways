import { Quaternion, Vector3 } from "three";
import { loft, type Solid } from "./loft";
import type { SurfaceName } from "./surfaces";
import type { Lake, ThemeName } from "./track/definition";
import type { RiverCourse } from "./track/river";
import type { Stone } from "./track/stones";
import type { Terrain } from "./track/terrain";
import type { Pose, Track } from "./track/track";

/** "hidden" pieces are collision only; the track renderer draws its own version of them. */
export type Paint = "asphalt" | "grass" | "ice" | "ramp" | "concrete" | "barrier" | "hidden";

/** One surface, or a way to look it up for pieces made of several. */
export type SurfaceMap = SurfaceName | ((contact: Vector3) => SurfaceName);

interface PieceBase {
  readonly surface: SurfaceMap;
  readonly paint: Paint;
}
export type Piece =
  | (PieceBase & { readonly kind: "box"; readonly center: Vector3; readonly half: Vector3 })
  | (PieceBase & {
      readonly kind: "solid";
      readonly solid: Solid;
      /** An open sheet such as terrain, with no inside. */
      readonly open?: boolean;
    });

export const PROP_KINDS = ["tyre", "cone", "block", "barrel", "crate", "bale"] as const;
export type PropKind = (typeof PROP_KINDS)[number];
export interface PropSpawn {
  readonly kind: PropKind;
  readonly position: Vector3;
  readonly rotation: Quaternion;
}

/** Prop sizes in metres and kilograms. */
export const PROPS = {
  tyre: { radius: 0.36, halfHeight: 0.13, mass: 11 },
  cone: { radius: 0.24, halfHeight: 0.35, mass: 2.5 },
  block: { half: new Vector3(0.9, 0.42, 0.28), mass: 45 },
  barrel: { radius: 0.3, halfHeight: 0.45, mass: 22 },
  crate: { half: new Vector3(0.5, 0.5, 0.5), mass: 35 },
  bale: { half: new Vector3(0.75, 0.4, 0.45), mass: 55 },
} as const satisfies Record<PropKind, { mass: number } & ({ radius: number; halfHeight: number } | { half: Vector3 })>;

export const SCATTER_KINDS = ["palm", "broadleaf", "pine", "baobab", "rock", "container", "grandstand"] as const;
/** What people brought to a rally stage or live in beside it. */
export type FurnitureKind = "car" | "van" | "camper" | "tent" | "logs" | "hut" | "mound" | "post";
export type ScatterKind = (typeof SCATTER_KINDS)[number] | FurnitureKind;

/** Fixed scenery you can hit. Position is on the ground; the model stands on top of it. */
export interface ScatterItem {
  readonly kind: ScatterKind;
  readonly position: Vector3;
  readonly yaw: number;
  readonly scale: number;
  /** 0 to 1, for picking a colour or shape. */
  readonly variant: number;
}

/**
 * Collision size of each kind at scale 1, metres. Trunks are cylinders, the rest are boxes given
 * as half sizes with their length along local X. Containers stack: variant above 0.6 is two high.
 */
export const SCATTER_SHAPES = {
  palm: { radius: 0.28, height: 6 },
  broadleaf: { radius: 0.38, height: 4 },
  pine: { radius: 0.34, height: 5 },
  baobab: { radius: 1.1, height: 6 },
  rock: { radius: 0.95, height: 1.1 },
  container: { half: new Vector3(6, 1.3, 1.22) },
  grandstand: { half: new Vector3(11, 2.2, 3.4) },
  car: { half: new Vector3(2.05, 0.68, 0.82) },
  van: { half: new Vector3(2.3, 1.05, 0.95) },
  camper: { half: new Vector3(2.7, 1.3, 1.1) },
  tent: { half: new Vector3(1.5, 0.7, 1.1) },
  logs: { half: new Vector3(2.5, 0.9, 1.4) },
  hut: { radius: 2, height: 3 },
  mound: { radius: 0.75, height: 2.2 },
  post: { radius: 0.24, height: 7 },
} as const satisfies Record<ScatterKind, { radius: number; height: number } | { half: Vector3 }>;

export function isDoubleStack(item: ScatterItem): boolean {
  return item.kind === "container" && item.variant > 0.6;
}

/** A crash barrier. Points run along its road-facing bottom edge. */
export interface Barrier {
  readonly points: readonly Vector3[];
  /** Which side of the road it is on: -1 left, 1 right. The road is on the other side of it. */
  readonly side: -1 | 1;
  /** The last point joins back up to the first. */
  readonly loop: boolean;
  /** For each point, whether it is the rail of a bridge. */
  readonly bridge: readonly boolean[];
}

export interface Level {
  readonly id: string;
  readonly name: string;
  readonly theme: ThemeName | "testpad";
  readonly pieces: readonly Piece[];
  readonly props: readonly PropSpawn[];
  readonly scatter: readonly ScatterItem[];
  readonly barriers: readonly Barrier[];
  readonly spawn: Pose;
  /** Null on the open test pad. */
  readonly track: Track | null;
  readonly terrain: Terrain | null;
  /** Height of the sea, if there is one. */
  readonly seaLevel: number | null;
  readonly lakes: readonly Lake[];
  readonly rivers: readonly RiverCourse[];
  readonly stones: readonly Stone[];
}

/** Height of the open water at a point, or null on dry land and on ice. */
export function waterAt(level: Level, x: number, z: number): number | null {
  const lake = level.lakes.find((l) => !l.frozen && Math.hypot(x - l.x, z - l.z) < l.radius);
  if (lake) return lake.level;
  for (const river of level.rivers) {
    const place = river.frozen ? null : river.locate(x, z);
    if (place && place.outside < 0) return place.sample.level;
  }
  return level.seaLevel;
}

export const PAD = { x: 110, z: 125 } as const;
export const FIELD = 170;
export const BRIDGE = { x: -78, height: 6.5, width: 11 } as const;
export const JUMP = { x: 84, width: 12 } as const;
export const BANK = { center: new Vector3(0, 0, -72), inner: 26, width: 15 } as const;
export const ICE = { x: -36, z: -22, half: 15 } as const;
export const SKIDPAD = { x: 0, z: 20, radius: 16 } as const;

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** A straight strip along Z whose height follows `height(z)`, solid down to the ground. */
function strip(x: number, width: number, from: number, to: number, steps: number, height: (z: number) => number): Solid {
  const rings = Array.from({ length: steps + 1 }, (_, i) => {
    const z = from + ((to - from) * i) / steps;
    const y = height(z);
    return [v(x - width / 2, -0.5, z), v(x + width / 2, -0.5, z), v(x + width / 2, y, z), v(x - width / 2, y, z)];
  });
  return loft(rings);
}

/** A deck of constant thickness, so cars can pass underneath. */
function deck(x: number, width: number, thickness: number, zs: readonly number[], height: (z: number) => number): Solid {
  return loft(
    zs.map((z) => {
      const y = height(z);
      return [v(x - width / 2, y - thickness, z), v(x + width / 2, y - thickness, z), v(x + width / 2, y, z), v(x - width / 2, y, z)];
    }),
  );
}

function bankedCorner(): Piece[] {
  const steps = 126;
  const lean = (k: number) => 0.44 * smooth(k / 0.38) * smooth((1 - k) / 0.38);
  const radial = (k: number) => {
    const a = Math.PI * k;
    return v(Math.cos(a), 0, -Math.sin(a));
  };
  const at = (k: number, distance: number, y: number) => radial(k).multiplyScalar(distance).add(BANK.center).setY(y);

  const road: Vector3[][] = [];
  const wall: Vector3[][] = [];
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const angle = lean(k);
    const outer = BANK.inner + BANK.width * Math.cos(angle);
    const rise = BANK.width * Math.sin(angle) + 0.01;
    road.push([at(k, BANK.inner, -0.5), at(k, outer, -0.5), at(k, outer, rise), at(k, BANK.inner, 0.01)]);
    wall.push([at(k, outer - 0.1, -0.5), at(k, outer + 1.1, -0.5), at(k, outer + 1.1, rise + 1.1), at(k, outer - 0.1, rise + 1.1)]);
  }
  return [
    { kind: "solid", solid: loft(road), surface: "asphalt", paint: "ramp" },
    { kind: "solid", solid: loft(wall), surface: "concrete", paint: "barrier" },
  ];
}

function bridge(): Piece[] {
  const { x, height, width } = BRIDGE;
  const y = (z: number) => 0.01 + height * smooth((80 - Math.abs(z)) / 52);
  const zs = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  const rail = (side: number) => deck(x + side * (width / 2 + 0.3), 0.7, 1.4, zs(-64, 64, 128), (z) => y(z) + 0.8);
  const approach = (from: number, to: number) => strip(x, width, from, to, 40, y);
  return [
    // The ramps are solid; only the middle of the bridge is open underneath.
    { kind: "solid", solid: approach(80, 24), surface: "asphalt", paint: "ramp" },
    { kind: "solid", solid: deck(x, width, 0.8, zs(24, -24, 24), y), surface: "asphalt", paint: "ramp" },
    { kind: "solid", solid: approach(-24, -80), surface: "asphalt", paint: "ramp" },
    { kind: "solid", solid: rail(-1), surface: "concrete", paint: "barrier" },
    { kind: "solid", solid: rail(1), surface: "concrete", paint: "barrier" },
  ];
}

function jump(): Piece[] {
  const kicker = (z: number) => 0.01 + 2.6 * Math.max(0, (62 - z) / 22) ** 1.6;
  // Slopes up on this side too, or a slow car that falls short would drive into a wall.
  const landing = (z: number) => 0.01 + 2.4 * Math.min(smooth((z + 34) / 34), (24 - z) / 12);
  return [
    { kind: "solid", solid: strip(JUMP.x, JUMP.width, 62, 40, 24, kicker), surface: "asphalt", paint: "ramp" },
    { kind: "solid", solid: strip(JUMP.x, JUMP.width, 24, -34, 58, landing), surface: "asphalt", paint: "ramp" },
  ];
}

function whoops(): Piece {
  const wave = (z: number) => 0.01 + 0.17 * (1 - Math.cos(((z - 20) * Math.PI * 2) / 7));
  return { kind: "solid", solid: strip(54, 10, 62, 20, 120, wave), surface: "asphalt", paint: "ramp" };
}

function boundary(): Piece[] {
  const wall = (center: Vector3, half: Vector3): Piece => ({ kind: "box", center, half, surface: "concrete", paint: "barrier" });
  const d = FIELD + 2;
  return [
    wall(v(d, 1, 0), v(2, 1.5, FIELD + 4)),
    wall(v(-d, 1, 0), v(2, 1.5, FIELD + 4)),
    wall(v(0, 1, d), v(FIELD, 1.5, 2)),
    wall(v(0, 1, -d), v(FIELD, 1.5, 2)),
  ];
}

function props(): PropSpawn[] {
  const out: PropSpawn[] = [];
  const add = (kind: PropKind, position: Vector3, yaw = 0) =>
    out.push({ kind, position, rotation: new Quaternion().setFromAxisAngle(v(0, 1, 0), yaw) });

  // Slalom
  for (let i = 0; i < 8; i++) add("cone", v(32, PROPS.cone.halfHeight, 70 - i * 13));
  // Ring of cones around the skidpad
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    add("cone", v(SKIDPAD.x + Math.cos(a) * 4, PROPS.cone.halfHeight, SKIDPAD.z + Math.sin(a) * 4));
  }
  // Tyre stacks
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row < 5; row++) {
      add("tyre", v(-44 + col * 0.8, PROPS.tyre.halfHeight * (1 + row * 2), 52));
    }
  }
  // Plastic blocks, two high
  const { x, y } = PROPS.block.half;
  for (let i = 0; i < 6; i++) add("block", v(-26 + i * (x * 2 + 0.05), y, 88));
  for (let i = 0; i < 5; i++) add("block", v(-26 + x + i * (x * 2 + 0.05), y * 3, 88));
  return out;
}

export function playground(): Level {
  return {
    id: "testpad",
    name: "Test Pad",
    theme: "testpad",
    scatter: [],
    barriers: [],
    track: null,
    terrain: null,
    seaLevel: null,
    lakes: [],
    rivers: [],
    stones: [],
    pieces: [
      { kind: "box", center: v(0, -1.03, 0), half: v(FIELD, 1, FIELD), surface: "grass", paint: "grass" },
      { kind: "box", center: v(0, -1, 0), half: v(PAD.x, 1, PAD.z), surface: "asphalt", paint: "asphalt" },
      { kind: "box", center: v(ICE.x, -0.49, ICE.z), half: v(ICE.half, 0.5, ICE.half), surface: "ice", paint: "ice" },
      ...bankedCorner(),
      ...bridge(),
      ...jump(),
      whoops(),
      ...boundary(),
    ],
    props: props(),
    spawn: { position: v(0, 0.75, 95), heading: 0 },
  };
}
