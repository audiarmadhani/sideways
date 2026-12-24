import { Color, DoubleSide, Mesh, type Object3D, Vector3 } from "three";
import { mix, seeded } from "../../sim/random";
import type { Terrain } from "../../sim/track/terrain";
import type { Level } from "../../sim/level";
import { type Data4, MeshBuilder, sweep } from "./mesh";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";

/** Runs from its foot on land out over the water, towards -Z unless turned. */
interface Jetty {
  readonly x: number;
  readonly z: number;
  readonly yaw?: number;
  readonly length: number;
  readonly water: number;
}
interface Boat {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly paint: string;
  /** Height of the water it floats on. Leave out for one that was pulled up on land. */
  readonly water?: number;
  readonly scale?: number;
}
interface Shore {
  readonly jetties: readonly Jetty[];
  readonly boats: readonly Boat[];
  /** Bleached logs washed up along the waterline of this height. */
  readonly driftwood?: { readonly water: number; readonly count: number };
}

/** What people and the sea have left at the water's edge, by track. */
const SHORES: Readonly<Record<string, Shore>> = {
  coral: {
    jetties: [{ x: -58, z: 106, length: 15, water: 0.6 }],
    boats: [
      { x: -55.4, z: 95, yaw: 0.15, paint: "#8f4a3c", water: 0.6 }, { x: -60.8, z: 93, yaw: 2.9, paint: "#d8d2c2", water: 0.6 },
      { x: -72, z: 104.6, yaw: 1.1, paint: "#4f7a80" }, { x: -76, z: 105.2, yaw: 1.4, paint: "#c9a25c" }, { x: 93, z: 105.4, yaw: 0.7, paint: "#d8d2c2" },
    ],
    driftwood: { water: 0.6, count: 26 },
  },
  maple: { jetties: [{ x: -96, z: 42, length: 8, water: 5.7 }], boats: [{ x: -93.4, z: 35, yaw: 0.2, paint: "#5f7466", water: 5.7 }], driftwood: { water: 5.7, count: 5 } },
  timber: { jetties: [{ x: 38, z: 120, length: 11, water: 1.9 }], boats: [{ x: 40.7, z: 111, yaw: 3, paint: "#8f4a3c", water: 1.9 }], driftwood: { water: 1.9, count: 12 } },
  docks: {
    jetties: [{ x: 57, z: 10, yaw: Math.PI, length: 24, water: 0.8 }],
    boats: [
      { x: 61, z: 15, yaw: 0.05, paint: "#3f5f78", water: 0.8, scale: 1.7 }, { x: 60.8, z: 24, yaw: -0.06, paint: "#a5a196", water: 0.8, scale: 1.5 }, { x: 74, z: 33, yaw: 1.55, paint: "#8a4a3a", water: 0.8, scale: 2 },
    ],
  },
};

export function buildShore(level: Level, terrain: Terrain, context: SurfaceContext, trash: Trash): Object3D[] {
  const shore = SHORES[level.id];
  if (!shore) return [];
  const mesh = new MeshBuilder();
  const random = seeded(19);
  for (const jetty of shore.jetties) addJetty(mesh, terrain, jetty, random);
  for (const boat of shore.boats) addBoat(mesh, terrain, boat);
  if (shore.driftwood) addDriftwood(mesh, terrain, shore.driftwood.water, shore.driftwood.count, random);
  const wood = new Mesh(trash.keep(mesh.build()), trash.keep(woodMaterial(context)));
  wood.castShadow = wood.receiveShadow = true;
  return [wood];
}

const WEATHERED = new Color("#8d8373");
const BLEACHED = new Color("#b3a994");

/** vA.x: how worn, vA.y: a shade of its own. vB: colour. */
const dressed = (colour: Color, worn: number, shade: number): readonly [Data4, Data4] => [[worn, shade, 0, 0], [colour.r, colour.g, colour.b, 0]];

function addJetty(mesh: MeshBuilder, terrain: Terrain, { x, z, yaw = 0, length, water }: Jetty, random: () => number): void {
  const ahead = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const side = new Vector3(-ahead.z, 0, ahead.x);
  const deck = water + 0.75;
  const at = (along: number, across: number, y: number) => new Vector3(x, y, z).addScaledVector(ahead, along).addScaledVector(side, across);
  for (let along = 0; along < length; along += 0.31) {
    const plank = side.clone().multiplyScalar(0.98 + random() * 0.09);
    mesh.box(at(along, (random() - 0.5) * 0.06, deck + (random() - 0.5) * 0.02), plank, new Vector3(0, 0.035, 0), ahead.clone().multiplyScalar(-0.14), ...dressed(WEATHERED, 1, random()));
  }
  for (let along = 0.4; along < length + 0.4; along += 2.6) {
    for (const across of [-0.95, 0.95]) {
      const foot = at(along, across, 0);
      const bottom = Math.min(terrain.heightAt(foot.x, foot.z), water) - 0.8;
      const top = deck + (random() < 0.5 ? 0.55 : 0.15);
      mesh.box(foot.setY((top + bottom) / 2), new Vector3(0.09, 0, 0), new Vector3(0, (top - bottom) / 2, 0), new Vector3(0, 0, 0.09), ...dressed(WEATHERED, 1, random() * 0.6));
    }
  }
}

function addBoat(mesh: MeshBuilder, terrain: Terrain, { x, z, yaw, paint, water, scale = 1 }: Boat): void {
  const ahead = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const side = new Vector3(-ahead.z, 0, ahead.x);
  const base = water === undefined ? terrain.heightAt(x, z) + 0.02 : water - 0.16 * scale;
  // Pulled up on land it lies over on one side.
  const list = water === undefined ? 0.24 : 0;
  const at = (along: number, across: number, up: number) =>
    new Vector3(x, base + (up + across * list + (list > 0 ? 0.12 : 0)) * scale, z).addScaledVector(ahead, along * scale).addScaledVector(side, across * scale);
  const hull = new Color(paint);
  const stations = 10;
  /** Outside from rail to rail, then back along the inside. */
  const section = (beam: number, depth: number, sheer: number): (readonly [number, number])[] => [
    [-beam, sheer], [-beam * 0.86, sheer - depth * 0.55], [-beam * 0.45, sheer - depth], [beam * 0.45, sheer - depth], [beam * 0.86, sheer - depth * 0.55], [beam, sheer],
    [beam * 0.9, sheer], [beam * 0.76, sheer - depth * 0.5], [beam * 0.4, sheer - depth * 0.86], [-beam * 0.4, sheer - depth * 0.86], [-beam * 0.76, sheer - depth * 0.5], [-beam * 0.9, sheer], [-beam, sheer],
  ];
  sweep(mesh, {
    rings: Array.from({ length: stations + 1 }, (_, i) => {
      const k = i / stations;
      const along = mix(-1.75, 1.95, k);
      const beam = 0.72 * (k < 0.55 ? mix(0.78, 1, k / 0.55) : Math.sqrt(Math.max(0.004, 1 - ((k - 0.55) / 0.45) ** 2)));
      const sheer = 0.56 + 0.2 * k * k;
      return section(beam, mix(0.5, 0.42 + 0.2 * k, k), sheer).map(([across, up]) => at(along, across, up));
    }),
    data: (_, j) => dressed(j > 6 && j < 12 ? WEATHERED : hull, j > 6 ? 0.8 : 0.25, 0.6),
  });
  const thwart = (along: number, beam: number) =>
    mesh.box(at(along, 0, 0.42), side.clone().multiplyScalar(beam * scale), new Vector3(0, 0.025 * scale, 0), ahead.clone().multiplyScalar(-0.13 * scale), ...dressed(WEATHERED, 0.8, 0.8));
  thwart(-0.85, 0.6);
  thwart(0.35, 0.64);
  mesh.box(at(-1.75, 0, 0.36), side.clone().multiplyScalar(0.52 * scale), new Vector3(0, 0.2 * scale, 0), ahead.clone().multiplyScalar(-0.03 * scale), ...dressed(hull, 0.25, 0.6));
}

/** Logs scattered where the last high water left them. */
function addDriftwood(mesh: MeshBuilder, terrain: Terrain, water: number, count: number, random: () => number): void {
  const width = (terrain.columns - 1) * terrain.cell;
  const depth = (terrain.rows - 1) * terrain.cell;
  let left = count;
  for (let tries = 0; tries < 9000 && left > 0; tries++) {
    const p = new Vector3(terrain.originX + random() * width, 0, terrain.originZ + random() * depth);
    const above = terrain.heightAt(p.x, p.z) - water;
    const road = terrain.distanceToRoad(p.x, p.z);
    if (above < 0.15 || above > 0.8 || road < 4 || road > 40 || terrain.normalAt(p.x, p.z).y < 0.93) continue;
    left--;
    const heading = random() * Math.PI * 2;
    const length = mix(1.2, 4.2, random() ** 2);
    const girth = mix(0.07, 0.2, random()) * Math.sqrt(length / 2);
    const bend = (random() - 0.5) * 0.9;
    const along = new Vector3(Math.cos(heading), 0, Math.sin(heading));
    const across = new Vector3(-along.z, 0, along.x);
    const sides = 7;
    const shade = random();
    sweep(mesh, {
      rings: Array.from({ length: 6 }, (_, i) => {
        const k = i / 5;
        const middle = p.clone().addScaledVector(along, (k - 0.5) * length).addScaledVector(across, bend * Math.sin(k * Math.PI));
        const radius = girth * mix(1, 0.35, k) * (0.9 + 0.2 * random());
        middle.y = terrain.heightAt(middle.x, middle.z) + radius * 0.7;
        return Array.from({ length: sides + 1 }, (_unused, j) => {
          const a = (j / sides) * Math.PI * 2;
          return middle.clone().addScaledVector(across, Math.cos(a) * radius).setY(middle.y + Math.sin(a) * radius);
        });
      }),
      data: () => dressed(BLEACHED, 1, shade),
      round: true,
    });
  }
}

function woodMaterial(context: SurfaceContext) {
  return surfaceMaterial(context, {
    name: "shore",
    settings: { side: DoubleSide },
    surface: /* glsl */ `
      float grain = shades(vec2(vWorld.x + vWorld.y * 0.7, vWorld.z) / 1.7).g;
      float wear = shades(vWorld.xz / 2.3 + vWorld.y * 0.3).r;
      s.colour = vB.rgb * (0.62 + 0.4 * grain) * (0.72 + 0.45 * vA.y);
      s.colour = mix(s.colour, vec3(0.24, 0.21, 0.17) * (0.6 + 0.6 * grain), smoothstep(0.6, 0.75, wear) * (1.0 - vA.x) * 0.7);
      s.rough = mix(0.6, 0.9, vA.x);
      #ifdef RAIN
        s.colour *= 0.62;
        s.rough = 0.4;
      #endif
      #ifdef SNOW
        coverInSnow(s, smoothstep(0.6, 0.9, vUpward.y) * 0.95);
      #endif`,
  });
}
