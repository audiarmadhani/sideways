import { Color, Vector3 } from "three";
import { type ScatterItem, SCATTER_SHAPES, type ScatterKind } from "../../sim/level";
import { mix, seeded } from "../../sim/random";
import type { ThemeName } from "../../sim/track/definition";
import type { TrackSample } from "../../sim/track/track";
import { logPile } from "./camp";
import type { Placement } from "./instances";
import type { Kit } from "./kit";
import { blend, pick, type Random } from "./look";
import type { Site } from "./site";
import { OUTCROP_REACH } from "./solids";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const hue = (hex: string) => new Color(hex);

/** What stands together in one group. Undergrowth fills in around it by itself. */
interface Recipe {
  readonly trees?: { readonly kind: ScatterKind; readonly count: number };
  readonly outcrop?: boolean;
  /** Loose boulders. */
  readonly rocks?: number;
  /** Containers side by side, with more on top. */
  readonly stack?: boolean;
  readonly prop?: (kit: Kit, random: Random) => void;
  readonly banks?: number;
}

const RECIPES: Record<ThemeName, readonly Recipe[]> = {
  coast: [
    { trees: { kind: "palm", count: 6 }, rocks: 2 },
    { outcrop: true, trees: { kind: "pine", count: 3 }, rocks: 2 },
    { trees: { kind: "broadleaf", count: 4 }, rocks: 3 },
  ],
  autumn: [
    { trees: { kind: "broadleaf", count: 4 }, rocks: 1 },
    { prop: logPile, trees: { kind: "broadleaf", count: 2 }, rocks: 2 },
    { outcrop: true, trees: { kind: "pine", count: 3 }, rocks: 2 },
  ],
  alpine: [
    { trees: { kind: "pine", count: 5 }, banks: 3, rocks: 1 },
    { outcrop: true, trees: { kind: "pine", count: 2 }, banks: 2, rocks: 3 },
    { prop: logPile, trees: { kind: "pine", count: 3 }, banks: 3 },
  ],
  docks: [{ stack: true }, { prop: pipes }, { stack: true }],
  // Rally stages have no walls, so there everything solid comes with the level.
  forest: [],
  savanna: [],
};

/** Groups on the straights keep this far from each other and from the corners, metres along the road. */
const GAP = 34;
/** Groups are about this wide. */
const SPREAD = 8;

export interface Composition {
  readonly outcrops: readonly Placement[];
  /** Extra trees, rocks and containers, drawn like the ones from the level but with nothing to hit. */
  readonly items: readonly ScatterItem[];
}

/**
 * Dense groups with clear ground between them, all behind the walls: one on the outside of every
 * corner, as something to remember it by, and a few smaller ones along the straights.
 */
export function composeGroups(site: Site, kit: Kit): Composition {
  const { track, theme } = site;
  const random = seeded(track.def.terrain.seed * 41 + 9);
  const outcrops: Placement[] = [];
  const items: ScatterItem[] = [];
  const recipes = RECIPES[theme];
  if (recipes.length === 0) return { outcrops, items };

  /** A free spot in the group's half ring behind the wall, `room` metres across. */
  const spot = (sample: TrackSample, side: -1 | 1, wide: number, near: number, far: number, room: number): Vector3 | null => {
    for (let i = 0; i < 14; i++) {
      const at = track.at(sample.index + Math.round(((random() + random() - 1) * wide) / track.spacing));
      const { position: p } = site.beside(at, side, room + mix(near, far, random()));
      if (site.free(p.x, p.z, room) && site.firm(p.x, p.z) && !site.blocked(p.x, p.z, room)) return p;
    }
    return null;
  };
  const put = (kind: ScatterKind, position: Vector3, scale: number) => {
    const item = { kind, position, yaw: random() * Math.PI * 2, scale, variant: random() };
    items.push(item);
    site.claimItem(item);
  };

  /** Says whether there was room for anything big enough to notice. */
  const build = (recipe: Recipe, sample: TrackSample, side: -1 | 1, near: number, share: number): boolean => {
    // Tall things on the camera's side of the road stand further back, or they would cover it.
    const back = site.beside(sample, side, 0).toRoad.z < -0.2 ? near + 2.5 : near;
    const wide = SPREAD * (share < 1 ? 0.7 : 1);
    const middle = site.beside(sample, side, back + 5).position;
    let stood = 0;
    if (recipe.stack && stackContainers(site, random, sample, side, back, items)) stood++;
    if (recipe.prop) {
      const p = spot(sample, side, 4, near, near + 3, 2.8);
      if (p) {
        const { toRoad } = site.beside(sample, side, 0);
        site.claim(p.x, p.z, 2.4);
        kit.at(p.x, p.y, p.z, Math.atan2(-toRoad.x, -toRoad.z) + (random() - 0.5) * 0.5, () => recipe.prop?.(kit, random));
        stood++;
      }
    }
    if (recipe.outcrop) {
      const scale = mix(1, 1.45, random()) * (share < 1 ? 0.8 : 1);
      const p = spot(sample, side, 5, near - 1, near + 5, OUTCROP_REACH * scale * 0.85);
      if (p && site.closeToRoad(site.terrain.distanceToRoad(p.x, p.z), OUTCROP_REACH * scale) === false) {
        outcrops.push({ position: p, yaw: random() * Math.PI * 2, scale, tint: blend(site.look.rock, random(), mix(0.92, 1.08, random())) });
        site.claim(p.x, p.z, OUTCROP_REACH * scale * 0.7);
        stood++;
      }
    }
    if (recipe.trees) {
      const count = Math.max(2, Math.round(recipe.trees.count * share));
      for (let i = 0; i < count; i++) {
        const p = spot(sample, side, wide, back, back + 7, 1.5);
        // The first is the tallest.
        if (p) put(recipe.trees.kind, p, i === 0 ? mix(1.3, 1.5, random()) : mix(0.8, 1.15, random()));
        if (p) stood++;
      }
    }
    for (let i = 0; i < (recipe.rocks ?? 0); i++) {
      const p = spot(sample, side, wide, near - 1.5, near + 6, 1.4);
      if (p) put("rock", p, mix(0.8, 1.7, random() ** 2));
    }
    for (let i = 0; i < (recipe.banks ?? 0); i++) {
      const p = spot(sample, side, wide, near - 2, near + 7, 2.2);
      if (!p) continue;
      const { toRoad } = site.beside(sample, side, 0);
      kit.at(p.x, p.y, p.z, Math.atan2(-toRoad.x, -toRoad.z) + (random() - 0.5) * 0.9, () => snowbank(kit, random));
      site.claim(p.x, p.z, 1.6);
    }
    if (stood > 0) site.thicken(middle.x, middle.z, wide + 1);
    return stood > 0;
  };

  site.corners.forEach(({ sample, outer }, i) => {
    // Room for the people along the wall. Where the first choice doesn't fit, the next one may.
    recipes.some((_, k) => build(recipes[(i + k) % recipes.length]!, sample, outer, 4.6, 1));
  });
  let side: -1 | 1 = 1;
  for (let s = GAP; s < track.length - GAP; s += GAP * mix(0.5, 0.9, random())) {
    const sample = track.atDistance(s);
    const crowded = site.corners.some((c) => Math.abs(c.sample.s - s) < GAP * 0.62);
    if (crowded || sample.bridge || Math.abs(sample.curvature) > 0.01) continue;
    side = side === 1 ? -1 : 1;
    const recipe = pick(recipes, random);
    if (!site.dense(site.beside(sample, side, 6).position)) build(recipe, sample, side, 1.6, 0.6);
  }
  return { outcrops, items };
}

/** Two containers along the road with one or two more on top, slightly out of line. */
function stackContainers(site: Site, random: Random, sample: TrackSample, side: -1 | 1, back: number, items: ScatterItem[]): boolean {
  const { half } = SCATTER_SHAPES.container;
  const { track } = site;
  const nearSide = site.beside(sample, side, 0).toRoad.z < -0.2;
  for (let i = 0; i < 24; i++) {
    const at = track.at(sample.index + Math.round((random() - 0.5) * 8));
    const { position, toRoad } = site.beside(at, side, back + 1.6 + (i / 24) * 9);
    const yaw = Math.atan2(-toRoad.x, -toRoad.z) + (random() < 0.4 ? Math.PI / 2 : 0) + (random() - 0.5) * 0.2;
    const along = v(Math.cos(yaw), 0, -Math.sin(yaw));
    const across = v(Math.sin(yaw), 0, Math.cos(yaw));
    const spots = [-half.z - 0.2, half.z + 0.2].map((z) => position.clone().addScaledVector(across, z));
    const clear = spots.every((p) => [-1, -0.5, 0, 0.5, 1].every((k) => {
      const [x, z] = [p.x + along.x * k * (half.x - 1), p.z + along.z * k * (half.x - 1)];
      return site.free(x, z, half.z + 0.5) && !site.blocked(x, z, half.z + 0.5);
    }));
    if (!clear) continue;
    // `variant` stays below the level's own mark for a double stack, because every box is listed here.
    const box = (p: Vector3, turn: number): ScatterItem => ({ kind: "container", position: p, yaw: turn, scale: 1, variant: random() * 0.59 });
    const floor = Math.max(...spots.map((p) => site.terrain.heightAt(p.x, p.z)));
    const base = spots.map((p) => box(p.clone().setY(floor), yaw));
    for (const item of base) site.claimItem(item);
    items.push(...base);
    const levels = nearSide ? 1 : 2;
    for (let level = 1; level <= levels; level++) {
      const shift = position.clone().setY(floor + level * half.y * 2).addScaledVector(across, level === 1 ? (random() - 0.5) * 2 : (random() - 0.5) * 0.6).addScaledVector(along, (random() - 0.5) * 2.4);
      items.push(box(shift, yaw + (random() - 0.5) * 0.12));
    }
    return true;
  }
  return false;
}

/** Steel pipes between posts, and two cable drums. */
function pipes(kit: Kit, random: Random): void {
  const steel = pick(["#7f8488", "#8a6f5c", "#6c7c7e"].map(hue), random);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 4 - row; i++) {
      kit.tube([v(-2.6, 0.36 + row * 0.6, -0.4 + (i - (3 - row) / 2) * 0.7), v(2.6, 0.36 + row * 0.6, -0.4 + (i - (3 - row) / 2) * 0.7)], [0.33, 0.33], 10, () => ({ colour: steel, shade: 0.85 + ((i + row) % 3) * 0.12 }));
    }
  }
  for (const x of [-1.8, 1.8]) for (const z of [-1.88, 1.08]) kit.box(x, -0.3, z, 0.12, 1.9, 0.12, { colour: hue("#a08c4e") });
  const timber = hue("#94795a");
  for (const x of [-1.5, 0.9]) {
    for (const z of [1.75, 2.55]) kit.tube([v(x, 0.8, z), v(x, 0.8, z + 0.1)], [0.8, 0.8], 14, () => ({ colour: timber, shade: 0.9 }), true);
    kit.tube([v(x, 0.8, 1.8), v(x, 0.8, 2.6)], [0.55, 0.55], 12, () => ({ colour: hue("#3f434a") }));
  }
}

/** A drift: long, low and smooth, steeper on the side out of the wind. */
function snowbank(kit: Kit, random: Random): void {
  const [length, depth, height] = [mix(2.6, 4.2, random()), mix(1.3, 1.9, random()), mix(0.55, 1.05, random())];
  const [rows, columns] = [6, 10];
  const lean = mix(0.15, 0.4, random());
  const snow = hue("#e6ecf5");
  const at = (u: number, w: number) => {
    const hump = Math.max(0, 1 - u * u) ** 1.2 * Math.max(0, 1 - Math.abs(w) ** 1.7);
    return v(u * length, hump * height - 0.12, (w + lean * hump) * depth * (1 - u * u * 0.35) + Math.sin(u * 2.6) * 0.4);
  };
  const ids = Array.from({ length: rows + 1 }, (_, r) =>
    Array.from({ length: columns + 1 }, (_, c) => {
      const [u, w] = [(c / columns) * 2 - 1, (r / rows) * 2 - 1];
      const p = at(u, w);
      const normal = at(u, w + 0.06).sub(at(u, w - 0.06)).cross(at(u + 0.06, w).sub(at(u - 0.06, w))).normalize();
      return kit.vertex(p, normal, { colour: snow });
    }),
  );
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const [a, b, d, e] = [ids[r]?.[c] ?? 0, ids[r]?.[c + 1] ?? 0, ids[r + 1]?.[c] ?? 0, ids[r + 1]?.[c + 1] ?? 0];
      kit.triangle(a, d, e);
      kit.triangle(a, e, b);
    }
  }
}
