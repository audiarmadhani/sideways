import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { CAR, IDLE } from "../src/sim/car";
import { CAR_SPECS, carSpec, tuningFor } from "../src/sim/carSpecs";
import { type Level, playground } from "../src/sim/level";
import { type CarSetup, PART_KINDS, PARTS, setupTuning, STOCK, type TyreKind } from "../src/sim/parts";
import { bestTyres, rivalSetup } from "../src/sim/setups";
import { Simulation, STEP } from "../src/sim/simulation";
import { gripAt, type SurfaceName, type Weather } from "../src/sim/surfaces";
import { trackDef } from "../src/sim/track/tracks";
import { KNOB_NAMES, KNOBS } from "../src/sim/tuning";
import { DEFAULT_CONFIG } from "../src/ui/config";
import { loadTuning } from "../src/ui/panel";

beforeAll(() => RAPIER.init());

const FULL: CarSetup = { engine: "race", drivetrain: "all", tyres: "slick", suspension: "race", brakes: "race", aero: "wild", weight: "race" };
/** Each part alone, and everything at once. */
const SETUPS: readonly CarSetup[] = [
  ...PART_KINDS.flatMap((kind) => PARTS[kind].map((p): CarSetup => ({ ...STOCK, [kind]: p.id }))),
  FULL,
];

const PAD: Level = {
  ...playground(),
  pieces: [{ kind: "box", center: new Vector3(0, -1, 0), half: new Vector3(500, 1, 500), surface: "asphalt", paint: "asphalt" }],
  props: [],
  spawn: { position: new Vector3(0, 0.75, 0), heading: 0 },
};

describe.each(CAR_SPECS.map((spec) => [spec.id, spec] as const))("%s", (_, spec) => {
  test("stays within what the sliders allow, whatever is fitted", () => {
    for (const setup of SETUPS) {
      const tuning = setupTuning(spec, setup);
      for (const name of KNOB_NAMES) {
        expect(tuning[name], name).toBeGreaterThanOrEqual(KNOBS[name].min);
        expect(tuning[name], name).toBeLessThanOrEqual(KNOBS[name].max);
      }
    }
  });

  test("a stock setup changes nothing", () => {
    expect(setupTuning(spec, STOCK)).toEqual(tuningFor(spec));
  });

  test("each step of an upgrade goes further than the one before", () => {
    const steps = (kind: "engine" | "brakes" | "aero" | "weight", measure: "power" | "brakeForce" | "downforce" | "mass") =>
      PARTS[kind].map((p) => setupTuning(spec, { ...STOCK, [kind]: p.id })[measure]);
    for (const [kind, measure, way] of [["engine", "power", 1], ["brakes", "brakeForce", 1], ["aero", "downforce", 1], ["weight", "mass", -1]] as const) {
      steps(kind, measure).reduce((before, now) => {
        expect((now - before) * way, kind).toBeGreaterThan(0);
        return now;
      });
    }
  });
});

test.each(PARTS.suspension.map((p) => p.id))("every car stands on four wheels with %s suspension, clear of the ground", (suspension) => {
  const entries = CAR_SPECS.map((spec, i) => ({
    spec, setup: { ...STOCK, suspension }, pose: { position: new Vector3(i * 6, 0.75, 0), heading: 0 },
  }));
  const sim = new Simulation(PAD, entries);
  for (let i = 0; i < 2 / STEP; i++) sim.step([]);
  const stock = new Simulation(PAD, entries.map(({ spec, pose }) => ({ spec, pose })));
  for (let i = 0; i < 2 / STEP; i++) stock.step([]);
  const lift = { stock: 0, sport: -0.03, race: -0.04, rally: 0.075 }[suspension];
  sim.cars.forEach((car, i) => {
    expect(car.wheels.every((w) => w.grounded), car.spec.id).toBe(true);
    expect(car.speed, car.spec.id).toBeLessThan(0.05);
    const height = car.body.translation().y;
    expect(height, car.spec.id).toBeGreaterThan(CAR.wheelRadius + 0.05);
    expect(height - (stock.cars[i]?.body.translation().y ?? 0), car.spec.id).toBeCloseTo(lift, 2);
  });
  sim.dispose();
  stock.dispose();
});

test.each([["stock", "slick"], ["rally", "street"], ["rally", "slick"]] as const)("no car on %s springs and %s tyres rolls over on flat tarmac", (suspension, tyres) => {
  for (const spec of CAR_SPECS) {
    for (const pedal of [{}, { brake: 1 }, { handbrake: true }]) {
      const sim = new Simulation(PAD, [{ spec, setup: { ...STOCK, suspension, tyres } }]);
      sim.player.body.setLinvel({ x: 0, y: 0, z: -36 }, true);
      for (let i = 0; i < 1.5 / STEP; i++) {
        sim.step([{ ...IDLE, steer: 1, ...pedal }]);
        expect(sim.player.isUpsideDown(), spec.id).toBe(false);
      }
      sim.dispose();
    }
  }
});

test("a fully built car can still hold a slide and come out of it", () => {
  for (const id of ["pocket", "bruiser", "wasp"] as const) {
    const sim = new Simulation(PAD, [{ spec: carSpec(id), setup: { ...FULL, drivetrain: "stock" } }]);
    const { player } = sim;
    player.body.setLinvel({ x: 0, y: 0, z: -22 }, true);
    const angle = () => (Math.abs(player.driftAngle) * 180) / Math.PI;
    let widest = 0;
    for (let i = 0; i < 3 / STEP; i++) {
      sim.step([{ ...IDLE, throttle: 1, steer: 1 }]);
      widest = Math.max(widest, angle());
    }
    for (let i = 0; i < 2 / STEP; i++) sim.step([{ ...IDLE, throttle: 0.6 }]);
    expect(widest, id).toBeLessThan(80);
    expect(angle(), id).toBeLessThan(15);
    expect(player.isUpsideDown(), id).toBe(false);
    sim.dispose();
  }
});

describe("tyres", () => {
  const ranked = (surface: SurfaceName, weather: Weather) =>
    PARTS.tyres.map((p): TyreKind => p.id).toSorted((a, b) => gripAt(surface, weather, b, 0, 0, 1) - gripAt(surface, weather, a, 0, 0, 1));

  test("each kind is best where it belongs", () => {
    expect(ranked("asphalt", "clear")[0]).toBe("slick");
    expect(ranked("asphalt", "rain")[0]).toBe("street");
    expect(ranked("asphalt", "rain").at(-1)).toBe("slick");
    for (const loose of ["dirt", "grass", "sand"] as const) {
      expect(ranked(loose, "clear")[0]).toBe("gravel");
      expect(ranked(loose, "clear").at(-1)).toBe("slick");
    }
    for (const cold of ["snow", "packedSnow", "ice"] as const) expect(ranked(cold, "clear")[0]).toBe("studded");
    expect(ranked("asphalt", "snow")[0]).toBe("studded");
  });

  test("the right ones are picked for a track and its weather", () => {
    expect(bestTyres(trackDef("coral"), "clear")).toBe("slick");
    expect(bestTyres(trackDef("coral"), "clear", false)).toBe("street");
    expect(bestTyres(trackDef("coral"), "rain")).toBe("street");
    expect(bestTyres(trackDef("frost"), "snow")).toBe("studded");
    for (const id of ["timber", "reddust"] as const) expect(bestTyres(trackDef(id), "clear")).toBe("gravel");
  });
});

test("rivals match the player's upgrades and fit their own tyres", () => {
  const setup = rivalSetup({ ...DEFAULT_CONFIG, difficulty: "medium", setup: { ...FULL, tyres: "drift" } }, trackDef("timber"));
  expect(setup).toMatchObject({ engine: "race", brakes: "race", aero: "wild", weight: "race", drivetrain: "stock", tyres: "gravel", suspension: "rally" });
});

describe("the tuning panel", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("moved sliders and parts both count", () => {
    const store = new Map([["sideways.tuning.pocket", JSON.stringify({ power: 300 })]]);
    vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null });
    const bare = tuningFor(carSpec("pocket"));
    const setup = { ...STOCK, engine: "race" } as const;
    const fitted = setupTuning(carSpec("pocket"), setup);
    const tuning = loadTuning("pocket", setup);
    expect(loadTuning("pocket", STOCK).power).toBe(300);
    expect(tuning.power).toBeCloseTo(fitted.power + 300 - bare.power);
    expect(tuning.topSpeed).toBeCloseTo(fitted.topSpeed);
  });
});
