import type { Object3D, PerspectiveCamera, Vector3 } from "three";
import type { Car, CarInput } from "../sim/car";
import type { CarId } from "../sim/carSpecs";
import type { Level } from "../sim/level";
import type { CarSetup } from "../sim/parts";
import type { Impact } from "../sim/simulation";
import type { Conditions } from "../sim/surfaces";
import type { Pose } from "../sim/track/track";
import type { TrackId } from "../sim/track/tracks";
import type { OpenRoom, Phase } from "../net/protocol";
import type { Look } from "../net/ticket";

/* What the player picks ------------------------------------------------------------------------- */

export const MODES = ["race", "trial", "getaway", "practice"] as const;
export type Mode = (typeof MODES)[number];
export const DIFFICULTIES = ["easy", "medium", "hard", "expert"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface SessionConfig {
  readonly mode: Mode;
  /** The test pad only makes sense in practice mode. */
  readonly track: TrackId | "testpad";
  readonly car: CarId;
  readonly colour: string;
  /** Parts fitted to the car. */
  readonly setup: CarSetup;
  /** Race only. */
  readonly laps: number;
  /** Race only: number of AI cars, 0 to 7. */
  readonly rivals: number;
  readonly difficulty: Difficulty;
  readonly conditions: Conditions;
  readonly damage: boolean;
}

/* Damage ---------------------------------------------------------------------------------------- */

export const CAR_PARTS = ["frontBumper", "rearBumper", "bonnet", "spoiler", "leftDoor", "rightDoor"] as const;
export type CarPart = (typeof CAR_PARTS)[number];

export interface DamageState {
  /** 0 is new, 1 is wrecked. */
  readonly total: number;
  readonly zones: { readonly front: number; readonly rear: number; readonly left: number; readonly right: number };
  /** Parts that have been knocked off. */
  readonly lost: ReadonlySet<CarPart>;
  readonly wrecked: boolean;
}

/* Views: things that draw. All of them add themselves to the scene and remove themselves on dispose. */

export interface CarFrame {
  readonly car: Car;
  readonly dt: number;
  /** The player's own car. It shows through bridges and trees, and stands out a little more at night. */
  readonly player: boolean;
  readonly headlights: boolean;
  readonly siren: boolean;
  readonly damage: DamageState;
}

export interface CarView {
  /** Position and rotation are set by the caller each frame, already interpolated. */
  readonly root: Object3D;
  update(frame: CarFrame): void;
  /** Pushes the bodywork in. Point and push are in car space; strength is the speed lost, m/s. */
  dent(point: Vector3, push: Vector3, strength: number): void;
  /** Hides a part on the car and hands over a loose copy, centred on its own origin. */
  takePart(part: CarPart): Object3D | null;
  repair(): void;
  dispose(): void;
}

export interface ViewFrame {
  readonly dt: number;
  /** Seconds since the track was built. Keeps going from the menu into a session. */
  readonly time: number;
  /** Where the player's car is. */
  readonly focus: Vector3;
  readonly camera: PerspectiveCamera;
  readonly cars: readonly Car[];
}

export interface View {
  update(frame: ViewFrame): void;
  dispose(): void;
}

/* Heads-up display: plain data, so the UI never touches the simulation ---------------------------- */

export interface MapDot {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly colour: string;
  readonly role: "player" | "rival" | "ghost" | "police" | "target";
}

export interface Standing {
  /** The car's place in the line-up. Names are no use for telling drivers apart: a person can be called like an AI driver. */
  readonly id: number;
  readonly name: string;
  readonly colour: string;
  readonly player: boolean;
  /** Seconds behind the leader. Null before it is known. */
  readonly gap: number | null;
  readonly finished: boolean;
  /** Left the race. */
  readonly out: boolean;
}

export interface HudState {
  readonly mode: Mode;
  readonly speedKmh: number;
  /** 0 is reverse. */
  readonly gear: number;
  readonly rpm: number;
  /** Radians, signed. */
  readonly driftAngle: number;
  /** Points building up in the current slide. 0 when not sliding. */
  readonly driftCombo: number;
  readonly driftTotal: number;
  readonly airTime: number;
  /** Whole seconds left before the start, 0 for "go", null once racing. */
  readonly countdown: number | null;
  readonly wrongWay: boolean;
  /** So far off the road that driving on no longer counts. */
  readonly astray: boolean;
  readonly upsideDown: boolean;
  /** Null when damage is off. */
  readonly damage: DamageState | null;
  readonly dots: readonly MapDot[];
  /** Null when the mode has no laps. */
  readonly race: {
    readonly lap: number;
    /** Null in time trial, which goes on forever. */
    readonly laps: number | null;
    readonly position: number;
    readonly time: number;
    readonly lapTime: number;
    readonly lastLap: number | null;
    readonly bestLap: number | null;
    /** Seconds ahead (negative) or behind (positive) the ghost right now. */
    readonly delta: number | null;
    /** Racing other people: seconds until it ends for everyone, once somebody is home and we are not. */
    readonly lastCall: number | null;
    readonly standings: readonly Standing[];
  } | null;
  readonly getaway: {
    readonly cash: number;
    readonly deliveries: number;
    /** 1 to 5 stars, 0 while nobody is looking for the player. */
    readonly heat: number;
    /** 0 to 1. Arrested at 1. */
    readonly busted: number;
    readonly timeLeft: number;
    /** Metres to the current pickup or drop-off, along the road. */
    readonly distance: number;
    /** It takes a U-turn to get there. */
    readonly behind: boolean;
    readonly carrying: boolean;
    readonly police: number;
  } | null;
}

export type Results =
  | {
      readonly kind: "race";
      readonly position: number;
      readonly rows: readonly {
        readonly name: string;
        readonly colour: string;
        readonly player: boolean;
        readonly total: number;
        /** Still driving when the player finished, so `total` is a guess. */
        readonly estimated: boolean;
        readonly best: number | null;
        /** Never got home. */
        readonly out: boolean;
      }[];
      /** Seconds that people who are still driving have left, in a race between people. Null when there is no such wait. */
      readonly lastCall: number | null;
      /** Race between people: it has ended for everybody, and the results are final. */
      readonly over: boolean;
      /** The player's best lap here so far was in this race. */
      readonly newBest: boolean;
      readonly driftTotal: number;
    }
  | {
      readonly kind: "getaway";
      readonly reason: "busted" | "wrecked" | "time";
      readonly cash: number;
      readonly deliveries: number;
      readonly bestCash: number;
      readonly newBest: boolean;
      readonly driftTotal: number;
    };

/* Everything the game reacts to with sound or effects ---------------------------------------------- */

export type GameEvent =
  | { readonly kind: "impact"; readonly impact: Impact }
  | { readonly kind: "countdown"; readonly left: number }
  /** `last`: the race is run, and "finish" comes with it. */
  | { readonly kind: "lap"; readonly time: number; readonly best: boolean; readonly last: boolean }
  | { readonly kind: "finish"; readonly position: number }
  | { readonly kind: "partLost"; readonly car: Car; readonly part: CarPart }
  | { readonly kind: "wrecked"; readonly car: Car }
  | { readonly kind: "splash"; readonly car: Car }
  | { readonly kind: "landed"; readonly car: Car; readonly airTime: number }
  | { readonly kind: "driftBanked"; readonly points: number }
  | { readonly kind: "pickup" }
  | { readonly kind: "delivery"; readonly cash: number }
  | { readonly kind: "heat"; readonly level: number }
  | { readonly kind: "busted" }
  | { readonly kind: "timeUp" };

/* Game modes ------------------------------------------------------------------------------------- */

/**
 * The rules of one session. Built after the simulation, from cars the mode asked for.
 * Each physics step runs: inputs(), then the simulation, then afterStep().
 */
export interface ModeLogic {
  /** What every car does this step. The player's own input may be overruled, e.g. in the countdown. */
  inputs(player: CarInput): readonly CarInput[];
  /** Advances the rules by one physics step and reports what happened. */
  afterStep(dt: number): readonly GameEvent[];
  hud(): Pick<HudState, "countdown" | "wrongWay" | "astray" | "dots" | "race" | "getaway">;
  /** Where to put a car that is stuck, wrecked or in the sea. */
  rescuePose(car: Car): Pose;
  /** Ghost car to draw, if this mode has one. */
  ghost(): { readonly pose: Pose; readonly rotation: readonly [number, number, number, number] } | null;
  /** Set once the session is over. Drift points are the session's business: `driftTotal` is 0 here. */
  results(): Results | null;
  /** Saves anything worth keeping, such as a best lap. */
  dispose(): void;
}

/* User interface ---------------------------------------------------------------------------------- */

export interface Settings {
  /** 0 to 1 */
  readonly volume: number;
  /** 0 to 1 */
  readonly shake: number;
  readonly quality: "low" | "medium" | "high";
}

/** Best results so far, shown in the menu. Keys are track ids. */
export interface Records {
  readonly bestLap: Readonly<Record<string, number>>;
  readonly bestCash: Readonly<Record<string, number>>;
}

/** Somebody's name over their car. */
export interface NameTag {
  readonly name: string;
  readonly colour: string;
  /** They are not looking at the game. */
  readonly away: boolean;
  /** 0 to 1 from the top left of the screen. */
  readonly x: number;
  readonly y: number;
}

/** The page where a room is made or picked. */
export interface OnlineHandlers {
  onCreate(name: string): void;
  onJoin(name: string, code: string): void;
  onBack(): void;
}
export interface OnlineView {
  setRooms(rooms: readonly OpenRoom[]): void;
  /** Something went wrong, or null. */
  setProblem(text: string | null): void;
  setBusy(busy: boolean): void;
}

/** The room before and after a race. */
export interface LobbyHandlers {
  onSettings(settings: RoomSettings): void;
  onLook(look: Look): void;
  onStart(): void;
  onRemove(id: number): void;
  onLeave(): void;
}
export type RoomSettings = Omit<SessionConfig, "mode" | keyof Look> & { readonly open: boolean };
export interface LobbyView {
  update(room: LobbyState): void;
}
export interface LobbyState {
  readonly code: string;
  readonly link: string;
  readonly host: boolean;
  readonly phase: Phase;
  readonly settings: RoomSettings;
  readonly players: readonly { readonly id: number; readonly name: string; readonly look: Look; readonly me: boolean; readonly host: boolean; readonly racing: boolean; readonly away: boolean }[];
}

export interface UiHandlers {
  onOnline(): void;
  onStart(config: SessionConfig): void;
  /** A choice changed in the menu, so the 3D scene behind it can follow. */
  onPreview(config: SessionConfig): void;
  onPause(): void;
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
  onSettings(settings: Settings): void;
  /** The cursor moved or something was picked, for sounds. */
  onSound(sound: UiSound): void;
}
export type UiSound = "move" | "select" | "back";

export interface Ui {
  showMenu(initial: SessionConfig, settings: Settings, records: Records): void;
  /** Hides the menus and shows the dashboard. */
  showDriving(config: SessionConfig, level: Level): void;
  /** With `online` the race goes on behind it. */
  showPause(online: boolean): void;
  /** With `onRoom` the only way on is back to the room. */
  showResults(results: Results, config: SessionConfig, onRoom?: () => void): void;
  /** Others have come home while the results were up. */
  updateResults(results: Results): void;
  showOnline(start: { readonly name: string; readonly code: string; readonly problem: string | null }, handlers: OnlineHandlers): OnlineView;
  showLobby(look: Look, room: LobbyState, handlers: LobbyHandlers): LobbyView;
  updateTags(tags: readonly NameTag[]): void;
  updateHud(state: HudState): void;
  /** A short message over the action, such as "BEST LAP". */
  toast(text: string, tone: "good" | "bad" | "plain"): void;
  setLoading(visible: boolean, text?: string): void;
}

/* Sound ------------------------------------------------------------------------------------------- */

export interface AudioFrame {
  readonly dt: number;
  readonly camera: PerspectiveCamera;
  readonly player: Car;
  readonly cars: readonly Car[];
  /** Cars with their siren on. */
  readonly sirens: readonly Car[];
  readonly throttle: number;
}

export interface GameAudio {
  /** Browsers only allow sound after a click or key press. Safe to call repeatedly. */
  unlock(): void;
  setVolume(volume: number): void;
  startSession(level: Level, conditions: Conditions): void;
  stopSession(): void;
  setPaused(paused: boolean): void;
  update(frame: AudioFrame): void;
  event(event: GameEvent): void;
  ui(sound: UiSound): void;
}
