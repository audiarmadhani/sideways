import { type PerspectiveCamera, Scene, type WebGLRenderer } from "three";
import { createScenery } from "../render/scenery";
import { createPipeline, createWorldView, type Pipeline } from "../render/world";
import { type Level, playground } from "../sim/level";
import type { Conditions } from "../sim/surfaces";
import { trackLevel } from "../sim/track/trackLevel";
import { trackDef } from "../sim/track/tracks";
import type { SessionConfig, Settings, View, ViewFrame } from "./contracts";

export interface ScreenSize {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}

/** Tracks take a while to build and never change, so each is built once. */
const levels = new Map<SessionConfig["track"], Level>();

function levelFor(track: SessionConfig["track"]): Level {
  let level = levels.get(track);
  if (!level) {
    level = track === "testpad" ? playground() : trackLevel(trackDef(track));
    levels.set(track, level);
  }
  return level;
}

/** A track in one kind of weather, ready to be drawn. The menu and the races on it share it. */
export class Stage {
  readonly scene = new Scene();
  readonly level: Level;
  private readonly views: readonly View[];
  private pipeline: Pipeline;
  private time = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly camera: PerspectiveCamera,
    readonly track: SessionConfig["track"],
    readonly conditions: Conditions,
    quality: Settings["quality"],
  ) {
    this.level = levelFor(track);
    this.views = [createWorldView(this.scene, renderer, this.level, conditions), createScenery(this.scene, this.level, conditions)];
    this.pipeline = createPipeline(renderer, this.scene, camera, conditions, quality);
  }

  /** Whether this is already the right place for a session. */
  fits({ track, conditions }: SessionConfig): boolean {
    return track === this.track && conditions.weather === this.conditions.weather && conditions.time === this.conditions.time;
  }

  setQuality(quality: Settings["quality"], size: ScreenSize): void {
    this.pipeline.dispose();
    this.pipeline = createPipeline(this.renderer, this.scene, this.camera, this.conditions, quality);
    this.resize(size);
  }

  resize({ width, height, pixelRatio }: ScreenSize): void {
    this.pipeline.setSize(width, height, pixelRatio);
  }

  /** Call when things have been added to the scene, before they are first drawn. */
  prepare(): void {
    this.pipeline.prepare();
  }

  draw(frame: Omit<ViewFrame, "time">): void {
    this.time += frame.dt;
    for (const view of this.views) view.update({ ...frame, time: this.time });
    this.pipeline.render(frame.dt);
  }

  dispose(): void {
    for (const view of this.views) view.dispose();
    this.pipeline.dispose();
  }
}
