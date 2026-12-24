import { h } from "./dom";
import type { Screen } from "./nav";

export interface Page {
  readonly el: HTMLElement;
  readonly screen: Screen;
}

/** The dark slanted panel every menu lives on, with the livery stripes down its edge. */
export function slab(className: string, ...children: readonly Node[]): HTMLElement {
  return h(
    "section",
    { class: `slab ${className}` },
    h("div", { class: "slab-back", attrs: { "aria-hidden": "true" } }, h("i"), h("i"), h("i")),
    h("div", { class: "slab-body" }, ...children),
  );
}
