import { type IUniform, LinearFilter, LinearMipmapLinearFilter, Matrix4, type PerspectiveCamera, RGBFormat, ShaderMaterial, type Texture, UnsignedInt101111Type, WebGLRenderTarget } from "three";
import type { Trash } from "./surface";

interface MirrorUniforms {
  readonly [name: string]: IUniform;
  readonly uMirrorPicture: IUniform<Texture | null>;
  readonly uMirrorDistance: IUniform<Texture | null>;
  /** The bright parts of the picture, blurred. */
  readonly uMirrorGlow: IUniform<Texture | null>;
  readonly uMirrorCamera: IUniform<Matrix4>;
  /** How often a reflected ray looks at the picture on its way. 0 is no picture: reflect the sky only. */
  readonly uMirrorSteps: IUniform<number>;
}

/**
 * What wet surfaces see of the scene: the picture before this one at half size, how far away
 * everything in it was, and the camera it was taken with. The page draws one picture at a time, so
 * there is one mirror. Surfaces read it while they are being lit, which means they know exactly how
 * wet they are and which way they face, and smoke and rain are still drawn over the reflection.
 */
export const mirror: MirrorUniforms = {
  uMirrorPicture: { value: null },
  uMirrorDistance: { value: null },
  uMirrorGlow: { value: null },
  uMirrorCamera: { value: new Matrix4() },
  uMirrorSteps: { value: 0 },
};

const MOST_STEPS = 18;

export const MIRROR_GLSL = /* glsl */ `
  uniform sampler2D uMirrorPicture;
  uniform sampler2D uMirrorDistance;
  uniform sampler2D uMirrorGlow;
  uniform mat4 uMirrorCamera;
  uniform int uMirrorSteps;

  /** x and y where a point was in the last picture, z how much further away than what is drawn there. */
  vec3 behindPicture(vec3 p, out float away) {
    vec4 clip = uMirrorCamera * vec4(p, 1.0);
    away = clip.w;
    vec2 uv = clip.xy / max(clip.w, 0.01) * 0.5 + 0.5;
    return vec3(uv, clip.w - textureLod(uMirrorDistance, uv, 0.0).r);
  }

  /** Follows a reflected ray through the last picture, looking so many times. The colour it meets, and in alpha how sure that is. */
  vec4 mirrored(vec3 from, vec3 direction, float blur, int looks) {
    // Every pixel starts a little further along than its neighbour, which turns bands into grain.
    float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    // However few looks there are, the last one is some 25 m away.
    float stride = pow(110.0, 1.0 / float(max(looks - 1, 1)));
    float before = 0.0;
    float at = 0.16 + 0.12 * start;
    for (int i = 0; i < ${MOST_STEPS}; i++) {
      if (i >= looks) break;
      float away;
      vec3 seen = behindPicture(from + direction * at, away);
      if (away < 0.5 || seen.x < 0.0 || seen.x > 1.0 || seen.y < 0.0 || seen.y > 1.0) break;
      if (seen.z > 0.04 + away * 0.004 && seen.z < 0.7 + at * 0.5) {
        float near = before;
        float far = at;
        for (int k = 0; k < 5; k++) {
          float middle = (near + far) * 0.5;
          vec3 closer = behindPicture(from + direction * middle, away);
          if (closer.z > 0.02 + away * 0.002) { far = middle; seen = closer; }
          else near = middle;
        }
        vec2 rim = min(seen.xy, 1.0 - seen.xy);
        float sure = smoothstep(0.0, 0.07, min(rim.x, rim.y)) * smoothstep(60.0, 35.0, far);
        return vec4(textureLod(uMirrorPicture, seen.xy, blur + far * 0.03).rgb, sure);
      }
      before = at;
      at *= stride;
    }
    return vec4(0.0);
  }

  /** Lamps as a rough wet road shows them: long smears that run down the picture. The shift breaks them up sideways. */
  vec3 smearedLamps(vec3 from, float shift) {
    if (uMirrorSteps == 0) return vec3(0.0);
    vec4 clip = uMirrorCamera * vec4(from, 1.0);
    vec2 uv = clip.xy / max(clip.w, 0.01) * 0.5 + 0.5;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float k = (float(i) + 0.5) / 8.0;
      sum += textureLod(uMirrorGlow, uv + vec2(shift * k, 0.01 + k * 0.19), 0.0).rgb * (1.0 - k);
    }
    // Levels off, or a lit road would light itself a little more with every picture until it is white.
    sum *= 0.5;
    return sum * 0.28 / (0.28 + max(sum.r, max(sum.g, sum.b)));
  }
`;

/** Keeps the mirror up to date with each finished picture. */
export class MirrorKeeper {
  private readonly picture: WebGLRenderTarget;
  private readonly copy: ShaderMaterial;

  constructor(source: Texture, private readonly distance: Texture, private readonly glow: Texture | null, private readonly camera: PerspectiveCamera, private readonly steps: number, trash: Trash) {
    this.picture = trash.keep(new WebGLRenderTarget(4, 4, {
      type: UnsignedInt101111Type, format: RGBFormat, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
    }));
    this.copy = trash.keep(
      new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: { uSource: { value: source } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uSource;
          varying vec2 vUv;
          void main() { gl_FragColor = vec4(min(texture2D(uSource, vUv).rgb, vec3(5.0)), 1.0); }`,
      }),
    );
  }

  /** Call once the picture and the distances are done. */
  render(pass: (material: ShaderMaterial, target: WebGLRenderTarget) => void): void {
    pass(this.copy, this.picture);
    mirror.uMirrorPicture.value = this.picture.texture;
    mirror.uMirrorDistance.value = this.distance;
    mirror.uMirrorGlow.value = this.glow;
    mirror.uMirrorCamera.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    mirror.uMirrorSteps.value = this.steps;
  }

  setSize(width: number, height: number): void {
    this.picture.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
  }

  /** Leaves the mirror alone if somebody else's picture is in it by now. */
  dispose(): void {
    if (mirror.uMirrorPicture.value !== this.picture.texture) return;
    mirror.uMirrorSteps.value = 0;
    mirror.uMirrorPicture.value = mirror.uMirrorDistance.value = mirror.uMirrorGlow.value = null;
  }
}
