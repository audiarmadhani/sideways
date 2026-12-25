import type { NameTag } from "../game/contracts";
import { h } from "./dom";

/** Names over other people's cars. The elements are kept and moved, because this runs every frame. */
export class NameTags {
  readonly el = h("div", { class: "tags" });
  private readonly used: { readonly el: HTMLElement; readonly text: HTMLElement; shown: string }[] = [];

  update(tags: readonly NameTag[]): void {
    while (this.used.length < tags.length) {
      const text = h("span");
      const el = h("div", { class: "tag" }, text);
      this.used.push({ el, text, shown: "" });
      this.el.append(el);
    }
    this.used.forEach((slot, i) => {
      const tag = tags[i];
      slot.el.hidden = !tag;
      if (!tag) return;
      const look = `${tag.name}|${tag.colour}|${tag.away}`;
      if (look !== slot.shown) {
        slot.shown = look;
        slot.text.textContent = tag.name;
        slot.el.style.setProperty("--dot", tag.colour);
        slot.el.classList.toggle("away", tag.away);
      }
      slot.el.style.transform = `translate(${(tag.x * innerWidth).toFixed(1)}px, ${(tag.y * innerHeight).toFixed(1)}px)`;
    });
  }
}
