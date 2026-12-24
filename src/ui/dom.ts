interface Props {
  readonly class?: string;
  readonly text?: string;
  readonly attrs?: Readonly<Record<string, string>>;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: readonly (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  for (const [name, value] of Object.entries(props.attrs ?? {})) el.setAttribute(name, value);
  if (props.text !== undefined) el.textContent = props.text;
  el.append(...children);
  return el;
}

/** Decorative drawing from trusted markup. Hidden from screen readers. */
export function svg(viewBox: string, markup: string, className = ""): SVGSVGElement {
  const el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  el.setAttribute("viewBox", viewBox);
  el.setAttribute("aria-hidden", "true");
  if (className) el.setAttribute("class", className);
  el.innerHTML = markup;
  return el;
}

/** Remembers what it last wrote, so writing the same value every frame costs nothing. */
export function cached<T>(write: (value: T) => void): (value: T) => void {
  let known = false;
  let last: T | undefined;
  return (value) => {
    if (known && value === last) return;
    known = true;
    last = value;
    write(value);
  };
}

export function textOf(el: HTMLElement): (text: string) => void {
  const node = document.createTextNode("");
  el.replaceChildren(node);
  return cached((text) => {
    node.data = text;
  });
}

export function shownIf(el: HTMLElement): (shown: boolean) => void {
  return cached((shown) => {
    el.hidden = !shown;
  });
}

export function classIf(el: Element, name: string): (on: boolean) => void {
  return cached((on) => el.classList.toggle(name, on));
}

export function transformOf(el: HTMLElement | SVGElement): (transform: string) => void {
  return cached((transform) => {
    el.style.transform = transform;
  });
}

/** Matches when the player asked their system for less motion. */
export const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Plays a one-off animation from the start, unless the player asked for less motion. */
export function play(el: Element, frames: Keyframe[], ms: number, easing = "cubic-bezier(0.16, 1, 0.3, 1)"): void {
  if (!calm.matches) el.animate(frames, { duration: ms, easing });
}
