import { type BufferGeometry, Vector3 } from "three";
import type { CarPart } from "../../game/contracts";
import type { BodyStyle } from "../../sim/carSpecs";
import type { CarSetup } from "../../sim/parts";
import type { CabinPlan } from "./cabin";
import type { Design } from "./design";
import { exhaust, onTop } from "./fittings";
import type { Hull } from "./hull";
import type { Sculptor } from "./sculptor";
import { bar, block, slab } from "./shapes";
import type { Slot } from "./slots";

/** Their bonnet has luggage under it, so air scoops go on the roof. */
const ENGINE_BEHIND: ReadonlySet<BodyStyle> = new Set(["veloce", "toro", "elfer", "nova", "strada"]);
/** Radius of the exhaust tips at each engine level. */
const TIPS = { stock: 0, street: 0.062, sport: 0.076, race: 0.09 } as const satisfies Record<CarSetup["engine"], number>;
const WIDEST_WING = 1.8;

/** Bolts the visible parts of a setup onto a finished body. */
export function fitUpgrades(out: Sculptor, hull: Hull, style: BodyStyle, design: Design, setup: CarSetup): void {
  fitEngine(out, hull, style, design, setup);
  fitAero(out, hull, design, setup.aero);
  if (setup.weight !== "stock") towStraps(out, hull);
  if (setup.weight === "race") strip(out, hull, design);
}

function fitEngine(out: Sculptor, hull: Hull, style: BodyStyle, { cabin, exhausts, hull: { bonnet } }: Design, { engine, weight }: CarSetup): void {
  const radius = TIPS[engine];
  if (radius > 0) for (const [x, y, z] of exhausts) exhaust(out, [x, y + radius * 0.4, z + 0.02], radius);
  if (engine !== "sport" && engine !== "race") return;
  const behind = ENGINE_BEHIND.has(style);
  const middle = (bonnet[0] + bonnet[1]) / 2;
  const [ventX, ventZ] = behind ? [0.56, 1.5] : [0.36, middle + 0.12];
  const part = behind ? undefined : "bonnet";
  for (const x of [-ventX, ventX]) {
    for (const row of [0, 1, 2]) onTop(out, hull, block(0.2, 0.022, 0.05, 0), "dark", [x, ventZ + row * 0.085], 0.008, part);
  }
  if (engine !== "race") return;
  if (behind && cabin) {
    scoop(out, 0.36, [0, cabin.roof.yRear + 0.07, Math.max(cabin.roof.front + 0.22, cabin.roof.rear - 0.2)], "carbon");
  } else {
    scoop(out, 0.44, [0, hull.top(middle) + 0.05, middle + 0.05], weight === "race" ? "carbon" : "paint", "bonnet");
  }
}

/** An air intake that opens forward. */
function scoop(out: Sculptor, width: number, [x, y, z]: readonly [number, number, number], slot: Slot, part?: CarPart): void {
  out.add(block(width, 0.12, 0.46, 0.028, [0.84, 0.72]), slot, { at: [x, y, z], part });
  out.add(block(width * 0.74, 0.058, 0.04, 0), "dark", { at: [x, y + 0.006, z - 0.2], part });
}

/** Where a wing stands: the boot lid, or the roof of a car that has no boot. */
interface Perch {
  readonly y: number;
  readonly z: number;
  readonly half: number;
  /** Height above the perch at which a wing reaches clean air. */
  readonly clear: number;
  readonly onRoof: boolean;
}

function perchOf(hull: Hull, cabin: CabinPlan | null): Perch {
  const tail = hull.end("tail", hull.belt(2));
  if (cabin && cabin.roof.rear > tail - 0.7) {
    return { y: cabin.roof.yRear + 0.03, z: cabin.roof.rear - 0.04, half: cabin.roof.halfRear + 0.06, clear: 0.24, onRoof: true };
  }
  const z = tail - 0.17;
  const y = hull.top(z, 0.42);
  return { y, z, half: hull.half(z - 0.1), clear: Math.max(0.42, (cabin?.roof.yRear ?? 0) - y + 0.08), onRoof: false };
}

function fitAero(out: Sculptor, hull: Hull, { cabin }: Design, aero: CarSetup["aero"]): void {
  const perch = perchOf(hull, cabin);
  switch (aero) {
    case "none":
      return;
    case "street":
      splitter(out, hull, 0.16, 0.012);
      skirts(out, hull, 0.09);
      ducktail(out, perch);
      return;
    case "track":
      splitter(out, hull, 0.23, 0.03);
      skirts(out, hull, 0.11);
      diffuser(out, hull);
      trackWing(out, perch);
      return;
    case "wild":
      splitter(out, hull, 0.32, 0.055);
      skirts(out, hull, 0.15);
      diffuser(out, hull);
      canards(out, hull);
      swanNeckWing(out, perch);
      return;
    default: {
      const unknown: never = aero;
      throw new Error(`Unknown aero ${String(unknown)}`);
    }
  }
}

/** A flat plate, drawn from above as [z, x] corners. */
const plateau = (outline: readonly (readonly [number, number])[], thickness: number): BufferGeometry => slab(outline, thickness).rotateZ(-Math.PI / 2);

/** A plate under the nose that follows its outline, with a dam closing the gap to the bumper. */
function splitter(out: Sculptor, hull: Hull, reach: number, margin: number): void {
  const part = "frontBumper";
  const foot = hull.end("nose", hull.sill(-2));
  const y = Math.min(hull.sill(foot), hull.sill(foot + 0.3)) - 0.045;
  const side = [[Math.min(foot + 0.4, -1.69), 0], [foot + 0.12, 0.01], [foot - reach * 0.45, 0.03], [foot - reach, -0.12]] as const;
  const edge = side.map(([z, more]) => [z, Math.max(0.3, hull.half(Math.max(z, foot + 0.03)) + margin + more)] as const);
  out.add(plateau([...edge, ...edge.toReversed().map(([z, x]) => [z, -x] as const)], 0.024), "carbon", { at: [0, y, 0], part });
  const top = hull.sill(foot) + 0.06;
  out.add(block(hull.half(foot + 0.08) * 1.8, top - y, 0.05, 0), "trim", { at: [0, (top + y) / 2, foot + 0.05], part });
  if (reach > 0.2) {
    out.addPair(bar([new Vector3(0.34, y, foot - reach + 0.05), new Vector3(0.34, y + 0.17, foot - 0.04)], 0.009, 5), "metal", { at: [0, 0, 0], part });
  }
}

/** Blades along the sills between the wheels. */
function skirts(out: Sculptor, hull: Hull, width: number): void {
  out.addPair(block(width, 0.026, 1.5, 0), "carbon", { at: [hull.half(0) - 0.05, hull.sill(0) - 0.012, 0] });
}

function diffuser(out: Sculptor, hull: Hull): void {
  const part = "rearBumper";
  const end = hull.end("tail", hull.sill(2));
  const y = hull.sill(1.6) - 0.02;
  out.add(block(1.16, 0.02, 0.5, 0), "carbon", { at: [0, y + 0.05, end - 0.13], turn: [-0.2, 0, 0], part });
  for (const x of [-0.5, -0.3, -0.1, 0.1, 0.3, 0.5]) {
    out.add(slab([[end - 0.36, y], [end + 0.13, y + 0.1], [end + 0.13, y - 0.045]], 0.016), "carbon", { at: [x, 0, 0], part });
  }
}

function canards(out: Sculptor, hull: Hull): void {
  const z = hull.end("nose", 0) + 0.2;
  for (const side of [-1, 1]) {
    for (const [y, size] of [[-0.09, 0.15], [0.03, 0.12]] as const) {
      const outline = [[-0.13, 0], [0.13, 0], [0.13, side * size]] as const;
      out.add(plateau(outline, 0.014), "carbon", { at: [side * (hull.half(z) - 0.012), y, z], turn: [-0.26, 0, 0], part: "frontBumper" });
    }
  }
}

function ducktail(out: Sculptor, { y, z, half, onRoof }: Perch): void {
  const [back, up] = onRoof ? [0.16, 0.035] : [0.12, 0.075];
  out.add(block(half * 1.8, 0.034, 0.2, 0.01), "paint", { at: [0, y + up, z + back], turn: [-0.3, 0, 0], part: "spoiler" });
  out.add(block(half * 1.8, 0.018, 0.035, 0), "carbon", { at: [0, y + up + 0.042, z + back + 0.1], part: "spoiler" });
  if (!onRoof) out.addPair(block(0.05, up, 0.1, 0), "trim", { at: [half * 0.7, y + up / 2 - 0.01, z + back - 0.04], part: "spoiler" });
}

function trackWing(out: Sculptor, { y, z, half, onRoof }: Perch): void {
  const part = "spoiler";
  const span = Math.min(WIDEST_WING, half * 1.96);
  const [up, back] = onRoof ? [0.17, 0.14] : [0.28, 0.06];
  out.add(block(span, 0.036, 0.27, 0.014), "carbon", { at: [0, y + up, z + back], turn: [-0.14, 0, 0], part });
  out.addPair(block(0.022, 0.15, 0.32, 0), "paint", { at: [span / 2, y + up, z + back], part });
  out.addPair(strut([z - 0.02, y - 0.03], [z + back, y + up], 0.15), "trim", { at: [half * 0.56, 0, 0], part });
}

/** Hung from above, so that the underside, which does the work, stays clean. */
function swanNeckWing(out: Sculptor, { y, z, half, clear, onRoof }: Perch): void {
  const part = "spoiler";
  const span = Math.min(WIDEST_WING, half * 2 + 0.14);
  const wing = { y: y + clear, z: z + (onRoof ? 0.28 : 0.2) };
  out.add(block(span, 0.04, 0.3, 0.015), "carbon", { at: [0, wing.y, wing.z], turn: [-0.12, 0, 0], part });
  out.add(block(span, 0.022, 0.13, 0), "accent", { at: [0, wing.y + 0.075, wing.z + 0.18], turn: [-0.5, 0, 0], part });
  out.addPair(block(0.022, 0.34, 0.5, 0), "carbon", { at: [span / 2, wing.y - 0.03, wing.z + 0.04], part });
  out.addPair(block(0.026, 0.05, 0.5, 0), "accent", { at: [span / 2, wing.y + 0.12, wing.z + 0.04], part });
  const foot: Spot = [z - 0.16, y - 0.04], elbow: Spot = [wing.z - 0.15, wing.y + 0.1], grip: Spot = [wing.z - 0.01, wing.y + 0.01];
  out.addPair(strut(foot, elbow, 0.11), "metal", { at: [half * 0.52, 0, 0], part });
  out.addPair(strut(elbow, grip, 0.09), "metal", { at: [half * 0.52, 0, 0], part });
}

type Spot = readonly [z: number, y: number];

/** An upright plate from one point to another, both in the plane along the car. */
function strut([z0, y0]: Spot, [z1, y1]: Spot, chord: number): BufferGeometry {
  const lean = Math.atan2(z1 - z0, y1 - y0);
  return block(0.026, Math.hypot(z1 - z0, y1 - y0) + 0.03, chord, 0).rotateX(lean).translate(0, (y0 + y1) / 2, (z0 + z1) / 2);
}

/** Red loops to be pulled out of the gravel by. */
function towStraps(out: Sculptor, hull: Hull): void {
  out.add(block(0.045, 0.014, 0.2, 0), "tail", { at: [0.42, -0.14, hull.end("nose", -0.14) - 0.12], turn: [0.35, 0, 0], part: "frontBumper" });
  out.add(block(0.045, 0.014, 0.2, 0), "tail", { at: [-0.42, -0.12, hull.end("tail", -0.12) + 0.12], turn: [-0.35, 0, 0], part: "rearBumper" });
}

/** Bonnet pins, and the cage as it shows through the rear window. */
function strip(out: Sculptor, hull: Hull, { cabin, hull: { bonnet, lines } }: Design): void {
  const reach = (lines[0] ?? 0.5) * 0.8;
  for (const x of [-reach, reach]) onTop(out, hull, block(0.05, 0.03, 0.05, 0), "chrome", [x, bonnet[0] + 0.14], 0.012, "bonnet");
  if (cabin?.rear !== "glass") return;
  const { base, roof, bow, fastback = 0 } = cabin;
  /** On the glass: u across, v up. */
  const at = (u: number, v: number): Vector3 => {
    const along = (from: number, to: number) => from + (to - from) * v;
    return new Vector3(
      u * along(base.halfRear, roof.halfRear),
      along(hull.belt(base.rear), roof.yRear) + 0.012 + fastback * 4 * v * (1 - v),
      along(base.rear, roof.rear) + (1 - u * u) * bow[1] + 0.004,
    );
  };
  for (const side of [-1, 1]) out.add(bar([-0.76, -0.38, 0, 0.38, 0.76].map((u) => at(u * side, 0.5 + u * 0.46)), 0.02, 5), "skin");
}
