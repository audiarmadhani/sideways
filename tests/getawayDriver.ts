import { Vector3 } from "three";
import { driveTowards } from "../src/sim/ai/steering";
import { type CarInput, IDLE } from "../src/sim/car";
import type { Getaway } from "../src/sim/getaway";
import { cornerSpeed, RoadFollower, roadGap } from "../src/sim/getaway/road";
import { clamp } from "../src/sim/random";
import { type Simulation, STEP } from "../src/sim/simulation";

/** Plays the getaway like a careful, decent player: keeps to the road, steers round police, stops at markers. */
export class ScriptedDriver {
  private readonly road: RoadFollower;
  private still = 0;
  private reverse = 0;
  private lostFor = 0;
  private reverseSteer = 0;
  private readonly reverseFrom = new Vector3();
  private lastSteer = 0;
  private goal: Vector3 | null = null;
  private direction = 1;

  constructor(
    private readonly sim: Simulation,
    private readonly mode: Getaway,
    /** Share of the tyres' grip used in corners. */
    private readonly skill = 0.8,
    private readonly fastest = 30,
  ) {
    this.road = new RoadFollower(sim.level.track!, sim.player);
  }

  input(): CarInput {
    const { sim, road } = this;
    const track = sim.level.track!;
    const marker = this.mode.marker();
    road.update();
    if (!marker) return IDLE;
    this.lostFor = road.lost ? this.lostFor + STEP : 0;
    if (this.lostFor > 2) sim.recover(sim.player, this.mode.rescuePose(sim.player));
    if (this.reverse > 0) {
      this.reverse -= STEP;
      const { speed } = sim.player;
      // Back off a good car length, or until something is in the way.
      if (this.reverse < 1.1 && (speed < 0.4 || road.position.distanceTo(this.reverseFrom) > 4)) this.reverse = 0;
      return { throttle: 0, brake: 1, steer: this.reverseSteer, handbrake: false };
    }
    const gap = this.route(marker.position);
    const inside = road.position.distanceTo(marker.position) < marker.radius - 0.5;
    if (inside && sim.player.speed < 5) return { ...IDLE, handbrake: true };

    this.still = sim.player.speed < 1.5 ? this.still + STEP : 0;
    if (this.still > 0.4) {
      this.still = 0;
      this.reverse = 1.6;
      this.reverseFrom.copy(road.position);
      this.reverseSteer = -Math.sign(this.lastSteer || 1);
    }
    const direction = Math.sign(gap) || 1;
    const look = Math.min(Math.abs(gap), clamp(5 + sim.player.speed * 0.5, 7, 20));
    const ahead = track.atDistance(road.here.s + direction * look);
    const near = Math.abs(gap) < 25;
    const lateral = near ? track.locate(marker.position).lateral : this.clearLane(direction);
    const grip = sim.player.tuning.gripRear * sim.player.tuning.gravity * this.skill * sim.player.health.grip;
    const corner = cornerSpeed(track, sim.conditions.weather, sim.player.setup.tyres, road.here.s, direction, sim.player.speed, grip);
    const braking = Math.sqrt(2 * 7 * Math.max(0, Math.abs(gap) - 2)) + 1;
    const target = near && Math.abs(gap) < 8 ? marker.position : track.point(ahead, lateral);
    const facing = target.clone().sub(road.position).normalize().dot(road.forward);
    const input = driveTowards(sim.player, target, Math.min(this.fastest, corner, braking, facing < 0 ? 5.5 : Infinity));
    input.steer = road.turnRound(facing) || input.steer;
    this.lastSteer = input.steer;
    return input;
  }

  /**
   * Metres to the marker, negative against the lap. With police on the tail there is no time to turn
   * round, so then it carries on the long way.
   */
  private route(marker: Vector3): number {
    const track = this.sim.level.track!;
    const { position, forward, here } = this.road;
    const short = roadGap(track, here.s, track.locate(marker).s);
    if (marker !== this.goal) {
      this.goal = marker;
      const facing = Math.sign(forward.dot(here.sample.forward));
      const chased = this.mode.sirens().some((car) => position.distanceTo(new Vector3().copy(car.body.translation())) < 90);
      const long = track.length - Math.abs(short);
      const thereIsTime = long / 14 < this.mode.hud().getaway!.timeLeft;
      this.direction = chased && thereIsTime ? facing : Math.sign(short);
    }
    if (Math.abs(short) < 40 || Math.sign(short) === this.direction) return short;
    return short + this.direction * track.length;
  }

  /** The side of the road with the most room past whatever is ahead. */
  private clearLane(direction: number): number {
    const track = this.sim.level.track!;
    const others = this.sim.cars.slice(1).filter((c) => c.active).map((c) => track.locate(new Vector3().copy(c.body.translation())));
    const blocking = others.filter((o) => {
      const ahead = roadGap(track, this.road.here.s, o.s) * direction;
      return ahead > 2 && ahead < 38;
    });
    if (blocking.length === 0) return 0;
    const lanes = [-5, -3.3, -1.6, 0, 1.6, 3.3, 5];
    const room = (lane: number) => Math.min(...blocking.map((o) => Math.abs(o.lateral - lane))) - Math.abs(lane - this.road.here.lateral) * 0.15;
    return lanes.reduce((best, lane) => (room(lane) > room(best) ? lane : best));
  }
}
