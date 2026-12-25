import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { CAR, IDLE, type CarInput } from "../src/sim/car";
import { BANK, BRIDGE, FIELD, JUMP, playground, type Level } from "../src/sim/level";
import { Simulation, STEP } from "../src/sim/simulation";
import { carSpec } from "../src/sim/carSpecs";
import { KNOBS } from "../src/sim/tuning";

beforeAll(() => RAPIER.init());

const DEG = Math.PI / 180;
const FLAT_OUT: CarInput = { ...IDLE, throttle: 1 };

/** An open pad, so handling tests can't run into scenery. */
const OPEN: Level = {
  ...playground(),
  pieces: [
    { kind: "box", center: new Vector3(0, -1, 0), half: new Vector3(2000, 1, 2000), surface: "asphalt", paint: "asphalt" },
  ],
  props: [],
  spawn: { position: new Vector3(0, 0.75, 0), heading: 0 },
};

function start(level: Level = OPEN, at?: { x: number; z: number; heading?: number }) {
  const sim = new Simulation(level, [{ spec: carSpec("pocket") }]);
  if (at) sim.player.place(new Vector3(at.x, 0.75, at.z), at.heading ?? 0);
  drive(sim, 0.7, () => IDLE);
  return sim;
}

function drive(sim: Simulation, seconds: number, input: (t: number) => CarInput, watch?: () => void) {
  for (let i = 0; i < seconds / STEP; i++) {
    sim.step([input(i * STEP)]);
    watch?.();
  }
}

function reach(sim: Simulation, speed: number) {
  for (let i = 0; i < 20 / STEP && sim.player.speed < speed; i++) sim.step([FLAT_OUT]);
  expect(sim.player.speed).toBeGreaterThanOrEqual(speed);
}

const drift = (sim: Simulation) => sim.player.driftAngle / DEG;
const grounded = (sim: Simulation) => sim.player.wheels.filter((w) => w.grounded).length;

describe("on flat asphalt", () => {
  test("the car sits still on four wheels", () => {
    const sim = start();
    drive(sim, 1, () => IDLE);
    expect(grounded(sim)).toBe(4);
    expect(sim.player.speed).toBeLessThan(0.05);
  });

  test("it reaches 100 km/h in 2.5 to 5 seconds, in a straight line", () => {
    const sim = start();
    let t = 0;
    while (sim.player.speed < 100 / 3.6 && t < 10) {
      sim.step([FLAT_OUT]);
      t += STEP;
    }
    expect(t).toBeGreaterThan(2.5);
    expect(t).toBeLessThan(5);
    expect(Math.abs(sim.player.body.translation().x)).toBeLessThan(0.5);
  });

  test("half the throttle gives about half the push, at speed too", () => {
    const gain = (throttle: number) => {
      const sim = start();
      reach(sim, 28);
      const before = sim.player.speed;
      drive(sim, 1, () => ({ ...IDLE, throttle }));
      return sim.player.speed - before;
    };
    const [full, half, none] = [gain(1), gain(0.5), gain(0)];
    expect((half - none) / (full - none)).toBeGreaterThan(0.4);
    expect((half - none) / (full - none)).toBeLessThan(0.6);
  });

  test("the gear fits the speed while the wheels spin, and the shift light stays off", () => {
    const sim = start();
    const spinning = () => sim.player.wheels[2].spin * CAR.wheelRadius > sim.player.speed * 2;
    let spun = 0;
    drive(sim, 1.2, () => FLAT_OUT, () => {
      if (!spinning()) return;
      spun++;
      expect(sim.player.gear).toBe(1);
      expect(sim.player.rpm).toBeLessThan(0.94);
    });
    expect(spun).toBeGreaterThan(30);
  });

  test("the brake pedal stops the car, then reverses it", () => {
    const sim = start();
    reach(sim, 25);
    drive(sim, 4, () => ({ ...IDLE, brake: 1 }));
    expect(sim.player.body.linvel().z).toBeGreaterThan(1);
  });

  test("the brake pedal still slows a car that is sliding sideways or backwards", () => {
    for (const angle of [95, 180]) {
      const sim = start();
      sim.player.place(new Vector3(0, 0.52, 0), angle * DEG);
      sim.player.body.setLinvel({ x: 0, y: 0, z: -20 }, true);
      drive(sim, 1.5, () => ({ ...IDLE, brake: 1 }));
      expect(sim.player.speed).toBeLessThan(8);
    }
  });

  test.each(["gripFront", "gripRear", "gravity"] as const)("a parked car stays still with %s at its maximum", (knob) => {
    const sim = start();
    sim.player.tuning[knob] = KNOBS[knob].max;
    sim.retune();
    drive(sim, 1, () => IDLE);
    const before = new Vector3().copy(sim.player.body.translation());
    drive(sim, 10, () => IDLE);
    expect(before.distanceTo(new Vector3().copy(sim.player.body.translation()))).toBeLessThan(0.02);
  });

  test("sliding on the roof is not air time", () => {
    const sim = start();
    sim.player.body.setTranslation({ x: 0, y: 1, z: 0 }, true);
    sim.player.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
    sim.player.body.setLinvel({ x: 0, y: 0, z: -25 }, true);
    drive(sim, 1, () => IDLE);
    let longest = 0;
    drive(sim, 1, () => IDLE, () => (longest = Math.max(longest, sim.player.airTime)));
    expect(sim.player.isUpsideDown()).toBe(true);
    expect(longest).toBeLessThan(0.15);
  });

  test("gentle cornering keeps its grip", () => {
    const sim = start();
    reach(sim, 15);
    let worst = 0;
    drive(sim, 3, () => ({ ...IDLE, throttle: 0.3, steer: 0.6 }), () => (worst = Math.max(worst, Math.abs(drift(sim)))));
    expect(worst).toBeLessThan(10);
  });

  test.each([15, 22, 30])("full throttle and full lock from %i m/s holds a drift without spinning", (speed) => {
    const sim = start();
    reach(sim, speed);
    drive(sim, 2.2, () => ({ ...FLAT_OUT, steer: 1 }));
    drive(sim, 1.5, () => ({ ...FLAT_OUT, steer: 1 }), () => {
      expect(Math.abs(drift(sim))).toBeGreaterThan(25);
      expect(Math.abs(drift(sim))).toBeLessThan(60);
    });
    drive(sim, 2, () => FLAT_OUT);
    expect(Math.abs(drift(sim))).toBeLessThan(15);
  });

  test("a drift can be flicked from one side to the other", () => {
    const sim = start();
    reach(sim, 20);
    drive(sim, 1.2, () => ({ ...FLAT_OUT, steer: 1 }));
    expect(drift(sim)).toBeLessThan(-20);
    drive(sim, 1.2, () => ({ ...FLAT_OUT, steer: -1 }));
    expect(drift(sim)).toBeGreaterThan(20);
  });

  test("the handbrake swings the car past the drift limit", () => {
    const sim = start();
    reach(sim, 18);
    let widest = 0;
    drive(sim, 1.5, () => ({ ...IDLE, steer: 1, handbrake: true }), () => (widest = Math.max(widest, Math.abs(drift(sim)))));
    expect(widest).toBeGreaterThan(60);
  });

  test("left and right behave the same", () => {
    const run = (steer: number) => {
      const sim = start();
      reach(sim, 20);
      drive(sim, 1, () => ({ ...FLAT_OUT, steer }));
      return sim.player.body.translation().x;
    };
    expect(run(-1)).toBeCloseTo(-run(1), 1);
  });
});

describe("in the playground", () => {
  test("the jump throws the car and it lands on its wheels", () => {
    const sim = start(playground(), { x: JUMP.x, z: 115 });
    let longest = 0;
    drive(sim, 9, (t) => (t < 4 ? FLAT_OUT : IDLE), () => (longest = Math.max(longest, sim.player.airTime)));
    expect(longest).toBeGreaterThan(0.6);
    expect(sim.player.isUpsideDown()).toBe(false);
    expect(grounded(sim)).toBe(4);
  });

  test("the bridge can be driven end to end, and is open underneath", () => {
    const over = start(playground(), { x: BRIDGE.x, z: 115 });
    let top = 0;
    drive(over, 10, () => ({ ...IDLE, throttle: 0.6 }), () => (top = Math.max(top, over.player.body.translation().y)));
    expect(top).toBeGreaterThan(BRIDGE.height);
    expect(over.player.body.translation().z).toBeLessThan(-80);

    const under = start(playground(), { x: -108, z: 0, heading: -Math.PI / 2 });
    drive(under, 4, () => ({ ...IDLE, throttle: 0.7 }));
    expect(under.player.body.translation().x).toBeGreaterThan(-68);
    expect(under.player.body.translation().y).toBeLessThan(1);
  });

  test("the banked corner has no seams that trip the car", () => {
    const sim = start(playground(), { x: BANK.inner + BANK.width / 2, z: -10 });
    let last = 0;
    let worstDrop = 0;
    let highest = 0;
    drive(sim, 10.5, () => {
      const p = sim.player.body.translation();
      const v = sim.player.body.linvel();
      const onArc = p.z < BANK.center.z;
      const radius = Math.hypot(p.x - BANK.center.x, p.z - BANK.center.z);
      const bearing = Math.atan2(-(p.z - BANK.center.z), p.x - BANK.center.x);
      const wanted = onArc ? bearing + ((radius - (BANK.inner + 6)) * Math.PI) / 30 : p.x > 0 ? 0 : Math.PI;
      const error = Math.atan2(Math.sin(wanted - sim.player.heading()), Math.cos(wanted - sim.player.heading()));
      return { ...IDLE, throttle: Math.hypot(v.x, v.z) < 21 ? 0.7 : 0, steer: Math.max(-1, Math.min(1, -error * 3)) };
    }, () => {
      if (last > 0) worstDrop = Math.max(worstDrop, last - sim.player.speed);
      last = sim.player.speed;
      highest = Math.max(highest, sim.player.body.translation().y);
    });
    expect(highest).toBeGreaterThan(1.5);
    expect(sim.player.body.translation().x).toBeLessThan(-20);
    expect(sim.player.body.translation().z).toBeGreaterThan(BANK.center.z);
    // Losing more than 1 m/s inside a single step means it hit something.
    expect(worstDrop).toBeLessThan(1);
  });

  test("a flat-out hit never goes through the boundary wall", () => {
    const sim = start(playground(), { x: 0, z: 0 });
    sim.player.place(new Vector3(130, 0.6, 0), -Math.PI / 2);
    sim.player.body.setLinvel({ x: 75, y: 0, z: 0 }, true);
    drive(sim, 2, () => FLAT_OUT, () => expect(sim.player.body.translation().x).toBeLessThan(FIELD + 0.5));
  });

  test("the car scatters the tyre stacks, and restart puts them back", () => {
    const sim = start(playground(), { x: -42, z: 85 });
    const tyres = sim.props.filter((p) => p.kind === "tyre");
    const moved = () => tyres.filter((p) => p.spawn.position.distanceTo(new Vector3().copy(p.body.translation())) > 1).length;
    expect(moved()).toBe(0);
    drive(sim, 4, () => FLAT_OUT);
    expect(moved()).toBeGreaterThan(10);
    sim.resetProps();
    drive(sim, 1, () => IDLE);
    expect(moved()).toBe(0);
  });

  test("mashing recover under the bridge keeps the car under the bridge", () => {
    const sim = start(playground(), { x: BRIDGE.x, z: 0 });
    for (let i = 0; i < 10; i++) {
      sim.recover(sim.player);
      drive(sim, 0.1, () => IDLE);
      expect(sim.player.body.translation().y).toBeLessThan(1);
    }
  });

  test("a flipped car can be recovered", () => {
    const sim = start(playground());
    sim.player.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
    drive(sim, 1, () => IDLE);
    expect(sim.player.isUpsideDown()).toBe(true);
    sim.recover(sim.player);
    drive(sim, 1, () => IDLE);
    expect(sim.player.isUpsideDown()).toBe(false);
    expect(grounded(sim)).toBe(4);
  });
});
