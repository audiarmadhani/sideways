import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, expect, test } from "vitest";
import { type CarInput, IDLE } from "../src/sim/car";
import { carSpec } from "../src/sim/carSpecs";
import { type Level, playground } from "../src/sim/level";
import { Simulation, STEP } from "../src/sim/simulation";

beforeAll(() => RAPIER.init());

const PAD: Level = {
  ...playground(),
  pieces: [{ kind: "box", center: new Vector3(0, -1, 0), half: new Vector3(2000, 1, 2000), surface: "asphalt", paint: "asphalt" }],
  props: [],
  spawn: { position: new Vector3(0, 0.75, 0), heading: 0 },
};
const PULL: CarInput = { ...IDLE, throttle: 1 };

/** Turns in at 22 m/s and gives the widest slide on the way, then the slide two seconds after straightening up. */
function corner(input: CarInput, seconds: number): { widest: number; after: number } {
  const sim = new Simulation(PAD, [{ spec: carSpec("pip") }]);
  const drive = (time: number, pedals: CarInput, watch?: () => void) => {
    for (let i = 0; i < time / STEP; i++) {
      sim.step([pedals]);
      watch?.();
    }
  };
  const slide = () => Math.abs(sim.player.driftAngle * 180) / Math.PI;
  drive(0.7, IDLE);
  for (let i = 0; i < 15 / STEP && sim.player.speed < 22; i++) sim.step([PULL]);
  let widest = 0;
  drive(seconds, input, () => (widest = Math.max(widest, slide())));
  drive(2, PULL);
  return { widest, after: slide() };
}

test("a front-wheel-drive car runs wide on the power, and slides when the driver lifts off or pulls the handbrake", () => {
  const power = corner({ ...PULL, steer: 1 }, 1.5);
  const lift = corner({ ...IDLE, steer: 1 }, 1.5);
  const lever = corner({ ...IDLE, steer: 1, handbrake: true }, 0.7);
  expect(power.widest).toBeLessThan(20);
  expect(lift.widest).toBeGreaterThan(power.widest + 8);
  expect(lever.widest).toBeGreaterThan(30);
  for (const { after } of [power, lift, lever]) expect(after).toBeLessThan(10);
});
