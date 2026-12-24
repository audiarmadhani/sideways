import { BufferAttribute, InstancedBufferGeometry, InterleavedBufferAttribute, Mesh, type Scene, type ShaderMaterial, type Vector3 } from "three";
import { InstanceRing } from "./instanceRing";

/** Vec4 attributes every particle has. What `shape`, `look` and `place` hold is up to each shader. */
const NAMES = ["birth", "motion", "shape", "look", "place"] as const;
/** Where each attribute starts within an instance. */
export const SHAPE = 8;
export const LOOK = 12;
export const PLACE = 16;

/**
 * One draw call of quads. A particle is written once, when it is born, and moved entirely by its
 * vertex shader. Shaders see `corner`, -1 to 1 on both axes.
 */
export class ParticlePool {
  readonly time = { value: 0 };
  readonly data: Float32Array;
  private readonly ring: InstanceRing;
  private readonly mesh: Mesh<InstancedBufferGeometry>;
  private lastDeath = 0;

  constructor(private readonly scene: Scene, capacity: number, private readonly material: ShaderMaterial, renderOrder: number, layer = 0) {
    this.ring = new InstanceRing(capacity, NAMES.length * 4);
    this.data = this.ring.data;
    material.uniforms["time"] = this.time;
    this.mesh = new Mesh(quads(this.ring, NAMES), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.layers.set(layer);
    scene.add(this.mesh);
  }

  /** Whether anything is in the air. */
  get alive(): boolean {
    return this.mesh.visible;
  }

  /** Writes position, velocity and life span, and returns where the rest of the particle goes in `data`. */
  spawn(at: Vector3, vx: number, vy: number, vz: number, span: number): number {
    const { data } = this;
    const i = this.ring.claim();
    const now = this.time.value;
    data[i] = at.x;
    data[i + 1] = at.y;
    data[i + 2] = at.z;
    data[i + 3] = now;
    data[i + 4] = vx;
    data[i + 5] = vy;
    data[i + 6] = vz;
    data[i + 7] = span;
    this.lastDeath = Math.max(this.lastDeath, now + span);
    return i;
  }

  update(time: number): void {
    this.time.value = time;
    // Also drawn at the very start, when it is empty, so its shader is ready before the first slide.
    this.mesh.visible = time <= this.lastDeath;
    this.ring.flush();
    this.mesh.geometry.instanceCount = this.ring.used;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** A geometry of instanced quads with one vec4 attribute per name, laid out in the ring in order. */
export function quads(ring: InstanceRing, names: readonly string[]): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("corner", new BufferAttribute(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  names.forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(ring.buffer, 4, i * 4)));
  geometry.instanceCount = ring.used;
  return geometry;
}
