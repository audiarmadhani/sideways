import { type BufferGeometry, LatheGeometry, Vector2 } from "three";
import { CAR } from "../../sim/car";
import type { TyreKind } from "../../sim/parts";
import { Sculptor } from "./sculptor";
import { block, dome, mouth } from "./shapes";
import type { Slot } from "./slots";

export interface WheelStyle {
  readonly spokes: number;
  /** Width of a spoke at the hub and at the rim. */
  readonly spoke: readonly [number, number];
  /** Turns every other spoke this far one way and the rest the other, radians, so that they cross in a lattice. */
  readonly cross?: number;
  readonly rim: Slot;
  readonly face: Slot;
  /** What shows between the spokes. */
  readonly behind: Slot;
  /** How far the spokes sit in from the outer edge. */
  readonly dish: number;
  readonly hub: { readonly slot: Slot; readonly radius: number };
  /** Round holes in a flat face, like the dial of an old telephone. */
  readonly holes?: { readonly count: number; readonly radius: number; readonly at: number };
}

interface TyreShape {
  /** Half the width. */
  readonly half: number;
  readonly rim: number;
  /** Radius under the tread blocks, as less than the wheel's own. */
  readonly bare: number;
  /** How far the tread is narrower than the walls on each side, and how much height that takes. */
  readonly shoulder: readonly [inwards: number, down: number];
}

const TYRE_SHAPES: Readonly<Record<TyreKind, TyreShape>> = {
  street: { half: CAR.wheelWidth / 2, rim: 0.235, bare: 0, shoulder: [0.035, 0.045] },
  slick: { half: 0.148, rim: 0.24, bare: 0, shoulder: [0.014, 0.02] },
  // Stretched over a rim that is too wide for it.
  drift: { half: 0.138, rim: 0.258, bare: 0, shoulder: [0.055, 0.075] },
  gravel: { half: 0.112, rim: 0.2, bare: 0.022, shoulder: [0.02, 0.05] },
  studded: { half: 0.102, rim: 0.222, bare: 0.012, shoulder: [0.018, 0.04] },
};

const SEGMENTS = 18;

/** The wheel under each kind of tyre: small white rally rims, deep polished dishes, or the car's own. */
function wheelFor(style: WheelStyle, tyres: TyreKind): WheelStyle {
  if (tyres === "drift") return { ...style, rim: "chrome", dish: Math.max(0.085, style.dish) };
  if (tyres !== "gravel") return style;
  const colour = style.face === "gold" ? "gold" : "skin";
  return { spokes: 8, spoke: [0.06, 0.095], rim: colour, face: colour, behind: "rimDark", dish: 0.014, hub: { slot: "rimDark", radius: 0.05 } };
}

/** One wheel, outer face towards +X. */
export function buildWheel(own: WheelStyle, tyres: TyreKind): BufferGeometry {
  const out = new Sculptor();
  const style = wheelFor(own, tyres);
  const { half: w, rim: RIM, bare, shoulder: [inwards, down] } = TYRE_SHAPES[tyres];
  const R = CAR.wheelRadius - bare;
  const lathe = (points: readonly (readonly [number, number])[]) =>
    new LatheGeometry(points.map(([r, x]) => new Vector2(r, x)), SEGMENTS).rotateZ(-Math.PI / 2);
  out.add(lathe([[0.16, -w], [R - down, -w], [R, -w + inwards], [R, w - inwards], [R - down, w], [RIM, w - 0.004]]), "rubber");
  addTread(out, tyres, R, w);
  const face = w - style.dish;
  out.add(lathe([[RIM, w - 0.004], [RIM - 0.022, w - 0.002], [RIM - 0.032, face - 0.03]]), style.rim);
  out.add(lathe([[RIM - 0.02, face - 0.029], [0, face - 0.029]]), style.behind);
  const length = RIM - 0.03;
  const [inner, outer] = style.spoke;
  for (let i = 0; i < style.spokes; i++) {
    const angle = (i / style.spokes) * Math.PI * 2;
    out.add(block(0.03, length, inner, 0, [1, outer / inner]), style.face, {
      at: [face - 0.016, (Math.cos(angle) * length) / 2, (Math.sin(angle) * length) / 2], turn: [angle + (style.cross ?? 0) * (i % 2 === 0 ? 1 : -1), 0, 0],
    });
  }
  if (style.holes) {
    const { count, radius, at } = style.holes;
    out.add(lathe([[RIM - 0.02, face - 0.014], [at + radius * 1.25, face - 0.002], [0, face - 0.002]]), style.face);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      out.add(mouth(radius, 10).rotateY(Math.PI / 2), "dark", { at: [face + 0.002, Math.cos(angle) * at, Math.sin(angle) * at] });
    }
  }
  out.add(dome(style.hub.radius, 0.028, 8).rotateY(-Math.PI / 2), style.hub.slot, { at: [face - 0.004, 0, 0] });
  return out.geometry();
}

function addTread(out: Sculptor, tyres: TyreKind, radius: number, half: number): void {
  /** Blocks around the tyre, each `size` wide, high and long. */
  const row = (count: number, x: number, offset: number, size: readonly [number, number, number], slot: Slot) => {
    const at = radius + size[1] / 2 - 0.004;
    for (let i = 0; i < count; i++) {
      const angle = ((i + offset) / count) * Math.PI * 2;
      out.add(block(...size, 0), slot, { at: [x, Math.cos(angle) * at, Math.sin(angle) * at], turn: [angle, 0, 0] });
    }
  };
  switch (tyres) {
    case "street": case "drift":
      return;
    case "slick":
      // The painted ring every racing tyre has on its wall.
      out.add(new LatheGeometry([[0.298, half + 0.001], [0.29, half + 0.003], [0.282, half + 0.001]].map(([r, x]) => new Vector2(r, x)), SEGMENTS).rotateZ(-Math.PI / 2), "skin");
      return;
    case "gravel":
      for (const [x, offset] of [[-half * 0.62, 0], [half * 0.62, 0], [0, 0.5]] as const) row(15, x, offset, [half * 0.58, 0.026, 0.075], "rubber");
      return;
    case "studded":
      for (const [x, offset] of [[-half * 0.5, 0], [half * 0.5, 0.5]] as const) {
        row(24, x, offset, [half * 0.86, 0.015, 0.05], "rubber");
        row(12, x, offset, [0.012, 0.022, 0.012], "chrome");
      }
      return;
    default: {
      const unknown: never = tyres;
      throw new Error(`Unknown tyres ${String(unknown)}`);
    }
  }
}
