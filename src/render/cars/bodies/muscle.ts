import type { Design } from "../design";
import { bumper, engine, handles, HEADS, lampPair, mirrors, onEnd, plate, point, roundLamp, wipers } from "../fittings";
import { bar, block, mouth, pipe } from "../shapes";

const STRIPE = [0.38, 0.09] as const;
const EXHAUSTS = [[-0.94, -0.21, 0.82], [0.94, -0.21, 0.82]] as const;

/** Long bonnet, short cabin, fat stripes, an intake through the bonnet and side pipes. */
export const muscle: Design = {
  hull: {
    nose: { z: -1.95, rake: -0.07 },
    tail: { z: 2, rake: 0.06 },
    half: [[-1.95, 0.8], [-1.8, 0.83], [-1.2, 0.85], [-0.2, 0.825], [0.5, 0.83], [1.2, 0.87], [1.8, 0.84], [2, 0.8]],
    belt: [[-1.95, 0.37], [-1.2, 0.42], [-0.3, 0.41], [0.4, 0.42], [1.15, 0.5], [2, 0.44]],
    crown: [[-1.95, 0.03], [-1.2, 0.06], [-0.4, 0.05], [1.2, 0.03], [2, 0.03]],
    sill: [[-1.95, -0.16], [-1.6, -0.25], [1.6, -0.25], [2, -0.12]],
    tuck: { low: 0.07, high: 0.06 },
    creases: [0.06, 0.24],
    shoulder: 0.06,
    flare: 0.1,
    lines: [0.6, ...STRIPE],
    door: [-0.3, 0.66],
    bonnet: [-1.84, -0.5],
    slot: ({ zone, x, y }) => {
      if (zone === "edge") return y < -0.1 ? "chrome" : "paint";
      if (x < STRIPE[0] && x > STRIPE[1] && zone === "top") return "second";
      return "paint";
    },
  },
  cabin: {
    base: { front: -0.42, rear: 1.42, halfFront: 0.7, halfRear: 0.62 },
    roof: { front: 0.2, rear: 0.86, halfFront: 0.575, halfRear: 0.55, yFront: 0.84, yRear: 0.84 },
    crown: 0.03,
    bow: [0.08, 0.03],
    pillar: 0.09,
    sides: [[0.05, "paint"], [0.56, "glass"], [0.61, "paint"], [0.7, "glass"], [1, "paint"]],
    glass: [0.1, 0.87],
    rear: "glass",
    lines: [0.62, 0.15],
    rows: [0.25, 0.5, 0.75],
    roofSlot: (x) => (x < 0.62 && x > 0.15 ? "second" : "paint"),
    frame: "paint",
  },
  wheel: { spokes: 5, spoke: [0.075, 0.06], rim: "chrome", face: "chrome", behind: "dark", dish: 0.06, hub: { slot: "trim", radius: 0.05 } },
  exhausts: EXHAUSTS,
  lamps: { head: [0.54, 0.22, -2.07], tail: [0.5, 0.25, 2.0] },
  beacon: [0, 0.91, 0.5],
  dress(out, hull) {
    bumper(out, hull, "nose", { y: 0.01, height: 0.1, depth: 0.1, slot: "chrome", wrap: 0.16 });
    bumper(out, hull, "tail", { y: 0.03, height: 0.11, depth: 0.1, slot: "chrome", wrap: 0.16 });
    out.addPair(block(0.07, 0.16, 0.06, 0.015), "trim", { at: [0.3, 0.01, hull.end("nose", 0) - 0.12], part: "frontBumper" });
    onEnd(out, hull, "nose", "trim", { x: 0, y: -0.12, width: 1.4, height: 0.08, depth: 0.05 });
    onEnd(out, hull, "nose", "dark", { x: 0, y: 0.22, width: 1.5, height: 0.2, depth: 0.02 });
    for (const y of [0.16, 0.22, 0.28]) onEnd(out, hull, "nose", "metal", { x: 0, y, width: 0.7, height: 0.012, depth: 0.03 });
    const face = hull.end("nose", 0.22) - 0.035;
    HEADS.forEach((head, i) => {
      const side = i === 0 ? -1 : 1;
      roundLamp(out, head, 0.082, [side * 0.64, 0.22, face]);
      roundLamp(out, head, 0.082, [side * 0.44, 0.22, face]);
    });
    lampPair(out, hull, "nose", ["amber", "amber"], { x: 0.6, y: -0.02, width: 0.14, height: 0.05, depth: 0.06 });

    // Air intake through the bonnet, with its butterflies showing.
    const z = -1.08, y = hull.top(z);
    out.add(block(0.5, 0.1, 0.62, 0.03, [0.9, 0.9]), "trim", { at: [0, y + 0.02, z], part: "bonnet" });
    out.add(block(0.36, 0.13, 0.4, 0.03, [0.9, 0.85]), "chrome", { at: [0, y + 0.11, z + 0.02], part: "bonnet" });
    for (const x of [-0.09, 0.09]) {
      out.add(pipe(0.07, 0.06, 10).rotateX(-0.35).rotateY(Math.PI), "metal", { at: [x, y + 0.13, z - 0.2], part: "bonnet" });
      out.add(mouth(0.055, 10), "dark", { at: [x, y + 0.13, z - 0.195], part: "bonnet" });
    }
    engine(out, hull, z, "accent");

    onEnd(out, hull, "tail", "dark", { x: 0, y: 0.25, width: 1.5, height: 0.17, depth: 0.02 });
    for (const x of [0.66, 0.48, 0.3]) lampPair(out, hull, "tail", ["tail", "tail"], { x, y: 0.25, width: 0.14, height: 0.13, depth: 0.035 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.55, y: -0.07, width: 0.14, height: 0.05, depth: 0.03 });
    plate(out, hull, "tail", 0.24, 0.03);
    out.add(block(1.42, 0.08, 0.24, 0.02, [0.97, 0.45]), "paint", { at: [0, hull.top(1.88) + 0.035, 1.9], turn: [-0.18, 0, 0], part: "spoiler" });
    for (const side of [-1, 1]) {
      const x = side * 0.235;
      out.add(block(0.27, 0.084, 0.244, 0.02, [0.97, 0.45]), "second", { at: [x, hull.top(1.88) + 0.037, 1.9], turn: [-0.18, 0, 0], part: "spoiler" });
      out.add(bar([point(side * 0.8, -0.17, -0.74), point(side * 0.92, -0.22, -0.6), point(side * 0.94, -0.21, 0.7)], 0.045, 7), "chrome");
      out.add(pipe(0.055, 0.14), "chrome", { at: [side * 0.94, -0.21, 0.82] });
      out.add(mouth(0.04), "dark", { at: [side * 0.94, -0.21, 0.79] });
    }
    mirrors(out, hull, -0.2, "chrome");
    handles(out, hull, 0.52, "chrome");
    wipers(out, hull, -0.46, 0.7);
  },
};
