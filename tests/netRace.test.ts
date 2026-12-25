import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, expect, test, vi } from "vitest";
import { DRIVERS } from "../src/sim/ai/personality";
import type { Car } from "../src/sim/car";
import { rivalsFor } from "../src/sim/race";
import { trackLevel } from "../src/sim/track/trackLevel";
import { trackDef } from "../src/sim/track/tracks";
import { FakeRoom } from "./fakeRoom";

beforeAll(async () => {
  await RAPIER.init();
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
});

const level = trackLevel(trackDef("docks"));
const where = (car: Car) => new Vector3().copy(car.body.translation());
const FAR = { delay: 50, jitter: 30 };

test("everyone agrees on the result, and the AI drives on when its keeper leaves", () => {
  const room = new FakeRoom(level, {}, 3, [0, 4], FAR);
  const [a, b, c] = room.players;
  if (!a || !b || !c) throw new Error("No players");
  room.run(15);
  // The first player, who drives the AI cars, closes the window.
  a.hidden = true;
  room.others(1, { kind: "gone", race: 1, slot: 2 });
  room.setKeeper(2);
  room.run(1);
  const before = where(c.slot(0));
  room.run(4);
  expect(where(c.slot(0)).distanceTo(before)).toBeGreaterThan(15);
  room.run(75);
  const [x, y] = [b.together.results(), c.together.results()];
  if (x?.kind !== "race" || y?.kind !== "race") throw new Error("Nobody got home");
  expect(x.rows.map((r) => r.name)).toEqual(y.rows.map((r) => r.name));
  const times = (rows: typeof x.rows) => rows.filter((r) => !r.out).map((r) => r.total.toFixed(2));
  expect(times(x.rows)).toEqual(times(y.rows));
  expect(x.rows.filter((r) => !r.estimated)).toHaveLength(4);
  expect(x.rows.at(-1)).toMatchObject({ name: "P1", out: true });
  expect(new Set([x.position, y.position]).size).toBe(2);
});

test("once the race is over, reported times stand and nobody else gets home", () => {
  const room = new FakeRoom(level, {}, 2, [], FAR);
  const [a, b] = room.players;
  if (!a || !b || !level.track) throw new Error("No players");
  room.run(4.1);
  // The server says these right after each other when the last person finishes.
  a.together.hear({ kind: "finish", race: 1, slot: 1, total: 50, best: 50 });
  a.together.hear({ kind: "over", race: 1, time: 50.1, rows: [{ slot: 1, total: 50, best: 50, distance: 900 }, { slot: 0, total: null, best: null, distance: 4 }] });
  // The AI brings our own car home after that.
  const nearly = level.track.length - 3;
  const { position, heading } = level.track.pose(nearly);
  a.sim.cars[0]!.place(position, heading);
  a.together["race"].field.progress[0]!.adopt(nearly);
  room.run(4);
  const results = a.together.results();
  if (results?.kind !== "race") throw new Error("No results");
  expect(results.rows).toMatchObject([{ name: "P2", total: 50, estimated: false, out: false }, { name: "P1", out: true }]);
  expect(a.together.hud().race?.standings.map((s) => s.finished)).toEqual([true, false]);
});

test("a race that is called off with AI cars still out ends the same for everybody", () => {
  const room = new FakeRoom(level, { laps: 2 }, 2, [0, 4, 6], FAR);
  const [a, b] = room.players;
  if (!a || !b || !level.track) throw new Error("No players");
  room.run(7);
  // The leader has nearly done its first lap, so there is a best lap to agree on.
  const nearly = level.track.length - 20;
  const { position, heading } = level.track.pose(nearly);
  a.slot(0).place(position, heading);
  a.together["race"].field.progress[a.together["placeOf"](0)]!.adopt(nearly);
  room.run(5);
  const rows = () => room.players.map((p) => {
    const results = p.together.results();
    if (results?.kind !== "race") throw new Error("No results");
    return results.rows.map(({ player: _, ...row }) => row);
  });
  room.end();
  room.run(0.5);
  const [atA, atB] = rows();
  expect(atA).toEqual(atB);
  expect(atA?.filter((r) => r.estimated && !r.out)).toHaveLength(3);
  expect(atA?.some((r) => r.best !== null)).toBe(true);
  // The cars drive on behind the results, a little differently in each browser.
  room.run(12);
  expect(rows()).toEqual([atA, atA]);
});

test("whoever is still driving sees how long they have once somebody is home", () => {
  const room = new FakeRoom(level, {}, 2, [], FAR);
  const [a] = room.players;
  if (!a) throw new Error("No players");
  room.run(5);
  expect(a.together.hud().race?.lastCall).toBeNull();
  room.others(2, { kind: "last", race: 1, at: room.now + 60_000 });
  room.run(10);
  expect(a.together.hud().race?.lastCall).toBeCloseTo(50, 0);
  room.end();
  room.run(1);
  expect(a.together.hud().race?.lastCall).toBeNull();
});

test("a keeper whose clock is off doesn't make its cars deaf to the next keeper", () => {
  const room = new FakeRoom(level, {}, 3, [0], FAR);
  const [a, b, c] = room.players;
  if (!a || !b || !c) throw new Error("No players");
  room.run(10);
  const { x, y, z } = c.slot(0).body.translation();
  room.others(1, { kind: "move", race: 1, time: 1e9, cars: [[0, x, y, z, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]] });
  a.hidden = true;
  room.setKeeper(2);
  room.run(8);
  expect(where(c.slot(0)).distanceTo(where(b.slot(0)))).toBeLessThan(2);
});

test("a window that was hidden while an AI car crossed the line twice doesn't make up a lap of no time", () => {
  const room = new FakeRoom(level, { laps: 3 }, 2, [0], FAR);
  const [a, b] = room.players;
  if (!a || !b || !level.track) throw new Error("No players");
  room.run(6);
  b.hidden = true;
  for (const lap of [1, 2]) {
    const nearly = lap * level.track.length - 10;
    const { position, heading } = level.track.pose(nearly);
    a.slot(0).place(position, heading);
    a.together["race"].field.progress[a.together["placeOf"](0)]!.adopt(nearly);
    room.run(3);
  }
  b.hidden = false;
  room.run(1);
  // Both laps together took nearly all of the 9 seconds since the start.
  expect(b.together["race"].best(b.together["placeOf"](0))).toBeGreaterThan(3);
});

test("no AI driver shares a name or a colour with a person", () => {
  const def = trackDef("docks");
  const [first] = rivalsFor(def, []);
  const driver = DRIVERS[first ?? -1];
  if (!driver) throw new Error("No drivers");
  expect(rivalsFor(def, [{ name: driver.name.toUpperCase(), colour: "#000000" }])).not.toContain(first);
  expect(rivalsFor(def, [{ name: "Ann", colour: driver.colour }])).not.toContain(first);
});
