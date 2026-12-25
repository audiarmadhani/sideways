import { clamp } from "../random";
import type { TyreKind } from "../parts";
import { gripAt, type Weather } from "../surfaces";
import type { Track } from "../track/track";
import type { Tuning } from "../tuning";
import type { RacingLine } from "./racingLine";

/** How much of what the car can do a driver dares to use, 1 being all of it. */
export interface Effort {
  readonly corner: number;
  readonly brake: number;
}

/** Yaw inertia of the body per kilogram, from the box in Car.applyMass. */
export const YAW_INERTIA = (1.8 ** 2 + 4.1 ** 2) / 12;
/** From the centre of mass to each axle, metres. Close enough for every car's comForward. */
export const AXLE = 1.25;

/** Measured on a skid pad: how strongly the locked differential pushes the nose wide. */
const DIFF_PUSH = 3.7;

/**
 * Sideways acceleration the car can sustain, m/s². The front tyres also have to beat the yaw damping
 * and the locked differential, which costs a quarter of the grip in the slowest corners. `press`
 * is what holds the car on the road, m/s². Within 3% of what the cars do on a skid pad.
 */
export function corneringLimit(tuning: Tuning, ground: number, speed: number, press: number): number {
  const v = Math.max(speed, 4);
  const cost = 1 + (tuning.yawDamping * YAW_INERTIA) / (v * AXLE);
  const push = (DIFF_PUSH * tuning.diffLock) / (v * v);
  const grip = tuning.gripFront * ground * press;
  const front = (2 * grip) / (cost + Math.sqrt(cost * cost + 4 * push * grip));
  return Math.min(front, tuning.gripRear * ground * press);
}

/**
 * The highest speed at every track sample from which all the corners ahead can still be made.
 * It says nothing about how fast the car gets there.
 */
export function speedProfile(track: Track, line: RacingLine, tuning: Tuning, tyres: TyreKind, weather: Weather, effort: Effort): Float64Array {
  const { samples } = track;
  const n = samples.length;
  const wrap = (i: number) => (i + n) % n;
  const ground = Float64Array.from(samples, (s, i) => {
    // Nobody hits the line to the centimetre, so plan for the slippery side of it.
    const under = [-1.4, -0.7, 0, 0.7, 1.4].map((side) => {
      const p = track.point(s, (line.lateral[i] ?? 0) + side);
      return gripAt(s.surface, weather, tyres, p.x, p.z, s.up.y);
    });
    const [a = 1, b = a, c = b] = under.sort((x, y) => x - y);
    return (a + b + c) / 3;
  });
  // The line itself rises and falls more sharply than the centre: it cuts across the banking, and corners are shorter on the inside.
  const height = Float64Array.from(samples, (s, i) => track.point(s, line.lateral[i]!).y);
  const crest = Float64Array.from(samples, (_, i) => {
    const before = line.step[wrap(i - 2)]! + line.step[wrap(i - 1)]!;
    const after = line.step[i]! + line.step[wrap(i + 1)]!;
    return (2 * ((height[wrap(i + 2)]! - height[i]!) / after - (height[i]! - height[wrap(i - 2)]!) / before)) / (before + after);
  });
  const grip = ground.map((_, i) => Math.min(ground[wrap(i - 1)]!, ground[i]!, ground[wrap(i + 1)]!));
  const cornering = new Float64Array(n);
  const airborne = new Uint8Array(n);
  let out = new Float64Array(n);

  // Where the car flies depends on its speed and the other way round, so go round twice.
  for (let round = 0; round < 2; round++) {
    out = Float64Array.from(samples, (s, i) => {
      const k = Math.max(Math.abs(line.curvature[i]!), 1e-4);
      const lean = -tuning.gravity * s.right.y * Math.sign(line.curvature[i]!);
      let v = 25;
      for (let pass = 0; pass < 6; pass++) {
        const press = Math.max(1, tuning.gravity + (tuning.downforce / tuning.mass + Math.min(0, crest[i]!)) * v * v);
        cornering[i] = effort.corner * corneringLimit(tuning, grip[i]!, v, press) + Math.max(0, lean);
        v = Math.min(tuning.topSpeed, (v + Math.sqrt(cornering[i]! / k)) / 2);
      }
      return v;
    });
    // Twice around, so braking for the first corner carries back over the start line.
    for (let j = 2 * n - 1; j >= 0; j--) {
      const i = j % n;
      const next = out[wrap(i + 1)]!;
      const used = Math.min(1, (next * next * Math.abs(line.curvature[i]!)) / cornering[i]!);
      // Over a crest the car goes light, and light tyres brake badly.
      const weight = Math.max(1, tuning.gravity + Math.min(0, crest[i]!) * next * next);
      const rubber = Math.min(tuning.gripFront, tuning.gripRear) * grip[i]! * weight * 0.86;
      const flat = effort.brake * Math.min(rubber, (tuning.brakeForce / tuning.mass) * 0.95) * Math.sqrt(1 - used * used * 0.92);
      const slowing = airborne[i] ? 0 : Math.max(0.5, flat + tuning.gravity * samples[i]!.forward.y);
      out[i] = Math.min(out[i]!, Math.sqrt(next * next + 2 * slowing * line.step[i]!));
    }
    if (round === 0) markFlights(track, out, tuning.gravity, airborne);
  }
  return out;
}

/** Seconds after a landing before the tyres can be trusted again. */
const SETTLE = 0.25;

/** A gap between car and road that the springs still reach across, metres. */
const REACH = 0.2;
/** Shorter hops than this don't matter, seconds. */
const HOP = 0.12;

/** Marks where the wheels are off the ground after a ramp or a crest: the car falls, and the road falls away faster. */
function markFlights(track: Track, speed: Float64Array, gravity: number, airborne: Uint8Array): void {
  const { samples, spacing } = track;
  for (let i = 0; i < samples.length; i++) {
    if (airborne[i]) continue;
    const start = track.at(i).position.y;
    const v = Math.max(1, Math.min(speed[i] ?? 0, 32));
    const climb = (v * (start - track.at(i - 1).position.y)) / spacing;
    let steps = 1;
    const above = (k: number) => {
      const t = (k * spacing) / v;
      return start + climb * t - (gravity * t * t) / 2 - track.at(i + k).position.y;
    };
    while (above(steps) > REACH) steps++;
    if (((steps - 1) * spacing) / v < HOP) continue;
    for (let k = 0; k <= steps + Math.ceil((v * SETTLE) / spacing); k++) airborne[track.at(i + k).index] = 1;
  }
}

/** Seconds for a lap at this profile, given how hard the car can pull. For estimates only. */
export function lapTimeOf(line: RacingLine, profile: Float64Array, tuning: Tuning, ground: number): number {
  const n = profile.length;
  let v = 10;
  let time = 0;
  for (let j = 0; j < 2 * n; j++) {
    const i = j % n;
    const traction = tuning.gripRear * ground * tuning.gravity * clamp(0.45 + 0.15 * tuning.rearDrive, 0, 1);
    const pull = Math.min(traction, Math.min(tuning.driveForce, (tuning.power * 1000) / Math.max(v, 1)) / tuning.mass);
    const step = line.step[i]!;
    v = Math.min(profile[i]!, Math.sqrt(v * v + 2 * pull * 0.8 * step));
    if (j >= n) time += step / v;
  }
  return time;
}
