import { DirectionalLight, Object3D, Quaternion, SpotLight, Vector3 } from "three";
import type { ViewFrame } from "../../game/contracts";
import { CAR } from "../../sim/car";
import { type Conditions } from "../../sim/surfaces";
import { HAZE_LAYER } from "./haze";
import { poolGainAt } from "./lampPools";
import { headlightsOn, type Look } from "./look";

/** Half the width of the square that gets shadows, metres. */
const SHADOW_REACH = 56;
const SHADOW_SIZE = 4096;
const SUN_DISTANCE = 130;
/** The camera looks north, so more of the ground beyond the car is in view than behind it. */
const SHADOW_LEAD = -10;
/** How fast the beam weakens with distance. Real light would leave a car just ahead blown out and the road dark. */
const BEAM_FADE = 0.3;
/** Where the beam lands, metres ahead. */
const BEAM_LANDS = [5, 9, 13] as const;
const FORWARD = new Vector3(0, 0, -1);

/** The sun or moon with its shadows, and the beam of the player's headlights. */
export class Lights {
  readonly objects: readonly Object3D[];
  private readonly sun: DirectionalLight;
  private readonly beam: SpotLight | null;
  private readonly right: Vector3;
  private readonly up: Vector3;
  private readonly target = new Vector3();
  private readonly forward = new Vector3();
  private readonly rotation = new Quaternion();

  private readonly spot = new Vector3();

  constructor(private readonly look: Look, private readonly conditions: Conditions) {
    this.sun = new DirectionalLight(look.sunColour, look.sunIntensity);
    this.sun.castShadow = true;
    const { shadow } = this.sun;
    shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    shadow.camera.left = shadow.camera.bottom = -SHADOW_REACH;
    shadow.camera.right = shadow.camera.top = SHADOW_REACH;
    shadow.camera.near = 10;
    shadow.camera.far = 270;
    shadow.bias = -0.0002;
    shadow.normalBias = 0.05;
    shadow.radius = conditions.weather === "clear" ? 1.6 : 5;
    this.right = new Vector3(0, 1, 0).cross(look.sunDirection).normalize();
    this.up = look.sunDirection.clone().cross(this.right).normalize();

    this.beam = headlightsOn(conditions) ? new SpotLight("#ffe7bd", beamPower(conditions), 75, 0.44, 1, BEAM_FADE) : null;
    this.objects = [this.sun, this.sun.target, ...(this.beam ? [this.beam, this.beam.target] : [])];
    // Smoke doesn't use them, but if they went out while it is drawn, three would look up the program of every lit material again, twice a frame.
    for (const object of this.objects) object.layers.enable(HAZE_LAYER);
  }

  update({ focus, cars }: ViewFrame): void {
    this.target.copy(focus);
    this.target.z += SHADOW_LEAD;
    // Move in whole shadow pixels, or the edges of every shadow crawl as the car drives.
    const texel = (SHADOW_REACH * 2) / SHADOW_SIZE;
    const across = this.target.dot(this.right);
    const upwards = this.target.dot(this.up);
    this.target.addScaledVector(this.right, Math.round(across / texel) * texel - across);
    this.target.addScaledVector(this.up, Math.round(upwards / texel) * texel - upwards);
    this.sun.target.position.copy(this.target);
    this.sun.position.copy(this.target).addScaledVector(this.look.sunDirection, SUN_DISTANCE);

    const player = cars[0];
    if (!this.beam) return;
    this.beam.visible = player !== undefined;
    if (!player) return;
    this.forward.copy(FORWARD).applyQuaternion(this.rotation.copy(player.body.rotation()));
    this.beam.position.copy(focus).addScaledVector(this.forward, CAR.halfLength - 0.4);
    this.beam.position.y += 1;
    this.beam.target.position.copy(focus).addScaledVector(this.forward, 22);
    this.beam.target.position.y -= 0.7;
    // The pools of lamplight multiply whatever is lit already. Without this the two together burn the road to white.
    const gain = BEAM_LANDS.reduce((sum, ahead) => sum + poolGainAt(this.spot.copy(focus).addScaledVector(this.forward, ahead)), 0) / BEAM_LANDS.length;
    this.beam.intensity = beamPower(this.conditions) / gain;
  }

  dispose(): void {
    this.sun.dispose();
    this.beam?.dispose();
  }
}

function beamPower({ time, weather }: Conditions): number {
  if (time === "night") return 42;
  if (time === "sunset") return 18;
  return weather === "clear" ? 0 : 13;
}
