import { Vector3 } from "three";
import { CAR } from "../../../sim/car";
import type { Design } from "../design";
import { engine, exhaust, handles, HEADS, lampPair, mirrors, mudFlaps, onEnd, onTop, plate, roundLamp, wipers } from "../fittings";
import type { Hull } from "../hull";
import type { Sculptor } from "../sculptor";
import { block } from "../shapes";
import type { Slot } from "../slots";

const EXHAUST = [0.5, -0.27, 2.03] as const;
/** Edges of the three stripes along the top, from the outside in. */
const BAND = [0.64, 0.53, 0.42, 0.31] as const;

const ROOF_BAND = [0.9, 0.74, 0.58, 0.42] as const;

const stripe = (x: number, [a, b, c, d]: readonly [number, number, number, number]): Slot =>
  x > a || x < d ? "paint" : x > b ? "second" : x > c ? "accent" : "wood";

/** Short, square rally coupe: box arches, slab nose full of lamps, a deep chin and a tall rear wing. */
export const vierrad: Design = {
  hull: {
    nose: { z: -1.93, rake: 0.02 },
    tail: { z: 1.88, rake: 0.05 },
    half: [[-1.93, 0.76], [-1.75, 0.79], [1.7, 0.79], [1.88, 0.76]],
    belt: [[-1.93, 0.32], [-0.8, 0.39], [0.8, 0.42], [1.88, 0.43]],
    crown: [[-1.93, 0.02], [-1.2, 0.03], [1.88, 0.02]],
    sill: [[-1.93, -0.2], [-1.6, -0.25], [1.6, -0.25], [1.88, -0.17]],
    tuck: { low: 0.04, high: 0.045 },
    creases: [0.03, 0.2],
    shoulder: 0.035,
    flare: 0.06,
    lines: BAND,
    door: [-0.6, 0.42],
    bonnet: [-1.86, -0.72],
    slot: ({ zone, x, z }) => {
      if (zone === "edge") return "trim";
      if (zone === "lower") return "second";
      if (zone === "middle") return "accent";
      if (zone === "top" && z < 0) return stripe(x, BAND);
      return zone === "tail" ? "second" : "paint";
    },
  },
  cabin: {
    base: { front: -0.62, rear: 1.5, halfFront: 0.68, halfRear: 0.665 },
    roof: { front: -0.2, rear: 0.86, halfFront: 0.585, halfRear: 0.575, yFront: 0.87, yRear: 0.86 },
    crown: 0.02,
    bow: [0.05, 0.03],
    pillar: 0.1,
    sides: [[0.05, "paint"], [0.5, "glass"], [0.55, "trim"], [0.74, "glass"], [1, "paint"]],
    glass: [0.1, 0.86],
    rear: "glass",
    lines: ROOF_BAND.slice(1),
    rows: [0.5],
    roofSlot: (x) => stripe(x, ROOF_BAND),
    frame: "paint",
  },
  wheel: { spokes: 6, spoke: [0.13, 0.1], rim: "skin", face: "skin", behind: "rimDark", dish: 0.012, hub: { slot: "rimDark", radius: 0.06 } },
  exhausts: [EXHAUST],
  lamps: { head: [0.54, 0.17, -1.96], tail: [0.52, 0.22, 1.88] },
  beacon: [0, 0.92, 0.3],
  dress(out, hull) {
    for (const end of [-1, 1] as const) boxArch(out, hull, end * CAR.halfBase);
    // Air for the brakes and the rear radiators.
    for (const y of [0.02, 0.09, 0.16]) out.addPair(block(0.02, 0.035, 0.11, 0), "dark", { at: [ARCH_WIDTH, y, 0.78] });

    // Chin: as wide as the arches, with the radiator opening and brake ducts let into it.
    const face = hull.end("nose", -0.1) + 0.04;
    const part = "frontBumper" as const;
    out.add(block(1.5, 0.3, 0.1, 0), "metal", { at: [0, -0.04, face - 0.02] });
    out.add(block(1.78, 0.17, 0.42, 0.04, [0.99, 0.8]), "paint", { at: [0, 0, face], part });
    out.add(block(1.84, 0.21, 0.46, 0.03, [0.98, 0.92]), "paint", { at: [0, -0.19, face - 0.01], part });
    out.add(block(0.74, 0.14, 0.04, 0), "dark", { at: [0, -0.185, face - 0.218], part });
    out.addPair(block(0.3, 0.14, 0.04, 0), "dark", { at: [0.63, -0.185, face - 0.218], part });
    out.add(block(1.88, 0.03, 0.5, 0), "trim", { at: [0, -0.31, face - 0.04], part });

    onEnd(out, hull, "nose", "trim", { x: 0, y: 0.185, width: 1.46, height: 0.2, depth: 0.017 });
    for (const y of [0.135, 0.185, 0.235]) onEnd(out, hull, "nose", "metal", { x: 0, y, width: 0.66, height: 0.012, depth: 0.028 });
    lampPair(out, hull, "nose", HEADS, { x: 0.52, y: 0.185, width: 0.34, height: 0.15, depth: 0.035 });
    for (const x of [-0.56, -0.19, 0.19, 0.56]) {
      roundLamp(out, x < 0 ? "headLeft" : "headRight", 0.092, [x, 0.075, face - 0.205], "trim", part);
    }

    // Bonnet: a raised middle with two rows of louvres.
    onTop(out, hull, block(0.5, 0.05, 0.62, 0.02, [0.86, 0.9]), "paint", [0, -1.3], 0.012, "bonnet");
    for (const z of [-1.48, -1.36, -1.24, -1.12]) onTop(out, hull, block(0.36, 0.016, 0.055, 0), "dark", [0, z], 0.034, "bonnet");
    engine(out, hull, -1.32, "accent");

    // Louvres in the short boot, then the wing.
    for (const z of [1.62, 1.7, 1.78]) out.add(block(0.9, 0.016, 0.045, 0), "dark", { at: [0, hull.top(z) + 0.006, z] });
    const wing = { part: "spoiler" } as const;
    out.add(block(1.46, 0.045, 0.36, 0.016, [1, 0.9]), "accent", { at: [0, 0.8, 1.84], turn: [-0.2, 0, 0], ...wing });
    out.add(block(1.46, 0.08, 0.03, 0), "second", { at: [0, 0.865, 2.01], turn: [-0.2, 0, 0], ...wing });
    out.addPair(block(0.035, 0.42, 0.42, 0.012, [1, 0.86]), "paint", { at: [0.715, 0.65, 1.8], ...wing });

    onEnd(out, hull, "tail", "trim", { x: 0, y: 0.24, width: 1.4, height: 0.19, depth: 0.017 });
    lampPair(out, hull, "tail", ["tail", "tail"], { x: 0.5, y: 0.25, width: 0.34, height: 0.13, depth: 0.035 });
    lampPair(out, hull, "tail", ["amber", "amber"], { x: 0.65, y: 0.25, width: 0.07, height: 0.13, depth: 0.038 });
    lampPair(out, hull, "tail", ["reverse", "reverse"], { x: 0.29, y: 0.25, width: 0.06, height: 0.13, depth: 0.035 });
    plate(out, hull, "tail", 0.24, 0.03);
    out.add(block(1.76, 0.22, 0.26, 0.035), "paint", { at: [0, -0.02, hull.end("tail", -0.02) + 0.02], part: "rearBumper" });
    out.add(block(1.2, 0.09, 0.03, 0), "dark", { at: [0, -0.03, hull.end("tail", -0.02) + 0.145], part: "rearBumper" });
    exhaust(out, EXHAUST, 0.065);

    mudFlaps(out, "accent");
    mirrors(out, hull, -0.48, "paint");
    handles(out, hull, 0.3, "trim");
    wipers(out, hull, -0.67, 0.75);
  },
};

const ARCH_WIDTH = 0.925;
const ANGLES = [0, 21, 33, 42, 66, 90, 114, 138, 147, 159, 180] as const;

/** A flat-sided housing around one pair of wheels, squared off at the corners. The bands along the doors run on over it. */
function boxArch(out: Sculptor, hull: Hull, centre: number): void {
  const axle = -0.17;
  const rings = ANGLES.map((degrees) => {
    const angle = (degrees * Math.PI) / 180;
    const c = -Math.cos(angle), s = Math.sin(angle);
    const reach = 1 / Math.max(Math.abs(c) / 0.55, s / 0.5);
    const outer = { z: centre + c * reach, y: axle + s * reach };
    return { inner: { z: centre + c * 0.4, y: axle + s * 0.4 }, outer };
  });
  const foot = hull.sill(centre);
  const profile = [
    { inner: { z: centre - 0.4, y: foot }, outer: { z: centre - 0.55, y: foot } },
    ...rings,
    { inner: { z: centre + 0.4, y: foot }, outer: { z: centre + 0.55, y: foot } },
  ];
  for (const side of [-1, 1]) {
    const at = (x: number, p: { z: number; y: number }) => new Vector3(side * x, p.y, p.z);
    const face = (a: Vector3, b: Vector3, c: Vector3, d: Vector3, slot: Slot) => (side > 0 ? out.quad(a, b, c, d, slot) : out.quad(d, c, b, a, slot));
    profile.forEach((p, i) => {
      const next = profile[i + 1];
      if (!next) return;
      // The top slopes up to the window line, the ends slope in to the doors and bumpers.
      const root = (q: { z: number; y: number }) => at(0.72, { z: centre + (q.z - centre) * 1.09, y: q.y > 0.3 ? hull.belt(q.z) + 0.005 : q.y });
      const height = (p.outer.y + next.outer.y) / 2;
      const band = height < 0.03 ? "second" : height < 0.19 ? "accent" : "paint";
      face(at(ARCH_WIDTH, p.inner), at(ARCH_WIDTH, p.outer), at(ARCH_WIDTH, next.outer), at(ARCH_WIDTH, next.inner), band);
      face(at(ARCH_WIDTH, p.outer), root(p.outer), root(next.outer), at(ARCH_WIDTH, next.outer), band);
      face(at(0.72, p.inner), at(ARCH_WIDTH, p.inner), at(ARCH_WIDTH, next.inner), at(0.72, next.inner), "trim");
    });
  }
}
