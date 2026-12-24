/**
 * Scenery, in the real world or on a plain stand-in.
 * On top of the harness options: &camera=overhead|low|chase &at=120 (metres along the lap; the cars stay parked there)
 * &speed=20 (camera distance as if driving this fast) &world=0 (plain stand-in ground)
 */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshStandardMaterial,
  PCFShadowMap, PlaneGeometry, Vector3,
} from "three";
import type { View, ViewFrame } from "../src/game/contracts";
import { createScenery } from "../src/render/scenery";
import { createPipeline, createWorldView } from "../src/render/world";
import { createHarness } from "./harness";

const query = new URLSearchParams(location.search);
const { scene, camera, renderer, level, sim, conditions, advance } = await createHarness();
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
renderer.info.autoReset = false;

const parked = query.get("at");
if (parked !== null && level.track) {
  sim.cars.forEach((car, i) => {
    const pose = level.track?.pose(Number(parked) - i * 6, i % 2 === 0 ? -2 : 2);
    if (pose) car.place(pose.position, pose.heading);
  });
  advance(0.1);
}

const real = query.get("world") !== "0";
const world = real ? createWorldView(scene, renderer, level, conditions) : null;
const pipeline = real ? createPipeline(renderer, scene, camera, conditions, "high") : null;
pipeline?.setSize(innerWidth, innerHeight, Math.min(devicePixelRatio, 2));
const sun = real ? null : standIn();
const began = performance.now();
const scenery: View = createScenery(scene, level, conditions);
console.log(`built in ${Math.round(performance.now() - began)} ms`);

const boxes = sim.cars.map((car) => {
  const box = new Mesh(new BoxGeometry(1.7, 0.9, 4), new MeshStandardMaterial({ color: car.spec.colour }));
  box.castShadow = true;
  scene.add(box);
  return box;
});

const focus = new Vector3();
const speed = Number(query.get("speed") ?? 12);
let time = Number(query.get("time0") ?? 0);
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  if (parked === null) advance(dt);
  sim.cars.forEach((car, i) => {
    boxes[i]?.position.copy(car.body.translation());
    boxes[i]?.quaternion.copy(car.body.rotation());
  });
  focus.copy(sim.player.body.translation());
  aim();
  if (sun) {
    sun.position.copy(focus).add(new Vector3(-62, 80, 36));
    sun.target.position.copy(focus);
    sun.target.updateMatrixWorld();
  }
  const frame: ViewFrame = { dt, time, focus, camera, cars: sim.cars };
  world?.update(frame);
  scenery.update(frame);
  renderer.info.reset();
  if (pipeline) pipeline.render(dt);
  else renderer.render(scene, camera);
  const { calls, triangles } = renderer.info.render;
  Object.assign(window, { stats: { calls, triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }, scenery, scene, sim });
});

function aim(): void {
  const forward = new Vector3(0, 0, -1).applyQuaternion(boxes[0]?.quaternion ?? camera.quaternion).setY(0).normalize();
  switch (query.get("camera")) {
    case "low":
      camera.position.copy(focus).add(new Vector3(0, 0.62, 1).multiplyScalar(19 + speed * 0.3));
      break;
    case "chase":
      camera.position.copy(focus).addScaledVector(forward, -9 - speed * 0.06).add(new Vector3(0, 4.2, 0));
      break;
    default:
      camera.position.copy(focus).add(new Vector3(0, 1, 0.62).multiplyScalar(29 + speed * 0.42));
  }
  camera.lookAt(focus);
}

/** Flat colours for everything the world renderer draws. */
function standIn(): DirectionalLight {
  const night = conditions.time === "night";
  const sky = new Color(night ? "#0a1020" : conditions.time === "sunset" ? "#d98a5a" : "#9cc9e0");
  scene.background = sky;
  scene.fog = new Fog(sky, conditions.weather === "fog" ? 30 : 140, conditions.weather === "fog" ? 130 : 520);
  const light = new DirectionalLight(night ? "#8fa8e0" : conditions.time === "sunset" ? "#ff9a55" : "#ffeed0", night ? 0.5 : 3.6);
  light.castShadow = true;
  light.shadow.mapSize.set(4096, 4096);
  Object.assign(light.shadow.camera, { left: -56, right: 56, top: 56, bottom: -56, near: 10, far: 260 });
  light.shadow.bias = -0.0002;
  light.shadow.normalBias = 0.05;
  scene.add(light, light.target, new HemisphereLight(night ? "#31446e" : "#cfe6ff", night ? "#10141c" : "#6d7a52", night ? 0.6 : 1.4));

  const land = { coast: "#587a26", autumn: "#6f6a26", alpine: "#dfe8f2", docks: "#6d6d68", forest: "#5c6a34", savanna: "#a5764a", testpad: "#56783f" }[level.theme];
  for (const piece of level.pieces) {
    if (piece.kind !== "solid") continue;
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(piece.solid.vertices, 3));
    g.setIndex(new BufferAttribute(piece.solid.indices, 1));
    const flat = piece.open ? g : g.toNonIndexed();
    flat.computeVertexNormals();
    const colour = piece.open ? land : piece.surface === "concrete" ? "#8d9096" : piece.surface === "kerb" ? "#c8322a" : "#26262a";
    const mesh = new Mesh(flat, new MeshStandardMaterial({ color: colour, roughness: 0.95 }));
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  const water = new MeshStandardMaterial({ color: "#2bb6b0", roughness: 0.3 });
  if (level.seaLevel !== null) scene.add(new Mesh(new PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2).translate(0, level.seaLevel, 0), water));
  for (const lake of level.lakes) scene.add(new Mesh(new CircleGeometry(lake.radius * 1.2, 48).rotateX(-Math.PI / 2).translate(lake.x, lake.level, lake.z), water));
  return light;
}
