import { byLayout, byTrack } from "../race/layout";
import { readStored, writeStored } from "../race/storage";

const KEY = "sideways.bestCash";

/** The most cash earned in one getaway, by track id. */
export function readBestCash(): Record<string, number> {
  return byTrack(readStored(KEY));
}

/** Keeps the higher of the saved and the new amount. */
export function saveBestCash(track: string, cash: number): void {
  const best = readBestCash();
  if (cash > (best[track] ?? 0)) writeStored(KEY, byLayout({ ...best, [track]: cash }));
}
