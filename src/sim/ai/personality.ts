import type { Difficulty } from "../../game/contracts";
import type { CarId } from "../carSpecs";

/** What sets one driver apart from another at the same difficulty. */
export interface Personality {
  readonly name: string;
  readonly colour: string;
  readonly car: CarId;
  /** Where they like to race. They turn up elsewhere now and then. */
  readonly home: "circuit" | "rally" | "anywhere";
  /** Share of the cornering grip they use compared with the average driver. */
  readonly pace: number;
  /** The same for braking: above 1 brakes later. */
  readonly bravery: number;
  /** 0 to 1. 1 never makes a mistake. */
  readonly consistency: number;
  /** 0 to 1. How little room they leave and how readily they dive for a gap. */
  readonly aggression: number;
  /** 0 to 1. How much further than the others they hang the tail out. */
  readonly flair: number;
  /** Which side of the ideal line they like, -1 to 1. */
  readonly lane: number;
  /** Seconds to react to the lights. */
  readonly reaction: number;
  readonly seed: number;
}

export const DRIVERS: readonly Personality[] = [
  { name: "Mika", colour: "#ff5da2", car: "sabre", home: "anywhere", pace: 1.01, bravery: 1.02, consistency: 0.7, aggression: 0.6, flair: 0.6, lane: 0, reaction: 0.2, seed: 101 },
  { name: "Otto", colour: "#f2b01e", car: "bruiser", home: "circuit", pace: 0.98, bravery: 1.05, consistency: 0.5, aggression: 0.9, flair: 0.7, lane: 0.05, reaction: 0.14, seed: 102 },
  { name: "Juno", colour: "#33c26b", car: "wasp", home: "circuit", pace: 0.94, bravery: 0.95, consistency: 0.9, aggression: 0.35, flair: 0, lane: 0, reaction: 0.26, seed: 103 },
  { name: "Gus", colour: "#f4efe2", car: "breadbox", home: "anywhere", pace: 1, bravery: 1.03, consistency: 0.8, aggression: 0.8, flair: 0.1, lane: -0.05, reaction: 0.35, seed: 104 },
  { name: "Vera", colour: "#8f6bff", car: "interceptor", home: "anywhere", pace: 0.99, bravery: 0.98, consistency: 0.95, aggression: 0.5, flair: 0.1, lane: 0, reaction: 0.17, seed: 105 },
  { name: "Remy", colour: "#e8492e", car: "pocket", home: "anywhere", pace: 1.02, bravery: 1, consistency: 0.6, aggression: 0.7, flair: 0.4, lane: -0.08, reaction: 0.22, seed: 106 },
  { name: "Sol", colour: "#ff8a3c", car: "sabre", home: "circuit", pace: 0.98, bravery: 0.95, consistency: 0.85, aggression: 0.3, flair: 0.4, lane: 0.1, reaction: 0.3, seed: 107 },
  { name: "Ines", colour: "#26c6da", car: "wasp", home: "circuit", pace: 0.92, bravery: 1.04, consistency: 0.55, aggression: 0.75, flair: 0.2, lane: 0.05, reaction: 0.16, seed: 108 },
  { name: "Kaz", colour: "#2f7de1", car: "interceptor", home: "anywhere", pace: 0.98, bravery: 1, consistency: 0.75, aggression: 0.65, flair: 0.2, lane: -0.05, reaction: 0.24, seed: 109 },
  { name: "Takumi", colour: "#e6e2d6", car: "touge", home: "circuit", pace: 1.03, bravery: 1.03, consistency: 0.8, aggression: 0.5, flair: 0.8, lane: 0, reaction: 0.18, seed: 110 },
  { name: "Hana", colour: "#4a78c9", car: "ronin", home: "anywhere", pace: 0.98, bravery: 1.02, consistency: 0.85, aggression: 0.55, flair: 0.2, lane: 0.05, reaction: 0.2, seed: 111 },
  { name: "Riku", colour: "#d9a521", car: "kitsune", home: "circuit", pace: 1, bravery: 0.99, consistency: 0.65, aggression: 0.6, flair: 0.7, lane: -0.05, reaction: 0.21, seed: 112 },
  { name: "Noor", colour: "#a9b2b8", car: "shogun", home: "circuit", pace: 0.97, bravery: 1.04, consistency: 0.75, aggression: 0.7, flair: 0.5, lane: 0, reaction: 0.24, seed: 113 },
  { name: "Aki", colour: "#274f9e", car: "hayate", home: "rally", pace: 0.99, bravery: 1.02, consistency: 0.8, aggression: 0.6, flair: 0.3, lane: 0.05, reaction: 0.17, seed: 114 },
  { name: "Dario", colour: "#b3261e", car: "veloce", home: "circuit", pace: 0.96, bravery: 1.03, consistency: 0.6, aggression: 0.75, flair: 0.3, lane: 0, reaction: 0.15, seed: 115 },
  { name: "Livia", colour: "#c7d63c", car: "toro", home: "circuit", pace: 0.95, bravery: 0.97, consistency: 0.6, aggression: 0.6, flair: 0.5, lane: 0.08, reaction: 0.28, seed: 116 },
  { name: "Greta", colour: "#6f8791", car: "elfer", home: "circuit", pace: 0.98, bravery: 1.05, consistency: 0.9, aggression: 0.4, flair: 0.2, lane: -0.05, reaction: 0.19, seed: 117 },
  { name: "Zane", colour: "#e3702a", car: "nova", home: "circuit", pace: 0.94, bravery: 1, consistency: 0.7, aggression: 0.65, flair: 0.1, lane: 0, reaction: 0.16, seed: 118 },
  { name: "Anneke", colour: "#dcd3bd", car: "vierrad", home: "rally", pace: 0.99, bravery: 1.04, consistency: 0.8, aggression: 0.6, flair: 0.5, lane: 0, reaction: 0.18, seed: 119 },
  { name: "Rafa", colour: "#3b8a5c", car: "strada", home: "rally", pace: 1, bravery: 0.98, consistency: 0.6, aggression: 0.55, flair: 0.6, lane: 0.05, reaction: 0.2, seed: 120 },
  { name: "Jonas", colour: "#8f2b45", car: "bahn", home: "anywhere", pace: 1, bravery: 1.03, consistency: 0.95, aggression: 0.5, flair: 0.1, lane: 0, reaction: 0.2, seed: 121 },
  { name: "Tilly", colour: "#7d2f3a", car: "pip", home: "rally", pace: 1.02, bravery: 1.02, consistency: 0.8, aggression: 0.7, flair: 0.3, lane: -0.08, reaction: 0.23, seed: 122 },
  { name: "Eero", colour: "#5f7f3a", car: "hayate", home: "rally", pace: 1.01, bravery: 1, consistency: 0.9, aggression: 0.4, flair: 0.4, lane: -0.05, reaction: 0.19, seed: 123 },
  { name: "Moss", colour: "#b78a4e", car: "vierrad", home: "rally", pace: 0.97, bravery: 1, consistency: 0.7, aggression: 0.8, flair: 0.6, lane: 0.08, reaction: 0.25, seed: 124 },
];

/** Drives the player's car home once the race is over. */
export const STAND_IN: Personality = {
  name: "", colour: "#ffffff", car: "pocket", home: "anywhere", pace: 1, bravery: 1, consistency: 1, aggression: 0.3, flair: 0.2, lane: 0, reaction: 0.3, seed: 1,
};

export interface Skill {
  /** Share of the grip used in corners and on the brakes. */
  readonly corner: number;
  readonly brake: number;
  /** Most they push on the straights, as a share of what the car has at low speed. Slides get what they need, or there would be none. */
  readonly throttle: number;
  /** Wheelspin allowed before easing off, 1 being the peak of the tyre. */
  readonly slip: number;
  /** Angle of the slides they aim for in hard corners, degrees. */
  readonly slide: number;
  /** Mistakes per second for a driver with no consistency at all. */
  readonly mistakes: number;
  /** Added to the driver's own reaction to the lights, seconds. */
  readonly doze: number;
  /** Share of the pace given up to wait for a player who is behind. */
  readonly patience: number;
  /** How much harder they try to catch a player who is ahead, as a share. */
  readonly leash: number;
  /** Will they lean on the player when fighting for a corner. */
  readonly leans: boolean;
}

export const SKILL: Readonly<Record<Difficulty, Skill>> = {
  easy: { corner: 0.7, brake: 0.38, throttle: 0.36, slip: 2.7, slide: 24, mistakes: 0.1, doze: 0.35, patience: 0.25, leash: 0.12, leans: false },
  medium: { corner: 0.81, brake: 0.55, throttle: 0.52, slip: 2.7, slide: 24, mistakes: 0.07, doze: 0.2, patience: 0.18, leash: 0.07, leans: false },
  hard: { corner: 0.87, brake: 0.74, throttle: 0.82, slip: 2.7, slide: 25, mistakes: 0.05, doze: 0.08, patience: 0, leash: 0, leans: true },
  expert: { corner: 1, brake: 0.95, throttle: 1, slip: 2.6, slide: 22, mistakes: 0.025, doze: 0, patience: 0, leash: 0, leans: true },
};
