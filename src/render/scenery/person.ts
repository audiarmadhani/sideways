import { type BufferGeometry, Color, Vector3 } from "three";
import { mix } from "../../sim/random";
import { type Coat, Kit } from "./kit";
import type { Finish } from "./material";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const WHITE = new Color(1, 1, 1);
const SHOULDER = { x: 0.185, y: 1.3 } as const;
/** Height of the hip, which is where a seated person folds. */
const HIP = 0.72;
const KNEE = 0.38;

const HAIR = ["#2a1c14", "#5b3a22", "#8a6238", "#b8955c", "#7d3f24", "#8f8b86"];
const CLOTH = ["#a5483c", "#3f6485", "#d8d0bd", "#4f7257", "#c69a45", "#7b5a86", "#30384a", "#c4703f"];
const TROUSERS = ["#2c3446", "#3d4d68", "#4a4038", "#6b6152", "#2b2b2e", "#77695a"];
const FLAGS = ["#b8483c", "#d9b04a", "#4a7596", "#e6e0d2", "#4f8263", "#c77439"];

/** What a vertex belongs to, kept in the third trait channel. Hats and things in the hand only show on those who have them. */
const PART = { skin: 1, hair: 2, trousers: 3, yoke: 4, skirt: 5, pole: 6, flag: 7, camera: 8, flash: 9, umbrella: 10, hat: 20 } as const;
export const HATS = { none: 0, woolly: 1, scarf: 2, cap: 3, sunhat: 4 } as const;
export type Hat = keyof typeof HATS;
export const HOLDS = { nothing: 0, flag: 1, camera: 2, umbrella: 3, marshal: 4 } as const;
export type Hold = keyof typeof HOLDS;
/** Sitting with the legs out in front, or on an edge with the legs hanging down. */
export const SEATS = { standing: 0, ground: 1, ledge: 2 } as const;
export type Seat = keyof typeof SEATS;

/** GLSL that picks one of a few colours by a number from 0 to 1. */
const oneOf = (name: string, hexes: readonly string[]) => {
  const list = hexes.map((h) => `vec3(${new Color(h).toArray().map((c) => c.toFixed(4)).join(", ")})`);
  return `vec3 ${name}(float k) { vec3 all[${list.length}] = vec3[](${list.join(", ")}); return all[int(min(k, 0.999) * ${list.length}.0)]; }`;
};

/**
 * In this geometry the trait channels mean: x arm (-1 left, 1 right), y takes the shirt colour, z the part.
 * `mood` is lean x, lean z, excitement and a random phase. `stance` is running speed, thing held, hat and seat.
 */
export const POSE: NonNullable<Finish["pose"]> = {
  name: "person",
  head: /* glsl */ `
    attribute vec4 mood;
    attribute vec4 stance;
    ${oneOf("hairTone", HAIR)}
    ${oneOf("clothTone", CLOTH)}
    ${oneOf("trouserTone", TROUSERS)}
    ${oneOf("flagTone", FLAGS)}
    vec3 skinTone(float k) { return mix(vec3(0.86, 0.55, 0.38), vec3(0.2, 0.095, 0.05), k * k); }
    float dice(float salt) { return fract(mood.w * salt); }
    bool isPart(float code) { return abs(trait.z - code) < 0.5; }
    void swing(inout vec2 p, float angle) { p = vec2(p.x * cos(angle) + p.y * sin(angle), p.y * cos(angle) - p.x * sin(angle)); }`,
  bend: /* glsl */ `
    float held = stance.y;
    bool wearing = trait.z < ${PART.hat - 0.5} || isPart(${PART.hat}.0 + stance.z);
    bool holding = trait.z < ${PART.pole - 0.5} || trait.z > ${PART.hat - 0.5}
      || ((isPart(${PART.pole}.0) || isPart(${PART.flag}.0)) && (held == ${HOLDS.flag}.0 || held == ${HOLDS.marshal}.0))
      || ((isPart(${PART.camera}.0) || isPart(${PART.flash}.0)) && held == ${HOLDS.camera}.0)
      || (isPart(${PART.umbrella}.0) && held == ${HOLDS.umbrella}.0);
    bool dressed = !isPart(${PART.skirt}.0) || (dice(73.0) < 0.26 && stance.w < 0.5);
    float cheer = mood.z;
    float beat = uTime * (4.5 + mood.w * 2.5) + mood.w * 31.0;
    if (!wearing || !holding || !dressed) transformed = vec3(0.0, 1.2, 0.0);
    else if (isPart(${PART.flash}.0)) {
      // The bulb goes off now and then while there is something to see.
      float shot = step(0.982, fract(uTime * (0.3 + 0.3 * dice(17.0)) + dice(41.0))) * step(0.25, cheer) * step(0.05, uLamps);
      transformed = mix(vec3(0.0, 1.62, -0.5), transformed, shot);
    } else if (trait.x != 0.0) {
      vec2 hinge = vec2(trait.x * ${SHOULDER.x}, ${SHOULDER.y});
      if (held == ${HOLDS.camera}.0) {
        // Both hands up to the eye
        transformed.y -= hinge.y;
        transformed.x -= hinge.x;
        swing(transformed.xy, -trait.x * 0.34);
        transformed.z -= transformed.y * 0.86;
        transformed.y *= 0.42;
        transformed.xy += hinge;
      } else {
        float down = trait.x * 2.93;
        float wave = trait.x * (0.3 + 0.45 * sin(beat * 1.6 + trait.x));
        float raised = clamp(cheer * 1.7 - 0.25 + 0.2 * sin(beat * 0.37), 0.0, 1.0);
        raised = max(raised, step(0.3, length(mood.xy)));
        float a = mix(down, wave, raised);
        if (trait.x > 0.0 && (held == ${HOLDS.flag}.0 || held == ${HOLDS.marshal}.0)) a = 0.35 + sin(beat * 0.9) * mix(0.18, 0.75, cheer);
        vec2 arm = transformed.xy - hinge;
        swing(arm, a);
        transformed.xy = hinge + arm;
        // Pumping while running
        transformed.z += sin(uTime * 13.0 + mood.w * 40.0) * trait.x * min(1.0, stance.x / 5.0) * 0.3 * (1.0 - raised) * step(transformed.y, 1.25);
      }
      if (isPart(${PART.flag}.0)) transformed.z += sin(uTime * 9.0 + transformed.y * 5.0 + transformed.x * 4.0 + mood.w * 20.0) * 0.1;
    } else if (isPart(${PART.trousers}.0)) {
      float side = sign(transformed.x);
      float below = ${HIP} - transformed.y;
      if (stance.w > 0.5) {
        float shin = max(0.0, below - ${KNEE}) * step(1.5, stance.w);
        float thigh = below - shin;
        transformed.z = transformed.z * 0.2 - thigh;
        transformed.y = ${HIP} - shin + position.z * 0.75 - thigh * 0.12 * step(stance.w, 1.5);
        transformed.x += side * thigh * 0.12;
      } else {
        float stride = sin(uTime * 13.0 + mood.w * 40.0) * side * min(1.0, stance.x / 4.5) * 0.95;
        transformed.z -= sin(stride) * below;
        transformed.y += (1.0 - cos(stride)) * below;
      }
    } else if (isPart(${PART.skirt}.0)) transformed.z += sin(uTime * 13.0 + mood.w * 40.0) * min(1.0, stance.x / 4.5) * 0.08;
    if (stance.w > 0.5) transformed.y -= ${HIP - 0.1};
    else transformed.y += abs(sin(beat)) * max(0.0, cheer - 0.35) * 0.55 * step(stance.x, 1.5) + abs(sin(uTime * 13.0 + mood.w * 40.0)) * min(1.0, stance.x / 5.0) * 0.07;`,
  move: /* glsl */ `
    // People in a stand go when the stand goes.
    crown = vec4(bulk.x, bulk.w, bulk.y, 1.0);
    girth = bulk.z;
    float tip = length(mood.xy);
    if (tip > 0.01) {
      vec3 feet = instanceMatrix[3].xyz;
      vec2 away = mood.xy / tip;
      float fall = min(1.0, tip) * 1.25;
      float tall = spot.y - feet.y;
      spot.xz += away * (tall * sin(fall) + 0.7 * smoothstep(0.35, 1.0, tip));
      spot.y = feet.y + tall * cos(fall) + 0.12 * sin(fall);
    }`,
  colour: /* glsl */ `
    float two = dice(61.0);
    if (isPart(${PART.hat + HATS.sunhat}.0)) vColor.rgb = color * mix(vec3(0.62, 0.45, 0.2), vec3(0.7, 0.62, 0.46), dice(91.0));
    else if (trait.z > ${PART.hat - 0.5}) vColor.rgb = color * clothTone(dice(91.0));
    else if (isPart(${PART.skin}.0)) vColor.rgb = color * skinTone(mood.w);
    else if (isPart(${PART.hair}.0)) vColor.rgb = color * hairTone(dice(37.0));
    else if (isPart(${PART.trousers}.0)) vColor.rgb = color * trouserTone(dice(29.0));
    else if (isPart(${PART.skirt}.0)) vColor.rgb = color * clothTone(dice(47.0));
    else if (isPart(${PART.yoke}.0) && two < 0.42) vColor.rgb = color * clothTone(dice(53.0));
    else if (isPart(${PART.flag}.0)) vColor.rgb = color * (stance.y == ${HOLDS.marshal}.0 ? vec3(0.78, 0.5, 0.06) : flagTone(dice(83.0)));
    vThin = vHold = 0.0;
    vGlow = isPart(${PART.flash}.0) ? 14.0 : 0.0;`,
};

/** Someone standing on y = 0 and facing -Z, with every hat and thing to hold; the shader hides what they don't have. */
export function person(detail: "near" | "far", umbrellas: boolean): BufferGeometry {
  const near = detail === "near";
  const kit = new Kit();
  const sides = near ? 6 : 4;
  const white = (shade: number, part: number, sway = 0): Coat => ({ colour: WHITE, shade, glow: part, sway });
  const shirt = (shade: number, part = 0): Coat => ({ colour: WHITE, shade, tint: 1, glow: part });
  const skin = white(1, PART.skin);

  // Two boxes to a leg, so that the knee can bend.
  for (const x of [-0.1, 0.1]) {
    for (const [y, height, deep] of near ? ([[0, 0.36, 0.17], [0.34, 0.4, 0.19]] as const) : ([[0, 0.74, 0.18]] as const)) kit.box(x, y, 0, 0.16, height, deep, white(x > 0 ? 1.15 : 0.95, PART.trousers));
  }
  kit.tube([v(0, 0.7, 0), v(0, 1.05, 0), v(0, 1.18, 0)], [0.2, 0.215, 0.225], sides, (k) => shirt(mix(0.75, 0.95, k)));
  kit.tube([v(0, 1.18, 0), v(0, 1.38, 0), v(0, 1.46, 0)], [0.228, 0.232, 0.1], sides, (k) => shirt(mix(0.98, 1.12, k), PART.yoke), true);
  kit.tube([v(0, 0.28, 0), v(0, 0.62, 0), v(0, 0.86, 0)], [0.31, 0.25, 0.21], sides, (k) => white(mix(0.78, 1.05, k), PART.skirt));
  kit.tube([v(0, 1.42, 0), v(0, 1.52, 0), v(0, 1.72, 0), v(0, 1.92, 0)], [0.08, 0.22, 0.25, 0.14], sides, () => skin, true);
  kit.tube([v(0, 1.62, 0.07), v(0, 1.86, 0.04), v(0, 2.03, 0.02)], [0.25, 0.265, 0.1], sides, (k) => white(mix(0.75, 1.15, k), PART.hair), true);
  if (near) {
    for (const x of [-0.09, 0.09]) {
      kit.face([v(x + 0.03, 1.62, -0.25), v(x - 0.03, 1.62, -0.25), v(x - 0.03, 1.71, -0.255), v(x + 0.03, 1.71, -0.255)], { colour: new Color("#17130f") });
    }
  }
  for (const side of [-1, 1]) {
    // Modelled straight up; the shader swings it down again.
    const arm = (k: number): Coat => ({ colour: WHITE, sway: side, ...(k < 0.7 ? { tint: 1 } : { glow: PART.skin }) });
    const x = side * SHOULDER.x;
    kit.tube([v(x, SHOULDER.y - 0.06, 0), v(x, SHOULDER.y + 0.42, 0), v(x, SHOULDER.y + 0.6, 0)], [0.095, 0.075, 0.065], near ? 5 : 3, arm, true);
  }
  hats(kit, near ? 7 : 5);

  // Along the right arm, so it follows the hand.
  const hand = SHOULDER.y + 0.5;
  kit.tube([v(SHOULDER.x, hand, 0), v(SHOULDER.x, hand + 1.25, 0)], [0.016, 0.014], 3, () => ({ colour: new Color("#8a7a62"), sway: 1, glow: PART.pole }));
  const columns = near ? 4 : 2;
  for (let i = 0; i < columns; i++) {
    const [a, b] = [i / columns, (i + 1) / columns].map((t) => SHOULDER.x + 0.02 + t * 0.95);
    if (a === undefined || b === undefined) continue;
    kit.face([v(a, hand + 0.6, 0), v(b, hand + 0.6, 0), v(b, hand + 1.22, 0), v(a, hand + 1.22, 0)], white(i % 2 === 0 ? 1.05 : 0.9, PART.flag, 1));
  }
  const black = new Color("#1b1c20");
  kit.box(0, 1.56, -0.36, 0.24, 0.15, 0.12, { colour: black, glow: PART.camera });
  kit.post(0, 1.6, -0.45, 0.07, 0.05, 0.05, 4, { colour: black, shade: 1.8, glow: PART.camera });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    const [c, s] = [Math.cos(a) * 0.62, Math.sin(a) * 0.62];
    kit.face([v(-c, 1.62 - s, -0.5), v(s * 0.16, 1.62 - c * 0.16, -0.5), v(c, 1.62 + s, -0.5), v(-s * 0.16, 1.62 + c * 0.16, -0.5)], white(1, PART.flash));
  }
  if (umbrellas) {
    kit.post(0.2, 1.2, -0.1, 1.05, 0.014, 0.014, 4, { colour: new Color("#2a2c30"), glow: PART.umbrella });
    const rim = (k: number) => v(0.2 + Math.cos((k / 8) * Math.PI * 2) * 0.72, 2.12, -0.1 + Math.sin((k / 8) * Math.PI * 2) * 0.68);
    for (let i = 0; i < 8; i++) kit.face([rim(i + 1), rim(i), v(0.2, 2.45, -0.1)], shirt(i % 2 === 0 ? 1.15 : 0.82, PART.umbrella));
  }
  return kit.build();
}

function hats(kit: Kit, sides: number): void {
  const cloth = (hat: Exclude<Hat, "none">, shade: number): Coat => ({ colour: WHITE, shade, glow: PART.hat + HATS[hat] });
  // Woolly, with a turned-up edge and a bobble
  kit.tube([v(0, 1.79, 0.02), v(0, 1.9, 0.02)], [0.295, 0.29], sides, () => cloth("woolly", 1.35));
  kit.tube([v(0, 1.88, 0.02), v(0, 2, 0.03), v(0, 2.08, 0.04)], [0.28, 0.25, 0.15], sides, (k) => cloth("woolly", mix(0.85, 1.05, k)), true);
  kit.tube([v(0, 2.07, 0.05), v(0, 2.13, 0.05), v(0, 2.2, 0.05)], [0.06, 0.095, 0.05], 5, () => cloth("woolly", 1.7), true);
  // A headscarf comes down over the ears and is knotted at the back.
  kit.tube([v(0, 1.5, 0.09), v(0, 1.72, 0.07), v(0, 1.92, 0.04), v(0, 2.07, 0.03)], [0.2, 0.275, 0.285, 0.12], sides, (k) => cloth("scarf", mix(0.75, 1.15, k)), true);
  kit.face([v(-0.09, 1.62, 0.33), v(0.09, 1.62, 0.33), v(0.13, 1.36, 0.36), v(-0.13, 1.36, 0.36)].reverse(), cloth("scarf", 0.9));
  // Cap with a peak
  kit.tube([v(0, 1.8, 0.02), v(0, 1.95, 0.02), v(0, 2.09, 0.03)], [0.29, 0.285, 0.13], sides, (k) => cloth("cap", mix(0.8, 1.1, k)), true);
  kit.face([v(-0.2, 1.84, -0.2), v(0.2, 1.84, -0.2), v(0.14, 1.8, -0.47), v(-0.14, 1.8, -0.47)], cloth("cap", 0.72));
  // Wide brim, pale straw rather than the colour of the cloth
  kit.tube([v(0, 1.82, 0.02), v(0, 1.86, 0.02), v(0, 1.88, 0.02), v(0, 2.06, 0.02)], [0.56, 0.5, 0.27, 0.2], sides, (k) => cloth("sunhat", mix(0.85, 1.1, k)), true);
}
