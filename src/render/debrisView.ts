import type RAPIER from "@dimforge/rapier3d-compat";
import { Mesh, type Object3D, type Scene } from "three";
import type { Debris } from "../sim/damage";

/** Draws the parts that have come off cars. */
export class DebrisView {
  private readonly shown = new Map<RAPIER.RigidBody, Object3D>();

  constructor(private readonly scene: Scene) {}

  add(body: RAPIER.RigidBody, model: Object3D): void {
    this.shown.set(body, model);
    this.scene.add(model);
  }

  update(debris: readonly Debris[]): void {
    const alive = new Set(debris.map((d) => d.body));
    for (const [body, model] of this.shown) {
      if (alive.has(body)) {
        model.position.copy(body.translation());
        model.quaternion.copy(body.rotation());
      } else this.remove(body, model);
    }
  }

  dispose(): void {
    for (const [body, model] of this.shown) this.remove(body, model);
  }

  private remove(body: RAPIER.RigidBody, model: Object3D): void {
    model.removeFromParent();
    // The material belongs to the car it came off.
    if (model instanceof Mesh) model.geometry.dispose();
    this.shown.delete(body);
  }
}
