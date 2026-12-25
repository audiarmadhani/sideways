import { Quaternion, Vector3 } from "three";
import { type Barrier, PROPS, type PropSpawn, type ScatterItem, type ScatterKind } from "../level";
import { loft, type Solid } from "../loft";
import { clamp, mix, noise, seeded, smoothstep } from "../random";
import type { TrackDef } from "./definition";
import type { RiverCourse } from "./river";
import type { Terrain } from "./terrain";
import type { Track, TrackSample } from "./track";

/** The roadside of a rally stage: soft ground, and what little stands in the way of running wide. */

/** Metres past the road edge that the verge is modelled finely, before the coarse terrain takes over. */
export const VERGE = 3.4;
/** A car this far off a rally road is still on the stage, just losing time. */
const WIDE = 20;
const FENCE_GAP = 2.1;
/** Past its last straight piece a rail bends away from the road over this many samples. */
const FLARE = 6;
/** How much further out its tip stands, metres. */
const FLARE_OUT = 3;
const SIDES = [-1, 1] as const;

/** How far past the road edge a car still counts as being on the track. */
export function strayOf(def: TrackDef): number {
  return def.style === "rally" ? WIDE : def.runoff + 1.2;
}

/** The ground from the road edge outwards: distance from the edge and height above the road, for both the wheels and the eye. */
export function vergeProfile(track: Track, terrain: Terrain, s: TrackSample, side: -1 | 1): readonly { readonly out: number; readonly point: Vector3 }[] {
  if (s.bridge) return [0, 0.5, 1].map((k) => ({ out: 0, point: track.point(s, side * (s.halfWidth + track.def.runoff * k)) }));
  const far = track.point(s, side * (s.halfWidth + VERGE));
  // On the inside of a tight corner, or by another road, the terrain is already flat out there.
  const drop = clamp(terrain.heightAt(far.x, far.z) - far.y, -1.6, 0.9);
  return [0, 0.45, 1].map((k) => ({ out: k * VERGE, point: track.point(s, side * (s.halfWidth + k * VERGE), k === 0 ? 0 : mix(-0.05, drop - 0.03, k ** 1.6)) }));
}

/** A shallow ditch in one place, a low earth bank in the next: height to add to the ground this far from the road edge. */
export function roadsideRelief(x: number, z: number, distance: number, seed: number): number {
  const strip = smoothstep(3, 4.8, distance) * smoothstep(7.4, 5.6, distance);
  // Any steeper and a van that slides into it rolls over.
  return strip === 0 ? 0 : strip * mix(-0.35, 0.38, smoothstep(0.35, 0.65, noise(x / 17, z / 17, seed + 31)));
}

export function vergeSolid(track: Track, terrain: Terrain, side: -1 | 1): Solid {
  return loft(
    track.samples.map((s) => {
      const [edge, middle, outer] = vergeProfile(track, terrain, s, side).map((v) => v.point);
      if (!edge || !middle || !outer) throw new Error("A verge has three points");
      const below = (p: Vector3) => p.clone().setY(p.y - 1);
      return [below(edge), below(outer), outer, middle, edge];
    }),
    true,
  );
}

/** Rails on the bridges, and a few lengths of fence or wall where a corner hangs over a drop. */
export function rallyBarriers(track: Track, terrain: Terrain): Barrier[] {
  const out: Barrier[] = [];
  for (const side of SIDES) {
    let run: TrackSample[] = [];
    for (const s of track.samples) {
      if (s.bridge) run.push(s);
      else if (run.length > 0) {
        const [first, last] = [run[0]!.index, run.at(-1)!.index];
        const points = rail(track, terrain, first - 2, last + 2, side, (p) => track.point(p, side * (p.halfWidth + track.def.runoff)));
        out.push({ points, side, loop: false, bridge: points.map(() => true) });
        run = [];
      }
    }
  }
  for (const { sample, outer } of cornersOf(track)) {
    const beyond = track.point(sample, outer * (sample.halfWidth + 11));
    if (beyond.y - terrain.heightAt(beyond.x, beyond.z) < 1 || terrain.distanceToRoad(beyond.x, beyond.z) < 6) continue;
    const reach = Math.round(clamp(0.45 / Math.abs(sample.curvature), 5, 9));
    const along = Array.from({ length: reach * 2 + 1 }, (_, k) => track.at(sample.index - reach + k));
    if (along.some((s) => s.bridge || s.lift > 0)) continue;
    const points = rail(track, terrain, sample.index - reach, sample.index + reach, outer, (s) => {
      const p = track.point(s, outer * (s.halfWidth + FENCE_GAP));
      return p.setY(p.y - 0.12);
    });
    out.push({ points, side: outer, loop: false, bridge: points.map(() => false) });
  }
  return out;
}

/** A rail from one sample to another, with ends that a car slides along instead of running into. */
function rail(track: Track, terrain: Terrain, from: number, to: number, side: -1 | 1, foot: (s: TrackSample) => Vector3): Vector3[] {
  return Array.from({ length: to - from + 1 + FLARE * 2 }, (_, i) => {
    const index = from - FLARE + i;
    const s = track.at(index);
    const p = foot(s);
    const k = Math.max(from - index, index - to, 0) / FLARE;
    if (k === 0) return p;
    p.addScaledVector(s.right, side * FLARE_OUT * k ** 1.5);
    // Never lower than the road, or a car would climb over it.
    return p.setY(Math.max(p.y, terrain.heightAt(p.x, p.z)));
  });
}

/** Straw bales in a row on the outside of the corners that have nothing else there. */
export function rallyProps(track: Track, terrain: Terrain, barriers: readonly Barrier[]): PropSpawn[] {
  const { half } = PROPS.bale;
  const out: PropSpawn[] = [];
  const up = new Vector3(0, 1, 0);
  cornersOf(track).forEach(({ sample, outer }, i) => {
    if (Math.abs(sample.curvature) < 1 / 24 || i % 3 === 2) return;
    for (let k = -2; k <= 2; k++) {
      const s = track.at(sample.index + 2 + k);
      const lateral = outer * (s.halfWidth + 1.7);
      const p = track.point(s, lateral);
      if (s.bridge || barriers.some((b) => b.points.some((q) => q.distanceTo(p) < 3)) || terrain.distanceToRoad(p.x, p.z) < 1) continue;
      const rotation = new Quaternion().setFromAxisAngle(up, Math.atan2(-s.forward.z, s.forward.x) + (k % 2) * 0.12);
      const levels = k % 2 === 0 ? 2 : 1;
      for (let level = 0; level < levels; level++) out.push({ kind: "bale", position: p.clone().setY(p.y + half.y * (1 + level * 2) + 0.02), rotation });
    }
  });
  return out;
}

const WOODS: Partial<Record<TrackDef["theme"], { kinds: readonly ScatterKind[]; density: number; rocks: number; pitch: number }>> = {
  forest: { kinds: ["pine", "pine", "broadleaf"], density: 0.86, rocks: 0.05, pitch: 6 },
  savanna: { kinds: ["broadleaf", "broadleaf", "broadleaf", "broadleaf", "broadleaf", "baobab"], density: 0.2, rocks: 0.12, pitch: 8 },
};

/** Trees and rocks right up to the verge, thinner where cars run wide. */
export function rallyScatter(track: Track, terrain: Terrain, rivers: readonly RiverCourse[]): ScatterItem[] {
  const { def } = track;
  const wood = WOODS[def.theme];
  if (!wood) return [];
  const { kinds, density, rocks, pitch } = wood;
  const random = seeded(def.terrain.seed * 7 + 1);
  const out: ScatterItem[] = [];
  const width = (terrain.columns - 1) * terrain.cell;
  const depth = (terrain.rows - 1) * terrain.cell;
  const point = new Vector3();
  for (let z = pitch; z < depth - pitch; z += pitch) {
    for (let x = pitch; x < width - pitch; x += pitch) {
      point.set(terrain.originX + x + (random() - 0.5) * pitch * 0.85, 0, terrain.originZ + z + (random() - 0.5) * pitch * 0.85);
      const [roll, pick, size, turn] = [random(), random(), random(), random()];
      const d = terrain.distanceToRoad(point.x, point.z);
      if (d < 3 || d > 92 || terrain.normalAt(point.x, point.z).y < 0.72) continue;
      if (def.lakes?.some((l) => Math.hypot(point.x - l.x, point.z - l.z) < l.radius * 1.2)) continue;
      if (rivers.some((river) => river.keepsClear(point.x, point.z))) continue;
      point.y = terrain.heightAt(point.x, point.z);
      let share = density;
      if (d < 16) {
        const near = nearest(track, point);
        const wide = -Math.sign(near.curvature) * (point.clone().sub(near.position).dot(near.right)) > 0 && Math.abs(near.curvature) > 1 / 60;
        // The camera looks north, so trees just south of the road would stand in front of it.
        const clearance = 3 + 2.2 * noise(point.x / 9, point.z / 9, def.terrain.seed + 4) + (point.z > near.position.z ? 1.6 : 0) + (wide ? 2.5 : 0);
        if (d < clearance) continue;
        if (wide) share *= mix(0.3, 1, smoothstep(6, 16, d));
      }
      const clump = clamp((noise(point.x / 26, point.z / 26, def.terrain.seed + 3) - 0.18) * 2.4, 0, 1);
      if (roll < rocks * 0.5) {
        out.push({ kind: "rock", position: point.clone().setY(point.y - 0.25), yaw: turn * 6.28, scale: 0.6 + size * 1.5, variant: pick });
      } else if (roll < share * clump) {
        out.push({ kind: kinds[Math.floor(pick * kinds.length)] ?? "pine", position: point.clone(), yaw: turn * 6.28, scale: 0.8 + size * 0.65, variant: pick });
      }
    }
  }
  return out;
}

function nearest(track: Track, { x, z }: Vector3): TrackSample {
  let best = track.at(0);
  let least = Infinity;
  for (const s of track.samples) {
    const d = (s.position.x - x) ** 2 + (s.position.z - z) ** 2;
    if (d < least) [best, least] = [s, d];
  }
  return best;
}

/** The middle of every bend, and the side it throws cars to. */
function cornersOf(track: Track): { readonly sample: TrackSample; readonly outer: -1 | 1 }[] {
  const out: { sample: TrackSample; outer: -1 | 1 }[] = [];
  let bend: TrackSample[] = [];
  for (const s of track.samples) {
    const turning = Math.abs(s.curvature) > 1 / 45;
    const same = bend[0] && Math.sign(bend[0].curvature) === Math.sign(s.curvature);
    if (turning && (bend.length === 0 || same)) {
      bend.push(s);
      continue;
    }
    const middle = bend[Math.floor(bend.length / 2)];
    if (middle) out.push({ sample: middle, outer: middle.curvature > 0 ? -1 : 1 });
    bend = turning ? [s] : [];
  }
  return out;
}
