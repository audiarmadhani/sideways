/** Prints the height profile, grades and crossings of every circuit: npx vitest run --dir dev heights */
import { test } from "vitest";
import { Track } from "../src/sim/track/track";
import { TRACKS } from "../src/sim/track/tracks";

test.each(TRACKS.filter((t) => t.style === "circuit"))("$id", (def) => {
  const track = new Track(def);
  const ys = track.samples.map((s) => s.position.y - s.lift);
  const grades = track.samples.map((_, i) => (((ys[(i + 1) % ys.length] ?? 0) - (ys[i] ?? 0)) / track.spacing) * 100);
  const crests = track.samples.filter((s) => {
    const bend = (track.at(s.index - 2).position.y - 2 * s.position.y + track.at(s.index + 2).position.y) / (2 * track.spacing) ** 2;
    return bend < -0.009 && s.lift === 0;
  });
  const crossings = new Map<string, number>();
  for (const a of track.samples) {
    for (const b of track.samples) {
      if (b.index - a.index < 25 || a.index + track.samples.length - b.index < 25) continue;
      if (Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) > 1.5) continue;
      crossings.set(`${a.s.toFixed(0)}/${b.s.toFixed(0)}`, Math.abs(a.position.y - b.position.y));
    }
  }
  console.log(
    `${def.id} ${track.length.toFixed(0)} m, height ${Math.min(...ys).toFixed(1)} to ${Math.max(...ys).toFixed(1)}, steepest ${Math.max(...grades).toFixed(1)}% up ${Math.min(...grades).toFixed(1)}% down`,
    `\n crests at ${crests.map((s) => s.s.toFixed(0)).join(" ")}`,
    `\n crossings ${[...crossings].map(([at, gap]) => `${at}: ${gap.toFixed(1)}`).join(", ")}`,
    `\n ${track.samples.filter((s) => s.index % 10 === 0).map((s) => `${s.s.toFixed(0)}:${s.position.x.toFixed(0)},${s.position.z.toFixed(0)}=${(s.position.y - s.lift).toFixed(1)}`).join("  ")}`,
  );
});
