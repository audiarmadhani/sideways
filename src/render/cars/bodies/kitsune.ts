import type { Design } from "../design";
import { engine, exhaust, handles, HEADS, mirrors, moulding, onTop, plate, point, wipers } from "../fittings";
import { blade, block, dome } from "../shapes";

const EXHAUST = [0.46, -0.2, 2.09] as const;

/** Low rotary coupe, all curves: pop-up lamps, two bubbles in the roof, a hoop over a band of tail lamps. */
export const kitsune: Design = {
  hull: {
    nose: { z: -1.94, rake: 0.06 },
    tail: { z: 1.94, rake: 0.05 },
    half: [[-1.94, 0.52], [-1.84, 0.66], [-1.65, 0.765], [-1.25, 0.83], [-0.75, 0.79], [0, 0.765], [0.6, 0.79], [1.2, 0.865], [1.55, 0.835], [1.8, 0.72], [1.94, 0.58]],
    belt: [[-1.94, -0.02], [-1.8, 0.115], [-1.5, 0.27], [-1.2, 0.33], [-0.7, 0.33], [0, 0.33], [0.7, 0.37], [1.2, 0.42], [1.6, 0.4], [1.94, 0.33]],
    crown: [[-1.94, 0.01], [-1.3, -0.015], [-0.8, 0.05], [0.9, 0.04], [1.94, 0.04]],
    sill: [[-1.94, -0.18], [-1.65, -0.27], [1.6, -0.27], [1.94, -0.14]],
    tuck: { low: 0.1, high: 0.11 },
    creases: [0.0, 0.17],
    shoulder: 0.09,
    flare: 0.12,
    lines: [0.5, 0.25],
    door: [-0.5, 0.55],
    bonnet: [-1.7, -0.72],
    slot: ({ zone }) => (zone === "edge" ? "trim" : "paint"),
  },
  cabin: {
    base: { front: -0.64, rear: 1.62, halfFront: 0.635, halfRear: 0.5 },
    roof: { front: 0, rear: 0.56, halfFront: 0.475, halfRear: 0.45, yFront: 0.71, yRear: 0.7 },
    crown: 0.02,
    bow: [0.14, 0.1],
    pillar: 0.08,
    sides: [[0.045, "paint"], [0.53, "glass"], [0.585, "paint"], [0.78, "glass"], [1, "paint"]],
    glass: [0.1, 0.9],
    rear: "glass",
    lines: [0.5],
    rows: [0.25, 0.5, 0.75],
    roofSlot: () => "paint",
    frame: "paint",
  },
  wheel: { spokes: 5, spoke: [0.12, 0.05], rim: "rim", face: "rim", behind: "dark", dish: 0.06, hub: { slot: "rim", radius: 0.06 } },
  exhausts: [EXHAUST],
  lamps: { head: [0.5, 0.29, -1.66], tail: [0.55, 0.2, 1.97] },
  beacon: [0, 0.77, 0.28],
  dress(out, hull) {
    // One oval mouth, with side lamps beyond it.
    moulding(out, hull, "nose", {
      rows: [[-0.31, 0], [-0.25, 0.07], [-0.2, 0.085], [-0.09, 0.085], [-0.03, 0.07], [0.02, 0.035], [0.04, 0], [0.045, -0.08]],
      cuts: [0.46, 0.38], wrap: 0.24, round: 0.16, bow: 0.07,
      slot: (x, y) => {
        if (y < -0.25) return "trim";
        if (y > -0.09) return y < -0.03 && x > 0.46 ? "amber" : "paint";
        return x < 0.38 ? "dark" : "paint";
      },
    }, "frontBumper");
    HEADS.forEach((head, i) => {
      const x = i === 0 ? -0.5 : 0.5;
      const z = -1.6;
      const y = hull.top(z, x) + 0.03;
      out.add(block(0.27, 0.2, 0.24, 0.045, [0.9, 0.66]), "paint", { at: [x, y, z + 0.03] });
      out.add(block(0.2, 0.09, 0.03, 0.012), head, { at: [x, y + 0.03, z - 0.07] });
    });
    onTop(out, hull, block(0.34, 0.016, 0.07, 0), "trim", [0, -0.82], 0.004, "bonnet");
    engine(out, hull, -1.2, "accent");

    // Two bubbles, one over each seat.
    for (const x of [-0.2, 0.2]) out.add(dome(0.2, 0.085, 14).rotateX(Math.PI / 2).scale(1, 1, 1.15), "paint", { at: [x, 0.688, 0.28] });
    // Gill behind each front wheel.
    out.addPair(block(0.02, 0.13, 0.06, 0.006), "dark", { at: [hull.half(-0.7) - 0.005, 0.08, -0.7], turn: [0.35, 0, 0] });

    // A thin band of lamps that runs right around the tail.
    moulding(out, hull, "tail", {
      rows: [[0.13, 0], [0.145, 0.02], [0.255, 0.02], [0.27, 0], [0.275, -0.08]],
      cuts: [0.5, 0.36, 0.28], wrap: 0.3, round: 0.2, bow: 0.05,
      slot: (x, y) => (y < 0.145 || y > 0.255 ? "trim" : x > 0.36 ? "tail" : x > 0.28 ? "reverse" : "trim"),
    });
    moulding(out, hull, "tail", {
      rows: [[-0.3, 0], [-0.18, 0.06], [0.04, 0.08], [0.1, 0.06], [0.125, 0]],
      cuts: [0.42, 0.21], wrap: 0.28, round: 0.2, bow: 0.06,
      slot: (_, y) => (y < -0.18 ? "trim" : "paint"),
    }, "rearBumper");
    plate(out, hull, "tail", 0, 0.15, 0, "rearBumper");
    exhaust(out, EXHAUST, 0.07);

    // Hoop spoiler: its ends grow out of the wings.
    const hoop = [[-0.7, 0.37], [-0.66, 0.5], [-0.54, 0.575], [-0.28, 0.59], [0, 0.595], [0.28, 0.59], [0.54, 0.575], [0.66, 0.5], [0.7, 0.37]] as const;
    out.add(blade(hoop.map(([x, y]) => point(x, y, 1.62 + (y - 0.4) * 0.7)), 0.17, 0.035), "paint", { part: "spoiler" });
    mirrors(out, hull, -0.42, "paint");
    handles(out, hull, 0.42, "trim");
    wipers(out, hull, -0.74, 0.5);
  },
};
