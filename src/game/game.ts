import type GUI from "lil-gui";
import type { WebGLRenderer } from "three";
import { createAudio } from "../audio";
import { CameraRig } from "../render/camera";
import { IDLE } from "../sim/car";
import { readBestCash } from "../sim/getaway";
import { readBestLaps } from "../sim/race";
import { createUi, loadLastConfig, loadSettings } from "../ui";
import { formatCash, formatTime } from "../ui/format";
import { type Action, Controls } from "../ui/input";
import { createPanel, loadTuning } from "../ui/panel";
import type { GameEvent, SessionConfig, Settings } from "./contracts";
import { Resolution } from "./resolution";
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

type Phase =
  | { readonly kind: "menu"; readonly showroom: Showroom }
  | { readonly kind: "driving"; readonly session: Session }
  | { readonly kind: "paused"; readonly session: Session }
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

  constructor(
    private readonly renderer: WebGLRenderer,
    root: HTMLElement,
  ) {
    this.ui = createUi(root, {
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
    for (const gesture of ["pointerdown", "keydown"] as const) addEventListener(gesture, () => this.audio.unlock(), { capture: true });
    this.openMenu();
    renderer.setAnimationLoop((now: number) => this.frame(now));
  }

  /** For the browser console while developing. */
  get session(): Session | null {
    return this.phase.kind === "menu" ? null : this.phase.session;
  }

  private frame(now: number): void {
    const real = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    if (this.resolution.watch(real)) this.resize();
    const dt = Math.min(LONGEST_FRAME, real);
    const { phase } = this;
    switch (phase.kind) {
      case "menu":
        phase.showroom.draw(dt, this.rig);
        return;
      case "paused":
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
    const input = phase.kind === "driving" ? this.controls.read() : IDLE;
    // Reading the controls can pause or quit.
    if (this.phase !== phase) return;
    this.tempo += (1 - this.tempo) * (1 - Math.exp(-dt * 2.4));
    const played = dt * this.tempo;
    session.advance(played, input);
    session.draw(played, phase.kind === "driving" ? "driving" : phase.wait === null ? "results" : "finish");
    this.audio.update(session.audio(dt, input));
    if (phase.kind === "driving") {
      this.ui.updateHud(session.hud());
      const results = session.results();
      if (!results) return;
      this.controls.enabled = false;
      this.panel?.hide();
      this.tempo = 0.35;
      this.phase = { kind: "over", session, wait: FINISH_SHOT[results.kind] };
      return;
    }
    if (phase.wait === null) return;
    this.ui.updateHud(session.hud());
    phase.wait -= dt;
    const results = session.results();
    if (phase.wait > 0 || !results) return;
    phase.wait = null;
    this.ui.showResults(results, session.config);
  }

  private act(action: Action): void {
    const { phase } = this;
    if (phase.kind !== "driving") return;
    switch (action) {
      case "recover":
        phase.session.rescue();
        return;
      case "restart":
        this.restart();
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
        this.ui.toast(this.session?.hud().getaway?.police ? "Crew on board" : "Crew on board. Police on the way", "good");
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
      this.beginSession(config);
    } catch (error) {
      this.phase = { kind: "menu", showroom: new Showroom(this.stage, config) };
      this.openMenu();
      throw error;
    } finally {
      this.renderer.domElement.style.opacity = "1";
      this.ui.setLoading(false);
    }
  }

  private beginSession(config: SessionConfig): void {
    const tuning = loadTuning(config.car, config.setup);
    const session = new Session(this.stage, config, tuning, this.rig, (event) => this.react(event));
    this.phase = { kind: "driving", session };
    this.panel?.destroy();
    this.panel = createPanel(config.car, config.setup, tuning, () => session.sim.retune());
    this.panel.hide();
    this.tempo = 1;
    this.resolution.again();
    this.resize();
    // Compiles the shaders now, not on the first corner.
    session.draw(0, "driving");
    this.audio.startSession(this.stage.level, config.conditions);
    this.ui.showDriving(config, this.stage.level);
    this.controls.enabled = true;
    this.last = performance.now();
  }

  private pause(): void {
    if (this.phase.kind !== "driving") return;
    this.phase = { kind: "paused", session: this.phase.session };
    this.controls.enabled = false;
    this.panel?.hide();
    this.audio.setPaused(true);
    this.ui.showPause();
  }

  private resume(): void {
    if (this.phase.kind !== "paused") return;
    this.phase = { kind: "driving", session: this.phase.session };
    this.controls.enabled = true;
    this.audio.setPaused(false);
  }

  private restart(): void {
    const { session } = this;
    if (!session) return;
    this.endSession(session);
    this.beginSession(session.config);
  }

  private quit(): void {
    const { session } = this;
    if (!session) return;
    this.endSession(session);
    this.panel?.destroy();
    this.panel = null;
    this.phase = { kind: "menu", showroom: new Showroom(this.stage, this.config) };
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
  }
}
