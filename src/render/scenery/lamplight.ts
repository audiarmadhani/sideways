import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, CustomBlending, DstColorFactor, type Group, Mesh, MeshBasicMaterial, OneFactor, Points, PointsMaterial, Vector3, type Vector4,
} from "three";
import { LAMP_GAIN } from "../world/lampPools";
import type { Lamp } from "./trackside";
import type { Site } from "./site";

const WARM = new Color("#ffd9a8");
const GAIN = new Color(...LAMP_GAIN);
/**
 * On low quality the picture underneath has been through the tone curve already, where the same light is
 * a much smaller step. No more than double fits in the blend, so then all of the colour gives way.
 */
const intoFinished = (share: number) => /* glsl */ `
#ifdef TONE_MAPPING
  vec3 more = pow(1.0 + gl_FragColor.rgb, vec3(1.0 / 2.2)) - 1.0;
  gl_FragColor.rgb = more / max(1.0, more.r) * ${share.toFixed(2)};
#endif`;
/** Snow is nearly as bright as the screen goes, so there the light has little room left. */
const ON_SNOW = 0.6;
const RINGS = 9;
const SPOKES = 24;

/**
 * Pools of light on the ground, and a soft halo around each lamp. No real lights: a pool multiplies
 * what is already in the picture, so asphalt stays grey and paint stays white.
 */
export class Lamplight {
  private readonly pools: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly halos: Points<BufferGeometry, PointsMaterial>;

  constructor(site: Site, private readonly lamps: readonly Lamp[], strength: number, snowy: boolean, group: Group) {
    const pools = new MeshBasicMaterial({
      vertexColors: true, color: new Color(1, 1, 1).multiplyScalar(strength ** 2), transparent: true, depthWrite: false, fog: false,
      blending: CustomBlending, blendSrc: DstColorFactor, blendDst: OneFactor,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    });
    pools.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <tonemapping_fragment>", intoFinished(snowy ? ON_SNOW : 1)).replace("#include <colorspace_fragment>", "");
    };
    pools.customProgramCacheKey = () => `lamplight-${snowy}`;
    this.pools = new Mesh(poolGeometry(site, lamps), pools);
    this.pools.renderOrder = 2;

    const heads = new BufferGeometry().setFromPoints(lamps.map((l) => l.head));
    const halos = new PointsMaterial({ map: glowTexture(), color: WARM, size: 5.5, transparent: true, opacity: strength * 0.5, blending: AdditiveBlending, depthWrite: false });
    this.halos = new Points(heads, halos);
    this.halos.renderOrder = 3;
    this.pools.frustumCulled = this.halos.frustumCulled = false;
    group.add(this.pools, this.halos);
  }

  /** Hands the lamps around `focus` to the scenery shader. */
  update(focus: Vector3, pools: readonly Vector4[]): void {
    let used = 0;
    // Ring by ring, so the nearest lamps get a place first.
    for (let ring = 0; ring < 5 && used < pools.length; ring++) {
      for (const { target, radius } of this.lamps) {
        if (Math.floor(Math.hypot(target.x - focus.x, target.z - focus.z) / 14) === ring) pools[used++]?.set(target.x, target.y, target.z, radius);
      }
    }
    if (used < pools.length) pools[used]?.set(0, 0, 0, 0);
  }

  dispose(): void {
    this.pools.geometry.dispose();
    this.pools.material.dispose();
    this.halos.geometry.dispose();
    this.halos.material.map?.dispose();
    this.halos.material.dispose();
  }
}

/** Discs draped over the road and the ground beside it, fading to black at the rim. */
function poolGeometry(site: Site, lamps: readonly Lamp[]): BufferGeometry {
  const positions: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  const point = new Vector3();
  for (const { target, radius } of lamps) {
    const near = site.track.locate(target).index;
    const first = positions.length / 3;
    for (let ring = 0; ring <= RINGS; ring++) {
      for (let spoke = 0; spoke < SPOKES; spoke++) {
        const [k, a] = [ring / RINGS, (spoke / SPOKES) * Math.PI * 2];
        point.set(target.x + Math.cos(a) * k * radius, target.y, target.z + Math.sin(a) * k * radius);
        positions.push(point.x, surfaceHeight(site, point, near) + 0.05, point.z);
        const light = (1 - k * k) ** 2 / (1 + 3 * k * k);
        colours.push(GAIN.r * light, GAIN.g * light, GAIN.b * light);
      }
    }
    for (let ring = 0; ring < RINGS; ring++) {
      for (let spoke = 0; spoke < SPOKES; spoke++) {
        const next = (spoke + 1) % SPOKES;
        const [a, b, c, d] = [ring * SPOKES + spoke, ring * SPOKES + next, (ring + 1) * SPOKES + next, (ring + 1) * SPOKES + spoke];
        indices.push(first + a, first + b, first + c, first + a, first + c, first + d);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colours), 3));
  g.setIndex(indices);
  return g;
}

function surfaceHeight({ track, terrain }: Site, p: Vector3, near: number): number {
  const { sample, lateral } = track.locate(p, near);
  const road = Math.abs(lateral) < sample.halfWidth + track.def.runoff + 0.5;
  return road ? sample.position.y + sample.right.y * lateral + 0.02 : terrain.heightAt(p.x, p.z);
}

function glowTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is unavailable");
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.15, "rgba(255,255,255,0.45)");
  gradient.addColorStop(0.5, "rgba(255,255,255,0.1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return new CanvasTexture(canvas);
}
