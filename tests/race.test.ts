import { STOCK } from "../src/sim/parts";
import RAPIER from "@dimforge/rapier3d-compat";
import { Matrix4, Quaternion, Vector3 } from "three";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { GameEvent, ModeLogic, SessionConfig } from "../src/game/contracts";
import { type CarInput, IDLE } from "../src/sim/car";
import { carSpec, tuningFor } from "../src/sim/carSpecs";
import { playground } from "../src/sim/level";
import { createPractice, createRace, createTrial, DriftScorer, raceEntries, readBestLaps } from "../src/sim/race";
import { Ghost } from "../src/sim/race/ghost";
import { Progress } from "../src/sim/race/progress";
import { saveBestLap } from "../src/sim/race/records";
import { Simulation, STEP } from "../src/sim/simulation";
import { trackDef } from "../src/sim/track/tracks";
import { trackLevel } from "../src/sim/track/trackLevel";

beforeAll(() => RAPIER.init());

/** Rapier needs a moment with trimeshes, so the level is shared and never changed. */
const level = trackLevel(trackDef("docks"));
const track = level.track!;
const lap = track.length;

const CONFIG: SessionConfig = {
  mode: "race", track: "docks", car: "pocket", colour: "#ff0000", setup: STOCK, laps: 2, rivals: 7, difficulty: "medium",
  conditions: { weather: "clear", time: "day" }, damage: false,
};
const FLAT_OUT: CarInput = { ...IDLE, throttle: 1 };

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

function oneCar(mode: SessionConfig["mode"] = "trial") {
  const sim = new Simulation(level, [{ spec: carSpec("pocket") }]);
  return { sim, config: { ...CONFIG, mode } };
}

/** Slides a car along the road without any driving, `speed` metres per second. */
function carry(logic: ModeLogic, sim: Simulation, from: number, to: number, speed: number, look?: () => void): GameEvent[] {
  const events: GameEvent[] = [];
  const steps = Math.ceil(Math.abs(to - from) / (speed * STEP));
  for (let i = 1; i <= steps; i++) {
    const s = from + ((to - from) * i) / steps;
    const sample = track.atDistance(s);
    const beyond = s - Math.round(s / track.spacing) * track.spacing;
    sim.player.place(track.point(sample, 0, 0.5).addScaledVector(sample.forward, beyond), track.pose(s).heading);
    // Flat on the road, also where the road climbs. A level car on a slope has wheels in the air.
    sim.player.body.setRotation(new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(sample.right, sample.up, sample.forward.clone().negate())), true);
    sim.player.body.setLinvel(sample.forward.clone().multiplyScalar(speed), true);
    sim.player.step(IDLE, STEP);
    events.push(...logic.afterStep(STEP));
    look?.();
  }
  return events;
}

describe("progress around the track", () => {
  const follow = () => {
    const { sim } = oneCar();
    const progress = new Progress(sim.player, track);
    const go = (from: number, to: number, stride = 0.3) => {
      const steps = Math.ceil(Math.abs(to - from) / stride);
      for (let i = 0; i <= steps; i++) {
        const { position, heading } = track.pose(from + ((to - from) * i) / steps);
        sim.player.place(position, heading);
        progress.step(STEP);
      }
    };
    return { sim, progress, go };
  };

  test("a lap forwards counts, going back over the line doesn't", () => {
    const { progress, go } = follow();
    go(-6, lap + 5);
    expect(progress.furthest).toBeCloseTo(lap + 5, -1);
    const before = progress.furthest;
    go(lap + 5, lap - 40);
    go(lap - 40, lap + 5);
    expect(progress.furthest).toBeLessThan(before + 2);
    expect(progress.distance).toBeCloseTo(before, -1);
  });

  test("backing over the line from the grid earns nothing", () => {
    const { progress, go } = follow();
    go(-6, 10);
    go(10, -60);
    expect(progress.furthest).toBeLessThan(12);
    expect(progress.distance).toBeLessThan(-50);
  });

  test("jumping to another part of the track counts for nothing until the car comes back", () => {
    const { progress, go } = follow();
    go(-6, 50);
    go(400, 700);
    expect(progress.offTrack).toBe(true);
    expect(progress.furthest).toBeLessThan(60);
    go(52, 120);
    expect(progress.offTrack).toBe(false);
    expect(progress.furthest).toBeGreaterThan(110);
  });

  test("facing the wrong way is noticed after about a second", () => {
    const { sim, progress, go } = follow();
    go(-6, 50);
    const { position, heading } = track.pose(50);
    sim.player.place(position, heading + Math.PI);
    for (let i = 0; i < 0.8 / STEP; i++) progress.step(STEP);
    expect(progress.wrongWay).toBe(false);
    for (let i = 0; i < 0.4 / STEP; i++) progress.step(STEP);
    expect(progress.wrongWay).toBe(true);
    sim.player.place(position, heading);
    progress.step(STEP);
    expect(progress.wrongWay).toBe(false);
  });
});

describe("race", () => {
  const start = (more: Partial<SessionConfig> = {}) => {
    const config = { ...CONFIG, ...more };
    const lineup = raceEntries(config, level, tuningFor(carSpec(config.car)));
    const sim = new Simulation(level, lineup.entries, config.conditions);
    return { sim, lineup, race: createRace(sim, config, lineup) };
  };

  test("the player starts last, in front of nobody, among cars with their own colours", () => {
    const { lineup, race } = start();
    expect(lineup.entries).toHaveLength(8);
    expect(lineup.entries[0]?.pose?.position.distanceTo(track.gridSlot(7).position)).toBeLessThan(0.01);
    expect(new Set(lineup.drivers.map((d) => d.colour)).size).toBe(8);
    expect(new Set(lineup.entries.map((e) => e.spec.id)).size).toBeGreaterThan(4);
    expect(race.hud().race?.position).toBe(8);
  });

  test("cars are held for three seconds, then the lights go out", () => {
    const { sim, race } = start();
    const before = sim.cars.map((c) => new Vector3().copy(c.body.translation()).setY(0));
    const seen: number[] = [];
    const step = () => {
      sim.step(race.inputs(FLAT_OUT));
      for (const e of race.afterStep(STEP)) if (e.kind === "countdown") seen.push(e.left);
    };
    for (let i = 0; i < 2.95 / STEP; i++) step();
    expect(seen).toEqual([3, 2, 1]);
    expect(race.hud().countdown).toBe(1);
    sim.cars.forEach((c, i) => expect(before[i]?.distanceTo(new Vector3().copy(c.body.translation()).setY(0))).toBeLessThan(0.1));
    for (let i = 0; i < 1.5 / STEP; i++) step();
    expect(seen).toEqual([3, 2, 1, 0]);
    expect(sim.player.speed).toBeGreaterThan(5);
  });

  test("laps, positions and the finish", () => {
    const { sim, race } = start();
    for (let i = 0; i <= 3 / STEP; i++) race.afterStep(STEP);
    const events = carry(race, sim, -40, lap - 10, 60);
    expect(events).toEqual([]);
    expect(race.hud().race).toMatchObject({ lap: 1, laps: 2, position: 1, lastLap: null });
    const rest = carry(race, sim, lap - 10, lap * 2 + 5, 60);
    expect(rest.map((e) => e.kind)).toEqual(["lap", "lap", "finish"]);
    expect(rest.at(-1)).toEqual({ kind: "finish", position: 1 });
    expect(rest[0]).toMatchObject({ last: false });
    expect(rest[1]).toMatchObject({ last: true });

    const hud = race.hud().race!;
    expect(hud.lastLap).toBeCloseTo(lap / 60, 1);
    expect(hud.lapTime).toBeCloseTo(hud.lastLap!, 5);
    const results = race.results();
    if (results?.kind !== "race") throw new Error("No race results");
    expect(results.position).toBe(1);
    expect(results.rows).toHaveLength(8);
    expect(results.rows[0]).toMatchObject({ player: true, name: "You" });
    for (const row of results.rows.slice(1)) expect(row.total).toBeGreaterThan(results.rows[0]!.total!);
    expect(readBestLaps()["docks"]).toBeCloseTo(hud.lastLap!, 5);
  });

  test("gaps are measured from when the leader passed the same place", () => {
    const { sim, race } = start({ rivals: 1 });
    const rival = sim.cars[1]!;
    for (let i = 0; i <= 3 / STEP; i++) race.afterStep(STEP);
    // Both at 20 m/s, the rival 30 m behind.
    const gaps: number[] = [];
    for (let i = 0; i < 6 / STEP; i++) {
      const s = i * STEP * 20;
      const a = track.pose(s), b = track.pose(s - 30);
      sim.player.place(a.position, a.heading);
      rival.place(b.position, b.heading);
      race.afterStep(STEP);
      if (s > 60) gaps.push(race.hud().race?.standings[1]?.gap ?? Infinity);
    }
    expect(Math.min(...gaps)).toBeGreaterThan(1.35);
    expect(Math.max(...gaps)).toBeLessThan(1.65);
    const { standings } = race.hud().race!;
    expect(standings.map((s) => s.player)).toEqual([true, false]);
    expect(standings[0]?.gap).toBe(0);
    expect(standings[1]?.gap).toBeCloseTo(1.5, 0);
  });

  test("the last of many easy rivals waits for a player it is level with, a lone one races on", () => {
    const urgeWhenLevel = (rivals: number) => {
      const { sim, race } = start({ rivals, difficulty: "easy" });
      for (let i = 0; i <= 3 / STEP; i++) race.afterStep(STEP);
      const { position, heading } = track.pose(-6);
      sim.cars.forEach((car) => car.place(position, heading));
      for (let i = 0; i < 1 / STEP; i++) race.afterStep(STEP);
      race.inputs(FLAT_OUT);
      return race.field.pilot(rivals).urge;
    };
    expect(urgeWhenLevel(7)).toBeLessThan(0.9);
    expect(urgeWhenLevel(1)).toBeGreaterThanOrEqual(1);
  });

  test.each([10, 40, 120])("going back %i metres and being put back on the road doesn't cost a lap", (back) => {
    const { sim, race } = start({ rivals: 0, laps: 2 });
    for (let i = 0; i <= 3 / STEP; i++) race.afterStep(STEP);
    carry(race, sim, -6, 200, 40);
    carry(race, sim, 200, 200 - back, 20);
    const put = track.locate(race.rescuePose(sim.player).position).s;
    expect(put).toBeGreaterThan(180);
    const events = carry(race, sim, put, 2 * lap + 5, 40);
    expect(events.filter((e) => e.kind === "lap")).toHaveLength(2);
    expect(race.results()).not.toBeNull();
  });

  test.each([
    ["with", false, true],
    ["without", false, false],
    ["against a quicker record, with", true, true],
  ])("only a lap better than any before counts as the best, %s somewhere to keep records", (_, record, keeps) => {
    if (!keeps) vi.stubGlobal("localStorage", undefined);
    const { sim, race } = start({ rivals: 0, laps: 3 });
    if (record) saveBestLap(track.def.id, 5);
    for (let i = 0; i <= 3 / STEP; i++) race.afterStep(STEP);
    const events = [carry(race, sim, -6, lap + 1, 40), carry(race, sim, lap + 1, 2 * lap + 1, 30), carry(race, sim, 2 * lap + 1, 3 * lap + 5, 50)].flat();
    expect(events.flatMap((e) => (e.kind === "lap" ? [e.best] : []))).toEqual(record ? [false, false, false] : [true, false, true]);
    expect(race.results()).toMatchObject({ newBest: !record });
  });

  test("a rescued car goes back to where it was, but never on top of another", () => {
    const { sim, race } = start({ rivals: 3 });
    for (let i = 0; i <= 3 / STEP; i++) race.afterStep(STEP);
    carry(race, sim, -20, 300, 40);
    for (let i = 1; i <= 3; i++) {
      const p = track.pose(300 - (i - 1) * 4, i === 2 ? 2.6 : 0);
      sim.cars[i]!.place(p.position, p.heading);
    }
    const pose = race.rescuePose(sim.player);
    const here = track.locate(pose.position);
    expect(here.s).toBeGreaterThan(270);
    expect(here.s).toBeLessThan(303);
    expect(Math.abs(here.lateral)).toBeLessThan(4);
    for (const other of sim.cars.slice(1)) expect(pose.position.distanceTo(new Vector3().copy(other.body.translation()))).toBeGreaterThan(4.5);
  });
});

describe("time trial", () => {
  test("records a ghost, races it, and finds it again next time", () => {
    const { sim, config } = oneCar();
    const trial = createTrial(sim, config);
    expect(trial.ghost()).toBeNull();
    expect(carry(trial, sim, -40, lap - 5, 40)).toEqual([]);
    const [first] = carry(trial, sim, lap - 5, lap + 2, 40);
    expect(first).toMatchObject({ kind: "lap", best: true });
    expect(first?.kind === "lap" && first.time).toBeCloseTo(lap / 40, 1);

    // A faster second lap pulls ahead of the ghost.
    carry(trial, sim, lap + 2, lap * 1.5, 50);
    const hud = trial.hud().race!;
    expect(hud.laps).toBeNull();
    expect(hud.delta).toBeCloseTo((lap / 2) * (1 / 50 - 1 / 40), 0);
    const ghost = track.locate(trial.ghost()!.pose.position);
    expect(ghost.s).toBeCloseTo((lap / 2) * (40 / 50), -1);
    trial.dispose();

    const again = createTrial(sim, config);
    expect(again.hud().race?.bestLap).toBeCloseTo(lap / 40, 1);
    expect(readBestLaps()["docks"]).toBeCloseTo(lap / 40, 1);
  });

  test("a lap from an older layout of the track is forgotten", () => {
    store.set("sideways.bestLaps", '{"docks":31.5,"docks@old":30}');
    store.set("sideways.ghost.docks.clear", JSON.stringify({ time: 30, data: new Array(16).fill(1) }));
    expect(readBestLaps()).toEqual({});
    const { sim, config } = oneCar();
    expect(createTrial(sim, config).hud().race?.bestLap).toBeNull();
  });

  test("survives storage that is broken or full of rubbish", () => {
    store.set(Ghost.key("docks", "clear"), '{"time":5,"data":[1,"x"]}');
    store.set("sideways.bestLaps", "not json");
    const { sim, config } = oneCar();
    expect(createTrial(sim, config).hud().race?.bestLap).toBeNull();
    expect(readBestLaps()).toEqual({});
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } });
    const trial = createTrial(sim, config);
    expect(carry(trial, sim, -40, lap + 2, 60)).toHaveLength(1);
  });
});

describe("drift scoring", () => {
  const slide = () => {
    const sim = new Simulation(playground(), [{ spec: carSpec("pocket"), pose: { position: new Vector3(40, 0.75, 100), heading: 0 } }]);
    const scorer = new DriftScorer(sim.player);
    const banked: number[] = [];
    const drive = (seconds: number, input: CarInput) => {
      for (let i = 0; i < seconds / STEP; i++) {
        sim.step([input]);
        const event = scorer.step(STEP);
        if (event?.kind === "driftBanked") banked.push(event.points);
      }
    };
    drive(2.2, FLAT_OUT);
    return { scorer, banked, drive };
  };

  test("a slide is banked half a second after it ends", () => {
    const { scorer, banked, drive } = slide();
    expect(scorer.combo).toBe(0);
    drive(1.6, { ...FLAT_OUT, steer: -1 });
    const { combo } = scorer;
    expect(combo).toBeGreaterThan(100);
    drive(2, FLAT_OUT);
    expect(banked).toHaveLength(1);
    expect(banked[0]).toBeGreaterThanOrEqual(combo);
    expect(scorer.total).toBe(banked[0]);
    expect(scorer.combo).toBe(0);
  });

  test("a hard hit loses it", () => {
    const { scorer, banked, drive } = slide();
    drive(1.6, { ...FLAT_OUT, steer: -1 });
    scorer.spoil();
    expect(scorer.combo).toBe(0);
    expect(banked).toEqual([]);
  });
});

test("practice works with and without a track", () => {
  const pad = new Simulation(playground(), [{ spec: carSpec("pocket") }]);
  const onPad = createPractice(pad, { ...CONFIG, mode: "practice", track: "testpad" });
  onPad.afterStep(STEP);
  expect(onPad.hud().race).toBeNull();
  expect(onPad.rescuePose(pad.player).position.y).toBeCloseTo(0.8, 1);
  const { sim, config } = oneCar("practice");
  const onTrack = createPractice(sim, config);
  carry(onTrack, sim, -6, 200, 30);
  expect(track.locate(onTrack.rescuePose(sim.player).position).s).toBeGreaterThan(150);
});
