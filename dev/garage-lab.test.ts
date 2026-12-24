/**
 * What every part does to a car, measured. Not part of `npm test`.
 *   LAB="cars=pocket,sabre tracks=coral,timber weather=clear parts=tyres,aero" npx vitest run --dir dev garage-lab --testTimeout 7200000
 */
import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { beforeAll, test } from "vitest";
import { CAR_SPECS, type CarSpec } from "../src/sim/carSpecs";
import { type CarInput, IDLE } from "../src/sim/car";
import { type Level, playground } from "../src/sim/level";
import { type CarSetup, PART_KINDS, PARTS, STOCK } from "../src/sim/parts";
import { Simulation, STEP } from "../src/sim/simulation";
import { WEATHERS } from "../src/sim/surfaces";
import { trackLevel } from "../src/sim/track/trackLevel";
import { TRACKS } from "../src/sim/track/tracks";
import { soloDrives } from "./ai-lab";

const wanted = new Map((process.env.LAB ?? "").split(" ").map((part) => part.split("=") as [string, string | undefined]));
const pick = (key: string, usual: string) => (wanted.get(key) ?? usual).split(",");
const cars = CAR_SPECS.filter((s) => pick("cars", "pocket").includes(s.id));
const tracks = TRACKS.filter((t) => pick("tracks", "coral").includes(t.id));
const weathers = WEATHERS.filter((w) => pick("weather", "clear").includes(w));
const FULL: CarSetup = { engine: "race", drivetrain: "stock", tyres: "slick", suspension: "race", brakes: "race", aero: "wild", weight: "race" };
/** Every part alone on a stock car, then everything at once. */
const setups: readonly (readonly [string, CarSetup])[] = [
  ["stock", STOCK],
  ...PART_KINDS.filter((kind) => pick("parts", PART_KINDS.join()).includes(kind)).flatMap((kind) => PARTS[kind].slice(1).map((p) => [`${kind} ${p.id}`, { ...STOCK, [kind]: p.id }] as const)),
  ["everything", FULL],
];

const OPEN: Level = {
  ...playground(), props: [],
  pieces: [{ kind: "box", center: new Vector3(0, -1, 0), half: new Vector3(4000, 1, 4000), surface: "asphalt", paint: "asphalt" }],
  spawn: { position: new Vector3(0, 0.75, 0), heading: 0 },
};

function bench(spec: CarSpec, setup: CarSetup): string {
  const start = () => {
    const sim = new Simulation(OPEN, [{ spec, setup }]);
    for (let i = 0; i < 0.7 / STEP; i++) sim.step([IDLE]);
    return sim;
  };
  const sim = start();
  const car = sim.player;
  const until = (done: () => boolean, input: CarInput, most = 25) => {
    let t = 0;
    for (; t < most && !done(); t += STEP) sim.step([input]);
    return t;
  };
  const flat = { ...IDLE, throttle: 1 };
  const sprint = until(() => car.speed > 100 / 3.6, flat);
  const longer = sprint + until(() => car.speed > 160 / 3.6, flat);
  until(() => false, flat, 12);
  const top = car.speed * 3.6;
  until(() => car.speed < 100 / 3.6, { ...IDLE, brake: 1 });
  const from = car.body.translation().z;
  until(() => car.speed < 1, { ...IDLE, brake: 1 });
  const braking = Math.abs(car.body.translation().z - from);
  sim.dispose();

  // Steady cornering at 90 km/h: the most sideways pull held for a while.
  const pad = start();
  let best = 0;
  for (const steer of [0.3, 0.45, 0.6, 0.8]) {
    pad.player.place(new Vector3(0, 0.6, 0), 0);
    pad.player.body.setLinvel({ x: 0, y: 0, z: -25 }, true);
    let turned = 0;
    for (let i = 0; i < 3 / STEP; i++) {
      pad.step([{ ...IDLE, throttle: pad.player.speed < 25 ? 0.6 : 0, steer }]);
      if (i > 1 / STEP) turned += (Math.abs(pad.player.body.angvel().y) * pad.player.speed * STEP) / 2;
    }
    best = Math.max(best, turned / 9.81);
  }
  // Full lock and full throttle: how far it goes sideways.
  pad.player.place(new Vector3(0, 0.6, 0), 0);
  pad.player.body.setLinvel({ x: 0, y: 0, z: -22 }, true);
  let slide = 0;
  for (let i = 0; i < 4 / STEP; i++) {
    pad.step([{ ...flat, steer: 1 }]);
    if (i > 3 / STEP) slide += (Math.abs(pad.player.driftAngle) * STEP * 180) / Math.PI;
  }
  // Dropped from 2.5 m at speed: how long until all four wheels are down for good and the body stops bobbing.
  pad.player.place(new Vector3(0, 3, 0), 0);
  pad.player.body.setLinvel({ x: 0, y: 0, z: -22 }, true);
  let settled = 0, hit = 0;
  for (let i = 0; i < 3 / STEP; i++) {
    pad.step([IDLE]);
    if (Math.abs(pad.player.body.linvel().y) > 0.25 || pad.player.wheels.some((w) => !w.grounded)) settled = i * STEP;
    for (const impact of pad.impacts) hit += impact.strength;
  }
  pad.dispose();
  return `${sprint.toFixed(2)}s ${longer.toFixed(2)}s  top ${top.toFixed(0)}  brake ${braking.toFixed(1)}m  pad ${best.toFixed(2)}g  slide ${slide.toFixed(0)}deg  landing ${settled.toFixed(2)}s belly ${hit.toFixed(1)}`;
}

beforeAll(() => RAPIER.init());

test.each(cars.map((c) => [c.id, c] as const))("%s on the bench", (id, spec) => {
  const rows = setups.map(([name, setup]) => `${name.padEnd(20)} ${bench(spec, setup)}`);
  console.log(`${id}: 0-100, 0-160, top speed, 100-0, skid pad\n${rows.join("\n")}`);
});

for (const def of tracks) for (const weather of weathers) test.each(cars.map((c) => [c.id, c] as const))(`%s laps ${def.id} ${weather}`, (id, spec) => {
  const drives = soloDrives(trackLevel(def), setups.map(([, setup]) => ({ spec, setup })), weather, "expert", 2);
  const rows = drives.map((d, i) => `${(setups[i]?.[0] ?? "").padEnd(20)} ${d.laps.map((t) => t.toFixed(1)).join(" ")}  knocks ${d.knocks.toFixed(0)} rescues ${d.rescues}`);
  console.log(`${id} on ${def.id}, ${weather}\n${rows.join("\n")}`);
});
