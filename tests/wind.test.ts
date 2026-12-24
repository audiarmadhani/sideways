import { PerspectiveCamera, Quaternion, Vector3 } from "three";
import { expect, test } from "vitest";
import { followCars, windUniforms } from "../src/render/scenery/wind";
import type { Car } from "../src/sim/car";

const clear = { weather: "clear", time: "day" } as const;

/** Just enough of a car for the plants to notice it. */
const car = (x: number, speed: number, active = true) =>
  ({ active, body: { translation: () => ({ x, y: 1, z: 0 }), linvel: () => ({ x: 0, y: 0, z: -speed }), rotation: () => new Quaternion() } }) as unknown as Car;
const frame = (...cars: Car[]) => ({ dt: 0.016, time: 0, focus: new Vector3(), camera: new PerspectiveCamera(), cars });

test("storms blow harder than a clear day, and fog hardly at all", () => {
  const strength = (weather: "clear" | "rain" | "snow" | "fog") => windUniforms({ weather, time: "day" }).uWind.value;
  expect(strength("rain")).toBeGreaterThan(strength("clear"));
  expect(strength("snow")).toBeGreaterThan(strength("clear"));
  expect(strength("fog")).toBeLessThan(strength("clear"));
});

test("plants hear of the moving cars nearby, and forget those that leave", () => {
  const wind = windUniforms(clear);
  followCars(wind, frame(car(0, 20), car(500, 20), car(3, 10, false), car(5, 0)), 60);
  expect(wind.uWakes.value.slice(0, 3).map((w) => w.x)).toEqual([0, 5, 0]);
  expect(wind.uWakes.value.map((w) => w.w > 0).slice(0, 3)).toEqual([true, true, false]);
  expect(wind.uWays.value[0]?.toArray()).toEqual([0, -1]);
  // A parked car still points somewhere.
  expect(wind.uWays.value[1]?.length()).toBeCloseTo(1);
  followCars(wind, frame(), 60);
  expect(wind.uWakes.value[0]?.w).toBe(0);
});
