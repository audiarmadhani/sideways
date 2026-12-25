import RAPIER from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3 } from "three";
import { beforeAll, describe, expect, test } from "vitest";
import type { GameEvent } from "../src/game/contracts";
import { IDLE } from "../src/sim/car";
import { type CarSpec, carSpec } from "../src/sim/carSpecs";
import { DamageModel } from "../src/sim/damage";
import { type Level, playground } from "../src/sim/level";
import { Simulation, STEP } from "../src/sim/simulation";
import { trackDef } from "../src/sim/track/tracks";
import { trackLevel } from "../src/sim/track/trackLevel";

beforeAll(() => RAPIER.init());

const KMH = 1 / 3.6;
/** A flat pad with one long wall across it, its near face at z = 0. */
const WALLED: Level = {
  ...playground(),
  pieces: [
    { kind: "box", center: new Vector3(0, -1, 0), half: new Vector3(500, 1, 500), surface: "asphalt", paint: "asphalt" },
    { kind: "box", center: new Vector3(0, 0.5, -0.25), half: new Vector3(400, 0.5, 0.25), surface: "concrete", paint: "asphalt" },
  ],
  props: [],
  spawn: { position: new Vector3(0, 0.55, 40), heading: 0 },
};

function setup(specs: readonly CarSpec[] = [carSpec("pocket")], enabled = true) {
  const sim = new Simulation(WALLED, specs.map((spec, i) => ({ spec, pose: { position: new Vector3(i * 6, 0.55, 40), heading: 0 } })));
  const damage = new DamageModel(sim, enabled);
  const events: GameEvent[] = [];
  const run = (seconds: number) => {
    for (let i = 0; i < seconds / STEP; i++) {
      sim.step([]);
      events.push(...damage.afterStep(STEP));
    }
  };
  /** Slides the car into the wall, which lies towards -Z. */
  const crash = (heading: number, speed: number, car = sim.player) => {
    const reach = Math.abs(Math.cos(heading)) * 2 + Math.abs(Math.sin(heading)) * 0.9;
    car.place(new Vector3(sim.cars.indexOf(car) * 30, 0.55, reach + 0.4), heading);
    car.body.setLinvel({ x: 0, y: 0, z: -speed }, true);
    run(1);
  };
  const impacts = () => events.flatMap((e) => (e.kind === "impact" ? [e.impact] : []));
  return { sim, damage, events, run, crash, impacts, state: damage.state(sim.player) };
}

describe("hits land in the right zone", () => {
  test.each([
    ["front", 0, 0, -1],
    ["rear", Math.PI, 0, 1],
    // Heading +90 degrees faces -X, which puts the wall on the car's right.
    ["right", Math.PI / 2, 1, 0],
    ["left", -Math.PI / 2, -1, 0],
  ] as const)("%s", (zone, heading, x, z) => {
    const { crash, impacts, state, sim } = setup();
    crash(heading, 14);
    const hit = impacts()[0]!;
    const toCar = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -heading);
    const push = hit.push.clone().applyQuaternion(toCar);
    expect(push.x).toBeCloseTo(-x, 1);
    expect(push.z).toBeCloseTo(-z, 1);
    expect(hit.car).toBe(sim.player);
    expect(Math.abs(hit.point.z)).toBeLessThan(0.2);
    for (const other of ["front", "rear", "left", "right"] as const) {
      if (other === zone) expect(state.zones[other]).toBeGreaterThan(0.03);
      else expect(state.zones[other]).toBeLessThan(state.zones[zone] / 4);
    }
    sim.dispose();
  });
});

describe("how much it hurts", () => {
  test("six to nine head-on crashes at 80 km/h wreck a car, once", () => {
    const { crash, events, sim, state } = setup();
    let crashes = 0;
    while (!state.wrecked && crashes < 20) {
      crash(0, 80 * KMH);
      crashes++;
      if (!state.wrecked) expect(sim.player.health.power).toBeGreaterThanOrEqual(0.55);
    }
    expect(crashes).toBeGreaterThanOrEqual(6);
    expect(crashes).toBeLessThanOrEqual(9);
    expect(sim.player.health.power).toBe(0);
    crash(0, 80 * KMH);
    expect(events.filter((e) => e.kind === "wrecked")).toHaveLength(1);
    sim.dispose();
  });

  test("a car wedged between two things pays for its loss of speed once", () => {
    const cost = (...strengths: number[]) => {
      const { sim, damage, state } = setup();
      sim.impacts = strengths.map((strength) => ({ car: sim.player, against: "world", other: null, thing: null, strength, change: 20, point: new Vector3(0, 0.5, 38), push: new Vector3(0, 0, 1) }));
      damage.afterStep(STEP);
      sim.dispose();
      return state.total;
    };
    expect(cost(20)).toBeGreaterThan(0.1);
    expect(cost(20, 20)).toBeCloseTo(cost(20));
    expect(cost(10, 10)).toBeCloseTo(cost(20));
  });

  test("a minute of leaning on a real track wall costs next to nothing", () => {
    const level = trackLevel(trackDef("docks"));
    const track = level.track!;
    const sim = new Simulation(level, [{ spec: carSpec("pocket") }]);
    const damage = new DamageModel(sim, true);
    // The straight after the start: press the car against the right-hand wall again and again.
    for (let pass = 0; pass < 20; pass++) {
      const pose = track.pose(4, 5);
      sim.player.place(pose.position, pose.heading);
      sim.player.body.setLinvel(track.at(2).forward.clone().multiplyScalar(18), true);
      for (let i = 0; i < 1.5 / STEP; i++) {
        sim.step([{ ...IDLE, throttle: 0.5, steer: 0.35 }]);
        damage.afterStep(STEP);
      }
    }
    expect(damage.state(sim.player).total).toBeLessThan(0.1);
    sim.dispose();
  });

  test("tougher cars take less, and closing speed decides between cars", () => {
    const hurt = (spec: CarSpec, speed: number) => {
      const { sim, damage, run, events } = setup([carSpec("pocket"), spec]);
      const other = sim.cars[1]!;
      sim.player.place(new Vector3(0, 0.55, 30), 0);
      sim.player.body.setLinvel({ x: 0, y: 0, z: -speed }, true);
      other.place(new Vector3(0, 0.55, 25), 0);
      run(1);
      const total = damage.state(other).total;
      expect(damage.state(other).zones.rear).toBeGreaterThanOrEqual(total);
      expect(events.some((e) => e.kind === "impact" && e.impact.car === other && e.impact.other === sim.player)).toBe(true);
      sim.dispose();
      return total;
    };
    expect(hurt(carSpec("pocket"), 28)).toBeGreaterThan(hurt(carSpec("pocket"), 16) * 1.5);
    expect(hurt({ ...carSpec("pocket"), toughness: 2 }, 28)).toBeCloseTo(hurt(carSpec("pocket"), 28) / 2, 2);
  });

  test("a damaged side pulls the car that way and full repair undoes everything", () => {
    const { sim, damage, crash, state } = setup();
    for (let i = 0; i < 4; i++) crash(Math.PI / 2, 14);
    expect(sim.player.health.pull).toBeGreaterThan(0.3);
    expect(sim.player.health.pull).toBeLessThan(4);
    const before = state.total;
    damage.repair(sim.player, 0.5);
    expect(state.total).toBeCloseTo(before / 2);
    damage.repair(sim.player);
    expect(state).toEqual({ total: 0, zones: { front: 0, rear: 0, left: 0, right: 0 }, lost: new Set(), wrecked: false });
    expect(sim.player.health).toEqual({ power: 1, grip: 1, pull: 0 });
    sim.dispose();
  });

  test("with damage off, hits are reported but nothing wears", () => {
    const { sim, damage, crash, state, impacts } = setup([carSpec("pocket")], false);
    for (let i = 0; i < 12; i++) crash(0, 25);
    expect(impacts().length).toBeGreaterThanOrEqual(12);
    expect(state.total).toBe(0);
    expect(damage.debris).toHaveLength(0);
    expect(sim.player.health.power).toBe(1);
    sim.dispose();
  });
});

test("only a real drop in damage makes a car as new, not news that is rounded", () => {
  const { sim, damage, crash, state } = setup();
  crash(0, 80 * KMH);
  const news = { ...state, zones: { ...state.zones }, lost: new Set(state.lost) };
  expect(damage.impose(sim.player, { ...news, total: state.total - 0.004 }).renewed).toBe(false);
  expect(damage.impose(sim.player, { ...news, total: 0.05, lost: new Set() }).renewed).toBe(true);
  sim.dispose();
});

test("one crash is one loud report, not one per physics step", () => {
  const { sim, crash, impacts } = setup();
  crash(0, 20);
  expect(impacts()[0]!.strength).toBeGreaterThan(15);
  expect(impacts().filter((i) => i.strength > 3)).toHaveLength(1);
  expect(impacts().length).toBeLessThan(6);
  sim.dispose();
});

describe("loose parts", () => {
  test("bumper first, bonnet later; they fly off, land and stay on the ground", () => {
    const { sim, damage, crash, run, events, state } = setup();
    const lost = () => events.flatMap((e) => (e.kind === "partLost" ? [e.part] : []));
    while (!lost().includes("bonnet") && !state.wrecked) crash(0, 80 * KMH);
    expect(lost()).toEqual(["frontBumper", "bonnet"]);
    expect(damage.debris.map((d) => d.part)).toEqual(["frontBumper", "bonnet"]);
    run(4);
    for (const { body } of damage.debris) {
      expect(body.translation().y).toBeGreaterThan(0);
      expect(body.translation().y).toBeLessThan(1.3);
    }
    const bodies = sim.world.bodies.len();
    damage.repair(sim.player);
    expect(damage.debris).toHaveLength(0);
    expect(sim.world.bodies.len()).toBe(bodies - 2);
    sim.dispose();
  });

  test("driving over a part doesn't upset a car", () => {
    const { sim, damage, crash, run } = setup();
    while (damage.debris.length === 0) crash(0, 80 * KMH);
    run(3);
    const part = damage.debris[0]!.body.translation();
    const start = part.z + 14;
    sim.player.place(new Vector3(part.x + 0.4, 0.55, start), 0);
    sim.player.body.setLinvel({ x: 0, y: 0, z: -25 }, true);
    let highest = 0;
    for (let i = 0; i < 0.45 / STEP; i++) {
      run(STEP);
      highest = Math.max(highest, sim.player.body.linvel().y);
    }
    expect(highest).toBeLessThan(1);
    expect(sim.player.speed).toBeGreaterThan(22);
    sim.dispose();
  });

  test("the number of parts is capped and dispose removes them all", () => {
    const { sim, damage, crash, events } = setup(Array.from({ length: 5 }, () => carSpec("breadbox")));
    const before = sim.world.bodies.len();
    for (const car of sim.cars) {
      for (let i = 0; i < 40 && !damage.state(car).wrecked; i++) crash((Math.PI / 2) * (i % 4), 24, car);
    }
    expect(events.filter((e) => e.kind === "partLost").length).toBeGreaterThan(18);
    expect(damage.debris).toHaveLength(18);
    expect(sim.world.bodies.len()).toBe(before + 18);
    damage.dispose();
    expect(sim.world.bodies.len()).toBe(before);
    sim.dispose();
  });
});
