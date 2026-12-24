import { Color, Matrix4, Vector3 } from "three";
import { clamp, mix, noise, seeded, smoothstep } from "../../sim/random";
import { ARCH_MARGIN, archesOf } from "../../sim/track/stageFurniture";
import type { TrackSample } from "../../sim/track/track";
import { awning, campfire, CAR_ROOF, drawFurniture } from "./camp";
import { pennant, tape } from "./cloth";
import type { Party, Spectator } from "./crowd";
import { Kit, UP } from "./kit";
import { type Palette, pick, type Random } from "./look";
import { outfitFor } from "./outfit";
import { ARROW_LEFT_CELL, ARROW_RIGHT_CELL, BOARD_ASPECT, BOARD_COUNT, boardCell, CAUTION_CELL, CHEQUER_CELL, type Cell, kilometreCell, NOTE_ASPECT, picture, RALLY_CELL, SHEET_COUNT, sheetCell } from "./signs";
import { facing, type Site } from "./site";
import type { Lamp, Trackside } from "./trackside";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const hue = (hex: string) => new Color(hex);
const SIDES = [-1, 1] as const;
type Side = (typeof SIDES)[number];

const TIMBER = hue("#8a7050");
const MARSHAL = hue("#d0672a");
const JACKETS: Palette = ["#b04a3e", "#cba246", "#446f97", "#d8d3c5", "#43877b", "#b0607d", "#6c5b90", "#cc7539", "#2f3b55", "#8b9b4e", "#e2ddd1", "#4b4a4b", "#7f8fa0", "#8f5a3c"].map(hue);
/** Roughly how many people come to watch a stage. */
const TURNOUT = 1350;
/** People of one party stand within this many metres along the road, so they can be drawn or skipped together. */
const PARTY = { length: 14, size: 34 } as const;

/** How many people want to stand beside each cross-section of the road. */
interface Draw {
  readonly bend: readonly number[];
  readonly crest: readonly number[];
}

interface Stage {
  readonly site: Site;
  readonly random: Random;
  readonly dark: boolean;
  readonly solid: Kit;
  readonly signs: Kit;
  readonly people: Party[];
  readonly lamps: Lamp[];
  readonly fires: Vector3[];
}

/** Everything beside a rally stage: no walls, and nobody standing back. */
export function buildStageside(site: Site, dark: boolean): Trackside {
  const stage: Stage = { site, random: seeded(site.track.def.terrain.seed * 31 + 5), dark, solid: new Kit(), signs: new Kit(), people: [], lamps: [], fires: [] };
  const draw = attraction(site);
  arches(stage);
  camps(stage);
  notes(stage);
  marshals(stage, draw);
  for (const side of SIDES) {
    verge(stage, draw, side);
    banners(stage, draw, side);
  }
  return stage;
}

/* Where people want to be ---------------------------------------------------------------------------- */

function attraction({ track }: Site): Draw {
  const { samples, spacing } = track;
  const height = (i: number) => track.at(i).position.y;
  const sharp = samples.map((s) => smoothstep(1 / 60, 1 / 30, Math.abs(s.curvature)));
  const steep = samples.map((_, i) => smoothstep(0.006, 0.014, (2 * height(i) - height(i - 5) - height(i + 5)) / (5 * spacing) ** 2));
  // Draws people from a little way up and down the road, too.
  const spread = (values: readonly number[]) => values.map((_, i) => {
    let most = 0;
    for (let k = -9; k <= 9; k++) most = Math.max(most, (values[(i + k + values.length) % values.length] ?? 0) * (1 - Math.abs(k) / 10));
    return most;
  });
  return { bend: spread(sharp), crest: spread(steep) };
}

/** People per metre on one side of the road. */
function density({ site: { track } }: Stage, { bend, crest }: Draw, { index, s, curvature }: TrackSample, side: Side): number {
  const toStart = Math.min(s, track.length - s);
  const outside = curvature * side <= 0;
  const group = noise(s / 15, side * 7 + 30, 517) > 0.64 ? 0.9 : 0.06;
  return Math.max((bend[index] ?? 0) ** 1.4 * (outside ? 5 : 3.2), (crest[index] ?? 0) ** 1.4 * 4, smoothstep(55, 20, toStart) * 1.6, group);
}

/* The crowd ------------------------------------------------------------------------------------------ */

function verge(stage: Stage, draw: Draw, side: Side): void {
  const { site, random, people } = stage;
  const { track } = site;
  const wanted = track.samples.map((sample) => density(stage, draw, sample, side) * track.spacing);
  const scale = Math.min(1, TURNOUT / 2 / wanted.reduce((sum, w) => sum + w, 0));
  let party: Spectator[] = [];
  let began = 0;
  const close = () => {
    if (party.length > 0) people.push({ people: party, stand: null });
    party = [];
  };
  const recent: Vector3[] = [];
  for (const sample of track.samples) {
    if (party.length === 0) began = sample.s;
    if (sample.s - began > PARTY.length || party.length > PARTY.size) {
      close();
      began = sample.s;
    }
    const start = Math.min(sample.s, track.length - sample.s) < 45;
    const count = Math.floor((wanted[sample.index] ?? 0) * scale + random());
    for (let i = 0; i < count; i++) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const sitting = random() < 0.1;
        const back = sitting ? mix(4.6, 7, random()) : (start ? 1.4 : 0.3) + random() ** 1.5 * 3.1;
        const person = stand(stage, sample, side, back, { sitting, bold: !start && random() < 0.65, recent });
        if (!person) continue;
        party.push(person);
        recent.push(person.position);
        if (recent.length > 60) recent.shift();
        if (!sitting && back > 1.5 && random() < 0.07) party.push(child(person, random));
        break;
      }
    }
  }
  close();
}

interface Place {
  readonly sitting: boolean;
  /** Comes out onto the road to look. */
  readonly bold: boolean;
  /** People already there. */
  readonly recent: readonly Vector3[];
}

/** Someone beside the road, `back` metres from its edge, or null if there is no room to stand or no way to get clear. */
function stand({ site, random }: Stage, sample: TrackSample, side: Side, back: number, { sitting, bold, recent }: Place): Spectator | null {
  const { track, theme } = site;
  if ([-2, 0, 2].some((k) => track.at(sample.index + k).bridge)) return null;
  const out = sample.right.clone().multiplyScalar(side).setY(0).normalize();
  const slide = (random() - 0.5) * track.spacing;
  const at = (metres: number) => {
    const p = track.point(sample, side * (sample.halfWidth + metres)).addScaledVector(sample.forward, slide);
    return p.setY(site.footing(p.x, p.z, sample));
  };
  const position = at(back);
  if (!roomFor(site, position) || site.terrain.distanceToRoad(position.x, position.z) < back - 1.3) return null;
  if (recent.some((p) => p.distanceToSquared(position) < 0.27)) return null;

  // Those at the back fall back as well, but less, so that nobody runs into anybody.
  const wish = Math.max(0.5, 1.8 + back * 0.55 + random() * 0.6 - back);
  let refuge = 0;
  for (let last = position; refuge < wish; refuge += 0.4) {
    const next = at(back + refuge + 0.4);
    if (!roomFor(site, next) || Math.abs(next.y - last.y) > 0.5 || site.terrain.distanceToRoad(next.x, next.z) < 1) break;
    last = next;
    site.tread(next.x, next.z);
  }
  if (back + refuge < 1.7) return null;
  site.tread(position.x, position.z);

  const wanted = sitting ? 0 : Math.max(0, bold && back < 1.5 ? back + random() * 0.7 : Math.min(back - 0.15, random() * 0.7));
  const peek = roomFor(site, at(back - wanted)) ? wanted : 0;
  return {
    position, yaw: facing(out.clone().negate()) + (random() - 0.5) * (sitting ? 0.9 : 0.6), shirt: pick(JACKETS, random), safe: false,
    verge: { sample, side, peek, refuge: sitting ? 0 : refuge },
    ...outfitFor(theme, random), ...(sitting ? { seat: "ground", hold: "nothing" } : {}),
  };
}

const roomFor = (site: Site, p: Vector3) => !site.blocked(p.x, p.z, 0.35) && site.aboveWater(p.x, p.z, p.y) > 0.25;

/** Rides on the shoulders of `carrier`, who comes just before in the party. */
const child = (carrier: Spectator, random: Random): Spectator => ({
  position: carrier.position, yaw: carrier.yaw, shirt: pick(JACKETS, random), safe: false, seat: "ledge", size: 0.6, carried: true, hat: random() < 0.5 ? "woolly" : "none", hold: "nothing",
});

/** In orange with a flag, before every crest and every other corner. */
function marshals(stage: Stage, { bend, crest }: Draw): void {
  const { track } = stage.site;
  let last = -99;
  for (const { index, curvature } of track.samples) {
    const jump = (crest[index] ?? 0) > 0.95;
    if ((!jump && (bend[index] ?? 0) < 0.98) || index - last < (jump ? 14 : 32)) continue;
    last = index;
    const side = curvature > 0 ? -1 : 1;
    for (const before of [8, 6, 10, 4]) {
      const person = stand(stage, track.at(index - before), side, 1.1, { sitting: false, bold: false, recent: [] });
      if (!person) continue;
      stage.people.push({ people: [{ ...person, shirt: MARSHAL, hat: "cap", hold: "marshal" }], stand: null });
      stage.site.claim(person.position.x, person.position.z, 0.6);
      break;
    }
  }
}

/** Someone away from the road who only moves if a car comes their way. */
function visitor({ site, random }: Stage, x: number, z: number, towards: Vector3, seat?: "ground"): Spectator | null {
  const position = site.ground(x, z);
  if (!roomFor(site, position)) return null;
  const { sample, lateral } = site.track.locate(position);
  if (Math.abs(lateral) < sample.halfWidth + 3) return null;
  return {
    position, yaw: facing(v(towards.x - x, 0, towards.z - z)) + (random() - 0.5) * 0.4, shirt: pick(JACKETS, random), safe: false,
    verge: { sample, side: lateral < 0 ? -1 : 1, peek: 0, refuge: 0 }, ...outfitFor(site.theme, random), hold: "nothing", ...(seat ? { seat } : {}),
  };
}

/* Over the road -------------------------------------------------------------------------------------- */

const ARCH = { clearance: 6.2, tall: 1.15 } as const;

/** Cloth banners between two timber masts. The first one is the start and finish. */
function arches({ site, solid, signs, lamps, random }: Stage): void {
  const { track } = site;
  archesOf(track).forEach((line, i) => {
    const across = line.right.clone().setY(0).normalize();
    const back = across.clone().cross(UP).normalize();
    const frame = new Matrix4().makeBasis(across, UP, back).setPosition(line.position);
    const reach = line.halfWidth + ARCH_MARGIN;
    const { clearance: bottom, tall } = ARCH;
    solid.within(frame, () => {
      for (const side of SIDES) {
        const p = track.point(line, side * reach);
        const foot = site.terrain.heightAt(p.x, p.z) - line.position.y - 0.4;
        solid.post(side * reach, foot, 0, bottom + tall + 0.35 - foot, 0.15, 0.11, 7, { colour: TIMBER });
        for (const z of [-1.5, 1.5]) solid.tube([v(side * reach, bottom + tall, 0), v(side * (reach + 1.1), foot + 0.4, z)], [0.018, 0.018], 3, () => ({ colour: TIMBER, shade: 1.3 }));
        solid.box(side * (reach - 0.9), bottom - 0.1, 0, 0.6, 0.1, 0.4, { colour: hue("#fff1d0"), glow: 4 });
        pennant(solid, v(side * reach, bottom + tall + 0.2, 0), 1.7, pick(JACKETS, random));
      }
      for (const y of [bottom, bottom + tall]) solid.tube([v(-reach, y, 0), v(reach, y, 0)], [0.045, 0.045], 5, () => ({ colour: TIMBER, shade: 0.9 }));
    });
    signs.within(frame, () => {
      const cells: readonly Cell[] = i === 0 ? [RALLY_CELL] : [boardCell(i * 3), boardCell(i * 3 + 4)];
      const width = (reach * 2 - 0.4) / cells.length;
      for (const way of [1, -1]) {
        cells.forEach((cell, k) => picture(signs, v(-way * (reach - 0.2 - k * width), bottom + 0.05, way * 0.06), v(way * width, 0, 0), v(0, tall - 0.1, 0), cell));
      }
      // Seen from above, the start shows a chequered band.
      if (i === 0) picture(signs, v(-reach, bottom + tall + 0.06, 0.45), v(reach * 2, 0, 0), v(0, 0, -0.9), CHEQUER_CELL);
    });
    for (const side of SIDES) lamps.push({ head: track.point(line, side * (reach - 0.9), bottom - 0.2), target: track.point(line, side * line.halfWidth * 0.55), radius: 8.5 });
  });
}

/* Along the road -------------------------------------------------------------------------------------- */

/** Boards painted by hand: arrows before the corners, warnings before the crests, and the distance. */
function notes(stage: Stage): void {
  const { site, solid, signs } = stage;
  const { track } = site;
  const board = (sample: TrackSample, side: Side, cell: Cell) => {
    if (sample.bridge) return;
    const out = sample.right.clone().multiplyScalar(side).setY(0).normalize();
    const p = track.point(sample, side * (sample.halfWidth + 1.5));
    p.y = site.footing(p.x, p.z, sample);
    if (!roomFor(site, p)) return;
    site.claim(p.x, p.z, 0.75);
    // Turned towards the drivers rather than straight across the road
    const look = sample.forward.clone().setY(0).normalize().negate().addScaledVector(out, -0.35).normalize();
    const [height, lift] = [0.95, 0.85];
    const width = height * NOTE_ASPECT;
    const frame = new Matrix4().makeRotationY(facing(look)).setPosition(p);
    solid.within(frame, () => {
      for (const x of [-0.36, 0.36]) solid.box(x * width, -0.5, 0.05, 0.07, lift + height + 0.6, 0.05, { colour: TIMBER, shade: 0.8 });
      solid.box(0, lift, 0.01, width + 0.08, height, 0.03, { colour: TIMBER });
    });
    signs.within(frame, () => picture(signs, v(width / 2, lift + 0.03, -0.012), v(-width, 0, 0), v(0, height - 0.06, 0), cell));
  };

  const { samples, spacing, length } = track;
  for (let s = 200, n = 0; s < length - 40; s += 200) board(track.atDistance(s), 1, kilometreCell(n++));
  let quiet = 0;
  for (const { index } of samples) {
    if (quiet-- > 0) continue;
    const ahead = track.at(index + 14);
    if (Math.abs(ahead.curvature) > 1 / 45 && Math.abs(track.at(index).curvature) < 1 / 80) {
      board(track.at(index), ahead.curvature > 0 ? -1 : 1, ahead.curvature > 0 ? ARROW_RIGHT_CELL : ARROW_LEFT_CELL);
      quiet = 16;
      continue;
    }
    const height = (i: number) => track.at(index + i).position.y;
    if ((2 * height(18) - height(13) - height(23)) / (5 * spacing) ** 2 < 0.011) continue;
    board(track.at(index), -1, CAUTION_CELL);
    quiet = 24;
  }
}

/** Tape and cloth between stakes behind the people at the corners. */
function banners({ site, solid, signs, random }: Stage, { bend, crest }: Draw, side: Side): void {
  const { track } = site;
  const behind = 5.4;
  let last: Vector3 | null = null;
  let brand = side > 0 ? 0 : 5;
  for (const sample of track.samples) {
    if (sample.index % 2 === 1) continue;
    const busy = Math.max(bend[sample.index] ?? 0, crest[sample.index] ?? 0) > 0.45 && sample.curvature * side <= 0.002 && !sample.bridge;
    const p = track.point(sample, side * (sample.halfWidth + behind));
    p.y = site.terrain.heightAt(p.x, p.z);
    if (!busy || !roomFor(site, p) || Math.abs(p.y - sample.position.y) > 2.2 || site.terrain.distanceToRoad(p.x, p.z) < behind - 1.4) {
      last = null;
      continue;
    }
    const step = last ? last.distanceTo(p) : 0;
    solid.post(p.x, p.y - 0.3, p.z, 1.45, 0.035, 0.03, 4, { colour: TIMBER });
    const toRoad = sample.right.clone().multiplyScalar(-side).setY(0).normalize();
    // The main camera looks north and would see the backs of those on the near side.
    if (last && step > 3 && step < 7 && toRoad.z > -0.3 && random() < 0.4 && Math.abs(last.y - p.y) < 0.5) {
      const [left, right] = side > 0 ? [last, p] : [p, last];
      const cell = random() < 0.3 ? sheetCell(brand++ % SHEET_COUNT) : boardCell(brand++ % BOARD_COUNT);
      const along = right.clone().sub(left);
      const height = Math.min(0.95, along.length() / BOARD_ASPECT);
      picture(signs, right.clone().add(v(0, 0.16, 0)), along.negate(), v(0, height, 0), cell);
    } else if (last && step < 9) tape(solid, last.clone().add(v(0, 0.95, 0)), p.clone().add(v(0, 0.95, 0)));
    last = p;
  }
}

/* Camps ------------------------------------------------------------------------------------------------ */

function camps(stage: Stage): void {
  const { site, solid, random, dark, people, lamps, fires } = stage;
  const { track, level } = site;
  const gather = (group: readonly (Spectator | null)[]) => {
    const present = group.flatMap((p) => (p ? [p] : []));
    if (present.length > 0) people.push({ people: present, stand: null });
  };
  for (const { kind, position: p, yaw, variant } of level.scatter) {
    switch (kind) {
      case "car":
      case "van":
      case "camper":
      case "tent":
      case "logs":
      case "hut":
      case "mound":
        solid.whole(() => solid.at(p.x, p.y, p.z, yaw, () => drawFurniture(solid, kind, variant)));
        break;
      default:
        continue;
    }
    const { sample, lateral } = track.locate(p);
    const place = new Matrix4().makeRotationY(yaw).setPosition(p);
    const toRoad = sample.position.clone().sub(p).setY(0).normalize();
    if (kind === "car" && variant < 0.42) {
      // Two or three on the edge of the roof, on the side that faces the road
      const nose = v(Math.cos(yaw), 0, -Math.sin(yaw));
      const door = v(Math.sin(yaw), 0, Math.cos(yaw));
      const [f, d] = [toRoad.dot(nose), toRoad.dot(door)];
      const [edge, row, reach, turn] = Math.abs(f) > Math.abs(d) ? [nose, door, f > 0 ? 0.28 : -0.95, nose.clone().multiplyScalar(Math.sign(f))] : [door, nose, Math.sign(d) * 0.55, door.clone().multiplyScalar(Math.sign(d))];
      const middle = edge === door ? -0.45 : 0;
      const spots = edge === door ? [-0.55, 0.02, 0.6] : [-0.3, 0.3];
      const seat: Spectator[] = spots.map((k) => ({
        position: p.clone().addScaledVector(edge, reach).addScaledVector(row, k + middle).setY(p.y + CAR_ROOF), yaw: facing(turn) + (random() - 0.5) * 0.3, shirt: pick(JACKETS, random),
        safe: true, seat: "ledge", hold: "nothing", ...outfitFor(site.theme, random),
      }));
      people.push({ people: seat, stand: null });
    }
    if (kind === "tent") {
      const fire = v(3.1, 0, 0).applyMatrix4(place);
      fire.y = site.terrain.heightAt(fire.x, fire.z);
      if (site.terrain.distanceToRoad(fire.x, fire.z) > 6 && site.aboveWater(fire.x, fire.z, fire.y) > 0.4 && !site.blocked(fire.x, fire.z, 1)) {
        solid.at(fire.x, fire.y, fire.z, 0, () => campfire(solid, dark, random));
        fires.push(fire);
        if (dark) lamps.push({ head: fire.clone().add(v(0, 0.7, 0)), target: fire, radius: 6.5 });
        const turn = random() * 6;
        gather(Array.from({ length: 5 }, (_, i) => {
          const a = turn + i * 1.15;
          return visitor(stage, fire.x + Math.cos(a) * 1.7, fire.z + Math.sin(a) * 1.7, fire, i % 3 === 2 ? undefined : "ground");
        }));
        site.claim(fire.x, fire.z, 0.7);
      }
    }
    const service = (kind === "van" || kind === "camper") && track.length - sample.s < 78;
    if (service) {
      const at = p.clone().addScaledVector(sample.forward, 3.8);
      if (roomFor(site, at) && !site.blocked(at.x, at.z, 1.9)) {
        at.y = site.terrain.heightAt(at.x, at.z);
        solid.whole(() => solid.at(at.x, at.y, at.z, facing(toRoad), () => awning(solid, pick([hue("#a8493c"), hue("#46698a"), hue("#54765a"), hue("#b98a42")], random))));
        if (dark) lamps.push({ head: at.clone().add(v(0, 2.2, 0)), target: at.clone(), radius: 6 });
        gather([[-0.9, -0.6], [0.4, -0.9], [0.9, 1.9]].map(([a = 0, b = 0]) => visitor(stage, at.x + a, at.z + b, at)));
        site.claim(at.x, at.z, 1.7);
      }
    } else if (kind === "hut") {
      gather([0, 1, 2].map((i) => visitor(stage, p.x + Math.cos(i * 1.1 + variant * 6) * clamp(2.9 + i * 0.3, 0, 4), p.z + Math.sin(i * 1.1 + variant * 6) * 3, sample.position)));
    } else if (kind === "van" && Math.abs(lateral) < 24) {
      gather([-1, 0.2].map((k) => visitor(stage, p.x + toRoad.x * 3 + k, p.z + toRoad.z * 3 - k, sample.position)));
    }
  }
}
