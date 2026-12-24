import type { Design } from "../design";
import { bumper, exhaust, handles, HEADS, lampPair, mirrors, onEnd, plate, roundLamp, wipers } from "../fittings";
import { block, dome, slab } from "../shapes";

const EXHAUST = [0.46, -0.21, 2.02] as const;

/** Round lamps on raised wings, one curve from roof to tail, wide hips and a tray over the engine. */
export const elfer: Design = {
  hull: {
    nose: { z: -1.93, rake: 0.1 },
    tail: { z: 1.93, rake: 0.14 },
    half: [[-1.93, 0.62], [-1.82, 0.7], [-1.55, 0.79], [-1.2, 0.83], [-0.5, 0.785], [0.35, 0.785], [0.85, 0.855], [1.25, 0.885], [1.6, 0.86], [1.84, 0.76], [1.93, 0.66]],
    belt: [[-1.93, 0.1], [-1.8, 0.29], [-1.5, 0.36], [-1.1, 0.375], [-0.4, 0.37], [0.5, 0.385], [1.2, 0.43], [1.65, 0.36], [1.93, 0.24]],
    crown: [[-1.93, 0.02], [-1.8, -0.05], [-1.3, -0.055], [-0.85, 0.005], [-0.6, 0.04], [0.8, 0.02], [1.93, 0.03]],
    sill: [[-1.93, -0.16], [-1.65, -0.26], [1.6, -0.26], [1.93, -0.14]],
    tuck: { low: 0.06, high: 0.09 },
    creases: [0.04, 0.2],
    wedge: true,
    shoulder: 0.09,
    flare: 0.12,
    lines: [0.47, 0.24],
    door: [-0.52, 0.4],
    bonnet: [-1.72, -0.78],
    slot: ({ zone }) => (zone === "edge" ? "trim" : "paint"),
  },
  cabin: {
    base: { front: -0.68, rear: 1.66, halfFront: 0.66, halfRear: 0.52 },
    roof: { front: -0.12, rear: 0.5, halfFront: 0.52, halfRear: 0.51, yFront: 0.77, yRear: 0.765 },
    crown: 0.045,
    bow: [0.09, 0.05],
    pillar: 0.08,
    sides: [[0.04, "paint"], [0.45, "glass"], [0.49, "paint"], [0.72, "glass"], [1, "paint"]],
    glass: [0.12, 0.88],
    rear: "glass",
    lines: [0.5],
    rows: [0.3, 0.7],
    roofSlot: () => "paint",
    frame: "paint",
    fastback: 0.075,
  },
  wheel: { spokes: 5, spoke: [0.05, 0.125], rim: "rim", face: "rim", behind: "dark", dish: 0.04, hub: { slot: "trim", radius: 0.05 } },
  exhausts: [EXHAUST],
  lamps: { head: [0.56, 0.22, -1.89], tail: [0.55, 0.12, 1.95] },
  beacon: [0, 0.84, 0.15],
  dress(out, hull) {
    bumper(out, hull, "nose", { y: -0.02, height: 0.13, depth: 0.09, slot: "paint", strip: "trim", wrap: 0.2, lip: "trim" });
    bumper(out, hull, "tail", { y: -0.04, height: 0.14, depth: 0.1, slot: "paint", strip: "trim", wrap: 0.22, lip: "trim" });
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.46, y: 0.005, width: 0.22, height: 0.045, depth: 0.105, part: "frontBumper" });

    // Lamps at the front of the wings, which run back from them as two ridges.
    HEADS.forEach((head, i) => {
      const x = i === 0 ? -0.56 : 0.56;
      out.add(dome(0.135, 0.75, 14).rotateY(Math.PI).rotateX(-0.06), "paint", { at: [x, 0.225, -1.84] });
      roundLamp(out, head, 0.113, [x, 0.225, -1.85]);
    });
    out.add(block(0.62, 0.012, 0.05, 0), "trim", { at: [0, hull.top(-0.83) + 0.004, -0.83], part: "bonnet" });

    // The tray over the engine, with its grille and rubber rim.
    out.add(block(1.2, 0.05, 0.4, 0.018, [0.98, 0.95]), "paint", { at: [0, 0.475, 1.8], turn: [-0.08, 0, 0], part: "spoiler" });
    out.add(block(0.62, 0.02, 0.22, 0), "trim", { at: [0, 0.5, 1.76], turn: [-0.08, 0, 0], part: "spoiler" });
    out.add(block(1.34, 0.065, 0.07, 0.022), "trim", { at: [0, 0.51, 2.01], part: "spoiler" });
    out.addPair(block(0.07, 0.065, 0.44, 0.022), "trim", { at: [0.635, 0.492, 1.82], turn: [-0.08, 0.07, 0], part: "spoiler" });
    out.add(slab([[1.45, 0.36], [1.62, 0.47], [1.95, 0.47], [1.9, 0.24], [1.5, 0.24]], 0.9), "paint", { part: "spoiler" });

    // One red band across the tail, brighter lamps at its ends.
    onEnd(out, hull, "tail", "trim", { x: 0, y: 0.12, width: 1.36, height: 0.125, depth: 0.02 });
    onEnd(out, hull, "tail", "tail", { x: 0, y: 0.12, width: 0.86, height: 0.085, depth: 0.03 });
    lampPair(out, hull, "tail", ["tail", "tail"], { x: 0.5, y: 0.12, width: 0.15, height: 0.1, depth: 0.035 });
    lampPair(out, hull, "tail", ["amber", "amber"], { x: 0.625, y: 0.12, width: 0.08, height: 0.1, depth: 0.035 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.395, y: 0.12, width: 0.045, height: 0.085, depth: 0.035 });
    plate(out, hull, "tail", -0.03, 0.12, 0, "rearBumper");
    out.addPair(block(0.09, 0.1, 0.05, 0.02), "trim", { at: [0.32, -0.03, 2.005], part: "rearBumper" });
    exhaust(out, EXHAUST, 0.05);
    exhaust(out, [-EXHAUST[0], EXHAUST[1], EXHAUST[2]], 0.05);

    // Stone guard in front of the rear wheels.
    out.addPair(slab([[-0.05, -0.2], [-0.02, 0.1], [0.03, 0.1], [0.03, -0.2]], 0.012), "dark", { at: [0.853, 0, 0.74], turn: [0, 0.2, 0] });
    out.addPair(block(0.04, 0.05, 0.94, 0.012), "trim", { at: [0.75, -0.24, -0.02] });
    mirrors(out, hull, -0.5, "paint");
    handles(out, hull, 0.28, "trim");
    wipers(out, hull, -0.68, 0.6);
  },
};
