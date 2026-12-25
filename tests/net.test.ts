import { describe, expect, test } from "vitest";
import { SharedClock } from "../src/net/clock";
import { type Motion, pack, readClientMessage, readMotion, tidyName } from "../src/net/protocol";
import { lookOf } from "../src/net/ticket";

describe("messages from strangers", () => {
  const motion: Motion = { slot: 3, position: [1, 2, 3], rotation: [0, 0, 0, 1], velocity: [4, 5, 6], spin: [0, 1, 0], throttle: 1, brake: 0, steer: -0.5, handbrake: true, distance: 120.5 };

  test("a car survives the trip", () => {
    expect(readMotion(JSON.parse(JSON.stringify(pack(motion))))).toEqual(motion);
  });

  test.each([
    ["a place that isn't a number", (r: unknown[]) => { r[1] = null; }],
    ["a place far outside the world", (r: unknown[]) => { r[1] = 1e9; }],
    ["an impossible speed", (r: unknown[]) => { r[8] = 5000; }],
    ["a rotation that is none", (r: unknown[]) => { r[7] = 0; }],
    ["a slot that doesn't exist", (r: unknown[]) => { r[0] = 9; }],
    ["a number short", (r: unknown[]) => { r.pop(); }],
  ])("%s is refused", (_, spoil) => {
    const row: unknown[] = pack(motion);
    spoil(row);
    expect(readMotion(row)).toBeNull();
  });

  test("rubbish is ignored", () => {
    for (const text of ["", "null", "[]", "{", '{"kind":"nope"}', '{"kind":"move","race":1,"time":0,"cars":[[1]]}', "x".repeat(9000)]) expect(readClientMessage(text)).toBeNull();
  });

  test("pages of protocol 1 can leave a race too", () => {
    expect(readClientMessage('{"kind":"quit"}')).toEqual({ kind: "quit", race: null });
  });

  test("names in any writing stay whole", () => {
    for (const name of ["हिन्दी", "प्रिया", "สมชาย", "น้ำฝน", "Zoë", "Nguyễn", "دانیال", "さくら"]) expect(tidyName(name)).toBe(name.normalize("NFC"));
    // Cut between letters, never between a letter and its vowel sign.
    expect(tidyName("कीकीकीकीकीकीक की")).toBe("कीकीकीकीकीकीक");
    expect(tidyName(`Z${"\u0301".repeat(30)}oe`)).toBe(`\u0179${"\u0301".repeat(3)}oe`);
    expect(tidyName("\u0301\u3164\u200b")).toBe("");
    expect(tidyName("Ann\ufe0f")).toBe("Ann");
  });

  test("names lose markup and length, looks fall back to what exists", () => {
    expect(tidyName("  <b>Max</b>\n  Power!! and more")).toBe("bMaxb Power an");
    expect(tidyName(42)).toBe("");
    expect(readClientMessage(JSON.stringify({ kind: "look", name: "A", look: { car: "pocket", colour: "red;background:url(x)", setup: {} } }))).toBeNull();
    const look = lookOf({ car: "spaceship", colour: "#123456", setup: { engine: "warp" } });
    expect(look).toMatchObject({ car: "pocket", setup: { engine: "stock" } });
    expect(look.colour).not.toBe("#123456");
  });
});

test("the clock trusts the quickest answer", () => {
  const clock = new SharedClock();
  clock.answer(0, 5000 + 180, 200);
  clock.answer(1000, 6000 + 20, 1040);
  clock.answer(2000, 7000 + 10, 2300);
  expect(clock.read(3000)).toBeCloseTo(8000, 0);
});
