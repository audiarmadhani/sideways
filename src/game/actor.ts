import { Quaternion, type Scene, Vector3 } from "three";
import { createCarView } from "../render/cars";
import type { Car } from "../sim/car";
import { STEP } from "../sim/simulation";
import type { CarFrame, CarView } from "./contracts";

/** A car on screen: follows its physics body, drawn smoothly between the last two physics steps. */
export class CarActor {
  readonly view: CarView;
  readonly velocity = new Vector3();
  readonly forward = new Vector3();
  private readonly from = { position: new Vector3(), rotation: new Quaternion() };
  private readonly to = { position: new Vector3(), rotation: new Quaternion() };
  private readonly offset = new Vector3();

  constructor(
    readonly car: Car,
    colour: string,
    scene: Scene,
  ) {
    this.view = createCarView(scene, car.spec, colour, car.setup);
    this.read();
    this.cut();
  }

  /** Where the car is drawn. */
  get position(): Vector3 {
    return this.view.root.position;
  }

  /** Call after every physics step. Returns true if the car was moved somewhere else by hand. */
  record(): boolean {
    this.from.position.copy(this.to.position);
    this.from.rotation.copy(this.to.rotation);
    this.read();
    const furthest = this.velocity.length() * STEP + 0.5;
    if (this.from.position.distanceToSquared(this.to.position) < furthest * furthest) return false;
    this.cut();
    return true;
  }

  /** `blend` is how far we are between the last two physics steps, 0 to 1. */
  draw(blend: number, frame: Omit<CarFrame, "car">): void {
    const { root } = this.view;
    root.visible = this.car.active;
    root.position.lerpVectors(this.from.position, this.to.position, blend);
    root.quaternion.slerpQuaternions(this.from.rotation, this.to.rotation, blend);
    this.forward.set(0, 0, -1).applyQuaternion(root.quaternion);
    if (this.car.active) this.view.update({ car: this.car, ...frame });
  }

  /** Dents the bodywork where a hit landed. Point and push are in world space. */
  dent(point: Vector3, push: Vector3, strength: number): void {
    const toCar = this.to.rotation.clone().invert();
    this.offset.copy(point).sub(this.to.position).applyQuaternion(toCar);
    this.view.dent(this.offset, push.clone().applyQuaternion(toCar), strength);
  }

  dispose(): void {
    this.view.dispose();
  }

  private read(): void {
    this.to.position.copy(this.car.body.translation());
    this.to.rotation.copy(this.car.body.rotation());
    this.velocity.copy(this.car.body.linvel());
  }

  private cut(): void {
    this.from.position.copy(this.to.position);
    this.from.rotation.copy(this.to.rotation);
    this.view.root.position.copy(this.to.position);
    this.view.root.quaternion.copy(this.to.rotation);
    this.forward.set(0, 0, -1).applyQuaternion(this.to.rotation);
  }
}
