import "./style.css";
import type { Level } from "../sim/level";
import type { HudState, Records, Results, SessionConfig, Settings, Ui, UiHandlers } from "../game/contracts";
import { DEFAULT_CONFIG, DEFAULT_SETTINGS, saveConfig, saveSettings, saveSetup } from "./config";
import { calm, h, shownIf } from "./dom";
import { createGarage } from "./garage";
import { Hud } from "./hud";
import { createMenu } from "./menu";
import { Navigator, type Stop } from "./nav";
import type { Page } from "./page";
import { createControls, createPause, createResults, createSettings } from "./pages";
import { wordmark } from "./wordmark";

export { loadLastConfig, loadSettings } from "./config";

const TOAST_TIME = 1900;
const MAX_TOASTS = 2;
/** Window sizes the layouts were drawn for, in units of a tenth of a rem. */
const WIDE = { width: 1280, height: 720, smallest: 0.6 } as const;
const TALL = { width: 620, height: 1000, smallest: 0.5 } as const;
const WIDE_FROM = 1.3;

/** Sizes everything to the window through the root font size. Big screens grow a little less than in proportion. */
function fitToWindow(root: HTMLElement): void {
  const wide = innerWidth / innerHeight >= WIDE_FROM;
  const design = wide ? WIDE : TALL;
  const fit = Math.min(innerWidth / design.width, innerHeight / design.height);
  document.documentElement.style.fontSize = `${10 * Math.max(design.smallest, fit > 1 ? fit ** 0.85 : fit)}px`;
  root.dataset["layout"] = wide ? "wide" : "tall";
}

export function createUi(root: HTMLElement, handlers: UiHandlers): Ui {
  root.classList.add("ui");
  const pages = h("div", { class: "pages" });
  const veil = h("div", { class: "veil", attrs: { role: "status" } }, wordmark(), h("span", { text: "Loading" }));
  let settings: Settings = DEFAULT_SETTINGS;
  let config: SessionConfig = DEFAULT_CONFIG;
  let driving = false;
  let loading = false;

  const pause = () => {
    if (driving) handlers.onPause();
  };
  const hud = new Hud(pause);
  const showHud = shownIf(hud.el);
  showHud(false);
  root.replaceChildren(hud.el, pages, veil);

  const navigator = new Navigator(root, () => loading, handlers.onSound);
  // Values and options make their own sound when they change.
  pages.addEventListener("click", (e) => {
    if (e.target instanceof Element && e.target.closest("button:not(.nudge, .option)")) handlers.onSound("select");
  });

  function open(page: Page, focus?: Stop): void {
    driving = false;
    showHud(false);
    pages.replaceChildren(page.el);
    navigator.open(page.screen, focus);
  }
  function close(): void {
    pages.replaceChildren();
    navigator.close();
    showHud(true);
    driving = true;
  }
  const restart = () => {
    hud.reset();
    close();
    handlers.onRestart();
  };
  /** Opens a page on top of another one, and puts the cursor back where it was afterwards. */
  const openFrom = (parent: Page, build: (back: () => void) => Page) => (from: Stop) =>
    open(build(() => open(parent, from)));
  const settingsPage = (back: () => void) =>
    createSettings(settings, (next) => {
      settings = next;
      saveSettings(next);
      handlers.onSound("move");
      handlers.onSettings(next);
    }, back);

  fitToWindow(root);
  addEventListener("resize", () => fitToWindow(root));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
  });

  return {
    showMenu(initial: SessionConfig, current: Settings, records: Records): void {
      settings = current;
      const page: Page = createMenu(initial, records, {
        onChange(next) {
          saveConfig(next);
          saveSetup(next.car, next.setup);
          handlers.onSound("move");
          handlers.onPreview(next);
        },
        onStart(chosen) {
          saveConfig(chosen);
          handlers.onStart(chosen);
        },
        onSettings: (from) => openFrom(page, settingsPage)(from),
        onControls: (from) => openFrom(page, createControls)(from),
        onGarage: (from, host) => openFrom(page, (back) => createGarage(host, back))(from),
      });
      open(page);
    },
    showDriving(chosen: SessionConfig, level: Level): void {
      config = chosen;
      hud.start(chosen, level);
      close();
    },
    showPause(): void {
      const page: Page = createPause(config, {
        onResume() {
          close();
          handlers.onResume();
        },
        onRestart: restart,
        onQuit: handlers.onQuit,
        onSettings: (from) => openFrom(page, settingsPage)(from),
        onControls: (from) => openFrom(page, createControls)(from),
      });
      open(page);
    },
    showResults(results: Results, chosen: SessionConfig): void {
      open(createResults(results, chosen, restart, handlers.onQuit));
    },
    updateHud(state: HudState): void {
      if (driving) hud.update(state);
    },
    toast(text, tone): void {
      const el = h("div", { class: `toast ${tone}` }, h("span", { text }));
      hud.toasts.append(el);
      while (hud.toasts.children.length > MAX_TOASTS) hud.toasts.firstElementChild?.remove();
      const motion = el.animate(
        [
          { transform: calm.matches ? "none" : "translateX(-5rem) scaleX(1.3)", opacity: 0 },
          { transform: "none", opacity: 1, offset: 0.09 },
          { transform: "none", opacity: 1, offset: 0.88 },
          { transform: calm.matches ? "none" : "translateX(5rem)", opacity: 0 },
        ],
        { duration: TOAST_TIME, easing: "ease-out" },
      );
      motion.onfinish = () => el.remove();
    },
    setLoading(visible: boolean): void {
      loading = visible;
      veil.classList.toggle("on", visible);
    },
  };
}
