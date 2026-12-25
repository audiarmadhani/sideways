import type { PerspectiveCamera, Scene } from "three";
import type { DamageState, GameEvent } from "../../game/contracts";
import type { Car } from "../../sim/car";
import type { Level } from "../../sim/level";
import type { Conditions } from "../../sim/surfaces";
import { Bursts } from "./bursts";
import { Flakes } from "./flakes";
import { particleLight } from "./light";
import { Puffs } from "./puffs";
import { SkidMarks } from "./skidMarks";
import { Streaks } from "./streaks";
import { PUFFS } from "./styles";
import { WheelSpray } from "./wheelSpray";

export interface Effects {
  /** After every physics step: skid marks. */
  step(cars: readonly Car[]): void;
  event(event: GameEvent): void;
  /** Once per frame. */
  update(cars: readonly Car[], damage: (car: Car) => DamageState | null, dt: number, camera: PerspectiveCamera): void;
  /** Call when a car teleports, so nothing is drawn across the gap. */
  lift(car: Car): void;
  /** `pixelHeight` is the drawing buffer's. */
  resize(pixelHeight: number): void;
  dispose(): void;
}

export function createEffects(scene: Scene, level: Level, conditions: Conditions): Effects {
  const light = particleLight(conditions);
  const skids = new SkidMarks(scene, light, conditions.weather);
  const pools = { puffs: new Puffs(scene, light), streaks: new Streaks(scene, light), flakes: new Flakes(scene, light) };
  const spray = new WheelSpray(pools, conditions.weather, level.theme === "autumn", dustOf(level));
  const bursts = new Bursts(pools, level);
  let time = 0;

  return {
    step(cars) {
      for (const car of cars) skids.step(car);
    },
    event(event) {
      switch (event.kind) {
        case "impact":
          return bursts.impact(event.impact);
        case "splash":
          return bursts.splash(event.car);
        case "landed":
          return bursts.landed(event.car, event.airTime);
        case "partLost":
          return bursts.partLost(event.car);
        case "wrecked":
          return bursts.wrecked(event.car);
        case "countdown":
        case "lap":
        case "finish":
        case "driftBanked":
        case "pickup":
        case "delivery":
        case "heat":
        case "busted":
        case "timeUp":
          return;
        default: {
          const unknown: never = event;
          throw new Error(`Unknown event ${String(unknown)}`);
        }
      }
    },
    update(cars, damage, dt, camera) {
      time += dt;
      bursts.update();
      for (const car of cars) {
        spray.update(car, dt, camera);
        const state = car.active ? damage(car) : null;
        if (state) bursts.burn(car, state, dt);
      }
      skids.update(time);
      pools.puffs.update(time, camera, cars);
      pools.streaks.update(time);
      pools.flakes.update(time, camera);
    },
    lift(car) {
      skids.lift(car);
      spray.lift(car);
    },
    resize(pixelHeight) {
      pools.streaks.resize(pixelHeight);
    },
    dispose() {
      skids.dispose();
      pools.puffs.dispose();
      pools.streaks.dispose();
      pools.flakes.dispose();
    },
  };
}

/** What hangs behind a car on loose ground here. */
function dustOf({ theme }: Level): ConstructorParameters<typeof WheelSpray>[3] {
  if (theme === "savanna") return { dust: PUFFS.redDust, sand: PUFFS.redDust };
  return { dust: theme === "forest" ? PUFFS.stageDust : PUFFS.dust, sand: PUFFS.sand };
}
