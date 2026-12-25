import {
  ACESFilmicToneMapping, AddEquation, CustomBlending, DepthTexture, FloatType, LinearFilter, NearestFilter, NoBlending, NoToneMapping, OneFactor, type PerspectiveCamera, RedFormat, RGBFormat, type Scene, ShaderMaterial,
  Color, HalfFloatType, OneMinusSrcAlphaFactor, RGBAFormat, UnsignedByteType, UnsignedInt101111Type, UnsignedIntType, Vector2, type WebGLRenderer, WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import type { Settings } from "../../game/contracts";
import type { Conditions } from "../../sim/surfaces";
import { haze, HAZE_LAYER } from "./haze";
import { lookOf } from "./look";
import { MirrorKeeper } from "./mirror";
import { Trash } from "./surface";

export interface Pipeline {
  /** Builds the shaders of everything in the scene, also of what isn't in view yet. The game would freeze when it first appears. */
  prepare(): void;
  render(dt: number): void;
  /** Width and height in CSS pixels. Sizes the renderer too. */
  setSize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

/** Looks along each reflected ray in a puddle. */
const MIRROR_STEPS = { medium: 7, high: 11 } as const;
const GLOW_LEVELS = 4;
/** Brighter than white in four bytes a pixel. Anything larger makes a Retina screen crawl. */
const BRIGHT = { type: UnsignedInt101111Type, format: RGBFormat } as const;

/** Turns the scene into the final picture: glow, contact shadows, colour grading, tone mapping. */
export function createPipeline(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, conditions: Conditions, quality: Settings["quality"]): Pipeline {
  const look = lookOf(conditions);
  renderer.toneMappingExposure = look.exposure;
  if (quality === "low") {
    renderer.toneMapping = ACESFilmicToneMapping;
    return {
      prepare: () => void renderer.compile(scene, camera),
      render() {
        haze.uniforms.uHazeApart.value = 0;
        camera.layers.enable(HAZE_LAYER);
        renderer.render(scene, camera);
        camera.layers.disable(HAZE_LAYER);
      },
      setSize(width, height, pixelRatio) {
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(width, height, false);
      },
      dispose: () => undefined,
    };
  }
  // The last pass does it instead.
  renderer.toneMapping = NoToneMapping;

  const trash = new Trash();
  const picture = trash.keep(new WebGLRenderTarget(4, 4, BRIGHT));
  const glow = Array.from({ length: GLOW_LEVELS }, () => trash.keep(new WebGLRenderTarget(4, 4, { ...BRIGHT, depthBuffer: false })));
  const quad = new FullScreenQuad();
  const pass = (material: ShaderMaterial, target: WebGLRenderTarget | null) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    quad.render(renderer);
  };

  const shrink = trash.keep(shrinkMaterial());
  const grow = trash.keep(growMaterial());
  const final = trash.keep(finalMaterial(look));
  final.uniforms["uGlowMap"] = { value: glow[0]?.texture ?? null };
  final.uniforms["uPicture"] = { value: picture.texture };
  const contact = new ContactShadows(picture, camera, trash);
  final.uniforms["uContact"] = { value: contact.result.texture };
  const dust = new HazePass(renderer, scene, camera, contact.distance, trash);
  const mirror = new MirrorKeeper(picture.texture, contact.distance.texture, glow[0]?.texture ?? null, camera, MIRROR_STEPS[quality], trash);

  return {
    prepare() {
      // Shaders depend on what they draw into.
      renderer.setRenderTarget(picture);
      renderer.compile(scene, camera);
      renderer.setRenderTarget(null);
    },
    render() {
      const autoClear = renderer.autoClear;
      renderer.autoClear = true;
      renderer.setRenderTarget(picture);
      renderer.render(scene, camera);
      renderer.autoClear = false;
      contact.render(pass);
      if (haze.any) dust.render(pass, picture);
      mirror.render(pass);

      let source = picture;
      glow.forEach((target, i) => {
        set(shrink, "uSource", source.texture);
        set(shrink, "uTexel", TEXEL.set(1 / source.width, 1 / source.height));
        set(shrink, "uFirst", i === 0 ? 1 : 0);
        pass(shrink, target);
        source = target;
      });
      for (let i = glow.length - 1; i > 0; i--) {
        const from = glow[i];
        const to = glow[i - 1];
        if (!from || !to) continue;
        set(grow, "uSource", from.texture);
        set(grow, "uTexel", TEXEL.set(1 / from.width, 1 / from.height));
        pass(grow, to);
      }
      pass(final, null);
      renderer.autoClear = autoClear;
    },
    setSize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      const w = Math.max(1, Math.floor(width * pixelRatio));
      const h = Math.max(1, Math.floor(height * pixelRatio));
      picture.setSize(w, h);
      glow.forEach((target, i) => target.setSize(Math.max(1, w >> (i + 2)), Math.max(1, h >> (i + 2))));
      contact.setSize(w, h);
      dust.setSize(w, h);
      mirror.setSize(w, h);
      final.uniforms["uTexel"]?.value.set(1 / w, 1 / h);
    },
    dispose() {
      mirror.dispose();
      quad.dispose();
      trash.empty();
    },
  };
}

const TEXEL = new Vector2();
const CLEAR = new Color();

function set(material: ShaderMaterial, name: string, value: unknown): void {
  const uniform = material.uniforms[name];
  if (uniform) uniform.value = value;
}

/** Makes the picture smaller with a wide, stable filter: to a quarter in the first step, which also drops everything that isn't bright, then to half each time. */
function shrinkMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
    uniforms: { uSource: { value: null }, uTexel: { value: new Vector2() }, uFirst: { value: 0 } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSource;
      uniform vec2 uTexel;
      uniform float uFirst;
      varying vec2 vUv;
      vec3 at(float x, float y) { return min(texture2D(uSource, vUv + vec2(x, y) * uTexel).rgb, vec3(40.0)); }
      /** Weighs down single very bright pixels, which would otherwise flicker as they move. */
      vec4 calm(vec3 c) { float w = 1.0 / (1.0 + max(c.r, max(c.g, c.b))); return vec4(c * w, w); }
      void main() {
        vec3 a = at(-2.0, -2.0), b = at(0.0, -2.0), c = at(2.0, -2.0);
        vec3 d = at(-2.0, 0.0), e = at(0.0, 0.0), f = at(2.0, 0.0);
        vec3 g = at(-2.0, 2.0), h = at(0.0, 2.0), i = at(2.0, 2.0);
        vec3 j = at(-1.0, -1.0), k = at(1.0, -1.0), l = at(-1.0, 1.0), m = at(1.0, 1.0);
        vec3 colour;
        if (uFirst > 0.5) {
          vec4 sum = calm((j + k + l + m) * 0.25) * 0.5;
          sum += calm((a + b + d + e) * 0.25) * 0.125;
          sum += calm((b + c + e + f) * 0.25) * 0.125;
          sum += calm((d + e + g + h) * 0.25) * 0.125;
          sum += calm((e + f + h + i) * 0.25) * 0.125;
          colour = sum.rgb / sum.a;
          float peak = max(colour.r, max(colour.g, colour.b));
          float over = clamp(peak - 1.05, 0.0, 0.9);
          colour *= max(over * over / 1.8, peak - 1.5) / max(peak, 1e-4);
          colour = max(colour, vec3(0.0));
        } else {
          colour = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
        }
        gl_FragColor = vec4(colour, 1.0);
      }`,
  });
}

/** Adds a blurred copy of a small level on top of the next larger one. */
function growMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    uniforms: { uSource: { value: null }, uTexel: { value: new Vector2() } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSource;
      uniform vec2 uTexel;
      varying vec2 vUv;
      vec3 at(float x, float y) { return texture2D(uSource, vUv + vec2(x, y) * uTexel).rgb; }
      void main() {
        vec3 colour = at(0.0, 0.0) * 4.0
          + (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 2.0
          + at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0);
        gl_FragColor = vec4(colour / 16.0 * 0.85, 1.0);
      }`,
  });
}

function finalMaterial(look: ReturnType<typeof lookOf>): ShaderMaterial {
  return new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
    toneMapped: false,
    uniforms: {
      uTexel: { value: new Vector2() },
      uBloom: { value: look.bloom },
      uExposure: { value: look.exposure },
      uSaturation: { value: look.saturation },
      uContrast: { value: look.contrast },
      uShadowTint: { value: look.shadowTint },
      uLightTint: { value: look.lightTint },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPicture;
      uniform vec2 uTexel;
      uniform sampler2D uGlowMap;
      uniform sampler2D uContact;
      uniform float uBloom;
      uniform float uExposure;
      uniform float uSaturation;
      uniform float uContrast;
      uniform vec3 uShadowTint;
      uniform vec3 uLightTint;
      varying vec2 vUv;

      /** The same curve as three's ACESFilmicToneMapping, so every quality setting has the same tones. */
      vec3 filmic(vec3 c) {
        const mat3 toCurve = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
        const mat3 fromCurve = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
        c = toCurve * (c / 0.6);
        c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
        return clamp(fromCurve * c, 0.0, 1.0);
      }

      vec3 at(vec2 offset) { return texture2D(uPicture, vUv + offset * uTexel).rgb; }
      /** Roughly as the eye will see it, so a lamp against the night counts as one edge and not as a hundred. */
      float seen(vec3 c) { float l = dot(c, vec3(0.299, 0.587, 0.114)); return sqrt(l / (l + 0.6)); }

      /**
       * Smooths jagged edges by blurring along them, as in FXAA. Multisampling looks a little better but
       * triples the time a frame takes on a Retina screen.
       */
      vec3 smoothed() {
        vec3 centre = at(vec2(0.0));
        float m = seen(centre);
        float a = seen(at(vec2(-1.0, -1.0))), b = seen(at(vec2(1.0, -1.0)));
        float c = seen(at(vec2(-1.0, 1.0))), d = seen(at(vec2(1.0, 1.0)));
        float least = min(m, min(min(a, b), min(c, d)));
        float most = max(m, max(max(a, b), max(c, d)));
        if (most - least < max(0.03, most * 0.09)) return centre;
        vec2 along = vec2((c + d) - (a + b), (a + c) - (b + d));
        float level = max((a + b + c + d) * 0.03, 0.008);
        along = clamp(along / (min(abs(along.x), abs(along.y)) + level), -8.0, 8.0);
        vec3 near = 0.5 * (at(along * -0.1667) + at(along * 0.1667));
        vec3 wide = near * 0.5 + 0.25 * (at(along * -0.5) + at(along * 0.5));
        float w = seen(wide);
        return w < least || w > most ? near : wide;
      }

      void main() {
        vec3 colour = smoothed();
        float open = texture2D(uContact, vUv).r;
        // Bright things, such as lamps, don't get darker in a corner.
        colour *= mix(open, 1.0, smoothstep(1.0, 3.0, max(colour.r, max(colour.g, colour.b))));
        colour += texture2D(uGlowMap, vUv).rgb * uBloom;
        vec2 out2 = (vUv - 0.5) * vec2(1.0, 0.86);
        colour *= 1.0 - dot(out2, out2) * 0.62;
        colour *= uExposure;
        float luma = dot(colour, vec3(0.2126, 0.7152, 0.0722));
        colour = max(mix(vec3(luma), colour, uSaturation), 0.0);
        colour *= mix(uShadowTint, uLightTint, smoothstep(0.02, 0.6, luma));
        colour = filmic(colour);
        colour = mix(colour, colour * colour * (3.0 - 2.0 * colour), (uContrast - 1.0) * 2.0);
        colour = mix(colour * 12.92, 1.055 * pow(colour, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, colour));
        // A little noise hides the steps in dark gradients.
        colour += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
        gl_FragColor = vec4(colour, 1.0);
      }`,
  });
}

/** Draws smoke and dust at half size, behind whatever is solid, and lays them over the picture. */
class HazePass {
  private readonly target: WebGLRenderTarget;
  private readonly lay: ShaderMaterial;

  constructor(private readonly renderer: WebGLRenderer, private readonly scene: Scene, private readonly camera: PerspectiveCamera, private readonly distance: WebGLRenderTarget, trash: Trash) {
    this.target = trash.keep(new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
    this.lay = trash.keep(
      new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        uniforms: { uSource: { value: this.target.texture } },
        vertexShader: VERTEX,
        fragmentShader: /* glsl */ `
          uniform sampler2D uSource;
          varying vec2 vUv;
          void main() { gl_FragColor = texture2D(uSource, vUv); }`,
      }),
    );
  }

  render(pass: (material: ShaderMaterial, target: WebGLRenderTarget) => void, picture: WebGLRenderTarget): void {
    const { renderer, scene, camera } = this;
    const { background } = scene;
    const { autoUpdate } = renderer.shadowMap;
    const { mask } = camera.layers;
    scene.background = null;
    scene.matrixWorldAutoUpdate = renderer.shadowMap.autoUpdate = false;
    camera.layers.set(HAZE_LAYER);
    haze.uniforms.uHazeDistance.value = this.distance.texture;
    haze.uniforms.uHazeApart.value = 1;
    renderer.getClearColor(CLEAR);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.target);
    renderer.clear(true, false, false);
    renderer.render(scene, camera);
    renderer.setClearColor(CLEAR, alpha);
    camera.layers.mask = mask;
    scene.background = background;
    scene.matrixWorldAutoUpdate = true;
    renderer.shadowMap.autoUpdate = autoUpdate;
    pass(this.lay, picture);
  }

  setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
  }
}

/**
 * Darkens creases and the ground under things. Works on a half-size copy of the depth buffer: reading
 * the full one all over the place costs more than drawing the scene.
 */
class ContactShadows {
  readonly result: WebGLRenderTarget;
  /** Metres from the camera, half size. */
  readonly distance: WebGLRenderTarget;
  private readonly rough: WebGLRenderTarget;
  private readonly copy: ShaderMaterial;
  private readonly measure: ShaderMaterial;
  private readonly smooth: ShaderMaterial;
  /** Half the width and height of the view, one metre from the camera. */
  private readonly spread = new Vector2();

  constructor(picture: WebGLRenderTarget, private readonly camera: PerspectiveCamera, trash: Trash) {
    const depth = new DepthTexture(4, 4, UnsignedIntType);
    picture.depthTexture = trash.keep(depth);
    this.distance = trash.keep(new WebGLRenderTarget(4, 4, { format: RedFormat, type: FloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter }));
    const options = { format: RedFormat, type: UnsignedByteType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter } as const;
    this.result = trash.keep(new WebGLRenderTarget(4, 4, options));
    this.rough = trash.keep(new WebGLRenderTarget(4, 4, options));
    const settings = { depthTest: false, depthWrite: false, blending: NoBlending, vertexShader: VERTEX } as const;
    this.copy = trash.keep(
      new ShaderMaterial({
        ...settings,
        uniforms: { uDepth: { value: depth }, uNear: { value: 1 }, uFar: { value: 1 } },
        fragmentShader: /* glsl */ `
          uniform sampler2D uDepth;
          uniform float uNear;
          uniform float uFar;
          varying vec2 vUv;
          void main() { gl_FragColor = vec4(uNear * uFar / (uFar - texture2D(uDepth, vUv).r * (uFar - uNear)), 0.0, 0.0, 1.0); }`,
      }),
    );
    this.measure = trash.keep(
      new ShaderMaterial({
        ...settings,
        uniforms: { uDistance: { value: this.distance.texture }, uSpread: { value: this.spread }, uTexel: { value: new Vector2() } },
        fragmentShader: /* glsl */ `
          uniform sampler2D uDistance;
          uniform vec2 uSpread;
          uniform vec2 uTexel;
          varying vec2 vUv;
          vec3 viewAt(vec2 uv) {
            // Exactly on a pixel, or position and depth come from different places.
            uv = (floor(uv / uTexel) + 0.5) * uTexel;
            return vec3((uv * 2.0 - 1.0) * uSpread, -1.0) * texture2D(uDistance, uv).r;
          }
          void main() {
            vec3 p = viewAt(vUv);
            // Take the slope from the side without a jump in depth, so outlines stay clean.
            vec3 r = viewAt(vUv + vec2(uTexel.x, 0.0)) - p, l = p - viewAt(vUv - vec2(uTexel.x, 0.0));
            vec3 u = viewAt(vUv + vec2(0.0, uTexel.y)) - p, d = p - viewAt(vUv - vec2(0.0, uTexel.y));
            vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
            const float REACH = 1.5;
            const int LOOKS = 7;
            // Sixteen directions in a 4 x 4 tile, which the 4 x 4 blur afterwards averages away exactly.
            vec2 tile = mod(floor(gl_FragCoord.xy), 4.0);
            float turn = mod(tile.x * 5.0 + tile.y * 11.0 + floor(tile.y * 0.5) * 2.0, 16.0) / 16.0 * 6.2832;
            float blocked = 0.0;
            for (int i = 0; i < LOOKS; i++) {
              float a = turn + float(i) * 2.3999632;
              vec2 offset = vec2(cos(a), sin(a)) / uSpread * (float(i) + 0.5) / float(LOOKS) * REACH * 0.5 / -p.z;
              vec3 gap = viewAt(vUv + offset) - p;
              float d2 = dot(gap, gap);
              blocked += max(dot(gap, n) - 0.04, 0.0) / sqrt(d2 + 1e-4) * smoothstep(REACH * REACH * 1.6, 0.0, d2);
            }
            float open = clamp(1.0 - blocked * 2.6 / float(LOOKS), 0.0, 1.0);
            gl_FragColor = vec4(mix(open, 1.0, smoothstep(90.0, 160.0, -p.z)), 0.0, 0.0, 1.0);
          }`,
      }),
    );
    this.smooth = trash.keep(
      new ShaderMaterial({
        ...settings,
        uniforms: { uSource: { value: this.rough.texture }, uTexel: { value: new Vector2() } },
        // Four looks between pixels average the 4 x 4 around this one.
        fragmentShader: /* glsl */ `
          uniform sampler2D uSource;
          uniform vec2 uTexel;
          varying vec2 vUv;
          float at(float x, float y) { return texture2D(uSource, vUv + vec2(x, y) * uTexel).r; }
          void main() { gl_FragColor = vec4((at(-1.5, -1.5) + at(0.5, -1.5) + at(-1.5, 0.5) + at(0.5, 0.5)) * 0.25, 0.0, 0.0, 1.0); }`,
      }),
    );
  }

  render(pass: (material: ShaderMaterial, target: WebGLRenderTarget) => void): void {
    const { projectionMatrix, near, far } = this.camera;
    const { elements } = projectionMatrix;
    this.spread.set(1 / elements[0], 1 / elements[5]);
    set(this.copy, "uNear", near);
    set(this.copy, "uFar", far);
    pass(this.copy, this.distance);
    pass(this.measure, this.rough);
    pass(this.smooth, this.result);
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, width >> 1);
    const h = Math.max(1, height >> 1);
    for (const target of [this.distance, this.rough, this.result]) target.setSize(w, h);
    this.measure.uniforms["uTexel"]?.value.set(1 / w, 1 / h);
    this.smooth.uniforms["uTexel"]?.value.set(1 / w, 1 / h);
  }
}
