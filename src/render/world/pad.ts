import {
  BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, type Material, Mesh, type Object3D, PlaneGeometry, RingGeometry, Shape, ShapeGeometry,
} from "three";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { BRIDGE, JUMP, type Level, type Paint, type Piece, SKIDPAD } from "../../sim/level";
import { groundMaterial } from "./ground";
import { ROAD_FUNCTIONS } from "./road";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";
import { ICE_SURFACE } from "./water";

/** The open test pad: plain pieces with materials laid over them. */
export function buildPad(level: Level, context: SurfaceContext, trash: Trash): Object3D[] {
  const materials = padMaterials(context, trash);
  const out: Object3D[] = level.pieces.flatMap((piece) => {
    const material = materials[piece.paint];
    if (!material) return [];
    const mesh = new Mesh(trash.keep(pieceGeometry(piece)), material);
    mesh.castShadow = piece.kind === "solid" || piece.paint === "barrier";
    mesh.receiveShadow = true;
    return [mesh];
  });
  // Grass that runs on past the walls to the horizon.
  const field = new Mesh(trash.keep(withData(new PlaneGeometry(1800, 1800).rotateX(-Math.PI / 2).translate(0, -0.2, 0), () => [80, 50, 0, 0])), materials.grass ?? undefined);
  field.receiveShadow = true;
  const markings = new Mesh(trash.keep(markingGeometry(level)), trash.keep(markingMaterial(context)));
  markings.receiveShadow = true;
  markings.renderOrder = 1;
  return [...out, field, markings];
}

function padMaterials(context: SurfaceContext, trash: Trash): Record<Paint, Material | null> {
  const make = (name: string, surface: string, functions = "") => trash.keep(surfaceMaterial(context, { name: `pad:${name}`, surface, functions }));
  const concrete = make("concrete", CONCRETE);
  return {
    asphalt: make(
      "asphalt",
      /* glsl */ `
        s = asphalt();
        vec2 square = (abs(fract(vWorld.xz / 20.0) - 0.5) - 0.5) * 20.0;
        s.colour = mix(s.colour, vec3(0.32), max(band(square.x, 0.05), band(square.y, 0.05)) * 0.28 * paintLeft());
        weather(s, 1.0);`,
      ROAD_FUNCTIONS,
    ),
    ramp: make(
      "ramp",
      /* glsl */ `
        s = asphalt();
        s.colour = s.colour * 1.9 + 0.012;
        float side = 1.0 - smoothstep(0.3, 0.5, vUpward.y);
        s.colour = mix(s.colour, vec3(0.24, 0.235, 0.225) * (0.7 + 0.5 * shades(vec2(vWorld.x + vWorld.z, vWorld.y) / 7.0).r), side);
        // Orange and black bands on the lip of the jump.
        float toLip = vWorld.z - 40.0;
        float lip = step(abs(vWorld.x - ${JUMP.x.toFixed(1)}), ${(JUMP.width / 2).toFixed(1)}) * step(0.0, toLip) * step(toLip, 2.4) * (1.0 - side);
        s.colour = mix(s.colour, mix(vec3(0.68, 0.13, 0.012), vec3(0.01), step(0.8, mod(toLip, 1.6))), lip);
        weather(s, 1.0 - side);`,
      ROAD_FUNCTIONS,
    ),
    grass: trash.keep(groundMaterial("coast", context)),
    ice: make("ice", ICE_SURFACE),
    concrete,
    barrier: make(
      "barrier",
      /* glsl */ `
        ${CONCRETE}
        // vA.x: metres along a curved wall, below zero for the plain outer walls.
        vec3 stripe = mix(vec3(0.48, 0.012, 0.02), vec3(0.76, 0.735, 0.67), step(1.0, mod(vA.x / 2.0, 2.0)));
        float left = smoothstep(0.2, 0.36, shades(vec2(vA.x + vWorld.y, vWorld.y) / 4.0).r);
        s.colour = mix(s.colour, stripe, step(0.0, vA.x) * left);`,
    ),
    hidden: null,
  };
}

const CONCRETE = /* glsl */ `
  float grain = shades(vec2(vWorld.x + vWorld.z, vWorld.y) / 2.3).g;
  s.colour = mix(vec3(0.17, 0.17, 0.165), vec3(0.33, 0.325, 0.31), shades(vWorld.xz / 13.0 + vWorld.y * 0.05).a) * (0.8 + 0.4 * grain);
  s.rough = 0.72;
  #ifdef RAIN
    s.colour *= 0.65;
    s.rough = 0.4;
  #endif
  #ifdef SNOW
    coverInSnow(s, smoothstep(0.6, 0.95, vUpward.y) * 0.95);
  #endif`;

function pieceGeometry(piece: Piece): BufferGeometry {
  if (piece.kind === "box") {
    const g = new BoxGeometry(piece.half.x * 2, piece.half.y * 2, piece.half.z * 2).translate(piece.center.x, piece.center.y, piece.center.z);
    if (piece.paint === "asphalt") return withData(g, (x, z) => [z + 500, x, 999, 0]);
    return withData(g, () => (piece.paint === "grass" ? [80, 50, 0, 0] : [-1, 0, 0, 0]));
  }
  const { vertices, indices, along } = piece.solid;
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(vertices, 3));
  const striped = piece.paint === "barrier";
  const data = new Float32Array(along.length * 4);
  along.forEach((d, i) => data.set(striped ? [d, 0, 0, 0] : [(vertices[i * 3 + 2] ?? 0) + 500, vertices[i * 3] ?? 0, 999, 0], i * 4));
  g.setAttribute("dataA", new BufferAttribute(data, 4));
  g.setAttribute("dataB", new BufferAttribute(new Float32Array(along.length * 4), 4));
  g.setIndex(new BufferAttribute(indices, 1));
  const creased = toCreasedNormals(g, 0.5);
  g.dispose();
  return creased;
}

function withData(g: BufferGeometry, data: (x: number, z: number) => readonly [number, number, number, number]): BufferGeometry {
  const position = g.getAttribute("position");
  const first = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) first.set(data(position.getX(i), position.getZ(i)), i * 4);
  g.setAttribute("dataA", new BufferAttribute(first, 4));
  g.setAttribute("dataB", new BufferAttribute(new Float32Array(position.count * 4), 4));
  return g;
}

function markingMaterial(context: SurfaceContext): Material {
  return surfaceMaterial(context, {
    name: "pad:paint",
    settings: { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
    surface: /* glsl */ `
      s.colour = vec3(0.80, 0.79, 0.74);
      s.alpha = smoothstep(0.2, 0.42, shades(vWorld.xz / 4.1).r * 0.55 + shades(turned(vWorld.xz) / 1.7).g * 0.45) * 0.95;
      #ifdef RAIN
        s.alpha *= 1.0 - 0.75 * smoothstep(0.015, 0.09, puddleAt(vWorld.xz));
      #endif`,
  });
}

function markingGeometry(level: Level): BufferGeometry {
  const flat = (g: BufferGeometry, x: number, z: number) => g.rotateX(-Math.PI / 2).translate(x, 0.012, z).toNonIndexed();
  const line = (x: number, z: number, w: number, d: number) => flat(new PlaneGeometry(w, d), x, z);
  const { x, z } = level.spawn.position;
  const shapes = [
    flat(new RingGeometry(SKIDPAD.radius, SKIDPAD.radius + 0.25, 96), SKIDPAD.x, SKIDPAD.z),
    flat(new RingGeometry(6, 6.25, 64), SKIDPAD.x, SKIDPAD.z),
    flat(new CircleGeometry(0.5, 24), SKIDPAD.x, SKIDPAD.z),
    // Starting box
    line(x, z - 3.2, 3.6, 0.2), line(x - 1.7, z - 1.2, 0.2, 4), line(x + 1.7, z - 1.2, 0.2, 4),
    // Arrows leading to the jump and the bridge
    ...([[JUMP.x, 104], [BRIDGE.x, 108]] as const).flatMap(([at, from]) => [0, 1, 2, 3].map((i) => flat(chevron(), at, from - i * 5))),
  ];
  const merged = mergeGeometries(shapes);
  for (const shape of shapes) shape.dispose();
  return withData(merged, () => [0, 0, 0, 0]);
}

function chevron(): BufferGeometry {
  const s = new Shape();
  s.moveTo(-2, -1);
  s.lineTo(0, 1);
  s.lineTo(2, -1);
  s.lineTo(2, -0.1);
  s.lineTo(0, 1.9);
  s.lineTo(-2, -0.1);
  s.closePath();
  return new ShapeGeometry(s);
}
