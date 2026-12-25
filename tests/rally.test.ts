import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { AVERAGE, config, fullRace, soloDrives } from "../dev/ai-lab";
import { DIFFICULTIES } from "../src/game/contracts";
import { carSpec } from "../src/sim/carSpecs";
import { waterAt } from "../src/sim/level";
import { Field } from "../src/sim/race/field";
import { Progress } from "../src/sim/race/progress";
import { Simulation, STEP } from "../src/sim/simulation";
import { RALLY_STAGES } from "../src/sim/track/rallyStages";
import type { TrackSample } from "../src/sim/track/track";
import { trackLevel } from "../src/sim/track/trackLevel";

beforeAll(() => RAPIER.init());

const FULL_GAS = { throttle: 1, brake: 0, steer: 0, handbrake: false };

describe.each(RALLY_STAGES.map((def) => [def.id, trackLevel(def)] as const))("%s", (id, level) => {
  const track = level.track!;
  const terrain = level.terrain!;
  const { samples } = track;

  test("is laid out like a rally stage", () => {
    expect(track.length).toBeGreaterThan(900);
    expect(track.length).toBeLessThan(1500);
    const heights = samples.map((s) => s.position.y);
    const climb = Math.max(...heights) - Math.min(...heights);
    expect(climb).toBeGreaterThan(15);
    expect(climb).toBeLessThan(30);
    for (const s of samples) {
      expect(s.halfWidth * 2).toBeGreaterThan(7.4);
      expect(s.halfWidth * 2).toBeLessThan(10.1);
    }
  });

  test("nothing solid stands within 1.5 m of the road, bridge rails apart", () => {
    const things = [...level.scatter.map((i) => i.position), ...level.barriers.flatMap((b) => b.points.filter((_, i) => !b.bridge[i]))];
    for (const p of things) {
      const { lateral, sample } = track.locate(p);
      expect(Math.abs(lateral) - sample.halfWidth, `${p.x.toFixed(0)}, ${p.z.toFixed(0)}`).toBeGreaterThan(1.5);
    }
  });

  test("every bridge has a rail on both sides", () => {
    for (const s of samples.filter((s) => s.bridge)) {
      for (const side of [-1, 1] as const) {
        const edge = track.point(s, side * (s.halfWidth + track.def.runoff));
        const near = level.barriers.some((b) => b.side === side && b.points.some((p) => p.distanceTo(edge) < 0.5));
        expect(near, `${side} at ${s.s.toFixed(0)} m`).toBe(true);
      }
    }
  });

  test("rails bend away from the road before they end", () => {
    for (const { points } of level.barriers) {
      for (const end of [points[0]!, points.at(-1)!]) {
        const { lateral, sample } = track.locate(end);
        expect(Math.abs(lateral) - sample.halfWidth, `at ${sample.s.toFixed(0)} m`).toBeGreaterThan(3);
      }
    }
  });

  test("a car can stand on the verge anywhere along the lap", () => {
    const places: { s: TrackSample; side: number }[] = [];
    for (let i = 0; i < samples.length; i += 40) {
      for (const side of [-1, 1]) if (!track.at(i).bridge && track.at(i).lift === 0) places.push({ s: track.at(i), side });
    }
    for (let from = 0; from < places.length; from += 12) {
      const batch = places.slice(from, from + 12);
      const spec = carSpec("pocket");
      const sim = new Simulation(level, batch.map(({ s, side }) => ({ spec, pose: { position: track.point(s, side * (s.halfWidth + 1.2), 1), heading: track.pose(s.s).heading } })));
      for (let i = 0; i < 120; i++) sim.step([]);
      sim.cars.forEach((car, i) => {
        const { s, side } = batch[i]!;
        const { height } = track.locate(new Vector3().copy(car.body.translation()));
        expect(car.isUpsideDown(), `${side} at ${s.s.toFixed(0)} m`).toBe(false);
        expect(height, `${side} at ${s.s.toFixed(0)} m`).toBeGreaterThan(-0.5);
        expect(height, `${side} at ${s.s.toFixed(0)} m`).toBeLessThan(1.6);
      });
      sim.dispose();
    }
  });

  test("distance keeps counting on the grass, but not across the infield", () => {
    const sim = new Simulation(level, [{ spec: carSpec("pocket"), pose: track.pose(60) }]);
    const progress = new Progress(sim.player, track);
    const put = (x: number, z: number) => {
      sim.player.body.setTranslation({ x, y: terrain.heightAt(x, z) + 0.6, z }, true);
      progress.step(STEP);
    };
    // 1.5 m at a time, 12 m off the road.
    for (let s = 60; s < 80; s += 1.5) {
      const p = track.point(track.atDistance(s), (track.at(0).halfWidth + 12) * (id === "timber" ? 1 : -1));
      put(p.x, p.z);
    }
    expect(progress.offTrack).toBe(false);
    expect(progress.distance).toBeGreaterThan(74);

    // Straight across to the far side of the lap.
    const from = progress.distance;
    const here = track.atDistance(80).position;
    const there = track.atDistance(track.length * 0.6).position;
    const steps = Math.ceil(here.distanceTo(there) / 1.5);
    for (let i = 0; i <= steps; i++) put(here.x + ((there.x - here.x) * i) / steps, here.z + ((there.z - here.z) * i) / steps);
    expect(progress.distance).toBeLessThan(from + 60);
    sim.dispose();
  });

  test("a car lost among the trees gets back to the road", () => {
    const home = track.atDistance(track.length * 0.45);
    const lost = track.point(home, home.halfWidth + 14);
    const sim = new Simulation(level, [{ spec: carSpec("bruiser"), pose: { position: lost.setY(terrain.heightAt(lost.x, lost.z) + 1), heading: 1 } }]);
    const field = new Field(sim, track, config(level, "clear", "hard"), [AVERAGE]);
    const start = field.progress[0]!.distance;
    let step = 0;
    while (step < 50 / STEP && field.progress[0]!.distance < start + 60) {
      sim.step([field.drive(0, STEP)]);
      field.step(STEP);
      step++;
    }
    expect(step * STEP).toBeLessThan(35);
    sim.dispose();
  });

  test.each(DIFFICULTIES)("eight cars race a lap on %s and everyone comes home", (difficulty) => {
    const race = fullRace(level, "clear", difficulty, 1);
    console.log(id, difficulty, `rescues ${race.rescues}: ${race.rescuedAt.join("; ")}`, race.rows.map((r) => `${r.name} ${r.total.toFixed(1)}`).join(", "));
    expect(race.rows.every((r) => r.finished)).toBe(true);
    expect(race.rescues).toBeLessThanOrEqual(2);
  });

  test.each(["clear", "rain", "snow"] as const)("a standard car flies, slides and stays on the road alone, %s", (weather) => {
    const specs = ["pocket", "sabre", "bruiser", "wasp"] as const;
    soloDrives(level, specs.map((car) => ({ spec: carSpec(car) })), weather, "hard", 1).forEach((drive, i) => {
      console.log(id, weather, specs[i], drive.laps.map((t) => t.toFixed(1)).join(" "), `rescues ${drive.rescues}, knocks ${drive.knocks.toFixed(1)} at ${[...drive.knockedAt.keys()].join(" ")}, slide ${drive.widestSlide.toFixed(0)}, sideways ${(drive.sliding * 100).toFixed(0)}%`);
      expect(drive.laps, specs[i]).toHaveLength(1);
      expect(drive.rescues, specs[i]).toBe(0);
      expect(drive.widestSlide, specs[i]).toBeGreaterThan(10);
    });
  });
});

test("the jumps throw a car in the air", () => {
  for (const def of RALLY_STAGES) {
    const level = trackLevel(def);
    const track = level.track!;
    const runUps = def.ramps.map(({ at }) => at * track.length - 19);
    const sim = new Simulation(level, runUps.map((s) => ({ spec: carSpec("pocket"), pose: track.pose(s) })));
    for (let i = 0; i < 40; i++) sim.step([]);
    sim.cars.forEach((car, i) => car.body.setLinvel(track.atDistance(runUps[i]!).forward.clone().multiplyScalar(24), true));
    const longest = runUps.map(() => 0);
    for (let i = 0; i < 200; i++) {
      sim.step(sim.cars.map(() => FULL_GAS));
      sim.cars.forEach((car, k) => (longest[k] = Math.max(longest[k]!, car.airTime)));
    }
    console.log(def.id, "seconds in the air:", longest.map((t) => t.toFixed(2)).join(" "));
    for (const [i, t] of longest.entries()) expect(t, `${def.id} ${def.ramps[i]!.at}`).toBeGreaterThan(0.15);
    sim.dispose();
  }
});

test("a jump taken flat out counts, however high it goes", () => {
  const level = trackLevel(RALLY_STAGES[1]);
  const track = level.track!;
  const sim = new Simulation(level, [{ spec: carSpec("pocket"), pose: track.pose(72) }]);
  for (let i = 0; i < 20; i++) sim.step([]);
  sim.player.body.setLinvel(track.atDistance(72).forward.clone().multiplyScalar(46), true);
  const progress = new Progress(sim.player, track);
  let flown = 0;
  for (let i = 0; i < 4 / STEP && (flown < 1 || sim.player.airTime > 0); i++) {
    sim.step([FULL_GAS]);
    progress.step(STEP);
    flown = Math.max(flown, sim.player.airTime);
  }
  expect(flown).toBeGreaterThan(1);
  expect(progress.offTrack).toBe(false);
  expect(progress.distance).toBeCloseTo(track.locate(new Vector3().copy(sim.player.body.translation())).s, 0);
  sim.dispose();
});

test("the ford is wet and shallow", () => {
  const level = trackLevel(RALLY_STAGES[1]);
  const wet = level.track!.samples.filter((s) => {
    const water = waterAt(level, s.position.x, s.position.z);
    return !s.bridge && water !== null && water > s.position.y;
  });
  expect(wet.length).toBeGreaterThan(3);
  for (const s of wet) expect(waterAt(level, s.position.x, s.position.z)! - s.position.y).toBeLessThan(0.35);
});
