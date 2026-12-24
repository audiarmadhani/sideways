import type { Design } from "../design";
import { bumper, engine, exhaust, handles, HEADS, lampPair, mirrors, onEnd, onTop, plate, wipers } from "../fittings";
import { block } from "../shapes";

const EXHAUST = [0.46, -0.24, 2.05] as const;

/** Slim mid-80s liftback: pale over black, pop-up lamps, thin black bumpers and a long glass hatch. */
export const touge: Design = {
  hull: {
    nose: { z: -1.97, rake: 0.05 },
    tail: { z: 1.95, rake: 0.07 },
    half: [[-1.97, 0.75], [-1.85, 0.785], [-1.2, 0.805], [1.2, 0.81], [1.8, 0.79], [1.95, 0.755]],
    belt: [[-1.97, 0.2], [-1.65, 0.27], [-1.2, 0.335], [-0.6, 0.37], [0.6, 0.395], [1.95, 0.405]],
    crown: [[-1.97, 0.01], [-1.2, 0.03], [1.95, 0.02]],
    sill: [[-1.97, -0.17], [-1.65, -0.25], [1.6, -0.25], [1.95, -0.15]],
    tuck: { low: 0.05, high: 0.04 },
    creases: [0.1, 0.19],
    shoulder: 0.035,
    flare: 0.1,
    lines: [0.6, 0.3],
    door: [-0.6, 0.52],
    bonnet: [-1.82, -0.8],
    // The black half stays black whatever the paint: the two-tone is the car.
    slot: ({ zone, y }) => {
      switch (zone) {
        case "edge": case "lower": return "trim";
        case "nose": case "tail": return y < 0.1 ? "trim" : "paint";
        default: return "paint";
      }
    },
  },
  cabin: {
    base: { front: -0.74, rear: 1.74, halfFront: 0.7, halfRear: 0.64 },
    roof: { front: -0.14, rear: 0.78, halfFront: 0.56, halfRear: 0.55, yFront: 0.83, yRear: 0.82 },
    crown: 0.015,
    bow: [0.05, 0.03],
    pillar: 0.075,
    sides: [[0.035, "paint"], [0.48, "glass"], [0.515, "trim"], [0.74, "glass"], [0.8, "trim"], [1, "paint"]],
    glass: [0.07, 0.9],
    rear: "glass",
    lines: [0.5],
    rows: [0.5],
    roofSlot: () => "paint",
    frame: "paint",
  },
  wheel: { spokes: 8, spoke: [0.07, 0.04], rim: "rim", face: "trim", behind: "dark", dish: 0.05, hub: { slot: "metal", radius: 0.05 } },
  exhausts: [EXHAUST],
  lamps: { head: [0.53, 0.34, -1.76], tail: [0.54, 0.24, 1.94] },
  beacon: [0, 0.88, 0.2],
  dress(out, hull) {
    bumper(out, hull, "nose", { y: -0.03, height: 0.13, depth: 0.09, slot: "trim", strip: "metal", wrap: 0.22, lip: "trim" });
    bumper(out, hull, "tail", { y: -0.01, height: 0.13, depth: 0.09, slot: "trim", strip: "metal", wrap: 0.26 });
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.55, y: 0.07, width: 0.3, height: 0.055, depth: 0.03 });
    onEnd(out, hull, "nose", "dark", { x: 0, y: 0.07, width: 0.72, height: 0.055, depth: 0.012 });

    HEADS.forEach((head, i) => {
      const x = i === 0 ? -0.53 : 0.53;
      const z = -1.68;
      const y = hull.top(z, x) + 0.055;
      out.add(block(0.36, 0.17, 0.2, 0.012, [1, 0.72]), "paint", { at: [x, y, z + 0.02] });
      out.add(block(0.34, 0.135, 0.02, 0.004), "trim", { at: [x, y, z - 0.075] });
      out.add(block(0.27, 0.105, 0.03, 0.01), head, { at: [x, y, z - 0.085] });
    });
    // The shut line of the lamp panel, and two rows of slots by the windscreen.
    onTop(out, hull, block(0.62, 0.006, 0.012, 0), "trim", [0, -1.56], 0.002, "bonnet");
    for (const x of [-0.36, 0.36]) onTop(out, hull, block(0.3, 0.012, 0.045, 0), "trim", [x, -0.88], 0.004, "bonnet");
    engine(out, hull, -1.25, "accent");

    // Rubbing strip along the black half.
    out.addPair(block(0.03, 0.035, 1.5, 0.008), "dark", { at: [hull.half(0) + 0.002, 0.02, 0] });
    onEnd(out, hull, "tail", "trim", { x: 0, y: 0.235, width: 1.46, height: 0.17, depth: 0.02 });
    lampPair(out, hull, "tail", ["tail", "tail"], { x: 0.52, y: 0.24, width: 0.3, height: 0.125, depth: 0.035 });
    lampPair(out, hull, "tail", ["amber", "amber"], { x: 0.695, y: 0.24, width: 0.05, height: 0.125, depth: 0.035 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.335, y: 0.24, width: 0.065, height: 0.125, depth: 0.035 });
    plate(out, hull, "tail", 0.24, 0.03);
    exhaust(out, EXHAUST, 0.05);

    // Rubber lip on the edge of the hatch.
    out.add(block(1.34, 0.06, 0.13, 0.016, [0.97, 0.55]), "trim", { at: [0, hull.top(1.82) + 0.035, 1.82], turn: [-0.14, 0, 0], part: "spoiler" });
    mirrors(out, hull, -0.52, "trim");
    handles(out, hull, 0.38, "trim");
    wipers(out, hull, -0.8, 0.62);
  },
};
