import { DIFFICULTIES, MODES, type Mode, type SessionConfig, type Settings } from "../game/contracts";
import { CAR_SPECS, type CarId, carSpec } from "../sim/carSpecs";
import { type CarSetup, PART_KINDS, type PartKind, PARTS, STOCK } from "../sim/parts";
import { readStored, writeStored } from "../sim/race/storage";
import { TIMES, WEATHERS } from "../sim/surfaces";
import { TRACKS } from "../sim/track/tracks";

const CONFIG_KEY = "sideways.config";
const SETTINGS_KEY = "sideways.settings";
const NAME_KEY = "sideways.name";

export const MAX_LAPS = 10;
export const MAX_RIVALS = 7;
export const QUALITIES = ["low", "medium", "high"] as const satisfies readonly Settings["quality"][];

export interface Paint {
  readonly name: string;
  readonly colour: string;
}

/** Offered on every car, next to the car's own colour. */
export const PAINTS: readonly Paint[] = [
  { name: "Cherry", colour: "#a8152b" },
  { name: "Bubblegum", colour: "#f08fac" },
  { name: "Plum", colour: "#6b3a86" },
  { name: "Sky", colour: "#7cc8ea" },
  { name: "Petrol", colour: "#0f6f7c" },
  { name: "Moss", colour: "#66752c" },
  { name: "Cocoa", colour: "#6e4329" },
  { name: "Soot", colour: "#24272d" },
];

export function paintsFor(car: CarId): readonly Paint[] {
  return [{ name: "Factory", colour: carSpec(car).colour }, ...PAINTS];
}

const TRACK_IDS = [...TRACKS.map((t) => t.id), "testpad"] as const;

export const DEFAULT_CONFIG: SessionConfig = {
  mode: "race",
  track: "coral",
  car: "pocket",
  colour: CAR_SPECS[0].colour,
  setup: STOCK,
  laps: 3,
  rivals: 5,
  difficulty: "easy",
  conditions: { weather: "clear", time: "day" },
  damage: true,
};

export const DEFAULT_SETTINGS: Settings = { volume: 0.7, shake: 0.6, quality: "high" };

export type ConfigOption = "laps" | "rivals" | "difficulty";

/** Whether an option does anything in this mode. */
export function applies(option: ConfigOption, mode: Mode): boolean {
  if (option === "difficulty") return mode === "race" || mode === "getaway";
  return mode === "race";
}

/** Changes the car, taking the new car's own colour along if the old one was in its own. */
export function withCar(config: SessionConfig, car: CarId): SessionConfig {
  const factory = config.colour === carSpec(config.car).colour;
  return { ...config, car, colour: factory ? carSpec(car).colour : config.colour, setup: loadSetup(car) };
}

/** Changes the mode. The test pad has no laps and no roads, so only practice can use it. */
export function withMode(config: SessionConfig, mode: Mode): SessionConfig {
  const track = mode !== "practice" && config.track === "testpad" ? DEFAULT_CONFIG.track : config.track;
  return { ...config, mode, track };
}

/** Reads untrusted JSON. Anything missing or invalid falls back to the default. */
export function parseConfig(data: unknown): SessionConfig {
  const saved = fields(data);
  const conditions = fields(saved.get("conditions"));
  const d = DEFAULT_CONFIG;
  const car = oneOf(CAR_SPECS.map((s) => s.id), saved.get("car"), d.car);
  const config: SessionConfig = {
    mode: oneOf(MODES, saved.get("mode"), d.mode),
    track: oneOf(TRACK_IDS, saved.get("track"), d.track),
    car,
    colour: oneOf(paintsFor(car).map((p) => p.colour), saved.get("colour"), carSpec(car).colour),
    setup: parseSetup(saved.get("setup")),
    laps: whole(saved.get("laps"), 1, MAX_LAPS, d.laps),
    rivals: whole(saved.get("rivals"), 0, MAX_RIVALS, d.rivals),
    difficulty: oneOf(DIFFICULTIES, saved.get("difficulty"), d.difficulty),
    conditions: {
      weather: oneOf(WEATHERS, conditions.get("weather"), d.conditions.weather),
      time: oneOf(TIMES, conditions.get("time"), d.conditions.time),
    },
    damage: flag(saved.get("damage"), d.damage),
  };
  return withMode(config, config.mode);
}

export function parseSettings(data: unknown): Settings {
  const saved = fields(data);
  return {
    volume: share(saved.get("volume"), DEFAULT_SETTINGS.volume),
    shake: share(saved.get("shake"), DEFAULT_SETTINGS.shake),
    quality: oneOf(QUALITIES, saved.get("quality"), DEFAULT_SETTINGS.quality),
  };
}

const setupKey = (car: CarId) => `sideways.setup.${car}`;

/** What the player last fitted to this car. */
export const loadSetup = (car: CarId): CarSetup => parseSetup(readStored(setupKey(car)));
export const saveSetup = (car: CarId, setup: CarSetup): void => writeStored(setupKey(car), setup);

export function parseSetup(data: unknown): CarSetup {
  const saved = fields(data);
  return {
    engine: oneOf(PARTS.engine.map((p) => p.id), saved.get("engine"), STOCK.engine),
    drivetrain: oneOf(PARTS.drivetrain.map((p) => p.id), saved.get("drivetrain"), STOCK.drivetrain),
    tyres: oneOf(PARTS.tyres.map((p) => p.id), saved.get("tyres"), STOCK.tyres),
    suspension: oneOf(PARTS.suspension.map((p) => p.id), saved.get("suspension"), STOCK.suspension),
    brakes: oneOf(PARTS.brakes.map((p) => p.id), saved.get("brakes"), STOCK.brakes),
    aero: oneOf(PARTS.aero.map((p) => p.id), saved.get("aero"), STOCK.aero),
    weight: oneOf(PARTS.weight.map((p) => p.id), saved.get("weight"), STOCK.weight),
  };
}

/** Swaps one part. An id that doesn't exist leaves the stock part. */
export function fit(setup: CarSetup, kind: PartKind, id: string | undefined): CarSetup {
  return parseSetup({ ...setup, [kind]: id });
}

export function sameSetup(a: CarSetup, b: CarSetup): boolean {
  return PART_KINDS.every((kind) => a[kind] === b[kind]);
}

/** How many parts are not the ones the car came with. */
export function partsFitted(setup: CarSetup): number {
  return PART_KINDS.filter((kind) => setup[kind] !== STOCK[kind]).length;
}

/** What the player calls themselves online. */
export function loadName(): string {
  const name = readStored(NAME_KEY);
  return typeof name === "string" ? name : "";
}
export const saveName = (name: string): void => writeStored(NAME_KEY, name);

/** The player's last choices. */
export const loadLastConfig = (): SessionConfig => parseConfig(readStored(CONFIG_KEY));
export const loadSettings = (): Settings => parseSettings(readStored(SETTINGS_KEY));
export const saveConfig = (config: SessionConfig): void => writeStored(CONFIG_KEY, config);
export const saveSettings = (settings: Settings): void => writeStored(SETTINGS_KEY, settings);

function fields(data: unknown): ReadonlyMap<string, unknown> {
  return new Map<string, unknown>(typeof data === "object" && data !== null ? Object.entries(data) : []);
}
function oneOf<T>(options: readonly T[], value: unknown, fallback: T): T {
  return options.find((o) => o === value) ?? fallback;
}
function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}
function whole(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}
function share(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}
