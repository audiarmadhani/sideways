import RAPIER from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3 } from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { AVERAGE, config, fullRace, soloDrives } from "../dev/ai-lab";
import { DIFFICULTIES } from "../src/game/contracts";
import { lapTimeOf, speedProfile } from "../src/sim/ai/pace";
import { SKILL } from "../src/sim/ai/personality";
import { linesFor } from "../src/sim/ai/racingLine";
import { CAR_SPECS, carSpec, tuningFor } from "../src/sim/carSpecs";
import type { Level } from "../src/sim/level";
import { Field } from "../src/sim/race/field";
import { Simulation, STEP } from "../src/sim/simulation";
import { TRACKS, type TrackId, trackDef } from "../src/sim/track/tracks";
import { trackLevel } from "../src/sim/track/trackLevel";

// Every car on every track in every weather takes many minutes: see dev/ai-sweep.test.ts.

beforeAll(() => RAPIER.init());

const built = new Map<TrackId, Level>();
function levelOf(id: TrackId): Level {
  const level = built.get(id) ?? trackLevel(trackDef(id));
  built.set(id, level);
  return level;
}

describe.each(TRACKS.map((t) => t.id))("racing line on %s", (id) => {
  const track = levelOf(id).track!;
  const { ideal, left, right } = linesFor(track);

  test("stays on the road and straightens the corners", () => {
    // Both measured from the path itself: the curvature of the samples is blurred, which hides part of the bending.
    const bending = (lateral: (i: number) => number) => {
      const path = track.samples.map((s, i) => track.point(s, lateral(i)).setY(0));
      return path.reduce((sum, p, i) => {
        const before = p.clone().sub(path.at(i - 1)!);
        const after = path[(i + 1) % path.length]!.clone().sub(p);
        return sum + before.angleTo(after) ** 2 / ((before.length() + after.length()) / 2);
      }, 0);
    };
    expect(bending((i) => ideal.lateral[i] ?? 0)).toBeLessThan(bending(() => 0) * 0.7);
    track.samples.forEach((s, i) => expect(Math.abs(ideal.lateral[i] ?? 0)).toBeLessThan(s.halfWidth));
  });

  test("the side lines leave room for two cars", () => {
    track.samples.forEach((_, i) => expect((right.lateral[i] ?? 0) - (left.lateral[i] ?? 0)).toBeGreaterThan(2.2));
  });

  test("each difficulty plans a clearly faster lap than the one before", () => {
    const tuning = tuningFor(carSpec("pocket"));
    const times = DIFFICULTIES.map((d) => lapTimeOf(ideal, speedProfile(track, ideal, tuning, "street", "clear", SKILL[d]), tuning, 1));
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeLessThan((times[i - 1] ?? 0) * 0.97);
  });
});

test.each([["coral", "snow"], ["docks", "clear"]] as const)("every car laps %s in the %s at the limit, alone and off the walls", (id, weather) => {
  const drives = soloDrives(levelOf(id), CAR_SPECS.map((spec) => ({ spec })), weather, "expert", 1);
  drives.forEach((drive, i) => {
    const { id: name, tuning } = CAR_SPECS[i]!;
    expect(drive.laps, name).toHaveLength(1);
    expect(drive.rescues, name).toBe(0);
    expect(drive.knocks, name).toBeLessThan(8);
    // A front-wheel-drive car only slides when its driver lifts off or pulls the handbrake.
    if (!("rearDrive" in tuning && tuning.rearDrive === 0)) expect(drive.widestSlide, name).toBeGreaterThan(10);
  });
});

describe("in trouble", () => {
  const level = levelOf("coral");
  const track = level.track!;
  const AT = 60;

  /** Seconds until the car is moving again, 60 m further on, and how often it had to be lifted. */
  function escape(put: (sim: Simulation) => void) {
    const sim = new Simulation(level, [{ spec: carSpec("bruiser"), pose: track.pose(AT) }]);
    put(sim);
    const field = new Field(sim, track, config(level, "clear", "hard"), [AVERAGE]);
    let step = 0;
    while (step < 40 / STEP && (field.progress[0]?.distance ?? 0) < AT + 60) {
      sim.step([field.drive(0, STEP)]);
      field.step(STEP);
      step++;
    }
    return { seconds: step * STEP, rescues: field.rescues };
  }

  test("turns round when facing backwards", () => {
    const { seconds, rescues } = escape((sim) => sim.player.place(track.pose(AT).position, track.pose(AT).heading + Math.PI));
    expect(rescues).toBe(0);
    expect(seconds).toBeLessThan(18);
  });

  test("backs out when its nose is against the wall", () => {
    const { seconds, rescues } = escape((sim) => {
      const sample = track.atDistance(AT);
      const toWall = sample.halfWidth + track.def.runoff - 2.3;
      sim.player.place(track.point(sample, toWall, 0.6), track.pose(AT).heading - Math.PI / 2);
    });
    expect(rescues).toBe(0);
    expect(seconds).toBeLessThan(18);
  });

  test("goes round a car that has stopped right in front of it", () => {
    const sim = new Simulation(level, [{ spec: carSpec("bruiser"), pose: track.pose(AT) }, { spec: carSpec("pocket"), pose: { ...track.pose(AT + 5.2), heading: track.pose(AT).heading + Math.PI / 2 } }]);
    const field = new Field(sim, track, config(level, "clear", "hard"), [AVERAGE, AVERAGE]);
    let step = 0;
    for (; step < 20 / STEP && (field.progress[0]?.distance ?? 0) < AT + 60; step++) {
      sim.step([field.drive(0, STEP), { throttle: 0, brake: 0, steer: 0, handbrake: true }]);
      field.step(STEP);
    }
    expect(field.rescues).toBe(0);
    expect(step * STEP).toBeLessThan(15);
    sim.dispose();
  });

  test("is put back on the road after landing on its roof", () => {
    const { seconds, rescues } = escape((sim) => {
      sim.player.body.setRotation(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI), true);
    });
    expect(rescues).toBe(1);
    expect(seconds).toBeLessThan(14);
  });
});

test("eight cars race a lap without a pile-up and everyone comes home", () => {
  const race = fullRace(levelOf("coral"), "clear", "hard", 1);
  expect(race.rows).toHaveLength(8);
  expect(race.rows.every((r) => r.finished)).toBe(true);
  expect(race.stoppedEarly).toBe(0);
  expect(race.rescues).toBeLessThanOrEqual(1);
});
