import { type CarId, carSpec } from "../sim/carSpecs";
import { PAINTS } from "./config";
import { h, textOf } from "./dom";
import { choice } from "./widgets";

/** Stands for "whatever colour this car leaves the factory in". */
const FACTORY = "factory";

/** The paint swatches with the name of the chosen one behind them. */
export function paintPicker(onChange: (colour: string) => void) {
  let factoryColour = "";
  const factorySwatch = h("i");
  const stop = choice(
    "Paint", "paints",
    [
      { value: FACTORY, label: "Factory colour", content: [factorySwatch] },
      ...PAINTS.map(({ name, colour }) => ({ value: colour, label: name, content: [h("i", { attrs: { style: `background:${colour}` } })] })),
    ],
    (colour) => onChange(colour === FACTORY ? factoryColour : colour),
  );
  const name = h("span", { class: "paint-name" });
  const setName = textOf(name);
  return {
    stop,
    el: h("div", { class: "paint-row" }, stop.el, name),
    set(car: CarId, colour: string): void {
      factoryColour = carSpec(car).colour;
      factorySwatch.style.background = factoryColour;
      const custom = colour === factoryColour ? undefined : PAINTS.find((p) => p.colour === colour);
      stop.set(custom?.colour ?? FACTORY);
      setName(custom?.name ?? "Factory");
    },
  };
}
