import type { Design } from "../design";
import { bumper, engine, exhaust, handles, lampPair, mirrors, onEnd, plate, roundel, roundLamp, wipers } from "../fittings";
import { block } from "../shapes";

const EXHAUSTS = [[-0.5, -0.24, 2.1], [-0.38, -0.24, 2.1]] as const;

const FIVE = [
  [0, 0.086, 0.12, 0.034], [-0.043, 0.045, 0.034, 0.09], [0, 0.002, 0.12, 0.034], [0.043, -0.04, 0.034, 0.09], [0, -0.084, 0.12, 0.034],
] as const;

/** Crisp three-box touring car: blistered arches, four round lamps, a boot wing and lattice wheels. */
export const bahn: Design = {
  hull: {
    nose: { z: -1.96, rake: -0.03 },
    tail: { z: 2.0, rake: 0.03 },
    half: [[-1.96, 0.74], [-1.8, 0.775], [-1.2, 0.79], [1.3, 0.79], [1.85, 0.775], [2.0, 0.75]],
    belt: [[-1.96, 0.32], [-0.9, 0.385], [0.4, 0.4], [1.3, 0.42], [2.0, 0.43]],
    crown: [[-1.96, 0.015], [-1.2, 0.03], [2.0, 0.015]],
    sill: [[-1.96, -0.22], [-1.6, -0.27], [1.6, -0.27], [2.0, -0.2]],
    tuck: { low: 0.05, high: 0.05 },
    creases: [0.05, 0.22],
    shoulder: 0.03,
    flare: 0.15,
    lines: [0.58],
    door: [-0.62, 0.42],
    bonnet: [-1.86, -0.84],
    slot: ({ zone }) => (zone === "edge" ? "trim" : "paint"),
  },
  cabin: {
    base: { front: -0.74, rear: 1.36, halfFront: 0.68, halfRear: 0.67 },
    roof: { front: -0.16, rear: 0.84, halfFront: 0.585, halfRear: 0.575, yFront: 0.88, yRear: 0.88 },
    crown: 0.02,
    bow: [0.06, 0.04],
    pillar: 0.08,
    sides: [[0.04, "paint"], [0.47, "glass"], [0.51, "trim"], [0.82, "glass"], [1, "paint"]],
    glass: [0.09, 0.88],
    rear: "glass",
    lines: [0.5],
    rows: [0.5],
    roofSlot: () => "paint",
    frame: "paint",
  },
  wheel: { spokes: 20, spoke: [0.022, 0.018], cross: 0.42, rim: "rim", face: "rim", behind: "rimDark", dish: 0.02, hub: { slot: "rim", radius: 0.06 } },
  exhausts: EXHAUSTS,
  lamps: { head: [0.5, 0.18, -2.0], tail: [0.55, 0.24, 2.0] },
  beacon: [0, 0.94, 0.5],
  dress(out, hull) {
    bumper(out, hull, "nose", { y: -0.05, height: 0.19, depth: 0.1, slot: "paint", strip: "trim", wrap: 0.24, lip: "trim" });
    bumper(out, hull, "tail", { y: -0.02, height: 0.2, depth: 0.09, slot: "paint", strip: "trim", wrap: 0.26 });
    const front = hull.end("nose", -0.1) - 0.1;
    out.add(block(0.7, 0.06, 0.03, 0), "dark", { at: [0, -0.105, front], part: "frontBumper" });

    // Lamps and grille share one dark strip across a nose that leans forward.
    onEnd(out, hull, "nose", "trim", { x: 0, y: 0.185, width: 1.4, height: 0.2, depth: 0.02 });
    const lampZ = hull.end("nose", 0.18) - 0.04;
    for (const x of [-0.57, -0.36, 0.36, 0.57]) roundLamp(out, x < 0 ? "headLeft" : "headRight", 0.078, [x, 0.185, lampZ]);
    for (const x of [-0.068, 0.068]) {
      onEnd(out, hull, "nose", "chrome", { x, y: 0.18, width: 0.125, height: 0.2, depth: 0.035 });
      onEnd(out, hull, "nose", "dark", { x, y: 0.18, width: 0.092, height: 0.165, depth: 0.041 });
    }
    engine(out, hull, -1.35, "accent");
    for (const face of ["leftDoor", "bonnet", "rightDoor"] as const) roundel(out, hull, face, FIVE);

    out.add(block(1.34, 0.04, 0.24, 0.014, [0.98, 0.86]), "paint", { at: [0, 0.625, 1.86], turn: [-0.08, 0, 0], part: "spoiler" });
    out.add(block(1.34, 0.016, 0.03, 0), "trim", { at: [0, 0.655, 1.97], part: "spoiler" });
    out.addPair(block(0.05, 0.17, 0.2, 0.012, [0.9, 0.9]), "paint", { at: [0.63, 0.53, 1.85], part: "spoiler" });

    lampPair(out, hull, "tail", ["tail", "tail"], { x: 0.52, y: 0.27, width: 0.36, height: 0.16, depth: 0.03 });
    lampPair(out, hull, "tail", ["amber", "amber"], { x: 0.65, y: 0.31, width: 0.1, height: 0.07, depth: 0.036 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.39, y: 0.24, width: 0.1, height: 0.07, depth: 0.036 });
    onEnd(out, hull, "tail", "trim", { x: 0, y: 0.25, width: 0.62, height: 0.13, depth: 0.018 });
    plate(out, hull, "tail", 0.25, 0.03);
    for (const pipeEnd of EXHAUSTS) exhaust(out, pipeEnd, 0.042);

    mirrors(out, hull, -0.56, "paint");
    handles(out, hull, 0.28, "trim");
    wipers(out, hull, -0.78, 0.7);
  },
};
