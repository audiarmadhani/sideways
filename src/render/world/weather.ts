import {
  type Color, type DataTexture, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type Object3D, PlaneGeometry, ShaderMaterial, Vector3, Vector4,
} from "three";
import type { ViewFrame } from "../../game/contracts";
import { seeded } from "../../sim/random";
import type { Conditions } from "../../sim/surfaces";
import type { Terrain } from "../../sim/track/terrain";
import type { Look } from "./look";
import type { Trash, WorldUniforms } from "./surface";
import { heightTexture } from "./textures";

/** The block of air around the player that has rain or snow in it, metres. */
const BOX = new Vector3(78, 30, 74);
const DROPS = 4200;
const FLAKES = 7000;

/** Whatever falls from the sky or hangs in the air. */
export class Weather {
  readonly objects: readonly Object3D[];
  private readonly focus = { value: new Vector3() };
  private readonly sheets: Mesh[] = [];

  constructor(conditions: Conditions, look: Look, terrain: Terrain | null, uniforms: WorldUniforms, trash: Trash) {
    const { weather } = conditions;
    const light = look.skyHorizon.clone().multiplyScalar(0.75).lerp(look.sunColour.clone().multiplyScalar(look.sunIntensity * 0.35), 0.4);
    const out: Object3D[] = [];
    if (weather === "rain") out.push(falling(rainMaterial(light, this.focus, uniforms), DROPS, trash));
    if (weather === "snow") out.push(falling(snowMaterial(light, this.focus, uniforms), FLAKES, trash));
    if (weather === "fog") {
      const geometry = trash.keep(new PlaneGeometry(230, 200).rotateX(-Math.PI / 2));
      const heights = terrain ? trash.keep(heightTexture(terrain, terrain.heights)) : null;
      for (const [height, strength] of [[1.6, 0.5], [4.2, 0.4], [7.5, 0.3]] as const) {
        const sheet = new Mesh(geometry, trash.keep(fogMaterial(look, height, strength, heights, terrain, this.focus, uniforms)));
        sheet.renderOrder = 6;
        sheet.frustumCulled = false;
        this.sheets.push(sheet);
        out.push(sheet);
      }
    }
    this.objects = out;
  }

  update({ focus }: ViewFrame): void {
    this.focus.value.copy(focus);
    for (const sheet of this.sheets) sheet.position.set(focus.x, focus.y, focus.z - 20);
  }
}

function falling(material: ShaderMaterial, count: number, trash: Trash): Mesh {
  const geometry = trash.keep(new InstancedBufferGeometry());
  const plane = new PlaneGeometry(1, 1);
  geometry.setIndex(plane.getIndex());
  geometry.setAttribute("position", plane.getAttribute("position"));
  const random = seeded(7);
  geometry.setAttribute("place", new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => random()), 4));
  geometry.instanceCount = count;
  const mesh = new Mesh(geometry, trash.keep(material));
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  return mesh;
}

const WRAP = /* glsl */ `
  attribute vec4 place;
  uniform float uTime;
  uniform vec3 uFocus;
  varying float vAlpha;
  varying vec2 vCorner;
  const vec3 BOX = vec3(${BOX.x.toFixed(1)}, ${BOX.y.toFixed(1)}, ${BOX.z.toFixed(1)});
  /** Keeps a moving point inside the block of air around the player. */
  vec3 wrapped(vec3 p) {
    vec3 corner = uFocus - vec3(BOX.x * 0.5, 2.0, BOX.z * 0.62);
    return mod(p - corner, BOX) + corner;
  }
`;

function rainMaterial(light: Color, focus: { value: Vector3 }, uniforms: WorldUniforms): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: uniforms.uTime, uFocus: focus, uLight: { value: light } },
    vertexShader: /* glsl */ `
      ${WRAP}
      void main() {
        vec3 velocity = vec3(2.6, -(21.0 + place.w * 6.0), 1.4);
        vec3 centre = wrapped(place.xyz * BOX + velocity * uTime);
        vec3 along = normalize(velocity);
        vec3 toEye = cameraPosition - centre;
        float far = length(toEye);
        vec3 side = normalize(cross(along, toEye));
        // Never thinner than about a pixel, but fainter instead, or streaks would flicker.
        float wide = max(0.011, far * 0.00062);
        vec3 world = centre + along * position.y * (1.0 + place.w * 1.1) + side * position.x * wide * 2.0;
        vCorner = position.xy;
        vAlpha = (0.16 + 0.34 * place.w * place.w) * smoothstep(4.0, 12.0, far) * min(1.0, 0.018 / wide + 0.35);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      varying float vAlpha;
      varying vec2 vCorner;
      void main() {
        float a = vAlpha * (1.0 - abs(vCorner.x) * 2.0 * 0.6) * smoothstep(0.5, 0.1, abs(vCorner.y));
        gl_FragColor = vec4(uLight * 1.5 + 0.06, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function snowMaterial(light: Color, focus: { value: Vector3 }, uniforms: WorldUniforms): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: uniforms.uTime, uFocus: focus, uLight: { value: light } },
    vertexShader: /* glsl */ `
      ${WRAP}
      void main() {
        float t = uTime * (0.8 + place.w * 0.5);
        vec3 drift = vec3(2.2 * uTime + sin(t * 1.7 + place.x * 40.0) * 0.7, -(1.9 + place.w * 1.5) * uTime, 0.8 * uTime + cos(t * 1.3 + place.z * 40.0) * 0.7);
        vec3 centre = wrapped(place.xyz * BOX + drift);
        vec4 view = viewMatrix * vec4(centre, 1.0);
        // A few are big, soft and close to the eye.
        float big = step(0.955, place.w);
        float size = max(0.045 + 0.085 * place.w * place.w + big * 0.1, -view.z * 0.0011);
        view.xy += position.xy * size * 2.0;
        vCorner = position.xy * 2.0;
        vAlpha = (0.55 + 0.4 * place.w) * (1.0 - 0.45 * big) * smoothstep(2.0, 9.0 - 4.0 * big, -view.z);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      varying float vAlpha;
      varying vec2 vCorner;
      void main() {
        float a = vAlpha * smoothstep(1.0, 0.25, length(vCorner));
        if (a < 0.01) discard;
        gl_FragColor = vec4(uLight * 1.7 + 0.05, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** One level sheet of drifting mist. It thins out near the player and where it would cut into a hill. */
function fogMaterial(look: Look, height: number, strength: number, heights: DataTexture | null, terrain: Terrain | null, focus: { value: Vector3 }, uniforms: WorldUniforms): ShaderMaterial {
  const area = terrain
    ? new Vector4(terrain.originX - terrain.cell / 2, terrain.originZ - terrain.cell / 2, 1 / (terrain.columns * terrain.cell), 1 / (terrain.rows * terrain.cell))
    : new Vector4();
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    defines: heights ? { HILLS: "" } : {},
    uniforms: {
      uTime: uniforms.uTime, uShades: uniforms.uShades, uFocus: focus, uHeights: { value: heights }, uHeightArea: { value: area },
      uColour: { value: look.fogColour }, uHeight: { value: height }, uStrength: { value: strength },
    },
    vertexShader: /* glsl */ `
      uniform float uHeight;
      varying vec3 vWorld;
      void main() {
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz + vec3(0.0, uHeight, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uShades;
      uniform sampler2D uHeights;
      uniform vec4 uHeightArea;
      uniform vec3 uFocus;
      uniform vec3 uColour;
      uniform float uHeight;
      uniform float uStrength;
      varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz + uHeight * 31.0;
        float bank = texture2D(uShades, p / 150.0 + vec2(uTime * 0.006, uTime * 0.002)).r * 0.6 + texture2D(uShades, p.yx / 57.0 - uTime * 0.007).a * 0.4;
        float a = uStrength * smoothstep(0.35, 0.8, bank);
        #ifdef HILLS
          float ground = texture2D(uHeights, (vWorld.xz - uHeightArea.xy) * uHeightArea.zw).r;
          a *= smoothstep(0.0, 1.5, vWorld.y - ground);
        #endif
        float away = length(vWorld.xz - uFocus.xz);
        a *= mix(0.25, 1.0, smoothstep(6.0, 26.0, away)) * smoothstep(100.0, 60.0, away);
        a *= smoothstep(3.0, 14.0, distance(cameraPosition, vWorld));
        gl_FragColor = vec4(uColour * 1.06, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
