import { Vector3 } from "three";
import type { CameraRig } from "../render/camera";
import { headlightsOn } from "../render/world";
import { IDLE } from "../sim/car";
import { carSpec } from "../sim/carSpecs";
import type { Level, Piece } from "../sim/level";
import { loft } from "../sim/loft";
import { PART_KINDS } from "../sim/parts";
import { Simulation, STEP } from "../sim/simulation";
import { CarActor } from "./actor";
import type { DamageState, SessionConfig } from "./contracts";
import type { Stage } from "./stage";

const AS_NEW: DamageState = { total: 0, zones: { front: 0, rear: 0, left: 0, right: 0 }, lost: new Set(), wrecked: false };

/** The chosen car parked on the start line, behind the menu. */
export class Showroom {
  private readonly sim: Simulation;
  private readonly actor: CarActor;
  constructor(
    private readonly stage: Stage,
    private readonly config: SessionConfig,
  ) {
    const { car, colour, setup } = config;
    this.sim = new Simulation(parkingSpot(stage.level), [{ spec: carSpec(car), setup }], stage.conditions);
    for (let i = 0; i < 1 / STEP; i++) this.sim.step([IDLE]);
    this.actor = new CarActor(this.sim.player, colour, stage.scene);
    stage.prepare();
  }

  /** Whether the car on show is already the right one. */
  shows({ car, colour, setup }: SessionConfig): boolean {
    return car === this.config.car && colour === this.config.colour && PART_KINDS.every((kind) => setup[kind] === this.config.setup[kind]);
  }

  draw(dt: number, rig: CameraRig): void {
    this.actor.draw(1, { dt, player: false, headlights: headlightsOn(this.stage.conditions), siren: false, damage: AS_NEW });
    rig.orbit(this.actor.position, dt);
    this.stage.draw({ dt, focus: this.actor.position, camera: rig.camera, cars: this.sim.cars });
  }

  dispose(): void {
    this.actor.dispose();
    this.sim.dispose();
  }
}

/** How many cross-sections of road the car stands on, in front of it and behind it. */
const PARKING = 5;

/** Just enough ground to park on, which is much quicker to build than a whole track. Follows the road, which may climb. */
function parkingSpot(level: Level): Level {
  const { track } = level;
  const spawn = track?.pose(0) ?? level.spawn;
  const { x, z } = spawn.position;
  const ground: Piece = track
    ? {
        kind: "solid", surface: "asphalt", paint: "hidden",
        solid: loft(Array.from({ length: PARKING * 2 + 1 }, (_, i) => {
          const sample = track.at(i - PARKING);
          return ([[-1, 0], [1, 0], [1, -1], [-1, -1]] as const).map(([side, above]) => track.point(sample, side * sample.halfWidth, above));
        })),
      }
    : { kind: "box", center: new Vector3(x, -0.5, z), half: new Vector3(20, 0.5, 20), surface: "asphalt", paint: "hidden" };
  return { ...level, spawn, props: [], scatter: [], pieces: [ground] };
}
