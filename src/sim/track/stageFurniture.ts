import { Vector3 } from "three";
import { type FurnitureKind, SCATTER_SHAPES, type ScatterItem } from "../level";
import { mix, seeded } from "../random";
import type { RiverCourse } from "./river";
import type { Terrain } from "./terrain";
import type { Track, TrackSample } from "./track";

/** Metres between the road edge and the foot of an arch over the road. */
export const ARCH_MARGIN = 1.9;
/** Metres of open ground kept beside the road, so a car that slides wide has room. */
const MARGIN = 6.5;

/** Where banners span the road: the start line first, then two more on straights. */
export function archesOf(track: Track): TrackSample[] {
  const straight = (s: TrackSample) => !s.bridge && [-8, -4, 0, 4, 8].every((k) => Math.abs(track.at(s.index + k).curvature) < 0.008);
  const others = [0.36, 0.69].flatMap((part) => {
    const middle = Math.round(part * track.samples.length);
    for (let k = 0; k < 40; k++) for (const i of [middle + k, middle - k]) if (straight(track.at(i))) return [track.at(i)];
    return [];
  });
  return [track.at(0), ...others];
}

/** Adds what the spectators and the teams brought to a rally stage, and clears the trees that stood there. */
export function furnish(track: Track, terrain: Terrain, rivers: readonly RiverCourse[], trees: readonly ScatterItem[]): readonly ScatterItem[] {
  const { def } = track;
  const random = seeded(def.terrain.seed * 13 + 2);
  const out: ScatterItem[] = [];

  const place = (kind: FurnitureKind, sample: TrackSample, side: -1 | 1, away: number, yaw: number): boolean => {
    const radius = reachOf(kind);
    const p = track.point(sample, side * (sample.halfWidth + away));
    const y = terrain.heightAt(p.x, p.z);
    if (terrain.distanceToRoad(p.x, p.z) - radius * 0.8 < MARGIN - 1.5 || terrain.normalAt(p.x, p.z).y < 0.965) return false;
    // The four corners at about the same height, or it would hang in the air.
    if ([[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([a = 0, b = 0]) => Math.abs(terrain.heightAt(p.x + a * radius * 0.7, p.z + b * radius * 0.7) - y) > 0.65)) return false;
    if (def.seaLevel !== undefined && y < def.seaLevel + 0.6) return false;
    if (def.lakes?.some((l) => Math.hypot(p.x - l.x, p.z - l.z) < l.radius * 1.3 + radius)) return false;
    if (rivers.some((r) => (r.locate(p.x, p.z)?.outside ?? Infinity) < radius + 1.5)) return false;
    if (out.some((o) => Math.hypot(o.position.x - p.x, o.position.z - p.z) < radius + reachOf(o.kind) + 0.3)) return false;
    out.push({ kind, position: new Vector3(p.x, y - 0.04, p.z), yaw, scale: 1, variant: random() });
    return true;
  };
  const alongRoad = (s: TrackSample) => Math.atan2(-s.forward.z, s.forward.x);

  for (const arch of archesOf(track)) {
    for (const side of [-1, 1] as const) {
      const p = track.point(arch, side * (arch.halfWidth + ARCH_MARGIN));
      out.push({ kind: "post", position: p.setY(terrain.heightAt(p.x, p.z) - 0.2), yaw: 0, scale: 1, variant: 0 });
    }
  }

  // The service park: a row of vans beside the run-up to the start, on whichever side has room.
  const roomOn = (side: -1 | 1) => [-14, -26, -38, -50, -62].filter((s) => {
    const at = track.atDistance(s);
    const p = track.point(at, side * (at.halfWidth + 11));
    return terrain.distanceToRoad(p.x, p.z) > 9 && terrain.normalAt(p.x, p.z).y > 0.965;
  }).length;
  const park = roomOn(1) >= roomOn(-1) ? 1 : -1;
  for (let i = 0; i < 8; i++) {
    const at = track.atDistance(-12 - i * 7.6);
    place(i % 3 === 1 ? "camper" : "van", at, park, 10.5 + (i % 2) * 0.6, alongRoad(at) + Math.PI / 2 + (random() - 0.5) * 0.12);
  }

  // Parked cars and tents near the corners, where people walk in from.
  const camps: FurnitureKind[][] = [["car", "car", "tent", "van"], ["car", "camper", "tent", "car", "tent"], ["car", "car", "car"], ["van", "tent", "car", "car"]];
  const settle = (middle: number, side: -1 | 1, kinds: readonly FurnitureKind[], near: number) => {
    const turn = random() < 0.5 ? 0 : Math.PI / 2;
    kinds.forEach((kind, i) => {
      for (let attempt = 0; attempt < 7; attempt++) {
        const at = track.at(middle + Math.round((i - kinds.length / 2) * 2.4 + (random() - 0.5) * (3 + attempt * 2)));
        if (place(kind, at, side, near + random() * (3 + attempt * 2), alongRoad(at) + turn + (random() - 0.5) * 0.4)) return;
      }
    });
  };
  let last = -99;
  let camp = 0;
  for (const s of track.samples) {
    const bend = Math.abs(s.curvature);
    if (bend < 1 / 42 || s.index - last < 14 || s.bridge) continue;
    last = s.index;
    const outer = s.curvature > 0 ? -1 : 1;
    settle(s.index + 3, outer, camps[camp++ % camps.length] ?? [], 9);
  }
  for (let s = 40; s < track.length - 80; s += mix(45, 75, random())) settle(track.atDistance(s).index, random() < 0.5 ? -1 : 1, camps[camp++ % camps.length] ?? [], 9);

  const wild: readonly (readonly [FurnitureKind, number, number])[] = def.theme === "savanna" ? [["hut", 13, 11], ["mound", 26, 5]] : [["logs", 12, 9]];
  for (const [kind, count, near] of wild) {
    for (let i = 0, built = 0; i < count * 12 && built < count; i++) {
      const at = track.at(Math.floor(random() * track.samples.length));
      const side = random() < 0.5 ? -1 : 1;
      if (!place(kind, at, side, near + 1.5 + random() * 14, alongRoad(at) + (random() - 0.5) * 0.8)) continue;
      built++;
      // Huts stand in small villages.
      if (kind === "hut") for (const step of [4, -4]) if (place(kind, track.at(at.index + step), side, near + 3 + random() * 8, random() * 6.28)) built++;
    }
  }
  const kept = trees.filter((t) => out.every((o) => Math.hypot(o.position.x - t.position.x, o.position.z - t.position.z) > reachOf(o.kind) + (o.kind === "logs" || o.kind === "mound" ? 0.8 : 2.4)));
  return [...kept, ...out];
}

/** Radius of the circle it stands in. */
function reachOf(kind: ScatterItem["kind"]): number {
  const shape = SCATTER_SHAPES[kind];
  return "half" in shape ? Math.hypot(shape.half.x, shape.half.z) : shape.radius;
}
