import { type BufferGeometry, InstancedMesh, type Material, Matrix4, Quaternion, Sphere, Vector3 } from "three";
import { CAR, type Car } from "../../sim/car";

/** The wheel may not climb further than this into its arch, however hard the landing. */
const HIGHEST = 0.02;
/** How quickly the drawn wheel follows the spring, per second. */
const FOLLOW = 45;

const position = new Vector3(), scale = new Vector3(1, 1, 1), turn = new Quaternion(), roll = new Quaternion(), matrix = new Matrix4();
const UP = new Vector3(0, 1, 0), RIGHT = new Vector3(1, 0, 0);

/** All four wheels in one draw call. The model's outer face points to the right. */
export class Wheels {
  readonly mesh: InstancedMesh;
  /** Height of each wheel's centre in car space: front left, front right, rear left, rear right. */
  readonly heights: [number, number, number, number];

  /** `y` is where the wheels hang until the first update. */
  constructor(geometry: BufferGeometry, material: Material, y: number) {
    this.mesh = new InstancedMesh(geometry, material, 4);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.boundingSphere = new Sphere(new Vector3(), 2.1);
    this.heights = [y, y, y, y];
    for (const i of [0, 1, 2, 3] as const) {
      this.place(i, (i % 2 === 0 ? -1 : 1) * CAR.halfTrack, y, (i < 2 ? -1 : 1) * CAR.halfBase, 0, 0);
    }
  }

  update(car: Car, dt: number): void {
    const { travel } = car.tuning;
    const follow = 1 - Math.exp(-FOLLOW * dt);
    for (const i of [0, 1, 2, 3] as const) {
      const w = car.wheels[i];
      const target = w.mount.y - travel + Math.min(w.compression, travel);
      this.heights[i] += (target - this.heights[i]) * follow;
      this.place(i, w.mount.x, Math.min(HIGHEST, this.heights[i]), w.mount.z, -w.steer, -w.angle);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.dispose();
  }

  private place(i: number, x: number, y: number, z: number, steer: number, spin: number): void {
    const leftSide = x < 0;
    // The left wheels are the same model turned around, so they roll the other way.
    turn.setFromAxisAngle(UP, steer + (leftSide ? Math.PI : 0)).multiply(roll.setFromAxisAngle(RIGHT, leftSide ? -spin : spin));
    this.mesh.setMatrixAt(i, matrix.compose(position.set(x, y, z), turn, scale));
  }
}
