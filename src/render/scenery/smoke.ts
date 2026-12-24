import { Color, type Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, type Vector3 } from "three";
import type { Shared } from "./material";

const PUFFS = 11;

const VERTEX = /* glsl */ `
attribute vec3 fire;
attribute float seed;
uniform float uTime;
uniform float uWind;
varying vec2 vAt;
varying float vAge;
varying float vHide;
void main() {
  float age = fract(uTime * 0.085 + seed);
  vec3 middle = fire + vec3(0.0, 0.7 + age * 8.5, 0.0);
  middle.xz += vec2(0.87, 0.493) * age * age * 6.5 * uWind + vec2(sin(age * 9.0 + seed * 40.0), cos(age * 7.0 + seed * 23.0)) * 0.35 * age;
  vec4 view = viewMatrix * vec4(middle, 1.0);
  float turn = seed * 50.0 + age * 1.5;
  vec2 corner = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy;
  view.xy += corner * mix(0.5, 3.4, age);
  // Never a grey sheet right in front of a low camera
  vHide = smoothstep(4.0, 9.0, -view.z);
  vAt = position.xy * 2.0;
  vAge = age;
  gl_Position = projectionMatrix * view;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uTint;
uniform float uLamps;
varying vec2 vAt;
varying float vAge;
varying float vHide;
void main() {
  float round = max(0.0, 1.0 - dot(vAt, vAt));
  float thick = round * round * smoothstep(0.0, 0.12, vAge) * (1.0 - vAge) * 0.34 * vHide;
  // Lit by the flames at first
  vec3 colour = uTint + vec3(1.0, 0.42, 0.12) * uLamps * 0.5 * smoothstep(0.22, 0.0, vAge);
  gl_FragColor = vec4(colour, thick);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A thin column of smoke over every campfire, bending downwind. One draw call for all of them. */
export class Smoke {
  private readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  constructor(fires: readonly Vector3[], shared: Shared, private readonly group: Group) {
    const plane = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", plane.getAttribute("position"));
    geometry.setIndex(plane.getIndex());
    const count = fires.length * PUFFS;
    geometry.setAttribute("fire", new InstancedBufferAttribute(new Float32Array(fires.flatMap((f) => Array.from({ length: PUFFS }, () => f.toArray()).flat())), 3));
    geometry.setAttribute("seed", new InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => (i % PUFFS) / PUFFS + Math.floor(i / PUFFS) * 0.37), 1));
    geometry.instanceCount = count;
    const { uTime, uWind, uLamps } = shared;
    const tint = new Color(0.62, 0.63, 0.65).multiplyScalar(uLamps.value > 0.9 ? 0.06 : uLamps.value > 0.5 ? 0.5 : 1);
    this.mesh = new Mesh(geometry, new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uTime, uWind, uLamps, uTint: { value: tint } }, transparent: true, depthWrite: false }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    group.add(this.mesh);
  }

  dispose(): void {
    this.group.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
