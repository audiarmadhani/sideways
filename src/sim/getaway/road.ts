import { Vector3 } from "three";
import type { Car } from "../car";
import type { TyreKind } from "../parts";
import { plainGrip, type Weather } from "../surfaces";
import type { Track, TrackPosition, TrackSample } from "../track/track";
import { strayOf } from "../track/verge";

/** Metres along the road between two points, the shorter way round. Negative runs against the lap. */
export function roadGap(track: Track, from: number, to: number): number {
  const ahead = (((to - from) % track.length) + track.length) % track.length;
  return ahead > track.length / 2 ? ahead - track.length : ahead;
}

/** Keeps track of where a car is on the road and how it moves along it. */
export class RoadFollower {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly forward = new Vector3();
  here: TrackPosition;
  /** Speed along the lap, m/s. Negative against it. */
  along = 0;
  private turning = 0;

  constructor(
    private readonly track: Track,
    readonly car: Car,
  ) {
    this.position.copy(car.body.translation());
    this.here = track.locate(this.position);
  }

  update(): void {
    this.position.copy(this.car.body.translation());
    this.velocity.copy(this.car.body.linvel());
    this.forward.set(0, 0, -1).applyQuaternion(this.car.body.rotation());
    const near = this.track.locate(this.position, this.here.index);
    // Far off the tracked stretch means the car jumped a wall or was moved: look everywhere.
    this.here = this.offRoad(near) ? this.track.locate(this.position) : near;
    this.along = this.velocity.dot(this.here.sample.forward);
  }

  /** Beyond the walls, or under the road. */
  get lost(): boolean {
    return this.offRoad(this.here);
  }

  /**
   * Which way to steer to turn round: 1 right, -1 left, 0 when `facing` (1 ahead, -1 behind) says
   * the target is in front. Picks the side with more room and sticks to it for the whole turn.
   */
  turnRound(facing: number): number {
    if (facing > 0.1) this.turning = 0;
    else if (facing < -0.5 && this.turning === 0) {
      const { lateral, sample } = this.here;
      this.turning = lateral * this.forward.dot(sample.forward) > 0 ? -1 : 1;
    }
    return this.turning;
  }

  private offRoad({ lateral, height, sample }: TrackPosition): boolean {
    const { def } = this.track;
    const offRamp = def.style === "rally" && Math.abs(lateral) > sample.halfWidth;
    return Math.abs(lateral) > sample.halfWidth + strayOf(def) || height < (offRamp ? -12 : -1.5);
  }
}

/** A ramp is a wall to anyone coming from the wrong side. */
export function isRampBack(track: Track, sample: TrackSample): boolean {
  return sample.lift - track.at(sample.index + 1).lift > 0.5;
}

/** True when driving `gap` metres from `from` would run into the back of a ramp. */
export function crossesRampBack(track: Track, from: number, gap: number): boolean {
  if (gap >= 0) return false;
  for (let d = 0; d >= gap; d -= track.spacing) if (isRampBack(track, track.atDistance(from + d))) return true;
  return false;
}

const RAMP_BACK_SPEED = 7;

/** The fastest a car can go here and still make the coming corners, m/s. */
export function cornerSpeed(track: Track, weather: Weather, tyres: TyreKind, from: number, direction: number, speed: number, grip: number): number {
  let limit = Infinity;
  const reach = 12 + speed * 2.4;
  for (let d = 0; d <= reach; d += 4) {
    const sample = track.atDistance(from + direction * d);
    const hold = grip * plainGrip(sample.surface, weather, tyres);
    const blocked = direction < 0 && (isRampBack(track, sample) || isRampBack(track, track.at(sample.index - 1)));
    const corner = blocked ? RAMP_BACK_SPEED ** 2 : hold / Math.max(Math.abs(sample.curvature), 0.002);
    limit = Math.min(limit, corner + 2 * hold * 0.6 * Math.max(0, d - 3));
  }
  return Math.sqrt(limit);
}
