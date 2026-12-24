import { Color } from "three";
import type { ThemeName } from "../../sim/track/definition";

export type Random = () => number;
export type Palette = readonly Color[];

const palette = (...hexes: string[]): Palette => hexes.map((h) => new Color(h));

/** Colours that change from one track to the next. Muted, with one accent each: the road and the cars are the bright things. */
export interface Look {
  readonly palm: Palette;
  readonly broadleaf: Palette;
  readonly pine: Palette;
  /** From lush to dry. */
  readonly grass: Palette;
  /** One of these per drift. */
  readonly flowers: Palette;
  readonly shrub: Palette;
  readonly rock: Palette;
  /** Leaves or petals in the air. */
  readonly airborne: Palette;
}

const COAST: Look = {
  palm: palette("#5c8347", "#6f8c4a", "#4c7a55"),
  broadleaf: palette("#3f7467", "#4a7d58", "#5d8049", "#35706c"),
  // The accent here: teal conifers.
  pine: palette("#2b7a75", "#36857d", "#2c6d64"),
  grass: palette("#5f7d48", "#6d874e", "#7e9157", "#979a62"),
  flowers: palette("#d6d1b8", "#c9b55c", "#a89ab4"),
  shrub: palette("#4d6735", "#5b713b", "#456348"),
  rock: palette("#8a7a68", "#988874", "#7b6e60"),
  airborne: palette("#e6d9cf", "#dfe0c8"),
};

const LOOKS: Record<ThemeName, Look> = {
  coast: COAST,
  autumn: {
    ...COAST,
    broadleaf: palette("#a63a24", "#b4562a", "#c07231", "#bd8a38", "#b89a45", "#b0602c"),
    pine: palette("#4a6146", "#56694a", "#a5692f"),
    grass: palette("#8a8344", "#9c8a4a", "#ab8a4d", "#a87a48"),
    flowers: palette("#d2c7ae", "#b9874f"),
    shrub: palette("#7a5a38", "#6b6a3c", "#8c5333"),
    rock: palette("#7f7468", "#8d8072", "#706860"),
    airborne: palette("#b4562a", "#c07231", "#bd8a38", "#a63a24"),
  },
  alpine: {
    ...COAST,
    pine: palette("#3b574f", "#46625a", "#3a5358"),
    grass: palette("#a19d84", "#aea78c", "#97997f", "#b8b196"),
    flowers: palette("#c9c4b8", "#b0a9a0"),
    shrub: palette("#59645a", "#6b665a", "#6a5a50"),
    rock: palette("#7f8288", "#8c8f95", "#73767c"),
    airborne: palette("#ffffff"),
  },
  docks: {
    ...COAST,
    grass: palette("#74793f", "#87854f", "#96905c"),
    shrub: palette("#5f6f42", "#6f7a4c"),
    airborne: palette("#d9d5c8"),
  },
  forest: {
    ...COAST,
    broadleaf: palette("#64804a", "#728a4b", "#87904f", "#58754a"),
    pine: palette("#3c5a47", "#48644a", "#36524a"),
    grass: palette("#59713f", "#6a7a45", "#7f8450", "#8f8a5c"),
    flowers: palette("#8f7f9c", "#c4c2ad", "#a8757f"),
    shrub: palette("#47602f", "#5a6a38", "#6b4f42"),
    rock: palette("#7b7a74", "#8a8780", "#6b6c69"),
    airborne: palette("#d8d6c0", "#c9c08a"),
  },
  savanna: {
    ...COAST,
    broadleaf: palette("#6b7440", "#7c7d45", "#5f6d42"),
    grass: palette("#9a875c", "#a89366", "#b19c70", "#9a8058"),
    flowers: palette("#c98f4e", "#d3c79f", "#b9705a"),
    shrub: palette("#71703f", "#847a48", "#7a6444"),
    palm: palette("#6f8258", "#7d8a63", "#8a8a62"),
    rock: palette("#9a7459", "#a98367", "#86654f"),
    airborne: palette("#cdb888", "#b89f64"),
  },
};

export function lookOf(theme: ThemeName): Look {
  return LOOKS[theme];
}

const NONE = new Color(1, 1, 1);

/** A colour between two neighbours of the palette; `at` runs 0 to 1 over the whole palette. */
export function blendInto(out: Color, colours: Palette, at: number, brightness = 1): void {
  const place = Math.min(0.9999, Math.max(0, at)) * (colours.length - 1);
  const i = Math.floor(place);
  const from = colours[i] ?? NONE;
  out.lerpColors(from, colours[i + 1] ?? from, place - i).multiplyScalar(brightness);
}

export function blend(colours: Palette, at: number, brightness = 1): Color {
  const out = new Color();
  blendInto(out, colours, at, brightness);
  return out;
}

export function pick<T>(options: readonly T[], random: Random): T {
  const found = options[Math.floor(random() * options.length)] ?? options[0];
  if (found === undefined) throw new Error("Nothing to pick from");
  return found;
}
