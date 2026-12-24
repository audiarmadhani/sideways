import { smoothstep } from "../sim/random";
import type { Heard } from "./hearing";
import type { Dial, Rack } from "./rack";

/** Seconds for the slow wail to go up and down once, and for the fast yelp used up close. */
const WAIL = 4.2;
const YELP = 0.42;

/** One police siren: a buzzy tone sweeping up and down, duller the further away it is. */
export class SirenVoice {
  private readonly pitch: Dial;
  private readonly corner: Dial;
  private readonly level: Dial;
  private readonly pan: Dial;
  private readonly tempo = 0.92 + Math.random() * 0.16;
  private phase = Math.random();
  private yelping = false;

  constructor(rack: Rack, to: AudioNode) {
    const place = rack.panner(to);
    const out = rack.gain(0, place);
    const corner = rack.filter("lowpass", 1200, 0.6, out);
    const horn = rack.filter("bandpass", 950, 0.8, corner);
    const tone = rack.oscillator("sawtooth", 700, horn);
    this.pitch = rack.dial(tone.frequency, 0.02);
    this.corner = rack.dial(corner.frequency, 0.1);
    this.level = rack.dial(out.gain, 0.1);
    this.pan = rack.dial(place.pan, 0.08);
  }

  update({ distance, gain, pan, cents }: Heard, dt: number): void {
    // Different thresholds on the way in and out, so it doesn't dither between the two.
    this.yelping = distance < (this.yelping ? 24 : 15);
    this.phase = (this.phase + (dt * this.tempo) / (this.yelping ? YELP : WAIL)) % 1;
    const swing = this.yelping ? 1 - this.phase : smoothstep(0, 0.45, this.phase) * (1 - smoothstep(0.5, 1, this.phase));
    this.pitch.set(560 * 2 ** (swing * 1.05 + cents / 1200));
    this.corner.set(500 + 2000 * gain);
    this.level.set(0.15 * gain);
    this.pan.set(pan);
  }

  mute(): void {
    this.level.set(0);
  }
}
