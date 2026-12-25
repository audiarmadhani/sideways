import type { SessionConfig } from "../game/contracts";
import { DRIVERS, type Personality, STAND_IN } from "../sim/ai/personality";
import { carSpec } from "../sim/carSpecs";
import type { Level } from "../sim/level";
import type { RaceLineup } from "../sim/race/lineup";
import { rivalSetup } from "../sim/setups";
import { parseConfig } from "../ui/config";
import type { Grid, WireLook, WireSettings } from "./protocol";

export type Look = Pick<SessionConfig, "car" | "colour" | "setup">;

/** One place on the grid. */
export interface Seat {
  readonly slot: number;
  /** Who sits there. Null for the AI. */
  readonly id: number | null;
  readonly driver: Personality;
  readonly look: Look;
}

/** A race that is about to start. Seats are in the order of the cars in the simulation: this player first. */
export interface Ticket {
  readonly race: number;
  readonly me: number;
  readonly config: SessionConfig;
  readonly seats: readonly Seat[];
  /** Whose browser drives the AI cars. */
  readonly keeper: number | null;
}

/** Cars, paints and parts this version of the game doesn't have become ones it does have. */
export function lookOf(wire: WireLook): Look {
  const { car, colour, setup } = parseConfig(wire);
  return { car, colour, setup };
}

export function configOf(settings: WireSettings, look: Look): SessionConfig {
  const { weather, time, ...rest } = settings;
  const read = parseConfig({ ...rest, ...look, mode: "race", conditions: { weather, time } });
  // The test pad has no laps, so nobody can race there.
  return read.track === "testpad" ? { ...read, track: "coral" } : read;
}

export function ticketFor(grid: Grid, me: number): Ticket | null {
  const mine = grid.seats.find((s) => s.kind === "person" && s.id === me);
  if (!mine || mine.kind !== "person") return null;
  const config = configOf(grid.settings, lookOf(mine.look));
  const seats = grid.seats.flatMap((seat): Seat[] => {
    if (seat.kind === "person") {
      const look = lookOf(seat.look);
      return [{ slot: seat.slot, id: seat.id, look, driver: { ...STAND_IN, name: seat.name, colour: look.colour, car: look.car } }];
    }
    const driver = DRIVERS[seat.driver];
    return driver ? [{ slot: seat.slot, id: null, driver, look: { car: driver.car, colour: driver.colour, setup: lookOf({ car: driver.car, colour: driver.colour, setup: grid.rivalSetup }).setup } }] : [];
  });
  const isMine = (s: Seat) => s.id === me;
  return { race: grid.race, me, config, keeper: grid.keeper, seats: [...seats.filter(isMine), ...seats.filter((s) => !isMine(s))] };
}

/** Everyone uses the cars as their parts make them: sliders from the tuning panel stay at home. */
export function lineupFor({ seats, config }: Ticket, level: Level): RaceLineup {
  const { track } = level;
  if (!track) throw new Error("A race needs a track");
  return {
    entries: seats.map(({ slot, id, look }) => ({
      spec: carSpec(look.car),
      setup: id === null ? rivalSetup({ ...config, setup: look.setup }, track.def) : look.setup,
      pose: track.gridSlot(slot),
    })),
    drivers: seats.map((s) => s.driver),
  };
}
