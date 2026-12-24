import { Color } from "three";
import type { FlakeStyle } from "./flakes";
import type { PuffStyle } from "./puffs";
import type { StreakStyle } from "./streaks";

const SMOKE = new Color(0.72, 0.735, 0.75);
const DUST = new Color(0.58, 0.49, 0.38);
const SAND = new Color(0.72, 0.64, 0.51);
const RED_EARTH = new Color(0.62, 0.4, 0.29);
const SNOW = new Color(0.95, 0.98, 1.0);
const WATER = new Color(0.88, 0.94, 1);
const SOOT = new Color(0.12, 0.115, 0.115);

export const PUFFS = {
  smoke: { tint: SMOKE, span: [3.6, 7], from: [0.8, 1.2], to: [4, 6.6], density: [0.19, 0.3], rise: 0.25, drag: 1.5, scatter: 1.5, glow: 0 },
  dust: { tint: DUST, span: [2.6, 5.4], from: [0.9, 1.3], to: [3.8, 6.2], density: [0.26, 0.4], rise: 0.35, drag: 1.5, scatter: 1.4, glow: 0 },
  sand: { tint: SAND, span: [2.6, 5.4], from: [0.9, 1.3], to: [3.8, 6.2], density: [0.26, 0.4], rise: 0.35, drag: 1.5, scatter: 1.4, glow: 0 },
  /** Off a dry rally stage: bigger, thicker and slower to settle. */
  stageDust: { tint: DUST, span: [3.4, 7], from: [1, 1.5], to: [4.6, 7.8], density: [0.3, 0.46], rise: 0.4, drag: 1.4, scatter: 1.6, glow: 0 },
  redDust: { tint: RED_EARTH, span: [3.4, 7.4], from: [1, 1.5], to: [4.8, 8.2], density: [0.32, 0.48], rise: 0.4, drag: 1.4, scatter: 1.6, glow: 0 },
  turf: { tint: DUST, span: [0.7, 1.5], from: [0.5, 0.8], to: [1.8, 3], density: [0.22, 0.38], rise: 0.3, drag: 2.4, scatter: 0.8, glow: 0 },
  snow: { tint: SNOW, span: [1.8, 4.4], from: [0.7, 1.1], to: [3.2, 5.8], density: [0.19, 0.32], rise: 0.15, drag: 2.4, scatter: 1.2, glow: 0 },
  mist: { tint: WATER, span: [0.8, 1.9], from: [0.5, 0.85], to: [2.2, 3.8], density: [0.27, 0.45], rise: 0.3, drag: 2.3, scatter: 0.9, glow: 0 },
  foam: { tint: WATER, span: [0.7, 1.6], from: [0.7, 1.2], to: [2.2, 3.8], density: [0.5, 0.8], rise: 0.2, drag: 2.2, scatter: 2.2, glow: 0 },
  steam: { tint: SMOKE, span: [1.2, 2.2], from: [0.3, 0.5], to: [1.4, 2.3], density: [0.25, 0.4], rise: 1.3, drag: 1.6, scatter: 0.4, glow: 0 },
  soot: { tint: SOOT, span: [2.4, 4.4], from: [0.6, 0.9], to: [2.8, 4.8], density: [0.75, 0.95], rise: 1.6, drag: 1.5, scatter: 0.5, glow: 0 },
  flame: { tint: new Color(2.2, 0.62, 0.09), span: [0.25, 0.6], from: [0.45, 0.7], to: [0.2, 0.5], density: [0.4, 0.7], rise: 2.2, drag: 2, scatter: 0.6, glow: 1 },
  fireball: { tint: new Color(2.1, 0.62, 0.1), span: [0.3, 0.75], from: [0.7, 1.1], to: [2.2, 3.6], density: [0.45, 0.75], rise: 2, drag: 3, scatter: 3.5, glow: 1 },
} as const satisfies Record<string, PuffStyle>;

export const STREAKS = {
  spark: { tint: new Color(6, 2.6, 0.6), span: [0.25, 0.8], width: [0.025, 0.05], trail: 0.05, gravity: 12, drag: 0.9, scatter: 3, opacity: 1, glow: 1, bounce: 0.35 },
  drop: { tint: WATER, span: [0.4, 1], width: [0.016, 0.042], trail: 0.085, gravity: 11, drag: 0.8, scatter: 1.1, opacity: 0.95, glow: 0, bounce: 0 },
  powder: { tint: SNOW, span: [0.4, 0.9], width: [0.015, 0.04], trail: 0.035, gravity: 9, drag: 1.6, scatter: 1.2, opacity: 0.8, glow: 0, bounce: 0 },
  splash: { tint: WATER, span: [0.6, 1.5], width: [0.035, 0.085], trail: 0.06, gravity: 11, drag: 0.6, scatter: 2.4, opacity: 0.85, glow: 0, bounce: 0 },
  grit: { tint: new Color(0.24, 0.16, 0.09), span: [0.3, 0.8], width: [0.025, 0.05], trail: 0.03, gravity: 13, drag: 0.7, scatter: 1.2, opacity: 0.9, glow: 0, bounce: 0.2 },
} as const satisfies Record<string, StreakStyle>;

const chip = { gravity: 13, drag: 0.7, scatter: 2.2, shape: "chip" } as const;
export const FLAKES = {
  leaf: {
    tints: [new Color(0.5, 0.17, 0.07), new Color(0.56, 0.28, 0.1), new Color(0.38, 0.09, 0.06), new Color(0.58, 0.41, 0.16), new Color(0.3, 0.15, 0.07)],
    span: [3, 6.5], size: [0.17, 0.3], gravity: 5.5, drag: 3.4, scatter: 2, shape: "leaf",
  },
  concrete: { ...chip, tints: [new Color(0.5, 0.49, 0.47), new Color(0.35, 0.34, 0.33)], span: [1.5, 3], size: [0.04, 0.1] },
  shard: { ...chip, tints: [new Color(0.05, 0.05, 0.06), new Color(0.6, 0.72, 0.78), new Color(0.3, 0.31, 0.33)], span: [2, 4.5], size: [0.05, 0.12] },
  rubber: { ...chip, tints: [new Color(0.02, 0.02, 0.022)], span: [1.5, 3], size: [0.04, 0.09] },
  plastic: { ...chip, tints: [new Color(0.9, 0.22, 0.03), new Color(0.75, 0.05, 0.03), new Color(0.85, 0.83, 0.78)], span: [2, 4], size: [0.05, 0.12] },
  splinter: { ...chip, tints: [new Color(0.42, 0.25, 0.11), new Color(0.6, 0.41, 0.2)], span: [2, 4], size: [0.05, 0.14] },
  straw: { ...chip, tints: [new Color(0.8, 0.6, 0.2), new Color(0.65, 0.45, 0.13)], span: [2, 5], size: [0.05, 0.12], gravity: 7, drag: 2.6 },
  clod: { ...chip, tints: [new Color(0.13, 0.08, 0.035), new Color(0.15, 0.2, 0.05), new Color(0.2, 0.13, 0.06)], span: [0.9, 1.8], size: [0.05, 0.12], scatter: 1.4 },
  snowball: { ...chip, tints: [SNOW], span: [0.8, 1.6], size: [0.05, 0.13], scatter: 1.4 },
} as const satisfies Record<string, FlakeStyle>;
