import { Vector3 } from "three";
import type { ViewFrame } from "../../game/contracts";
import { clamp, smoothstep } from "../../sim/random";
import type { Site } from "./site";

/** Seconds to change how far ahead is kept clear. */
const EASE = 0.5;

/** Works out which stretch of road the player needs to see next. */
export class Lookout {
  private near: number | undefined;
  /** Metres along the lap, backwards when negative. */
  private reach = 0;

  constructor(private readonly site: Site) {}

  /** Puts two points on the road ahead into `ahead`. */
  update({ focus, cars, dt }: ViewFrame, eye: Vector3, ahead: readonly Vector3[]): void {
    const { track } = this.site;
    let here = track.locate(focus, this.near);
    // Put back on the road somewhere else
    if (here.sample.position.distanceTo(focus) > 30) here = track.locate(focus);
    this.near = here.index;
    const velocity = cars[0]?.body.linvel();
    const along = velocity ? velocity.x * here.sample.forward.x + velocity.z * here.sample.forward.z : 0;
    // From high up little is hidden, and from behind the car the road ahead is in the open.
    const steep = (eye.y - focus.y) / Math.max(1, eye.distanceTo(focus));
    const wanted = clamp(along * 0.3, -1, 1) * (3 + 19 * smoothstep(0.42, 0.48, steep) * (1 - 0.75 * smoothstep(0.6, 0.8, steep)));
    this.reach += (wanted - this.reach) * (1 - Math.exp(-dt / EASE));
    ahead.forEach((point, i) => {
      const at = here.index + (this.reach * (i + 1)) / ahead.length / track.spacing;
      const before = Math.floor(at);
      point.lerpVectors(track.at(before).position, track.at(before + 1).position, at - before);
    });
  }
}
