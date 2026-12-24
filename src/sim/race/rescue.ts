import type { Car } from "../car";
import type { Pose, Track } from "../track/track";

const CLEARANCE = 5;
const LATERALS = [0, -2.6, 2.6] as const;

/** A free place on the road at or shortly before `distance`, facing the right way. */
export function rescueSpot(track: Track, distance: number, car: Car, cars: readonly Car[]): Pose {
  let s = distance;
  // A standing start halfway up a ramp ends with the car nose down in the landing.
  while (track.atDistance(s).lift > 0) s -= 4;
  const others = cars.filter((other) => other !== car && other.active).map((other) => other.body.translation());
  const free = (pose: Pose) =>
    others.every((p) => Math.hypot(p.x - pose.position.x, p.y - pose.position.y, p.z - pose.position.z) > CLEARANCE);
  for (let back = 0; back < track.length / 2; back += 4) {
    for (const lateral of LATERALS) {
      const pose = track.pose(s - back, lateral);
      if (track.atDistance(s - back).lift === 0 && free(pose)) return pose;
    }
  }
  return track.pose(s);
}
