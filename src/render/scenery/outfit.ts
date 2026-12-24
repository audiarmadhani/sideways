import type { ThemeName } from "../../sim/track/definition";
import type { Random } from "./look";
import type { Hat, Hold } from "./person";

export interface Outfit {
  readonly hat: Hat;
  /** Left open for whoever has nothing with them, who may bring an umbrella. */
  readonly hold?: Hold;
}

type Shares = readonly (readonly [Hat, number])[];
const HOT: Shares = [["sunhat", 0.36], ["scarf", 0.18], ["cap", 0.18]];
const MILD: Shares = [["cap", 0.34], ["scarf", 0.07], ["woolly", 0.06]];
const COLD: Shares = [["woolly", 0.38], ["scarf", 0.17], ["cap", 0.18]];

const WORN: Record<ThemeName, Shares> = { coast: [["cap", 0.3], ["sunhat", 0.16]], autumn: MILD, alpine: COLD, docks: MILD, forest: COLD, savanna: HOT };

/** What someone in the crowd has on their head and in their hand. */
export function outfitFor(theme: ThemeName, random: Random): Outfit {
  let roll = random();
  const hat = WORN[theme].find(([, share]) => (roll -= share) < 0)?.[0] ?? "none";
  const carrying = random();
  if (carrying < 0.05) return { hat, hold: "flag" };
  return carrying < 0.15 ? { hat, hold: "camera" } : { hat };
}
