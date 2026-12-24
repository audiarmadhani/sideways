import { Color, Vector3 } from "three";
import type { Conditions, TimeOfDay, Weather } from "../../sim/surfaces";

/** Everything about the light and the air for one mix of weather and time. Colours are linear radiance. */
export interface Look {
  /** Points towards the sun or the moon. */
  readonly sunDirection: Vector3;
  readonly sunColour: Color;
  readonly sunIntensity: number;
  readonly skyTop: Color;
  readonly skyHorizon: Color;
  /** Light bounced back up by the land. */
  readonly skyGround: Color;
  readonly sunGlow: Color;
  /** 0 is a blue sky, 1 is fully overcast. */
  readonly cloud: number;
  readonly stars: number;
  readonly fogNear: number;
  readonly fogFar: number;
  readonly fogColour: Color;
  readonly exposure: number;
  readonly saturation: number;
  readonly contrast: number;
  /** Multiplies the shadows and the highlights in the final picture. */
  readonly shadowTint: Color;
  readonly lightTint: Color;
  readonly bloom: number;
  /** Multiplies tarmac and concrete, so a coloured sun lights them without dyeing them. */
  readonly roadTint: Color;
}

const rgb = (r: number, g: number, b: number) => new Color(r, g, b);

type TimeLook = Omit<Look, "fogColour" | "fogNear" | "fogFar" | "cloud">;

const TIME_LOOKS: Record<TimeOfDay, TimeLook> = {
  day: {
    sunDirection: new Vector3(-0.62, 0.8, 0.36).normalize(),
    sunColour: new Color("#ffedd2"),
    sunIntensity: 4.3,
    skyTop: rgb(0.24, 0.36, 0.6),
    skyHorizon: rgb(0.68, 0.77, 0.86),
    skyGround: rgb(0.24, 0.23, 0.16),
    sunGlow: rgb(1.6, 1.25, 0.8),
    stars: 0,
    exposure: 0.86,
    saturation: 0.98,
    contrast: 1.1,
    shadowTint: rgb(0.98, 0.99, 1.03),
    lightTint: rgb(1.03, 1, 0.96),
    bloom: 0.5,
    roadTint: rgb(1, 1, 1),
  },
  sunset: {
    sunDirection: new Vector3(-0.8, 0.42, -0.4).normalize(),
    sunColour: new Color("#ffc08a"),
    sunIntensity: 5.6,
    skyTop: rgb(0.3, 0.36, 0.52),
    skyHorizon: rgb(0.88, 0.7, 0.55),
    skyGround: rgb(0.2, 0.17, 0.14),
    sunGlow: rgb(3.2, 1.3, 0.4),
    stars: 0.15,
    exposure: 0.95,
    saturation: 0.9,
    contrast: 1.08,
    shadowTint: rgb(0.97, 0.97, 1.05),
    lightTint: rgb(1.04, 1, 0.93),
    bloom: 0.75,
    roadTint: rgb(0.74, 1.08, 1.4),
  },
  night: {
    sunDirection: new Vector3(0.46, 0.76, -0.34).normalize(),
    sunColour: new Color("#b9cdf5"),
    sunIntensity: 0.85,
    skyTop: rgb(0.021, 0.034, 0.074),
    skyHorizon: rgb(0.055, 0.08, 0.14),
    skyGround: rgb(0.03, 0.04, 0.07),
    sunGlow: rgb(0.5, 0.65, 1),
    stars: 1,
    exposure: 1.5,
    saturation: 0.9,
    contrast: 1.04,
    shadowTint: rgb(0.95, 0.98, 1.05),
    lightTint: rgb(1.02, 1, 0.97),
    bloom: 1,
    roadTint: rgb(1, 1, 1),
  },
};

interface WeatherLook {
  readonly sun: number;
  /** How far the sky turns to one flat grey. */
  readonly grey: number;
  readonly brightness: number;
  readonly cloud: number;
  readonly fogNear: number;
  readonly fogFar: number;
  readonly tint: Color;
}

const WEATHER_LOOKS: Record<Weather, WeatherLook> = {
  clear: { sun: 1, grey: 0, brightness: 1, cloud: 0.25, fogNear: 130, fogFar: 700, tint: rgb(1, 1, 1) },
  rain: { sun: 0.42, grey: 0.6, brightness: 0.85, cloud: 0.9, fogNear: 55, fogFar: 330, tint: rgb(0.93, 0.98, 1.08) },
  snow: { sun: 0.45, grey: 0.7, brightness: 0.95, cloud: 1, fogNear: 45, fogFar: 230, tint: rgb(0.93, 0.99, 1.1) },
  fog: { sun: 0.36, grey: 0.75, brightness: 0.95, cloud: 1, fogNear: 26, fogFar: 125, tint: rgb(0.98, 1, 1.03) },
};

export function lookOf({ time, weather }: Conditions): Look {
  const base = TIME_LOOKS[time];
  const air = WEATHER_LOOKS[weather];
  const dull = (colour: Color, share: number) => {
    const grey = colour.r * 0.3 + colour.g * 0.5 + colour.b * 0.2;
    return colour.clone().lerp(new Color(grey, grey, grey).multiply(air.tint), share).multiplyScalar(air.brightness);
  };
  const skyHorizon = dull(base.skyHorizon, air.grey);
  return {
    ...base,
    sunColour: base.sunColour.clone().lerp(new Color(1, 1, 1).multiply(air.tint), air.grey * 0.5),
    // Clouds take less from the moon than they really would, so a wet night can still be driven in.
    sunIntensity: base.sunIntensity * (time === "night" ? 0.5 + air.sun / 2 : air.sun),
    skyTop: dull(base.skyTop, air.grey).lerp(skyHorizon, air.grey * 0.55),
    skyHorizon,
    skyGround: dull(base.skyGround, air.grey * 0.6),
    sunGlow: base.sunGlow.clone().multiplyScalar(1 - air.grey * 0.7),
    stars: base.stars * (1 - air.cloud),
    cloud: air.cloud,
    // A grey sky has less colour to make up for.
    roadTint: base.roadTint.clone().lerp(rgb(1, 1, 1), air.grey),
    fogNear: air.fogNear,
    fogFar: air.fogFar,
    fogColour: skyHorizon.clone().lerp(dull(base.skyTop, air.grey), 0.25),
  };
}

/** True when drivers would have their lights on. */
export function headlightsOn({ time, weather }: Conditions): boolean {
  return time !== "day" || weather !== "clear";
}
