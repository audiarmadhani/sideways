import { BufferAttribute, BufferGeometry, Mesh, type MeshStandardMaterial, Vector3 } from "three";
import type { CarPart } from "../../game/contracts";
import type { CarGeometry } from "./sculptor";

/** Depth in m for each m/s lost, before toughness. */
const DEPTH_PER_SPEED = 0.02;
const DEEPEST_HIT = 0.26;
/** No point ever moves further than this, or than this share of its distance to the middle of the car. */
const MAX_DENT = 0.34;
const MAX_SHARE = 0.38;
/** The line through the middle that dents push towards but never past. */
const SPINE = { y: 0.12, halfLength: 1.15 } as const;

/** The body mesh, which starts out shared and gets its own copy of the geometry on the first hit. */
export class Bodywork {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  private own: BufferGeometry | null = null;
  private readonly taken = new Set<CarPart>();
  private readonly rest = new Vector3();
  private readonly now = new Vector3();

  constructor(private readonly pristine: CarGeometry, material: MeshStandardMaterial, private readonly toughness: number) {
    this.mesh = new Mesh(pristine.geometry, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  dent(point: Vector3, push: Vector3, strength: number): void {
    const force = strength / this.toughness;
    if (force < 0.5 || push.lengthSq() === 0) return;
    const { position, surface, normal } = this.attributes();
    const original = this.pristine.geometry.getAttribute("position");
    const direction = push.clone().normalize();
    const depth = Math.min(DEEPEST_HIT, force * DEPTH_PER_SPEED);
    const radius = Math.min(1.15, 0.45 + force * 0.035);
    const { rest, now } = this;

    const moved = new Set<number>();
    for (let i = 0; i < position.count; i++) {
      rest.fromBufferAttribute(original, i);
      const distance = rest.distanceTo(point);
      if (distance > radius || this.isTaken(i)) continue;
      const near = (1 - (distance / radius) ** 2) ** 2;
      // Vertices at the same spot get the same random number, so panels crumple without tearing.
      const crumple = 0.55 + 0.9 * scatter(rest);
      now.fromBufferAttribute(position, i);
      now.addScaledVector(direction, depth * near * crumple).sub(rest);
      const inward = Math.hypot(rest.x, rest.y - SPINE.y, Math.max(0, Math.abs(rest.z) - SPINE.halfLength));
      now.clampLength(0, Math.min(MAX_DENT, inward * MAX_SHARE)).add(rest);
      position.setXYZ(i, now.x, now.y, now.z);
      surface.setY(i, Math.min(255, surface.getY(i) + near * Math.min(1, force / 9) * 235));
      moved.add(i - (i % 3));
    }
    for (const i of moved) facet(position, normal, i);
    for (const attribute of [position, surface, normal]) attribute.needsUpdate = true;
  }

  /** Cuts a part out of the body. The copy's position says where it sat, in car space. */
  take(part: CarPart): Mesh<BufferGeometry, MeshStandardMaterial> | null {
    const range = this.pristine.parts.get(part);
    if (!range || this.taken.has(part)) return null;
    const { position, normal, surface } = this.attributes();
    const loose = new BufferGeometry();
    for (const [name, { array, itemSize }] of Object.entries({ position, normal, surface })) {
      loose.setAttribute(name, new BufferAttribute(array.slice(range.start * itemSize, (range.start + range.count) * itemSize), itemSize));
    }
    loose.computeBoundingBox();
    const centre = loose.boundingBox?.getCenter(new Vector3()) ?? new Vector3();
    loose.translate(-centre.x, -centre.y, -centre.z);
    loose.computeBoundingSphere();

    for (let i = range.start; i < range.start + range.count; i++) position.setXYZ(i, 0, 0, 0);
    position.needsUpdate = true;
    this.taken.add(part);
    const mesh = new Mesh(loose, this.mesh.material);
    mesh.castShadow = true;
    mesh.position.copy(centre);
    return mesh;
  }

  repair(): void {
    this.mesh.geometry = this.pristine.geometry;
    this.own?.dispose();
    this.own = null;
    this.taken.clear();
  }

  dispose(): void {
    this.own?.dispose();
  }

  private isTaken(i: number): boolean {
    for (const part of this.taken) {
      const range = this.pristine.parts.get(part);
      if (range && i >= range.start && i < range.start + range.count) return true;
    }
    return false;
  }

  private attributes(): { position: BufferAttribute; normal: BufferAttribute; surface: BufferAttribute } {
    this.own ??= this.pristine.geometry.clone();
    this.mesh.geometry = this.own;
    // toGeometry in sculptor.ts always creates these three as plain buffer attributes.
    const get = (name: string) => this.own?.getAttribute(name) as BufferAttribute;
    return { position: get("position"), normal: get("normal"), surface: get("surface") };
  }
}

const a = new Vector3(), b = new Vector3(), c = new Vector3();
/** Gives a bent triangle one flat normal, which is what makes it look creased. */
function facet(position: BufferAttribute, normal: BufferAttribute, start: number): void {
  a.fromBufferAttribute(position, start);
  b.fromBufferAttribute(position, start + 1).sub(a);
  c.fromBufferAttribute(position, start + 2).sub(a);
  b.cross(c).normalize();
  for (let i = start; i < start + 3; i++) normal.setXYZ(i, b.x, b.y, b.z);
}

/** 0 to 1, always the same for the same place. */
function scatter(p: Vector3): number {
  const s = Math.sin(Math.round(p.x * 50) * 12.99 + Math.round(p.y * 50) * 78.23 + Math.round(p.z * 50) * 37.72) * 43758.5453;
  return s - Math.floor(s);
}
