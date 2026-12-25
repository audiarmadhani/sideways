import type { AudioFrame, GameEvent } from "../game/contracts";
import type { Car } from "../sim/car";
import type { Level } from "../sim/level";
import { clamp } from "../sim/random";
import type { Impact } from "../sim/simulation";
import type { Conditions } from "../sim/surfaces";
import { Ambience } from "./ambience";
import { EngineVoice } from "./engine";
import { Ear } from "./hearing";
import { HitGate } from "./hitGate";
import type { Mixer } from "./mixer";
import { Rack } from "./rack";
import type { SampleName } from "./samples";
import { SirenVoice } from "./siren";
import { type Struck, struckBy } from "./struck";
import { type GroundNoise, groundNoise, RoadNoise, Squeal } from "./tyres";

const RIVAL_VOICES = 4;
const SIREN_VOICES = 3;
/** Rivals further away than this are never given an engine. */
const EARSHOT = 75;
/** Seconds a voice needs to fall silent before it may become another car. */
const FADE = 0.22;
/** Seconds the whole session gets to fade before its nodes go. */
const FAREWELL = 0.25;

interface Contact {
  readonly gate: HitGate;
  struck: Struck;
  x: number;
  y: number;
  z: number;
}

/** What a hit sounds like, how loud, and what comes along with a hard one. */
const KNOCKS: Record<Struck, { readonly sample: SampleName; readonly level: number }> = {
  car: { sample: "crunch", level: 0.75 },
  concrete: { sample: "concrete", level: 0.8 },
  container: { sample: "container", level: 0.7 },
  tyre: { sample: "tyre", level: 0.65 },
  plastic: { sample: "plastic", level: 0.55 },
  wood: { sample: "wood", level: 0.75 },
  straw: { sample: "straw", level: 0.6 },
};
/** Hits harder than this also fold metal, whatever was hit, m/s. */
const FOLDS_FROM = 3.5;

interface Rival {
  readonly voice: EngineVoice;
  car: Car | null;
  /** Time left before the voice is silent and free. */
  leaving: number;
  speed: number;
  load: number;
}

/** All the sound of one race, chase or practice run. */
export class Session {
  private readonly rack: Rack;
  private readonly out: GainNode;
  private readonly ear = new Ear();
  private readonly engine: EngineVoice;
  private readonly road: RoadNoise;
  private readonly rivals: readonly Rival[];
  private readonly rivalSqueal: Squeal;
  private readonly sirens: readonly SirenVoice[];
  private readonly ambience: Ambience;
  private readonly contacts = new Map<Car, Contact>();
  private readonly nearest: Car[] = [];
  private readonly ground: GroundNoise = { squeal: 0, scrub: 0, gravel: 0, snow: 0, wet: 0, kerb: 0, ice: 0 };
  private player: Car | null = null;

  constructor(private readonly mixer: Mixer, level: Level, private readonly conditions: Conditions) {
    const rack = new Rack(mixer.context);
    this.rack = rack;
    this.out = rack.gain(1, mixer.world);
    this.engine = new EngineVoice(rack, this.out, mixer, true);
    this.road = new RoadNoise(rack, this.out, conditions.weather);
    this.rivals = Array.from({ length: RIVAL_VOICES }, () => ({ voice: new EngineVoice(rack, this.out, mixer, false), car: null, leaving: 0, speed: 0, load: 0 }));
    this.rivalSqueal = new Squeal(rack, this.out);
    this.sirens = Array.from({ length: SIREN_VOICES }, () => new SirenVoice(rack, this.out));
    this.ambience = new Ambience(rack, this.out, mixer, level, conditions);
  }

  update({ dt, camera, player, cars, sirens, throttle }: AudioFrame): void {
    if (dt <= 0) return;
    this.ear.update(player, camera);
    if (this.player !== player) {
      this.player = player;
      this.engine.become(player.spec.body, player.setup.engine);
    }
    this.engine.update({ rpm: player.rpm, gear: player.gear, load: player.reversing ? 0.4 : throttle, gain: 1, pan: 0, cents: 0 }, dt);
    this.playContacts(dt);
    this.road.update(player, this.contacts.get(player)?.gate.scrape ?? 0, dt);
    this.playRivals(cars, player, dt);
    this.playSirens(sirens, dt);
    this.ambience.update(this.ear, dt);
  }

  event(event: GameEvent): void {
    const { mixer } = this;
    switch (event.kind) {
      case "impact":
        return this.touch(event.impact);
      case "countdown":
        return mixer.playUi(event.left > 0 ? "beep" : "go", 0.6);
      case "lap":
        // The finish has a fanfare of its own, and the two clash.
        if (event.last) return;
        mixer.playUi(event.best ? "bestLap" : "lap", 0.5);
        return this.ambience.cheer(event.best ? 1 : 0.6);
      case "finish":
        mixer.playUi("finish", 0.6);
        return this.ambience.cheer(1);
      case "partLost":
        return this.playAt("clatter", event.car, 0.5);
      case "wrecked":
        this.playAt("explosion", event.car, 0.9);
        return this.playAt("clatter", event.car, 0.5);
      case "splash":
        return this.playAt("splash", event.car, 0.7);
      case "landed":
        return this.playAt("landing", event.car, clamp(event.airTime / 0.9, 0.15, 1) * 0.75);
      case "driftBanked":
        mixer.playUi("banked", clamp(0.16 + event.points / 6000, 0.16, 0.4));
        if (this.ambience.crowdNearby > 0.4) this.ambience.cheer(0.5);
        return;
      case "pickup":
        return mixer.playUi("pickup", 0.5);
      case "delivery":
        return mixer.playUi("delivery", 0.55);
      case "heat":
        return mixer.playUi("heat", 0.45);
      case "busted":
      case "timeUp":
        return mixer.playUi("busted", 0.55);
      default: {
        const unknown: never = event;
        throw new Error(`Unknown event ${String(unknown)}`);
      }
    }
  }

  /** Fades out, then lets go of every node. */
  dispose(): void {
    this.out.gain.setTargetAtTime(0, this.mixer.context.currentTime, 0.03);
    setTimeout(() => this.rack.dispose(), FAREWELL * 1000);
  }

  private playAt(name: SampleName, car: Car, gain: number, rate = 0.92 + Math.random() * 0.16): void {
    const heard = this.ear.listen(car.body.translation(), 16);
    this.mixer.play(name, { gain: gain * heard.gain, pan: heard.pan, rate });
  }

  private touch(impact: Impact): void {
    let contact = this.contacts.get(impact.car);
    if (!contact) {
      contact = { gate: new HitGate(), struck: "concrete", x: 0, y: 0, z: 0 };
      this.contacts.set(impact.car, contact);
    }
    contact.gate.add(impact.strength);
    contact.struck = struckBy(impact);
    contact.x = impact.point.x;
    contact.y = impact.point.y;
    contact.z = impact.point.z;
  }

  private playContacts(dt: number): void {
    for (const [car, contact] of this.contacts) {
      const strength = contact.gate.resolve(dt, car.speed);
      if (strength === 0) continue;
      const { gain, pan } = this.ear.listen(contact, 13);
      const loud = clamp(strength / 9, 0.05, 1) ** 0.7 * gain;
      // Big hits sound deeper.
      const rate = clamp(1.18 - strength * 0.03, 0.75, 1.18) * (0.94 + Math.random() * 0.12);
      const { sample, level } = KNOCKS[contact.struck];
      this.mixer.play(sample, { gain: level * loud, pan, rate });
      if (strength > FOLDS_FROM && contact.struck !== "car") this.mixer.play("crunch", { gain: 0.6 * loud, pan, rate });
      if (strength > 7) this.mixer.play("clatter", { gain: 0.25 * loud, pan });
    }
  }

  /** Gives the nearest few rivals an engine. A car that already has one keeps it unless another is clearly nearer. */
  private playRivals(cars: readonly Car[], player: Car, dt: number): void {
    const { nearest, ear } = this;
    nearest.length = 0;
    const rank = (car: Car) => ear.distanceTo(car) * (this.rivals.some((r) => r.car === car) ? 0.8 : 1);
    for (const car of cars) {
      if (car === player || !car.active || ear.distanceTo(car) > EARSHOT) continue;
      const at = nearest.findIndex((other) => rank(car) < rank(other));
      if (at === -1) nearest.push(car);
      else nearest.splice(at, 0, car);
    }
    if (nearest.length > RIVAL_VOICES) nearest.length = RIVAL_VOICES;

    let loudest = 0;
    let loudestPan = 0;
    for (const rival of this.rivals) {
      if (rival.car && !nearest.includes(rival.car)) {
        rival.car = null;
        rival.leaving = FADE;
        rival.voice.mute();
      }
      if (!rival.car) {
        rival.leaving -= dt;
        const next = rival.leaving <= 0 ? nearest.find((car) => !this.rivals.some((r) => r.car === car)) : undefined;
        if (!next) continue;
        rival.car = next;
        rival.speed = next.speed;
        rival.voice.become(next.spec.body, next.setup.engine);
      }
      const { car } = rival;
      // Nobody tells us their throttle, but gaining speed or spinning the wheels gives it away.
      const gaining = (car.speed - rival.speed) / dt;
      rival.speed = car.speed;
      rival.load += (clamp(0.35 + gaining / 9 + (car.braking ? -0.5 : 0), 0, 1) - rival.load) * (1 - Math.exp(-dt * 7));
      const heard = ear.listen(car.body.translation(), 11, car.body.linvel());
      rival.voice.update({ rpm: car.rpm, gear: car.gear, load: rival.load, gain: heard.gain * 0.62, pan: heard.pan, cents: heard.cents }, dt);
      const squeal = clamp(groundNoise(car.wheels, car.speed, this.conditions.weather, this.ground).squeal, 0, 1) * heard.gain;
      if (squeal > loudest) {
        loudest = squeal;
        loudestPan = heard.pan;
      }
    }
    this.rivalSqueal.update(loudest, 0.24, loudestPan, dt);
  }

  private playSirens(sirens: readonly Car[], dt: number): void {
    const { nearest, ear } = this;
    nearest.length = 0;
    for (const car of sirens) if (car.active) nearest.push(car);
    nearest.sort((a, b) => ear.distanceTo(a) - ear.distanceTo(b));
    for (let i = 0; i < this.sirens.length; i++) {
      const car = nearest[i];
      if (car) this.sirens[i]?.update(ear.listen(car.body.translation(), 26, car.body.linvel()), dt);
      else this.sirens[i]?.mute();
    }
  }
}
