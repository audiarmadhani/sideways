import RAPIER from "@dimforge/rapier3d-compat";
import { PerspectiveCamera, Vector3 } from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { type NoiseColour, noiseLoop } from "../src/audio/dsp";
import { basePitch, ENGINES, engineWave, IDLE_REVS } from "../src/audio/engineProfiles";
import { Ear } from "../src/audio/hearing";
import { HitGate } from "../src/audio/hitGate";
import { renderSample, SAMPLE_NAMES, takesOf } from "../src/audio/samples";
import { struckBy } from "../src/audio/struck";
import { groundNoise } from "../src/audio/tyres";
import { BODY_STYLES, carSpec } from "../src/sim/carSpecs";
import { playground } from "../src/sim/level";
import { Simulation, STEP } from "../src/sim/simulation";

const RATE = 44100;
const peakOf = (data: Float32Array) => data.reduce((most, v) => Math.max(most, Math.abs(v)), 0);

/** How much of a sound's energy lies between two frequencies, 0 to 1. */
function share(data: Float32Array, from: number, to: number): number {
  const size = 1024;
  let inside = 0;
  let total = 0;
  for (let start = 0; start + size <= data.length; start += size * 4) {
    for (let bin = 2; bin < size / 2; bin += 2) {
      let re = 0, im = 0;
      for (let i = 0; i < size; i++) {
        const angle = (Math.PI * 2 * bin * i) / size;
        const v = (data[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((Math.PI * 2 * i) / size));
        re += v * Math.cos(angle);
        im += v * Math.sin(angle);
      }
      const power = re * re + im * im;
      const hz = (bin * RATE) / size;
      total += power;
      if (hz >= from && hz < to) inside += power;
    }
  }
  return inside / Math.max(total, 1e-12);
}

describe("recorded sounds", () => {
  test.each(SAMPLE_NAMES)("%s starts and ends silent, never clips and has no offset", (name) => {
    for (let take = 0; take < takesOf(name); take++) {
      const data = renderSample(name, take, RATE);
      expect(data.every(Number.isFinite)).toBe(true);
      expect(peakOf(data)).toBeGreaterThan(0.85);
      expect(peakOf(data)).toBeLessThanOrEqual(0.901);
      expect(Math.abs(data[0] ?? 1)).toBeLessThan(0.02);
      expect(Math.abs(data.at(-1) ?? 1)).toBeLessThan(0.02);
      expect(Math.abs(data.reduce((sum, v) => sum + v, 0) / data.length)).toBeLessThan(0.01);
    }
  });

  test.each(["crunch", "concrete", "container", "tyre", "plastic", "wood", "clatter", "explosion"] as const)("%s keeps out of the harsh 2.5 to 5 kHz band", (name) => {
    expect(share(renderSample(name, 0, RATE), 2500, 5000)).toBeLessThan(0.15);
  });

  test.each(["white", "pink", "brown", "gravel", "voices"] as const satisfies readonly NoiseColour[])("%s noise repeats without a click", (colour) => {
    const data = noiseLoop(colour, RATE);
    let widest = 0;
    for (let i = 1; i < data.length; i++) widest = Math.max(widest, Math.abs((data[i] ?? 0) - (data[i - 1] ?? 0)));
    expect(Math.abs((data[0] ?? 0) - (data.at(-1) ?? 0))).toBeLessThanOrEqual(widest);
    expect(peakOf(data)).toBeLessThan(1);
  });
});

describe("engines", () => {
  test("the pitch follows the revs", () => {
    for (const style of BODY_STYLES) {
      const profile = ENGINES[style];
      expect(basePitch(profile, 1) / basePitch(profile, 0.5)).toBeCloseTo(2);
      expect(basePitch(profile, IDLE_REVS) * 120).toBeGreaterThan(600);
      expect(basePitch(profile, IDLE_REVS) * 120).toBeLessThan(1400);
    }
  });

  test("every body style has its own voice, brighter under load", () => {
    const seen = new Set<string>();
    for (const style of BODY_STYLES) {
      const sizes = (rich: boolean) => {
        const { real, imag } = engineWave(style, rich);
        return Array.from(real, (v, i) => Math.hypot(v, imag[i] ?? 0));
      };
      const top = (list: number[]) => list.slice(20).reduce((a, b) => a + b, 0);
      expect(top(sizes(true))).toBeGreaterThan(top(sizes(false)) * 3);
      seen.add(sizes(true).map((v) => v.toFixed(3)).join());
    }
    expect(seen.size).toBe(BODY_STYLES.length);
  });
});

describe("knocks and scrapes", () => {
  const FRAME = 1 / 60;

  test("one crash spread over several steps is one or two knocks", () => {
    const gate = new HitGate();
    let knocks = 0;
    for (const hit of [1.2, 4, 3, 0.6, 0.2, 0, 0, 0, 0, 0]) {
      gate.add(hit);
      if (gate.resolve(FRAME, 15) > 0) knocks++;
    }
    expect(knocks).toBeGreaterThanOrEqual(1);
    expect(knocks).toBeLessThanOrEqual(2);
  });

  test("dragging along a wall is a scrape, not a string of knocks", () => {
    const gate = new HitGate();
    let knocks = 0;
    for (let i = 0; i < 180; i++) {
      gate.add(0.3 + 0.3 * Math.abs(Math.sin(i * 1.7)));
      if (gate.resolve(FRAME, 20) > 0) knocks++;
    }
    expect(knocks).toBeLessThan(6);
    expect(gate.scrape).toBeGreaterThan(0.4);
    for (let i = 0; i < 60; i++) gate.resolve(FRAME, 20);
    expect(gate.scrape).toBeLessThan(0.01);
  });

  test("leaning on a wall while standing still is silent", () => {
    const gate = new HitGate();
    for (let i = 0; i < 60; i++) {
      gate.add(0.3);
      expect(gate.resolve(FRAME, 0)).toBe(0);
    }
    expect(gate.scrape).toBeLessThan(0.01);
  });
});

describe("what was hit", () => {
  beforeAll(() => RAPIER.init());

  test("a crash into a tyre stack sounds of tyres, a wall of concrete", () => {
    const level = playground();
    const hit = (x: number, z: number, heading: number) => {
      const sim = new Simulation(level, [{ spec: carSpec("pocket"), pose: { position: new Vector3(x, 0.75, z), heading } }]);
      for (let i = 0; i < 8 / STEP; i++) {
        sim.step([{ throttle: 1, brake: 0, steer: 0, handbrake: false }]);
        // Tyres are light, so running into them barely slows the car. The ground pushes straight up.
        const crash = sim.impacts.find((impact) => Math.abs(impact.push.y) < 0.5);
        if (crash) return struckBy(crash);
      }
      return null;
    };
    expect(hit(-42, 80, 0)).toBe("tyre");
    expect(hit(0, 140, Math.PI)).toBe("concrete");
  });
});

describe("in the world", () => {
  beforeAll(() => RAPIER.init());

  function slide(weather: "clear" | "rain") {
    const sim = new Simulation(playground(), [{ spec: carSpec("sabre") }], { weather, time: "day" });
    const loudest = { squeal: 0, scrub: 0, gravel: 0, snow: 0, wet: 0, kerb: 0, ice: 0 };
    const now = { ...loudest };
    for (let i = 0; i < 5 / STEP; i++) {
      sim.step([{ throttle: 1, brake: 0, steer: i > 2 / STEP ? 1 : 0, handbrake: i > 2 / STEP && i < 2.5 / STEP }]);
      groundNoise(sim.player.wheels, sim.player.speed, weather, now);
      loudest.squeal = Math.max(loudest.squeal, now.squeal);
      loudest.wet = Math.max(loudest.wet, now.wet);
    }
    return { sim, loudest };
  }

  test("a drift squeals in the dry and hisses in the rain", () => {
    expect(slide("clear").loudest.squeal).toBeGreaterThan(0.6);
    const wet = slide("rain").loudest;
    expect(wet.squeal).toBeLessThan(0.3);
    expect(wet.wet).toBeGreaterThan(0.4);
  });

  test("sounds on the right are on the right, fade with distance and rise in pitch as they come closer", () => {
    const { sim } = slide("clear");
    const camera = new PerspectiveCamera();
    const ear = new Ear();
    ear.update(sim.player, camera);
    const { x, y, z } = sim.player.body.translation();
    const still = sim.player.body.linvel();
    const near = { ...ear.listen({ x: x + 10, y, z }, 11, { x: still.x - 25, y: still.y, z: still.z }) };
    const far = { ...ear.listen({ x: x - 50, y, z }, 11, { x: still.x - 25, y: still.y, z: still.z }) };
    expect(near.pan).toBeGreaterThan(0.3);
    expect(far.pan).toBeLessThan(-0.3);
    expect(near.gain).toBeGreaterThan(far.gain * 3);
    expect(near.cents).toBeGreaterThan(30);
    expect(far.cents).toBeLessThan(-30);
  });
});
