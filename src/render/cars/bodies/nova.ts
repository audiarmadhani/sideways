import type { Design } from "../design";
import { exhaust, HEADS, mirrors, onEnd, onTop, point } from "../fittings";
import { bar, block, slab } from "../shapes";

const EXHAUSTS = [[-0.09, 0.27, 2.01], [0.09, 0.27, 2.01]] as const;

/** A dark teardrop of a cabin between tall wings, cut away behind the doors, with a wing on two blades. */
export const nova: Design = {
  hull: {
    nose: { z: -2.03, rake: 0.08 },
    tail: { z: 1.9, rake: -0.1 },
    half: [[-2.03, 0.4], [-1.95, 0.62], [-1.75, 0.8], [-1.3, 0.9], [-0.8, 0.84], [-0.3, 0.83], [0.1, 0.78], [0.55, 0.66], [0.8, 0.85], [1.05, 0.93], [1.6, 0.92], [1.9, 0.84]],
    belt: [[-2.03, -0.06], [-1.8, 0.12], [-1.3, 0.35], [-0.95, 0.31], [-0.4, 0.27], [0.4, 0.3], [0.9, 0.43], [1.3, 0.47], [1.9, 0.44]],
    crown: [[-2.03, 0.06], [-1.6, 0], [-1.25, -0.02], [-0.95, 0.02], [-0.6, 0.06], [0.4, 0.05], [1.2, 0.01], [1.9, 0]],
    sill: [[-2.03, -0.18], [-1.7, -0.31], [1.6, -0.31], [1.9, -0.2]],
    tuck: { low: 0.04, high: 0.08 },
    creases: [-0.06, 0.13],
    wedge: true,
    shoulder: 0.05,
    flare: 0.05,
    lines: [0.5, 0.26],
    door: [-0.72, 0.32],
    bonnet: [-1.72, -1.2],
    intake: { from: 0.42, to: 0.78, depth: 0.05, zones: ["lower", "middle", "upper"] },
    slot: ({ zone, y, z }) => {
      switch (zone) {
        case "edge": return "trim";
        case "lower": return Math.abs(z) < 0.85 ? "trim" : "paint";
        case "tail": return y < 0.36 ? "dark" : "paint";
        case "nose": return y < -0.1 ? "trim" : "paint";
        default: return "paint";
      }
    },
  },
  cabin: {
    base: { front: -1.02, rear: 1.62, halfFront: 0.62, halfRear: 0.2 },
    roof: { front: -0.08, rear: 0.5, halfFront: 0.44, halfRear: 0.34, yFront: 0.6, yRear: 0.59 },
    crown: 0.025,
    bow: [0.22, 0.02],
    pillar: 0.05,
    sides: [[0.03, "trim"], [0.44, "glass"], [0.47, "trim"], [0.62, "glass"], [1, "paint"]],
    glass: [0.06, 0.94],
    rear: "trim",
    lines: [0.36],
    rows: [],
    roofSlot: () => "glass",
    frame: "trim",
    fastback: 0.05,
  },
  wheel: { spokes: 10, spoke: [0.02, 0.034], rim: "rimDark", face: "rimDark", behind: "dark", dish: 0.02, hub: { slot: "accent", radius: 0.04 } },
  exhausts: EXHAUSTS,
  lamps: { head: [0.62, 0.14, -1.86], tail: [0.55, 0.36, 1.98] },
  beacon: [0, 0.64, 0.2],
  dress(out, hull) {
    // Splitter and the two big openings beside a narrow beak.
    out.add(block(1.56, 0.03, 0.34, 0, [0.9, 0.9]), "trim", { at: [0, -0.24, -1.92], part: "frontBumper" });
    for (const side of [-1, 1]) {
      const yaw = side * 0.42;
      out.add(block(0.4, 0.12, 0.06, 0.015), "dark", { at: [side * 0.5, -0.1, -1.925], turn: [0.3, -yaw, 0], part: "frontBumper" });
      out.add(slab([[-1.94, -0.23], [-1.91, -0.05], [-1.72, 0.01], [-1.72, -0.23]], 0.03), "trim", { at: [side * 0.71, 0, 0], part: "frontBumper" });
    }
    // The lamps are thin hooks along the edge of the wings.
    HEADS.forEach((head, i) => {
      const side = i === 0 ? -1 : 1;
      const on = (x: number, z: number) => point(side * x, hull.top(z, x) + 0.005, z);
      out.add(bar([on(0.42, -1.92), on(0.64, -1.8), on(0.755, -1.56), on(0.78, -1.36)], 0.022, 5), head);
      out.add(bar([on(0.64, -1.8), on(0.6, -1.62)], 0.018, 5), head);
    });
    // Air from the nose leaves through the bonnet.
    for (const x of [-0.25, 0.25]) onTop(out, hull, block(0.34, 0.012, 0.16, 0), "dark", [x, -1.42], 0.005, "bonnet");

    // A blade of bodywork bridges the gap behind the door.
    out.addPair(slab([[-0.1, -0.24], [0.24, 0.27], [0.46, 0.2], [0.14, -0.24]], 0.03), "paint", { at: [0.825, 0, 0] });
    out.addPair(slab([[0.24, 0.27], [0.4, 0.31], [0.92, 0.41], [0.92, 0.34], [0.46, 0.2]], 0.03), "paint", { at: [0.825, 0, 0] });
    out.addPair(block(0.3, 0.04, 1.5, 0), "trim", { at: [0.72, -0.27, -0.02] });

    // Spine down the engine cover, with slots beside it.
    out.add(slab([[0.3, 0.6], [0.55, 0.67], [1.86, 0.5], [1.86, 0.44], [0.4, 0.55]], 0.03), "paint");
    for (let i = 0; i < 4; i++) {
      for (const x of [-0.46, 0.46]) onTop(out, hull, block(0.26, 0.012, 0.06, 0), "dark", [x, 1.15 + i * 0.13], 0.005);
    }

    // A wire-thin lamp over an open tail.
    const onTail = (x: number, y: number) => point(x, y, hull.end("tail", y) + 0.008);
    out.add(bar([onTail(-0.8, 0.22), onTail(-0.76, 0.375), onTail(0.76, 0.375), onTail(0.8, 0.22)], 0.018, 5), "tail");
    for (const y of [0.1, 0.17]) onEnd(out, hull, "tail", "trim", { x: 0, y, width: 1.5, height: 0.014, depth: 0.02 });
    onEnd(out, hull, "tail", "reverse", { x: 0, y: 0.03, width: 0.12, height: 0.03, depth: 0.03 });
    out.add(slab([[1.62, -0.3], [2.08, -0.08], [2.08, -0.04], [1.62, -0.25]], 1.5), "trim", { part: "rearBumper" });
    for (const x of [-0.6, -0.36, -0.12, 0.12, 0.36, 0.6]) out.add(slab([[1.62, -0.34], [2.08, -0.28], [2.08, -0.08], [1.62, -0.28]], 0.02), "trim", { at: [x, 0, 0], part: "rearBumper" });
    for (const pipeEnd of EXHAUSTS) exhaust(out, pipeEnd, 0.06);

    out.add(block(1.62, 0.035, 0.32, 0, [1, 0.85]), "trim", { at: [0, 0.68, 1.86], turn: [-0.12, 0, 0], part: "spoiler" });
    out.add(block(1.62, 0.02, 0.05, 0), "paint", { at: [0, 0.715, 2.0], turn: [-0.12, 0, 0], part: "spoiler" });
    out.addPair(slab([[1.66, 0.62], [1.74, 0.73], [2.04, 0.75], [2.02, 0.6]], 0.02), "paint", { at: [0.815, 0, 0], part: "spoiler" });
    out.addPair(slab([[1.5, 0.45], [1.72, 0.68], [1.9, 0.68], [1.72, 0.45]], 0.025), "trim", { at: [0.46, 0, 0], part: "spoiler" });
    mirrors(out, hull, -0.66, "trim");
  },
};
