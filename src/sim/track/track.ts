import { Vector3 } from "three";
import { clamp, mix } from "../random";
import type { SurfaceName } from "../surfaces";
import type { TrackDef } from "./definition";

/** One cross-section of the road. Samples are evenly spaced around the lap. */
export interface TrackSample {
  readonly index: number;
  /** Distance from the start line, metres. */
  readonly s: number;
  /** Centre of the road surface, ramps included. */
  readonly position: Vector3;
  /** Direction of travel. */
  readonly forward: Vector3;
  /** Points to the right-hand edge, leaning with the banking. */
  readonly right: Vector3;
  readonly up: Vector3;
  readonly halfWidth: number;
  /** 1 / corner radius. Positive turns right, negative turns left. */
  readonly curvature: number;
  readonly bridge: boolean;
  readonly surface: SurfaceName;
  /** Height added here by a ramp. */
  readonly lift: number;
}

export interface TrackPosition {
  readonly index: number;
  readonly s: number;
  /** Metres right of the centre line. */
  readonly lateral: number;
  /** Metres above the road surface. */
  readonly height: number;
  readonly sample: TrackSample;
}

export interface Pose {
  readonly position: Vector3;
  /** Rotation around +Y; 0 faces -Z. */
  readonly heading: number;
}

const SPACING = 2;
/** Every so many samples get a first look when a point can be anywhere. */
const GLANCE = 16;
const MAX_BANK = 0.07;
/** Road this far above a quay stands on legs, because the quay itself is flat. */
const OFF_THE_QUAY = 0.35;

export class Track {
  readonly samples: readonly TrackSample[];
  readonly length: number;
  readonly spacing: number;
  /** The furthest any sample is from the next one, as `locate` measures it. */
  private readonly stride: number;

  constructor(readonly def: TrackDef) {
    const { samples, length } = sampleTrack(def);
    this.samples = samples;
    this.length = length;
    this.spacing = length / samples.length;
    this.stride = Math.sqrt(Math.max(...samples.map(({ position }, i) => gapSquared(position, this.at(i + 1).position))));
  }

  at(index: number): TrackSample {
    const n = this.samples.length;
    const sample = this.samples[((index % n) + n) % n];
    if (!sample) throw new Error("Track has no samples");
    return sample;
  }

  /** The cross-section nearest to distance `s` along the lap. Wraps around. */
  atDistance(s: number): TrackSample {
    return this.at(Math.round(s / this.spacing));
  }

  /**
   * Where a point sits on the track. Pass the last known index as `near` to follow a car: the
   * search then stays close by, so a road passing overhead can't steal it.
   */
  locate(point: Vector3, near?: number): TrackPosition {
    const reach = near === undefined ? Math.ceil(this.samples.length / 2) : 24;
    const from = near ?? 0;
    let best = this.at(from);
    let bestScore = Infinity;
    // The answer is at least this close. Knowing that, most of the lap can be skipped: a car asks this for every wheel in every step.
    let bound = gapSquared(point, best.position);
    if (near === undefined) for (let i = GLANCE; i < this.samples.length; i += GLANCE) bound = Math.min(bound, gapSquared(point, this.at(i).position));
    bound = Math.sqrt(bound);
    for (let i = from - reach; i <= from + reach; ) {
      const sample = this.at(i);
      const score = gapSquared(point, sample.position);
      if (score < bestScore) {
        bestScore = score;
        best = sample;
      }
      i += Math.max(1, Math.floor((Math.sqrt(score) - bound) / this.stride));
    }
    const offset = point.clone().sub(best.position);
    const ahead = clamp(offset.dot(best.forward), -this.spacing, this.spacing);
    return {
      index: best.index,
      s: (best.s + ahead + this.length) % this.length,
      lateral: offset.dot(best.right),
      height: offset.dot(best.up),
      sample: best,
    };
  }

  /** A point on the road surface, `lateral` metres right of centre and `above` metres up. */
  point(sample: TrackSample, lateral: number, above = 0): Vector3 {
    return sample.position.clone().addScaledVector(sample.right, lateral).addScaledVector(sample.up, above);
  }

  /** A car-sized pose on the road, facing the direction of travel. */
  pose(s: number, lateral = 0, above = 0.75): Pose {
    const sample = this.atDistance(s);
    return { position: this.point(sample, lateral, above), heading: Math.atan2(-sample.forward.x, -sample.forward.z) };
  }

  /** Staggered two-wide starting grid. Slot 0 is pole. */
  gridSlot(slot: number): Pose {
    const quarter = this.at(0).halfWidth * 0.42;
    return this.pose(-6 - slot * 5.4, slot % 2 === 0 ? -quarter : quarter);
  }
}

/** Height counts for more, so that a road passing overhead is further away than it looks. */
function gapSquared(a: Vector3, b: Vector3): number {
  const dy = (a.y - b.y) * 1.5;
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2 + dy * dy;
}

/** A stretch of centre line, straight or curved, that knows its own length. */
interface Stretch {
  readonly length: number;
  at(distance: number): { x: number; z: number };
}

/** Rounds off every corner of the layout and reports how far along the lap each point ended up. */
function centreLine(def: TrackDef): { stretches: Stretch[]; length: number; stations: number[] } {
  const { points } = def;
  const n = points.length;
  const point = (i: number) => {
    const p = points[(i + n) % n];
    if (!p) throw new Error("A track needs points");
    return p;
  };
  const isBend = (i: number) => {
    const [a, b, c] = [point(i - 1), point(i), point(i + 1)];
    return Math.abs((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)) > 0.01;
  };
  const corners = points.map((p, i) => {
    const before = point(i - 1);
    const after = point(i + 1);
    const inLength = Math.hypot(p.x - before.x, p.z - before.z);
    const outLength = Math.hypot(after.x - p.x, after.z - p.z);
    const from = { x: (p.x - before.x) / inLength, z: (p.z - before.z) / inLength };
    const to = { x: (after.x - p.x) / outLength, z: (after.z - p.z) / outLength };
    const turn = Math.atan2(from.x * to.z - from.z * to.x, from.x * to.x + from.z * to.z);
    const wanted = p.radius ?? def.radius;
    // Two corners share the straight between them. A point on a straight only sets the height there.
    const room = Math.min(isBend(i - 1) ? inLength / 2 : inLength, isBend(i + 1) ? outLength / 2 : outLength);
    const cut = isBend(i) ? Math.min(wanted * Math.tan(Math.abs(turn) / 2), room) : 0;
    const radius = cut === 0 ? 0 : cut / Math.tan(Math.abs(turn) / 2);
    return { p, from, to, turn, cut, radius };
  });

  const stretches: Stretch[] = [];
  const stations: number[] = [];
  let length = 0;
  const push = (stretch: Stretch) => {
    stretches.push(stretch);
    length += stretch.length;
  };
  corners.forEach((corner, i) => {
    const next = corners[(i + 1) % n];
    if (!next) return;
    if (i === 0) stations.push(0);
    const start = { x: corner.p.x + corner.to.x * corner.cut, z: corner.p.z + corner.to.z * corner.cut };
    const straight = Math.hypot(next.p.x - corner.p.x, next.p.z - corner.p.z) - corner.cut - next.cut;
    push({ length: straight, at: (d) => ({ x: start.x + corner.to.x * d, z: start.z + corner.to.z * d }) });
    const arc = next.radius * Math.abs(next.turn);
    if (i < n - 1) stations.push(length + arc / 2);
    if (arc === 0) return;
    const entry = { x: next.p.x - next.from.x * next.cut, z: next.p.z - next.from.z * next.cut };
    const side = Math.sign(next.turn);
    const centre = { x: entry.x - next.from.z * side * next.radius, z: entry.z + next.from.x * side * next.radius };
    push({
      length: arc,
      at: (d) => {
        const a = (d / next.radius) * side;
        const rx = entry.x - centre.x;
        const rz = entry.z - centre.z;
        return { x: centre.x + rx * Math.cos(a) - rz * Math.sin(a), z: centre.z + rx * Math.sin(a) + rz * Math.cos(a) };
      },
    });
  });
  if ((corners[0]?.cut ?? 0) > 0) throw new Error(`${def.id}: the start line must be in the middle of a straight`);
  return { stretches, length, stations };
}

function sampleTrack(def: TrackDef): { samples: TrackSample[]; length: number } {
  const { points } = def;
  const { stretches, length, stations } = centreLine(def);
  const count = Math.round(length / SPACING);
  const flat: { x: number; z: number }[] = [];
  const heights: number[] = [];
  const halfWidths: number[] = [];
  const bridges: boolean[] = [];
  const surfaces: SurfaceName[] = [];
  let stretch = 0;
  let begun = 0;
  let leg = 0;
  for (let i = 0; i < count; i++) {
    const s = (i / count) * length;
    while (stretch < stretches.length - 1 && s >= begun + (stretches[stretch]?.length ?? 0)) begun += stretches[stretch++]?.length ?? 0;
    while (leg < points.length - 1 && s >= (stations[leg + 1] ?? length)) leg++;
    const here = stretches[stretch];
    const from = points[leg];
    const to = points[(leg + 1) % points.length];
    if (!here || !from || !to) throw new Error("Track sampling ran off the end");
    flat.push(here.at(s - begun));
    const a = stations[leg] ?? 0;
    const k = clamp((s - a) / ((stations[leg + 1] ?? length) - a), 0, 1);
    heights.push(mix(from.y, to.y, k));
    halfWidths.push(mix(from.width ?? def.width, to.width ?? def.width, k) / 2);
    bridges.push(from.bridge ?? false);
    surfaces.push(from.surface ?? def.road);
  }
  const smoothX = blur(flat.map((p) => p.x), 1);
  const smoothZ = blur(flat.map((p) => p.z), 1);
  // Short enough for a sharp change of grade to be a crest that lifts the car.
  const smoothY = blur(blur(heights, 4), 3);
  const quay = def.terrain.edge === "quay" ? Math.min(...smoothY) + OFF_THE_QUAY : Infinity;
  const positions = flat.map((_, i) => new Vector3(smoothX[i], smoothY[i], smoothZ[i]));

  const wrap = (i: number) => (i + count) % count;
  const get = (i: number) => positions[wrap(i)] ?? new Vector3();
  const forwards = positions.map((_, i) => get(i + 1).clone().sub(get(i - 1)).normalize());
  const bend = forwards.map((_, i) => {
    const a = forwards[wrap(i - 2)] ?? new Vector3();
    const b = forwards[wrap(i + 2)] ?? new Vector3();
    const turn = Math.atan2(b.z * a.x - b.x * a.z, a.x * b.x + a.z * b.z);
    return turn / (4 * (length / count));
  });
  const curvatures = blur(bend, 3);
  const banks = blur(curvatures.map((k) => clamp(k * 1.2, -MAX_BANK, MAX_BANK)), 7);

  const samples = positions.map((position, index): TrackSample => {
    const forward = forwards[index] ?? new Vector3(0, 0, -1);
    const bank = banks[index] ?? 0;
    const flat = new Vector3(-forward.z, 0, forward.x).normalize();
    const right = flat.multiplyScalar(Math.cos(bank)).add(new Vector3(0, -Math.sin(bank), 0));
    const up = right.clone().cross(forward).normalize();
    const s = (index / count) * length;
    const lift = rampHeight(def, s, length);
    return {
      index, s, forward, right, up, lift,
      position: position.clone().setY(position.y + lift),
      halfWidth: halfWidths[index] ?? def.width / 2,
      curvature: curvatures[index] ?? 0,
      bridge: (bridges[index] ?? false) || position.y > quay,
      surface: surfaces[index] ?? def.road,
    };
  });
  return { samples, length };
}

function rampHeight(def: TrackDef, s: number, length: number): number {
  let lift = 0;
  for (const { at, height, length: run, fall = 0 } of def.ramps ?? []) {
    const before = (((at * length - s) % length) + length) % length;
    const after = length - before;
    if (before <= run) lift = Math.max(lift, height * (1 - before / run) ** 1.5);
    else if (after < fall) lift = Math.max(lift, height * (1 - after / fall) ** 1.2);
  }
  return lift;
}

/** Averages each value with `reach` neighbours on both sides, wrapping around. */
export function blur(values: readonly number[], reach: number): number[] {
  const n = values.length;
  return values.map((_, i) => {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) sum += values[(i + k + n) % n] ?? 0;
    return sum / (reach * 2 + 1);
  });
}
