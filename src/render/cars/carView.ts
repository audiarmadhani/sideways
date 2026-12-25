import { Color, Group, Mesh, type Object3D, type Scene, type Vector3 } from "three";
import type { CarFrame, CarPart, CarView } from "../../game/contracts";
import { CAR, type Car, restingWheel } from "../../sim/car";
import type { CarSpec } from "../../sim/carSpecs";
import { type CarSetup, setupTuning } from "../../sim/parts";
import { Bodywork } from "./bodywork";
import { GroundLight } from "./groundLight";
import { buildBeacon, carModel } from "./library";
import { createCarMaterial } from "./material";
import { createOutlineMaterial } from "./overlays";
import { type Slot, SLOT_INDEX } from "./slots";
import { Wheels } from "./wheels";

const HEAD_COLOUR = new Color(1, 0.84, 0.55), DAY_COLOUR = new Color(1, 0.6, 0.2);
const HEAD_ON = 6, HEAD_BY_DAY = 1.5;
const TAIL_IDLE = 0.8, TAIL_NIGHT = 2.2, TAIL_BRAKING = 9;
/** Front damage at which the first and second headlamp die. */
const LAMP_DIES = [0.45, 0.85] as const;
const SIREN_PERIOD = 0.72;
/** Extra light on the bodywork whenever headlights are on, against roughly 0.3 from the moon. */
const FILL = 0.2, FILL_PLAYER = 0.32;

export function createCarView(scene: Scene, spec: CarSpec, colour: string, setup: CarSetup): CarView {
  return new BuiltCar(scene, spec, colour, setup);
}

class BuiltCar implements CarView {
  readonly root = new Group();
  private readonly model;
  private readonly paint;
  private readonly bodywork: Bodywork;
  private readonly wheels: Wheels;
  private readonly ground: GroundLight;
  private readonly outline: Mesh;
  private readonly overlay;
  private readonly backfire = new Backfire();
  private beacon: Mesh | null = null;
  private time = Math.random() * SIREN_PERIOD;
  private contact = 1;

  constructor(scene: Scene, spec: CarSpec, colour: string, setup: CarSetup) {
    this.model = carModel(spec.body, setup);
    this.paint = createCarMaterial(colour);
    this.bodywork = new Bodywork(this.model.body, this.paint.material, spec.toughness);
    this.wheels = new Wheels(this.model.wheel, this.paint.wheels, restingWheel(setupTuning(spec, setup)));
    this.ground = new GroundLight(this.model.design);
    this.overlay = createOutlineMaterial(colour);
    this.outline = new Mesh(this.model.shell, this.overlay.material);
    this.outline.renderOrder = 5;
    this.outline.visible = false;
    this.root.add(this.bodywork.mesh, this.wheels.mesh, this.ground.mesh, this.outline);
    scene.add(this.root);
  }

  update({ car, dt, player, headlights, siren, damage }: CarFrame): void {
    this.time += dt;
    this.wheels.update(car, dt);
    this.outline.visible = player;
    // In the dark a full-strength outline would look like a lamp.
    this.overlay.brightness.value = headlights ? 0.6 : 1;
    this.paint.fill.value = headlights ? (player ? FILL_PLAYER : FILL) : 0;

    const { soot, cracks } = this.paint;
    soot.value = clamp01((damage.total - 0.25) / 0.75);
    cracks.value = clamp01((damage.total - 0.18) / 0.7);

    const front = Math.max(damage.zones.front, damage.total * 0.7);
    const lamp = (diesAt: number): number => {
      if (!headlights || front >= diesAt) return 0;
      // A lamp about to fail flickers.
      return front > diesAt - 0.12 && Math.sin(this.time * 41) * Math.sin(this.time * 17.3) > 0.45 ? 0.25 : 1;
    };
    const left = lamp(LAMP_DIES[0]), right = lamp(LAMP_DIES[1]);
    // By day the lamps still glow, in a deeper yellow so they stand out against pale paint.
    const headColour = headlights ? HEAD_COLOUR : DAY_COLOUR;
    const { r, g, b } = headColour;
    this.glow("headLeft", r, g, b, headlights ? HEAD_ON * left : front < LAMP_DIES[0] ? HEAD_BY_DAY : 0);
    this.glow("headRight", r, g, b, headlights ? HEAD_ON * right : front < LAMP_DIES[1] ? HEAD_BY_DAY : 0);
    const tail = car.braking ? TAIL_BRAKING : headlights ? TAIL_NIGHT : TAIL_IDLE;
    this.glow("tail", 1, 0.035, 0.012, tail);
    this.glow("amber", 1, 0.35, 0.03, headlights ? 0.9 : 0.06);
    this.glow("reverse", 1, 0.95, 0.85, car.reversing ? 3.5 : 0);

    // Two quick red flashes, then two blue ones.
    const phase = (this.time % SIREN_PERIOD) / SIREN_PERIOD;
    const flash = siren && (phase * 4) % 1 < 0.62 ? 1 : 0;
    const red = phase < 0.5 ? flash : 0, blue = flash - red;
    this.glow("sirenRed", 1, 0.05, 0.03, red * 9);
    this.glow("sirenBlue", 0.06, 0.18, 1, blue * 11);
    if (siren) this.beacon ??= this.addBeacon();
    if (this.beacon) this.beacon.visible = siren;

    const grounded = car.wheels.reduce((n, w) => n + (w.grounded ? 0.25 : 0), 0);
    this.contact += (grounded - this.contact) * (1 - Math.exp(-14 * dt));
    const [fl, fr, rl, rr] = this.wheels.heights;
    const under = -CAR.wheelRadius;
    this.ground.update(
      {
        contact: this.contact,
        beams: [left * 0.2, right * 0.2],
        tail: headlights ? (car.braking ? 0.22 : 0.06) : car.braking ? 0.1 : 0,
        red: red * (headlights ? 0.25 : 0.18),
        blue: blue * (headlights ? 0.34 : 0.25),
        flame: this.backfire.update(car, dt),
        halos: [
          headlights ? left * 0.8 : front < LAMP_DIES[0] ? 0.45 : 0,
          headlights ? right * 0.8 : front < LAMP_DIES[1] ? 0.45 : 0,
          car.braking ? 1.5 : headlights ? 0.7 : 0.4,
        ],
        headColour,
      },
      (fl + fr) / 2 + under, (rl + rr) / 2 + under, (fl + rl) / 2 + under, (fr + rr) / 2 + under,
    );
  }

  dent(point: Vector3, push: Vector3, strength: number): void {
    this.bodywork.dent(point, push, strength);
  }

  takePart(part: CarPart): Object3D | null {
    return this.bodywork.take(part);
  }

  repair(): void {
    this.bodywork.repair();
    this.paint.soot.value = 0;
    this.paint.cracks.value = 0;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.bodywork.dispose();
    this.wheels.dispose();
    this.ground.dispose();
    this.beacon?.geometry.dispose();
    this.overlay.material.dispose();
    this.paint.material.dispose();
    this.paint.wheels.dispose();
  }

  private glow(slot: Slot, r: number, g: number, b: number, strength: number): void {
    this.paint.palette.glows[SLOT_INDEX[slot]]?.setRGB(r * strength, g * strength, b * strength);
  }

  private addBeacon(): Mesh | null {
    const at = this.model.design.beacon;
    if (!at) return null;
    const mesh = new Mesh(buildBeacon(at), this.paint.material);
    this.root.add(mesh);
    return mesh;
  }
}

/** Decides when the exhaust spits flames: on upshifts at high revs, and now and then when lifting off. */
class Backfire {
  private gear = 1;
  private rpm = 0;
  private heat = 0;
  private wait = 0;

  /** Brightness of the flame. */
  update(car: Car, dt: number): number {
    this.wait -= dt;
    const falling = dt > 0 ? (this.rpm - car.rpm) / dt : 0;
    const shifted = car.gear > this.gear && this.gear > 0 && this.rpm > 0.8;
    const lifted = this.rpm > 0.7 && falling > 0.12 && car.gear === this.gear && this.wait <= 0 && Math.random() < dt * 9;
    if (shifted || lifted) {
      this.heat = shifted ? 1 : 0.65;
      this.wait = 0.16;
    }
    this.gear = car.gear;
    this.rpm = car.rpm;
    this.heat *= Math.exp(-15 * dt);
    return this.heat < 0.05 ? 0 : this.heat * 9 * (0.7 + 0.3 * Math.random());
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
