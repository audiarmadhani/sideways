import { type Color, GreaterDepth, Mesh, MeshBasicMaterial, type Object3D, type Scene, Shape, ShapeGeometry } from "three";
import type { CarSpec } from "../sim/carSpecs";
import type { CarSetup } from "../sim/parts";
import { carModel } from "./cars/library";

/** Just clear of the roof, wing and load, so that the car itself never counts as being in the way. */
const CLEAR = 0.04;

/** The outline of the player's car, drawn only where a bridge or a tree hides the car from the camera. */
export class CoveredView {
  private readonly outline: Mesh<ShapeGeometry, MeshBasicMaterial>;

  constructor(scene: Scene, colour: Color, spec: CarSpec, setup: CarSetup) {
    const { geometry } = carModel(spec.body, setup).body;
    geometry.computeBoundingBox();
    const above = (geometry.boundingBox?.max.y ?? 1) + CLEAR;
    const shape = new Shape();
    shape.moveTo(-0.85, -1.9).lineTo(0.85, -1.9).lineTo(0.85, 1.2).quadraticCurveTo(0.8, 2, 0, 2.15).quadraticCurveTo(-0.8, 2, -0.85, 1.2).closePath();
    const material = new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.45, depthFunc: GreaterDepth, depthWrite: false, fog: false });
    this.outline = new Mesh(new ShapeGeometry(shape, 6).rotateX(-Math.PI / 2).translate(0, above, 0), material);
    this.outline.renderOrder = 10;
    scene.add(this.outline);
  }

  update(car: Object3D): void {
    this.outline.position.copy(car.position);
    this.outline.quaternion.copy(car.quaternion);
  }

  dispose(): void {
    this.outline.removeFromParent();
    this.outline.geometry.dispose();
    this.outline.material.dispose();
  }
}
