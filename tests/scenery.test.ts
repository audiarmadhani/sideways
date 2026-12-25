import { type BufferGeometry, Frustum, Group, InstancedMesh, Matrix4, OrthographicCamera, Vector3 } from "three";
import { describe, expect, test, vi } from "vitest";
import { Cover } from "../src/render/scenery/cover";
import { composeGroups } from "../src/render/scenery/groups";
import { buildLandmarks } from "../src/render/scenery/landmarks";
import { createDress, createShared } from "../src/render/scenery/material";
import { type Site, siteOf } from "../src/render/scenery/site";
import { OUTCROP_REACH } from "../src/render/scenery/solids";
import { buildTrackside } from "../src/render/scenery/trackside";
import { playground, SCATTER_SHAPES } from "../src/sim/level";
import { trackLevel } from "../src/sim/track/trackLevel";
import { TRACKS } from "../src/sim/track/tracks";
import { VERGE } from "../src/sim/track/verge";

// Every corner of every model is measured, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 300_000 });

/** The nearest road edge on the map, measured against the centre line itself instead of the terrain's grid. */
function nearestRoad({ track }: Site, x: number, z: number): { readonly distance: number; readonly height: number } {
  let best = { distance: Infinity, height: 0 };
  for (const a of track.samples) {
    const p = a.position;
    if (Math.abs(p.x - x) + Math.abs(p.z - z) > 60) continue;
    const q = track.at(a.index + 1).position;
    const [dx, dz] = [q.x - p.x, q.z - p.z];
    const k = Math.min(1, Math.max(0, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz)));
    const distance = Math.hypot(x - p.x - dx * k, z - p.z - dz * k) - a.halfWidth;
    if (distance < best.distance) best = { distance, height: p.y };
  }
  return best;
}

const roadDistance = (site: Site, x: number, z: number) => nearestRoad(site, x, z).distance;

const circuits = TRACKS.filter((def) => def.style === "circuit").map((def) => [def.id, trackLevel(def)] as const);

describe.each(circuits)("%s scenery", (_id, level) => {
  const site = siteOf(level);
  if (!site) throw new Error("no site");
  const { runoff } = site.track.def;
  const stage = buildTrackside(site, true);
  buildLandmarks(site, stage.solid);
  const groups = composeGroups(site, stage.solid);

  /** Parts a car could touch that are closer to the road edge than `limit`. */
  const intruders = (geometry: BufferGeometry, limit: number) => {
    const p = geometry.getAttribute("position");
    const found: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const corner = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;
      if (seen.has(corner)) continue;
      seen.add(corner);
      if (site.terrain.distanceToRoad(x, z) > limit + 2) continue;
      const { distance: d, height } = nearestRoad(site, x, z);
      // Overhead: the gantry's beam and the arms of the lamps.
      if (y > height + 6 && y < height + 9) continue;
      if (d < limit) found.push(`${x.toFixed(1)},${y.toFixed(1)},${z.toFixed(1)}: ${d.toFixed(2)}`);
    }
    return found;
  };

  test("nothing beside the track touches the walls or the road", () => {
    // The wall's outer face is runoff + 0.5 from the road.
    expect(intruders(stage.solid.build(), runoff + 0.5)).toEqual([]);
    expect(intruders(stage.signs.build(), runoff + 0.5)).toEqual([]);
  });

  test("people stand clear of the walls, on dry land", () => {
    const people = stage.people.flatMap((party) => party.people);
    expect(people.length).toBeGreaterThan(200);
    for (const { position: p } of people) {
      expect(roadDistance(site, p.x, p.z)).toBeGreaterThan(runoff + 0.8);
      expect(site.aboveWater(p.x, p.z, p.y)).toBeGreaterThan(0);
    }
  });

  test("every corner has a group beside it, behind the walls and on dry land", () => {
    const { outcrops, items } = groups;
    for (const { sample, outer } of site.corners) expect(site.dense(site.beside(sample, outer, 9).position)).toBe(true);
    for (const { position: p, scale } of outcrops) {
      expect(roadDistance(site, p.x, p.z)).toBeGreaterThan(runoff + 0.5 + OUTCROP_REACH * (typeof scale === "number" ? scale : 1));
      expect(site.aboveWater(p.x, p.z, p.y)).toBeGreaterThan(0);
    }
    for (const { kind, position: p, yaw, scale } of items) {
      const shape = SCATTER_SHAPES[kind];
      const corners = "half" in shape ? [-1, 1].flatMap((i) => [-1, 1].map((k) => new Vector3(i * shape.half.x, 0, k * shape.half.z).applyAxisAngle(new Vector3(0, 1, 0), yaw).add(p))) : [p];
      const around = "radius" in shape ? shape.radius * scale : 0;
      for (const c of corners) expect(roadDistance(site, c.x, c.z)).toBeGreaterThan(runoff + 0.5 + around);
      expect(site.aboveWater(p.x, p.z, p.y)).toBeGreaterThan(0);
    }
  });

  test("ground cover keeps off the road, walls and water, and is the same every time", () => {
    // Time stands still, so every patch within reach grows at once.
    vi.spyOn(performance, "now").mockReturnValue(0);
    const camera = new OrthographicCamera(-30, 30, 30, -30, 0, 200);
    const matrix = new Matrix4();
    const at = new Vector3();
    const misplaced: string[] = [];
    const { track } = site;
    const grow = (focus: Vector3) => {
      const group = new Group();
      const cover = new Cover(site, createDress(createShared(site.theme, { weather: "clear", time: "day" })), group);
      camera.position.copy(focus).setY(focus.y + 100);
      camera.lookAt(focus);
      camera.updateMatrixWorld();
      const frustum = new Frustum().setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      cover.update({ frustum, tight: frustum, eye: camera.position, focus });
      let sum = 0;
      for (const mesh of group.children) {
        if (!(mesh instanceof InstancedMesh)) continue;
        expect(mesh.count).toBeLessThan(mesh.instanceMatrix.count);
        for (let i = 0; i < mesh.count; i++) {
          at.setFromMatrixPosition(mesh.getMatrixAt(i, matrix) ?? matrix);
          sum += at.x + at.z;
          if (site.aboveWater(at.x, at.z, at.y) < 0.1) misplaced.push(`wet ${at.x},${at.z}`);
          if (level.rivers.some((r) => (r.locate(at.x, at.z)?.outside ?? 9) < 0)) misplaced.push(`river ${at.x},${at.z}`);
          const above = at.y - site.terrain.heightAt(at.x, at.z);
          // Only the soft edge of a rally road stands higher than the terrain.
          if (Math.abs(above) > 0.02 && !(above > 0 && track.def.style === "rally" && site.terrain.distanceToRoad(at.x, at.z) < VERGE)) misplaced.push(`floating ${at.x},${at.y},${at.z}: ${above}`);
          if (site.terrain.distanceToRoad(at.x, at.z) < runoff + 1.6 && roadDistance(site, at.x, at.z) < runoff + 0.8) misplaced.push(`road ${at.x},${at.z}`);
        }
      }
      cover.dispose();
      return sum;
    };
    const stops = [0, 0.25, 0.5, 0.75].map((part) => track.at(Math.floor(part * track.samples.length)).position);
    const sums = stops.map(grow);
    expect(stops.slice(0, 1).map(grow)).toEqual(sums.slice(0, 1));
    expect(misplaced).toEqual([]);
    vi.restoreAllMocks();
  });
});

test("the gantry leaves six metres of headroom", () => {
  for (const [, level] of circuits) {
    const site = siteOf(level);
    if (!site) continue;
    const p = buildTrackside(site, false).solid.build().getAttribute("position");
    const line = site.track.at(0).position;
    let lowest = Infinity;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getX(i) - line.x) < 1.5 && Math.abs(p.getZ(i) - line.z) < site.track.def.width / 2 + 1.3) lowest = Math.min(lowest, p.getY(i) - line.y);
    }
    expect(lowest).toBeGreaterThan(6);
    expect(lowest).toBeLessThan(7);
  }
});

test("the test pad has no scenery to place", () => {
  expect(siteOf(playground())).toBeNull();
});
