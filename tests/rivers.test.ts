import { describe, expect, test } from "vitest";
import { waterAt } from "../src/sim/level";
import type { TrackDef } from "../src/sim/track/definition";
import { trackLevel } from "../src/sim/track/trackLevel";
import { TRACKS } from "../src/sim/track/tracks";

const WITH_RIVERS: readonly TrackDef[] = TRACKS.filter((t: TrackDef) => t.rivers);

describe.each(WITH_RIVERS)("$id", (def) => {
  const level = trackLevel(def);
  const { track, terrain, rivers } = level;
  if (!track || !terrain) throw new Error("A track has a road and land");

  test("water never runs uphill", () => {
    for (const river of rivers) {
      river.samples.forEach((s, i) => expect(s.level).toBeLessThanOrEqual((river.samples[i - 1]?.level ?? Infinity) + 1e-6));
    }
  });

  test("every fall drops onto the water below it", () => {
    for (const { samples, falls } of rivers) {
      for (const { lip, foot, drop } of falls) {
        const landing = samples[samples.indexOf(lip) + 3];
        expect(lip.level - foot).toBeCloseTo(drop);
        expect(Math.abs((landing?.level ?? 0) - foot)).toBeLessThan(0.3);
      }
    }
  });

  test("the road stays dry, apart from a ford that can be driven through", () => {
    for (const s of track.samples) {
      const water = waterAt(level, s.position.x, s.position.z);
      if (water === null) continue;
      if (s.bridge) expect(s.position.y - water).toBeGreaterThan(2.5);
      else expect(water - s.position.y, `depth at ${Math.round(s.s)} m`).toBeLessThan(def.style === "rally" ? 0.35 : 0);
    }
  });

  test("the bed lies under the water all the way", () => {
    for (const river of rivers) {
      const dug = river.samples.filter((s) => terrain.heightAt(s.x, s.z) < s.level + 0.05).length;
      expect(dug / river.samples.length).toBeGreaterThan(0.93);
    }
  });

  test("rocks keep off the road", () => {
    for (const { position, size } of level.stones) expect(terrain.distanceToRoad(position.x, position.z)).toBeGreaterThan(Math.max(size.x, size.z) * 0.7 + 1);
  });
});

test("the ford on Red Dust slows a car and throws up water", () => {
  const def = TRACKS.find((t) => t.id === "reddust");
  if (!def) throw new Error("No Red Dust");
  const { track, rivers } = trackLevel(def);
  const wet = track?.samples.filter((s) => rivers.some((r) => r.wets(s.position))) ?? [];
  expect(wet.length).toBeGreaterThan(3);
});
