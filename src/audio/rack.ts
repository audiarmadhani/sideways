import { type NoiseColour, noiseLoop } from "./dsp";

const loops = new Map<string, AudioBuffer>();

/** Noise buffers are the same for every session, so they are made once. */
function loop(colour: NoiseColour, rate: number): AudioBuffer {
  const key = `${colour}@${rate}`;
  let buffer = loops.get(key);
  if (!buffer) {
    const data = noiseLoop(colour, rate);
    buffer = new AudioBuffer({ length: data.length, sampleRate: rate });
    buffer.copyToChannel(data, 0);
    loops.set(key, buffer);
  }
  return buffer;
}

/** An audio parameter that glides to new values. Jumps would be heard as clicks. */
export class Dial {
  private last: number;

  constructor(private readonly context: BaseAudioContext, readonly param: AudioParam, private readonly time: number) {
    this.last = param.value;
  }

  set(value: number): void {
    // Most dials stand still most of the time; leave the audio thread alone then.
    if (Math.abs(value - this.last) <= Math.abs(this.last) * 0.002 + 1e-5) return;
    this.last = value;
    this.param.setTargetAtTime(value, this.context.currentTime, this.time);
  }
}

/** Makes nodes that all belong to one session, so ending it can't leave any behind. */
export class Rack {
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];

  constructor(readonly context: BaseAudioContext) {}

  gain(value: number, ...to: readonly (AudioNode | AudioParam)[]): GainNode {
    const node = new GainNode(this.context, { gain: value });
    for (const target of to) {
      if (target instanceof AudioParam) node.connect(target);
      else node.connect(target);
    }
    this.nodes.push(node);
    return node;
  }

  filter(type: BiquadFilterType, frequency: number, q: number, to: AudioNode, gain = 0): BiquadFilterNode {
    const node = new BiquadFilterNode(this.context, { type, frequency, Q: q, gain });
    node.connect(to);
    this.nodes.push(node);
    return node;
  }

  panner(to: AudioNode): StereoPannerNode {
    const node = new StereoPannerNode(this.context);
    node.connect(to);
    this.nodes.push(node);
    return node;
  }

  /** Rounds off peaks, which adds harmonics the harder it is driven. */
  drive(amount: number, to: AudioNode): WaveShaperNode {
    const curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * amount) / Math.tanh(amount));
    const node = new WaveShaperNode(this.context, { curve });
    node.connect(to);
    this.nodes.push(node);
    return node;
  }

  oscillator(type: Exclude<OscillatorType, "custom"> | PeriodicWave, frequency: number, to: AudioNode): OscillatorNode {
    const node = new OscillatorNode(this.context, type instanceof PeriodicWave ? { periodicWave: type, frequency } : { type, frequency });
    node.connect(to);
    return this.run(node);
  }

  noise(colour: NoiseColour, ...to: readonly AudioNode[]): AudioBufferSourceNode {
    const buffer = loop(colour, this.context.sampleRate);
    const node = new AudioBufferSourceNode(this.context, { buffer, loop: true });
    for (const target of to) node.connect(target);
    this.nodes.push(node);
    this.sources.push(node);
    // Each user starts somewhere else, or two of them would be one louder noise.
    node.start(0, Math.random() * buffer.duration);
    return node;
  }

  dial(param: AudioParam, time = 0.04): Dial {
    return new Dial(this.context, param, time);
  }

  dispose(): void {
    for (const source of this.sources) source.stop();
    for (const node of this.nodes) node.disconnect();
    this.sources.length = 0;
    this.nodes.length = 0;
  }

  private run<T extends AudioScheduledSourceNode>(node: T): T {
    this.nodes.push(node);
    this.sources.push(node);
    node.start();
    return node;
  }
}
