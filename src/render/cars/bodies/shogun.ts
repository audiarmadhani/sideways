import type { Design } from "../design";
import { engine, exhaust, handles, HEADS, mirrors, moulding, onTop, plate, point, wipers } from "../fittings";
import { blade, block, dome } from "../shapes";

const EXHAUST = [0.48, -0.22, 2.11] as const;

/** Long-nosed turbo tourer: lamps of three round elements, a swollen bonnet, wide hips and a hoop of a wing. */
export const shogun: Design = {
  hull: {
    nose: { z: -1.96, rake: 0.05 },
    tail: { z: 1.96, rake: 0.05 },
    half: [[-1.96, 0.6], [-1.86, 0.71], [-1.68, 0.79], [-1.25, 0.85], [-0.7, 0.81], [0.1, 0.8], [0.7, 0.835], [1.25, 0.895], [1.6, 0.86], [1.82, 0.77], [1.96, 0.67]],
    belt: [[-1.96, 0.05], [-1.8, 0.2], [-1.5, 0.33], [-1.2, 0.38], [-0.4, 0.38], [0.4, 0.41], [1.2, 0.48], [1.7, 0.48], [1.96, 0.45]],
    crown: [[-1.96, 0.01], [-1.5, 0.04], [-0.8, 0.06], [-0.4, 0.05], [0.9, 0.04], [1.96, 0.03]],
    sill: [[-1.96, -0.18], [-1.65, -0.27], [1.6, -0.27], [1.96, -0.16]],
    tuck: { low: 0.08, high: 0.1 },
    creases: [0.0, 0.22],
    shoulder: 0.085,
    flare: 0.12,
    lines: [0.54, 0.28],
    door: [-0.4, 0.62],
    bonnet: [-1.72, -0.54],
    slot: ({ zone }) => (zone === "edge" ? "trim" : "paint"),
  },
  cabin: {
    base: { front: -0.46, rear: 1.66, halfFront: 0.67, halfRear: 0.56 },
    roof: { front: 0.24, rear: 0.78, halfFront: 0.52, halfRear: 0.49, yFront: 0.77, yRear: 0.76 },
    crown: 0.03,
    bow: [0.12, 0.08],
    pillar: 0.085,
    sides: [[0.045, "paint"], [0.51, "glass"], [0.565, "paint"], [0.8, "glass"], [1, "paint"]],
    glass: [0.1, 0.9],
    rear: "glass",
    lines: [0.5],
    rows: [0.12, 0.5],
    roofSlot: () => "paint",
    frame: "paint",
  },
  wheel: { spokes: 5, spoke: [0.075, 0.13], rim: "chrome", face: "metal", behind: "dark", dish: 0.015, hub: { slot: "metal", radius: 0.07 } },
  exhausts: [EXHAUST],
  lamps: { head: [0.48, 0.28, -1.76], tail: [0.48, 0.3, 1.98] },
  beacon: [0, 0.83, 0.5],
  dress(out, hull) {
    moulding(out, hull, "nose", {
      rows: [[-0.32, 0.02], [-0.26, 0.07], [-0.2, 0.09], [-0.05, 0.09], [0.02, 0.085], [0.075, 0.055], [0.1, 0], [0.105, -0.08]],
      cuts: [0.53, 0.44, 0.36], wrap: 0.24, round: 0.16, bow: 0.05,
      slot: (x, y) => {
        if (y < -0.26) return "trim";
        if (y > 0.02) return "paint";
        if (x < 0.36) return "dark";
        if (y > -0.05) return x > 0.53 ? "amber" : "paint";
        return x > 0.44 && x < 0.6 ? "dark" : "paint";
      },
    }, "frontBumper");
    // Three round elements side by side in a dark bowl on the slope of each wing.
    HEADS.forEach((head, i) => {
      const side = i === 0 ? -1 : 1;
      onTop(out, hull, dome(0.19, 0.03, 16).rotateX(Math.PI / 2).scale(1.05, 1, 0.72), "trim", [side * 0.47, -1.7], -0.01);
      for (const [x, z, radius, slot] of [[0.575, -1.67, 0.065, head], [0.45, -1.71, 0.07, head], [0.34, -1.74, 0.045, "lens"]] as const) {
        onTop(out, hull, dome(radius, 0.035, 12).rotateX(Math.PI / 2), slot, [side * x, z], 0.012);
      }
    });
    // The bulge that clears the big six.
    onTop(out, hull, dome(0.33, 0.11, 18).rotateX(Math.PI / 2).scale(1, 1, 1.35), "paint", [0, -1], -0.068, "bonnet");
    engine(out, hull, -1.15, "accent");

    // Duct ahead of each rear wheel.
    out.addPair(block(0.03, 0.2, 0.1, 0.008), "dark", { at: [hull.half(0.72) - 0.012, 0.06, 0.72], turn: [0.25, 0, 0] });

    for (const side of [-1, 1]) {
      const z = hull.end("tail", 0.3) + 0.005;
      out.add(dome(0.18, 0.02, 16).rotateY(Math.PI).scale(1.45, 0.62, 1), "trim", { at: [side * 0.41, 0.29, z] });
      for (const [x, radius, slot] of [[0.56, 0.072, "tail"], [0.41, 0.076, "tail"], [0.275, 0.052, "reverse"]] as const) {
        out.add(dome(radius, 0.03, 12).rotateY(Math.PI), slot, { at: [side * x, 0.29, z + 0.012] });
      }
    }
    moulding(out, hull, "tail", {
      rows: [[-0.32, 0], [-0.2, 0.06], [0.05, 0.09], [0.12, 0.07], [0.145, 0], [0.15, -0.08]],
      cuts: [0.42, 0.21], wrap: 0.28, round: 0.2, bow: 0.04,
      slot: (x, y) => (y < -0.2 && x < 0.5 ? "trim" : "paint"),
    }, "rearBumper");
    plate(out, hull, "tail", 0, 0.135, 0, "rearBumper");
    exhaust(out, EXHAUST, 0.085);

    // The hoop: legs rise from the wings, lean out and meet high over the boot.
    const hoop = [[-0.66, 0.46], [-0.74, 0.62], [-0.745, 0.77], [-0.63, 0.86], [-0.32, 0.895], [0, 0.905], [0.32, 0.895], [0.63, 0.86], [0.745, 0.77], [0.74, 0.62], [0.66, 0.46]] as const;
    out.add(blade(hoop.map(([x, y]) => point(x, y, 1.6 + (y - 0.46) * 0.5)), 0.25, 0.045), "paint", { part: "spoiler" });
    mirrors(out, hull, -0.26, "paint");
    handles(out, hull, 0.48, "trim");
    wipers(out, hull, -0.56, 0.55);
  },
};
