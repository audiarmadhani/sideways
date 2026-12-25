import { Frustum, Group, Matrix4, Mesh, type Scene, Vector3 } from "three";
import type { View, ViewFrame } from "../../game/contracts";
import type { Level } from "../../sim/level";
import type { ThemeName } from "../../sim/track/definition";
import type { Conditions } from "../../sim/surfaces";
import { Airborne } from "./airborne";
import { Cover, COVER_REACH } from "./cover";
import { Crowd } from "./crowd";
import { composeGroups } from "./groups";
import type { Viewpoint } from "./instances";
import { buildLandmarks } from "./landmarks";
import { Lamplight } from "./lamplight";
import { LeafMats } from "./leafMats";
import { Lookout } from "./lookout";
import { createDress, createShared } from "./material";
import { Planting } from "./planting";
import { signAtlas } from "./signs";
import { siteOf } from "./site";
import { Smoke } from "./smoke";
import { followCars } from "./wind";
import { buildTrackside, markContainers } from "./trackside";

/** Things that cast shadows are drawn this far outside the picture, metres. */
const EDGE = 9;

const DRIFTING: Record<ThemeName, { readonly count: number; readonly size: number } | null> = {
  coast: { count: 110, size: 0.085 },
  autumn: { count: 420, size: 0.15 },
  alpine: null,
  docks: null,
  forest: { count: 160, size: 0.055 },
  savanna: { count: 150, size: 0.07 },
};

/** Trees, ground cover, people and everything else that stands on the ground beside the track. */
export function createScenery(scene: Scene, level: Level, conditions: Conditions): View {
  const site = siteOf(level);
  if (!site) return { update: () => {}, dispose: () => {} };

  const group = new Group();
  group.name = "scenery";
  scene.add(group);

  const shared = createShared(site.theme, conditions);
  const lamps = shared.uLamps.value;
  const dress = createDress(shared);
  const treeDress = createDress(shared, { supple: 0.075 });
  const coverDress = createDress(shared, { reach: COVER_REACH });
  const leafDress = createDress(shared, { reach: COVER_REACH, flat: true });
  const atlas = signAtlas();
  const signDress = createDress(shared, { map: atlas, roughness: 0.6 });

  // The trackside claims its ground first, so buildings and then ground cover fit around it.
  const trackside = buildTrackside(site, lamps > 0);
  buildLandmarks(site, trackside.solid);
  const groups = composeGroups(site, trackside.solid);
  markContainers([...level.scatter, ...groups.items], trackside.signs);
  const solid = new Mesh(trackside.solid.build(), dress.surface);
  solid.customDepthMaterial = dress.shadow;
  solid.castShadow = solid.receiveShadow = true;
  const signs = new Mesh(trackside.signs.build(), signDress.surface);
  signs.receiveShadow = true;
  solid.frustumCulled = signs.frustumCulled = false;
  group.add(solid, signs);

  const planting = new Planting(site, groups, shared.uSnow.value > 0.5, { still: dress, supple: treeDress }, group);
  const cover = new Cover(site, coverDress, group);
  const leafMats = site.theme === "autumn" ? new LeafMats(site, leafDress, COVER_REACH, group) : null;
  const headcount = trackside.people.reduce((sum, { people }) => sum + people.length, 0);
  const crowd = new Crowd(site, shared, conditions.weather === "rain", group, headcount);
  for (const party of trackside.people) crowd.add(party);
  const smoke = trackside.fires.length > 0 ? new Smoke(trackside.fires, shared, group) : null;
  const lookout = new Lookout(site);
  const lamplight = lamps > 0 && trackside.lamps.length > 0 ? new Lamplight(site, trackside.lamps, lamps, shared.uSnow.value > 0.5, group) : null;
  const drifting = DRIFTING[site.theme];
  const airborne = drifting ? new Airborne(shared, site.look.airborne, drifting.count, drifting.size, group) : null;

  const frustum = new Frustum();
  const tight = new Frustum();
  const projection = new Matrix4();
  const view: Viewpoint = { frustum, tight, eye: new Vector3(), focus: new Vector3() };

  return {
    update(frame: ViewFrame): void {
      const { camera, focus, time } = frame;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      tight.copy(frustum);
      for (const plane of frustum.planes) plane.constant += EDGE;
      view.eye.setFromMatrixPosition(camera.matrixWorld);
      view.focus.copy(focus);
      shared.uTime.value = time;
      shared.uEye.value.copy(view.eye);
      shared.uFocus.value.copy(focus);
      followCars(shared, frame, COVER_REACH);
      lookout.update(frame, view.eye, shared.uAhead.value);
      lamplight?.update(focus, shared.uPools.value);
      planting.update(view);
      cover.update(view);
      leafMats?.update(view);
      crowd.update(frame, view);
    },
    dispose(): void {
      scene.remove(group);
      planting.dispose();
      cover.dispose();
      leafMats?.dispose();
      crowd.dispose();
      lamplight?.dispose();
      airborne?.dispose();
      smoke?.dispose();
      solid.geometry.dispose();
      signs.geometry.dispose();
      atlas.dispose();
      for (const { surface, shadow } of [dress, treeDress, coverDress, leafDress, signDress]) {
        surface.dispose();
        shadow.dispose();
      }
    },
  };
}
