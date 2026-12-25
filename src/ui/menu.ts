import { DIFFICULTIES, type Difficulty, type Mode, MODES, type Records, type SessionConfig } from "../game/contracts";
import { CAR_GROUPS, carSpec } from "../sim/carSpecs";
import { CHALLENGES } from "../sim/getaway/rules";
import { TIMES, type TimeOfDay, type Weather, WEATHERS } from "../sim/surfaces";
import { carFigure, carStats, DRY_ROAD, type DriveType, driveType, roadOf, STAT_NAMES, type StatName, tyreAdvice } from "./carStats";
import { CAR_GROUP_NAMES, CARS, TRACK_CARDS, TRACK_GROUP_NAMES, TRACK_GROUPS } from "./catalogue";
import { applies, MAX_LAPS, MAX_RIVALS, partsFitted, withCar, withMode } from "./config";
import { h, shownIf, textOf } from "./dom";
import { formatCash, formatNumber, formatTime } from "./format";
import type { GarageHost } from "./garage";
import type { Stop } from "./nav";
import { type Page, slab } from "./page";
import { drawPlan, drawProfile } from "./planView";
import { planFor } from "./trackMap";
import { action, arrow, choice, cycler, type Option } from "./widgets";
import { wordmark } from "./wordmark";

export const MODE_NAMES: Readonly<Record<Mode, string>> = { race: "Race", trial: "Time trial", getaway: "Getaway", practice: "Practice" };
const MODE_TEXT: Readonly<Record<Mode, { readonly line: string; readonly start: string }>> = {
  race: { line: "First one home. Contact is expected.", start: "Start race" },
  trial: { line: "Lap after lap against the clock and your own ghost.", start: "Start lap" },
  getaway: { line: "Collect the crew, lose the police, get paid.", start: "Start engine" },
  practice: { line: "No rules, no rivals, no witnesses.", start: "Start driving" },
};
export const WEATHER_NAMES: Readonly<Record<Weather, string>> = { clear: "Clear", rain: "Rain", snow: "Snow", fog: "Fog" };
export const TIME_NAMES: Readonly<Record<TimeOfDay, string>> = { day: "Day", sunset: "Sunset", night: "Night" };
export const DIFFICULTY_NAMES: Readonly<Record<Difficulty, string>> = { easy: "Easy", medium: "Medium", hard: "Hard", expert: "Expert" };
const STAT_LABELS: Readonly<Record<StatName, string>> = { speed: "Speed", acceleration: "Acceleration", grip: "Grip", slide: "Slide", weight: "Weight" };

const DRIVE_NAMES: Readonly<Record<DriveType, string>> = { front: "Front-wheel drive", rear: "Rear-wheel drive", all: "All-wheel drive" };
/** Tyres that lose less than this are the player's own business. */
const WRONG_TYRES = 0.2;

export interface MenuHandlers {
  onChange(config: SessionConfig): void;
  onStart(config: SessionConfig): void;
  onSettings(from: Stop): void;
  onControls(from: Stop): void;
  onOnline(): void;
  onGarage(from: Stop, host: GarageHost): void;
}

export function createMenu(initial: SessionConfig, records: Records, handlers: MenuHandlers): Page {
  let config = initial;
  const change = (next: SessionConfig) => {
    config = next;
    refresh();
    handlers.onChange(config);
  };

  const mode = choice("Mode", "modes", MODES.map((m) => ({ value: m, label: MODE_NAMES[m], content: [h("span", { text: MODE_NAMES[m] })] })), (m) => change(withMode(config, m)));
  const modeLine = h("p", { class: "mode-line" });
  const setModeLine = textOf(modeLine);

  const cards = TRACK_CARDS.map(({ id, name, group }) => {
    const record = h("span", { class: "record" });
    const plan = planFor(id);
    const { profile } = plan;
    const height = profile ? [h("span", { class: "height" }, drawProfile(profile), h("span", { text: `${Math.round(profile.climb)} m` }))] : [];
    const label = profile ? `${name}, ${Math.round(profile.climb)} metres of climb` : name;
    return { value: id, label, shelf: group, setRecord: textOf(record), content: [drawPlan(plan, "plan"), ...height, h("span", { class: "track-name", text: name }), record] };
  });
  const track = choice("Track", "tracks", cards, (id) => change({ ...config, track: id }));
  const trackGroup = choice("Kind of track", "shelves", TRACK_GROUPS.map((group) => ({ value: group, label: TRACK_GROUP_NAMES[group], content: [h("span", { text: TRACK_GROUP_NAMES[group] })] })), (group) => {
    const first = TRACK_CARDS.find((t) => t.group === group);
    if (first) change({ ...config, track: first.id });
  });
  const trackLine = h("p", { class: "track-line" });
  const setTrackLine = textOf(trackLine);

  const numbers = (from: number, to: number, zero = "0"): Option<number>[] =>
    Array.from({ length: to - from + 1 }, (_, i) => ({ value: from + i, label: from + i === 0 ? zero : String(from + i) }));
  const named = <T extends string>(values: readonly T[], names: Readonly<Record<T, string>>): Option<T>[] => values.map((value) => ({ value, label: names[value] }));

  const weather = cycler("Weather", named(WEATHERS, WEATHER_NAMES), true, (w) => change({ ...config, conditions: { ...config.conditions, weather: w } }));
  const time = cycler("Time of day", named(TIMES, TIME_NAMES), true, (t) => change({ ...config, conditions: { ...config.conditions, time: t } }));
  const laps = cycler("Laps", numbers(1, MAX_LAPS), false, (n) => change({ ...config, laps: n }));
  const rivals = cycler("Rivals", numbers(0, MAX_RIVALS, "None"), false, (n) => change({ ...config, rivals: n }));
  const difficulty = cycler("Difficulty", named(DIFFICULTIES, DIFFICULTY_NAMES), false, (d) => change({ ...config, difficulty: d }));
  const damage = cycler("Damage", [{ value: false, label: "Off" }, { value: true, label: "On" }], true, (on) => change({ ...config, damage: on }));
  const optional = [
    { show: shownIf(laps.el), option: "laps" },
    { show: shownIf(rivals.el), option: "rivals" },
    { show: shownIf(difficulty.el), option: "difficulty" },
  ] as const;

  const startLabel = h("span");
  const setStartLabel = textOf(startLabel);
  const start = action("Start", "start", () => handlers.onStart(config), startLabel, arrow("right"));
  start.el.removeAttribute("aria-label");
  const settings = action("Settings", "side-button", () => handlers.onSettings(settings));
  const controls = action("Controls", "side-button", () => handlers.onControls(controls));
  const online = action("Race online", "online-button", handlers.onOnline, h("span", { text: "Race online" }), h("small", { text: "With friends or strangers" }), arrow("right"));
  const openGarage = () =>
    handlers.onGarage(garage, { config: () => config, change, stepCar: (by) => car.step(by) });
  const garage = action("Garage", "side-button", openGarage);

  const carName = h("h2", { class: "car-name" });
  const setCarName = textOf(carName);
  const carLine = h("p", { class: "car-line" });
  const setCarLine = textOf(carLine);
  const car = choice(
    "Car", "cars",
    CARS.map((spec) => ({ value: spec.id, label: spec.name, shelf: spec.group, content: [h("span", { text: spec.name })] })),
    (id) => change(withCar(config, id)),
  );
  const carGroup = choice("Kind of car", "shelves", CAR_GROUPS.map((group) => ({ value: group, label: CAR_GROUP_NAMES[group], content: [h("span", { text: CAR_GROUP_NAMES[group] })] })), (group) => {
    const first = CARS.find((spec) => spec.group === group);
    if (first) change(withCar(config, first.id));
  });
  const facts = (["power", "weight", "drive"] as const).map((name) => ({ name, el: h("span") }));
  const fitted = h("p", { class: "fitted" });
  const setFitted = textOf(fitted);
  const bars = STAT_NAMES.map((name) => {
    const fill = h("i");
    const meter = h("div", { class: "stat", attrs: { role: "img" } }, h("span", { text: STAT_LABELS[name] }), h("b", {}, fill));
    return { name, fill, meter };
  });

  function refresh(): void {
    const { mode: m } = config;
    mode.set(m);
    setModeLine(m === "getaway" ? `${MODE_TEXT[m].line}${payText(config.difficulty)}` : MODE_TEXT[m].line);
    setStartLabel(MODE_TEXT[m].start);
    const card = TRACK_CARDS.find((t) => t.id === config.track) ?? TRACK_CARDS[0];
    track.offer("testpad", m === "practice");
    trackGroup.offer("testpad", m === "practice");
    track.set(config.track);
    trackGroup.set(card?.group ?? "circuit");
    setTrackLine(card?.blurb ?? "");
    for (const { value, setRecord } of cards) setRecord(recordText(m, value, records));
    weather.set(config.conditions.weather);
    time.set(config.conditions.time);
    laps.set(config.laps);
    rivals.set(config.rivals);
    difficulty.set(config.difficulty);
    damage.set(config.damage);
    for (const { show, option } of optional) show(applies(option, m));

    const spec = carSpec(config.car);
    const { setup } = config;
    const stats = carStats(spec, setup);
    car.set(config.car);
    carGroup.set(spec.group);
    setCarName(spec.name);
    setCarLine(spec.blurb);
    const texts = {
      power: `${formatNumber(carFigure("power", spec, setup, DRY_ROAD))} hp`,
      weight: `${formatNumber(carFigure("weight", spec, setup, DRY_ROAD))} kg`,
      drive: DRIVE_NAMES[driveType(spec, setup)],
    };
    for (const { name, el: fact } of facts) fact.textContent = texts[name];
    const parts = partsFitted(setup);
    const advice = tyreAdvice(roadOf(config.track, config.conditions.weather), setup.tyres);
    const wrongTyres = advice !== null && advice.gain >= WRONG_TYRES;
    setFitted(wrongTyres ? `Wrong tyres for this. Try ${advice.name.toLowerCase()}.` : parts === 0 ? "All stock" : parts === 1 ? "1 part changed" : `${parts} parts changed`);
    fitted.classList.toggle("warning", wrongTyres);
    for (const { name, fill, meter } of bars) {
      fill.style.transform = `scaleX(${stats[name].toFixed(3)})`;
      meter.setAttribute("aria-label", `${STAT_LABELS[name]} ${Math.round(stats[name] * 100)} out of 100`);
    }
  }
  refresh();

  const el = h(
    "div", { class: "page menu" },
    slab(
      "menu-slab",
      h("h1", { attrs: { "aria-label": "Sideways" } }, wordmark()),
      h("div", { class: "block" }, mode.el, modeLine),
      h("div", { class: "block" }, trackGroup.el, track.el, trackLine),
      h("div", { class: "options" }, weather.el, time.el, laps.el, rivals.el, difficulty.el, damage.el),
      h("div", { class: "go" }, start.el, h("div", { class: "go-side" }, settings.el, controls.el)),
      online.el,
    ),
    h(
      "section", { class: "car-plate", attrs: { "aria-label": "Car" } },
      carGroup.el,
      car.el,
      h("div", { class: "car-text" }, carName, h("p", { class: "facts-line" }, ...facts.map((f) => f.el)), carLine),
      h("div", { class: "car-side" }, h("div", { class: "stats" }, ...bars.map((b) => b.meter)), h("div", { class: "garage-row" }, garage.el, fitted)),
    ),
  );
  return {
    el,
    screen: {
      stops: [mode, trackGroup, track, weather, time, laps, rivals, difficulty, damage, start, settings, controls, online, carGroup, car, garage],
      first: start,
      shoulder: (step) => car.step(step),
      garage: openGarage,
    },
  };
}

/** Says what a level does to the money, unless it is the usual amount. */
function payText(difficulty: Difficulty): string {
  const { pay } = CHALLENGES[difficulty];
  return pay === 1 ? "" : ` ${DIFFICULTY_NAMES[difficulty]} pays ${pay * 100}%.`;
}

function recordText(mode: Mode, track: SessionConfig["track"], records: Records): string {
  switch (mode) {
    case "race":
    case "trial": {
      const best = records.bestLap[track];
      return best === undefined ? "No lap yet" : formatTime(best);
    }
    case "getaway": {
      const best = records.bestCash[track];
      return best === undefined ? "No cash yet" : formatCash(best);
    }
    case "practice":
      return "";
    default: {
      const unknown: never = mode;
      throw new Error(`Unknown mode ${String(unknown)}`);
    }
  }
}
