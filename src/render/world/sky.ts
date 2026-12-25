import { BackSide, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, type WebGLRenderer } from "three";
import type { Look } from "./look";
import type { Trash, WorldUniforms } from "./surface";

const RADIUS = 820;

/** The dome overhead. Also baked into the light that reaches every surface from all around. */
export function buildSky(renderer: WebGLRenderer, look: Look, uniforms: WorldUniforms, trash: Trash) {
  const material = (disc: number) =>
    trash.keep(
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTime: uniforms.uTime,
          uShades: uniforms.uShades,
          uTop: { value: look.skyTop },
          uHorizon: { value: look.skyHorizon },
          uGround: { value: look.skyGround },
          uGlow: { value: look.sunGlow },
          uSunDirection: { value: look.sunDirection },
          uCloud: { value: look.cloud },
          uStars: { value: look.stars },
          uDisc: { value: disc },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDirection;
          void main() {
            vDirection = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform sampler2D uShades;
          uniform vec3 uTop;
          uniform vec3 uHorizon;
          uniform vec3 uGround;
          uniform vec3 uGlow;
          uniform vec3 uSunDirection;
          uniform float uCloud;
          uniform float uStars;
          uniform float uDisc;
          varying vec3 vDirection;
          void main() {
            vec3 d = normalize(vDirection);
            vec3 colour = mix(uHorizon, uTop, pow(clamp(d.y, 0.0, 1.0), 0.55));
            float toSun = max(dot(d, uSunDirection), 0.0);
            vec2 p = d.xz / (max(d.y, 0.0) + 0.14);
            float cover = texture2D(uShades, p * 0.09 + uTime * 0.0004).r * 0.6 + texture2D(uShades, p.yx * 0.23 - uTime * 0.0007).a * 0.4;
            float cloud = smoothstep(0.78 - uCloud * 0.6, 1.02 - uCloud * 0.35, cover) * smoothstep(0.0, 0.16, d.y);
            float star = pow(texture2D(uShades, p * 0.9).g, 34.0) * uStars * smoothstep(0.05, 0.4, d.y);
            colour += star * 2.2 * (1.0 - cloud);
            colour = mix(colour, mix(uHorizon, uGlow, 0.12 + 0.3 * pow(toSun, 3.0)) * (0.8 + 0.5 * cover), cloud * 0.8);
            colour += uGlow * (pow(toSun, 9.0) * 0.28 + pow(toSun, 90.0) * 0.7) * (1.0 - cloud * 0.6);
            colour += uGlow * smoothstep(0.9994, 0.9997, toSun) * 7.0 * uDisc * (1.0 - cloud);
            colour = mix(colour, uGround, smoothstep(0.015, -0.12, d.y));
            gl_FragColor = vec4(colour, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );

  const geometry = trash.keep(new SphereGeometry(RADIUS, 48, 32));
  const dome = new Mesh(geometry, material(1));
  dome.frustumCulled = false;
  dome.renderOrder = -10;

  const studio = new Scene();
  // Without the disc: the sun lamp already gives that highlight.
  studio.add(new Mesh(geometry, material(0)));
  const bake = () => {
    const generator = new PMREMGenerator(renderer);
    const environment = trash.keep(generator.fromScene(studio, 0, 1, RADIUS * 1.5));
    generator.dispose();
    return environment.texture;
  };
  return { dome, bake };
}
