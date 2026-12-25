import { Quaternion, Vector3 } from "three";
import { type Barrier, type Level, type Piece, type PropKind, type PropSpawn, PROPS, type ScatterItem, type ScatterKind } from "../level";
import { loft } from "../loft";
import { clamp, noise, seeded } from "../random";
import type { Lake, ThemeName, TrackDef } from "./definition";
import { furnish } from "./stageFurniture";
import { buildTerrain, type Terrain } from "./terrain";
import { RiverCourse } from "./river";
import { layStones, stoneSolids } from "./stones";
import { Track } from "./track";
import { rallyBarriers, rallyProps, rallyScatter, vergeSolid } from "./verge";

const ROAD_DEPTH = 1;
const BARRIER_HEIGHT = 0.95;
const BARRIER_THICKNESS = 0.5;
const SIDES = [-1, 1] as const;

export function trackLevel(def: TrackDef): Level {
  const track = new Track(def);
  const rivers = (def.rivers ?? []).map((river) => new RiverCourse(river));
  const terrain = buildTerrain(track, rivers);
  const stones = layStones(def, terrain, rivers);
  const rally = def.style === "rally";
  const barriers = rally ? rallyBarriers(track, terrain) : buildBarriers(track);
  // Looking up the surface under a wheel takes time, so only do it on tracks that have more than one.
  const paved = track.samples[0]?.surface ?? "asphalt";
  const mixed = track.samples.some((s) => s.surface !== paved);
  const fords = rivers.filter((river) => track.samples.some((s) => !s.bridge && river.wets(s.position)));
  const roadSurface = (p: Vector3) => (fords.some((river) => river.wets(p)) ? "ford" : mixed ? track.locate(p).sample.surface : paved);
  const pieces: Piece[] = [
    { kind: "solid", solid: roadSolid(track), surface: mixed || fords.length > 0 ? roadSurface : paved, paint: "hidden" },
    { kind: "solid", solid: { ...terrain.surface(), along: new Float32Array() }, surface: def.ground, paint: "hidden", open: true },
    ...SIDES.map((side): Piece =>
      rally
        ? { kind: "solid", solid: vergeSolid(track, terrain, side), surface: def.ground, paint: "hidden" }
        : { kind: "solid", solid: kerbSolid(track, side), surface: "kerb", paint: "hidden" },
    ),
    ...(def.lakes ?? []).filter((l) => l.frozen).map((l): Piece => ({ kind: "solid", solid: iceSheet(l), surface: "ice", paint: "hidden" })),
    ...stoneSolids(stones),
    ...barriers.map((b): Piece => ({ kind: "solid", solid: barrierSolid(b), surface: "concrete", paint: "hidden" })),
  ];
  return {
    id: def.id,
    name: def.name,
    theme: def.theme,
    pieces,
    props: rally ? rallyProps(track, terrain, barriers) : trackProps(track),
    scatter: rally ? furnish(track, terrain, rivers, rallyScatter(track, terrain, rivers)) : scatter(track, terrain, rivers),
    barriers,
    spawn: track.gridSlot(0),
    track,
    terrain,
    seaLevel: def.seaLevel ?? null,
    lakes: def.lakes ?? [],
    rivers,
    stones,
  };
}

function roadSolid(track: Track) {
  const across = [1, 0.5, 0, -0.5, -1];
  return loft(
    track.samples.map((s) => [
      track.point(s, -s.halfWidth, -ROAD_DEPTH),
      track.point(s, s.halfWidth, -ROAD_DEPTH),
      ...across.map((k) => track.point(s, k * s.halfWidth)),
    ]),
    true,
  );
}

/** A disc of ice filling a lake, tucked slightly into its banks. */
function iceSheet(lake: Lake) {
  const rim = (y: number) =>
    Array.from({ length: 40 }, (_, i) => {
      const a = (i / 40) * Math.PI * 2;
      return new Vector3(lake.x + Math.cos(a) * lake.radius * 1.02, y, lake.z + Math.sin(a) * lake.radius * 1.02);
    });
  return loft([rim(lake.level - 0.6), rim(lake.level)]);
}

/** Height of the kerb above the road plane at its outer edge. */
export const KERB_HEIGHT = 0.06;

/** Kerbs line both sides of the whole lap, from the road edge to the wall. */
function kerbSolid(track: Track, side: -1 | 1) {
  const out = track.def.runoff;
  return loft(
    track.samples.map((s) => {
      const at = (lateral: number, above: number) => track.point(s, side * (s.halfWidth + lateral), above);
      return [at(-0.05, -0.5), at(out + 0.1, -0.5), at(out + 0.1, KERB_HEIGHT), at(-0.05, 0.01)];
    }),
    true,
  );
}

/** Groups consecutive true values into runs of indices, joining a run that crosses the start line. */
function runsOf(flags: readonly boolean[]): number[][] {
  const runs: number[][] = [];
  flags.forEach((on, i) => {
    if (!on) return;
    const last = runs.at(-1);
    if (last && last.at(-1) === i - 1) last.push(i);
    else runs.push([i]);
  });
  const first = runs[0];
  const last = runs.at(-1);
  if (first && last && first !== last && first[0] === 0 && last.at(-1) === flags.length - 1) {
    runs[0] = [...last, ...first];
    runs.pop();
  }
  return runs;
}

/** Low walls along both edges. They break off only where another piece of road is in the way. */
function buildBarriers(track: Track): Barrier[] {
  const { def, samples } = track;
  const n = samples.length;
  const out: Barrier[] = [];
  for (const side of SIDES) {
    const placed = samples.map((s) => {
      const p = track.point(s, side * (s.halfWidth + def.runoff));
      return p.setY(p.y - s.lift);
    });
    const clear = placed.map((p) =>
      samples.every(
        (s) =>
          Math.abs(s.position.y - p.y) > 4 ||
          Math.hypot(s.position.x - p.x, s.position.z - p.z) > s.halfWidth + def.runoff * 0.75,
      ),
    );
    for (const run of runsOf(clear)) {
      if (run.length < 5) continue;
      const points = run.map((i) => placed[i] ?? new Vector3());
      out.push({ points, side, loop: run.length === n, bridge: run.map((i) => track.at(i).bridge) });
    }
  }
  return out;
}

function barrierSolid(barrier: Barrier) {
  const { points } = barrier;
  return loft(
    points.map((p, i) => {
      const next = points[i + 1] ?? (barrier.loop ? points[0] : p) ?? p;
      const last = points[i - 1] ?? (barrier.loop ? points.at(-1) : p) ?? p;
      const along = next.clone().sub(last).setY(0).normalize();
      const across = new Vector3(-along.z, 0, along.x).multiplyScalar(barrier.side);
      const at = (o: number, y: number) => p.clone().addScaledVector(across, o).setY(p.y + y);
      return [at(0, -1), at(BARRIER_THICKNESS, -1), at(BARRIER_THICKNESS, BARRIER_HEIGHT), at(0, BARRIER_HEIGHT)];
    }),
    barrier.loop,
  );
}

/** Rally stages dress their roadside in verge.ts. */
const THEME_PROPS: Partial<Record<ThemeName, readonly PropKind[]>> = {
  coast: ["cone", "barrel"],
  autumn: ["bale", "cone"],
  alpine: ["barrel", "cone"],
  docks: ["crate", "barrel", "crate"],
};
const MAX_PROPS = 120;

/** Things to clip, standing on the kerb against the outside wall of the corners. */
function trackProps(track: Track): PropSpawn[] {
  const { def, samples } = track;
  const random = seeded(def.terrain.seed);
  const out: PropSpawn[] = [];
  const kinds = THEME_PROPS[def.theme] ?? [];
  let last = -99;
  for (const s of samples) {
    const sharp = Math.abs(s.curvature);
    const peak = sharp > 1 / 30 && [-4, -2, 2, 4].every((k) => Math.abs(track.at(s.index + k).curvature) <= sharp + 1e-4);
    if (!peak || s.index - last < 12 || s.bridge || out.length > MAX_PROPS - 9) continue;
    last = s.index;
    if (random() < 0.25) continue;
    const kind = random() < 0.6 ? "tyre" : (kinds[Math.floor(random() * kinds.length)] ?? "cone");
    const size = PROPS[kind];
    const half = "half" in size ? size.half.y : size.halfHeight;
    const reach = "half" in size ? size.half.z : size.radius;
    const levels = kind === "tyre" ? 3 : kind === "cone" ? 1 : 2;
    for (let k = 0; k < 3; k++) {
      const at = track.at(s.index + 1 + k);
      const p = track.point(at, -Math.sign(s.curvature) * (at.halfWidth + def.runoff - reach - 0.12), KERB_HEIGHT);
      const heading = Math.atan2(at.right.x, at.right.z);
      for (let level = 0; level < levels; level++) {
        const position = p.clone().setY(p.y + half * (1 + level * 2) + 0.01);
        out.push({ kind, position, rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), heading) });
      }
    }
  }
  return out;
}

const THEME_SCATTER: Partial<Record<ThemeName, { kinds: readonly ScatterKind[]; density: number; rocks: number }>> = {
  coast: { kinds: ["palm", "broadleaf", "palm", "pine"], density: 0.36, rocks: 0.07 },
  autumn: { kinds: ["broadleaf", "broadleaf", "broadleaf", "pine"], density: 0.6, rocks: 0.05 },
  alpine: { kinds: ["pine", "pine", "pine", "pine"], density: 0.55, rocks: 0.08 },
  docks: { kinds: ["container"], density: 0.62, rocks: 0 },
};

/** Fixed scenery big enough to crash into. */
function scatter(track: Track, terrain: Terrain, rivers: readonly RiverCourse[]): ScatterItem[] {
  const { def } = track;
  const growth = THEME_SCATTER[def.theme];
  if (!growth) return [];
  const { kinds, density, rocks } = growth;
  const random = seeded(def.terrain.seed * 7 + 1);
  const out: ScatterItem[] = [];
  const docks = def.theme === "docks";
  const pitch = docks ? 15 : 6.5;
  const width = (terrain.columns - 1) * terrain.cell;
  const depth = (terrain.rows - 1) * terrain.cell;

  const stand = grandstand(track, terrain);
  if (stand) out.push(stand);

  for (let z = pitch; z < depth - pitch; z += pitch) {
    for (let x = pitch; x < width - pitch; x += pitch) {
      const jitter = docks ? 0 : pitch * 0.85;
      const wx = terrain.originX + x + (random() - 0.5) * jitter;
      const wz = terrain.originZ + z + (random() - 0.5) * jitter;
      const roll = random(), pick = random(), size = random(), turn = random();
      const d = terrain.distanceToRoad(wx, wz);
      const clearance = def.runoff + (docks ? 7 : 2.6);
      const y = terrain.heightAt(wx, wz);
      if (d < clearance || d > 92) continue;
      if (def.seaLevel !== undefined && y < def.seaLevel + 0.5) continue;
      if (def.lakes?.some((l) => Math.hypot(wx - l.x, wz - l.z) < l.radius * (l.walled ? 1.75 : 1.15))) continue;
      if (rivers.some((river) => river.keepsClear(wx, wz))) continue;
      if (terrain.normalAt(wx, wz).y < 0.72) continue;
      if (stand && Math.hypot(wx - stand.position.x, wz - stand.position.z) < 17) continue;
      const clump = docks ? 1 : clamp((noise(wx / 26, wz / 26, def.terrain.seed + 3) - 0.3) * 2.4, 0, 1);
      if (roll < rocks * 0.5) {
        out.push({ kind: "rock", position: new Vector3(wx, y - 0.25, wz), yaw: turn * 6.28, scale: 0.7 + size * 1.5, variant: pick });
      } else if (roll < density * clump) {
        const kind = kinds[Math.floor(pick * kinds.length)] ?? "pine";
        const yaw = docks ? (turn < 0.5 ? 0 : Math.PI / 2) : turn * 6.28;
        out.push({ kind, position: new Vector3(wx, y, wz), yaw, scale: docks ? 1 : 0.75 + size * 0.6, variant: pick });
      }
    }
  }
  return out;
}

/** One stand beside the start line, on whichever side has room for it. */
function grandstand(track: Track, terrain: Terrain): ScatterItem | null {
  const s = track.atDistance(8);
  for (const side of SIDES) {
    const p = track.point(s, side * (s.halfWidth + track.def.runoff + 6));
    const back = track.point(s, side * (s.halfWidth + track.def.runoff + 14));
    if (terrain.distanceToRoad(back.x, back.z) < 8 || terrain.heightAt(back.x, back.z) < (track.def.seaLevel ?? -99) + 0.4) continue;
    const toRoad = s.right.clone().multiplyScalar(-side);
    return { kind: "grandstand", position: p.setY(terrain.heightAt(p.x, p.z)), yaw: Math.atan2(-toRoad.x, -toRoad.z), scale: 1, variant: 0 };
  }
  return null;
}
