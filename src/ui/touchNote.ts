import { h } from "./dom";
import { activePad, isTyping } from "./input";
import { action } from "./widgets";
import { wordmark } from "./wordmark";

/** A stylus counts as a mouse, so an Android phone that comes with one is recognised by its name. */
function onlyTouch(): boolean {
  return matchMedia("(pointer: coarse)").matches && (!matchMedia("(any-pointer: fine)").matches || /Android/.test(navigator.userAgent));
}

/** Tells people on phones and tablets that a finger can't drive. The first real key press or gamepad ends it for good. */
export class TouchNote {
  readonly el: HTMLElement;
  private needed = onlyTouch() && !activePad();

  /** Has to be made before anything else listens to the keyboard. */
  constructor() {
    const back = action("Look around first", "item", () => this.show(false));
    this.el = h(
      "div", { class: "touch-note", attrs: { role: "alertdialog", "aria-label": "Sideways needs a keyboard or a gamepad" } },
      wordmark(),
      h("h2", { class: "headline", text: "No pedals here" }),
      h("p", { text: "Sideways needs a keyboard or a gamepad, and fingers are neither. Open it on a computer, or connect one and press any button." }),
      back.el,
    );
    this.show(this.needed);
    if (!this.needed) return;
    addEventListener("keydown", (e) => {
      // Letters in a text box may come from the keyboard on the screen, but not while the note covers it.
      if (!this.needed || (this.el.hidden && isTyping(e.target))) return;
      // Or the same key would press whatever is behind the note.
      if (!this.el.hidden) e.preventDefault();
      this.dismiss();
    }, true);
    addEventListener("gamepadconnected", () => {
      if (activePad()) this.dismiss();
    });
  }

  /** Shows the note if there is still nothing to drive with, and says whether it did. */
  stops(): boolean {
    this.show(this.needed);
    // Puts the keyboard on the screen away.
    if (this.needed && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return this.needed;
  }

  private dismiss(): void {
    this.needed = false;
    this.show(false);
  }
  private show(shown: boolean): void {
    this.el.hidden = !shown;
  }
}
