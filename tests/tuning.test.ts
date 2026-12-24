import { expect, test } from "vitest";
import { playground } from "../src/sim/level";
import { signedVolume } from "../src/sim/loft";
import { defaultTuning, KNOBS, parseTuning } from "../src/sim/tuning";

test("saved tuning is repaired instead of trusted", () => {
  const parsed = parseTuning({ mass: 900, gravity: "heavy", topSpeed: 1e9, nonsense: 1 });
  expect(parsed).toEqual({ ...defaultTuning(), mass: 900, topSpeed: KNOBS.topSpeed.max });
  expect(parseTuning(null)).toEqual(defaultTuning());
});

test("every solid in the level faces outwards", () => {
  for (const piece of playground().pieces) {
    if (piece.kind !== "solid") continue;
    const { vertices, indices } = piece.solid;
    const faces = Array.from({ length: indices.length / 3 }, (_, i) => {
      const [a = 0, b = 0, c = 0] = indices.subarray(i * 3, i * 3 + 3);
      return [a, b, c] as const;
    });
    expect(signedVolume(vertices, faces)).toBeGreaterThan(0);
  }
});
