import { CAR_PARTS, type DamageState, type GameEvent, type ModeLogic } from "../game/contracts";
import { type Car, type CarInput, IDLE } from "../sim/car";
import { letTouch } from "../sim/damage";
import { type Company, createRace, type Ending, type RaceLineup, type RaceLogic } from "../sim/race";
import type { Simulation } from "../sim/simulation";
import { type ClientMessage, type Motion, readMotion, type ServerMessage, type Wear } from "./protocol";
import { Proxy } from "./proxy";
import type { Ticket } from "./ticket";

/** Physics steps between two messages about where our cars are: 20 a second. */
const SEND_EVERY = 6;
/** After a hitch the steps come in a bunch. One message is enough then, ms. */
const SEND_GAP = 35;
const WEAR_EVERY = 30;
/** Out by more than this along the road, we take the driver's word for it, metres. */
const LOST_TRACK = 6;
const BEFORE_START = -1000;

/** The way out to the others. */
export interface Line {
  /** The server's clock, ms. */
  now(): number;
  send(message: ClientMessage): void;
}

type RaceNews = Extract<ServerMessage, { readonly race: number }>;

/**
 * A race against other people. Every browser runs all the cars, but each car has one browser that
 * decides about it: the player's own, or the keeper's for the AI. That one sends where the car
 * really is, how damaged it is and when it finished; the others follow.
 */
export class Together implements ModeLogic, Company {
  private readonly race: RaceLogic;
  private readonly proxies: readonly Proxy[];
  private readonly finishes = new Map<number, { readonly total: number; readonly best: number }>();
  private readonly told = new Set<number>();
  private readonly bests = new Map<number, number>();
  private readonly gone = new Set<number>();
  private readonly worn = new Map<number, string>();
  private readonly news: { readonly i: number; readonly state: DamageState }[] = [];
  private keeper: number | null;
  private startAt: number | null = null;
  /** When the race ends whoever is still driving, on the server's clock. */
  private lastAt: number | null = null;
  private end: Ending | null = null;
  private at = BEFORE_START;
  private steps = 0;
  private sentAt = -Infinity;
  private given: readonly CarInput[] = [];

  constructor(private readonly sim: Simulation, readonly ticket: Ticket, lineup: RaceLineup, private readonly line: Line) {
    this.keeper = ticket.keeper;
    this.proxies = sim.cars.map((car) => new Proxy(car, letTouch));
    this.race = createRace(sim, ticket.config, lineup, this);
  }

  /** The lights go out at `at` on the server's clock. */
  go(at: number): void {
    this.startAt = at;
  }
  get started(): boolean {
    return this.startAt !== null;
  }

  /** Call before each batch of physics steps, with the time those steps will cover. */
  sync(ahead: number): void {
    if (this.startAt === null) return;
    // Never backwards, or the cars' remembered paths would fold over.
    this.at = Math.max(this.at, (this.line.now() - this.startAt) / 1000 - ahead);
  }

  hear(message: RaceNews): void {
    if (message.race !== this.ticket.race || this.end) return;
    switch (message.kind) {
      case "go":
        this.go(message.at);
        return;
      case "move":
        for (const row of message.cars) {
          const motion = readMotion(row);
          if (motion) this.follow(motion, message.time);
        }
        return;
      case "wear": {
        const i = this.placeOf(message.wear.slot);
        if (i >= 0 && !this.mine(i)) this.news.push({ i, state: stateOf(message.wear) });
        return;
      }
      case "finish": {
        const i = this.placeOf(message.slot);
        if (i >= 0) this.finishes.set(i, { total: message.total, best: message.best });
        return;
      }
      case "keeper": {
        const before = this.sim.cars.map((_, i) => this.mine(i));
        this.keeper = message.id;
        this.takeOver(before);
        this.proxies.forEach((proxy, i) => {
          if (!this.person(i)) proxy.newDriver();
        });
        return;
      }
      case "gone": {
        const i = this.placeOf(message.slot);
        if (i <= 0) return;
        this.gone.add(i);
        this.sim.cars[i]?.setActive(false);
        return;
      }
      case "away": {
        const i = this.placeOf(message.slot);
        const proxy = this.proxies[i];
        if (proxy && i > 0) proxy.away = message.on;
        return;
      }
      case "last":
        this.lastAt = message.at;
        return;
      case "over": {
        const before = this.sim.cars.map((_, i) => this.mine(i));
        this.end = { time: message.time, cars: new Map(message.rows.map(({ slot, ...row }) => [this.placeOf(slot), row])) };
        this.takeOver(before);
        return;
      }
      default: {
        const unknown: never = message;
        throw new Error(`Unknown news ${String(unknown)}`);
      }
    }
  }

  /** Damage other drivers have reported since the last call. */
  takeWear(): readonly { readonly car: Car; readonly state: DamageState }[] {
    return this.news.splice(0).flatMap(({ i, state }) => {
      const car = this.sim.cars[i];
      return car ? [{ car, state }] : [];
    });
  }

  /** Tells the others about damage to our cars, when there is something new. */
  tellWear(stateOfCar: (car: Car) => DamageState): void {
    if (this.steps % WEAR_EVERY !== 0 || !this.racing) return;
    this.sim.cars.forEach((car, i) => {
      if (!this.mine(i)) return;
      const wear = wearOf(this.slot(i), stateOfCar(car));
      const text = JSON.stringify(wear);
      if ((this.worn.get(i) ?? JSON.stringify(wearOf(this.slot(i), AS_NEW))) === text) return;
      this.worn.set(i, text);
      this.line.send({ kind: "wear", race: this.ticket.race, wear });
    });
  }

  owns(car: Car): boolean {
    return this.mine(this.sim.cars.indexOf(car));
  }

  /** The other people still in the race, for the names over their cars. */
  people(): readonly { readonly car: Car; readonly name: string; readonly colour: string; readonly away: boolean }[] {
    return this.ticket.seats.flatMap(({ id, driver }, i) => {
      const car = this.sim.cars[i];
      return i > 0 && id !== null && car?.active ? [{ car, name: driver.name, colour: driver.colour, away: this.proxies[i]?.away ?? false }] : [];
    });
  }

  /** Who sits in a grid place, if it is another person who is still on the road. */
  driving(slot: number): string | null {
    const i = this.placeOf(slot);
    return i > 0 && this.person(i) && !this.gone.has(i) && !this.finishes.has(i) ? (this.ticket.seats[i]?.driver.name ?? null) : null;
  }

  /** How far each car driven elsewhere is from where its driver says it is, metres. */
  errors(): readonly number[] {
    return this.proxies.flatMap((p, i) => (this.mine(i) ? [] : [p.error]));
  }

  /* What the race rules ask ---------------------------------------------------------------------- */

  time(): number {
    return this.at;
  }
  mine(i: number): boolean {
    return i === 0 || this.end !== null || (!this.person(i) && this.keeper === this.ticket.me);
  }
  person(i: number): boolean {
    return this.ticket.seats[i]?.id != null;
  }
  controls(i: number): CarInput {
    return this.proxies[i]?.controls(this.at) ?? IDLE;
  }
  finish(i: number): { readonly total: number; readonly best: number } | null {
    return this.finishes.get(i) ?? null;
  }
  out(i: number): boolean {
    return this.gone.has(i);
  }
  lastCall(): number | null {
    return this.lastAt === null || this.startAt === null || this.end ? null : Math.max(0, (this.lastAt - this.startAt) / 1000 - this.at);
  }
  ending(): Ending | null {
    return this.end;
  }

  /* What the session asks ------------------------------------------------------------------------ */

  inputs(player: CarInput): readonly CarInput[] {
    this.given = this.race.inputs(player);
    return this.given;
  }

  afterStep(dt: number): readonly GameEvent[] {
    this.at += dt;
    this.steps++;
    const { cars, impacts } = this.sim;
    for (const hit of impacts) if (hit.against === "car") this.proxies[cars.indexOf(hit.car)]?.bumped(this.at);
    this.proxies.forEach((proxy, i) => {
      if (!this.mine(i) && proxy.car.active) proxy.step(this.at, dt, cars);
    });
    const events = this.race.afterStep(dt);
    if (this.racing) this.tell();
    return events;
  }

  hud(): ReturnType<ModeLogic["hud"]> {
    return this.race.hud();
  }
  rescuePose(car: Car): ReturnType<ModeLogic["rescuePose"]> {
    return this.race.rescuePose(car);
  }
  ghost(): null {
    return null;
  }
  results(): ReturnType<ModeLogic["results"]> {
    return this.race.results();
  }
  dispose(): void {
    this.race.dispose();
  }

  /* ---------------------------------------------------------------------------------------------- */

  private get racing(): boolean {
    return this.startAt !== null && !this.end;
  }

  private follow(motion: Motion, time: number): void {
    const i = this.placeOf(motion.slot);
    const proxy = this.proxies[i];
    const progress = this.race.field.progress[i];
    if (!proxy || !progress || this.mine(i) || !proxy.car.active) return;
    proxy.hear(motion, time, this.at);
    const now = motion.distance + progress.pace * Math.min(0.3, Math.max(0, this.at - time));
    if (Math.abs(now - progress.distance) > LOST_TRACK) progress.adopt(now);
  }

  /** Cars that have just become ours stop following. */
  private takeOver(before: readonly boolean[]): void {
    this.proxies.forEach((proxy, i) => {
      if (this.mine(i) && !before[i]) proxy.release();
    });
  }

  private tell(): void {
    const { race } = this.ticket;
    const cars = this.sim.cars;
    for (let i = 0; i < cars.length; i++) {
      const best = this.mine(i) ? this.race.best(i) : null;
      if (best !== null && best !== this.bests.get(i) && this.race.finished(i) === null) {
        this.bests.set(i, best);
        this.line.send({ kind: "lap", race, slot: this.slot(i), best });
      }
      const done = this.mine(i) && !this.told.has(i) && !this.finishes.has(i) ? this.race.finished(i) : null;
      if (!done) continue;
      this.told.add(i);
      this.finishes.set(i, done);
      this.line.send({ kind: "finish", race, slot: this.slot(i), ...done });
    }
    if (this.steps % SEND_EVERY !== 0 || this.line.now() - this.sentAt < SEND_GAP) return;
    this.sentAt = this.line.now();
    const motions = cars.flatMap((car, i) => (this.mine(i) && car.active ? [motionOf(this.slot(i), car, this.given[i] ?? IDLE, this.race.field.progress[i]?.distance ?? 0)] : []));
    this.line.send({ kind: "move", race, time: this.at, cars: motions });
  }

  private slot(i: number): number {
    return this.ticket.seats[i]?.slot ?? 0;
  }
  private placeOf(slot: number): number {
    return this.ticket.seats.findIndex((s) => s.slot === slot);
  }
}


function motionOf(slot: number, { body }: Car, { throttle, brake, steer, handbrake }: CarInput, distance: number): Motion {
  const p = body.translation(), q = body.rotation(), v = body.linvel(), w = body.angvel();
  return { slot, position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w], velocity: [v.x, v.y, v.z], spin: [w.x, w.y, w.z], throttle, brake, steer, handbrake, distance };
}

const AS_NEW: DamageState = { total: 0, zones: { front: 0, rear: 0, left: 0, right: 0 }, lost: new Set(), wrecked: false };

function wearOf(slot: number, { total, zones, lost, wrecked }: DamageState): Wear {
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    slot, total: round(total), zones: [round(zones.front), round(zones.rear), round(zones.left), round(zones.right)],
    lost: CAR_PARTS.reduce((bits, part, i) => bits | (lost.has(part) ? 1 << i : 0), 0), wrecked,
  };
}
function stateOf({ total, zones: [front, rear, left, right], lost, wrecked }: Wear): DamageState {
  return { total, zones: { front, rear, left, right }, lost: new Set(CAR_PARTS.filter((_, i) => lost & (1 << i))), wrecked };
}
