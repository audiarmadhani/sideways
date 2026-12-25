import { type CarInput, IDLE } from "../sim/car";

export type Action = "recover" | "restart" | "camera" | "pause" | "debug" | "tuning";

const ACTION_KEYS: ReadonlyMap<string, Action> = new Map([
  ["KeyR", "recover"],
  ["Enter", "restart"],
  ["KeyC", "camera"],
  ["Escape", "pause"],
  ["KeyP", "pause"],
  ["KeyF", "debug"],
  ["KeyT", "tuning"],
]);
/** Standard gamepad mapping: Y, Start, Select. */
const ACTION_BUTTONS: readonly (readonly [number, Action])[] = [
  [3, "recover"],
  [9, "pause"],
  [8, "camera"],
];
const DRIVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight", "Space"]);
const STICK_DEADZONE = 0.12;

/** Keyboard and gamepad, whichever is being used. */
export class Controls {
  private readonly held = new Set<string>();
  private readonly buttonsDown = new Set<number>();
  private on = true;
  /** When driving last began. Older key presses were meant for the menu. */
  private since = 0;

  constructor(private readonly onAction: (action: Action) => void) {
    // Capture phase: lil-gui stops key events from bubbling out of its panel.
    addEventListener("keydown", (e) => {
      // defaultPrevented: the menu already used this press, for example Enter on its Start button.
      if (!this.on || e.timeStamp < this.since || e.defaultPrevented || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const action = ACTION_KEYS.get(e.code);
      if (!action && !DRIVE_KEYS.has(e.code)) return;
      e.preventDefault();
      if (DRIVE_KEYS.has(e.code)) this.held.add(e.code);
      if (action && !e.repeat) this.onAction(action);
    }, true);
    addEventListener("keyup", (e) => {
      this.held.delete(e.code);
      // macOS doesn't tell when a key is let go while Cmd is down.
      if (e.key === "Meta") this.held.clear();
    }, true);
    addEventListener("blur", () => this.held.clear());
    // Its battery is empty, or somebody tripped over the cable.
    addEventListener("gamepaddisconnected", ({ gamepad }) => {
      if (this.on && gamepad.mapping === "standard") this.onAction("pause");
    });
  }

  /** Turn off while a menu is open: driving keys and actions are then ignored. Keys that stay down all the while count again afterwards. */
  get enabled(): boolean {
    return this.on;
  }
  set enabled(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    this.since = performance.now();
    // The button that closed the menu is still down. Treat it as old news until it is let go.
    if (on) for (const [index] of ACTION_BUTTONS) this.buttonsDown.add(index);
  }

  read(): CarInput {
    if (!this.on) return IDLE;
    const key = (...codes: string[]) => (codes.some((c) => this.held.has(c)) ? 1 : 0);
    const pad = this.readPad();
    return {
      throttle: Math.max(key("KeyW", "ArrowUp"), pad.throttle),
      brake: Math.max(key("KeyS", "ArrowDown"), pad.brake),
      steer: Math.max(-1, Math.min(1, key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft") + pad.steer)),
      handbrake: key("Space") === 1 || pad.handbrake,
    };
  }

  private readPad(): CarInput {
    const pad = activePad();
    if (!pad) return IDLE;

    for (const [index, action] of ACTION_BUTTONS) {
      const down = pad.buttons[index]?.pressed ?? false;
      if (down && !this.buttonsDown.has(index)) this.onAction(action);
      if (down) this.buttonsDown.add(index);
      else this.buttonsDown.delete(index);
    }

    const x = pad.axes[0] ?? 0;
    const past = Math.max(0, Math.abs(x) - STICK_DEADZONE) / (1 - STICK_DEADZONE);
    return {
      throttle: pad.buttons[7]?.value ?? 0,
      brake: pad.buttons[6]?.value ?? 0,
      // Squared-ish curve: fine control near the centre, full lock at the edge.
      steer: Math.sign(x) * past ** 1.5,
      handbrake: (pad.buttons[0]?.pressed ?? false) || (pad.buttons[5]?.pressed ?? false),
    };
  }
}

export function activePad(): Gamepad | undefined {
  return navigator.getGamepads().find((p) => p?.connected && p.mapping === "standard") ?? undefined;
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && target.type !== "checkbox" && target.type !== "range";
}
