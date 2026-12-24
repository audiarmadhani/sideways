import { type Color, type DataTexture, type InstancedBufferGeometry, Mesh, type Scene, ShaderMaterial, UniformsLib, UniformsUtils, Vector3 } from "three";
import { CAR, type Car, type Wheel } from "../../sim/car";
import { clamp } from "../../sim/random";
import { puddleDepth, SURFACES, type Weather } from "../../sim/surfaces";
import { InstanceRing } from "./instanceRing";
import type { ParticleLight } from "./light";
import { quads } from "./particlePool";
import { streakNoise } from "./textures";

const MARKS = { rubber: 0, dirt: 1, snow: 2, water: 3 } as const;
type Mark = keyof typeof MARKS;

/** Enough for eight cars sliding for a couple of laps. The oldest go first. */
const LASTING = 24000;
const FADING = 5000;
/** Seconds until the wake behind a wet tyre has closed again. */
const WAKE_SPAN = 2.6;
const STRIDE = 20;

/** A piece of mark ends once it is this long, or sooner if it bends. */
const LONGEST = 2.2;
const SHORTEST = 0.25;
const MAX_BEND = Math.cos(0.07);
/** A wheel that moved further than this between two steps was teleported. */
const TELEPORT = 3;

interface Trail {
  drawing: boolean;
  kind: Mark;
  readonly left: Vector3;
  readonly right: Vector3;
  readonly centre: Vector3;
  readonly direction: Vector3;
  strength: number;
  /** Metres since the mark began, for the pattern along it. */
  along: number;
}

/** What the tyres leave behind: rubber that builds up, ruts, grooves in snow, and wakes in the wet. */
export class SkidMarks {
  private readonly lasting = new InstanceRing(LASTING, STRIDE);
  private readonly fading = new InstanceRing(FADING, STRIDE);
  private readonly trails = new Map<Car, readonly Trail[]>();
  private readonly noise: DataTexture = streakNoise();
  private readonly time = { value: 0 };
  private readonly material: ShaderMaterial;
  private readonly meshes: readonly { readonly ring: InstanceRing; readonly mesh: Mesh<InstancedBufferGeometry> }[];
  private readonly heading = new Vector3();
  private readonly side = new Vector3();
  private readonly centre = new Vector3();
  private readonly left = new Vector3();
  private readonly right = new Vector3();

  constructor(private readonly scene: Scene, light: ParticleLight, private readonly weather: Weather) {
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      uniforms: { ...UniformsUtils.clone(UniformsLib.fog), noiseMap: { value: this.noise }, time: this.time, light: { value: litGround(light) } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    this.meshes = [this.lasting, this.fading].map((ring) => {
      const mesh = new Mesh(quads(ring, ["fromLeft", "fromRight", "toLeft", "toRight", "about"]), this.material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      scene.add(mesh);
      return { ring, mesh };
    });
  }

  /** Call after every physics step. */
  step(car: Car): void {
    let trails = this.trails.get(car);
    if (!trails) {
      trails = car.wheels.map(newTrail);
      this.trails.set(car, trails);
    }
    for (let i = 0; i < car.wheels.length; i++) {
      const wheel = car.wheels[i];
      const trail = trails[i];
      if (wheel && trail) this.follow(car, wheel, trail);
    }
  }

  update(time: number): void {
    this.time.value = time;
    for (const { ring, mesh } of this.meshes) {
      ring.flush();
      mesh.geometry.instanceCount = ring.used;
    }
  }

  /** Forget where a car's wheels were, so a teleport doesn't draw a line across the map. */
  lift(car: Car): void {
    this.trails.delete(car);
  }

  dispose(): void {
    for (const { mesh } of this.meshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
    }
    this.material.dispose();
    this.noise.dispose();
  }

  private follow(car: Car, wheel: Wheel, trail: Trail): void {
    const kind = this.markOf(wheel);
    const strength = car.active && kind ? this.strengthOf(car, wheel, kind) : 0;
    if (!kind || strength <= 0.02) {
      if (trail.drawing) this.extend(trail, wheel, 0);
      trail.drawing = false;
      return;
    }
    if (!trail.drawing || trail.kind !== kind || trail.centre.distanceToSquared(wheel.contact) > TELEPORT ** 2) {
      trail.drawing = true;
      trail.kind = kind;
      trail.along = Math.random() * 40;
      trail.strength = 0;
      trail.direction.set(0, 0, 0);
      trail.centre.copy(wheel.contact);
      return;
    }
    const gap = trail.centre.distanceTo(wheel.contact);
    if (gap < SHORTEST) return;
    this.heading.copy(wheel.contact).sub(trail.centre).divideScalar(gap);
    const straight = trail.direction.lengthSq() > 0 && this.heading.dot(trail.direction) > MAX_BEND;
    if (straight && gap < LONGEST && Math.abs(strength - trail.strength) < 0.15) return;
    this.extend(trail, wheel, strength);
  }

  /** Adds a piece from the end of the trail to where the wheel is now. */
  private extend(trail: Trail, wheel: Wheel, strength: number): void {
    const { heading, side, centre, left, right } = this;
    heading.copy(wheel.contact).sub(trail.centre);
    const length = heading.length();
    if (length < 0.05) return;
    heading.divideScalar(length);
    side.copy(heading).cross(wheel.normal).normalize().multiplyScalar(CAR.wheelWidth * (trail.kind === "water" ? 0.8 : 0.62 + 0.5 * strength));
    centre.copy(wheel.contact).addScaledVector(wheel.normal, 0.02);
    left.copy(centre).sub(side);
    right.copy(centre).add(side);
    if (trail.direction.lengthSq() === 0) {
      // The first piece: its start gets the same width as its end.
      trail.left.copy(left).addScaledVector(heading, -length);
      trail.right.copy(right).addScaledVector(heading, -length);
    }
    const ring = trail.kind === "water" ? this.fading : this.lasting;
    const { data } = ring;
    const i = ring.claim();
    const { left: a, right: b } = trail;
    data[i] = a.x;
    data[i + 1] = a.y;
    data[i + 2] = a.z;
    data[i + 3] = trail.strength;
    data[i + 4] = b.x;
    data[i + 5] = b.y;
    data[i + 6] = b.z;
    data[i + 7] = trail.along;
    data[i + 8] = left.x;
    data[i + 9] = left.y;
    data[i + 10] = left.z;
    data[i + 11] = strength;
    data[i + 12] = right.x;
    data[i + 13] = right.y;
    data[i + 14] = right.z;
    data[i + 15] = trail.along + length;
    data[i + 16] = MARKS[trail.kind];
    data[i + 17] = this.time.value;
    trail.left.copy(left);
    trail.right.copy(right);
    trail.centre.copy(wheel.contact);
    trail.direction.copy(heading);
    trail.strength = strength;
    trail.along += length;
  }

  private markOf(wheel: Wheel): Mark | null {
    if (!wheel.grounded) return null;
    const { marks } = SURFACES[wheel.surface];
    if (marks === "none") return null;
    if (marks !== "rubber") return marks;
    if (this.weather === "rain") return "water";
    return this.weather === "snow" ? "snow" : "rubber";
  }

  private strengthOf(car: Car, wheel: Wheel, kind: Mark): number {
    const { slide } = wheel;
    // Rear wheels follow in the front ones' tracks, so only they roll out a line.
    const rolling = wheel.front ? 0 : clamp(car.speed / 8, 0, 1);
    switch (kind) {
      case "rubber":
        return clamp((slide - 2.2) / 9, 0, 1) * clamp(0.35 + wheel.load / 5000, 0.4, 1);
      case "dirt":
        return Math.max(rolling * 0.3, clamp((slide - 1) / 7, 0, 1));
      case "snow":
        return Math.max(rolling * 0.38, clamp((slide - 0.8) / 7, 0, 1));
      case "water":
        return clamp((car.speed - 3) / 16, 0, 1) * (0.45 + 0.55 * puddleDepth(wheel.contact.x, wheel.contact.z, wheel.normal.y)) * clamp(0.5 + slide / 8, 0, 1);
      default: {
        const unknown: never = kind;
        throw new Error(`Unknown mark ${String(unknown)}`);
      }
    }
  }
}

function newTrail(): Trail {
  return { drawing: false, kind: "rubber", left: new Vector3(), right: new Vector3(), centre: new Vector3(), direction: new Vector3(), strength: 0, along: 0 };
}

function litGround(light: ParticleLight): Color {
  return light.sun.clone().multiplyScalar(Math.max(0, light.direction.y) * 0.8).add(light.shade);
}

const VERTEX = /* glsl */ `
attribute vec2 corner;
attribute vec4 fromLeft;   // point, strength at the start
attribute vec4 fromRight;  // point, metres along at the start
attribute vec4 toLeft;     // point, strength at the end
attribute vec4 toRight;    // point, metres along at the end
attribute vec4 about;      // kind, birth
uniform float time;
varying float vAcross;
varying float vAlong;
varying float vStrength;
varying float vKind;
#include <fog_pars_vertex>

void main() {
  float fade = about.x > 2.5 ? 1.0 - (time - about.y) / ${WAKE_SPAN.toFixed(1)} : 1.0;
  if (fade <= 0.0 || fromLeft.w + toLeft.w <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float t = corner.y * 0.5 + 0.5;
  vec3 a = mix(fromLeft.xyz, toLeft.xyz, t);
  vec3 b = mix(fromRight.xyz, toRight.xyz, t);
  // A wake widens as it closes.
  vec3 p = mix(a, b, 0.5 + corner.x * (0.5 + step(2.5, about.x) * (1.0 - fade) * 0.7));
  vAcross = corner.x;
  vAlong = mix(fromRight.w, toRight.w, t);
  vStrength = mix(fromLeft.w, toLeft.w, t) * fade;
  vKind = about.x;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D noiseMap;
uniform vec3 light;
varying float vAcross;
varying float vAlong;
varying float vStrength;
varying float vKind;
#include <fog_pars_fragment>

void main() {
  float x = abs(vAcross);
  vec4 streak = texture2D(noiseMap, vec2(vAcross * 0.17 + vAlong * 0.004, vAlong * 0.035));
  float edge = smoothstep(1.0, 0.2, x);
  vec3 colour;
  float alpha;
  if (vKind < 0.5) {
    // Rubber: thin on its own, close to black once a race has gone over it.
    colour = vec3(0.006, 0.006, 0.008);
    alpha = edge * vStrength * (0.26 + 0.55 * smoothstep(0.2, 0.75, streak.r) * (0.5 + 0.5 * streak.g));
  } else if (vKind < 1.5) {
    colour = mix(vec3(0.075, 0.042, 0.02), vec3(0.16, 0.1, 0.055), smoothstep(0.55, 0.95, x)) * (0.8 + 0.4 * streak.r);
    alpha = smoothstep(1.0, 0.7, x) * vStrength * (0.45 + 0.35 * streak.g);
  } else if (vKind < 2.5) {
    // Snow: a blue hollow between two bright ridges pushed up beside it.
    float ridge = smoothstep(0.5, 0.78, x);
    colour = mix(vec3(0.3, 0.38, 0.52), vec3(0.95, 0.98, 1.0), ridge) * (0.88 + 0.2 * streak.r);
    // Faint: the ground itself is carved while the player is near.
    alpha = smoothstep(1.0, 0.86, x) * vStrength * mix(0.55 + 0.3 * streak.g, 0.9, ridge) * 0.5;
  } else {
    float line = smoothstep(0.35, 0.8, x) * smoothstep(1.0, 0.82, x) + 0.25 * edge;
    colour = vec3(0.8, 0.88, 0.98);
    alpha = line * vStrength * (0.25 + 0.4 * streak.r);
  }
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vKind < 0.5 ? colour : colour * light, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
