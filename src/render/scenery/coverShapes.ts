import { type BufferGeometry, Color, Vector3 } from "three";
import { mix, seeded } from "../../sim/random";
import { type Coat, Kit, UP } from "./kit";
import type { Random } from "./look";
import { clump } from "./trees";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const WHITE = new Color(1, 1, 1);
const STALK = new Color("#687a3c");
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

const tinted = (shade: number, sway: number): Coat => ({ colour: WHITE, shade, sway, tint: 1 });

interface BladeStyle {
  readonly count: number;
  readonly spread: number;
  readonly height: number;
  readonly width: number;
  /** How far the tips lean out, as a share of the height. */
  readonly lean: number;
  readonly sway: number;
  readonly dark: number;
  /** Bent blades cost three triangles instead of one. */
  readonly bent: boolean;
}

function blades(kit: Kit, random: Random, style: BladeStyle): void {
  for (let i = 0; i < style.count; i++) {
    const a = (i / style.count) * Math.PI * 2 + random() * 1.2;
    const r = Math.sqrt(random()) * style.spread;
    const root = v(Math.cos(a) * r, -0.05, Math.sin(a) * r);
    const face = a + (random() - 0.5) * 2;
    const across = v(-Math.sin(face), 0, Math.cos(face)).multiplyScalar(style.width / 2);
    const height = style.height * mix(0.6, 1.2, random());
    const lean = v(Math.cos(face), 0, Math.sin(face)).multiplyScalar(height * style.lean * mix(0.5, 1.3, random()));
    const normal = UP.clone().addScaledVector(lean, 0.7 / height).normalize();
    const bright = mix(0.92, 1.09, random());
    const tip = root.clone().add(lean).add(v(0, height, 0));
    const low = tinted(bright * style.dark, 0);
    const a0 = kit.vertex(root.clone().sub(across), normal, low);
    const b0 = kit.vertex(root.clone().add(across), normal, low);
    const end = kit.vertex(tip, normal, tinted(bright * 1.12, style.sway));
    if (!style.bent) {
      kit.triangle(a0, b0, end);
      continue;
    }
    const knee = root.clone().addScaledVector(lean, 0.3).add(v(0, height * 0.66, 0));
    const middle = tinted(bright * mix(style.dark, 1.12, 0.6), style.sway * 0.5);
    const a1 = kit.vertex(knee.clone().addScaledVector(across, -0.8), normal, middle);
    const b1 = kit.vertex(knee.clone().addScaledVector(across, 0.8), normal, middle);
    kit.triangle(a0, b0, b1);
    kit.triangle(a0, b1, a1);
    kit.triangle(a1, b1, end);
  }
}

const bladeTuft = (seed: number, style: BladeStyle): BufferGeometry => {
  const kit = new Kit();
  blades(kit, seeded(seed), style);
  return kit.build();
};

export const grass = () => bladeTuft(3, { count: 11, spread: 0.32, height: 0.36, width: 0.1, lean: 0.75, sway: 0.22, dark: 0.6, bent: false });
export const tallGrass = () => bladeTuft(5, { count: 16, spread: 0.24, height: 0.8, width: 0.075, lean: 0.65, sway: 0.45, dark: 0.42, bent: true });

/** Dry grass with pale seed heads that nod on long stalks. */
export function straw(): BufferGeometry {
  const random = seeded(7);
  const kit = new Kit();
  blades(kit, random, { count: 15, spread: 0.36, height: 0.72, width: 0.1, lean: 0.6, sway: 0.42, dark: 0.5, bent: false });
  for (let i = 0; i < 5; i++) {
    const a = i * GOLDEN;
    const out = v(Math.cos(a), 0, Math.sin(a));
    const side = v(-out.z, 0, out.x);
    const height = mix(0.85, 1.15, random());
    const top = out.clone().multiplyScalar(0.3).setY(height);
    const normal = UP.clone().addScaledVector(out, 0.5).normalize();
    kit.leaf(out.clone().multiplyScalar(0.08), top.clone().normalize(), side, height, 0.025, 0, normal, tinted(0.6, 0), tinted(1.1, 0.5));
    kit.leaf(top, out.clone().setY(0.7).normalize(), side, 0.27, 0.05, 0.5, normal, tinted(1, 0.5), tinted(1.25, 0.6));
  }
  return kit.build();
}
/** Spiky, fleshy leaves in a rosette. */
export const spikes = () => bladeTuft(9, { count: 24, spread: 0.16, height: 0.95, width: 0.15, lean: 0.85, sway: 0.16, dark: 0.4, bent: true });

export function reeds(): BufferGeometry {
  const random = seeded(12);
  const kit = new Kit();
  blades(kit, random, { count: 14, spread: 0.34, height: 1.35, width: 0.07, lean: 0.28, sway: 0.6, dark: 0.45, bent: true });
  for (let i = 0; i < 4; i++) {
    const [x, z] = [(random() - 0.5) * 0.5, (random() - 0.5) * 0.5];
    const height = mix(1.1, 1.5, random());
    kit.tube([v(x, 0, z), v(x * 1.3, height, z * 1.3)], [0.014, 0.012], 3, (k) => ({ colour: STALK, sway: 0.5 * k }));
    kit.tube([v(x * 1.3, height, z * 1.3), v(x * 1.36, height + 0.26, z * 1.36)], [0.045, 0.04], 5, () => ({ colour: new Color("#6b3d1c"), sway: 0.54 }), true);
  }
  return kit.build();
}

export function fern(): BufferGeometry {
  const random = seeded(21);
  const kit = new Kit();
  const fronds = 9;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + random() * 0.3;
    const out = v(Math.cos(a), 0, Math.sin(a));
    const side = v(-out.z, 0, out.x);
    const length = mix(0.65, 0.95, random());
    const bright = mix(0.85, 1.15, random());
    const at = (t: number) => out.clone().multiplyScalar(length * t).setY(length * (0.85 * t - 0.72 * t * t));
    const pairs = 4;
    for (let k = 0; k < pairs; k++) {
      const t = mix(0.15, 0.95, k / (pairs - 1));
      for (const s of [-1, 1]) {
        const direction = side.clone().multiplyScalar(s).addScaledVector(out, 0.55).normalize();
        const normal = UP.clone().addScaledVector(out, 0.4).addScaledVector(side, s * 0.3).normalize();
        kit.leaf(at(t), direction, direction.clone().cross(UP).normalize(), 0.36 * Math.sin(Math.PI * mix(0.3, 0.92, t)), 0.18, 0.3, normal, tinted(bright * 0.5, t * 0.16), tinted(bright * mix(0.85, 1.2, t), 0.06 + t * 0.18));
      }
    }
  }
  return kit.build();
}

export function bush(): BufferGeometry {
  const random = seeded(33);
  const kit = new Kit();
  const style = { sprays: 13, leaves: 5, length: 0.38, width: 0.19, droop: 0.2, sway: 0.15 };
  clump(kit, random, v(0, 0.42, 0), v(0.55, 0.45, 0.55), style);
  clump(kit, random, v(0.5, 0.28, 0.2), v(0.4, 0.32, 0.4), { ...style, sprays: 7 });
  clump(kit, random, v(-0.3, 0.25, 0.42), v(0.38, 0.3, 0.38), { ...style, sprays: 7 });
  return kit.build();
}

/** Four or five blooms over a little foliage; the petals take the instance colour. */
export function flowers(): BufferGeometry {
  const random = seeded(44);
  const kit = new Kit();
  const green = (shade: number, sway: number): Coat => ({ colour: STALK, shade, sway });
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + random();
    const direction = v(Math.cos(a), 0.7, Math.sin(a)).normalize();
    kit.leaf(v(0, 0, 0), direction, v(-Math.sin(a), 0, Math.cos(a)), 0.34, 0.09, 0.2, UP, green(0.45, 0), green(0.95, 0.12));
  }
  for (let i = 0; i < 5; i++) {
    const a = i * GOLDEN;
    const r = 0.08 + i * 0.065;
    const centre = v(Math.cos(a) * r, mix(0.3, 0.48, random()), Math.sin(a) * r);
    const size = mix(0.06, 0.09, random());
    const petals = 3;
    const tilt = v(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35).normalize();
    const heart = kit.vertex(centre, tilt, { colour: new Color("#c79f3e"), shade: 0.9, sway: 0.2 });
    const rim = Array.from({ length: petals * 2 }, (_, k) => {
      const t = (k / (petals * 2)) * Math.PI * 2;
      const reach = size * (k % 2 === 0 ? 1.15 : 0.88);
      return kit.vertex(centre.clone().add(v(Math.cos(t) * reach, 0.02 - Math.cos(t - a) * reach * 0.3, Math.sin(t) * reach)), tilt, tinted(k % 2 === 0 ? 1.15 : 0.8, 0.2));
    });
    rim.forEach((id, k) => kit.triangle(heart, id, rim[(k + 1) % rim.length] ?? id));
  }
  return kit.build();
}

/** A scatter of fallen leaves lying on the ground, about 1.6 m across. */
export function litter(): BufferGeometry {
  const random = seeded(55);
  const kit = new Kit();
  const hues = [new Color(1, 1, 1), new Color(1.08, 0.9, 0.8), new Color(0.9, 0.95, 0.85), new Color(1.05, 1.08, 1)];
  for (let i = 0; i < 17; i++) {
    const a = i * GOLDEN;
    const r = Math.sqrt((i + 0.5) / 17) * 0.85;
    const turn = random() * 6.28;
    const direction = v(Math.cos(turn), (random() - 0.35) * 0.4, Math.sin(turn)).normalize();
    const side = v(-Math.sin(turn), (random() - 0.5) * 0.5, Math.cos(turn)).normalize();
    const colour = hues[i % hues.length] ?? WHITE;
    const shade = mix(0.75, 1.2, random());
    const normal = UP.clone().addScaledVector(side, (random() - 0.5) * 0.8).normalize();
    kit.leaf(v(Math.cos(a) * r, 0.045 + random() * 0.05, Math.sin(a) * r), direction, side, 0.25, 0.17, 0, normal, { colour, shade: shade * 0.8, tint: 1 }, { colour, shade, sway: 0.1, tint: 1 });
  }
  return kit.build();
}

/** Bare twigs under a cap of snow. */
export function snowyShrub(): BufferGeometry {
  const random = seeded(66);
  const kit = new Kit();
  clump(kit, random, v(0, 0.3, 0), v(0.42, 0.32, 0.42), { sprays: 11, leaves: 5, length: 0.4, width: 0.11, droop: 0.05, sway: 0.1 });
  for (let i = 0; i < 9; i++) {
    const a = i * GOLDEN;
    const tip = v(Math.cos(a) * 0.55, mix(0.55, 0.9, random()), Math.sin(a) * 0.55);
    kit.tube([v(0, 0, 0), tip], [0.03, 0.01], 3, () => ({ colour: new Color("#6d4a35"), sway: 0.04 }));
    if (i % 2 === 0) kit.tube([tip.clone().add(v(0, -0.02, 0)), tip.clone().add(v(0, 0.08, 0))], [0.05, 0.03], 5, () => ({ colour: new Color("#8e3b38"), sway: 0.05 }), true);
  }
  return kit.build();
}

/** Low scrub: a wide cushion of leaves. Hundreds are in view at once, so there are few leaves and each is broad. */
export function heath(): BufferGeometry {
  const random = seeded(101);
  const kit = new Kit();
  const style = { sprays: 11, leaves: 4, length: 0.36, width: 0.2, droop: 0.1, sway: 0.07 };
  for (const [x, z, size] of [[0.15, -0.1, 0.62], [-0.45, 0.35, 0.48]] as const) clump(kit, random, v(x, 0.1, z), v(size, size * 0.55, size), style);
  return kit.build();
}

/** A tangle of bare thorny twigs with a haze of small leaves. */
export function thornBush(): BufferGeometry {
  const random = seeded(127);
  const kit = new Kit();
  for (let i = 0; i < 11; i++) {
    const a = i * GOLDEN;
    const reach = mix(0.5, 0.95, random());
    const tip = v(Math.cos(a) * reach, mix(0.6, 1.15, random()), Math.sin(a) * reach);
    kit.tube([v(0, 0, 0), tip.clone().multiplyScalar(0.55).add(v(0, 0.12, 0)), tip], [0.035, 0.022, 0.008], 3, (k) => ({ colour: new Color("#8a7458"), shade: mix(0.6, 1.1, k), sway: 0.1 * k }));
    for (let k = 0; k < 9; k++) {
      const at = tip.clone().multiplyScalar(mix(0.6, 1.05, random())).add(v((random() - 0.5) * 0.3, (random() - 0.3) * 0.25, (random() - 0.5) * 0.3));
      const turn = random() * 6.28;
      const direction = v(Math.cos(turn), 0.5, Math.sin(turn)).normalize();
      const shade = mix(0.7, 1.15, random());
      kit.leaf(at, direction, v(-Math.sin(turn), 0, Math.cos(turn)), 0.16, 0.08, 0.1, UP.clone().addScaledVector(tip, 0.5).normalize(), tinted(shade * 0.6, 0.1), tinted(shade, 0.13));
    }
  }
  return kit.build();
}

/** Thick toothed leaves, with a red candle of flowers standing out of them. */
export function aloe(): BufferGeometry {
  const kit = new Kit();
  const random = seeded(139);
  blades(kit, random, { count: 20, spread: 0.12, height: 0.72, width: 0.19, lean: 0.95, sway: 0.04, dark: 0.45, bent: true });
  const stalk = new Color("#8d7a55");
  const flower = new Color("#9c5236");
  kit.tube([v(0, 0.1, 0), v(0.05, 0.95, 0)], [0.025, 0.018], 4, (k) => ({ colour: stalk, sway: 0.08 * k }));
  kit.tube([v(0.05, 0.9, 0), v(0.06, 1.05, 0), v(0.08, 1.3, 0)], [0.035, 0.055, 0.015], 5, (k) => ({ colour: flower, shade: mix(0.8, 1.2, k), sway: 0.08 + 0.04 * k }), true);
  return kit.build();
}

/** A stand of canes, leafy from the waist up. */
export function bamboo(): BufferGeometry {
  const random = seeded(151);
  const kit = new Kit();
  const cane = new Color("#8f9a55");
  for (let i = 0; i < 12; i++) {
    const a = i * GOLDEN;
    const r = Math.sqrt((i + 0.5) / 12) * 0.75;
    const height = mix(3.4, 5.4, random());
    const out = v(Math.cos(a), 0, Math.sin(a));
    const at = (t: number) => out.clone().multiplyScalar(r + t * t * 0.7).setY(t * height - 0.1);
    const sway = (t: number) => t * t * 0.95;
    kit.tube([0, 0.33, 0.66, 1].map(at), [0.045, 0.04, 0.032, 0.012], 4, (k) => ({ colour: cane, shade: mix(0.55, 1, k), sway: sway(k) }));
    for (let k = 0; k < 15; k++) {
      const t = mix(0.32, 1, k / 14);
      const turn = k * GOLDEN + a;
      const direction = v(Math.cos(turn), 0.1, Math.sin(turn)).normalize();
      const side = v(-Math.sin(turn), 0, Math.cos(turn));
      const shade = mix(0.55, 1.15, t) * mix(0.85, 1.15, random());
      kit.leaf(at(t), direction, side, mix(0.75, 0.5, t), 0.15, 0.75, direction.clone().multiplyScalar(0.5).add(UP).normalize(), tinted(shade * 0.55, sway(t)), tinted(shade, sway(t) + 0.14));
    }
  }
  return kit.build();
}

/** Long grass and trailing stems that spill over an edge towards local +Z. */
export function overhang(): BufferGeometry {
  const random = seeded(163);
  const kit = new Kit();
  for (let i = 0; i < 20; i++) {
    const x = (random() - 0.5) * 1.5;
    const reach = mix(0.35, 0.8, random());
    const fall = mix(0.3, 1.5, random() ** 1.5);
    const wide = v(mix(0.035, 0.06, random()), 0, 0);
    const bright = mix(0.8, 1.15, random());
    const spine = [v(x, -0.05, -0.25), v(x, 0.34, reach * 0.35), v(x * 1.05, 0.1, reach), v(x * 1.1, -fall, reach * 1.2)];
    let last: readonly [number, number] | null = null;
    spine.forEach((p, k) => {
      const t = k / 3;
      const coat = tinted(bright * mix(0.45, 1.15, Math.min(1, t * 1.6)), t * 0.32);
      const normal = v(0, 1 - t * 0.6, 0.3 + t * 0.6).normalize();
      const width = wide.clone().multiplyScalar(1 - t * 0.85);
      const pair = [kit.vertex(p.clone().sub(width), normal, coat), kit.vertex(p.clone().add(width), normal, coat)] as const;
      if (last) {
        kit.triangle(last[0], last[1], pair[1]);
        kit.triangle(last[0], pair[1], pair[0]);
      }
      last = pair;
    });
  }
  return kit.build();
}

/* Dockside clutter ------------------------------------------------------------------------------ */

const TIMBER = new Color("#b08a5a");
const IRON = new Color("#3a3f46");

export function pallets(): BufferGeometry {
  const random = seeded(77);
  const kit = new Kit();
  for (let level = 0; level < 4; level++) {
    kit.at((random() - 0.5) * 0.1, level * 0.15, (random() - 0.5) * 0.1, (random() - 0.5) * 0.12, () => {
      const wood = (shade: number): Coat => ({ colour: TIMBER, shade: shade * mix(0.8, 1.1, random()) });
      for (const x of [-0.5, 0, 0.5]) kit.box(x, 0, 0, 0.1, 0.1, 1, wood(0.6));
      for (let i = 0; i < 6; i++) kit.box(0, 0.1, -0.44 + i * 0.176, 1.2, 0.03, 0.12, wood(1));
    });
  }
  return kit.build();
}

export function drums(): BufferGeometry {
  const kit = new Kit();
  for (const [x, z, shade] of [[0, 0, 1], [0.66, 0.1, 0.82], [0.28, 0.6, 1.1], [-0.4, 0.52, 0.9]] as const) {
    const coat = { colour: WHITE, shade, tint: 1 };
    kit.post(x, 0, z, 0.9, 0.29, 0.29, 12, coat);
    for (const y of [0.28, 0.58, 0.86]) kit.post(x, y, z, 0.05, 0.31, 0.31, 12, { ...coat, shade: shade * 0.8 });
    kit.post(x + 0.13, 0.9, z, 0.04, 0.05, 0.05, 6, { colour: IRON });
  }
  return kit.build();
}

/** A coil of rope or steel strip lying on its side. */
export function coil(): BufferGeometry {
  const kit = new Kit();
  for (let level = 0; level < 5; level++) {
    const radius = [0.55, 0.57, 0.55, 0.52, 0.46][level] ?? 0.5;
    const ring = Array.from({ length: 13 }, (_, i) => v(Math.cos((i / 12) * Math.PI * 2) * radius, 0.07 + level * 0.115, Math.sin((i / 12) * Math.PI * 2) * radius));
    kit.tube(ring, ring.map(() => 0.075), 5, () => ({ colour: WHITE, shade: level % 2 === 0 ? 1 : 0.78, tint: 1 }));
  }
  return kit.build();
}

/** A beach umbrella with a towel beside it. */
export function parasol(): BufferGeometry {
  const kit = new Kit();
  const cream = new Color("#e6dcc6");
  kit.post(0, -0.3, 0, 2.5, 0.035, 0.03, 5, { colour: cream });
  const sides = 10;
  const rim = (k: number) => v(Math.cos((k / sides) * Math.PI * 2) * 1.35, 1.75, Math.sin((k / sides) * Math.PI * 2) * 1.35);
  for (let i = 0; i < sides; i++) {
    const coat: Coat = i % 2 === 0 ? { colour: WHITE, tint: 1, sway: 0.03 } : { colour: cream, sway: 0.03 };
    kit.face([rim(i + 1), rim(i), v(0, 2.3, 0)], coat);
  }
  kit.box(1.5, 0.02, 0.2, 0.9, 0.05, 1.9, { colour: WHITE, tint: 1, shade: 0.9 });
  kit.box(1.5, 0.05, 0.75, 0.9, 0.03, 0.25, { colour: cream });
  return kit.build();
}

/** Three small stones. */
export function pebbles(): BufferGeometry {
  const random = seeded(88);
  const kit = new Kit();
  for (const [x, z, size] of [[0, 0, 0.3], [0.36, 0.12, 0.17], [-0.12, 0.34, 0.12]] as const) {
    const ring = (y: number, k: number) => Array.from({ length: 6 }, (_, i) => v(x + Math.cos(i * 1.047 + y) * size * k * mix(0.8, 1.15, random()), y * size, z + Math.sin(i * 1.047 + y) * size * k * mix(0.8, 1.15, random())));
    const [low, high] = [ring(-0.2, 1.05), ring(0.55, 0.8)];
    const top = v(x, size * 0.8, z);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      const [a, b, c, d] = [low[i] ?? top, low[j] ?? top, high[j] ?? top, high[i] ?? top];
      kit.face([b, a, d, c], tinted(mix(0.6, 0.85, random()), 0));
      kit.face([c, d, top], tinted(mix(0.9, 1.15, random()), 0));
    }
  }
  return kit.build();
}
