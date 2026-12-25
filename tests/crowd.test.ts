import { Frustum, Group, Matrix4, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, test, vi } from "vitest";
import type { ViewFrame } from "../src/game/contracts";
import { Crowd } from "../src/render/scenery/crowd";
import { createShared } from "../src/render/scenery/material";
import { siteOf } from "../src/render/scenery/site";
import { buildTrackside } from "../src/render/scenery/trackside";
import type { Car } from "../src/sim/car";
import { RALLY_STAGES } from "../src/sim/track/rallyStages";
import { trackLevel } from "../src/sim/track/trackLevel";

vi.setConfig({ testTimeout: 300_000 });

/** A car on rails: only what the crowd looks at. */
class Phantom {
  readonly active = true;
  readonly at = new Vector3();
  readonly velocity = new Vector3();
  angle = 0;
  readonly body = { translation: () => this.at, linvel: () => this.velocity };
  heading = () => this.angle;

  /** Moves to `to`, sliding `slip` radians. */
  drive(to: Vector3, dt: number, slip = 0): void {
    this.velocity.copy(to).sub(this.at).divideScalar(dt);
    this.at.copy(to);
    this.angle = Math.atan2(-this.velocity.x, -this.velocity.z) + slip;
  }

  /** Whether a point on the ground is under the bodywork. */
  covers(x: number, z: number): boolean {
    const [dx, dz] = [x - this.at.x, z - this.at.z];
    const [noseX, noseZ] = [-Math.sin(this.angle), -Math.cos(this.angle)];
    return Math.abs(dx * noseX + dz * noseZ) < 2.05 && Math.abs(dx * -noseZ + dz * noseX) < 0.9;
  }
}

describe.each(RALLY_STAGES.map((def) => [def.id, def] as const))("%s crowd", (_id, def) => {
  const site = siteOf(trackLevel(def));
  if (!site) throw new Error("no site");
  const { track } = site;
  const { people: parties, solid, signs } = buildTrackside(site, true);
  const people = parties.flatMap((p) => p.people);
  const roadside = people.filter((p) => p.verge && p.verge.refuge > 0);

  const gather = () => {
    const crowd = new Crowd(site, createShared(def.theme, { weather: "clear", time: "day" }), false, new Group(), people.length);
    for (const party of parties) crowd.add(party);
    return crowd;
  };
  const camera = new PerspectiveCamera();
  const watch = (crowd: Crowd, car: Phantom, time: number, dt: number) => {
    // Straight down from above, wide enough to see everyone near the car
    camera.position.copy(car.at).add(new Vector3(0, 60, 0));
    camera.lookAt(car.at);
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const plane of frustum.planes) plane.constant += 60;
    const frame: ViewFrame = { dt, time, focus: car.at, camera, cars: [car as unknown as Car] };
    crowd.update(frame, { frustum, tight: frustum, eye: camera.position, focus: car.at });
  };
  const nearestTo = (crowd: Crowd, p: Vector3) => Math.min(...[...crowd.standing()].filter((m) => !m.safe).map((m) => Math.hypot(m.x - p.x, m.z - p.z)));

  test("several hundred people stand right beside the road, most of them at the corners", () => {
    expect(roadside.length).toBeGreaterThan(600);
    expect(people.length).toBeLessThan(1700);
    const close = roadside.filter(({ position: p, verge }) => verge && Math.hypot(p.x - verge.sample.position.x, p.z - verge.sample.position.z) - verge.sample.halfWidth < 1.5);
    expect(close.length).toBeGreaterThan(roadside.length * 0.3);
    const share = (list: readonly { readonly curvature: number }[]) => list.filter((s) => Math.abs(s.curvature) > 1 / 60).length / list.length;
    expect(share(roadside.flatMap((p) => (p.verge ? [p.verge.sample] : [])))).toBeGreaterThan(share(track.samples) * 1.3);
  });

  test("boards, tape, tents and banners keep off the road", () => {
    const found: string[] = [];
    for (const geometry of [solid.build(), signs.build()]) {
      const p = geometry.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        const at = new Vector3().fromBufferAttribute(p, i);
        if (site.terrain.distanceToRoad(at.x, at.z) > 3) continue;
        const { sample, lateral, height } = track.locate(at);
        if (Math.abs(lateral) < sample.halfWidth + 0.5 && height < 6 && height > -1) found.push(`${at.x.toFixed(1)},${at.y.toFixed(1)},${at.z.toFixed(1)}`);
      }
    }
    expect(found).toEqual([]);
  });

  test("nobody stands in water, in a tree or above the ground, forward or back", () => {
    for (const { position: p, verge } of roadside) {
      if (!verge) continue;
      const out = verge.sample.right.clone().multiplyScalar(verge.side).setY(0).normalize();
      for (const metres of [-verge.peek, 0, verge.refuge]) {
        const q = p.clone().addScaledVector(out, metres);
        const y = site.footing(q.x, q.z, verge.sample);
        expect(site.aboveWater(q.x, q.z, y)).toBeGreaterThan(0);
        expect(Math.abs(y - p.y)).toBeLessThan(3);
      }
      expect(Math.abs(site.footing(p.x, p.z, verge.sample) - p.y)).toBeLessThan(0.05);
    }
  });

  test("they come out onto the empty road, part for a car and close in again behind it", () => {
    const crowd = gather();
    const car = new Phantom();
    const corner = site.corners[1]?.sample;
    if (!corner) throw new Error("no corner");
    const dt = 1 / 60;
    const speed = 18;
    const from = corner.s - 90;
    const gaps = { before: 0, during: Infinity, after: 0 };
    car.at.copy(track.atDistance(from - 1).position);
    for (let i = 0; i * dt * speed < 180; i++) {
      const s = from + i * dt * speed;
      const [a, b] = [track.at(Math.floor(s / track.spacing)), track.at(Math.floor(s / track.spacing) + 1)];
      car.drive(a.position.clone().lerp(b.position, (s / track.spacing) % 1), dt);
      watch(crowd, car, i * dt, dt);
      const edge = nearestTo(crowd, corner.position) - corner.halfWidth;
      if (s < corner.s - 60) gaps.before = edge;
      if (Math.abs(s - corner.s) < 1) gaps.during = Math.min(gaps.during, edge);
      if (s > corner.s + 80) gaps.after = edge;
    }
    expect(gaps.before).toBeLessThan(0.6);
    expect(gaps.during).toBeGreaterThan(1.2);
    expect(gaps.after).toBeLessThan(gaps.during - 0.8);
  });

  test("a car that ploughs through the crowd hits nobody", () => {
    const dt = 1 / 60;
    let struck = 0;
    let quickest = 0;
    for (const [n, { sample, outer }] of site.corners.slice(0, 5).entries()) {
      const crowd = gather();
      const car = new Phantom();
      const heading = sample.forward.clone().addScaledVector(sample.right, outer * 0.45).setY(0).normalize();
      const start = sample.position.clone().addScaledVector(heading, -40);
      car.at.copy(start);
      const last = new Map<number, { x: number; z: number }>();
      for (let i = 1; i < 200; i++) {
        const next = start.clone().addScaledVector(heading, i * dt * (20 + n * 2));
        car.drive(next.setY(site.terrain.heightAt(next.x, next.z)), dt, n % 2 === 0 ? 0 : 0.7);
        watch(crowd, car, i * dt, dt);
        let k = 0;
        for (const { x, z, safe } of crowd.standing()) {
          if (!safe && car.covers(x, z)) struck++;
          const before = last.get(k);
          // People who have been out of the player's sight are put in their place at once, 70 m or more away.
          if (before && !safe && Math.hypot(before.x - car.at.x, before.z - car.at.z) < 60) quickest = Math.max(quickest, Math.hypot(x - before.x, z - before.z) / dt);
          last.set(k++, { x, z });
        }
      }
    }
    expect.soft(struck).toBe(0);
    // Fast on their feet, but they never jump from one place to another.
    expect(quickest).toBeLessThan(40);
  });
});
