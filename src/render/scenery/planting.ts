import { type BufferGeometry, Color, type Group, Vector3 } from "three";
import { isDoubleStack, SCATTER_KINDS, SCATTER_SHAPES, type ScatterItem } from "../../sim/level";
import { mix, noise, seeded } from "../../sim/random";
import { blockOf, Field, type Placement, type Viewpoint } from "./instances";
import { blend, type Palette } from "./look";
import type { ThemeName } from "../../sim/track/definition";
import type { Dress } from "./material";
import type { Site } from "./site";
import { container, outcrop, OUTCROP_REACH, OUTCROP_SHAPES, rock, ROCK_SHAPES } from "./solids";
import { baobab, BAOBAB_SHAPES, broadleaf, BROADLEAF_SHAPES, type Detail, palm, PALM_SHAPES, pine, PINE_SHAPES, type Species } from "./trees";
import type { Composition } from "./groups";

/** Beyond this distance from the camera, trees switch to a simpler model. */
const SWITCH = 88;
const HORIZON = 420;

const STEEL_PAINT: Palette = ["#8f5446", "#4b647e", "#a37e52", "#56766a", "#84888b", "#a39358", "#6e4d47", "#647f8f", "#bdb9ae", "#6a6673"].map((h) => new Color(h));

function mossOn(theme: ThemeName): Color | null {
  switch (theme) {
    case "coast":
    case "savanna":
      return new Color("#69703c");
    case "autumn":
    case "forest":
      return new Color("#6f6a3c");
    case "alpine":
    case "docks":
      return null;
    default: {
      const unknown: never = theme;
      throw new Error(`Unknown theme ${String(unknown)}`);
    }
  }
}

const SPECIES: Record<ThemeName, Species> = { coast: "round", autumn: "maple", alpine: "round", docks: "round", forest: "birch", savanna: "acacia" };

interface Model {
  readonly shapes: number;
  readonly build: (shape: number, detail: Detail) => BufferGeometry;
  /** Size of the model at scale 1, for culling. */
  readonly reach: number;
  /** Bends in the wind, and has a simpler model for further away. */
  readonly tree: boolean;
}

function modelOf(kind: Exclude<(typeof SCATTER_KINDS)[number], "grandstand">, site: Site, snowy: boolean): Model {
  switch (kind) {
    case "palm":
      return { shapes: PALM_SHAPES, build: palm, reach: 10.5, tree: true };
    case "broadleaf":
      return { shapes: BROADLEAF_SHAPES, build: (shape, detail) => broadleaf(shape, SPECIES[site.theme], detail), reach: 12, tree: true };
    case "pine":
      return { shapes: PINE_SHAPES, build: (shape, detail) => pine(shape, { slim: site.theme === "forest", snowy }, detail), reach: 15, tree: true };
    case "baobab":
      return { shapes: BAOBAB_SHAPES, build: baobab, reach: 9, tree: true };
    case "rock":
      return { shapes: ROCK_SHAPES, build: (shape) => rock(shape, mossOn(site.theme)), reach: 1.6, tree: false };
    case "container":
      return { shapes: 1, build: container, reach: 6.4, tree: false };
    default: {
      const unknown: never = kind;
      throw new Error(`Unknown scenery ${String(unknown)}`);
    }
  }
}

/** Trees, rocks and containers: those of `level.scatter`, and the groups added for looks. */
export class Planting {
  private readonly fields: Field[] = [];

  constructor(site: Site, groups: Composition, snowy: boolean, dress: { readonly still: Dress; readonly supple: Dress }, group: Group) {
    for (let shape = 0; shape < OUTCROP_SHAPES; shape++) {
      const placed = groups.outcrops.filter((_, i) => i % OUTCROP_SHAPES === shape);
      if (placed.length === 0) continue;
      const field = new Field(outcrop(shape, mossOn(site.theme)), dress.still, { capacity: placed.length, castShadow: true, range: [0, HORIZON] });
      for (const p of placed) field.add(blockOf([{ ...p, up: site.terrain.normalAt(p.position.x, p.position.z) }], OUTCROP_REACH));
      this.fields.push(field);
      group.add(field.mesh);
    }
    const scatter = [...site.level.scatter, ...groups.items];
    for (const kind of SCATTER_KINDS) {
      // The grandstand is built with the trackside.
      if (kind === "grandstand") continue;
      const items = scatter.filter((item) => item.kind === kind);
      const model = modelOf(kind, site, snowy);
      for (let shape = 0; shape < model.shapes; shape++) {
        const placed = items.filter((item) => shapeOf(item, model.shapes) === shape).map((item) => placementsOf(item, site));
        const capacity = placed.reduce((sum, p) => sum + p.length, 0);
        if (capacity === 0) continue;
        const blocks = placed.map((p) => blockOf(p, model.reach));
        const levels: readonly (readonly [Detail, readonly [number, number]])[] = model.tree ? [["near", [0, SWITCH]], ["far", [SWITCH, HORIZON]]] : [["near", [0, HORIZON]]];
        for (const [detail, range] of levels) {
          const field = new Field(model.build(shape, detail), model.tree ? dress.supple : dress.still, { capacity, castShadow: true, range });
          for (const block of blocks) field.add(block);
          this.fields.push(field);
          group.add(field.mesh);
        }
      }
    }
  }

  update(view: Viewpoint): void {
    for (const field of this.fields) field.update(view);
  }

  dispose(): void {
    for (const field of this.fields) field.dispose();
  }
}

/** Two independent rolls from where the item stands, so shape, colour and `variant` don't move together. */
const roll = (item: ScatterItem, salt: number) => seeded(Math.round(item.position.x * 91 + item.position.z * 517) + salt)();
const shapeOf = (item: ScatterItem, shapes: number) => Math.floor(roll(item, 1) * shapes);

function placementsOf(item: ScatterItem, { look, terrain }: Site): Placement[] {
  const { position, yaw, scale } = item;
  const { x, z } = position;
  const drift = noise(x / 34 + 50, z / 34, 71) * 0.6 + roll(item, 2) * 0.4;
  const tint = (colours: Palette) => blend(colours, (drift - 0.15) * 1.4, mix(0.85, 1.15, roll(item, 3)));
  const up = terrain.normalAt(x, z);
  // On a slope the downhill side of the trunk has to reach the ground too.
  const plant = (colours: Palette, girth: number): Placement[] => [{ position: position.clone().setY(position.y - (girth * scale * Math.hypot(up.x, up.z)) / up.y), yaw, scale, tint: tint(colours) }];
  switch (item.kind) {
    case "palm":
      return plant(look.palm, 0.35);
    case "broadleaf":
      return plant(look.broadleaf, 0.35);
    case "pine":
      return plant(look.pine, 0.35);
    case "baobab":
      return plant(look.shrub, 1.2);
    case "rock":
      return [{ position, yaw, scale, up, tint: tint(look.rock) }];
    case "container": {
      const paint = (at: number) => STEEL_PAINT[Math.floor(at * STEEL_PAINT.length) % STEEL_PAINT.length] ?? new Color();
      const below: Placement = { position, yaw, scale, tint: paint(item.variant * 7.3) };
      if (!isDoubleStack(item)) return [below];
      const upper = position.clone().add(new Vector3(0, SCATTER_SHAPES.container.half.y * 2 * scale, 0));
      return [below, { position: upper, yaw: yaw + Math.PI, scale, tint: paint(item.variant * 13.7 + 0.4) }];
    }
    // Built with the trackside
    case "grandstand":
    case "car":
    case "van":
    case "camper":
    case "tent":
    case "logs":
    case "hut":
    case "mound":
    case "post":
      return [];
    default: {
      const unknown: never = item.kind;
      throw new Error(`Unknown scenery ${String(unknown)}`);
    }
  }
}
