import { Vector3 } from "three";

export interface Solid {
  vertices: Float32Array;
  indices: Uint32Array;
  /** For each vertex, how far along the loft its ring sits, in metres. */
  along: Float32Array;
}

/**
 * Skins a closed solid over a row of cross-sections. Every ring needs the same number of points.
 * With `loop`, the last ring joins back up to the first. Triangles always face outwards, which
 * Rapier needs to smooth over the seams between them.
 */
export function loft(rings: readonly (readonly Vector3[])[], loop = false): Solid {
  const first = rings[0];
  if (!first || rings.length < 2) throw new Error("loft needs at least two rings");
  const n = first.length;
  if (rings.some((r) => r.length !== n)) throw new Error("loft rings must have equal point counts");

  const vertices = new Float32Array(rings.flatMap((ring) => ring.flatMap((p) => [p.x, p.y, p.z])));
  const faces: [number, number, number][] = [];
  const spans = loop ? rings.length : rings.length - 1;
  for (let i = 0; i < spans; i++) {
    const next = ((i + 1) % rings.length) * n;
    for (let j = 0; j < n; j++) {
      const a = i * n + j;
      const b = i * n + ((j + 1) % n);
      const c = next + j;
      const d = next + ((j + 1) % n);
      faces.push([a, b, c], [b, d, c]);
    }
  }
  if (!loop) {
    const last = (rings.length - 1) * n;
    for (let j = 1; j < n - 1; j++) faces.push([0, j + 1, j], [last, last + j, last + j + 1]);
  }

  if (signedVolume(vertices, faces) < 0) for (const f of faces) f.reverse();
  return { vertices, indices: new Uint32Array(faces.flat()), along: distancesAlong(rings) };
}

function distancesAlong(rings: readonly (readonly Vector3[])[]): Float32Array {
  const centres = rings.map((ring) => ring.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(ring.length));
  let total = 0;
  return new Float32Array(
    rings.flatMap((ring, i) => {
      const here = centres[i];
      const before = centres[i - 1];
      if (here && before) total += here.distanceTo(before);
      return ring.map(() => total);
    }),
  );
}

export function signedVolume(vertices: Float32Array, faces: readonly (readonly [number, number, number])[]): number {
  let sum = 0;
  const at = (i: number, axis: number) => vertices[i * 3 + axis] ?? 0;
  for (const [a, b, c] of faces) {
    const bx = at(b, 0), by = at(b, 1), bz = at(b, 2);
    const cx = at(c, 0), cy = at(c, 1), cz = at(c, 2);
    sum += at(a, 0) * (by * cz - bz * cy) + at(a, 1) * (bz * cx - bx * cz) + at(a, 2) * (bx * cy - by * cx);
  }
  return sum / 6;
}
