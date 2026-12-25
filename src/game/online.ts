import type { ClosedReason, RoomState, WireSettings } from "../net/protocol";
import { CODE } from "../net/protocol";
import { createRoom, openRooms, type RaceNews, RoomLink } from "../net/room";
import { configOf, type Look, lookOf, type Ticket } from "../net/ticket";
import { rivalsFor } from "../sim/race";
import { trackDef } from "../sim/track/tracks";
import { loadLastConfig } from "../ui";
import { loadName, saveConfig, saveName, saveSetup } from "../ui/config";
import type { LobbyState, LobbyView, OnlineView, RoomSettings, SessionConfig, Ui } from "./contracts";

const LIST_EVERY = 6000;
const UNREACHABLE = "Can't reach the race server right now. Racing the computer still works.";
const REASONS: Readonly<Record<ClosedReason, string>> = {
  missing: "That room is gone. Rooms close when everyone has left.",
  full: "That room is full. Eight cars is all the road can take.",
  version: "That room runs another version of the game. Reload the page. If that doesn't help, the others have to reload too.",
  kicked: "The host removed you from that room.",
  replaced: "You joined the same room in another tab.",
  rude: "The connection was cut off. Try again.",
  lost: "Lost the connection to the race server. Try joining again.",
};

/** What the game does for the online pages. */
export interface OnlineStage {
  /** Shows this track and car behind the pages. */
  preview(config: SessionConfig): void;
  race(ticket: Ticket, link: RoomLink): void;
  news(news: RaceNews): void;
  /** Ends a race that may be on. */
  stop(): void;
  /** Back to the main menu. */
  close(): void;
}

/** Making, finding and joining rooms, and what happens in them between races. */
export class Online {
  private link: RoomLink | null = null;
  private page: OnlineView | null = null;
  private lobby: LobbyView | null = null;
  private look: Look;
  /** This player made the room, so it starts out with their last choices. */
  private mine = false;
  private polling = 0;
  /** The page says that the race server doesn't answer. */
  private unreachable = false;

  constructor(private readonly ui: Ui, private readonly stage: OnlineStage) {
    const { car, colour, setup } = loadLastConfig();
    this.look = { car, colour, setup };
  }

  /** The room in the address, if someone followed a link. */
  static invited(): string | null {
    const code = new URLSearchParams(location.search).get("room")?.toUpperCase() ?? "";
    return CODE.test(code) ? code : null;
  }

  /** Follows a link: straight in for someone with a name, otherwise it is asked for first. */
  follow(code: string): void {
    this.open(code);
    const name = loadName();
    if (name) this.join(name, code);
  }

  open(code = "", problem: string | null = null): void {
    const { car, colour, setup } = loadLastConfig();
    this.look = { car, colour, setup };
    this.lobby = null;
    this.unreachable = false;
    this.page = this.ui.showOnline({ name: loadName(), code, problem }, {
      onCreate: (name) => void this.create(name),
      onJoin: (name, wanted) => {
        this.mine = false;
        this.join(name, wanted);
      },
      onBack: () => this.close(),
    });
    clearInterval(this.polling);
    this.polling = window.setInterval(() => void this.refresh(), LIST_EVERY);
    void this.refresh();
  }

  /** Back in the room after a race. */
  showLobby(): void {
    const state = this.state();
    if (!state) return this.open();
    this.stopList();
    this.page = null;
    this.lobby = this.ui.showLobby(this.look, state, {
      onSettings: (settings) => {
        this.link?.send({ kind: "settings", settings: wireOf(settings) });
        this.stage.preview({ ...settings, ...this.look, mode: "race" });
      },
      onLook: (look) => {
        this.look = look;
        saveConfig({ ...loadLastConfig(), ...look });
        saveSetup(look.car, look.setup);
        this.link?.send({ kind: "look", name: loadName(), look });
        this.stage.preview({ ...(this.state()?.settings ?? loadLastConfig()), ...look, mode: "race" });
      },
      onStart: () => this.start(),
      onRemove: (id) => this.link?.send({ kind: "kick", id }),
      onLeave: () => this.leave(),
    });
    this.stage.preview({ ...state.settings, ...this.look, mode: "race" });
  }

  /** Out of the race, but still in the room. */
  quitRace(race: number): void {
    this.link?.send({ kind: "quit", race });
  }

  private async create(name: string): Promise<void> {
    const { page } = this;
    page?.setBusy(true);
    try {
      const code = await createRoom();
      // They went back to the menu in the meantime.
      if (page !== this.page) return;
      this.mine = true;
      this.join(name, code);
    } catch {
      page?.setBusy(false);
      page?.setProblem(UNREACHABLE);
      this.unreachable = true;
    }
  }

  private join(name: string, code: string): void {
    saveName(name);
    this.link?.leave();
    this.page?.setBusy(true);
    this.link = new RoomLink(code, name, this.look, {
      onRoom: (room) => this.hear(room),
      onRace: (ticket) => {
        if (!this.link) return;
        this.stopList();
        this.page = this.lobby = null;
        this.stage.race(ticket, this.link);
      },
      onNews: (news) => this.stage.news(news),
      onClosed: (reason) => {
        this.link = null;
        this.stage.stop();
        // Someone who is told to reload should end up at the same room.
        if (reason !== "lost") address(reason === "version" ? code : null);
        this.open(reason === "lost" || reason === "version" ? code : "", REASONS[reason]);
      },
    });
  }

  private hear(room: RoomState): void {
    const state = this.state();
    if (!state) return;
    if (this.mine) {
      // A new room starts with what its maker last raced, not with what the server made up.
      this.mine = false;
      const { track, laps, rivals, difficulty, conditions: { weather, time }, damage } = loadLastConfig();
      this.link?.send({ kind: "settings", settings: { track: track === "testpad" ? "coral" : track, laps, rivals, difficulty, weather, time, damage, open: false } });
      return;
    }
    if (this.page) {
      address(room.code);
      this.showLobby();
      return;
    }
    if (!this.lobby) return;
    this.lobby.update(state);
    if (!state.host) this.stage.preview({ ...state.settings, ...this.look, mode: "race" });
  }

  private start(): void {
    const state = this.state();
    if (!state) return;
    const { settings, players } = state;
    if (settings.track === "testpad") return;
    this.link?.send({ kind: "start", drivers: rivalsFor(trackDef(settings.track), players.map((p) => ({ name: p.name, colour: p.look.colour }))) });
  }

  private leave(): void {
    this.link?.leave();
    this.link = null;
    address(null);
    this.open();
  }

  private close(): void {
    this.stopList();
    this.link?.leave();
    this.link = null;
    this.page = this.lobby = null;
    address(null);
    this.stage.close();
  }

  private state(): LobbyState | null {
    const room = this.link?.room;
    const me = this.link?.me ?? null;
    if (!room || me === null) return null;
    const { mode: _, car: __, colour: ___, setup: ____, ...settings } = configOf(room.settings, this.look);
    const link = new URL(location.href);
    link.search = `?room=${room.code}`;
    link.hash = "";
    return {
      code: room.code, link: link.href, host: room.host === me, phase: room.phase, settings: { ...settings, open: room.settings.open },
      players: room.players.map((p) => ({ id: p.id, name: p.name, look: lookOf(p.look), me: p.id === me, host: p.id === room.host, racing: p.racing, away: !p.visible })),
    };
  }

  private async refresh(): Promise<void> {
    const { page } = this;
    if (!page || document.hidden) return;
    try {
      const rooms = await openRooms();
      if (page !== this.page) return;
      page.setRooms(rooms);
      if (this.unreachable) page.setProblem(null);
      this.unreachable = false;
    } catch {
      if (page !== this.page) return;
      page.setProblem(UNREACHABLE);
      this.unreachable = true;
    }
  }

  private stopList(): void {
    clearInterval(this.polling);
  }
}

function wireOf({ conditions: { weather, time }, track, laps, rivals, difficulty, damage, open }: RoomSettings): WireSettings {
  return { track, laps, rivals, difficulty, weather, time, damage, open };
}

/** Keeps the room in the address, so a reload leads back to it. */
function address(code: string | null): void {
  const url = new URL(location.href);
  if (code) url.searchParams.set("room", code);
  else url.searchParams.delete("room");
  history.replaceState(null, "", url);
}
