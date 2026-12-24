import { Color, Matrix4, Vector3 } from "three";
import { mix, noise, seeded } from "../../sim/random";
import { isDoubleStack, SCATTER_SHAPES, type ScatterItem } from "../../sim/level";
import { pennant } from "./cloth";
import { type Party, SHIRTS, type Spectator } from "./crowd";
import { type Coat, Kit, UP } from "./kit";
import type { Random } from "./look";
import { outfitFor } from "./outfit";
import { BOARD_ASPECT, BOARD_COUNT, boardCell, CHEQUER_CELL, GANTRY_CELL, lineCell, picture } from "./signs";
import { type Corner, facing, type Site } from "./site";
import { buildStageside } from "./stageside";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const hue = (hex: string) => new Color(hex);

const WHITE = hue("#f2efe8");
const DARK = hue("#23262c");
const METAL = hue("#8d949c");
const RED = hue("#a34a3a");
const SIDES = [-1, 1] as const;

/** Everything fixed beside the track that is one of a kind, gathered into two meshes. */
export interface Trackside {
  readonly solid: Kit;
  readonly signs: Kit;
  readonly people: readonly Party[];
  readonly lamps: readonly Lamp[];
  readonly fires: readonly Vector3[];
}

export interface Lamp {
  readonly head: Vector3;
  /** Where on the ground the light falls. */
  readonly target: Vector3;
  readonly radius: number;
}

interface Stage {
  readonly site: Site;
  readonly random: Random;
  readonly solid: Kit;
  readonly signs: Kit;
  readonly people: Party[];
  readonly lamps: Lamp[];
}

export function buildTrackside(site: Site, dark: boolean): Trackside {
  if (site.track.def.style === "rally") return buildStageside(site, dark);
  const stage: Stage = { site, random: seeded(site.track.def.terrain.seed * 31 + 5), solid: new Kit(), signs: new Kit(), people: [], lamps: [] };
  gantry(stage);
  grandstand(stage);
  bunting(stage);
  site.corners.forEach((corner, i) => marshalPost(stage, corner, i));
  for (const corner of site.corners) spectators(stage, corner);
  if (dark || site.theme === "docks") lampPosts(stage);
  hoardings(stage);
  fences(stage);
  return { ...stage, fires: [] };
}

/* Start line --------------------------------------------------------------------------------------- */

const GANTRY = { clearance: 6.3, depth: 1.1, tall: 1.35 } as const;

function gantry({ site, solid, signs, lamps }: Stage): void {
  const { track } = site;
  const line = track.at(0);
  const reach = line.halfWidth + track.def.runoff + 0.5 + 0.95;
  const across = line.right.clone().setY(0).normalize();
  const back = across.clone().cross(UP).normalize();
  const frame = new Matrix4().makeBasis(across, UP, back).setPosition(line.position);
  const bottom = GANTRY.clearance;
  const { depth, tall } = GANTRY;
  const paint: Coat = { colour: DARK, shade: 1.2 };

  solid.within(frame, () => {
    for (const side of SIDES) {
      const foot = site.beside(line, side, 0.95).position;
      site.claim(foot.x, foot.z, 1.4);
      const base = foot.y - line.position.y - 0.6;
      for (const z of [-0.36, 0.36]) {
        for (const x of [-0.26, 0.26]) solid.post(side * reach + x, base, z, bottom + tall - base, 0.07, 0.07, 6, { colour: METAL });
      }
      for (let y = 0.4; y < bottom + tall - 0.6; y += 0.72) {
        const slant = Math.round(y / 0.72) % 2 === 0 ? 1 : -1;
        for (const z of [-0.36, 0.36]) solid.tube([v(side * reach - 0.26 * slant, y, z), v(side * reach + 0.26 * slant, y + 0.72, z)], [0.03, 0.03], 4, () => ({ colour: METAL, shade: 0.8 }));
      }
      solid.box(side * reach, base, 0, 1.1, 0.9 - base, 1.3, { colour: RED });
      solid.box(side * reach, 0.9, 0, 1.16, 0.12, 1.36, { colour: WHITE });
    }
    solid.box(0, bottom, 0, reach * 2 + 1, tall, depth, paint);
    // Start lights hang below the beam, one row facing the grid.
    for (let i = -2; i <= 2; i++) {
      solid.box(i * 0.62, bottom - 0.04, depth / 2 + 0.12, 0.5, 0.5, 0.2, { colour: DARK });
      solid.post(i * 0.62, bottom + 0.08, depth / 2 + 0.2, 0.26, 0.15, 0.15, 10, { colour: hue("#38ff6a"), glow: 3 });
    }
    for (const side of SIDES) {
      solid.box(side * (reach - 1.4), bottom - 0.12, 0, 0.7, 0.12, 0.5, { colour: hue("#fff1d0"), glow: 4 });
    }
  });
  signs.within(frame, () => {
    const width = 11.6;
    const face = (z: number, way: 1 | -1) =>
      picture(signs, v((-way * width) / 2, bottom + 0.13, z), v(way * width, 0, 0), v(0, tall - 0.26, 0), GANTRY_CELL);
    face(depth / 2 + 0.02, 1);
    face(-depth / 2 - 0.02, -1);
    // Seen from above, the beam shows a chequered band.
    picture(signs, v(-reach - 0.4, bottom + tall + 0.02, depth / 2), v(reach * 2 + 0.8, 0, 0), v(0, 0, -depth), CHEQUER_CELL);
  });
  for (const side of SIDES) {
    lamps.push({ head: track.point(line, side * (reach - 1.4), bottom - 0.2), target: track.point(line, side * line.halfWidth * 0.55), radius: 8.5 });
  }
}

function bunting({ site, solid, random }: Stage): void {
  const { track } = site;
  const flags = ["#a8584a", "#c2a05a", "#6a8798", "#dedacf", "#6f8a70"].map(hue);
  for (const side of SIDES) {
    let last: Vector3 | null = null;
    for (let s = -46; s <= 46; s += 7.6) {
      if (Math.abs(s) < 3) continue;
      const { position } = site.beside(track.atDistance(s), side, 0.85);
      if (!site.free(position.x, position.z, 0.1) || !site.firm(position.x, position.z) || site.blocked(position.x, position.z, 0.3)) {
        last = null;
        continue;
      }
      solid.post(position.x, position.y - 0.4, position.z, 3.5, 0.05, 0.04, 6, { colour: WHITE });
      const top = position.clone().add(v(0, 3, 0));
      if (last && last.distanceTo(top) < 10) {
        const count = 14;
        const sag = (t: number) => top.clone().lerp(last ?? top, t).add(v(0, -Math.sin(t * Math.PI) * 0.5, 0));
        const cord = Array.from({ length: 6 }, (_, i) => sag(i / 5));
        solid.tube(cord, cord.map(() => 0.014), 3, () => ({ colour: WHITE }));
        for (let i = 0; i < count; i++) {
          const [a, b] = [sag((i + 0.12) / count), sag((i + 0.88) / count)];
          const tip = a.clone().add(b).multiplyScalar(0.5).add(v((random() - 0.5) * 0.24, -0.46, (random() - 0.5) * 0.24));
          const colour = flags[i % flags.length] ?? WHITE;
          solid.face([a, tip, b], (_p, k) => ({ colour, sway: k === 1 ? 0.24 : 0 }));
        }
      }
      last = top;
    }
  }
}

function grandstand({ site, solid, signs, people, lamps, random }: Stage): void {
  for (const item of site.level.scatter) {
    if (item.kind !== "grandstand") continue;
    const { x: halfX, y: halfY, z: halfZ } = SCATTER_SHAPES.grandstand.half;
    const place = new Matrix4().makeRotationY(item.yaw).setPosition(item.position);
    const rows = 7;
    const first = 0.75;
    const step = (halfY * 2 - 1.3) / (rows - 1);
    const seat = (row: number) => ({ y: first + row * step, z: -halfZ + 0.55 + row * 0.9 });
    const awning = [RED, WHITE];
    const bulk = solid.whole(() => solid.within(place, () => {
      for (let row = 0; row < rows; row++) {
        const { y, z } = seat(row);
        solid.box(0, -1.2, z, halfX * 2, y + 1.2, 0.92, { colour: hue("#b9b4aa"), shade: 1 - row * 0.02 });
        for (let i = 0; i < 40; i++) solid.box((i - 19.5) * 0.54, y, z + 0.22, 0.44, 0.3, 0.36, { colour: i % 10 < 5 ? hue("#566f86") : hue("#f2f0ea") });
      }
      solid.box(0, -1.2, halfZ - 0.1, halfX * 2, halfY * 2 + 1.2, 0.2, { colour: hue("#6f7a86") });
      solid.box(0, 0.75, -halfZ + 0.05, halfX * 2, 0.75, 0.1, { colour: WHITE });
      for (const side of SIDES) solid.box(side * (halfX - 0.1), -1.2, 0.9, 0.2, halfY * 2 + 0.6, halfZ * 2 - 1.8, { colour: hue("#6f7a86"), shade: 0.9 });
      // A striped awning over the back rows leaves most of the crowd in view from above.
      const [front, rear] = [halfZ - 2.3, halfZ + 0.5];
      const [low, high] = [halfY * 2 + 1.9, halfY * 2 + 2.5];
      const stripes = 22;
      for (let i = 0; i < stripes; i++) {
        const [a, b] = [mix(-halfX - 0.3, halfX + 0.3, i / stripes), mix(-halfX - 0.3, halfX + 0.3, (i + 1) / stripes)];
        const colour = awning[i % 2] ?? WHITE;
        solid.face([v(a, high, rear), v(a, low, front), v(b, low, front), v(b, high, rear)].reverse(), { colour });
        solid.face([v(a, low, front), v(a, low - 0.4, front - 0.02), v((a + b) / 2, low - 0.55, front - 0.02), v(b, low - 0.4, front - 0.02), v(b, low, front)].reverse(), (_p, k) => ({ colour, shade: 0.95, sway: k > 0 && k < 4 ? 0.04 : 0 }));
      }
      for (const x of [-1, -0.33, 0.33, 1]) {
        solid.post(x * (halfX - 0.4), halfY * 2 - 0.4, halfZ - 0.1, high - halfY * 2 + 0.3, 0.08, 0.08, 6, { colour: METAL });
        solid.box(x * (halfX - 0.6), low - 0.32, front + 0.3, 0.8, 0.12, 0.3, { colour: hue("#ffe3ae"), glow: 3.5 });
      }
    }));
    signs.whole(() => signs.within(place, () => {
      for (let i = 0; i < 4; i++) picture(signs, v(-halfX + 5.3 + i * 5.4, 0.82, -halfZ - 0.02), v(-5, 0, 0), v(0, 0.62, 0), boardCell(i * 3 + 1));
    }), bulk);
    const seated: Spectator[] = [];
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i < 36; i++) {
        if (random() < 0.2) continue;
        const { y, z } = seat(row);
        const position = v((i - 17.5) * 0.59 + (random() - 0.5) * 0.12, y, z - 0.12).applyMatrix4(place);
        seated.push({ position, yaw: item.yaw + (random() - 0.5) * 0.4, shirt: pickShirt(random), safe: true, ...outfitFor(site.theme, random) });
      }
    }
    people.push({ people: seated, stand: bulk });
    lamps.push({ head: v(0, halfY * 2 + 1.6, halfZ - 2).applyMatrix4(place), target: v(0, 2, 0).applyMatrix4(place), radius: 13 });
  }
}

const pickShirt = (random: Random) => SHIRTS[Math.floor(random() * SHIRTS.length)] ?? WHITE;

/* Corners ------------------------------------------------------------------------------------------ */

function marshalPost({ site, solid, people }: Stage, { sample, outer }: Corner, index: number): void {
  // Just before the bend, where drivers can see the flags.
  for (const ahead of [-9, -7, -11, 8]) {
    const { position, toRoad } = site.beside(site.track.at(sample.index + ahead), outer, 2.1);
    if (!site.free(position.x, position.z, 1.1) || !site.firm(position.x, position.z) || site.blocked(position.x, position.z, 1.3)) continue;
    site.claim(position.x, position.z, 1.6);
    const yaw = facing(toRoad);
    const bulk = solid.whole(() => solid.at(position.x, position.y, position.z, yaw, () => {
      const orange = hue("#bd7440");
      solid.box(0, -0.8, 0, 2, 1.35, 1.8, { colour: hue("#7d838a") });
      solid.box(0, 0.55, -0.82, 2, 0.6, 0.08, { colour: orange });
      for (const x of [-0.92, 0.92]) {
        solid.box(x, 0.55, 0, 0.08, 0.6, 1.7, { colour: orange, shade: 0.9 });
        solid.post(x, 0.55, 0.78, 2.1, 0.05, 0.05, 5, { colour: WHITE });
        solid.post(x, 0.55, -0.78, 2.3, 0.05, 0.05, 5, { colour: WHITE });
      }
      for (let i = 0; i < 6; i++) {
        const [a, b] = [-1.15 + i * 0.3834, -1.15 + (i + 1) * 0.3834];
        solid.face([v(a, 2.9, -1.05), v(a, 2.62, 1.05), v(b, 2.62, 1.05), v(b, 2.9, -1.05)], { colour: i % 2 === 0 ? orange : WHITE });
      }
      solid.box(0, 2.52, -0.85, 0.5, 0.16, 0.16, { colour: hue("#ffb020"), glow: 5 });
      pennant(solid, v(1.25, -0.4, -0.6), 4, [hue("#c8a950"), hue("#668a68"), hue("#dedacf")][index % 3] ?? WHITE);
    }));
    const stand = position.clone().add(v(0, 0.55, 0));
    people.push({ people: [{ position: stand, yaw, shirt: hue("#bd7440"), safe: true, hat: "cap", hold: "marshal" }], stand: bulk });
    return;
  }
}

function spectators({ site, people, random }: Stage, { sample, outer }: Corner): void {
  if (random() < 0.12) return;
  const group: Spectator[] = [];
  const wanted = Math.round(mix(12, 30, random()));
  for (let i = 0; i < wanted * 4 && group.length < wanted; i++) {
    const at = site.track.at(sample.index + Math.round((random() + random() - 1) * 6));
    // Two dense rows by the wall and a few stragglers behind.
    const beyond = 0.85 + random() ** 1.7 * 3;
    const { position, toRoad } = site.beside(at, outer, beyond);
    position.addScaledVector(at.forward, (random() - 0.5) * 2);
    position.y = site.terrain.heightAt(position.x, position.z);
    if (!site.free(position.x, position.z, 0.2) || !site.firm(position.x, position.z) || site.blocked(position.x, position.z, 0.35)) continue;
    if (group.some((p) => p.position.distanceTo(position) < 0.55)) continue;
    group.push({ position, yaw: facing(toRoad) + (random() - 0.5) * 0.7, shirt: pickShirt(random), safe: false, ...outfitFor(site.theme, random) });
  }
  for (const { position } of group) site.claim(position.x, position.z, 0.3);
  if (group.length > 0) people.push({ people: group, stand: null });
}

/* Along the walls ---------------------------------------------------------------------------------- */

const LAMP = { height: 7, arm: 2.6, spacing: 26, headroom: 6.2 } as const;

function lampPosts({ site, solid, lamps }: Stage): void {
  const { track } = site;
  const count = Math.round(track.length / LAMP.spacing);
  let side: -1 | 1 = 1;
  for (let i = 0; i < count; i++) {
    const s = (i + 0.5) * (track.length / count);
    side = side === 1 ? -1 : 1;
    const sample = track.atDistance(s);
    if (sample.bridge) continue;
    const { position, toRoad } = site.beside(sample, side, 0.8);
    if (!site.free(position.x, position.z, 0.12) || !site.firm(position.x, position.z) || site.blocked(position.x, position.z, 0.35)) continue;
    // Beside a ramp the arm would hang into the path of a jumping car.
    const crest = Math.max(...[-6, -3, 0, 3, 6].map((step) => track.at(sample.index + step).position.y));
    if (position.y + LAMP.height - crest < LAMP.headroom) continue;
    site.claim(position.x, position.z, 0.5);
    solid.whole(() => solid.at(position.x, position.y, position.z, facing(toRoad), () => {
      const steel: Coat = { colour: hue("#3d434b") };
      solid.box(0, -0.4, 0, 0.44, 0.9, 0.44, { colour: hue("#8b8f94") });
      solid.tube([v(0, 0.4, 0), v(0, LAMP.height - 0.8, 0), v(0, LAMP.height - 0.15, -0.45), v(0, LAMP.height, -LAMP.arm)], [0.11, 0.08, 0.07, 0.05], 6, () => steel);
      solid.box(0, LAMP.height - 0.1, -LAMP.arm - 0.35, 0.42, 0.14, 1, steel);
      solid.box(0, LAMP.height - 0.17, -LAMP.arm - 0.35, 0.34, 0.07, 0.86, { colour: hue("#ffe2b8"), glow: 7 });
    }));
    const head = position.clone().addScaledVector(toRoad, LAMP.arm + 0.35).add(v(0, LAMP.height - 0.2, 0));
    lamps.push({ head, target: track.point(sample, side * sample.halfWidth * 0.45), radius: 13 });
  }
}

const BOARD = { height: 1.05, lean: 0.32, lift: 0.85 } as const;

function hoardings({ site, solid, signs, random }: Stage): void {
  const { track } = site;
  const width = BOARD.height * BOARD_ASPECT;
  const pitch = width + 0.35;
  let brand = 0;
  for (const side of SIDES) {
    let run = 0;
    for (let s = 6; s < track.length - 6; s += pitch) {
      const sample = track.atDistance(s);
      const { position, toRoad } = site.beside(sample, side, 0.75);
      // The main camera looks north, so it would only see the backs of boards on the near side.
      if (run === 0 && toRoad.z > -0.5 && random() < mix(0.12, 0.42, toRoad.z)) run = 2 + Math.floor(random() * 3);
      if (run === 0) continue;
      run--;
      const bend = track.at(sample.index + 2).curvature * side;
      const along = toRoad.clone().cross(UP).normalize();
      const ends = [-0.5, 0, 0.5].map((k) => position.clone().addScaledVector(along, k * width));
      // On the inside of a bend a straight board would cut the corner.
      if (bend > 0.01 || sample.bridge || ends.some((p) => !site.free(p.x, p.z, 0) || !site.firm(p.x, p.z) || site.blocked(p.x, p.z, 0.8))) continue;
      const ground = Math.max(...ends.map((p) => site.terrain.heightAt(p.x, p.z)), sample.position.y - 0.3);
      for (const p of ends) site.claim(p.x, p.z, 0.7);
      const frame = new Matrix4().makeRotationY(facing(toRoad)).setPosition(position.x, ground, position.z);
      const up = v(0, Math.cos(BOARD.lean), Math.sin(BOARD.lean)).multiplyScalar(BOARD.height);
      signs.within(frame, () => picture(signs, v(width / 2, BOARD.lift, 0), v(-width, 0, 0), up, boardCell(brand++ % BOARD_COUNT)));
      solid.within(frame, () => {
        const back = v(0, BOARD.lift - 0.04, 0.05);
        const [a, b] = [v(-width / 2 - 0.06, 0, 0).add(back), v(width / 2 + 0.06, 0, 0).add(back)];
        solid.face([b, a, a.clone().add(up), b.clone().add(up)].reverse(), { colour: hue("#6c5a45") });
        for (const x of [-0.42, 0, 0.42]) {
          solid.tube([v(x * width, -1, 0.12), v(x * width, BOARD.lift, 0.12), v(x * width, BOARD.lift + up.y, 0.12 + up.z)], [0.05, 0.05, 0.04], 4, () => ({ colour: DARK, shade: 1.4 }));
        }
      });
    }
  }
}

/** Shipping line names on the sides and roofs of some containers. */
export function markContainers(items: readonly ScatterItem[], signs: Kit): void {
  const { x: halfX, y: halfY, z: halfZ } = SCATTER_SHAPES.container.half;
  items.forEach((item, i) => {
    if (item.kind !== "container" || i % 3 === 0) return;
    const { position: p, yaw } = item;
    const top = halfY * 2 * (isDoubleStack(item) ? 2 : 1);
    const mark = () => {
      const [w, h] = [3.4, 0.64];
      const x = halfX - 1.4 - w;
      picture(signs, v(x, top - 1.1, halfZ + 0.015), v(w, 0, 0), v(0, h, 0), lineCell(i));
      picture(signs, v(-x, top - 1.1, -halfZ - 0.015), v(-w, 0, 0), v(0, h, 0), lineCell(i));
      picture(signs, v(-w / 2, top + 0.012, h * 0.7), v(w * 1.4, 0, 0), v(0, 0, -h * 1.4), lineCell(i));
    };
    signs.whole(() => signs.within(new Matrix4().makeRotationY(yaw).setPosition(p), mark), [p.x, p.z, halfX, p.y + top]);
  });
}

/* Fences -------------------------------------------------------------------------------------------- */

/** Timber rails, or rows of half-buried tyres in the snow and on the docks, wandering along behind the walls. */
function fences({ site, solid, random }: Stage): void {
  const { track, theme } = site;
  const tyres = theme === "alpine" || theme === "docks";
  const step = tyres ? 0.82 : 2.6;
  const wood = hue(theme === "coast" ? "#7d654a" : "#665040");
  for (const side of SIDES) {
    let last: Vector3 | null = null;
    for (let s = 60; s < track.length - 40; s += step) {
      const sample = track.atDistance(s);
      const wander = noise(s / 38, side * 9 + 20, 311);
      const { position, toRoad } = site.beside(sample, side, 4.4 + noise(s / 22, side * 5 + 40, 312) * 3.2);
      const along = Math.abs(s / track.spacing - Math.round(s / track.spacing));
      position.addScaledVector(sample.forward, s - sample.s);
      position.y = site.terrain.heightAt(position.x, position.z);
      const inside = sample.curvature * side > 0.01;
      const open = !inside && wander > (tyres ? 0.64 : 0.56) && !sample.bridge && along <= 0.5 && site.free(position.x, position.z, 0.5) && site.firm(position.x, position.z) && !site.blocked(position.x, position.z, 0.5);
      if (!open || (last && last.distanceTo(position) < step * 0.5)) {
        if (!open) last = null;
        continue;
      }
      if (tyres) {
        halfTyre(solid, position, facing(toRoad) + (random() - 0.5) * 0.3, random() < 0.3 ? hue("#d9d6cc") : hue("#2b2c31"));
      } else {
        solid.box(position.x, position.y - 0.4, position.z, 0.16, 1.5, 0.16, { colour: wood, shade: mix(0.8, 1.1, random()) });
        if (last && last.distanceTo(position) < step * 1.7) {
          for (const up of [0.5, 0.92]) solid.tube([last.clone().add(v(0, up, 0)), position.clone().add(v(0, up + (random() - 0.5) * 0.08, 0))], [0.055, 0.055], 4, () => ({ colour: wood, shade: up > 0.6 ? 1.25 : 0.95 }));
        }
      }
      last = position;
    }
  }
}

function halfTyre(kit: Kit, at: Vector3, yaw: number, colour: Color): void {
  kit.at(at.x, at.y, at.z, yaw, () => {
    const arch = Array.from({ length: 6 }, (_, i) => v(Math.cos((i / 5) * Math.PI) * 0.33, Math.sin((i / 5) * Math.PI) * 0.4 - 0.02, 0));
    kit.tube(arch, arch.map(() => 0.12), 4, () => ({ colour }));
  });
}
