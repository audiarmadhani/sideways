import { DynamicDrawUsage, InstancedInterleavedBuffer } from "three";

/** Per-instance data that is only ever appended to. The oldest instance is overwritten first. */
export class InstanceRing {
  readonly data: Float32Array;
  readonly buffer: InstancedInterleavedBuffer;
  private next = 0;
  private fresh = 0;
  /** How many instances have ever been filled in. The rest needn't be drawn. */
  used = 0;

  constructor(readonly capacity: number, readonly stride: number) {
    this.data = new Float32Array(capacity * stride);
    this.buffer = new InstancedInterleavedBuffer(this.data, stride, 1);
    this.buffer.setUsage(DynamicDrawUsage);
  }

  /** Offset in `data` of the instance to fill in next. */
  claim(): number {
    const offset = this.next * this.stride;
    this.next = (this.next + 1) % this.capacity;
    this.fresh = Math.min(this.capacity, this.fresh + 1);
    this.used = Math.min(this.capacity, this.used + 1);
    return offset;
  }

  /** Hands everything claimed since the last call to the GPU, as one or two ranges. */
  flush(): void {
    if (this.fresh === 0) return;
    const { capacity, stride, next, fresh } = this;
    const tail = Math.min(fresh, next);
    if (tail > 0) this.buffer.addUpdateRange((next - tail) * stride, tail * stride);
    if (fresh > tail) this.buffer.addUpdateRange((capacity - (fresh - tail)) * stride, (fresh - tail) * stride);
    this.buffer.needsUpdate = true;
    this.fresh = 0;
  }
}
