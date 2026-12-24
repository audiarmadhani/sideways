import type { Car, Wheel } from "../sim/car";
import { clamp } from "../sim/random";
import { SURFACES, type Weather } from "../sim/surfaces";
import type { Dial, Rack } from "./rack";

/** Normal weight on one wheel, N. */
const RESTING_LOAD = 3700;

/** How much of each kind of ground noise the four wheels make together, 0 to 1. */
export interface GroundNoise {
  squeal: number;
  scrub: number;
  gravel: number;
  snow: number;
  wet: number;
  kerb: number;
  ice: number;
}

const ramp = (v: number, from: number, to: number) => clamp((v - from) / (to - from), 0, 1);

export function groundNoise(wheels: readonly Wheel[], speed: number, weather: Weather, out: GroundNoise): GroundNoise {
  out.squeal = out.scrub = out.gravel = out.snow = out.wet = out.kerb = out.ice = 0;
  const rolling = ramp(speed, 2, 28);
  for (const { grounded, surface, slide, load } of wheels) {
    if (!grounded) continue;
    const weight = clamp(load / RESTING_LOAD, 0, 1.6) / 4;
    const { marks } = SURFACES[surface];
    if (surface === "kerb") out.kerb += rolling / 4;
    switch (marks) {
      case "rubber":
        if (weather === "rain") {
          out.wet += (0.45 * rolling + 0.75 * ramp(slide, 2, 14)) * weight;
          out.squeal += 0.14 * ramp(slide, 6, 16) * weight;
        } else if (weather === "snow") {
          out.snow += (0.35 * rolling + 0.8 * ramp(slide, 1.5, 12)) * weight;
        } else {
          out.squeal += ramp(slide, 2.6, 13) * weight;
          out.scrub += ramp(slide, 1.2, 12) * weight;
        }
        break;
      case "dirt":
        out.gravel += (0.5 * rolling + 0.8 * ramp(slide, 1.5, 12)) * weight;
        break;
      case "snow":
        out.snow += (0.5 * rolling + 0.8 * ramp(slide, 1.5, 12)) * weight;
        break;
      case "none":
        if (surface === "ford") out.wet += (0.7 * rolling + 0.6 * ramp(slide, 2, 14)) * weight;
        else out.ice += (0.3 * rolling + 0.6 * ramp(slide, 2, 12)) * weight;
        break;
      default: {
        const unknown: never = marks;
        throw new Error(`Unknown marks ${String(unknown)}`);
      }
    }
  }
  return out;
}

/** Rubber singing on asphalt: narrow bands of noise around a wavering tone. */
export class Squeal {
  private readonly bands: readonly { dial: Dial; ratio: number }[];
  private readonly tone: Dial;
  private readonly level: Dial;
  private readonly pan: Dial;
  private wander = Math.random() * 100;

  constructor(rack: Rack, to: AudioNode) {
    const place = rack.panner(to);
    const out = rack.gain(0, rack.filter("lowpass", 2300, 0.5, place));
    const parts = [{ ratio: 1, q: 9, gain: 4.6 }, { ratio: 1.51, q: 11, gain: 3 }, { ratio: 2.24, q: 9, gain: 0.8 }].map(({ ratio, q, gain }) => ({
      ratio, node: rack.filter("bandpass", 720 * ratio, q, rack.gain(gain, out)),
    }));
    rack.noise("white", ...parts.map((p) => p.node));
    const tone = rack.oscillator("triangle", 720, rack.gain(0.16, out));
    rack.noise("white", rack.filter("lowpass", 90, 0.7, rack.gain(900, tone.detune)));
    this.bands = parts.map(({ ratio, node }) => ({ ratio, dial: rack.dial(node.frequency, 0.05) }));
    this.tone = rack.dial(tone.frequency, 0.05);
    this.level = rack.dial(out.gain, 0.045);
    this.pan = rack.dial(place.pan, 0.06);
  }

  /** `amount` is 0 to 1. */
  update(amount: number, gain: number, pan: number, dt: number): void {
    this.wander += dt;
    const w = this.wander;
    const hz = 610 + 210 * amount + 26 * Math.sin(w * 5.3) + 18 * Math.sin(w * 8.9);
    for (const { dial, ratio } of this.bands) dial.set(hz * ratio);
    this.tone.set(hz);
    this.level.set(gain * amount ** 1.25);
    this.pan.set(pan);
  }
}

/** Everything the player's own tyres and bodywork do to the ground and the air. */
export class RoadNoise {
  private readonly noise: GroundNoise = { squeal: 0, scrub: 0, gravel: 0, snow: 0, wet: 0, kerb: 0, ice: 0 };
  private readonly squeal: Squeal;
  private readonly levels: Record<"scrub" | "gravel" | "snow" | "wet" | "kerb" | "ice" | "roll" | "wind" | "scrape", Dial>;
  private readonly rollPitch: Dial;
  private readonly windPitch: Dial;
  private readonly kerbPace: Dial;
  private readonly gravelPace: Dial;

  constructor(rack: Rack, to: AudioNode, private readonly weather: Weather) {
    this.squeal = new Squeal(rack, to);
    const scrub = rack.gain(0, to);
    rack.noise("pink", rack.filter("bandpass", 420, 0.6, scrub));
    const gravel = rack.gain(0, to);
    const stones = rack.noise("gravel", rack.filter("lowpass", 1900, 0.5, gravel));
    rack.noise("brown", rack.filter("lowpass", 420, 0.6, rack.gain(0.8, gravel)));
    const snow = rack.gain(0, to);
    rack.noise("pink", rack.filter("bandpass", 480, 0.55, snow));
    rack.noise("gravel", rack.filter("lowpass", 800, 0.6, rack.gain(0.55, snow)));
    const wet = rack.gain(0, to);
    rack.noise("pink", rack.filter("bandpass", 1250, 0.5, wet));
    const ice = rack.gain(0, to);
    rack.noise("pink", rack.filter("bandpass", 1500, 2.2, ice));
    const kerb = rack.gain(0, to);
    const thumps = rack.noise("thumps", kerb);
    const roll = rack.gain(0, to);
    const rollBand = rack.filter("lowpass", 200, 0.6, roll);
    rack.noise("brown", rollBand);
    const wind = rack.gain(0, to);
    const windBand = rack.filter("bandpass", 400, 0.6, wind);
    rack.noise("pink", windBand);
    const scrape = rack.gain(0, to);
    rack.noise("white", rack.filter("bandpass", 640, 2.6, rack.gain(1.5, scrape)), rack.filter("bandpass", 1450, 3.5, rack.gain(0.7, scrape)));
    rack.noise("gravel", rack.filter("lowpass", 1300, 0.7, scrape));

    this.levels = {
      scrub: rack.dial(scrub.gain), gravel: rack.dial(gravel.gain), snow: rack.dial(snow.gain), wet: rack.dial(wet.gain), kerb: rack.dial(kerb.gain, 0.02),
      ice: rack.dial(ice.gain), roll: rack.dial(roll.gain), wind: rack.dial(wind.gain, 0.12), scrape: rack.dial(scrape.gain, 0.03),
    };
    this.rollPitch = rack.dial(rollBand.frequency, 0.1);
    this.windPitch = rack.dial(windBand.frequency, 0.15);
    this.kerbPace = rack.dial(thumps.playbackRate, 0.05);
    this.gravelPace = rack.dial(stones.playbackRate, 0.1);
  }

  update(car: Pick<Car, "speed" | "wheels" | "airTime">, scraping: number, dt: number): void {
    const { speed } = car;
    const n = groundNoise(car.wheels, speed, this.weather, this.noise);
    const fast = clamp(speed / 45, 0, 1);
    this.squeal.update(clamp(n.squeal, 0, 1), 0.36, 0, dt);
    this.levels.scrub.set(0.24 * clamp(n.scrub, 0, 1));
    this.levels.gravel.set(0.25 * clamp(n.gravel, 0, 1.1));
    this.gravelPace.set(0.75 + 0.6 * fast);
    this.levels.snow.set(0.34 * clamp(n.snow, 0, 1.1));
    this.levels.wet.set(0.36 * clamp(n.wet, 0, 1.1));
    this.levels.ice.set(0.22 * clamp(n.ice, 0, 1));
    this.levels.kerb.set(0.2 * clamp(n.kerb * 1.6, 0, 1));
    // One thump per rib, but never so fast that it turns into a tone.
    this.kerbPace.set(clamp(speed / 9, 0.6, 3.4));
    const grounded = car.airTime > 0 ? 0 : 1;
    this.levels.roll.set(grounded * 0.17 * fast);
    this.rollPitch.set(110 + 320 * fast);
    this.levels.wind.set(0.2 * fast ** 2);
    this.windPitch.set(260 + 520 * fast);
    this.levels.scrape.set(0.27 * scraping);
  }
}
