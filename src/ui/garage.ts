import type { SessionConfig } from "../game/contracts";
import { carSpec } from "../sim/carSpecs";
import { type CarSetup, PART_KINDS, type Part, type PartKind, PARTS, STOCK, type TyreKind } from "../sim/parts";
import { plainGrip, type SurfaceName, type Weather } from "../sim/surfaces";
import { carFigure, driveType, FIGURE_NAMES, FIGURES, type FigureName, figureScales, type Road, roadOf, tyreAdvice } from "./carStats";
import { BUILDS, type Build } from "./builds";
import { trackName } from "./catalogue";
import { fit, sameSetup } from "./config";
import { classIf, h, shownIf, textOf } from "./dom";
import { formatNumber, formatSigned } from "./format";
import type { Stop } from "./nav";
import { type Page, slab } from "./page";
import { paintPicker } from "./paint";
import { action, choice } from "./widgets";
import { wordmark } from "./wordmark";

const KIND_NAMES: Readonly<Record<PartKind, string>> = {
  engine: "Engine", drivetrain: "Drivetrain", tyres: "Tyres", suspension: "Suspension", brakes: "Brakes", aero: "Aero", weight: "Weight",
};

const FIGURE_TEXT: Readonly<Record<FigureName, { readonly label: string; readonly unit: string; readonly digits: 0 | 1 | 2 }>> = {
  power: { label: "Power", unit: "hp", digits: 0 },
  weight: { label: "Weight", unit: "kg", digits: 0 },
  topSpeed: { label: "Top speed", unit: "km/h", digits: 0 },
  sprint: { label: "0 to 100", unit: "s", digits: 1 },
  overtake: { label: "100 to 140", unit: "s", digits: 1 },
  braking: { label: "100 to 0", unit: "m", digits: 0 },
  grip: { label: "Grip", unit: "g", digits: 2 },
};

/** The ground tyres are rated on. */
const GROUNDS: readonly { readonly name: string; readonly surface: SurfaceName; readonly weather: Weather }[] = [
  { name: "Dry", surface: "asphalt", weather: "clear" },
  { name: "Wet", surface: "asphalt", weather: "rain" },
  { name: "Dirt", surface: "dirt", weather: "clear" },
  { name: "Snow", surface: "packedSnow", weather: "snow" },
  { name: "Ice", surface: "ice", weather: "clear" },
];
/** Smaller differences than this aren't worth a trip to the tyre shop. */
const WORTH_CHANGING = 0.05;
const WEATHER_WORDS: Readonly<Record<Weather, string>> = { clear: "", rain: " in the rain", snow: " in the snow", fog: "" };

/** The menu's side of the garage: it keeps the choices, the garage only changes them. */
export interface GarageHost {
  readonly config: () => SessionConfig;
  readonly change: (config: SessionConfig) => void;
  readonly stepCar: (by: -1 | 1) => void;
}

/** What the numbers are about: a part being looked at, or a whole build. */
interface Topic {
  readonly title: string;
  readonly line: string;
  readonly kind: PartKind | null;
}

const optionsOf = (kind: PartKind): readonly Part[] => PARTS[kind];
const partTopic = (setup: CarSetup, kind: PartKind): Topic => {
  const part = optionsOf(kind).find((p) => p.id === setup[kind]);
  return { title: part?.name === "Stock" ? `Stock ${KIND_NAMES[kind].toLowerCase()}` : (part?.name ?? ""), line: part?.blurb ?? "", kind };
};
const buildTopic = ({ name, blurb }: Build): Topic => ({ title: name, line: blurb, kind: null });

export function createGarage(host: GarageHost, onBack: () => void): Page {
  const { track, conditions: { weather } } = host.config();
  const road = roadOf(track, weather);
  /** What was fitted when the cursor came to this row, so moving along it shows what each option brings. */
  let before = host.config().setup;
  let row: PartKind | "builds" = "engine";
  let topic = partTopic(before, "engine");
  /** Something the player is only looking at, not fitted yet. */
  let idea: CarSetup | null = null;

  const enter = (next: PartKind | "builds") => {
    if (next === row) return;
    row = next;
    before = host.config().setup;
  };
  const install = (setup: CarSetup) => {
    idea = null;
    host.change({ ...host.config(), setup });
    refresh();
  };

  const rows = PART_KINDS.map((kind) => {
    const options = choice(
      KIND_NAMES[kind], "parts",
      optionsOf(kind).map(({ id, name }) => ({ value: id, label: name, content: [h("span", { text: name })] })),
      (id) => {
        const setup = fit(host.config().setup, kind, id);
        topic = partTopic(setup, kind);
        install(setup);
      },
      (id) => {
        const { setup } = host.config();
        idea = id === null ? null : fit(setup, kind, id);
        topic = partTopic(idea ?? setup, id === null && row !== "builds" ? row : kind);
        refresh();
      },
    );
    options.el.addEventListener("focusin", () => {
      enter(kind);
      topic = partTopic(host.config().setup, kind);
      refresh();
    });
    const el = h("div", { class: "part-row" }, h("span", { class: "part-kind", text: KIND_NAMES[kind], attrs: { "aria-hidden": "true" } }), options.el);
    return { kind, options, el, stop: wholeRow(options, el) };
  });

  const setupOf = (build: Build) => build.setup(driveType(carSpec(host.config().car), STOCK));
  const builds = BUILDS.map((build) => {
    const stop = action(build.name, "option build", () => {
      topic = buildTopic(build);
      install(setupOf(build));
    });
    const look = () => {
      idea = setupOf(build);
      topic = buildTopic(build);
      refresh();
    };
    const leave = () => {
      idea = null;
      topic = partTopic(host.config().setup, row === "builds" ? "engine" : row);
      refresh();
    };
    stop.el.addEventListener("focus", () => {
      enter("builds");
      look();
    });
    stop.el.addEventListener("blur", leave);
    stop.el.addEventListener("pointerenter", look);
    stop.el.addEventListener("pointerleave", () => {
      if (document.activeElement !== stop.el) leave();
    });
    return { build, stop, look };
  });

  const paint = paintPicker((colour) => {
    host.change({ ...host.config(), colour });
    refresh();
  });
  const paintRow = h("div", { class: "part-row" }, h("span", { class: "part-kind", text: "Paint", attrs: { "aria-hidden": "true" } }), paint.el);
  const back = action("Done", "item", onBack);
  const carLine = h("p", { class: "lead" });
  const setCarLine = textOf(carLine);
  const title = h("h3", { class: "part-name" });
  const setTitle = textOf(title);
  const line = h("p", { class: "part-line" });
  const setLine = textOf(line);
  const treads = treadChart();
  const showTreads = shownIf(treads.el);
  const hint = h("p", { class: "hint" });
  const setHint = textOf(hint);
  const figures = figureTable(road);

  function refresh(): void {
    const { car, colour, setup } = host.config();
    const spec = carSpec(car);
    const shown = idea ?? setup;
    setCarLine(`${spec.name}. Everything fits, somehow.`);
    for (const { kind, options } of rows) options.set(setup[kind]);
    for (const { build, stop } of builds) stop.el.setAttribute("aria-pressed", String(sameSetup(setupOf(build), setup)));
    paint.set(car, colour);
    setTitle(topic.title);
    setLine(topic.line);
    showTreads(topic.kind === "tyres");
    treads.set(shown.tyres);
    const advice = tyreAdvice(road, shown.tyres);
    setHint(advice && advice.gain >= WORTH_CHANGING ? `${trackName(track)}${WEATHER_WORDS[weather]} wants other tyres. ${advice.name}: ${Math.round(advice.gain * 100)}% more grip.` : "");
    figures.set((name, which) => carFigure(name, spec, which === "stock" ? STOCK : which === "shown" ? shown : idea ? setup : before, road));
  }
  refresh();

  const el = h(
    "div", { class: "page menu garage" },
    slab(
      "menu-slab garage-slab",
      wordmark(),
      h("div", { class: "block" }, h("h2", { class: "headline", text: "Garage" }), carLine),
      h("div", { class: "part-rows" }, ...rows.map((r) => r.el), paintRow),
      h("div", { class: "block" }, h("p", { class: "builds-line", text: "Or let somebody else decide" }), h("div", { class: "builds", attrs: { role: "group", "aria-label": "Complete builds" } }, ...builds.map((b) => b.stop.el))),
      h("div", { class: "items" }, back.el),
    ),
    h(
      "section", { class: "car-plate part-plate", attrs: { "aria-label": "What it does" } },
      h("div", { class: "part-text" }, title, line, treads.el),
      figures.el,
      hint,
    ),
  );
  return {
    el,
    screen: {
      stops: [...rows.map((r) => r.stop), wholeRow(paint.stop, paintRow), ...builds.map((b) => b.stop), back],
      first: rows[0]?.options ?? back,
      back: onBack,
      garage: onBack,
      shoulder: (by) => {
        host.stepCar(by);
        before = host.config().setup;
        idea = null;
        if (topic.kind) topic = partTopic(before, topic.kind);
        refresh();
        // The fitted part may be another one on this car, so take the cursor along.
        [...rows.map((r) => r.options), paint.stop].find((s) => s.el.contains(document.activeElement))?.focus();
        // A build can differ from car to car.
        builds.find((b) => b.stop.el === document.activeElement)?.look();
      },
    },
  };
}

/**
 * A row counts from its name onwards, so up and down reach it from every button below, and the
 * cursor stays in it at the ends.
 */
function wholeRow(options: Stop, el: HTMLElement): Stop {
  return {
    el,
    focus: () => options.focus(),
    side: (step) => {
      options.side?.(step);
      return true;
    },
    press: () => options.press(),
  };
}

/** How the tyres do on each kind of ground, next to the best tyre for it. */
function treadChart() {
  const bars = GROUNDS.map(({ name, surface, weather }) => {
    const best = Math.max(...PARTS.tyres.map(({ id }) => plainGrip(surface, weather, id)));
    const fill = h("i");
    const el = h("div", { class: "tread" }, h("b", {}, fill), h("span", { text: name }));
    return { name, fill, el, setBest: classIf(el, "best"), share: (tyres: TyreKind) => plainGrip(surface, weather, tyres) / best };
  });
  const el = h("div", { class: "treads", attrs: { role: "img" } }, ...bars.map((b) => b.el));
  return {
    el,
    set(tyres: TyreKind): void {
      for (const { fill, setBest, share } of bars) {
        // Even the wrong tyre keeps half its grip, so the bars start there.
        fill.style.transform = `scaleY(${Math.max(0.08, share(tyres) * 2 - 1).toFixed(2)})`;
        setBest(share(tyres) > 0.999);
      }
      el.setAttribute("aria-label", `Grip compared with the best tyre: ${bars.map(({ name, share }) => `${name} ${Math.round(share(tyres) * 100)}%`).join(", ")}`);
    },
  };
}

type Which = "shown" | "before" | "stock";

/** One line per number: a bar with the change marked on it, the value, and how far it is from before and from stock. */
function figureTable(road: Road) {
  const scales = figureScales(road);
  const lines = FIGURE_NAMES.map((name) => {
    const { label, unit, digits } = FIGURE_TEXT[name];
    const fill = h("i", { class: "fill" });
    const diff = h("i", { class: "diff" });
    const mark = h("i", { class: "stock-mark" });
    const value = h("span", { class: "figure-value" });
    const change = h("span", { class: "figure-change" });
    const fromStock = h("span", { class: "figure-change" });
    const el = h("div", { class: "figure", attrs: { role: "img" } }, h("span", { text: label }), h("b", {}, fill, diff, mark), value, change, fromStock);
    const written = (n: number) => `${digits === 0 ? formatNumber(n) : n.toFixed(digits)} ${unit}`;
    const setValue = textOf(value);
    const setChange = textOf(change);
    const setFromStock = textOf(fromStock);
    const tone = (target: HTMLElement, by: number) => {
      target.dataset["tone"] = Number(by.toFixed(digits)) === 0 ? "same" : by > 0 === (FIGURES[name].better === "more") ? "better" : "worse";
    };
    return {
      el,
      set(read: (name: FigureName, which: Which) => number): void {
        const [shown, before, stock] = [read(name, "shown"), read(name, "before"), read(name, "stock")];
        const [to, from, start] = [scales[name](shown), scales[name](before), scales[name](stock)];
        const same = Math.abs(to - from) < 0.002;
        fill.style.transform = `scaleX(${Math.min(to, from).toFixed(3)})`;
        diff.style.left = `${(Math.min(to, from) * 100).toFixed(1)}%`;
        diff.style.width = same ? "0" : `${(Math.abs(to - from) * 100).toFixed(1)}%`;
        mark.style.left = `${(start * 100).toFixed(1)}%`;
        setValue(written(shown));
        setChange(formatSigned(shown - before, digits));
        setFromStock(formatSigned(shown - stock, digits));
        tone(diff, shown - before);
        tone(change, shown - before);
        tone(fromStock, shown - stock);
        el.setAttribute("aria-label", `${label} ${written(shown)}, ${formatSigned(shown - before, digits) || "no change"}, from stock ${formatSigned(shown - stock, digits) || "no change"}`);
      },
    };
  });
  return {
    el: h(
      "div", { class: "figures" },
      h("div", { class: "figure figure-head", attrs: { "aria-hidden": "true" } }, h("span"), h("span"), h("span"), h("span", { text: "Change" }), h("span", { text: "vs stock" })),
      ...lines.map((l) => l.el),
    ),
    set: (read: (name: FigureName, which: Which) => number) => {
      for (const l of lines) l.set(read);
    },
  };
}
