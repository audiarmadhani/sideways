import { Mesh, Scene, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { CAR_PARTS } from "../src/game/contracts";
import { createCarView, createGhostView } from "../src/render/cars";
import { CAR_SPECS } from "../src/sim/carSpecs";
import { STOCK } from "../src/sim/parts";

function bodyOf(root: { children: readonly unknown[] }): Mesh {
  const [body] = root.children;
  if (!(body instanceof Mesh)) throw new Error("The body comes first");
  return body;
}
const positions = (mesh: Mesh) => Float32Array.from(mesh.geometry.getAttribute("position").array);

describe.each(CAR_SPECS.map((spec) => [spec.body, spec] as const))("%s", (_, spec) => {
  it("stays near the triangle budget and the collision box", () => {
    const view = createCarView(new Scene(), spec, spec.colour, STOCK);
    const body = bodyOf(view.root);
    expect(body.geometry.getAttribute("position").count / 3).toBeLessThan(5200);
    body.geometry.computeBoundingBox();
    const size = body.geometry.boundingBox?.getSize(new Vector3()) ?? new Vector3();
    expect(size.z).toBeGreaterThan(3.8);
    expect(size.z).toBeLessThan(4.4);
    view.dispose();
  });

  it("crumples only so far however often it is hit, and repairs", () => {
    const view = createCarView(new Scene(), spec, spec.colour, STOCK);
    const body = bodyOf(view.root);
    const fresh = positions(body);
    for (let i = 0; i < 40; i++) view.dent(new Vector3(0.85, 0.2, 0.1), new Vector3(-1, 0, 0), 20);
    const bent = positions(body);
    let deepest = 0;
    for (let i = 0; i < bent.length; i += 3) {
      deepest = Math.max(deepest, Math.abs((bent[i] ?? NaN) - (fresh[i] ?? NaN)));
    }
    expect(deepest).toBeGreaterThan(0.12);
    expect(deepest).toBeLessThan(0.35);
    view.repair();
    expect(positions(body)).toEqual(fresh);
    view.dispose();
  });

  it("gives up each part once, centred on itself", () => {
    const view = createCarView(new Scene(), spec, spec.colour, STOCK);
    for (const part of CAR_PARTS) {
      const loose = view.takePart(part);
      if (!(loose instanceof Mesh)) throw new Error(`No ${part}`);
      loose.geometry.computeBoundingBox();
      expect(loose.geometry.boundingBox?.getCenter(new Vector3()).length()).toBeLessThan(1e-3);
      expect(view.takePart(part)).toBeNull();
    }
    view.repair();
    expect(view.takePart("bonnet")).not.toBeNull();
    view.dispose();
  });
});

it("leaves the shared bodywork alone when a car goes", () => {
  const scene = new Scene();
  const [spec] = CAR_SPECS;
  const a = createCarView(scene, spec, "#ffffff", STOCK), b = createCarView(scene, spec, "#000000", STOCK);
  const ghost = createGhostView(scene, spec, STOCK);
  expect(bodyOf(a.root).geometry).toBe(bodyOf(b.root).geometry);
  let freed = 0;
  bodyOf(a.root).geometry.addEventListener("dispose", () => freed++);
  a.dispose();
  b.dispose();
  ghost.dispose();
  expect(freed).toBe(0);
  expect(scene.children).toHaveLength(0);
});
