import { CanvasTexture, Color, SRGBColorSpace, type Vector3 } from "three";
import type { Coat, Kit } from "./kit";

const SIZE = 1024;
const HEIGHT = 1536;
const ROW = 96;
/** Width over height of a hoarding. */
export const BOARD_ASPECT = 512 / ROW;

type Emblem = "ring" | "bolt" | "wave" | "leaf" | "star" | "bars";
interface Brand {
  readonly name: string;
  readonly back: string;
  readonly ink: string;
  readonly accent: string;
  readonly emblem: Emblem;
}

/** Made-up sponsors. */
const BRANDS: readonly Brand[] = [
  { name: "OKAPI OIL", back: "#c4a452", ink: "#1d1d20", accent: "#9a5040", emblem: "ring" },
  { name: "WOBBLE WAX", back: "#557f7d", ink: "#fff8e6", accent: "#d2b468", emblem: "wave" },
  { name: "TANTRUM TOOLS", back: "#96503f", ink: "#ffffff", accent: "#1d1d20", emblem: "bolt" },
  { name: "NUBBIN NOODLES", back: "#e2d9c6", ink: "#93484a", accent: "#bf8d52", emblem: "bars" },
  { name: "MOTHLIGHT FM", back: "#4a4562", ink: "#e0d3aa", accent: "#b28296", emblem: "star" },
  { name: "BRISKA TYRES", back: "#1b1d22", ink: "#ffffff", accent: "#b97348", emblem: "ring" },
  { name: "PONDER COLA", back: "#e6e2d8", ink: "#465f86", accent: "#a4565c", emblem: "wave" },
  { name: "FERNWAY", back: "#466851", ink: "#f4ffe6", accent: "#9cae72", emblem: "leaf" },
  { name: "GRUMBLE FUEL", back: "#b87a50", ink: "#231a12", accent: "#fff2d8", emblem: "bolt" },
  { name: "KITE & ANVIL", back: "#50698a", ink: "#ffffff", accent: "#cfb469", emblem: "star" },
];
/** Shipping lines, painted straight on the steel. */
const LINES = ["HALYARD", "BORRO LINE", "NINE GULLS", "TIDEWORKS"] as const;
const HALF_CELLS = [...BRANDS.map((b) => b.name), ...LINES];
const GANTRY_ROW = Math.ceil(HALF_CELLS.length / 2);
const CHEQUER_ROW = GANTRY_ROW + 1;
const RALLY_ROW = CHEQUER_ROW + 1;
const SHEET_ROW = RALLY_ROW + 1;
/** Bed sheets painted at home. */
const SHEETS = ["FLAT OUT!", "SIDEWAYS IS FASTER", "HELLO MUM", "MORE MUD PLEASE"] as const;
const NOTE_ROW = SHEET_ROW + SHEETS.length / 2;
/** Eight small boards to a row: two arrows, a warning, then the distance. */
const NOTES = 8;
const KILOMETRES = NOTES * 2 - 3;

export const BOARD_COUNT = BRANDS.length;

/** Texture area: left, bottom, right, top. */
export type Cell = readonly [number, number, number, number];
const cell = (x: number, row: number, width: number): Cell => [x / SIZE, 1 - ((row + 1) * ROW) / HEIGHT, (x + width) / SIZE, 1 - (row * ROW) / HEIGHT];
const half = (i: number) => cell((i % 2) * 512, Math.floor(i / 2), 512);
export const boardCell = (i: number) => half(i % BRANDS.length);
export const lineCell = (i: number) => half(BRANDS.length + (i % LINES.length));
export const GANTRY_CELL = cell(0, GANTRY_ROW, SIZE);
export const CHEQUER_CELL = cell(0, CHEQUER_ROW, SIZE);
export const RALLY_CELL = cell(0, RALLY_ROW, SIZE);
export const SHEET_COUNT = SHEETS.length;
export const sheetCell = (i: number) => cell((i % 2) * 512, SHEET_ROW + Math.floor(i / 2), 512);
/** Width over height of a small board. */
export const NOTE_ASPECT = SIZE / NOTES / ROW;
const note = (i: number) => cell((i % NOTES) * (SIZE / NOTES), NOTE_ROW + Math.floor(i / NOTES), SIZE / NOTES);
export const ARROW_LEFT_CELL = note(0);
export const ARROW_RIGHT_CELL = note(1);
export const CAUTION_CELL = note(2);
/** One board for every 200 metres. */
export const kilometreCell = (i: number) => note(3 + (i % KILOMETRES));

const PLAIN: Coat = { colour: new Color(1, 1, 1) };

/** A flat picture. `right` and `up` span it from the lower left corner. */
export function picture(kit: Kit, corner: Vector3, right: Vector3, up: Vector3, [l, b, r, t]: Cell, coat: Coat = PLAIN): void {
  const br = corner.clone().add(right);
  kit.face([corner, br, br.clone().add(up), corner.clone().add(up)], coat, [[l, b], [r, b], [r, t], [l, t]]);
}

export function signAtlas(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is unavailable");
  const area = (i: number) => [(i % 2) * 512, Math.floor(i / 2) * ROW] as const;

  const write = (text: string, x: number, y: number, room: number, size: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.font = `italic 900 ${size}px "Arial Black", "Helvetica Neue", sans-serif`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const scale = Math.min(1, room / ctx.measureText(text).width);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, 1);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  BRANDS.forEach((brand, i) => {
    const [x, y] = area(i);
    ctx.fillStyle = brand.back;
    ctx.fillRect(x, y, 512, ROW);
    ctx.fillStyle = brand.accent;
    ctx.fillRect(x, y + ROW - 9, 512, 9);
    drawEmblem(ctx, brand, x + 50, y + 43, 31);
    write(brand.name, x + 98, y + 46, 398, 56, brand.ink);
  });
  LINES.forEach((name, i) => {
    const [x, y] = area(BRANDS.length + i);
    // Transparent areas would need sorting, so the plate is simply white.
    ctx.fillStyle = "#f2f0ea";
    ctx.fillRect(x, y, 512, ROW);
    ctx.fillStyle = "#20242b";
    ctx.fillRect(x, y, 14, ROW);
    write(name, x + 34, y + 50, 460, 72, "#20242b");
  });

  const gantryY = GANTRY_ROW * ROW;
  ctx.fillStyle = "#17181c";
  ctx.fillRect(0, gantryY, SIZE, ROW);
  ctx.fillStyle = "#b2603c";
  for (let i = 0; i < 6; i++) {
    for (const [from, way] of [[24, 1], [SIZE - 24, -1]] as const) {
      const x = from + way * i * 34;
      ctx.beginPath();
      ctx.moveTo(x, gantryY + 20);
      ctx.lineTo(x + way * 16, gantryY + 20);
      ctx.lineTo(x + way * 34, gantryY + ROW / 2);
      ctx.lineTo(x + way * 16, gantryY + ROW - 20);
      ctx.lineTo(x, gantryY + ROW - 20);
      ctx.lineTo(x + way * 18, gantryY + ROW / 2);
      ctx.fill();
    }
  }
  write("START / FINISH", 268, gantryY + ROW / 2 + 3, 490, 70, "#ffffff");

  const square = ROW / 3;
  for (let i = 0; i < SIZE / square; i++) {
    for (let k = 0; k < 3; k++) {
      ctx.fillStyle = (i + k) % 2 === 0 ? "#f4f2ec" : "#141519";
      ctx.fillRect(i * square, CHEQUER_ROW * ROW + k * square, square, square);
    }
  }

  paintRally(ctx);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** What the club and the spectators painted themselves. */
function paintRally(ctx: CanvasRenderingContext2D): void {
  const brush = (text: string, x: number, y: number, room: number, size: number, colour: string) => {
    ctx.save();
    ctx.fillStyle = colour;
    ctx.font = `700 ${size}px "Marker Felt", "Chalkboard SE", "Comic Sans MS", cursive`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.translate(x, y);
    ctx.scale(Math.min(1, room / ctx.measureText(text).width), 1);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  const top = RALLY_ROW * ROW;
  ctx.fillStyle = "#ddd5c0";
  ctx.fillRect(0, top, SIZE, ROW);
  ctx.fillStyle = "#a04a3c";
  ctx.fillRect(0, top, SIZE, 9);
  ctx.fillRect(0, top + ROW - 9, SIZE, 9);
  brush("START", SIZE * 0.25, top + ROW / 2 + 3, 330, 74, "#23283a");
  brush("FINISH", SIZE * 0.75, top + ROW / 2 + 3, 330, 74, "#23283a");
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = (i + Math.floor(i / 4)) % 2 === 0 ? "#23283a" : "#f0ebdc";
    ctx.fillRect(SIZE / 2 - 36 + (i % 4) * 18, top + 21 + Math.floor(i / 4) * 18, 18, 18);
  }

  const inks = ["#8f3a30", "#2f4f74", "#3f5f41", "#6b4a2c"];
  SHEETS.forEach((text, i) => {
    const [x, y] = [(i % 2) * 512, (SHEET_ROW + Math.floor(i / 2)) * ROW];
    ctx.fillStyle = i % 2 === 0 ? "#e4dfd2" : "#d6d3c4";
    ctx.fillRect(x, y, 512, ROW);
    brush(text, x + 256, y + ROW / 2 + 2, 470, 66, inks[i % inks.length] ?? "#23283a");
  });

  const wide = SIZE / NOTES;
  for (let i = 0; i < NOTES * 2; i++) {
    const [x, y] = [(i % NOTES) * wide, (NOTE_ROW + Math.floor(i / NOTES)) * ROW];
    ctx.fillStyle = i < 2 ? "#d9b352" : i === 2 ? "#b5503e" : "#ddd8c8";
    ctx.fillRect(x, y, wide, ROW);
    if (i === 2) brush("!", x + wide / 2, y + ROW / 2 + 4, 60, 92, "#f3ecd9");
    else if (i > 2) brush(`${((i - 2) * 0.2).toFixed(1)} KM`, x + wide / 2, y + ROW / 2 + 4, wide - 18, 50, "#23283a");
    else {
      const way = i === 0 ? -1 : 1;
      const at = (px: number, py: number) => [x + wide / 2 + way * px, y + ROW / 2 + py] as const;
      ctx.strokeStyle = "#23202a";
      ctx.lineWidth = 15;
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(...at(-42, 26));
      ctx.quadraticCurveTo(...at(-38, -6), ...at(36, -4));
      ctx.moveTo(...at(12, -29));
      ctx.lineTo(...at(40, -4));
      ctx.lineTo(...at(12, 23));
      ctx.stroke();
    }
  }
}

function drawEmblem(ctx: CanvasRenderingContext2D, brand: Brand, x: number, y: number, r: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = ctx.strokeStyle = brand.accent;
  ctx.lineWidth = r * 0.34;
  ctx.beginPath();
  switch (brand.emblem) {
    case "ring":
      ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "bolt":
      for (const [px, py] of [[0.25, -1], [-0.6, 0.15], [-0.05, 0.15], [-0.25, 1], [0.6, -0.2], [0.08, -0.2]] as const) ctx.lineTo(px * r, py * r);
      ctx.fill();
      break;
    case "wave":
      for (const row of [-0.55, 0, 0.55]) {
        ctx.moveTo(-r, row * r);
        ctx.bezierCurveTo(-r * 0.4, (row - 0.6) * r, r * 0.4, (row + 0.6) * r, r, row * r);
      }
      ctx.lineWidth = r * 0.24;
      ctx.stroke();
      break;
    case "leaf":
      ctx.moveTo(-r, r * 0.8);
      ctx.quadraticCurveTo(-r, -r, r, -r * 0.8);
      ctx.quadraticCurveTo(r * 0.8, r, -r, r * 0.8);
      ctx.fill();
      break;
    case "star":
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const d = i % 2 === 0 ? r : r * 0.45;
        ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
      }
      ctx.fill();
      break;
    case "bars":
      for (const [i, h] of [0.6, 1, 0.75].entries()) ctx.fillRect((i - 1.4) * r * 0.7, -h * r * 0.9, r * 0.42, h * r * 1.8);
      break;
    default: {
      const unknown: never = brand.emblem;
      throw new Error(`Unknown emblem ${String(unknown)}`);
    }
  }
  ctx.restore();
}
