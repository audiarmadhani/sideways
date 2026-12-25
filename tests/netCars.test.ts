import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, expect, test, vi } from "vitest";
import type { Car } from "../src/sim/car";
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

test("cars are where their drivers say they are", () => {
  const room = new FakeRoom(level, {}, 2, [0, 4, 6], FAR);
  const [a, b] = room.players;
  if (!a || !b) throw new Error("No players");
  const errors: number[] = [];
  const jumps: number[] = [];
  let last = where(b.slot(3));
  room.run(18, () => {
    if (a.together.time() < 1) { last = where(b.slot(3)); return; }
    for (let slot = 0; slot < 5; slot++) errors.push(apart(a.slot(slot), b.slot(slot)));
    const now = where(b.slot(3));
    const speed = new Vector3().copy(b.slot(3).body.linvel()).length();
    jumps.push(now.distanceTo(last) - speed / 60);
    last = now;
  });
  errors.sort((x, y) => x - y);
  const at = (share: number) => errors[Math.floor(errors.length * share)] ?? Infinity;
  console.info(`out by ${at(0.5).toFixed(2)} m half the time, ${at(0.95).toFixed(2)} m 5% of the time, ${at(0.999).toFixed(2)} m at worst; jerk ${Math.max(...jumps).toFixed(2)} m`);
  expect(at(0.5)).toBeLessThan(0.5);
  expect(at(0.95)).toBeLessThan(1.6);
  // Smooth on screen: never more than a hand's width further than its own speed explains.
  expect(jumps.toSorted((x, y) => y - x)[Math.floor(jumps.length * 0.01)]).toBeLessThan(0.12);
  expect(a.together.hud().race?.standings.map((s) => s.name)).toHaveLength(5);
});
