import type RAPIER from "@dimforge/rapier3d-compat";
import { BufferAttribute, BufferGeometry, Color, LineBasicMaterial, LineSegments, type Scene, Vector3 } from "three";
import type { Car } from "../sim/car";

type Level = "off" | "forces" | "forces and colliders";
const LEVELS: readonly Level[] = ["off", "forces", "forces and colliders"];

const COLOURS = {
  suspension: new Color("#35e06f"),
  tyre: new Color("#ff3b3b"),
  velocity: new Color("#ffd83b"),
};
type Lines = LineSegments<BufferGeometry, LineBasicMaterial>;
/** Newtons per metre of drawn line. */
const FORCE_SCALE = 1200;

/** Green: suspension. Red: tyre grip. Yellow: where the car is really going. */
export class DebugView {
  private level: Level = "off";
  private readonly forces = lines();
  private readonly colliders = lines();

  constructor(scene: Scene) {
    scene.add(this.forces, this.colliders);
  }

  dispose(): void {
    for (const mesh of [this.forces, this.colliders]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  next(): Level {
    this.level = LEVELS[(LEVELS.indexOf(this.level) + 1) % LEVELS.length] ?? "off";
    this.forces.visible = this.level !== "off";
    this.colliders.visible = this.level === "forces and colliders";
    return this.level;
  }

  update(world: RAPIER.World, car: Car): void {
    if (this.level === "off") return;
    const positions: number[] = [];
    const colours: number[] = [];
    const arrow = (from: Vector3, along: Vector3, colour: Color) => {
      const to = from.clone().add(along);
      positions.push(...from.toArray(), ...to.toArray());
      colours.push(...colour.toArray(), 1, ...colour.toArray(), 1);
    };
    for (const w of car.wheels) {
      if (!w.grounded) continue;
      arrow(w.contact, w.suspensionForce.clone().divideScalar(FORCE_SCALE), COLOURS.suspension);
      arrow(w.contact, w.tyreForce.clone().divideScalar(FORCE_SCALE), COLOURS.tyre);
    }
    const centre = new Vector3().copy(car.body.translation()).setY(car.body.translation().y + 1.1);
    arrow(centre, new Vector3().copy(car.body.linvel()).multiplyScalar(0.3), COLOURS.velocity);
    fill(this.forces, new Float32Array(positions), new Float32Array(colours));

    if (this.level === "forces and colliders") {
      const { vertices, colors } = world.debugRender();
      fill(this.colliders, vertices, colors);
    }
  }
}

function lines(): Lines {
  const mesh = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 10;
  return mesh;
}

function fill(mesh: Lines, positions: Float32Array, colours: Float32Array): void {
  mesh.geometry.dispose();
  mesh.geometry = new BufferGeometry();
  mesh.geometry.setAttribute("position", new BufferAttribute(positions, 3));
  mesh.geometry.setAttribute("color", new BufferAttribute(colours, 4));
}
