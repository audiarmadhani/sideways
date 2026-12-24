import { type CarSetup, STOCK } from "../sim/parts";
import type { DriveType } from "./carStats";

/** A whole car in one go. */
export interface Build {
  readonly name: string;
  readonly blurb: string;
  /** Depends on which wheels the car drives when stock. */
  readonly setup: (drive: DriveType) => CarSetup;
}

export const BUILDS: readonly Build[] = [
  {
    name: "Street", blurb: "Quicker everywhere and still allowed on the road.",
    setup: () => ({ engine: "street", drivetrain: "stock", tyres: "street", suspension: "sport", brakes: "sport", aero: "street", weight: "stock" }),
  },
  {
    name: "Drift", blurb: "Drives the back wheels only, and those are optional.",
    setup: (drive) => ({ engine: "sport", drivetrain: drive === "rear" ? "locked" : "rear", tyres: "drift", suspension: "sport", brakes: "sport", aero: "street", weight: "light" }),
  },
  {
    name: "Rally", blurb: "Sits high, pulls with all four and doesn't mind mud.",
    setup: (drive) => ({ engine: "sport", drivetrain: drive === "all" ? "stock" : "all", tyres: "gravel", suspension: "rally", brakes: "sport", aero: "none", weight: "light" }),
  },
  {
    name: "Track", blurb: "Everything the rulebook allows. Bring dry weather.",
    setup: () => ({ engine: "race", drivetrain: "stock", tyres: "slick", suspension: "race", brakes: "race", aero: "track", weight: "race" }),
  },
  { name: "Back to stock", blurb: "As it left the factory. No questions asked.", setup: () => STOCK },
];
