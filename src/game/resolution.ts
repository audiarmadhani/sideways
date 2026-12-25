const SMOOTH = 1 / 60;
/** A frame slower than this counts against the resolution, seconds. A little over 60 Hz, which nobody notices missing now and then. */
const SLOW = 1 / 56;
/** The most a single frame counts for, as a multiple of a normal one. */
const HITCH = 1.5;
/** Seconds of steady trouble before doing something about it. */
const PATIENCE = 0.7;
/** Every step makes it this much less sharp. */
const STEPS = [1, 0.85, 0.85 ** 2] as const;
/** Trouble that starts later than this after the last step has another cause, such as a laptop getting hot, seconds. */
const SOON = 2;
/** Fewer pixels have to make frames at least this much shorter. */
const WORTH_IT = 0.93;
/** After steps that were no use, this long without trouble means that whatever it was has passed, seconds. */
const PASSED = 10;

/** Trades sharpness for smoothness when the machine can't keep up. It never goes back up because things got better, or it would swing to and fro. */
export class Resolution {
  private step = 0;
  private average = SMOOTH;
  private trouble = 0;
  /** Frames in that trouble. */
  private frames = 0;
  /** Seconds since the last step. */
  private since = Infinity;
  /** Where the latest steps started from, and the time a frame took there. */
  private before = { step: 0, frame: 0 };
  /** Nothing left to try: as low as it goes, or sharpness turned out to have nothing to do with it. */
  private settled = false;
  private calm = 0;
  private passed = PASSED;

  get scale(): number {
    return STEPS[this.step] ?? 1;
  }

  /** Start over at full sharpness. */
  reset(): void {
    this.step = 0;
    this.since = Infinity;
    this.settled = false;
    this.again();
  }

  /** A new race. What the last one learned about this machine still holds, so the scale stays. */
  again(): void {
    this.average = SMOOTH;
    this.trouble = this.frames = 0;
  }

  /** Call every frame with the real time since the last one. Returns true when the scale changed. */
  watch(seconds: number): boolean {
    // Switching tabs and loading give single huge frames that say nothing about drawing speed.
    if (seconds > 0.2) return false;
    // One hitch counts for little, however long it is.
    this.average += (Math.min(seconds, this.average * HITCH) - this.average) * 0.05;
    this.since += seconds;
    if (this.average <= SLOW) {
      this.trouble = this.frames = 0;
      this.calm += seconds;
      if (this.settled && this.calm > this.passed) {
        this.settled = false;
        // Longer every time, so that a machine that is only busy now and then doesn't keep trying.
        this.passed *= 3;
      }
      return false;
    }
    this.calm = 0;
    this.trouble += seconds;
    this.frames++;
    if (this.settled || this.trouble < PATIENCE) return false;
    // Not `average`, which takes a second or more to get there on a slow machine.
    const frame = this.trouble / this.frames;
    this.again();
    if (this.step < STEPS.length - 1) {
      if (this.since > SOON) this.before = { step: this.step, frame };
      this.step++;
      this.since = 0;
      return true;
    }
    // If it is still slow right after the last step and fewer pixels made no difference, the screen, the browser or the processor sets the pace.
    this.settled = true;
    if (this.since > SOON || frame < this.before.frame * WORTH_IT) return false;
    this.step = this.before.step;
    return true;
  }
}
