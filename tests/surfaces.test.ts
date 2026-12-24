import { describe, expect, it } from "vitest";
import { gripAt, puddleDepth } from "../src/sim/surfaces";

/** The middle of some puddle on level ground. */
function deepSpot(): readonly [number, number] {
  for (let x = 0; x < 200; x++) for (let z = 0; z < 200; z++) if (puddleDepth(x, z, 1) === 1) return [x, z];
  throw new Error("No deep puddle found");
}

describe("puddles", () => {
  const [x, z] = deepSpot();
  const up = (grade: number) => Math.cos(Math.atan(grade));

  it("shrink on a gentle climb and are gone on a steep one", () => {
    expect(puddleDepth(x, z, up(0.16))).toBeLessThan(1);
    expect(puddleDepth(x, z, up(0.22))).toBe(0);
  });

  it("cost grip only where there is water", () => {
    const level = gripAt("asphalt", "rain", "street", x, z, 1);
    const steep = gripAt("asphalt", "rain", "street", x, z, up(0.22));
    expect(level).toBeLessThan(steep * 0.8);
  });
});
