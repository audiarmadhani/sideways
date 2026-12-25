/**
 * Renders sound offline and measures it, because levels and spectra can be checked without ears.
 * ?audio=mix (a race on &track= &weather= &cars=), ?audio=engines, ?audio=layers, ?audio=hits, ?audio=leaks
 */
import RAPIER from "@dimforge/rapier3d-compat";
import { PerspectiveCamera, Vector3 } from "three";
import { createAudio } from "../src/audio";
import { Ambience } from "../src/audio/ambience";
import { EngineVoice } from "../src/audio/engine";
import { basePitch, ENGINES } from "../src/audio/engineProfiles";
import { Ear } from "../src/audio/hearing";
import { Mixer } from "../src/audio/mixer";
import { Rack } from "../src/audio/rack";
import type { SampleName } from "../src/audio/samples";
import { SirenVoice } from "../src/audio/siren";
import { RoadNoise } from "../src/audio/tyres";
import type { GameAudio } from "../src/game/contracts";
import type { Wheel } from "../src/sim/car";
import { BODY_STYLES, CAR_SPECS, carSpec } from "../src/sim/carSpecs";
import { playground } from "../src/sim/level";
import { Simulation, STEP } from "../src/sim/simulation";
import { type SurfaceName, TIMES, type Weather, WEATHERS } from "../src/sim/surfaces";
import { trackLevel } from "../src/sim/track/trackLevel";
import { TRACKS } from "../src/sim/track/tracks";
import { drifter } from "./drifter";

const RATE = 44100;
const FRAME = 768 / RATE; // six blocks of 128 samples, about 57 frames a second

/** Runs `each` once per frame of an offline render. */
async function render(seconds: number, setUp: (context: OfflineAudioContext) => (dt: number, time: number) => void): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(2, Math.round(seconds * RATE), RATE);
  const each = setUp(context);
  const next = (time: number) => {
    if (time >= seconds) return;
    void context.suspend(time).then(() => {
      each(FRAME, time);
      next(time + FRAME);
      void context.resume();
    });
  };
  each(FRAME, 0);
  next(FRAME);
  return context.startRendering();
}

const db = (v: number) => (20 * Math.log10(Math.max(v, 1e-6))).toFixed(1);
const BANDS = [[20, 120], [120, 400], [400, 1000], [1000, 2500], [2500, 5000], [5000, 16000]] as const;
const SIZE = 2048;

function spectrum(data: Float32Array, start: number): Float32Array {
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  for (let i = 0; i < SIZE; i++) re[i] = (data[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j] ?? 0, re[i] ?? 0];
  }
  for (let len = 2; len <= SIZE; len <<= 1) {
    for (let i = 0; i < SIZE; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const a = (-2 * Math.PI * k) / len;
        const p = i + k, q = p + len / 2;
        const xr = (re[q] ?? 0) * Math.cos(a) - (im[q] ?? 0) * Math.sin(a);
        const xi = (re[q] ?? 0) * Math.sin(a) + (im[q] ?? 0) * Math.cos(a);
        re[q] = (re[p] ?? 0) - xr;
        im[q] = (im[p] ?? 0) - xi;
        re[p] = (re[p] ?? 0) + xr;
        im[p] = (im[p] ?? 0) + xi;
      }
    }
  }
  return Float32Array.from({ length: SIZE / 2 }, (_, i) => Math.hypot(re[i] ?? 0, im[i] ?? 0));
}

function mono(buffer: AudioBuffer): Float32Array {
  const l = buffer.getChannelData(0);
  const r = buffer.getChannelData(1);
  return l.map((v, i) => (v + (r[i] ?? 0)) / 2);
}

function measure(name: string, buffer: AudioBuffer, from = 0, to = buffer.duration): Float32Array {
  const data = mono(buffer).slice(from * RATE, to * RATE);
  let peak = 0, power = 0, step = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i] ?? 0;
    peak = Math.max(peak, Math.abs(v));
    power += v * v;
    if (i > 0) step = Math.max(step, Math.abs(v - (data[i - 1] ?? 0)));
  }
  const sums = BANDS.map(() => 0);
  for (let s = 0; s + SIZE < data.length; s += SIZE) {
    const spec = spectrum(data, s);
    BANDS.forEach(([lo, hi], b) => {
      for (let i = Math.ceil((lo * SIZE) / RATE); i < (hi * SIZE) / RATE; i++) sums[b] = (sums[b] ?? 0) + (spec[i] ?? 0) ** 2;
    });
  }
  const total = sums.reduce((a, b) => a + b, 0) || 1;
  console.log(`${name.padEnd(22)} peak ${db(peak)} rms ${db(Math.sqrt(power / data.length))} step ${step.toFixed(2)} bands% ${sums.map((v) => ((100 * v) / total).toFixed(0)).join("/")}`);
  return data;
}

/** Time to the right, pitch upwards on a log scale from 30 Hz to 12 kHz. */
function draw(title: string, data: Float32Array, line?: (t: number) => number): void {
  const w = 700, h = 260;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) return;
  const image = g.createImageData(w, h);
  const yOf = (hz: number) => h - (h * Math.log(hz / 30)) / Math.log(400);
  for (let x = 0; x < w; x++) {
    const spec = spectrum(data, Math.floor((x / w) * Math.max(0, data.length - SIZE)));
    for (let y = 0; y < h; y++) {
      const hz = 30 * 400 ** ((h - y) / h);
      const level = 20 * Math.log10((spec[Math.round((hz * SIZE) / RATE)] ?? 0) / SIZE + 1e-7);
      const k = Math.min(1, Math.max(0, (level + 95) / 70));
      image.data.set([255 * Math.min(1, k * 1.8), 255 * k * k, 255 * Math.max(0, 0.45 - Math.abs(k - 0.35)), 255], (y * w + x) * 4);
    }
  }
  g.putImageData(image, 0, 0);
  g.fillStyle = "#fff";
  g.fillText(title, 8, 14);
  for (const hz of [100, 1000, 2500, 5000]) g.fillText(`${hz}`, w - 30, yOf(hz));
  if (line) {
    g.strokeStyle = "#0f0";
    g.beginPath();
    for (let x = 0; x < w; x++) g.lineTo(x, yOf(Math.max(30, line(((x / w) * data.length) / RATE))) - 6);
    g.stroke();
  }
  canvas.style.margin = "3px";
  document.body.append(canvas);
}

export async function runSoundChecks(query: URLSearchParams): Promise<void> {
  await RAPIER.init();
  switch (query.get("audio")) {
    case "engines":
      await engines();
      break;
    case "layers":
      await layers();
      break;
    case "hits":
      await hits();
      break;
    case "leaks":
      await leaks();
      break;
    default:
      await mix(query);
  }
  document.title = "ready";
}

/** Each engine on its own: through the revs, a gear change, lifted off, idle. */
async function engines(): Promise<void> {
  const revs = (t: number) => (t < 2.5 ? 0.14 + (0.8 * t) / 2.5 : t < 4 ? 0.62 + (0.3 * (t - 2.5)) / 1.5 : t < 5.5 ? 0.92 - (0.7 * (t - 4)) / 1.5 : 0.14);
  for (const style of BODY_STYLES) {
    const buffer = await render(7, (context) => {
      const mixer = new Mixer(context);
      const rack = new Rack(context);
      mixer.setVolume(1);
      const voice = new EngineVoice(rack, mixer.world, mixer, true);
      voice.become(style, "stock");
      return (dt, t) => {
        mixer.keepAlive();
        voice.update({ rpm: revs(t), gear: t < 2.5 ? 1 : 2, load: t < 4 ? 1 : 0, gain: 1, pan: 0, cents: 0 }, dt);
      };
    });
    const profile = ENGINES[style];
    const main = [2, 3, 4, 6, 8].reduce((best, n) => (profile.orders(n) > profile.orders(best) ? n : best), 2);
    const data = measure(style, buffer);
    measure(`${style} pulling`, buffer, 1.5, 4);
    measure(`${style} coasting`, buffer, 4.2, 5.4);
    measure(`${style} idle`, buffer, 6, 7);
    // Is there really a peak where the crank says there should be one?
    const checks = [1.2, 2.2, 3.5].map((t) => {
      const spec = spectrum(data, Math.round(t * RATE));
      const want = basePitch(profile, revs(t + SIZE / 2 / RATE)) * main;
      const at = (want * SIZE) / RATE;
      const near = Math.max(...[-2, -1, 0, 1, 2].map((d) => spec[Math.round(at) + d] ?? 0));
      const around = [...spec.slice(Math.floor(at * 0.6), Math.ceil(at * 1.45))].sort((a, b) => a - b);
      return `${want.toFixed(0)}Hz ${(near / (around[Math.floor(around.length / 2)] ?? 1)).toFixed(1)}x`;
    });
    console.log(`   firing pitch stands out by: ${checks.join(", ")}`);
    draw(style, data, (t) => basePitch(profile, revs(t)) * main);
  }
}

/** Every steady layer on its own, at its loudest in normal driving. */
async function layers(): Promise<void> {
  const wheel = (surface: SurfaceName, slide: number): Wheel => ({
    mount: new Vector3(), front: false, spin: 0, angle: 0, steer: 0, compression: 0.1, grounded: true, surface, contact: new Vector3(), normal: new Vector3(0, 1, 0), load: 3700, slide,
    suspensionForce: new Vector3(), tyreForce: new Vector3(),
  });
  const ground: readonly [string, SurfaceName, number, number, Weather, number][] = [
    ["rolling at 15 m/s", "asphalt", 0, 15, "clear", 0], ["rolling at 45 m/s", "asphalt", 0, 45, "clear", 0], ["small slide", "asphalt", 6, 18, "clear", 0], ["full drift", "asphalt", 14, 18, "clear", 0],
    ["kerb", "kerb", 0, 22, "clear", 0], ["dirt rolling", "dirt", 1, 22, "clear", 0], ["dirt drift", "dirt", 12, 18, "clear", 0], ["snow rolling", "packedSnow", 1, 22, "clear", 0], ["snow drift", "packedSnow", 12, 18, "clear", 0],
    ["rain rolling", "asphalt", 1, 22, "rain", 0], ["rain drift", "asphalt", 12, 18, "rain", 0], ["ice", "ice", 10, 18, "clear", 0], ["scrape", "asphalt", 0, 18, "clear", 1],
  ];
  for (const [name, surface, slide, speed, weather, scraping] of ground) {
    const buffer = await render(2.5, (context) => {
      const mixer = new Mixer(context);
      mixer.setVolume(1);
      const road = new RoadNoise(new Rack(context), mixer.world, weather);
      const car = { speed, airTime: 0, wheels: [wheel(surface, slide), wheel(surface, slide), wheel(surface, slide), wheel(surface, slide)] as const };
      return (dt) => {
        mixer.keepAlive();
        road.update(car, scraping, dt);
      };
    });
    const data = measure(name, buffer, 0.5);
    if (slide > 5 || scraping > 0 || name === "kerb") draw(name, data);
  }
  for (const distance of [5, 25, 70]) {
    const buffer = await render(5, (context) => {
      const mixer = new Mixer(context);
      mixer.setVolume(1);
      const siren = new SirenVoice(new Rack(context), mixer.world);
      return (dt) => {
        mixer.keepAlive();
        siren.update({ distance, gain: 1 / (1 + (distance / 26) ** 1.7), pan: 0, cents: 0 }, dt);
      };
    });
    draw(`siren at ${distance} m`, measure(`siren at ${distance} m`, buffer, 0.5));
  }
  for (const def of TRACKS) {
    for (const weather of ["clear", "rain", "snow"] as const) {
      const level = trackLevel(def);
      const buffer = await render(12, (context) => {
        const mixer = new Mixer(context);
        mixer.setVolume(1);
        const place = new Ambience(new Rack(context), mixer.world, mixer, level, { weather, time: "day" });
        const sim = new Simulation(level, [{ spec: carSpec("pocket"), pose: { position: new Vector3(0, 40, 0), heading: 0 } }]);
        const ear = new Ear();
        ear.update(sim.player, new PerspectiveCamera());
        return (dt) => {
          mixer.keepAlive();
          place.update(ear, dt);
        };
      });
      measure(`${def.id} ${weather}`, buffer, 2);
    }
  }
}

/** Single sounds at the level the game plays a hard hit. */
async function hits(): Promise<void> {
  const names: readonly [SampleName, number][] = [
    ["crunch", 0.75], ["concrete", 0.8], ["container", 0.7], ["tyre", 0.65], ["plastic", 0.55], ["wood", 0.75], ["straw", 0.6], ["clatter", 0.5], ["landing", 0.6], ["explosion", 0.9],
    ["splash", 0.7], ["blowOff", 0.17], ["pop", 0.2], ["shift", 0.16], ["cheer", 0.3], ["gull", 0.05], ["horn", 0.06],
  ];
  const ui: readonly [SampleName, number][] = [["beep", 0.6], ["go", 0.6], ["lap", 0.5], ["bestLap", 0.5], ["finish", 0.6], ["banked", 0.3], ["pickup", 0.5], ["delivery", 0.55], ["heat", 0.45], ["busted", 0.55], ["move", 0.13], ["select", 0.3], ["back", 0.26]];
  for (const [group, list] of [["world", names], ["ui", ui]] as const) {
    for (const [name, gain] of list) {
      const buffer = await render(1.5, (context) => {
        const mixer = new Mixer(context);
        mixer.setVolume(1);
        return (_dt, t) => {
          mixer.keepAlive();
          if (Math.abs(t - FRAME * 12) > FRAME / 2) return;
          if (group === "world") mixer.play(name, { gain });
          else mixer.playUi(name, gain);
        };
      });
      const data = measure(name, buffer);
      if (["crunch", "container", "tyre", "wood", "splash", "blowOff", "gull", "cheer"].includes(name)) draw(name, data);
    }
  }
}

function race(query: URLSearchParams, audio: GameAudio) {
  const def = TRACKS.find((t) => t.id === query.get("track"));
  const level = def ? trackLevel(def) : playground();
  const conditions = { weather: WEATHERS.find((w) => w === query.get("weather")) ?? "clear", time: TIMES.find((t) => t === query.get("time")) ?? "day" } as const;
  const count = Number(query.get("cars") ?? 6);
  const first = CAR_SPECS.find((s) => s.id === query.get("car")) ?? carSpec("pocket");
  const sim = new Simulation(
    level,
    Array.from({ length: count }, (_, i) => ({ spec: i === 0 ? first : (CAR_SPECS[i % CAR_SPECS.length] ?? first), ...(level.track ? { pose: level.track.gridSlot(i) } : {}) })),
    conditions,
  );
  const drive = drifter(sim);
  const camera = new PerspectiveCamera();
  audio.startSession(level, conditions);
  const sirens = Number(query.get("sirens") ?? 0);
  let owed = 0;
  return {
    sim,
    frame(dt: number) {
      let throttle = 0;
      for (owed += dt; owed >= STEP; owed -= STEP) {
        const inputs = drive();
        throttle = inputs[0]?.throttle ?? 0;
        sim.step(inputs);
        for (const impact of sim.impacts) audio.event({ kind: "impact", impact });
      }
      const at = new Vector3().copy(sim.player.body.translation());
      camera.position.copy(at).add(new Vector3(0, 40, 25));
      camera.lookAt(at);
      camera.updateMatrixWorld();
      audio.update({ dt, camera, player: sim.player, cars: sim.cars, sirens: sim.cars.slice(1, 1 + sirens), throttle });
    },
  };
}

/** The whole game, as the player would hear it. */
async function mix(query: URLSearchParams): Promise<void> {
  const seconds = Number(query.get("seconds") ?? 20);
  const notes: string[] = [];
  const buffer = await render(seconds, (context) => {
    const audio = createAudio(() => context);
    audio.setVolume(1);
    audio.unlock();
    const run = race(query, audio);
    return (dt, t) => {
      run.frame(dt);
      if (query.has("events") && Math.abs(t - 6) < dt / 2) audio.event({ kind: "lap", time: 60, best: true, last: false });
      if (query.has("events") && Math.abs(t - 9) < dt / 2) audio.setPaused(true);
      if (query.has("events") && Math.abs(t - 11) < dt / 2) audio.setPaused(false);
      if (Math.floor(t * 2) !== Math.floor((t - dt) * 2)) {
        const { rpm, gear, speed, wheels } = run.sim.player;
        notes.push(`${t.toFixed(1)}s rpm ${rpm.toFixed(2)} gear ${gear} speed ${speed.toFixed(0)} slide ${Math.max(...wheels.map((w) => w.slide)).toFixed(0)}`);
      }
    };
  });
  const data = measure("whole", buffer);
  for (let t = 0; t < seconds; t += 2) measure(`  ${t}-${t + 2}s`, buffer, t, t + 2);
  if (query.has("events")) measure("  while paused", buffer, 9.5, 10.9);
  draw(`${query.get("track") ?? "testpad"} ${query.get("weather") ?? ""}`, data);
  if (query.has("notes")) console.log(notes.join("\n"));
}

/** Starts and stops many sessions on a live context and counts what is left running. */
async function leaks(): Promise<void> {
  let running = 0, made = 0;
  const { start } = AudioScheduledSourceNode.prototype;
  AudioScheduledSourceNode.prototype.start = function (this: AudioScheduledSourceNode, ...args) {
    running++;
    made++;
    this.addEventListener("ended", () => running--);
    start.apply(this, args);
  };
  const bufferStart = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args) {
    running++;
    made++;
    this.addEventListener("ended", () => running--);
    bufferStart.apply(this, args);
  };
  const audio = createAudio();
  audio.unlock();
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  for (let i = 0; i < 12; i++) {
    const run = race(new URLSearchParams("track=docks&cars=4&sirens=2"), audio);
    for (let k = 0; k < 10; k++) {
      run.frame(1 / 60);
      await wait(16);
    }
    console.log(`session ${i}: ${running} sources running`);
  }
  audio.stopSession();
  await wait(1500);
  console.log(`after stopping: ${running} running of ${made} ever made`);
}
