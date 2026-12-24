import type { Design } from "../design";
import { engine, exhaust, handles, HEADS, lampPair, mirrors, moulding, mudFlaps, onEnd, onTop, plate, point, wipers } from "../fittings";
import { blade, block, dome, mouth } from "../shapes";

const EXHAUST = [0.48, -0.22, 2.08] as const;

/** Rally saloon: bonnet scoop, fog lamps the size of plates, blistered arches, gold wheels and mud flaps. */
export const hayate: Design = {
  hull: {
    nose: { z: -1.94, rake: 0.07 },
    tail: { z: 1.94, rake: 0.03 },
    half: [[-1.94, 0.71], [-1.82, 0.78], [-1.3, 0.86], [-0.8, 0.8], [0.7, 0.8], [1.25, 0.875], [1.7, 0.81], [1.94, 0.75]],
    belt: [[-1.94, 0.23], [-1.7, 0.3], [-1.2, 0.375], [-0.6, 0.42], [0.6, 0.45], [1.3, 0.49], [1.94, 0.51]],
    crown: [[-1.94, 0.02], [-1.2, 0.05], [1.94, 0.03]],
    sill: [[-1.94, -0.18], [-1.65, -0.24], [1.65, -0.24], [1.94, -0.15]],
    tuck: { low: 0.05, high: 0.06 },
    creases: [0.05, 0.25],
    shoulder: 0.055,
    flare: 0.13,
    lines: [0.6, 0.27],
    door: [-0.66, 0.22],
    bonnet: [-1.8, -0.84],
    slot: ({ zone }) => (zone === "edge" ? "trim" : "paint"),
  },
  cabin: {
    base: { front: -0.76, rear: 1.4, halfFront: 0.7, halfRear: 0.67 },
    roof: { front: -0.14, rear: 0.86, halfFront: 0.565, halfRear: 0.55, yFront: 0.92, yRear: 0.91 },
    crown: 0.03,
    bow: [0.07, 0.04],
    pillar: 0.09,
    sides: [[0.045, "paint"], [0.41, "glass"], [0.455, "trim"], [0.74, "glass"], [0.77, "trim"], [0.85, "glass"], [1, "paint"]],
    glass: [0.09, 0.88],
    rear: "glass",
    lines: [0.5],
    rows: [0.5],
    roofSlot: () => "paint",
    frame: "paint",
  },
  wheel: { spokes: 10, spoke: [0.045, 0.03], rim: "gold", face: "gold", behind: "dark", dish: 0.02, hub: { slot: "gold", radius: 0.065 } },
  exhausts: [EXHAUST],
  lamps: { head: [0.52, 0.17, -1.96], tail: [0.55, 0.32, 1.96] },
  beacon: [0, 0.99, 0.5],
  dress(out, hull) {
    moulding(out, hull, "nose", {
      rows: [[-0.32, 0.03], [-0.25, 0.08], [-0.21, 0.1], [-0.01, 0.1], [0.05, 0.08], [0.075, 0], [0.08, -0.08]],
      cuts: [0.6, 0.33, 0.26], wrap: 0.22, round: 0.14, bow: 0.03,
      slot: (x, y) => (y < -0.25 ? "trim" : y > -0.21 && y < -0.01 && x < 0.26 ? "dark" : "paint"),
    }, "frontBumper");
    const fogZ = hull.end("nose", -0.1) - 0.135;
    HEADS.forEach((head, i) => {
      const at = [i === 0 ? -0.47 : 0.47, -0.1, fogZ] as const;
      out.add(mouth(0.145, 14), "trim", { at, part: "frontBumper" });
      out.add(dome(0.12, 0.035, 14), head, { at, part: "frontBumper" });
    });
    onEnd(out, hull, "nose", "trim", { x: 0, y: 0.165, width: 1.38, height: 0.145, depth: 0.014 });
    lampPair(out, hull, "nose", HEADS, { x: 0.45, y: 0.17, width: 0.27, height: 0.115, depth: 0.035 });
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.63, y: 0.17, width: 0.07, height: 0.115, depth: 0.03 });
    onEnd(out, hull, "nose", "paint", { x: 0, y: 0.215, width: 0.56, height: 0.04, depth: 0.03 });
    onEnd(out, hull, "nose", "metal", { x: 0, y: 0.155, width: 0.46, height: 0.012, depth: 0.03 });

    // Scoop with an open mouth, and a vent on either side of it.
    onTop(out, hull, block(0.48, 0.12, 0.44, 0.025, [0.86, 0.9]), "paint", [0, -1.12], 0.045, "bonnet");
    onTop(out, hull, block(0.38, 0.07, 0.03, 0), "dark", [0, -1.336], 0.055, "bonnet");
    for (const x of [-0.42, 0.42]) onTop(out, hull, block(0.17, 0.014, 0.26, 0), "trim", [x, -1.2], 0.003, "bonnet");
    engine(out, hull, -1.35, "accent");

    // Roof vent, which rally crews open for air.
    out.add(block(0.34, 0.055, 0.22, 0.012, [0.9, 0.7]), "paint", { at: [0, 0.985, 0.1] });
    out.add(block(0.28, 0.034, 0.012, 0), "dark", { at: [0, 0.985, -0.012] });
    out.addPair(block(0.045, 0.07, 1.4, 0.012), "trim", { at: [hull.half(0) + 0.005, -0.23, 0] });
    mudFlaps(out, "accent");

    onEnd(out, hull, "tail", "trim", { x: 0, y: 0.32, width: 1.42, height: 0.16, depth: 0.014 });
    lampPair(out, hull, "tail", ["tail", "tail"], { x: 0.54, y: 0.345, width: 0.32, height: 0.085, depth: 0.035 });
    lampPair(out, hull, "tail", ["amber", "amber"], { x: 0.6, y: 0.275, width: 0.2, height: 0.045, depth: 0.035 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.44, y: 0.275, width: 0.12, height: 0.045, depth: 0.035 });
    plate(out, hull, "tail", 0.32, 0.025);
    moulding(out, hull, "tail", {
      rows: [[-0.3, 0], [-0.2, 0.07], [0.06, 0.09], [0.11, 0.08], [0.13, 0], [0.135, -0.08]],
      cuts: [0.5], wrap: 0.22, round: 0.14, bow: 0.02,
      slot: (_, y) => (y < -0.2 ? "trim" : "paint"),
    }, "rearBumper");
    exhaust(out, EXHAUST, 0.08);

    // Wing on three legs, turned down at its ends.
    const wing = [[-0.76, 0.62], [-0.75, 0.8], [-0.68, 0.835], [-0.35, 0.85], [0, 0.855], [0.35, 0.85], [0.68, 0.835], [0.75, 0.8], [0.76, 0.62]] as const;
    out.add(blade(wing.map(([x, y]) => point(x, y, 1.8)), 0.24, 0.045), "paint", { part: "spoiler" });
    for (const x of [-0.6, 0, 0.6]) out.add(block(0.04, 0.32, 0.17, 0.012, [0.8, 0.8]), "paint", { at: [x, 0.69, 1.78], turn: [0.08, 0, 0], part: "spoiler" });
    mirrors(out, hull, -0.54, "paint");
    handles(out, hull, 0.1, "trim");
    handles(out, hull, 0.74, "trim");
    wipers(out, hull, -0.82, 0.68);
  },
};
