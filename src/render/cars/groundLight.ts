import {
  AddEquation, BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial,
} from "three";
import { CAR } from "../../sim/car";
import type { Design } from "./design";

/** Things drawn over the road around a car, each on its own quads of one mesh. */
const LAYERS = ["shade", "beamLeft", "beamRight", "tail", "red", "blue", "flame", "haloLeft", "haloRight", "haloTail"] as const;
type Layer = (typeof LAYERS)[number];
const layerIndex = (layer: Layer) => LAYERS.indexOf(layer);

/** Half widths at the lamp and at the far end, sideways aim and reach, m. */
const BEAM_SHAPE = { near: 0.7, far: 3.4, aim: 0.7, length: 17 } as const;

const VERTEX = /* glsl */ `
attribute float layer;
varying vec2 vUv;
varying vec3 vLight;
flat varying int vLayer;
uniform vec3 uLight[${LAYERS.length}];
void main() {
  vUv = uv;
  vLayer = int(layer + 0.5);
  vLight = uLight[vLayer];
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  // Halos are for the distant overhead view. Up close the lamps speak for themselves.
  if (vLayer >= ${layerIndex("haloLeft")}) vLight *= mix(0.15, 1.0, smoothstep(7.0, 26.0, length(view.xyz)));
  // Pull the depth towards the camera, so dips and kerbs don't cut holes in the light.
  float pull = vLayer == ${layerIndex("shade")} ? 0.08 : vLayer == ${layerIndex("flame")} ? 0.0 : 0.25;
  // Far ahead the road may bank or climb a good deal.
  if (vLayer == ${layerIndex("beamLeft")} || vLayer == ${layerIndex("beamRight")}) pull += 1.6 * uv.y * uv.y;
  vec4 nearer = projectionMatrix * vec4(view.xyz * (1.0 - pull / length(view.xyz)), 1.0);
  gl_Position.z = nearer.z / nearer.w * gl_Position.w;
}
`;
const FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying vec3 vLight;
flat varying int vLayer;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  if (vLayer == ${layerIndex("shade")}) {
    vec2 q = max(abs(p) * vec2(1.32, 1.16) - vec2(0.62, 0.72), 0.0) / vec2(0.7, 0.44);
    gl_FragColor = vec4(0.0, 0.0, 0.0, vLight.r * pow(1.0 - min(1.0, length(q)), 1.6));
    return;
  }
  float strength;
  if (vLayer == ${layerIndex("beamLeft")} || vLayer == ${layerIndex("beamRight")}) {
    float along = vUv.y;
    // Beams carry metres in uv.x, because a plain 0 to 1 would bend across the trapezoid's diagonal.
    float across = vUv.x / mix(${BEAM_SHAPE.near.toFixed(2)}, ${BEAM_SHAPE.far.toFixed(2)}, along);
    float edge = pow(1.0 - smoothstep(0.0, 1.0, abs(across)), 1.2);
    strength = edge * smoothstep(0.0, 0.14, along) * pow(max(0.0, 1.0 - along), 1.9) * 1.6;
  } else if (vLayer == ${layerIndex("flame")}) {
    float along = vUv.y;
    strength = pow(max(0.0, 1.0 - abs(p.x) / (0.95 - 0.8 * along)), 1.5) * pow(max(0.0, 1.0 - along), 0.8);
  } else if (vLayer >= ${layerIndex("haloLeft")}) {
    float r = length(p);
    strength = pow(max(0.0, 1.0 - r), 2.4) + 0.12 * pow(max(0.0, 1.0 - r), 0.9);
  } else if (vLayer == ${layerIndex("tail")}) {
    strength = pow(max(0.0, 1.0 - dot(p, p)), 3.0);
  } else {
    // A long, thin tail and no visible edge.
    float r = length(p);
    strength = 0.7 * exp(-r * r * 7.0) * (1.0 - smoothstep(0.5, 1.0, r)) + 0.3 * pow(max(0.0, 1.0 - r), 2.0);
  }
  gl_FragColor = vec4(vLight * strength, 0.0);
  #include <colorspace_fragment>
  #ifdef TONE_MAPPING
    // On low quality this lands on a finished picture, where plain adding would burn a pale road to white.
    gl_FragColor.a = min(1.0, max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)));
  #endif
}
`;

/** Height of the road in car space when the car is standing still. */
const ROAD = -0.48;

export interface GroundLightState {
  /** 0 to 1, how much of the car is on the ground. */
  readonly contact: number;
  readonly beams: readonly [left: number, right: number];
  readonly tail: number;
  readonly red: number;
  readonly blue: number;
  readonly flame: number;
  /** Haze around the lamps, so they read from above as well as from the front. */
  readonly halos: readonly [left: number, right: number, tail: number];
  readonly headColour: Color;
}

const BEAM = new Color("#ffe2ae"), TAIL = new Color("#ff2412"), RED = new Color("#e8705f"), BLUE = new Color("#6f8fe0"), FLAME = new Color("#ff7a22");

/** Contact shade, headlight beams, brake glow, siren light and exhaust flames in one draw call. */
export class GroundLight {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly light = LAYERS.map(() => new Color(0));

  constructor(design: Pick<Design, "exhausts" | "lamps">) {
    // Shade darkens and light adds: with premultiplied colour one blend mode does both.
    const material = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uLight: { value: this.light } },
      transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      side: DoubleSide,
    });
    this.mesh = new Mesh(buildQuads(design), material);
    // After the pools of lamplight, which would make headlights and brake lights brighter too.
    this.mesh.renderOrder = 3;
  }

  /** Lies on the plane through the four tyre contacts, given as heights in car space. */
  update(state: GroundLightState, front: number, rear: number, left: number, right: number): void {
    const { mesh, light } = this;
    mesh.position.y = (front + rear) / 2 + 0.03;
    mesh.rotation.set(Math.atan2(front - rear, CAR.halfBase * 2), 0, Math.atan2(right - left, CAR.halfTrack * 2));
    const set = (layer: Layer, colour: Color, strength: number) => light[layerIndex(layer)]?.copy(colour).multiplyScalar(strength);
    light[layerIndex("shade")]?.setScalar(0.62 * state.contact);
    set("beamLeft", BEAM, state.beams[0] * state.contact);
    set("beamRight", BEAM, state.beams[1] * state.contact);
    set("tail", TAIL, state.tail * state.contact);
    set("red", RED, state.red * state.contact);
    set("blue", BLUE, state.blue * state.contact);
    set("flame", FLAME, state.flame);
    set("haloLeft", state.headColour, state.halos[0]);
    set("haloRight", state.headColour, state.halos[1]);
    set("haloTail", TAIL, state.halos[2]);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

function buildQuads({ exhausts, lamps }: Pick<Design, "exhausts" | "lamps">): BufferGeometry {
  const position: number[] = [], uv: number[] = [], layer: number[] = [];
  type P = readonly [number, number, number];
  type UV = readonly [number, number];
  const quad = (name: Layer, a: P, b: P, c: P, d: P, [ta, tb, tc, td]: readonly [UV, UV, UV, UV] = [[0, 0], [1, 0], [1, 1], [0, 1]]) => {
    for (const [p, t] of [[a, ta], [b, tb], [c, tc], [a, ta], [c, tc], [d, td]] as const) {
      position.push(...p);
      uv.push(...t);
      layer.push(layerIndex(name));
    }
  };
  const flat = (name: Layer, x: number, z: number, halfWidth: number, halfLength: number, y: number) =>
    quad(name, [x - halfWidth, y, z + halfLength], [x + halfWidth, y, z + halfLength], [x + halfWidth, y, z - halfLength], [x - halfWidth, y, z - halfLength]);

  flat("shade", 0, 0, 1.35, 2.6, 0);
  for (const [name, side] of [["beamLeft", -1], ["beamRight", 1]] as const) {
    const x = side * 0.55, far = x + side * BEAM_SHAPE.aim, start = -1.7, end = start - BEAM_SHAPE.length;
    const a = BEAM_SHAPE.near, b = BEAM_SHAPE.far;
    quad(name, [x - a, 0.02, start], [x + a, 0.02, start], [far + b, 0.02, end], [far - b, 0.02, end], [[-a, 0], [a, 0], [b, 1], [-b, 1]]);
  }
  flat("tail", 0, 2.4, 2, 2.1, 0.02);
  flat("red", -0.9, 0.2, 7, 7, 0.02);
  flat("blue", 0.9, 0.2, 7, 7, 0.02);
  for (const [x, y, z] of exhausts) {
    const h = y - ROAD, size = 0.1, reach = 0.55;
    quad("flame", [x - size, h, z], [x + size, h, z], [x + size, h, z + reach], [x - size, h, z + reach]);
    quad("flame", [x, h - size, z], [x, h + size, z], [x, h + size, z + reach], [x, h - size, z + reach]);
  }
  // Tilted halfway between facing up and facing out.
  const halo = (name: Layer, [x, y, z]: P, out: number, size: number) => {
    const h = y - ROAD, s = size * 0.7;
    quad(name, [x - size, h + s, z - out * s], [x + size, h + s, z - out * s], [x + size, h - s, z + out * s], [x - size, h - s, z + out * s]);
  };
  const [hx, hy, hz] = lamps.head, [tx, ty, tz] = lamps.tail;
  halo("haloLeft", [-hx, hy, hz], -1, 0.62);
  halo("haloRight", [hx, hy, hz], -1, 0.62);
  halo("haloTail", [-tx, ty, tz], 1, 0.55);
  halo("haloTail", [tx, ty, tz], 1, 0.55);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute("layer", new BufferAttribute(new Float32Array(layer), 1));
  return geometry;
}
