import type { Design } from "../design";
import { engine, exhaust, handles, HEADS, lampPair, mirrors, moulding, onEnd, onTop, plate, point, roundTailLamp, wipers } from "../fittings";
import { blade, block } from "../shapes";

const EXHAUST = [0.5, -0.24, 2.1] as const;

/** Square-shouldered four-wheel-drive coupe: deep intake, swollen arches, four round tail lamps and a tall wing. */
export const ronin: Design = {
  hull: {
    nose: { z: -1.97, rake: 0.05 },
    tail: { z: 1.98, rake: 0.02 },
    half: [[-1.97, 0.77], [-1.88, 0.82], [-1.3, 0.86], [-0.8, 0.815], [0.5, 0.815], [0.95, 0.85], [1.3, 0.885], [1.7, 0.86], [1.98, 0.8]],
    belt: [[-1.97, 0.28], [-1.6, 0.345], [-1, 0.4], [-0.6, 0.42], [0.6, 0.45], [1.25, 0.49], [1.98, 0.5]],
    crown: [[-1.97, 0.02], [-1.2, 0.045], [1.98, 0.015]],
    sill: [[-1.97, -0.2], [-1.65, -0.28], [1.65, -0.28], [1.98, -0.18]],
    tuck: { low: 0.04, high: 0.06 },
    creases: [0.02, 0.27],
    shoulder: 0.04,
    flare: 0.12,
    lines: [0.62, 0.3],
    door: [-0.64, 0.52],
    bonnet: [-1.86, -0.82],
    slot: ({ zone, y }) => (zone === "edge" ? "trim" : zone === "nose" && y < 0 ? "dark" : "paint"),
  },
  cabin: {
    base: { front: -0.74, rear: 1.34, halfFront: 0.71, halfRear: 0.67 },
    roof: { front: -0.04, rear: 0.72, halfFront: 0.565, halfRear: 0.55, yFront: 0.85, yRear: 0.84 },
    crown: 0.02,
    bow: [0.07, 0.04],
    pillar: 0.085,
    sides: [[0.045, "paint"], [0.58, "glass"], [0.63, "trim"], [0.8, "glass"], [1, "paint"]],
    glass: [0.1, 0.88],
    rear: "glass",
    lines: [0.5],
    rows: [0.5],
    roofSlot: () => "paint",
    frame: "paint",
  },
  wheel: { spokes: 6, spoke: [0.085, 0.07], rim: "rim", face: "rim", behind: "dark", dish: 0.03, hub: { slot: "rimDark", radius: 0.045 } },
  exhausts: [EXHAUST],
  lamps: { head: [0.56, 0.2, -2.0], tail: [0.55, 0.3, 2.01] },
  beacon: [0, 0.91, 0.34],
  dress(out, hull) {
    // The big square mouth with the intercooler in it, and a duct on each side.
    moulding(out, hull, "nose", {
      rows: [[-0.34, 0.05], [-0.27, 0.09], [-0.24, 0.08], [0.03, 0.08], [0.1, 0.07], [0.115, 0], [0.12, -0.08]],
      cuts: [0.68, 0.5, 0.42], wrap: 0.26, round: 0.12, bow: 0.02,
      slot: (x, y) => (y > -0.24 && y < 0.03 && (x < 0.42 || (x > 0.5 && x < 0.68)) ? "dark" : y < -0.24 ? "trim" : "paint"),
    }, "frontBumper");
    onEnd(out, hull, "nose", "metal", { x: 0, y: -0.11, width: 0.78, height: 0.16, depth: 0.06 });
    out.add(block(1.42, 0.025, 0.26, 0.008), "trim", { at: [0, -0.345, -1.96], part: "frontBumper" });

    onEnd(out, hull, "nose", "trim", { x: 0, y: 0.205, width: 1.52, height: 0.13, depth: 0.015 });
    lampPair(out, hull, "nose", HEADS, { x: 0.53, y: 0.205, width: 0.2, height: 0.1, depth: 0.035 });
    lampPair(out, hull, "nose", ["lens", "lens"], { x: 0.695, y: 0.205, width: 0.11, height: 0.1, depth: 0.035 });
    onEnd(out, hull, "nose", "paint", { x: 0, y: 0.24, width: 0.78, height: 0.06, depth: 0.03 });
    // Raised middle of the bonnet with a duct on one side.
    onTop(out, hull, block(0.72, 0.03, 0.86, 0.012, [0.86, 0.9]), "paint", [0, -1.32], 0.008, "bonnet");
    onTop(out, hull, block(0.2, 0.02, 0.16, 0.006), "dark", [0.18, -1.3], 0.022, "bonnet");
    engine(out, hull, -1.35, "accent");

    out.addPair(block(0.05, 0.08, 1.5, 0.014), "trim", { at: [hull.half(0) + 0.005, -0.26, 0] });

    for (const side of [-1, 1]) {
      const z = hull.end("tail", 0.3);
      roundTailLamp(out, "tail", 0.095, [side * 0.61, 0.3, z]);
      roundTailLamp(out, "tail", 0.08, [side * 0.375, 0.3, z]);
    }
    moulding(out, hull, "tail", {
      rows: [[-0.32, 0.02], [-0.2, 0.07], [0.08, 0.09], [0.13, 0.08], [0.145, 0], [0.15, -0.08]],
      cuts: [0.62, 0.24], wrap: 0.26, round: 0.12, bow: 0.01,
      slot: (x, y) => (y < -0.2 && x < 0.62 ? "trim" : "paint"),
    }, "rearBumper");
    for (const x of [-0.3, -0.1, 0.1, 0.3]) out.add(block(0.018, 0.1, 0.26, 0), "trim", { at: [x, -0.31, 1.94], part: "rearBumper" });
    plate(out, hull, "tail", 0.02, 0.105, 0, "rearBumper");
    exhaust(out, EXHAUST, 0.075);

    // Wing: a carbon blade over a painted one, on two swept stands.
    const wing = [-0.78, -0.4, 0, 0.4, 0.78];
    out.add(blade(wing.map((x) => point(x, 0.83, 1.86)), 0.27, 0.05), "paint", { part: "spoiler" });
    out.add(blade(wing.map((x) => point(x * 0.98, 0.785, 1.82)), 0.16, 0.025), "trim", { part: "spoiler" });
    out.addPair(block(0.035, 0.32, 0.2, 0.012, [0.8, 0.75]), "paint", { at: [0.6, 0.66, 1.83], turn: [0.14, 0, 0], part: "spoiler" });
    out.addPair(block(0.03, 0.09, 0.28, 0.012), "paint", { at: [0.785, 0.825, 1.86], part: "spoiler" });
    mirrors(out, hull, -0.52, "paint");
    handles(out, hull, 0.38, "trim");
    wipers(out, hull, -0.8, 0.62);
  },
};
