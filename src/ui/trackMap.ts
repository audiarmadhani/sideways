import { BANK, BRIDGE, ICE, JUMP, PAD, SKIDPAD } from "../sim/level";
import { Track } from "../sim/track/track";
import { TRACKS } from "../sim/track/tracks";
import type { Box } from "./nav";

/** The road's height around one lap. */
export interface Profile {
  /** In a box 100 wide and 100 high. */
  readonly path: string;
  /** Metres between the lowest and the highest point. */
  readonly climb: number;
}

/** A plan of a level seen from above, north up, in metres. */
export interface Plan {
  readonly bounds: Box;
  /** The centre line, or the shapes painted on the test pad. */
  readonly path: string;
  /** The stretches that pass over another part of the road. */
  readonly over: string;
  readonly start: string;
  /** Left out where there is no lap. */
  readonly profile?: Profile;
}

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const MARGIN = 9;
/** How much road to redraw on both sides of a crossing, as a share of the plan's longest side. */
const OVERLAP = 0.05;
/** Roads less than this far apart in height don't cross, they only pass close by. */
const DECK = 2.5;
/** Tracks that climb less than this look flatter than the others. */
const TALLEST = 30;

export function trackPlan(track: Track): Plan {
  const { samples } = track;
  const spots = samples.map((s) => s.position);
  const xs = spots.map((p) => p.x);
  const zs = spots.map((p) => p.z);
  const { position, right, halfWidth } = track.at(0);
  const reach = halfWidth * 1.7;
  const bounds: Box = {
    left: Math.min(...xs) - MARGIN, right: Math.max(...xs) + MARGIN,
    top: Math.min(...zs) - MARGIN, bottom: Math.max(...zs) + MARGIN,
  };
  const longest = Math.max(bounds.right - bounds.left, bounds.bottom - bounds.top);
  const decks = upperDecks(spots, halfWidth * 2, Math.ceil((longest * OVERLAP) / track.spacing));
  return {
    bounds,
    path: `${line(spots)}Z`,
    over: decks.map(line).join(""),
    start: line([-reach, reach].map((side) => position.clone().addScaledVector(right, side))),
    profile: profileOf(spots.map((p) => p.y)),
  };
}

const line = (spots: readonly Spot[]) => `M${spots.map((p) => `${p.x.toFixed(1)} ${p.z.toFixed(1)}`).join("L")}`;

/** The pieces of a closed road that lie on top of another piece, each with `extra` more spots at both ends. */
export function upperDecks(spots: readonly Spot[], width: number, extra: number): readonly (readonly Spot[])[] {
  const n = spots.length;
  const upper = new Set<number>();
  spots.forEach((a, i) => {
    for (let j = i + 1; j < n; j++) {
      const b = spots[j];
      if (!b || Math.abs(a.y - b.y) < DECK || (a.x - b.x) ** 2 + (a.z - b.z) ** 2 > (width / 2) ** 2) continue;
      upper.add(a.y > b.y ? i : j);
    }
  });
  const covered = new Set([...upper].flatMap((i) => Array.from({ length: extra * 2 + 1 }, (_, k) => (i + k - extra + n) % n)));
  if (covered.size === n) return [spots];
  const starts = [...covered].filter((i) => !covered.has((i - 1 + n) % n));
  return starts.map((start) => {
    const deck: Spot[] = [];
    for (let i = start; covered.has(i); i = (i + 1) % n) {
      const spot = spots[i];
      if (spot) deck.push(spot);
    }
    return deck;
  });
}

function profileOf(heights: readonly number[]): Profile {
  const low = Math.min(...heights);
  const climb = Math.max(...heights) - low;
  const scale = 100 / Math.max(climb, TALLEST);
  const points = [...heights, heights[0] ?? low].map((y, i) => `${((i / heights.length) * 100).toFixed(1)} ${(100 - (y - low) * scale).toFixed(1)}`);
  return { path: `M${points.join("L")}`, climb };
}

export function testPadPlan(): Plan {
  const { x, z } = PAD;
  const bank = BANK.inner + BANK.width / 2;
  const { center } = BANK;
  return {
    bounds: { left: -x - MARGIN, right: x + MARGIN, top: -z - MARGIN, bottom: z + MARGIN },
    path: [
      `M${-x} ${-z}H${x}V${z}H${-x}Z`,
      `M${SKIDPAD.x - SKIDPAD.radius} ${SKIDPAD.z}a${SKIDPAD.radius} ${SKIDPAD.radius} 0 1 0 ${SKIDPAD.radius * 2} 0a${SKIDPAD.radius} ${SKIDPAD.radius} 0 1 0 ${-SKIDPAD.radius * 2} 0Z`,
      `M${ICE.x - ICE.half} ${ICE.z - ICE.half}h${ICE.half * 2}v${ICE.half * 2}h${-ICE.half * 2}Z`,
      `M${center.x - bank} ${center.z}a${bank} ${bank} 0 0 1 ${bank * 2} 0`,
      `M${BRIDGE.x} -40V60`,
      `M${JUMP.x} -30V50`,
    ].join(""),
    over: "",
    start: "M-10 95H10",
  };
}

function once<T>(make: (id: string) => T): (id: string) => T {
  const made = new Map<string, { readonly value: T }>();
  return (id) => {
    const found = made.get(id) ?? { value: make(id) };
    made.set(id, found);
    return found.value;
  };
}

/** Null for the test pad. */
export const trackFor = once((id): Track | null => {
  const def = TRACKS.find((t) => t.id === id);
  return def ? new Track(def) : null;
});

/** The plan for a track in the menu, worked out on first use. */
export const planFor = once((id): Plan => {
  const track = trackFor(id);
  return track ? trackPlan(track) : testPadPlan();
});
