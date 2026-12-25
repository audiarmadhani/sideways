import { Vector3 } from "three";
import { type Level, SCATTER_SHAPES, type ScatterItem } from "../../sim/level";
import { mix, smoothstep } from "../../sim/random";
import type { ThemeName } from "../../sim/track/definition";
import type { RiverSample } from "../../sim/track/river";
import type { Terrain } from "../../sim/track/terrain";
import type { Track, TrackSample } from "../../sim/track/track";
import { VERGE, vergeProfile } from "../../sim/track/verge";
import { type Look, lookOf } from "./look";

/** Nothing stands closer to the road edge than the wall plus this, metres. */
const CLEARANCE = 0.8;
/** The terrain's distance grid is coarse, so stay this much further out. */
const GRID_SLACK = 0.3;
const CELL = 8;
/** Ground this close to a river has to be higher than its water, metres. */
const SPLASH = 1;

/** Something that stands on the ground: round, or a box when it has half sizes. */
interface Obstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly box?: { readonly cos: number; readonly sin: number; readonly halfX: number; readonly halfZ: number };
  readonly leafy: boolean;
}

/** The sharpest point of a bend. */
export interface Corner {
  readonly sample: TrackSample;
  readonly outer: -1 | 1;
}

const cellKey = (cx: number, cz: number) => (cx + 4096) * 8192 + cz + 4096;

/** Rejects a level without a track, such as the test pad. */
export function siteOf(level: Level): Site | null {
  const { track, terrain, theme } = level;
  return track && terrain && theme !== "testpad" ? new Site(level, track, terrain, theme) : null;
}

/** Answers "may something stand here?" for everything the scenery places itself. */
export class Site {
  readonly look: Look;
  /** Smallest allowed distance to a road edge. */
  readonly margin: number;
  readonly corners: readonly Corner[];
  private readonly grid = new Map<number, Obstacle[]>();
  /** Square metres where the crowd has worn down the grass. */
  private readonly worn = new Set<number>();
  private readonly streams = new Map<number, { readonly sample: RiverSample; readonly frozen: boolean }[]>();
  private readonly profiles = new Map<number, readonly number[]>();
  private readonly thickets: { readonly x: number; readonly z: number; readonly radius: number }[] = [];

  constructor(
    readonly level: Level,
    readonly track: Track,
    readonly terrain: Terrain,
    readonly theme: ThemeName,
  ) {
    this.look = lookOf(theme);
    this.margin = track.def.runoff + CLEARANCE;
    this.corners = cornersOf(track);
    for (const { samples, frozen } of level.rivers) for (const sample of samples) this.wet(sample, frozen);
    for (const item of level.scatter) this.claimItem(item);
    for (const { position, size } of level.stones) this.claim(position.x, position.z, Math.max(size.x, size.z) * 0.9);
    if (track.def.style === "rally") {
      // Nobody stands with a rail behind them, so also claim the ground between its ends and the road.
      for (const { points } of level.barriers) for (const p of points) this.claim(p.x, p.z, Math.max(1, terrain.distanceToRoad(p.x, p.z) - 0.7));
      for (const { position: p } of level.props) this.claim(p.x, p.z, 0.75);
    }
  }

  /** Notes a cross-section of a river in every cell it reaches, because looking along a whole river takes too long. */
  private wet(sample: RiverSample, frozen: boolean): void {
    const reach = sample.halfWidth + SPLASH;
    for (let i = Math.floor((sample.x - reach) / CELL); i <= Math.floor((sample.x + reach) / CELL); i++) {
      for (let k = Math.floor((sample.z - reach) / CELL); k <= Math.floor((sample.z + reach) / CELL); k++) {
        const key = cellKey(i, k);
        const cell = this.streams.get(key);
        if (cell) cell.push({ sample, frozen });
        else this.streams.set(key, [{ sample, frozen }]);
      }
    }
  }

  claimItem({ kind, position: { x, z }, yaw, scale }: ScatterItem): void {
    const shape = SCATTER_SHAPES[kind];
    if ("half" in shape) {
      const [halfX, halfZ] = [shape.half.x * scale, shape.half.z * scale];
      this.stand({ x, z, radius: Math.hypot(halfX, halfZ), box: { cos: Math.cos(yaw), sin: Math.sin(yaw), halfX, halfZ }, leafy: false });
    } else {
      this.stand({ x, z, radius: shape.radius * scale, leafy: kind === "broadleaf" });
    }
  }

  /** Undergrowth and clutter gather around here. */
  thicken(x: number, z: number, radius: number): void {
    this.thickets.push({ x, z, radius });
  }

  /** 0 on open ground, 1 in the middle of a group. */
  thickness(x: number, z: number): number {
    let most = 0;
    for (const t of this.thickets) most = Math.max(most, 1 - Math.hypot(x - t.x, z - t.z) / (t.radius * 1.6));
    return smoothstep(0, 0.75, most);
  }

  dense({ x, z }: Vector3): boolean {
    return this.thickness(x, z) > 0;
  }

  private stand(obstacle: Obstacle): void {
    const { x, z, radius } = obstacle;
    for (let i = Math.floor((x - radius) / CELL); i <= Math.floor((x + radius) / CELL); i++) {
      for (let k = Math.floor((z - radius) / CELL); k <= Math.floor((z + radius) / CELL); k++) {
        const key = cellKey(i, k);
        const cell = this.grid.get(key);
        if (cell) cell.push(obstacle);
        else this.grid.set(key, [obstacle]);
      }
    }
  }

  ground(x: number, z: number): Vector3 {
    return new Vector3(x, this.terrain.heightAt(x, z), z);
  }

  /** Height to stand at beside a rally road, on the road itself or its verge. `sample` is the nearest cross-section. */
  footing(x: number, z: number, sample: TrackSample): number {
    const { position: p, forward, right, halfWidth } = sample;
    const [dx, dz] = [x - p.x, z - p.z];
    const level = Math.hypot(forward.x, forward.z);
    const lateral = (dx * right.x + dz * right.z) / Math.hypot(right.x, right.z);
    const rise = ((dx * forward.x + dz * forward.z) / level) * (forward.y / level);
    const out = Math.abs(lateral) - halfWidth;
    if (out <= 0) return p.y + right.y * lateral + rise;
    if (out >= VERGE) return this.terrain.heightAt(x, z);
    const profile = this.profile(sample, lateral < 0 ? -1 : 1);
    const k = (out / VERGE) * (profile.length - 1);
    const i = Math.min(profile.length - 2, Math.floor(k));
    // The coarse terrain shows wherever it is higher than the verge.
    return Math.max(mix(profile[i] ?? p.y, profile[i + 1] ?? p.y, k - i) + rise, this.terrain.heightAt(x, z));
  }

  /** Heights of the verge at even steps from the road edge outwards. */
  private profile(sample: TrackSample, side: -1 | 1): readonly number[] {
    const key = sample.index * 2 + (side > 0 ? 1 : 0);
    const known = this.profiles.get(key);
    if (known) return known;
    const points = vergeProfile(this.track, this.terrain, sample, side);
    const steps = 8;
    const heights = Array.from({ length: steps + 1 }, (_, i) => {
      const out = (i / steps) * VERGE;
      const next = Math.max(1, points.findIndex((p) => p.out >= out));
      const [a, b] = [points[next - 1], points[next]];
      return a && b && b.out > a.out ? mix(a.point.y, b.point.y, (out - a.out) / (b.out - a.out)) : sample.position.y;
    });
    this.profiles.set(key, heights);
    return heights;
  }

  /** Whether someone running can go here: not into a tree, a tent or deep water. */
  passable(x: number, z: number): boolean {
    return !this.blocked(x, z, 0.25) && this.aboveWater(x, z, this.terrain.heightAt(x, z)) > 0.05;
  }

  /** Whether the ground is level enough to stand on, and no cliff begins right beside it. */
  firm(x: number, z: number): boolean {
    return this.terrain.normalAt(x, z).y > 0.8;
  }

  /** Metres the ground at a point stands above nearby water. Infinity where there is none. */
  aboveWater(x: number, z: number, y: number): number {
    const { seaLevel, lakes, rivers } = this.level;
    let above = seaLevel === null ? Infinity : y - seaLevel;
    for (const lake of lakes) {
      const d = Math.hypot(x - lake.x, z - lake.z);
      if (d < lake.radius * 1.4) above = Math.min(above, lake.frozen && d < lake.radius * 1.04 ? -1 : y - lake.level);
    }
    for (const river of rivers) {
      const place = river.locate(x, z);
      if (place && place.outside < 3) above = Math.min(above, y - place.sample.level);
    }
    for (const { sample, frozen } of this.streams.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const d = Math.hypot(x - sample.x, z - sample.z) - sample.halfWidth;
      if (d < SPLASH) above = Math.min(above, frozen && d < 0.2 ? -1 : y - sample.level);
    }
    return above;
  }

  /** Whether a round footprint is off the road and walls, dry, and inside the map. */
  free(x: number, z: number, radius: number): boolean {
    const { terrain } = this;
    if (x < terrain.originX + 4 || z < terrain.originZ + 4) return false;
    if (x > terrain.originX + (terrain.columns - 1) * terrain.cell - 4 || z > terrain.originZ + (terrain.rows - 1) * terrain.cell - 4) return false;
    if (this.closeToRoad(terrain.distanceToRoad(x, z), radius)) return false;
    return this.aboveWater(x, z, terrain.heightAt(x, z)) > 0.12;
  }

  closeToRoad(distance: number, radius: number): boolean {
    return distance - radius < this.margin + GRID_SLACK;
  }

  /** Whether a round footprint runs into a tree trunk, rock, container or something claimed earlier. */
  blocked(x: number, z: number, radius: number): boolean {
    for (let i = Math.floor((x - radius) / CELL); i <= Math.floor((x + radius) / CELL); i++) {
      for (let k = Math.floor((z - radius) / CELL); k <= Math.floor((z + radius) / CELL); k++) {
        for (const obstacle of this.grid.get(cellKey(i, k)) ?? []) if (overlaps(obstacle, x, z, radius)) return true;
      }
    }
    return false;
  }

  /** People walk about here. */
  tread(x: number, z: number): void {
    for (const dx of [-0.6, 0.6]) for (const dz of [-0.6, 0.6]) this.worn.add(cellKey(Math.round(x + dx), Math.round(z + dz)));
  }

  trodden(x: number, z: number): boolean {
    return this.worn.has(cellKey(Math.round(x), Math.round(z)));
  }

  /** Keeps ground cover and later landmarks away. */
  claim(x: number, z: number, radius: number): void {
    this.stand({ x, z, radius, leafy: false });
  }

  /** Metres to the nearest leafy tree, up to about 8. */
  toTree(x: number, z: number): number {
    let best = CELL * CELL;
    const [cx, cz] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let k = cz - 1; k <= cz + 1; k++) {
        for (const o of this.grid.get(cellKey(i, k)) ?? []) if (o.leafy) best = Math.min(best, (o.x - x) ** 2 + (o.z - z) ** 2);
      }
    }
    return Math.sqrt(best);
  }

  /** A point outside the wall, `beyond` metres past its outer face, and the way to the road. */
  beside(sample: TrackSample, side: -1 | 1, beyond: number): { readonly position: Vector3; readonly toRoad: Vector3 } {
    const out = sample.halfWidth + this.track.def.runoff + 0.5 + beyond;
    const p = this.track.point(sample, side * out);
    const toRoad = sample.right.clone().multiplyScalar(-side).setY(0).normalize();
    return { position: this.ground(p.x, p.z), toRoad };
  }
}

/** Turn that points a model's front, its local -Z, along `direction`. */
export const facing = (direction: Vector3) => Math.atan2(-direction.x, -direction.z);

function cornersOf(track: Track): Corner[] {
  const out: Corner[] = [];
  for (const sample of track.samples) {
    const sharp = Math.abs(sample.curvature);
    const peak = sharp > 1 / 30 && [-4, -2, 2, 4].every((k) => Math.abs(track.at(sample.index + k).curvature) <= sharp + 1e-4);
    if (!peak || sample.bridge || sample.index - (out.at(-1)?.sample.index ?? -99) < 10) continue;
    out.push({ sample, outer: sample.curvature > 0 ? -1 : 1 });
  }
  return out;
}

function overlaps({ x, z, radius: size, box }: Obstacle, px: number, pz: number, radius: number): boolean {
  const dx = px - x;
  const dz = pz - z;
  if (dx * dx + dz * dz >= (size + radius) ** 2) return false;
  if (!box) return true;
  const along = Math.max(0, Math.abs(dx * box.cos - dz * box.sin) - box.halfX);
  const across = Math.max(0, Math.abs(dx * box.sin + dz * box.cos) - box.halfZ);
  return along * along + across * across < radius * radius;
}
