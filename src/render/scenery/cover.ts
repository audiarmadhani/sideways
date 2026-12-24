import { type BufferGeometry, Color, type Group, Matrix4, Sphere, Vector3 } from "three";
import { clamp, mix, noise, seeded, smoothstep } from "../../sim/random";
import type { ThemeName } from "../../sim/track/definition";
import { VERGE } from "../../sim/track/verge";
import * as shapes from "./coverShapes";
import { Field, type Viewpoint } from "./instances";
import { blendInto, type Look, type Palette, pick, type Random } from "./look";
import type { Dress } from "./material";
import { Patch } from "./patch";
import type { Site } from "./site";

/** Cover is drawn this far around the player and shrinks away over the last quarter. */
export const COVER_REACH = 60;
/** Time to spend per frame on ground the player can't see yet, milliseconds. */
const SPARE_TIME = 1.5;
const MAX_TRIES = 1200;
/** Slopes steeper than this stay bare. */
const STEEPEST = 1.1;
const STEEPEST_EDGE = 3;

/** What the ground is like at one point. */
interface Spot {
  x: number;
  z: number;
  /** Metres to the road edge. */
  road: number;
  /** Metres above nearby water. */
  dry: number;
  /** 0 to 1, slow patches of lush and dry. */
  lush: number;
  /** 0 on open ground, 1 in the middle of a group of trees or rocks. */
  thick: number;
  /** Metres to the edge of a river. */
  bank: number;
  /** Metres the ground drops right in front of here, on the lip of a cliff. */
  crest: number;
}

interface Growth {
  readonly shape: () => BufferGeometry;
  /** Tries per square metre. */
  readonly density: number;
  /** Chance that a try succeeds here. */
  readonly chance: (spot: Spot, site: Site) => number;
  readonly scale: readonly [number, number];
  readonly tint: (out: Color, look: Look, spot: Spot, random: Random) => void;
  /** Radius kept clear of trunks, rocks and walls. */
  readonly girth: number;
  readonly castShadow?: boolean;
  /** Tilts with the ground instead of growing straight up. */
  readonly hugs?: boolean;
  /** Hangs over the edge of drops, facing downhill. */
  readonly trails?: boolean;
}

const jitter = (random: Random, amount: number) => mix(1 - amount, 1 + amount, random());
/** Patches a few metres across, a different set for each salt. */
const clumps = (s: Spot, size: number, salt: number) => noise(s.x / size + salt * 17, s.z / size, 60 + salt);

/** How much undergrowth belongs here: a lot inside groups, with ragged edges, and none on open ground. */
const thicket = (s: Spot, salt: number) => (s.thick <= 0 ? 0 : smoothstep(0.42, 0.62, s.thick * 0.75 + clumps(s, 4.5, salt) * 0.42 - 0.08));

/** Along the back of the walls, in broken stretches. */
const atWall = (s: Spot, site: Site) => smoothstep(site.margin + 1.5, site.margin + 0.5, s.road) * smoothstep(0.42, 0.6, clumps(s, 7, 12));

const lawn: Growth = {
  shape: shapes.grass,
  density: 7.6,
  chance: (s) => smoothstep(0.5, 1.5, s.dry),
  scale: [0.8, 1.3],
  // One slow drift from olive to straw, so a whole field reads as a single calm surface.
  tint: (out, look, s, random) => blendInto(out, look.grass, 1 - s.lush + (random() - 0.5) * 0.12, jitter(random, 0.05)),
  girth: 0.15,
  hugs: true,
};
const meadow: Growth = {
  shape: shapes.tallGrass,
  density: 0.95,
  // Long grass where nobody mows: around the groups, along the walls, and in a few tufts elsewhere.
  chance: (s, site) => Math.max(thicket(s, 1) * 0.7, smoothstep(0.76, 0.9, clumps(s, 9, 1)) * 0.5, atWall(s, site) * 0.8) * smoothstep(0.8, 1.7, s.dry),
  scale: [0.6, 1],
  tint: (out, look, s, random) => blendInto(out, look.grass, 1.1 - s.lush, jitter(random, 0.06)),
  girth: 0.3,
};
/** Drifts of one muted colour that run out from the groups onto the lawn. */
const blooms: Growth = {
  shape: shapes.flowers,
  density: 3.4,
  chance: (s) => smoothstep(0.02, 0.2, s.thick) * smoothstep(0.62, 0.74, noise(s.x / 9 + 31, s.z / 4.5, 62)) * smoothstep(0.95, 0.7, s.thick) * smoothstep(1, 1.6, s.dry),
  scale: [0.7, 1.15],
  tint: (out, look, s, random) => blendInto(out, look.flowers, Math.floor(noise(s.x / 55, s.z / 55, 92) * 1.6 * look.flowers.length) / (look.flowers.length - 1), jitter(random, 0.06)),
  girth: 0.2,
};
const shrubs: Growth = {
  shape: shapes.bush,
  density: 0.42,
  chance: (s) => thicket(s, 3) * 0.85 * smoothstep(1, 1.8, s.dry),
  scale: [0.6, 2],
  tint: (out, look, _s, random) => blendInto(out, look.shrub, random(), jitter(random, 0.08)),
  girth: 0.9,
  castShadow: true,
};
const ferns: Growth = {
  shape: shapes.fern,
  density: 0.5,
  chance: (s) => thicket(s, 4) * smoothstep(1, 1.6, s.dry),
  scale: [0.7, 1.3],
  tint: (out, look, _s, random) => blendInto(out, look.shrub, random() * 0.6, jitter(random, 0.08)),
  girth: 0.6,
};
const rosettes: Growth = {
  shape: shapes.spikes,
  density: 0.22,
  chance: (s) => thicket(s, 5) * smoothstep(0.2, 0.7, s.dry),
  scale: [0.7, 1.4],
  tint: (out, look, _s, random) => blendInto(out, look.palm, random(), jitter(random, 0.08)),
  girth: 0.6,
  castShadow: true,
};
const stones: Growth = {
  shape: shapes.pebbles,
  density: 0.2,
  chance: (s) => Math.max(0.05, thicket(s, 10) * 0.8, smoothstep(1.4, 0.3, s.dry) * 0.9),
  scale: [0.5, 1.6],
  tint: (out, look, _s, random) => blendInto(out, look.rock, random(), jitter(random, 0.1)),
  girth: 0.3,
  hugs: true,
};
const rushes: Growth = {
  shape: shapes.reeds,
  density: 1.6,
  chance: (s, site) => {
    const wet = nearLake(site, s) ? smoothstep(1.1, 0.5, s.dry) : smoothstep(2.6, 1, s.bank);
    return wet > 0 ? wet * smoothstep(0.45, 0.65, clumps(s, 9, 6)) : 0;
  },
  scale: [0.8, 1.25],
  tint: (out, look, _s, random) => blendInto(out, look.shrub, 0.3 + random() * 0.4, jitter(random, 0.08)),
  girth: 0.3,
};
const fallen: Growth = {
  shape: shapes.litter,
  density: 1.5,
  chance: (s, site) => {
    // Thick under the trees, and blown up against the back of the walls in places.
    const under = smoothstep(4.5, 1.5, site.toTree(s.x, s.z));
    const drift = s.road < site.margin + 2.4 ? smoothstep(site.margin + 2.4, site.margin + 0.6, s.road) * smoothstep(0.55, 0.75, clumps(s, 14, 7)) : 0;
    return clamp(under * 0.85 + drift + thicket(s, 7) * 0.8, 0, 1);
  },
  scale: [0.8, 1.35],
  tint: (out, look, s, random) => blendInto(out, look.broadleaf, noise(s.x / 34 + 50, s.z / 34, 71) * 0.8 + random() * 0.15, jitter(random, 0.1)),
  girth: 0.9,
  hugs: true,
};
/** Spills over every edge that is steep enough to be one. */
const trailing: Growth = {
  shape: shapes.overhang,
  density: 1.6,
  chance: (s) => smoothstep(0.9, 1.5, s.crest) * smoothstep(0.5, 1.2, s.dry),
  scale: [0.8, 1.5],
  tint: (out, look, s, random) => blendInto(out, look.grass, 0.9 - s.lush * 0.8, jitter(random, 0.1)),
  girth: 0.3,
  trails: true,
};
const canes: Growth = {
  shape: shapes.bamboo,
  density: 0.05,
  chance: (s) => smoothstep(0.62, 0.7, clumps(s, 16, 13)) * smoothstep(0.1, 0.4, s.thick) * smoothstep(1, 1.8, s.dry) * smoothstep(4, 6, s.road),
  scale: [0.8, 1.15],
  tint: (out, look, _s, random) => blendInto(out, look.grass, random() * 0.4, jitter(random, 0.08)),
  girth: 1,
  castShadow: true,
};

/** The floor of the pine wood: one plant after another takes over, in patches. */
const scrub: Growth = {
  shape: shapes.heath,
  density: 0.38,
  chance: (s) => smoothstep(0.44, 0.6, clumps(s, 8, 14)) * smoothstep(1, 1.6, s.dry),
  scale: [0.7, 1.4],
  tint: (out, look, s, random) => blendInto(out, look.shrub, smoothstep(0.4, 0.7, clumps(s, 15, 15)) * 0.8 + random() * 0.2, jitter(random, 0.1)),
  girth: 0.6,
};
const woodFerns: Growth = { ...ferns, density: 0.42, chance: (s) => smoothstep(0.54, 0.68, clumps(s, 10, 17)) * smoothstep(1, 1.6, s.dry), scale: [0.8, 1.5] };

/** Straw stands in wide drifts with bare red ground between them. */
const strawField: Growth = {
  shape: shapes.straw,
  density: 3.2,
  chance: (s) => smoothstep(0.36, 0.56, clumps(s, 13, 18)) * smoothstep(0.4, 1.1, s.dry),
  scale: [0.7, 1.25],
  tint: (out, look, s, random) => blendInto(out, look.grass, 1 - s.lush + (random() - 0.5) * 0.2, jitter(random, 0.07)),
  girth: 0.25,
};
const thorns: Growth = {
  shape: shapes.thornBush,
  density: 0.05,
  chance: (s) => smoothstep(0.45, 0.65, clumps(s, 11, 19)) * smoothstep(0.8, 1.5, s.dry),
  scale: [0.8, 1.9],
  tint: (out, look, _s, random) => blendInto(out, look.shrub, random(), jitter(random, 0.1)),
  girth: 0.9,
  castShadow: true,
};
const aloes: Growth = {
  shape: shapes.aloe,
  density: 0.045,
  chance: (s) => smoothstep(0.55, 0.7, clumps(s, 9, 20)) * smoothstep(0.6, 1.2, s.dry),
  scale: [0.7, 1.4],
  tint: (out, look, _s, random) => blendInto(out, look.palm, random(), jitter(random, 0.08)),
  girth: 0.6,
  castShadow: true,
};

const winterShrubs: Growth = { ...shrubs, shape: shapes.snowyShrub, density: 0.3 };

const paint = (...hexes: string[]): Palette => hexes.map((h) => new Color(h));
const DRUM_PAINT = paint("#5a7388", "#96594a", "#a58a4c", "#647d69", "#a3a5a5");
const COIL_PAINT = paint("#a08c69", "#93979b", "#97735a");
const PARASOL_PAINT = paint("#c97a68", "#cfa865", "#7aa3a6");

/** Clutter gathers around the stacks and leaves the rest of the quay clear. */
const clutter = (shape: () => BufferGeometry, density: number, girth: number, colours: Palette): Growth => ({
  shape, density, girth, castShadow: true,
  chance: (s) => thicket(s, 8),
  scale: [0.95, 1.05],
  tint: (out, _look, _s, random) => void out.copy(pick(colours, random)),
});

const GROWTH: Record<ThemeName, readonly Growth[]> = {
  coast: [
    lawn, meadow, blooms, shrubs, ferns, rosettes, stones, rushes, canes, trailing,
    {
      shape: shapes.parasol, density: 0.012, girth: 2.2, castShadow: true, scale: [0.95, 1.1],
      chance: (s) => (s.dry > 0.35 && s.dry < 1.3 && s.road > 8 ? 0.6 : 0),
      tint: (out, _look, _s, random) => void out.copy(pick(PARASOL_PAINT, random)),
    },
  ],
  // Its woods are heavy to draw, so the ground makes do with less.
  autumn: [{ ...lawn, density: 6 }, { ...meadow, density: 0.75 }, { ...blooms, density: 0.9 }, { ...shrubs, density: 0.34 }, ferns, stones, rushes, fallen, trailing],
  alpine: [{ ...lawn, density: 1.4, chance: (s) => smoothstep(0.62, 0.8, clumps(s, 9, 9)) }, { ...meadow, density: 0.5 }, winterShrubs],
  docks: [
    { ...lawn, density: 1.4, chance: (s) => smoothstep(0.66, 0.8, clumps(s, 10, 9)), scale: [0.6, 1.1] },
    clutter(shapes.pallets, 0.06, 0.9, paint("#ffffff")),
    clutter(shapes.drums, 0.035, 1, DRUM_PAINT),
    clutter(shapes.coil, 0.028, 0.8, COIL_PAINT),
  ],
  forest: [{ ...lawn, density: 4 }, { ...meadow, density: 0.7 }, { ...blooms, density: 0.8, chance: (s) => smoothstep(0.66, 0.76, clumps(s, 9, 21)) }, scrub, woodFerns, stones, rushes, trailing],
  savanna: [strawField, { ...lawn, density: 2.4, chance: (s) => smoothstep(0.55, 0.3, clumps(s, 13, 18)) * smoothstep(0.5, 0.7, clumps(s, 5, 22)) }, thorns, aloes, stones, rushes, { ...trailing, density: 0.7 }],
};

const nearLake = (site: Site, s: Spot) =>
  site.level.lakes.some((l) => !l.frozen && l.level !== site.level.seaLevel && Math.hypot(s.x - l.x, s.z - l.z) < l.radius * 1.3)
  || site.level.rivers.some((r) => !r.frozen && (r.locate(s.x, s.z)?.outside ?? Infinity) < 2.5);

/** Grass and small things, grown a patch at a time as the player comes near. */
export class Cover {
  private readonly kinds: readonly { readonly growth: Growth; readonly field: Field }[];
  private readonly grown = new Set<number>();
  private readonly size: number;
  // Reused for every patch, because thousands of tufts pass through here while driving.
  private readonly spot: Spot = { x: 0, z: 0, road: 0, dry: 0, lush: 0, thick: 0, bank: 0, crest: 0 };
  private readonly tint = new Color();
  private readonly middle = new Vector3();
  private readonly point = new Vector3();
  private readonly matrices = new Float32Array(MAX_TRIES * 16);
  private readonly colours = new Float32Array(MAX_TRIES * 3);

  constructor(
    private readonly site: Site,
    dress: Dress,
    group: Group,
  ) {
    this.size = Patch.size(site);
    this.kinds = GROWTH[site.theme].map((growth) => {
      // Room for every try to succeed over the most ground a camera can see.
      const capacity = Math.ceil(growth.density * 7500);
      return { growth, field: new Field(growth.shape(), dress, { capacity, castShadow: growth.castShadow ?? false, reach: COVER_REACH }) };
    });
    group.add(...this.kinds.map((k) => k.field.mesh));
  }

  update(view: Viewpoint): void {
    this.growAround(view);
    for (const { field } of this.kinds) field.update(view);
  }

  /** Patches in view are needed now. The rest are prepared bit by bit, nearest first. */
  private growAround({ focus, frustum }: Viewpoint): void {
    const { size, site } = this;
    const { terrain } = site;
    const reach = Math.ceil((COVER_REACH + 14) / size);
    const column = Math.floor((focus.x - terrain.originX) / size);
    const row = Math.floor((focus.z - terrain.originZ) / size);
    const started = performance.now();
    for (let ring = 0; ring <= reach; ring++) {
      for (let i = -ring; i <= ring; i++) {
        for (let k = -ring; k <= ring; k += Math.abs(i) === ring ? 1 : ring * 2) {
          const [c, r] = [column + i, row + k];
          const key = (c + 2048) * 4096 + r + 2048;
          if (this.grown.has(key)) continue;
          this.middle.set(terrain.originX + (c + 0.5) * size, focus.y, terrain.originZ + (r + 0.5) * size);
          this.middle.y = terrain.heightAt(this.middle.x, this.middle.z);
          const needed = (ring - 1) * size < COVER_REACH && frustum.containsPoint(this.middle);
          if (!needed && performance.now() - started > SPARE_TIME) continue;
          this.grown.add(key);
          this.grow(c, r);
        }
      }
    }
  }

  private grow(column: number, row: number): void {
    const { site, size, spot, tint, matrices, colours } = this;
    const { terrain, track, look, margin } = site;
    // Off the map
    if (column < 1 || row < 1 || (column + 2) * size > terrain.columns * terrain.cell || (row + 2) * size > terrain.rows * terrain.cell) return;
    const rally = track.def.style === "rally";
    const patch = new Patch(site, column, row);
    // Entirely road, or too far out to matter
    if (patch.furthest < margin || patch.furthest > 95) return;
    this.kinds.forEach(({ growth, field }, kind) => {
      const random = seeded((column * 73856093) ^ (row * 19349663) ^ (kind * 83492791) ^ track.def.terrain.seed);
      const expected = growth.density * size * size;
      const tries = Math.min(MAX_TRIES, Math.floor(expected) + (random() < expected % 1 ? 1 : 0));
      let count = 0;
      let near: number | undefined;
      let [low, high] = [Infinity, -Infinity];
      for (let i = 0; i < tries; i++) {
        const u = random(), v = random(), luck = random(), scale = mix(growth.scale[0], growth.scale[1], random()), yaw = random() * Math.PI * 2;
        const girth = growth.girth * scale;
        patch.look(u, v);
        spot.road = patch.road();
        if (spot.road - girth < margin) continue;
        spot.x = patch.x + u * size;
        spot.z = patch.z + v * size;
        let y = patch.height();
        // A rally road's soft edge is modelled more finely than the terrain.
        if (rally && spot.road < VERGE) {
          const at = track.locate(this.point.set(spot.x, y, spot.z), near);
          near = at.index;
          y = site.footing(spot.x, spot.z, at.sample);
        }
        spot.dry = patch.dry(spot.x, spot.z, y);
        spot.bank = patch.bank();
        if (spot.dry < 0.12 || spot.bank < girth + 0.4) continue;
        spot.lush = clamp((patch.lush() - 0.25) * 2, 0, 1);
        spot.thick = patch.thick();
        spot.crest = patch.crest();
        if (luck > growth.chance(spot, site)) continue;
        if (site.closeToRoad(spot.road, girth) || site.blocked(spot.x, spot.z, girth * 0.7)) continue;
        // Little is left standing where a crowd has been walking up and down.
        if (site.trodden(spot.x, spot.z) && (girth > 0.3 || (u * 97) % 1 > 0.25)) continue;
        const [leanX, leanZ] = [patch.leanX(), patch.leanZ()];
        if (leanX * leanX + leanZ * leanZ > (growth.trails ? STEEPEST_EDGE : STEEPEST)) continue;
        growth.tint(tint, look, spot, random);
        tint.toArray(colours, count * 3);
        stand(matrices, count * 16, spot.x, y, spot.z, growth.trails ? Math.atan2(leanX, leanZ) + (yaw - Math.PI) * 0.12 : yaw, scale, growth.hugs ? leanX : 0, growth.hugs ? leanZ : 0);
        low = Math.min(low, y);
        high = Math.max(high, y);
        count++;
      }
      if (count === 0) return;
      const centre = new Vector3(patch.x + size / 2, (low + high) / 2, patch.z + size / 2);
      const bounds = new Sphere(centre, Math.hypot(size * 0.71, (high - low) / 2) + 2);
      field.add({ bounds, count, matrices: matrices.slice(0, count * 16), colours: colours.slice(0, count * 3) });
    });
  }

  dispose(): void {
    for (const { field } of this.kinds) field.dispose();
  }
}

const basis = { matrix: new Matrix4(), x: new Vector3(), y: new Vector3(), z: new Vector3() };

/** Writes the matrix of something turned by `yaw`, standing square on ground that leans this way. */
function stand(out: Float32Array, offset: number, px: number, py: number, pz: number, yaw: number, scale: number, leanX: number, leanZ: number): void {
  const { matrix, x, y, z } = basis;
  y.set(leanX, 1, leanZ).normalize();
  z.set(Math.sin(yaw), 0, Math.cos(yaw));
  x.crossVectors(y, z).normalize();
  z.crossVectors(x, y);
  matrix.makeBasis(x.multiplyScalar(scale), y.multiplyScalar(scale), z.multiplyScalar(scale)).setPosition(px, py, pz).toArray(out, offset);
}
