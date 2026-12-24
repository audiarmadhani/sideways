import { svg } from "./dom";
import type { Plan, Profile } from "./trackMap";

/** Drawn once per level: a dark edge under a light road keeps it readable over anything. */
export function drawPlan(plan: Plan, className: string): SVGSVGElement {
  const { left, top, right, bottom } = plan.bounds;
  const over = plan.over && `<path class="edge over" d="${plan.over}"/><path class="road" d="${plan.over}"/>`;
  return svg(
    `${left} ${top} ${right - left} ${bottom - top}`,
    `<path class="edge" d="${plan.path}"/><path class="road" d="${plan.path}"/>${over}<path class="line" d="${plan.start}"/>`,
    className,
  );
}

/** The lap unrolled from the start line, seen from the side. */
export function drawProfile({ path }: Profile): SVGSVGElement {
  const el = svg("0 0 100 100", `<path class="hill" d="${path}V100H0Z"/><path class="road" d="${path}"/>`, "profile");
  el.setAttribute("preserveAspectRatio", "none");
  return el;
}
