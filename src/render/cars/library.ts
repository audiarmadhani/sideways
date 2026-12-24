import { type BufferGeometry, CylinderGeometry } from "three";
import type { BodyStyle } from "../../sim/carSpecs";
import type { CarSetup } from "../../sim/parts";
import { coupe } from "./bodies/coupe";
import { hatch } from "./bodies/hatch";
import { muscle } from "./bodies/muscle";
import { roadster } from "./bodies/roadster";
import { sedan } from "./bodies/sedan";
import { van } from "./bodies/van";
import { touge } from "./bodies/touge";
import { ronin } from "./bodies/ronin";
import { kitsune } from "./bodies/kitsune";
import { shogun } from "./bodies/shogun";
import { hayate } from "./bodies/hayate";
import { veloce } from "./bodies/veloce";
import { toro } from "./bodies/toro";
import { elfer } from "./bodies/elfer";
import { nova } from "./bodies/nova";
import { vierrad } from "./bodies/vierrad";
import { strada } from "./bodies/strada";
import { bahn } from "./bodies/bahn";
import { pip } from "./bodies/pip";
import { buildCabin } from "./cabin";
import type { Design } from "./design";
import { Hull, type HullPlan } from "./hull";
import { type CarGeometry, Sculptor } from "./sculptor";
import { block } from "./shapes";
import { fitUpgrades } from "./upgrades";
import { buildWheel } from "./wheel";

const DESIGNS: Readonly<Record<BodyStyle, Design>> = { hatch, coupe, muscle, van, roadster, sedan, touge, ronin, kitsune, shogun, hayate, veloce, toro, elfer, nova, vierrad, strada, bahn, pip };

export interface Model {
  readonly design: Design;
  readonly body: CarGeometry;
  readonly wheel: BufferGeometry;
  /** Simplified see-through version, for when scenery covers the car. */
  readonly shell: BufferGeometry;
}

const models = new Map<string, Model>();

/** Undamaged geometry, shared by every car that looks the same. It is slow to build and small, so it is kept for good. */
export function carModel(style: BodyStyle, setup: CarSetup): Model {
  const key = [style, setup.engine, setup.tyres, setup.aero, setup.weight].join();
  const known = models.get(key);
  if (known) return known;
  const design = DESIGNS[style];
  const model = { design, body: buildBody(style, design, setup), wheel: buildWheel(design.wheel, setup.tyres), shell: buildShell(design) };
  models.set(key, model);
  return model;
}

function buildBody(style: BodyStyle, design: Design, setup: CarSetup): CarGeometry {
  const out = new Sculptor();
  const hull = new Hull(setup.weight === "race" ? withCarbonBonnet(design.hull) : design.hull);
  hull.build(out);
  if (design.cabin) buildCabin(out, hull, design.cabin);
  design.dress(out, hull);
  // An open car has its roll hoop in the spoiler's place, which has to stay.
  if (design.cabin && setup.aero !== "none") out.remove("spoiler");
  fitUpgrades(out, hull, style, design, setup);
  return out.finish();
}

function withCarbonBonnet(plan: HullPlan): HullPlan {
  const [from, to] = plan.bonnet;
  const outermost = plan.lines[0] ?? 0;
  return { ...plan, slot: (cell) => (cell.zone === "top" && cell.z > from && cell.z < to && cell.x < outermost ? "carbon" : plan.slot(cell)) };
}

function buildShell({ hull: plan, cabin, lamps }: Design): BufferGeometry {
  const out = new Sculptor();
  const hull = new Hull(plan);
  hull.buildShell(out, cabin && [cabin.base.front, cabin.base.rear]);
  if (cabin) buildCabin(out, hull, { ...cabin, frame: "paint", roofSlot: () => "paint" });
  // Pale lamps in front and red ones behind say which way the car points.
  out.addPair(block(0.34, 0.12, 0.16, 0), "headLeft", { at: lamps.head });
  out.addPair(block(0.34, 0.12, 0.16, 0), "tail", { at: lamps.tail });
  return out.geometry();
}

/** Stick-on magnetic beacon for cars that were never meant to have a siren. */
export function buildBeacon([x, y, z]: readonly [number, number, number]): BufferGeometry {
  const out = new Sculptor();
  out.add(block(0.42, 0.04, 0.2, 0.012), "trim", { at: [x, y + 0.02, z] });
  out.add(new CylinderGeometry(0.06, 0.08, 0.13, 10), "sirenRed", { at: [x - 0.1, y + 0.1, z] });
  out.add(new CylinderGeometry(0.06, 0.08, 0.13, 10), "sirenBlue", { at: [x + 0.1, y + 0.1, z] });
  return out.geometry();
}

