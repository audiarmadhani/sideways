/**
 * What the game and the race server say to each other. Both use this file, so it must not import
 * anything that needs a browser or the physics engine.
 *
 * Players can be strangers. Everything that arrives goes through a `read` function here first, on
 * the server and again in the game.
 */

/** Raise this when messages or the way cars are driven change. */
export const PROTOCOL = 2;
export const MAX_CARS = 8;
export const LONGEST_NAME = 14;
/** Seconds between everybody being ready and the lights going out. */
export const START_DELAY = 4;
/** How long the others get once the first person is home, seconds. */
export const LAST_CALL = 60;
/** A window that people can see says "still here" at least every 25 seconds. Quiet for longer than this, and its connection is dead, ms. */
export const VISIBLE_SILENT = 60_000;
/** Browsers let a hidden window speak up only once a minute, ms. */
export const HIDDEN_SILENT = 150_000;
export const CODE = /^[A-HJ-NP-Z2-9]{4}$/;
/** Longest message anyone may send, characters. */
export const LONGEST_MESSAGE = 6000;

const PARTS = ["engine", "drivetrain", "tyres", "suspension", "brakes", "aero", "weight"] as const;
const DRIVERS_KNOWN = 64;

export interface WireLook {
  readonly car: string;
  readonly colour: string;
  readonly setup: Readonly<Record<string, string>>;
}

export interface WireSettings {
  readonly track: string;
  readonly laps: number;
  readonly rivals: number;
  readonly difficulty: string;
  readonly weather: string;
  readonly time: string;
  readonly damage: boolean;
  /** Listed for everyone to join, not only for people with the link. */
  readonly open: boolean;
}

/** How one car was moving at one moment. */
export interface Motion {
  readonly slot: number;
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number, number];
  readonly velocity: readonly [number, number, number];
  readonly spin: readonly [number, number, number];
  readonly throttle: number;
  readonly brake: number;
  readonly steer: number;
  readonly handbrake: boolean;
  /** Metres since the start line. */
  readonly distance: number;
}

export interface Wear {
  readonly slot: number;
  readonly total: number;
  /** Front, rear, left, right. */
  readonly zones: readonly [number, number, number, number];
  /** One bit for each part knocked off. */
  readonly lost: number;
  readonly wrecked: boolean;
}

export type ClientMessage =
  | { readonly kind: "hello"; readonly version: string; readonly token: string; readonly name: string; readonly look: WireLook; readonly visible: boolean }
  | { readonly kind: "look"; readonly name: string; readonly look: WireLook }
  | { readonly kind: "settings"; readonly settings: WireSettings }
  | { readonly kind: "start"; readonly drivers: readonly number[] }
  | { readonly kind: "loaded"; readonly race: number }
  /** `time` is seconds since the lights went out. Cars are packed with `pack`. */
  | { readonly kind: "move"; readonly race: number; readonly time: number; readonly cars: readonly Motion[] }
  | { readonly kind: "wear"; readonly race: number; readonly wear: Wear }
  /** The best lap of a car that isn't home yet, for the results if it never gets there. */
  | { readonly kind: "lap"; readonly race: number; readonly slot: number; readonly best: number }
  | { readonly kind: "finish"; readonly race: number; readonly slot: number; readonly total: number; readonly best: number }
  | { readonly kind: "visible"; readonly on: boolean }
  /** Out of the race, still in the room. Pages of protocol 1 don't say which race, and mean the one that is on. */
  | { readonly kind: "quit"; readonly race: number | null }
  | { readonly kind: "kick"; readonly id: number }
  | { readonly kind: "ping"; readonly sent: number };

export interface WirePlayer {
  readonly id: number;
  readonly name: string;
  readonly look: WireLook;
  readonly visible: boolean;
  readonly racing: boolean;
}

export type Phase = "lobby" | "loading" | "racing";

export interface RoomState {
  readonly code: string;
  readonly phase: Phase;
  readonly host: number;
  readonly settings: WireSettings;
  readonly players: readonly WirePlayer[];
}

export type WireSeat =
  | { readonly slot: number; readonly kind: "person"; readonly id: number; readonly name: string; readonly look: WireLook }
  | { readonly slot: number; readonly kind: "ai"; readonly driver: number };

export interface Grid {
  readonly race: number;
  readonly settings: WireSettings;
  readonly seats: readonly WireSeat[];
  /** The rivals get the same parts as the host. */
  readonly rivalSetup: Readonly<Record<string, string>>;
  /** Whose browser drives the AI cars. */
  readonly keeper: number | null;
}

/** How far a car had come when the race ended. */
export interface EndRow {
  readonly slot: number;
  /** Null for a car that didn't finish. */
  readonly total: number | null;
  readonly best: number | null;
  readonly distance: number;
}

export type ServerMessage =
  | { readonly kind: "welcome"; readonly id: number }
  | { readonly kind: "room"; readonly room: RoomState }
  | { readonly kind: "grid"; readonly grid: Grid }
  /** `at` is on the server's clock, in milliseconds. */
  | { readonly kind: "go"; readonly race: number; readonly at: number }
  | { readonly kind: "move"; readonly race: number; readonly time: number; readonly cars: readonly (readonly number[])[] }
  | { readonly kind: "wear"; readonly race: number; readonly wear: Wear }
  | { readonly kind: "finish"; readonly race: number; readonly slot: number; readonly total: number; readonly best: number }
  | { readonly kind: "keeper"; readonly race: number; readonly id: number | null }
  | { readonly kind: "gone"; readonly race: number; readonly slot: number }
  | { readonly kind: "away"; readonly race: number; readonly slot: number; readonly on: boolean }
  /** Somebody is home. The race ends at `at`, on the server's clock in milliseconds, whoever is still driving. */
  | { readonly kind: "last"; readonly race: number; readonly at: number }
  /** `time` is seconds since the lights went out. Everyone shows these results. */
  | { readonly kind: "over"; readonly race: number; readonly time: number; readonly rows: readonly EndRow[] }
  | { readonly kind: "pong"; readonly sent: number; readonly now: number };

/** Why the server closed the connection. These are WebSocket close codes. */
export const CLOSED = { missing: 4001, full: 4002, version: 4003, kicked: 4004, replaced: 4005, rude: 4006, lost: 4007 } as const;
export type ClosedReason = keyof typeof CLOSED;
export function reasonOf(code: number): ClosedReason {
  const known = (Object.keys(CLOSED) as (keyof typeof CLOSED)[]).find((name) => CLOSED[name] === code);
  return known ?? "lost";
}

/** One line in the list of open rooms. */
export interface OpenRoom {
  readonly code: string;
  readonly host: string;
  readonly players: number;
  readonly track: string;
  readonly laps: number;
  readonly racing: boolean;
}

/* Cars on the move ------------------------------------------------------------------------------- */

const round = (v: number, digits: number) => Number(v.toFixed(digits));

export function pack(m: Motion): number[] {
  return [
    m.slot, ...m.position.map((v) => round(v, 3)), ...m.rotation.map((v) => round(v, 4)), ...m.velocity.map((v) => round(v, 3)), ...m.spin.map((v) => round(v, 3)),
    round(m.throttle, 2), round(m.brake, 2), round(m.steer, 2), m.handbrake ? 1 : 0, round(m.distance, 2),
  ];
}

/** Nothing in the game is further out, faster or spinning harder than this. */
const FURTHEST = 3000;
const FASTEST = 160;
const DIZZIEST = 80;

export function readMotion(data: unknown): Motion | null {
  if (!Array.isArray(data) || data.length !== 19 || !data.every((v): v is number => typeof v === "number" && Number.isFinite(v))) return null;
  const [slot = 0, x = 0, y = 0, z = 0, qx = 0, qy = 0, qz = 0, qw = 0, vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0, throttle = 0, brake = 0, steer = 0, hand = 0, distance = 0] = data;
  const size = Math.hypot(qx, qy, qz, qw);
  const sane = isSlot(slot) && Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < FURTHEST && Math.abs(size - 1) < 0.05
    && Math.hypot(vx, vy, vz) < FASTEST && Math.hypot(wx, wy, wz) < DIZZIEST && Math.abs(distance) < 100_000;
  if (!sane) return null;
  return {
    slot, position: [x, y, z], rotation: [qx / size, qy / size, qz / size, qw / size], velocity: [vx, vy, vz], spin: [wx, wy, wz],
    throttle: within(throttle, 0, 1), brake: within(brake, 0, 1), steer: within(steer, -1, 1), handbrake: hand > 0.5, distance,
  };
}

/* Reading what others send ------------------------------------------------------------------------ */

type Fields = Readonly<Record<string, unknown>>;
const isFields = (data: unknown): data is Fields => typeof data === "object" && data !== null && !Array.isArray(data);
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isSlot = (v: unknown): v is number => isNumber(v) && Number.isInteger(v) && v >= 0 && v < MAX_CARS;
const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const share = (v: unknown) => (isNumber(v) ? within(v, 0, 1) : 0);
const isId = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9-]{1,40}$/.test(v);
const whole = (v: unknown, lo: number, hi: number, otherwise: number) => (isNumber(v) ? Math.round(within(v, lo, hi)) : otherwise);

function parse(text: unknown): Fields | null {
  if (typeof text !== "string" || text.length > LONGEST_MESSAGE) return null;
  try {
    const data: unknown = JSON.parse(text);
    return isFields(data) ? data : null;
  } catch {
    return null;
  }
}

/** Letters and digits of any language with their vowel signs and accents, single spaces, and a little punctuation. */
export function tidyName(name: unknown): string {
  if (typeof name !== "string") return "";
  const kept = name.normalize("NFKC")
    // NFKC takes the Thai and Lao "am" apart, and fonts then put its ring in the wrong place.
    .replace(/\u0e4d\u0e32/g, "\u0e33").replace(/\u0ecd\u0eb2/g, "\u0eb3")
    .replace(/\p{Default_Ignorable_Code_Point}|[^\p{L}\p{N}\p{Mn}\p{Mc} '_.-]/gu, "")
    // No writing needs more than three on one letter, and none can stand without a letter.
    .replace(/(\p{M}{3})\p{M}+/gu, "$1").replace(/(^|[ '_.-])\p{M}+/gu, "$1")
    .replace(/\s+/g, " ").trim();
  let short = "";
  // Whole letters only: one that loses its sign is another letter. Only the server gets here: the game also runs in browsers without a Segmenter.
  for (const { segment } of new Intl.Segmenter().segment(kept)) {
    if ([...short, ...segment].length > LONGEST_NAME) break;
    short += segment;
  }
  return short.trim();
}

export function readLook(data: unknown): WireLook | null {
  if (!isFields(data) || !isId(data["car"]) || typeof data["colour"] !== "string" || !/^#[0-9a-f]{6}$/i.test(data["colour"])) return null;
  const setup = data["setup"];
  return { car: data["car"], colour: data["colour"].toLowerCase(), setup: readSetup(setup) };
}

function readSetup(data: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (isFields(data)) for (const kind of PARTS) {
    const part = data[kind];
    if (isId(part)) out[kind] = part;
  }
  return out;
}

export function readSettings(data: unknown): WireSettings | null {
  if (!isFields(data)) return null;
  const { track, difficulty, weather, time } = data;
  if (!isId(track) || !isId(difficulty) || !isId(weather) || !isId(time)) return null;
  return {
    track, difficulty, weather, time,
    laps: whole(data["laps"], 1, 10, 3), rivals: whole(data["rivals"], 0, MAX_CARS - 1, 0),
    damage: data["damage"] !== false, open: data["open"] === true,
  };
}

function readWear(data: unknown): Wear | null {
  if (!isFields(data) || !isSlot(data["slot"]) || !Array.isArray(data["zones"])) return null;
  const [front, rear, left, right]: unknown[] = data["zones"];
  return {
    slot: data["slot"], total: share(data["total"]), zones: [share(front), share(rear), share(left), share(right)],
    lost: whole(data["lost"], 0, 63, 0), wrecked: data["wrecked"] === true,
  };
}

export function readClientMessage(text: unknown): ClientMessage | null {
  const data = parse(text);
  if (!data) return null;
  const { kind, race } = data;
  switch (kind) {
    case "hello": {
      const look = readLook(data["look"]);
      if (!look || !isId(data["token"]) || typeof data["version"] !== "string") return null;
      return { kind, version: data["version"].slice(0, 40), token: data["token"], name: tidyName(data["name"]), look, visible: data["visible"] !== false };
    }
    case "look": {
      const look = readLook(data["look"]);
      return look && { kind, name: tidyName(data["name"]), look };
    }
    case "settings": {
      const settings = readSettings(data["settings"]);
      return settings && { kind, settings };
    }
    case "start": {
      const drivers: unknown = data["drivers"];
      if (!Array.isArray(drivers)) return null;
      const known = drivers.filter((d): d is number => isNumber(d) && Number.isInteger(d) && d >= 0 && d < DRIVERS_KNOWN);
      return { kind, drivers: [...new Set(known)].slice(0, MAX_CARS) };
    }
    case "loaded":
      return isNumber(race) ? { kind, race } : null;
    case "quit":
      return { kind, race: isNumber(race) ? race : null };
    case "move": {
      const { time, cars } = data;
      if (!isNumber(race) || !isNumber(time) || !Array.isArray(cars) || cars.length > MAX_CARS) return null;
      const motions = cars.map(readMotion);
      return motions.every((m) => m !== null) ? { kind, race, time, cars: motions } : null;
    }
    case "wear": {
      const wear = readWear(data["wear"]);
      return wear && isNumber(race) ? { kind, race, wear } : null;
    }
    case "lap": {
      const { slot, best } = data;
      return isNumber(race) && isSlot(slot) && isNumber(best) && best > 0 ? { kind, race, slot, best } : null;
    }
    case "finish": {
      const { slot, total, best } = data;
      return isNumber(race) && isSlot(slot) && isNumber(total) && isNumber(best) ? { kind, race, slot, total, best } : null;
    }
    case "visible":
      return { kind, on: data["on"] === true };
    case "kick":
      return isNumber(data["id"]) ? { kind, id: data["id"] } : null;
    case "ping":
      return isNumber(data["sent"]) ? { kind, sent: data["sent"] } : null;
    default:
      return null;
  }
}

/** `move` as it goes over the wire, with every car packed into a row of numbers. */
export function writeMove(race: number, time: number, cars: readonly Motion[]): string {
  return JSON.stringify({ kind: "move", race, time: round(time, 4), cars: cars.map(pack) });
}
