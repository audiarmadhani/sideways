import type { GameAudio, UiSound } from "../game/contracts";
import type { Level } from "../sim/level";
import type { Conditions } from "../sim/surfaces";
import { Mixer, prepare } from "./mixer";
import { SAMPLE_NAMES, type SampleName } from "./samples";
import { Session } from "./session";

const UI: Record<UiSound, { readonly sample: SampleName; readonly gain: number }> = {
  move: { sample: "move", gain: 0.13 },
  select: { sample: "select", gain: 0.3 },
  back: { sample: "back", gain: 0.26 },
};

/** Tests pass an offline context. The game uses the default. */
export function createAudio(makeContext: () => BaseAudioContext = () => new AudioContext({ latencyHint: "interactive" })): GameAudio {
  let mixer: Mixer | null = null;
  let session: Session | null = null;
  /** Asked for before sound was allowed. */
  let waiting: { level: Level; conditions: Conditions } | null = null;
  let volume = 0.7;
  let paused = false;

  const begin = (to: Mixer) => {
    if (!waiting) return;
    session = new Session(to, waiting.level, waiting.conditions);
    waiting = null;
  };

  const end = () => {
    waiting = null;
    mixer?.silence();
    session?.dispose();
    session = null;
  };

  return {
    unlock() {
      if (!mixer) {
        mixer = new Mixer(makeContext());
        mixer.setVolume(volume);
        prepareAll(mixer.context.sampleRate);
        begin(mixer);
      }
      const { context } = mixer;
      if (context instanceof AudioContext && context.state === "suspended") void context.resume();
    },
    setVolume(next) {
      volume = next;
      mixer?.setVolume(next);
    },
    startSession(level, conditions) {
      end();
      waiting = { level, conditions };
      paused = false;
      if (mixer) begin(mixer);
    },
    stopSession: end,
    setPaused(on) {
      paused = on;
      if (on) mixer?.silence();
    },
    update(frame) {
      if (!mixer || !session || paused) return;
      mixer.keepAlive();
      session.update(frame);
    },
    event(event) {
      session?.event(event);
    },
    ui(sound) {
      const { sample, gain } = UI[sound];
      mixer?.playUi(sample, gain);
    },
  };
}

/** Draws every sound in the background, one per turn, so nothing holds up a frame for long. */
function prepareAll(rate: number): void {
  const [first, ...rest] = SAMPLE_NAMES;
  const next = (name: SampleName | undefined, left: readonly SampleName[]) => {
    if (!name) return;
    prepare(name, rate);
    setTimeout(() => next(left[0], left.slice(1)), 0);
  };
  next(first, rest);
}
