import { Color, type ColorRepresentation, SRGBColorSpace } from "three";

/**
 * Every triangle of a car names one of these. The shader looks up colour, finish and glow per car,
 * so a whole body is one draw call and lamps are switched by changing a uniform.
 */
export const SLOTS = [
  "paint", "second", "accent", "trim", "dark", "chrome", "metal", "glass", "lens", "headLeft", "headRight",
  "amber", "tail", "reverse", "plate", "rubber", "rim", "rimDark", "seat", "skin", "wood", "sirenRed", "sirenBlue", "gold", "carbon",
] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_INDEX: Readonly<Record<Slot, number>> = Object.freeze(
  // Built from SLOTS itself, so every key is present.
  Object.fromEntries(SLOTS.map((slot, i) => [slot, i])) as Record<Slot, number>,
);

interface Finish {
  readonly colour: ColorRepresentation;
  readonly roughness: number;
  readonly metalness: number;
  /** How much of the sky a clear coat, glass or chrome mirrors when looked at straight on. */
  readonly mirror: number;
}

const FINISHES: Readonly<Record<Slot, Finish>> = {
  paint: { colour: "#ffffff", roughness: 0.24, metalness: 0, mirror: 0.03 },
  second: { colour: "#ffffff", roughness: 0.34, metalness: 0, mirror: 0.03 },
  accent: { colour: "#ffffff", roughness: 0.4, metalness: 0, mirror: 0.05 },
  trim: { colour: "#1d1f22", roughness: 0.75, metalness: 0, mirror: 0.02 },
  dark: { colour: "#0b0c0e", roughness: 0.95, metalness: 0, mirror: 0 },
  chrome: { colour: "#c9ced2", roughness: 0.3, metalness: 0.8, mirror: 0.75 },
  metal: { colour: "#74797d", roughness: 0.5, metalness: 0.55, mirror: 0.15 },
  glass: { colour: "#081016", roughness: 0.1, metalness: 0, mirror: 0.055 },
  lens: { colour: "#e6e9e4", roughness: 0.15, metalness: 0.1, mirror: 0.2 },
  headLeft: { colour: "#d8c48e", roughness: 0.2, metalness: 0, mirror: 0.15 },
  headRight: { colour: "#d8c48e", roughness: 0.2, metalness: 0, mirror: 0.15 },
  amber: { colour: "#f08414", roughness: 0.3, metalness: 0, mirror: 0.1 },
  tail: { colour: "#a3120c", roughness: 0.25, metalness: 0, mirror: 0.1 },
  reverse: { colour: "#d9d8d2", roughness: 0.25, metalness: 0, mirror: 0.1 },
  plate: { colour: "#e9e4cf", roughness: 0.6, metalness: 0, mirror: 0.02 },
  rubber: { colour: "#141516", roughness: 0.92, metalness: 0, mirror: 0 },
  rim: { colour: "#d3d6d8", roughness: 0.35, metalness: 0.35, mirror: 0.2 },
  rimDark: { colour: "#26282b", roughness: 0.6, metalness: 0.3, mirror: 0.03 },
  seat: { colour: "#6b3f26", roughness: 0.8, metalness: 0, mirror: 0.01 },
  skin: { colour: "#f2efe6", roughness: 0.35, metalness: 0, mirror: 0.06 },
  wood: { colour: "#a87945", roughness: 0.85, metalness: 0, mirror: 0 },
  sirenRed: { colour: "#b0140f", roughness: 0.2, metalness: 0, mirror: 0.15 },
  sirenBlue: { colour: "#1238c4", roughness: 0.2, metalness: 0, mirror: 0.15 },
  carbon: { colour: "#1b1d21", roughness: 0.32, metalness: 0.1, mirror: 0.12 },
  gold: { colour: "#b08a3a", roughness: 0.38, metalness: 0.35, mirror: 0.15 },
};

/** Uniform values for one car, indexed by slot. */
export interface Palette {
  readonly colours: readonly Color[];
  /** Light given off. Above 1 blooms. */
  readonly glows: readonly Color[];
  /** Roughness, metalness and mirror, three numbers per slot. */
  readonly finishes: Float32Array;
}

export function createPalette(colour: string): Palette {
  const livery = liveryFor(colour);
  const colours = SLOTS.map((slot) => {
    switch (slot) {
      case "paint": return livery.paint;
      case "second": return livery.second;
      case "accent": return livery.accent;
      default: return new Color(FINISHES[slot].colour);
    }
  });
  const finishes = new Float32Array(SLOTS.flatMap((slot) => {
    const { roughness, metalness, mirror } = FINISHES[slot];
    return [roughness, metalness, mirror];
  }));
  return { colours, glows: SLOTS.map(() => new Color(0)), finishes };
}

/** A second paint that always contrasts with the first, and a warm accent that stands out against it. */
export function liveryFor(colour: string): { paint: Color; second: Color; accent: Color } {
  const paint = new Color(colour);
  const { h, s, l } = paint.getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace);
  const { r, g, b } = paint;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Cream and off-black have a high HSL saturation but no colour to speak of.
  const grey = s * (1 - Math.abs(2 * l - 1)) < 0.16;
  const light = luminance > 0.45;
  const second = light
    ? new Color().setHSL(grey ? 0.61 : h, grey ? 0.22 : 0.35, 0.12, SRGBColorSpace)
    : new Color().setHSL(grey ? 0.11 : h, grey ? 0.3 : 0.25, 0.92, SRGBColorSpace);
  const red = h < 0.07 || h > 0.86, yellow = h < 0.22;
  const accent = new Color(grey ? (light ? "#d8402b" : "#e8a21c") : red ? "#f2b233" : yellow ? "#c93423" : "#f5772a");
  // Under a bright sun and film-like tone mapping pure colours wash out, so they are kept a little deeper.
  for (const c of [paint, second, accent]) deepen(c);
  return { paint, second, accent };
}

function deepen(colour: Color): void {
  const { r, g, b } = colour;
  const mean = (r + g + b) / 3;
  const push = (v: number) => Math.max(0.004, (mean + (v - mean) * 1.18) * 0.8);
  colour.setRGB(push(r), push(g), push(b));
}
