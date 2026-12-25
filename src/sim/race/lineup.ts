import type { SessionConfig } from "../../game/contracts";
import { DRIVERS, type Personality, STAND_IN } from "../ai/personality";
import { type CarSpec, carSpec, tuningFor } from "../carSpecs";
import type { Level } from "../level";
import { seeded } from "../random";
import { rivalSetup } from "../setups";
import type { CarEntry } from "../simulation";
import type { TrackDef } from "../track/definition";
import type { Tuning } from "../tuning";

/** Everyone on the grid. `entries[i]`, `drivers[i]` and later `sim.cars[i]` belong together; 0 is the player. */
export interface RaceLineup {
  readonly entries: readonly CarEntry[];
  /** Name and paint colour for each car, and how the AI drives it. */
  readonly drivers: readonly Personality[];
}

/** Puts the player at the back of the grid behind `config.rivals` AI drivers. */
export function raceEntries(config: SessionConfig, level: Level, playerTuning: Tuning): RaceLineup {
  const { track } = level;
  if (!track) throw new Error("A race needs a track");
  const rivals = fieldFor(level.id, track.def.style, carSpec(config.car))
    .filter((d) => !alike(d.colour, config.colour))
    .slice(0, config.rivals);
  const setup = rivalSetup(config, track.def);
  return {
    entries: [
      { spec: carSpec(config.car), setup: config.setup, tuning: playerTuning, pose: track.gridSlot(rivals.length) },
      ...rivals.map((d, slot): CarEntry => ({ spec: carSpec(d.car), setup, pose: track.gridSlot(slot) })),
    ],
    drivers: [{ ...STAND_IN, name: "You", colour: config.colour, car: config.car }, ...rivals],
  };
}

/** Who fills the empty places in a race between people, as places in `DRIVERS`, in the order they get a seat. Nobody who looks or is called like one of the people. */
export function rivalsFor(track: TrackDef, people: readonly { readonly name: string; readonly colour: string }[]): number[] {
  return fieldFor(track.id, track.style).filter((d) => !people.some((p) => alike(d.colour, p.colour) || d.name.toLowerCase() === p.name.toLowerCase())).map((d) => DRIVERS.indexOf(d));
}

/** How much being on the wrong kind of road counts against a driver when seats are drawn. */
const AWAY = 0.6;
/** The same for a car much quicker or slower than the player's, so that a hot hatch isn't up against a grid of supercars. */
const MISMATCH = 1.8;

/** Every driver in the order they get a seat here: mostly those at home on this kind of road, in different cars that suit the player's. */
function fieldFor(place: string, style: TrackDef["style"], match?: CarSpec): Personality[] {
  const random = seeded([...place].reduce((sum, c) => sum * 31 + c.charCodeAt(0), 7) % 99991);
  const drawn = DRIVERS
    .map((driver) => {
      const away = driver.home === "anywhere" || driver.home === style ? 0 : AWAY;
      const mismatch = match ? MISMATCH * Math.abs(Math.log(punch(carSpec(driver.car)) / punch(match))) : 0;
      return { driver, luck: random() - away - mismatch };
    })
    .toSorted((a, b) => b.luck - a.luck)
    .map(({ driver }) => driver);
  const first = drawn.filter((d, i) => drawn.findIndex((other) => other.car === d.car) === i);
  return [...first, ...drawn.filter((d) => !first.includes(d))];
}

/** Power for its weight, which decides most of a car's lap time. */
function punch(spec: CarSpec): number {
  const { power, mass } = tuningFor(spec);
  return power / mass;
}

function alike(a: string, b: string): boolean {
  const channel = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return [0, 1, 2].reduce((sum, i) => sum + Math.abs(channel(a, i) - channel(b, i)), 0) < 90;
}
