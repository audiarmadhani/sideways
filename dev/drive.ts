/** Example of a harness page: raw level geometry and boxes for cars. */
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { createHarness } from "./harness";

const { scene, camera, renderer, level, sim, advance } = await createHarness();
scene.background = new Color("#9cc3d6");
const sun = new DirectionalLight("#fff", 3);
sun.position.set(40, 60, 20);
scene.add(sun, new HemisphereLight("#fff", "#686", 1.5));
for (const piece of level.pieces) {
  if (piece.kind !== "solid") continue;
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(piece.solid.vertices, 3));
  g.setIndex(new BufferAttribute(piece.solid.indices, 1));
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  scene.add(new Mesh(flat, new MeshStandardMaterial({ color: piece.open ? "#6a9a50" : piece.surface === "concrete" ? "#ddd" : piece.surface === "kerb" ? "#d33" : "#444" })));
}
const boxes = sim.cars.map((car) => {
  const box = new Mesh(new BoxGeometry(1.7, 0.8, 4), new MeshStandardMaterial({ color: car.spec.colour }));
  scene.add(box);
  return box;
});
let last = performance.now();
renderer.setAnimationLoop((now) => {
  advance(Math.min(0.05, (now - last) / 1000));
  last = now;
  sim.cars.forEach((car, i) => {
    boxes[i]?.position.copy(car.body.translation());
    boxes[i]?.quaternion.copy(car.body.rotation());
  });
  const focus = new Vector3().copy(sim.player.body.translation());
  camera.position.copy(focus).add(new Vector3(0, 34, 21));
  camera.lookAt(focus);
  renderer.render(scene, camera);
});
