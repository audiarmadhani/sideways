import { clamp } from "../../sim/random";
import { blur, type Track } from "../../sim/track/track";

export interface RacingLine {
  /** Metres right of the centre line, per track sample. */
  readonly offset: readonly number[];
  /** How much rubber has been laid down there, 0 to 1, per track sample. */
  readonly rubber: readonly number[];
}

/** The path a string pulled tight around the lap would take, which is close to what cars wear in. */
export function racingLine(track: Track): RacingLine {
  const { samples } = track;
  const n = samples.length;
  const offset = new Array<number>(n).fill(0);
  const x = (i: number) => {
    const s = track.at(i);
    return s.position.x + s.right.x * (offset[(i + n) % n] ?? 0);
  };
  const z = (i: number) => {
    const s = track.at(i);
    return s.position.z + s.right.z * (offset[(i + n) % n] ?? 0);
  };
  for (const [reach, rounds] of [[12, 60], [6, 60], [3, 60], [1, 40]] as const) {
    for (let round = 0; round < rounds; round++) {
      for (let i = 0; i < n; i++) {
        const s = track.at(i);
        const tx = (x(i - reach) + x(i + reach)) / 2 - s.position.x;
        const tz = (z(i - reach) + z(i + reach)) / 2 - s.position.z;
        const limit = s.halfWidth - 1.9;
        offset[i] = clamp(tx * s.right.x + tz * s.right.z, -limit, limit);
      }
    }
  }
  const smooth = blur(offset, 2);
  const bend = samples.map((s) => clamp((Math.abs(s.curvature) - 0.012) / 0.05, 0, 1));
  // Braking and turning in wear the road well before the corner itself.
  const spread = blur(bend, 7).map((v, i) => Math.max(v * 1.6, (bend[(i + 8) % n] ?? 0) * 0.8, bend[i] ?? 0));
  return { offset: smooth, rubber: blur(spread, 3).map((v) => clamp(0.16 + v * 0.84, 0, 1)) };
}
