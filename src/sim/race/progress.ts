import { Quaternion, Vector3 } from "three";
import type { Car } from "../car";
import type { Track, TrackPosition } from "../track/track";
import { strayOf } from "../track/verge";

/** A car this far above or below the road is not on the track, unless it is jumping. */
const TOO_HIGH = 4.5;
const TOO_LOW = -1.5;
/** Open country beside a rally stage may lie this much higher or lower than the road. */
const HILLSIDE = 12;
/** Longest piece of road that may be skipped by leaving the track and rejoining it, metres. */
const LARGEST_CUT = 30;
/** Furthest a car may move along the road in one step. Hugging the inside of a corner skips samples. */
const LARGEST_STEP = 14;
/** Nothing drives this far in one step, metres. A car that did was lifted back onto the road. */
const LIFTED = 2.5;

const WRONG_WAY_AFTER = 1;
export const LOST_AFTER = 3;

/** Follows one car around the track. Distance only counts while the car is on the road. */
export class Progress {
  here: TrackPosition;
  /** Metres since the start line, going up by a track length each lap. Negative on the grid. */
  distance: number;
  /** The furthest the car has ever been. */
  furthest: number;
  /** Off the road, or rejoined too far along it to count. */
  offTrack = false;
  /** Speed along the road, m/s. */
  pace = 0;
  wrongWay = false;
  /** Off the road for so long, or back on it so much further along, that only being put back helps. */
  astray = false;
  /** Last place on the track where the car was fine: on its wheels and going the right way. */
  goodDistance: number;
  private awkwardFor = 0;
  private lostFor = 0;
  private readonly point = new Vector3();
  private readonly was = new Vector3();
  private readonly nose = new Vector3();
  private readonly rotation = new Quaternion();

  constructor(readonly car: Car, readonly track: Track) {
    this.here = track.locate(this.point.copy(car.body.translation()));
    this.was.copy(this.point);
    const { s } = this.here;
    this.distance = s > track.length / 2 ? s - track.length : s;
    this.furthest = this.goodDistance = this.distance;
  }

  step(dt: number): void {
    const { track, car } = this;
    this.point.copy(car.body.translation());
    if (this.point.distanceTo(this.was) > LIFTED) this.settle();
    this.was.copy(this.point);
    const next = track.locate(this.point, this.here.index);
    let moved = next.s - this.here.s;
    if (moved > track.length / 2) moved -= track.length;
    else if (moved < -track.length / 2) moved += track.length;

    const { halfWidth, bridge } = next.sample;
    const slack = track.def.style === "rally" && !bridge && Math.abs(next.lateral) > halfWidth ? HILLSIDE : 0;
    const ceiling = car.airTime > 0 ? Infinity : TOO_HIGH + slack;
    const onRoad = Math.abs(next.lateral) < halfWidth + strayOf(track.def) && next.height > TOO_LOW - slack && next.height < ceiling;
    this.offTrack = !onRoad || moved > (this.offTrack ? LARGEST_CUT : LARGEST_STEP);
    if (!this.offTrack) {
      this.here = next;
      this.distance += moved;
      this.furthest = Math.max(this.furthest, this.distance);
    }

    const { forward } = this.here.sample;
    const v = car.body.linvel();
    this.pace = v.x * forward.x + v.y * forward.y + v.z * forward.z;
    this.nose.set(0, 0, -1).applyQuaternion(this.rotation.copy(car.body.rotation()));
    const facing = this.nose.dot(forward);
    const upright = !car.isUpsideDown();
    const planted = car.wheels.every((w) => w.grounded);
    if (!this.offTrack && upright && planted && facing > 0.3 && this.pace > 3 && this.distance > this.goodDistance) this.goodDistance = this.distance;

    this.awkwardFor = facing < -0.25 && this.pace < 1 && upright ? this.awkwardFor + dt : 0;
    this.lostFor = this.offTrack ? this.lostFor + dt : 0;
    this.wrongWay = this.awkwardFor > WRONG_WAY_AFTER;
    this.astray = this.lostFor > LOST_AFTER;
  }

  /** Takes over what the car's own driver counted, when we lost track of it or were never told. */
  adopt(distance: number): void {
    const { length, spacing } = this.track;
    const s = ((distance % length) + length) % length;
    this.here = this.track.locate(this.point.copy(this.car.body.translation()), Math.round(s / spacing));
    this.was.copy(this.point);
    this.distance = this.goodDistance = distance;
    this.furthest = Math.max(this.furthest, distance);
    this.offTrack = false;
    this.awkwardFor = this.lostFor = 0;
  }

  /**
   * Starts again from where the car was put. It may have gone back a long way before that, or got
   * lost, and the road from there to here must not count as a short cut.
   */
  private settle(): void {
    const { length } = this.track;
    const here = this.track.locate(this.point);
    const distance = here.s + Math.round((this.goodDistance - here.s) / length) * length;
    // Cars are only ever put back, never ahead of where they had got to.
    if (distance > this.goodDistance + 1) return;
    this.here = here;
    this.distance = distance;
    this.offTrack = false;
    this.awkwardFor = this.lostFor = 0;
  }
}
