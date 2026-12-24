import type { SessionConfig } from "../game/contracts";
import { type CarSetup, PARTS, type TyreKind } from "./parts";
import { plainGrip, type Weather } from "./surfaces";
import type { TrackDef } from "./track/definition";

/** The tyres that get round a track soonest in this weather. Slicks only when `slicks` allows them. */
export function bestTyres({ points, road }: TrackDef, weather: Weather, slicks = true): TyreKind {
  const cost = (tyres: TyreKind) =>
    points.reduce((sum, p, i) => {
      const next = points[(i + 1) % points.length] ?? p;
      return sum + Math.hypot(next.x - p.x, next.z - p.z) / Math.sqrt(plainGrip(p.surface ?? road, weather, tyres));
    }, 0);
  const [best] = PARTS.tyres.map((p) => p.id).filter((id) => slicks || id !== "slick").toSorted((a, b) => cost(a) - cost(b));
  return best ?? "street";
}

/** Rivals get the same upgrades as the player and springs that suit the road. Only the easy ones also make do with the same tyres. */
export function rivalSetup({ setup, conditions, difficulty }: SessionConfig, def: TrackDef): CarSetup {
  const suspension = def.style === "rally" ? "rally" : setup.suspension === "rally" ? "stock" : setup.suspension;
  const tyres = difficulty === "easy" ? setup.tyres : bestTyres(def, conditions.weather, setup.tyres === "slick");
  return { ...setup, drivetrain: "stock", tyres, suspension };
}
