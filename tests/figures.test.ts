import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, expect, test } from "vitest";
import { IDLE } from "../src/sim/car";
import { CAR_SPECS, type CarSpec } from "../src/sim/carSpecs";
import { type Level, playground } from "../src/sim/level";
import { type CarSetup, STOCK } from "../src/sim/parts";
import { Simulation, STEP } from "../src/sim/simulation";
import { carFigure, DRY_ROAD } from "../src/ui/carStats";

beforeAll(() => RAPIER.init());

const PAD: Level = {
  ...playground(),
  pieces: [{ kind: "box", center: new Vector3(0, -1, 0), half: new Vector3(2000, 1, 2000), surface: "asphalt", paint: "asphalt" }],
  props: [],
  spawn: { position: new Vector3(0, 0.75, 0), heading: 0 },
};
const HUNDRED = 100 / 3.6;

/** Flat out from a standstill to 140 km/h, then a full stop from 100. */
function measure(spec: CarSpec, setup: CarSetup) {
  const sim = new Simulation(PAD, [{ spec, setup }]);
  const { player } = sim;
  for (let i = 0; i < 0.7 / STEP; i++) sim.step([IDLE]);
  const until = (speed: number) => {
    let steps = 0;
    for (; player.speed < speed && steps < 12 / STEP; steps++) sim.step([{ ...IDLE, throttle: 1 }]);
    return steps * STEP;
  };
  const sprint = until(HUNDRED);
  const overtake = until(140 / 3.6);
  while (player.speed > HUNDRED) sim.step([IDLE]);
  const from = player.body.translation().z;
  while (player.speed > 0.5) sim.step([{ ...IDLE, brake: 1 }]);
  const braking = from - player.body.translation().z;
  sim.dispose();
  return { sprint, overtake, braking };
}

test.each([
  ["stock", STOCK],
  ["with a race engine", { ...STOCK, engine: "race" }],
  ["with everything for the track", { ...STOCK, engine: "race", tyres: "slick", suspension: "race", brakes: "race", aero: "track", weight: "race" }],
] as const)("the garage tells the truth about every car %s", (_, setup) => {
  for (const spec of CAR_SPECS) {
    const real = measure(spec, setup);
    for (const name of ["sprint", "overtake", "braking"] as const) {
      const shown = carFigure(name, spec, setup, DRY_ROAD);
      // 0.05 is half the last digit the garage shows.
      expect(Math.abs(shown - real[name]), `${spec.id} ${name}: shown ${shown.toFixed(2)}, measured ${real[name].toFixed(2)}`).toBeLessThan(Math.max(0.05, real[name] * 0.05));
    }
  }
});
