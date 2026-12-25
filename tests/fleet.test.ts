import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { type CarInput, IDLE } from "../src/sim/car";
import { CAR_SPECS, type CarSpec, tuningFor } from "../src/sim/carSpecs";
import { type Level, playground } from "../src/sim/level";
import { Simulation, STEP } from "../src/sim/simulation";

beforeAll(() => RAPIER.init());

const pad = (surface: "asphalt" | "dirt"): Level => ({
  ...playground(),
  pieces: [{ kind: "box", center: new Vector3(0, -1, 0), half: new Vector3(2000, 1, 2000), surface, paint: "asphalt" }],
  props: [],
  spawn: { position: new Vector3(0, 0.75, 0), heading: 0 },
});

/** The Nova grips on the power until it is provoked, so its slide starts with a tap of the handbrake. */
const NEEDS_THE_LEVER = "nova";

/** Flat out to 100 km/h, then a long slide on full lock, then straight again. */
function putThroughItsPaces(spec: CarSpec, surface: "asphalt" | "dirt") {
  const sim = new Simulation(pad(surface), [{ spec }]);
  const run = (seconds: number, input: CarInput, watch?: () => void) => {
    for (let i = 0; i < seconds / STEP; i++) {
      sim.step([input]);
      watch?.();
    }
  };
  run(0.7, IDLE);
  let sprint = 0;
  while (sim.player.speed < 100 / 3.6 && sprint < 15) {
    sim.step([{ ...IDLE, throttle: 1 }]);
    sprint += STEP;
  }
  if (spec.id === NEEDS_THE_LEVER) run(0.4, { ...IDLE, throttle: 1, steer: 1, handbrake: true });
  run(2.2, { ...IDLE, throttle: 1, steer: 1 });
  const angles: number[] = [];
  run(1.5, { ...IDLE, throttle: 1, steer: 1 }, () => angles.push(Math.abs(sim.player.driftAngle) * (180 / Math.PI)));
  const speed = sim.player.speed;
  run(2, { ...IDLE, throttle: 1 });
  return {
    sprint, speed, smallest: Math.min(...angles), widest: Math.max(...angles),
    after: Math.abs(sim.player.driftAngle) * (180 / Math.PI),
  };
}

describe.each(["asphalt", "dirt"] as const)("on %s", (surface) => {
  test.each(CAR_SPECS.map((spec) => [spec.id, spec] as const))("%s gets going, slides without spinning and straightens up", (id, spec) => {
    const { sprint, speed, smallest, widest, after } = putThroughItsPaces(spec, surface);
    console.log(`${id} ${surface} sprint ${sprint.toFixed(2)} s, slide ${smallest.toFixed(0)}-${widest.toFixed(0)} deg at ${speed.toFixed(1)} m/s, after ${after.toFixed(0)}`);
    expect(sprint).toBeLessThan(surface === "asphalt" ? 6 : 8);
    // Front-wheel drive pulls itself straight on the power: see frontDrive.test.ts.
    if (tuningFor(spec).rearDrive > 0) expect(smallest).toBeGreaterThan(5);
    expect(widest).toBeLessThan(75);
    expect(after).toBeLessThan(15);
  });
});
