import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import type { ModeLogic, SessionConfig } from "../../game/contracts";
import type { Car } from "../car";
import type { Simulation } from "../simulation";
import type { Pose } from "../track/track";
import { Progress } from "./progress";
import { rescueSpot } from "./rescue";

/** Free driving, on a track or the test pad. */
export function createPractice(sim: Simulation, config: SessionConfig): ModeLogic {
  const { track, spawn } = sim.level;
  const progress = track ? new Progress(sim.player, track) : null;

  /** On its wheels where it is, or back at the start if it has left the world. */
  const upright = (car: Car): Pose => {
    const p = car.body.translation();
    const ray = new RAPIER.Ray({ x: p.x, y: p.y + 0.5, z: p.z }, { x: 0, y: -1, z: 0 });
    const hit = sim.world.castRay(ray, 100, false, RAPIER.QueryFilterFlags.ONLY_FIXED);
    if (!hit) return spawn;
    return { position: new Vector3(p.x, ray.origin.y - hit.timeOfImpact + 0.8, p.z), heading: car.heading() };
  };

  return {
    inputs: (input) => [input],
    afterStep(dt) {
      progress?.step(dt);
      return [];
    },
    hud() {
      const { x, z } = sim.player.body.translation();
      return {
        countdown: null,
        wrongWay: false,
        astray: false,
        dots: [{ x, z, heading: sim.player.heading(), colour: config.colour, role: "player" }],
        race: null,
        getaway: null,
      };
    },
    rescuePose: (car) => (track && progress ? rescueSpot(track, progress.goodDistance, car, sim) : upright(car)),
    ghost: () => null,
    results: () => null,
    dispose() {},
  };
}
