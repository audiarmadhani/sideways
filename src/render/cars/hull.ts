import { Vector2, Vector3 } from "three";
import { CAR } from "../../sim/car";
import { type Grid, type Patch, type Sculptor } from "./sculptor";
import { block } from "./shapes";
import type { Slot } from "./slots";

/** Values along the length of the car, as [z, value], front to back. */
export type Curve = readonly (readonly [number, number])[];

/** Smooth, but never overshoots its own points. */
export function sample(curve: Curve, z: number): number {
  const at = (i: number) => curve[Math.min(curve.length - 1, Math.max(0, i))] ?? [0, 0];
  let i = 0;
  while (i < curve.length - 2 && z > at(i + 1)[0]) i++;
  const [z0, v0] = at(i), [z1, v1] = at(i + 1);
  if (z <= z0 || z1 === z0) return v0;
  if (z >= z1) return v1;
  const slope = (a: readonly [number, number], b: readonly [number, number]) => (b[0] === a[0] ? 0 : (b[1] - a[1]) / (b[0] - a[0]));
  const here = slope(at(i), at(i + 1));
  const tangent = (other: number) => (other * here <= 0 ? 0 : (2 * other * here) / (other + here));
  const m0 = i === 0 ? here : tangent(slope(at(i - 1), at(i)));
  const m1 = i + 2 >= curve.length ? here : tangent(slope(at(i + 1), at(i + 2)));
  const d = z1 - z0, t = (z - z0) / d;
  return v0 * (1 + 2 * t) * (1 - t) ** 2 + m0 * d * t * (1 - t) ** 2 + v1 * t * t * (3 - 2 * t) + m1 * d * t * t * (t - 1);
}

export type HullZone = "under" | "edge" | "lower" | "middle" | "upper" | "bevel" | "top" | "nose" | "tail";

export interface HullCell {
  readonly zone: HullZone;
  readonly z: number;
  readonly y: number;
  /** Distance from the centre line. On top it is measured in the middle of the car, so stripes can narrow with the nose. */
  readonly x: number;
}

export interface HullPlan {
  /** Where the foot of each end is, and how far its top edge leans in towards the cabin. */
  readonly nose: { readonly z: number; readonly rake: number };
  readonly tail: { readonly z: number; readonly rake: number };
  /** Half width at the widest line. */
  readonly half: Curve;
  /** Height where the sides turn into the bonnet, boot and window line. */
  readonly belt: Curve;
  /** How much higher the middle is than the sides. */
  readonly crown: Curve;
  readonly sill: Curve;
  /** How much narrower the body is at the foot and at the belt. */
  readonly tuck: { readonly low: number; readonly high: number };
  /** Heights of the two lines along the doors. */
  readonly creases: readonly [number, number];
  /** Lets those lines sink with the belt, for a nose thinner than they are high. */
  readonly wedge?: boolean;
  readonly shoulder: number;
  /** Extra width over the wheels. */
  readonly flare: number;
  /** Lines along the top, as distances from the centre, outermost first. */
  readonly lines: readonly number[];
  readonly door: readonly [number, number];
  /** The panel reaches out to the first of the lines. */
  readonly bonnet: readonly [number, number];
  readonly cockpit?: { readonly from: number; readonly to: number; readonly depth: number };
  /** Openings sunk into the sides, behind the doors or in front of the rear wheels. */
  readonly intake?: { readonly from: number; readonly to: number; readonly depth: number; readonly zones: readonly HullZone[] };
  /** More places along the car that need an edge, because the shape or the colour changes there. */
  readonly cuts?: readonly number[];
  readonly slot: (cell: HullCell) => Slot;
}

const ARCH = { y: -0.17, radius: 0.415, lip: 0.055 } as const;
const ARCH_ANGLES = [0, 14, 32, 51, 70, 90, 110, 129, 148, 166, 180] as const;
const INNER = 0.5;
/** The outline of a car seen through scenery. */
const BAND = { y: 0.25, width: 0.1 } as const;
const CAP_COLUMNS = 6;
const LONGEST_CELL = 0.3;
const SIDE_ZONES = ["under", "edge", "lower", "middle", "upper", "bevel"] as const satisfies readonly HullZone[];

interface Column {
  readonly z: number;
  readonly edge: readonly [z: number, y: number];
  readonly lip: readonly [z: number, y: number];
  readonly flare: number;
  readonly arch: boolean;
}

/** The lower body: sides with real wheel arches, bonnet, boot and both ends. */
export class Hull {
  constructor(private readonly plan: HullPlan) {}

  half(z: number): number {
    return sample(this.plan.half, z);
  }

  belt(z: number): number {
    return sample(this.plan.belt, z);
  }

  sill(z: number): number {
    return sample(this.plan.sill, z);
  }

  /** Height of the upper surface. */
  top(z: number, x = 0): number {
    const edge = this.topEdge(z);
    return this.belt(z) + this.plan.shoulder * 0.55 + sample(this.plan.crown, z) * Math.max(0, 1 - (x / edge) ** 2);
  }

  /** Position of the flat front or back at height y. */
  end(which: "nose" | "tail", y: number): number {
    const { z, rake } = this.plan[which];
    const lean = (y - this.sill(z)) / (this.belt(z) - this.sill(z));
    return which === "nose" ? z + rake * lean : z - rake * lean;
  }

  /** How far the front or back is tilted, as a rotation about x for pieces placed on it. */
  tilt(which: "nose" | "tail"): number {
    const { z, rake } = this.plan[which];
    const angle = Math.atan2(rake, this.belt(z) - this.sill(z));
    return which === "nose" ? angle : -angle;
  }

  private topEdge(z: number): number {
    return this.half(z) - this.plan.tuck.high - this.plan.shoulder;
  }

  build(out: Sculptor): void {
    const { plan } = this;
    const columns = this.columns();
    const right: Grid = columns.map((c) => this.section(c));
    const left: Grid = right.map((row) => row.map((p) => new Vector3(-p.x, p.y, p.z)));

    const patches = new Map<Slot, Patch>();
    const plain = (slot: Slot): Patch => {
      const known = patches.get(slot) ?? { slot };
      patches.set(slot, known);
      return known;
    };
    const cockpit: Patch = { slot: "dark", recess: plan.cockpit?.depth ?? 0, rim: "seat" };
    const intake: Patch = { slot: "dark", recess: plan.intake?.depth ?? 0, rim: "trim" };
    const doors = { left: { part: "leftDoor", hollow: 0.08 }, right: { part: "rightDoor", hollow: 0.08 } } as const;
    const bonnet = { part: "bonnet", hollow: 0.2 } as const;
    const within = (z: number, [from, to]: readonly [number, number]) => z > from && z < to;

    const cell = (i: number, k: number, side: "left" | "right"): Patch | null => {
      const a = right[i]?.[k], b = right[i + 1]?.[k + 1];
      if (!a || !b) return null;
      const zone = SIDE_ZONES[k] ?? "top";
      const z = ((right[i]?.[4]?.z ?? 0) + (right[i + 1]?.[4]?.z ?? 0)) / 2;
      const lane = k - SIDE_ZONES.length;
      const outer = plan.lines[lane - 1] ?? 1, inner = plan.lines[lane] ?? 0;
      const x = zone === "top" ? (outer + inner) / 2 : (a.x + b.x) / 2;
      const slot = zone === "under" ? "dark" : plan.slot({ zone, z, x, y: (a.y + b.y) / 2 });
      if (plan.intake && plan.intake.zones.includes(zone) && within(z, [plan.intake.from, plan.intake.to])) return intake;
      const panel = zone === "lower" || zone === "middle" || zone === "upper";
      if (panel && within(z, plan.door)) return { slot, loose: doors[side] };
      if (zone === "top" && k > SIDE_ZONES.length) {
        if (within(z, plan.bonnet)) return { slot, loose: bonnet };
        if (plan.cockpit && within(z, [plan.cockpit.from, plan.cockpit.to])) return cockpit;
      }
      return plain(slot);
    };
    out.skin(right, true, (i, k) => cell(i, k, "right"));
    out.skin(left, false, (i, k) => cell(i, k, "left"));

    this.cap(out, right[0], left[0], "nose", plain);
    this.cap(out, right.at(-1), left.at(-1), "tail", plain);
    this.wells(out, columns);
    out.add(block(INNER * 2 + 0.02, 0.05, plan.tail.z - plan.nose.z - 0.3, 0.02), "dark", { at: [0, this.sill(0) + 0.03, 0] });
  }

  /**
   * Only the outer skin, in one piece, for showing the car through scenery. It is see-through, so nothing
   * may lie behind anything else: the part under the roof stays open.
   */
  buildShell(out: Sculptor, roofed: readonly [number, number] | null): void {
    const { cockpit } = this.plan;
    const right: Grid = this.columns().map((c) => this.section(c));
    const left: Grid = right.map((row) => row.map((p) => new Vector3(-p.x, p.y, p.z)));
    const paint: Patch = { slot: "paint" }, glass: Patch = { slot: "glass" };
    const cell = (i: number, k: number): Patch | null => {
      if (k === 0) return null;
      const z = ((right[i]?.[4]?.z ?? 0) + (right[i + 1]?.[4]?.z ?? 0)) / 2;
      if (k >= SIDE_ZONES.length && roofed && z > roofed[0] && z < roofed[1]) return null;
      return k > SIDE_ZONES.length && cockpit && z > cockpit.from && z < cockpit.to ? glass : paint;
    };
    out.skin(right, true, cell);
    out.skin(left, false, cell);
    this.cap(out, right[0], left[0], "nose", () => paint);
    this.cap(out, right.at(-1), left.at(-1), "tail", () => paint);

    // A bright band around the widest line of the body.
    const flank = right.map((row) => new Vector2(Math.max(...row.map((p) => p.x)), row[3]?.z ?? 0));
    const loop = [...flank, ...flank.toReversed().map((p) => new Vector2(-p.x, p.y))];
    const at = (i: number) => loop[(i + loop.length) % loop.length] ?? new Vector2();
    const edge = (i: number, reach: number) => {
      const along = at(i + 1).clone().sub(at(i - 1)).normalize();
      return new Vector3(at(i).x + along.y * reach, BAND.y, at(i).y - along.x * reach);
    };
    loop.forEach((_, i) => out.quad(edge(i, 0), edge(i + 1, 0), edge(i + 1, BAND.width), edge(i, BAND.width), "lens"));
  }

  /** Inner walls of the wheel wells, so nobody can look through the car. */
  private wells(out: Sculptor, columns: readonly Column[]): void {
    columns.forEach((c, i) => {
      const next = columns[i + 1];
      if (!next || !c.arch || !next.arch) return;
      const floor = this.sill(c.z);
      const wall = (x: number) => [
        new Vector3(x, floor, c.edge[0]), new Vector3(x, floor, next.edge[0]),
        new Vector3(x, next.edge[1], next.edge[0]), new Vector3(x, c.edge[1], c.edge[0]),
      ] as const;
      const [a, b, d, e] = wall(INNER);
      out.quad(e, d, b, a, "dark");
      out.quad(...wall(-INNER), "dark");
    });
  }

  private cap(out: Sculptor, right: readonly Vector3[] | undefined, left: readonly Vector3[] | undefined, zone: "nose" | "tail", plain: (slot: Slot) => Patch): void {
    if (!right || !left) return;
    const grid: Grid = Array.from({ length: CAP_COLUMNS + 1 }, (_, c) =>
      right.slice(1).map((p, k) => p.clone().lerp(left[k + 1] ?? p, 1 - c / CAP_COLUMNS)));
    out.skin(grid, zone === "nose", (i, k) => {
      const a = grid[i]?.[k], b = grid[i + 1]?.[k + 1];
      if (!a || !b) return null;
      return plain(this.plan.slot({ zone, x: Math.abs(a.x + b.x) / 2, y: (a.y + b.y) / 2, z: a.z }));
    });
  }

  private columns(): Column[] {
    const { nose, tail, door, bonnet, cockpit, intake, cuts = [], flare } = this.plan;
    const reach = ARCH.radius + ARCH.lip;
    const arches = [-CAR.halfBase, CAR.halfBase];
    const columns: Column[] = arches.flatMap((centre) => ARCH_ANGLES.map((degrees): Column => {
      const angle = (degrees * Math.PI) / 180;
      const foot = degrees === 0 || degrees === 180;
      const c = Math.cos(angle), s = Math.sin(angle);
      const z = centre - c * reach;
      const sill = this.sill(z);
      return {
        z, arch: true, flare: flare * Math.min(1, s * 2.2),
        edge: [centre - c * ARCH.radius, foot ? sill : ARCH.y + s * ARCH.radius],
        lip: [z, foot ? sill + ARCH.lip : ARCH.y + s * reach],
      };
    }));
    const wanted = [nose.z, nose.z + 0.1, tail.z - 0.1, tail.z, ...door, ...bonnet, ...(cockpit ? [cockpit.from, cockpit.to] : []), ...(intake ? [intake.from, intake.to] : []), ...cuts];
    for (const z of wanted) {
      const overArch = arches.some((centre) => Math.abs(z - centre) < reach + 0.03);
      if (!overArch && !columns.some((c) => Math.abs(c.z - z) < 0.03)) columns.push(this.plainColumn(z));
    }
    columns.sort((a, b) => a.z - b.z);
    return columns.flatMap((c, i) => {
      const gap = (columns[i + 1]?.z ?? c.z) - c.z;
      const extra = Math.ceil(gap / LONGEST_CELL) - 1;
      return [c, ...Array.from({ length: Math.max(0, extra) }, (_, n) => this.plainColumn(c.z + (gap * (n + 1)) / (extra + 1)))];
    });
  }

  private plainColumn(z: number): Column {
    const sill = this.sill(z);
    return { z, arch: false, flare: 0, edge: [z, sill], lip: [z, sill + ARCH.lip] };
  }

  /** One slice through the right half of the body, from the underside up and over to the centre line. */
  private section({ z, edge, lip, flare }: Column): Vector3[] {
    const { tuck, shoulder, creases, wedge, lines, nose, tail } = this.plan;
    const w = this.half(z);
    const belt = this.belt(z);
    const topEdge = this.topEdge(z);
    const rise = belt - lip[1];
    const ceiling = (share: number) => (wedge ? lip[1] + rise * share : Infinity);
    const crease = Math.min(ceiling(0.55), Math.max(creases[0], lip[1] + rise * 0.3));
    const waist = Math.min(ceiling(0.85), Math.max(creases[1], lip[1] + rise * 0.62));
    const points = [
      new Vector3(INNER, edge[1], edge[0]),
      new Vector3(w - tuck.low + flare, edge[1], edge[0]),
      new Vector3(w - tuck.low * 0.6 + flare, lip[1], lip[0]),
      new Vector3(w + flare * 0.65, crease, z),
      new Vector3(w - 0.01 + flare * 0.3, waist, z),
      new Vector3(w - tuck.high, belt, z),
      new Vector3(topEdge, belt + shoulder * 0.55, z),
      ...[...lines, 0].map((line) => {
        const x = line * Math.min(1, topEdge / (this.half(0) - tuck.high - shoulder));
        return new Vector3(x, this.top(z, x), z);
      }),
    ];
    const lean = (end: { z: number }, which: "nose" | "tail") => {
      const share = Math.max(0, 1 - Math.abs(z - end.z) / 0.25);
      if (share > 0) for (const p of points) p.z += (this.end(which, Math.min(p.y, belt)) - end.z) * share;
    };
    lean(nose, "nose");
    lean(tail, "tail");
    return points;
  }
}
