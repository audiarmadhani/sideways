import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, type Object3D, ShaderMaterial, Vector3 } from "three";
import { clamp, noise, seeded } from "../../sim/random";
import type { Fall, RiverCourse } from "../../sim/track/river";
import type { Look } from "./look";
import { MeshBuilder } from "./mesh";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";
import type { WaterColours } from "./water";

/** Points across and down one sheet of water. */
const ACROSS = 22;
const DOWN = 16;
/** The water starts to drop this far past the lip, where the sheet of the river ends. */
const OVER = 0.6;
const MISTS = 11;

/** How far from the lip the water lands. */
export const fallReach = (drop: number) => OVER + 0.8 + 0.95 * Math.sqrt(drop);

/** The falls of every river: sheets of water, or of ice, and the mist at their feet. */
export function buildFalls(rivers: readonly RiverCourse[], colours: WaterColours, look: Look, context: SurfaceContext, trash: Trash): Object3D[] {
  const water = new MeshBuilder();
  const ice = new MeshBuilder();
  const wet: Fall[] = [];
  for (const river of rivers) {
    for (const fall of river.falls) {
      if (river.frozen) {
        addSheet(ice, fall, { back: 0.5, seed: 3, bulge: 0.7 });
        addIcicles(ice, fall);
      } else {
        // A thin veil in front of the main body gives it depth.
        addSheet(water, fall, { back: 0, seed: 1, bulge: 0.18 });
        addSheet(water, fall, { back: -0.45, seed: 2, bulge: 0.3 });
        wet.push(fall);
      }
    }
  }
  const out: Object3D[] = [];
  if (!water.empty) {
    const mesh = new Mesh(trash.keep(water.build()), trash.keep(sheetMaterial(colours, context)));
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    out.push(mesh, mist(wet, look, context, trash));
  }
  if (!ice.empty) {
    const mesh = new Mesh(trash.keep(ice.build()), trash.keep(iceMaterial(context)));
    mesh.castShadow = mesh.receiveShadow = true;
    out.push(mesh);
  }
  return out;
}

interface Sheet {
  /** Metres behind the path of the main body. */
  readonly back: number;
  readonly seed: number;
  /** How far strands stand out from the sheet, metres. */
  readonly bulge: number;
}

/** One curtain following the arc of the falling water. vA: -1 to 1 across, 0 to 1 of the time it falls, metres fallen, seed. vB.x: half width. */
function addSheet(mesh: MeshBuilder, { lip, drop }: Fall, { back, seed, bulge }: Sheet): void {
  const reach = fallReach(drop) - OVER;
  const point = (u: number, t: number) => {
    const strand = noise(u * lip.halfWidth * 1.3 + seed * 9, t * 1.5, 40 + seed) - 0.5;
    const out = OVER - back * t + reach * t + strand * bulge * 2 * t;
    const lateral = u * lip.halfWidth * (0.94 + 0.14 * t);
    return new Vector3(
      lip.x + lip.alongX * out - lip.alongZ * lateral,
      lip.level + 0.04 - (drop + 0.35) * t * t,
      lip.z + lip.alongZ * out + lip.alongX * lateral,
    );
  };
  let last: number[] | null = null;
  for (let j = 0; j <= DOWN; j++) {
    const t = j / DOWN;
    const row = Array.from({ length: ACROSS + 1 }, (_, i) => {
      const u = (i / ACROSS) * 2 - 1;
      const across = point(u + 0.05, t).sub(point(u - 0.05, t));
      const down = point(u, t + 0.03).sub(point(u, t - 0.03));
      return mesh.vertex(point(u, t), across.cross(down).normalize(), [u, t, (drop + 0.35) * t * t, seed], [lip.halfWidth, 0, 0, 0]);
    });
    if (last) for (let i = 0; i < ACROSS; i++) mesh.quad(last[i] ?? 0, last[i + 1] ?? 0, row[i] ?? 0, row[i + 1] ?? 0);
    last = row;
  }
}

/** A fringe hanging from the lip, longest near the banks where the water froze first. */
function addIcicles(mesh: MeshBuilder, { lip, drop }: Fall): void {
  const random = seeded(Math.round(lip.x * 7 + lip.z * 13));
  const count = Math.round(lip.halfWidth * 9);
  for (let i = 0; i < count; i++) {
    const u = ((i + random()) / count) * 2 - 1;
    const lateral = u * (lip.halfWidth + 1.3);
    const out = 0.7 + random() * 1.5;
    const length = drop * (0.12 + 0.38 * random() ** 2) * (0.5 + 0.8 * Math.abs(u));
    const radius = 0.07 + length * 0.055;
    const top = new Vector3(lip.x + lip.alongX * out - lip.alongZ * lateral, lip.level + 0.1, lip.z + lip.alongZ * out + lip.alongX * lateral);
    const tip = mesh.vertex(top.clone().setY(top.y - length), new Vector3(0, -1, 0), [u, 1, length, 9]);
    const sides = 6;
    const ring = Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * Math.PI * 2;
      const away = new Vector3(Math.cos(a), 0, Math.sin(a));
      return mesh.vertex(top.clone().addScaledVector(away, radius), away, [u, 0, 0, 9]);
    });
    for (let k = 0; k < sides; k++) mesh.triangle(ring[k] ?? 0, ring[k + 1] ?? 0, tip);
  }
}

function sheetMaterial(colours: WaterColours, context: SurfaceContext) {
  return surfaceMaterial(context, {
    name: "fall",
    settings: { transparent: true, depthWrite: false, side: DoubleSide },
    uniforms: { uShallow: { value: new Color(colours.shallow) }, uDeep: { value: new Color(colours.deep) } },
    functions: /* glsl */ `
      uniform vec3 uShallow;
      uniform vec3 uDeep;`,
    surface: /* glsl */ `
      float across = vA.x * vB.x + vA.w * 3.7;
      // Seconds on the way down, so the strands stretch as the water picks up speed.
      float late = vA.y * 1.5 - uTime * 1.15;
      float strand = shades(vec2(across / 4.3, late * 0.3)).r;
      float thread = shades(vec2(across / 1.5 + 0.3, late * 0.55)).r;
      float clump = shades(vec2(across / 9.0, late * 0.42 + 0.7)).a;
      float body = strand * 0.42 + thread * 0.25 + clump * 0.4;
      // Whole at the lip, torn open further down.
      float torn = smoothstep(0.1, 0.65, vA.y);
      float veil = step(1.5, vA.w);
      float edge = 1.0 - smoothstep(0.72, 1.0, abs(vA.x) + (strand - 0.5) * 0.5 * (0.3 + torn));
      float cover = smoothstep(0.12, 0.42, body + 0.42 * (1.0 - torn) - veil * 0.22) * edge;
      float white = smoothstep(0.38, 0.68, body + torn * 0.24 - 0.14 * (1.0 - vA.y));
      vec3 glass = mix(uDeep, uShallow, 0.55 + 0.4 * strand);
      s.colour = mix(glass, vec3(0.84, 0.91, 0.92), white * mix(0.55, 1.0, torn));
      s.rough = mix(0.2, 0.75, white);
      s.alpha = cover * mix(0.94, 0.6, veil);
      s.tilt = vec3((thread - 0.5) * 0.5, 0.3, 0.0);`,
  });
}

function iceMaterial(context: SurfaceContext) {
  return surfaceMaterial(context, {
    name: "fall:ice",
    settings: { side: DoubleSide },
    surface: /* glsl */ `
      float across = vA.x * max(vB.x, 3.0);
      float rib = shades(vec2(across / 5.0 + vA.w * 0.17, vWorld.y / 37.0)).r;
      float fine = shades(vec2(across / 1.9, vWorld.y / 17.0)).g;
      float edge = abs(vA.x) + (rib - 0.5) * 0.5;
      if (vA.w < 8.0 && edge > 1.05 - 0.15 * vA.y) discard;
      vec3 deep = mix(vec3(0.16, 0.34, 0.44), vec3(0.36, 0.56, 0.65), rib);
      s.colour = mix(deep, vec3(0.70, 0.79, 0.85), smoothstep(0.45, 0.8, rib * 0.6 + fine * 0.4 + vA.y * 0.12));
      s.rough = 0.2 + 0.3 * fine;
      s.tilt = vec3((fine - 0.5) * 0.6, 0.0, (rib - 0.5) * 0.4);
      // Light that comes through from behind.
      s.glow = vec3(0.10, 0.22, 0.28) * uSkyHorizon * (1.0 - rib) * 0.6;
      // Some water still runs down the middle, over the ice.
      if (vA.w < 8.0) {
        float trickle = smoothstep(0.2, 0.08, abs(vA.x + 0.12 + (shades(vec2(vWorld.y / 21.0, 0.3)).r - 0.5) * 0.25));
        float running = shades(vec2(across / 1.3, vA.y * 0.8 - uTime * 0.6)).r;
        s.colour = mix(s.colour, vec3(0.86, 0.93, 0.95), trickle * smoothstep(0.35, 0.65, running) * 0.9);
      }
      coverInSnow(s, smoothstep(0.55, 0.85, vUpward.y) * 0.9);`,
  });
}

/** Spray drifting up from where the water lands: a few soft puffs per fall, moved in the shader. */
function mist(falls: readonly Fall[], look: Look, context: SurfaceContext, trash: Trash): Mesh {
  const random = seeded(77);
  const centres: number[] = [];
  const corners: number[] = [];
  const indices: number[] = [];
  for (const { lip, foot, drop } of falls) {
    const out = fallReach(drop);
    for (let i = 0; i < MISTS; i++) {
      const lateral = (random() * 2 - 1) * lip.halfWidth;
      const ahead = out + (random() - 0.35) * 2;
      const first = centres.length / 3;
      const life = random();
      const size = clamp(drop * 0.32, 0.9, 2.8) * (0.7 + 0.6 * random());
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        centres.push(lip.x + lip.alongX * ahead - lip.alongZ * lateral, foot + 0.3, lip.z + lip.alongZ * ahead + lip.alongX * lateral);
        corners.push(x, y, life, size);
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(centres), 3));
  geometry.setAttribute("corner", new BufferAttribute(new Float32Array(corners), 4));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  if (geometry.boundingSphere) geometry.boundingSphere.radius += 6;
  const light = look.skyHorizon.clone().multiplyScalar(0.5).add(look.sunColour.clone().multiplyScalar(look.sunIntensity * 0.1));
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: context.uniforms.uTime, uLight: { value: light } },
    vertexShader: /* glsl */ `
      attribute vec4 corner;
      uniform float uTime;
      varying vec2 vCorner;
      varying float vAge;
      varying float vSeed;
      void main() {
        float age = fract(uTime * 0.23 + corner.z);
        vec3 centre = position + vec3(sin(corner.z * 40.0) * age * 1.2, age * corner.w * 1.5, cos(corner.z * 57.0) * age * 1.2);
        vec4 seen = viewMatrix * vec4(centre, 1.0);
        seen.xy += corner.xy * corner.w * (0.65 + age * 1.1);
        // Towards the eye, so the water it hangs over doesn't cut it off in a line.
        seen.z += 0.8;
        vCorner = corner.xy;
        vAge = age;
        vSeed = corner.z * 31.0 + floor(uTime * 0.23 + corner.z);
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      varying vec2 vCorner;
      varying float vAge;
      varying float vSeed;
      void main() {
        float d = length(vCorner);
        float ragged = sin(vCorner.x * 5.0 + vSeed) * sin(vCorner.y * 4.0 - vSeed * 1.7) * 0.16 + sin(vCorner.x * 9.0 - vCorner.y * 7.0 + vSeed * 2.3) * 0.07;
        float soft = smoothstep(1.0, 0.1, d + ragged);
        float alpha = soft * soft * smoothstep(0.0, 0.18, vAge) * (1.0 - vAge) * 0.5;
        gl_FragColor = vec4(uLight, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(trash.keep(geometry), trash.keep(material));
  mesh.renderOrder = 2;
  return mesh;
}
