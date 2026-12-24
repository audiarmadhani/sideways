import { type BufferGeometry, Color, IcosahedronGeometry, Vector3 } from "three";
import { clamp, mix, noise, seeded, smoothstep } from "../../sim/random";
import { SCATTER_SHAPES } from "../../sim/level";
import { type Coat, Kit } from "./kit";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

export const ROCK_SHAPES = 3;

/** One lump of stone: a ball cut flat in many places. */
interface Lump {
  readonly at: Vector3;
  /** Half its width, height and depth, metres. */
  readonly size: Vector3;
  readonly seed: number;
  /** Subdivisions of the ball. */
  readonly detail: number;
  /** Height of the ledges that run through it, metres. 0 for none. */
  readonly ledge: number;
}

/** `moss` settles on whatever faces the sky. */
function carve(kit: Kit, { at, size, seed, detail, ledge }: Lump, moss: Color | null): void {
  const random = seeded(seed);
  const source = new IcosahedronGeometry(1, detail);
  const positions = source.getAttribute("position");
  // Deep cuts make the big faces, shallow ones chip the corners.
  const cuts = Array.from({ length: 13 }, (_, i) => ({ normal: v(random() - 0.5, random() * 0.9 - 0.2, random() - 0.5).normalize(), at: i < 6 ? mix(0.5, 0.7, random()) : mix(0.74, 0.88, random()) }));
  const point = (i: number) => {
    const p = v(positions.getX(i), positions.getY(i), positions.getZ(i));
    p.multiplyScalar(0.95 + noise(p.x * 1.6 + 9, p.z * 1.6 + p.y * 2.3 + 9, seed) * 0.3);
    for (const { normal, at: depth } of cuts) {
      const over = p.dot(normal) - depth;
      if (over > 0) p.addScaledVector(normal, -over * 0.96);
    }
    p.multiply(size).add(at);
    if (ledge > 0) {
      // Weathered layers: each steps back a little from the one below.
      const layer = p.y / ledge + noise(p.x * 0.4 + 40, p.z * 0.4 + 40, seed) * 0.8;
      const inset = 1 - 0.13 * smoothstep(0.55, 0.95, layer - Math.floor(layer));
      p.set(at.x + (p.x - at.x) * inset, p.y, at.z + (p.z - at.z) * inset);
    }
    return p;
  };
  const stone = new Color(1, 1, 1);
  const grit = 2 / Math.max(1, size.y);
  const coat = (p: Vector3, facing: number): Coat => {
    const mossy = moss ? smoothstep(0.62, 0.85, noise(p.x * 1.3 * grit + 5, p.z * 1.3 * grit + 5, seed + 5)) * smoothstep(0.5, 0.9, facing) * 0.8 : 0;
    const grain = mix(0.82, 1.1, noise(p.x * 3 * grit + 20, p.y * 5 * grit + p.z * 3 * grit + 20, seed + 9));
    return { colour: moss ? stone.clone().lerp(moss, mossy) : stone, shade: grain * mix(0.58, 1.05, clamp(p.y / (at.y + size.y), 0, 1)), tint: 1 - mossy };
  };
  for (let i = 0; i < positions.count; i += 3) {
    const corners = [point(i), point(i + 1), point(i + 2)];
    const [a, b, c] = corners;
    if (!a || !b || !c || Math.max(a.y, b.y, c.y) < (ledge > 0 ? -1.6 : -0.3)) continue;
    const facing = b.clone().sub(a).cross(c.clone().sub(a)).normalize().y;
    kit.face(corners, (p) => coat(p, facing));
  }
  source.dispose();
}

/** A loose boulder, the size the physics expects. */
export function rock(shape: number, moss: Color | null): BufferGeometry {
  const { radius, height } = SCATTER_SHAPES.rock;
  const kit = new Kit();
  kit.whole(() => carve(kit, { at: v(0, height * 0.48, 0), size: v(radius * 1.45, height * 0.86, radius * 1.45), seed: 70 + shape * 7, detail: 5, ledge: 0 }, moss));
  return kit.build();
}

export const OUTCROP_SHAPES = 3;
/** Nothing in an outcrop reaches further than this from its middle at scale 1, metres. */
export const OUTCROP_REACH = 5.4;

/** A shelf of layered rock breaking out of the ground, with fallen boulders around it. */
export function outcrop(shape: number, moss: Color | null): BufferGeometry {
  const random = seeded(500 + shape * 31);
  const kit = new Kit();
  const crest = random() * Math.PI;
  kit.whole(() => {
  const shelves = 4;
  for (let i = 0; i < shelves; i++) {
    // The highest shelf sits in the middle of the ridge.
    const along = (i / (shelves - 1) - 0.5) * 4.6;
    const tall = mix(3, 1.3, Math.abs(along) / 2.3) * mix(0.8, 1.2, random());
    const across = (random() - 0.5) * 1.3;
    const at = v(Math.cos(crest) * along - Math.sin(crest) * across, tall * 0.22, Math.sin(crest) * along + Math.cos(crest) * across);
    carve(kit, { at, size: v(mix(1.8, 2.5, random()), tall, mix(1.7, 2.3, random())), seed: 900 + shape * 17 + i, detail: 9, ledge: 0.85 }, moss);
  }
  for (let i = 0; i < 6; i++) {
    const [angle, out, size] = [random() * Math.PI * 2, mix(3.2, 4.4, random()), mix(0.35, 0.9, random() ** 2)];
    carve(kit, { at: v(Math.cos(angle) * out, size * 0.35, Math.sin(angle) * out), size: v(size * 1.1, size * 0.8, size), seed: 950 + shape * 17 + i, detail: 3, ledge: 0 }, moss);
  }
  });
  return kit.build();
}

const STEEL = new Color("#4a4d52");
const PAINTED = new Color(1, 1, 1);

/** Corrugated shipping container, long side along X, standing on y = 0. */
export function container(): BufferGeometry {
  const { x: halfX, y: halfY, z: halfZ } = SCATTER_SHAPES.container.half;
  const kit = new Kit();
  const top = halfY * 2;
  const paint = (shade: number): Coat => ({ colour: PAINTED, shade, tint: 1 });
  const post = 0.16;
  /** A ribbed sheet between two corners, waving in and out along `inward`. */
  const sheet = (from: Vector3, along: Vector3, up: Vector3, inward: Vector3, ribs: number) => {
    const step = 1 / (ribs * 4);
    for (let i = 0; i < ribs * 4; i++) {
      const depth = (k: number) => (k % 4 === 1 || k % 4 === 2 ? 0 : 0.075);
      const corner = (k: number, high: number) => from.clone().addScaledVector(along, k * step).addScaledVector(up, high).addScaledVector(inward, depth(k));
      const slope = depth(i) !== depth(i + 1);
      const shade = depth(i) === 0 && !slope ? 1.05 : slope ? 0.86 : 0.7;
      kit.face([corner(i, 0), corner(i + 1, 0), corner(i + 1, 1), corner(i, 1)], paint(shade));
    }
  };
  const [w, d] = [halfX - post, halfZ - post];
  const height = v(0, top - 0.3, 0);
  kit.whole(() => {
  sheet(v(-w, 0.16, halfZ - 0.02), v(w * 2, 0, 0), height, v(0, 0, -1), 20);
  sheet(v(w, 0.16, -halfZ + 0.02), v(-w * 2, 0, 0), height, v(0, 0, 1), 20);
  sheet(v(-halfX + 0.02, 0.16, -d), v(0, 0, d * 2), height, v(1, 0, 0), 5);
  sheet(v(-w, top - 0.04, d), v(w * 2, 0, 0), v(0, 0, -d * 2), v(0, -1, 0), 18);
  // Doors at one end, with locking bars.
  for (const side of [-1, 1]) {
    kit.box(halfX - 0.08, 0.18, side * d * 0.5, 0.08, top - 0.36, d - 0.06, paint(0.95));
    for (const bar of [0.25, 0.7]) kit.box(halfX - 0.02, 0.2, side * d * bar, 0.04, top - 0.42, 0.05, { colour: STEEL, shade: 1.6 });
  }
  // Frame and corner castings
  for (const z of [-1, 1]) {
    for (const y of [0, top - 0.16]) kit.box(0, y, z * (halfZ - post / 2), halfX * 2, 0.16, post, paint(0.82));
    for (const x of [-1, 1]) {
      kit.box(x * (halfX - post / 2), 0, z * (halfZ - post / 2), post, top, post, paint(0.88));
      for (const y of [0, top - 0.17]) kit.box(x * (halfX - 0.1), y, z * (halfZ - 0.1), 0.22, 0.19, 0.22, { colour: STEEL });
    }
  }
  for (const x of [-1, 1]) for (const y of [0, top - 0.16]) kit.box(x * (halfX - post / 2), y, 0, post, 0.16, halfZ * 2, paint(0.82));
  });
  return kit.build();
}
