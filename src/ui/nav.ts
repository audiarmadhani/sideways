import type { UiSound } from "../game/contracts";
import { activePad, isTyping } from "./input";

export type Direction = "up" | "down" | "left" | "right";

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Being out of line counts for more than being far away. */
const OFF_LINE = 3;
/** Settles ties between two equally near boxes: the one that starts at the same edge wins. */
const EDGE = 0.1;

/**
 * Which box to move to from `from`, or null to stay. Up and down only go to boxes that share some
 * width, and wrap around at the ends; left and right may also reach a box higher up or lower down.
 */
export function nextBox(boxes: readonly Box[], from: number, direction: Direction): number | null {
  const here = boxes[from];
  if (!here) return null;
  const vertical = direction === "up" || direction === "down";
  const sign = direction === "down" || direction === "right" ? 1 : -1;
  const near = nearest((b) => ahead(here, b, vertical, sign), (b) => gapAlong(here, b, vertical, sign));
  if (near !== null || !vertical) return near;
  // Nothing further that way, so start again from the far end.
  return nearest((b) => ahead(here, b, vertical, -sign), (b) => -gapAlong(here, b, vertical, -sign));

  function nearest(allowed: (b: Box) => boolean, distance: (b: Box) => number): number | null {
    let best: number | null = null;
    let bestScore = Infinity;
    boxes.forEach((box, i) => {
      if (i === from || !here || !allowed(box)) return;
      const off = vertical ? overlapGap(here.left, here.right, box.left, box.right) : overlapGap(here.top, here.bottom, box.top, box.bottom);
      if (vertical && off > 0) return;
      const edge = vertical ? Math.abs(box.left - here.left) : Math.abs(box.top - here.top);
      const score = distance(box) + off * OFF_LINE + edge * EDGE;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    return best;
  }
}

function ahead(a: Box, b: Box, vertical: boolean, sign: number): boolean {
  const middle = vertical ? (a.top + a.bottom) / 2 : (a.left + a.right) / 2;
  if (vertical) return sign > 0 ? b.top >= middle : b.bottom <= middle;
  return sign > 0 ? b.left >= middle : b.right <= middle;
}
function gapAlong(a: Box, b: Box, vertical: boolean, sign: number): number {
  if (vertical) return sign > 0 ? b.top - a.bottom : a.top - b.bottom;
  return sign > 0 ? b.left - a.right : a.left - b.right;
}
function overlapGap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, b0 - a1, a0 - b1);
}

/** The next option along a row that can be picked, going round at the ends if asked. Null when there is none. */
export function nextOption(count: number, at: number, step: -1 | 1, round: boolean, available: (index: number) => boolean): number | null {
  for (let tried = 1; tried < count; tried++) {
    const index = at + step * tried;
    if (!round && (index < 0 || index >= count)) return null;
    const next = (index + count) % count;
    if (available(next)) return next;
  }
  return null;
}

/** One place the cursor can be: a button, a value, or a whole row of choices. */
export interface Stop {
  readonly el: HTMLElement;
  focus(): void;
  /** Uses left or right itself. Returns false to let the cursor move on instead. */
  side?(step: -1 | 1): boolean;
  press(): void;
}

export interface Screen {
  readonly stops: readonly Stop[];
  /** Where the cursor starts. */
  readonly first: Stop;
  /** Opens by itself, so a key pressed at that moment was not meant for it. */
  readonly unasked?: boolean;
  back?(): void;
  /** Q and E, or the shoulder buttons. */
  shoulder?(step: -1 | 1): void;
  /** Start on a gamepad, P on the keyboard. */
  start?(): void;
  /** G, or X on a gamepad: into the garage and out again. */
  garage?(): void;
}

const KEYS: ReadonlyMap<string, Command> = new Map([
  ["ArrowUp", "up"], ["KeyW", "up"], ["ArrowDown", "down"], ["KeyS", "down"],
  ["ArrowLeft", "left"], ["KeyA", "left"], ["ArrowRight", "right"], ["KeyD", "right"],
  ["Enter", "press"], ["NumpadEnter", "press"], ["Space", "press"], ["Escape", "back"],
  ["KeyQ", "previous"], ["KeyE", "next"], ["KeyP", "start"], ["KeyG", "garage"],
]);
const BUTTONS: readonly (readonly [number, Command])[] = [
  [0, "press"], [1, "back"], [2, "garage"], [4, "previous"], [5, "next"], [9, "start"],
  [12, "up"], [13, "down"], [14, "left"], [15, "right"],
];
/** These still move the cursor while it is in a text box. */
const LEAVE_TEXT: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown", "Escape"]);
type Command = Direction | "press" | "back" | "previous" | "next" | "start" | "garage";
const STICK = 0.55;
const REPEAT_DELAY = 380;
const REPEAT_EVERY = 110;
/** How long a screen that opened by itself ignores everything, ms. */
const SURPRISE = 500;
/** Nobody has read a new screen this soon: a second press is the end of a double one, ms. */
const DOUBLE_PRESS = 250;

/** Moves the cursor around the open screen with the keyboard or a gamepad. The mouse needs no help. */
export class Navigator {
  private screen: Screen | null = null;
  private down: Command | null = null;
  private armed = false;
  private repeatAt = 0;
  private frame = 0;
  private deafUntil = 0;
  private openedAt = 0;

  constructor(private readonly root: HTMLElement, private readonly locked: () => boolean, private readonly sound: (sound: UiSound) => void) {
    addEventListener("keydown", (e) => this.onKey(e), true);
  }

  open(screen: Screen, focus: Stop = screen.first): void {
    this.screen = screen;
    // Whatever button opened this screen has to be let go before it counts.
    this.armed = false;
    this.openedAt = performance.now();
    this.deafUntil = screen.unasked ? this.openedAt + SURPRISE : 0;
    this.land(focus);
    if (!this.frame) this.frame = requestAnimationFrame(this.poll);
  }

  /** Puts the cursor there, or on the first place that takes it when that button is off for now. */
  private land(stop: Stop): void {
    stop.focus();
    if (!stop.el.contains(document.activeElement)) this.usable()[0]?.focus();
  }
  private usable(): Stop[] {
    return this.screen?.stops.filter(({ el }) => el.offsetParent !== null && !el.matches(":disabled")) ?? [];
  }

  close(): void {
    this.screen = null;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  private onKey(e: KeyboardEvent): void {
    // defaultPrevented: the driving controls already used this press, for example Esc to pause.
    if (!this.screen || e.defaultPrevented || (isTyping(e.target) && (e.isComposing || !LEAVE_TEXT.has(e.code))) || e.metaKey || e.ctrlKey || e.altKey) return;
    // Keys pressed inside the tuning panel belong to it.
    if (e.target instanceof Element && e.target !== document.body && !this.root.contains(e.target)) return;
    const command = KEYS.get(e.code);
    if (!command) return;
    e.preventDefault();
    this.run(command, e.repeat);
  }

  private readonly poll = (now: number): void => {
    this.frame = requestAnimationFrame(this.poll);
    const pad = activePad();
    if (!pad) return;
    const command = BUTTONS.find(([index]) => pad.buttons[index]?.pressed)?.[1] ?? stickCommand(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    if (command === null) {
      this.armed = true;
      this.down = null;
      return;
    }
    if (!this.armed) return;
    if (command !== this.down) {
      this.down = command;
      this.repeatAt = now + REPEAT_DELAY;
      this.run(command, false);
    } else if (now >= this.repeatAt) {
      this.repeatAt = now + REPEAT_EVERY;
      this.run(command, true);
    }
  };

  private leave(way: (() => void) | undefined): void {
    if (!way) return;
    this.sound("back");
    way();
  }

  private run(command: Command, repeat: boolean): void {
    const { screen } = this;
    if (!screen || this.locked() || performance.now() < this.deafUntil) return;
    const stops = this.usable();
    const at = stops.findIndex((s) => s.el.contains(document.activeElement));
    const stop = stops[at];
    switch (command) {
      case "press":
        if (repeat || performance.now() <= this.openedAt + DOUBLE_PRESS) return;
        if (stop) stop.press();
        // A finger or the mouse took the cursor away. Show where it is before anything is pressed.
        else this.land(screen.first);
        return;
      case "back":
        if (!repeat) this.leave(screen.back);
        return;
      case "start":
        if (!repeat) this.leave(screen.start);
        return;
      case "garage":
        if (repeat || !screen.garage) return;
        this.sound("select");
        screen.garage();
        return;
      case "previous":
      case "next":
        screen.shoulder?.(command === "next" ? 1 : -1);
        return;
      case "left":
      case "right": {
        if (stop?.side?.(command === "right" ? 1 : -1)) return;
        // Holding the key down should stop at the end of a row, not fall off it.
        if (repeat) return;
        break;
      }
      case "up":
      case "down":
        break;
      default: {
        const unknown: never = command;
        throw new Error(`Unknown command ${String(unknown)}`);
      }
    }
    if (!stop) return this.land(screen.first);
    const target = nextBox(stops.map((s) => s.el.getBoundingClientRect()), at, command);
    if (target === null) return;
    stops[target]?.focus();
    this.sound("move");
  }
}

function stickCommand(x: number, y: number): Direction | null {
  if (Math.max(Math.abs(x), Math.abs(y)) < STICK) return null;
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? "right" : "left";
  return y > 0 ? "down" : "up";
}
