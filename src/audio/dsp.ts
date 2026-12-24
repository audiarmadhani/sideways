import { clamp, seeded } from "../sim/random";

/** Small building blocks for drawing sounds sample by sample. */
export const TAU = Math.PI * 2;

/** A resonant filter (the usual "cookbook" biquad), run one sample at a time. */
export class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;

  constructor(private readonly kind: "low" | "band" | "high", private readonly rate: number, frequency: number, q = 0.7) {
    this.tune(frequency, q);
  }

  tune(frequency: number, q = 0.7): void {
    const w = (TAU * clamp(frequency, 10, this.rate * 0.45)) / this.rate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    const [b0, b1, b2] =
      this.kind === "band" ? [alpha, 0, -alpha]
      : this.kind === "low" ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
      : [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

export interface Pen {
  readonly rate: number;
  random(): number;
  /** White noise, -1 to 1. */
  hiss(): number;
  filter(kind: "low" | "band" | "high", frequency: number, q?: number): Biquad;
}

/** Draws a sound that is `peak` loud, starts and ends silent and has no offset. */
export function draw(seconds: number, rate: number, seed: number, peak: number, compose: (pen: Pen) => (t: number) => number): Float32Array<ArrayBuffer> {
  const random = seeded(seed);
  const pen: Pen = { rate, random, hiss: () => random() * 2 - 1, filter: (kind, frequency, q) => new Biquad(kind, rate, frequency, q) };
  const voice = compose(pen);
  const rumble = new Biquad("high", rate, 25);
  const out = new Float32Array(Math.round(seconds * rate));
  const start = rate * 0.0015;
  const end = rate * Math.min(0.03, seconds * 0.2);
  let loudest = 1e-6;
  for (let i = 0; i < out.length; i++) {
    const y = rumble.run(voice(i / rate)) * Math.min(1, i / start, (out.length - 1 - i) / end);
    out[i] = y;
    loudest = Math.max(loudest, Math.abs(y));
  }
  return out.map((y) => (y / loudest) * peak);
}

/** Struck objects ring at several unrelated pitches, each dying at its own speed. */
export interface Mode {
  readonly hz: number;
  readonly level: number;
  /** Seconds until it is about a third as loud. */
  readonly decay: number;
}

export function ring(modes: readonly Mode[], pen: Pen): (t: number) => number {
  const phases = modes.map(() => pen.random() * TAU);
  return (t) => {
    let sum = 0;
    for (let i = 0; i < modes.length; i++) {
      const mode = modes[i];
      if (mode) sum += Math.sin(TAU * mode.hz * t + (phases[i] ?? 0)) * mode.level * Math.exp(-t / mode.decay);
    }
    return sum;
  };
}

export type NoiseColour = "white" | "pink" | "brown" | "gravel" | "thumps" | "voices";

/** Noise that repeats without a seam. */
export function noiseLoop(colour: NoiseColour, rate: number): Float32Array<ArrayBuffer> {
  const seconds = { white: 2, pink: 4, brown: 5, gravel: 3, thumps: 0.125, voices: 6 }[colour];
  const length = Math.round(seconds * rate);
  const seam = colour === "thumps" ? 0 : Math.round(0.25 * rate);
  const random = seeded(colour.length * 101 + colour.charCodeAt(0));
  const next = noiseMaker(colour, rate, random);
  const raw = new Float32Array(length + seam);
  for (let i = 0; i < raw.length; i++) raw[i] = next(i / rate);
  const out = raw.slice(0, length);
  // The tail that would have come next fades into the start.
  for (let i = 0; i < seam; i++) {
    const k = i / seam;
    out[i] = (raw[i] ?? 0) * Math.sqrt(k) + (raw[length + i] ?? 0) * Math.sqrt(1 - k);
  }
  let power = 0;
  for (const v of out) power += v * v;
  const scale = 0.2 / Math.sqrt(power / length);
  // Every colour comes out equally loud; rare peaks are rounded off.
  for (let i = 0; i < length; i++) out[i] = Math.tanh((out[i] ?? 0) * scale);
  return out;
}

function noiseMaker(colour: NoiseColour, rate: number, random: () => number): (t: number) => number {
  const hiss = () => random() * 2 - 1;
  switch (colour) {
    case "white":
      return hiss;
    case "pink": {
      let a = 0, b = 0, c = 0;
      return () => {
        const w = hiss();
        a = 0.99765 * a + w * 0.099046;
        b = 0.963 * b + w * 0.2965164;
        c = 0.57 * c + w * 1.0526913;
        return a + b + c + w * 0.1848;
      };
    }
    case "brown": {
      let level = 0;
      return () => (level = level * 0.997 + hiss() * 0.06);
    }
    case "gravel": {
      // Hundreds of tiny stones, each a short click with its own pitch.
      const low = new Biquad("band", rate, 700, 2);
      const high = new Biquad("band", rate, 1500, 2.5);
      return () => {
        const stone = random() < 420 / rate ? hiss() * 30 * random() : 0;
        return low.run(stone) + high.run(stone) * 0.5 + hiss() * 0.02;
      };
    }
    case "thumps": {
      const low = new Biquad("low", rate, 260);
      return (t) => low.run(Math.sin(TAU * 62 * t) * Math.exp(-t * 38) + hiss() * 0.25 * Math.exp(-t * 90)) * Math.min(1, t * 900) * Math.min(1, (0.125 - t) * 200);
    }
    case "voices": {
      // Forty people talking at once: vowel-shaped noise whose pitch and level wander.
      const talkers = Array.from({ length: 40 }, () => ({
        vowel: new Biquad("band", rate, 350 + random() * 500, 5), bright: new Biquad("band", rate, 1000 + random() * 900, 6),
        hz: 95 + random() * 170, pace: 1.5 + random() * 3, at: random() * TAU, phase: 0,
      }));
      return (t) => {
        let sum = 0;
        for (const p of talkers) {
          p.phase = (p.phase + (p.hz * (1 + 0.08 * Math.sin(t * p.pace * 1.7 + p.at))) / rate) % 1;
          const say = Math.max(0, Math.sin(t * p.pace + p.at) + 0.3 * Math.sin(t * p.pace * 2.7));
          const buzz = (p.phase * 2 - 1) * say + hiss() * 0.05 * say;
          sum += p.vowel.run(buzz) + p.bright.run(buzz) * 0.45;
        }
        return sum;
      };
    }
    default: {
      const unknown: never = colour;
      throw new Error(`Unknown noise ${String(unknown)}`);
    }
  }
}
