import { STOCK } from "../src/sim/parts";
import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { DIFFICULTIES, type GameEvent, type SessionConfig } from "../src/game/contracts";
import { type Car, type CarInput, IDLE } from "../src/sim/car";
import { carSpec, tuningFor } from "../src/sim/carSpecs";
import { DamageModel } from "../src/sim/damage";
import { createGetaway, getawayEntries, readBestCash } from "../src/sim/getaway";
import { saveBestCash } from "../src/sim/getaway/bestCash";
import { layoutKey } from "../src/sim/race/layout";
import { nextJob } from "../src/sim/getaway/jobs";
import { Police } from "../src/sim/getaway/police";
import { crossesRampBack, RoadFollower, roadGap } from "../src/sim/getaway/road";
import { CHALLENGES, deliveryCash, HEAT, heatAt, heatLevel, JOB, jobTime, POLICE_POOL, topUp } from "../src/sim/getaway/rules";
import { type Level, playground } from "../src/sim/level";
import { seeded } from "../src/sim/random";
import { Simulation, STEP } from "../src/sim/simulation";
import { TRACKS, type TrackId } from "../src/sim/track/tracks";
import { trackLevel } from "../src/sim/track/trackLevel";
import { strayOf } from "../src/sim/track/verge";
import { ScriptedDriver } from "./getawayDriver";

beforeAll(() => RAPIER.init());
afterEach(() => vi.unstubAllGlobals());

const { medium } = CHALLENGES;
const levels = new Map<TrackId, Level>(TRACKS.map((def) => [def.id, trackLevel(def)]));

function start(id: TrackId, seed: number) {
  const level = levels.get(id)!;
  const config: SessionConfig = {
    mode: "getaway", track: id, car: "pocket", colour: "#e8492e", setup: STOCK, laps: 1, rivals: 0, difficulty: "medium",
    conditions: { weather: "clear", time: "day" }, damage: true,
  };
  const sim = new Simulation(level, getawayEntries(config, level, tuningFor(carSpec(config.car))), config.conditions);
  const damage = new DamageModel(sim, true);
  const mode = createGetaway(sim, config, {
    seed,
    onDelivery: () => damage.repair(sim.player, 0.35),
    onPoliceJoin: (car) => damage.repair(car),
  });
  const events: GameEvent[] = [];
  let time = 0;
  /** Runs until the time is up, the run is over, or `until` says so. */
  const run = (seconds: number, input: () => CarInput, watch?: () => void, until?: () => boolean) => {
    for (const end = time + seconds; time < end && !mode.results() && !until?.(); time += STEP) {
      sim.step(mode.inputs(input()));
      events.push(...damage.afterStep(STEP), ...mode.afterStep(STEP));
      watch?.();
    }
  };
  const dispose = () => {
    mode.dispose();
    damage.dispose();
    sim.dispose();
  };
  return { level, track: level.track!, sim, damage, mode, events, run, dispose, driver: new ScriptedDriver(sim, mode) };
}

const at = (body: RAPIER.RigidBody) => new Vector3().copy(body.translation());

describe.each(TRACKS.map((t) => t.id))("on %s", (id) => {
  test("a decent driver delivers while the police behave", () => {
    // Now and then a run stays clear of them for two minutes, so they get three to show themselves.
    let nearest = Infinity;
    for (const seed of [1, 2, 3]) {
      const { track, sim, mode, events, run, driver, dispose } = start(id, seed);
      const police = sim.cars.slice(1).map((car) => ({ car, active: false, still: 0 }));
      expect(police).toHaveLength(6);
      expect(police.every(({ car }) => !car.active)).toBe(true);
      const delivered = () => events.some((e) => e.kind === "delivery");
      run(130, () => driver.input(), () => {
        const player = at(sim.player.body);
        const chasing = mode.sirens();
        for (const cop of police) {
          const { car } = cop;
          if (!car.active) {
            cop.active = false;
            continue;
          }
          const p = at(car.body);
          const distance = p.distanceTo(player);
          expect(Number.isFinite(distance)).toBe(true);
          if (!cop.active) {
            cop.active = true;
            cop.still = 0;
            expect(distance, "spawns out of sight").toBeGreaterThan(70);
          }
          if (!chasing.includes(car)) continue;
          nearest = Math.min(nearest, distance);
          cop.still = car.speed < 1 && distance > 25 && !parked(sim, car) ? cop.still + STEP : 0;
          expect(cop.still, "seconds stuck").toBeLessThan(6);
          const { lateral, sample } = track.locate(p);
          expect(Math.abs(lateral), "on the road, or near it where nothing holds a car").toBeLessThan(sample.halfWidth + strayOf(track.def) + 0.8);
        }
      }, () => delivered() && nearest < 10);
      expect(delivered()).toBe(true);
      dispose();
      if (nearest < 10) break;
    }
    expect(nearest, "police catch up").toBeLessThan(10);
  });

  test("a player who stops after the pickup is arrested", () => {
    const { sim, mode, events, run, driver, dispose } = start(id, 3);
    run(60, () => driver.input(), undefined, () => mode.hud().getaway!.carrying);
    expect(mode.hud().getaway!.carrying).toBe(true);
    let filling = 0;
    run(45, () => ({ ...IDLE, handbrake: true }), () => (filling += mode.hud().getaway!.busted > 0 ? STEP : 0));
    expect(mode.results()).toMatchObject({ kind: "getaway", reason: "busted", cash: 0, deliveries: 0, newBest: false });
    expect(events.at(-1)).toEqual({ kind: "busted" });
    expect(filling).toBeGreaterThan(2);
    expect(mode.marker()).toBeNull();
    // Nobody moves once it is over.
    expect(mode.inputs({ ...IDLE, throttle: 1 }).every((input) => input.handbrake && input.throttle === 0)).toBe(true);
    expect(sim.player.active).toBe(true);
    dispose();
  });

  test("from anywhere, stops are on calm road, at a sensible distance, and never past the back of a ramp", () => {
    const track = levels.get(id)!.track!;
    const random = seeded(5);
    for (let i = 0; i < track.samples.length * 2; i++) {
      const from = Math.floor(i / 2) * track.spacing;
      const { pickup, dropoff, metres } = nextJob(track, from, i % 2 === 0 ? 1 : -1, random);
      for (const [a, b, [least, most]] of [[from, pickup.s, JOB.pickup], [pickup.s, dropoff.s, JOB.dropoff]] as const) {
        const gap = roadGap(track, a, b);
        expect(Math.abs(gap)).toBeGreaterThan(track.length * least - 5);
        expect(Math.abs(gap)).toBeLessThan(track.length * most + 5);
        expect(crossesRampBack(track, a, gap)).toBe(false);
        const { lift, curvature } = track.atDistance(b);
        expect(lift).toBe(0);
        expect(Math.abs(curvature)).toBeLessThan(0.02);
      }
      expect(metres).toBeGreaterThan(track.length * 0.3);
      const { lateral, height, sample } = track.locate(dropoff.position);
      expect(Math.abs(lateral)).toBeLessThan(sample.halfWidth);
      expect(Math.abs(height)).toBeLessThan(0.1);
    }
  });
});

/** Standing across the road, as roadblocks do. */
function parked(sim: Simulation, car: Car): boolean {
  const { sample } = sim.level.track!.locate(at(car.body));
  const forward = new Vector3(-Math.sin(car.heading()), 0, -Math.cos(car.heading()));
  return Math.abs(forward.dot(sample.forward)) < 0.3;
}

describe("the end of a run", () => {
  test("nobody bothers a player before the first pickup, but the clock runs out", () => {
    const { mode, events, run, sim, dispose } = start("docks", 2);
    run(120, () => IDLE, () => {
      expect(mode.sirens()).toHaveLength(0);
      expect(mode.hud().getaway!.heat).toBe(0);
    });
    expect(mode.results()).toMatchObject({ reason: "time", cash: 0 });
    expect(events.at(-1)).toEqual({ kind: "timeUp" });
    expect(sim.cars.slice(1).some((car) => car.active)).toBe(false);
    dispose();
  });

  test("a wrecked car ends it", () => {
    const { mode, run, sim, dispose } = start("docks", 2);
    run(1, () => IDLE);
    sim.player.health.power = 0;
    run(1, () => IDLE);
    expect(mode.results()).toMatchObject({ reason: "wrecked" });
    dispose();
  });
});

describe("rescue", () => {
  test.each([1, -1])("puts the player on a free spot, facing the way they were going (%s)", (direction) => {
    const { track, sim, mode, run, dispose } = start("docks", 2);
    const s = 60;
    const pose = track.pose(s, 3, 0.55);
    sim.player.place(pose.position, direction > 0 ? pose.heading : pose.heading + Math.PI);
    sim.player.body.setLinvel(track.atDistance(s).forward.clone().multiplyScalar(6 * direction), true);
    run(0.1, () => IDLE);
    // Police on the centre line right there, and on both sides just behind.
    for (const [i, [back, lateral]] of [[0, 0], [-6, -2.6], [-6, 2.6]].entries()) {
      const spot = track.pose(s + back!, lateral!, 0.55);
      sim.cars[i + 1]!.setActive(true);
      sim.cars[i + 1]!.place(spot.position, spot.heading);
    }
    const rescue = mode.rescuePose(sim.player);
    for (const car of sim.cars.slice(1, 4)) expect(at(car.body).distanceTo(rescue.position)).toBeGreaterThan(4.5);
    const forward = new Vector3(-Math.sin(rescue.heading), 0, -Math.cos(rescue.heading));
    expect(forward.dot(track.locate(rescue.position).sample.forward) * direction).toBeGreaterThan(0.95);
    sim.recover(sim.player, rescue);
    let kick = 0;
    for (let i = 0; i < 60; i++) {
      sim.step([]);
      kick = Math.max(kick, ...sim.impacts.filter((hit) => hit.against === "car").map((hit) => hit.strength));
    }
    expect(kick).toBe(0);
    dispose();
  });
});

describe("police", () => {
  function patrol(id: TrackId) {
    const base = start(id, 1);
    const { sim, track } = base;
    const joined: number[] = [];
    const player = new RoadFollower(track, sim.player);
    const police = new Police(sim, track, player, seeded(4), (car) => {
      joined.push(sim.cars.indexOf(car));
      car.health.power = 1;
    });
    /** One step with a ghost of a player that slides along the road at a steady speed, through anything. */
    const slide = (s: number, speed: number, stars: number) => {
      const pose = track.pose(s);
      sim.player.place(pose.position, pose.heading);
      sim.player.body.setLinvel(track.atDistance(s).forward.clone().multiplyScalar(speed), true);
      sim.step([IDLE, ...police.inputs]);
      player.update();
      police.update(STEP, heatLevel(stars, medium), 1);
    };
    return { ...base, player, police, joined, slide };
  }

  test.each([
    ["wrecked", (car: Car): void => void (car.health.power = 0)],
    ["in the lake", (car: Car) => car.place(new Vector3(75, 1, 80), 0)],
    ["in the sea", (car: Car) => car.place(new Vector3(-190, 0, 0), 0)],
    ["on its roof", (car: Car) => car.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true)],
  ] as const)("a police car that ends up %s leaves the chase and is replaced", (_what, ruin) => {
    const { sim, police, slide, dispose } = patrol("coral");
    let s = 0;
    const drive = (seconds: number, until: () => boolean): void => {
      for (let t = 0; t < seconds && !until(); t += STEP) slide((s += 16 * STEP), 16, 1);
      expect(until()).toBe(true);
    };
    drive(20, () => police.chasing.length === 1);
    const lost = police.chasing[0]!;
    ruin(lost);
    drive(4, () => !police.chasing.includes(lost));
    drive(60, () => !lost.active);
    drive(30, () => police.chasing.length === 1);
    const { lateral, sample } = sim.level.track!.locate(at(police.chasing[0]!.body));
    expect(Math.abs(lateral)).toBeLessThan(sample.halfWidth);
    dispose();
  });

  test("roadblocks leave a gap a car fits through, and turn into a chase once passed", () => {
    const { sim, track, player, slide, dispose } = patrol("docks");
    let block: number | null = null;
    let passed = false;
    for (let t = 0; t < 60 && !passed; t += STEP) {
      slide(6 + t * 16, 16, 5);
      const across = sim.cars.slice(1).filter((car) => car.active && car.speed < 0.5 && parked(sim, car));
      if (block === null && across.length === 2) {
        const spots = across.map((car) => track.locate(at(car.body)));
        expect(Math.abs(spots[0]!.s - spots[1]!.s)).toBeLessThan(2.5);
        expect(at(across[0]!.body).distanceTo(player.position)).toBeGreaterThan(70);
        const wall = spots[0]!.sample.halfWidth + track.def.runoff;
        const [left, right] = spots.map((spot) => spot.lateral).sort((a, b) => a - b);
        const gaps = [left! - 2.02 + wall, right! - left! - 4.04, wall - right! - 2.02];
        expect(Math.max(...gaps)).toBeGreaterThan(4);
        block = spots[0]!.s;
      }
      passed = block !== null && roadGap(track, block, player.here.s) > 20 && across.length === 0;
    }
    expect(block).not.toBeNull();
    expect(passed).toBe(true);
    dispose();
  });

  test("two police cars coming up behind a stopped player hem it in without pushing it down the road", () => {
    const { sim, track, player, police, slide, dispose } = patrol("docks");
    for (let t = 0; t < 40 && police.chasing.length < 2; t += STEP) slide(6 + t * 16, 16, 2);
    const [far, near] = police.chasing;
    const s = 60;
    for (const [car, back] of [[sim.player, 0], [near!, 9], [far!, 16]] as const) {
      const { position, heading } = track.pose(s - back, 0, 0.55);
      car.place(position, heading);
    }
    const stopped = at(sim.player.body);
    let held = 0;
    for (let t = 0; t < 10; t += STEP) {
      sim.step([{ ...IDLE, handbrake: true }, ...police.inputs]);
      player.update();
      police.update(STEP, heatLevel(2, medium), 1);
      if (police.countWithin(6.5) > 0 && sim.player.speed < 1.8) held += STEP;
    }
    expect(at(sim.player.body).distanceTo(stopped)).toBeLessThan(15);
    expect(held).toBeGreaterThan(3);
    dispose();
  });

  test("a police car wedged against a player who wants to drive on makes room", () => {
    const { sim, track, player, police, slide, dispose } = patrol("docks");
    for (let t = 0; t < 40 && police.chasing.length < 1; t += STEP) slide(6 + t * 16, 16, 1);
    const [cop] = police.chasing;
    const sample = track.atDistance(60);
    const edge = sample.halfWidth + track.def.runoff;
    // Nose to the wall, with the police car flush against the door.
    const { heading } = track.pose(60);
    const nose = track.point(sample, edge - 2.6, 0.55);
    sim.player.place(nose, heading - Math.PI * 0.4);
    cop!.place(nose.clone().addScaledVector(sample.forward, -2.2), heading - Math.PI * 0.4);
    cop!.body.setLinvel(sample.forward.clone().multiplyScalar(4), true);
    let free = Infinity;
    for (let t = 0; t < 12 && free === Infinity; t += STEP) {
      // Rocks back and forth like anyone who is stuck.
      const back = t % 3 < 1.5;
      sim.step([{ ...IDLE, throttle: back ? 0 : 1, brake: back ? 1 : 0, steer: back ? -1 : 1 }, ...police.inputs]);
      player.update();
      police.update(STEP, heatLevel(1, medium), 1);
      if (at(cop!.body).distanceTo(at(sim.player.body)) > 6.5) free = t;
    }
    expect(free).toBeLessThan(5);
    dispose();
  });

  test("numbers never exceed the heat level, and lost cars come back fresh", () => {
    const { police, joined, slide, dispose } = patrol("coral");
    for (const [i, level] of HEAT.entries()) {
      for (let t = 0; t < 12; t += STEP) {
        // Faster than any police car, so they keep falling behind and being replaced.
        slide((i * 12 + t) * 45, 45, i + 1);
        expect(police.chasing.length).toBeLessThanOrEqual(level.cops);
      }
    }
    expect(joined.length).toBeGreaterThan(6);
    dispose();
  });
});

describe("rules", () => {
  test("heat climbs to five stars and no further, and every star is worse than the last", () => {
    expect([0, 0.99, 1, 3.5, 4, 40].map(heatAt)).toEqual([1, 1, 2, 4, 5, 5]);
    HEAT.slice(1).forEach((level, i) => {
      const before = HEAT[i]!;
      expect(level.cops).toBeGreaterThanOrEqual(before.cops);
      expect(level.closing).toBeGreaterThan(before.closing);
      expect(level.bust).toBeLessThan(before.bust);
    });
  });

  test("speed, heat and distance pay off", () => {
    expect(deliveryCash(30, 1, medium)).toBeGreaterThan(deliveryCash(10, 1, medium));
    expect(deliveryCash(30, 4, medium)).toBeGreaterThan(deliveryCash(30, 1, medium));
    expect(jobTime(700, 0, 1, medium)).toBeGreaterThan(jobTime(700, 6, 1, medium));
    expect(jobTime(700, 6, 0.6, medium)).toBeGreaterThan(jobTime(700, 6, 1, medium));
    expect(jobTime(700, 6, 1, medium)).toBeGreaterThan(jobTime(400, 6, 1, medium));
  });

  test("only so much time is saved for the next job", () => {
    expect(topUp(10, 60, medium)).toBe(70);
    expect(topUp(60, 60, medium)).toBe(60 + medium.saved);
  });

  test("every level gives less time and sharper police than the one before, and pays more", () => {
    DIFFICULTIES.slice(1).forEach((id, i) => {
      const harder = CHALLENGES[id];
      const easier = CHALLENGES[DIFFICULTIES[i]!];
      for (const deliveries of [0, 3, 12]) expect(jobTime(700, deliveries, 1, harder)).toBeLessThan(jobTime(700, deliveries, 1, easier));
      expect(topUp(99, 60, harder)).toBeLessThan(topUp(99, 60, easier));
      expect(deliveryCash(20, 2, harder)).toBeGreaterThan(deliveryCash(20, 2, easier));
      expect(harder.heat).toBeGreaterThan(easier.heat);
      HEAT.forEach((_, star) => {
        const [hard, soft] = [heatLevel(star + 1, harder), heatLevel(star + 1, easier)];
        expect(hard.cops).toBeGreaterThanOrEqual(soft.cops);
        expect(hard.cops).toBeLessThanOrEqual(POLICE_POOL);
        expect(hard.nerve).toBeGreaterThan(soft.nerve);
        expect(hard.bust).toBeLessThan(soft.bust);
      });
    });
    HEAT.forEach((level, star) => expect(heatLevel(star + 1, medium)).toEqual(level));
  });

  test("a getaway needs a road", () => {
    const { config } = { config: { car: "pocket" } as SessionConfig };
    expect(() => getawayEntries(config, playground(), tuningFor(carSpec("pocket")))).toThrow(/track/);
  });
});

describe("best cash", () => {
  function fakeStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    });
    return data;
  }

  test("keeps the highest amount for each track", () => {
    fakeStorage();
    expect(readBestCash()).toEqual({});
    saveBestCash("docks", 900);
    saveBestCash("coral", 300);
    saveBestCash("docks", 500);
    expect(readBestCash()).toEqual({ docks: 900, coral: 300 });
  });

  test("survives missing, blocked and broken storage", () => {
    vi.stubGlobal("localStorage", undefined);
    saveBestCash("docks", 900);
    expect(readBestCash()).toEqual({});
    fakeStorage({ "sideways.bestCash": "{oops" });
    expect(readBestCash()).toEqual({});
    fakeStorage({ "sideways.bestCash": JSON.stringify({ [layoutKey("docks")]: "lots", [layoutKey("coral")]: 40 }) });
    expect(readBestCash()).toEqual({ coral: 40 });
  });
});
