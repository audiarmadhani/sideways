import { type BufferGeometry, Color, type Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3 } from "three";
import type { Dress } from "./material";

/** What the camera can see this frame. */
export interface Viewpoint {
  /** A little wider than the picture, so shadows don't pop in at the edges. */
  readonly frustum: Frustum;
  /** Just the picture, for things without shadows. */
  readonly tight: Frustum;
  readonly eye: Vector3;
  readonly focus: Vector3;
}

export interface Placement {
  readonly position: Vector3;
  readonly yaw?: number;
  readonly scale?: number | Vector3;
  readonly tint?: Color;
  /** Leans to stand square on this, usually the slope of the ground. */
  readonly up?: Vector3;
}

/** Instances that appear and disappear together. */
export interface Block {
  readonly bounds: Sphere;
  readonly count: number;
  readonly matrices: Float32Array;
  readonly colours: Float32Array;
}

const WHITE = new Color(1, 1, 1);
const Y = new Vector3(0, 1, 0);
const scratch = { matrix: new Matrix4(), turn: new Quaternion(), tilt: new Quaternion(), scale: new Vector3() };

/** `reach` is the size of one instance at scale 1, for culling. */
export function blockOf(placements: readonly Placement[], reach: number): Block {
  const matrices = new Float32Array(placements.length * 16);
  const colours = new Float32Array(placements.length * 3);
  const { matrix, turn, tilt, scale } = scratch;
  let biggest = 0;
  placements.forEach((p, i) => {
    turn.setFromAxisAngle(Y, p.yaw ?? 0);
    if (p.up) turn.premultiply(tilt.setFromUnitVectors(Y, p.up));
    if (p.scale instanceof Vector3) scale.copy(p.scale);
    else scale.setScalar(p.scale ?? 1);
    biggest = Math.max(biggest, scale.x, scale.y, scale.z);
    matrix.compose(p.position, turn, scale).toArray(matrices, i * 16);
    (p.tint ?? WHITE).toArray(colours, i * 3);
  });
  const bounds = new Sphere().setFromPoints(placements.map((p) => p.position));
  bounds.radius += biggest * reach;
  return { bounds, count: placements.length, matrices, colours };
}

export interface FieldOptions {
  readonly capacity: number;
  readonly castShadow: boolean;
  /** Drawn only this far from the camera, metres: from, up to. */
  readonly range?: readonly [number, number];
  /** Drawn only this far from the player, metres. */
  readonly reach?: number;
}

/** One instanced mesh that only ever holds the blocks in view, so the rest cost nothing to draw. */
export class Field {
  readonly mesh: InstancedMesh;
  private readonly blocks: Block[] = [];
  private shown: number[] = [];
  private next: number[] = [];
  private readonly near: number;
  private readonly far: number;
  private readonly reach: number;
  private readonly capacity: number;

  constructor(geometry: BufferGeometry, dress: Dress, options: FieldOptions) {
    [this.near, this.far] = options.range ?? [0, Infinity];
    this.reach = options.reach ?? Infinity;
    this.capacity = options.capacity;
    this.mesh = new InstancedMesh(geometry, dress.surface, options.capacity);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(options.capacity * 3), 3);
    this.mesh.customDepthMaterial = dress.shadow;
    this.mesh.castShadow = options.castShadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  add(block: Block): void {
    if (block.count > 0) this.blocks.push(block);
  }

  update(view: Viewpoint): void {
    const frustum = this.mesh.castShadow ? view.frustum : view.tight;
    this.next.length = 0;
    for (let i = 0; i < this.blocks.length; i++) {
      const bounds = this.blocks[i]?.bounds;
      if (!bounds) continue;
      if (bounds.center.distanceTo(view.focus) - bounds.radius > this.reach) continue;
      const distance = bounds.center.distanceTo(view.eye);
      if (distance >= this.near && distance < this.far && frustum.intersectsSphere(bounds)) this.next.push(i);
    }
    if (this.next.length === this.shown.length && this.next.every((id, k) => id === this.shown[k])) return;
    [this.shown, this.next] = [this.next, this.shown];
    this.fill();
  }

  private fill(): void {
    const { instanceMatrix, instanceColor } = this.mesh;
    let count = 0;
    for (const id of this.shown) {
      const block = this.blocks[id];
      if (!block || !instanceColor || count + block.count > this.capacity) continue;
      instanceMatrix.array.set(block.matrices, count * 16);
      instanceColor.array.set(block.colours, count * 3);
      count += block.count;
    }
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (!instanceColor || count === 0) return;
    instanceMatrix.clearUpdateRanges();
    instanceMatrix.addUpdateRange(0, count * 16);
    instanceMatrix.needsUpdate = true;
    instanceColor.clearUpdateRanges();
    instanceColor.addUpdateRange(0, count * 3);
    instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
