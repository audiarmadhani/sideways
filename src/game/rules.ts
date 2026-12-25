import { createGetaway, type Marker, getawayEntries } from "../sim/getaway";
import { createPractice, createRace, createTrial, raceEntries } from "../sim/race";
import type { Car } from "../sim/car";
import { carSpec } from "../sim/carSpecs";
import type { Level } from "../sim/level";
import type { CarEntry, Simulation } from "../sim/simulation";
import type { Tuning } from "../sim/tuning";
import { lineupFor, type Ticket } from "../net/ticket";
import { type Line, Together } from "../net/together";
import type { ModeLogic, SessionConfig } from "./contracts";

const POLICE_WHITE = "#f5f7fa";
const NOBODY: readonly Car[] = [];

/** What the session does when the rules ask for a car to be mended. */
export interface Garage {
  mendALittle(car: Car): void;
  renew(car: Car): void;
}

export interface Rules {
  readonly entries: readonly CarEntry[];
  /** Paint for each entry. */
  readonly colours: readonly string[];
  /** Call once the simulation has been built from `entries`. */
  start(sim: Simulation, garage: Garage): Play;
}
export interface Play {
  readonly logic: ModeLogic;
  /** Where to stop next, in a getaway. */
  marker(): Marker | null;
  sirens(): readonly Car[];
  /** Set when some of the cars are driven in other browsers. */
  readonly together: Together | null;
}

/** A race with the people in the same room. */
export function rulesTogether(ticket: Ticket, level: Level, line: Line): Rules {
  const lineup = lineupFor(ticket, level);
  return {
    entries: lineup.entries,
    colours: lineup.drivers.map((d) => d.colour),
    start: (sim) => {
      const together = new Together(sim, ticket, lineup, line);
      return { logic: together, together, marker: () => null, sirens: () => NOBODY };
    },
  };
}

export function rulesFor(config: SessionConfig, level: Level, tuning: Tuning): Rules {
  const quiet = (logic: ModeLogic): Play => ({ logic, marker: () => null, sirens: () => NOBODY, together: null });
  const alone = { entries: [{ spec: carSpec(config.car), setup: config.setup, tuning }], colours: [config.colour] };
  switch (config.mode) {
    case "race": {
      const lineup = raceEntries(config, level, tuning);
      return { entries: lineup.entries, colours: lineup.drivers.map((d) => d.colour), start: (sim) => quiet(createRace(sim, config, lineup)) };
    }
    case "trial":
      return { ...alone, start: (sim) => quiet(createTrial(sim, config)) };
    case "practice":
      return { ...alone, start: (sim) => quiet(createPractice(sim, config)) };
    case "getaway": {
      const entries = getawayEntries(config, level, tuning);
      return {
        entries,
        colours: entries.map((_, i) => (i === 0 ? config.colour : POLICE_WHITE)),
        start: (sim, garage) => {
          const logic = createGetaway(sim, config, { onDelivery: () => garage.mendALittle(sim.player), onPoliceJoin: (car) => garage.renew(car) });
          return { logic, marker: () => logic.marker(), sirens: () => logic.sirens(), together: null };
        },
      };
    }
    default: {
      const unknown: never = config.mode;
      throw new Error(`Unknown mode ${String(unknown)}`);
    }
  }
}
