import { BufferAttribute, BufferGeometry, Euler, Matrix4, Quaternion, Vector3 } from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CAR_PARTS, type CarPart } from "../../game/contracts";
import { type Slot, SLOT_INDEX } from "./slots";

/** Edges sharper than this stay sharp. */
const CREASE = 0.62;
/** Shut line around doors and bonnets, m. */
const SHUT_LINE = 0.009;
const PANEL_THICKNESS = 0.03;

export type Grid = readonly (readonly Vector3[])[];

/** How one cell of a surface is made. */
export interface Patch {
  readonly slot: Slot;
  /** Sunk below the surface, for glass and cockpits. Cells sharing a Patch object share one hole. */
  readonly recess?: number;
  /** Colour of the edge around a sunk area. */
  readonly rim?: Slot;
  /** Cells sharing this object form one panel that can come off, with a dark hollow behind it. */
  readonly loose?: { readonly part: CarPart; readonly hollow: number };
}

const samePanel = (a: Patch, b: Patch | null) => (a.loose ? a.loose === b?.loose : a === b);

export interface Placement {
  readonly at?: readonly [number, number, number];
  readonly turn?: readonly [number, number, number];
  readonly part?: CarPart | undefined;
}

export interface CarGeometry {
  readonly geometry: BufferGeometry;
  /** Vertex ranges of the parts that can come off. */
  readonly parts: ReadonlyMap<CarPart, { readonly start: number; readonly count: number }>;
}

interface Triangle {
  readonly points: readonly [Vector3, Vector3, Vector3];
  readonly slot: Slot;
  readonly part: CarPart | undefined;
}

/** Collects triangles tagged with a slot and, for loose panels, a part. */
export class Sculptor {
  private triangles: Triangle[] = [];

  /** Corners run anticlockwise seen from outside. */
  quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, slot: Slot, part?: CarPart): void {
    this.triangle(a, b, c, slot, part);
    this.triangle(a, c, d, slot, part);
  }

  triangle(a: Vector3, b: Vector3, c: Vector3, slot: Slot, part?: CarPart): void {
    // Lofts pinch to a point at their ends, which leaves empty triangles.
    if (a.distanceToSquared(b) < 1e-9 || b.distanceToSquared(c) < 1e-9 || a.distanceToSquared(c) < 1e-9) return;
    this.triangles.push({ points: [a, b, c], slot, part });
  }

  add(geometry: BufferGeometry, slot: Slot, { at = [0, 0, 0], turn = [0, 0, 0], part }: Placement = {}): void {
    const matrix = new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(1, 1, 1));
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const position = flat.getAttribute("position");
    const corner = (i: number) => new Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix);
    for (let i = 0; i < position.count; i += 3) this.triangle(corner(i), corner(i + 1), corner(i + 2), slot, part);
  }

  /** The same piece on both sides of the car. */
  addPair(geometry: BufferGeometry, slot: Slot, placement: Placement & { at: readonly [number, number, number] }): void {
    const { at: [x, y, z], turn: [rx, ry, rz] = [0, 0, 0], part } = placement;
    this.add(geometry, slot, { at: [x, y, z], turn: [rx, ry, rz], part });
    this.add(geometry, slot, { at: [-x, y, z], turn: [rx, -ry, -rz], part });
  }

  /**
   * Covers a grid of points. The outside is where rows and columns turn anticlockwise, or the other
   * way round when `flip` is set. Cells for which `patchAt` gives null stay open. With `whole` the
   * entire surface belongs to one part that can come off.
   */
  skin(grid: Grid, flip: boolean, patchAt: (i: number, k: number) => Patch | null, whole?: CarPart): void {
    const columns = grid.length;
    const rows = grid[0]?.length ?? 0;
    const point = (i: number, k: number): Vector3 => {
      const p = grid[Math.min(columns - 1, Math.max(0, i))]?.[Math.min(rows - 1, Math.max(0, k))];
      if (!p) throw new Error("Empty grid");
      return p;
    };
    const normal = (i: number, k: number) => {
      const n = point(i + 1, k).clone().sub(point(i - 1, k)).cross(point(i, k + 1).clone().sub(point(i, k - 1)));
      return n.multiplyScalar(flip ? -1 : 1).normalize();
    };
    const inside = (i: number, k: number) => i >= 0 && k >= 0 && i < columns - 1 && k < rows - 1;
    const emit = (a: Vector3, b: Vector3, c: Vector3, d: Vector3, slot: Slot, part = whole) =>
      flip ? this.quad(d, c, b, a, slot, part) : this.quad(a, b, c, d, slot, part);

    for (let i = 0; i < columns - 1; i++) {
      for (let k = 0; k < rows - 1; k++) {
        const patch = patchAt(i, k);
        if (!patch) continue;
        const { slot, recess = 0, rim = "trim", loose } = patch;
        const isEdge = (di: number, dk: number) => inside(i + di, k + dk) && !samePanel(patch, patchAt(i + di, k + dk));
        const west = isEdge(-1, 0), east = isEdge(1, 0), south = isEdge(0, -1), north = isEdge(0, 1);
        const corners = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
        const surface = (depth: number, gap: number) => corners.map(([u, v]) => {
          const p = point(i + u, k + v).clone().addScaledVector(normal(i + u, k + v), -depth);
          const sideways = u === 0 ? (west ? 1 : 0) : east ? -1 : 0;
          const upwards = v === 0 ? (south ? 1 : 0) : north ? -1 : 0;
          if (sideways) p.addScaledVector(point(i + 1, k + v).clone().sub(point(i, k + v)).normalize(), sideways * gap);
          if (upwards) p.addScaledVector(point(i + u, k + 1).clone().sub(point(i + u, k)).normalize(), upwards * gap);
          return p;
        }) as [Vector3, Vector3, Vector3, Vector3]; // map keeps the length
        const wall = (rim: readonly Vector3[], floor: readonly Vector3[], wallSlot: Slot) => {
          for (const [edge, from, to] of [[south, 0, 1], [east, 1, 2], [north, 2, 3], [west, 3, 0]] as const) {
            const [a, b, c, d] = [rim[from], rim[to], floor[to], floor[from]];
            if (edge && a && b && c && d) emit(a, b, c, d, wallSlot);
          }
        };

        const face = surface(recess, loose ? SHUT_LINE : 0);
        emit(...face, slot, loose?.part);
        if (loose) {
          const [a, b, c, d] = surface(PANEL_THICKNESS, SHUT_LINE);
          emit(d, c, b, a, "trim", loose.part);
          const floor = surface(loose.hollow, 0);
          emit(...floor, "dark");
          wall(surface(0, 0), floor, "dark");
        } else if (recess > 0) {
          wall(surface(0, 0), face, rim);
        }
      }
    }
  }

  /** Takes a part off again, to make room for another one. */
  remove(part: CarPart): void {
    this.triangles = this.triangles.filter((t) => t.part !== part);
  }

  finish(): CarGeometry {
    const sorted: Triangle[] = this.triangles.filter((t) => !t.part);
    const parts = new Map<CarPart, { start: number; count: number }>();
    for (const part of CAR_PARTS) {
      const own = this.triangles.filter((t) => t.part === part);
      if (own.length === 0) throw new Error(`This body has no ${part}`);
      parts.set(part, { start: sorted.length * 3, count: own.length * 3 });
      sorted.push(...own);
    }
    return { geometry: toGeometry(sorted), parts };
  }

  /** For pieces without loose parts, such as wheels. */
  geometry(): BufferGeometry {
    return toGeometry(this.triangles);
  }
}

function toGeometry(triangles: readonly Triangle[]): BufferGeometry {
  const positions = new Float32Array(triangles.length * 9);
  const surface = new Uint8Array(triangles.length * 3 * 4);
  triangles.forEach(({ points, slot }, t) => points.forEach((p, c) => {
    p.toArray(positions, t * 9 + c * 3);
    surface[(t * 3 + c) * 4] = SLOT_INDEX[slot];
  }));
  const plain = new BufferGeometry();
  plain.setAttribute("position", new BufferAttribute(positions, 3));
  const geometry = toCreasedNormals(plain, CREASE);
  // Slot, then how scuffed the paint is, then two spare bytes for alignment.
  geometry.setAttribute("surface", new BufferAttribute(surface, 4));
  return geometry;
}
