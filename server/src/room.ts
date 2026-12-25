import { DurableObject } from "cloudflare:workers";
import {
  type ClientMessage, CLOSED, type EndRow, type Grid, HIDDEN_SILENT, LAST_CALL, MAX_CARS, type Phase, readClientMessage, type RoomState, type ServerMessage, START_DELAY, VISIBLE_SILENT, type WireLook, type WirePlayer, type WireSeat, type WireSettings, writeMove,
} from "../../src/net/protocol";
import type { Env } from "./index";
import { nameFor } from "./names";

/** Somebody whose browser takes longer than this to build the track misses the start, ms. */
const LOADING_LIMIT = 40_000;
/** Whatever happens, a race ends after this, ms. */
const RACE_LIMIT = 25 * 60_000;
/** An empty room waits this long for someone to come back, for example after reloading the page, ms. */
const EMPTY_LIMIT = 90_000;
/** A new room that nobody ever enters, ms. */
const UNUSED_LIMIT = 5 * 60_000;
const STILL_HERE = 2 * 60_000;
/** The browser that drives the AI cars has gone quiet, ms. */
const KEEPER_SILENT = 2500;
/** A racer who has been quiet for this long has gone without saying so, ms. */
const RACER_SILENT = 20_000;
/** Messages a second, and how many may come at once. Racing takes about 25. */
const RATE = 50;
const BURST = 120;
/** A connection that hangs for a while delivers everything it saved up in one go. Only far more than that is an attack. */
const FLOOD = 2000;
/** A finishing time may be this far ahead of the server's own clock, or behind it when the message was held up, seconds. */
const TIME_EARLY = 3;
const TIME_LATE = RACER_SILENT / 1000 + 2;
/** Someone who crossed the line in the very last moment is still heard, ms. */
const LAST_WORD = 1000;

const FIRST_SETTINGS: WireSettings = { track: "coral", laps: 3, rivals: 3, difficulty: "medium", weather: "clear", time: "day", damage: true, open: false };

interface Player {
  readonly id: number;
  readonly token: string;
  readonly name: string;
  readonly look: WireLook;
  readonly visible: boolean;
  /** When they joined or last looked up or away, ms. In between, the connection itself remembers when it was used. Connections from before protocol 2 don't have it. */
  readonly seen?: number;
}

/** What a car has done so far. */
interface Mark {
  readonly distance: number;
  readonly best: number | null;
  readonly total: number | null;
}
const NOTHING_YET: Mark = { distance: 0, best: null, total: null };

interface Race {
  readonly n: number;
  readonly grid: Grid;
  readonly keeper: number | null;
  readonly loaded: readonly number[];
  /** Slots of people who left before the end. */
  readonly gone: readonly number[];
  /** By slot. */
  readonly marks: Readonly<Record<number, Mark>>;
  readonly startAt: number | null;
}

const JOBS = ["loading", "cutoff", "listing", "empty"] as const;
type Job = (typeof JOBS)[number];

/** Everything that has to survive the server putting the room to sleep between two messages. */
interface Memory {
  readonly code: string;
  readonly version: string | null;
  readonly phase: Phase;
  readonly host: number;
  readonly nextId: number;
  readonly races: number;
  readonly settings: WireSettings;
  readonly race: Race | null;
  readonly kicked: readonly string[];
  /** When each job is due, ms. */
  readonly due: Readonly<Partial<Record<Job, number>>>;
}

/** One room: who is in it, what they are going to race, and the messages between them during the race. */
export class Room extends DurableObject<Env> {
  private memory: Memory | null = null;
  /** When each player last sent something. Only needed during a race, and then the room never sleeps. */
  private readonly heard = new Map<number, number>();
  /** On the list of open rooms, as far as we remember. */
  private listed = false;
  private readonly allowance = new WeakMap<WebSocket, { left: number; at: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.memory = (await ctx.storage.get<Memory>("memory")) ?? null;
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("still here", "yes"));
  }

  /** Takes this code for a new room. False if someone else has it. */
  async claim(code: string): Promise<boolean> {
    if (this.memory) return false;
    this.memory = { code, version: null, phase: "lobby", host: 0, nextId: 1, races: 0, settings: FIRST_SETTINGS, race: null, kicked: [], due: { empty: Date.now() + UNUSED_LIMIT } };
    await this.save();
    return true;
  }

  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    if (this.memory) this.ctx.acceptWebSocket(server);
    else {
      // A browser only hears why it was refused when the connection is made first.
      server.accept();
      server.close(CLOSED.missing, "No such room");
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (!this.memory) return socket.close(CLOSED.missing, "No such room");
    const left = this.allowanceOf(socket);
    if (left < -FLOOD) return socket.close(CLOSED.rude, "Too many messages");
    const message = readClientMessage(data);
    // Where a car was a while ago is no use to anyone. Everything else still counts.
    if (!message || (left < 0 && message.kind === "move")) return;
    const me = playerOf(socket);
    if (message.kind === "ping") return tell(socket, { kind: "pong", sent: message.sent, now: Date.now() });
    if (message.kind === "hello") {
      if (!me) await this.welcome(socket, message);
      return;
    }
    if (!me) return;
    this.heard.set(me.id, Date.now());
    await this.take(socket, me, message, this.memory);
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    await this.farewell(socket);
  }
  override async webSocketError(socket: WebSocket): Promise<void> {
    await this.farewell(socket);
  }

  override async alarm(): Promise<void> {
    const { memory } = this;
    if (!memory) return;
    const now = Date.now();
    const ready = JOBS.filter((job) => (memory.due[job] ?? Infinity) <= now);
    this.change({ due: Object.fromEntries(Object.entries(memory.due).filter(([, at]) => at > now)) });
    await this.dropDead(now);
    for (const job of ready) {
      switch (job) {
        case "loading":
          this.dropWho((id) => !this.memory?.race?.loaded.includes(id));
          this.startIfReady();
          break;
        case "cutoff":
          this.endRace();
          break;
        case "listing":
          await this.list();
          break;
        case "empty":
          if (this.players().length > 0) break;
          await this.env.DIRECTORY.getByName("all").remove(memory.code);
          this.memory = null;
          await this.ctx.storage.deleteAll();
          return;
        default: {
          const unknown: never = job;
          throw new Error(`Unknown job ${String(unknown)}`);
        }
      }
    }
    await this.save();
  }

  /* Coming and going ------------------------------------------------------------------------------ */

  private async welcome(socket: WebSocket, { version, token, name, look, visible }: Extract<ClientMessage, { kind: "hello" }>): Promise<void> {
    const { memory } = this;
    if (!memory) return;
    if (memory.kicked.includes(token)) return socket.close(CLOSED.kicked, "Removed by the host");
    if (memory.version !== null && memory.version !== version) return socket.close(CLOSED.version, "Different version");
    let wasHost = false;
    for (const other of this.sockets()) {
      const them = playerOf(other);
      if (them?.token !== token) continue;
      // The same window again, after a hiccup of the network.
      wasHost ||= them.id === memory.host;
      other.close(CLOSED.replaced, "Joined again");
      await this.farewell(other);
    }
    // Saying goodbye to the old connection has changed things, and other messages may have come in.
    const now = this.memory;
    if (!now) return;
    const others = this.players();
    if (others.length >= MAX_CARS) return socket.close(CLOSED.full, "Room is full");

    const id = now.nextId;
    const player: Player = { id, token, name: nameFor(name, id, others.map((p) => p.name)), look, visible, seen: Date.now() };
    socket.serializeAttachment(player);
    const { empty: _, ...due } = now.due;
    this.change({ version, nextId: id + 1, host: others.length === 0 || wasHost ? id : now.host, due });
    tell(socket, { kind: "welcome", id });
    await this.changed();
  }

  /** A connection can die without anybody being told. Its player must not stay in the room, least of all as host. */
  private async dropDead(now: number): Promise<void> {
    for (const socket of this.sockets()) {
      if (this.deadAt(socket) > now) continue;
      socket.close(CLOSED.lost, "Gone quiet");
      await this.farewell(socket);
    }
  }
  private deadAt(socket: WebSocket): number {
    const me = playerOf(socket);
    if (!me) return Infinity;
    const said = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0;
    return Math.max(said, me.seen ?? 0) + (me.visible ? VISIBLE_SILENT : HIDDEN_SILENT);
  }

  private async farewell(socket: WebSocket): Promise<void> {
    const me = playerOf(socket);
    if (!me || !this.memory) return;
    socket.serializeAttachment(null);
    this.heard.delete(me.id);
    this.leaveRace(me.id);
    const left = this.players();
    if (left.length === 0) this.change({ version: null, due: { empty: Date.now() + EMPTY_LIMIT } });
    else if (this.memory.host === me.id) this.change({ host: Math.min(...left.map((p) => p.id)) });
    await this.changed();
  }

  /* What players ask for -------------------------------------------------------------------------- */

  private async take(socket: WebSocket, me: Player, message: Exclude<ClientMessage, { kind: "hello" | "ping" }>, memory: Memory): Promise<void> {
    const host = memory.host === me.id;
    const { race } = memory;
    switch (message.kind) {
      case "move": {
        const seat = this.racing(me.id, message.race);
        if (!race || !seat || race.startAt === null || !message.cars.every(({ slot }) => slot === seat.slot || this.keeps(me.id, slot))) return;
        this.send(writeMove(race.n, message.time, message.cars), me.id);
        for (const { slot, distance } of message.cars) this.mark(slot, { distance });
        await this.watchSilence();
        return;
      }
      case "wear": {
        const seat = this.racing(me.id, message.race);
        if (seat && (message.wear.slot === seat.slot || this.keeps(me.id, message.wear.slot))) this.toRacers(message, me.id);
        return;
      }
      case "lap": {
        const seat = this.racing(me.id, message.race);
        if (seat && (message.slot === seat.slot || this.keeps(me.id, message.slot))) this.mark(message.slot, { best: message.best });
        return;
      }
      case "finish":
        await this.finish(me, message);
        return;
      case "look": {
        const others = this.players().filter((p) => p.id !== me.id).map((p) => p.name);
        const next: Player = { ...me, name: nameFor(message.name, me.id, others), look: message.look };
        if (JSON.stringify(next) === JSON.stringify(me)) return;
        socket.serializeAttachment(next);
        await this.changed();
        return;
      }
      case "settings":
        if (!host) return;
        this.change({ settings: message.settings });
        await this.changed();
        return;
      case "start":
        if (!host || memory.phase !== "lobby") return;
        this.lineUp(message.drivers);
        await this.changed();
        return;
      case "loaded":
        if (!race || !this.racing(me.id, message.race) || race.loaded.includes(me.id)) return;
        this.change({ race: { ...race, loaded: [...race.loaded, me.id] } });
        this.startIfReady();
        await this.save();
        return;
      case "visible": {
        socket.serializeAttachment({ ...me, visible: message.on, seen: Date.now() });
        const seat = race && this.racing(me.id, race.n);
        if (seat) this.toRacers({ kind: "away", race: race.n, slot: seat.slot, on: !message.on }, me.id);
        this.chooseKeeper();
        await this.changed();
        return;
      }
      case "quit":
        // It may have crossed the start of the next race on its way here.
        if (!this.racing(me.id, message.race ?? memory.races)) return;
        this.leaveRace(me.id);
        await this.changed();
        return;
      case "kick": {
        const other = this.sockets().find((s) => playerOf(s)?.id === message.id);
        const them = other && playerOf(other);
        if (!host || !other || !them || them.id === me.id) return;
        this.change({ kicked: [...memory.kicked, them.token].slice(-50) });
        other.close(CLOSED.kicked, "Removed by the host");
        await this.farewell(other);
        return;
      }
      default: {
        const unknown: never = message;
        throw new Error(`Unknown message ${String(unknown)}`);
      }
    }
  }

  /* The race -------------------------------------------------------------------------------------- */

  /** AI drivers in front, people behind them in a random order. */
  private lineUp(drivers: readonly number[]): void {
    const { memory } = this;
    if (!memory) return;
    const people = shuffled(this.players());
    const rivals = drivers.slice(0, Math.min(memory.settings.rivals, MAX_CARS - people.length));
    const seats: WireSeat[] = [
      ...rivals.map((driver, slot): WireSeat => ({ slot, kind: "ai", driver })),
      ...people.map(({ id, name, look }, i): WireSeat => ({ slot: rivals.length + i, kind: "person", id, name, look })),
    ];
    const n = memory.races + 1;
    const host = people.find((p) => p.id === memory.host);
    const keeper = (host?.visible ? host : people.find((p) => p.visible))?.id ?? null;
    const grid: Grid = { race: n, settings: memory.settings, seats, rivalSetup: host?.look.setup ?? {}, keeper };
    this.change({
      phase: "loading", races: n, race: { n, grid, keeper, loaded: [], gone: [], marks: {}, startAt: null },
      due: { ...memory.due, loading: Date.now() + LOADING_LIMIT },
    });
    this.toRacers({ kind: "grid", grid });
  }

  private startIfReady(): void {
    const { memory } = this;
    const race = memory?.race;
    if (!race || memory.phase !== "loading") return;
    const waiting = this.racers();
    if (waiting.length === 0) return this.endRace();
    if (!waiting.every(({ id }) => race.loaded.includes(id))) return;
    const startAt = Date.now() + START_DELAY * 1000;
    const { loading: _, ...due } = memory.due;
    this.change({ phase: "racing", race: { ...race, startAt }, due: { ...due, cutoff: startAt + RACE_LIMIT } });
    this.toRacers({ kind: "go", race: race.n, at: startAt });
    this.chooseKeeper();
    this.sendRoom();
  }

  private async finish(me: Player, { race: n, slot, total, best }: Extract<ClientMessage, { kind: "finish" }>): Promise<void> {
    const seat = this.racing(me.id, n);
    const race = this.memory?.race;
    if (!seat || !race || race.startAt === null || home(race, slot) || !(slot === seat.slot || this.keeps(me.id, slot))) return;
    const now = (Date.now() - race.startAt) / 1000;
    if (total < 5 || total - now > TIME_EARLY || now - total > TIME_LATE || best <= 0 || best > total + 0.01) return;
    this.mark(slot, { total, best });
    this.toRacers({ kind: "finish", race: n, slot, total, best }, me.id);
    if (slot === seat.slot) this.hurry();
    await this.save();
  }

  /** Once somebody is home the others have a minute. When everybody is, that's it. */
  private hurry(): void {
    const { memory } = this;
    if (!memory?.race || memory.phase !== "racing") return;
    const { race } = memory;
    const driving = this.racers().filter(({ slot }) => !home(race, slot));
    if (driving.length === 0) return this.endRace();
    if (this.racers().length === driving.length) return;
    const at = Date.now() + LAST_CALL * 1000;
    if (at + LAST_WORD >= (memory.due.cutoff ?? Infinity)) return;
    this.change({ due: { ...memory.due, cutoff: at + LAST_WORD } });
    this.toRacers({ kind: "last", race: race.n, at });
  }

  private mark(slot: number, news: Partial<Mark>): void {
    const race = this.memory?.race;
    if (race) this.change({ race: { ...race, marks: { ...race.marks, [slot]: { ...(race.marks[slot] ?? NOTHING_YET), ...news } } } });
  }

  /** The end as everyone gets to see it. Each browser has the cars in slightly different places, so none of them can decide. */
  private ending({ n, grid, marks, startAt }: Race): ServerMessage {
    const rows = grid.seats.map(({ slot }): EndRow => ({ slot, ...(marks[slot] ?? NOTHING_YET) }));
    return { kind: "over", race: n, time: startAt === null ? 0 : Math.max(0, (Date.now() - startAt) / 1000), rows };
  }

  private leaveRace(id: number): void {
    const { memory } = this;
    const seat = memory?.race && this.racing(id, memory.race.n);
    if (!memory?.race || !seat) return;
    this.toRacers({ kind: "gone", race: memory.race.n, slot: seat.slot });
    this.change({ race: { ...memory.race, gone: [...memory.race.gone, seat.slot] } });
    this.chooseKeeper();
    if (memory.phase === "loading") this.startIfReady();
    else this.hurry();
  }

  private dropWho(leaves: (id: number) => boolean): void {
    for (const { id } of this.racers()) {
      if (!leaves(id)) continue;
      const race = this.memory?.race;
      if (race) this.toOne(id, this.ending(race));
      this.leaveRace(id);
    }
  }

  private endRace(): void {
    const { memory } = this;
    if (!memory?.race) return;
    this.toRacers(this.ending(memory.race));
    const { loading: _, cutoff: __, ...due } = memory.due;
    // The list of open rooms should hear about it.
    this.change({ phase: "lobby", race: null, due: { ...due, listing: Date.now() } });
    this.sendRoom();
  }

  /** Picks whose browser drives the AI cars: whoever does it now, as long as they are there and looking. */
  private chooseKeeper(but: number | null = null): void {
    const { memory } = this;
    const race = memory?.race;
    if (!race) return;
    const able = this.racers().filter(({ id }) => id !== but && this.players().some((p) => p.id === id && p.visible));
    const keeper = able.find(({ id }) => id === race.keeper)?.id ?? able[0]?.id ?? null;
    if (keeper === race.keeper) return;
    this.change({ race: { ...race, keeper } });
    if (keeper !== null) this.heard.set(keeper, Date.now());
    this.toRacers({ kind: "keeper", race: race.n, id: keeper });
  }

  /** Runs on other players' messages, so it costs nothing while nobody is racing. */
  private async watchSilence(): Promise<void> {
    const before = this.memory;
    const race = before?.race;
    if (!race || race.startAt === null || Date.now() < race.startAt + KEEPER_SILENT) return;
    const now = Date.now();
    const quiet = (id: number) => {
      const last = this.heard.get(id);
      if (last === undefined) this.heard.set(id, now);
      return now - (last ?? now);
    };
    if (race.keeper !== null && quiet(race.keeper) > KEEPER_SILENT) this.chooseKeeper(race.keeper);
    const visible = new Set(this.players().filter((p) => p.visible).map((p) => p.id));
    this.dropWho((id) => visible.has(id) && quiet(id) > RACER_SILENT);
    if (this.memory !== before) await this.changed();
  }

  /** The seat of someone who is in this race and hasn't left it. */
  private racing(id: number, n: number): Extract<WireSeat, { kind: "person" }> | null {
    const race = this.memory?.race;
    if (!race || race.n !== n) return null;
    return this.racers().find((s) => s.id === id) ?? null;
  }
  private racers(): Extract<WireSeat, { kind: "person" }>[] {
    const race = this.memory?.race;
    return race?.grid.seats.flatMap((s) => (s.kind === "person" && !race.gone.includes(s.slot) ? [s] : [])) ?? [];
  }
  private keeps(id: number, slot: number): boolean {
    const race = this.memory?.race;
    return race?.keeper === id && race.grid.seats.some((s) => s.slot === slot && s.kind === "ai");
  }

  /* Telling everyone ------------------------------------------------------------------------------- */

  private sockets(): WebSocket[] {
    return this.ctx.getWebSockets().filter((s) => playerOf(s) !== null);
  }
  private players(): Player[] {
    return this.sockets().flatMap((s) => playerOf(s) ?? []).toSorted((a, b) => a.id - b.id);
  }

  private send(text: string, except: number): void {
    const racers = new Set(this.racers().map((s) => s.id));
    for (const socket of this.sockets()) {
      const id = playerOf(socket)?.id;
      if (id !== undefined && id !== except && racers.has(id)) deliver(socket, text);
    }
  }
  private toRacers(message: ServerMessage, except = -1): void {
    this.send(JSON.stringify(message), except);
  }
  private toOne(id: number, message: ServerMessage): void {
    for (const socket of this.sockets()) if (playerOf(socket)?.id === id) tell(socket, message);
  }

  private sendRoom(): void {
    const { memory } = this;
    if (!memory) return;
    const racing = new Set(this.racers().map((s) => s.id));
    const players = this.players().map(({ id, name, look, visible }): WirePlayer => ({ id, name, look, visible, racing: racing.has(id) }));
    const room: RoomState = { code: memory.code, phase: memory.phase, host: memory.host, settings: memory.settings, players };
    for (const socket of this.sockets()) tell(socket, { kind: "room", room });
  }

  private async changed(): Promise<void> {
    this.sendRoom();
    await this.save();
    await this.list();
  }

  /** Puts the room on the list of open rooms, or takes it off. */
  private async list(): Promise<void> {
    const { memory } = this;
    if (!memory) return;
    const players = this.players();
    const host = players.find((p) => p.id === memory.host);
    const directory = this.env.DIRECTORY.getByName("all");
    if (memory.settings.open && host) {
      this.listed = true;
      await directory.put({ code: memory.code, host: host.name, players: players.length, track: memory.settings.track, laps: memory.settings.laps, racing: memory.phase !== "lobby" });
    } else if (memory.settings.open || this.listed || memory.due.listing !== undefined) {
      this.listed = false;
      await directory.remove(memory.code);
    }
    // Other messages may have come in while the list was being written.
    if (!this.memory || players.length === 0 || !this.memory.settings.open) return;
    this.change({ due: { ...this.memory.due, listing: Date.now() + STILL_HERE } });
    await this.save();
  }

  /* Memory ----------------------------------------------------------------------------------------- */

  private change(part: Partial<Memory>): void {
    if (this.memory) this.memory = { ...this.memory, ...part };
  }

  private async save(): Promise<void> {
    if (!this.memory) return;
    await this.ctx.storage.put("memory", this.memory);
    const next = Math.min(...Object.values(this.memory.due), ...this.sockets().map((s) => this.deadAt(s)));
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
    else await this.ctx.storage.deleteAlarm();
  }

  private allowanceOf(socket: WebSocket): number {
    const now = Date.now();
    const known = this.allowance.get(socket) ?? { left: BURST, at: now };
    const left = Math.min(BURST, known.left + ((now - known.at) / 1000) * RATE) - 1;
    this.allowance.set(socket, { left, at: now });
    return left;
  }
}

/** Null until the player has said hello, and after they have left. */
function playerOf(socket: WebSocket): Player | null {
  // Only this file writes it.
  return (socket.deserializeAttachment() as Player | null | undefined) ?? null;
}
function home({ marks }: Race, slot: number): boolean {
  return (marks[slot]?.total ?? null) !== null;
}
function deliver(socket: WebSocket, text: string): void {
  try {
    socket.send(text);
  } catch {
    // It is closing. The close handler deals with that.
  }
}
function tell(socket: WebSocket, message: ServerMessage): void {
  deliver(socket, JSON.stringify(message));
}

function shuffled<T>(items: readonly T[]): T[] {
  return items.map((item) => ({ item, luck: Math.random() })).toSorted((a, b) => a.luck - b.luck).map(({ item }) => item);
}
