import { Vector3 } from "three";
import type { Hull } from "./hull";
import type { Patch, Sculptor } from "./sculptor";
import type { Slot } from "./slots";

export interface CabinPlan {
  /** Where the glass meets the body. */
  readonly base: { readonly front: number; readonly rear: number; readonly halfFront: number; readonly halfRear: number };
  readonly roof: {
    readonly front: number; readonly rear: number; readonly halfFront: number; readonly halfRear: number;
    readonly yFront: number; readonly yRear: number;
  };
  readonly crown: number;
  /** How far the middle of the windscreen and rear window bulge out. */
  readonly bow: readonly [front: number, rear: number];
  /** Width of the pillars beside the windscreen, as a share of its half width. */
  readonly pillar: number;
  /** Along each side, front to back: where each window or pillar ends, 0 to 1. */
  readonly sides: readonly (readonly [end: number, slot: Slot])[];
  /** Share of the height where glass starts and ends. */
  readonly glass: readonly [number, number];
  readonly rear: Slot;
  /** Lines along the roof as shares of its half width, outermost first. */
  readonly lines: readonly number[];
  /** Lines across the roof, 0 at the front to 1. */
  readonly rows: readonly number[];
  /** x is a share of the half width, t runs front to back. */
  readonly roofSlot: (x: number, t: number) => Slot;
  readonly frame: Slot;
  /** How far the slope from the roof to the tail bulges out, for a fastback in one curve. */
  readonly fastback?: number;
}

const ROOF_BEVEL = 0.05;
const RECESS = 0.018;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Windscreens, side glass with pillars, and the roof. */
export function buildCabin(out: Sculptor, hull: Hull, plan: CabinPlan): void {
  const { base, roof, bow } = plan;
  const across = [1, 1 - plan.pillar, ...plan.lines.filter((x) => x < 1 - plan.pillar - 0.02), 0];
  const us = [...across.map((x) => -x), ...across.slice(0, -1).reverse()];
  const ts = [0, ...plan.sides.map(([end]) => end)];
  const levels = [0, plan.glass[0], (plan.glass[0] + plan.glass[1]) / 2, plan.glass[1], 1];

  /** A point on the walls: u across, t along, v up. */
  const wall = (u: number, t: number, v: number): Vector3 => {
    const bulge = (1 - u * u) * (t === 0 ? -bow[0] : t === 1 ? bow[1] : 0);
    const zBase = lerp(base.front, base.rear, t), zRoof = lerp(roof.front, roof.rear, t);
    const low = new Vector3(u * lerp(base.halfFront, base.halfRear, t), hull.belt(zBase) + 0.01, zBase + bulge);
    const high = new Vector3(u * lerp(roof.halfFront, roof.halfRear, t), lerp(roof.yFront, roof.yRear, t), zRoof + bulge);
    const p = low.lerp(high, v);
    p.y += (plan.fastback ?? 0) * t ** 3 * 4 * v * (1 - v);
    return p;
  };
  const top = (u: number, t: number): Vector3 => {
    const p = wall(u, t, 1);
    const long = roof.rear - roof.front;
    p.x -= Math.sign(u) * ROOF_BEVEL * Math.abs(u);
    p.z += ROOF_BEVEL * (1 - 2 * t) * Math.min(1, long);
    p.y += ROOF_BEVEL * 0.55 + plan.crown * (1 - u * u) * 4 * t * (1 - t);
    return p;
  };

  const loop: [u: number, t: number][] = [
    ...us.map((u): [number, number] => [u, 0]),
    ...ts.slice(1).map((t): [number, number] => [1, t]),
    ...us.slice(0, -1).reverse().map((u): [number, number] => [u, 1]),
    ...ts.slice(0, -1).reverse().map((t): [number, number] => [-1, t]),
  ];
  const grid = loop.map(([u, t]) => [...levels.map((v) => wall(u, t, v)), top(u, t)]);

  const frame: Patch = { slot: plan.frame };
  const cowl: Patch = { slot: "trim" };
  const pane = (slot: Slot): Patch => ({ slot, recess: slot === "glass" ? RECESS : 0 });
  const front = pane("glass"), rear = pane(plan.rear);
  const sidePanes = plan.sides.map(([, slot]) => [pane(slot), pane(slot)] as const);
  const patchAt = (i: number, k: number): Patch => {
    const [a, b] = [loop[i], loop[i + 1]];
    if (!a || !b) return frame;
    const glazed = k === 1 || k === 2;
    if (a[1] === b[1]) {
      const inner = Math.abs(a[0] + b[0]) / 2 < 1 - plan.pillar;
      if (k === 0) return a[1] === 0 ? cowl : frame;
      return glazed && inner ? (a[1] === 0 ? front : rear) : frame;
    }
    if (!glazed) return frame;
    const t = (a[1] + b[1]) / 2;
    const index = plan.sides.findIndex(([end]) => t < end);
    return sidePanes[index]?.[a[0] > 0 ? 0 : 1] ?? frame;
  };
  out.skin(grid, true, patchAt);

  const roofTs = [...new Set([0, ...plan.rows, 1])];
  const slots = new Map<Slot, Patch>();
  out.skin(us.map((u) => roofTs.map((t) => top(u, t))), true, (i, k) => {
    const x = Math.abs((us[i] ?? 0) + (us[i + 1] ?? 0)) / 2;
    const slot = plan.roofSlot(x, ((roofTs[k] ?? 0) + (roofTs[k + 1] ?? 1)) / 2);
    const known = slots.get(slot) ?? { slot };
    slots.set(slot, known);
    return known;
  });
}
