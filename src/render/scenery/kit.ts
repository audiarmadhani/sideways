import { BufferAttribute, BufferGeometry, Color, Matrix3, Matrix4, Vector3 } from "three";

/** How a vertex is painted and how it behaves in the shared scenery shader. */
export interface Coat {
  readonly colour: Color;
  /** Multiplies the colour. */
  readonly shade?: number;
  /** How far the wind moves it, metres. */
  readonly sway?: number;
  /** 1 takes on the colour of the instance, 0 keeps its own. */
  readonly tint?: number;
  /** Brightness after dark. */
  readonly glow?: number;
}

/** Where something stands and how big it is: middle x and z, half its width, and the height of its top. */
export type Bulk = readonly [number, number, number, number];

export const UP = new Vector3(0, 1, 0);
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Collects triangles for one geometry. Everything scenery draws shares this vertex layout. */
export class Kit {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colours: number[] = [];
  private readonly traits: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];
  private readonly bulks: number[] = [];
  private matrix = new Matrix4();
  private normalMatrix = new Matrix3();
  private readonly p = new Vector3();
  private readonly n = new Vector3();

  get triangles(): number {
    return this.indices.length / 3;
  }

  /** Everything `draw` adds is moved by `matrix`. */
  within(matrix: Matrix4, draw: () => void): this {
    const outer = this.matrix;
    const outerNormal = this.normalMatrix;
    this.matrix = outer.clone().multiply(matrix);
    this.normalMatrix = new Matrix3().getNormalMatrix(this.matrix);
    draw();
    this.matrix = outer;
    this.normalMatrix = outerNormal;
    return this;
  }

  /** Shorthand for `within`: move, then turn around the vertical. */
  at(x: number, y: number, z: number, yaw: number, draw: () => void): this {
    return this.within(new Matrix4().makeRotationY(yaw).setPosition(x, y, z), draw);
  }

  /**
   * Everything `draw` adds is one thing, which fades out as a whole when it would hide the road.
   * Without this only the parts in the way fade. Give `as` to fade along with something else.
   */
  whole(draw: () => void, as?: Bulk): Bulk {
    const first = this.positions.length / 3;
    draw();
    const [low, high] = [v(Infinity, Infinity, Infinity), v(-Infinity, -Infinity, -Infinity)];
    for (let i = first; i < this.positions.length / 3; i++) {
      this.p.fromArray(this.positions, i * 3);
      low.min(this.p);
      high.max(this.p);
    }
    const girth = Math.max(high.x - low.x, high.z - low.z) / 2;
    const bulk = as ?? ([(low.x + high.x) / 2, (low.z + high.z) / 2, girth, high.y] as const);
    while (this.bulks.length / 4 < first) this.bulks.push(0, 0, 0, 0);
    for (let i = first; i < this.positions.length / 3; i++) this.bulks.push(...bulk);
    return bulk;
  }

  vertex(position: Vector3, normal: Vector3, coat: Coat, uv?: readonly [number, number]): number {
    this.p.copy(position).applyMatrix4(this.matrix);
    this.n.copy(normal).applyMatrix3(this.normalMatrix).normalize();
    // Shaders can't normalise zero.
    if (this.n.lengthSq() < 0.5) this.n.set(0, 1, 0);
    const { colour, shade = 1, sway = 0, tint = 0, glow = 0 } = coat;
    this.positions.push(this.p.x, this.p.y, this.p.z);
    this.normals.push(this.n.x, this.n.y, this.n.z);
    this.colours.push(colour.r * shade, colour.g * shade, colour.b * shade);
    this.traits.push(sway, tint, glow);
    this.uvs.push(uv?.[0] ?? 0, uv?.[1] ?? 0);
    return this.positions.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  /** A flat face, corners anticlockwise from outside. */
  face(corners: readonly Vector3[], coat: Coat | ((corner: Vector3, index: number) => Coat), uvs?: readonly (readonly [number, number])[]): void {
    const [a, b, c] = corners;
    if (!a || !b || !c) return;
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const ids = corners.map((p, i) => this.vertex(p, normal, typeof coat === "function" ? coat(p, i) : coat, uvs?.[i]));
    for (let i = 2; i < ids.length; i++) this.triangle(ids[0] ?? 0, ids[i - 1] ?? 0, ids[i] ?? 0);
  }

  /** An upright box standing on `y`. The coat may depend on the corner. */
  box(x: number, y: number, z: number, width: number, height: number, depth: number, coat: Coat | ((corner: Vector3) => Coat)): void {
    const [w, d] = [width / 2, depth / 2];
    const c = [0, 1].flatMap((k) => [v(x - w, y + k * height, z - d), v(x + w, y + k * height, z - d), v(x + w, y + k * height, z + d), v(x - w, y + k * height, z + d)]);
    for (const quad of [[3, 2, 6, 7], [1, 0, 4, 5], [2, 1, 5, 6], [0, 3, 7, 4], [7, 6, 5, 4], [0, 1, 2, 3]]) {
      this.face(quad.map((i) => c[i] ?? v(0, 0, 0)), coat);
    }
  }

  /** A round beam through points. `radius` is given per point. Rounded normals. */
  tube(points: readonly Vector3[], radii: readonly number[], sides: number, coat: (k: number, around: number) => Coat, capped = false): void {
    const rings: number[][] = [];
    points.forEach((point, i) => {
      const along = (points[i + 1] ?? point).clone().sub(points[i - 1] ?? point).normalize();
      const side = Math.abs(along.y) > 0.9 ? v(1, 0, 0) : v(0, 1, 0);
      const a = side.cross(along).normalize();
      const b = along.clone().cross(a);
      rings.push(
        Array.from({ length: sides }, (_, j) => {
          const t = (j / sides) * Math.PI * 2;
          const out = a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
          return this.vertex(point.clone().addScaledVector(out, radii[i] ?? 0), out, coat(i / Math.max(1, points.length - 1), j / sides));
        }),
      );
    });
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < sides; j++) {
        const next = (j + 1) % sides;
        const [a, b, c, d] = [rings[i]?.[j] ?? 0, rings[i]?.[next] ?? 0, rings[i + 1]?.[next] ?? 0, rings[i + 1]?.[j] ?? 0];
        this.triangle(a, b, c);
        this.triangle(a, c, d);
      }
    }
    const tip = points.at(-1);
    const last = rings.at(-1);
    if (!capped || !tip || !last) return;
    const normal = tip.clone().sub(points.at(-2) ?? tip).normalize();
    const radius = radii.at(-1) ?? 0;
    const ring = last.map((id, j) => {
      this.p.fromArray(this.positions, id * 3).applyMatrix4(this.matrix.clone().invert());
      return this.vertex(this.p.clone(), normal, coat(1, j / sides));
    });
    if (radius > 0) for (let j = 2; j < sides; j++) this.triangle(ring[0] ?? 0, ring[j - 1] ?? 0, ring[j] ?? 0);
  }

  /** A straight upright cylinder or cone with a flat top. */
  post(x: number, y: number, z: number, height: number, bottom: number, top: number, sides: number, coat: Coat): void {
    this.tube([v(x, y, z), v(x, y + height, z)], [bottom, top], sides, () => coat, true);
  }

  /** A single leaf folded along its middle, two triangles. `normal` lights it as part of its clump. */
  leaf(base: Vector3, direction: Vector3, side: Vector3, length: number, width: number, droop: number, normal: Vector3, root: Coat, tip: Coat): void {
    const middle = base.clone().addScaledVector(direction, length * 0.45);
    middle.y -= droop * length * 0.2;
    const end = base.clone().addScaledVector(direction, length);
    end.y -= droop * length;
    const a = this.vertex(base, normal, root);
    const left = middle.clone().addScaledVector(side, -width / 2);
    const right = middle.addScaledVector(side, width / 2);
    const b = this.vertex(right, normal, tip);
    const c = this.vertex(end, normal, tip);
    const d = this.vertex(left, normal, tip);
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    const attribute = (name: string, values: number[], size: number) => g.setAttribute(name, new BufferAttribute(new Float32Array(values), size));
    attribute("position", this.positions, 3);
    attribute("normal", this.normals, 3);
    attribute("color", this.colours, 3);
    attribute("trait", this.traits, 3);
    attribute("uv", this.uvs, 2);
    if (this.bulks.length > 0) {
      while (this.bulks.length / 4 < this.positions.length / 3) this.bulks.push(0, 0, 0, 0);
      attribute("bulk", this.bulks, 4);
    }
    g.setIndex(this.indices);
    return g;
  }
}
