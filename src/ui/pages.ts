import type { Results, SessionConfig, Settings } from "../game/contracts";
import { trackName } from "./catalogue";
import { QUALITIES } from "./config";
import { h } from "./dom";
import { formatCash, formatNumber, formatTime, ordinalSuffix } from "./format";
import { MODE_NAMES } from "./menu";
import type { Stop } from "./nav";
import { type Page, slab } from "./page";
import { action, cycler, type Option } from "./widgets";
import { wordmark } from "./wordmark";

export interface PauseHandlers {
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
  onSettings(from: Stop): void;
  onControls(from: Stop): void;
}

export function createPause(config: SessionConfig, handlers: PauseHandlers): Page {
  const resume = action("Resume", "item", handlers.onResume);
  const restart = action("Restart", "item", handlers.onRestart);
  const settings = action("Settings", "item", () => handlers.onSettings(settings));
  const controls = action("Controls", "item", () => handlers.onControls(controls));
  const quit = action("Quit to menu", "item", handlers.onQuit);
  const stops = [resume, restart, settings, controls, quit];
  const el = h(
    "div", { class: "page" },
    slab(
      "side-slab", wordmark(),
      h("div", {}, h("h2", { class: "headline", text: "Paused" }), h("p", { class: "lead", text: whatAndWhere(config) })),
      h("div", { class: "items" }, ...stops.map((s) => s.el)),
    ),
  );
  return { el, screen: { stops, first: resume, back: handlers.onResume, start: handlers.onResume } };
}

const TENTHS: readonly Option<number>[] = Array.from({ length: 11 }, (_, i) => ({ value: i, label: i === 0 ? "Off" : `${i * 10}%` }));
const QUALITY_NAMES: Readonly<Record<Settings["quality"], string>> = { low: "Low", medium: "Medium", high: "High" };

export function createSettings(initial: Settings, onChange: (settings: Settings) => void, onBack: () => void): Page {
  let settings = initial;
  const change = (part: Partial<Settings>) => {
    settings = { ...settings, ...part };
    onChange(settings);
  };
  const volume = cycler("Volume", TENTHS, false, (n) => change({ volume: n / 10 }));
  volume.set(Math.round(settings.volume * 10));
  const shake = cycler("Camera shake", TENTHS, false, (n) => change({ shake: n / 10 }));
  shake.set(Math.round(settings.shake * 10));
  const quality = cycler("Quality", QUALITIES.map((value) => ({ value, label: QUALITY_NAMES[value] })), false, (q) => change({ quality: q }));
  quality.set(settings.quality);
  const back = action("Back", "item", onBack);
  const el = h(
    "div", { class: "page" },
    slab(
      "side-slab", wordmark(),
      h("h2", { class: "headline", text: "Settings" }),
      h("div", { class: "options" }, volume.el, shake.el, quality.el),
      h("p", { class: "lead", text: "If it stutters, turn quality down before you blame the car." }),
      h("div", { class: "items" }, back.el),
    ),
  );
  return { el, screen: { stops: [volume, shake, quality, back], first: volume, back: onBack } };
}

const CONTROL_ROWS: readonly { readonly what: string; readonly keys: readonly string[]; readonly pad: string }[] = [
  { what: "Accelerate", keys: ["W", "↑"], pad: "Right trigger" },
  { what: "Brake, reverse", keys: ["S", "↓"], pad: "Left trigger" },
  { what: "Steer", keys: ["A", "D", "←", "→"], pad: "Left stick" },
  { what: "Handbrake", keys: ["Space"], pad: "A or RB" },
  { what: "Back on the road", keys: ["R"], pad: "Y" },
  { what: "Camera", keys: ["C"], pad: "Back" },
  { what: "Pause", keys: ["Esc", "P"], pad: "Start" },
  { what: "Restart", keys: ["Enter"], pad: "Pause menu" },
  { what: "Tuning panel", keys: ["T"], pad: "" },
  { what: "Menu: change car", keys: ["Q", "E"], pad: "LB, RB" },
  { what: "Menu: garage", keys: ["G"], pad: "X" },
];

export function createControls(onBack: () => void): Page {
  const back = action("Back", "item", onBack);
  const rows = CONTROL_ROWS.map(({ what, keys, pad }) =>
    h("tr", {}, h("th", { text: what, attrs: { scope: "row" } }), h("td", {}, ...keys.map((k) => h("kbd", { text: k }))), h("td", { text: pad })),
  );
  const el = h(
    "div", { class: "page" },
    slab(
      "wide-slab", wordmark(),
      h("h2", { class: "headline", text: "Controls" }),
      h(
        "table", { class: "keys" },
        h("thead", {}, h("tr", {}, h("th", { attrs: { scope: "col" }, text: "" }), h("th", { attrs: { scope: "col" }, text: "Keyboard" }), h("th", { attrs: { scope: "col" }, text: "Gamepad" }))),
        h("tbody", {}, ...rows),
      ),
      h("p", { class: "lead", text: "Turn in, tap the handbrake, then steer into the slide." }),
      h("div", { class: "items" }, back.el),
    ),
  );
  return { el, screen: { stops: [back], first: back, back: onBack } };
}

export function createResults(results: Results, config: SessionConfig, onAgain: () => void, onMenu: () => void): Page {
  const again = action("Go again", "item", onAgain);
  const menu = action("Back to menu", "item", onMenu);
  const content = results.kind === "race" ? raceResults(results) : getawayResults(results);
  const el = h(
    "div", { class: "page" },
    slab(
      "wide-slab results", wordmark(), ...content,
      h("p", { class: "lead", text: `${whatAndWhere(config)}. ${formatNumber(results.driftTotal)} drift points.` }),
      h("div", { class: "items across" }, again.el, menu.el),
    ),
  );
  return { el, screen: { stops: [again, menu], first: again, back: onMenu } };
}

type RaceResults = Extract<Results, { kind: "race" }>;
type GetawayResults = Extract<Results, { kind: "getaway" }>;

function raceResults({ position, rows }: RaceResults): Node[] {
  const bests = rows.flatMap((r) => (r.best === null ? [] : [r.best]));
  const fastest = Math.min(...bests);
  const body = rows.map((row, i) =>
    h(
      "tr", { class: row.player ? "you" : "" },
      h("td", { class: "rank", text: String(i + 1) }),
      h("th", { attrs: { scope: "row" } }, h("i", { class: "chip", attrs: { style: `background:${row.colour}` } }), row.name),
      h("td", { class: "time", text: `${row.estimated ? "~" : ""}${formatTime(row.total)}` }),
      h("td", { class: row.best !== null && row.best === fastest ? "time fastest" : "time", text: formatTime(row.best) }),
    ),
  );
  return [
    h("div", { class: "verdict" }, h("div", { class: "big-place" }, h("b", { text: String(position) }), h("sup", { text: ordinalSuffix(position) })), h("h2", { class: "headline", text: placeLine(position, rows.length) })),
    h(
      "table", { class: "classification" },
      h("thead", {}, h("tr", {}, ...["", "Driver", "Total", "Best lap"].map((text) => h("th", { text, attrs: { scope: "col" } })))),
      h("tbody", {}, ...body),
    ),
  ];
}

function placeLine(position: number, field: number): string {
  if (field === 1) return "Nobody else turned up";
  if (position === 1) return "Won it";
  if (position === field) return "Somebody has to be last";
  if (position === 2) return "First of the losers";
  if (position === 3) return "Still a trophy";
  return "Plenty of traffic";
}

const ENDINGS: Readonly<Record<GetawayResults["reason"], { readonly title: string; readonly line: string }>> = {
  busted: { title: "Busted", line: "They were in more of a hurry." },
  wrecked: { title: "Wrecked", line: "The crew took a taxi." },
  time: { title: "Out of time", line: "The crew got bored and left." },
};

function getawayResults({ reason, cash, deliveries, bestCash, newBest }: GetawayResults): Node[] {
  return [
    h("div", {}, h("h2", { class: "headline", text: ENDINGS[reason].title }), h("p", { class: "lead", text: ENDINGS[reason].line })),
    h("div", { class: "haul" }, h("b", { text: formatCash(cash) }), ...(newBest ? [h("span", { class: "new-best", text: "New best" })] : [])),
    h(
      "dl", { class: "facts" },
      h("div", {}, h("dt", { text: "Drop-offs" }), h("dd", { text: String(deliveries) })),
      h("div", {}, h("dt", { text: "Best haul here" }), h("dd", { text: formatCash(bestCash) })),
    ),
  ];
}

function whatAndWhere({ mode, track }: SessionConfig): string {
  return `${MODE_NAMES[mode]}, ${trackName(track)}`;
}
