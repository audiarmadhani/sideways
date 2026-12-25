import type { HudState, SessionConfig } from "../game/contracts";
import type { Level } from "../sim/level";
import { NameTags } from "./nameTags";
import { cached, classIf, h, play, shownIf, svg, textOf, transformOf } from "./dom";
import { formatCash, formatClock, formatDelta, formatDistance, formatNumber, formatTime, ordinalSuffix } from "./format";
import { Dash, DamageDiagram, DriftMeter, Minimap, StandingsList } from "./hudParts";
import { activePad } from "./input";
import { Lesson } from "./lesson";

const STAR = '<path d="M12 1.5l3.1 6.9 7.4.8-5.5 5 1.6 7.4L12 17.8l-6.6 3.8L7 14.2l-5.5-5 7.4-.8z"/>';
const UTURN = '<path d="M6 21V9a6 6 0 0 1 12 0v6m-5-4 5 5 5-5" fill="none" stroke="currentColor" stroke-width="3.4"/>';
const MIN_AIR = 0.3;
const HURRY = 10;
const GO_SHOWN = 900;
/** From this close the circle on the road is in sight, metres. */
const CIRCLE_IN_SIGHT = 40;

/** The dashboard. update() runs every frame and only touches what looks different from the last one. */
export class Hud {
  readonly el: HTMLElement;
  private readonly map = new Minimap();
  private readonly damage = new DamageDiagram();
  private readonly standings = new StandingsList();
  private readonly drift = new DriftMeter();
  private readonly dash = new Dash();
  private readonly race = racePanels();
  private readonly getaway = getawayPanels();
  private readonly lastCall = lastCallPanel();
  private readonly countdown = h("div", { class: "countdown", attrs: { role: "status" } });
  private readonly setCountdown: (left: number | null) => void;
  private readonly wrongWay = h("div", { class: "banner wrong" }, svg("0 0 24 24", UTURN), h("span", { text: "Wrong way" }));
  private readonly showWrongWay = shownIf(this.wrongWay);
  private readonly padButton = h("kbd", { text: "Y" });
  private readonly rescueText = h("span");
  private readonly rescue = h("div", { class: "banner" }, h("kbd", { text: "R" }), this.padButton, this.rescueText);
  /** Why the player should have the car put back. */
  private readonly showRescue = cached((reason: string | null) => {
    this.rescue.hidden = reason === null;
    this.padButton.hidden = !activePad();
    this.rescueText.textContent = reason;
  });
  private readonly lesson = new Lesson();
  private readonly air = h("div", { class: "air" });
  private readonly setAir = textOf(this.air);
  private readonly showAir = shownIf(this.air);
  readonly tags = new NameTags();
  readonly toasts = h("div", { class: "toasts", attrs: { role: "status" } });

  constructor(onPause: () => void) {
    const pause = h("button", { class: "pause-button", attrs: { type: "button", "aria-label": "Pause", tabindex: "-1" } }, svg("0 0 12 12", '<path d="M1.5 0h3v12h-3zM7.5 0h3v12h-3z"/>'), h("span", { text: "Esc" }));
    pause.addEventListener("click", onPause);
    this.setCountdown = cached((left) => {
      this.countdown.textContent = left === null ? "" : left === 0 ? "Go" : String(left);
      this.countdown.classList.toggle("now", left === 0);
      if (left === null) return;
      play(this.countdown, [{ transform: "scale(1.9)", opacity: 0 }, { transform: "scale(1)", opacity: 1, offset: 0.35 }, { transform: "scale(0.96)", opacity: 1 }], GO_SHOWN);
    });
    this.el = h(
      "div", { class: "hud" },
      h("div", { class: "corner top-left" }, this.race.place, this.getaway.haul, this.standings.el),
      h("div", { class: "corner top-middle" }, this.getaway.objective, this.lastCall.el, this.wrongWay, this.rescue, this.lesson.el, this.toasts),
      h("div", { class: "corner top-right" }, pause, this.race.times, this.getaway.heat),
      h("div", { class: "corner bottom-left" }, this.map.el, this.damage.el),
      h("div", { class: "corner bottom-middle" }, this.air, this.drift.el),
      h("div", { class: "corner bottom-right" }, this.dash.el),
      this.countdown,
    );
    this.el.prepend(this.tags.el);
  }

  start(config: SessionConfig, level: Level): void {
    this.el.dataset["mode"] = config.mode;
    this.map.setLevel(level);
    this.reset();
  }

  /** Forgets the last run, so the next one doesn't start by animating away from it. */
  reset(): void {
    this.standings.clear();
    this.race.reset();
    this.tags.update([]);
    this.drift.clear();
    this.lesson.reset();
    this.setCountdown(null);
    this.toasts.replaceChildren();
  }

  update(state: HudState): void {
    this.dash.update(state);
    this.map.update(state.dots);
    this.damage.update(state.damage);
    this.drift.update(state.driftAngle, state.driftCombo, state.driftTotal);
    this.setCountdown(state.countdown);
    const stuck = state.upsideDown || state.astray;
    this.showWrongWay(state.wrongWay && !stuck);
    this.lesson.update(state, stuck || state.wrongWay);
    this.showRescue(state.upsideDown ? "Put it back on its wheels" : state.astray ? "Back to the road" : null);
    this.showAir(state.airTime >= MIN_AIR);
    if (state.airTime >= MIN_AIR) this.setAir(`Air ${state.airTime.toFixed(1)} s`);
    this.race.update(state.race);
    this.standings.update(state.race?.standings ?? []);
    this.getaway.update(state.getaway);
    this.lastCall.update(state.race);
  }
}

function racePanels() {
  const position = h("b");
  const suffix = h("sup");
  const field = h("span");
  const lap = h("b");
  const lapOf = h("span");
  const placeBox = h("div", { class: "place-box" }, position, suffix);
  const place = h("div", { class: "place" }, placeBox, h("div", { class: "place-side" }, field, h("span", { class: "lap" }, "Lap ", lap, lapOf)));
  const time = h("b", { class: "lap-time" });
  const delta = h("span", { class: "delta" });
  const last = h("dd");
  const best = h("dd");
  const times = h("div", { class: "times" }, time, delta, h("dl", {}, h("div", {}, h("dt", { text: "Last" }), last), h("div", {}, h("dt", { text: "Best" }), best)));

  const showPlace = shownIf(place);
  const showTimes = shownIf(times);
  const showBox = shownIf(placeBox);
  const setSuffix = textOf(suffix);
  const setPositionText = textOf(position);
  let held = 0;
  const setPosition = cached((n: number) => {
    setPositionText(String(n));
    setSuffix(ordinalSuffix(n));
    // Gaining a place pops up, losing one sinks.
    if (held > 0) play(placeBox, [{ transform: n < held ? "scale(1.25)" : "translateY(0.8rem) scale(0.92)" }, { transform: "none" }], 420);
    held = n;
  });
  const setField = textOf(field);
  const setLap = textOf(lap);
  const setLapOf = textOf(lapOf);
  const setTime = textOf(time);
  const setLast = textOf(last);
  const setBest = textOf(best);
  const setDelta = textOf(delta);
  const showDelta = shownIf(delta);
  const setSlower = classIf(delta, "slower");

  return {
    place,
    times,
    reset(): void {
      held = 0;
    },
    update(race: HudState["race"]): void {
      showPlace(race !== null);
      showTimes(race !== null);
      if (!race) return;
      const cars = race.standings.length;
      showBox(cars > 1);
      if (cars > 1) setPosition(race.position);
      setField(cars > 1 ? `of ${cars}` : "");
      setLap(String(race.lap));
      setLapOf(race.laps === null ? "" : `/${race.laps}`);
      setTime(formatTime(race.lapTime));
      setLast(formatTime(race.lastLap));
      setBest(formatTime(race.bestLap));
      showDelta(race.delta !== null);
      if (race.delta !== null) {
        setDelta(formatDelta(race.delta, 2));
        setSlower(race.delta > 0);
      }
    },
  };
}

/** Somebody is home in a race between people, and the rest have a minute to get there. */
function lastCallPanel() {
  const clock = h("b", { class: "clock" });
  const home = h("span", { class: "task" });
  const el = h("div", { class: "objective last-call" }, h("div", { class: "objective-row" }, clock, h("div", { class: "objective-text" }, home, h("span", { text: "Get to the finish" }))));
  const show = shownIf(el);
  const setClock = textOf(clock);
  const setHurry = classIf(clock, "hurry");
  const setHome = textOf(home);
  return {
    el,
    update(race: HudState["race"]): void {
      const left = race?.lastCall ?? null;
      show(left !== null);
      if (left === null) return;
      setClock(formatClock(left));
      setHurry(left <= HURRY);
      setHome(`${race?.standings.find((s) => s.finished)?.name ?? "Somebody"} is home`);
    },
  };
}

function getawayPanels() {
  const cash = h("b");
  const drops = h("span");
  const haul = h("div", { class: "haul-box" }, cash, drops);
  const stars = Array.from({ length: 5 }, () => svg("0 0 24 24", STAR));
  const police = h("span", { class: "police-count" });
  const heat = h("div", { class: "heat" }, h("div", { class: "stars", attrs: { role: "img" } }, ...stars), police);
  const clock = h("b", { class: "clock" });
  const task = h("span", { class: "task" });
  const distance = h("span", { class: "distance" });
  const fill = h("i");
  const busted = h("div", { class: "busted" }, h("span", { text: "Keep moving" }), h("div", { class: "busted-bar" }, fill));
  const objective = h("div", { class: "objective" }, h("div", { class: "objective-row" }, clock, h("div", { class: "objective-text" }, task, distance)), busted);

  const showAll = [haul, heat, objective].map(shownIf);
  const setCashText = textOf(cash);
  const setCash = cached((n: number) => {
    setCashText(formatCash(n));
    if (n > 0) play(cash, [{ transform: "scale(1.3)" }, { transform: "none" }], 380);
  });
  const setDrops = textOf(drops);
  const setHeat = cached((n: number) => {
    stars.forEach((star, i) => star.classList.toggle("on", i < n));
    heat.firstElementChild?.setAttribute("aria-label", `Wanted level ${n} of 5`);
  });
  const setPolice = textOf(police);
  const setClock = textOf(clock);
  const setHurry = classIf(clock, "hurry");
  const setTask = cached((carrying: boolean) => {
    task.textContent = carrying ? "Get to the safehouse" : "Pick up the crew";
    objective.classList.toggle("carrying", carrying);
    play(task, [{ transform: "translateX(2rem)", opacity: 0 }, { transform: "none", opacity: 1 }], 320);
  });
  const setDistance = textOf(distance);
  const showBusted = shownIf(busted);
  const setBusted = transformOf(fill);

  return {
    haul,
    heat,
    objective,
    update(getaway: HudState["getaway"]): void {
      for (const show of showAll) show(getaway !== null);
      if (!getaway) return;
      setCash(Math.round(getaway.cash));
      setDrops(getaway.deliveries === 1 ? "1 drop-off" : `${formatNumber(getaway.deliveries)} drop-offs`);
      setHeat(getaway.heat);
      setPolice(getaway.police === 0 ? "Nobody on you" : `${getaway.police} on you`);
      setClock(formatClock(getaway.timeLeft));
      setHurry(getaway.timeLeft <= HURRY);
      setTask(getaway.carrying);
      const { distance: left, behind } = getaway;
      setDistance(behind ? `${formatDistance(left)} behind you` : left < CIRCLE_IN_SIGHT ? "Stop in the circle" : formatDistance(left));
      showBusted(getaway.busted > 0.01);
      setBusted(`scaleX(${getaway.busted.toFixed(2)})`);
    },
  };
}
