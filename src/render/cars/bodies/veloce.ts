import type { Design } from "../design";
import { exhaust, HEADS, lampPair, mirrors, onDoors, onEnd, onTop, plate, roundTailLamp, wipers } from "../fittings";
import { block, slab } from "../shapes";

const EXHAUSTS = [[0, -0.19, 2.1], [-0.14, -0.2, 2.08], [0.14, -0.2, 2.08]] as const;
/** The slope over the engine, from the roof down to the tail. */
const COVER = { top: [0.62, 0.5], foot: [0.485, 1.68] } as const;

/** A low nose, louvres over an engine in the back and a wing that grows out of the rear flanks. */
export const veloce: Design = {
  hull: {
    nose: { z: -2.03, rake: 0.1 },
    tail: { z: 1.97, rake: 0.03 },
    half: [[-2.03, 0.66], [-1.92, 0.79], [-1.62, 0.87], [-1.2, 0.89], [-0.5, 0.865], [0.35, 0.875], [1, 0.925], [1.7, 0.925], [1.97, 0.895]],
    belt: [[-2.03, 0.05], [-1.75, 0.2], [-1.28, 0.335], [-0.75, 0.365], [0.3, 0.385], [0.85, 0.44], [1.4, 0.475], [1.97, 0.48]],
    crown: [[-2.03, 0.015], [-1.3, 0.012], [-0.8, 0.03], [0.5, 0.02], [1.97, 0.01]],
    sill: [[-2.03, -0.22], [-1.7, -0.29], [1.6, -0.29], [1.97, -0.2]],
    tuck: { low: 0.05, high: 0.07 },
    creases: [0.03, 0.2],
    wedge: true,
    shoulder: 0.05,
    flare: 0.05,
    lines: [0.56, 0.3],
    door: [-0.55, 0.42],
    bonnet: [-1.86, -0.86],
    intake: { from: 0.5, to: 0.72, depth: 0.09, zones: ["upper"] },
    slot: ({ zone, y }) => {
      if (zone === "edge") return "trim";
      if (zone === "tail") return y > -0.02 && y < 0.36 ? "dark" : "paint";
      return "paint";
    },
  },
  cabin: {
    base: { front: -0.82, rear: 1.72, halfFront: 0.71, halfRear: 0.66 },
    roof: { front: -0.02, rear: 0.44, halfFront: 0.53, halfRear: 0.53, yFront: 0.63, yRear: 0.625 },
    crown: 0.015,
    bow: [0.12, 0.01],
    pillar: 0.09,
    sides: [[0.05, "paint"], [0.42, "glass"], [0.47, "paint"], [0.62, "glass"], [1, "paint"]],
    glass: [0.08, 0.9],
    rear: "glass",
    lines: [0.5],
    rows: [],
    roofSlot: () => "paint",
    frame: "paint",
  },
  wheel: { spokes: 5, spoke: [0.085, 0.095], rim: "rim", face: "rim", behind: "rimDark", dish: 0.03, hub: { slot: "trim", radius: 0.045 } },
  exhausts: EXHAUSTS,
  lamps: { head: [0.52, 0.02, -2.02], tail: [0.5, 0.22, 2.0] },
  beacon: [0, 0.67, 0.2],
  dress(out, hull) {
    // The nose is one moulding, so a deep chin and the lamp corners stand in for a bumper.
    onEnd(out, hull, "nose", "paint", { x: 0, y: -0.17, width: 1.4, height: 0.07, depth: 0.05, part: "frontBumper" });
    out.add(block(1.5, 0.03, 0.2, 0), "trim", { at: [0, -0.225, -1.98], part: "frontBumper" });
    onEnd(out, hull, "nose", "dark", { x: 0, y: -0.085, width: 0.56, height: 0.1, depth: 0.012 });
    lampPair(out, hull, "nose", ["dark", "dark"], { x: 0.46, y: -0.085, width: 0.24, height: 0.09, depth: 0.012 });
    lampPair(out, hull, "nose", HEADS, { x: 0.47, y: 0.005, width: 0.27, height: 0.06, depth: 0.02 });
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.27, y: 0.005, width: 0.09, height: 0.045, depth: 0.02 });

    // Lids of the lamps that pop up, flush with the wings, and two ducts between them.
    for (const x of [-0.6, 0.6]) {
      onTop(out, hull, block(0.3, 0.012, 0.24, 0), "trim", [x, -1.52], 0.003);
      onTop(out, hull, block(0.28, 0.014, 0.22, 0), "paint", [x, -1.52], 0.006);
    }
    const duct = slab([[-0.17, 0.015], [-0.02, 0.03], [0.12, 0.085], [0.12, -0.085], [-0.02, -0.03], [-0.17, -0.015]], 0.012);
    const flat = duct.clone().rotateZ(Math.PI / 2);
    for (const x of [-0.26, 0.26]) onTop(out, hull, flat, "dark", [x, -1.2], 0.004, "bonnet");
    onDoors(out, duct.clone().scale(1, 1.15, 1.6), "dark", [0.87, 0.02, 0.1]);

    // Black line all the way round where the two halves of the body meet.
    for (const [from, to] of [[-0.76, -0.55], [-0.55, 0.42], [0.42, 0.8]] as const) {
      const yaw = Math.atan2(hull.half(to) - hull.half(from), to - from);
      const line = block(0.012, 0.016, to - from, 0);
      const at = [(hull.half(from) + hull.half(to)) / 2 + 0.001, 0.115, (from + to) / 2] as const;
      if (from === -0.55) onDoors(out, line, "trim", at, yaw);
      else out.addPair(line, "trim", { at, turn: [0, yaw, 0] });
    }

    const { top: [y0, z0], foot: [y1, z1] } = COVER;
    for (let i = 0; i < 9; i++) {
      const t = (i + 0.6) / 9;
      out.add(block(0.92 + t * 0.2, 0.012, 0.075, 0), "metal", { at: [0, y0 + (y1 - y0) * t + 0.016, z0 + (z1 - z0) * t], turn: [-0.08, 0, 0] });
    }
    out.add(block(0.05, 0.02, 1.16, 0), "paint", { at: [0, (y0 + y1) / 2 + 0.028, (z0 + z1) / 2], turn: [Math.atan2(y0 - y1, z1 - z0), 0, 0] });

    // The wing is as wide as the car and its ends are the flanks carried upwards.
    out.addPair(slab([[1.28, 0.44], [1.62, 0.7], [1.7, 0.745], [2.08, 0.745], [2.04, 0.44]], 0.04), "paint", { at: [0.86, 0, 0], part: "spoiler" });
    out.add(block(1.72, 0.045, 0.34, 0.016, [1, 0.85]), "paint", { at: [0, 0.72, 1.9], turn: [-0.05, 0, 0], part: "spoiler" });
    out.add(block(1.72, 0.03, 0.03, 0), "trim", { at: [0, 0.75, 2.07], part: "spoiler" });

    // Mesh across the tail with two round lamps on each side.
    for (const y of [0.05, 0.12, 0.19, 0.26, 0.33]) onEnd(out, hull, "tail", "trim", { x: 0, y, width: 1.6, height: 0.012, depth: 0.016 });
    for (const x of [-0.7, -0.53, 0.53, 0.7]) roundTailLamp(out, "tail", 0.066, [x, 0.22, 1.975]);
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.36, y: 0.08, width: 0.1, height: 0.05, depth: 0.03 });
    plate(out, hull, "tail", 0.2, 0.03);
    out.add(block(1.72, 0.16, 0.09, 0.025), "paint", { at: [0, -0.09, 2.02], part: "rearBumper" });
    out.add(block(0.62, 0.11, 0.03, 0), "dark", { at: [0, -0.18, 2.055], part: "rearBumper" });
    for (const x of [-0.6, -0.45, 0.45, 0.6]) out.add(slab([[1.7, -0.28], [2.06, -0.17], [2.06, -0.28]], 0.02), "trim", { at: [x, 0, 0], part: "rearBumper" });
    for (const pipeEnd of EXHAUSTS) exhaust(out, pipeEnd, pipeEnd[0] === 0 ? 0.045 : 0.058);
    mirrors(out, hull, -0.6, "paint");
    wipers(out, hull, -0.76, 0.3);
  },
};
