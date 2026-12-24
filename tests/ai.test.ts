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
  const bending = (line: typeof ideal) => line.curvature.reduce((sum, k, i) => sum + k * k * (line.step[i] ?? 0), 0);

  test("stays on the road and straightens the corners", () => {
    const centre = track.samples.reduce((sum, s) => sum + s.curvature ** 2 * track.spacing, 0);
    expect(bending(ideal)).toBeLessThan(centre * 0.7);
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
    const name = CAR_SPECS[i]?.id;
    expect(drive.laps, name).toHaveLength(1);
    expect(drive.rescues, name).toBe(0);
    expect(drive.knocks, name).toBeLessThan(8);
    expect(drive.widestSlide, name).toBeGreaterThan(10);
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
