import { Group, Mesh, type Object3D, type Scene } from "three";
import { restingWheel } from "../../sim/car";
import type { CarSpec } from "../../sim/carSpecs";
import { type CarSetup, setupTuning } from "../../sim/parts";
import { carModel } from "./library";
import { createGhostMaterials } from "./overlays";
import { Wheels } from "./wheels";

/** The same car as pale blue glass. It casts no shadow and hides nothing behind it. */
export function createGhostView(scene: Scene, spec: CarSpec, setup: CarSetup): { root: Object3D; dispose(): void } {
  const model = carModel(spec.body, setup);
  const height = restingWheel(setupTuning(spec, setup));
  const { depth, shell } = createGhostMaterials();
  const root = new Group();
  const wheels = [depth, shell].map((material) => new Wheels(model.wheel, material, height));
  const layers = [
    new Mesh(model.body.geometry, depth), new Mesh(model.body.geometry, shell),
    ...wheels.map((w) => w.mesh),
  ];
  for (const layer of layers) {
    layer.castShadow = false;
    layer.receiveShadow = false;
    // Depth first, but after the solid world so that nothing behind the ghost is lost.
    layer.renderOrder = layer.material === depth ? 3 : 4;
  }
  depth.transparent = true;
  root.add(...layers);
  scene.add(root);
  return {
    root,
    dispose() {
      root.removeFromParent();
      for (const w of wheels) w.dispose();
      depth.dispose();
      shell.dispose();
    },
  };
}
