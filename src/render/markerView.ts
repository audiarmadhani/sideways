import { AdditiveBlending, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, RingGeometry, type Scene, ShaderMaterial } from "three";
import type { Marker } from "../sim/getaway";

const COLOURS = { pickup: new Color("#ffc21a"), dropoff: new Color("#3be08a") } as const;
const BEAM_HEIGHT = 9;

/** A column of light over a ring on the road, with an arrow bobbing above it: stop here. */
export class MarkerView {
  private readonly root = new Group();
  private readonly beam: Mesh<CylinderGeometry, ShaderMaterial>;
  private readonly ring: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly arrow: Mesh<ConeGeometry, MeshBasicMaterial>;
  private time = 0;

  constructor(scene: Scene) {
    this.beam = new Mesh(
      new CylinderGeometry(1, 1, BEAM_HEIGHT, 40, 1, true).translate(0, BEAM_HEIGHT / 2, 0),
      new ShaderMaterial({
        uniforms: { uColour: { value: new Color() }, uTime: { value: 0 } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: /* glsl */ `
          uniform vec3 uColour; uniform float uTime; varying vec2 vUv;
          void main() {
            // Interpolation can overshoot 1 at the rim, and a negative base makes pow() blow up.
            float fade = pow(max(0.0, 1.0 - vUv.y), 2.2);
            float bands = 0.75 + 0.25 * sin(vUv.y * 24.0 - uTime * 5.0);
            gl_FragColor = vec4(uColour * fade * bands * 0.42, 1.0);
          }`,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
      }),
    );
    this.ring = new Mesh(
      new RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }),
    );
    this.arrow = new Mesh(new ConeGeometry(0.75, 1.5, 4).rotateX(Math.PI), new MeshBasicMaterial());
    this.root.add(this.beam, this.ring, this.arrow);
    this.root.visible = false;
    scene.add(this.root);
  }

  update(marker: Marker | null, dt: number): void {
    this.root.visible = marker !== null;
    if (!marker) return;
    this.time += dt;
    const colour = COLOURS[marker.kind];
    this.root.position.copy(marker.position);
    this.beam.scale.set(marker.radius, 1, marker.radius);
    this.beam.material.uniforms["uColour"]?.value.copy(colour);
    const clock = this.beam.material.uniforms["uTime"];
    if (clock) clock.value = this.time;
    const pulse = 1 + Math.sin(this.time * 4) * 0.03;
    this.ring.scale.set(marker.radius * pulse, 1, marker.radius * pulse);
    this.ring.position.y = 0.12;
    this.ring.material.color.copy(colour);
    this.arrow.material.color.copy(colour);
    this.arrow.position.y = 4 + Math.sin(this.time * 3) * 0.4;
    this.arrow.rotation.y = this.time * 1.6;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const part of [this.beam, this.ring, this.arrow]) {
      part.geometry.dispose();
      part.material.dispose();
    }
  }
}
