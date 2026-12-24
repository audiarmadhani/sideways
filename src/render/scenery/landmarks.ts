import { Color, Matrix4, Vector3 } from "three";
import { mix, seeded } from "../../sim/random";
import { type Coat, Kit } from "./kit";
import { pick, type Random } from "./look";
import { facing, type Site } from "./site";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const hue = (hex: string) => new Color(hex);
const WHITE = hue("#f4efe4");
const DARK = hue("#2a2d33");
const WINDOW: Coat = { colour: hue("#ffc873"), shade: 0.8, glow: 2.2 };

/** Buildings set back from the road, and the big machinery of the port. Draws into `kit`. */
export function buildLandmarks(site: Site, kit: Kit): void {
  const random = seeded(site.track.def.terrain.seed * 97 + 3);
  switch (site.theme) {
    case "savanna":
      // The villages come with the level.
      break;
    case "coast":
      settle(site, kit, random, 12, 3.6, (r) => hut(kit, r));
      break;
    case "forest":
      settle(site, kit, random, 9, 4.6, (r) => cabin(kit, r, hue("#8c4234"), [hue("#5a4c44"), hue("#6b625a")]));
      break;
    case "autumn":
      settle(site, kit, random, 9, 4.6, (r) => cabin(kit, r, hue("#8a5a34"), [hue("#7f4a3c"), hue("#6a4a38"), hue("#3f5a52")]));
      break;
    case "alpine":
      settle(site, kit, random, 10, 4.6, (r) => cabin(kit, r, hue("#6e452b"), [hue("#5a3b2c"), hue("#6b4438")]));
      break;
    case "docks":
      straddleCranes(site, kit, random);
      quayside(site, kit);
      settle(site, kit, random, 14, 4.9, (r) => (r() < 0.5 ? silos(kit, r) : warehouse(kit, r)));
      break;
    default: {
      const unknown: never = site.theme;
      throw new Error(`Unknown theme ${String(unknown)}`);
    }
  }
}

/** Finds level, empty ground for `count` buildings of the given radius, all facing the road. */
function settle(site: Site, kit: Kit, random: Random, count: number, radius: number, draw: (random: Random) => void): void {
  // Without walls a car could drive through a house, so there they stand far from the road.
  const apart = site.track.def.style === "rally" ? 17 : 0;
  let built = 0;
  // Every third corner gets one, close enough to be its landmark. The rest go anywhere.
  const corners = site.corners.filter((_, i) => i % 3 === 1);
  for (let i = 0; i < 2500 && built < count; i++) {
    const corner = corners[Math.floor(i / 12)];
    const sample = corner ? site.track.at(corner.sample.index + Math.round((random() - 0.5) * 10)) : site.track.at(Math.floor(random() * site.track.samples.length));
    const { position, toRoad } = corner ? site.beside(sample, corner.outer, radius + 4 + apart + random() * 5) : site.beside(sample, random() < 0.5 ? -1 : 1, radius + 1.5 + apart + random() * 16);
    if (!site.free(position.x, position.z, radius) || site.blocked(position.x, position.z, radius)) continue;
    if (site.terrain.normalAt(position.x, position.z).y < 0.955 || site.aboveWater(position.x, position.z, position.y) < 0.6) continue;
    site.claim(position.x, position.z, radius + (built % 3 === 0 ? 0 : 1));
    kit.whole(() => kit.at(position.x, position.y, position.z, facing(toRoad), () => draw(random)));
    built++;
    // On to the next corner
    if (corner) i = (Math.floor(i / 12) + 1) * 12 - 1;
  }
}

/** Two sloping sheets with a little thickness. The ridge runs along X. */
function gable(kit: Kit, width: number, depth: number, eaves: number, ridge: number, colour: Color): void {
  const over = 0.45;
  const slope = (ridge - eaves) / (depth / 2);
  const [w, d, low] = [width / 2 + over, depth / 2 + over, eaves - over * slope];
  const rows = 5;
  for (const side of [-1, 1]) {
    for (let i = 0; i < rows; i++) {
      // Overlapping courses of shingles
      const [a, b] = [i / rows, (i + 1) / rows];
      const at = (x: number, t: number, lift: number) => v(x, mix(low, ridge, t) + 0.16 + lift, side * mix(d, 0, t));
      const course = [at(-w, a, 0.09), at(w, a, 0.09), at(w, b, 0), at(-w, b, 0)];
      kit.face(side > 0 ? course : course.reverse(), { colour, shade: 0.88 + (i % 2) * 0.18 });
      const lip = [at(-w, a, -0.08), at(w, a, -0.08), at(w, a, 0.09), at(-w, a, 0.09)];
      kit.face(side > 0 ? lip : lip.reverse(), { colour, shade: 0.55 });
    }
  }
  for (const x of [-w, w]) {
    const end = [v(x, low, d), v(x, low, -d), v(x, ridge + 0.16, 0)];
    kit.face(x > 0 ? end : end.reverse(), { colour, shade: 0.6 });
  }
}

function window(kit: Kit, x: number, y: number, z: number, width: number, height: number): void {
  kit.box(x, y - 0.08, z, width + 0.16, height + 0.16, 0.08, { colour: WHITE });
  kit.box(x, y, z, width, height, 0.12, WINDOW);
  kit.box(x, y, z, 0.06, height, 0.15, { colour: WHITE });
}

function cabin(kit: Kit, random: Random, wall: Color, roofs: readonly Color[]): void {
  const [w, d] = [mix(5, 6.4, random()), mix(4, 4.8, random())];
  const [eaves, ridge] = [2.3, 4.5];
  kit.box(0, -1, 0, w + 0.3, 1.25, d + 0.3, { colour: hue("#7f7a74") });
  for (let i = 0; i < 7; i++) kit.box(0, 0.25 + i * 0.3, 0, w - (i % 2) * 0.06, 0.29, d - (i % 2) * 0.06, { colour: wall, shade: i % 2 === 0 ? 1.05 : 0.88 });
  for (const x of [-1, 1]) kit.face(x > 0 ? [v(w / 2, eaves, d / 2), v(w / 2, eaves, -d / 2), v(w / 2, ridge, 0)] : [v(-w / 2, eaves, -d / 2), v(-w / 2, eaves, d / 2), v(-w / 2, ridge, 0)], { colour: wall, shade: 0.95 });
  gable(kit, w, d, eaves, ridge, pick(roofs, random));
  kit.box(w * 0.05, 0.25, -d / 2, 0.95, 1.8, 0.12, { colour: hue("#3f2b20") });
  window(kit, -w * 0.3, 0.95, -d / 2, 0.95, 0.85);
  window(kit, w * 0.32, 0.95, -d / 2, 0.95, 0.85);
  window(kit, 0, 0.95, d / 2, 1.1, 0.85);
  kit.box(w * 0.28, ridge - 1.2, d * 0.2, 0.7, 2, 0.7, { colour: hue("#8b7f76") });
  // Porch and a stack of firewood
  kit.box(0, -0.6, -d / 2 - 0.8, w * 0.8, 0.8, 1.5, { colour: wall, shade: 0.8 });
  for (let i = 0; i < 9; i++) kit.tube([v(-w / 2 - 0.75, 0.12 + Math.floor(i / 3) * 0.25, -0.5 + (i % 3) * 0.3), v(-w / 2 - 0.1, 0.12 + Math.floor(i / 3) * 0.25, -0.5 + (i % 3) * 0.3)], [0.13, 0.13], 6, () => ({ colour: hue("#b98a55"), shade: 0.8 + (i % 4) * 0.1 }), true);
}

function hut(kit: Kit, random: Random): void {
  const wall = pick(["#8fabae", "#c29a86", "#cbbb91", "#9db09a", "#f7f2e6"].map(hue), random);
  const stripe = pick(["#a35c4c", "#5b7e90", "#b98f56", "#648672"].map(hue), random);
  const [w, d] = [mix(3.4, 4.6, random()), 2.8];
  kit.box(0, -1, 0, w + 0.6, 1.3, d + 1.6, { colour: hue("#b99468") });
  for (let i = 0; i < 9; i++) kit.box(-w / 2 + ((i + 0.5) * w) / 9, 0.3, 0.2, w / 9 - 0.03, 2.2, d, { colour: wall, shade: i % 2 === 0 ? 1 : 0.9 });
  // Serving hatch, lit from inside
  kit.box(0, 1.2, -d / 2 + 0.18, w * 0.7, 0.95, 0.1, WINDOW);
  kit.box(0, 1.06, -d / 2 - 0.05, w * 0.8, 0.1, 0.5, { colour: WHITE });
  const stripes = 9;
  for (let i = 0; i < stripes; i++) {
    const [a, b] = [mix(-w / 2 - 0.35, w / 2 + 0.35, i / stripes), mix(-w / 2 - 0.35, w / 2 + 0.35, (i + 1) / stripes)];
    const coat: Coat = { colour: i % 2 === 0 ? stripe : WHITE };
    const [front, rear, top] = [-d / 2 - 1.1, d / 2 + 0.55, 3.25];
    kit.face([v(b, 2.35, front), v(a, 2.35, front), v(a, top, 0.2), v(b, top, 0.2)], coat);
    kit.face([v(a, 2.55, rear), v(b, 2.55, rear), v(b, top, 0.2), v(a, top, 0.2)], coat);
    kit.face([v(a, 2.35, front), v(b, 2.35, front), v((a + b) / 2, 2.05, front)], (_p, k) => ({ ...coat, shade: 0.92, sway: k === 2 ? 0.05 : 0 }));
  }
  for (const x of [-1, 1]) kit.post(x * (w / 2 + 0.2), 0.2, -d / 2 - 1, 2.2, 0.05, 0.05, 5, { colour: WHITE });
}

function warehouse(kit: Kit, random: Random): void {
  const [w, d] = [8, 5];
  const wall = pick(["#7f8f9c", "#9c6a52", "#5f7f86"].map(hue), random);
  kit.box(0, -0.5, 0, w, 4, d, { colour: wall });
  for (let i = 0; i < 16; i++) kit.box(-w / 2 + 0.25 + i * 0.5, 0, 0, 0.1, 3.5, d + 0.1, { colour: wall, shade: 0.82 });
  gable(kit, w, d, 3.5, 4.9, wall.clone().multiplyScalar(0.8));
  kit.box(-1.4, 0, -d / 2, 2.8, 2.7, 0.2, { colour: hue("#ad8d52") });
  for (let i = 1; i < 6; i++) kit.box(-1.4, i * 0.45, -d / 2 - 0.02, 2.8, 0.05, 0.2, { colour: DARK });
  for (const x of [1.4, 2.9]) window(kit, x, 1.7, -d / 2, 1, 0.8);
  for (const x of [-2.4, 0, 2.4]) kit.box(x, 4.2, d * 0.24, 1.2, 0.34, 0.8, { ...WINDOW, glow: 1.4 });
}

function silos(kit: Kit, random: Random): void {
  const metal = pick(["#c9ced2", "#d8d2c4"].map(hue), random);
  for (const [x, z, height] of [[-2, 0.9, 7.6], [2, 0.9, 8.4], [0, -1.9, 6.6]] as const) {
    for (let k = 0; k < 6; k++) kit.post(x, -0.4 + (k * height) / 6, z, height / 6 - 0.05, 1.8, 1.8, 14, { colour: metal, shade: 0.9 + (k % 2) * 0.13 });
    kit.post(x, height - 0.45, z, 1, 1.86, 0.3, 14, { colour: metal, shade: 1.05 });
    kit.box(x, height * 0.55, z - 1.8, 1.4, 0.7, 0.12, { colour: hue("#a4654c") });
    kit.post(x, height + 0.5, z, 0.3, 0.1, 0.1, 6, { colour: hue("#ff3a22"), glow: 5 });
  }
  kit.tube([v(-2, 7.6, 0.9), v(0, 8.7, 0.2), v(2, 8.6, 0.9)], [0.2, 0.2, 0.2], 6, () => ({ colour: DARK, shade: 1.5 }));
}

/* The port ------------------------------------------------------------------------------------------ */

const CRANE_PAINT = hue("#b8974f");
const CRANE_RED = hue("#96564a");

/** Yellow gantries standing astride a container. */
function straddleCranes(site: Site, kit: Kit, random: Random): void {
  const [along, across, height] = [7.15, 3.4, 9.5];
  let built = 0;
  let last: Vector3 | null = null;
  for (const item of site.level.scatter) {
    if (item.kind !== "container" || built >= 7 || random() < 0.6) continue;
    if (last && last.distanceTo(item.position) < 48) continue;
    const place = new Matrix4().makeRotationY(item.yaw).setPosition(item.position);
    const legs = [[-along, -across], [along, -across], [along, across], [-along, across]].map(([x = 0, z = 0]) => v(x, 0, z).applyMatrix4(place));
    if (legs.some((p) => !site.free(p.x, p.z, 0.5) || site.blocked(p.x, p.z, 0.45))) continue;
    for (const p of legs) site.claim(p.x, p.z, 0.8);
    built++;
    last = item.position;
    kit.whole(() => kit.within(place, () => {
      const paint: Coat = { colour: CRANE_PAINT };
      for (const x of [-along, along]) {
        for (const z of [-across, across]) {
          kit.box(x, 0.5, z, 0.42, height, 0.42, paint);
          kit.box(x, 0, z, 0.9, 0.7, 0.5, { colour: DARK });
        }
        kit.box(x, 1.2, 0, 0.3, 0.35, across * 2, { ...paint, shade: 0.85 });
      }
      for (const z of [-across, across]) kit.box(0, height, z, along * 2 + 1.2, 0.7, 0.45, paint);
      const trolley = (random() - 0.5) * 7;
      kit.box(trolley, height + 0.3, 0, 1.9, 0.6, across * 2 + 0.8, { colour: CRANE_RED });
      kit.box(trolley + 1.6, height - 1.3, -across + 0.8, 1.2, 1.4, 1.3, { colour: WHITE });
      kit.box(trolley + 1.6, height - 1, -across + 0.8, 1.26, 0.7, 1.36, WINDOW);
      for (const x of [-0.6, 0.6]) kit.box(trolley + x, 6.6, 0, 0.05, height - 6.3, 0.05, { colour: DARK });
      kit.box(trolley, 6.4, 0, 2.8, 0.25, 1.2, { colour: CRANE_PAINT, shade: 0.8 });
      for (const x of [-along, along]) kit.box(x, height + 0.7, -across, 0.3, 0.3, 0.3, { colour: hue("#ff3a22"), glow: 6 });
    }));
  }
}

/** Tall cranes and moored ships along the edge of the harbour wall. */
function quayside(site: Site, kit: Kit): void {
  const { terrain, level } = site;
  const placed: Vector3[] = [];
  const right = terrain.originX + (terrain.columns - 1) * terrain.cell;
  const far = terrain.originZ + (terrain.rows - 1) * terrain.cell;
  for (let z = terrain.originZ + 20; z < far - 20 && placed.length < 9; z += 4) {
    for (let x = terrain.originX + 20; x < right - 20; x += 4) {
      const d = terrain.distanceToRoad(x, z);
      if (d < 24.5 || d > 26 || placed.some((p) => Math.hypot(p.x - x, p.z - z) < 62)) continue;
      const out = v(terrain.distanceToRoad(x + 3, z) - terrain.distanceToRoad(x - 3, z), 0, terrain.distanceToRoad(x, z + 3) - terrain.distanceToRoad(x, z - 3)).normalize();
      // Only along the straight edges that face the sea.
      if (Math.max(Math.abs(out.x), Math.abs(out.z)) < 0.99 || terrain.distanceToRoad(x + out.x * 30, z + out.z * 30) < 50) continue;
      const turn = facing(out);
      const place = new Matrix4().makeRotationY(turn).setPosition(x, terrain.heightAt(x, z), z);
      const legs = [[-4.5, -2.2], [4.5, -2.2], [4.5, 2.2], [-4.5, 2.2]].map(([a = 0, b = 0]) => v(a, 0, b).applyMatrix4(place));
      if (legs.some((p) => !site.free(p.x, p.z, 0.6) || site.blocked(p.x, p.z, 0.5))) continue;
      for (const p of legs) site.claim(p.x, p.z, 1);
      placed.push(v(x, 0, z));
      kit.within(place, () => shipToShore(kit));
      if (placed.length % 2 === 1) {
        const sea = (level.seaLevel ?? 0) - terrain.heightAt(x, z);
        kit.within(place.clone().multiply(new Matrix4().makeTranslation(4, sea, -17)), () => ship(kit, seeded(placed.length)));
      }
    }
  }
}

/** The sea is towards local -Z. */
function shipToShore(kit: Kit): void {
  const paint: Coat = { colour: CRANE_RED };
  for (const x of [-4.5, 4.5]) {
    for (const z of [-2.2, 2.2]) kit.box(x, 0, z, 0.6, 15, 0.6, paint);
    kit.box(x, 5.4, 0, 0.45, 0.6, 4.4, paint);
    kit.tube([v(x, 5.8, -2.2), v(x, 14.6, 2.2)], [0.16, 0.16], 5, () => paint);
    kit.tube([v(x * 0.4, 21, 0), v(x * 0.4, 15.6, -17)], [0.09, 0.09], 4, () => ({ colour: DARK, shade: 1.5 }));
    kit.box(x * 0.4, 15, -5.5, 0.55, 0.9, 25, paint);
    kit.tube([v(x, 15, 0), v(x * 0.4, 21, 0)], [0.25, 0.2], 5, () => paint);
  }
  for (const z of [-2.2, 2.2]) kit.box(0, 9, z, 9, 0.6, 0.5, paint);
  for (let i = 0; i < 9; i++) kit.box(0, 15.2, 6 - i * 2.9, 3.6, 0.3, 0.3, { ...paint, shade: 0.85 });
  kit.box(0, 15.9, 4.6, 4.2, 2.2, 3.6, { colour: WHITE });
  kit.box(0, 13.3, -7.4, 1.8, 1.6, 1.8, { colour: WHITE });
  kit.box(0, 13.6, -7.4, 1.86, 0.8, 1.86, WINDOW);
  for (const z of [-17.6, 6.8]) kit.box(0, 16, z, 0.4, 0.4, 0.4, { colour: hue("#ff3a22"), glow: 6 });
}

/** Moored along X with its bow at +X. The waterline is y = 0. */
function ship(kit: Kit, random: Random): void {
  const hull = pick(["#44566c", "#6f423d", "#435c52"].map(hue), random);
  const length = 62;
  const beam = (t: number) => 5.6 * Math.min(1, (1 - t) * 4.5) ** 0.6 * (t < 0.04 ? 0.85 : 1);
  const steps = 14;
  const ring = (i: number) => {
    const t = i / steps;
    const x = (t - 0.5) * length;
    const b = Math.max(0.15, beam(t));
    const sheer = 4.6 + 1.6 * Math.max(0, t - 0.75) * 4;
    return { low: [v(x - (1 - t) * 0.5, -2, -b * 0.8), v(x, -2, b * 0.8)], line: [v(x, 0.7, -b * 0.94), v(x, 0.7, b * 0.94)], top: [v(x + t * 1.5, sheer, -b), v(x + t * 1.5, sheer, b)] };
  };
  const quad = (points: readonly (Vector3 | undefined)[], coat: Coat) => kit.face(points.flatMap((p) => (p ? [p] : [])), coat);
  for (let i = 0; i < steps; i++) {
    const [a, b] = [ring(i), ring(i + 1)];
    const red: Coat = { colour: hue("#7e483e") };
    quad([a.low[1], b.low[1], b.line[1], a.line[1]], red);
    quad([b.low[0], a.low[0], a.line[0], b.line[0]], red);
    quad([a.line[1], b.line[1], b.top[1], a.top[1]], { colour: hull });
    quad([b.line[0], a.line[0], a.top[0], b.top[0]], { colour: hull });
    quad([a.top[1], b.top[1], b.top[0], a.top[0]], { colour: hue("#7f665a") });
  }
  quad([ring(0).low[0], ring(0).low[1], ring(0).top[1], ring(0).top[0]], { colour: hull, shade: 0.8 });
  const paint = ["#96594a", "#566f88", "#aa8a54", "#5f7c68", "#c9ced2", "#6d6378"].map(hue);
  for (let bay = 0; bay < 5; bay++) {
    for (let row = -1; row <= 1; row++) {
      const levels = 1 + Math.floor(random() * 3);
      for (let k = 0; k < levels; k++) kit.box(-14 + bay * 8.4, 4.7 + k * 2.6, row * 2.9, 7.8, 2.5, 2.6, { colour: pick(paint, random), shade: mix(0.8, 1.05, random()) });
    }
  }
  kit.box(-24, 4.6, 0, 6.5, 7.5, 9.2, { colour: WHITE });
  kit.box(-23.6, 12.1, 0, 5, 2.2, 11, { colour: WHITE });
  for (const y of [6, 8, 10]) kit.box(-24, y, 0, 6.6, 0.7, 8, WINDOW);
  kit.box(-23.6, 12.7, 0, 5.1, 0.9, 10.4, WINDOW);
  kit.box(-26.5, 14.3, 0, 2, 2.6, 2.4, { colour: hue("#a9764e") });
  kit.post(-22.5, 14.3, 0, 4, 0.12, 0.06, 5, { colour: WHITE });
}
