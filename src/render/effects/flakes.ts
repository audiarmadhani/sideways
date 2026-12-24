import { type Color, DoubleSide, type PerspectiveCamera, type Scene, ShaderMaterial, UniformsLib, UniformsUtils, type Vector3 } from "three";
import { FLIGHT, landingTime } from "./ballistics";
import { aimLight, lightUniforms, type ParticleLight } from "./light";
import { LOOK, ParticlePool, PLACE, SHAPE } from "./particlePool";
import { jitter, type Range, within } from "./puffs";

/** A small solid thing that tumbles through the air and then lies on the ground for a while. */
export interface FlakeStyle {
  readonly tints: readonly Color[];
  readonly span: Range;
  /** Half length, metres. */
  readonly size: Range;
  readonly gravity: number;
  readonly drag: number;
  readonly scatter: number;
  readonly shape: "leaf" | "chip";
}

export class Flakes {
  private readonly lighting;
  private readonly pool: ParticlePool;

  constructor(scene: Scene, private readonly light: ParticleLight) {
    this.lighting = lightUniforms(light);
    const material = new ShaderMaterial({
      side: DoubleSide,
      fog: true,
      uniforms: { ...UniformsUtils.clone(UniformsLib.fog), ...this.lighting },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    this.pool = new ParticlePool(scene, 2400, material, 0);
  }

  emit(style: FlakeStyle, at: Vector3, velocity: Vector3, ground: number, tint?: Color): void {
    const colour = tint ?? style.tints[Math.floor(Math.random() * style.tints.length)];
    if (!colour) return;
    const { scatter, gravity, drag } = style;
    const span = within(style.span);
    const vy = velocity.y + Math.random() * scatter;
    const i = this.pool.spawn(at, velocity.x + jitter(scatter), vy, velocity.z + jitter(scatter), span);
    const { data } = this.pool;
    data[i + SHAPE] = within(style.size);
    data[i + SHAPE + 1] = Math.random();
    data[i + SHAPE + 2] = gravity;
    data[i + SHAPE + 3] = drag;
    // Neighbouring leaves never have quite the same colour.
    const shade = 0.75 + Math.random() * 0.4;
    data[i + LOOK] = colour.r * shade;
    data[i + LOOK + 1] = colour.g * shade;
    data[i + LOOK + 2] = colour.b * shade;
    data[i + LOOK + 3] = style.shape === "leaf" ? 1 : 0;
    data[i + PLACE] = landingTime(Math.max(0.01, at.y - ground), vy, gravity, drag, span);
  }

  update(time: number, camera: PerspectiveCamera): void {
    this.pool.update(time);
    aimLight(this.lighting, this.light, camera.matrixWorldInverse);
  }

  dispose(): void {
    this.pool.dispose();
  }
}

const VERTEX = /* glsl */ `
attribute vec2 corner;
attribute vec4 birth;   // where, when
attribute vec4 motion;  // velocity, life span
attribute vec4 shape;   // half length, random, gravity, drag
attribute vec4 look;    // tint, 1 for a leaf
attribute vec4 place;   // landing time
uniform float time;
varying vec2 vCorner;
varying vec4 vLook;
varying vec3 vNormal;
#include <fog_pars_vertex>
${FLIGHT}

mat3 turn(vec3 axis, float a) {
  float s = sin(a), c = cos(a), d = 1.0 - c;
  return mat3(
    d * axis.x * axis.x + c, d * axis.x * axis.y + axis.z * s, d * axis.z * axis.x - axis.y * s,
    d * axis.x * axis.y - axis.z * s, d * axis.y * axis.y + c, d * axis.y * axis.z + axis.x * s,
    d * axis.z * axis.x + axis.y * s, d * axis.y * axis.z - axis.x * s, d * axis.z * axis.z + c);
}

void main() {
  float age = time - birth.w;
  if (age < 0.0 || age >= motion.w) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float seed = shape.y;
  float leaf = look.w;
  float air = min(age, place.x);
  vec3 p = flight(birth.xyz, motion.xyz, shape.z, shape.w, air);
  float settle = smoothstep(place.x - 0.25, place.x, age);
  // Leaves rock from side to side on their way down.
  p.xz += leaf * vec2(sin(air * 5.0 + seed * 30.0), cos(air * 4.3 + seed * 50.0)) * 0.22 * min(1.0, air) * (1.0 - 0.5 * settle);
  p.y += 0.03 + 0.03 * seed;
  float yaw = seed * 77.0 + air * (seed - 0.5) * 9.0;
  float tumble = (air * mix(17.0, 6.0, leaf) * (0.6 + seed) + seed * 20.0);
  // Whole half turns lie flat, so the last part of the fall eases into one.
  tumble = mix(tumble, 3.14159 * floor(tumble / 3.14159 + 0.5), settle);
  mat3 spin = turn(vec3(0.0, 1.0, 0.0), yaw) * turn(vec3(1.0, 0.0, 0.0), tumble + 0.25 * (seed - 0.5));
  float size = shape.x * smoothstep(motion.w, motion.w - 0.5, age);
  vec3 offset = spin * vec3(corner.x * mix(0.8, 0.62, leaf), 0.0, corner.y) * size;
  vNormal = normalize((viewMatrix * vec4(spin * vec3(0.0, 1.0, 0.0), 0.0)).xyz);
  vec4 mvPosition = viewMatrix * vec4(p + offset, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  vCorner = corner;
  vLook = look;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 sunColour;
uniform vec3 shadeColour;
uniform vec3 sunView;
varying vec2 vCorner;
varying vec4 vLook;
varying vec3 vNormal;
#include <fog_pars_fragment>

void main() {
  // A leaf is where two circles overlap; a chip is a square with two corners knocked off.
  float leaf = max(length(vCorner - vec2(0.75, 0.0)), length(vCorner + vec2(0.75, 0.0))) - 1.25;
  float chip = abs(vCorner.x + vCorner.y) - 1.2;
  if (mix(chip, leaf, vLook.w) > 0.0) discard;
  float facing = dot(normalize(vNormal), sunView);
  // Leaves are thin: light shows through from behind.
  float lit = max(facing, -facing * mix(0.15, 0.6, vLook.w));
  float vein = 1.0 - 0.25 * vLook.w * smoothstep(0.09, 0.0, abs(vCorner.x));
  gl_FragColor = vec4(vLook.rgb * vein * (shadeColour * 1.3 + sunColour * lit), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
