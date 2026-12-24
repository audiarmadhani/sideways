import { clamp } from "../sim/random";

/** The quietest knock worth its own sound, m/s lost. */
const SOFTEST = 0.55;
const SHORTEST_GAP = 0.09;

/**
 * Turns the stream of per-step impacts into a few separate knocks plus a steady scrape.
 * Dragging along a wall reports a hit on almost every step, which must not sound like gunfire.
 */
export class HitGate {
  /** 0 to 1: how hard the bodywork is being dragged along something. */
  scrape = 0;
  private sum = 0;
  private recent = 0;
  private quiet = 1;

  add(strength: number): void {
    this.sum += strength;
  }

  /** Call once per frame. Returns how hard a new knock is, or 0 if there isn't one. */
  resolve(dt: number, speed: number): number {
    const hit = this.sum;
    this.sum = 0;
    this.quiet += dt;
    this.recent *= Math.exp(-dt * 5);
    // While scraping, only something much harder than the scrape itself is news.
    const knock = hit > SOFTEST + this.scrape * 0.8 && hit > this.recent * 1.4 && this.quiet > SHORTEST_GAP;
    const dragging = hit > 0 ? clamp(0.25 + hit / 1.2, 0, 1) * clamp((speed - 1.5) / 12, 0, 1) : 0;
    this.scrape += (dragging - this.scrape) * (1 - Math.exp(-dt * (dragging > this.scrape ? 22 : 9)));
    if (!knock) return 0;
    this.recent = hit;
    this.quiet = 0;
    return hit;
  }
}
