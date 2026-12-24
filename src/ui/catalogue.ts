import type { SessionConfig } from "../game/contracts";
import { CAR_GROUPS, CAR_SPECS, type CarGroup } from "../sim/carSpecs";
import { TRACKS } from "../sim/track/tracks";

export const CAR_GROUP_NAMES: Readonly<Record<CarGroup, string>> = { originals: "Originals", japanese: "Japanese", exotics: "Exotics", rally: "Rally and touring" };

/** Group by group, whatever order the specs are written in. */
export const CARS = CAR_GROUPS.flatMap((group) => CAR_SPECS.filter((spec) => spec.group === group));

export const TRACK_GROUPS = ["circuit", "rally", "testpad"] as const;
export type TrackGroup = (typeof TRACK_GROUPS)[number];
export const TRACK_GROUP_NAMES: Readonly<Record<TrackGroup, string>> = { circuit: "Circuits", rally: "Rally stages", testpad: "Test pad" };

export interface TrackCard {
  readonly id: SessionConfig["track"];
  readonly name: string;
  readonly blurb: string;
  readonly group: TrackGroup;
}

/** Everything that can be driven on, group by group. */
export const TRACK_CARDS: readonly TrackCard[] = [
  ...TRACKS.map(({ id, name, blurb, style }) => ({ id, name, blurb, group: style })).toSorted((a, b) => TRACK_GROUPS.indexOf(a.group) - TRACK_GROUPS.indexOf(b.group)),
  { id: "testpad", name: "Test Pad", blurb: "A skid pad, a jump, a bridge and nobody watching.", group: "testpad" },
];

export function trackName(id: SessionConfig["track"]): string {
  return TRACK_CARDS.find((t) => t.id === id)?.name ?? id;
}
