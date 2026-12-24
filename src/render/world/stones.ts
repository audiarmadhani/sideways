import { type BufferGeometry, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, type Object3D, Quaternion, Vector3 } from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { noise, seeded } from "../../sim/random";
import type { ThemeName } from "../../sim/track/definition";
import type { Stone } from "../../sim/track/stones";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";

const SHAPES = 4;
/** Stands for "no water here" in the shader. */
const DRY = -1e4;

/** Boulders of all sizes, from pebbles in a stream to sea stacks: a handful of shapes, turned and stretched. */
export function buildStones(stones: readonly Stone[], theme: ThemeName, context: SurfaceContext, trash: Trash): Object3D[] {
  if (stones.length === 0) return [];
  const material = trash.keep(stoneMaterial(theme, context));
  const up = new Vector3(0, 1, 0);
  const matrix = new Matrix4();
  const turn = new Quaternion();
  return Array.from({ length: SHAPES }, (_, shape) => {
    const mine = stones.filter((_stone, i) => i % SHAPES === shape);
    const geometry = trash.keep(boulder(shape + 1));
    // vA.x: height of the water. vA.y: a number of its own for every stone. vA.z: how big it is.
    const data = new Float32Array(mine.length * 4);
    const mesh = new InstancedMesh(geometry, material, mine.length);
    mine.forEach(({ position, size, yaw, water }, i) => {
      mesh.setMatrixAt(i, matrix.compose(position, turn.setFromAxisAngle(up, yaw), size));
      data.set([water ?? DRY, noise(position.x * 3.1, position.z * 3.1, 5), Math.max(size.x, size.y, size.z), 0], i * 4);
    });
    geometry.setAttribute("dataA", new InstancedBufferAttribute(data, 4));
    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = true;
    trash.keep({ dispose: () => void mesh.dispose() });
    return mesh;
  }).filter((mesh) => mesh.count > 0);
}

/** A ball with slices taken off all round, which leaves the flat faces and hard edges of broken rock. */
function boulder(seed: number): BufferGeometry {
  const random = seeded(seed * 31);
  const cuts = Array.from({ length: 13 }, () => {
    const normal = new Vector3(random() * 2 - 1, random() * 1.6 - 0.7, random() * 2 - 1).normalize();
    return { normal, distance: 0.72 + 0.26 * random() };
  });
  const ball = new IcosahedronGeometry(1, 4);
  ball.deleteAttribute("uv");
  ball.deleteAttribute("normal");
  const geometry = mergeVertices(ball);
  ball.dispose();
  const position = geometry.getAttribute("position");
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).normalize();
    let radius = 1.08;
    for (const { normal, distance } of cuts) {
      const facing = p.dot(normal);
      if (facing > 0.2) radius = Math.min(radius, distance / facing);
    }
    radius += (noise(p.x * 3.4 + 7, p.y * 3.4 + p.z * 2.9 + 7, seed) - 0.5) * 0.09;
    p.multiplyScalar(radius);
    position.setXYZ(i, p.x, p.y, p.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

interface StoneColours {
  readonly dark: string;
  readonly light: string;
  /** What grows, or lies, on top. */
  readonly top: string;
  /** How much of the top it covers, 0 to 1. */
  readonly cover: number;
}
const COLOURS: Record<ThemeName, StoneColours> = {
  coast: { dark: "vec3(0.095, 0.082, 0.068)", light: "vec3(0.30, 0.262, 0.215)", top: "vec3(0.085, 0.125, 0.05)", cover: 0.45 },
  autumn: { dark: "vec3(0.08, 0.068, 0.056)", light: "vec3(0.25, 0.215, 0.175)", top: "vec3(0.11, 0.105, 0.045)", cover: 0.5 },
  alpine: { dark: "vec3(0.055, 0.062, 0.076)", light: "vec3(0.20, 0.215, 0.245)", top: "vec3(0.6, 0.64, 0.7)", cover: 0 },
  docks: { dark: "vec3(0.08, 0.08, 0.08)", light: "vec3(0.24, 0.235, 0.225)", top: "vec3(0.05, 0.07, 0.035)", cover: 0.2 },
  forest: { dark: "vec3(0.066, 0.064, 0.056)", light: "vec3(0.21, 0.2, 0.175)", top: "vec3(0.07, 0.105, 0.035)", cover: 0.8 },
  savanna: { dark: "vec3(0.16, 0.068, 0.04)", light: "vec3(0.42, 0.215, 0.13)", top: "vec3(0.36, 0.23, 0.14)", cover: 0.25 },
};

function stoneMaterial(theme: ThemeName, context: SurfaceContext) {
  const { dark, light, top, cover } = COLOURS[theme];
  return surfaceMaterial(context, {
    name: `stone:${theme}`,
    functions: /* glsl */ `
      /** Rock seen from the side it faces, so nothing stretches down a wall. */
      vec4 faceShades(float size) {
        vec3 side = pow(abs(vUpward), vec3(3.0));
        side /= side.x + side.y + side.z;
        return shades(vWorld.zy / size) * side.x + shades(vWorld.xz / size + 0.3) * side.y + shades(vWorld.xy / size + 0.6) * side.z;
      }`,
    surface: /* glsl */ `
      vec4 broad = faceShades(17.0);
      vec4 near = faceShades(4.3);
      vec4 fine = faceShades(1.3);
      float big = smoothstep(1.5, 4.0, vA.z);
      vec3 stone = mix(${dark}, ${light}, clamp(broad.a * 0.4 + near.r * 0.4 + vA.y * 0.35 - 0.05, 0.0, 1.0));
      stone *= 0.72 + 0.5 * fine.g;
      // Large formations show their layers, and cracks between the blocks.
      float layer = shades(vec2((vWorld.x + vWorld.z) / 71.0, vWorld.y / 9.0 + near.r * 0.04)).r;
      stone *= mix(1.0, 0.6 + 0.7 * smoothstep(0.25, 0.75, layer), big);
      stone *= 1.0 - 0.5 * big * (1.0 - smoothstep(0.0, 0.08, faceShades(21.0).b));
      float grown = smoothstep(0.62, 0.9, vUpward.y + (near.a - 0.5) * 0.5) * ${cover.toFixed(2)};
      stone = mix(stone, ${top} * (0.6 + 0.8 * fine.g), grown);
      // Wet, dark and slimy at the waterline, and splashed a little higher.
      float above = vWorld.y - vA.x;
      float damp = vA.x > -9000.0 ? smoothstep(0.75, 0.15, above + (near.r - 0.5) * 0.5) : 0.0;
      stone *= mix(1.0, 0.42, damp);
      s.colour = stone;
      s.rough = mix(0.92, 0.35, damp);
      vec2 bump = grainSlope(vWorld.xz / 2.7 + vWorld.y * 0.21) * 0.3;
      s.tilt = vec3(bump.x, 0.0, bump.y);
      ${theme === "alpine" ? "coverInSnow(s, smoothstep(0.45, 0.72, vUpward.y + (near.r - 0.5) * 0.3) * (1.0 - damp));" : ""}
      #ifdef RAIN
        s.colour *= 0.68;
        s.rough = min(s.rough, 0.5);
      #endif
      #ifdef SNOW
        coverInSnow(s, smoothstep(0.5, 0.8, vUpward.y + (near.r - 0.5) * 0.3) * (1.0 - damp) * 0.95);
      #endif`,
  });
}
