import { type BufferGeometry, Mesh } from "three";
import { describe, expect, test } from "vitest";
import { buildGround, drawnHeights } from "../src/render/world/ground";
import { lookOf } from "../src/render/world/look";
import { Trash, worldUniforms } from "../src/render/world/surface";
import { NO_TRAILS } from "../src/render/world/trails";
import type { Conditions } from "../src/sim/surfaces";
import { trackLevel } from "../src/sim/track/trackLevel";
import { trackDef } from "../src/sim/track/tracks";

const conditions: Conditions = { weather: "clear", time: "day" };
/** The road, its kerb and the wall behind it. */
const WALLED = 1.85;

function build(id: "coral" | "maple" | "frost") {
  const def = trackDef(id);
  const level = trackLevel(def);
  const track = level.track!;
  const terrain = level.terrain!;
  const uniforms = worldUniforms({ x: 0, z: 0, width: 1, depth: 1 }, conditions, lookOf(conditions), NO_TRAILS);
  const objects = buildGround(level, terrain, drawnHeights(level, terrain), def.theme, { uniforms, conditions }, new Trash());
  const solid = objects.filter((o): o is Mesh<BufferGeometry> => o instanceof Mesh && o.castShadow);
  /** Metres that a point sticks up out of a road or the strip up to its walls. Rock under a bridge doesn't. */
  const poking = (x: number, y: number, z: number) => {
    if (terrain.distanceToRoad(x, z) > 6) return 0;
    let worst = 0;
    for (const s of track.samples) {
      const [dx, dz] = [x - s.position.x, z - s.position.z];
      if (Math.hypot(dx, dz) - s.halfWidth > WALLED) continue;
      const above = y - (s.position.y - s.lift + dx * (-s.up.x / s.up.y) + dz * (-s.up.z / s.up.y));
      if (above < 6) worst = Math.max(worst, above);
    }
    return worst;
  };
  return { solid, poking };
}

describe("cliffs", () => {
  test.each(["coral", "maple", "frost"] as const)("on %s keep clear of the road and stay cheap", (id) => {
    const { solid, poking } = build(id);
    let points = 0;
    const intruding: string[] = [];
    for (const { geometry } of solid) {
      const position = geometry.getAttribute("position");
      points += position.count;
      for (let i = 0; i < position.count; i++) {
        const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
        const height = poking(x, y, z);
        if (height > 0.1) intruding.push(`${height.toFixed(2)} m at ${x.toFixed(0)},${z.toFixed(0)}`);
      }
    }
    expect(points).toBeGreaterThan(1000);
    expect(intruding).toEqual([]);
    expect(solid.reduce((sum, { geometry }) => sum + (geometry.index?.count ?? 0) / 3, 0)).toBeLessThan(200_000);
    expect(solid.length).toBeLessThan(26);
  });
});
