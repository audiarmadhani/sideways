import type { PropKind, ScatterKind } from "../sim/level";
import type { Impact } from "../sim/simulation";

/** What a car ran into, as far as sound and sparks care. */
export type Struck = "car" | "concrete" | "tyre" | "plastic" | "wood" | "container" | "straw";

const MADE_OF: Record<PropKind | ScatterKind, Struck> = {
  tyre: "tyre", cone: "plastic", block: "plastic", barrel: "plastic", crate: "wood", bale: "straw",
  palm: "wood", broadleaf: "wood", pine: "wood", baobab: "wood", rock: "concrete", container: "container", grandstand: "container",
  car: "container", van: "container", camper: "container", tent: "straw", logs: "wood", hut: "wood", mound: "concrete", post: "wood",
};

export function struckBy({ other, thing }: Pick<Impact, "other" | "thing">): Struck {
  if (other) return "car";
  return thing ? MADE_OF[thing] : "concrete";
}
