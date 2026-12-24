import type { Design } from "../design";
import { bumper, engine, exhaust, handles, HEADS, lampPair, mirrors, onEnd, plate, point, wipers } from "../fittings";
import { bar, block, dome, rod } from "../shapes";

const EXHAUSTS = [[-0.52, -0.23, 2.09], [0.52, -0.23, 2.09]] as const;

/** Square-cut former patrol car: two-tone, light bar, push bar, search lamp and aerials. */
export const sedan: Design = {
  hull: {
    nose: { z: -1.99, rake: 0.02 },
    tail: { z: 1.99, rake: 0.03 },
    half: [[-1.99, 0.79], [-1.85, 0.825], [-1.2, 0.84], [1.2, 0.84], [1.85, 0.825], [1.99, 0.79]],
    belt: [[-1.99, 0.35], [-1, 0.4], [1.99, 0.42]],
    crown: [[-1.99, 0.02], [-1.2, 0.035], [1.99, 0.025]],
    sill: [[-1.99, -0.18], [-1.65, -0.24], [1.65, -0.24], [1.99, -0.17]],
    tuck: { low: 0.05, high: 0.05 },
    creases: [0.04, 0.23],
    shoulder: 0.045,
    flare: 0.1,
    lines: [0.6],
    door: [-0.66, 0.3],
    bonnet: [-1.88, -0.82],
    slot: ({ zone, z, x }) => {
      if (zone === "edge") return "trim";
      const doors = z > -0.68 && z < 1;
      if (zone === "lower" || zone === "middle" || zone === "upper") return doors ? "paint" : "second";
      if (zone === "top" && x < 0.6) return "second";
      return zone === "nose" || zone === "tail" ? "second" : "paint";
    },
  },
  cabin: {
    base: { front: -0.76, rear: 1.36, halfFront: 0.71, halfRear: 0.7 },
    roof: { front: -0.16, rear: 0.94, halfFront: 0.6, halfRear: 0.59, yFront: 0.9, yRear: 0.9 },
    crown: 0.025,
    bow: [0.06, 0.04],
    pillar: 0.1,
    sides: [[0.05, "paint"], [0.44, "glass"], [0.49, "trim"], [0.8, "glass"], [1, "paint"]],
    glass: [0.1, 0.87],
    rear: "glass",
    lines: [0.5],
    rows: [0.5],
    roofSlot: () => "paint",
    frame: "paint",
  },
  wheel: { spokes: 8, spoke: [0.09, 0.05], rim: "rimDark", face: "rimDark", behind: "dark", dish: 0.03, hub: { slot: "chrome", radius: 0.085 } },
  exhausts: EXHAUSTS,
  lamps: { head: [0.5, 0.19, -2.03], tail: [0.58, 0.21, 2.02] },
  beacon: null,
  dress(out, hull) {
    bumper(out, hull, "nose", { y: -0.04, height: 0.15, depth: 0.1, slot: "trim", strip: "metal", wrap: 0.18 });
    bumper(out, hull, "tail", { y: -0.03, height: 0.15, depth: 0.1, slot: "trim", strip: "metal", wrap: 0.18 });
    onEnd(out, hull, "nose", "trim", { x: 0, y: 0.19, width: 1.52, height: 0.2, depth: 0.02 });
    lampPair(out, hull, "nose", HEADS, { x: 0.62, y: 0.195, width: 0.2, height: 0.14, depth: 0.04 });
    lampPair(out, hull, "nose", HEADS, { x: 0.4, y: 0.195, width: 0.2, height: 0.14, depth: 0.04 });
    onEnd(out, hull, "nose", "chrome", { x: 0, y: 0.195, width: 0.54, height: 0.15, depth: 0.028 });
    for (const x of [-0.18, -0.06, 0.06, 0.18]) onEnd(out, hull, "nose", "dark", { x, y: 0.195, width: 0.09, height: 0.115, depth: 0.034 });

    // Push bar.
    const z = hull.end("nose", 0) - 0.13;
    const part = "frontBumper" as const;
    for (const x of [-0.26, 0.26]) out.add(block(0.055, 0.42, 0.06, 0.015), "trim", { at: [x, 0.09, z], part });
    out.add(bar([point(-0.55, 0.02, z + 0.06), point(-0.44, 0.25, z), point(0.44, 0.25, z), point(0.55, 0.02, z + 0.06)], 0.026, 6), "trim", { part });
    engine(out, hull, -1.35, "accent");

    // Light bar.
    const y = 0.985, barZ = 0.24;
    out.add(block(1.12, 0.035, 0.2, 0.01), "trim", { at: [0, y - 0.03, barZ] });
    out.add(block(0.2, 0.075, 0.2, 0.02), "metal", { at: [0, y + 0.02, barZ] });
    out.add(block(0.44, 0.1, 0.22, 0.03, [0.94, 0.75]), "sirenRed", { at: [-0.33, y + 0.03, barZ] });
    out.add(block(0.44, 0.1, 0.22, 0.03, [0.94, 0.75]), "sirenBlue", { at: [0.33, y + 0.03, barZ] });

    // Search lamp by the pillar and aerials on the boot.
    out.add(rod(0.055, 0.1, 10).rotateY(Math.PI / 2), "chrome", { at: [-0.8, 0.53, -0.62] });
    out.add(dome(0.05, 0.02, 10), "lens", { at: [-0.8, 0.53, -0.67] });
    for (const [x, tall] of [[-0.42, 0.55], [0.36, 0.42]] as const) {
      out.add(block(0.012, tall, 0.012, 0.002), "trim", { at: [x, hull.top(1.6) + tall / 2, 1.6], turn: [0.16, 0, 0] });
      out.add(rod(0.03, 0.03, 8).rotateZ(Math.PI / 2), "trim", { at: [x, hull.top(1.6) + 0.01, 1.64] });
    }

    onEnd(out, hull, "tail", "trim", { x: 0, y: 0.21, width: 1.52, height: 0.17, depth: 0.02 });
    lampPair(out, hull, "tail", ["tail", "tail"], { x: 0.58, y: 0.215, width: 0.32, height: 0.13, depth: 0.035 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.35, y: 0.215, width: 0.1, height: 0.13, depth: 0.035 });
    plate(out, hull, "tail", 0.215, 0.03);
    out.add(block(1.46, 0.05, 0.16, 0.014, [0.98, 0.6]), "second", { at: [0, hull.top(1.9) + 0.03, 1.9], turn: [-0.12, 0, 0], part: "spoiler" });
    for (const pipeEnd of EXHAUSTS) exhaust(out, pipeEnd);
    mirrors(out, hull, -0.54, "trim");
    handles(out, hull, 0.16, "trim");
    handles(out, hull, 0.76, "trim");
    wipers(out, hull, -0.8, 0.7);
  },
};
