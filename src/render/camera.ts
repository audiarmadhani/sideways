import { PerspectiveCamera, Quaternion, Vector3 } from "three";
import { clamp, smoothstep } from "../sim/random";
import type { Terrain } from "../sim/track/terrain";

export type CameraMode = "overhead" | "low" | "chase";
const MODES: readonly CameraMode[] = ["overhead", "low", "chase"];
type Shot = CameraMode | "orbit" | "finish";

const FOV = 38;
/** Wider when following closely, which makes speed easier to feel. */
const CHASE_FOV = 50;
/** Directions from the car to the fixed cameras. They never turn, so neither does the picture. */
const OVERHEAD = new Vector3(0, 1, 0.76);
const LOW = new Vector3(0, 0.62, 1);

/** How far ahead of the car the camera looks, in seconds of travel. */
const LOOK_AHEAD = 0.27;
const LONGEST_LEAD = 9;
/**
 * How much further it looks when driving towards the viewer. The tilted view shows less road below
 * the car than above it, most of all from low down, and the drift gauge covers some of that.
 */
const LEAD_DOWN = { overhead: 1.65, low: 2.3, chase: 1 } as const;
/** Share of the look-ahead that goes where the nose points: into the corner before the car gets there. */
const NOSE_PULL = 0.22;

const LEAD_TIME = 0.42;
const ZOOM_TIME = 0.9;
/** Behind the car the height has to follow closely. From far above it can be lazy, which softens landings. */
const HEIGHT_TIME = { overhead: 0.34, low: 0.26, chase: 0.16 } as const;
/** The look-ahead follows a slope up or down at most this far, metres. */
const LONGEST_RISE = 2.2;
const YAW_TIME = 0.24;
/** Seconds to glide from one camera to another. */
const BLEND_TIME = 0.7;
const FINISH_BLEND_TIME = 1.8;
/** Seconds to make room for the results. */
const ASIDE_TIME = 0.9;

/** The finish shot stays this far above the ground, metres. */
const CLEAR_OF_GROUND = 1.2;

/** Trauma lost per second. */
const CALM = 1.9;
/** Speed lost in one hit, m/s, that shakes the camera as hard as it can. */
const HARDEST_HIT = 9;

/**
 * Follows the car. The camera is locked to the car's position and only the look-ahead, zoom, turn
 * and height are smoothed. That keeps the car still on screen however uneven the frames are.
 */
export class CameraRig {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 900);
  private mode: CameraMode = "overhead";
  private shot: Shot = "overhead";

  private readonly lead = new Glide3();
  private readonly zoom = new Glide();
  private readonly height = new Glide();
  private readonly aside = new Glide();
  /** Direction the chase camera looks in, as an angle around +Y. */
  private readonly yaw = new Glide();
  /** Starts where neither leg of the start gantry is in front of the car. */
  private angle = 0.6;

  private trauma = 0;
  private shakeScale = 1;
  private shakeTime = 0;

  /** Where the previous shot stood relative to its subject, to glide away from. */
  private readonly from = { offset: new Vector3(), look: new Vector3(), fov: FOV };
  private readonly now = { offset: new Vector3(), look: new Vector3(), fov: FOV };
  /** What is on screen: `now`, or somewhere between `from` and `now`. */
  private readonly seen = { offset: new Vector3(), look: new Vector3(), fov: FOV };
  private blend = 1;
  private blendTime = BLEND_TIME;
  /** Rolling backwards after having been in reverse, also once the pedal is up. */
  private backing = false;

  private readonly wanted = new Vector3();
  private readonly heading = new Vector3();
  private readonly anchor = new Vector3();

  next(): void {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length] ?? "overhead";
  }

  /** Jump straight to the car instead of gliding there. */
  snap(position: Vector3, forward: Vector3): void {
    this.shot = this.mode;
    this.blend = 1;
    this.lead.set(0, 0, 0);
    this.zoom.set(0);
    this.height.set(position.y);
    this.yaw.set(yawOf(forward));
    this.trauma = 0;
    this.backing = false;
    this.follow(position, 0);
  }

  /** The car was put somewhere else. The finish shot goes on around it there. */
  jump(position: Vector3, forward: Vector3): void {
    if (this.shot === "finish") this.height.set(position.y);
    else this.snap(position, forward);
  }

  update(position: Vector3, velocity: Vector3, forward: Vector3, reversing: boolean, dt: number): void {
    this.cutTo(this.mode, BLEND_TIME);
    const speed = Math.hypot(velocity.x, velocity.z);
    this.backing = reversing || (this.backing && velocity.dot(forward) < 0);

    const { wanted, heading } = this;
    wanted.set(velocity.x, 0, velocity.z);
    if (!this.backing) wanted.multiplyScalar(1 - NOSE_PULL).addScaledVector(heading.set(forward.x, 0, forward.z), speed * NOSE_PULL);
    wanted.multiplyScalar(LOOK_AHEAD).clampLength(0, LONGEST_LEAD);
    // Grows with the share of the lead that points down, so there is no edge to cross while turning.
    wanted.z *= 1 + (LEAD_DOWN[this.mode] - 1) * smoothstep(0, 0.8, wanted.z / Math.max(wanted.length(), 0.01));
    // Up and down a hill the road ahead is higher or lower than the car, so look there. A jump is over before this notices.
    wanted.y = clamp(velocity.y * LOOK_AHEAD, -LONGEST_RISE, LONGEST_RISE);
    this.lead.towards(wanted, LEAD_TIME, dt);

    this.zoom.towards(speed, ZOOM_TIME, dt);
    this.height.towards(position.y, HEIGHT_TIME[this.mode], dt);
    const turn = yawOf(speed > 4 && !this.backing ? velocity : forward) - this.yaw.value;
    this.yaw.towards(this.yaw.value + Math.atan2(Math.sin(turn), Math.cos(turn)), YAW_TIME, dt);
    this.follow(position, dt);
  }

  /** Adds a jolt. `strength` is the speed a hit took off the car, m/s. */
  shake(strength: number): void {
    // Adding squares lets a crash spread over several steps build up while a long scrape doesn't.
    this.trauma = Math.min(1, Math.hypot(this.trauma, strength / HARDEST_HIT));
  }

  /** How strong shaking is, 0 to 1. */
  setShake(scale: number): void {
    this.shakeScale = clamp(scale, 0, 1);
  }

  /** A slow turn around a parked car, which stays to the right so a menu fits on the left. */
  orbit(target: Vector3, dt: number): void {
    this.cutTo("orbit", BLEND_TIME);
    this.angle += dt * 0.22;
    // On a narrow window the car has to be further away to leave the same room.
    const distance = 9.4 * Math.max(1, 1.6 / this.camera.aspect);
    const { offset, look } = this.now;
    offset.set(Math.sin(this.angle), 0.3, Math.cos(this.angle)).multiplyScalar(distance);
    const aside = this.roomBeside(distance, 0.36);
    // A little below the car, which lifts it clear of the panel along the bottom.
    look.set(-Math.cos(this.angle) * aside, -0.3, Math.sin(this.angle) * aside);
    offset.add(look);
    this.now.fov = FOV;
    this.place(target, dt);
  }

  /** A slow circle around the car once the race is over. `beside` moves the car aside for the results. */
  finish(position: Vector3, beside: boolean, dt: number, terrain: Pick<Terrain, "heightAt"> | null = null): void {
    if (this.cutTo("finish", FINISH_BLEND_TIME)) {
      this.angle = Math.atan2(this.from.offset.x, this.from.offset.z);
      this.aside.set(0);
    }
    this.angle += dt * 0.26;
    this.height.towards(position.y, HEIGHT_TIME.chase, dt);
    const { offset, look } = this.now;
    offset.set(Math.sin(this.angle) * 11.5, 5.2 + Math.sin(this.angle * 0.7) * 1.4, Math.cos(this.angle) * 11.5);
    this.aside.towards(beside ? this.roomBeside(offset.length(), 0.5) : 0, ASIDE_TIME, dt);
    look.set(-Math.cos(this.angle) * this.aside.value, 0.4, Math.sin(this.angle) * this.aside.value);
    offset.x += look.x;
    offset.z += look.z;
    // Over the top of a bank beside the road, not through it.
    if (terrain) offset.y = Math.max(offset.y, terrain.heightAt(position.x + offset.x, position.z + offset.z) + CLEAR_OF_GROUND - this.height.value);
    this.now.fov = FOV;
    this.place(this.anchor.copy(position).setY(this.height.value), dt);
  }

  /** How far to look past a car `distance` away to put it right of the middle, metres. A `share` of 1 is the edge. */
  private roomBeside(distance: number, share: number): number {
    return distance * Math.tan((FOV * Math.PI) / 360) * this.camera.aspect * share;
  }

  /** Starts a glide if the shot is changing. */
  private cutTo(shot: Shot, seconds: number): boolean {
    if (shot === this.shot) return false;
    // The menu's camera is in another place altogether, so there is nothing to glide from.
    const cut = this.shot === "orbit" || shot === "orbit";
    this.shot = shot;
    // Not from `now`: the last glide may still be on its way there.
    this.from.offset.copy(this.seen.offset);
    this.from.look.copy(this.seen.look);
    this.from.fov = this.seen.fov;
    if (cut) this.trauma = 0;
    this.blend = cut ? 1 : 0;
    this.blendTime = seconds;
    return true;
  }

  private follow(position: Vector3, dt: number): void {
    const { offset, look } = this.now;
    const speed = this.zoom.value;
    look.copy(this.lead.value);
    switch (this.mode) {
      case "overhead":
        offset.copy(OVERHEAD).multiplyScalar(33.5 + speed * 0.34).add(look);
        this.now.fov = FOV;
        break;
      case "low":
        offset.copy(LOW).multiplyScalar(22 + speed * 0.3).add(look);
        this.now.fov = FOV;
        break;
      case "chase": {
        const yaw = this.yaw.value;
        const back = 8.2 + speed * 0.05;
        offset.set(Math.sin(yaw) * back, 3.7, Math.cos(yaw) * back);
        look.set(-Math.sin(yaw) * 3.5, 0.9, -Math.cos(yaw) * 3.5);
        this.now.fov = CHASE_FOV + speed * 0.15;
        break;
      }
      default: {
        const unknown: never = this.mode;
        throw new Error(`Unknown camera ${String(unknown)}`);
      }
    }
    this.place(this.anchor.copy(position).setY(this.height.value), dt);
  }

  /** Puts the camera where `now` says, relative to its subject, on the way there from `from`. */
  private place(subject: Vector3, dt: number): void {
    const { camera, from, now, seen } = this;
    seen.offset.copy(now.offset);
    seen.look.copy(now.look);
    seen.fov = now.fov;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.blendTime);
      const k = smoothstep(0, 1, this.blend);
      seen.offset.lerpVectors(from.offset, now.offset, k);
      seen.look.lerpVectors(from.look, now.look, k);
      seen.fov = from.fov + (now.fov - from.fov) * k;
    }
    camera.position.copy(seen.offset).add(subject);
    camera.lookAt(this.wanted.copy(seen.look).add(subject));
    this.applyShake(dt);
    if (Math.abs(camera.fov - seen.fov) > 0.01) {
      camera.fov = seen.fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }

  /** Moves the camera sideways and up in its own picture plane. It never tilts, except in chase. */
  private applyShake(dt: number): void {
    this.trauma = Math.max(0, this.trauma - CALM * dt);
    if (this.trauma === 0 || this.shakeScale === 0) return;
    this.shakeTime += dt;
    const { camera, heading } = this;
    const chase = this.shot === "chase";
    const size = this.trauma ** 2 * this.shakeScale * (chase ? 0.22 : 0.85);
    camera.position
      .addScaledVector(heading.set(1, 0, 0).applyQuaternion(camera.quaternion), wobble(this.shakeTime, 0) * size)
      .addScaledVector(heading.set(0, 1, 0).applyQuaternion(camera.quaternion), wobble(this.shakeTime, 5) * size);
    if (chase) camera.quaternion.multiply(ROLL.setFromAxisAngle(heading.set(0, 0, 1), wobble(this.shakeTime, 9) * size * 0.12));
  }
}

const ROLL = new Quaternion();

/** Smooth, never repeating, -1 to 1. */
function wobble(t: number, seed: number): number {
  return Math.sin(t * 61 + seed) * 0.5 + Math.sin(t * 43.7 + seed * 2.3) * 0.33 + Math.sin(t * 97.3 + seed * 3.1) * 0.17;
}

/** 0 when looking down -Z. */
function yawOf(direction: Vector3): number {
  return Math.atan2(-direction.x, -direction.z);
}

/**
 * Follows a target without overshooting, starting and stopping softly. Solved exactly rather than
 * step by step, so the frame rate makes no difference to where it ends up.
 */
class Glide {
  value = 0;
  private rate = 0;

  set(value: number): void {
    this.value = value;
    this.rate = 0;
  }

  /** `time` is roughly how long it takes to get most of the way there, seconds. */
  towards(target: number, time: number, dt: number): void {
    const w = 2 / time;
    const fade = Math.exp(-w * dt);
    const gap = this.value - target;
    const push = (this.rate + w * gap) * dt;
    this.value = target + (gap + push) * fade;
    this.rate = (this.rate - w * push) * fade;
  }
}

class Glide3 {
  readonly value = new Vector3();
  private readonly x = new Glide();
  private readonly y = new Glide();
  private readonly z = new Glide();

  set(x: number, y: number, z: number): void {
    this.x.set(x);
    this.y.set(y);
    this.z.set(z);
    this.value.set(x, y, z);
  }

  towards(target: Vector3, time: number, dt: number): void {
    this.x.towards(target.x, time, dt);
    this.y.towards(target.y, time, dt);
    this.z.towards(target.z, time, dt);
    this.value.set(this.x.value, this.y.value, this.z.value);
  }
}
