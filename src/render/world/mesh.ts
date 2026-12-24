import { BufferAttribute, BufferGeometry, Vector3 } from "three";

export type Data4 = readonly [number, number, number, number];
const NONE: Data4 = [0, 0, 0, 0];

/** Collects triangles. Each vertex carries two spare sets of four numbers for the shaders. */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly first: number[] = [];
  private readonly second: number[] = [];
  private readonly indices: number[] = [];

  vertex(p: Vector3, normal: Vector3, first: Data4 = NONE, second: Data4 = NONE): number {
    this.positions.push(p.x, p.y, p.z);
    // Where a shape folds to nothing it has no normal, and normalising zero in a shader makes black squares.
    if (normal.lengthSq() > 1e-12) this.normals.push(normal.x, normal.y, normal.z);
    else this.normals.push(0, 1, 0);
    this.first.push(...first);
    this.second.push(...second);
    return this.positions.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  /** Two rows of two: a and b, then c beyond a and d beyond b. Faces along (b - a) x (c - a). */
  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, b, d, c);
  }

  /** A flat four-sided face, corners in order around it. */
  face(corners: readonly [Vector3, Vector3, Vector3, Vector3], first?: Data4, second?: Data4): void {
    const [a, b, c, d] = corners;
    const normal = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
    const [i, j, k, l] = [this.vertex(a, normal, first, second), this.vertex(b, normal, first, second), this.vertex(c, normal, first, second), this.vertex(d, normal, first, second)];
    this.quad(i, j, l, k);
  }

  /** A box around `centre`, spanned by three half-edges that form a right-handed set. */
  box(centre: Vector3, x: Vector3, y: Vector3, z: Vector3, first?: Data4, second?: Data4): void {
    const at = (i: number, j: number, k: number) => centre.clone().addScaledVector(x, i).addScaledVector(y, j).addScaledVector(z, k);
    this.face([at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1)], first, second);
    this.face([at(1, -1, -1), at(-1, -1, -1), at(-1, 1, -1), at(1, 1, -1)], first, second);
    this.face([at(1, -1, 1), at(1, -1, -1), at(1, 1, -1), at(1, 1, 1)], first, second);
    this.face([at(-1, -1, -1), at(-1, -1, 1), at(-1, 1, 1), at(-1, 1, -1)], first, second);
    this.face([at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1), at(-1, 1, -1)], first, second);
    this.face([at(-1, -1, -1), at(1, -1, -1), at(1, -1, 1), at(-1, -1, 1)], first, second);
  }

  get empty(): boolean {
    return this.indices.length === 0;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.positions), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.normals), 3));
    g.setAttribute("dataA", new BufferAttribute(new Float32Array(this.first), 4));
    g.setAttribute("dataB", new BufferAttribute(new Float32Array(this.second), 4));
    g.setIndex(new BufferAttribute(new Uint32Array(this.indices), 1));
    return g;
  }
}

export interface Sweep {
  /** One row of profile points per station. Close a loop by repeating the first station at the end. */
  readonly rings: readonly (readonly Vector3[])[];
  /** Shader numbers for profile point `j` at station `i`. */
  data(i: number, j: number): readonly [Data4, Data4?];
  /** Turns the skin inside out, for shapes mirrored to the left-hand side. */
  readonly flip?: boolean;
  /** Share one normal between neighbouring profile segments instead of giving each edge a crease. */
  readonly round?: boolean;
}

/**
 * Draws a profile along a path. Smooth along the path, creased across it. Faces point up when the
 * profile runs left to right as seen looking along the path.
 */
export function sweep(mesh: MeshBuilder, { rings, data, flip = false, round = false }: Sweep): void {
  const columns = rings[0]?.length ?? 0;
  const point = (i: number, j: number) => rings[Math.min(rings.length - 1, Math.max(0, i))]?.[Math.min(columns - 1, Math.max(0, j))] ?? new Vector3();
  const first = point(0, 0);
  const closed = first.distanceTo(point(rings.length - 1, 0)) < 1e-6;
  const sign = flip ? -1 : 1;
  const along = (i: number, j: number) => {
    if (closed && (i === 0 || i === rings.length - 1)) return point(1, j).clone().sub(point(rings.length - 2, j));
    return point(i + 1, j).clone().sub(point(i - 1, j));
  };
  const normal = (i: number, j: number, from: number, to: number) =>
    point(i, to).clone().sub(point(i, from)).cross(along(i, j)).multiplyScalar(sign).normalize();

  for (let j = 0; j < columns - 1; j++) {
    let last: [number, number] | null = null;
    for (let i = 0; i < rings.length; i++) {
      const row = [j, j + 1].map((k) => {
        const n = round ? normal(i, k, Math.max(0, k - 1), Math.min(columns - 1, k + 1)) : normal(i, k, j, j + 1);
        return mesh.vertex(point(i, k), n, ...data(i, k));
      });
      const [a = 0, b = 0] = row;
      if (last) flip ? mesh.quad(last[1], last[0], b, a) : mesh.quad(last[0], last[1], a, b);
      last = [a, b];
    }
  }
}
