import { type Color, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, type Scene, ShaderMaterial, type Vector3 } from "three";
import { FLIGHT, landingTime } from "./ballistics";
import type { ParticleLight } from "./light";
import { LOOK, ParticlePool, PLACE, SHAPE } from "./particlePool";
import { jitter, type Range, within } from "./puffs";

/** Something small and fast enough to be seen as a line: a spark or a drop of water. */
export interface StreakStyle {
  readonly tint: Color;
  readonly span: Range;
  /** Half width, metres. */
  readonly width: Range;
  /** Length of the line, as seconds of travel. */
  readonly trail: number;
  readonly gravity: number;
  readonly drag: number;
  readonly scatter: number;
  readonly opacity: number;
  /** 0 is lit from outside, 1 is white hot. */
  readonly glow: number;
  /** Upward speed kept when it hits the ground. 0 means it is gone. */
  readonly bounce: number;
}

export class Streaks {
  private readonly pixels = { value: 1000 };
  private readonly pool: ParticlePool;

  constructor(scene: Scene, light: ParticleLight) {
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      uniforms: { pixels: this.pixels, light: { value: light.sun.clone().multiplyScalar(1.1).add(light.shade) } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    this.pool = new ParticlePool(scene, 3600, material, 5);
  }

  emit(style: StreakStyle, at: Vector3, velocity: Vector3, ground: number, tint: Color = style.tint): void {
    const { scatter, gravity, drag } = style;
    const vy = velocity.y + jitter(scatter);
    const limit = within(style.span);
    const landing = landingTime(Math.max(0.01, at.y - ground), vy, gravity, drag, limit);
    const i = this.pool.spawn(at, velocity.x + jitter(scatter), vy, velocity.z + jitter(scatter), style.bounce > 0 ? limit : landing);
    const { data } = this.pool;
    data[i + SHAPE] = within(style.width);
    data[i + SHAPE + 1] = style.trail;
    data[i + SHAPE + 2] = gravity;
    data[i + SHAPE + 3] = drag;
    data[i + LOOK] = tint.r;
    data[i + LOOK + 1] = tint.g;
    data[i + LOOK + 2] = tint.b;
    data[i + LOOK + 3] = style.glow;
    data[i + PLACE] = landing;
    data[i + PLACE + 1] = style.bounce;
    data[i + PLACE + 2] = style.opacity;
  }

  /** Lines never get thinner than about a pixel, which needs the picture's height. */
  resize(pixelHeight: number): void {
    this.pixels.value = pixelHeight;
  }

  update(time: number): void {
    this.pool.update(time);
  }

  dispose(): void {
    this.pool.dispose();
  }
}

const VERTEX = /* glsl */ `
attribute vec2 corner;
attribute vec4 birth;   // where, when
attribute vec4 motion;  // velocity, life span
attribute vec4 shape;   // half width, trail seconds, gravity, drag
attribute vec4 look;    // tint, glow
attribute vec4 place;   // landing time, bounce, opacity
uniform float time;
uniform float pixels;
varying vec2 vCorner;
varying vec4 vLook;
varying float vAlpha;
varying float vAge;
${FLIGHT}

vec3 where(float t) {
  float landing = place.x;
  if (t <= landing) return flight(birth.xyz, motion.xyz, shape.z, shape.w, t);
  vec3 hit = flight(birth.xyz, motion.xyz, shape.z, shape.w, landing);
  vec3 speed = flightSpeed(motion.xyz, shape.z, shape.w, landing) * vec3(0.7, -place.y, 0.7);
  float left = min(t - landing, max(0.0, 2.0 * speed.y / shape.z));
  return hit + speed * left - vec3(0.0, 0.5 * shape.z * left * left, 0.0);
}

void main() {
  float age = time - birth.w;
  float k = age / max(motion.w, 0.001);
  if (motion.w <= 0.0 || k < 0.0 || k >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec4 head = viewMatrix * vec4(where(age), 1.0);
  vec4 tail = viewMatrix * vec4(where(max(0.0, age - shape.y)), 1.0);
  float pixel = 1.0 / (pixels * projectionMatrix[1][1] * 0.5 / -head.z);
  float half_ = max(shape.x * (1.0 - 0.5 * k), pixel * 0.75);
  vec2 along = head.xy - tail.xy;
  float size = length(along);
  along = size > 0.0001 ? along / size : vec2(0.0, 1.0);
  vec4 view = mix(tail, head, corner.y * 0.5 + 0.5);
  view.xy += along * corner.y * half_ + vec2(along.y, -along.x) * corner.x * half_;
  view.xyz *= 1.0 - 0.12 / length(view.xyz);
  gl_Position = projectionMatrix * view;
  vCorner = corner;
  vLook = look;
  vAge = k;
  vAlpha = place.z * smoothstep(1.0, 0.6, k) * min(1.0, shape.x * 1.4 / half_);
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 light;
varying vec2 vCorner;
varying vec4 vLook;
varying float vAlpha;
varying float vAge;

void main() {
  float tail = vCorner.y * 0.5 + 0.5;
  float alpha = vAlpha * (1.0 - vCorner.x * vCorner.x) * mix(0.15, 1.0, tail) * smoothstep(1.0, 0.8, abs(vCorner.y));
  vec3 hot = vLook.rgb * mix(vec3(1.0, 1.0, 1.0), vec3(0.6, 0.22, 0.08), vAge) * (0.4 + tail);
  gl_FragColor = vec4(mix(vLook.rgb * light, hot, vLook.a), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= gl_FragColor.a;
  gl_FragColor.a *= 1.0 - vLook.a;
}`;
