import { byLayout, byTrack } from "./layout";
import { readStored, writeStored } from "./storage";

const KEY = "sideways.bestLaps";

/** Fastest lap on each track in any weather, seconds, by track id. */
export function readBestLaps(): Record<string, number> {
  return byTrack(readStored(KEY));
}

/** Keeps the lap if it beats the record. */
export function saveBestLap(track: string, time: number): void {
  const laps = readBestLaps();
  if (time < (laps[track] ?? Infinity)) writeStored(KEY, byLayout({ ...laps, [track]: time }));
}
