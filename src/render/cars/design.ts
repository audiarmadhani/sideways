import type { CabinPlan } from "./cabin";
import type { Hull, HullPlan } from "./hull";
import type { Sculptor } from "./sculptor";
import type { WheelStyle } from "./wheel";

type Point = readonly [x: number, y: number, z: number];

/** Everything that makes one body style different from the others. */
export interface Design {
  readonly hull: HullPlan;
  /** Null for an open car. */
  readonly cabin: CabinPlan | null;
  readonly wheel: WheelStyle;
  /** Ends of the exhaust pipes, where flames come out. */
  readonly exhausts: readonly Point[];
  /** Middle of the right-hand lamps. */
  readonly lamps: { readonly head: Point; readonly tail: Point };
  /** Where a stick-on beacon goes. Null when the body has its own light bar. */
  readonly beacon: Point | null;
  /** Adds bumpers, lamps and everything else that isn't a panel. */
  dress(out: Sculptor, hull: Hull): void;
}
