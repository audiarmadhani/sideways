import { IDLE, type CarInput } from "../src/sim/car";
import { STOCK } from "../src/sim/parts";
import { DamageModel } from "../src/sim/damage";
import { Field } from "../src/sim/race/field";
import { seeded } from "../src/sim/random";
import { Simulation, STEP } from "../src/sim/simulation";
import type { Level } from "../src/sim/level";
import { type ClientMessage, type EndRow, type Grid, MAX_CARS, readClientMessage, type ServerMessage, type WireSettings, writeMove } from "../src/net/protocol";
import { lineupFor, ticketFor } from "../src/net/ticket";
import { Together } from "../src/net/together";

export interface Wire {
  /** One way, ms. */
  readonly delay: number;
  readonly jitter: number;
}

const FRAME = 1000 / 60;

/** One player's browser, without the pictures. */
export class FakePlayer {
  readonly sim: Simulation;
  readonly together: Together;
  readonly damage: DamageModel;
  private readonly helper: Field;
  private owed = 0;
  hidden = false;
  driver: ((player: FakePlayer) => CarInput) | null = null;

  constructor(readonly id: number, room: FakeRoom, grid: Grid, level: Level, private readonly clockError: number) {
    const ticket = ticketFor(grid, id);
    if (!ticket || !level.track) throw new Error("No seat");
    const lineup = lineupFor(ticket, level);
    this.sim = new Simulation(level, lineup.entries, ticket.config.conditions);
    this.together = new Together(this.sim, ticket, lineup, { now: () => room.now + this.clockError, send: (m) => room.take(id, m) });
    this.damage = new DamageModel(this.sim, true, (car) => this.together.owns(car));
    this.helper = new Field(this.sim, level.track, ticket.config, lineup.drivers);
  }

  /** The car in a grid place, wherever it is in this player's own list. */
  slot(slot: number) {
    const i = this.together["placeOf"](slot);
    const car = this.sim.cars[i];
    if (!car) throw new Error(`No car in slot ${slot}`);
    return car;
  }

  frame(): void {
    if (this.hidden) return;
    this.owed += FRAME / 1000;
    this.together.sync(this.owed);
    for (; this.owed >= STEP; this.owed -= STEP) {
      const input = this.driver ? this.driver(this) : this.helper.drive(0, STEP);
      this.sim.step(this.together.inputs(this.together.time() < 0 ? IDLE : input));
      this.damage.afterStep(STEP);
      this.together.afterStep(STEP);
      this.helper.step(STEP);
      this.together.tellWear((car) => this.damage.state(car));
    }
    for (const { car, state } of this.together.takeWear()) this.damage.impose(car, state);
  }
}

/** Stands in for the race server and for the internet in between. */
export class FakeRoom {
  now = 1_000_000;
  readonly players: FakePlayer[] = [];
  keeper: number;
  readonly startAt = this.now + 4000;
  private readonly post: { at: number; to: number; message: ServerMessage }[] = [];
  private readonly last = new Map<string, number>();
  private readonly luck = seeded(5);
  /** Messages are held up until this moment, as in a hiccup of the network. */
  stalledUntil = 0;
  private readonly marks = new Map<number, Omit<EndRow, "slot">>();

  constructor(level: Level, settings: Partial<WireSettings>, people: number, ai: readonly number[], private readonly wire: Wire) {
    this.keeper = 1;
    const look = { car: "pocket", colour: "#e8492e", setup: { ...STOCK } };
    const seats = [
      ...ai.slice(0, MAX_CARS - people).map((driver, slot) => ({ slot, kind: "ai" as const, driver })),
      ...Array.from({ length: people }, (_, i) => ({ slot: ai.length + i, kind: "person" as const, id: i + 1, name: `P${i + 1}`, look })),
    ];
    const grid: Grid = {
      race: 1, keeper: 1, rivalSetup: { ...STOCK }, seats,
      settings: { track: level.id, laps: 1, rivals: ai.length, difficulty: "medium", weather: "clear", time: "day", damage: true, open: false, ...settings },
    };
    for (let i = 0; i < people; i++) this.players.push(new FakePlayer(i + 1, this, grid, level, (i % 2 === 0 ? 1 : -1) * 12));
    for (const p of this.players) p.together.go(this.startAt);
  }

  take(from: number, message: ClientMessage): void {
    // Everything goes through text and back, as it does for real.
    const text = message.kind === "move" ? writeMove(message.race, message.time, message.cars) : JSON.stringify(message);
    const read = readClientMessage(text);
    if (!read) throw new Error(`The server would not understand ${text}`);
    if (read.kind === "move") for (const { slot, distance } of read.cars) this.mark(slot, { distance });
    if (read.kind === "lap") this.mark(read.slot, { best: read.best });
    if (read.kind === "finish") this.mark(read.slot, { total: read.total, best: read.best });
    if (read.kind === "move") this.others(from, JSON.parse(text));
    else if (read.kind === "wear" || read.kind === "finish") this.others(from, read);
  }

  private mark(slot: number, news: Partial<EndRow>): void {
    this.marks.set(slot, { ...(this.marks.get(slot) ?? { total: null, best: null, distance: 0 }), ...news });
  }

  /** Calls the race off for everybody. */
  end(): void {
    const time = (this.now - this.startAt) / 1000;
    this.others(0, { kind: "over", race: 1, time, rows: [...this.marks].map(([slot, mark]) => ({ slot, ...mark })) });
  }

  others(from: number, message: ServerMessage): void {
    for (const p of this.players) if (p.id !== from) this.mail(p.id, message);
  }

  mail(to: number, message: ServerMessage): void {
    const { delay, jitter } = this.wire;
    // There and on again. Nothing overtakes anything: a WebSocket keeps the order.
    const at = Math.max(this.now + 2 * delay + this.luck() * jitter, this.stalledUntil, this.last.get(String(to)) ?? 0);
    this.last.set(String(to), at);
    this.post.push({ at, to, message });
  }

  setKeeper(id: number): void {
    this.keeper = id;
    for (const p of this.players) this.mail(p.id, { kind: "keeper", race: 1, id });
  }

  run(seconds: number, look?: () => void): void {
    for (let t = 0; t < seconds * 1000; t += FRAME) {
      this.now += FRAME;
      const due = this.post.filter((m) => m.at <= this.now);
      if (due.length > 0) this.post.splice(0, this.post.length, ...this.post.filter((m) => m.at > this.now));
      for (const { to, message } of due) {
        const player = this.players.find((p) => p.id === to);
        if (player && "race" in message) player.together.hear(message);
      }
      for (const p of this.players) p.frame();
      look?.();
    }
  }
}
