import { smoothstep } from "../sim/random";
import { draw, type Mode, type Pen, ring, TAU } from "./dsp";

/** One-off sounds, drawn sample by sample and kept in memory. Peaks are 0.9 unless said otherwise. */
interface Recipe {
  readonly seconds: number;
  /** Versions that differ a little, so repeats don't sound like a machine gun. */
  readonly takes: number;
  compose(pen: Pen): (t: number) => number;
}

const hit = (t: number, speed: number) => Math.exp(-t * speed);
const rise = (t: number, seconds: number) => Math.min(1, t / seconds);

/** A soft bell: a tone with a few overtones that fade faster than it does. */
function bell(hz: number, at: number, length: number, t: number): number {
  const s = t - at;
  if (s < 0) return 0;
  const body = Math.sin(TAU * hz * s) + 0.32 * Math.sin(TAU * hz * 2 * s) * hit(s, 4 / length) + 0.12 * Math.sin(TAU * hz * 3.01 * s) * hit(s, 9 / length);
  return body * rise(s, 0.004) * hit(s, 3.2 / length);
}

function modes(pen: Pen, count: number, from: number, to: number, decay: number): Mode[] {
  return Array.from({ length: count }, () => {
    const place = pen.random();
    return { hz: from * (to / from) ** place, level: (0.4 + pen.random() * 0.6) * (1 - 0.6 * place), decay: decay * (0.5 + pen.random()) * (1 - 0.55 * place) };
  });
}

export const RECIPES = {
  /** Bodywork folding: a heavy thud, a crunch of torn noise and a short metal ring. */
  crunch: {
    seconds: 0.75, takes: 4,
    compose(pen) {
      const metal = ring(modes(pen, 12, 180, 1900, 0.11), pen);
      const low = pen.filter("low", 900);
      const tear = pen.filter("band", 750 + pen.random() * 500, 0.8);
      const folds = Array.from({ length: 7 }, () => pen.random() ** 1.6 * 0.3);
      return (t) => {
        const crumple = folds.reduce((sum, at) => sum + (t >= at ? hit(t - at, 60) : 0), 0);
        return Math.sin(TAU * (92 + 70 * hit(t, 30)) * t) * hit(t, 15) * 0.7 + low.run(pen.hiss()) * hit(t, 22) * 2.2 + tear.run(pen.hiss()) * crumple * 1.5 + metal(t) * 0.24;
      };
    },
  },
  /** A wall: almost all thud, a little grit. */
  concrete: {
    seconds: 0.5, takes: 4,
    compose(pen) {
      const grit = pen.filter("band", 1100, 0.7);
      const low = pen.filter("low", 520);
      const panel = ring(modes(pen, 6, 150, 700, 0.07), pen);
      return (t) => Math.sin(TAU * (84 + 80 * hit(t, 40)) * t) * hit(t, 17) * 0.9 + low.run(pen.hiss()) * hit(t, 20) * 2.6 + grit.run(pen.hiss()) * hit(t, 34) * 0.7 + panel(t) * 0.45;
    },
  },
  /** A shipping container or a stand: a big hollow drum. */
  container: {
    seconds: 1.6, takes: 3,
    compose(pen) {
      const drum = ring([{ hz: 66, level: 1.4, decay: 0.32 }, { hz: 104, level: 1, decay: 0.42 }, { hz: 151, level: 0.7, decay: 0.38 }, ...modes(pen, 12, 190, 1300, 0.26)], pen);
      const low = pen.filter("low", 700);
      return (t) => drum(t) * rise(t, 0.003) + low.run(pen.hiss()) * hit(t, 30) * 1.6;
    },
  },
  tyre: {
    seconds: 0.4, takes: 4,
    compose(pen) {
      const low = pen.filter("low", 330);
      const bounce = 118 + pen.random() * 34;
      return (t) => Math.sin(TAU * bounce * (1 + 0.5 * hit(t, 26)) * t) * hit(t, 17) * 1.4 + low.run(pen.hiss()) * hit(t, 30) * 2.2;
    },
  },
  plastic: {
    seconds: 0.35, takes: 4,
    compose(pen) {
      const base = 230 + pen.random() * 120;
      const shell = ring([1, 1.62, 2.31, 3.4].map((k, i) => ({ hz: base * k, level: 1 / (i + 1), decay: 0.06 / (1 + i * 0.4) })), pen);
      const low = pen.filter("band", 900, 0.8);
      return (t) => shell(t) * rise(t, 0.002) + low.run(pen.hiss()) * hit(t, 55) * 1.2;
    },
  },
  wood: {
    seconds: 0.5, takes: 4,
    compose(pen) {
      const base = 150 + pen.random() * 60;
      const plank = ring([1, 2.4, 3.9, 5.2].map((k, i) => ({ hz: base * k, level: 1 / (1 + i * 0.7), decay: 0.07 / (1 + i * 0.3) })), pen);
      const crack = pen.filter("band", 1300, 0.9);
      const second = 0.03 + pen.random() * 0.05;
      return (t) => plank(t) * 1.2 + crack.run(pen.hiss()) * (hit(t, 70) + (t > second ? 0.8 * hit(t - second, 80) : 0));
    },
  },
  straw: {
    seconds: 0.35, takes: 3,
    compose(pen) {
      const low = pen.filter("low", 600);
      const dry = pen.filter("band", 1700, 0.6);
      return (t) => low.run(pen.hiss()) * hit(t, 18) * 1.6 + dry.run(pen.hiss()) * hit(t, 14) * 0.35;
    },
  },
  /** Loose parts and glass hitting the road. */
  clatter: {
    seconds: 1.1, takes: 3,
    compose(pen) {
      const falls = Array.from({ length: 9 }, () => ({ at: pen.random() ** 1.4 * 0.75, sound: ring(modes(pen, 5, 400, 2300, 0.05), pen), level: 0.3 + pen.random() * 0.7 }));
      return (t) => falls.reduce((sum, f) => (t >= f.at ? sum + f.sound(t - f.at) * f.level * rise(t - f.at, 0.002) * (1 - 0.6 * f.at) : sum), 0);
    },
  },
  /** Suspension reaching the end of its travel. */
  landing: {
    seconds: 0.5, takes: 3,
    compose(pen) {
      const low = pen.filter("low", 300);
      const rattle = ring(modes(pen, 5, 240, 900, 0.05), pen);
      return (t) => Math.sin(TAU * (74 + 70 * hit(t, 22)) * t) * hit(t, 12) * 0.9 + low.run(pen.hiss()) * hit(t, 18) * 2.6 + rattle(t) * 0.24;
    },
  },
  explosion: {
    seconds: 2.2, takes: 1,
    compose(pen) {
      const low = pen.filter("low", 900);
      return (t) => {
        low.tune(120 + 1500 * hit(t, 5));
        return Math.tanh(Math.sin(TAU * (48 + 80 * hit(t, 12)) * t) * hit(t, 3.8) * 0.9 + low.run(pen.hiss()) * 4 * hit(t, 2.6));
      };
    },
  },
  splash: {
    seconds: 1.8, takes: 1,
    compose(pen) {
      const body = pen.filter("low", 1400);
      const spray = pen.filter("band", 2000, 0.5);
      const drops = Array.from({ length: 26 }, () => ({ at: 0.25 + pen.random() * 1.2, hz: 500 + pen.random() * 1300 }));
      return (t) => {
        body.tune(300 + 1500 * hit(t, 4));
        const plops = drops.reduce((sum, d) => (t >= d.at && t < d.at + 0.09 ? sum + Math.sin(TAU * d.hz * (1 + 3 * (t - d.at)) * (t - d.at)) * hit(t - d.at, 60) : sum), 0);
        return Math.sin(TAU * 60 * t) * hit(t, 9) + body.run(pen.hiss()) * hit(t, 3.4) * 2.2 + spray.run(pen.hiss()) * rise(t, 0.08) * hit(t, 3) * 0.7 + plops * 0.12;
      };
    },
  },

  /** Unburnt fuel in the exhaust. */
  pop: {
    seconds: 0.12, takes: 5,
    compose(pen) {
      const low = pen.filter("band", 280 + pen.random() * 260, 0.9);
      return (t) => low.run(pen.hiss()) * hit(t, 46) * 2 + 0.5 * Math.sin(TAU * 140 * t) * hit(t, 45);
    },
  },
  shift: {
    seconds: 0.09, takes: 2,
    compose(pen) {
      const low = pen.filter("low", 700);
      return (t) => Math.sin(TAU * 130 * t) * hit(t, 60) + low.run(pen.hiss()) * hit(t, 80);
    },
  },
  /** Pressure let out of a turbo when the throttle shuts. */
  blowOff: {
    seconds: 0.55, takes: 2,
    compose(pen) {
      const air = pen.filter("band", 1800, 1.4);
      const body = pen.filter("low", 900);
      return (t) => {
        air.tune(2100 - 1500 * smoothstep(0, 0.4, t), 1.4);
        const flutter = 1 - 0.45 * (0.5 + 0.5 * Math.sin(TAU * 27 * t)) * smoothstep(0.05, 0.2, t);
        return (air.run(pen.hiss()) * 1.4 + body.run(pen.hiss()) * 0.4) * rise(t, 0.012) * hit(t, 7) * flutter;
      };
    },
  },

  beep: { seconds: 0.32, takes: 1, compose: () => (t) => bell(523.3, 0, 0.45, t) + 0.35 * bell(261.6, 0, 0.45, t) },
  go: { seconds: 0.9, takes: 1, compose: () => (t) => bell(1046.5, 0, 1.1, t) + 0.6 * bell(784, 0, 1.1, t) + 0.5 * bell(523.3, 0, 1.1, t) },
  lap: { seconds: 0.8, takes: 1, compose: () => (t) => bell(784, 0, 0.6, t) + bell(1174.7, 0.11, 0.9, t) },
  bestLap: { seconds: 1.5, takes: 1, compose: () => (t) => [659.3, 830.6, 987.8, 1318.5].reduce((sum, hz, i) => sum + bell(hz, i * 0.1, i === 3 ? 1.5 : 0.7, t), 0) },
  finish: {
    seconds: 2.6, takes: 1,
    compose: () => (t) => [[392, 0], [523.3, 0.14], [659.3, 0.28], [784, 0.42], [523.3, 0.62], [659.3, 0.62], [1046.5, 0.62]].reduce((sum, [hz = 0, at = 0]) => sum + bell(hz, at, at > 0.6 ? 2.4 : 0.6, t), 0),
  },
  banked: { seconds: 0.4, takes: 1, compose: () => (t) => bell(1174.7, 0, 0.25, t) + 0.8 * bell(1568, 0.06, 0.4, t) },
  pickup: { seconds: 0.55, takes: 1, compose: () => (t) => bell(587.3, 0, 0.35, t) + bell(880, 0.09, 0.6, t) },
  /** A till: two bright notes and a rattle of coins. */
  delivery: {
    seconds: 1.1, takes: 1,
    compose(pen) {
      const coins = Array.from({ length: 8 }, (_, i) => ({ at: 0.16 + i * 0.045 + pen.random() * 0.02, hz: 1700 + pen.random() * 900 }));
      return (t) => bell(880, 0, 0.5, t) + bell(1318.5, 0.1, 1, t) + coins.reduce((sum, c) => sum + 0.18 * bell(c.hz, c.at, 0.12, t), 0);
    },
  },
  heat: {
    seconds: 0.9, takes: 1,
    compose(pen) {
      const low = pen.filter("low", 1300);
      const stab = (hz: number, s: number) => (s < 0 ? 0 : (Math.sin(TAU * hz * s) + 0.5 * Math.sin(TAU * hz * 2 * s) + 0.33 * Math.sin(TAU * hz * 3 * s)) * rise(s, 0.006) * hit(s, 6));
      return (t) => low.run(stab(220, t) + stab(233.1, t) + stab(277.2, t - 0.16) + stab(293.7, t - 0.16));
    },
  },
  busted: {
    seconds: 2, takes: 1,
    compose(pen) {
      const low = pen.filter("low", 1100);
      const notes = [[293.7, 0], [277.2, 0.28], [261.6, 0.56], [185, 0.84]] as const;
      return (t) =>
        low.run(notes.reduce((sum, [hz, at], i) => {
          const s = t - at;
          if (s < 0) return sum;
          const wave = Math.sin(TAU * hz * s) + 0.5 * Math.sin(TAU * hz * 2 * s) + 0.3 * Math.sin(TAU * hz * 3 * s);
          return sum + wave * rise(s, 0.01) * hit(s, i === 3 ? 2.6 : 7);
        }, 0));
    },
  },
  move: { seconds: 0.05, takes: 1, compose: () => (t) => Math.sin(TAU * 1250 * t) * hit(t, 130) },
  select: { seconds: 0.2, takes: 1, compose: () => (t) => bell(740, 0, 0.14, t) + 0.8 * bell(1108.7, 0.045, 0.22, t) },
  back: { seconds: 0.16, takes: 1, compose: () => (t) => bell(554.4, 0, 0.12, t) + 0.7 * bell(415.3, 0.04, 0.16, t) },

  gull: {
    seconds: 1.5, takes: 3,
    compose(pen) {
      const cries = Array.from({ length: 2 + Math.floor(pen.random() * 2) }, (_, i) => ({ at: i * (0.34 + pen.random() * 0.1), hz: 850 + pen.random() * 220 }));
      let phase = 0;
      return (t) => {
        const cry = cries.findLast((c) => t >= c.at);
        if (!cry) return 0;
        const s = (t - cry.at) / 0.3;
        if (s >= 1) return 0;
        phase += (cry.hz * (1 + 0.45 * Math.sin(Math.PI * Math.min(1, s * 1.5)) - 0.25 * s)) / pen.rate;
        return (Math.sin(TAU * phase) + 0.5 * Math.sin(TAU * phase * 2) + 0.2 * Math.sin(TAU * phase * 3)) * Math.sin(Math.PI * s) ** 0.7;
      };
    },
  },
  bird: {
    seconds: 1.1, takes: 4,
    compose(pen) {
      const base = 2000 + pen.random() * 500;
      const pace = 6 + pen.random() * 5;
      const sweep = (pen.random() - 0.5) * 900;
      let phase = 0;
      return (t) => {
        const s = (t * pace) % 1;
        phase += (base + sweep * s + 160 * Math.sin(TAU * 30 * t)) / pen.rate;
        return Math.sin(TAU * phase) * Math.sin(Math.PI * Math.min(1, s * 1.5)) ** 2 * (s < 0.66 ? 1 : 0) * Math.sin((Math.PI * t) / 1.1);
      };
    },
  },
  cricket: {
    seconds: 0.5, takes: 2,
    compose(pen) {
      const hz = 2150 + pen.random() * 250;
      return (t) => Math.sin(TAU * hz * t) * Math.max(0, Math.sin(TAU * 34 * t)) * (t % 0.17 < 0.1 ? 1 : 0) * Math.sin((Math.PI * t) / 0.5);
    },
  },
  /** Something heavy being put down on the far side of the harbour. */
  clank: {
    seconds: 2, takes: 3,
    compose(pen) {
      const metal = ring(modes(pen, 9, 170, 1100, 0.45), pen);
      return (t) => metal(t) * rise(t, 0.004);
    },
  },
  horn: {
    seconds: 3.2, takes: 1,
    compose(pen) {
      const low = pen.filter("low", 420);
      return (t) => {
        const wave = (hz: number) => 2 * ((hz * t) % 1) - 1;
        return low.run(wave(87.3) + 0.8 * wave(110.4)) * rise(t, 0.25) * Math.min(1, (3.2 - t) / 0.9);
      };
    },
  },
  cheer: {
    seconds: 3, takes: 2,
    compose(pen) {
      const people = Array.from({ length: 34 }, () => ({ hz: 190 + pen.random() * 330, vowel: pen.filter("band", 650 + pen.random() * 700, 4), late: pen.random() * 0.5, phase: 0, sway: pen.random() * TAU }));
      const claps = pen.filter("band", 1400, 0.9);
      return (t) => {
        const swell = Math.min(1, t / 0.35) * Math.min(1, (3 - t) / 1.6);
        let sum = 0;
        for (const p of people) {
          p.phase = (p.phase + (p.hz * (1 + 0.12 * Math.sin(t * 2.1 + p.sway))) / pen.rate) % 1;
          sum += p.vowel.run(p.phase * 2 - 1) * (t > p.late ? 1 : 0);
        }
        return (sum * 0.3 + claps.run(pen.hiss() * (pen.random() < 0.02 ? 9 : 0.4)) * 0.9) * swell;
      };
    },
  },
} as const satisfies Record<string, Recipe>;

export type SampleName = keyof typeof RECIPES;
export const SAMPLE_NAMES = Object.keys(RECIPES).filter((k): k is SampleName => k in RECIPES);

export function renderSample(name: SampleName, take: number, rate: number): Float32Array<ArrayBuffer> {
  const recipe: Recipe = RECIPES[name];
  return draw(recipe.seconds, rate, SAMPLE_NAMES.indexOf(name) * 31 + take * 7 + 1, 0.9, (pen) => recipe.compose(pen));
}

export const takesOf = (name: SampleName): number => RECIPES[name].takes;
