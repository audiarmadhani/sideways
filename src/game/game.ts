import type GUI from "lil-gui";
import type { WebGLRenderer } from "three";
import { createAudio } from "../audio";
import { CameraRig } from "../render/camera";
import { IDLE } from "../sim/car";
import { readBestCash } from "../sim/getaway";
import { readBestLaps } from "../sim/race";
import type { RaceNews, RoomLink } from "../net/room";
import type { Ticket } from "../net/ticket";
import { createUi, loadLastConfig, loadSettings, waitingText } from "../ui";
import { formatCash, formatTime } from "../ui/format";
import { type Action, Controls } from "../ui/input";
import { createPanel, loadTuning } from "../ui/panel";
import type { GameEvent, SessionConfig, Settings } from "./contracts";
import { Online } from "./online";
import { Resolution } from "./resolution";
import { type Rules, rulesFor, rulesTogether } from "./rules";
import { Session } from "./session";
import { Showroom } from "./showroom";
import { type ScreenSize, Stage } from "./stage";

/** After a long hitch, drop time instead of trying to catch up. */
const LONGEST_FRAME = 0.1;
/** The menu may be flicked through quickly. Only build the track it settles on. */
const PREVIEW_WAIT = 260;
/** Fading the picture out before the menu changes track, ms. */
const FADE = 180;
/** How long to enjoy the finish before the results cover it, seconds. */
const FINISH_SHOT = { race: 3.4, getaway: 2.4 } as const;
/** Sharper than this costs more than it shows: twice the ratio is four times the pixels to light. */
const PIXEL_RATIO: Record<Settings["quality"], number> = { low: 1, medium: 1.2, high: 1.4 };

/** Puddles mirror the picture before, so a still one needs a few to settle. */
const STILL = 4;

/** How often the results of a race between people are looked at again, seconds. */
const RESULTS_EVERY = 0.5;

type Phase =
  | { readonly kind: "menu"; readonly showroom: Showroom }
  | { readonly kind: "driving"; readonly session: Session }
  /** Nothing moves, so after `pictures` more the last one stays up and the machine gets a rest. */
  | { readonly kind: "paused"; readonly session: Session; pictures: number }
  /** The rules are done but the cars keep moving. `wait` is null once the results are up. */
  | { readonly kind: "over"; readonly session: Session; wait: number | null };

/** Moves between the menu, driving, the pause screen and the results. */
export class Game {
  private readonly rig = new CameraRig();
  private readonly audio = createAudio();
  private readonly controls = new Controls((action) => this.act(action));
  private readonly resolution = new Resolution();
  private readonly ui;
  private settings = loadSettings();
  private config = loadLastConfig();
  private stage: Stage;
  private phase: Phase;
  private panel: GUI | null = null;
  private pendingPreview = 0;
  /** Game speed. Dips for a moment when something big happens. */
  private tempo = 1;
  private last = performance.now();
  private readonly online: Online;
  /** What the others sent while our own car was still being built. Null when there is no such wait. */
  private early: RaceNews[] | null = null;
  private resultsIn = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    root: HTMLElement,
  ) {
    this.ui = createUi(root, {
      onOnline: () => this.online.open(),
      onStart: (config) => void this.start(config),
      onPreview: (config) => this.preview(config),
      onPause: () => this.pause(),
      onResume: () => this.resume(),
      onRestart: () => this.restart(),
      onQuit: () => this.quit(),
      onSettings: (settings) => this.apply(settings),
      onSound: (sound) => {
        this.audio.unlock();
        this.audio.ui(sound);
      },
    });
    renderer.domElement.style.transition = `opacity ${FADE}ms`;
    this.stage = this.buildStage(this.config);
    this.phase = { kind: "menu", showroom: new Showroom(this.stage, this.config) };
    this.apply(this.settings);
    this.resize();
    addEventListener("resize", () => this.resize());
    renderer.domElement.addEventListener("webglcontextlost", () => {
      this.pause();
      this.ui.setLoading(true, "The graphics card took a break. Reload the page if it stays away");
    });
    renderer.domElement.addEventListener("webglcontextrestored", () => {
      this.ui.setLoading(false);
      this.resize();
    });
    for (const gesture of ["pointerdown", "keydown"] as const) addEventListener(gesture, () => this.audio.unlock(), { capture: true });
    this.online = new Online(this.ui, {
      preview: (config) => this.preview(config),
      race: (ticket, link) => void this.raceTogether(ticket, link),
      news: (news) => this.hear(news),
      stop: () => this.leaveSession(),
      close: () => {
        const config = loadLastConfig();
        this.config = config;
        this.openMenu();
        this.preview(config);
      },
    });
    this.openMenu();
    const invited = Online.invited();
    if (invited) this.online.follow(invited);
    renderer.setAnimationLoop((now: number) => this.frame(now));
  }

  /** For the browser console while developing. */
  get session(): Session | null {
    return this.phase.kind === "menu" ? null : this.phase.session;
  }

  private frame(now: number): void {
    const real = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    const { phase } = this;
    if (phase.kind !== "paused" && this.resolution.watch(real)) this.resize();
    const dt = Math.min(LONGEST_FRAME, real);
    switch (phase.kind) {
      case "menu":
        phase.showroom.draw(dt, this.rig);
        return;
      case "paused":
        if (phase.pictures === 0) return;
        phase.pictures--;
        phase.session.draw(0, "driving");
        return;
      case "driving":
      case "over":
        this.drive(phase, dt);
        return;
      default: {
        const unknown: never = phase;
        throw new Error(`Unknown phase ${String(unknown)}`);
      }
    }
  }

  private drive(phase: Extract<Phase, { kind: "driving" | "over" }>, dt: number): void {
    const { session } = phase;
    const pressed = this.controls.read();
    // Reading the controls can pause or quit.
    if (this.phase !== phase) return;
    const input = phase.kind === "driving" ? pressed : IDLE;
    this.tempo += (1 - this.tempo) * (1 - Math.exp(-dt * 2.4));
    // Everyone in a race between people shares one clock, so it can't slow down for effect.
    const played = session.together ? dt : dt * this.tempo;
    session.advance(played, input);
    session.draw(played, phase.kind === "driving" ? "driving" : phase.wait === null ? "results" : "finish");
    this.audio.update(session.audio(dt));
    if (phase.kind === "driving") {
      this.ui.updateHud(session.hud());
      if (session.together) this.ui.updateTags(session.tags());
      const results = session.results();
      if (!results) return;
      this.panel?.hide();
      this.tempo = 0.35;
      this.phase = { kind: "over", session, wait: FINISH_SHOT[results.kind] };
      return;
    }
    if (phase.wait === null) {
      this.resultsIn -= dt;
      const latest = session.config.mode === "race" && this.resultsIn <= 0 ? session.results() : null;
      if (!latest) return;
      this.resultsIn = RESULTS_EVERY;
      this.ui.updateResults(latest);
      return;
    }
    this.ui.updateHud(session.hud());
    if (session.together) this.ui.updateTags(session.tags());
    phase.wait -= dt;
    const results = session.results();
    if (phase.wait > 0 || !results) return;
    phase.wait = null;
    this.controls.enabled = false;
    this.ui.showResults(results, session.config, session.together ? () => this.backToRoom() : undefined);
  }

  private act(action: Action): void {
    const { phase } = this;
    if (phase.kind === "over" && action === "pause") return this.pause();
    if (phase.kind !== "driving") return;
    // Starting over, other handling and drawing the physics are for driving alone.
    if (phase.session.together && (action === "restart" || action === "debug" || action === "tuning")) return;
    switch (action) {
      case "recover":
        phase.session.rescue();
        return;
      case "restart":
        // Too easy to press by accident with something to lose. The pause menu can still do it.
        if (phase.session.config.mode === "trial" || phase.session.config.mode === "practice") this.restart();
        return;
      case "pause":
        this.pause();
        return;
      case "camera":
        this.rig.next();
        return;
      case "debug":
        phase.session.debug.next();
        return;
      case "tuning":
        this.panel?.show(this.panel._hidden);
        return;
      default: {
        const unknown: never = action;
        throw new Error(`Unknown action ${String(unknown)}`);
      }
    }
  }

  private react(event: GameEvent): void {
    this.audio.event(event);
    switch (event.kind) {
      case "lap":
        this.ui.toast(event.best ? `Best lap ${formatTime(event.time)}` : `Lap ${formatTime(event.time)}`, event.best ? "good" : "plain");
        return;
      case "wrecked":
        if (event.car !== this.session?.player.car) return;
        this.tempo = 0.3;
        this.ui.toast("Wrecked", "bad");
        return;
      case "impact":
        if (event.impact.car === this.session?.player.car && event.impact.strength > 9) this.tempo = Math.min(this.tempo, 0.45);
        return;
      case "pickup":
        this.ui.toast(this.session?.hud().getaway?.deliveries ? "Crew on board" : "Crew on board. Police on the way", "good");
        return;
      case "delivery":
        this.ui.toast(`Delivered ${formatCash(event.cash)}`, "good");
        return;
      case "heat":
        this.ui.toast("More police on the way", "bad");
        return;
      case "busted":
        this.ui.toast("Busted", "bad");
        return;
      case "timeUp":
        this.ui.toast("Out of time", "bad");
        return;
      case "countdown":
      case "finish":
      case "partLost":
      case "splash":
      case "landed":
      case "driftBanked":
        return;
      default: {
        const unknown: never = event;
        throw new Error(`Unknown event ${String(unknown)}`);
      }
    }
  }

  private openMenu(): void {
    this.controls.enabled = false;
    this.ui.showMenu(this.config, this.settings, { bestLap: readBestLaps(), bestCash: readBestCash() });
  }

  private preview(config: SessionConfig): void {
    if (this.phase.kind !== "menu") return;
    this.config = config;
    clearTimeout(this.pendingPreview);
    if (this.stage.fits(config)) {
      this.renderer.domElement.style.opacity = "1";
      if (!this.phase.showroom.shows(config)) this.park(config);
      return;
    }
    this.renderer.domElement.style.opacity = "0";
    this.pendingPreview = window.setTimeout(() => {
      this.park(config);
      this.renderer.domElement.style.opacity = "1";
    }, Math.max(PREVIEW_WAIT, FADE));
  }

  /** Shows the menu's car on the menu's track. */
  private park(config: SessionConfig): void {
    if (this.phase.kind === "menu") this.phase.showroom.dispose();
    this.useStageFor(config);
    this.phase = { kind: "menu", showroom: new Showroom(this.stage, config) };
  }

  private async start(config: SessionConfig): Promise<void> {
    clearTimeout(this.pendingPreview);
    this.config = config;
    this.controls.enabled = false;
    this.ui.setLoading(true);
    // Let the loading screen appear before the work blocks everything.
    await new Promise((done) => setTimeout(done, 60));
    if (this.phase.kind === "menu") this.phase.showroom.dispose();
    try {
      this.useStageFor(config);
      this.beginAlone(config);
    } catch (error) {
      this.phase = { kind: "menu", showroom: new Showroom(this.stage, config) };
      this.openMenu();
      throw error;
    } finally {
      this.renderer.domElement.style.opacity = "1";
      // Without a picture there is nothing to drive in. The message about it stays until the graphics card is back.
      if (this.renderer.getContext().isContextLost()) this.pause();
      else this.ui.setLoading(false);
    }
  }

  private beginAlone(config: SessionConfig): void {
    const tuning = loadTuning(config.car, config.setup);
    const session = this.beginSession(config, rulesFor(config, this.stage.level, tuning));
    this.panel = createPanel(config.car, config.setup, tuning, () => session.sim.retune());
    this.panel.hide();
  }

  /** Builds our side of a race between people and tells the server when it is ready. */
  private async raceTogether(ticket: Ticket, link: RoomLink): Promise<void> {
    clearTimeout(this.pendingPreview);
    this.leaveSession();
    this.early = [];
    this.controls.enabled = false;
    this.ui.setLoading(true);
    await new Promise((done) => setTimeout(done, 60));
    // The connection was lost in the meantime, or another race has begun.
    if (!this.early || this.phase.kind !== "menu") return;
    this.phase.showroom.dispose();
    this.useStageFor(ticket.config);
    this.renderer.domElement.style.opacity = "1";
    this.beginSession(ticket.config, rulesTogether(ticket, this.stage.level, link));
    this.ui.setLoading(true, waitingText(ticket.config.track));
    // Or Esc would open the pause page behind the loading screen.
    this.controls.enabled = false;
    link.send({ kind: "loaded", race: ticket.race });
    const early = this.early;
    this.early = null;
    for (const news of early) this.hear(news);
    if (document.hidden) link.send({ kind: "visible", on: false });
  }

  private hear(news: RaceNews): void {
    if (this.early) {
      this.early.push(news);
      return;
    }
    const together = this.session?.together;
    if (!together) return;
    const left = news.kind === "gone" ? together.driving(news.slot) : null;
    if (left) this.ui.toast(`${left} left the race`, "plain");
    together.hear(news);
    if (news.kind === "go" || news.kind === "over") this.ui.setLoading(false);
    if (news.kind === "go") this.controls.enabled = true;
  }

  private backToRoom(): void {
    const together = this.session?.together;
    if (together) this.online.quitRace(together.ticket.race);
    this.leaveSession();
    this.online.showLobby();
  }

  /** Clears away whatever is being driven. The menu's car takes its place. */
  private leaveSession(): void {
    this.early = null;
    this.ui.setLoading(false);
    const { session } = this;
    if (!session) return;
    this.endSession(session);
    this.panel?.destroy();
    this.panel = null;
    this.controls.enabled = false;
    this.phase = { kind: "menu", showroom: new Showroom(this.stage, session.config) };
  }

  private beginSession(config: SessionConfig, rules: Rules): Session {
    const session = new Session(this.stage, config, rules, this.rig, (event) => this.react(event));
    this.phase = { kind: "driving", session };
    this.panel?.destroy();
    this.panel = null;
    this.tempo = 1;
    this.resolution.again();
    this.resize();
    // Compiles the shaders now, not on the first corner.
    session.draw(0, "driving");
    this.audio.startSession(this.stage.level, config.conditions);
    this.ui.showDriving(config, this.stage.level);
    this.controls.enabled = true;
    this.last = performance.now();
    return session;
  }

  private pause(): void {
    // Nothing left to pause in the finish shot, so go on to the results.
    if (this.phase.kind === "over" && this.phase.wait !== null) this.phase.wait = 0;
    if (this.phase.kind !== "driving") return;
    if (this.phase.session.together) {
      // The others drive on, and so does the clock. Coming back to the window should not need a key press either.
      if (document.hidden) return;
      this.controls.enabled = false;
      this.ui.showPause(true);
      return;
    }
    this.phase = { kind: "paused", session: this.phase.session, pictures: STILL };
    this.controls.enabled = false;
    this.panel?.hide();
    this.audio.setPaused(true);
    this.ui.showPause(false);
  }

  private resume(): void {
    if (this.phase.kind === "driving") this.controls.enabled = true;
    if (this.phase.kind !== "paused") return;
    this.phase = { kind: "driving", session: this.phase.session };
    this.controls.enabled = true;
    this.audio.setPaused(false);
  }

  private restart(): void {
    const { session } = this;
    if (!session || session.together) return;
    this.endSession(session);
    this.beginAlone(session.config);
  }

  private quit(): void {
    if (this.session?.together) return this.backToRoom();
    if (!this.session) return;
    this.leaveSession();
    this.openMenu();
  }

  private endSession(session: Session): void {
    this.audio.setPaused(false);
    this.audio.stopSession();
    session.dispose();
  }

  private apply(settings: Settings): void {
    const sharper = settings.quality !== this.settings.quality;
    this.settings = settings;
    this.audio.setVolume(settings.volume);
    this.rig.setShake(settings.shake);
    if (!sharper) return;
    this.resolution.reset();
    this.stage.setQuality(settings.quality, this.screen());
    this.resize();
  }

  private useStageFor(config: SessionConfig): void {
    if (this.stage.fits(config)) return;
    this.stage.dispose();
    this.stage = this.buildStage(config);
  }

  private buildStage({ track, conditions }: SessionConfig): Stage {
    const stage = new Stage(this.renderer, this.rig.camera, track, conditions, this.settings.quality);
    stage.resize(this.screen());
    return stage;
  }

  private screen(): ScreenSize {
    const ratio = Math.min(devicePixelRatio, PIXEL_RATIO[this.settings.quality]) * this.resolution.scale;
    return { width: innerWidth, height: innerHeight, pixelRatio: ratio };
  }

  private resize(): void {
    const size = this.screen();
    this.rig.camera.aspect = size.width / size.height;
    this.rig.camera.updateProjectionMatrix();
    this.stage.resize(size);
    this.session?.resize(size);
    if (this.phase.kind === "paused") this.phase.pictures = STILL;
  }
}
