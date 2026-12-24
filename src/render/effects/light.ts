import { Color, type Matrix4, Quaternion, Vector3 } from "three";
import type { Car } from "../../sim/car";
import type { Conditions } from "../../sim/surfaces";
import { headlightsOn, lookOf } from "../world/look";

/** Light falling on particles. They are too many and too soft for the scene's real lights. */
export interface ParticleLight {
  /** Towards the sun or moon, in world space. */
  readonly direction: Vector3;
  readonly sun: Color;
  /** What arrives from everywhere else. */
  readonly shade: Color;
  /** How brightly car lights show up in smoke. 0 when they are off. */
  readonly lamps: number;
}

/** The darker it is, the more a beam stands out. */
const LAMP_GLOW: Record<Conditions["time"], number> = { day: 0.36, sunset: 0.5, night: 1 };

export function particleLight(conditions: Conditions): ParticleLight {
  const look = lookOf(conditions);
  const sun = look.sunColour.clone().multiplyScalar(look.sunIntensity / Math.PI);
  const shade = look.skyTop.clone().multiplyScalar(0.3).add(look.skyHorizon.clone().multiplyScalar(0.3)).add(look.skyGround.clone().multiplyScalar(0.4));
  // Light bounces around inside a cloud, which washes some of its colour out.
  return { direction: look.sunDirection, sun: pale(sun, 0.35), shade: pale(shade, 0.4), lamps: headlightsOn(conditions) ? LAMP_GLOW[conditions.time] : 0 };
}

function pale(colour: Color, share: number): Color {
  const grey = colour.r * 0.3 + colour.g * 0.5 + colour.b * 0.2;
  return colour.lerp(new Color(grey, grey, grey), share);
}

export interface LightUniforms {
  readonly sunColour: { readonly value: Color };
  readonly shadeColour: { readonly value: Color };
  /** Towards the light, in view space. */
  readonly sunView: { readonly value: Vector3 };
}

export function lightUniforms(light: ParticleLight): LightUniforms {
  return { sunColour: { value: light.sun }, shadeColour: { value: light.shade }, sunView: { value: new Vector3() } };
}

export function aimLight(uniforms: LightUniforms, light: ParticleLight, view: Matrix4): void {
  uniforms.sunView.value.copy(light.direction).transformDirection(view);
}

const MAX_LAMPS = 14;

/** Where the cars are and which way their lights point, for lighting and thinning smoke in the vertex shader. */
export class Lamps {
  readonly uniforms;
  private readonly turn = new Quaternion();

  constructor(light: ParticleLight) {
    this.uniforms = {
      lampGlow: { value: light.lamps },
      lampAt: { value: Array.from({ length: MAX_LAMPS }, () => new Vector3()) },
      lampAim: { value: Array.from({ length: MAX_LAMPS }, () => new Vector3()) },
      lampCount: { value: 0 },
    };
  }

  update(cars: readonly Car[]): void {
    let count = 0;
    for (const car of cars) {
      const at = this.uniforms.lampAt.value[count];
      const aim = this.uniforms.lampAim.value[count];
      if (!car.active || !at || !aim) continue;
      at.copy(car.body.translation());
      aim.set(0, 0, -1).applyQuaternion(this.turn.copy(car.body.rotation()));
      count++;
    }
    this.uniforms.lampCount.value = count;
  }

  /** Light reaching a point: a warm cone ahead of each car, a red glow behind it. */
  static readonly shader = /* glsl */ `
uniform vec3 lampAt[${MAX_LAMPS}];
uniform vec3 lampAim[${MAX_LAMPS}];
uniform int lampCount;
uniform float lampGlow;
float nearestCar(vec3 p) {
  float nearest = 1e6;
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    if (i >= lampCount) break;
    vec3 gap = p - lampAt[i];
    nearest = min(nearest, dot(gap, gap));
  }
  return sqrt(nearest);
}
vec3 lampLight(vec3 p) {
  vec3 sum = vec3(0.0);
  if (lampGlow == 0.0) return sum;
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    if (i >= lampCount) break;
    vec3 gap = p - lampAt[i];
    float ahead = dot(gap, lampAim[i]);
    float aside = length(gap - lampAim[i] * ahead);
    float wide = aside / (0.9 + ahead * 0.32);
    float behind = ahead + 3.2;
    float cone = smoothstep(1.0, 4.0, ahead) * exp(-wide * wide) / (1.0 + ahead * ahead * 0.008);
    float near = exp(-dot(gap, gap) * 0.06);
    float tail = exp(-(behind * behind + aside * aside) * 0.13);
    sum += vec3(1.0, 0.9, 0.74) * (cone * 1.1 + near * 0.22) + vec3(1.0, 0.09, 0.03) * tail * 0.6;
  }
  // Beams that cross in a pack must not burn out.
  return lampGlow * sum / (1.0 + 0.45 * max(sum.r, sum.g));
}`;
}
