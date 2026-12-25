import { type Color, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, type PerspectiveCamera, type Scene, ShaderMaterial, UniformsLib, UniformsUtils, Vector3 } from "three";
import type { Car } from "../../sim/car";
import { haze, HAZE_GLSL, HAZE_LAYER } from "../world/haze";
import { aimLight, Lamps, lightUniforms, type ParticleLight } from "./light";
import { LOOK, ParticlePool, PLACE, SHAPE } from "./particlePool";
import { PUFF_VARIANTS, puffAtlas } from "./textures";

export type Range = readonly [number, number];
export const within = ([lo, hi]: Range) => lo + Math.random() * (hi - lo);
export const jitter = (size: number) => (Math.random() - 0.5) * 2 * size;

/** How one kind of smoke, dust, mist or fire behaves. */
export interface PuffStyle {
  readonly tint: Color;
  /** Seconds. */
  readonly span: Range;
  /** Radius when it appears and when it is gone, metres. */
  readonly from: Range;
  readonly to: Range;
  /** Opacity at its thickest. */
  readonly density: Range;
  /** Upward drift, m/s. */
  readonly rise: number;
  /** How fast the starting speed dies, 1/s. */
  readonly drag: number;
  /** Random speed added in every direction, m/s. */
  readonly scatter: number;
  /** 0 is lit from outside, 1 is fire. */
  readonly glow: number;
}

/** Every soft, camera-facing cloud in the game: smoke, dust, mist and fire. */
export class Puffs {
  private readonly atlas = puffAtlas();
  private readonly lighting;
  private readonly lamps;
  private readonly player = { value: new Vector3() };
  private readonly pool: ParticlePool;

  constructor(scene: Scene, private readonly light: ParticleLight) {
    this.lighting = lightUniforms(light);
    this.lamps = new Lamps(light);
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      // Premultiplied, so smoke covers and fire adds within the same draw call.
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      uniforms: { ...UniformsUtils.clone(UniformsLib.fog), ...this.lighting, ...this.lamps.uniforms, ...haze.uniforms, player: this.player, atlas: { value: this.atlas } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    this.pool = new ParticlePool(scene, 4200, material, 4, HAZE_LAYER);
  }

  /**
   * `strength` scales opacity. `ground` is the height the puff rests on. `stretch` is how many metres
   * longer than wide it is, to either side, along its velocity.
   */
  emit(style: PuffStyle, at: Vector3, velocity: Vector3, ground: number, strength: number, tint: Color = style.tint, stretch = 0): void {
    const { scatter } = style;
    const i = this.pool.spawn(at, velocity.x + jitter(scatter), velocity.y + Math.random() * scatter, velocity.z + jitter(scatter), within(style.span));
    const { data } = this.pool;
    data[i + SHAPE] = within(style.from);
    data[i + SHAPE + 1] = within(style.to);
    data[i + SHAPE + 2] = within(style.density) * strength;
    data[i + SHAPE + 3] = Math.random();
    data[i + LOOK] = tint.r;
    data[i + LOOK + 1] = tint.g;
    data[i + LOOK + 2] = tint.b;
    data[i + LOOK + 3] = style.glow;
    data[i + PLACE] = ground;
    data[i + PLACE + 1] = style.rise;
    data[i + PLACE + 2] = style.drag;
    data[i + PLACE + 3] = stretch;
  }

  update(time: number, camera: PerspectiveCamera, cars: readonly Car[]): void {
    this.pool.update(time);
    haze.any = this.pool.alive;
    if (cars[0]) this.player.value.copy(cars[0].body.translation());
    this.lamps.update(cars);
    aimLight(this.lighting, this.light, camera.matrixWorldInverse);
  }

  dispose(): void {
    haze.any = false;
    this.pool.dispose();
    this.atlas.dispose();
  }
}

/** Metres a second, along x and z. */
const WIND = "vec2(0.75, 0.4)";

const VERTEX = /* glsl */ `
const vec2 WIND = ${WIND};
attribute vec2 corner;
attribute vec4 birth;   // where, when
attribute vec4 motion;  // velocity, life span
attribute vec4 shape;   // radius from, radius to, opacity, random
attribute vec4 look;    // tint, glow
attribute vec4 place;   // ground height, rise, drag, stretch
uniform float time;
uniform vec3 player;
varying vec2 vUv;
varying vec2 vTurn;
varying vec4 vLook;
varying float vAlpha;
varying float vHeight;
varying float vAge;
varying float vTone;
varying float vWhole;
varying vec3 vLamps;
varying vec2 vPlace;
varying float vAway;
varying vec2 vAside;
#include <fog_pars_vertex>
${Lamps.shader}

void main() {
  float age = time - birth.w;
  float k = age / max(motion.w, 0.001);
  if (k < 0.0 || k >= 1.0 || shape.z <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float seed = shape.w;
  float grown = 1.0 - pow(1.0 - k, 2.6);
  float radius = mix(shape.x, shape.y, grown);
  vec3 p = birth.xyz + motion.xyz * (1.0 - exp(-place.z * age)) / place.z;
  p.y += place.y * age;
  // A slow curl, so a long trail breaks up instead of staying a tube.
  p.xz += vec2(sin(seed * 40.0 + age * 0.9), cos(seed * 57.0 + age * 0.7)) * 0.3 * age;
  p.xz += WIND * age;
  p.y = max(p.y, place.x + radius * 0.42);

  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  // Drawn out along the path, so that the puffs of a fast car join up into one trail.
  vec2 path = (viewMatrix * vec4(motion.x, 0.0, motion.z, 0.0)).xy / max(length(motion.xz), 0.01);
  vec2 spread = corner * radius + path * place.w * dot(corner, path) / max(length(path), 0.01);
  mvPosition.xy += spread;
  // The wisps are fixed to the air, so they travel with the wind and all puffs share them.
  vec3 spot = p + (vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x) * spread.x + vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y) * spread.y);
  vPlace = spot.xz + spot.y * vec2(0.5, 0.7) - WIND * time;
  // Pulled towards the camera so the ground can't slice through it. The picture stays the same.
  // Seen from the side there is less need, and smoke would end up in front of the car.
  float reach = length(mvPosition.xyz);
  float steep = clamp((cameraPosition.y - p.y) / reach, 0.0, 1.0);
  mvPosition.xyz *= 1.0 - min((radius * 0.75 + 0.25) * steep, reach * 0.5) / reach;
  gl_Position = projectionMatrix * mvPosition;
  vAway = -mvPosition.z;
  vec3 car = (viewMatrix * vec4(player, 1.0)).xyz;
  vAside = mvPosition.xy * car.z / mvPosition.z - car.xy;

  // What still reaches the ground, as it does from a low camera, fades out there.
  float worldY = cameraPosition.y + dot(viewMatrix[1].xyz, mvPosition.xyz);
  vHeight = (worldY - place.x) / (radius * 0.55);

  float spin = seed * 6.2832 + (seed - 0.5) * 1.6 * sqrt(age);
  vTurn = vec2(cos(spin), sin(spin));
  vec2 turned = mat2(vTurn.x, -vTurn.y, vTurn.y, vTurn.x) * corner;
  vec2 cell = floor(vec2(fract(seed * 13.7), fract(seed * 29.3)) * ${PUFF_VARIANTS}.0);
  vUv = (cell + 0.5 + turned * 0.35) / ${PUFF_VARIANTS}.0;
  vLook = look;
  vLamps = lampLight(p);
  // Low in the cloud, less light gets through. No two puffs are quite alike either.
  vTone = mix(0.72, 1.05, smoothstep(0.1, 1.8, p.y - place.x)) * (0.96 + 0.08 * fract(seed * 71.3));
  vAge = k;
  // Smoke thins out around cars.
  float open = mix(0.5, 1.0, max(look.w, smoothstep(0.8, 3.5, nearestCar(p))));
  // The same smoke over a longer stretch is thinner.
  open *= radius / (radius + place.w * 0.6);
  vWhole = smoothstep(0.2, 1.4, place.w);
  vAlpha = open * shape.z * smoothstep(0.0, 0.05, k) * pow(1.0 - k, 1.5);
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D atlas;
uniform vec3 sunColour;
uniform vec3 shadeColour;
uniform vec3 sunView;
varying vec2 vUv;
varying vec2 vTurn;
varying vec4 vLook;
varying float vAlpha;
varying float vHeight;
varying float vAge;
varying float vTone;
varying float vWhole;
varying vec3 vLamps;
varying vec2 vPlace;
varying float vAway;
/** Metres right of and above the player's car on the screen. */
varying vec2 vAside;
uniform float time;
#include <fog_pars_fragment>
${HAZE_GLSL}

void main() {
  float open = inFront(vAway);
  if (open <= 0.0) discard;
  vec4 puff = texture2D(atlas, vUv);
  float wisps = texture2D(atlas, vPlace / 23.0).a * 0.62 + texture2D(atlas, vPlace.yx / 9.0 + time * 0.012).a * 0.38;
  // Smoke leaves the tyre whole and is torn into wisps as it ages.
  float torn = smoothstep(0.02, 0.4, vAge) * (1.0 - 0.35 * vLook.a) * (1.0 - 0.5 * vWhole);
  float body = puff.b * mix(1.0, smoothstep(0.3, 0.72, wisps) * 1.5, torn);
  float alpha = body * vAlpha * smoothstep(0.0, 1.0, vHeight) * open;
  // However many puffs lie on top of each other, the player's car must never be lost in them.
  alpha *= mix(0.1, 1.0, max(vLook.a, smoothstep(1.0, 4.5, length(vAside))));
  if (alpha < 0.004) discard;

  vec2 bump = puff.rg * 2.0 - 1.0;
  vec3 normal = vec3(mat2(vTurn.x, vTurn.y, -vTurn.y, vTurn.x) * bump, 0.0);
  normal.z = sqrt(max(0.05, 1.0 - dot(bump, bump)));
  float facing = dot(normalize(normal), sunView) * 0.5 + 0.5;
  // Thin smoke lets light through; thick smoke shades its own far side.
  float lit = mix(0.78, facing * 1.05, 0.4) * vTone * (0.9 + 0.2 * wisps);
  vec3 smoke = vLook.rgb * (shadeColour + sunColour * lit + vLamps);
  vec3 fire = vLook.rgb * mix(vec3(1.0, 1.0, 1.0), vec3(0.5, 0.12, 0.04), smoothstep(0.1, 0.85, vAge)) * (0.5 + puff.b);

  gl_FragColor = vec4(mix(smoke, fire, vLook.a), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  gl_FragColor.rgb *= gl_FragColor.a;
  gl_FragColor.a *= 1.0 - 0.85 * vLook.a;
}`;
