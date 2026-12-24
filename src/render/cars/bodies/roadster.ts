import { CylinderGeometry, IcosahedronGeometry, TorusGeometry } from "three";
import type { Design } from "../design";
import { bumper, engine, exhaust, HEADS, mirrors, onEnd, plate, point, roundLamp } from "../fittings";
import { bar, block, dome } from "../shapes";

const EXHAUST = [0.34, -0.2, 2.03] as const;
const STRIPE = 0.2;

/** Tiny open two-seater with rounded ends, a stripe down the middle and someone at the wheel. */
export const roadster: Design = {
  hull: {
    nose: { z: -1.98, rake: 0.12 },
    tail: { z: 1.94, rake: 0.1 },
    half: [[-1.98, 0.42], [-1.88, 0.58], [-1.7, 0.71], [-1.3, 0.79], [-0.4, 0.755], [0.4, 0.765], [1.2, 0.815], [1.6, 0.77], [1.84, 0.64], [1.94, 0.5]],
    belt: [[-1.98, 0.08], [-1.7, 0.22], [-1.25, 0.33], [-0.5, 0.32], [0.5, 0.33], [1.2, 0.41], [1.7, 0.33], [1.94, 0.2]],
    crown: [[-1.98, 0.05], [-1.2, 0.1], [-0.4, 0.1], [0.9, 0.07], [1.94, 0.05]],
    sill: [[-1.98, -0.14], [-1.65, -0.24], [1.6, -0.24], [1.94, -0.1]],
    tuck: { low: 0.1, high: 0.08 },
    creases: [0.02, 0.18],
    shoulder: 0.09,
    flare: 0.17,
    lines: [0.54, STRIPE],
    door: [-0.36, 0.46],
    bonnet: [-1.72, -0.72],
    cockpit: { from: -0.32, to: 0.66, depth: 0.42 },
    slot: ({ zone, x }) => (zone === "edge" || (zone === "top" && x < STRIPE) ? "second" : "paint"),
  },
  cabin: null,
  wheel: { spokes: 12, spoke: [0.022, 0.018], rim: "chrome", face: "chrome", behind: "dark", dish: 0.035, hub: { slot: "chrome", radius: 0.04 } },
  exhausts: [EXHAUST],
  lamps: { head: [0.58, 0.27, -1.72], tail: [0.5, 0.14, 1.94] },
  beacon: [0, 0.45, 1.25],
  dress(out, hull) {
    bumper(out, hull, "nose", { y: -0.08, height: 0.07, depth: 0.07, slot: "chrome", wrap: 0.12 });
    bumper(out, hull, "tail", { y: -0.04, height: 0.07, depth: 0.07, slot: "chrome", wrap: 0.12 });
    onEnd(out, hull, "nose", "dark", { x: 0, y: 0.02, width: 0.66, height: 0.12, depth: 0.02 });
    for (const x of [-0.2, -0.1, 0, 0.1, 0.2]) onEnd(out, hull, "nose", "chrome", { x, y: 0.02, width: 0.014, height: 0.1, depth: 0.03 });
    HEADS.forEach((head, i) => {
      const x = i === 0 ? -0.58 : 0.58;
      const z = -1.68;
      const y = hull.belt(z) + 0.05;
      out.add(dome(0.115, 0.3, 14).rotateY(Math.PI), "paint", { at: [x, y, z] });
      roundLamp(out, head, 0.095, [x, y, z]);
      out.add(dome(0.035, 0.03, 8), "amber", { at: [x * 0.86, -0.02, hull.end("nose", 0) + 0.02] });
    });
    // Bonnet strap and louvres.
    const strap = [-0.52, -0.35, -0.18, 0, 0.18, 0.35, 0.52].map((x) => point(x, hull.top(-1, x) + 0.004, -1));
    out.add(bar(strap, 0.018, 4), "seat", { part: "bonnet" });
    for (const x of [-0.38, 0.38]) {
      for (let i = 0; i < 4; i++) {
        const z = -1.45 + i * 0.08;
        out.add(block(0.2, 0.014, 0.04, 0.004), "trim", { at: [x, hull.top(z, x) + 0.006, z], turn: [0.3, 0, x < 0 ? 0.1 : -0.1], part: "bonnet" });
      }
    }
    engine(out, hull, -1.2, "accent");

    // Windscreen: a leaning pane in a bright frame.
    const foot = hull.top(-0.4, 0.4) - 0.02;
    const lean = 0.55;
    out.add(block(1.18, 0.25, 0.014, 0.003, [0.9, 1]), "glass", { at: [0, foot + 0.115, -0.33], turn: [lean, 0, 0] });
    const rail = (x: number, t: number) => point(x * (1 - 0.1 * t), foot + 0.225 * t, -0.4 + 0.14 * t);
    out.add(bar([rail(-0.6, 0), rail(-0.6, 1.04), rail(0.6, 1.04), rail(0.6, 0)], 0.016, 6), "chrome");

    // Cockpit.
    const floor = hull.top(0.2) - 0.42;
    out.add(block(1.0, 0.16, 0.12, 0.03), "trim", { at: [0, floor + 0.37, -0.25] });
    for (const x of [-0.27, 0.27]) {
      out.add(block(0.4, 0.13, 0.46, 0.04), "seat", { at: [x, floor + 0.08, 0.28] });
      out.add(block(0.4, 0.46, 0.12, 0.04, [0.8, 1]), "seat", { at: [x, floor + 0.28, 0.54], turn: [0.2, 0, 0] });
    }
    out.add(new TorusGeometry(0.13, 0.016, 5, 14), "trim", { at: [-0.27, floor + 0.4, -0.06], turn: [-0.45, 0, 0] });

    // Driver.
    const x = -0.27, z = 0.38;
    out.add(block(0.36, 0.34, 0.22, 0.07, [0.8, 0.8]), "second", { at: [x, floor + 0.3, z], turn: [0.12, 0, 0] });
    for (const side of [-1, 1]) out.add(block(0.085, 0.085, 0.38, 0.025), "second", { at: [x + side * 0.16, floor + 0.38, 0.14], turn: [-0.06, side * 0.16, 0] });
    out.add(new IcosahedronGeometry(0.145, 1), "skin", { at: [x, floor + 0.59, z - 0.02] });
    out.add(block(0.2, 0.075, 0.12, 0.02), "glass", { at: [x, floor + 0.595, z - 0.12] });
    out.add(new CylinderGeometry(0.147, 0.147, 0.03, 12).rotateZ(Math.PI / 2), "accent", { at: [x, floor + 0.592, z - 0.015] });

    // Roll hoop, which stands in for the spoiler.
    const deck = hull.top(0.72) - 0.04;
    const hoop = (side: number) => [point(side * 0.52, deck - 0.05, 0.76), point(side * 0.47, deck + 0.3, 0.78), point(side * 0.36, deck + 0.38, 0.78)];
    out.add(bar([...hoop(-1), ...hoop(1).reverse()], 0.032, 8), "chrome", { part: "spoiler" });
    out.addPair(bar([point(0.42, deck + 0.34, 0.79), point(0.38, deck + 0.02, 1.2)], 0.022, 6), "chrome", { at: [0, 0, 0], part: "spoiler" });

    for (const side of [-1, 1]) {
      out.add(dome(0.07, 0.05, 12).rotateY(Math.PI), "tail", { at: [side * 0.5, 0.14, 1.88] });
      out.add(dome(0.045, 0.04, 10).rotateY(Math.PI), "reverse", { at: [side * 0.33, 0.12, 1.905] });
    }
    plate(out, hull, "tail", 0.07, 0.02);
    exhaust(out, EXHAUST, 0.05);
    mirrors(out, hull, -0.3, "chrome");
  },
};
