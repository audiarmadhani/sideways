/**
 * Flight with air drag, in closed form so the GPU can work it out from the time alone:
 * height(t) = (vy + g/k)(1 - e^-kt)/k - (g/k)t. The shaders carry the same formula.
 */
export function heightAfter(t: number, vy: number, gravity: number, drag: number): number {
  const fall = gravity / drag;
  return ((vy + fall) * (1 - Math.exp(-drag * t))) / drag - fall * t;
}

/** Seconds until something thrown from `above` the ground comes down on it. */
export function landingTime(above: number, vy: number, gravity: number, drag: number, longest: number): number {
  let lo = Math.max(0, Math.log(1 + (vy * drag) / gravity) / drag);
  if (!Number.isFinite(lo)) lo = 0;
  let hi = longest;
  if (above + heightAfter(hi, vy, gravity, drag) > 0) return longest;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (above + heightAfter(mid, vy, gravity, drag) > 0) lo = mid;
    else hi = mid;
  }
  return hi;
}

export const FLIGHT = /* glsl */ `
vec3 flight(vec3 from, vec3 velocity, float gravity, float drag, float t) {
  float fall = gravity / drag;
  vec3 p = from + (velocity + vec3(0.0, fall, 0.0)) * (1.0 - exp(-drag * t)) / drag;
  p.y -= fall * t;
  return p;
}
vec3 flightSpeed(vec3 velocity, float gravity, float drag, float t) {
  float fall = gravity / drag;
  return (velocity + vec3(0.0, fall, 0.0)) * exp(-drag * t) - vec3(0.0, fall, 0.0);
}`;
