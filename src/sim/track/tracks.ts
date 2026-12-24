import type { TrackDef } from "./definition";
import { RALLY_STAGES } from "./rallyStages";

export const TRACKS = [
  {
    id: "coral", name: "Coral Loop", theme: "coast", style: "circuit", width: 11.5, radius: 10, road: "asphalt", ground: "grass",
    blurb: "Up the sea cliffs, over a viaduct and back down to the beach.",
    points: [
      { x: 0, z: 120, y: 3 }, { x: 80, z: 120, y: 3 }, { x: 130, z: 120, y: 5, radius: 15 }, { x: 130, z: 90, y: 7.5 }, { x: 130, z: 57, y: 15 },
      { x: 130, z: 40, y: 15.5 }, { x: 80, z: 40, y: 18.5 }, { x: 80, z: 0, y: 21 }, { x: 60, z: 0, y: 21, bridge: true }, { x: -8, z: 0, y: 21 },
      { x: -80, z: 0, y: 21.5, radius: 13 }, { x: -80, z: -20, y: 22 }, { x: -80, z: -52, y: 28.5 }, { x: -80, z: -96, y: 29, radius: 15 }, { x: -4, z: -96, y: 29 },
      { x: 25, z: -96, y: 25 }, { x: 25, z: -70, y: 22 }, { x: 8, z: -70, y: 20 }, { x: -40, z: -70, y: 17.5 }, { x: -40, z: -44, y: 14.7 }, { x: -10, z: -44, y: 12.5 }, { x: 25, z: -44, y: 12 },
      { x: 25, z: -12, y: 11.5 }, { x: 25, z: 22, y: 15.5 }, { x: 25, z: 46, y: 11 }, { x: 25, z: 95, y: 11, radius: 13 }, { x: -30, z: 95, y: 11 },
      { x: -30, z: 27, y: 13.5 }, { x: -100, z: 27, y: 13.5, radius: 13 }, { x: -100, z: 56, y: 13 }, { x: -100, z: 92, y: 5 }, { x: -100, z: 120, y: 3, radius: 15 },
      { x: -70, z: 120, y: 3 },
    ],
    ramps: [{ at: 0.6588, height: 0.5, length: 9 }],
    // Two coves that bring the beach up to the start straight. The lagoon behind them is the sea itself.
    lakes: [{ x: -65, z: 87, radius: 18, depth: 3, level: 0.6 }, { x: 86, z: 86, radius: 20, depth: 3, level: 0.6 }],
    // Runs under the viaduct and off the cliff beside the road into the lagoon.
    rivers: [{
      points: [
        { x: 52, z: -34, width: 5, level: 12 }, { x: 46, z: -14, width: 4.5, level: 11.6 }, { x: 44, z: 8, width: 5, level: 11.2 }, { x: 45, z: 28, width: 5.5, level: 10.8 },
        { x: 46, z: 46, width: 7, level: 10.4, fall: 9.8 }, { x: 48, z: 55, width: 14, level: 0.6, depth: 2.5 }, { x: 58, z: 66, width: 18, level: 0.6, depth: 3 }, { x: 74, z: 76, width: 20, level: 0.6, depth: 3 },
      ],
      banks: 1.6,
    }],
    // An arch and three stacks in the sea below the western cliffs, lower than the road above them.
    landmarks: [
      { x: -133, y: 0, z: -88, size: [3.4, 8.5, 3.6], yaw: 0.4 }, { x: -121.5, y: 0, z: -87, size: [3.8, 8.5, 3.4], yaw: 1.3 }, { x: -130, y: 9, z: -87.5, size: [4.6, 3, 3], yaw: 0.2 }, { x: -124.5, y: 9.2, z: -87.3, size: [4.6, 3.1, 3.2], yaw: 2.9 },
      { x: -130, y: -1, z: -66, size: [4, 9, 3.6], yaw: 2 }, { x: -127.5, y: -1, z: -63.5, size: [3.4, 5, 3], yaw: 0.7 },
      { x: -122, y: -1, z: -118, size: [4.4, 7, 4], yaw: 1 }, { x: -84, y: -1, z: -143, size: [4.6, 10, 4.2], yaw: 2.4 }, { x: -79, y: -1, z: -141, size: [3.2, 6, 3.4], yaw: 0.3 },
    ],
    seaLevel: 0.6,
    terrain: { seed: 11, hills: 2.5, edge: "sea" },
    runoff: 1.35,
  },
  {
    id: "maple", name: "Maple Ridge", theme: "autumn", style: "circuit", width: 11, radius: 10, road: "asphalt", ground: "grass",
    blurb: "Over the ridge, round the corkscrew and off the end of a dirt road.",
    points: [
      { x: -54, z: 100, y: 5 }, { x: 10, z: 100, y: 5 }, { x: 46, z: 100, y: 7 }, { x: 46, z: 63, y: 12 }, { x: 80, z: 63, y: 13 },
      { x: 118, z: 63, y: 17, radius: 13 }, { x: 118, z: 36, y: 21, radius: 13 }, { x: 94, z: 36, y: 22.5 }, { x: 72, z: 36, y: 22.5 }, { x: 72, z: 12, y: 22.5 }, { x: 72, z: -11, y: 26.5 },
      { x: 72, z: -32, y: 27 }, { x: 126, z: -32, y: 28 },
      { x: 126, z: -100, y: 30, radius: 16 }, { x: 88, z: -100, y: 30 }, { x: 54, z: -100, y: 24 }, { x: -10, z: -100, y: 24 },
      { x: -10, z: -88, y: 23.5, bridge: true }, { x: -10, z: -48, y: 22 }, { x: -10, z: -30, y: 20.5 }, { x: 30, z: -30, y: 17 }, { x: 30, z: -74, y: 14 },
      { x: -30, z: -74, y: 14, surface: "dirt" }, { x: -56, z: -74, y: 9, surface: "dirt" }, { x: -108, z: -74, y: 9, radius: 14, surface: "dirt" }, { x: -108, z: -14, y: 16, surface: "dirt" },
      { x: -63, z: -14, y: 18 }, { x: -63, z: 22, y: 15 }, { x: -44, z: 22, y: 15, bridge: true }, { x: -12, z: 22, y: 15 }, { x: 9, z: 22, y: 15 }, { x: 9, z: 75, y: 13.5 }, { x: -56, z: 75, y: 13.5 },
      { x: -90, z: 75, y: 6.8 }, { x: -118, z: 75, y: 6, radius: 12.5 }, { x: -118, z: 100, y: 5, radius: 12.5 },
    ],
    ramps: [{ at: 0.3601, height: 0.7, length: 9 }, { at: 0.5884, height: 0.6, length: 9 }, { at: 0.8856, height: 0.5, length: 9 }],
    lakes: [{ x: -92, z: 28, radius: 13, depth: 3, level: 5.7 }],
    // Falls into a gorge, passes under the bridge in front of it and runs west to a tarn.
    rivers: [{
      points: [
        { x: -40, z: -37, width: 8, level: 17.6 }, { x: -33, z: -17, width: 5, level: 17.3 }, { x: -30, z: 1, width: 6.5, level: 17, fall: 9 },
        { x: -30, z: 10, width: 12, level: 8, depth: 2 }, { x: -30, z: 22, width: 7.5, level: 7.8 }, { x: -35, z: 36, width: 7, level: 7.5 }, { x: -50, z: 44, width: 7, level: 7 },
        { x: -70, z: 43, width: 7.5, level: 6.3 }, { x: -90, z: 32, width: 8, level: 5.7 },
      ],
      banks: 1.2,
    }],
    terrain: { seed: 23, hills: 5, edge: "ridge" },
    runoff: 1.35,
  },
  {
    id: "frost", name: "Frostline", theme: "alpine", style: "circuit", width: 12, radius: 11, road: "packedSnow", ground: "snow",
    blurb: "Three decks of hairpins up, one long slide down underneath them.",
    points: [
      { x: -10, z: 105, y: 3 }, { x: 40, z: 105, y: 3 }, { x: 90, z: 105, y: 8 }, { x: 90, z: 79, y: 11.5 }, { x: 64, z: 79, y: 12 },
      { x: -32, z: 79, y: 12.5 }, { x: -56, z: 79, y: 16.5, bridge: true }, { x: -98, z: 79, y: 16.5 }, { x: -118, z: 79, y: 17.5 }, { x: -118, z: 53, y: 21 },
      { x: -98, z: 53, y: 22, bridge: true }, { x: -62, z: 53, y: 22 }, { x: 58, z: 53, y: 21 }, { x: 90, z: 53, y: 23.5 }, { x: 90, z: 27, y: 27 }, { x: 64, z: 27, y: 28 }, { x: 40, z: 27, y: 28 },
      { x: 40, z: -55, y: 29 }, { x: 90, z: -55, y: 30 }, { x: 90, z: -100, y: 31, radius: 14 }, { x: 46, z: -100, y: 31 }, { x: 10, z: -100, y: 24.5 },
      { x: -20, z: -100, y: 24 }, { x: -20, z: -55, y: 23 }, { x: -80, z: -55, y: 23, radius: 13 }, { x: -80, z: -32, y: 22.5 }, { x: -80, z: -2, y: 16 },
      { x: -80, z: 14, y: 15.5 }, { x: -80, z: 44, y: 9 }, { x: -80, z: 66, y: 8.5 }, { x: -80, z: 87, y: 4 }, { x: -80, z: 105, y: 3, radius: 14 },
    ],
    ramps: [{ at: 0.6766, height: 0.6, length: 9 }, { at: 0.8646, height: 0.5, length: 9 }],
    lakes: [{ x: 0, z: -9, radius: 21, depth: 3, level: 18, frozen: true }],
    // A frozen fall on the north shore of the lake.
    rivers: [{
      points: [
        { x: 14, z: -74, width: 5, level: 27.6, depth: 0.1 }, { x: 19, z: -56, width: 5, level: 26.9, depth: 0.1 }, { x: 20, z: -37, width: 6.5, level: 26.4, depth: 0.1, fall: 8.4 },
        { x: 18, z: -28, width: 11, level: 18, depth: 0.1 }, { x: 8, z: -19, width: 10, level: 18, depth: 0.1 },
      ],
      banks: 1.4,
      frozen: true,
    }],
    terrain: { seed: 37, hills: 4, edge: "ridge" },
    runoff: 1.35,
  },
  {
    id: "docks", name: "Dockyard", theme: "docks", style: "circuit", width: 11, radius: 9.5, road: "concrete", ground: "concrete",
    blurb: "Square corners and flyovers above the container stacks. Best at night.",
    points: [
      { x: -50, z: 95, y: 3 }, { x: 50, z: 95, y: 3 }, { x: 50, z: 55, y: 3 }, { x: 74, z: 55, y: 3.5 }, { x: 110, z: 55, y: 8 },
      { x: 110, z: -5, y: 11 }, { x: 70, z: -5, y: 11 }, { x: 70, z: -45, y: 8 }, { x: 115, z: -45, y: 3 }, { x: 115, z: -100, y: 3, radius: 14 },
      { x: 20, z: -100, y: 3 }, { x: 20, z: -55, y: 4 }, { x: -44, z: -55, y: 13.5 }, { x: -95, z: -55, y: 13.5 }, { x: -95, z: 14, y: 13.5 },
      { x: -50, z: 14, y: 13.5 }, { x: -9, z: 14, y: 5 }, { x: 25, z: 14, y: 4 }, { x: 25, z: 40, y: 3 }, { x: -70, z: 40, y: 3 }, { x: -70, z: -100, y: 3 },
      { x: -120, z: -100, y: 3, radius: 13 }, { x: -120, z: -62, y: 3 }, { x: -120, z: -18, y: 10 }, { x: -120, z: 14, y: 10 }, { x: -120, z: 52, y: 3 }, { x: -120, z: 95, y: 3, radius: 13 },
    ],
    ramps: [{ at: 0.5429, height: 0.6, length: 9 }, { at: 0.889, height: 0.7, length: 9 }],
    // A basin for small boats, cut into the quay beside the road.
    lakes: [{ x: 66, z: 24, radius: 15, depth: 5, level: 0.8, walled: true }],
    seaLevel: 0.8,
    terrain: { seed: 53, hills: 0, edge: "quay" },
    runoff: 1.35,
  },
  ...RALLY_STAGES,
] as const satisfies readonly TrackDef[];

export type TrackId = (typeof TRACKS)[number]["id"];

export function trackDef(id: TrackId): TrackDef {
  const found = TRACKS.find((t) => t.id === id);
  if (!found) throw new Error(`Unknown track ${id}`);
  return found;
}
