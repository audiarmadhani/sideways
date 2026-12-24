import { Quaternion, Vector3 } from "three";
import type { CarInput } from "../src/sim/car";
import type { Simulation } from "../src/sim/simulation";

/** Drives round the track the way a show-off would: late, and sideways. On the test pad it does doughnuts. */
export function drifter(sim: Simulation): () => CarInput[] {
  const { track } = sim.level;
  const near = sim.cars.map(() => 0);
  const local = new Vector3();
  const turn = new Quaternion();
  return () =>
    sim.cars.map((car, k) => {
      if (!track) return { throttle: 1, brake: 0, steer: 1, handbrake: false };
      const p = car.body.translation();
      const here = track.locate(local.copy(p), near[k] || undefined);
      near[k] = here.index;
      const ahead = track.at(here.index + 4 + Math.round(car.speed / 4.5));
      local.copy(ahead.position).addScaledVector(ahead.right, ((k % 3) - 1) * 1.6).sub(p).applyQuaternion(turn.copy(car.body.rotation()).invert());
      const angle = Math.atan2(local.x, -local.z);
      const bend = Math.max(...[0, 5, 10, 15, 20].map((i) => Math.abs(track.at(here.index + i).curvature)));
      const wanted = Math.min(34, Math.sqrt(19 / Math.max(bend, 0.004))) * (1 - k * 0.012);
      const cornering = Math.abs(here.sample.curvature) > 0.03;
      return {
        throttle: car.speed < wanted + 1 || cornering ? 1 : 0,
        brake: car.speed > wanted + 2.5 && !cornering ? 0.9 : 0,
        steer: Math.max(-1, Math.min(1, angle * 4)),
        handbrake: cornering && Math.abs(car.driftAngle) < 0.3 && car.speed > 11,
      };
    });
}
