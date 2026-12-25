import RAPIER from "@dimforge/rapier3d-compat";
import { WebGLRenderer } from "three";
import { Game } from "./game/game";

function element<T extends Element>(selector: string, type: new () => T): T {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`Missing ${selector}`);
  return found;
}

const ui = element("#ui", HTMLElement);

function giveUp(text: string): void {
  const message = document.createElement("p");
  message.className = "boot";
  message.textContent = text;
  ui.replaceChildren(message);
}

function createRenderer(): WebGLRenderer {
  try {
    return new WebGLRenderer({ canvas: element("#view", HTMLCanvasElement), antialias: false, powerPreference: "high-performance" });
  } catch (error) {
    giveUp("Sideways draws with WebGL 2, and this browser can't or won't. Turn on hardware acceleration in its settings, or try another browser.");
    throw error;
  }
}

await RAPIER.init();
const game = new Game(createRenderer(), ui);

// Handy in the browser console: `sideways.session.player.car.speed`
if (import.meta.env.DEV) Object.assign(window, { sideways: game });
