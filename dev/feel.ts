/**
 * Effects, camera and sound on a real track. Extra options besides the harness ones:
 * ?camera=0|1|2 &watch=<car index> &damage=0..1 &wrecked &shot=orbit|finish &event=splash|wrecked|landed
 * ?audio runs the offline sound checks instead.
 */
import { Quaternion, Vector3 } from "three";
import type { CarPart, DamageState } from "../src/game/contracts";
import { createCarView } from "../src/render/cars";
import { createScenery } from "../src/render/scenery";
import { createPipeline, createWorldView, headlightsOn } from "../src/render/world";
import { CameraRig } from "../src/render/camera";
import { createEffects } from "../src/render/effects";
import { STEP } from "../src/sim/simulation";
import { drifter } from "./drifter";
import { createHarness } from "./harness";

const query = new URLSearchParams(location.search);

if (query.has("audio")) {
  const { runSoundChecks } = await import("./feelAudio");
  await runSoundChecks(query);
} else {
  await showEffects();
}

async function showEffects(): Promise<void> {
  const { scene, renderer, level, sim, conditions } = await createHarness();
  const drive = drifter(sim);
  const views = [createWorldView(scene, renderer, level, conditions), createScenery(scene, level, conditions)];
  const cars = sim.cars.map((car) => createCarView(scene, car.spec, car.spec.colour, car.setup));

  const effects = createEffects(scene, level, conditions);
  const rig = new CameraRig();
  const pipeline = createPipeline(renderer, scene, rig.camera, conditions, "high");
  for (let i = 0; i < Number(query.get("camera") ?? 0); i++) rig.next();
  const watched = sim.cars[Number(query.get("watch") ?? 0)] ?? sim.player;
  const fit = () => {
    pipeline.setSize(innerWidth, innerHeight, Math.min(devicePixelRatio, 2));
    rig.camera.aspect = innerWidth / innerHeight;
    rig.camera.updateProjectionMatrix();
    effects.resize(renderer.domElement.height);
  };
  addEventListener("resize", fit);
  fit();

  const total = Number(query.get("damage") ?? 0);
  const damage: DamageState = { total, zones: { front: total, rear: 0, left: 0, right: 0 }, lost: new Set<CarPart>(), wrecked: query.has("wrecked") };
  const position = new Vector3();
  const velocity = new Vector3();
  const forward = new Vector3();
  let owed = 0;
  let time = 0;
  const frame = (dt: number) => {
    for (owed += dt; owed >= STEP; owed -= STEP) {
      sim.step(drive());
      effects.step(sim.cars);
      for (const impact of sim.impacts) {
        effects.event({ kind: "impact", impact });
        if (impact.car === watched) rig.shake(impact.strength);
      }
    }
    sim.cars.forEach((car, i) => {
      const model = cars[i];
      if (!model) return;
      model.root.position.copy(car.body.translation());
      model.root.quaternion.copy(car.body.rotation());
      model.update({ car, dt, player: false, headlights: headlightsOn(conditions), siren: false, damage });
    });
    position.copy(watched.body.translation());
    velocity.copy(watched.body.linvel());
    forward.set(0, 0, -1).applyQuaternion(new Quaternion().copy(watched.body.rotation()));
    if (query.get("shot") === "orbit") rig.orbit(position, dt);
    else if (query.get("shot") === "finish") rig.finish(position, false, dt);
    else rig.update(position, velocity, forward, watched.reversing, dt);
    effects.update(sim.cars, () => (total > 0 ? damage : null), dt, rig.camera);
    time += dt;
    const view = { dt, time, focus: position, camera: rig.camera, cars: sim.cars };
    for (const part of views) part.update(view);
  };
  position.copy(watched.body.translation());
  rig.snap(position, forward.set(0, 0, -1));
  // Marks and smoke need history, so the warm-up runs whole frames: ?warm= seconds.
  const warm = Number(query.get("warm") ?? 6);
  for (let t = 0; t < warm; t += STEP * 2) frame(STEP * 2);
  const event = query.get("event");
  if (event === "splash" || event === "wrecked") effects.event({ kind: event, car: watched });
  if (event === "landed") effects.event({ kind: event, car: watched, airTime: 1 });
  for (let t = 0; t < Number(query.get("after") ?? 0); t += STEP * 2) frame(STEP * 2);

  const frozen = query.has("freeze");
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    if (!frozen) frame(Math.min(0.05, (now - last) / 1000));
    last = now;
    pipeline.render(1 / 60);
    if (document.title !== "ready") {
      document.title = "ready";
    }
  });
}
