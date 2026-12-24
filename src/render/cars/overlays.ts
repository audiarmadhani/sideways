import { type ColorRepresentation, FrontSide, GreaterDepth, type IUniform, type Material, MeshBasicMaterial } from "three";
import { SLOT_INDEX } from "./slots";

/** Scenery must be this far in front of the car before the outline shows, m. A bit more than the car is thick. */
const OUTLINE_GAP = 2.6;

/** The car seen through a bridge: tinted glass in its own colour with a bright edge, drawn only where something covers it. */
export function createOutlineMaterial(colour: ColorRepresentation): { material: MeshBasicMaterial; brightness: IUniform<number> } {
  const material = new MeshBasicMaterial({ color: colour, transparent: true, depthFunc: GreaterDepth, depthWrite: false, fog: false });
  const brightness = { value: 1 };
  // Without the gap the car would count as covering its own far side.
  material.onBeforeCompile = (shader) => {
    shader.uniforms["uBrightness"] = brightness;
    shader.vertexShader = `attribute vec4 surface;\nvarying vec4 vLook;\nvarying float vPaint;\n${shader.vertexShader}`.replace("#include <project_vertex>", /* glsl */ `
      // How much of the paint shows, then light of its own, then opacity.
      int slot = int(surface.x + 0.5);
      vPaint = 0.75 + 0.35 * normal.y;
      vLook = vec4(0.0, 0.0, 0.0, 0.42);
      if (slot == ${SLOT_INDEX.glass}) { vPaint = 0.05; vLook = vec4(0.008, 0.01, 0.014, 0.72); }
      if (slot == ${SLOT_INDEX.lens}) { vPaint = 0.5; vLook = vec4(0.42, 0.42, 0.4, 0.95); }
      if (slot == ${SLOT_INDEX.headLeft}) { vPaint = 0.0; vLook = vec4(1.0, 0.86, 0.55, 1.0); }
      if (slot == ${SLOT_INDEX.tail}) { vPaint = 0.0; vLook = vec4(0.9, 0.04, 0.02, 1.0); }
      #include <project_vertex>
      vec4 nearer = projectionMatrix * vec4(mvPosition.xyz * (1.0 - ${OUTLINE_GAP.toFixed(2)} / length(mvPosition.xyz)), 1.0);
      gl_Position.z = nearer.z / nearer.w * gl_Position.w;
    `);
    shader.fragmentShader = `uniform float uBrightness;\nvarying vec4 vLook;\nvarying float vPaint;\n${shader.fragmentShader}`.replace("#include <color_fragment>", /* glsl */ `
      #include <color_fragment>
      diffuseColor = vec4((diffuse * vPaint + vLook.rgb) * uBrightness, vLook.a);
    `);
  };
  material.customProgramCacheKey = () => "sideways-car-outline";
  return { material, brightness };
}

/** A pale blue shell that is brightest at its edges, plus the depth pass that hides its insides. */
export function createGhostMaterials(): { depth: Material; shell: Material } {
  const depth = new MeshBasicMaterial({ colorWrite: false, side: FrontSide });
  const shell = new MeshBasicMaterial({ color: "#7cc4ff", transparent: true, opacity: 0.2, depthWrite: false });
  shell.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying float vEdge;\n${shader.vertexShader}`.replace("#include <project_vertex>", /* glsl */ `
      #include <project_vertex>
      vec3 ghostNormal = normal;
      #ifdef USE_INSTANCING
        ghostNormal = mat3(instanceMatrix) * ghostNormal;
      #endif
      ghostNormal = normalize(normalMatrix * ghostNormal);
      vEdge = pow(max(0.0, 1.0 - abs(dot(ghostNormal, normalize(mvPosition.xyz)))), 1.5);
    `);
    shader.fragmentShader = `varying float vEdge;\n${shader.fragmentShader}`.replace("#include <color_fragment>", /* glsl */ `
      #include <color_fragment>
      diffuseColor.rgb *= 0.75 + 1.1 * vEdge;
      diffuseColor.a = min(0.9, diffuseColor.a + 0.6 * vEdge);
    `);
  };
  shell.customProgramCacheKey = () => "sideways-car-ghost";
  return { depth, shell };
}
