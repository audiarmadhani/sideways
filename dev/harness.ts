/** Shared by the throwaway pages in this folder: a renderer, a track and cars that drive themselves. */
import RAPIER from "@dimforge/rapier3d-compat";
import { ACESFilmicToneMapping, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer } from "three";
import type { CarInput } from "../src/sim/car";
import { CAR_SPECS, type CarSpec } from "../src/sim/carSpecs";
import { type Level, playground } from "../src/sim/level";
import { Simulation, STEP } from "../src/sim/simulation";
import { type Conditions, TIMES, WEATHERS } from "../src/sim/surfaces";
import { TRACKS } from "../src/sim/track/tracks";
import { trackLevel } from "../src/sim/track/trackLevel";

const query = new URLSearchParams(location.search);

export interface Harness {
  scene: Scene;
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
  level: Level;
  sim: Simulation;
  conditions: Conditions;
  /** Steps the simulation by `dt`, calling back after every physics step. */
  advance(dt: number, afterStep?: () => void): void;
}

/** URL options: ?track=coral|maple|frost|docks|testpad &weather= &time= &cars=4 &seconds=10 (time simulated before the first frame) */
export async function createHarness(): Promise<Harness> {
  await RAPIER.init();
  const def = TRACKS.find((t) => t.id === (query.get("track") ?? "coral"));
  const level = def ? trackLevel(def) : playground();
  const conditions: Conditions = {
    weather: WEATHERS.find((w) => w === query.get("weather")) ?? "clear",
    time: TIMES.find((t) => t === query.get("time")) ?? "day",
  };
  const count = Number(query.get("cars") ?? 1);
  const specs: readonly CarSpec[] = CAR_SPECS;
  const sim = new Simulation(
    level,
    Array.from({ length: count }, (_, i) => ({
      spec: specs[i % specs.length] ?? CAR_SPECS[0],
      ...(level.track ? { pose: level.track.gridSlot(i) } : {}),
    })),
    conditions,
  );

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = ACESFilmicToneMapping;
  document.body.style.margin = "0";
  document.body.append(renderer.domElement);
  const camera = new PerspectiveCamera(38, innerWidth / innerHeight, 0.5, 900);

  const near = sim.cars.map(() => 0);
  const advance = (dt: number, afterStep?: () => void) => {
    for (let i = 0; i < Math.round(dt / STEP); i++) {
      sim.step(sim.cars.map((car, k) => autopilot(sim, car.body, k, near)));
      afterStep?.();
    }
  };
  advance(Number(query.get("seconds") ?? 0));
  return { scene: new Scene(), camera, renderer, level, sim, conditions, advance };
}

/** Good enough to keep moving along the road. Not the real AI. */
function autopilot(sim: Simulation, body: RAPIER.RigidBody, k: number, near: number[]): CarInput {
  const { track } = sim.level;
  const idle: CarInput = { throttle: 0.5, brake: 0, steer: 0.4, handbrake: false };
  if (!track) return idle;
  const position = new Vector3().copy(body.translation());
  const here = track.locate(position, near[k] || undefined);
  near[k] = here.index;
  const speed = new Vector3().copy(body.linvel()).length();
  const target = track.at(here.index + 5 + Math.round(speed / 5)).position;
  const local = target.clone().sub(position).applyQuaternion(new Quaternion().copy(body.rotation()).invert());
  const bend = Math.max(...[0, 6, 12, 18, 24].map((i) => Math.abs(track.at(here.index + i).curvature)));
  const wanted = Math.min(30, Math.sqrt(11 / Math.max(bend, 0.004))) * (1 - k * 0.02);
  return {
    throttle: speed < wanted ? 0.9 : 0,
    brake: speed > wanted + 3 ? 0.7 : 0,
    steer: Math.max(-1, Math.min(1, Math.atan2(local.x, -local.z) * 2.6)),
    handbrake: false,
  };
}
