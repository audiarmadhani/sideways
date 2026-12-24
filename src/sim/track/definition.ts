import type { SurfaceName } from "../surfaces";

/** forest and savanna belong to the rally stages. */
export type ThemeName = "coast" | "autumn" | "alpine" | "docks" | "forest" | "savanna";

export interface TrackPoint {
  readonly x: number;
  readonly z: number;
  /** Road height. */
  readonly y: number;
  /** Road width in metres. Defaults to the track's own width. */
  readonly width?: number;
  /** Corner radius along the centre line. Defaults to the track's own. */
  readonly radius?: number;
  /** The road from this point to the next stands clear of the ground. */
  readonly bridge?: boolean;
  /** What the road is made of from this point to the next. Defaults to the track's own. */
  readonly surface?: SurfaceName;
}

export interface Ramp {
  /** Share of the lap, 0 to 1. Marks the lip. */
  readonly at: number;
  readonly height: number;
  readonly length: number;
  /** Metres of slope back down past the lip, for a natural crest. Leave out for a sheer drop. */
  readonly fall?: number;
}

export interface Lake {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly depth: number;
  /** Height of the water surface. */
  readonly level: number;
  /** Solid ice that can be driven on. */
  readonly frozen?: boolean;
  /** A square basin cut into a harbour floor, with walls instead of banks. The radius is half its side. */
  readonly walled?: boolean;
}

export interface RiverPoint {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  /** Height of the water arriving here. */
  readonly level: number;
  /** Metres of water in the middle. Defaults to 1.4. */
  readonly depth?: number;
  /** The water drops this far here, over a cliff. */
  readonly fall?: number;
}

/** Running water, from its source to where it leaves the map or flows into a lake or the sea. */
export interface River {
  readonly points: readonly RiverPoint[];
  /** Metres the banks rise per metre away from the water. Steep makes a gorge. Defaults to 0.8. */
  readonly banks?: number;
  /** Iced over, apart from a trickle down the falls. */
  readonly frozen?: boolean;
}

/** A rock set down by hand, for the formations that a track is remembered by. */
export interface LandmarkRock {
  readonly x: number;
  readonly z: number;
  /** Height of its middle. */
  readonly y: number;
  /** Half its size along its own axes, metres. */
  readonly size: readonly [number, number, number];
  readonly yaw?: number;
}

export interface TrackDef {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
  readonly theme: ThemeName;
  /**
   * A circuit has painted edges, kerbs and walls all the way round. A rally stage is a loose road
   * through open country: no kerbs, no continuous walls, soft verges and people right at the edge.
   */
  readonly style: "circuit" | "rally";
  readonly width: number;
  readonly road: SurfaceName;
  readonly ground: SurfaceName;
  readonly radius: number;
  /**
   * A closed loop of straights joined by rounded corners, laid out on right angles like slot-car
   * track. The start line is at the first point, driving towards the second.
   */
  readonly points: readonly TrackPoint[];
  /** Kickers built into the road. */
  readonly ramps?: readonly Ramp[];
  readonly lakes?: readonly Lake[];
  readonly rivers?: readonly River[];
  readonly landmarks?: readonly LandmarkRock[];
  /** Height of the sea around the track. Leave out for no sea. */
  readonly seaLevel?: number;
  readonly terrain: {
    readonly seed: number;
    /** Height of the hills between the roads, metres. */
    readonly hills: number;
    /** What happens past the last road: a beach, a harbour wall, or hills. */
    readonly edge: "sea" | "quay" | "ridge";
  };
  /** Metres from the road edge to the wall. A kerb fills the gap. */
  readonly runoff: number;
}
