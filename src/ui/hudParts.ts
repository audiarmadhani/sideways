import type { CarPart, DamageState, HudState, MapDot, Standing } from "../game/contracts";
import type { Level } from "../sim/level";
import { MIN_BANKED } from "../sim/race";
import { cached, calm, classIf, h, play, shownIf, svg, textOf, transformOf } from "./dom";
import { formatDelta, formatNumber } from "./format";
import { drawPlan } from "./planView";
import { type Plan, testPadPlan, trackPlan } from "./trackMap";

/* A car seen from above, nose up. Shared by the damage diagram and the drift gauge. */

const PARTS: Readonly<Record<CarPart, string>> = {
  frontBumper: "M9 7Q11 2 22 2H38Q49 2 51 7L50 12H10Z",
  bonnet: "M11 15H49L47 38Q30 33 13 38Z",
  leftDoor: "M9 46 15 49V80L9 82Z",
  rightDoor: "M51 46 45 49V80L51 82Z",
  spoiler: "M10 101H50V107H10Z",
  rearBumper: "M10 110H50L48 116Q47 118 42 118H18Q13 118 12 116Z",
};
const CABIN = "M14 41Q30 36 46 41L43 50Q30 46 17 50ZM18 53Q30 49 42 53V78Q30 81 18 78ZM17 81Q30 84 43 81L46 90Q30 94 14 90Z";
const BOOT = "M13 93Q30 97 47 93L48 99H12Z";
const WINGS = { left: "M8 15 10 38V44L8 43ZM8 84 10 83V99H8Z", right: "M52 15 50 38V44L52 43ZM52 84 50 83V99H52Z" } as const;

type Zone = keyof DamageState["zones"];
const ZONE_SHAPES: readonly { readonly zone: Zone; readonly part?: CarPart; readonly path: string }[] = [
  { zone: "front", part: "frontBumper", path: PARTS.frontBumper },
  { zone: "front", part: "bonnet", path: PARTS.bonnet },
  { zone: "left", path: WINGS.left },
  { zone: "right", path: WINGS.right },
  { zone: "left", part: "leftDoor", path: PARTS.leftDoor },
  { zone: "right", part: "rightDoor", path: PARTS.rightDoor },
  { zone: "rear", path: BOOT },
  { zone: "rear", part: "spoiler", path: PARTS.spoiler },
  { zone: "rear", part: "rearBumper", path: PARTS.rearBumper },
];
const WEAR_STEPS = 4;

export class DamageDiagram {
  readonly el: HTMLElement;
  private readonly shapes: readonly { readonly zone: Zone; readonly part: CarPart | undefined; readonly setWear: (wear: string) => void }[];
  private readonly setShown: (shown: boolean) => void;
  private readonly setWrecked: (wrecked: boolean) => void;
  private readonly hit: (total: number) => void;
  private worst = 0;

  constructor() {
    const car = svg("0 0 60 120", `<path class="cabin" d="${CABIN}"/>${ZONE_SHAPES.map((s) => `<path class="zone" d="${s.path}"/>`).join("")}`);
    const paths = [...car.querySelectorAll(".zone")];
    this.shapes = ZONE_SHAPES.map(({ zone, part }, i) => ({ zone, part, setWear: cached((wear: string) => paths[i]?.setAttribute("data-wear", wear)) }));
    this.el = h("div", { class: "damage" }, car);
    this.setShown = shownIf(this.el);
    this.setWrecked = classIf(this.el, "wrecked");
    this.hit = cached((total) => {
      if (total > this.worst) play(car, [{ transform: "translateX(-0.5rem) rotate(-4deg)" }, { transform: "translateX(0.4rem) rotate(3deg)" }, { transform: "none" }], 320);
      this.worst = total;
    });
  }

  update(damage: DamageState | null): void {
    this.setShown(damage !== null);
    if (!damage) return;
    for (const { zone, part, setWear } of this.shapes) {
      setWear(part && damage.lost.has(part) ? "lost" : String(Math.min(WEAR_STEPS, Math.ceil(damage.zones[zone] * WEAR_STEPS - 0.05))));
    }
    this.setWrecked(damage.wrecked);
    this.hit(Math.round(damage.total * 25));
  }
}

/* Minimap ----------------------------------------------------------------------------------------- */

/** Longest side, in rem. */
const MAP_SIZE = 19;

export class Minimap {
  readonly el = h("div", { class: "map" });
  private plan: Plan | null = null;
  private scale = 1;
  private readonly dots: { readonly el: HTMLElement; readonly move: (transform: string) => void; readonly setRole: (role: string) => void; readonly setColour: (colour: string) => void; readonly show: (shown: boolean) => void }[] = [];

  setLevel(level: Level): void {
    const plan = level.track ? trackPlan(level.track) : testPadPlan();
    const width = plan.bounds.right - plan.bounds.left;
    const height = plan.bounds.bottom - plan.bounds.top;
    this.plan = plan;
    this.scale = MAP_SIZE / Math.max(width, height);
    this.el.style.width = `${width * this.scale}rem`;
    this.el.style.height = `${height * this.scale}rem`;
    this.dots.length = 0;
    this.el.replaceChildren(drawPlan(plan, "plan"));
  }

  update(dots: readonly MapDot[]): void {
    const { plan } = this;
    if (!plan) return;
    while (this.dots.length < dots.length) this.dots.push(this.addDot());
    this.dots.forEach((slot, i) => {
      const dot = dots[i];
      slot.show(dot !== undefined);
      if (!dot) return;
      const { left, right, top, bottom } = plan.bounds;
      const x = (Math.min(right, Math.max(left, dot.x)) - left) * this.scale;
      const y = (Math.min(bottom, Math.max(top, dot.z)) - top) * this.scale;
      // Only the player's marker points somewhere. Turning the others would be wasted work.
      const turn = dot.role === "player" ? ` rotate(${Math.round((-dot.heading * 180) / Math.PI)}deg)` : "";
      slot.move(`translate(${x.toFixed(2)}rem, ${y.toFixed(2)}rem)${turn}`);
      slot.setRole(dot.role);
      slot.setColour(dot.role === "rival" || dot.role === "player" ? dot.colour : "");
    });
  }

  private addDot() {
    const el = h("i", {}, h("b"));
    this.el.append(el);
    return {
      el,
      move: transformOf(el),
      setRole: cached((role: string) => {
        el.className = `dot ${role}`;
      }),
      setColour: cached((colour: string) => el.style.setProperty("--dot", colour || null)),
      show: shownIf(el),
    };
  }
}

/* Live standings ---------------------------------------------------------------------------------- */

const ROW_HEIGHT = 2.5;

interface StandingRow {
  readonly el: HTMLElement;
  readonly move: (transform: string) => void;
  readonly setRank: (text: string) => void;
  readonly setGap: (text: string) => void;
}

/** One row per driver that slides up and down, so an overtake is something you can see happen. */
export class StandingsList {
  readonly el = h("ol", { class: "standings" });
  private readonly rows = new Map<number, StandingRow>();
  private readonly setCount = cached((count: number) => {
    this.el.style.height = `${count * ROW_HEIGHT}rem`;
    this.el.hidden = count < 2;
  });

  clear(): void {
    this.rows.clear();
    this.el.replaceChildren();
  }

  update(standings: readonly Standing[]): void {
    this.setCount(standings.length);
    if (standings.length < 2) return;
    standings.forEach((standing, i) => {
      const row = this.rows.get(standing.id) ?? this.addRow(standing);
      row.move(`translateY(${i * ROW_HEIGHT}rem)`);
      row.setRank(String(i + 1));
      row.setGap(standing.finished ? "Done" : standing.out ? "Out" : i === 0 ? "Leader" : standing.gap === null ? "" : formatDelta(standing.gap, 1));
    });
  }

  private addRow({ id, name, colour, player }: Standing): StandingRow {
    const rank = h("span", { class: "rank" });
    const gap = h("span", { class: "gap" });
    const el = h("li", { class: player ? "you" : "" }, rank, h("i", { class: "chip", attrs: { style: `background:${colour}` } }), h("span", { class: "name", text: name }), gap);
    this.el.append(el);
    const row = { el, move: transformOf(el), setRank: textOf(rank), setGap: textOf(gap) };
    this.rows.set(id, row);
    return row;
  }
}

/* Drift meter -------------------------------------------------------------------------------------- */

/** What a slide is worth before it earns a remark, and how loud the number gets. */
const TIERS = [
  { from: 0, remark: "" },
  { from: 500, remark: "Tidy" },
  { from: 1500, remark: "Properly sideways" },
  { from: 4000, remark: "Showing off" },
  { from: 8000, remark: "Think of the tyres" },
] as const;
const PUNCH_EVERY = 250;
const FAN_REACH = 90;

export class DriftMeter {
  readonly el: HTMLElement;
  private readonly combo = h("b", { class: "combo-value" });
  private readonly grow = h("div", { class: "combo-grow" }, this.combo);
  private readonly remark = h("span", { class: "remark" });
  private readonly banked = h("span", { class: "banked" });
  private readonly total = h("span", { class: "drift-total" });
  private readonly live: HTMLElement;
  private readonly setCombo = textOf(this.combo);
  private readonly setGrow = transformOf(this.grow);
  private readonly setRemark: (text: string) => void;
  private readonly setTotal = textOf(this.total);
  private readonly showTotal = shownIf(this.total);
  private readonly setTier: (tier: number) => void;
  private readonly setLive: (on: boolean) => void;
  private readonly turnCar: (transform: string) => void;
  private readonly setAngle: (text: string) => void;
  private readonly punch: (step: number) => void;
  private settled: Animation | null = null;
  private last = 0;
  private lastTotal = 0;

  constructor() {
    const ticks = Array.from({ length: 13 }, (_, i) => {
      const angle = ((i - 6) * 15 * Math.PI) / 180;
      const inner = i % 3 === 0 ? 37 : 41;
      const at = (r: number) => `${(50 + Math.sin(angle) * r).toFixed(1)} ${(50 - Math.cos(angle) * r).toFixed(1)}`;
      return `M${at(inner)}L${at(47)}`;
    }).join("");
    const fan = svg("0 0 100 74", `<path class="edge" d="${ticks}"/><path d="${ticks}"/>`, "fan");
    const needle = h("i", { class: "needle" });
    const car = h("div", { class: "drift-car" }, needle, svg("0 0 60 120", `<path d="M9 7Q11 2 22 2H38Q49 2 51 7L52 112Q51 118 42 118H18Q9 118 8 112Z"/><path class="glass" d="${CABIN}"/>`));
    const angle = h("span", { class: "angle" });
    this.live = h("div", { class: "drift-live" }, h("div", { class: "gauge" }, fan, car, angle), h("div", { class: "combo" }, this.grow, this.remark));
    this.el = h("div", { class: "drift" }, this.live, this.banked, this.total);
    this.turnCar = transformOf(car);
    this.setAngle = textOf(angle);
    this.setRemark = cached((text) => {
      this.remark.textContent = text;
      if (text) play(this.remark, [{ transform: "translateY(0.8rem) scale(1.25)", opacity: 0 }, { transform: "none", opacity: 1 }], 260);
    });
    this.setTier = cached((tier) => {
      this.live.dataset["tier"] = String(tier);
    });
    this.setLive = classIf(this.live, "on");
    this.punch = cached((step) => {
      if (step > 0) play(this.combo, [{ transform: "scale(1.22) rotate(-2deg)" }, { transform: "none" }], 240);
    });
  }

  clear(): void {
    this.settled?.cancel();
    this.last = 0;
    this.lastTotal = 0;
    this.setLive(false);
    this.showTotal(false);
  }

  update(angle: number, combo: number, total: number): void {
    const points = Math.round(combo);
    if (points > 0) {
      if (this.last === 0) this.settled?.cancel();
      const tier = TIERS.findLastIndex((t) => points >= t.from);
      this.setCombo(formatNumber(points));
      this.setGrow(`scale(${(1 + Math.min(0.4, Math.sqrt(points) / 230)).toFixed(2)})`);
      this.setTier(tier);
      this.setRemark(TIERS[tier]?.remark ?? "");
      this.punch(Math.floor(points / PUNCH_EVERY));
      const degrees = Math.round((angle * 180) / Math.PI);
      this.setAngle(`${Math.abs(degrees)}°`);
      // Positive angles mean the car travels to the right of its nose, so the nose points left.
      this.turnCar(`rotate(${-Math.max(-FAN_REACH, Math.min(FAN_REACH, degrees))}deg)`);
    } else if (total > this.lastTotal || this.last >= MIN_BANKED) {
      this.settle(this.last, total > this.lastTotal);
    }
    this.setLive(points > 0);
    this.last = points;
    this.lastTotal = total;
    this.setTotal(`Drift ${formatNumber(total)}`);
    this.showTotal(points === 0 && total > 0);
  }

  /** The slide ended: the points either go in the bank or on the floor. */
  private settle(points: number, kept: boolean): void {
    this.banked.textContent = kept ? `+${formatNumber(points)}` : "Lost it";
    this.banked.classList.toggle("lost", !kept);
    this.settled = this.banked.animate(
      calm.matches ? [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]
      : kept ? [{ transform: "scale(1.35)", opacity: 1 }, { transform: "scale(1)", opacity: 1, offset: 0.25 }, { transform: "scale(1)", opacity: 1, offset: 0.75 }, { transform: "translateY(3rem) scale(0.6)", opacity: 0 }]
      : [{ transform: "none", opacity: 1 }, { transform: "rotate(4deg) translateY(0.4rem)", opacity: 1, offset: 0.7 }, { transform: "rotate(9deg) translateY(3rem)", opacity: 0 }],
      { duration: 1100, easing: "ease-out" },
    );
  }
}

/* Dashboard --------------------------------------------------------------------------------------- */

const REV_SEGMENTS = 20;
const RED_FROM = 16;
const SHIFT_NOW = 0.94;

/** Speed, gear and a stepped rev bar in the style of an eighties digital dash. */
export class Dash {
  readonly el: HTMLElement;
  private readonly setSpeed: (text: string) => void;
  private readonly setGear: (text: string) => void;
  private readonly setLit: (count: number) => void;
  private readonly setShift: (on: boolean) => void;

  constructor() {
    const segments = Array.from({ length: REV_SEGMENTS }, (_, i) => h("i", { class: i >= RED_FROM ? "red" : "", attrs: { style: `height:${(28 + (72 * i) / (REV_SEGMENTS - 1)).toFixed(0)}%` } }));
    const speed = h("b");
    const gear = h("span");
    this.el = h(
      "div", { class: "dash" },
      h("div", { class: "revs" }, ...segments),
      h("div", { class: "speed" }, h("div", { class: "gear" }, gear), speed, h("small", { text: "km/h" })),
    );
    this.setSpeed = textOf(speed);
    this.setGear = cached((text) => {
      gear.textContent = text;
      play(gear, [{ transform: "translateY(0.7rem)" }, { transform: "none" }], 140);
    });
    this.setLit = cached((count) => segments.forEach((s, i) => s.classList.toggle("on", i < count)));
    this.setShift = classIf(this.el, "shift");
  }

  update({ speedKmh, gear, rpm }: HudState): void {
    this.setSpeed(String(Math.round(speedKmh)));
    this.setGear(gear === 0 ? "R" : String(gear));
    this.setLit(Math.round(Math.min(1, Math.max(0, rpm)) * REV_SEGMENTS));
    this.setShift(rpm > SHIFT_NOW);
  }
}
