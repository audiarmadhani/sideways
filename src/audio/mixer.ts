import { renderSample, type SampleName, takesOf } from "./samples";

/** Seconds without an update before the world fades out, for example when the tab is hidden. */
const PATIENCE = 0.35;
const MOST_AT_ONCE = 28;

const recorded = new Map<string, AudioBuffer>();

function sample(name: SampleName, take: number, rate: number): AudioBuffer {
  const key = `${name}${take}@${rate}`;
  let buffer = recorded.get(key);
  if (!buffer) {
    const data = renderSample(name, take, rate);
    buffer = new AudioBuffer({ length: data.length, sampleRate: rate });
    buffer.copyToChannel(data, 0);
    recorded.set(key, buffer);
  }
  return buffer;
}

/** Draws a sound ahead of time, so its first use doesn't hold up a frame. */
export function prepare(name: SampleName, rate: number): void {
  for (let take = 0; take < takesOf(name); take++) sample(name, take, rate);
}

export interface PlayOptions {
  readonly gain?: number;
  readonly pan?: number;
  /** Playback speed. */
  readonly rate?: number;
}

/** Two groups of sound, the world and the interface, joined and kept from ever clipping. */
export class Mixer {
  /** Everything that falls silent when the game is paused. */
  readonly world: GainNode;
  /** One-off sounds in the world. Replaced to cut off the ones that are still playing. */
  private shots: GainNode;
  private readonly gate: GainNode;
  private readonly ui: GainNode;
  private readonly volume: GainNode;
  private playing = 0;
  private open = false;

  constructor(readonly context: BaseAudioContext, volume = 0.7) {
    this.volume = new GainNode(context, { gain: loudness(volume) });
    this.volume.connect(context.destination);
    // The last word: whatever still gets through bends instead of clipping.
    const ceiling = new WaveShaperNode(context, { curve: softCeiling() });
    ceiling.connect(this.volume);
    const limiter = new DynamicsCompressorNode(context, { threshold: -5, ratio: 20, knee: 2, attack: 0.002, release: 0.09 });
    limiter.connect(ceiling);
    const glue = new DynamicsCompressorNode(context, { threshold: -18, ratio: 2.5, knee: 12, attack: 0.012, release: 0.22 });
    glue.connect(limiter);
    this.gate = new GainNode(context, { gain: 0 });
    this.gate.connect(glue);
    this.world = new GainNode(context, { gain: 0.85 });
    this.world.connect(this.gate);
    this.shots = new GainNode(context);
    this.shots.connect(this.world);
    this.ui = new GainNode(context, { gain: 0.5 });
    this.ui.connect(limiter);
  }

  setVolume(volume: number): void {
    this.volume.gain.setTargetAtTime(loudness(volume), this.context.currentTime, 0.03);
  }

  /** Keeps the world audible for a moment longer. Call every frame. */
  keepAlive(): void {
    const { gain } = this.gate;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(1, now, 0.06);
    gain.setTargetAtTime(0, now + PATIENCE, 0.08);
    this.open = true;
  }

  silence(): void {
    if (!this.open) return;
    this.open = false;
    const { gain } = this.gate;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(0, now, 0.025);
  }

  /** Cuts off one-off sounds of the world, so an explosion doesn't go on into the next session. */
  dropShots(): void {
    const { context } = this;
    this.shots.gain.setTargetAtTime(0, context.currentTime, 0.025);
    this.shots = new GainNode(context);
    this.shots.connect(this.world);
  }

  play(name: SampleName, { gain = 1, pan = 0, rate = 1 }: PlayOptions = {}): void {
    this.start(this.shots, name, gain, pan, rate);
  }

  playUi(name: SampleName, gain = 1): void {
    this.start(this.ui, name, gain, 0, 1);
  }

  private start(to: AudioNode, name: SampleName, gain: number, pan: number, rate: number): void {
    if (gain < 0.004 || this.playing >= MOST_AT_ONCE) return;
    const { context } = this;
    const buffer = sample(name, Math.floor(Math.random() * takesOf(name)), context.sampleRate);
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: rate });
    const level = new GainNode(context, { gain });
    const place = new StereoPannerNode(context, { pan });
    source.connect(level).connect(place).connect(to);
    this.playing++;
    source.onended = () => {
      this.playing--;
      place.disconnect();
    };
    source.start();
  }
}

/** Loudness is felt roughly as the square of the level. */
const loudness = (volume: number) => Math.min(1, Math.max(0, volume)) ** 2;

/** Straight up to 0.7, then bends towards 0.97. */
function softCeiling(): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: 4097 }, (_, i) => {
    const x = i / 2048 - 1;
    const size = Math.abs(x);
    const bent = size < 0.7 ? size : 0.7 + 0.27 * Math.tanh((size - 0.7) / 0.27);
    return Math.sign(x) * bent;
  });
}
