import type { HudState } from "../game/contracts";
import { readStored, writeStored } from "../sim/race/storage";
import { cached, h } from "./dom";
import { activePad } from "./input";

const KEY = "sideways.canSlide";
/** Whoever goes this fast has found the pedals, km/h. */
const MOVING = 40;
/** How long the handbrake is explained in one drive, ms. */
const EXPLAINED_FOR = 9000;
/** A slide worth this much was no accident, points. */
const NO_ACCIDENT = 500;

type Step = "drive" | "slide" | null;

/** Which keys to press, on every drive until the player has made a proper slide. */
export class Lesson {
  readonly el = h("div", { class: "banner lesson" });
  private done = readStored(KEY) === true;
  /** How long the car has been moving, ms. Null until it does. A pause doesn't count. */
  private moving: number | null = null;
  private seen = 0;
  private readonly show = cached((step: Step) => {
    this.el.hidden = step === null;
    if (step === null) return;
    const key = (text: string) => h("kbd", { text });
    const say = (text: string) => h("span", { text });
    const pad = activePad() !== undefined;
    const handbrake = key(pad ? "A" : "Space");
    if (step === "slide") this.el.replaceChildren(handbrake, say("Tap it in a corner to slide"));
    else if (pad) this.el.replaceChildren(key("RT"), say("Go"), key("LT"), say("Brake"), handbrake, say("Handbrake"));
    else this.el.replaceChildren(...["W", "A", "S", "D"].map(key), say("or arrows"), handbrake, say("Handbrake"));
  });

  reset(): void {
    this.moving = null;
    // Written anew, for whoever has picked up a gamepad since.
    this.show(null);
  }

  /** `busy` while something more urgent needs the place. */
  update({ speedKmh, driftCombo }: HudState, busy: boolean): void {
    if (!this.done && driftCombo >= NO_ACCIDENT) {
      this.done = true;
      writeStored(KEY, true);
    }
    const now = performance.now();
    if (this.moving !== null) this.moving += Math.min(now - this.seen, 100);
    else if (speedKmh > MOVING) this.moving = 0;
    this.seen = now;
    const step = this.moving === null ? "drive" : this.moving < EXPLAINED_FOR ? "slide" : null;
    this.show(this.done || busy ? null : step);
  }
}
