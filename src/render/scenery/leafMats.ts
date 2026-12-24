import type { Group } from "three";
import { mix, noise, seeded, smoothstep } from "../../sim/random";
import { leafCover } from "../../sim/surfaces";
import { litter } from "./coverShapes";
import { blockOf, Field, type Placement, type Viewpoint } from "./instances";
import { blend } from "./look";
import type { Dress } from "./material";
import type { Site } from "./site";

/** Handfuls of leaves per square metre where they lie thickest. */
const DENSITY = 0.95;
/** Cross-sections that are drawn or skipped together. */
const STRETCH = 6;

/** Mats of fallen leaves on the road itself, each of one colour, swept towards the edges by the traffic. */
export class LeafMats {
  private readonly field: Field;

  constructor({ track, look }: Site, dress: Dress, reach: number, group: Group) {
    const random = seeded(track.def.terrain.seed * 53 + 7);
    const stretches: Placement[][] = [];
    for (const sample of track.samples) {
      const start = sample.index % STRETCH === 0 || stretches.length === 0;
      const placed = start ? [] : (stretches.at(-1) ?? []);
      if (start) stretches.push(placed);
      const { halfWidth, up } = sample;
      const tries = halfWidth * 2 * track.spacing * DENSITY;
      for (let i = 0; i < tries; i++) {
        const lateral = (random() * 2 - 1) * (halfWidth + track.def.runoff * 0.7);
        const [along, luck, size, turn] = [random(), random(), random(), random()];
        const next = track.at(sample.index + 1);
        const position = track.point(sample, lateral, 0.01).lerp(track.point(next, lateral, 0.01), along);
        const edge = Math.abs(lateral) / halfWidth;
        const drift = smoothstep(0.35, 0.85, leafCover(position.x, position.z)) * mix(0.18, 1, smoothstep(0.35, 0.9, edge));
        if (luck > drift + 0.02) continue;
        const colour = noise(position.x / 34 + 50, position.z / 34, 71) * 0.9 + (size - 0.5) * 0.12;
        placed.push({ position, yaw: turn * Math.PI * 2, scale: mix(0.7, 1.2, size), up, tint: blend(look.broadleaf, colour, mix(0.8, 1.05, turn)) });
      }
    }
    const capacity = Math.max(1, stretches.reduce((sum, s) => sum + s.length, 0));
    this.field = new Field(litter(), dress, { capacity, castShadow: false, reach });
    for (const placed of stretches) if (placed.length > 0) this.field.add(blockOf(placed, 1));
    group.add(this.field.mesh);
  }

  update(view: Viewpoint): void {
    this.field.update(view);
  }

  dispose(): void {
    this.field.dispose();
  }
}
