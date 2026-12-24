import type { Design } from "../design";
import { bumper, engine, exhaust, handles, HEADS, lampPair, mirrors, onEnd, plate, roundLamp, wipers } from "../fittings";
import { block } from "../shapes";

const STRIPE = [0.3, 0.12] as const;
const EXHAUST = [-0.42, -0.24, 2.04] as const;

/** Boxy hot hatch: upright tail, twin stripes, spot lamps and a roof wing. */
export const hatch: Design = {
  hull: {
    nose: { z: -1.95, rake: 0.05 },
    tail: { z: 1.94, rake: 0.04 },
    half: [[-1.95, 0.75], [-1.8, 0.81], [-1.3, 0.835], [1.3, 0.835], [1.8, 0.81], [1.95, 0.77]],
    belt: [[-1.95, 0.31], [-1, 0.4], [0, 0.42], [1.95, 0.45]],
    crown: [[-1.95, 0.02], [-1.2, 0.05], [1.9, 0.03]],
    sill: [[-1.95, -0.2], [-1.6, -0.25], [1.6, -0.25], [1.95, -0.18]],
    tuck: { low: 0.05, high: 0.05 },
    creases: [0.03, 0.2],
    shoulder: 0.05,
    flare: 0.12,
    lines: [0.6, ...STRIPE],
    door: [-0.62, 0.42],
    bonnet: [-1.84, -0.84],
    slot: ({ zone, x, y }) => {
      if (zone === "edge") return "trim";
      if (zone === "lower" && y < 0.02) return "trim";
      if (zone === "top" && x < STRIPE[0] && x > STRIPE[1]) return "second";
      return "paint";
    },
  },
  cabin: {
    base: { front: -0.78, rear: 1.86, halfFront: 0.72, halfRear: 0.7 },
    roof: { front: -0.12, rear: 1.5, halfFront: 0.6, halfRear: 0.585, yFront: 0.89, yRear: 0.89 },
    crown: 0.025,
    bow: [0.07, 0.03],
    pillar: 0.1,
    sides: [[0.05, "paint"], [0.45, "glass"], [0.5, "trim"], [0.8, "glass"], [1, "paint"]],
    glass: [0.1, 0.86],
    rear: "glass",
    lines: [0.5, 0.2],
    rows: [0.12, 0.5, 0.62],
    roofSlot: (x, t) => (x < 0.5 && t > 0.12 && t < 0.5 ? "glass" : x < 0.5 && x > 0.2 ? "second" : "paint"),
    frame: "paint",
  },
  wheel: { spokes: 4, spoke: [0.12, 0.15], rim: "rim", face: "rim", behind: "rimDark", dish: 0.02, hub: { slot: "rimDark", radius: 0.045 } },
  exhausts: [EXHAUST],
  lamps: { head: [0.54, 0.17, -2.0], tail: [0.55, 0.24, 1.99] },
  beacon: [0, 0.96, 0.9],
  dress(out, hull) {
    bumper(out, hull, "nose", { y: -0.06, height: 0.17, depth: 0.09, slot: "trim", strip: "accent", wrap: 0.22, lip: "trim" });
    bumper(out, hull, "tail", { y: -0.04, height: 0.17, depth: 0.09, slot: "trim", strip: "accent", wrap: 0.22 });
    onEnd(out, hull, "nose", "trim", { x: 0, y: 0.17, width: 1.42, height: 0.19, depth: 0.02 });
    lampPair(out, hull, "nose", HEADS, { x: 0.52, y: 0.175, width: 0.3, height: 0.15, depth: 0.04 });
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.71, y: 0.175, width: 0.055, height: 0.15, depth: 0.045 });
    for (const y of [0.125, 0.175, 0.225]) onEnd(out, hull, "nose", y === 0.175 ? "accent" : "metal", { x: 0, y, width: 0.68, height: 0.014, depth: 0.03 });
    const lampZ = hull.end("nose", 0.1) - 0.13;
    for (const x of [-0.19, 0.19]) {
      roundLamp(out, x < 0 ? "headLeft" : "headRight", 0.085, [x, 0.12, lampZ], "trim", "frontBumper");
    }
    out.add(block(0.52, 0.16, 0.3, 0.03, [0.85, 0.7]), "trim", { at: [0, hull.top(-1.05) + 0.02, -1.08], turn: [0.09, 0, 0], part: "bonnet" });
    engine(out, hull, -1.35, "accent");

    onEnd(out, hull, "tail", "trim", { x: 0, y: 0.24, width: 1.46, height: 0.2, depth: 0.02 });
    lampPair(out, hull, "tail", ["tail", "tail"], { x: 0.55, y: 0.245, width: 0.3, height: 0.16, depth: 0.035 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.35, y: 0.245, width: 0.07, height: 0.15, depth: 0.035 });
    lampPair(out, hull, "tail", ["amber", "amber"], { x: 0.73, y: 0.245, width: 0.05, height: 0.16, depth: 0.035 });
    plate(out, hull, "tail", 0.24, 0.03);
    exhaust(out, EXHAUST, 0.05);

    out.add(block(1.2, 0.045, 0.3, 0.015, [0.96, 0.9]), "trim", { at: [0, 0.955, 1.56], turn: [-0.1, 0, 0], part: "spoiler" });
    out.addPair(block(0.05, 0.08, 0.2, 0.01), "trim", { at: [0.5, 0.92, 1.5], part: "spoiler" });
    mirrors(out, hull, -0.56, "trim");
    handles(out, hull, 0.28, "trim");
    wipers(out, hull, -0.82, 0.7);
  },
};
