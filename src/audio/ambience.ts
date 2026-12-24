import type { Level } from "../sim/level";
import type { Conditions } from "../sim/surfaces";
import type { NoiseColour } from "./dsp";
import type { Ear } from "./hearing";
import type { Mixer } from "./mixer";
import type { Dial, Rack } from "./rack";
import type { SampleName } from "./samples";

/** A layer of steady background noise that breathes slowly. */
interface Bed {
  readonly noise: NoiseColour;
  readonly filter: BiquadFilterType;
  readonly hz: number;
  readonly q: number;
  readonly level: number;
  /** Share of the level that comes and goes, and how long that takes in seconds. */
  readonly swell: number;
  readonly period: number;
}

/** A sound that turns up now and then somewhere around you. */
interface Call {
  readonly sample: SampleName;
  /** Seconds between two of them, least and most. */
  readonly every: readonly [number, number];
  readonly level: number;
}

interface Scene {
  readonly beds: readonly Bed[];
  readonly calls: readonly Call[];
}

const SEA: readonly Bed[] = [
  { noise: "pink", filter: "lowpass", hz: 620, q: 0.5, level: 0.085, swell: 0.75, period: 9.5 },
  { noise: "pink", filter: "bandpass", hz: 1300, q: 0.5, level: 0.035, swell: 0.9, period: 7.1 },
];
const WIND: Bed = { noise: "pink", filter: "bandpass", hz: 380, q: 0.7, level: 0.12, swell: 0.7, period: 12 };
const LEAVES: Bed = { noise: "pink", filter: "bandpass", hz: 1700, q: 0.5, level: 0.05, swell: 0.8, period: 8 };
const RAIN: readonly Bed[] = [
  { noise: "pink", filter: "highpass", hz: 900, q: 0.4, level: 0.085, swell: 0.15, period: 14 },
  { noise: "gravel", filter: "bandpass", hz: 1300, q: 0.4, level: 0.05, swell: 0.1, period: 11 },
  { noise: "brown", filter: "lowpass", hz: 260, q: 0.5, level: 0.05, swell: 0.3, period: 17 },
];
const SNOWFALL: readonly Bed[] = [
  { noise: "brown", filter: "lowpass", hz: 300, q: 0.5, level: 0.09, swell: 0.6, period: 11 },
  { noise: "pink", filter: "bandpass", hz: 520, q: 1.6, level: 0.05, swell: 0.85, period: 7.7 },
];

export function sceneOf(theme: Level["theme"], { weather, time }: Conditions): Scene {
  const quiet = weather === "rain" || weather === "snow";
  const night = time === "night";
  const place = placeOf(theme, quiet, night);
  const beds = [...place.beds, ...(weather === "rain" ? RAIN : weather === "snow" ? SNOWFALL : [])];
  const foghorn: Call[] = weather === "fog" && (theme === "coast" || theme === "docks") ? [{ sample: "horn", every: [14, 26], level: 0.1 }] : [];
  return { beds, calls: [...place.calls, ...foghorn] };
}

function placeOf(theme: Level["theme"], quiet: boolean, night: boolean): Scene {
  switch (theme) {
    case "coast":
      return { beds: SEA, calls: quiet ? [] : night ? [{ sample: "cricket", every: [0.8, 2.5], level: 0.022 }] : [{ sample: "gull", every: [5, 16], level: 0.05 }] };
    case "autumn":
    case "forest":
      return { beds: [WIND, LEAVES], calls: quiet ? [] : night ? [{ sample: "cricket", every: [0.6, 1.8], level: 0.026 }] : [{ sample: "bird", every: [3, 10], level: 0.035 }] };
    case "savanna":
      return { beds: [WIND], calls: quiet ? [] : night ? [{ sample: "cricket", every: [0.4, 1.4], level: 0.03 }] : [{ sample: "cricket", every: [1.5, 5], level: 0.016 }, { sample: "bird", every: [8, 22], level: 0.03 }] };
    case "alpine":
      return { beds: [WIND, { ...WIND, hz: 640, q: 3, level: 0.04, swell: 0.95, period: 6.3 }], calls: [] };
    case "docks":
      return {
        beds: [
          { noise: "brown", filter: "bandpass", hz: 100, q: 5, level: 0.17, swell: 0.12, period: 5 },
          { noise: "brown", filter: "lowpass", hz: 380, q: 0.5, level: 0.06, swell: 0.4, period: 13 },
        ],
        calls: [{ sample: "clank", every: [6, 19], level: 0.05 }, { sample: "horn", every: [45, 110], level: 0.06 }, ...(quiet || night ? [] : [{ sample: "gull", every: [12, 30], level: 0.03 } as const])],
      };
    case "testpad":
      return { beds: [{ ...WIND, level: 0.05 }], calls: [] };
    default: {
      const unknown: never = theme;
      throw new Error(`Unknown theme ${String(unknown)}`);
    }
  }
}

const pick = ([from, to]: readonly [number, number]) => from + Math.random() * (to - from);

type Place = Level["spawn"]["position"];

/** Where the crowd is: in the grandstand, or at every bend of a rally stage. */
function gatherings({ scatter, track }: Level): readonly Place[] {
  if (track?.def.style !== "rally") return scatter.filter((s) => s.kind === "grandstand").map((s) => s.position);
  const bends = track.samples.filter((s) => Math.abs(s.curvature) > 1 / 40);
  return bends.filter((_, i) => i % 6 === 0).map((s) => s.position);
}

/** The place itself: sea, wind, rain, birds, harbour, and the crowd beside the track. */
export class Ambience {
  private readonly beds: readonly { bed: Bed; level: Dial; offset: number }[];
  private readonly calls: readonly { call: Call; wait: number }[];
  private readonly crowd: { places: readonly Place[]; level: Dial; pan: Dial } | null = null;
  private nearCrowd = 0;
  private crowdPan = 0;
  private time = 0;

  constructor(rack: Rack, to: AudioNode, private readonly mixer: Mixer, level: Level, conditions: Conditions) {
    const { beds, calls } = sceneOf(level.theme, conditions);
    this.beds = beds.map((bed) => {
      const out = rack.gain(0, to);
      rack.noise(bed.noise, rack.filter(bed.filter, bed.hz, bed.q, out));
      return { bed, level: rack.dial(out.gain, 0.4), offset: Math.random() * 7 };
    });
    this.calls = calls.map((call) => ({ call, wait: pick(call.every) * 0.6 }));
    const places = gatherings(level);
    if (places.length > 0) {
      const place = rack.panner(to);
      const out = rack.gain(0, place);
      rack.noise("voices", rack.filter("lowpass", 1900, 0.5, out));
      this.crowd = { places, level: rack.dial(out.gain, 0.2), pan: rack.dial(place.pan, 0.1) };
    }
  }

  update(ear: Ear, dt: number): void {
    this.time += dt;
    for (const { bed, level, offset } of this.beds) {
      const wave = 0.5 + 0.35 * Math.sin((this.time / bed.period) * Math.PI * 2 + offset) + 0.15 * Math.sin((this.time / bed.period) * 4.1 + offset * 2);
      level.set(bed.level * 1.7 * (1 - bed.swell + bed.swell * wave));
    }
    for (const entry of this.calls) {
      entry.wait -= dt;
      if (entry.wait > 0) continue;
      entry.wait = pick(entry.call.every);
      this.mixer.play(entry.call.sample, { gain: entry.call.level * (0.5 + Math.random() * 0.8), pan: Math.random() * 1.6 - 0.8, rate: 0.9 + Math.random() * 0.2 });
    }
    if (this.crowd) {
      this.nearCrowd = 0;
      for (const place of this.crowd.places) {
        const { gain, pan } = ear.listen(place, 20);
        if (gain > this.nearCrowd) [this.nearCrowd, this.crowdPan] = [gain, pan];
      }
      this.crowd.level.set(0.3 * this.nearCrowd);
      this.crowd.pan.set(this.crowdPan);
    }
  }

  cheer(excitement: number): void {
    // The crowd is heard a little from anywhere when something big happens.
    this.mixer.play("cheer", { gain: 0.32 * excitement * Math.max(this.nearCrowd, 0.12), pan: this.crowdPan, rate: 0.94 + Math.random() * 0.12 });
  }

  get crowdNearby(): number {
    return this.nearCrowd;
  }
}
