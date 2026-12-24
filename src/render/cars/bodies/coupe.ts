import type { Design } from "../design";
import { bumper, engine, exhaust, handles, HEADS, lampPair, mirrors, onEnd, plate, wipers } from "../fittings";
import { block } from "../shapes";

const EXHAUSTS = [[-0.5, -0.24, 2.08], [0.5, -0.24, 2.08]] as const;

/** Low wedge with pop-up lamps, glass roof panels, louvres and a big wing. */
export const coupe: Design = {
  hull: {
    nose: { z: -2.02, rake: 0.1 },
    tail: { z: 1.98, rake: -0.04 },
    half: [[-2.02, 0.7], [-1.86, 0.78], [-1.3, 0.83], [0, 0.835], [1.3, 0.845], [1.8, 0.82], [1.98, 0.77]],
    belt: [[-2.02, 0.12], [-1.72, 0.22], [-1.2, 0.34], [-0.6, 0.38], [0.6, 0.41], [1.98, 0.45]],
    crown: [[-2.02, 0.01], [-1.2, 0.035], [1.9, 0.025]],
    sill: [[-2.02, -0.18], [-1.7, -0.27], [1.6, -0.27], [1.98, -0.16]],
    tuck: { low: 0.07, high: 0.07 },
    creases: [0.05, 0.17],
    shoulder: 0.05,
    flare: 0.13,
    lines: [0.6, 0.36],
    door: [-0.6, 0.5],
    bonnet: [-1.8, -0.8],
    slot: ({ zone, y, z }) => {
      switch (zone) {
        case "edge": return "trim";
        case "lower": return "second";
        case "middle": return Math.abs(z) < 0.85 && y < 0.14 ? "accent" : "paint";
        case "nose": case "tail": return y < 0.05 ? "second" : "paint";
        default: return "paint";
      }
    },
  },
  cabin: {
    base: { front: -0.78, rear: 1.72, halfFront: 0.7, halfRear: 0.62 },
    roof: { front: 0.04, rear: 0.74, halfFront: 0.55, halfRear: 0.54, yFront: 0.81, yRear: 0.81 },
    crown: 0.02,
    bow: [0.09, 0.02],
    pillar: 0.09,
    sides: [[0.05, "paint"], [0.5, "glass"], [0.56, "paint"], [0.78, "glass"], [1, "paint"]],
    glass: [0.1, 0.88],
    rear: "glass",
    lines: [0.14],
    rows: [0.12, 0.88],
    roofSlot: (x, t) => (x > 0.14 && x < 0.9 && t > 0.12 && t < 0.88 ? "glass" : "paint"),
    frame: "paint",
  },
  wheel: { spokes: 5, spoke: [0.05, 0.11], rim: "rim", face: "rim", behind: "rimDark", dish: 0.045, hub: { slot: "rim", radius: 0.05 } },
  exhausts: EXHAUSTS,
  lamps: { head: [0.47, 0.24, -1.8], tail: [0.55, 0.26, 2.04] },
  beacon: [0, 0.87, 0.35],
  dress(out, hull) {
    bumper(out, hull, "nose", { y: -0.09, height: 0.15, depth: 0.07, slot: "second", wrap: 0.24, lip: "trim" });
    bumper(out, hull, "tail", { y: -0.05, height: 0.18, depth: 0.09, slot: "second", wrap: 0.24, lip: "trim" });
    onEnd(out, hull, "nose", "trim", { x: 0, y: 0.045, width: 1.24, height: 0.07, depth: 0.015 });
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.56, y: 0.045, width: 0.16, height: 0.055, depth: 0.025 });

    // Pop-up lamps, always up: they are half the character of the car.
    HEADS.forEach((head, i) => {
      const x = i === 0 ? -0.47 : 0.47;
      const z = -1.68;
      const y = hull.top(z, x) + 0.05;
      out.add(block(0.32, 0.15, 0.2, 0.025, [0.94, 0.7]), "paint", { at: [x, y, z + 0.03] });
      out.add(block(0.29, 0.115, 0.03, 0.008), "trim", { at: [x, y - 0.002, z - 0.07] });
      out.add(block(0.25, 0.09, 0.03, 0.01), head, { at: [x, y - 0.002, z - 0.085] });
    });
    for (const x of [-0.22, 0.22]) {
      for (const dz of [0, 0.09, 0.18]) {
        out.add(block(0.24, 0.018, 0.05, 0.005), "trim", { at: [x, hull.top(-1.25 + dz) + 0.004, -1.25 + dz], turn: [0.25, 0, 0], part: "bonnet" });
      }
    }
    engine(out, hull, -1.25, "accent");

    onEnd(out, hull, "tail", "trim", { x: 0, y: 0.25, width: 1.48, height: 0.17, depth: 0.02 });
    onEnd(out, hull, "tail", "tail", { x: 0, y: 0.285, width: 1.4, height: 0.055, depth: 0.035 });
    lampPair(out, hull, "tail", ["tail", "tail"], { x: 0.55, y: 0.22, width: 0.3, height: 0.06, depth: 0.035 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.33, y: 0.22, width: 0.1, height: 0.055, depth: 0.035 });
    plate(out, hull, "tail", 0.13, 0.02);
    for (const pipeEnd of EXHAUSTS) exhaust(out, pipeEnd, 0.055);

    // Louvres down the rear window.
    const from = { y: 0.81, z: 0.8 }, to = { y: 0.47, z: 1.66 };
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.7) / 6.6;
      out.add(block(1.06 + t * 0.12, 0.016, 0.15, 0.004), "trim", {
        at: [0, from.y + (to.y - from.y) * t + 0.035, from.z + (to.z - from.z) * t], turn: [0.12, 0, 0],
      });
    }
    out.add(block(1.62, 0.04, 0.3, 0.014, [1, 0.8]), "paint", { at: [0, 0.75, 1.88], turn: [-0.1, 0, 0], part: "spoiler" });
    out.addPair(block(0.03, 0.14, 0.34, 0.01), "second", { at: [0.81, 0.75, 1.88], part: "spoiler" });
    out.addPair(block(0.05, 0.28, 0.16, 0.014, [0.8, 0.7]), "trim", { at: [0.52, 0.6, 1.84], part: "spoiler" });
    out.addPair(block(0.03, 0.12, 0.26, 0.012), "trim", { at: [0.845, 0.28, 0.72] });
    mirrors(out, hull, -0.54, "paint");
    handles(out, hull, 0.36, "trim");
    wipers(out, hull, -0.84, 0.6);
  },
};
