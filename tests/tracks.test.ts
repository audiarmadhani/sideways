import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { Simulation } from "../src/sim/simulation";
import { carSpec } from "../src/sim/carSpecs";
import { Track } from "../src/sim/track/track";
import { TRACKS, trackDef } from "../src/sim/track/tracks";
import { trackLevel } from "../src/sim/track/trackLevel";

beforeAll(() => RAPIER.init());

describe.each(TRACKS.map((def) => [def.id, trackLevel(def)] as const))("%s", (_id, level) => {
  const track = level.track!;
  const terrain = level.terrain!;

  test("corners and hills are drivable", () => {
    expect(track.length).toBeGreaterThan(700);
    for (const s of track.samples) {
      expect(1 / Math.max(Math.abs(s.curvature), 1e-6), `corner radius at ${s.s.toFixed(0)} m`).toBeGreaterThan(s.halfWidth + 2);
      expect(Math.abs(s.forward.y), `slope at ${s.s.toFixed(0)} m`).toBeLessThan(0.225);
    }
  });

  test("ground never pokes through the road, and meets it at the edges", () => {
    for (const s of track.samples) {
      for (const k of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) {
        const p = track.point(s, k * s.halfWidth);
        const gap = p.y - terrain.heightAt(p.x, p.z);
        expect(gap, `at ${s.s.toFixed(0)} m, ${k}`).toBeGreaterThan(0.02);
      }
      if (s.bridge || s.lift > 0 || track.at(s.index + 4).bridge || track.at(s.index - 4).bridge) continue;
      for (const side of [-1, 1]) {
        const p = track.point(s, side * (s.halfWidth + 2.2));
        if (terrain.distanceToRoad(p.x, p.z) < 2) continue;
        expect(Math.abs(p.y - terrain.heightAt(p.x, p.z)), `edge step at ${s.s.toFixed(0)} m`).toBeLessThan(0.7);
      }
    }
  });

  test("where the road crosses itself there is room to drive under", () => {
    for (const a of track.samples) {
      for (const b of track.samples) {
        const apart = Math.min(Math.abs(a.index - b.index), track.samples.length - Math.abs(a.index - b.index));
        if (apart < 25) continue;
        const flat = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
        if (flat < a.halfWidth + b.halfWidth + 1) {
          expect(Math.abs(a.position.y - b.position.y), `${a.s.toFixed(0)} m and ${b.s.toFixed(0)} m`).toBeGreaterThan(5);
        }
      }
    }
  });

  test("ground stays well below the bridges", () => {
    for (const s of track.samples) {
      if (![-3, -2, -1, 0, 1, 2, 3].every((k) => track.at(s.index + k).bridge)) continue;
      for (const k of [-1, -0.5, 0, 0.5, 1]) {
        const p = track.point(s, k * s.halfWidth);
        expect(p.y - terrain.heightAt(p.x, p.z), `at ${s.s.toFixed(0)} m, ${k}`).toBeGreaterThan(track.def.style === "circuit" && p.y > 6 ? 0.9 : 0.02);
      }
    }
  });

  test("no barrier, tree or container stands on the road", () => {
    const solid = [...level.barriers.flatMap((b) => b.points), ...level.scatter.map((i) => i.position)];
    for (const p of solid) {
      const here = track.locate(p);
      if (Math.abs(here.height) > 4) continue;
      expect(Math.abs(here.lateral), `at ${here.s.toFixed(0)} m`).toBeGreaterThan(here.sample.halfWidth);
    }
  });

  test("every corner is a right angle", () => {
    const { points } = track.def;
    points.forEach((p, i) => {
      const next = points[(i + 1) % points.length]!;
      expect(Math.min(Math.abs(next.x - p.x), Math.abs(next.z - p.z))).toBe(0);
    });
  });

  test("walls run along almost the whole lap of a circuit, and only here and there on a rally stage", () => {
    const walled = level.barriers.reduce((sum, b) => sum + b.points.length, 0);
    if (track.def.style === "rally") {
      expect(walled).toBeLessThan(track.samples.length * 2 * 0.2);
      return;
    }
    expect(walled).toBeGreaterThan(track.samples.length * 2 * 0.95);
  });

  test("the walls of a circuit are as high above the road on the outside of a banked corner as anywhere", () => {
    if (track.def.style === "rally") return;
    for (const { points, side } of level.barriers) {
      for (const p of points) {
        const { sample } = track.locate(p);
        const edge = track.point(sample, side * (sample.halfWidth + track.def.runoff));
        expect(Math.abs(p.y - edge.y + sample.lift), `at ${sample.s.toFixed(0)} m`).toBeLessThan(0.1);
      }
    }
  });

  test("eight cars fit on the grid and settle on their wheels", () => {
    const spec = carSpec("pocket");
    const sim = new Simulation(level, Array.from({ length: 8 }, (_, i) => ({ spec, pose: track.gridSlot(i) })));
    for (let i = 0; i < 150; i++) sim.step([]);
    sim.cars.forEach((car, i) => {
      expect(car.wheels.every((w) => w.grounded), `car ${i}`).toBe(true);
      expect(new Vector3().copy(car.body.translation()).distanceTo(track.gridSlot(i).position)).toBeLessThan(0.6);
    });
    sim.dispose();
  });
});

/** Places on the lap where the car leaves the ground or goes light, at least 60 m apart. */
function crestsOf(track: Track): number[] {
  const out: number[] = [];
  for (const s of track.samples) {
    const bend = (track.at(s.index - 2).position.y - 2 * s.position.y + track.at(s.index + 2).position.y) / (2 * track.spacing) ** 2;
    if (bend < -0.008 && s.s - (out.at(-1) ?? -99) > 60) out.push(s.s);
  }
  return out;
}

describe.each([["coral", 18], ["maple", 18], ["frost", 18], ["docks", 8]] as const)("the hills of %s", (id, range) => {
  const track = new Track(trackDef(id));
  const heights = track.samples.map((s) => s.position.y - s.lift);
  const apart = (a: number, b: number) => Math.min(Math.abs(a - b), track.samples.length - Math.abs(a - b));

  test("the lap climbs a long way", () => {
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(range);
  });

  test("lanes lie one above the other, close enough for one picture", () => {
    const stacked = track.samples.filter((a) =>
      track.samples.some((b) => {
        const flat = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
        return flat < 30 && Math.abs(a.position.y - b.position.y) > 6 && Math.abs(a.forward.dot(b.forward)) > 0.9;
      }),
    );
    expect(stacked.length * track.spacing).toBeGreaterThan(100);
  });

  test("some of it is steep", () => {
    const steep = track.samples.filter((s) => Math.abs(s.forward.y) > 0.14).length * track.spacing;
    expect(steep).toBeGreaterThan(40);
  });

  test("it crosses over itself", () => {
    const over = track.samples.some((a) =>
      track.samples.some((b) => apart(a.index, b.index) > 25 && a.bridge && Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) < 2 && a.position.y - b.position.y > 5),
    );
    expect(over).toBe(true);
  });

  test("there are crests to fly off", () => {
    expect(crestsOf(track).length).toBeGreaterThanOrEqual(2);
  });

  test("the grid is level", () => {
    for (let d = -50; d < 10; d += 2) expect(Math.abs(track.atDistance(d).forward.y)).toBeLessThan(0.03);
  });
});
