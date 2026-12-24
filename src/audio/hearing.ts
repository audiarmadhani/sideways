import { type PerspectiveCamera, Vector3 } from "three";
import type { Car } from "../sim/car";
import { clamp } from "../sim/random";

const SPEED_OF_SOUND = 340;
/** Real Doppler at these speeds is strong enough to sound out of tune. */
const DOPPLER = 0.7;
const MOST_CENTS = 160;

export interface Heard {
  distance: number;
  /** 0 to 1. */
  gain: number;
  /** -1 left to 1 right. */
  pan: number;
  /** Doppler shift in hundredths of a semitone. */
  cents: number;
}

/**
 * The listener. It rides with the player's car, not the camera, so nearby cars sound near even
 * though the camera is forty metres up. Left and right are the picture's.
 */
export class Ear {
  private readonly position = new Vector3();
  private readonly velocity = new Vector3();
  private readonly right = new Vector3();
  private readonly gap = new Vector3();
  private readonly drift = new Vector3();
  private readonly heard: Heard = { distance: 0, gain: 0, pan: 0, cents: 0 };

  update(player: Car, camera: PerspectiveCamera): void {
    this.position.copy(player.body.translation());
    this.velocity.copy(player.body.linvel());
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
  }

  distanceTo(car: Car): number {
    return this.gap.copy(car.body.translation()).distanceTo(this.position);
  }

  /** `reach` is the distance at which something has lost half its loudness. The result is reused by the next call. */
  listen(at: { x: number; y: number; z: number }, reach: number, velocity?: { x: number; y: number; z: number }): Heard {
    const { gap, heard } = this;
    gap.copy(at).sub(this.position);
    const distance = gap.length();
    heard.distance = distance;
    heard.gain = 1 / (1 + (distance / reach) ** 1.7);
    heard.pan = clamp((gap.dot(this.right) / (distance + 9)) * 0.95, -1, 1);
    heard.cents = 0;
    if (velocity && distance > 0.5) {
      const closing = -this.drift.copy(velocity).sub(this.velocity).dot(gap) / distance;
      heard.cents = clamp(1200 * Math.log2(SPEED_OF_SOUND / (SPEED_OF_SOUND - closing * DOPPLER)), -MOST_CENTS, MOST_CENTS);
    }
    return heard;
  }
}
