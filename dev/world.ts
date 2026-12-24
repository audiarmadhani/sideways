/**
 * The world without the game. URL options, on top of the ones in harness.ts:
 * &camera=overhead|low|chase|map|side &distance=36 &s=120 (look at this distance along the lap instead of at the car)
 * &x=10&z=-20 (look at this point) &quality=low|medium|high &drive=0 (stand still) &scale=1.5 (zoom the overhead camera)
 */
import { BoxGeometry, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { createPipeline, createPropsView, createWorldView } from "../src/render/world";
import { createHarness } from "./harness";

const query = new URLSearchParams(location.search);
const number = (name: string, otherwise: number) => Number(query.get(name) ?? otherwise);
const mode = query.get("camera") ?? "overhead";
const quality = (["low", "medium", "high"] as const).find((q) => q === query.get("quality")) ?? "high";

const { scene, camera, renderer, level, sim, conditions, advance } = await createHarness();
const world = createWorldView(scene, renderer, level, conditions);
const props = createPropsView(scene, sim.props);
const pipeline = createPipeline(renderer, scene, camera, conditions, quality);

const boxes = sim.cars.map((car) => {
  const box = new Mesh(new BoxGeometry(1.7, 0.85, 4), new MeshStandardMaterial({ color: car.spec.colour, roughness: 0.35 }));
  box.castShadow = true;
  scene.add(box);
  return box;
});

function resize(): void {
  camera.aspect = innerWidth / innerHeight;
  camera.far = mode === "map" ? 2500 : 900;
  camera.updateProjectionMatrix();
  pipeline.setSize(innerWidth, innerHeight, Math.min(devicePixelRatio, 2));
}
addEventListener("resize", resize);
resize();

const focus = new Vector3();
const forward = new Vector3();
const rotation = new Quaternion();
function aim(): void {
  const { track, terrain } = level;
  if (query.has("s") && track) {
    const s = track.atDistance(number("s", 0));
    focus.copy(s.position);
    forward.copy(s.forward);
  } else if (query.has("x")) {
    focus.set(number("x", 0), 0, number("z", 0));
    focus.y = terrain?.heightAt(focus.x, focus.z) ?? 0;
    forward.set(0, 0, -1);
  } else {
    focus.copy(sim.player.body.translation());
    forward.set(0, 0, -1).applyQuaternion(rotation.copy(sim.player.body.rotation()));
  }
  switch (mode) {
    case "map":
      focus.set(0, 0, 0);
      camera.position.set(0, 470, 150);
      if (scene.fog && "far" in scene.fog) scene.fog.far = 6000;
      break;
    case "low":
      camera.position.set(0, 0.62, 1).multiplyScalar(number("distance", 24)).add(focus);
      break;
    case "chase":
      camera.position.copy(forward).setY(0).normalize().multiplyScalar(-9).add(focus);
      camera.position.y += 4.2;
      break;
    case "side":
      camera.position.set(number("distance", 24), number("distance", 24) * 0.3, 6).add(focus);
      break;
    default:
      camera.position.set(0, 1, 0.76).multiplyScalar(number("distance", 36)).add(focus);
  }
  camera.lookAt(focus);
}

let time = 20;
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  if (number("drive", 1) > 0) advance(dt, props.record);
  props.update(1);
  sim.cars.forEach((car, i) => {
    boxes[i]?.position.copy(car.body.translation());
    boxes[i]?.quaternion.copy(car.body.rotation());
  });
  aim();
  world.update({ dt, time, focus, camera, cars: sim.cars });
  pipeline.render(dt);
});
renderer.info.autoReset = false;
Object.assign(window, {
  world: {
    renderer, scene, sim, camera, world, pipeline,
    /** Draw calls and triangles of one frame. */
    cost(): string {
      renderer.info.reset();
      pipeline.render(0);
      const { calls, triangles } = renderer.info.render;
      return `${calls} calls, ${Math.round(triangles / 1000)}k triangles, ${renderer.info.memory.geometries} geometries, ${renderer.info.memory.textures} textures`;
    },
  },
});
