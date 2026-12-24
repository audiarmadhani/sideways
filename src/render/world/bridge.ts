import { type Material, Mesh, type Object3D, Vector3 } from "three";
import { clamp } from "../../sim/random";
import type { ThemeName } from "../../sim/track/definition";
import type { Terrain } from "../../sim/track/terrain";
import type { Track, TrackSample } from "../../sim/track/track";
import { MeshBuilder, sweep } from "./mesh";
import { type SurfaceContext, surfaceMaterial, type Trash } from "./surface";
import { WALL } from "./walls";

/** Road standing further than this above the ground is open underneath, metres. Lower road gets solid sides. */
const OPEN = 4;
/** Samples between two piers, and how far one may move along to miss a road below. */
const PIER_GAP = 7;
const PIER_SHIFT = [0, 1, -1, 2, -2, 3, -3] as const;
const RIB_GAP = 3;
const BUTTRESS_GAP = 4;
/** Lowest point of the deck below the road. */
const DECK = 1.55;
const SIDES = [-1, 1] as const;
const CONCRETE = 0;
const STEEL = 1;

/** What carries the road where it stands clear of the ground: decks on piers, and solid concrete ramps. */
export function buildBridges(track: Track, terrain: Terrain, context: SurfaceContext, trash: Trash): Object3D[] {
  const builder = new MeshBuilder();
  const steel = track.def.theme === "docks";
  const open = track.samples.map((s) => s.bridge || s.position.y - s.lift - terrain.heightAt(s.position.x, s.position.z) > OPEN);
  for (const run of runsOf(track, open)) {
    const first = run[0]?.index ?? 0;
    const last = run.at(-1)?.index ?? 0;
    // Two more at each end, so the deck reaches solid ground.
    addDeck(builder, track, [track.at(first - 2), track.at(first - 1), ...run, track.at(last + 1), track.at(last + 2)]);
    addAbutment(builder, track, terrain, track.at(first), 1);
    addAbutment(builder, track, terrain, track.at(last), -1);
    addPiers(builder, track, terrain, run, steel);
  }
  if (track.def.style === "circuit") {
    for (const side of SIDES) {
      const drops = track.samples.map((s, i) => (open[i] ? 0 : dropBeside(track, terrain, s, side)));
      for (const run of runsOf(track, drops.map((drop) => drop > 0.5))) addSide(builder, track, run, drops, side);
    }
  }
  if (builder.empty) return [];
  const mesh = new Mesh(trash.keep(builder.build()), trash.keep(deckMaterial(track.def.theme, context)));
  mesh.castShadow = mesh.receiveShadow = true;
  return [mesh];
}

/** Stretches of neighbouring samples. */
function runsOf(track: Track, flags: readonly boolean[]): TrackSample[][] {
  const out: TrackSample[][] = [];
  for (const s of track.samples) {
    if (!flags[s.index]) continue;
    const last = out.at(-1);
    if (last?.at(-1)?.index === s.index - 1) last.push(s);
    else out.push([s]);
  }
  return out;
}

const reach = (track: Track, s: TrackSample) => s.halfWidth + track.def.runoff + WALL.thickness;
/** A point under or beside the road, ramps left out. */
const under = (track: Track, s: TrackSample, over: number, down: number) => track.point(s, over, -down - s.lift);
const level = (s: TrackSample) => s.right.clone().setY(0).normalize();
const flatForward = (s: TrackSample) => s.forward.clone().setY(0).normalize();

/** A box girder: deep beams along both edges, a belly between them, and ribs across it. */
function addDeck(builder: MeshBuilder, track: Track, span: readonly TrackSample[]): void {
  const profile = (s: TrackSample): (readonly [number, number])[] => {
    const out = reach(track, s);
    const half: (readonly [number, number])[] = [[out + 0.14, 0.12], [out + 0.14, 0.46], [out + 0.02, 0.56], [out + 0.02, DECK - 0.12], [out - 0.1, DECK], [out - 0.95, DECK], [out - 1.15, 0.9]];
    return [...half, ...half.toReversed().map(([over, down]) => [-over, down] as const)];
  };
  sweep(builder, {
    rings: span.map((s) => profile(s).map(([over, down]) => under(track, s, over, down))),
    data: (i, j) => [[i * track.spacing, -(profile(span[0] ?? track.at(0))[j]?.[1] ?? 0), CONCRETE, 0]],
  });
  span.forEach((s, i) => {
    if (i % RIB_GAP !== 0) return;
    const half = reach(track, s) - 1;
    builder.box(under(track, s, 0, 1.08), s.right.clone().multiplyScalar(half), s.up.clone().multiplyScalar(0.2), s.forward.clone().multiplyScalar(-0.22), [i * track.spacing + 1, -1.1, CONCRETE, 0]);
  });
}

/** The wall a deck rests on where it leaves the ground. `onto` points along the track, towards the deck. */
function addAbutment(builder: MeshBuilder, track: Track, terrain: Terrain, s: TrackSample, onto: 1 | -1): void {
  const p = s.position;
  const ahead = track.at(s.index + onto * 2).position;
  const foot = Math.min(terrain.heightAt(p.x, p.z), terrain.heightAt(ahead.x, ahead.z)) - 1;
  const top = p.y - s.lift - 0.8;
  if (top - foot < 1.5) return;
  const centre = p.clone().setY((top + foot) / 2);
  builder.box(centre, level(s).multiplyScalar(reach(track, s) - 0.05), new Vector3(0, (top - foot) / 2, 0), flatForward(s).multiplyScalar(-0.7), [0, -2, CONCRETE, 0]);
}

function addPiers(builder: MeshBuilder, track: Track, terrain: Terrain, run: readonly TrackSample[], steel: boolean): void {
  for (let i = Math.min(3, Math.floor(run.length / 2)); i < run.length - 2; i += PIER_GAP) {
    const s = PIER_SHIFT.map((shift) => run[i + shift]).find((at) => at && standsClear(track, at));
    if (!s) continue;
    const ground = (over: number) => {
      const p = under(track, s, over, 0);
      return terrain.heightAt(p.x, p.z);
    };
    const legs = s.halfWidth - 0.6;
    const foot = Math.min(ground(0), ground(legs), ground(-legs));
    const top = s.position.y - s.lift - DECK + 0.1;
    if (top - foot < 1.6) continue;
    if (steel) addTrestle(builder, s, legs, foot, top);
    else addPier(builder, s, legs, foot, top);
  }
}

/** No other road runs where a pier under this sample would stand. */
function standsClear(track: Track, s: TrackSample): boolean {
  return track.samples.every((o) => {
    if (s.position.y - o.position.y < 3) return true;
    const dx = s.position.x - o.position.x;
    const dz = s.position.z - o.position.z;
    const across = level(s);
    // The pier is as wide as the road above it and thin along it.
    const wide = Math.max(0, Math.abs(dx * across.x + dz * across.z) - s.halfWidth);
    const along = Math.max(0, Math.abs(dx * across.z - dz * across.x) - 1.2);
    return Math.hypot(wide, along) > reach(track, o) + 0.6;
  });
}

/** One broad shaft that widens into a crosshead, on a block of its own. */
function addPier(builder: MeshBuilder, s: TrackSample, legs: number, foot: number, top: number): void {
  const across = level(s);
  const along = flatForward(s);
  /** Half widths across and along the road, and a height. */
  const rings: readonly (readonly [number, number, number])[] = [
    [2.5, 1.35, foot - 1.5], [2.5, 1.35, foot + 0.35], [2.35, 1.2, foot + 0.5], [1.75, 0.75, foot + 0.5],
    [1.75, 0.75, top - 1.75], [legs, 0.95, top - 0.7], [legs, 0.95, top],
  ];
  const cut = 0.24;
  // Chamfered corners, counter-clockwise from above.
  const corners = ([wide, thick, y]: readonly [number, number, number]) =>
    ([[wide, -thick + cut], [wide, thick - cut], [wide - cut, thick], [-wide + cut, thick], [-wide, thick - cut], [-wide, -thick + cut], [-wide + cut, -thick], [wide - cut, -thick]] as const).map(([a, b]) =>
      s.position.clone().addScaledVector(across, a).addScaledVector(along, b).setY(y));
  shaft(builder, rings.map(corners), top, CONCRETE);
}

/** Two steel legs on concrete feet, braced crosswise. */
function addTrestle(builder: MeshBuilder, s: TrackSample, legs: number, foot: number, top: number): void {
  const across = level(s);
  const back = flatForward(s).negate();
  const at = (over: number, y: number) => s.position.clone().addScaledVector(across, over).setY(y);
  const beam = (from: Vector3, to: Vector3, thick: number) => {
    const long = to.clone().sub(from).multiplyScalar(0.5);
    const side = long.clone().cross(back).normalize();
    builder.box(from.clone().add(to).multiplyScalar(0.5), long, side.multiplyScalar(-thick), back.clone().multiplyScalar(thick), [0, (from.y + to.y) / 2 - top, STEEL, 0]);
  };
  for (const side of SIDES) {
    builder.box(at(side * legs, foot - 0.3), across.clone().multiplyScalar(0.95), new Vector3(0, 0.75, 0), back.clone().multiplyScalar(0.95), [0, -3, CONCRETE, 0]);
    builder.box(at(side * legs, (foot + top) / 2), across.clone().multiplyScalar(0.3), new Vector3(0, (top - foot) / 2, 0), back.clone().multiplyScalar(0.34), [0, -2, STEEL, 0]);
  }
  builder.box(at(0, top - 0.3), across.clone().multiplyScalar(legs + 0.5), new Vector3(0, 0.34, 0), back.clone().multiplyScalar(0.42), [0, -1, STEEL, 0]);
  // The braces stop above head height, so nothing looks as if it blocks the way.
  const low = Math.max(foot + 0.6, top - 5);
  if (top - low < 2) return;
  beam(at(-legs, low), at(legs, top - 0.6), 0.13);
  beam(at(legs, low), at(-legs, top - 0.6), 0.13);
  beam(at(-legs, low), at(legs, low), 0.15);
}

/** Flat-sided walls between rings of corners, each ring counter-clockwise from above. */
function shaft(builder: MeshBuilder, rings: readonly (readonly Vector3[])[], top: number, kind: number): void {
  for (let j = 0; j < rings.length - 1; j++) {
    const [low = [], high = []] = [rings[j], rings[j + 1]];
    low.forEach((a, k) => {
      const next = (k + 1) % low.length;
      const [b, c, d] = [low[next], high[next], high[k]];
      if (b && c && d) builder.face([a, b, c, d], [k * 1.7, a.y - top - 1, kind, 0]);
    });
  }
}

/** How far the ground lies below the road just behind its wall. */
function dropBeside(track: Track, terrain: Terrain, s: TrackSample, side: -1 | 1): number {
  const ground = [0.8, 2.2].map((beyond) => {
    const p = track.point(s, side * (reach(track, s) + beyond));
    return terrain.heightAt(p.x, p.z);
  });
  return s.position.y - s.lift - Math.min(...ground);
}

/** The plain concrete side of a solid ramp, with buttresses where it is tall. */
function addSide(builder: MeshBuilder, track: Track, run: readonly TrackSample[], drops: readonly number[], side: -1 | 1): void {
  const [first, last] = [run[0], run.at(-1)];
  if (!first || !last) return;
  const whole = [track.at(first.index - 1), ...run, track.at(last.index + 1)];
  // The two extra ones reach as deep as the ramp itself, to close it against a deck.
  const depths = whole.map((_, i) => (drops[whole[clamp(i, 1, whole.length - 2)]?.index ?? 0] ?? 0) + 1);
  const back = WALL.thickness;
  const profile = (i: number) => [[-0.35, -0.04], [back + 0.16, -0.04], [back + 0.16, -0.42], [back + 0.06, -0.52], [back + 0.06, -(depths[i] ?? 1)]] as const;
  const at = (s: TrackSample, over: number, up: number) => {
    const p = track.point(s, side * (s.halfWidth + track.def.runoff + over));
    const edge = track.point(s, side * (s.halfWidth + track.def.runoff));
    return p.setY(edge.y - s.lift + up);
  };
  sweep(builder, {
    rings: whole.map((s, i) => profile(i).map(([over, up]) => at(s, over, up))),
    flip: side < 0,
    data: (i, j) => [[i * track.spacing, profile(i)[j]?.[1] ?? 0, CONCRETE, 0]],
  });
  run.forEach((s, i) => {
    const drop = drops[s.index] ?? 0;
    if (i % BUTTRESS_GAP !== 2 || drop < 1.8) return;
    const tall = (drop + 0.2) / 2;
    builder.box(at(s, back + 0.1, -0.7 - tall), level(s).multiplyScalar(0.26), new Vector3(0, tall, 0), flatForward(s).multiplyScalar(-0.34), [i * track.spacing, -1.5, CONCRETE, 0]);
  });
}

function deckMaterial(theme: ThemeName, context: SurfaceContext): Material {
  return surfaceMaterial(context, {
    name: `deck:${theme}`,
    surface: /* glsl */ `
      // vA: metres along, metres above the road, 0 for concrete or 1 for steel
      vec2 face = vec2(vA.x + (vWorld.x + vWorld.z) * 0.3, vWorld.y);
      float streak = shades(vec2(face.x / 7.0, face.y / 41.0)).r;
      float grain = shades(face / 2.3).g;
      vec3 stone = mix(vec3(0.24, 0.235, 0.225), vec3(0.42, 0.41, 0.385), shades(vWorld.xz / 19.0).a * 0.5 + streak * 0.5);
      stone *= 0.82 + 0.34 * grain;
      stone *= mix(1.0, 0.55, smoothstep(0.55, 0.9, streak));
      // Joints between the lifts it was poured in, and the holes of the shuttering.
      float upright = 1.0 - smoothstep(0.3, 0.6, abs(vUpward.y));
      stone *= 1.0 - 0.45 * band(abs(fract(vWorld.y / 2.4) - 0.5) * 2.4 - 1.2, 0.02) * upright;
      stone *= 1.0 - 0.6 * band(abs(fract(vA.x / 6.0) - 0.5) * 6.0 - 3.0, 0.03);
      // The underside never sees rain or sun.
      stone *= mix(1.0, 0.62, smoothstep(-0.5, -0.9, vUpward.y));
      float rust = smoothstep(0.48, 0.74, shades(face / 5.0).r * 0.6 + shades(vWorld.xz / 3.7 + vWorld.y / 6.0).a * 0.4);
      vec3 steel = mix(vec3(0.090, 0.128, 0.142), vec3(0.150, 0.072, 0.042), rust * 0.85) * (0.8 + 0.4 * grain);
      s.colour = mix(stone, steel, vA.z);
      s.rough = mix(0.86, mix(0.5, 0.85, rust), vA.z);
      #ifdef RAIN
        s.colour *= 0.7;
        s.rough = 0.45;
      #endif
      ${theme === "alpine" ? "#if 1" : "#ifdef SNOW"}
        coverInSnow(s, smoothstep(0.6, 0.95, vUpward.y) * 0.95);
      #endif`,
  });
}
