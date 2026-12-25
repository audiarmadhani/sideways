import type { Car } from "../car";
import type { Simulation } from "../simulation";
import type { Pose, Track } from "../track/track";

/** Metres to other cars, and to barrels and such that have rolled onto the road. */
const CLEARANCE = { car: 5, prop: 2.6 } as const;
const LATERALS = [0, -2.6, 2.6] as const;

/** A free place on the road at or shortly before `distance`, facing the right way. */
export function rescueSpot(track: Track, distance: number, car: Car, { cars, props }: Pick<Simulation, "cars" | "props">): Pose {
  let s = distance;
  // A standing start halfway up a ramp ends with the car nose down in the landing.
  while (track.atDistance(s).lift > 0) s -= 4;
  const others = [
    ...cars.filter((other) => other !== car && other.active).map(({ body }) => ({ p: body.translation(), room: CLEARANCE.car })),
    ...props.map(({ body }) => ({ p: body.translation(), room: CLEARANCE.prop })),
  ];
  const free = ({ position }: Pose) => others.every(({ p, room }) => Math.hypot(p.x - position.x, p.y - position.y, p.z - position.z) > room);
  for (let back = 0; back < track.length / 2; back += 4) {
    for (const lateral of LATERALS) {
      const pose = track.pose(s - back, lateral);
      if (track.atDistance(s - back).lift === 0 && free(pose)) return pose;
    }
  }
  return track.pose(s);
}
