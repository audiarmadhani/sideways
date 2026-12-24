import type { IUniform, Texture } from "three";

/** Smoke and dust live on this layer, so that the pipeline can draw them apart from everything else. */
export const HAZE_LAYER = 2;

interface Haze {
  /** Whether there is any smoke or dust to draw. */
  any: boolean;
  readonly uniforms: {
    readonly [name: string]: IUniform;
    /** Metres from the camera to whatever is solid, for each pixel of the picture the haze is drawn in. */
    readonly uHazeDistance: IUniform<Texture | null>;
    /** 1 when the haze has a picture of its own, 0 when it is drawn straight into the scene. */
    readonly uHazeApart: IUniform<number>;
  };
}

/**
 * A cloud of dust is dozens of large layers on top of each other, and lighting each of them at full
 * size costs more than the rest of the scene. They are soft, so half the size looks the same. The page
 * draws one picture at a time, so there is one of these.
 */
export const haze: Haze = { any: false, uniforms: { uHazeDistance: { value: null }, uHazeApart: { value: 0 } } };

/** 0 behind something solid, 1 well in front of it. `away` is metres from the camera. */
export const HAZE_GLSL = /* glsl */ `
  uniform highp sampler2D uHazeDistance;
  uniform float uHazeApart;
  float inFront(float away) {
    if (uHazeApart < 0.5) return 1.0;
    return clamp((texelFetch(uHazeDistance, ivec2(gl_FragCoord.xy), 0).r - away) / 0.35, 0.0, 1.0);
  }
`;
