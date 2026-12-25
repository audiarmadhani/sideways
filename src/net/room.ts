import { SharedClock } from "./clock";
import { type ClientMessage, type ClosedReason, type OpenRoom, PROTOCOL, reasonOf, type RoomState, type ServerMessage, type WireLook, writeMove } from "./protocol";
import { type Ticket, ticketFor } from "./ticket";
import type { Line } from "./together";

declare const __BUILD__: string;
const VERSION = `${PROTOCOL}.${__BUILD__}`;

/** Often enough to keep the connection open. The server answers this one in its sleep. */
const STILL_HERE = 25_000;
/** Bytes waiting to be sent. About half a second of racing. */
const BACKLOG = 5000;
/** So many times "still here" without an answer, and the connection is dead. */
const UNANSWERED = 2;
const PINGS = 6;
const PING_GAP = 120;
const CLOCK_EVERY = 8000;
const TOKEN_KEY = "sideways.window";

export type RaceNews = Extract<ServerMessage, { readonly race: number }>;

export interface RoomHandlers {
  onRoom(room: RoomState, me: number): void;
  onRace(ticket: Ticket): void;
  onNews(news: RaceNews): void;
  onClosed(reason: ClosedReason): void;
}

/** The website passes these requests on to the race server. */
const api = (path: string) => new URL(`api/${path}`, document.baseURI);

export async function createRoom(): Promise<string> {
  const answer = await fetch(api("rooms"), { method: "POST", signal: AbortSignal.timeout(10_000) });
  if (!answer.ok) throw new Error(`The race server said ${answer.status}`);
  const data: unknown = await answer.json();
  if (typeof data !== "object" || data === null || !("code" in data) || typeof data.code !== "string") throw new Error("The race server gave no code");
  return data.code;
}

export async function openRooms(): Promise<readonly OpenRoom[]> {
  const answer = await fetch(api("rooms"), { signal: AbortSignal.timeout(10_000) });
  if (!answer.ok) throw new Error(`The race server said ${answer.status}`);
  const data: unknown = await answer.json();
  return Array.isArray(data) ? data : [];
}

/** Tells the server that a window which lost its connection is the same one. Two windows of one player are two players. */
function windowToken(): string {
  try {
    const known = sessionStorage.getItem(TOKEN_KEY);
    if (known) return known;
    const fresh = crypto.randomUUID();
    sessionStorage.setItem(TOKEN_KEY, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID();
  }
}

/** The connection to one room, from walking in to leaving. */
export class RoomLink implements Line {
  room: RoomState | null = null;
  me: number | null = null;
  private readonly socket: WebSocket;
  private readonly clock = new SharedClock();
  private readonly timers: number[] = [];
  private unanswered = 0;
  private done = false;

  constructor(readonly code: string, name: string, look: WireLook, private readonly handlers: RoomHandlers) {
    const url = api(`rooms/${code}`);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    this.socket = new WebSocket(url);
    this.socket.onopen = () => this.send({ kind: "hello", version: VERSION, token: windowToken(), name, look, visible: !document.hidden });
    this.socket.onmessage = (e) => this.hear(e.data);
    this.socket.onclose = (e) => this.end(reasonOf(e.code));
    this.timers.push(
      window.setInterval(() => this.stillHere(), STILL_HERE),
      window.setInterval(() => {
        if (this.room?.phase === "racing") this.ping();
      }, CLOCK_EVERY),
    );
    document.addEventListener("visibilitychange", this.look);
  }

  get host(): boolean {
    return this.room !== null && this.room.host === this.me;
  }

  now(): number {
    return this.clock.read(performance.now());
  }

  send(message: ClientMessage): void {
    // The connection hangs. By the time this got through the car would be somewhere else.
    if (message.kind === "move" && this.socket.bufferedAmount > BACKLOG) return;
    this.raw(message.kind === "move" ? writeMove(message.race, message.time, message.cars) : JSON.stringify(message));
  }

  /** Walks out without a word to the handlers. */
  leave(): void {
    this.stop();
    this.socket.close();
  }

  private readonly look = (): void => this.send({ kind: "visible", on: !document.hidden });

  private raw(text: string): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(text);
  }

  /** A network that goes away often doesn't say so, and then the room on screen would never change again. */
  private stillHere(): void {
    if (this.unanswered >= UNANSWERED) {
      this.socket.close();
      return this.end("lost");
    }
    this.unanswered++;
    this.raw("still here");
  }

  private ping(): void {
    this.send({ kind: "ping", sent: performance.now() });
  }

  private hear(text: unknown): void {
    this.unanswered = 0;
    if (this.done || typeof text !== "string" || !text.startsWith("{")) return;
    // Our own server wrote this. What other players put in it is checked there, and cars again on arrival.
    const message = JSON.parse(text) as ServerMessage;
    switch (message.kind) {
      case "welcome":
        this.me = message.id;
        for (let i = 0; i < PINGS; i++) this.timers.push(window.setTimeout(() => this.ping(), i * PING_GAP));
        return;
      case "pong":
        this.clock.answer(message.sent, message.now, performance.now());
        return;
      case "room":
        this.room = message.room;
        if (this.me !== null) this.handlers.onRoom(message.room, this.me);
        return;
      case "grid": {
        const ticket = this.me === null ? null : ticketFor(message.grid, this.me);
        this.ping();
        if (ticket) this.handlers.onRace(ticket);
        return;
      }
      case "go":
      case "move":
      case "wear":
      case "finish":
      case "keeper":
      case "gone":
      case "away":
      case "last":
      case "over":
        this.handlers.onNews(message);
        return;
      default: {
        const unknown: never = message;
        throw new Error(`Unknown message ${JSON.stringify(unknown)}`);
      }
    }
  }

  private end(reason: ClosedReason): void {
    if (this.done) return;
    this.stop();
    this.handlers.onClosed(reason);
  }

  private stop(): void {
    this.done = true;
    // Clears intervals as well: they share one list of ids.
    for (const id of this.timers) clearTimeout(id);
    document.removeEventListener("visibilitychange", this.look);
  }
}
