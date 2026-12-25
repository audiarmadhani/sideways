import RAPIER from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3 } from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { CameraRig } from "../src/render/camera";
import { driveTowards } from "../src/sim/ai/steering";
import { carSpec } from "../src/sim/carSpecs";
import { playground } from "../src/sim/level";
import { Simulation, STEP } from "../src/sim/simulation";

interface Moment {
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly velocity: Vector3;
}
/** Laps of the open test pad: flat out on the straights, hard round the ends. */
const LAP = [[18, 70], [18, -20], [8, -55], [-12, -40], [-12, 60], [5, 105]] as const;
/** 45 seconds of driving, one entry per physics step. */
let drive: readonly Moment[] = [];

beforeAll(async () => {
  await RAPIER.init();
  const sim = new Simulation(playground(), [{ spec: carSpec("pocket") }]);
  const target = new Vector3();
  let next = 0;
  drive = Array.from({ length: 45 / STEP }, () => {
    const { body } = sim.player;
    const [x, z] = LAP[next % LAP.length] ?? LAP[0];
    target.set(x, 0, z);
    const left = Math.hypot(x - body.translation().x, z - body.translation().z);
    if (left < 9) next++;
    sim.step([driveTowards(sim.player, target, Math.min(32, 11 + left * 0.45))]);
    return {
      position: new Vector3().copy(body.translation()),
      rotation: new Quaternion().copy(body.rotation()),
      velocity: new Vector3().copy(body.linvel()),
    };
  });
  expect(next).toBeGreaterThan(LAP.length);
}, 60000);

/** Plays the drive back at the given frame lengths, the way the game does: between two physics steps. */
function film(rig: CameraRig, frames: () => number, each: (car: Vector3, dt: number, time: number) => void, before?: (time: number) => void): void {
  const first = drive[0];
  if (!first) throw new Error("Nothing was recorded");
  const forward = new Vector3();
  rig.camera.aspect = 16 / 9;
  rig.camera.updateProjectionMatrix();
  rig.snap(first.position, forward.set(0, 0, -1).applyQuaternion(first.rotation));
  const position = new Vector3();
  const rotation = new Quaternion();
  let time = 0;
  for (;;) {
    const dt = frames();
    time += dt;
    const at = time / STEP;
    const a = drive[Math.floor(at)];
    const b = drive[Math.floor(at) + 1];
    if (!a || !b) return;
    position.lerpVectors(a.position, b.position, at % 1);
    rotation.slerpQuaternions(a.rotation, b.rotation, at % 1);
    before?.(time);
    rig.update(position, b.velocity, forward.set(0, 0, -1).applyQuaternion(rotation), false, dt);
    each(position, dt, time);
  }
}

const steady = (fps: number) => () => 1 / fps;
/** 60 frames a second on average, but anywhere between 8 and 25 ms. */
function uneven(): () => number {
  let i = 0;
  return () => 0.0165 + 0.0085 * Math.sin(i++ * 2.4);
}
const onScreen = (rig: CameraRig, point: Vector3) => point.clone().project(rig.camera);

describe.each([{ presses: 0, name: "overhead" }, { presses: 1, name: "low" }, { presses: 2, name: "chase" }])("the $name camera", ({ presses }) => {
  const make = () => {
    const rig = new CameraRig();
    for (let i = 0; i < presses; i++) rig.next();
    return rig;
  };

  test("the car stays well inside the picture for the whole drive", () => {
    const rig = make();
    film(rig, steady(60), (car) => {
      const p = onScreen(rig, car);
      expect(Math.abs(p.x)).toBeLessThan(0.5);
      expect(Math.abs(p.y)).toBeLessThan(0.6);
    });
  });

  test("the car glides across the picture, even when frames are uneven", () => {
    const rig = make();
    let last: Vector3 | null = null;
    let lastSpeed: Vector3 | null = null;
    let fastest = 0;
    let roughest = 0;
    film(rig, uneven(), (car, dt) => {
      const p = onScreen(rig, car).setZ(0);
      if (last) {
        const speed = p.clone().sub(last).divideScalar(dt);
        fastest = Math.max(fastest, speed.length());
        if (lastSpeed) roughest = Math.max(roughest, speed.distanceTo(lastSpeed));
        lastSpeed = speed;
      }
      last = p;
    });
    // Half the picture is 1. At 60 frames a second this is under 1.3% of the picture's height per frame.
    expect(fastest).toBeLessThan(1.5);
    // A change of speed between frames is what the eye reads as jitter.
    expect(roughest).toBeLessThan(0.45);
  });

  test("30 and 144 frames a second show the same picture", () => {
    const places = [30, 144].map((fps) => {
      const rig = make();
      const seen = new Map<number, Vector3>();
      film(rig, steady(fps), (_car, _dt, time) => {
        const beat = Math.round(time * 6);
        if (Math.abs(time * 6 - beat) < 1e-6) seen.set(beat, rig.camera.position.clone());
      });
      return seen;
    });
    const [slow, fast] = places;
    let compared = 0;
    slow?.forEach((place, beat) => {
      const other = fast?.get(beat);
      if (!other) return;
      compared++;
      expect(place.distanceTo(other)).toBeLessThan(0.75);
    });
    expect(compared).toBeGreaterThan(200);
  });
});

/** Up, down, left and right in the picture. */
const WAYS = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;
describe.each([{ presses: 0, name: "overhead" }, { presses: 1, name: "low" }])("driving straight under the $name camera", ({ presses }) => {
  /** Where the car ends up in the picture, and how much road it sees ahead, metres to the edge of the picture. */
  function cruise(kmh: number, x: number, z: number) {
    const rig = new CameraRig();
    for (let i = 0; i < presses; i++) rig.next();
    rig.camera.aspect = 16 / 9;
    rig.camera.updateProjectionMatrix();
    const forward = new Vector3(x, 0, z);
    const car = new Vector3();
    rig.snap(car, forward);
    for (let i = 0; i < 300; i++) rig.update(car, forward.clone().multiplyScalar(kmh / 3.6), forward, false, 1 / 60);
    let ahead = 0;
    const inside = (p: Vector3) => Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
    while (ahead < 200 && inside(onScreen(rig, forward.clone().multiplyScalar(ahead)))) ahead += 0.5;
    return { place: onScreen(rig, car), ahead };
  }

  test.each([0, 60, 120])("at %i km/h the car is clear of the panels at the top and bottom, whichever way it goes", (kmh) => {
    for (const [x, z] of WAYS) {
      const { place } = cruise(kmh, x, z);
      expect(Math.abs(place.x)).toBeLessThan(0.4);
      expect(place.y).toBeLessThan(0.6);
      expect(place.y).toBeGreaterThan(-0.5);
    }
  });

  test("going down the picture shows more road than standing still, by a good margin", () => {
    expect(cruise(60, 0, 1).ahead).toBeGreaterThan(cruise(0, 0, 1).ahead + 7);
    expect(cruise(120, 0, 1).ahead).toBeGreaterThan(cruise(0, 0, 1).ahead + 14);
  });
});

test("the overhead camera never turns, not even in a crash", () => {
  const rig = new CameraRig();
  let first: Quaternion | null = null;
  film(rig, steady(60), () => {
    first ??= rig.camera.quaternion.clone();
    expect(rig.camera.quaternion.angleTo(first)).toBeLessThan(1e-4);
  }, (time) => {
    if (Math.abs(time - 5) < 0.02) rig.shake(12);
  });
});

test("shaking dies out within a second and can be turned off", () => {
  const still = new Vector3(3, 0.5, 4);
  const forward = new Vector3(0, 0, -1);
  const jolt = (scale: number) => {
    const rig = new CameraRig();
    rig.setShake(scale);
    rig.snap(still, forward);
    const rest = rig.camera.position.clone();
    rig.shake(8);
    const moved: number[] = [];
    for (let i = 0; i < 60; i++) {
      rig.update(still, new Vector3(), forward, false, 1 / 60);
      moved.push(rig.camera.position.distanceTo(rest));
    }
    return moved;
  };
  const full = jolt(1);
  expect(Math.max(...full.slice(0, 15))).toBeGreaterThan(0.1);
  expect(Math.max(...full.slice(-10))).toBeLessThan(0.01);
  expect(Math.max(...jolt(0))).toBeLessThan(1e-6);
});

test("scraping along a wall barely shakes the camera", () => {
  const rig = new CameraRig();
  const at = new Vector3();
  const forward = new Vector3(0, 0, -1);
  rig.snap(at, forward);
  const rest = rig.camera.position.clone();
  for (let i = 0; i < 240; i++) {
    rig.shake(0.2);
    rig.update(at, new Vector3(), forward, false, STEP);
    expect(rig.camera.position.distanceTo(rest)).toBeLessThan(0.05);
  }
});

test("switching cameras glides instead of jumping", () => {
  const rig = new CameraRig();
  const at = new Vector3();
  const forward = new Vector3(0, 0, -1);
  rig.snap(at, forward);
  for (let mode = 0; mode < 3; mode++) {
    rig.next();
    for (let i = 0; i < 90; i++) {
      const last = rig.camera.position.clone();
      rig.update(at, new Vector3(), forward, false, 1 / 60);
      expect(rig.camera.position.distanceTo(last)).toBeLessThan(2.6);
    }
  }
});

test("switching again halfway through a glide goes on from there", () => {
  const rig = new CameraRig();
  const at = new Vector3();
  const forward = new Vector3(0, 0, -1);
  rig.snap(at, forward);
  rig.next();
  for (let i = 0; i < 90; i++) {
    if (i === 15) rig.next();
    const last = rig.camera.position.clone();
    rig.update(at, new Vector3(), forward, false, 1 / 60);
    expect(rig.camera.position.distanceTo(last)).toBeLessThan(2.6);
  }
});

test("the chase camera doesn't turn round when the reverse pedal is let go", () => {
  const rig = new CameraRig();
  rig.next();
  rig.next();
  const at = new Vector3();
  const nose = new Vector3(0, 0, -1);
  const back = new Vector3(0, 0, 10);
  rig.snap(at, nose);
  for (let i = 0; i < 180; i++) {
    rig.update(at, back, nose, i < 60, 1 / 60);
    expect(rig.camera.getWorldDirection(new Vector3()).z).toBeLessThan(-0.8);
  }
  // A car that spins while going forward is still watched from behind where it is going.
  rig.snap(at, nose);
  for (let i = 0; i < 180; i++) rig.update(at, back, nose, false, 1 / 60);
  expect(rig.camera.getWorldDirection(new Vector3()).z).toBeGreaterThan(0.8);
});

test("the menu camera keeps the car right of the middle and in view all the way round", () => {
  const rig = new CameraRig();
  rig.camera.aspect = 16 / 9;
  rig.camera.updateProjectionMatrix();
  const car = new Vector3(10, 3, -20);
  for (let i = 0; i < 60 * 30; i++) {
    rig.orbit(car, 1 / 60);
    const p = onScreen(rig, car);
    expect(p.x).toBeGreaterThan(0.2);
    expect(p.x).toBeLessThan(0.5);
    expect(Math.abs(p.y)).toBeLessThan(0.2);
  }
});

test("the finish shot keeps the car in the middle", () => {
  const rig = new CameraRig();
  const car = new Vector3();
  rig.snap(car, new Vector3(0, 0, -1));
  for (let i = 0; i < 60 * 10; i++) {
    rig.finish(car.setZ(-i * 0.05), false, 1 / 60);
    const p = onScreen(rig, car);
    expect(Math.hypot(p.x, p.y)).toBeLessThan(0.15);
  }
});

test("the finish shot goes on when the car is put back on the road", () => {
  const rig = new CameraRig();
  rig.camera.aspect = 16 / 9;
  rig.camera.updateProjectionMatrix();
  const forward = new Vector3(0, 0, -1);
  const here = new Vector3(0, 0, 0);
  const there = new Vector3(60, 8, -40);
  rig.snap(here, forward);
  for (let i = 0; i < 5 * 60; i++) rig.finish(here, true, 1 / 60);
  const before = onScreen(rig, here);
  rig.jump(there, forward);
  rig.finish(there, true, 1 / 60);
  expect(onScreen(rig, there).distanceTo(before)).toBeLessThan(0.02);
});
