import type { TrackDef } from "../track/definition";
import { TRACKS } from "../track/tracks";

const keys = new Map<string, string>();

/**
 * What records of a track are stored under: its id and a fingerprint of its shape. A lap driven on
 * an older layout says nothing about the present one, and its ghost would drive through the hills.
 */
export function layoutKey(track: string): string {
  const known = keys.get(track);
  if (known) return known;
  const def: TrackDef | undefined = TRACKS.find((t) => t.id === track);
  const key = def ? `${track}@${fingerprint(JSON.stringify([def.points, def.ramps, def.width, def.radius]))}` : track;
  keys.set(track, key);
  return key;
}

/** Picks out what was stored for the present layouts, by plain track id. */
export function byTrack(stored: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof stored !== "object" || stored === null) return out;
  const values = new Map<string, unknown>(Object.entries(stored));
  for (const { id } of TRACKS) {
    const value = values.get(layoutKey(id));
    if (typeof value === "number" && Number.isFinite(value) && value > 0) out[id] = value;
  }
  return out;
}

/** The other way round, ready to be stored. */
export function byLayout(records: Readonly<Record<string, number>>): Record<string, number> {
  return Object.fromEntries(Object.entries(records).map(([track, value]) => [layoutKey(track), value]));
}

/** FNV-1a. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}
