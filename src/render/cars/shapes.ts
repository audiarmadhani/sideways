import { BufferAttribute, BufferGeometry, CylinderGeometry, LatheGeometry, Vector2, Vector3 } from "three";

/** Thinner pieces than this keep square edges: nobody can see the bevel, and it costs 32 triangles. */
const THIN = 0.036;

/** A box with cut-off edges. `top` scales the upper face in x and z, for tapered pieces. */
export function block(
  width: number, height: number, depth: number,
  wantedBevel = Math.min(width, height, depth) * 0.22,
  top: readonly [number, number] = [1, 1],
): BufferGeometry {
  const bevel = Math.min(width, height, depth) < THIN ? 0 : wantedBevel;
  const half = [width / 2, height / 2, depth / 2] as const;
  /** The corner's vertex that lies on the face across `axis`. */
  const vertex = (signs: readonly [number, number, number], axis: 0 | 1 | 2): Vector3 => {
    const reach = (a: 0 | 1 | 2) => signs[a] * (half[a] - (a === axis ? 0 : bevel));
    const upper = signs[1] > 0;
    return new Vector3(reach(0) * (upper ? top[0] : 1), reach(1), reach(2) * (upper ? top[1] : 1));
  };
  const out: number[] = [];
  /** Adds a convex polygon, turned so that it faces away from the middle. */
  const polygon = (...points: Vector3[]) => {
    const [a, b, c] = points;
    if (!a || !b || !c) return;
    const facing = b.clone().sub(a).cross(c.clone().sub(a)).dot(a.clone().add(b).add(c));
    const ring = facing < 0 ? points.reverse() : points;
    for (let i = 1; i + 1 < ring.length; i++) for (const p of [ring[0], ring[i], ring[i + 1]]) if (p) out.push(p.x, p.y, p.z);
  };
  const signs = [-1, 1] as const;
  const axes = [0, 1, 2] as const;
  const place = (axis: 0 | 1 | 2, s: number, u: number, v: number): readonly [number, number, number] =>
    axis === 0 ? [s, u, v] : axis === 1 ? [u, s, v] : [u, v, s];
  for (const axis of axes) {
    for (const s of signs) polygon(...([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]) => vertex(place(axis, s, u, v), axis)));
    // Bevels along the edges parallel to this axis.
    const [p, q] = axis === 0 ? [1, 2] as const : axis === 1 ? [0, 2] as const : [0, 1] as const;
    for (const u of signs) for (const v of signs) {
      const near = place(axis, -1, u, v), far = place(axis, 1, u, v);
      polygon(vertex(near, p), vertex(far, p), vertex(far, q), vertex(near, q));
    }
  }
  for (const x of signs) for (const y of signs) for (const z of signs) polygon(...axes.map((axis) => vertex([x, y, z], axis)));
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(out), 3));
  return geometry;
}

/** A flat plate standing along the car, from its outline as [z, y] corners. The first corner must see all the others. */
export function slab(outline: readonly (readonly [number, number])[], thickness: number): BufferGeometry {
  const out: number[] = [];
  const half = thickness / 2;
  const turn = outline.reduce((sum, [z, y], i) => {
    const [nz, ny] = outline[(i + 1) % outline.length] ?? [z, y];
    return sum + z * ny - nz * y;
  }, 0);
  const ring = turn > 0 ? outline.toReversed() : outline;
  const corner = (x: number, i: number) => {
    const [z, y] = ring[i % ring.length] ?? [0, 0];
    out.push(x, y, z);
  };
  ring.forEach((_, i) => {
    if (i > 0 && i + 1 < ring.length) {
      for (const k of [0, i, i + 1]) corner(half, k);
      for (const k of [0, i + 1, i]) corner(-half, k);
    }
    corner(-half, i); corner(-half, i + 1); corner(half, i + 1);
    corner(-half, i); corner(half, i + 1); corner(half, i);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(out), 3));
  return geometry;
}

/** A wing-shaped strip through points that run from side to side, with its chord along z. */
export function blade(points: readonly Vector3[], chord: number, thickness: number): BufferGeometry {
  const outline = [[0, -0.5], [0.5, -0.2], [0.4, 0.2], [0.06, 0.5], [-0.06, 0.5], [-0.35, -0.2]] as const;
  const rings = points.map((p, i) => {
    const along = (points[i + 1] ?? p).clone().sub(points[i - 1] ?? p);
    const up = new Vector3(-along.y, along.x, 0).normalize();
    return outline.map(([lift, back]) => p.clone().addScaledVector(up, lift * thickness).add(new Vector3(0, 0, back * chord)));
  });
  const out: number[] = [];
  const push = (...corners: (Vector3 | undefined)[]) => corners.forEach((c) => c && out.push(c.x, c.y, c.z));
  rings.forEach((ring, i) => {
    const next = rings[i + 1];
    ring.forEach((a, s) => {
      const t = (s + 1) % ring.length;
      if (next) push(a, ring[t], next[t], a, next[t], next[s]);
      if (s === 0 || t === 0) return;
      if (i === 0) push(ring[0], ring[t], a);
      if (!next) push(ring[0], a, ring[t]);
    });
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(out), 3));
  return geometry;
}

/** A solid disc or rod lying along the x axis. */
export function rod(radius: number, length: number, sides = 10): BufferGeometry {
  return new CylinderGeometry(radius, radius, length, sides).rotateZ(Math.PI / 2);
}

/** A round thing facing along z, bulging out towards -z. */
export function dome(radius: number, depth: number, sides = 12): BufferGeometry {
  const profile = [new Vector2(radius, 0), new Vector2(radius * 0.9, depth * 0.55), new Vector2(radius * 0.5, depth * 0.92), new Vector2(0, depth)];
  return new LatheGeometry(profile, sides).rotateX(-Math.PI / 2);
}

/** An open pipe along z, ending at z = 0. Its mouth is a separate dark disc. */
export function pipe(radius: number, length: number, sides = 9): BufferGeometry {
  const profile = [
    new Vector2(radius, -length), new Vector2(radius, 0), new Vector2(radius * 0.76, 0), new Vector2(radius * 0.72, -length * 0.3),
  ];
  return new LatheGeometry(profile, sides).rotateX(Math.PI / 2);
}

export function mouth(radius: number, sides = 9): BufferGeometry {
  return new CylinderGeometry(radius, radius, 0.005, sides).rotateX(Math.PI / 2);
}

/** A bent round bar through the given points. */
export function bar(points: readonly Vector3[], radius: number, sides = 6): BufferGeometry {
  const out: number[] = [];
  const rings = points.map((p, i) => {
    const before = points[i - 1] ?? p;
    const after = points[i + 1] ?? p;
    const along = after.clone().sub(before).normalize();
    const side = new Vector3(0, 0, 1).cross(along);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0).cross(along);
    side.normalize();
    const up = along.clone().cross(side);
    return Array.from({ length: sides }, (_, s) => {
      const angle = (s / sides) * Math.PI * 2;
      return p.clone().addScaledVector(side, Math.cos(angle) * radius).addScaledVector(up, Math.sin(angle) * radius);
    });
  });
  const push = (...corners: (Vector3 | undefined)[]) => corners.forEach((c) => c && out.push(c.x, c.y, c.z));
  rings.forEach((ring, i) => {
    const next = rings[i + 1];
    ring.forEach((a, s) => {
      const b = ring[(s + 1) % sides];
      if (next) push(a, b, next[(s + 1) % sides], a, next[(s + 1) % sides], next[s]);
      const first = ring[0];
      if (s > 0 && s < sides - 1) {
        if (i === 0) push(first, b, a);
        if (!next) push(first, a, b);
      }
    });
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(out), 3));
  return geometry;
}
