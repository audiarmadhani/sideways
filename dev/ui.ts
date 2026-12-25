/**
 * Every screen and dashboard state with made-up data over a painted scene.
 * ?screen=menu|pause|settings|controls|won|lost|haul|busted|race|trial|getaway|practice|countdown|loading
 * &bg=day|night|snow &mode=race|trial|getaway|practice &car=wasp &state=calm|busy|flip &toast=text &play (moves everything)
 */
import { CAR_SPECS } from "../src/sim/carSpecs";
import { type Level, playground } from "../src/sim/level";
import { seeded } from "../src/sim/random";
import { TRACKS } from "../src/sim/track/tracks";
import { trackLevel } from "../src/sim/track/trackLevel";
import { type HudState, type MapDot, type Mode, MODES, type Results, type SessionConfig, type Standing } from "../src/game/contracts";
import { createUi, loadLastConfig, loadSettings } from "../src/ui/index";
import { Controls } from "../src/ui/input";
import { planFor } from "../src/ui/trackMap";

const query = new URLSearchParams(location.search);
const screen = query.get("screen") ?? "menu";
const state = query.get("state") ?? "busy";
const bg = query.get("bg") ?? "day";

const NAMES = ["You", "Dot", "Big Lars", "Mirage", "Hopper", "Ines", "Tank", "Kurt"];
const RACERS = NAMES.map((name, i) => ({ name, colour: CAR_SPECS[i % CAR_SPECS.length]?.colour ?? "#fff", player: i === 0 }));
const records = { bestLap: { coral: 48.213, maple: 61.87, docks: 57.04 }, bestCash: { coral: 12400, docks: 31850 } };

const mode: Mode = MODES.find((m) => m === query.get("mode")) ?? MODES.find((m) => m === screen) ?? "race";
const config: SessionConfig = {
  ...loadLastConfig(),
  mode,
  car: CAR_SPECS.find((c) => c.id === query.get("car"))?.id ?? "pocket",
  track: mode === "practice" ? "testpad" : (TRACKS.find((t) => t.id === query.get("track"))?.id ?? "maple"),
};

const level0 = level(config);

paintScene();
const root = document.querySelector("#ui");
if (!(root instanceof HTMLElement)) throw new Error("Missing #ui");
/** What the UI told the game, newest last. Handy when a script drives this page. */
const heard: string[] = [];
Object.assign(window, { heard });
const log = (name: string) => () => void heard.push(name);
// Wired up the way the game does it: driving keys are only live while driving.
const controls = new Controls((action) => {
  heard.push(`action:${action}`);
  if (action === "pause") pause();
});
controls.enabled = false;
// Gamepad buttons are noticed when the game reads the controls.
const read = () => {
  controls.read();
  requestAnimationFrame(read);
};
read();
function pause(): void {
  controls.enabled = false;
  ui.showPause(false);
}
const ui = createUi(root, {
  onOnline: log("online"),
  onStart: (chosen) => {
    heard.push("start");
    drive(chosen);
  },
  onPreview: log("preview"),
  onPause: pause,
  onResume: () => {
    heard.push("resume");
    controls.enabled = true;
  },
  onRestart: () => {
    heard.push("restart");
    controls.enabled = true;
  },
  onQuit: () => {
    controls.enabled = false;
    ui.showMenu(config, loadSettings(), records);
  },
  onSettings: log("settings"),
  onSound: log("sound"),
});

function level(c: SessionConfig): Level {
  const def = TRACKS.find((t) => t.id === c.track);
  return def ? trackLevel(def) : playground();
}
function drive(c: SessionConfig): void {
  controls.enabled = true;
  ui.showDriving(c, c === config ? level0 : level(c));
}

const raceRows = (order: readonly number[]): Extract<Results, { kind: "race" }>["rows"] =>
  order.map((n, i) => {
    const racer = RACERS[n];
    if (!racer) throw new Error("No such racer");
    return { ...racer, total: 184.2 + i * 3.71, estimated: i > 4, best: i === 7 ? null : 59.4 + ((n * 7) % 5) * 0.63, out: false };
  });

switch (screen) {
  case "menu":
    ui.showMenu(config, loadSettings(), records);
    break;
  case "loading":
    ui.setLoading(true);
    break;
  case "won":
    ui.showResults({ kind: "race", position: 1, rows: raceRows([0, 1, 2, 3, 4, 5, 6, 7]), lastCall: null, over: false, newBest: false, driftTotal: 48210 }, config);
    break;
  case "lost":
    ui.showResults({ kind: "race", position: 6, rows: raceRows([3, 1, 2, 6, 4, 0, 5, 7]), lastCall: null, over: false, newBest: false, driftTotal: 9120 }, config);
    break;
  case "haul":
  case "busted":
    ui.showResults({ kind: "getaway", reason: screen === "haul" ? "time" : "busted", cash: screen === "haul" ? 31850 : 4200, deliveries: screen === "haul" ? 9 : 1, bestCash: 31850, newBest: screen === "haul", driftTotal: 22040 }, { ...config, mode: "getaway" });
    break;
  case "pause":
  case "settings":
  case "controls": {
    drive(config);
    pause();
    const wanted = screen === "settings" ? "Settings" : "Controls";
    if (screen !== "pause") [...root.querySelectorAll("button")].find((b) => b.textContent === wanted)?.click();
    break;
  }
  default: {
    drive(config);
    const text = query.get("toast");
    const tone = query.get("tone") === "bad" ? "bad" : query.get("tone") === "plain" ? "plain" : "good";
    if (text) {
      ui.toast(text, tone);
      setInterval(() => ui.toast(text, tone), 1500);
    }
    const from = performance.now();
    const frame = (now: number) => {
      const t = query.has("play") ? (now - from) / 1000 : 7.4;
      ui.updateHud(hudAt(t));
      requestAnimationFrame(frame);
    };
    frame(from);
  }
}

function hudAt(t: number): HudState {
  const plan = level0.track;
  const busy = state === "busy";
  const along = (offset: number, role: MapDot["role"], colour: string): MapDot => {
    if (!plan) return { x: Math.sin(t + offset) * 60, z: Math.cos(t + offset) * 60, heading: t, colour, role };
    const pose = plan.pose((((t * 26 + offset) % plan.length) + plan.length) % plan.length);
    return { x: pose.position.x, z: pose.position.z, heading: pose.heading, colour, role };
  };
  const slide = (t % 6) / 4.4;
  const sliding = busy && slide < 1;
  const police = mode === "getaway" && busy ? 4 : 0;
  const swap = Math.floor(t / 2) % 3;
  const order = [1, 2, 0, 3, 4, 5, 6, 7];
  if (swap === 1) order.splice(1, 2, 0, 2);
  const standings: Standing[] = order.map((n, i) => {
    const racer = RACERS[n];
    if (!racer) throw new Error("No such racer");
    return { ...racer, id: n, gap: i === 0 ? 0 : i * 1.37 + Math.sin(t) * 0.2, finished: false, out: false };
  });
  const flip = state === "flip";
  return {
    mode,
    speedKmh: flip ? 0 : busy ? 138 + Math.sin(t * 2) * 30 : 0,
    gear: busy ? 3 : 1,
    rpm: busy ? 0.55 + 0.42 * Math.abs(Math.sin(t * 1.7)) : 0.12,
    driftAngle: sliding ? -0.72 * Math.sin(slide * Math.PI) : 0,
    driftCombo: sliding ? slide ** 2 * 9000 * Number(query.get("combo") ?? 1) : 0,
    driftTotal: busy ? 12480 + Math.floor((t + 1.6) / 6) * 9000 : 0,
    airTime: state === "air" ? 1.24 : 0,
    countdown: screen === "countdown" ? (query.has("play") ? (t > 4 ? null : Math.max(0, 3 - Math.floor(t))) : Number(query.get("left") ?? 2)) : null,
    wrongWay: state === "wrong",
    astray: state === "astray",
    upsideDown: flip,
    damage: config.damage
      ? {
          total: busy ? 0.5 : 0, wrecked: false,
          zones: busy ? { front: 0.8, rear: 0.2, left: 0.45, right: 0 } : { front: 0, rear: 0, left: 0, right: 0 },
          lost: new Set(busy ? ["frontBumper", "leftDoor"] : []),
        }
      : null,
    dots:
      mode === "race" ? RACERS.map((r, i) => along(-i * 14, i === 0 ? "player" : "rival", r.colour))
      : mode === "trial" ? [along(0, "player", "#e8492e"), along(9, "ghost", "")]
      : mode === "practice" ? [along(0, "player", "#e8492e")]
      : [along(0, "player", "#e8492e"), along(260, "target", ""), ...Array.from({ length: police }, (_, i) => along(-14 - i * 11, "police", ""))],
    race:
      mode === "race" || mode === "trial"
        ? {
            lap: 2, laps: mode === "race" ? 5 : null, position: standings.findIndex((s) => s.player) + 1,
            time: 60 + t, lapTime: 23.4 + t, lastLap: 62.91, bestLap: 61.87, delta: mode === "trial" || busy ? Math.sin(t) * -0.6 : null, lastCall: null,
            standings: mode === "race" ? standings : standings.filter((s) => s.player),
          }
        : null,
    getaway:
      mode === "getaway"
        ? { cash: busy ? 12400 : 0, deliveries: busy ? 3 : 0, heat: busy ? 3 : 1, busted: busy ? 0.62 : 0, timeLeft: busy ? 48 - (t % 40) : 90, distance: 264 - (t % 9) * 26, behind: false, carrying: busy, police }
        : null,
  };
}

/** A flat painting of the track, about as large and as busy as the real scene. */
function paintScene(): void {
  const looks = {
    day: { ground: "#5f8f3c", dot: "#3f6f2b", road: "#33353a", wall: "#b9b4a8", shade: "none" },
    night: { ground: "#1b2a24", dot: "#0f1a18", road: "#16181f", wall: "#3a3d49", shade: "#0b1030aa" },
    snow: { ground: "#eef3f7", dot: "#cddbe4", road: "#d5dde4", wall: "#aab4bd", shade: "none" },
  } as const;
  const look = bg === "night" || bg === "snow" ? looks[bg] : looks.day;
  const random = seeded(4);
  const plan = planFor("maple");
  const trees = Array.from({ length: 500 }, () => `<circle cx="${(random() * 260 - 130).toFixed(1)}" cy="${(random() * 240 - 120).toFixed(1)}" r="${(0.5 + random() * 2).toFixed(1)}"/>`).join("");
  const scene = document.querySelector("#scene");
  if (!scene) return;
  scene.innerHTML = `<svg viewBox="-88 78 52 30" preserveAspectRatio="xMidYMid slice" style="width:100%;height:100%;display:block;background:${look.ground}">
    <g fill="${look.dot}">${trees}</g>
    <g fill="none" stroke-linejoin="round"><path d="${plan.path}" stroke="${look.wall}" stroke-width="15.6"/><path d="${plan.path}" stroke="#f4f0e8" stroke-width="13.6"/>
    <path d="${plan.path}" stroke="#cf2f2a" stroke-width="13.6" stroke-dasharray="1.6 1.6"/><path d="${plan.path}" stroke="${look.road}" stroke-width="11"/></g>
    <g transform="translate(-61 97) rotate(58)"><rect x="-0.85" y="-2" width="1.7" height="4" rx=".4" fill="#e8492e"/><rect x="-0.7" y="-0.7" width="1.4" height="1.9" rx=".3" fill="#17130f"/></g>
    ${look.shade === "none" ? "" : `<rect x="-200" y="-200" width="600" height="600" fill="${look.shade}"/>`}</svg>`;
}
