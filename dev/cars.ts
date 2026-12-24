/**
 * All cars under one light. URL options:
 * ?view=row|quarter|rear|side|front|top|game|chase|sheet (each car from four sides)  &only=hatch,van  &yaw=30 (turns the cars)  &colour=%23ff0000
 * ?track=maple&cars=6&seconds=8 shows them driving instead, with the camera from the real game.
 * &setup=tyres:slick,suspension:race,aero:wild fits parts to all of them.
 * &night  &brake  &reverse  &siren  &damage=0.8  &lost  &dents  &hidden  &ghost  &steer=0.4  &spin  &flame
 */
import RAPIER from "@dimforge/rapier3d-compat";
import {
  ACESFilmicToneMapping, BoxGeometry, BufferAttribute, BufferGeometry, Color, DirectionalLight, HemisphereLight, InstancedMesh, Mesh, MeshStandardMaterial, PCFShadowMap,
  PerspectiveCamera, PlaneGeometry, Scene, Vector2, Vector3, WebGLRenderer,
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { CAR_PARTS, type CarFrame } from "../src/game/contracts";
import { createCarView, createGhostView } from "../src/render/cars";
import { Car, CAR, restingWheel } from "../src/sim/car";
import { CAR_SPECS, type CarSpec } from "../src/sim/carSpecs";
import { setupTuning } from "../src/sim/parts";
import { parseSetup } from "../src/ui/config";
import { createHarness } from "./harness";

const query = new URLSearchParams(location.search);
const on = (name: string) => query.has(name);
const num = (name: string, fallback: number) => Number(query.get(name) ?? fallback);
await RAPIER.init();

const drive = on("track") ? await createHarness() : null;
const renderer = drive?.renderer ?? new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
document.body.style.margin = "0";
document.body.append(renderer.domElement);

const night = on("night");
const scene = new Scene();
scene.background = new Color(night ? "#0a1020" : "#9fb6c2");
scene.add(new HemisphereLight(night ? "#33456e" : "#dcefff", night ? "#10131c" : "#7a7f5c", night ? 0.7 : 1.7));
const sun = new DirectionalLight(night ? "#7f9dff" : "#fff1d6", night ? 0.35 : 3.4);
sun.position.set(12, 22, 9);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.camera.left = sun.shadow.camera.bottom = -14;
sun.shadow.camera.right = sun.shadow.camera.top = 14;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
/** Height of the ground, as under a parked standard car. */
const ROAD = -0.51;
const road = new Mesh(new PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: "#3b3d40", roughness: 0.9 }));
road.position.y = ROAD;
road.receiveShadow = true;
if (!drive) scene.add(road);
for (const piece of drive?.level.pieces ?? []) {
  if (piece.kind !== "solid") continue;
  const solid = new BufferGeometry();
  solid.setAttribute("position", new BufferAttribute(piece.solid.vertices, 3));
  solid.setIndex(new BufferAttribute(piece.solid.indices, 1));
  const flat = solid.toNonIndexed();
  flat.computeVertexNormals();
  const colour = piece.open ? "#5d8f3c" : piece.surface === "concrete" ? "#9a9a98" : piece.surface === "kerb" ? "#c9281f" : "#26272a";
  const mesh = new Mesh(flat, new MeshStandardMaterial({ color: colour, roughness: 0.95 }));
  mesh.receiveShadow = true;
  scene.add(mesh);
}

const only = query.get("only")?.split(",");
const specs: readonly CarSpec[] = drive?.sim.cars.map((c) => c.spec) ?? CAR_SPECS.filter((s) => !only || only.includes(s.body));
const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
const damage = num("damage", 0);
const yaw = (num("yaw", 0) * Math.PI) / 180;

const setup = parseSetup(Object.fromEntries((query.get("setup") ?? "").split(",").map((part) => part.split(":"))));
const garage = specs.map((spec: CarSpec, i) => {
  const tuning = setupTuning(spec, setup);
  const car = drive?.sim.cars[i] ?? new Car(world, new Map(), spec, setup, tuning, "clear");
  if (!drive) car.braking = on("brake");
  if (!drive) car.reversing = on("reverse");
  if (!drive) for (const w of car.wheels) {
    w.compression = restingWheel(tuning) - CAR.mountY + tuning.travel;
    w.grounded = true;
    if (w.front) w.steer = num("steer", 0);
  }
  const place = new Vector3((i - (specs.length - 1) / 2) * 3.1, ROAD + CAR.wheelRadius - restingWheel(tuning), 0);
  if (on("ghost")) {
    const ghost = createGhostView(scene, spec, setup);
    ghost.root.position.copy(place);
    ghost.root.rotation.y = yaw;
  }
  const view = createCarView(scene, spec, query.get("colour") ?? spec.colour, car.setup);
  view.root.position.copy(place).setZ(on("ghost") ? 6 : 0);
  view.root.rotation.y = yaw;
  if (on("dents")) {
    view.dent(new Vector3(-0.5, 0.15, -2), new Vector3(0.1, 0, 1), 14);
    view.dent(new Vector3(0.85, 0.2, 0.1), new Vector3(-1, 0, 0), 12);
    view.dent(new Vector3(-0.85, 0.2, 1.2), new Vector3(-1, 0, -0.2).negate(), 9);
    view.dent(new Vector3(0.4, 0.2, 2), new Vector3(0, 0, -1), 10);
    view.dent(new Vector3(0.2, 0.9, 0.4), new Vector3(0, -1, 0), 8);
  }
  if (on("lost")) {
    CAR_PARTS.forEach((part, k) => {
      const loose = view.takePart(part);
      if (!loose) throw new Error(`No ${part}`);
      loose.position.set(place.x - 1.1 + (k % 3) * 1.1, 0, 4 + Math.floor(k / 3) * 1.6);
      scene.add(loose);
    });
  }
  return { car, view };
});
if (on("hidden")) {
  const shelter = new Mesh(new BoxGeometry(30, 0.3, 2.4), new MeshStandardMaterial({ color: "#8a8f94" }));
  shelter.position.set(0, 4, 0.6);
  scene.add(shelter);
}

const camera = new PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 500);
const width = specs.length * 3.1;
const reach = Math.max(4.6, width * 0.95);
const views: Record<string, readonly [Vector3, Vector3]> = {
  row: [new Vector3(0, 7.5, -13), new Vector3(0, 0, 0)],
  quarter: [new Vector3(-reach * 0.62, reach * 0.36, -reach * 0.95), new Vector3(0, 0.1, 0)],
  rear: [new Vector3(reach * 0.55, reach * 0.36, reach * 0.95), new Vector3(0, 0.1, 0)],
  side: [new Vector3(reach * 1.2, 0.8, 0), new Vector3(0, 0.1, 0)],
  front: [new Vector3(0, 1.2, -reach * 1.2), new Vector3(0, 0.1, 0)],
  top: [new Vector3(0, reach * 1.3, 0.01), new Vector3(0, 0, 0)],
  game: [new Vector3(0, 29 + 6, (29 + 6) * 0.62), new Vector3(0, 0, 0)],
  chase: [new Vector3(0, 4.2, 9), new Vector3(0, 0, 0)],
};
const [eye, target] = views[query.get("view") ?? "row"] ?? views.row ?? [new Vector3(), new Vector3()];
camera.position.copy(eye);
camera.lookAt(target);

const composer = new EffectComposer(renderer);
composer.renderTarget1.samples = composer.renderTarget2.samples = 4;
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new Vector2(innerWidth, innerHeight), 0.3, 0.4, 1.35));
composer.addPass(new OutputPass());

/** One car fills the page two by two. With more, every car gets a row. */
const sheetColumns = specs.length === 1 ? 2 : 4;
const sheetRows = specs.length === 1 ? 2 : specs.length;
const sheet = ([[-3.6, 2, -4.9], [3.6, 2.1, 4.9], [6.3, 0.35, 0], [0, 7.6, 0.01]] as const).map(([x, y, z]) => {
  const eye = new PerspectiveCamera(38, (innerWidth * sheetRows) / (innerHeight * sheetColumns), 0.1, 500);
  eye.position.set(x, y, z);
  eye.lookAt(0, 0, 0);
  return eye;
});
function renderSheet(): void {
  const w = innerWidth / sheetColumns, h = innerHeight / sheetRows;
  renderer.setScissorTest(true);
  garage.forEach(({ view }, n) => {
    for (const other of garage) other.view.root.visible = other.view === view;
    sheet.forEach((eye, k) => {
      const i = n * sheet.length + k;
      const x = (i % sheetColumns) * w, y = (sheetRows - 1 - Math.floor(i / sheetColumns)) * h;
      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      eye.position.x += view.root.position.x;
      renderer.render(scene, eye);
      eye.position.x -= view.root.position.x;
    });
  });
}

let last = performance.now();
let clock = 0;
renderer.info.autoReset = false;
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  clock += dt;
  if (drive) {
    drive.advance(dt);
    const focus = garage[0]?.view.root.position ?? new Vector3();
    const far = num("far", 34);
    camera.position.copy(focus).add(query.get("view") === "chase" ? new Vector3(5, 3, 5) : new Vector3(0, far, far * 0.62));
    camera.lookAt(focus);
    sun.target.position.copy(focus);
    sun.position.copy(focus).add(new Vector3(12, 22, 9));
  }
  for (const { car, view } of garage) {
    if (drive) {
      view.root.position.copy(car.body.translation());
      view.root.quaternion.copy(car.body.rotation());
    }
    if (on("spin")) for (const w of car.wheels) w.angle += dt * 3;
    if (on("flame")) {
      car.gear = 1 + (Math.floor(clock * 8) % 5);
      car.rpm = 0.95;
    }
    const frame: CarFrame = {
      car, dt, player: on("hidden"), headlights: night || on("lights"), siren: on("siren"),
      damage: { total: damage, zones: { front: damage, rear: damage, left: damage, right: damage }, lost: new Set(), wrecked: damage >= 1 },
    };
    view.update(frame);
  }
  renderer.info.reset();
  if (query.get("view") === "sheet") renderSheet();
  else composer.render();
  // Lets a screenshot script wait for real frames on a busy machine.
  document.body.dataset.frames = String(Number(document.body.dataset.frames ?? 0) + 1);
});
Object.assign(window, { garage });
setTimeout(() => {
  console.log(`scene pass and shadows: ${renderer.info.render.calls} calls, ${renderer.info.render.triangles} triangles`);
  for (const { car, view } of garage) {
    let triangles = 0;
    view.root.traverse((o) => {
      if (o instanceof Mesh && o.visible) triangles += (o.geometry.getAttribute("position").count / 3) * (o instanceof InstancedMesh ? o.count : 1);
    });
    console.log(car.spec.body, triangles, "triangles");
  }
}, 900);
