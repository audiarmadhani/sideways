import { cached, h, svg, textOf } from "./dom";
import { nextOption, type Stop } from "./nav";

export interface Option<T> {
  readonly value: T;
  readonly label: string;
}

export function action(label: string, className: string, onPress: () => void, ...children: readonly Node[]): Stop {
  const el = h("button", { class: className, attrs: { type: "button" } }, ...(children.length > 0 ? children : [h("span", { text: label })]));
  if (children.length > 0) el.setAttribute("aria-label", label);
  el.addEventListener("click", onPress);
  return { el, focus: () => el.focus({ preventScroll: false }), press: () => el.click() };
}

const ARROW = '<path d="M9 1 2 8l7 7" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linejoin="miter"/>';
export const arrow = (side: "left" | "right") => svg("0 0 11 16", ARROW, `arrow ${side}`);

export interface Cycler<T> extends Stop {
  set(value: T): void;
}

/** A labelled value with an arrow on both sides. Left and right change it, pressing it moves on to the next. */
export function cycler<T>(label: string, options: readonly Option<T>[], wrap: boolean, onChange: (value: T) => void): Cycler<T> {
  let at = 0;
  const value = h("span", { class: "value" });
  const show = textOf(value);
  const pips = h("span", { class: "pips", attrs: { "aria-hidden": "true" } }, ...options.map(() => h("i")));
  const less = h("button", { class: "nudge", attrs: { type: "button", tabindex: "-1", "aria-hidden": "true" } }, arrow("left"));
  const more = h("button", { class: "nudge", attrs: { type: "button", tabindex: "-1", "aria-hidden": "true" } }, arrow("right"));
  const el = h(
    "div",
    { class: "cycler", attrs: { role: "spinbutton", tabindex: "0", "aria-label": label, "aria-valuemin": "0", "aria-valuemax": String(options.length - 1) } },
    h("span", { class: "label", text: label }), pips, less, value, more,
  );
  const draw = cached((index: number) => {
    const text = options[index]?.label ?? "";
    show(text);
    el.setAttribute("aria-valuenow", String(index));
    el.setAttribute("aria-valuetext", text);
    [...pips.children].forEach((pip, i) => pip.classList.toggle("on", i === index));
    less.disabled = !wrap && index === 0;
    more.disabled = !wrap && index === options.length - 1;
  });
  const move = (step: -1 | 1, around: boolean) => {
    const target = at + step;
    const next = around ? (target + options.length) % options.length : Math.min(options.length - 1, Math.max(0, target));
    const option = options[next];
    if (next === at || !option) return;
    at = next;
    draw(at);
    onChange(option.value);
  };
  less.addEventListener("click", () => move(-1, wrap));
  more.addEventListener("click", () => move(1, wrap));
  draw(at);
  return {
    el,
    focus: () => el.focus(),
    side: (step) => {
      move(step, wrap);
      return true;
    },
    press: () => move(1, true),
    set: (wanted) => {
      at = Math.max(0, options.findIndex((o) => o.value === wanted));
      draw(at);
    },
  };
}

export interface Choice<T> extends Stop {
  set(value: T): void;
  /** Moves along the row and round from the end to the start. */
  step(by: -1 | 1): void;
  /** Takes a value off the menu, or puts it back. */
  offer(value: T, available: boolean): void;
}

export interface ChoiceItem<T> {
  readonly value: T;
  readonly label: string;
  readonly content: readonly Node[];
  /** Only the items on the same shelf as the picked one are on show. Moving past the end goes on to the next shelf. */
  readonly shelf?: string;
}

/**
 * A row of options, one of them picked. Moving along the row picks as it goes.
 * `onPoint` hears which option the mouse is over, and null when it leaves.
 */
export function choice<T>(label: string, className: string, items: readonly ChoiceItem<T>[], onChange: (value: T) => void, onPoint?: (value: T | null) => void): Choice<T> {
  let at = 0;
  const gone = new Set<number>();
  const buttons = items.map(({ value, label: name, content }, i) => {
    const button = h("button", { class: "option", attrs: { type: "button", role: "radio", "aria-label": name } }, ...content);
    button.addEventListener("click", () => {
      button.focus();
      pick(i);
    });
    if (onPoint) {
      button.addEventListener("pointerenter", () => onPoint(value));
      button.addEventListener("pointerleave", () => onPoint(null));
    }
    return button;
  });
  const el = h("div", { class: className, attrs: { role: "radiogroup", "aria-label": label } }, ...buttons);
  const available = (i: number) => !gone.has(i);
  const draw = () =>
    buttons.forEach((button, i) => {
      button.setAttribute("aria-checked", String(i === at));
      button.tabIndex = i === at ? 0 : -1;
      button.hidden = !available(i) || items[i]?.shelf !== items[at]?.shelf;
    });
  const pick = (index: number) => {
    const item = items[index];
    if (!item || index === at) return;
    at = index;
    draw();
    onChange(item.value);
  };
  draw();
  return {
    el,
    focus: () => buttons[at]?.focus(),
    side: (step) => {
      const next = nextOption(items.length, at, step, false, available);
      if (next === null) return false;
      pick(next);
      buttons[at]?.focus();
      return true;
    },
    press: () => undefined,
    step: (by) => {
      const next = nextOption(items.length, at, by, true, available);
      if (next === null) return;
      // The button that had the cursor may be on another shelf now.
      const held = el.contains(document.activeElement);
      pick(next);
      if (held) buttons[at]?.focus();
    },
    set: (value) => {
      at = Math.max(0, items.findIndex((o) => o.value === value));
      draw();
    },
    offer: (value, on) => {
      const index = items.findIndex((o) => o.value === value);
      if (on) gone.delete(index);
      else gone.add(index);
      draw();
    },
  };
}
