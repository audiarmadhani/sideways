import type { Vector3 } from "three";
import type { Track, TrackSample } from "../track/track";
import { crossesRampBack, roadGap } from "./road";
import { JOB } from "./rules";

/** A place on the road to stop at. */
export interface Stop {
  readonly s: number;
  readonly position: Vector3;
}

export interface Job {
  readonly pickup: Stop;
  readonly dropoff: Stop;
  /** Metres to allow time for: to the pickup and on to the drop-off, with extra for turning back. */
  readonly metres: number;
}

/** Most stops lie further along the way the player is already going, `travel` being 1 or -1. */
export function nextJob(track: Track, from: number, travel: number, random: () => number): Job {
  const pickup = pickStop(track, from, travel, JOB.pickup, random);
  const there = roadGap(track, from, pickup.s);
  const dropoff = pickStop(track, pickup.s, Math.sign(there), JOB.dropoff, random);
  const onwards = roadGap(track, pickup.s, dropoff.s);
  const detours = (Math.sign(there) === travel ? 0 : 1) + (Math.sign(onwards) === Math.sign(there) ? 0 : 1);
  return { pickup, dropoff, metres: Math.abs(there) + Math.abs(onwards) + detours * JOB.detour * track.length };
}

/** Somewhere flat and straight, `range` shares of a lap away. */
function pickStop(track: Track, from: number, travel: number, range: readonly [number, number], random: () => number): Stop {
  const direction = random() < JOB.onwards ? travel : -travel;
  const options = [stopsTowards(track, from, direction, range), stopsTowards(track, from, -direction, range)].find((o) => o.length > 0);
  // No ramp stands in the way of driving with the lap, so that is where to go if nothing suits.
  const sample = options?.[Math.floor(random() * options.length)] ?? track.atDistance(from + track.length * range[0]);
  const side = random() < 0.5 ? -1 : 1;
  return { s: sample.s, position: track.point(sample, side * sample.halfWidth * 0.35) };
}

function stopsTowards(track: Track, from: number, direction: number, [least, most]: readonly [number, number]): TrackSample[] {
  const out: TrackSample[] = [];
  for (let d = track.length * least; d <= track.length * most; d += track.spacing * 2) {
    const sample = track.atDistance(from + direction * d);
    const calm = [-4, -2, 0, 2, 4].every((k) => {
      const near = track.at(sample.index + k);
      return near.lift === 0 && Math.abs(near.curvature) < 0.02;
    });
    if (calm && !crossesRampBack(track, from, direction * d)) out.push(sample);
  }
  return out;
}
