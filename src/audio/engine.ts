import { BODY_STYLES, type BodyStyle } from "../sim/carSpecs";
import type { PartId } from "../sim/parts";
import { clamp, mix } from "../sim/random";
import { basePitch, ENGINES, type EngineProfile, engineWave, tunedEngine } from "./engineProfiles";
import type { Mixer } from "./mixer";
import type { Dial, Rack } from "./rack";

export interface EngineState {
  /** Share of the red line, 0 to 1. */
  readonly rpm: number;
  readonly gear: number;
  /** 0 to 1: how hard the engine is pulling. */
  readonly load: number;
  /** Everything outside the engine that makes it quieter, 0 to 1. */
  readonly gain: number;
  readonly pan: number;
  readonly cents: number;
}

const waves = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();

function waveFor(context: BaseAudioContext, style: BodyStyle, rich: boolean): PeriodicWave {
  let known = waves.get(context);
  if (!known) waves.set(context, (known = new Map()));
  const key = `${style}${rich}`;
  let wave = known.get(key);
  if (!wave) known.set(key, (wave = new PeriodicWave(context, { ...engineWave(style, rich), disableNormalization: true })));
  return wave;
}

/**
 * One engine: two waveforms in step with the crank, one for pulling and one for coasting, sent
 * through a squash, a filter that opens with the revs, and the resonances of the exhaust.
 */
export class EngineVoice {
  private profile: EngineProfile = ENGINES[BODY_STYLES[0]];
  private readonly rich: OscillatorNode;
  private readonly plain: OscillatorNode;
  private readonly richLevel: Dial;
  private readonly plainLevel: Dial;
  private readonly pitches: readonly Dial[];
  private readonly shift: readonly Dial[];
  private readonly push: Dial;
  private readonly corner: Dial;
  private readonly body: readonly BiquadFilterNode[];
  private readonly level: Dial;
  private readonly pan: Dial;
  private readonly clutch: AudioParam;
  private readonly extras: { breath: Dial; breathPitch: Dial; whistle: Dial; whistlePitch: Dial } | null;

  private gear = 1;
  private load = 0;
  private boost = 0;

  /** `detailed` adds intake and turbo, for the car you sit in. */
  constructor(private readonly rack: Rack, to: AudioNode, private readonly mixer: Mixer, detailed: boolean) {
    const place = rack.panner(to);
    const out = rack.gain(0, place);
    const clutch = rack.gain(1, out);
    const high = rack.filter("peaking", 600, 1.2, clutch, 4);
    const low = rack.filter("peaking", 140, 1, high, 5);
    const corner = rack.filter("lowpass", 500, 0.5, low);
    const squash = rack.drive(2, corner);
    const push = rack.gain(0.6, squash);
    // No two explosions are alike: a little noise on the level and the pitch keeps the tone from sounding like an organ.
    const uneven = rack.gain(1, push);
    const jitter = rack.filter("lowpass", 38, 0.5, rack.gain(1.1, uneven.gain));
    rack.noise("white", jitter);
    const richLevel = rack.gain(0, uneven);
    const plainLevel = rack.gain(0, uneven);
    this.rich = rack.oscillator(waveFor(rack.context, "hatch", true), 20, richLevel);
    this.plain = rack.oscillator(waveFor(rack.context, "hatch", false), 20, plainLevel);
    const flutter = rack.gain(26, this.rich.detune, this.plain.detune);
    rack.noise("brown", rack.filter("lowpass", 6, 0.5, flutter));

    this.richLevel = rack.dial(richLevel.gain, 0.045);
    this.plainLevel = rack.dial(plainLevel.gain, 0.045);
    this.pitches = [this.rich, this.plain].map((o) => rack.dial(o.frequency, 0.022));
    this.shift = [this.rich, this.plain].map((o) => rack.dial(o.detune, 0.06));
    this.push = rack.dial(push.gain, 0.05);
    this.corner = rack.dial(corner.frequency, 0.05);
    this.body = [low, high];
    this.level = rack.dial(out.gain, 0.05);
    this.pan = rack.dial(place.pan, 0.06);
    this.clutch = clutch.gain;

    if (detailed) {
      const breath = rack.gain(0, place);
      const breathBand = rack.filter("bandpass", 500, 1.1, breath);
      rack.noise("pink", breathBand);
      const whistle = rack.gain(0, place);
      const tone = rack.oscillator("sine", 2000, whistle);
      rack.noise("white", rack.filter("bandpass", 1900, 6, whistle));
      this.extras = { breath: rack.dial(breath.gain), breathPitch: rack.dial(breathBand.frequency), whistle: rack.dial(whistle.gain, 0.08), whistlePitch: rack.dial(tone.frequency, 0.08) };
    } else {
      this.extras = null;
    }
  }

  /** Only while the voice is silent: swapping waveforms is audible. */
  become(style: BodyStyle, engine: PartId<"engine">): void {
    const { context } = this.rack;
    this.profile = tunedEngine(style, engine);
    this.rich.setPeriodicWave(waveFor(context, style, true));
    this.plain.setPeriodicWave(waveFor(context, style, false));
    this.body.forEach((node, i) => {
      const [hz, db, q] = this.profile.body[i === 0 ? 0 : 1];
      node.frequency.value = hz;
      node.gain.value = db;
      node.Q.value = q;
    });
    this.gear = 1;
    this.boost = 0;
  }

  mute(): void {
    this.level.set(0);
    this.extras?.breath.set(0);
    this.extras?.whistle.set(0);
  }

  update({ rpm, gear, load: pulling, gain, pan, cents }: EngineState, dt: number): void {
    const { profile, extras } = this;
    this.load += (pulling - this.load) * (1 - Math.exp(-dt * 16));
    const { load } = this;
    const base = basePitch(profile, rpm);
    for (const pitch of this.pitches) pitch.set(base);
    for (const detune of this.shift) detune.set(cents);
    this.richLevel.set(0.25 + 0.75 * load);
    this.plainLevel.set(0.85 - 0.5 * load);
    this.push.set(mix(0.5, 1.15, load) * (profile.growl / 2));
    this.corner.set(profile.dull + profile.bright * 1.25 * rpm * (0.3 + 0.7 * load));
    this.level.set(gain * profile.level * (0.08 + 0.025 * rpm + 0.03 * load));
    this.pan.set(pan);
    this.changeGear(gear, load, gain, pan);

    const boosted = load * clamp(rpm * 1.5 - 0.2, 0, 1);
    if (profile.turbo > 0 && this.boost > 0.55 && pulling < 0.2) {
      this.mixer.play("blowOff", { gain: 0.17 * this.boost * profile.turbo * gain, pan, rate: 0.95 + Math.random() * 0.15 });
      this.boost = 0;
    }
    this.boost += (boosted - this.boost) * (1 - Math.exp(-dt * (boosted > this.boost ? 1.8 : 5)));
    if (pulling < 0.1 && rpm > 0.5 && Math.random() < profile.pops * (rpm - 0.35) * 9 * dt) this.pop(gain, pan);

    if (!extras) return;
    extras.breath.set(gain * profile.breath * 0.26 * load * rpm);
    extras.breathPitch.set(300 + 900 * rpm);
    extras.whistle.set(gain * profile.turbo * 0.011 * this.boost ** 2);
    extras.whistlePitch.set(1500 + 2600 * this.boost);
  }

  /** The drive lets go for a moment, and the exhaust sometimes cracks. */
  private changeGear(gear: number, load: number, gain: number, pan: number): void {
    if (gear === this.gear) return;
    const up = gear > this.gear && this.gear > 0;
    this.gear = gear;
    if (gain < 0.05) return;
    const now = this.rack.context.currentTime;
    this.clutch.cancelScheduledValues(now);
    this.clutch.setTargetAtTime(up ? 0.3 : 0.65, now, 0.012);
    this.clutch.setTargetAtTime(1, now + (up ? 0.075 : 0.04), 0.028);
    this.mixer.play("shift", { gain: 0.16 * gain, pan });
    if (up && load > 0.6 && Math.random() < this.profile.pops) this.pop(gain, pan);
  }

  private pop(gain: number, pan: number): void {
    this.mixer.play("pop", { gain: (0.1 + Math.random() * 0.13) * gain, pan, rate: 0.8 + Math.random() * 0.5 });
  }
}
