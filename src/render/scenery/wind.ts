import { Vector2, Vector3, Vector4 } from "three";
import type { ViewFrame } from "../../game/contracts";
import type { Conditions } from "../../sim/surfaces";

/** How many cars can stir up the plants at once. */
const WAKES = 8;
/** Slower than this a car only pushes aside what it touches, m/s. */
const STILL = 1;
const FORWARD = new Vector3(0, 0, -1);

/** What anything that moves in the wind needs to know. The same objects go into every shader. */
export interface WindUniforms {
  readonly uTime: { value: number };
  /** Strength: 1 on a fresh clear day. */
  readonly uWind: { value: number };
  /** Cars near the player: middle, and speed in m/s plus a little. 0 ends the list. */
  readonly uWakes: { value: Vector4[] };
  /** The way each of them is going, x and z. */
  readonly uWays: { value: Vector2[] };
}

function strengthIn({ weather, time }: Conditions): number {
  switch (weather) {
    case "rain":
      return 1.45;
    case "snow":
      return 1.35;
    case "fog":
      return 0.45;
    case "clear":
      return time === "night" ? 0.75 : 1;
    default: {
      const unknown: never = weather;
      throw new Error(`Unknown weather ${String(unknown)}`);
    }
  }
}

export const windUniforms = (conditions: Conditions): WindUniforms => ({
  uTime: { value: 0 },
  uWind: { value: strengthIn(conditions) },
  uWakes: { value: Array.from({ length: WAKES }, () => new Vector4()) },
  uWays: { value: Array.from({ length: WAKES }, () => new Vector2(0, -1)) },
});

const nose = new Vector3();

/** Tells the plants where the cars are. */
export function followCars({ uWakes, uWays }: WindUniforms, { cars, focus }: ViewFrame, reach: number): void {
  let count = 0;
  for (const car of cars) {
    if (count === WAKES) break;
    if (!car.active) continue;
    const { x, y, z } = car.body.translation();
    if (Math.hypot(x - focus.x, z - focus.z) > reach) continue;
    const velocity = car.body.linvel();
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed > STILL) uWays.value[count]?.set(velocity.x / speed, velocity.z / speed);
    else {
      nose.copy(FORWARD).applyQuaternion(car.body.rotation());
      uWays.value[count]?.set(nose.x, nose.z).normalize();
    }
    uWakes.value[count++]?.set(x, y, z, speed + 0.1);
  }
  if (count < WAKES) uWakes.value[count]?.setW(0);
}

/**
 * The one wind that blows through grass, trees, flags and tape alike. Gusts are bands of moving air
 * that travel downwind over the whole map, so neighbours bend one after the other.
 *
 *   float gustAt(vec2 ground)                       0 in a lull, 1 while a gust passes
 *   vec3 blownBy(float gust, vec3 p, float give)    how far to move p, which gives way by `give` metres
 *   vec4 wakeAt(vec3 p)                             push of passing cars: x y z, and how flat it is pressed
 */
export const WIND = /* glsl */ `
uniform float uTime;
uniform float uWind;
uniform vec4 uWakes[${WAKES}];
uniform vec2 uWays[${WAKES}];
const vec2 DOWNWIND = vec2(0.87, 0.493);
const vec2 CROSSWIND = vec2(-0.493, 0.87);

float speckle(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float gustAt(vec2 ground) {
  vec2 p = vec2(dot(ground, DOWNWIND) - uTime * (6.0 + 4.0 * uWind), dot(ground, CROSSWIND));
  // The fronts are ragged, not ruled.
  p.x += sin(p.y * 0.21 + uTime * 0.3) * 2.2;
  p /= vec2(11.0, 24.0);
  vec2 cell = floor(p);
  vec2 f = p - cell;
  f *= f * (3.0 - 2.0 * f);
  float n = mix(mix(speckle(cell), speckle(cell + vec2(1.0, 0.0)), f.x), mix(speckle(cell + vec2(0.0, 1.0)), speckle(cell + 1.0), f.x), f.y);
  return smoothstep(0.32, 0.86, n + 0.1 * sin(p.x * 17.0 + p.y * 9.0));
}

vec3 blownBy(float gust, vec3 p, float give) {
  // Loose ends follow late, which makes long leaves whip.
  float lag = give * 2.6;
  float pace = uTime * (0.8 + 0.2 * uWind);
  float slow = sin(pace * 2.3 - lag + dot(p, vec3(0.55, 0.35, 0.7)));
  float sideways = sin(pace * 3.1 - lag + dot(p, vec3(-0.8, 0.5, 0.6)));
  float quick = sin(pace * 9.0 - lag * 2.0 + dot(p, vec3(2.9, 2.1, 3.3)));
  float lively = 0.3 + gust;
  vec2 push = give * uWind * (DOWNWIND * (0.12 + gust + 0.42 * slow * lively) + CROSSWIND * (0.34 * sideways + 0.16 * quick) * lively);
  // What bends over also comes down.
  float down = min(0.4 * dot(push, push) / max(give, 0.001), 0.6 * give);
  return vec3(push.x, 0.22 * give * uWind * lively * (quick * 0.5 + sideways) - down, push.y);
}

vec4 wakeAt(vec3 p) {
  vec4 sum = vec4(0.0);
  for (int i = 0; i < ${WAKES}; i++) {
    vec4 car = uWakes[i];
    if (car.w <= 0.0) break;
    vec3 off = p - car.xyz;
    if (dot(off.xz, off.xz) > 400.0 || abs(off.y) > 3.0) continue;
    vec2 way = uWays[i];
    vec2 aside = vec2(-way.y, way.x);
    float along = dot(off.xz, way);
    float side = dot(off.xz, aside);
    // Seconds since the car was level with this spot.
    float ago = max(0.0, -along - 1.5) / max(car.w, 2.0);
    float near = smoothstep(4.5, 1.5, along) * smoothstep(1.1, 0.0, ago);
    float force = near * smoothstep(4.6 + ago * 2.0, 1.2, abs(side)) * min(1.7, car.w / 15.0);
    float swirl = sin(uTime * 13.0 + along * 1.1 + side * 1.7);
    float eddy = cos(uTime * 11.0 + along * 1.4 - side * 1.3);
    vec2 push = aside * (sign(side) * (1.0 - ago) + swirl * 0.8) + way * (0.55 + eddy * 0.5);
    sum.xz += push * force;
    sum.y += force * swirl * 0.3;
    float pressed = smoothstep(1.7, 0.9, abs(side)) * smoothstep(2.9, 2.0, along) * smoothstep(1.6, 0.1, ago);
    sum.w = max(sum.w, pressed);
  }
  return sum;
}
`;
