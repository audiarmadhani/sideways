import type { Design } from "../design";
import { bumper, engine, exhaust, handles, lampPair, mirrors, onEnd, onTop, plate, roundel, roundLamp, wipers } from "../fittings";
import { block, dome } from "../shapes";

const STRIPE = [0.42, 0.24] as const;
const EXHAUSTS = [[-0.05, -0.25, 1.93], [0.05, -0.25, 1.93]] as const;

const FOUR = [[-0.05, 0.05, 0.034, 0.11], [0, -0.012, 0.15, 0.034], [0.038, 0, 0.034, 0.2]] as const;

/** Tiny upright box with a wheel at each corner, a white roof and a face like a startled frog. */
export const pip: Design = {
  hull: {
    nose: { z: -1.84, rake: 0.06 },
    tail: { z: 1.84, rake: 0.08 },
    half: [[-1.84, 0.64], [-1.72, 0.73], [-1.4, 0.785], [1.4, 0.785], [1.72, 0.74], [1.84, 0.66]],
    belt: [[-1.84, 0.3], [-1.6, 0.39], [-0.8, 0.44], [1.4, 0.47], [1.84, 0.42]],
    crown: [[-1.84, 0.03], [-1.4, 0.07], [-0.8, 0.05], [1.84, 0.03]],
    sill: [[-1.84, -0.18], [-1.6, -0.22], [1.6, -0.22], [1.84, -0.16]],
    tuck: { low: 0.06, high: 0.045 },
    creases: [0.04, 0.24],
    shoulder: 0.05,
    flare: 0.13,
    lines: STRIPE,
    door: [-0.62, 0.36],
    bonnet: [-1.74, -0.82],
    slot: ({ zone, x, z }) => {
      if (zone === "edge") return "trim";
      if (zone === "top" && z < -0.7 && x < STRIPE[0] && x > STRIPE[1]) return "second";
      return "paint";
    },
  },
  cabin: {
    base: { front: -0.76, rear: 1.68, halfFront: 0.66, halfRear: 0.645 },
    roof: { front: -0.38, rear: 1.32, halfFront: 0.6, halfRear: 0.57, yFront: 1.02, yRear: 1.0 },
    crown: 0.05,
    bow: [0.08, 0.06],
    pillar: 0.09,
    sides: [[0.04, "paint"], [0.44, "glass"], [0.48, "trim"], [0.88, "glass"], [1, "paint"]],
    glass: [0.12, 0.84],
    rear: "glass",
    lines: [0.5],
    rows: [0.5],
    roofSlot: () => "second",
    frame: "paint",
  },
  wheel: { spokes: 8, spoke: [0.05, 0.075], rim: "rim", face: "rim", behind: "dark", dish: 0.02, hub: { slot: "rimDark", radius: 0.05 } },
  exhausts: EXHAUSTS,
  lamps: { head: [0.5, 0.17, -1.86], tail: [0.56, 0.16, 1.84] },
  beacon: [0, 1.09, 0.5],
  dress(out, hull) {
    bumper(out, hull, "nose", { y: -0.09, height: 0.085, depth: 0.07, slot: "chrome", wrap: 0.12 });
    bumper(out, hull, "tail", { y: -0.07, height: 0.085, depth: 0.07, slot: "chrome", wrap: 0.12 });
    const front = hull.end("nose", -0.05) - 0.1;
    out.addPair(block(0.05, 0.15, 0.05, 0.015), "chrome", { at: [0.42, -0.06, front], part: "frontBumper" });

    // Grille, lamps in the wings and two more on the bumper.
    onEnd(out, hull, "nose", "chrome", { x: 0, y: 0.12, width: 0.7, height: 0.24, depth: 0.025 });
    onEnd(out, hull, "nose", "dark", { x: 0, y: 0.12, width: 0.64, height: 0.19, depth: 0.031 });
    for (const y of [0.06, 0.1, 0.14, 0.18]) onEnd(out, hull, "nose", "chrome", { x: 0, y, width: 0.62, height: 0.012, depth: 0.036 });
    for (const x of [-0.5, 0.5]) roundLamp(out, x < 0 ? "headLeft" : "headRight", 0.115, [x, 0.15, hull.end("nose", 0.15) - 0.03]);
    for (const x of [-0.17, 0.17]) roundLamp(out, x < 0 ? "headLeft" : "headRight", 0.088, [x, 0.055, front - 0.02], "chrome", "frontBumper");
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.55, y: -0.01, width: 0.08, height: 0.05, depth: 0.03 });
    // Two leather straps keep the bonnet shut.
    for (const x of [-0.33, 0.33]) onTop(out, hull, block(0.035, 0.014, 0.2, 0), "seat", [x, -1.62], 0.008, "bonnet");
    engine(out, hull, -1.3, "accent");

    lampPair(out, hull, "tail", ["tail", "tail"], { x: 0.56, y: 0.14, width: 0.11, height: 0.16, depth: 0.03 });
    lampPair(out, hull, "tail", ["amber", "amber"], { x: 0.56, y: 0.25, width: 0.11, height: 0.06, depth: 0.03 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.42, y: 0.08, width: 0.09, height: 0.05, depth: 0.03 });
    onEnd(out, hull, "tail", "chrome", { x: 0, y: 0.25, width: 0.42, height: 0.03, depth: 0.03 });
    plate(out, hull, "tail", 0.15, 0.03);
    for (const pipeEnd of EXHAUSTS) exhaust(out, pipeEnd, 0.04);

    out.add(block(1.02, 0.03, 0.18, 0, [0.94, 1]), "second", { at: [0, 1.045, 1.34], turn: [0.06, 0, 0], part: "spoiler" });
    mirrors(out, hull, -0.6, "chrome");
    handles(out, hull, 0.24, "chrome");
    for (const face of ["leftDoor", "rightDoor"] as const) roundel(out, hull, face, FOUR);
    // Hinges on the outside, as on the first ones.
    for (const [x, y] of [[0.765, 0.32], [0.785, 0.1]] as const) out.addPair(block(0.03, 0.05, 0.06, 0), "paint", { at: [x, y, -0.66] });
    out.add(dome(0.045, 0.02, 9).rotateY(Math.PI / 2), "chrome", { at: [-0.79, 0.36, 1.5] });
    wipers(out, hull, -0.84, 0.95);
  },
};
