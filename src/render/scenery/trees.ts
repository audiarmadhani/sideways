import { type BufferGeometry, Color, Matrix4, Vector3 } from "three";
import { SCATTER_SHAPES } from "../../sim/level";
import { clamp, mix, seeded } from "../../sim/random";
import { type Coat, Kit, UP } from "./kit";
import type { Random } from "./look";

/** "near" is what the overhead camera sees; "far" stands in for it beyond about 80 m. */
export type Detail = "near" | "far";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const WHITE = new Color(1, 1, 1);
const BARK = new Color("#5a4230");
const PALM_BARK = new Color("#8d7355");
/** Trees are drawn this much bigger than sketched below, trunks excepted. */
const GROWN = 1.32;
const LARGER = new Matrix4().makeScale(GROWN, GROWN * 1.05, GROWN);
const BIRCH_BARK = new Color("#cfcbbf");
const THORN_BARK = new Color("#6e5a45");
const BAOBAB_BARK = new Color("#8b7665");
const SNOW = new Color("#e4ebf4");
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** Leaves take their hue from the instance, so their own colour only carries light and shade. */
const leafCoat = (shade: number, sway: number, colour = WHITE): Coat => ({ colour, shade, sway, tint: 1 });

interface ClumpStyle {
  readonly sprays: number;
  readonly leaves: number;
  readonly length: number;
  readonly width: number;
  readonly droop: number;
  readonly sway: number;
}

/** A tuft of foliage: sprays of leaves over the outside of an egg, with a dark heart. */
export function clump(kit: Kit, random: Random, centre: Vector3, radius: Vector3, style: ClumpStyle): void {
  const { sprays, leaves, length, width, droop, sway } = style;
  // Each clump has a tint of its own, or a crown looks cut from one piece of felt.
  const warm = random();
  const tone = new Color(mix(0.9, 1.13, warm), 1, mix(1.1, 0.82, warm)).multiplyScalar(mix(0.86, 1.12, random()));
  heart(kit, centre, radius.clone().multiplyScalar(0.74), sway * 0.7, tone);
  for (let i = 0; i < sprays; i++) {
    const y = 1 - ((i + 0.5) / sprays) * 1.72;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * GOLDEN + random() * 0.5;
    const out = v(Math.cos(a) * ring, y, Math.sin(a) * ring);
    const from = out.clone().multiply(radius).multiplyScalar(mix(0.7, 0.92, random())).add(centre);
    const across = Math.abs(out.y) > 0.95 ? v(1, 0, 0) : UP.clone().cross(out).normalize();
    const along = out.clone().cross(across);
    const light = mix(0.36, 1.12, clamp(out.y * 0.6 + 0.5, 0, 1)) * mix(0.8, 1.2, random());
    const twist = random() * 6.28;
    for (let k = 0; k < leaves; k++) {
      const t = twist + ((k + random() * 0.5) / leaves) * Math.PI * 2;
      const fan = across.clone().multiplyScalar(Math.cos(t)).addScaledVector(along, Math.sin(t));
      const direction = fan.clone().addScaledVector(out, 0.5 + random() * 0.4).normalize();
      const side = out.clone().cross(direction).normalize();
      const normal = out.clone().multiplyScalar(0.9).addScaledVector(direction, 0.35).addScaledVector(UP, 0.35).normalize();
      const size = length * mix(0.75, 1.25, random());
      const bright = light * mix(0.85, 1.15, random());
      kit.leaf(from, direction, side, size, width, droop, normal, leafCoat(bright * 0.5, sway, tone), leafCoat(bright, sway * 1.25, tone));
    }
  }
}

function heart(kit: Kit, centre: Vector3, radius: Vector3, sway: number, tone = WHITE): void {
  const rings = 4;
  const sides = 7;
  const ids: number[][] = [];
  for (let r = 0; r <= rings; r++) {
    const polar = (r / rings) * Math.PI;
    ids.push(
      Array.from({ length: sides }, (_, j) => {
        const a = (j / sides) * Math.PI * 2 + r * 0.4;
        const out = v(Math.cos(a) * Math.sin(polar), Math.cos(polar), Math.sin(a) * Math.sin(polar));
        return kit.vertex(out.clone().multiply(radius).add(centre), out, leafCoat(mix(0.15, 0.38, out.y * 0.5 + 0.5), sway, tone));
      }),
    );
  }
  for (let r = 0; r < rings; r++) {
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      const [a, b, c, d] = [ids[r]?.[j] ?? 0, ids[r]?.[k] ?? 0, ids[r + 1]?.[k] ?? 0, ids[r + 1]?.[j] ?? 0];
      kit.triangle(a, b, c);
      kit.triangle(a, c, d);
    }
  }
}

/** Trunk, then a branch to each point the crown hangs from. */
function trunk(kit: Kit, radius: number, fork: Vector3, ends: readonly Vector3[], colour: Color): void {
  const bark = (k: number): Coat => ({ colour, shade: mix(0.75, 1.1, k), sway: 0 });
  kit.tube([v(0, -0.5, 0), v(0, 0.15, 0), v(fork.x * 0.4, fork.y * 0.5, fork.z * 0.4), fork], [radius * 1.25, radius, radius * 0.72, radius * 0.6], 7, bark);
  for (const end of ends) {
    const elbow = fork.clone().lerp(end, 0.5).add(v(0, 0.12, 0));
    kit.tube([fork, elbow, end], [radius * 0.5, radius * 0.32, radius * 0.14], 5, bark);
  }
}

export const BROADLEAF_SHAPES = 4;
/** What a "broadleaf" is depends on where it grows. */
export type Species = "round" | "maple" | "birch" | "acacia";

interface Leaves {
  readonly count: number;
  readonly length: number;
  readonly width: number;
  readonly droop: number;
}
const LEAVES: Record<Species, Leaves> = {
  round: { count: 6, length: 0.48, width: 0.25, droop: 0.22 },
  maple: { count: 8, length: 0.66, width: 0.17, droop: 0.42 },
  birch: { count: 6, length: 0.25, width: 0.14, droop: 0.6 },
  acacia: { count: 6, length: 0.36, width: 0.13, droop: 0.05 },
};

/** Middle, half size and number of sprays. */
type Clump = readonly [Vector3, Vector3, number];

export function broadleaf(shape: number, species: Species, detail: Detail): BufferGeometry {
  const random = seeded(500 + shape * 17);
  const kit = new Kit();
  const far = detail === "far";
  const { count, length, width, droop } = LEAVES[species];
  const foliage = (clumps: readonly Clump[]) => {
    for (const [centre, radius, sprays] of clumps) {
      clump(kit, random, centre, radius, {
        sprays: Math.round(sprays * (far ? 0.4 : 1)),
        leaves: far ? 4 : count,
        length: length * (far ? 1.4 : 1),
        width: width * (far ? 2 : 1),
        droop,
        sway: 0.2,
      });
    }
  };
  kit.whole(() => kit.within(LARGER, () => {
    switch (species) {
      case "birch":
        return birch(kit, random, shape, foliage);
      case "acacia":
        return acacia(kit, random, shape, foliage);
      case "round":
      case "maple": {
        if (shape === 3) return weeping(kit, random, far);
        const { fork, clumps } = spreading(random, shape);
        trunk(kit, SCATTER_SHAPES.broadleaf.radius / GROWN, fork, clumps.map(([c]) => c), BARK);
        return foliage(clumps);
      }
      default: {
        const unknown: never = species;
        throw new Error(`Unknown tree ${String(unknown)}`);
      }
    }
  }));
  return kit.build();
}

/** 0 is a round crown, 1 wide shelves, 2 tall. */
function spreading(random: Random, shape: number): { readonly fork: Vector3; readonly clumps: readonly Clump[] } {
  switch (shape) {
    case 0: {
      const ring = Array.from({ length: 5 }, (_, i): Clump => {
        const a = (i / 5) * Math.PI * 2 + random() * 0.6;
        const r = mix(1.25, 1.7, random());
        return [v(Math.cos(a) * r, mix(3, 3.9, random()), Math.sin(a) * r), v(1.05, 0.85, 1.05), 27];
      });
      return { fork: v(0.1, 2.1, 0), clumps: [[v(0, 4.7, 0), v(1.35, 1.1, 1.35), 36], ...ring] };
    }
    case 1: {
      const shelf = (angle: number, out: number, y: number, size: number): Clump =>
        [v(Math.cos(angle) * out, y, Math.sin(angle) * out), v(size, 0.42, size), Math.round(size * 22)];
      return { fork: v(-0.25, 1.9, 0.15), clumps: [shelf(0.3, 1.8, 2.9, 1.25), shelf(2.3, 1.9, 3.3, 1.35), shelf(4.3, 1.7, 3, 1.2), shelf(1.3, 0.95, 4.2, 1.3), shelf(3.9, 0.8, 4.6, 1.2), shelf(0, 0, 5.4, 0.95)] };
    }
    default:
      return {
        fork: v(0, 2, 0),
        clumps: [
          [v(0.5, 2.9, 0.3), v(1.1, 0.8, 1.1), 27], [v(-0.6, 3.4, -0.3), v(1.15, 0.9, 1.15), 29], [v(0.4, 4.3, -0.4), v(1.1, 0.9, 1.1), 27],
          [v(-0.2, 5.2, 0.35), v(0.95, 0.9, 0.95), 24], [v(0.05, 6.1, 0), v(0.65, 0.8, 0.65), 18],
        ],
      };
  }
}

/** Slim white stems with dark scars and a loose, airy crown. The last shape has two stems. */
function birch(kit: Kit, random: Random, shape: number, foliage: (clumps: readonly Clump[]) => void): void {
  const stem = (leanX: number, leanZ: number, height: number, girth: number) => {
    const steps = 15;
    const at = (t: number) => v(leanX * t * t, height * t - 0.4 * (1 - t), leanZ * t * t);
    const scars = Array.from({ length: steps + 1 }, () => random() < 0.3);
    const spine = scars.map((_, i) => at(i / steps));
    kit.tube(spine, spine.map((_, i) => mix(girth, 0.03, i / steps)), 6, (k) => ({ colour: BIRCH_BARK, shade: scars[Math.round(k * steps)] || k < 0.05 ? 0.22 : mix(0.85, 1, k) }));
    const clumps: Clump[] = [];
    for (let i = 0; i < 6; i++) {
      const k = i / 5;
      const a = i * GOLDEN + shape;
      const out = mix(0.75, 0.05, k);
      const size = mix(0.8, 0.42, k) * mix(0.9, 1.1, random());
      const centre = at(mix(0.46, 1, k)).add(v(Math.cos(a) * out, 0, Math.sin(a) * out));
      kit.tube([at(mix(0.36, 0.92, k)), centre], [0.05, 0.015], 3, () => ({ colour: BIRCH_BARK, shade: 0.6 }));
      clumps.push([centre, v(size, size * 0.95, size), Math.round(mix(31, 18, k))]);
    }
    foliage(clumps);
  };
  switch (shape) {
    case 0:
      return stem(0.4, 0.1, 7.4, 0.17);
    case 1:
      return stem(-0.2, 0.5, 6.4, 0.15);
    case 2:
      return stem(0.1, -0.3, 8.2, 0.19);
    default:
      stem(0.9, 0.3, 6.8, 0.15);
      stem(-0.8, -0.2, 5.6, 0.13);
  }
}

/** A flat roof of tiny leaves on a few long arms. */
function acacia(kit: Kit, random: Random, shape: number, foliage: (clumps: readonly Clump[]) => void): void {
  const { height, spread, pads } = [{ height: 4.6, spread: 2.1, pads: 6 }, { height: 5.4, spread: 1.8, pads: 5 }, { height: 3.7, spread: 2.4, pads: 7 }, { height: 2.7, spread: 1.4, pads: 4 }][shape] ?? { height: 4.6, spread: 2, pads: 6 };
  const ring = Array.from({ length: pads }, (_, i): Clump => {
    const a = (i / pads) * Math.PI * 2 + random() * 0.7;
    const r = spread * mix(0.75, 1.1, random());
    const size = spread * mix(0.5, 0.68, random());
    return [v(Math.cos(a) * r, height + mix(-0.45, 0.1, random()), Math.sin(a) * r), v(size, 0.24, size * 0.9), Math.round(size * 27)];
  });
  const clumps: readonly Clump[] = [[v(0.2, height + 0.3, 0), v(spread * 0.72, 0.3, spread * 0.72), Math.round(spread * 21)], ...ring];
  trunk(kit, SCATTER_SHAPES.broadleaf.radius / GROWN * 0.75, v(0.25, height * 0.4, -0.1), clumps.map(([c]) => c), THORN_BARK);
  foliage(clumps);
}

export const BAOBAB_SHAPES = 2;

/** A bottle of a trunk with a few stubby arms and hardly any leaves. */
export function baobab(shape: number, detail: Detail): BufferGeometry {
  const random = seeded(1700 + shape * 29);
  const kit = new Kit();
  const far = detail === "far";
  const { radius } = SCATTER_SHAPES.baobab;
  const top = mix(5.2, 6.2, shape);
  kit.whole(() => {
    const spine = [v(0, -0.6, 0), v(0, 0.3, 0), v(0.05, top * 0.4, 0), v(0.1, top * 0.8, 0.05), v(0.1, top, 0.05)];
    kit.tube(spine, [1.22, 1, 1.05, 0.78, 0.42].map((k) => k * radius), far ? 7 : 12, (k, around) => ({ colour: BAOBAB_BARK, shade: mix(0.72, 1.05, k) * (Math.round(around * 12) % 3 === 0 ? 0.82 : 1) }), true);
    const arms = 7;
    for (let i = 0; i < arms; i++) {
      const a = (i / arms) * Math.PI * 2 + random() * 0.5;
      const reach = mix(1.7, 2.9, random());
      const from = v(0.1 + Math.cos(a) * radius * 0.45, top * 0.86, Math.sin(a) * radius * 0.45);
      const end = v(Math.cos(a) * reach, top + mix(0.6, 1.7, random()), Math.sin(a) * reach);
      const elbow = from.clone().lerp(end, 0.55).add(v(0, -0.25, 0));
      kit.tube([from, elbow, end], [0.36, 0.2, 0.07], 5, (k) => ({ colour: BAOBAB_BARK, shade: mix(0.8, 1, k) }));
      clump(kit, random, end, v(0.8, 0.42, 0.8), { sprays: far ? 5 : 12, leaves: far ? 4 : 6, length: far ? 0.6 : 0.42, width: far ? 0.34 : 0.17, droop: 0.2, sway: 0.18 });
    }
  });
  return kit.build();
}

/** Curtains of leaves hanging from a dome. */
function weeping(kit: Kit, random: Random, far: boolean): void {
  const fork = v(0.2, 2.6, 0);
  const knots = Array.from({ length: 5 }, (_, i) => v(Math.cos(i * 1.26) * 1, 4.3, Math.sin(i * 1.26) * 1));
  trunk(kit, SCATTER_SHAPES.broadleaf.radius / GROWN, fork, [...knots, v(0, 5, 0)], BARK);
  heart(kit, v(0, 3.9, 0), v(1.45, 0.8, 1.45), 0.08);
  clump(kit, random, v(0, 4.75, 0), v(1.05, 0.6, 1.05), { sprays: far ? 8 : 20, leaves: far ? 4 : 7, length: 0.62, width: 0.18, droop: 0.5, sway: 0.12 });
  const strands = far ? 36 : 104;
  const beads = far ? 4 : 9;
  for (let i = 0; i < strands; i++) {
    const k = (i + 0.5) / strands;
    const a = i * GOLDEN + (random() - 0.5) * 0.9;
    const reach = Math.sqrt(k) * 1.75 * mix(0.82, 1.12, random());
    const out = v(Math.cos(a), 0, Math.sin(a));
    const top = out.clone().multiplyScalar(reach).setY(5.35 - reach * reach * 0.3 + (random() - 0.5) * 0.35);
    const fall = mix(0.9, 2.5, k) * mix(0.6, 1.2, random());
    const bright = mix(0.6, 1.25, random());
    for (let j = 0; j < beads; j++) {
      const t = j / beads;
      const base = top.clone().addScaledVector(out, Math.sin(t * 1.6) * 0.85).setY(top.y - fall * t * t);
      const turn = a + (j % 2 === 0 ? 0.95 : -0.95) + (random() - 0.5) * 0.5;
      const direction = v(Math.cos(turn) * 0.8, 0.15 - t * 0.75, Math.sin(turn) * 0.8).normalize();
      const side = direction.clone().cross(UP).normalize();
      const normal = out.clone().multiplyScalar(0.35 + k * 0.5).add(UP).normalize();
      const shade = bright * mix(1.1, 0.62, t) * mix(0.85, 1.15, random());
      kit.leaf(base, direction, side, far ? 1 : mix(0.5, 0.78, random()), far ? 0.42 : 0.19, 0.5, normal, leafCoat(shade * 0.55, 0.12 + t * 0.4), leafCoat(shade, 0.16 + t * 0.48));
    }
  }
}

export const PALM_SHAPES = 3;
const DRY = new Color(1.35, 0.85, 0.65);

export function palm(shape: number, detail: Detail): BufferGeometry {
  const random = seeded(900 + shape * 31);
  const kit = new Kit();
  const far = detail === "far";
  const stem = (lean: number, turn: number, height: number, fronds: number, size: number) => {
    const steps = far ? 4 : 9;
    const spine = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const out = lean * t * t;
      return v(Math.cos(turn) * out, t * height - 0.4 * (1 - t), Math.sin(turn) * out);
    });
    const radii = spine.map((_, i) => mix(0.235, 0.14, i / steps) * (i % 2 === 0 ? 1.08 : 0.94));
    kit.tube(spine, radii, far ? 5 : 7, (k) => ({ colour: PALM_BARK, shade: mix(0.7, 1.05, k) * (Math.round(k * steps) % 2 === 0 ? 1.1 : 0.8), sway: k * k * 0.07 }));
    const top = spine.at(-1) ?? v(0, height, 0);
    if (!far) {
      for (let i = 0; i < 4; i++) {
        kit.post(top.x + Math.cos(i * 1.7) * 0.2, top.y - 0.38, top.z + Math.sin(i * 1.7) * 0.2, 0.24, 0.12, 0.07, 6, { colour: new Color("#7a5526"), sway: 0.07 });
      }
    }
    for (let i = 0; i < fronds; i++) {
      const upper = i % 3;
      const pitch = [0.12, 0.55, 0.98][upper] ?? 0.5;
      frond(kit, random, top, i * GOLDEN + random() * 0.3, pitch, size * mix(0.85, 1.1, random()), far, upper === 0 && random() < 0.4 ? DRY : WHITE);
    }
  };
  kit.whole(() => kit.within(new Matrix4().makeScale(1.18, 1.1, 1.18), () => {
  switch (shape) {
    case 0:
      stem(0.5, 0.6, 6, 15, 2.9);
      break;
    case 1:
      stem(1.5, 2.2, 5.6, 14, 3.1);
      break;
    default:
      stem(0.9, 0.3, 6.2, 13, 2.7);
      stem(1.4, 3.6, 4.4, 11, 2.3);
  }
  }));
  return kit.build();
}

function frond(kit: Kit, random: Random, base: Vector3, turn: number, pitch: number, length: number, far: boolean, colour: Color): void {
  const out = v(Math.cos(turn), 0, Math.sin(turn));
  const side = v(-out.z, 0, out.x);
  const pairs = far ? 6 : 15;
  const at = (t: number) => base.clone().addScaledVector(out, length * (t - 0.18 * t * t) * Math.cos(pitch * 0.75)).add(v(0, length * (Math.sin(pitch) * t - (0.5 + pitch * 0.55) * t * t), 0));
  const light = mix(0.7, 1.12, pitch) * mix(0.88, 1.12, random());
  const coat = (t: number, shade: number): Coat => ({ colour, shade: light * shade, sway: 0.08 + t * t * 0.6, tint: 1 });
  kit.tube([at(0), at(0.35), at(0.7), at(1)], [0.05, 0.04, 0.03, 0.01], 3, (t) => coat(t, 0.95));
  for (let i = 0; i < pairs; i++) {
    const t = mix(0.1, 0.98, i / (pairs - 1));
    const from = at(t);
    const forward = at(Math.min(1, t + 0.05)).sub(at(t - 0.05)).normalize();
    const reach = length * 0.36 * Math.sin(Math.PI * mix(0.2, 0.93, t)) * mix(0.9, 1.1, random());
    for (const s of [-1, 1]) {
      const direction = side.clone().multiplyScalar(s).addScaledVector(forward, mix(0.45, 1.3, t)).add(v(0, 0.16, 0)).normalize();
      const flat = direction.clone().cross(UP).normalize();
      const normal = UP.clone().addScaledVector(out, 0.35 + t * 0.4).addScaledVector(side, s * 0.45).normalize();
      kit.leaf(from, direction, flat, reach, far ? 0.4 : 0.17, 0.5, normal, coat(t, 0.62), coat(t, mix(0.92, 1.22, t) * mix(0.92, 1.08, random())));
    }
  }
}

export const PINE_SHAPES = 3;

interface PineBuild {
  readonly height: number;
  readonly spread: number;
  readonly tiers: number;
  /** Height of the lowest branches. */
  readonly skirt: number;
}
const FULL_PINES: readonly PineBuild[] = [{ height: 7.4, spread: 2.05, tiers: 9, skirt: 1.35 }, { height: 8.6, spread: 1.65, tiers: 11, skirt: 1.35 }, { height: 5.8, spread: 1.95, tiers: 7, skirt: 1.35 }];
/** Grown close together: all trunk below, with the branches crowded up in the light. */
const FOREST_PINES: readonly PineBuild[] = [{ height: 9.4, spread: 1.4, tiers: 9, skirt: 3.4 }, { height: 10.8, spread: 1.25, tiers: 10, skirt: 4.2 }, { height: 7.6, spread: 1.55, tiers: 9, skirt: 1.7 }];

export interface PineStyle {
  readonly slim: boolean;
  readonly snowy: boolean;
}

/** Whorls of drooping, feathered branches. */
export function pine(shape: number, { slim, snowy }: PineStyle, detail: Detail): BufferGeometry {
  const random = seeded(1300 + shape * 13);
  const kit = new Kit();
  const far = detail === "far";
  const { height, spread, tiers, skirt } = (slim ? FOREST_PINES : FULL_PINES)[shape] ?? { height: 7, spread: 2, tiers: 9, skirt: 1.35 };
  kit.whole(() => kit.within(LARGER, () => {
  kit.tube([v(0, -0.5, 0), v(0, 1, 0), v(0, height * 0.94, 0)], [0.3, 0.25, 0.04], 6, (k) => ({ colour: BARK, shade: mix(0.7, 1, k) }));
  const layers = far ? Math.ceil(tiers * 0.6) : tiers;
  for (let t = 0; t < layers; t++) {
    const k = t / (layers - 1);
    const y = mix(skirt, height - 0.55, k ** 0.92);
    // Every other whorl is short, which leaves dark gaps between shelves of branches.
    const radius = (spread * (1 - k) ** 0.82 + 0.3) * (t % 2 === 0 ? 1.08 : 0.8);
    const branches = Math.max(5, Math.round(mix(11, 5, k) * (far ? 0.65 : 1)));
    const twist = random() * 6.28;
    for (let i = 0; i < branches; i++) {
      const turn = twist + ((i + (random() - 0.5) * 0.5) / branches) * Math.PI * 2;
      bough(kit, random, v(0, y + (random() - 0.5) * 0.22, 0), turn, radius * mix(0.82, 1.14, random()), k, far, snowy);
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const direction = v(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35).normalize();
    kit.leaf(v(0, height - 0.7, 0), direction, v(-Math.sin(a), 0, Math.cos(a)), 0.75, 0.2, 0, direction, leafCoat(0.8, 0.14), leafCoat(1.2, 0.2));
  }
  }));
  return kit.build();
}

function bough(kit: Kit, random: Random, base: Vector3, turn: number, length: number, high: number, far: boolean, snowy: boolean): void {
  const out = v(Math.cos(turn), 0, Math.sin(turn));
  const side = v(-out.z, 0, out.x);
  const sag = mix(0.42, 0.24, high);
  // Sweeps down, then lifts at the tip.
  const at = (t: number) => base.clone().addScaledVector(out, length * t).add(v(0, -sag * length * (t * 1.25 - 0.45 * t * t), 0));
  const pairs = far ? 2 : 5;
  const light = mix(0.72, 1.1, high) * mix(0.82, 1.18, random());
  const coat = (t: number, shade: number) => leafCoat(light * shade, 0.05 + t * 0.17 + high * 0.06);
  const width = far ? 0.5 : 0.24;
  const normalAt = (s: number) => out.clone().multiplyScalar(0.55).addScaledVector(side, s * 0.45).add(v(0, 0.6, 0)).normalize();
  kit.leaf(at(0.45), out.clone().add(v(0, -sag * 0.4, 0)).normalize(), side, length * 0.6, width * 1.2, 0.05, normalAt(0), coat(0.5, 0.6), coat(1, 1.2));
  for (let i = 0; i < pairs; i++) {
    const t = mix(0.16, 0.86, i / (pairs - 1));
    const reach = Math.min(0.95, length * 0.5) * Math.sin(Math.PI * mix(0.32, 0.86, t)) * mix(0.9, 1.15, random());
    for (const s of [-1, 1]) {
      const direction = side.clone().multiplyScalar(s).addScaledVector(out, 0.75).normalize();
      kit.leaf(at(t), direction, direction.clone().cross(UP).normalize(), reach, width, 0.34, normalAt(s), coat(t, 0.38), coat(t, mix(0.78, 1.2, t)));
    }
  }
  if (!snowy || random() < 0.18) return;
  const load = Math.min(0.42, length * 0.27) * mix(0.6, 1.2, random());
  pillow(kit, random, at, side, load, mix(0.17, 0.26, random()), far, (t) => ({ colour: SNOW, shade: mix(0.9, 1, t), sway: 0.05 + t * 0.17 + high * 0.06 }));
}

/** A rounded load of snow along a branch, thickest in the middle and hanging over the tip. */
function pillow(kit: Kit, random: Random, at: (t: number) => Vector3, side: Vector3, width: number, height: number, far: boolean, coat: (t: number) => Coat): void {
  const stations = far
    ? [[0.2, 0.35], [0.65, 1], [1.02, 0.3]] as const
    : [[0.14, 0.2], [0.38, 0.85], [0.7, 1], [0.94, 0.72], [1.06, 0.15]] as const;
  const across = far ? 2 : 4;
  const rows = stations.map(([t, thickness]) => {
    const size = thickness * mix(0.75, 1.15, random());
    const drift = (random() - 0.5) * width * 0.5;
    return Array.from({ length: across + 1 }, (_, j) => {
      const a = (j / across) * Math.PI;
      const offset = side.clone().multiplyScalar(Math.cos(a) * width * size + drift).add(v(0, Math.sin(a) * height * size, 0));
      const normal = side.clone().multiplyScalar(Math.cos(a) * 0.8).add(v(0, Math.sin(a) + 0.25, 0)).normalize();
      const { colour, shade = 1, sway } = coat(t);
      return kit.vertex(at(t).add(v(0, 0.03, 0)).add(offset), normal, { colour, shade: shade * mix(0.74, 1, Math.sin(a)), sway });
    });
  });
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < across; j++) {
      const [a, b, c, d] = [rows[i]?.[j] ?? 0, rows[i]?.[j + 1] ?? 0, rows[i + 1]?.[j + 1] ?? 0, rows[i + 1]?.[j] ?? 0];
      kit.triangle(a, b, c);
      kit.triangle(a, c, d);
    }
  }
}
