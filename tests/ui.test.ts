import { afterEach, describe, expect, it, vi } from "vitest";
import { CAR_GROUPS, CAR_SPECS, carSpec } from "../src/sim/carSpecs";
import { PART_KINDS, PARTS, STOCK } from "../src/sim/parts";
import { TRACKS } from "../src/sim/track/tracks";
import { BUILDS } from "../src/ui/builds";
import { carFigure, carStats, DRY_ROAD, driveType, FIGURE_NAMES, type FigureName, figureScales, type Road, roadOf, STAT_NAMES, tyreAdvice } from "../src/ui/carStats";
import { CARS, TRACK_CARDS, TRACK_GROUPS } from "../src/ui/catalogue";
import { applies, DEFAULT_CONFIG, DEFAULT_SETTINGS, fit, loadSetup, PAINTS, parseConfig, parseSettings, parseSetup, partsFitted, sameSetup, saveSetup, withCar, withMode } from "../src/ui/config";
import { formatCash, formatClock, formatDelta, formatDistance, formatSigned, formatTime, ordinalSuffix } from "../src/ui/format";
import { type Box, type Direction, nextBox, nextOption } from "../src/ui/nav";
import { planFor, upperDecks } from "../src/ui/trackMap";

describe("formatting", () => {
  it("writes lap times the way timing screens do", () => {
    expect(formatTime(83.456)).toBe("1:23.45");
    expect(formatTime(59.999)).toBe("0:59.99");
    expect(formatTime(60)).toBe("1:00.00");
    expect(formatTime(0.07)).toBe("0:00.07");
    expect(formatTime(4.35)).toBe("0:04.35");
    expect(formatTime(-1)).toBe("0:00.00");
    expect(formatTime(null)).toBe("-:--.--");
    expect(formatTime(Infinity)).toBe("-:--.--");
  });
  it("rounds countdowns up, so zero means over", () => {
    expect(formatClock(60)).toBe("1:00");
    expect(formatClock(59.2)).toBe("1:00");
    expect(formatClock(0.1)).toBe("0:01");
    expect(formatClock(0)).toBe("0:00");
  });
  it("always signs a gap, except nothing at all", () => {
    expect(formatDelta(-0.424, 2)).toBe("−0.42");
    expect(formatDelta(1.25, 1)).toBe("+1.3");
    expect(formatDelta(-0.001, 2)).toBe("±0.00");
  });
  it("leaves out a change that rounds to nothing", () => {
    expect(formatSigned(12.4, 0)).toBe("+12");
    expect(formatSigned(-0.31, 1)).toBe("−0.3");
    expect(formatSigned(-0.04, 1)).toBe("");
  });
  it("writes places, money and distances", () => {
    expect([1, 2, 3, 4, 8, 11, 12, 13, 21].map(ordinalSuffix)).toEqual(["st", "nd", "rd", "th", "th", "th", "th", "th", "st"]);
    expect(formatCash(1234567)).toBe("$1,234,567");
    expect(formatCash(950)).toBe("$950");
    expect(formatDistance(1204)).toBe("1,200 m");
    expect(formatDistance(47.6)).toBe("48 m");
  });
});

describe("saved choices", () => {
  it("falls back to defaults for junk", () => {
    for (const junk of [null, undefined, 3, "x", [], {}, { mode: "flying", laps: "3", car: null, conditions: 4 }]) expect(parseConfig(junk)).toEqual(DEFAULT_CONFIG);
    for (const junk of [null, "x", { volume: "loud", shake: NaN, quality: "ultra" }]) expect(parseSettings(junk)).toEqual(DEFAULT_SETTINGS);
  });
  it("survives a round trip", () => {
    const saved = { ...DEFAULT_CONFIG, mode: "getaway", track: "docks", car: "wasp", colour: PAINTS[2]?.colour, damage: false, conditions: { weather: "rain", time: "night" } } as const;
    expect(parseConfig(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });
  it("clamps numbers and rejects colours nobody sells", () => {
    const config = parseConfig({ laps: 99, rivals: -4, car: "sabre", colour: "red;background:url(x)" });
    expect(config).toMatchObject({ laps: 10, rivals: 0, colour: carSpec("sabre").colour });
    expect(parseSettings({ volume: 4, shake: -1 })).toMatchObject({ volume: 1, shake: 0 });
  });
  it("keeps the test pad for practice", () => {
    expect(parseConfig({ mode: "practice", track: "testpad" }).track).toBe("testpad");
    expect(parseConfig({ mode: "race", track: "testpad" }).track).toBe(DEFAULT_CONFIG.track);
    expect(withMode({ ...DEFAULT_CONFIG, mode: "practice", track: "testpad" }, "trial").track).toBe(DEFAULT_CONFIG.track);
  });
  it("swaps factory paint with the car but keeps a chosen colour", () => {
    expect(withCar(DEFAULT_CONFIG, "wasp").colour).toBe(carSpec("wasp").colour);
    expect(withCar({ ...DEFAULT_CONFIG, colour: "#24272d" }, "wasp").colour).toBe("#24272d");
  });
  it("offers each mode only what it uses", () => {
    expect(applies("laps", "race")).toBe(true);
    expect(applies("rivals", "getaway")).toBe(false);
    expect(applies("difficulty", "getaway")).toBe(true);
    expect(applies("difficulty", "practice")).toBe(false);
  });
});

describe("the garage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads any rubbish as a stock car", () => {
    for (const junk of [null, undefined, 7, "race", [], [1, 2], { engine: 3, tyres: null }, { engine: "warp", aero: "stock", brakes: {} }]) expect(parseSetup(junk)).toEqual(STOCK);
  });
  it("keeps the parts that exist and drops the ones that don't", () => {
    expect(parseSetup({ engine: "race", tyres: "square", doors: "gull" })).toEqual({ ...STOCK, engine: "race" });
  });
  it("fits every part of every kind and nothing else", () => {
    for (const kind of PART_KINDS) {
      for (const { id } of PARTS[kind]) {
        const setup = fit(STOCK, kind, id);
        expect(setup).toEqual({ ...STOCK, [kind]: id });
        expect(partsFitted(setup)).toBe(id === STOCK[kind] ? 0 : 1);
      }
    }
  });
  it("remembers the parts of each car", () => {
    const disk = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => disk.get(key) ?? null, setItem: (key: string, value: string) => void disk.set(key, value) });
    const built = fit(fit(STOCK, "tyres", "gravel"), "engine", "sport");
    saveSetup("wasp", built);
    const inWasp = withCar(DEFAULT_CONFIG, "wasp");
    expect(inWasp.setup).toEqual(built);
    expect(withCar(inWasp, "sabre").setup).toEqual(STOCK);
    expect(parseConfig(JSON.parse(JSON.stringify(inWasp)))).toEqual(inWasp);
    disk.set("sideways.setup.wasp", "{not json");
    expect(loadSetup("wasp")).toEqual(STOCK);
  });
  it("offers builds that are different from each other on every car", () => {
    for (const spec of CAR_SPECS) {
      const setups = BUILDS.map((build) => build.setup(driveType(spec, STOCK)));
      setups.forEach((setup, i) => {
        expect(parseSetup(setup)).toEqual(setup);
        for (const other of setups.slice(i + 1)) expect(sameSetup(setup, other)).toBe(false);
      });
      const [, drift, rally] = setups;
      if (drift) expect(driveType(spec, drift)).toBe("rear");
      if (rally) expect(driveType(spec, rally)).toBe("all");
    }
  });
});

describe("car numbers", () => {
  const pocket = carSpec("pocket");
  const change = (name: FigureName, kind: (typeof PART_KINDS)[number], id: string, road: Road = DRY_ROAD) =>
    carFigure(name, pocket, fit(STOCK, kind, id), road) - carFigure(name, pocket, STOCK, road);

  it("are believable for every car, stock and fully built", () => {
    for (const spec of CAR_SPECS) {
      for (const build of BUILDS) {
        const setup = build.setup(driveType(spec, STOCK));
        expect(carFigure("sprint", spec, setup, DRY_ROAD)).toBeGreaterThan(1);
        expect(carFigure("sprint", spec, setup, DRY_ROAD)).toBeLessThan(15);
        expect(carFigure("topSpeed", spec, setup, DRY_ROAD)).toBeGreaterThan(100);
        expect(carFigure("braking", spec, setup, DRY_ROAD)).toBeLessThan(80);
      }
    }
  });
  it("follow the parts", () => {
    expect(change("power", "engine", "race")).toBeGreaterThan(50);
    expect(change("topSpeed", "engine", "race")).toBeGreaterThan(0);
    expect(change("sprint", "engine", "race")).toBeLessThan(0);
    for (const spec of CAR_SPECS) {
      const times = PARTS.engine.map(({ id }) => carFigure("overtake", spec, { ...STOCK, engine: id }, DRY_ROAD));
      expect(times, spec.id).toEqual(times.toSorted((a, b) => b - a));
      expect((times.at(-1) ?? 0) / (times[0] ?? 0), spec.id).toBeLessThan(0.85);
    }
    expect(change("weight", "weight", "race")).toBeLessThan(-50);
    expect(change("grip", "aero", "wild")).toBeGreaterThan(0);
    expect(change("topSpeed", "aero", "wild")).toBeLessThan(0);
    expect(change("grip", "tyres", "slick")).toBeGreaterThan(0);
  });
  it("depend on the road for tyres", () => {
    const frost = roadOf("frost", "snow");
    expect(change("grip", "tyres", "slick", frost)).toBeLessThan(0);
    expect(change("grip", "tyres", "studded", frost)).toBeGreaterThan(0);
    expect(tyreAdvice(frost, "street")?.tyres).toBe("studded");
    expect(tyreAdvice(frost, "studded")).toBe(null);
    expect(tyreAdvice(DRY_ROAD, "street")?.tyres).toBe("slick");
    expect(tyreAdvice(roadOf("timber", "clear"), "street")?.tyres).toBe("gravel");
  });
  it("keep every bar on the scale, with the best build filling it", () => {
    const scales = figureScales(DRY_ROAD);
    for (const name of FIGURE_NAMES) {
      const bars = CAR_SPECS.flatMap((spec) => BUILDS.map((build) => scales[name](carFigure(name, spec, build.setup(driveType(spec, STOCK)), DRY_ROAD))));
      expect(Math.min(...bars)).toBeGreaterThan(0.1);
      expect(Math.max(...bars)).toBeLessThanOrEqual(1);
      expect(Math.max(...bars) - Math.min(...bars)).toBeGreaterThan(0.3);
    }
  });
  it("tell stock cars apart in the menu", () => {
    const top = (name: (typeof STAT_NAMES)[number]) => CAR_SPECS.filter((s) => s.group === "originals").toSorted((a, b) => carStats(b, STOCK)[name] - carStats(a, STOCK)[name])[0]?.id;
    expect(top("speed")).toBe("bruiser");
    expect(top("grip")).toBe("wasp");
    expect(top("slide")).toBe("sabre");
    expect(top("weight")).toBe("breadbox");
  });
});

describe("the catalogue", () => {
  /** What a player finds by holding one key down. */
  const walk = (count: number, available: (i: number) => boolean) => {
    const seen = [0];
    for (let at = nextOption(count, 0, 1, false, available); at !== null; at = nextOption(count, at, 1, false, available)) seen.push(at);
    return seen;
  };
  it("reaches every car with the arrow keys, group after group", () => {
    const found = walk(CARS.length, () => true).map((i) => CARS[i]);
    expect(new Set(found.map((c) => c?.id))).toEqual(new Set(CAR_SPECS.map((c) => c.id)));
    expect([...new Set(found.map((c) => c?.group))]).toEqual([...CAR_GROUPS]);
  });
  it("reaches every track, and the test pad only when it is on offer", () => {
    const pad = TRACK_CARDS.findIndex((t) => t.id === "testpad");
    expect(walk(TRACK_CARDS.length, () => true)).toHaveLength(TRACKS.length + 1);
    expect(walk(TRACK_CARDS.length, (i) => i !== pad).map((i) => TRACK_CARDS[i]?.id).toSorted()).toEqual(TRACKS.map((t) => t.id).toSorted());
    expect([...new Set(TRACK_CARDS.map((t) => t.group))]).toEqual([...TRACK_GROUPS]);
  });
  it("goes round with the shoulder buttons and skips what isn't there", () => {
    expect(nextOption(4, 0, -1, true, () => true)).toBe(3);
    expect(nextOption(4, 0, -1, true, (i) => i !== 3)).toBe(2);
    expect(nextOption(4, 3, 1, false, () => true)).toBe(null);
    expect(nextOption(1, 0, 1, true, () => true)).toBe(null);
  });
});

describe("track plans", () => {
  it("draws the upper road again where two cross", () => {
    // Out along x at ground level, round, and back over the middle along z.
    const under = Array.from({ length: 41 }, (_, i) => ({ x: i * 2 - 40, y: 0, z: 0 }));
    const over = Array.from({ length: 41 }, (_, i) => ({ x: 0, y: 6, z: i * 2 - 40 }));
    const decks = upperDecks([...under, ...over], 10, 3);
    expect(decks).toHaveLength(1);
    expect(decks[0]?.every((p) => p.y === 6)).toBe(true);
    expect(decks[0]?.some((p) => p.z === 0)).toBe(true);
    expect(upperDecks(under, 10, 3)).toHaveLength(0);
  });
  it("knows how much every track climbs", () => {
    for (const { id, points } of TRACKS) {
      const heights = points.map((p) => p.y);
      const climb = planFor(id).profile?.climb ?? 0;
      expect(climb).toBeGreaterThan((Math.max(...heights) - Math.min(...heights)) * 0.7);
    }
    expect(planFor("testpad").profile).toBeUndefined();
  });
});

describe("moving the cursor", () => {
  const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });
  // The menu, roughly: two wide rows and a start button on the left, the car on the right.
  const stops = {
    mode: box(30, 150, 520, 35), track: box(30, 235, 550, 140), weather: box(20, 430, 530, 30), laps: box(20, 460, 530, 30),
    start: box(30, 636, 355, 60), settings: box(400, 636, 120, 28), controls: box(400, 669, 120, 28),
    car: box(655, 514, 560, 28), paint: box(655, 653, 235, 25),
  };
  const names = Object.keys(stops);
  const go = (from: keyof typeof stops, direction: Direction) => {
    const to = nextBox(Object.values(stops), names.indexOf(from), direction);
    return to === null ? null : names[to];
  };

  it("goes down the list row by row", () => {
    expect(go("mode", "down")).toBe("track");
    expect(go("track", "down")).toBe("weather");
    expect(go("weather", "down")).toBe("laps");
    expect(go("laps", "down")).toBe("start");
  });
  it("wraps from the first row to the last and back", () => {
    expect(go("mode", "up")).toBe("start");
    expect(go("start", "down")).toBe("mode");
  });
  it("crosses from the list to the car and back", () => {
    expect(go("start", "right")).toBe("settings");
    expect(go("settings", "right")).toBe("paint");
    expect(go("mode", "right")).toBe("car");
    expect(go("paint", "left")).toBe("controls");
    expect(go("car", "down")).toBe("paint");
  });
  it("moves between stacked buttons before leaving them", () => {
    expect(go("settings", "down")).toBe("controls");
    expect(go("controls", "up")).toBe("settings");
    expect(go("settings", "up")).toBe("laps");
  });
  it("stays put when there is nothing that way", () => {
    expect(go("mode", "left")).toBe(null);
    expect(go("car", "right")).toBe(null);
    expect(nextBox([], 0, "down")).toBe(null);
  });
});
