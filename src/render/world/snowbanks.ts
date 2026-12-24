import { Mesh, type Object3D, Vector3 } from "three";
import type { Barrier } from "../../sim/level";
import { clamp, mix, noise, smoothstep } from "../../sim/random";
import type { Terrain } from "../../sim/track/terrain";
import type { Track } from "../../sim/track/track";
import { MeshBuilder, sweep } from "./mesh";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";
import { WALL } from "./walls";

/** Cross-sections of a bank, as share of its width and share of its height. The wall is at the start. */
const PROFILE: readonly (readonly [number, number])[] = [[0, 1], [0.2, 0.93], [0.42, 0.66], [0.66, 0.3], [0.86, 0.09], [1, 0]];
/** Banks end this far below the ground, so their edge is a soft line and not a step. */
const FOOT = 0.05;
/** Cross-sections per point of the barrier, close enough together for lumps. */
const FINER = 2;

/** Snow that the wind and the plough have piled up against both sides of the walls. */
export function buildSnowbanks(track: Track, terrain: Terrain, barriers: readonly Barrier[], context: SurfaceContext, trash: Trash): Object3D[] {
  const builder = new MeshBuilder();
  for (const barrier of barriers) {
    addRoadside(builder, track, barrier);
    addFarSide(builder, terrain, barrier);
  }
  if (builder.empty) return [];
  const material = surfaceMaterial(context, {
    name: "snowbank",
    surface: /* glsl */ `
      // vA.x: share of the bank's height
      coverInSnow(s, 1.0);
      s.colour *= mix(vec3(0.72, 0.79, 0.9), vec3(1.0), smoothstep(0.0, 0.55, vA.x));
      carve(s, vec3(0.36, 0.43, 0.54));`,
  });
  const mesh = new Mesh(trash.keep(builder.build()), trash.keep(material));
  mesh.receiveShadow = true;
  return [mesh];
}

/** Points along a barrier, closer together than its own, with how lumpy the snow is there. */
function stations({ points, loop, side, bridge }: Barrier) {
  const n = points.length;
  const count = loop ? n : n - 1;
  const point = (i: number) => points[loop ? (i + n) % n : clamp(i, 0, n - 1)] ?? new Vector3();
  return Array.from({ length: count * FINER + 1 }, (_, k) => {
    const i = Math.floor(k / FINER);
    const at = point(i).clone().lerp(point(i + 1), (k % FINER) / FINER);
    const along = point(i + 1).clone().sub(point(i)).setY(0);
    if (along.lengthSq() < 1e-6) along.copy(point(i)).sub(point(i - 1)).setY(0);
    along.normalize();
    // The ends of an open wall run out into nothing.
    const taper = loop ? 1 : smoothstep(0, 3 * FINER, Math.min(k, count * FINER - k));
    const lumps = noise(at.x / 7, at.z / 7, 61) * 0.7 + noise(at.x / 1.9, at.z / 1.9, 62) * 0.3;
    return { at, across: new Vector3(-along.z, 0, along.x).multiplyScalar(side), taper, lumps, bridge: bridge[i % n] ?? false };
  });
}

function addRoadside(builder: MeshBuilder, track: Track, barrier: Barrier): void {
  let near: number | undefined;
  const rings = stations(barrier).map(({ at, across, taper, lumps, bridge }) => {
    const { index, sample } = track.locate(at, near);
    near = index;
    const deep = smoothstep(0.25, 0.75, lumps) * taper * (bridge ? 0.5 : 1);
    const width = mix(0.35, track.def.runoff + 0.25, deep);
    const height = mix(0.05, 0.62, deep);
    return PROFILE.map(([out, up]) => {
      const p = at.clone().addScaledVector(across, 0.04 - out * width);
      // The bank lies on the road, which leans in corners and climbs.
      const { position, right, forward } = sample;
      const away = p.clone().sub(position).setY(0);
      const road = position.y + away.dot(right) * right.y + away.dot(forward) * forward.y;
      return p.setY(road + up * (height + FOOT) - FOOT);
    });
  });
  sweep(builder, { rings, flip: barrier.side > 0, round: true, data: (_, j) => [[PROFILE[j]?.[1] ?? 0, 0, 0, 0]] });
}

function addFarSide(builder: MeshBuilder, terrain: Terrain, barrier: Barrier): void {
  const rings = stations(barrier).map(({ at, across, taper, lumps, bridge }) => {
    const width = 1 + 1.5 * lumps;
    const foot = terrain.heightAt(at.x + across.x * (WALL.thickness + width), at.z + across.z * (WALL.thickness + width));
    // No bank hangs in the air beside a bridge or above a cliff.
    const held = bridge ? 0 : smoothstep(2.2, 1, Math.abs(at.y - foot)) * taper;
    const top = mix(foot - 1, at.y + WALL.height * mix(0.35, 0.92, lumps), held);
    return PROFILE.map(([out, up]) => at.clone().addScaledVector(across, WALL.thickness - 0.04 + out * width).setY(mix(foot - 0.12, top, up)));
  });
  sweep(builder, { rings, flip: barrier.side < 0, round: true, data: (_, j) => [[PROFILE[j]?.[1] ?? 0, 0, 0, 0]] });
}
