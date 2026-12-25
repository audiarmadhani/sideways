import type { LobbyHandlers, LobbyState, LobbyView, OnlineHandlers, OnlineView, RoomSettings, SessionConfig } from "../game/contracts";
import { DIFFICULTIES } from "../game/contracts";
import { CODE, LONGEST_NAME, MAX_CARS } from "../net/protocol";
import type { Look } from "../net/ticket";
import { carSpec } from "../sim/carSpecs";
import { TIMES, WEATHERS } from "../sim/surfaces";
import { CARS, TRACK_CARDS, trackName } from "./catalogue";
import { MAX_LAPS, partsFitted, withCar } from "./config";
import { h, shownIf, textOf } from "./dom";
import type { GarageHost } from "./garage";
import { DIFFICULTY_NAMES, TIME_NAMES, WEATHER_NAMES } from "./menu";
import type { Stop } from "./nav";
import { type Page, slab } from "./page";
import { action, arrow, cycler, type Option } from "./widgets";
import { wordmark } from "./wordmark";

/** A text box the cursor can stop at. Enter does what the button next to it does. */
function field(label: string, value: string, longest: number, onEnter: () => void): Stop & { readonly input: HTMLInputElement } {
  const input = h("input", { class: "field", attrs: { type: "text", "aria-label": label, maxlength: String(longest), autocomplete: "off", spellcheck: "false" } });
  input.value = value;
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    // Or the button that gets the cursor next would be pressed by the same key.
    e.preventDefault();
    e.stopPropagation();
    onEnter();
  });
  return { el: input, input, focus: () => input.focus(), press: () => input.focus() };
}

export function createOnline(start: { readonly name: string; readonly code: string; readonly problem: string | null }, handlers: OnlineHandlers): Page & OnlineView {
  const needsName = () => {
    if (name.input.value.trim()) return false;
    setProblem("Type a name first, so the others know who hit them.");
    name.focus();
    return true;
  };
  const make = () => {
    if (!needsName()) handlers.onCreate(name.input.value.trim());
  };
  const join = (wanted: string) => {
    const typed = wanted.trim().toUpperCase();
    if (needsName()) return;
    if (CODE.test(typed)) return handlers.onJoin(name.input.value.trim(), typed);
    setProblem("A room code has four letters or digits.");
    code.focus();
  };
  const joinTyped = () => join(code.input.value);

  const name = field("Your name", start.name, LONGEST_NAME, () => (code.input.value ? joinTyped() : make()));
  const code = field("Room code", start.code, 4, joinTyped);
  code.input.classList.add("code");
  // Someone with a link came for that room, not to make one.
  const invited = start.code !== "";
  const create = invited ? action("Make my own room", "item", make) : action("Make a room", "start", make, h("span", { text: "Make a room" }), arrow("right"));
  const enter = invited ? action("Join the room", "start", joinTyped, h("span", { text: "Join the room" }), arrow("right")) : action("Join", "side-button", joinTyped);
  const back = action("Back", "item", handlers.onBack);
  const problem = h("p", { class: "problem", attrs: { role: "alert" } });
  const setText = textOf(problem);
  const setProblem = (text: string | null) => setText(text ?? "");
  setProblem(start.problem);

  const list = h("div", { class: "rooms" });
  const none = h("p", { class: "quiet", text: "Looking for open rooms…" });
  let rooms: Stop[] = [];
  let shown = "";
  const el = h(
    "div", { class: "page" },
    slab(
      "wide-slab online", wordmark(),
      h("div", {}, h("h2", { class: "headline", text: "Race online" }), h("p", { class: "lead", text: invited ? "Say who you are and join the room." : "Make a room and send your friends the link, or drop into an open one." })),
      h("label", { class: "form-row" }, h("span", { text: "Your name" }), name.el),
      h("div", { class: "go" }, invited ? enter.el : create.el),
      h("div", { class: "form-row" }, h("span", { text: invited ? "Room code" : "Got a code?" }), code.el, invited ? "" : enter.el),
      problem,
      h("div", {}, h("h3", { class: "small-head", text: "Open rooms" }), none, list),
      h("div", { class: "items" }, invited ? create.el : "", back.el),
    ),
  );
  return {
    el,
    screen: {
      get stops() {
        return invited ? [name, enter, code, ...rooms, create, back] : [name, create, code, enter, ...rooms, back];
      },
      first: start.name ? (start.code ? enter : create) : name,
      back: handlers.onBack,
    },
    setProblem,
    setBusy(busy) {
      for (const stop of [create, enter]) stop.el.toggleAttribute("disabled", busy);
      if (busy) setProblem(null);
    },
    setRooms(open) {
      // Left alone when nothing changed, so the cursor stays where it is.
      const text = JSON.stringify(open);
      if (text === shown) return;
      shown = text;
      rooms = open.map((room) => {
        const full = room.players >= MAX_CARS;
        const track = TRACK_CARDS.find((t) => t.id === room.track)?.name ?? "Unknown track";
        const stop = action(
          `Join ${room.host} on ${track}`, "room", () => join(room.code),
          h("b", { text: room.host }), h("span", { text: `${track}, ${room.laps} ${room.laps === 1 ? "lap" : "laps"}` }),
          h("span", { text: full ? "Full" : room.racing ? "Racing now" : "Waiting" }), h("span", { class: "count", text: `${room.players}/${MAX_CARS}` }),
        );
        stop.el.toggleAttribute("disabled", full);
        return stop;
      });
      list.replaceChildren(...rooms.map((r) => r.el));
      none.hidden = open.length > 0;
      none.textContent = "None right now. Make one, then let anyone join.";
    },
  };
}

export interface LobbyPages {
  onSettingsPage(from: Stop): void;
  onGarage(from: Stop, host: GarageHost): void;
}

export function createLobby(first: Look, state: LobbyState, handlers: LobbyHandlers, pages: LobbyPages): Page & LobbyView {
  let look = first;
  let room = state;
  let settings = state.settings;

  const numbers = (from: number, to: number): Option<number>[] => Array.from({ length: to - from + 1 }, (_, i) => ({ value: from + i, label: from + i === 0 ? "None" : String(from + i) }));
  const named = <T extends string>(values: readonly T[], names: Readonly<Record<T, string>>): Option<T>[] => values.map((value) => ({ value, label: names[value] }));
  const change = (part: Partial<RoomSettings>) => {
    settings = { ...settings, ...part };
    handlers.onSettings(settings);
    setTrack(TRACK_CARDS.find((t) => t.id === settings.track)?.blurb ?? "");
  };
  const weatherAnd = (part: Partial<RoomSettings["conditions"]>) => change({ conditions: { ...settings.conditions, ...part } });
  const track = cycler("Track", TRACK_CARDS.filter((t) => t.id !== "testpad").map((t) => ({ value: t.id, label: t.name })), true, (id) => change({ track: id }));
  const laps = cycler("Laps", numbers(1, MAX_LAPS), false, (n) => change({ laps: n }));
  const weather = cycler("Weather", named(WEATHERS, WEATHER_NAMES), true, (w) => weatherAnd({ weather: w }));
  const time = cycler("Time of day", named(TIMES, TIME_NAMES), true, (t) => weatherAnd({ time: t }));
  const rivals = cycler("AI rivals", numbers(0, MAX_CARS - 1), false, (n) => change({ rivals: n }));
  const difficulty = cycler("Difficulty", named(DIFFICULTIES, DIFFICULTY_NAMES), false, (d) => change({ difficulty: d }));
  const damage = cycler("Damage", [{ value: false, label: "Off" }, { value: true, label: "On" }], true, (on) => change({ damage: on }));
  const open = cycler("Who can join", [{ value: false, label: "Friends" }, { value: true, label: "Anyone" }], true, (on) => change({ open: on }));
  const choices = [track, laps, weather, time, rivals, difficulty, damage, open];
  const options = h("div", { class: "options" }, ...choices.map((c) => c.el));
  const trackLine = h("p", { class: "track-line" });
  const setTrack = textOf(trackLine);
  const draw = () => {
    track.set(settings.track);
    laps.set(settings.laps);
    weather.set(settings.conditions.weather);
    time.set(settings.conditions.time);
    rivals.set(settings.rivals);
    difficulty.set(settings.difficulty);
    damage.set(settings.damage);
    open.set(settings.open);
    setTrack(TRACK_CARDS.find((t) => t.id === settings.track)?.blurb ?? "");
  };

  const copyText = h("span", { text: "Copy link" });
  const copy = action("Copy link", "side-button copy", () => {
    navigator.clipboard.writeText(room.link).then(
      () => { copyText.textContent = "Copied"; },
      () => { copyText.textContent = room.link; },
    );
    setTimeout(() => { copyText.textContent = "Copy link"; }, 2500);
  }, copyText);

  const people = h("ol", { class: "people" });
  let removes: Stop[] = [];
  let peopleShown = "";
  const status = h("p", { class: "lead status", attrs: { role: "status" } });
  const setStatus = textOf(status);
  const go = action("Start race", "start", handlers.onStart, h("span", { text: "Start race" }), arrow("right"));
  const showGo = shownIf(go.el);
  const settingsButton = action("Settings", "side-button", () => pages.onSettingsPage(settingsButton));
  const leave = action("Leave", "side-button", handlers.onLeave);

  const wear = (next: Look) => {
    look = next;
    drawCar();
    handlers.onLook(look);
  };
  const asConfig = (): SessionConfig => ({ ...settings, ...look, mode: "race" });
  const lookIn = ({ car: id, colour, setup }: SessionConfig): Look => ({ car: id, colour, setup });
  const car = cycler("Car", CARS.map((c) => ({ value: c.id, label: c.name })), true, (id) => wear(lookIn(withCar(asConfig(), id))));
  const stepCar = (by: -1 | 1) => void car.side?.(by);
  const openGarage = () => pages.onGarage(garage, { config: asConfig, change: (c) => wear(lookIn(c)), stepCar });
  const garage = action("Garage", "side-button", openGarage);
  const carLine = h("p", { class: "car-line" });
  const setCarLine = textOf(carLine);
  const fitted = h("p", { class: "fitted" });
  const setFitted = textOf(fitted);
  const drawCar = () => {
    car.set(look.car);
    setCarLine(carSpec(look.car).blurb);
    const parts = partsFitted(look.setup);
    setFitted(parts === 0 ? "All stock" : parts === 1 ? "1 part changed" : `${parts} parts changed`);
  };

  const update = (next: LobbyState) => {
    // The host's own choices are already on show, and an echo of an older one would undo them.
    if (!next.host || !room.host) settings = next.settings;
    room = next;
    draw();
    options.inert = !room.host;
    options.classList.toggle("fixed", !room.host);
    showGo(room.host);
    go.el.toggleAttribute("disabled", room.phase !== "lobby");
    const host = room.players.find((p) => p.host);
    setStatus(
      room.phase !== "lobby" ? "They are racing. You join in when it's over."
      : !room.host ? `Waiting for ${host?.name ?? "the host"} to start.`
      : room.players.length === 1 ? "Just you so far. Send someone the link."
      : `${room.players.length} drivers here. Start when you like.`,
    );
    const text = JSON.stringify([room.players, room.host]);
    if (text === peopleShown) return;
    peopleShown = text;
    removes = [];
    people.replaceChildren(...room.players.map((p) => {
      const notes = [p.me ? "You" : "", p.host ? "Host" : "", p.racing ? "Racing" : "", p.away ? "Away" : ""].filter(Boolean).join(", ");
      const row = h("li", {}, h("i", { class: "chip", attrs: { style: `background:${p.look.colour}` } }), h("b", { text: p.name }), h("span", { text: carSpec(p.look.car).name }), h("span", { class: "note", text: notes }));
      if (room.host && !p.me) {
        const remove = action(`Remove ${p.name}`, "remove", () => handlers.onRemove(p.id), h("span", { text: "Remove" }));
        removes.push(remove);
        row.append(remove.el);
      }
      return row;
    }));
  };
  drawCar();
  update(state);

  const el = h(
    "div", { class: "page menu" },
    slab(
      "menu-slab lobby", h("div", { class: "lobby-head" }, wordmark(), h("div", { class: "room-code" }, h("span", { text: "Room" }), h("b", { text: state.code })), copy.el),
      status,
      people,
      h("div", { class: "block" }, options, trackLine),
      h("div", { class: "go" }, go.el, h("div", { class: "go-side" }, settingsButton.el, leave.el)),
    ),
    h("section", { class: "car-plate lobby-car", attrs: { "aria-label": "Car" } }, h("div", { class: "options" }, car.el), h("div", { class: "garage-row" }, garage.el, fitted), carLine),
  );
  return {
    el,
    update,
    screen: {
      get stops() {
        return [copy, ...removes, ...(room.host ? choices : []), ...(room.host ? [go] : []), settingsButton, leave, car, garage];
      },
      first: state.host ? (state.players.length === 1 ? copy : go) : car,
      back: handlers.onLeave,
      shoulder: stepCar,
      garage: openGarage,
    },
  };
}

/** For the message over the loading screen. */
export const waitingText = (track: SessionConfig["track"]) => `${trackName(track)}. Waiting for the others`;
