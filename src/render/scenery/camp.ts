import { Color, Vector3 } from "three";
import type { FurnitureKind } from "../../sim/level";
import { mix, seeded } from "../../sim/random";
import type { Coat, Kit } from "./kit";
import { pick, type Random } from "./look";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const hue = (hex: string) => new Color(hex);

const PAINT = ["#a8493c", "#c6a24e", "#d8d3c4", "#5c7f97", "#6f8a5c", "#8a5a42", "#3f5670", "#b9b4a6", "#c0713f"].map(hue);
const CANVAS = ["#a86b3f", "#6f7f56", "#4f6f86", "#b89a5a", "#98503f"].map(hue);
const GLASS: Coat = { colour: hue("#1f2830") };
const TYRE: Coat = { colour: hue("#1b1b1e") };
const CHROME: Coat = { colour: hue("#aeb2b4") };
const BARK = hue("#6b523c");
const WOOD = hue("#b8996c");

/** Models of what stands about beside a rally stage. Length runs along local X; the front of a car is at +X. */
export function drawFurniture(kit: Kit, kind: FurnitureKind, variant: number): void {
  const random = seeded(Math.round(variant * 1e6));
  switch (kind) {
    case "car":
      return car(kit, random);
    case "van":
      return van(kit, random, 1);
    case "camper":
      return van(kit, random, 1.17);
    case "tent":
      return tent(kit, random);
    case "logs":
      return logPile(kit, random);
    case "hut":
      return hut(kit, random);
    case "mound":
      return mound(kit, random);
    case "post":
      // Drawn with the banner it carries
      return;
    default: {
      const unknown: never = kind;
      throw new Error(`Unknown furniture ${String(unknown)}`);
    }
  }
}

/** Height of the roof of a parked car, where people sit. */
export const CAR_ROOF = 1.37;

function wheels(kit: Kit, front: number, rear: number, width: number, radius: number): void {
  for (const x of [front, rear]) {
    for (const z of [-width, width]) {
      kit.tube([v(x, radius, z - 0.09), v(x, radius, z + 0.09)], [radius, radius], 9, () => TYRE, true);
      kit.tube([v(x, radius, z + Math.sign(z) * 0.08), v(x, radius, z + Math.sign(z) * 0.105)], [radius * 0.55, radius * 0.5], 7, () => CHROME, true);
    }
  }
}

/** A solid with a different length and width at each height: rows of [height, rear, front, half width]. */
function shell(kit: Kit, rows: readonly (readonly [number, number, number, number])[], coat: (row: number, side: "end" | "side") => Coat): void {
  const ring = ([y, rear, front, w]: readonly [number, number, number, number]) => [v(rear, y, w), v(front, y, w), v(front, y, -w), v(rear, y, -w)] as const;
  for (let r = 0; r < rows.length - 1; r++) {
    const [low, high] = [rows[r], rows[r + 1]];
    if (!low || !high) continue;
    const [a, b] = [ring(low), ring(high)];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const corners = [a[i], a[j], b[j], b[i]].flatMap((p) => (p ? [p] : []));
      kit.face(corners, coat(r, i % 2 === 0 ? "side" : "end"));
    }
  }
  const top = rows.at(-1);
  if (top) kit.face([...ring(top)], coat(rows.length - 2, "side"));
}

function car(kit: Kit, random: Random): void {
  const paint: Coat = { colour: pick(PAINT, random), shade: mix(0.85, 1.05, random()) };
  const estate = random() < 0.35;
  const rear = estate ? -1.85 : mix(-1.35, -1.05, random());
  shell(kit, [[0.28, -2, 2, 0.76], [0.55, -2.05, 2.05, 0.82], [0.84, -2.02, 1.98, 0.8]], () => paint);
  shell(kit, [[0.84, rear - 0.25, 0.95, 0.76], [1.28, rear, 0.42, 0.64]], () => GLASS);
  shell(kit, [[1.28, rear - 0.02, 0.45, 0.66], [1.36, rear + 0.08, 0.34, 0.6]], () => paint);
  for (const x of [rear + 0.02, -0.35, 0.62]) for (const z of [-0.71, 0.71]) kit.tube([v(x === 0.62 ? 0.9 : x, 0.84, z * 1.07), v(x === 0.62 ? 0.42 : x + 0.05, 1.3, z * 0.92)], [0.035, 0.035], 4, () => paint);
  for (const x of [-2.08, 2.08]) kit.box(x, 0.36, 0, 0.1, 0.13, 1.6, CHROME);
  for (const z of [-0.58, 0.58]) {
    kit.box(2.04, 0.58, z, 0.06, 0.17, 0.26, { colour: hue("#e8e2c8") });
    kit.box(-2.05, 0.58, z, 0.06, 0.15, 0.28, { colour: hue("#8e2f26") });
  }
  if (random() < 0.4) for (const x of [-0.7, 0]) kit.box(x, 1.36, 0, 0.05, 0.1, 1.2, CHROME);
  wheels(kit, 1.25, -1.25, 0.72, 0.3);
}

function van(kit: Kit, random: Random, scale: number): void {
  const [paint, roof] = [pick(PAINT, random), random() < 0.6 ? hue("#ddd8ca") : pick(PAINT, random)];
  const low: Coat = { colour: paint, shade: 0.95 };
  const high: Coat = { colour: roof };
  const [l, h, w] = [2.3 * scale, 2.05 * scale, 0.92 * scale];
  shell(kit, [[0.3, -l, l, w - 0.05], [0.6, -l - 0.03, l + 0.04, w], [h * 0.52, -l, l - 0.02, w]], () => low);
  shell(kit, [[h * 0.52, -l, l - 0.02, w], [h * 0.84, -l + 0.05, l - 0.38, w - 0.06]], (_r, side) => (side === "end" ? GLASS : high));
  shell(kit, [[h * 0.84, -l + 0.03, l - 0.36, w - 0.04], [h, -l + 0.16, l - 0.62, w - 0.16]], () => high);
  for (const z of [-1, 1]) for (const x of [-0.62, -0.08, 0.46]) kit.box(x * l, h * 0.57, z * (w - 0.03), l * 0.42, h * 0.22, 0.05, GLASS);
  for (const x of [-l - 0.05, l + 0.06]) kit.box(x, 0.4, 0, 0.1, 0.14, w * 1.9, CHROME);
  for (const z of [-0.6, 0.6]) kit.box(l + 0.03, 0.72, z * scale, 0.05, 0.2, 0.2, { colour: hue("#ece6cd") });
  if (random() < 0.7) for (let i = 0; i < 3; i++) kit.box(mix(-l * 0.6, l * 0.2, i / 2), h, (random() - 0.5) * 0.5, 0.7, mix(0.16, 0.36, random()), 0.8, { colour: pick(CANVAS, random) });
  wheels(kit, l * 0.62, -l * 0.58, w - 0.07, 0.33);
}

/** A ridge tent, open at the front. */
function tent(kit: Kit, random: Random): void {
  const canvas = pick(CANVAS, random);
  const [l, w, h] = [1.5, 1.1, 1.45];
  const inside: Coat = { colour: canvas, shade: 0.35 };
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const [a, b] = [mix(-l, l, i / 3), mix(-l, l, (i + 1) / 3)];
      const sag = (x: number) => h - 0.1 * (1 - (x / l) ** 2);
      const sheet = [v(a, 0.02, side * w), v(b, 0.02, side * w), v(b, sag(b), 0), v(a, sag(a), 0)];
      kit.face(side > 0 ? sheet : sheet.reverse(), { colour: canvas, shade: 0.95 + (i % 2) * 0.08 });
    }
  }
  for (const x of [-1, 1]) {
    kit.face([v(x * (l - 0.05), 0, -w * 0.95), v(x * (l - 0.05), 0, w * 0.95), v(x * (l - 0.05), h - 0.04, 0)], x > 0 ? inside : { colour: canvas, shade: 0.8 });
    kit.post(x * l, 0, 0, h + 0.12, 0.03, 0.03, 4, { colour: WOOD });
    for (const z of [-1, 1]) kit.tube([v(x * l, h, 0), v(x * (l + 0.7), 0, z * 0.9)], [0.012, 0.012], 3, () => ({ colour: hue("#d8d2bd") }));
  }
  kit.box(l + 0.5, 0, 0, 0.8, 0.05, 1.3, { colour: pick(CANVAS, random), shade: 0.9 });
}

/** Felled trunks stacked for the lorry. */
export function logPile(kit: Kit, random: Random): void {
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 4 - row; i++) {
      const [z, y, r] = [(i - (3 - row) / 2) * 0.66, 0.3 + row * 0.56, mix(0.27, 0.34, random())];
      const [a, b] = [-2.2 - random() * 0.4, 2.2 + random() * 0.4];
      const shade = mix(0.8, 1.1, random());
      kit.tube([v(a, y, z), v(b, y, z)], [r, r * 0.92], 8, () => ({ colour: BARK, shade }), true);
      for (const [x, way] of [[a - 0.01, -1], [b + 0.012, 1]] as const) {
        const ring = Array.from({ length: 8 }, (_, k) => v(x, y + Math.sin((k / 8) * Math.PI * 2) * r * 0.86, z + Math.cos((k / 8) * Math.PI * 2) * r * 0.86));
        kit.face(way > 0 ? ring.reverse() : ring, { colour: WOOD, shade });
      }
    }
  }
  for (const x of [-1.5, 1.5]) for (const z of [-1.38, 1.38]) kit.post(x, -0.3, z, 1.6, 0.08, 0.07, 5, { colour: BARK, shade: 0.7 });
}

/** Round, mud-walled and thatched. */
function hut(kit: Kit, random: Random): void {
  const mud = pick(["#9a6a48", "#a97a55", "#8a5c42", "#b08a64"].map(hue), random);
  const thatch = hue("#a08a58");
  const sides = 14;
  kit.tube([v(0, -0.6, 0), v(0, 0.35, 0), v(0, 0.36, 0), v(0, 1.75, 0)], [1.85, 1.82, 1.78, 1.74], sides, (k) => ({ colour: mud, shade: k < 0.5 ? 0.72 : 1 }));
  const a = random() * Math.PI * 2;
  const wall = (turn: number, y: number, r: number) => v(Math.cos(turn) * r, y, Math.sin(turn) * r);
  kit.face([wall(a + 0.24, 0, 1.84), wall(a - 0.24, 0, 1.84), wall(a - 0.24, 1.45, 1.82), wall(a + 0.24, 1.45, 1.82)], { colour: hue("#2a1d15") });
  // Layers of straw, each overhanging the next one up
  for (let i = 0; i < 4; i++) {
    const [r0, r1] = [mix(2.45, 0.1, i / 4), mix(2.45, 0.1, (i + 1) / 4)];
    const [y0, y1] = [mix(1.45, 3.35, i / 4), mix(1.45, 3.35, (i + 1) / 4)];
    kit.tube([v(0, y0 - 0.13, 0), v(0, y0, 0), v(0, y1, 0)], [r0 * 0.97 + 0.05, r0 + 0.07, r1], sides, (k, around) => ({ colour: thatch, shade: k < 0.1 ? 0.5 : mix(0.8, 1.1, (around * 7.3 + i * 0.37) % 1) }));
  }
  kit.post(0, 3.2, 0, 0.35, 0.12, 0.05, 5, { colour: thatch, shade: 0.7 });
}

/** What termites build: a leaning, lumpy spire of red earth. */
function mound(kit: Kit, random: Random): void {
  const earth = hue("#a5603a");
  const [height, lean] = [mix(1.5, 2.7, random()), (random() - 0.5) * 0.6];
  const spire = (x: number, z: number, tall: number, wide: number) => {
    const rings = 6;
    const spine = Array.from({ length: rings + 1 }, (_, i) => v(x + lean * (i / rings) ** 1.5 + (random() - 0.5) * 0.08, -0.3 + (tall + 0.3) * (i / rings), z + (random() - 0.5) * 0.1));
    kit.tube(spine, spine.map((_, i) => wide * (1 - (i / rings) ** 1.6 * 0.82) * mix(0.86, 1.14, random())), 8, (k, around) => ({ colour: earth, shade: mix(0.75, 1.08, k) * (around * 4 % 1 < 0.5 ? 0.92 : 1.04) }), true);
  };
  spire(0, 0, height, 0.72);
  spire(0.42, 0.3, height * 0.55, 0.42);
  spire(-0.35, 0.38, height * 0.4, 0.4);
}

/** A ring of stones, crossed logs and flames that only show from dusk on. */
export function campfire(kit: Kit, lit: boolean, random: Random): void {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    kit.box(Math.cos(a) * 0.55, -0.08, Math.sin(a) * 0.55, 0.24, 0.24, 0.24, { colour: hue("#6f6860"), shade: mix(0.8, 1.1, random()) });
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.3;
    kit.tube([v(Math.cos(a) * 0.5, 0.04, Math.sin(a) * 0.5), v(Math.cos(a) * -0.08, 0.45, Math.sin(a) * -0.08)], [0.07, 0.05], 5, () => ({ colour: BARK, shade: lit ? 0.5 : 0.35 }), true);
  }
  if (!lit) return;
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const [x, z, h] = [Math.cos(a) * 0.17, Math.sin(a) * 0.17, mix(0.55, 1.15, random())];
    const side = v(-Math.sin(a), 0, Math.cos(a));
    kit.leaf(v(x, 0.08, z), v(Math.cos(a) * 0.12, 1, Math.sin(a) * 0.12).normalize(), side, h, 0.34, 0, v(0, 1, 0), { colour: hue("#ffc860"), glow: 9 }, { colour: hue("#e8622a"), glow: 6, sway: 0.16 });
  }
}

/** A striped canvas roof on four poles, beside a service van. Three metres square, open to all sides. */
export function awning(kit: Kit, colour: Color): void {
  const white = hue("#ddd8ca");
  for (const x of [-1.6, 1.6]) for (const z of [-1.4, 1.4]) kit.post(x, -0.4, z, z < 0 ? 2.65 : 3, 0.03, 0.03, 4, CHROME);
  const stripes = 7;
  for (let i = 0; i < stripes; i++) {
    const [a, b] = [mix(-1.8, 1.8, i / stripes), mix(-1.8, 1.8, (i + 1) / stripes)];
    const coat: Coat = { colour: i % 2 === 0 ? colour : white };
    kit.face([v(a, 2.62, 1.5), v(b, 2.62, 1.5), v(b, 2.24, -1.6), v(a, 2.24, -1.6)], coat);
    kit.face([v(b, 2.24, -1.6), v(a, 2.24, -1.6), v((a + b) / 2, 1.96, -1.62)], (_p, k) => ({ ...coat, shade: 0.9, sway: k === 2 ? 0.05 : 0 }));
  }
  // Trestle table, a jerry can and a stack of tyres
  kit.box(-0.5, 0.72, 0.5, 1.7, 0.06, 0.7, { colour: WOOD });
  for (const x of [-1.2, 0.2]) kit.box(x, 0, 0.5, 0.07, 0.72, 0.6, { colour: WOOD, shade: 0.7 });
  kit.box(-0.9, 0.78, 0.5, 0.35, 0.24, 0.25, { colour: hue("#a5483c") });
  kit.box(0, 0.78, 0.45, 0.25, 0.3, 0.2, { colour: hue("#50663f") });
  for (let i = 0; i < 4; i++) kit.tube([v(1.1, 0.02 + i * 0.2, 0.7), v(1.1, 0.2 + i * 0.2, 0.7)], [0.32, 0.32], 9, () => ({ colour: hue("#232327"), shade: 1 + (i % 2) * 0.25 }), true);
}
