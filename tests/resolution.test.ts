import { expect, test } from "vitest";
import { Resolution } from "../src/game/resolution";

/** Runs for some seconds on a machine that needs `cost(scale)` seconds for a frame, and gives every scale it went through. */
function scales(cost: (scale: number) => number, seconds = 12): number[] {
  const resolution = new Resolution();
  const seen = [resolution.scale];
  for (let t = 0; t < seconds; t += cost(resolution.scale)) if (resolution.watch(cost(resolution.scale))) seen.push(resolution.scale);
  return seen.map((s) => Math.round(s * 100) / 100);
}

test("sharpness only drops when that makes the game faster", () => {
  expect(scales(() => 1 / 60)).toEqual([1]);
  // Half a frame's work that has nothing to do with pixels, the rest does.
  expect(scales((scale) => 0.01 + 0.015 * scale ** 2)).toEqual([1, 0.85, 0.72]);
  // A 50 Hz screen, and a laptop that saves power at 30.
  expect(scales(() => 1 / 50)).toEqual([1, 0.85, 0.72, 1]);
  expect(scales(() => 1 / 30)).toEqual([1, 0.85, 0.72, 1]);
});

test("a machine that slows down later on keeps the lower sharpness", () => {
  const resolution = new Resolution();
  const run = (seconds: number, frame: number) => {
    for (let t = 0; t < seconds; t += frame) resolution.watch(frame);
  };
  run(1.6, 0.022);
  run(1.6, 0.0185);
  const { scale } = resolution;
  expect(scale).toBeLessThan(1);
  run(5, 1 / 60);
  run(5, 0.03);
  expect(resolution.scale).toBeLessThanOrEqual(scale);
});

test("a very slow machine keeps the lower sharpness that helps it", () => {
  expect(scales((scale) => 0.01 + 0.06 * scale ** 2)).toEqual([1, 0.85, 0.72]);
});

test("one step is enough when it brings back 60 frames a second", () => {
  const screen = (work: number) => Math.ceil(work * 60) / 60;
  expect(scales((scale) => screen(0.002 + 0.016 * scale ** 2))).toEqual([1, 0.85]);
});

test("a machine that gets hotter still never gets a sharper picture for it", () => {
  const resolution = new Resolution();
  const seen: number[] = [];
  const run = (seconds: number, cost: (scale: number) => number) => {
    for (let t = 0; t < seconds; t += cost(resolution.scale)) if (resolution.watch(cost(resolution.scale))) seen.push(Math.round(resolution.scale * 100) / 100);
  };
  run(20, (scale) => 0.002 + 0.019 * scale ** 2);
  expect(seen).toEqual([0.85]);
  run(40, (scale) => 0.003 + 0.045 * scale ** 2);
  expect(seen).toEqual([0.85, 0.72]);
});

test("a busy start doesn't stop it from helping a laptop that gets hot later", () => {
  const resolution = new Resolution();
  const run = (seconds: number, cost: (scale: number) => number) => {
    for (let t = 0; t < seconds; t += cost(resolution.scale)) resolution.watch(cost(resolution.scale));
  };
  run(4, () => 1 / 30);
  expect(resolution.scale).toBe(1);
  run(20, () => 1 / 60);
  run(10, (scale) => 0.003 + 0.025 * scale ** 2);
  expect(resolution.scale).toBeLessThan(1);
});

test("a hitch now and then costs no sharpness", () => {
  const resolution = new Resolution();
  for (let i = 0; i < 6000; i++) resolution.watch(i % 60 < 2 ? 0.1 : 1 / 60);
  expect(resolution.scale).toBe(1);
});
