import { type BufferGeometry, Vector3 } from "three";
import type { CarPart } from "../../game/contracts";
import { CAR } from "../../sim/car";
import type { Hull } from "./hull";
import type { Patch, Sculptor } from "./sculptor";
import { block, dome, mouth, pipe, rod } from "./shapes";
import type { Slot } from "./slots";

type End = "nose" | "tail";
const outwards = (end: End) => (end === "nose" ? -1 : 1);

interface OnEnd {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** How far it sticks out. */
  readonly depth?: number;
  readonly part?: CarPart;
}

/** A rectangular piece on the flat front or back, at the same angle as the panel. */
export function onEnd(out: Sculptor, hull: Hull, end: End, slot: Slot, { x, y, width, height, depth = 0.025, part }: OnEnd): void {
  out.add(block(width, height, depth * 2, Math.min(0.018, depth * 0.7, height * 0.3)), slot, {
    at: [x, y, hull.end(end, y)], turn: [hull.tilt(end), 0, 0], part,
  });
}

/** Mirrored left and right, with separate slots so that one lamp can fail. */
export function lampPair(out: Sculptor, hull: Hull, end: End, slots: readonly [left: Slot, right: Slot], lamp: OnEnd): void {
  onEnd(out, hull, end, slots[0], { ...lamp, x: -lamp.x });
  onEnd(out, hull, end, slots[1], lamp);
}

export const HEADS = ["headLeft", "headRight"] as const;

/** A round lamp with a bright ring, facing forward. */
export function roundLamp(out: Sculptor, slot: Slot, radius: number, at: readonly [number, number, number], ring: Slot = "chrome", part?: CarPart): void {
  out.add(pipe(radius * 1.16, 0.09, 11).rotateY(Math.PI), ring, { at: [at[0], at[1], at[2] - 0.012], part });
  out.add(dome(radius, 0.03, 11), slot, { at: [at[0], at[1], at[2] + 0.005], part });
}

export interface BumperStyle {
  readonly y: number;
  readonly height: number;
  readonly depth: number;
  readonly slot: Slot;
  /** Thin line along the middle. */
  readonly strip?: Slot;
  /** How far it wraps along the sides. */
  readonly wrap: number;
  /** Extra lip below the front one. */
  readonly lip?: Slot;
}

export function bumper(out: Sculptor, hull: Hull, end: End, style: BumperStyle): void {
  const { y, height, depth, slot, strip, wrap, lip } = style;
  const part = end === "nose" ? "frontBumper" : "rearBumper";
  const dir = outwards(end);
  const face = hull.end(end, y);
  const half = hull.half(face) + 0.015;
  out.add(block(half * 1.7, height * 0.7, 0.08), "metal", { at: [0, y, face + dir * 0.01] });
  out.add(block(half * 2, height, depth, 0.03), slot, { at: [0, y, face + dir * (depth / 2 + 0.005)], part });
  const start = face + dir * (depth * 0.5);
  const finish = face - dir * wrap;
  const wide = hull.half(finish) + 0.025;
  const run = Math.hypot(finish - start, wide - half);
  // The corner is where the bar turns to follow the flank.
  const yaw = Math.atan2(wide - half, finish - start);
  out.addPair(block(0.07, height, run + 0.05, 0.025), slot, { at: [(half + wide) / 2 - 0.035, y, (start + finish) / 2], turn: [0, yaw, 0], part });
  if (strip) out.add(block(half * 1.9, height * 0.22, 0.02, 0.004), strip, { at: [0, y + height * 0.08, face + dir * (depth + 0.006)], part });
  if (lip) out.add(block(half * 1.86, 0.045, 0.2, 0.012), lip, { at: [0, y - height / 2 - 0.03, face + dir * (depth * 0.4)], part });
}

export interface MouldingStyle {
  /** From the bottom up: height, and how far it stands off the body there. 0 closes it against the body, less makes a lid. */
  readonly rows: readonly (readonly [y: number, out: number])[];
  /** Lines across it as distances from the centre, outermost first. */
  readonly cuts: readonly number[];
  /** How far it reaches along the sides, how round the corners are, and how far the middle bulges. */
  readonly wrap: number;
  readonly round: number;
  readonly bow: number;
  /** x is the distance from the centre. Dark areas are sunk in. */
  readonly slot: (x: number, y: number) => Slot;
}

const CORNER_STEPS = 4;

/** A moulded skin that follows one end of the car around both corners: a modern bumper, or a band of lamps. */
export function moulding(out: Sculptor, hull: Hull, end: End, { rows, cuts, wrap, round, bow, slot }: MouldingStyle, part?: CarPart): void {
  const dir = outwards(end);
  /** The right half of one row, from the flank to the middle. */
  const halfRow = ([y, stick]: readonly [number, number]): Vector3[] => {
    const face = hull.end(end, y);
    const start = face - dir * round;
    const wide = hull.half(start);
    const swell = stick > 0 ? bow : 0;
    const at = (x: number, z: number, side: number, ahead: number) =>
      new Vector3(x + side * stick, y, z + dir * (ahead * stick + swell * Math.max(0, 1 - (x / wide) ** 2)));
    const corner = Array.from({ length: CORNER_STEPS + 1 }, (_, i) => {
      const angle = (i / CORNER_STEPS) * (Math.PI / 2);
      return at(wide - round * (1 - Math.cos(angle)), start + dir * round * Math.sin(angle), Math.cos(angle), Math.sin(angle));
    });
    const flank = wrap > round + 0.02 ? [at(hull.half(face - dir * wrap), face - dir * wrap, 0.35, 0)] : [];
    return [...flank, ...corner, ...[...cuts, 0].map((x) => at(x, face, 0, 1))];
  };
  const halves = rows.map(halfRow);
  const columns = halves[0]?.length ?? 0;
  const grid = Array.from({ length: columns * 2 - 1 }, (_, i) => halves.map((row) => {
    const p = row[Math.min(i, columns * 2 - 2 - i)] ?? new Vector3();
    return i < columns ? p : new Vector3(-p.x, p.y, p.z);
  }));
  const patches = new Map<Slot, Patch>();
  out.skin(grid, end === "tail", (i, k) => {
    const a = grid[i]?.[k], b = grid[i + 1]?.[k + 1];
    if (!a || !b) return null;
    const wanted = slot(Math.abs(a.x + b.x) / 2, (a.y + b.y) / 2);
    const known = patches.get(wanted) ?? { slot: wanted, recess: wanted === "dark" ? 0.05 : 0 };
    patches.set(wanted, known);
    return known;
  }, part);
  // The back of a piece that can come off.
  if (part) out.skin(grid, end === "nose", () => BACK, part);
}

const BACK: Patch = { slot: "trim" };

/** A piece lying on the bonnet, boot or a wing, tilted to match the panel. */
export function onTop(out: Sculptor, hull: Hull, geometry: BufferGeometry, slot: Slot, [x, z]: readonly [number, number], lift = 0, part?: CarPart): void {
  const step = 0.05;
  const pitch = Math.atan2(hull.top(z + step, x) - hull.top(z - step, x), step * 2);
  const roll = Math.atan2(hull.top(z, x + step) - hull.top(z, x - step), step * 2);
  out.add(geometry, slot, { at: [x, hull.top(z, x) + lift, z], turn: [-pitch, 0, roll], part });
}

/** A round lamp on the back of the car, in a dark ring. */
export function roundTailLamp(out: Sculptor, slot: Slot, radius: number, at: readonly [number, number, number], ring: Slot = "trim"): void {
  out.add(pipe(radius * 1.2, 0.09, 12), ring, { at: [at[0], at[1], at[2] + 0.014] });
  out.add(dome(radius, 0.025, 12).rotateY(Math.PI), slot, { at });
}

export function plate(out: Sculptor, hull: Hull, end: End, y: number, stick: number, x = 0, part?: CarPart): void {
  const z = hull.end(end, y) + outwards(end) * stick;
  out.add(block(0.4, 0.105, 0.012, 0.003), "trim", { at: [x, y, z], part });
  out.add(block(0.37, 0.08, 0.02, 0.003), "plate", { at: [x, y, z], part });
}

export function mirrors(out: Sculptor, hull: Hull, z: number, slot: Slot): void {
  const x = hull.half(z), y = hull.belt(z) + 0.09;
  out.addPair(block(0.13, 0.025, 0.04, 0.006), "trim", { at: [x - 0.02, y - 0.06, z], turn: [0, 0, 0.5] });
  out.addPair(block(0.17, 0.105, 0.09, 0.022, [0.9, 0.8]), slot, { at: [x + 0.085, y, z] });
  out.addPair(block(0.14, 0.08, 0.01, 0.002), "chrome", { at: [x + 0.085, y, z + 0.045] });
}

/** The same piece on both doors, which goes with the door when it comes off. */
export function onDoors(out: Sculptor, geometry: BufferGeometry, slot: Slot, [x, y, z]: readonly [number, number, number], yaw = 0): void {
  out.add(geometry, slot, { at: [-x, y, z], turn: [0, -yaw, 0], part: "leftDoor" });
  out.add(geometry, slot, { at: [x, y, z], turn: [0, yaw, 0], part: "rightDoor" });
}

export function handles(out: Sculptor, hull: Hull, z: number, slot: Slot): void {
  const y = hull.belt(z) - 0.075;
  out.addPair(block(0.03, 0.028, 0.15, 0.008), slot, { at: [hull.half(z) - 0.012, y, z], part: undefined });
}

export function exhaust(out: Sculptor, [x, y, z]: readonly [number, number, number], radius = 0.045): void {
  out.add(pipe(radius, 0.3), "chrome", { at: [x, y, z] });
  out.add(mouth(radius * 0.74), "dark", { at: [x, y, z - 0.06] });
}

export function wipers(out: Sculptor, hull: Hull, z: number, lean: number): void {
  for (const x of [-0.3, 0.16]) {
    out.add(block(0.4, 0.014, 0.018, 0.003), "trim", { at: [x, hull.top(z, x) + 0.055, z + 0.05], turn: [lean, 0, 0.12] });
  }
}

/** Engine block, air filter and battery under the bonnet, seen once the panel has gone. */
export function engine(out: Sculptor, hull: Hull, z: number, cover: Slot): void {
  const y = Math.min(hull.top(z - 0.23), hull.top(z + 0.2)) - 0.15;
  out.add(block(0.4, 0.1, 0.46, 0.02), "metal", { at: [0, y, z] });
  out.add(block(0.26, 0.05, 0.4, 0.015), cover, { at: [0, y + 0.055, z] });
  out.add(rod(0.09, 0.1, 10).rotateZ(Math.PI / 2), "chrome", { at: [-0.34, y + 0.01, z - 0.1] });
  out.add(block(0.16, 0.09, 0.22, 0.02), "trim", { at: [0.38, y, z + 0.08] });
}

/** A bar of a race number: middle, width and height, as seen by somebody reading it. */
type Stroke = readonly [x: number, y: number, width: number, height: number];

/** A race number on a white disc, on a door or on the bonnet, where it reads from behind the car. */
export function roundel(out: Sculptor, hull: Hull, part: "leftDoor" | "rightDoor" | "bonnet", strokes: readonly Stroke[]): void {
  if (part === "bonnet") {
    const z = -1.32;
    onTop(out, hull, rod(0.19, 0.01, 18).rotateZ(Math.PI / 2), "skin", [0, z], 0.004, part);
    for (const [x, y, width, height] of strokes) onTop(out, hull, block(width, 0.01, height, 0), "dark", [x, z - y], 0.008, part);
    return;
  }
  const side = part === "leftDoor" ? -1 : 1;
  const z = -0.1, middle = 0.12, face = hull.half(z);
  out.add(rod(0.17, 0.02, 18), "skin", { at: [side * face, middle, z], part });
  for (const [x, y, width, height] of strokes) out.add(block(0.02, height, width, 0), "dark", { at: [side * (face + 0.004), middle + y, z - side * x], part });
}

/** Rubber sheets behind the wheels of rally cars. */
export function mudFlaps(out: Sculptor, slot: Slot): void {
  for (const z of [-CAR.halfBase, CAR.halfBase]) {
    out.addPair(block(0.25, 0.25, 0.014, 0), slot, { at: [CAR.halfTrack, -0.33, z + 0.46], turn: [-0.12, 0, 0] });
  }
}

export const point = (x: number, y: number, z: number) => new Vector3(x, y, z);
