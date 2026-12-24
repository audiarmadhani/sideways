/**
 * Every car, track, weather and difficulty: many minutes of driving, so not part of `npm test`.
 *   npx vitest run --dir dev ai-sweep --testTimeout 7200000
 * Narrow it down with SWEEP="track=coral,docks weather=rain difficulty=expert car=wasp laps=3".
 * Prints a table of lap times and knocks.
 */
import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, test } from "vitest";
import { DIFFICULTIES } from "../src/game/contracts";
import { CAR_SPECS } from "../src/sim/carSpecs";
import { WEATHERS } from "../src/sim/surfaces";
import { TRACKS } from "../src/sim/track/tracks";
import { trackLevel } from "../src/sim/track/trackLevel";
import { fullRace, soloDrives } from "./ai-lab";

const wanted = new Map((process.env.SWEEP ?? "").split(" ").map((part) => part.split("=") as [string, string | undefined]));
function pick<T extends string>(key: string, all: readonly T[], usual: readonly T[] = all): readonly T[] {
  const names = wanted.get(key)?.split(",");
  return names ? all.filter((v) => names.includes(v)) : usual;
}
const laps = Number(wanted.get("laps") ?? 3);
const tracks = pick("track", TRACKS.map((t) => t.id));
const weathers = pick("weather", WEATHERS, ["clear", "rain", "snow"]);
const difficulties = pick("difficulty", DIFFICULTIES);
const cars = pick("car", CAR_SPECS.map((c) => c.id));

beforeAll(() => RAPIER.init());

describe.each(tracks)("%s", (id) => {
  const def = TRACKS.find((t) => t.id === id);
  if (!def) throw new Error(`No track ${id}`);
  const level = trackLevel(def);

  for (const weather of weathers) {
    for (const difficulty of difficulties) {
      test(`${weather} ${difficulty} alone`, () => {
        const specs = CAR_SPECS.filter((c) => cars.includes(c.id));
        soloDrives(level, specs.map((spec) => ({ spec })), weather, difficulty, laps).forEach((drive, i) => {
          const name = specs[i]?.id;
          console.log(id, weather, difficulty, name, drive.laps.map((t) => t.toFixed(1)).join(" "), `knocks ${drive.knocks.toFixed(1)}, slide ${drive.widestSlide.toFixed(0)}, sideways ${(drive.sliding * 100).toFixed(0)}%`);
          expect.soft(drive.laps, name).toHaveLength(laps);
          expect.soft(drive.rescues, name).toBe(0);
        });
      });

      test(`${weather} ${difficulty} race`, () => {
        const race = fullRace(level, weather, difficulty, laps);
        console.log(id, weather, difficulty, "race", `rescues ${race.rescues}`, race.rescuedAt.join("; "), race.rows.map((r) => `${r.name} ${r.total.toFixed(1)}`).join(", "));
        expect(race.rows.every((r) => r.finished)).toBe(true);
        expect(race.rescues).toBeLessThanOrEqual(laps);
      });
    }
  }
});
