import { svg } from "./dom";

/** The letters are drawn here, 100 units tall, so the name looks the same on every machine. */
const LETTERS: Readonly<Record<string, { readonly width: number; readonly path: string }>> = {
  S: { width: 62, path: "M12 0H62V22H24V39H50L62 51V88L50 100H0V78H38V61H12L0 49V12Z" },
  I: { width: 24, path: "M0 0H24V100H0Z" },
  D: { width: 62, path: "M0 0H48L62 14V86L48 100H0ZM24 22V78H38V22Z" },
  E: { width: 56, path: "M0 0H56V22H24V39H50V61H24V78H56V100H0Z" },
  W: { width: 92, path: "M0 0H24V78H34V20H58V78H68V0H92V88L80 100H12L0 88Z" },
  A: { width: 62, path: "M14 0H48L62 14V100H38V70H24V100H0V14ZM24 22V48H38V22Z" },
  Y: { width: 62, path: "M0 0H24V36H38V0H62V48L52 58H43V100H19V58H10L0 48Z" },
};
const SPACING = 9;
const LEAN = -12;
/** Where the word loses the back end, and how far round it goes. */
const GRIP_LOST = 205;
const SWING = 0.00034;

/** "SIDEWAYS", holding the line for four letters and then stepping out, with the tyre marks to prove it. */
export function wordmark(): SVGSVGElement {
  let x = 0;
  const letters = [..."SIDEWAYS"].map((name) => {
    const letter = LETTERS[name];
    if (!letter) return "";
    const middle = x + letter.width / 2;
    const turn = (Math.atan(slope(middle)) * 180) / Math.PI;
    const markup = `<g transform="translate(${middle.toFixed(1)} ${(100 + drop(middle)).toFixed(1)}) rotate(${turn.toFixed(2)}) skewX(${LEAN}) translate(${-letter.width / 2} -100)"><path d="${letter.path}"/></g>`;
    x += letter.width + SPACING;
    return markup;
  });
  const width = x - SPACING;
  const mark = (offset: number, from: number, to: number) => {
    const points = Array.from({ length: 41 }, (_, i) => {
      const px = from + ((to - from) * i) / 40;
      return `${px.toFixed(1)} ${(100 + offset + drop(px)).toFixed(1)}`;
    });
    return `<path d="M${points.join("L")}"/>`;
  };
  return svg(
    `-16 -26 ${width + 44} 172`,
    `<g class="skids" fill="none" stroke-width="7">${mark(15, 150, width - 8)}${mark(28, 96, width - 30)}</g><g class="letters" fill-rule="evenodd">${letters.join("")}</g>`,
    "wordmark",
  );
}

function drop(x: number): number {
  return -SWING * Math.max(0, x - GRIP_LOST) ** 2;
}
function slope(x: number): number {
  return -2 * SWING * Math.max(0, x - GRIP_LOST);
}
