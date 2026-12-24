import { Color, Vector3 } from "three";
import type { Kit } from "./kit";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const WHITE = new Color("#f2efe8");

/** A flag on a pole, streaming with the wind. */
export function pennant(kit: Kit, foot: Vector3, height: number, colour: Color): void {
  kit.post(foot.x, foot.y, foot.z, height, 0.04, 0.03, 5, { colour: WHITE });
  const steps = 6;
  const at = (i: number, up: number) => v(foot.x + (i / steps) * 1.5, foot.y + height - 0.08 - up * 0.9, foot.z + Math.sin(i * 1.1) * 0.07);
  for (let i = 0; i < steps; i++) {
    kit.face([at(i, 1), at(i + 1, 1), at(i + 1, 0), at(i, 0)], (_p, k) => ({ colour, shade: i % 2 === 0 ? 1 : 0.9, sway: ((k === 1 || k === 2 ? i + 1 : i) / steps) * 0.5 }));
  }
}

const RED = new Color("#a8463a");

/** Striped plastic tape from one stake to the next, sagging and fluttering in between. */
export function tape(kit: Kit, from: Vector3, to: Vector3): void {
  const bands = Math.max(4, Math.round(from.distanceTo(to) / 0.45));
  const at = (i: number, up: number) => {
    const t = i / bands;
    return from.clone().lerp(to, t).add(v(0, up - Math.sin(t * Math.PI) * 0.16, 0));
  };
  for (let i = 0; i < bands; i++) {
    const loose = (k: number) => 0.16 * Math.sin((k / bands) * Math.PI);
    kit.face([at(i, -0.05), at(i + 1, -0.05), at(i + 1, 0.05), at(i, 0.05)], (_p, k) => ({ colour: i % 2 === 0 ? RED : WHITE, sway: loose(k === 1 || k === 2 ? i + 1 : i) }));
  }
}
