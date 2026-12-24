/** A frame slower than this counts against the resolution, seconds. A little over 60 Hz, which nobody notices missing now and then. */
const SLOW = 1 / 56;
/** Seconds of steady trouble before doing something about it. */
const PATIENCE = 0.7;
const STEP_DOWN = 0.85;
const LEAST = 0.7;

/** Trades sharpness for smoothness when the machine can't keep up. It never goes back up by itself, or it would swing to and fro. */
export class Resolution {
  scale = 1;
  private average = 1 / 60;
  private trouble = 0;

  /** Start over at full sharpness. */
  reset(): void {
    this.scale = 1;
    this.again();
  }

  /** A new race. What the last one learned about this machine still holds, so the scale stays. */
  again(): void {
    this.average = 1 / 60;
    this.trouble = 0;
  }

  /** Call every frame with the real time since the last one. Returns true when the scale changed. */
  watch(seconds: number): boolean {
    // Switching tabs and loading give single huge frames that say nothing about drawing speed.
    if (seconds > 0.2 || this.scale * STEP_DOWN < LEAST) return false;
    this.average += (seconds - this.average) * 0.05;
    this.trouble = this.average > SLOW ? this.trouble + seconds : 0;
    if (this.trouble < PATIENCE) return false;
    this.trouble = 0;
    this.scale *= STEP_DOWN;
    return true;
  }
}
