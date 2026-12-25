import { Vector3 } from "three";
import type { CameraRig } from "../render/camera";
import { createGhostView } from "../render/cars";
import { DebrisView } from "../render/debrisView";
import { DebugView } from "../render/debugView";
import { createEffects, type Effects } from "../render/effects";
import { MarkerView } from "../render/markerView";
import { createPropsView, headlightsOn, type PropsView } from "../render/world";
import type { Car, CarInput } from "../sim/car";
import { carSpec } from "../sim/carSpecs";
import { DamageModel } from "../sim/damage";
import type { Together } from "../net/together";
import { waterAt } from "../sim/level";
import { DriftScorer, SPOILING_HIT } from "../sim/race";
import { Simulation, STEP } from "../sim/simulation";
import { CarActor } from "./actor";
import type { AudioFrame, GameEvent, HudState, NameTag, Results, SessionConfig } from "./contracts";
import type { Play, Rules } from "./rules";
import type { ScreenSize, Stage } from "./stage";

/** Shorter hops than this land without a sound, seconds. */
const MIN_AIR = 0.3;
/** How deep a car sinks before it counts as in the water, metres. */
const SUNK = 0.25;
const WATER_WAIT = 1.1;
const WRECK_WAIT = 2.6;
/** Share of the damage mended by a delivery. */
const DELIVERY_REPAIR = 0.35;
/** Nothing in any level is this low. */
const BOTTOM = -30;
const UPSIDE_DOWN_AFTER = 1;
/** Names float this far above the middle of the car, metres. */
const TAG_HEIGHT = 2.3;

/** What the camera is for: driving, watching the finish, or sitting next to the results. */
export type Shot = "driving" | "finish" | "results";

/** One drive: the cars on a stage, the rules they follow, and everything that draws them. */
export class Session {
  readonly sim: Simulation;
  readonly player: CarActor;
  private readonly actors: readonly CarActor[];
  private readonly actorOf: ReadonlyMap<Car, CarActor>;
  private readonly play: Play;
  private readonly damage: DamageModel;
  private readonly drift: DriftScorer;
  private readonly effects: Effects;
  private readonly props: PropsView;
  private readonly debris: DebrisView;
  private readonly marker: MarkerView;
  private readonly ghost: ReturnType<typeof createGhostView>;
  readonly debug: DebugView;
  private readonly headlights: boolean;
  /** Cars waiting to be put back on the road, and for how much longer, seconds. */
  private readonly waiting = new Map<Car, number>();
  private readonly airTime = new Map<Car, number>();
  private upsideDown = 0;
  private owed = 0;
  /** What the player's car was last told to do. After the finish the AI drives it. */
  private throttle = 0;
  private drawn = false;
  private readonly tagAt = new Vector3();

  constructor(
    private readonly stage: Stage,
    readonly config: SessionConfig,
    rules: Rules,
    private readonly rig: CameraRig,
    private readonly onEvent: (event: GameEvent) => void,
  ) {
    const { scene, level, conditions } = stage;
    this.sim = new Simulation(level, rules.entries, conditions);
    this.damage = new DamageModel(this.sim, config.damage, (car) => this.owns(car));
    this.play = rules.start(this.sim, {
      mendALittle: (car) => this.damage.repair(car, DELIVERY_REPAIR),
      renew: (car) => this.renew(car),
    });
    this.drift = new DriftScorer(this.sim.player);
    this.actors = this.sim.cars.map((car, i) => new CarActor(car, rules.colours[i] ?? car.spec.colour, scene));
    this.actorOf = new Map(this.actors.map((a) => [a.car, a]));
    const [player] = this.actors;
    if (!player) throw new Error("A session needs a player");
    this.player = player;
    this.ghost = createGhostView(scene, carSpec(config.car), config.setup);
    this.effects = createEffects(scene, level, conditions);
    this.props = createPropsView(scene, this.sim.props);
    this.debris = new DebrisView(scene);
    this.marker = new MarkerView(scene);
    this.debug = new DebugView(scene);
    this.headlights = headlightsOn(conditions);
    rig.snap(player.position, player.forward);
    stage.prepare();
  }

  /** Runs physics and rules for `dt` seconds. */
  advance(dt: number, input: CarInput): void {
    this.owed += dt;
    this.play.together?.sync(this.owed);
    for (; this.owed >= STEP; this.owed -= STEP) this.step(input);
  }

  draw(dt: number, shot: Shot): void {
    const { rig, player, sim, stage } = this;
    const blend = this.owed / STEP;
    const sirens = this.play.sirens();
    for (const actor of this.actors) {
      actor.draw(blend, { dt, headlights: this.headlights, siren: sirens.includes(actor.car), damage: this.damage.state(actor.car), player: actor === player && shot === "driving" });
    }
    if (shot === "driving") rig.update(player.position, player.velocity, player.forward, player.car.reversing, dt);
    else rig.finish(player.position, shot === "results", dt, stage.level.terrain);

    const ghost = this.play.logic.ghost();
    // The first picture is drawn behind the loading screen. A speck of a ghost in it gets its shader ready.
    const warmUp = !this.drawn && this.config.mode === "trial";
    this.drawn = true;
    this.ghost.root.visible = ghost !== null || warmUp;
    this.ghost.root.scale.setScalar(warmUp ? 0.001 : 1);
    if (warmUp) this.ghost.root.position.copy(player.position);
    if (ghost) {
      this.ghost.root.position.copy(ghost.pose.position);
      this.ghost.root.quaternion.set(...ghost.rotation);
    }
    this.marker.update(this.play.marker(), dt);
    this.props.update(blend);
    this.debris.update(this.damage.debris);
    this.effects.update(sim.cars, (car) => this.damage.state(car), dt, rig.camera);
    this.debug.update(sim.world, player.car);
    stage.draw({ dt, focus: player.position, camera: rig.camera, cars: sim.cars });
  }

  /** The race with other people, if this is one. */
  get together(): Together | null {
    return this.play.together;
  }

  /** Where on the screen the other people's names go, 0 to 1 from the top left. */
  tags(): NameTag[] {
    const { camera } = this.rig;
    return (this.together?.people() ?? []).flatMap(({ car, name, colour, away }) => {
      const at = this.actorOf.get(car)?.position;
      if (!at) return [];
      const { x, y, z } = this.tagAt.copy(at).setY(at.y + TAG_HEIGHT).project(camera);
      return z < 1 && Math.abs(x) < 1.1 && Math.abs(y) < 1.1 ? [{ name, colour, away, x: (x + 1) / 2, y: (1 - y) / 2 }] : [];
    });
  }

  hud(): HudState {
    const { car } = this.player;
    const rules = this.play.logic.hud();
    // Already about to be put back, so there is nothing to ask for.
    const waiting = this.waiting.has(car);
    return {
      ...rules,
      astray: rules.astray && !waiting,
      mode: this.config.mode,
      speedKmh: car.speed * 3.6,
      gear: car.gear,
      rpm: car.rpm,
      driftAngle: car.driftAngle,
      driftCombo: this.drift.combo,
      driftTotal: this.drift.total,
      airTime: car.airTime,
      upsideDown: this.upsideDown > UPSIDE_DOWN_AFTER && !waiting,
      damage: this.config.damage ? this.damage.state(car) : null,
    };
  }

  audio(dt: number): AudioFrame {
    return { dt, camera: this.rig.camera, player: this.player.car, cars: this.sim.cars, sirens: this.play.sirens(), throttle: this.throttle };
  }

  results(): Results | null {
    const results = this.play.logic.results();
    return results && { ...results, driftTotal: this.drift.total };
  }

  /** The player asked to be put back on the road. On the grid that would take them out of their place. */
  rescue(): void {
    const waitsForStart = (this.play.logic.hud().countdown ?? 0) > 0 || (this.together?.time() ?? 0) < 0;
    if (this.waiting.has(this.player.car) || waitsForStart) return;
    this.putBack(this.player.car);
  }

  resize({ height, pixelRatio }: ScreenSize): void {
    this.effects.resize(height * pixelRatio);
  }

  dispose(): void {
    this.play.logic.dispose();
    for (const part of [this.effects, this.props, this.debris, this.marker, this.ghost, this.debug, this.damage]) part.dispose();
    for (const actor of this.actors) actor.dispose();
    this.sim.dispose();
  }

  private step(input: CarInput): void {
    const { sim, play } = this;
    const inputs = play.logic.inputs(input);
    this.throttle = inputs[0]?.throttle ?? 0;
    sim.step(inputs);
    const events = [...this.damage.afterStep(STEP), ...play.logic.afterStep(STEP)];
    if (play.together) this.shareDamage(play.together, events);
    const { player } = sim;
    if (sim.impacts.some((i) => i.car === player && i.strength > SPOILING_HIT)) this.drift.spoil();
    // Sliding over the finish line counts: the slide is banked where the rules end.
    const slide = play.logic.results() ? this.drift.bank() : this.drift.step(STEP);
    if (slide) events.push(slide);
    for (const car of sim.cars) this.watch(car, events);
    this.upsideDown = player.isTipped() && player.speed < 2 ? this.upsideDown + STEP : 0;

    for (const actor of this.actors) {
      if (!actor.record()) continue;
      this.effects.lift(actor.car);
      if (actor === this.player) this.rig.jump(actor.position, actor.forward);
    }
    this.props.record();
    this.effects.step(sim.cars);
    for (const event of events) this.handle(event);
  }

  /** Landings, water and falling off the world. */
  private watch(car: Car, events: GameEvent[]): void {
    if (!car.active) {
      this.waiting.delete(car);
      this.airTime.set(car, 0);
      return;
    }
    const flown = this.airTime.get(car) ?? 0;
    if (flown > MIN_AIR && car.airTime === 0) events.push({ kind: "landed", car, airTime: flown });
    this.airTime.set(car, car.airTime);

    // The police look after their own: a lost car leaves and a new one joins later. So do people in other browsers.
    if (this.isPolice(car) || !this.owns(car)) return;
    const left = this.waiting.get(car);
    // Looked at every step, because a car can be wrecked already when its driver leaves and it becomes ours. In a getaway it is the end of the run.
    if (left === undefined && this.damage.state(car).wrecked && this.config.mode !== "getaway") {
      this.waiting.set(car, WRECK_WAIT);
      return;
    }
    if (left !== undefined) {
      this.waiting.set(car, left - STEP);
      if (left > STEP) return;
      this.waiting.delete(car);
      if (this.damage.state(car).wrecked) this.renew(car);
      this.putBack(car);
      return;
    }
    const { x, y, z } = car.body.translation();
    const water = waterAt(this.sim.level, x, z);
    if (water !== null && y < water - SUNK) {
      events.push({ kind: "splash", car });
      this.waiting.set(car, WATER_WAIT);
    } else if (y < BOTTOM) this.putBack(car);
  }

  private handle(event: GameEvent): void {
    switch (event.kind) {
      case "impact": {
        const { car, point, push, strength } = event.impact;
        if (this.config.damage) this.actorOf.get(car)?.dent(point, push, strength);
        if (car === this.player.car) this.rig.shake(strength);
        break;
      }
      case "landed":
        if (event.car === this.player.car) this.rig.shake(Math.min(4, event.airTime * 3));
        break;
      case "partLost": {
        const model = this.actorOf.get(event.car)?.view.takePart(event.part);
        const body = this.damage.debris.find((d) => d.car === event.car && d.part === event.part)?.body;
        if (model && body) this.debris.add(body, model);
        break;
      }
      case "wrecked":
      case "countdown":
      case "lap":
      case "finish":
      case "splash":
      case "driftBanked":
      case "pickup":
      case "delivery":
      case "heat":
      case "busted":
      case "timeUp":
        break;
      default: {
        const unknown: never = event;
        throw new Error(`Unknown event ${String(unknown)}`);
      }
    }
    this.effects.event(event);
    this.onEvent(event);
  }

  private shareDamage(together: Together, events: GameEvent[]): void {
    for (const { car, state } of together.takeWear()) {
      const { renewed, events: more } = this.damage.impose(car, state);
      if (renewed) this.actorOf.get(car)?.view.repair();
      events.push(...more);
    }
    together.tellWear((car) => this.damage.state(car));
  }

  /** Whether this browser decides what happens to the car. */
  private owns(car: Car): boolean {
    return this.play.together?.owns(car) ?? true;
  }

  private isPolice(car: Car): boolean {
    return this.config.mode === "getaway" && car !== this.player.car;
  }

  private renew(car: Car): void {
    this.damage.repair(car);
    this.actorOf.get(car)?.view.repair();
  }

  private putBack(car: Car): void {
    this.sim.recover(car, this.play.logic.rescuePose(car));
    this.airTime.set(car, 0);
    if (car === this.player.car) this.drift.spoil();
  }
}
