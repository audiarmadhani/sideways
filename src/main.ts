import RAPIER from "@dimforge/rapier3d-compat";
import { WebGLRenderer } from "three";
import { Game } from "./game/game";

function element<T extends Element>(selector: string, type: new () => T): T {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`Missing ${selector}`);
  return found;
}

await RAPIER.init();
const renderer = new WebGLRenderer({ canvas: element("#view", HTMLCanvasElement), antialias: false, powerPreference: "high-performance" });
const game = new Game(renderer, element("#ui", HTMLElement));

// Handy in the browser console: `sideways.session.player.car.speed`
if (import.meta.env.DEV) Object.assign(window, { sideways: game });
