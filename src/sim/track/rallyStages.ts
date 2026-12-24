import type { TrackDef } from "./definition";

/**
 * Loose-surface stages. Laid out on right angles like the circuits, but with corners of every size.
 * Points in the middle of a straight only shape the hills: a crest between two dips throws a car in
 * the air, and the ramps sharpen the crests that should.
 */
export const RALLY_STAGES = [
  {
    id: "timber", name: "Timber Stage", theme: "forest", style: "rally", width: 9, radius: 16, road: "dirt", ground: "grass",
    blurb: "Fast gravel over blind crests, and nobody standing back.",
    points: [
      { x: -45, z: 130, y: 4, width: 10 }, { x: -5, z: 130, y: 8.5, width: 9 }, { x: 45, z: 130, y: 3 }, { x: 80, z: 130, y: 4 },
      { x: 120, z: 130, y: 8, radius: 28 }, { x: 120, z: 60, y: 14.5, radius: 18, width: 8.5 }, { x: 70, z: 60, y: 17, radius: 15, width: 8 },
      { x: 70, z: 5, y: 15, radius: 25, width: 9.5 }, { x: 135, z: 5, y: 19, radius: 15, width: 8.5 }, { x: 135, z: -45, y: 26, width: 9 },
      { x: 135, z: -125, y: 21, radius: 30, width: 9.5 }, { x: 78, z: -125, y: 24, width: 8.5 }, { x: 32, z: -125, y: 19, radius: 13, width: 9 },
      { x: 32, z: -75, y: 15, radius: 13.5, width: 9.5 }, { x: 4, z: -75, y: 13.5, radius: 13.5, width: 9.5 }, { x: 4, z: -125, y: 17, radius: 18, width: 8 },
      { x: -28, z: -125, y: 19.5, width: 8 }, { x: -60, z: -125, y: 16, radius: 17, width: 8 }, { x: -60, z: -103, y: 14, width: 7.5, bridge: true },
      { x: -60, z: -77, y: 13, width: 7.5 }, { x: -60, z: -45, y: 11, radius: 22, width: 9 }, { x: -130, z: -45, y: 8, radius: 26, width: 9.5 },
      { x: -130, z: -8, y: 13, width: 9 }, { x: -130, z: 32, y: 7, radius: 17, width: 8.5 }, { x: -62, z: 32, y: 10, radius: 16, width: 8 },
      { x: -62, z: 82, y: 5, radius: 16, width: 8 }, { x: -130, z: 82, y: 3.5, radius: 17, width: 9 }, { x: -130, z: 130, y: 2.5, radius: 24, width: 10 },
    ],
    ramps: [
      { at: 0.035, height: 0.8, length: 14, fall: 14 }, { at: 0.158, height: 0.5, length: 11, fall: 10 }, { at: 0.336, height: 0.9, length: 14, fall: 14 },
      { at: 0.736, height: 0.7, length: 12, fall: 13 }, { at: 0.796, height: 0.45, length: 10, fall: 9 },
    ],
    lakes: [{ x: 45, z: 97, radius: 23, depth: 3, level: 1.9 }],
    // One comes off the northern ridge, goes under the bridge and leaves to the west. The other steps down through the woods to the lake.
    rivers: [
      {
        points: [
          { x: -18, z: -100, width: 3.5, level: 14.8 }, { x: -32, z: -108, width: 4, level: 14.5 }, { x: -42, z: -110, width: 4.5, level: 14.4 }, { x: -43, z: -103, width: 5.5, level: 14.2, fall: 6 },
          { x: -43, z: -95, width: 10, level: 8.2, depth: 1.8 }, { x: -51, z: -90, width: 7, level: 8.1 }, { x: -62, z: -90, width: 7, level: 7.9 },
          { x: -98, z: -96, width: 7, level: 7.2 }, { x: -145, z: -88, width: 8, level: 6 }, { x: -240, z: -98, width: 9, level: 5 },
        ],
      },
      {
        points: [
          { x: 47, z: -12, width: 4, level: 14.6 }, { x: 51, z: 12, width: 5, level: 14 }, { x: 49, z: 34, width: 5, level: 13.3 }, { x: 50, z: 50, width: 6.5, level: 12.6, fall: 6.6 },
          { x: 50, z: 58, width: 11, level: 6, depth: 1.8 }, { x: 47, z: 68, width: 7.5, level: 5.7, fall: 3.8 }, { x: 45, z: 78, width: 10, level: 1.9, depth: 2 },
        ],
      },
    ],
    terrain: { seed: 71, hills: 6, edge: "ridge" },
    runoff: 0.6,
  },
  {
    id: "reddust", name: "Red Dust", theme: "savanna", style: "rally", width: 9, radius: 16, road: "dirt", ground: "sand",
    blurb: "Baked earth, a ford, one long climb and nobody to tow you out.",
    points: [
      { x: 40, z: 135, y: 4, width: 10 }, { x: -5, z: 135, y: 4.5 }, { x: -45, z: 135, y: 10, width: 9 }, { x: -85, z: 135, y: 4 },
      { x: -130, z: 135, y: 3.5, radius: 34, width: 10 }, { x: -130, z: 70, y: 8, radius: 15, width: 8.5 }, { x: -70, z: 70, y: 9, radius: 14, width: 8 },
      { x: -70, z: 10, y: 11, radius: 20, width: 9 }, { x: -130, z: 10, y: 11.5, radius: 18, width: 9 }, { x: -130, z: -25, y: 14.5, width: 9.5 },
      { x: -130, z: -75, y: 23, width: 9 }, { x: -130, z: -125, y: 26, radius: 28, width: 9.5 }, { x: -92, z: -125, y: 28.5 },
      { x: -55, z: -125, y: 27, radius: 13, width: 8 }, { x: -55, z: -75, y: 27, radius: 13, width: 8.5 }, { x: -28, z: -75, y: 27, radius: 13, width: 8.5 },
      { x: -28, z: -125, y: 27, radius: 16, width: 8.5 }, { x: 15, z: -125, y: 28, width: 9 }, { x: 60, z: -125, y: 22, radius: 30, width: 10 },
      { x: 60, z: -60, y: 17, radius: 15, width: 9 }, { x: 130, z: -60, y: 12, radius: 13.5, width: 9.5 }, { x: 130, z: -32, y: 11, radius: 13.5, width: 9.5 },
      { x: 88, z: -32, y: 13.5, width: 8.5 }, { x: 50, z: -32, y: 8, width: 8.5 }, { x: 10, z: -32, y: 6, radius: 22, width: 9 },
      { x: 10, z: 30, y: 2.2, radius: 18, width: 9.5 }, { x: 40, z: 30, y: 1.3, width: 10 }, { x: 60, z: 30, y: 1.3, width: 10 },
      { x: 90, z: 30, y: 4, radius: 20, width: 9 }, { x: 90, z: 80, y: 7, radius: 16, width: 8.5 }, { x: 130, z: 80, y: 6, radius: 16, width: 8.5 },
      { x: 130, z: 135, y: 4, radius: 26, width: 10 },
    ],
    ramps: [
      { at: 0.064, height: 1, length: 14, fall: 15 }, { at: 0.26, height: 0.45, length: 10, fall: 9 }, { at: 0.346, height: 0.6, length: 12, fall: 12 },
      { at: 0.53, height: 0.5, length: 12, fall: 12 }, { at: 0.698, height: 0.8, length: 13, fall: 14 },
    ],
    lakes: [{ x: 32, z: 86, radius: 21, depth: 2, level: 1 }],
    // A thin fall down a red bluff, then wide and shallow where the road goes through. The road bed there lies at about 1.3.
    rivers: [{
      points: [
        { x: 66, z: -17, width: 3, level: 8.4, depth: 0.6 }, { x: 57, z: -4, width: 3.5, level: 8.1, depth: 0.6 }, { x: 54, z: 11, width: 4.5, level: 7.8, depth: 0.6, fall: 6.1 },
        { x: 52, z: 20, width: 10, level: 1.62, depth: 0.6 }, { x: 50, z: 30, width: 13, level: 1.52, depth: 0.4 },
        { x: 46, z: 47, width: 8, level: 1.3, depth: 0.7 }, { x: 36, z: 74, width: 7, level: 1, depth: 1 },
      ],
      banks: 0.6,
    }],
    // Red towers left standing by the wind.
    landmarks: [
      { x: -20, y: 7, z: 113, size: [2.6, 6, 2.4], yaw: 0.5 }, { x: -20.4, y: 13.2, z: 113.2, size: [3.6, 1.7, 3.2], yaw: 1.7 }, { x: -27, y: 7.5, z: 109, size: [2.2, 5, 2], yaw: 2.2 }, { x: -27.3, y: 12.4, z: 109, size: [2.7, 1.3, 2.9], yaw: 0.4 },
      { x: -14, y: 6, z: 108, size: [3, 3.4, 2.6], yaw: 2.8 },
    ],
    terrain: { seed: 83, hills: 5, edge: "ridge" },
    runoff: 0.6,
  },
] as const satisfies readonly TrackDef[];
