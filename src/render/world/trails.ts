import {
  AddEquation, CustomBlending, DoubleSide, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, type IUniform, LinearFilter, MaxEquation, Mesh, NoBlending, OneFactor, OrthographicCamera, PlaneGeometry, RGBAFormat, Scene,
  ShaderMaterial, type Texture, Vector2, Vector3, type WebGLRenderer, WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import type { ViewFrame } from "../../game/contracts";
import type { Wheel } from "../../sim/car";
import type { Trash } from "./surface";

/** Width of the square of ground around the player that remembers wheels, metres. */
const SPAN = 76;
const SIZE = 1024;
const TEXEL = SPAN / SIZE;
/** The overhead camera shows more of what lies north of the car. */
const LEAD = -9;
/** Waves move a fixed distance per step, so steps have a fixed length. */
const STEP = 1 / 60;
const MOST_STAMPS = 64;
/** A wheel that moved further than this between two steps was teleported. */
const TELEPORT = 5;

export type Ground = "water" | "snow";

/** Uniforms for reading the map in the shaders of the ground. */
export interface TrailUniforms {
  readonly [name: string]: IUniform;
  readonly uTrails: IUniform<Texture | null>;
  /** x and z of the corner, and 1 / width. */
  readonly uTrailArea: IUniform<Vector3>;
}

/** For dry places, where the shaders never look. */
export const NO_TRAILS: TrailUniforms = { uTrails: { value: null }, uTrailArea: { value: new Vector3() } };

export const TRAILS_GLSL = /* glsl */ `
  uniform sampler2D uTrails;
  uniform vec3 uTrailArea;
  const float TRAIL_TEXEL = ${TEXEL.toFixed(5)};
  /** Water: height, speed, how far it has been swept aside. Snow: depth of the rut, height of the lip. */
  vec4 trailAt(vec2 p) {
    vec2 uv = (p - uTrailArea.xy) * uTrailArea.z;
    vec2 rim = min(uv, 1.0 - uv);
    return textureLod(uTrails, uv, 0.0) * smoothstep(0.0, 0.05, min(rim.x, rim.y));
  }
`;

/**
 * A map of the ground around the player that wheels press into, seen from above. In snow it holds ruts
 * with lips, which fill up slowly. In the wet it is a small wave simulation, so wakes open behind the
 * cars, spread out, cross each other and close again.
 */
export class Trails {
  readonly uniforms: TrailUniforms = { uTrails: { value: null }, uTrailArea: { value: new Vector3(0, 0, 1 / SPAN) } };
  private readonly quad = new FullScreenQuad();
  private readonly camera = new OrthographicCamera();
  private readonly scene = new Scene();
  private readonly stamps = new InstancedBufferGeometry();
  private readonly path = new InstancedBufferAttribute(new Float32Array(MOST_STAMPS * 4), 4);
  private readonly press = new InstancedBufferAttribute(new Float32Array(MOST_STAMPS), 1);
  private readonly step: ShaderMaterial;
  private readonly shift = new Vector2();
  private readonly last = new Map<Wheel, Vector2>();
  private front: WebGLRenderTarget;
  private back: WebGLRenderTarget;
  private due = 0;
  private cars: ViewFrame["cars"] = [];

  constructor(private readonly renderer: WebGLRenderer, private readonly kind: Ground, snowing: boolean, trash: Trash) {
    const target = () => trash.keep(new WebGLRenderTarget(SIZE, SIZE, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
    this.front = target();
    this.back = target();
    this.step = trash.keep(stepMaterial(kind, snowing ? 1 / 45 : 1 / 150, this.shift));
    const plane = trash.keep(new PlaneGeometry(2, 2));
    trash.keep(this.stamps);
    this.stamps.setIndex(plane.getIndex());
    this.stamps.setAttribute("position", plane.getAttribute("position"));
    this.stamps.setAttribute("path", this.path);
    this.stamps.setAttribute("press", this.press);
    const mesh = new Mesh(this.stamps, trash.keep(stampMaterial(kind, this.uniforms.uTrailArea)));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    trash.keep(this.quad);
  }

  update({ dt, focus, cars }: ViewFrame): void {
    this.due = Math.min(this.due + dt, STEP * 2);
    const fresh = cars !== this.cars;
    if (this.due < STEP * 0.98 && this.uniforms.uTrails.value && !fresh) return;
    const area = this.uniforms.uTrailArea.value;
    const x = Math.round((focus.x - SPAN / 2) / TEXEL) * TEXEL;
    const z = Math.round((focus.z - SPAN / 2 + LEAD) / TEXEL) * TEXEL;
    this.shift.set((x - area.x) / SPAN, (z - area.y) / SPAN);
    area.x = x;
    area.y = z;
    if (fresh) {
      // Another drive on the same track begins on fresh ground: everything moves off the map.
      this.cars = cars;
      this.last.clear();
      this.shift.set(1, 1);
    }
    this.collect(cars);

    const { renderer } = this;
    const target = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    do {
      const { front } = this;
      this.front = this.back;
      this.back = front;
      const source = this.step.uniforms["uSource"];
      if (source) source.value = front.texture;
      this.quad.material = this.step;
      renderer.setRenderTarget(this.front);
      this.quad.render(renderer);
      this.shift.set(0, 0);
      this.due -= STEP;
    } while (this.kind === "water" && this.due >= STEP * 0.98);
    if (this.kind === "snow") this.due = Math.max(0, this.due % STEP);
    if (this.stamps.instanceCount > 0) renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(target);
    renderer.autoClear = autoClear;
    this.uniforms.uTrails.value = this.front.texture;
  }

  /** The way each wheel has gone since the last step. */
  private collect(cars: ViewFrame["cars"]): void {
    const { path, press, last } = this;
    const area = this.uniforms.uTrailArea.value;
    let count = 0;
    for (const car of cars) {
      for (const wheel of car.wheels) {
        const { contact } = wheel;
        const inside = contact.x > area.x && contact.x < area.x + SPAN && contact.z > area.y && contact.z < area.y + SPAN;
        if (!car.active || !wheel.grounded || !inside) {
          last.delete(wheel);
          continue;
        }
        const from = last.get(wheel);
        if (!from) {
          last.set(wheel, new Vector2(contact.x, contact.z));
          continue;
        }
        const gone = Math.hypot(contact.x - from.x, contact.z - from.y);
        if (gone < TEXEL * 0.5) continue;
        if (gone < TELEPORT && count < MOST_STAMPS) {
          path.setXYZW(count, from.x, from.y, contact.x, contact.z);
          const slide = Math.min(1, Math.abs(wheel.slide) / 9);
          press.setX(count, this.kind === "snow" ? 0.72 + 0.28 * slide : Math.min(1, car.speed / 22) * (0.6 + 0.4 * slide) * (wheel.front ? 0.6 : 1));
          count++;
        }
        from.set(contact.x, contact.z);
      }
    }
    path.needsUpdate = press.needsUpdate = true;
    this.stamps.instanceCount = count;
  }
}

/** Moves the map along with the player, and lets the ground recover a little. */
function stepMaterial(kind: Ground, refill: number, shift: Vector2): ShaderMaterial {
  return new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
    uniforms: { uSource: { value: null }, uShift: { value: shift } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSource;
      uniform vec2 uShift;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv + uShift;
        vec2 rim = min(uv, 1.0 - uv);
        if (min(rim.x, rim.y) < 0.002) { gl_FragColor = vec4(0.0); return; }
        vec4 here = textureLod(uSource, uv, 0.0);
        ${
          kind === "snow"
            ? `gl_FragColor = max(here - vec4(${(refill * STEP).toFixed(6)}), 0.0);`
            : /* glsl */ `
        const float t = ${(1 / SIZE).toFixed(7)};
        float around = textureLod(uSource, uv + vec2(t, 0.0), 0.0).r + textureLod(uSource, uv - vec2(t, 0.0), 0.0).r
          + textureLod(uSource, uv + vec2(0.0, t), 0.0).r + textureLod(uSource, uv - vec2(0.0, t), 0.0).r;
        float speed = (here.g + (around * 0.25 - here.r) * 0.8) * 0.982;
        gl_FragColor = vec4(clamp((here.r + speed) * 0.994, -1.5, 1.5), clamp(speed, -1.0, 1.0), clamp(here.b - 0.011, 0.0, 1.0), 0.0);`
        }
      }`,
  });
}

function stampMaterial(kind: Ground, area: IUniform<Vector3>): ShaderMaterial {
  return new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: true,
    side: DoubleSide,
    blending: CustomBlending,
    blendEquation: kind === "snow" ? MaxEquation : AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    uniforms: { uTrailArea: area },
    vertexShader: /* glsl */ `
      attribute vec4 path;
      attribute float press;
      uniform vec3 uTrailArea;
      varying vec2 vAt;
      varying float vLong;
      varying float vPress;
      const float REACH = 0.62;
      void main() {
        vec2 along = path.zw - path.xy;
        vLong = length(along);
        along /= max(vLong, 1e-4);
        vAt = vec2(position.x * REACH, mix(-REACH, vLong + REACH, position.y * 0.5 + 0.5));
        vPress = press;
        vec2 p = path.xy + along * vAt.y + vec2(-along.y, along.x) * vAt.x;
        gl_Position = vec4((p - uTrailArea.xy) * uTrailArea.z * 2.0 - 1.0, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying float vLong;
      varying float vPress;
      void main() {
        float d = length(vec2(vAt.x, vAt.y - clamp(vAt.y, 0.0, vLong)));
        ${
          kind === "snow"
            ? /* glsl */ `
        float rut = smoothstep(0.24, 0.13, d) * vPress;
        float lip = smoothstep(0.17, 0.27, d) * smoothstep(0.52, 0.3, d) * vPress;
        gl_FragColor = vec4(rut, lip, 0.0, 0.0);`
            : /* glsl */ `
        // The tyre pushes the water down and out of its way.
        float down = exp(-d * d * 26.0);
        float up = exp(-(d - 0.36) * (d - 0.36) * 60.0);
        gl_FragColor = vec4(0.0, (up * 0.35 - down) * 0.34 * vPress, smoothstep(0.34, 0.1, d) * vPress, 0.0);`
        }
      }`,
  });
}
