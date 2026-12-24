import { type BufferGeometry, Color, DynamicDrawUsage, type Group, InstancedBufferAttribute, InstancedMesh, Sphere, Vector3 } from "three";
import type { ViewFrame } from "../../game/contracts";
import { clamp, mix, seeded, smoothstep } from "../../sim/random";
import type { TrackSample } from "../../sim/track/track";
import type { Viewpoint } from "./instances";
import type { Bulk } from "./kit";
import type { Palette } from "./look";
import { createDress, type Dress, type Shared } from "./material";
import { type Hat, HATS, type Hold, HOLDS, person, POSE, type Seat, SEATS } from "./person";
import type { Site } from "./site";

export const SHIRTS: Palette = ["#9c584c", "#b39a62", "#5f7a92", "#cfc9bd", "#66806a", "#a88390", "#746a86", "#5f8587", "#9d6f50", "#3c4354", "#8b8578", "#54503f"].map((h) => new Color(h));

/** Standing at an open road with nothing in between. */
export interface Verge {
  /** The cross-section they stand beside. */
  readonly sample: TrackSample;
  readonly side: -1 | 1;
  /** Metres they step forward when the road is empty. */
  readonly peek: number;
  /** Metres they fall back when a car comes. */
  readonly refuge: number;
}

export interface Spectator {
  readonly position: Vector3;
  readonly yaw: number;
  readonly shirt: Color;
  /** Seated in a stand or up on something: cheers but has nothing to fear. */
  readonly safe: boolean;
  readonly verge?: Verge;
  readonly hat: Hat;
  readonly hold?: Hold;
  readonly seat?: Seat;
  /** Height compared to a grown-up. */
  readonly size?: number;
  /** Sits on the shoulders of the person before them in the party. */
  readonly carried?: boolean;
}

/** People who stand or sit together. */
export interface Party {
  readonly people: readonly Spectator[];
  /** What they sit in, so they fade along with it. */
  readonly stand: Bulk | null;
}

interface Member extends Spectator {
  readonly phase: number;
  readonly tall: number;
  readonly broad: number;
  /** Unit vector away from the road. */
  readonly outX: number;
  readonly outZ: number;
  /** Metres from where they like to stand, and how fast that changes. */
  offX: number;
  offZ: number;
  velX: number;
  velZ: number;
  turn: number;
  back: boolean;
  /** Current lean, as a share of falling flat along x and z, and excitement. */
  leanX: number;
  leanZ: number;
  cheer: number;
}

/** People of one party, with everything the graphics card needs lined up to copy in one go. */
interface Cluster {
  readonly bounds: Sphere;
  readonly members: readonly Member[];
  readonly stand: Bulk | null;
  readonly matrices: Float32Array;
  readonly shirts: Float32Array;
  readonly moods: Float32Array;
  readonly stances: Float32Array;
  readonly bulks: Float32Array;
  /** When anyone in it last moved, seconds. */
  seen: number;
}

/** What a car is doing, as the crowd sees it. */
interface Runner {
  active: boolean;
  near: number | undefined;
  x: number;
  y: number;
  z: number;
  velX: number;
  velZ: number;
  speed: number;
  /** Direction of the nose. */
  noseX: number;
  noseZ: number;
  /** Metres along the lap, and speed along it; negative is the wrong way round. */
  s: number;
  along: number;
  onRoad: boolean;
}

/** Distance and speed at which a car makes people behind a wall jump back. */
const DANGER = { near: 4, far: 9.5, slow: 9, fast: 22 } as const;
/** Drawn this far from the camera, metres, and in full detail up to `close`. */
const SIGHT = { far: 210, close: 66 } as const;
/** People move when they are this close to the player, or when a car is this close to them. */
const LIVELY = { player: 72, car: 34 } as const;
/** A car this much higher or lower is on another road, metres. */
const STOREY = 4.5;
/** Clearance people keep around a car's bodywork, from its middle, metres. */
const BODY = { long: 2.75, wide: 1.6 } as const;
const SPOT = new Vector3();
/** Running speeds, m/s. */
const PACE = { flee: 6.2, dive: 9.5, home: 2.7 } as const;

export class Crowd {
  private readonly clusters: Cluster[] = [];
  private readonly levels: readonly Level[];
  private readonly runners: Runner[] = [];
  private readonly random = seeded(4242);
  private readonly dress: Dress;
  private readonly shown: Cluster[][] = [[], []];

  constructor(private readonly site: Site, shared: Shared, private readonly raining: boolean, private readonly group: Group, capacity: number) {
    this.dress = createDress(shared, { pose: POSE });
    this.levels = (["near", "far"] as const).map((detail) => new Level(person(detail, raining), this.dress, capacity, detail === "near"));
    group.add(...this.levels.map((l) => l.mesh));
  }

  add({ people, stand }: Party): void {
    if (people.length === 0) return;
    const bounds = new Sphere().setFromPoints(people.map((p) => p.position));
    bounds.radius += 5;
    const members = people.map((p): Member => {
      const size = p.size ?? 1;
      const right = p.verge?.sample.right;
      const flat = right && p.verge ? p.verge.side / Math.hypot(right.x, right.z) : 0;
      return {
        ...p, phase: this.random(), tall: mix(0.86, 1.1, this.random()) * size, broad: mix(0.92, 1.1, this.random()) * size,
        hold: p.hold ?? (this.raining && p.seat === undefined && this.random() < 0.5 ? "umbrella" : "nothing"),
        outX: (right?.x ?? 0) * flat, outZ: (right?.z ?? 0) * flat,
        offX: 0, offZ: 0, velX: 0, velZ: 0, turn: p.yaw, back: false, leanX: 0, leanZ: 0, cheer: 0.12,
      };
    });
    const n = members.length;
    const cluster: Cluster = {
      bounds, members, stand, seen: -Infinity,
      matrices: new Float32Array(n * 16), shirts: new Float32Array(n * 3), moods: new Float32Array(n * 4), stances: new Float32Array(n * 4), bulks: new Float32Array(n * 4),
    };
    members.forEach((m, i) => {
      m.shirt.toArray(cluster.shirts, i * 3);
      this.write(cluster, m, i);
    });
    this.clusters.push(cluster);
  }

  /** Everybody's place on the ground right now. */
  *standing(): Generator<{ readonly x: number; readonly z: number; readonly safe: boolean }> {
    for (const { members } of this.clusters) {
      for (const [i, m] of members.entries()) {
        const { position, offX, offZ } = (m.carried && members[i - 1]) || m;
        yield { x: position.x + offX, z: position.z + offZ, safe: m.safe };
      }
    }
  }

  update({ cars, dt, time }: ViewFrame, view: Viewpoint): void {
    this.watch(cars);
    for (const list of this.shown) list.length = 0;
    for (const cluster of this.clusters) {
      const { bounds } = cluster;
      const distance = bounds.center.distanceTo(view.eye);
      if (distance > SIGHT.far || !view.frustum.intersectsSphere(bounds)) continue;
      if (this.lively(bounds, view.focus)) {
        // Out of sight for a while: be where they would be by now.
        const settle = time - cluster.seen > 0.6;
        cluster.seen = time;
        this.move(cluster, settle ? 0 : Math.min(dt, 0.05), settle);
      }
      this.shown[distance - bounds.radius < SIGHT.close ? 0 : 1]?.push(cluster);
    }
    this.levels.forEach((level, i) => level.fill(this.shown[i] ?? []));
  }

  private lively(bounds: Sphere, focus: Vector3): boolean {
    if (bounds.center.distanceTo(focus) < LIVELY.player + bounds.radius) return true;
    return this.runners.some((r) => r.active && Math.hypot(r.x - bounds.center.x, r.z - bounds.center.z) < LIVELY.car + bounds.radius);
  }

  private watch(cars: ViewFrame["cars"]): void {
    const { track } = this.site;
    cars.forEach((car, i) => {
      const r = (this.runners[i] ??= { active: false, near: undefined, x: 0, y: 0, z: 0, velX: 0, velZ: 0, speed: 0, noseX: 0, noseZ: -1, s: 0, along: 0, onRoad: false });
      r.active = car.active;
      if (!car.active) return;
      const { x, y, z } = car.body.translation();
      const velocity = car.body.linvel();
      const heading = car.heading();
      Object.assign(r, { x, y, z, velX: velocity.x, velZ: velocity.z, speed: Math.hypot(velocity.x, velocity.z), noseX: -Math.sin(heading), noseZ: -Math.cos(heading) });
      // Moved elsewhere at once, for example put back on the road
      if (r.near !== undefined && track.at(r.near).position.distanceTo(SPOT.set(x, y, z)) > 30) r.near = undefined;
      const at = track.locate(SPOT.set(x, y, z), r.near);
      r.near = at.index;
      r.s = at.s;
      r.along = velocity.x * at.sample.forward.x + velocity.z * at.sample.forward.z;
      r.onRoad = Math.abs(at.lateral) < at.sample.halfWidth + 5;
    });
    this.runners.length = cars.length;
  }

  private move(cluster: Cluster, dt: number, settle: boolean): void {
    cluster.members.forEach((m, i) => {
      if (m.verge) this.dodge(m, m.verge, dt, settle);
      else if (!m.carried) this.react(m, dt);
      this.write(cluster, m, i);
    });
  }

  /** At an open road: forward when it is empty, back when something comes, and well clear of anything that leaves it. */
  private dodge(m: Member, { peek, refuge }: Verge, dt: number, settle: boolean): void {
    const { length } = this.site.track;
    const s = m.verge?.sample.s ?? 0;
    let [x, z] = [m.position.x + m.offX, m.position.z + m.offZ];
    let eta = Infinity;
    let closest = Infinity;
    let nearest: Runner | null = null;
    let [awayX, awayZ, fright] = [0, 0, 0];
    for (const r of this.runners) {
      if (!r.active || Math.abs(r.y - m.position.y) > STOREY) continue;
      const dx = x - r.x;
      const dz = z - r.z;
      const distance = Math.hypot(dx, dz);
      if (distance < closest) [closest, nearest] = [distance, r];
      if (r.onRoad && Math.abs(r.along) > 3) {
        const ahead = (((r.along > 0 ? s - r.s : r.s - s) % length) + length) % length;
        eta = Math.min(eta, length - ahead < 4.5 ? 0 : Math.max(0, ahead - 3) / Math.abs(r.along));
      } else if (distance < 7) eta = 0;
      if (r.speed < 2 || distance > 45) continue;
      // Where it passes if it goes straight on
      const t = clamp((dx * r.velX + dz * r.velZ) / (r.speed * r.speed), 0, 0.95);
      const missX = dx - r.velX * t;
      const missZ = dz - r.velZ * t;
      const miss = Math.hypot(missX, missZ);
      if (miss > 3 || t === 0) continue;
      const side = missX * m.outX + missZ * m.outZ > -0.4 ? 1 : -1;
      const urgency = (3 - miss) * (1.3 - t);
      // Off its line by the shortest way, or away from the road when dead ahead.
      const k = miss > 0.6 ? 1 / miss : 0;
      awayX += (missX * k + m.outX * side * 0.6) * urgency;
      awayZ += (missZ * k + m.outZ * side * 0.6) * urgency;
      fright = Math.max(fright, urgency);
    }

    const nerve = mix(0.95, 1.9, m.phase);
    if (eta < nerve) m.back = true;
    else if (eta > nerve + 1.1) m.back = false;
    const goal = m.back ? refuge : -peek;
    let [toX, toZ] = [m.outX * goal - m.offX, m.outZ * goal - m.offZ];
    let pace = m.back ? PACE.flee + m.phase * 2 : PACE.home;
    if (settle) {
      m.offX += toX;
      m.offZ += toZ;
      toX = toZ = m.velX = m.velZ = 0;
    }
    if (fright > 0.15) {
      const size = Math.hypot(awayX, awayZ) || 1;
      [toX, toZ, pace] = [(awayX / size) * 3, (awayZ / size) * 3, PACE.dive];
    }
    const far = Math.hypot(toX, toZ);
    const wish = far > 0.03 ? Math.min(pace, far * 5) / far : 0;
    const rush = 1 - Math.exp(-dt * (pace > PACE.home ? 13 : 5));
    m.velX += (toX * wish - m.velX) * rush;
    m.velZ += (toZ * wish - m.velZ) * rush;
    const [stepX, stepZ] = [m.velX * dt, m.velZ * dt];
    // Only those running for it leave the strip that was checked for trees and water.
    if (fright <= 0.15 || this.site.passable(x + stepX, z + stepZ)) {
      m.offX += stepX;
      m.offZ += stepZ;
    } else {
      m.offX += m.outX * Math.abs(stepX + stepZ) * 0.3;
      m.offZ += m.outZ * Math.abs(stepX + stepZ) * 0.3;
    }
    if (closest < 9) this.keepClear(m);

    const running = Math.hypot(m.velX, m.velZ);
    [x, z] = [m.position.x + m.offX, m.position.z + m.offZ];
    let look = m.yaw;
    if (running > 3 && m.phase < 0.45) look = Math.atan2(-m.velX, -m.velZ);
    else if (nearest && closest < 70 && m.seat === undefined) look = Math.atan2(x - nearest.x, z - nearest.z);
    const turn = Math.atan2(Math.sin(look - m.turn), Math.cos(look - m.turn));
    m.turn += turn * (settle ? 1 : 1 - Math.exp(-dt * 7));

    // Craning out over the road to see it come, then thrown back by the running.
    const crane = m.seat === undefined && !m.back ? 0.26 * smoothstep(nerve + 6, nerve + 2.5, eta) * (0.4 + m.phase * 0.6) : 0;
    const flung = Math.min(0.42, running * running * 0.0075);
    const [wantX, wantZ] = [running > 0.1 ? (m.velX / running) * flung - m.outX * crane : -m.outX * crane, running > 0.1 ? (m.velZ / running) * flung - m.outZ * crane : -m.outZ * crane];
    const ease = 1 - Math.exp(-dt * 9);
    m.leanX += (wantX - m.leanX) * ease;
    m.leanZ += (wantZ - m.leanZ) * ease;
    const thrill = nearest ? Math.max(0.1, smoothstep(44, 12, closest) * mix(0.35, 1, smoothstep(4, 16, nearest.speed))) : 0.1;
    m.cheer += (thrill * mix(0.7, 1.15, m.phase) - m.cheer) * (1 - Math.exp(-dt * 4));
  }

  /** Whatever happens, nobody ends up inside a car. */
  private keepClear(m: Member): void {
    for (const r of this.runners) {
      if (!r.active || Math.abs(r.y - m.position.y) > STOREY) continue;
      const dx = m.position.x + m.offX - r.x;
      const dz = m.position.z + m.offZ - r.z;
      const along = dx * r.noseX + dz * r.noseZ;
      const across = dx * -r.noseZ + dz * r.noseX;
      const [endways, sideways] = [BODY.long - Math.abs(along), BODY.wide - Math.abs(across)];
      if (endways <= 0 || sideways <= 0) continue;
      const slip = across < 0 ? -sideways : sideways;
      m.offX += -r.noseZ * slip;
      m.offZ += r.noseX * slip;
    }
  }

  /** Behind a wall or up in a stand: cheers, and leans away when it gets close. */
  private react(m: Member, dt: number): void {
    let [awayX, awayZ, excitement] = [0, 0, 0.12];
    const { x, z } = m.position;
    for (const r of this.runners) {
      if (!r.active) continue;
      const dx = x - r.x;
      const dz = z - r.z;
      const distance = Math.hypot(dx, dz);
      if (distance > 40) continue;
      excitement = Math.max(excitement, smoothstep(38, 10, distance) * mix(0.35, 1, smoothstep(4, 18, r.speed)));
      if (m.safe || distance > DANGER.far || dx * r.velX + dz * r.velZ < -2) continue;
      const fear = smoothstep(DANGER.far, DANGER.near, distance) * smoothstep(DANGER.slow, DANGER.fast, r.speed);
      awayX += (dx / (distance + 0.01)) * fear;
      awayZ += (dz / (distance + 0.01)) * fear;
    }
    const urgency = Math.hypot(awayX, awayZ);
    // Startled at once, back on their feet slowly.
    const rate = 1 - Math.exp(-dt * (urgency > Math.hypot(m.leanX, m.leanZ) ? 11 : 1.8));
    const limit = 1 / Math.max(1, urgency);
    m.leanX += (awayX * limit - m.leanX) * rate;
    m.leanZ += (awayZ * limit - m.leanZ) * rate;
    m.cheer += (excitement * mix(0.7, 1.15, m.phase) - m.cheer) * (1 - Math.exp(-dt * 3));
  }

  private write({ matrices, moods, stances, bulks, stand, members }: Cluster, m: Member, i: number): void {
    const carrier = m.carried ? members[i - 1] : undefined;
    const by = carrier ?? m;
    // Riding on the shoulders, behind the head
    const x = by.position.x + by.offX + (carrier ? Math.sin(by.turn) * 0.27 : 0);
    const z = by.position.z + by.offZ + (carrier ? Math.cos(by.turn) * 0.27 : 0);
    const moved = by.offX !== 0 || by.offZ !== 0;
    const y = (moved && by.verge ? this.site.footing(x, z, by.verge.sample) : by.position.y) + (carrier ? carrier.tall * 1.46 : 0);
    const [cos, sin] = [Math.cos(by.turn), Math.sin(by.turn)];
    matrices.set([cos * m.broad, 0, -sin * m.broad, 0, 0, m.tall, 0, 0, sin * m.broad, 0, cos * m.broad, 0, x, y, z, 1], i * 16);
    moods.set([carrier ? 0 : m.leanX, carrier ? 0 : m.leanZ, by.cheer, m.phase], i * 4);
    const running = Math.hypot(m.velX, m.velZ);
    // Nobody runs sitting down.
    const seat = m.seat && Math.hypot(m.offX, m.offZ) < 0.25 ? SEATS[m.seat] : SEATS.standing;
    stances.set([running, HOLDS[m.hold ?? "nothing"], HATS[m.hat], seat], i * 4);
    bulks.set(stand ?? [x, z, 0.4, y + 2], i * 4);
  }

  dispose(): void {
    for (const { mesh } of this.levels) {
      mesh.geometry.dispose();
      mesh.dispose();
      this.group.remove(mesh);
    }
    this.dress.surface.dispose();
    this.dress.shadow.dispose();
  }
}

/** One instanced mesh holding whichever clusters are in view. */
class Level {
  readonly mesh: InstancedMesh;
  private readonly shirts: InstancedBufferAttribute;
  private readonly moods: InstancedBufferAttribute;
  private readonly stances: InstancedBufferAttribute;
  private readonly bulks: InstancedBufferAttribute;

  constructor(geometry: BufferGeometry, dress: Dress, private readonly capacity: number, castShadow: boolean) {
    const attribute = (size: number) => new InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(DynamicDrawUsage);
    [this.shirts, this.moods, this.stances, this.bulks] = [attribute(3), attribute(4), attribute(4), attribute(4)];
    geometry.setAttribute("mood", this.moods).setAttribute("stance", this.stances).setAttribute("bulk", this.bulks);
    this.mesh = new InstancedMesh(geometry, dress.surface, capacity);
    this.mesh.instanceColor = this.shirts;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.customDepthMaterial = dress.shadow;
    this.mesh.castShadow = castShadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  fill(clusters: readonly Cluster[]): void {
    const { mesh, shirts, moods, stances, bulks } = this;
    let count = 0;
    for (const c of clusters) {
      if (count + c.members.length > this.capacity) break;
      mesh.instanceMatrix.array.set(c.matrices, count * 16);
      shirts.array.set(c.shirts, count * 3);
      moods.array.set(c.moods, count * 4);
      stances.array.set(c.stances, count * 4);
      bulks.array.set(c.bulks, count * 4);
      count += c.members.length;
    }
    mesh.count = count;
    mesh.visible = count > 0;
    if (count === 0) return;
    for (const attribute of [mesh.instanceMatrix, shirts, moods, stances, bulks]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}
