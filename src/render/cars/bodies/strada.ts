import type { Design } from "../design";
import { engine, exhaust, lampPair, mirrors, mudFlaps, onEnd, onTop, plate, roundLamp, roundTailLamp } from "../fittings";
import { block } from "../shapes";

const EXHAUSTS = [[-0.16, -0.24, 2.0], [0.16, -0.24, 2.0]] as const;
const ARROW = [0.56, 0.3] as const;

/** Stubby mid-engined rally wedge: a visor of a windscreen, slats behind it and lamps on the nose. */
export const strada: Design = {
  hull: {
    nose: { z: -2.0, rake: 0.1 },
    tail: { z: 1.88, rake: 0.05 },
    half: [[-2.0, 0.7], [-1.8, 0.76], [-1.25, 0.8], [1.3, 0.8], [1.88, 0.76]],
    belt: [[-2.0, 0.1], [-1.75, 0.21], [-1.5, 0.31], [-1.25, 0.365], [-0.7, 0.375], [0.6, 0.42], [1.25, 0.47], [1.88, 0.47]],
    crown: [[-2.0, 0.02], [-1.3, -0.03], [-1.05, 0.01], [1.88, 0.02]],
    sill: [[-2.0, -0.22], [-1.6, -0.26], [1.6, -0.26], [1.88, -0.14]],
    tuck: { low: 0.06, high: 0.06 },
    creases: [-0.08, 0.05],
    shoulder: 0.05,
    flare: 0.15,
    lines: ARROW,
    door: [-0.66, 0.36],
    bonnet: [-1.88, -1.1],
    slot: ({ zone, x, z }) => {
      if (zone === "edge") return "trim";
      if (zone === "lower") return "second";
      if (zone === "middle") return "accent";
      if (zone === "nose") return "second";
      if (zone === "top" && z < -0.6) return x < ARROW[1] ? "paint" : x < ARROW[0] ? "accent" : "second";
      return "paint";
    },
  },
  cabin: {
    base: { front: -0.72, rear: 1.5, halfFront: 0.66, halfRear: 0.64 },
    roof: { front: -0.15, rear: 0.42, halfFront: 0.51, halfRear: 0.51, yFront: 0.71, yRear: 0.72 },
    crown: 0.02,
    bow: [0.36, 0],
    pillar: 0.03,
    sides: [[0.015, "trim"], [0.5, "glass"], [1, "paint"]],
    glass: [0.06, 0.88],
    rear: "dark",
    lines: [0.84, 0.62, 0.36],
    rows: [0.5],
    roofSlot: (x) => (x < 0.62 ? "second" : "paint"),
    frame: "paint",
  },
  wheel: { spokes: 5, spoke: [0.14, 0.08], rim: "rim", face: "rim", behind: "dark", dish: 0.035, hub: { slot: "rimDark", radius: 0.05 } },
  exhausts: EXHAUSTS,
  lamps: { head: [0.4, 0.2, -1.95], tail: [0.5, 0.23, 1.88] },
  beacon: [0, 0.76, 0.1],
  dress(out, hull) {
    const part = "frontBumper" as const;
    const face = hull.end("nose", -0.1);
    out.add(block(1.3, 0.14, 0.08), "metal", { at: [0, -0.1, face + 0.03] });
    out.add(block(1.5, 0.12, 0.2, 0.03, [0.96, 0.8]), "second", { at: [0, -0.17, face + 0.02], part });
    out.add(block(0.8, 0.07, 0.03, 0), "dark", { at: [0, -0.16, face - 0.085], part });
    out.add(block(1.62, 0.03, 0.3, 0), "trim", { at: [0, -0.245, face + 0.02], part });

    // Lamp pod on the nose.
    out.add(block(1.2, 0.17, 0.22, 0.04, [0.96, 0.6]), "trim", { at: [0, 0.2, -1.86], part });
    for (const x of [-0.45, -0.15, 0.15, 0.45]) {
      roundLamp(out, x < 0 ? "headLeft" : "headRight", 0.108, [x, 0.205, -1.985], "chrome", part);
    }
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.6, y: -0.06, width: 0.12, height: 0.05, depth: 0.03 });

    // Pop-up lamp lids and radiator outlets.
    for (const side of [-1, 1]) {
      onTop(out, hull, block(0.24, 0.016, 0.24, 0), "trim", [side * 0.43, -1.55], 0.006);
      for (const z of [-1.4, -1.31, -1.22]) onTop(out, hull, block(0.32, 0.018, 0.05, 0), "dark", [side * 0.21, z], 0.008, "bonnet");
    }
    engine(out, hull, -1.3, "accent");

    // Slats over the engine, following the fall from the roof to the tail.
    const slats = 7;
    for (let i = 0; i < slats; i++) {
      const t = (i + 0.6) / slats;
      const z = 0.45 + t * 0.98, y = 0.755 - t * 0.23;
      out.add(block(0.92 + t * 0.2, 0.022, 0.12, 0), "trim", { at: [0, y, z] });
    }
    // Hoop at the back of the roof.
    out.add(block(1.06, 0.04, 0.2, 0.012), "paint", { at: [0, 0.835, 0.42], turn: [-0.16, 0, 0] });
    out.addPair(block(0.035, 0.12, 0.2, 0.01), "paint", { at: [0.48, 0.775, 0.4] });
    // Ducktail.
    out.add(block(1.4, 0.05, 0.36, 0.016, [0.97, 0.9]), "paint", { at: [0, 0.56, 1.78], turn: [-0.3, 0, 0], part: "spoiler" });
    out.addPair(block(0.06, 0.12, 0.2, 0.012), "paint", { at: [0.62, 0.505, 1.8], part: "spoiler" });

    onEnd(out, hull, "tail", "trim", { x: 0, y: 0.22, width: 1.36, height: 0.26, depth: 0.02 });
    for (const [x, slot] of [[0.56, "tail"], [0.36, "amber"]] as const) {
      for (const side of [-1, 1]) roundTailLamp(out, slot, 0.078, [side * x, 0.23, hull.end("tail", 0.23) + 0.03]);
    }
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.36, y: 0.12, width: 0.1, height: 0.04, depth: 0.03 });
    plate(out, hull, "tail", 0.22, 0.03);
    out.add(block(1.5, 0.12, 0.12, 0.03), "second", { at: [0, -0.02, hull.end("tail", -0.02) + 0.04], part: "rearBumper" });
    for (const pipeEnd of EXHAUSTS) exhaust(out, pipeEnd, 0.055);

    mudFlaps(out, "trim");
    mirrors(out, hull, -0.36, "paint");
    // One wiper for the whole visor.
    out.add(block(0.36, 0.014, 0.018, 0), "trim", { at: [0.05, 0.455, -1.0], turn: [0, 0, 0.12] });
  },
};
