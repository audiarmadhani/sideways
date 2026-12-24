import { BufferAttribute, DoubleSide, type Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshStandardMaterial } from "three";
import { mix, seeded } from "../../sim/random";
import { blend, type Palette } from "./look";
import type { Shared } from "./material";
import { WIND } from "./wind";

/** The leaves live in a box of this size that travels with the player, metres. */
const BOX = { x: 64, y: 15, z: 56 } as const;

/** Leaves or petals tumbling through the air. The vertex shader does all the work. */
export class Airborne {
  private readonly mesh: Mesh<InstancedBufferGeometry, MeshStandardMaterial>;

  constructor(shared: Shared, colours: Palette, count: number, size: number, group: Group) {
    const random = seeded(606);
    const g = new InstancedBufferGeometry();
    const s = size;
    g.setAttribute("position", new BufferAttribute(new Float32Array([-s, 0, 0, 0, s * 0.18, -s * 0.5, s, 0, 0, 0, s * 0.18, s * 0.5]), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = count;
    const seeds = new Float32Array(count * 4);
    const paint = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      seeds.set([random(), random(), random(), random()], i * 4);
      blend(colours, random(), mix(0.9, 1.2, random())).toArray(paint, i * 3);
    }
    g.setAttribute("seed", new InstancedBufferAttribute(seeds, 4));
    g.setAttribute("color", new InstancedBufferAttribute(paint, 3));

    const material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.8 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>
          attribute vec4 seed;
          uniform vec3 uFocus;
          ${WIND}`)
        .replace("#include <begin_vertex>", /* glsl */ `
          vec3 box = vec3(${BOX.x}.0, ${BOX.y}.0, ${BOX.z}.0);
          float fall = uTime * mix(0.7, 1.3, seed.w);
          vec3 drift = vec3(0.9, 0.0, 0.5) * uWind * uTime * mix(0.8, 1.5, seed.y);
          vec3 at = seed.xyz * box + drift;
          at.x += sin(fall * 1.7 + seed.w * 40.0) * 0.8;
          at.z += cos(fall * 1.3 + seed.x * 40.0) * 0.8;
          at.y -= fall;
          at = mod(at - uFocus, box) - box * vec3(0.5, 0.18, 0.5);
          // Thrown about in the slipstream of the cars.
          vec4 wake = wakeAt(at + uFocus);
          at += (wake.xyz + vec3(0.0, 0.7 * length(wake.xz), 0.0)) * 1.1;
          float edge = smoothstep(0.5, 0.42, max(abs(at.x) / box.x, abs(at.z) / box.z));
          // Nothing flutters right in front of the lens.
          edge *= smoothstep(3.0, 8.0, distance(at + uFocus, cameraPosition));
          float spin = uTime * mix(1.5, 4.0, seed.z) + seed.y * 30.0;
          float tilt = sin(uTime * mix(1.0, 2.5, seed.x) + seed.w * 20.0) * 1.1;
          vec3 p = position * edge;
          p.xy = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p.xy;
          p.xz = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * p.xz;
          vec3 transformed = p + at + uFocus;`);
    };
    material.customProgramCacheKey = () => "scenery-airborne";
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    group.add(this.mesh);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
