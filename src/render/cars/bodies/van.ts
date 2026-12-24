import type { Design } from "../design";
import { bumper, engine, exhaust, handles, HEADS, lampPair, mirrors, onEnd, plate, point, wipers } from "../fittings";
import { bar, block, rod } from "../shapes";

const EXHAUST = [0.5, -0.26, 2.02] as const;
const ROOF = 1.3;

/** Slab-sided delivery van with a loaded roof rack and a spare wheel on the back. */
export const van: Design = {
  hull: {
    nose: { z: -1.93, rake: 0.06 },
    tail: { z: 1.96, rake: 0.01 },
    half: [[-1.93, 0.76], [-1.76, 0.82], [-1.2, 0.84], [1.7, 0.84], [1.96, 0.81]],
    belt: [[-1.93, 0.38], [-1.4, 0.46], [1.96, 0.47]],
    crown: [[-1.93, 0.02], [-1.2, 0.03], [1.96, 0.02]],
    sill: [[-1.93, -0.2], [-1.6, -0.24], [1.96, -0.22]],
    tuck: { low: 0.04, high: 0.025 },
    creases: [0.02, 0.24],
    shoulder: 0.025,
    flare: 0.1,
    lines: [0.6],
    door: [-0.76, 0.1],
    bonnet: [-1.84, -1.5],
    slot: ({ zone }) => {
      switch (zone) {
        case "edge": return "trim";
        case "lower": return "second";
        case "middle": return "accent";
        default: return "paint";
      }
    },
  },
  cabin: {
    base: { front: -1.56, rear: 1.95, halfFront: 0.775, halfRear: 0.79 },
    roof: { front: -1.06, rear: 1.92, halfFront: 0.7, halfRear: 0.72, yFront: 1.2, yRear: 1.23 },
    crown: 0.03,
    bow: [0.1, 0],
    pillar: 0.09,
    sides: [[0.04, "paint"], [0.13, "glass"], [0.16, "paint"], [0.35, "glass"], [0.4, "paint"], [0.6, "paint"], [0.8, "paint"], [1, "paint"]],
    glass: [0.08, 0.72],
    rear: "paint",
    lines: [0.5],
    rows: [0.12, 0.3, 0.5, 0.7, 0.88],
    roofSlot: () => "paint",
    frame: "paint",
  },
  wheel: { spokes: 8, spoke: [0.07, 0.05], rim: "rim", face: "rim", behind: "rimDark", dish: 0.03, hub: { slot: "chrome", radius: 0.09 } },
  exhausts: [EXHAUST],
  lamps: { head: [0.53, 0.2, -1.95], tail: [0.72, 0.41, 2.0] },
  beacon: [0, 1.29, -0.8],
  dress(out, hull) {
    bumper(out, hull, "nose", { y: -0.07, height: 0.17, depth: 0.1, slot: "trim", wrap: 0.2 });
    bumper(out, hull, "tail", { y: -0.09, height: 0.16, depth: 0.1, slot: "trim", wrap: 0.2 });
    onEnd(out, hull, "nose", "trim", { x: 0, y: 0.19, width: 1.46, height: 0.22, depth: 0.02 });
    lampPair(out, hull, "nose", HEADS, { x: 0.53, y: 0.2, width: 0.26, height: 0.18, depth: 0.04 });
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.7, y: 0.2, width: 0.06, height: 0.18, depth: 0.045 });
    for (const y of [0.13, 0.17, 0.21, 0.25]) onEnd(out, hull, "nose", "metal", { x: 0, y, width: 0.72, height: 0.014, depth: 0.03 });
    engine(out, hull, -1.68, "accent");

    // Rear doors: windows, seam, tall lamps and the spare wheel.
    const back = 1.955;
    out.addPair(block(0.5, 0.36, 0.02, 0.008), "glass", { at: [0.34, 0.86, back - 0.004] });
    out.add(block(0.018, 1.25, 0.02, 0.004), "trim", { at: [0, 0.62, back + 0.002] });
    out.addPair(block(0.13, 0.42, 0.05, 0.015), "trim", { at: [0.72, 0.32, back] });
    out.addPair(block(0.11, 0.2, 0.07, 0.015), "tail", { at: [0.72, 0.41, back] });
    out.addPair(block(0.11, 0.08, 0.07, 0.012), "amber", { at: [0.72, 0.26, back] });
    out.addPair(block(0.11, 0.07, 0.07, 0.012), "reverse", { at: [0.72, 0.175, back] });
    out.add(rod(0.29, 0.17, 18).rotateY(Math.PI / 2), "rubber", { at: [0.26, 0.4, back + 0.09] });
    out.add(rod(0.2, 0.18, 14).rotateY(Math.PI / 2), "second", { at: [0.26, 0.4, back + 0.09] });
    plate(out, hull, "tail", 0.12, 0.01, -0.36);
    exhaust(out, EXHAUST);

    // Rail for the sliding door.
    out.add(block(0.03, 0.035, 1.3, 0.01), "metal", { at: [hull.half(1) + 0.005, 0.4, 1.05] });
    out.add(block(0.03, 0.035, 1.3, 0.01), "metal", { at: [-hull.half(1) - 0.005, 0.4, 1.05] });

    // Roof rack, ladder and load. It stands in for the spoiler.
    const part = "spoiler" as const;
    for (const z of [-0.35, 0.3, 0.95, 1.6]) {
      out.add(block(1.44, 0.03, 0.05, 0.008), "metal", { at: [0, ROOF + 0.03, z], part });
      out.addPair(block(0.04, 0.09, 0.04, 0.008), "metal", { at: [0.68, ROOF - 0.01, z], part });
    }
    for (const x of [-0.7, 0.7]) out.add(bar([point(x, ROOF + 0.1, -0.5), point(x, ROOF + 0.1, 1.76)], 0.018, 6), "metal", { part });
    out.add(bar([point(-0.7, ROOF + 0.1, -0.5), point(0.7, ROOF + 0.1, -0.5)], 0.018, 6), "metal", { part });
    for (const x of [-0.56, -0.24]) out.add(block(0.045, 0.06, 2.2, 0.01), "accent", { at: [x, ROOF + 0.08, 0.62], part });
    for (let i = 0; i < 7; i++) out.add(block(0.3, 0.03, 0.035, 0.006), "accent", { at: [-0.4, ROOF + 0.08, -0.3 + i * 0.31], part });
    out.add(block(0.62, 0.24, 0.62, 0.02), "wood", { at: [0.25, ROOF + 0.17, 0.98], turn: [0, 0.06, 0], part });
    out.add(block(0.44, 0.17, 0.46, 0.02), "wood", { at: [0.3, ROOF + 0.13, 0.32], turn: [0, -0.12, 0], part });
    out.add(block(0.64, 0.245, 0.06, 0.004), "trim", { at: [0.25, ROOF + 0.172, 0.98], turn: [0, 0.06, 0], part });

    mirrors(out, hull, -1.02, "trim");
    handles(out, hull, -0.04, "trim");
    wipers(out, hull, -1.62, 0.8);
  },
};
