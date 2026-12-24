import { Vector3 } from "three";
import type { Piece } from "../level";
import { mix, seeded } from "../random";
import type { TrackDef } from "./definition";
import type { Fall, RiverCourse, RiverSample } from "./river";
import type { Terrain } from "./terrain";

/** A boulder, or a piece of a bigger formation. */
export interface Stone {
  /** Middle of the stone. */
  readonly position: Vector3;
  /** Half its size along its own axes, metres. */
  readonly size: Vector3;
  readonly yaw: number;
  /** Height of the water it stands in or beside, if there is any. */
  readonly water: number | null;
}

/** Room between a stone and the edge of the road, metres. */
const ROADSIDE = 2.6;
/** Stones smaller than this are only for show. */
const SOLID = 0.6;

/** Rocks in and beside the rivers, thickest where a fall comes down, and the landmarks of the track. */
export function layStones(def: TrackDef, terrain: Terrain, rivers: readonly RiverCourse[]): Stone[] {
  const random = seeded(def.terrain.seed * 13 + 5);
  const out: Stone[] = [];
  const put = (x: number, z: number, scale: number, water: number | null, sunk: number) => {
    if (terrain.distanceToRoad(x, z) < ROADSIDE + scale) return;
    const size = new Vector3(scale * mix(0.8, 1.3, random()), scale * mix(0.65, 1, random()), scale * mix(0.8, 1.2, random()));
    const y = terrain.heightAt(x, z) + size.y * (1 - 2 * sunk);
    out.push({ position: new Vector3(x, y, z), size, yaw: random() * Math.PI * 2, water });
  };
  for (const river of rivers) {
    for (const sample of river.samples) {
      if (random() < 0.5) {
        const side = random() < 0.5 ? -1 : 1;
        const { x, z } = across(sample, side * (sample.halfWidth + mix(-0.7, 1.3, random())));
        put(x, z, mix(0.22, 0.85, random() ** 2), sample.level, 0.3);
      }
      if (random() < 0.1 && !river.frozen) {
        const { x, z } = across(sample, mix(-0.55, 0.55, random()) * sample.halfWidth);
        put(x, z, sample.depth * mix(0.6, 0.85, random()), sample.level, 0.1);
      }
    }
    for (const fall of river.falls) for (const { x, z, scale, sunk } of besideFall(fall, random)) put(x, z, scale, fall.foot, sunk);
  }
  for (const { x, z, y, size, yaw } of def.landmarks ?? []) {
    out.push({ position: new Vector3(x, y, z), size: new Vector3(...size), yaw: yaw ?? 0, water: def.seaLevel ?? null });
  }
  return out;
}

const across = (s: RiverSample, lateral: number) => ({ x: s.x - s.alongZ * lateral, z: s.z + s.alongX * lateral });

/** Two or three big rocks that pinch the lip on either side, and a heap of broken ones around the pool. */
function* besideFall({ lip, drop }: Fall, random: () => number): Generator<{ x: number; z: number; scale: number; sunk: number }> {
  const at = (along: number, lateral: number) => {
    const p = across(lip, lateral);
    return { x: p.x + lip.alongX * along, z: p.z + lip.alongZ * along };
  };
  const big = mix(0.9, 1.5, Math.min(1, drop / 9));
  for (const side of [-1, 1]) {
    yield { ...at(-0.6, side * (lip.halfWidth + big * 0.7)), scale: big, sunk: 0.3 };
    yield { ...at(-3, side * (lip.halfWidth + big * 1.3)), scale: big * 0.8, sunk: 0.35 };
    for (let k = 0; k < 6; k++) {
      const scale = big * mix(0.35, 1.25, random() ** 1.5);
      yield { ...at(mix(1.8, 8, random()), side * (lip.halfWidth + mix(0.6, 4, random()))), scale, sunk: 0.25 };
    }
  }
}

/** What cars bump into. */
export function stoneSolids(stones: readonly Stone[]): Piece[] {
  return stones
    .filter(({ size }) => Math.min(size.x, size.z) > SOLID)
    .map(({ position, size }): Piece => ({ kind: "box", center: position, half: size.clone().multiplyScalar(0.62), surface: "concrete", paint: "hidden" }));
}
