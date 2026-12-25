import { Color, Fog, type Object3D, PCFShadowMap, type Scene, type WebGLRenderer } from "three";
import type { View } from "../../game/contracts";
import { FIELD, type Level } from "../../sim/level";
import type { Conditions } from "../../sim/surfaces";
import { buildBridges } from "./bridge";
import { buildGravel } from "./gravel";
import { buildGround, drawnHeights } from "./ground";
import { clearLampPools } from "./lampPools";
import { Lights } from "./lights";
import { lookOf } from "./look";
import { buildPad } from "./pad";
import { buildRoad } from "./road";
import { buildSky } from "./sky";
import { buildSnowbanks } from "./snowbanks";
import { type SurfaceContext, Trash, worldUniforms } from "./surface";
import type { Area } from "./textures";
import { buildWalls } from "./walls";
import { buildWater } from "./water";
import { NO_TRAILS, Trails } from "./trails";
import { Weather } from "./weather";

export { headlightsOn } from "./look";
export { createPipeline, type Pipeline } from "./pipeline";
export { createPropsView, type PropsView } from "./props";

/** Everything that stays put, plus the sky, the lights and the weather. */
export function createWorldView(scene: Scene, renderer: WebGLRenderer, level: Level, conditions: Conditions): View {
  const trash = new Trash();
  const look = lookOf(conditions);
  const wet = conditions.weather === "rain";
  const snowy = snowLies(level, conditions);
  const trails = wet || snowy ? new Trails(renderer, wet ? "water" : "snow", conditions.weather === "snow", trash) : null;
  const uniforms = worldUniforms(groundArea(level), conditions, look, trails?.uniforms ?? NO_TRAILS);
  // The test pad has no lamps to put in their place.
  clearLampPools();
  trash.keep(uniforms.uShades.value);
  trash.keep(uniforms.uSlopes.value);
  trash.keep(uniforms.uPuddles.value);
  const context: SurfaceContext = { uniforms, conditions };

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const sky = buildSky(renderer, look, uniforms, trash);
  const lights = new Lights(look, conditions);
  const weather = new Weather(conditions, look, level.terrain, uniforms, trash);

  const objects: Object3D[] = [sky.dome, ...lights.objects, ...weather.objects, ...ground(level, context, look, trash)];
  scene.add(...objects);
  const light = () => {
    scene.environment = sky.bake();
  };
  light();
  // It only ever existed on the graphics card, so it is gone when the card has started over.
  renderer.domElement.addEventListener("webglcontextrestored", light);
  scene.background = new Color().copy(look.fogColour);
  scene.fog = new Fog(look.fogColour, look.fogNear, look.fogFar);

  return {
    update(frame) {
      uniforms.uTime.value = frame.time;
      sky.dome.position.copy(frame.camera.position);
      lights.update(frame);
      weather.update(frame);
      trails?.update(frame);
    },
    dispose() {
      scene.remove(...objects);
      renderer.domElement.removeEventListener("webglcontextrestored", light);
      scene.environment = null;
      scene.background = null;
      scene.fog = null;
      lights.dispose();
      trash.empty();
    },
  };
}

const snowLies = ({ theme }: Level, { weather }: Conditions) => weather === "snow" || theme === "alpine";

function ground(level: Level, context: SurfaceContext, look: ReturnType<typeof lookOf>, trash: Trash): Object3D[] {
  const { track, terrain, theme } = level;
  if (!track || !terrain || theme === "testpad") return buildPad(level, context, trash);
  const heights = drawnHeights(level, terrain);
  return [
    ...(track.def.style === "rally" ? buildGravel(level, track, terrain, theme, context, trash) : buildRoad(track, context, trash)),
    ...buildWalls(track, level.barriers, context, trash),
    ...(snowLies(level, context.conditions) ? buildSnowbanks(track, terrain, level.barriers, context, trash) : []),
    ...buildBridges(track, terrain, context, trash),
    ...buildGround(level, terrain, heights, theme, context, trash),
    ...buildWater(level, terrain, heights, theme, look, context, trash),
  ];
}

function groundArea({ terrain }: Level): Area {
  if (!terrain) return { x: -FIELD, z: -FIELD, width: FIELD * 2, depth: FIELD * 2 };
  const { originX, originZ, columns, rows, cell } = terrain;
  return { x: originX, z: originZ, width: (columns - 1) * cell, depth: (rows - 1) * cell };
}
