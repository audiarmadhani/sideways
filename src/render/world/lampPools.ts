import { type IUniform, type Vector3, Vector4 } from "three";

/** How many lamps can light the scenery at once. */
export const POOLS = 8;
/** What a lamp adds to moonlight, which is blue: the two together come out a pale, warm white. */
export const LAMP_GAIN = [7, 4.34, 2.45] as const;

/** The pools of lamplight nearest to the player. The page draws one picture at a time, so there is one of these. */
export const lampPools: { readonly uPools: IUniform<Vector4[]>; readonly uPoolStrength: IUniform<number> } = {
  /** Centre and radius. A radius of 0 is off. */
  uPools: { value: Array.from({ length: POOLS }, () => new Vector4()) },
  uPoolStrength: { value: 0 },
};

/** How much brighter the pools make a place, as poolGain() below has it for green. */
export function poolGainAt(p: Vector3): number {
  let gain = 1;
  for (const pool of lampPools.uPools.value) {
    if (pool.w <= 0) break;
    const k = ((p.x - pool.x) ** 2 + (p.z - pool.z) ** 2) / pool.w ** 2;
    if (k < 1 && Math.abs(p.y - pool.y) <= 3) gain *= 1 + (LAMP_GAIN[1] * lampPools.uPoolStrength.value * (1 - k) ** 2) / (1 + 3 * k);
  }
  return gain;
}

/** Forgets the lamps of the last place. */
export function clearLampPools(): void {
  for (const pool of lampPools.uPools.value) pool.set(0, 0, 0, 0);
  lampPools.uPoolStrength.value = 0;
}

export const LAMP_POOLS_GLSL = /* glsl */ `
  uniform vec4 uPools[${POOLS}];
  uniform float uPoolStrength;
  /** How much brighter the pools of lamplight, which are drawn over the ground, will make this place. */
  vec3 poolGain(vec3 p) {
    vec3 gain = vec3(1.0);
    for (int i = 0; i < ${POOLS}; i++) {
      vec4 pool = uPools[i];
      if (pool.w <= 0.0) break;
      vec2 off = (p.xz - pool.xz) / pool.w;
      float k = dot(off, off);
      if (k >= 1.0 || abs(p.y - pool.y) > 3.0) continue;
      gain *= 1.0 + vec3(${LAMP_GAIN.map((v) => v.toFixed(2)).join(", ")}) * uPoolStrength * (1.0 - k) * (1.0 - k) / (1.0 + 3.0 * k);
    }
    return gain;
  }
`;
