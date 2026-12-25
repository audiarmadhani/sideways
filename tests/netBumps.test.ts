import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, expect, test, vi } from "vitest";
import { type Car, IDLE } from "../src/sim/car";
import { trackLevel } from "../src/sim/track/trackLevel";
import { trackDef } from "../src/sim/track/tracks";
import { FakeRoom } from "./fakeRoom";

beforeAll(async () => {
  await RAPIER.init();
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
});

const level = trackLevel(trackDef("docks"));
const where = (car: Car) => new Vector3().copy(car.body.translation());
const apart = (a: Car, b: Car) => where(a).distanceTo(where(b));
const FAR = { delay: 50, jitter: 30 };

test("a shunt moves the other car on both screens", () => {
  const room = new FakeRoom(level, { laps: 3 }, 2, [], FAR);
  const [a, b] = room.players;
  if (!a || !b) throw new Error("No players");
  // The second stands still on the road, the first drives into the back of it.
  for (const p of room.players) p.driver = () => ({ ...IDLE, handbrake: true });
  room.run(4.3);
  const track = level.track!;
  const spot = track.pose(60);
  b.sim.cars[0]!.place(spot.position, spot.heading);
  room.run(1);
  const run = track.pose(30);
  a.sim.cars[0]!.place(run.position, run.heading);
  room.run(1);
  expect(apart(a.slot(1), b.slot(1))).toBeLessThan(0.3);
  const stood = where(b.slot(1));
  a.driver = () => ({ ...IDLE, throttle: 1 });
  let hits = 0;
  room.run(4, () => { hits += b.sim.impacts.filter((i) => i.against === "car" && i.car === b.sim.cars[0]).length; });
  expect(hits).toBeGreaterThan(0);
  expect(where(b.slot(1)).distanceTo(stood)).toBeGreaterThan(1);
  a.driver = b.driver;
  room.run(3);
  expect(apart(a.slot(0), b.slot(0))).toBeLessThan(0.3);
  expect(apart(a.slot(1), b.slot(1))).toBeLessThan(0.3);
});

test("half a second without news, a hidden window and a reset all sort themselves out", () => {
  const room = new FakeRoom(level, { laps: 3 }, 2, [], FAR);
  const [a, b] = room.players;
  if (!a || !b) throw new Error("No players");
  room.run(12);
  room.stalledUntil = room.now + 500;
  room.run(2);
  expect(apart(a.slot(0), b.slot(0))).toBeLessThan(2);

  // Put back on the road on top of nobody.
  const me = a.sim.cars[0]!;
  a.sim.recover(me, a.together.rescuePose(me));
  room.run(1.5);
  expect(apart(a.slot(0), b.slot(0))).toBeLessThan(1.5);

  a.hidden = true;
  room.others(1, { kind: "away", race: 1, slot: 0, on: true });
  room.run(2);
  expect(new Vector3().copy(b.slot(0).body.linvel()).length()).toBeLessThan(6);
  a.hidden = false;
  room.others(1, { kind: "away", race: 1, slot: 0, on: false });
  room.run(4);
  expect(apart(a.slot(0), b.slot(0))).toBeLessThan(1.5);
  expect(a.together.time()).toBeCloseTo(b.together.time(), 0);
});
