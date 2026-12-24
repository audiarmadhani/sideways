import type { Design } from "../design";
import { exhaust, HEADS, lampPair, mirrors, onDoors, onEnd, onTop, plate, wipers } from "../fittings";
import { block, slab } from "../shapes";

const EXHAUSTS = [[-0.24, -0.19, 1.97], [-0.13, -0.19, 1.97], [0.13, -0.19, 1.97], [0.24, -0.19, 1.97]] as const;
type Outline = readonly (readonly [z: number, y: number])[];

/** The slanted flares around the rear wheels: straight cuts outside, the round arch inside. */
const REAR_FLARE: readonly Outline[] = [
  [[0.66, -0.26], [0.86, 0.2], [0.95, 0.12], [0.845, -0.06], [0.83, -0.26]],
  [[0.86, 0.2], [1.02, 0.36], [1.12, 0.225], [0.95, 0.12]],
  [[1.02, 0.36], [1.56, 0.36], [1.39, 0.225], [1.12, 0.225]],
  [[1.56, 0.36], [1.72, 0.2], [1.55, 0.12], [1.39, 0.225]],
  [[1.72, 0.2], [1.8, -0.18], [1.67, -0.18], [1.655, -0.06], [1.55, 0.12]],
];
const FRONT_FLARE: readonly Outline[] = [
  [[-1.8, -0.2], [-1.7, 0.16], [-1.55, 0.12], [-1.655, -0.06], [-1.67, -0.2]],
  [[-1.7, 0.16], [-1.48, 0.31], [-1.39, 0.225], [-1.55, 0.12]],
  [[-1.48, 0.31], [-1.02, 0.31], [-1.11, 0.225], [-1.39, 0.225]],
  [[-1.02, 0.31], [-0.8, 0.12], [-0.95, 0.12], [-1.11, 0.225]],
  [[-0.8, 0.12], [-0.7, -0.24], [-0.83, -0.24], [-0.845, -0.06], [-0.95, 0.12]],
];

/** One straight line from the nose over the windscreen, and everything behind it built around the engine. */
export const toro: Design = {
  hull: {
    nose: { z: -2.05, rake: 0.05 },
    tail: { z: 1.86, rake: -0.12 },
    half: [[-2.05, 0.66], [-1.95, 0.73], [-1.3, 0.83], [-0.5, 0.815], [0.4, 0.84], [0.8, 0.885], [1.6, 0.87], [1.86, 0.76]],
    belt: [[-2.05, 0.03], [-1.28, 0.315], [-0.8, 0.345], [0.2, 0.36], [0.7, 0.43], [1.25, 0.46], [1.86, 0.43]],
    crown: [[-2.05, 0.005], [-1.2, 0.015], [-0.8, 0.03], [0.3, 0.02], [1.86, 0.015]],
    sill: [[-2.05, -0.15], [-1.75, -0.28], [1.6, -0.28], [1.86, -0.12]],
    tuck: { low: 0.09, high: 0.1 },
    creases: [0.08, 0.22],
    wedge: true,
    shoulder: 0.03,
    flare: 0.03,
    lines: [0.52, 0.3],
    door: [-0.68, 0.36],
    bonnet: [-1.9, -1.05],
    slot: ({ zone, y }) => {
      if (zone === "edge") return "trim";
      if (zone === "tail") return y < 0.02 ? "dark" : "paint";
      return "paint";
    },
  },
  cabin: {
    base: { front: -0.8, rear: 1.5, halfFront: 0.67, halfRear: 0.5 },
    roof: { front: -0.05, rear: 0.4, halfFront: 0.43, halfRear: 0.42, yFront: 0.64, yRear: 0.64 },
    crown: 0.005,
    bow: [0.08, 0],
    pillar: 0.07,
    sides: [[0.04, "paint"], [0.4, "glass"], [0.44, "paint"], [0.56, "glass"], [1, "paint"]],
    glass: [0.08, 0.92],
    rear: "trim",
    lines: [0.4],
    rows: [],
    roofSlot: () => "paint",
    frame: "paint",
  },
  wheel: {
    spokes: 0, spoke: [0.05, 0.05], rim: "rim", face: "rim", behind: "rimDark", dish: 0.02,
    hub: { slot: "metal", radius: 0.045 }, holes: { count: 5, radius: 0.05, at: 0.135 },
  },
  exhausts: EXHAUSTS,
  lamps: { head: [0.5, -0.04, -2.05], tail: [0.5, 0.2, 1.96] },
  beacon: [0, 0.67, 0.18],
  dress(out, hull) {
    onEnd(out, hull, "nose", "trim", { x: 0, y: -0.125, width: 1.36, height: 0.06, depth: 0.05, part: "frontBumper" });
    out.add(block(1.42, 0.03, 0.22, 0), "trim", { at: [0, -0.165, -1.98], part: "frontBumper" });
    lampPair(out, hull, "nose", HEADS, { x: 0.45, y: -0.05, width: 0.27, height: 0.055, depth: 0.02 });
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.25, y: -0.05, width: 0.11, height: 0.055, depth: 0.02 });
    // Lids of the pop-up lamps, square to the car on the sloping nose.
    for (const x of [-0.5, 0.5]) {
      onTop(out, hull, block(0.36, 0.012, 0.2, 0), "trim", [x, -1.6], 0.003);
      onTop(out, hull, block(0.34, 0.014, 0.18, 0), "paint", [x, -1.6], 0.006);
    }
    onTop(out, hull, block(0.6, 0.012, 0.12, 0), "trim", [0, -1.17], 0.004, "bonnet");

    // Bolted-on arches.
    for (const outline of REAR_FLARE) out.addPair(slab(outline, 0.16), "paint", { at: [0.86, 0, 0] });
    for (const outline of FRONT_FLARE) out.addPair(slab(outline, 0.14), "paint", { at: [0.845, 0, 0] });

    // The long duct in the door, and the box behind the window that feeds the radiators.
    onDoors(out, slab([[-0.42, 0.115], [0.35, 0.2], [0.35, 0.02]], 0.02), "dark", [0.836, 0, 0], 0.03);
    out.addPair(slab([[0.37, 0.2], [0.6, 0.2], [0.6, 0.02], [0.37, 0.02]], 0.02), "dark", { at: [0.836, 0, 0], turn: [0, 0.03, 0] });
    out.addPair(slab([[0.36, 0.4], [0.44, 0.6], [0.92, 0.565], [1.2, 0.44]], 0.26), "paint", { at: [0.61, 0, 0] });
    out.addPair(slab([[0.36, 0.41], [0.428, 0.58], [0.47, 0.58], [0.42, 0.41]], 0.21), "dark", { at: [0.61, 0, -0.012] });

    // Slats over the engine, between two rails that run on from the roof.
    for (let i = 0; i < 8; i++) {
      const t = (i + 0.7) / 8;
      out.add(block(0.76, 0.014, 0.085, 0), "metal", { at: [0, 0.66 - 0.16 * t, 0.44 + 1.04 * t], turn: [-0.12, 0, 0] });
    }
    out.addPair(slab([[0.36, 0.62], [0.42, 0.68], [1.62, 0.5], [1.7, 0.44], [1.4, 0.42]], 0.06), "paint", { at: [0.42, 0, 0] });

    // Tail: a dark cut-out with slanted lamps.
    onEnd(out, hull, "tail", "dark", { x: 0, y: 0.2, width: 1.5, height: 0.24, depth: 0.012 });
    lampPair(out, hull, "tail", ["tail", "tail"], { x: 0.52, y: 0.21, width: 0.26, height: 0.13, depth: 0.03 });
    lampPair(out, hull, "tail", ["amber", "amber"], { x: 0.69, y: 0.21, width: 0.07, height: 0.13, depth: 0.03 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.35, y: 0.21, width: 0.07, height: 0.13, depth: 0.03 });
    plate(out, hull, "tail", 0.2, 0.02);
    out.add(block(1.44, 0.09, 0.1, 0.02), "trim", { at: [0, 0.01, 1.93], part: "rearBumper" });
    out.add(block(1.1, 0.1, 0.06, 0.015), "dark", { at: [0, -0.1, 1.88], part: "rearBumper" });
    for (const pipeEnd of EXHAUSTS) exhaust(out, pipeEnd, 0.045);

    // The wing: two swept halves meeting in the middle, on two thin legs.
    for (const side of [-1, 1]) {
      const half = slab([[1.42, 0], [1.42, 0.34], [1.78, 0.86], [2.04, 0.86], [1.86, 0]], 0.04).rotateZ(-side * Math.PI / 2);
      out.add(half, "paint", { at: [0, 0.76, 0], turn: [0, 0, side * 0.06], part: "spoiler" });
    }
    out.addPair(slab([[1.7, 0.74], [1.8, 0.9], [2.1, 0.9], [2.1, 0.74]], 0.03), "paint", { at: [0.87, 0, 0], part: "spoiler" });
    out.addPair(slab([[1.5, 0.45], [1.58, 0.77], [1.76, 0.77], [1.76, 0.44]], 0.03), "trim", { at: [0.34, 0, 0], part: "spoiler" });
    mirrors(out, hull, -0.62, "trim");
    wipers(out, hull, -0.72, 0.35);
  },
};
