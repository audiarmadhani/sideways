import {
  BoxGeometry, BufferAttribute, type BufferGeometry, Color, ConeGeometry, CylinderGeometry, InstancedMesh, LatheGeometry, Matrix4, MeshStandardMaterial, Quaternion, type Scene, Vector2, Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PROP_KINDS, type PropKind, PROPS } from "../../sim/level";
import type { Prop } from "../../sim/simulation";

interface Pose {
  readonly position: Vector3;
  readonly rotation: Quaternion;
}
interface TrackedProp {
  readonly prop: Prop;
  readonly previous: Pose;
  readonly current: Pose;
}

export interface PropsView {
  /** Call after every physics step. */
  record(): void;
  /** `blend` runs from 0 (the previous physics step) to 1 (the latest). */
  update(blend: number): void;
  dispose(): void;
}

/** Draws every loose object, one instanced mesh per kind. */
export function createPropsView(scene: Scene, props: readonly Prop[]): PropsView {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
  const groups = PROP_KINDS.flatMap((kind) => {
    const tracked = props.filter((p) => p.kind === kind).map((prop): TrackedProp => ({ prop, previous: poseOf(prop), current: poseOf(prop) }));
    if (tracked.length === 0) return [];
    const mesh = new InstancedMesh(propGeometry(kind), material, tracked.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return [{ mesh, tracked }];
  });

  const one = new Vector3(1, 1, 1);
  const position = new Vector3();
  const rotation = new Quaternion();
  const matrix = new Matrix4();
  const update = (blend: number) => {
    for (const { mesh, tracked } of groups) {
      tracked.forEach(({ previous, current }, i) => {
        position.lerpVectors(previous.position, current.position, blend);
        rotation.slerpQuaternions(previous.rotation, current.rotation, blend);
        mesh.setMatrixAt(i, matrix.compose(position, rotation, one));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  const read = ({ prop, current }: TrackedProp) => {
    current.position.copy(prop.body.translation());
    current.rotation.copy(prop.body.rotation());
  };
  update(1);
  return {
    update,
    record() {
      for (const { tracked } of groups) {
        for (const item of tracked) {
          item.previous.position.copy(item.current.position);
          item.previous.rotation.copy(item.current.rotation);
          read(item);
        }
      }
    },
    dispose() {
      for (const { mesh } of groups) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.dispose();
      }
      material.dispose();
    },
  };
}

function poseOf({ body }: Prop): Pose {
  return { position: new Vector3().copy(body.translation()), rotation: new Quaternion().copy(body.rotation()) };
}

/* Shapes, each centred on its own origin and as big as its collider ---------------------------------- */

function painted(geometry: BufferGeometry, colour: string | ((p: Vector3) => string)): BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  flat.deleteAttribute("uv");
  const position = flat.getAttribute("position");
  const colours = new Float32Array(position.count * 3);
  const middle = new Vector3();
  const corner = new Vector3();
  const tone = new Color();
  for (let i = 0; i < position.count; i += 3) {
    middle.set(0, 0, 0);
    for (let k = 0; k < 3; k++) middle.add(corner.fromBufferAttribute(position, i + k));
    tone.set(typeof colour === "string" ? colour : colour(middle.divideScalar(3)));
    for (let k = 0; k < 3; k++) tone.toArray(colours, (i + k) * 3);
  }
  flat.setAttribute("color", new BufferAttribute(colours, 3));
  return flat;
}

function joined(parts: BufferGeometry[]): BufferGeometry {
  const out = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return out;
}

/** A turned shape from [radius, height] pairs. */
const turned = (points: readonly (readonly [number, number])[], sides: number) => new LatheGeometry(points.map(([r, y]) => new Vector2(Math.max(r, 1e-4), y)), sides);

function propGeometry(kind: PropKind): BufferGeometry {
  switch (kind) {
    case "tyre": {
      const { radius: r, halfHeight: h } = PROPS.tyre;
      return joined([
        painted(turned([[r * 0.56, -h * 0.72], [r * 0.7, -h], [r * 0.9, -h], [r, -h * 0.62], [r, h * 0.62], [r * 0.9, h], [r * 0.7, h], [r * 0.56, h * 0.72], [r * 0.6, 0], [r * 0.56, -h * 0.72]], 14), "#26272b"),
        // A painted sidewall ring, so tyres read from above.
        painted(turned([[r * 0.84, h * 1.015], [r * 0.76, h * 1.015]], 14), "#c9c6bb"),
      ]);
    }
    case "cone": {
      const { radius: r, halfHeight: h } = PROPS.cone;
      const band = (y: number) => (y > -h * 0.32 && y < h * 0.02) || (y > h * 0.3 && y < h * 0.52) ? "#f4f1ea" : "#ff5a12";
      return joined([
        painted(new ConeGeometry(r * 0.82, h * 2, 10, 12), (p) => band(p.y)),
        painted(new BoxGeometry(r * 1.9, 0.05, r * 1.9).translate(0, -h + 0.025, 0), "#e2480a"),
      ]);
    }
    case "block": {
      const { x, y, z } = PROPS.block.half;
      const rib = (at: number) => painted(new BoxGeometry(0.06, y * 1.7, z * 2 + 0.03).translate(at, 0, 0), "#a81a12");
      return joined([
        painted(new BoxGeometry(x * 2, y * 1.62, z * 2).translate(0, -y * 0.19, 0), "#d62d1e"),
        painted(new BoxGeometry(x * 1.92, y * 0.38, z * 1.5).translate(0, y * 0.81, 0), "#efe9df"),
        rib(-x * 0.5), rib(x * 0.5),
      ]);
    }
    case "barrel": {
      const { radius: r, halfHeight: h } = PROPS.barrel;
      const wall: [number, number][] = [
        [0, -h], [r * 0.94, -h], [r, -h * 0.95], [r * 0.95, -h * 0.9], [r * 0.95, -h * 0.38], [r, -h * 0.33], [r * 0.95, -h * 0.28],
        [r * 0.95, h * 0.28], [r, h * 0.33], [r * 0.95, h * 0.38], [r * 0.95, h * 0.9], [r, h * 0.95], [r * 0.94, h], [r * 0.9, h * 0.94], [0, h * 0.94],
      ];
      return joined([
        painted(turned(wall, 20), (p) => (Math.abs(p.y) < h * 0.27 ? "#eee8da" : Math.hypot(p.x, p.z) < r * 0.88 && p.y > 0 ? "#23598c" : "#1c6fb8")),
        painted(new CylinderGeometry(0.045, 0.045, 0.02, 8).translate(r * 0.55, h * 0.95, 0), "#d8d8d2"),
      ]);
    }
    case "crate": {
      const h = PROPS.crate.half.x;
      const w = 0.07;
      const parts = [painted(new BoxGeometry(h * 1.9, h * 1.9, h * 1.9, 5, 5, 5), (p) => (Math.floor((p.x + p.y + p.z + 9) / 0.19) % 2 === 0 ? "#a8743a" : "#b98447"))];
      for (const a of [-1, 1]) {
        for (const b of [-1, 1]) {
          const at = h - w;
          parts.push(
            painted(new BoxGeometry(h * 2, w * 2, w * 2).translate(0, a * at, b * at), "#7a4d20"),
            painted(new BoxGeometry(w * 2, h * 2, w * 2).translate(a * at, 0, b * at), "#7a4d20"),
            painted(new BoxGeometry(w * 2, w * 2, h * 2).translate(a * at, b * at, 0), "#7a4d20"),
          );
        }
      }
      // A brace across the lid.
      parts.push(painted(new BoxGeometry(h * 2.5, 0.03, w * 2).rotateY(Math.PI / 4).translate(0, h * 0.965, 0), "#7a4d20"));
      return joined(parts);
    }
    case "bale": {
      const { x, y, z } = PROPS.bale.half;
      const straw = ["#d9a93f", "#c6932f", "#e4bb58"];
      const strap = (at: number) => painted(new BoxGeometry(0.05, y * 2 + 0.02, z * 2 + 0.02).translate(at, 0, 0), "#7c2f1c");
      return joined([
        painted(new BoxGeometry(x * 1.98, y * 1.97, z * 1.98, 12, 6, 7), (p) => straw[Math.floor(Math.abs(Math.sin(p.x * 57 + p.y * 91 + p.z * 131)) * 3)] ?? "#d9a93f"),
        strap(-x * 0.42), strap(x * 0.42),
      ]);
    }
    default: {
      const unknown: never = kind;
      throw new Error(`Unknown prop ${String(unknown)}`);
    }
  }
}
