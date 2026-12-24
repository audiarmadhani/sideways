interface Knob {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly group: "Tyres" | "Engine and brakes" | "Steering" | "Suspension" | "Body" | "Air";
  readonly hint: string;
}

/** Every handling number in the game. The tuning panel is generated from this table. */
export const KNOBS = {
  gripFront: { value: 1.95, min: 0.3, max: 3, group: "Tyres", hint: "Peak front grip" },
  gripRear: { value: 1.6, min: 0.3, max: 3, group: "Tyres", hint: "Peak rear grip" },
  slideFront: { value: 0.92, min: 0.3, max: 1, group: "Tyres", hint: "Front grip kept once sliding" },
  slideRear: { value: 0.86, min: 0.3, max: 1, group: "Tyres", hint: "Rear grip kept once sliding" },
  peakSlip: { value: 0.14, min: 0.04, max: 0.4, group: "Tyres", hint: "Slip where grip peaks. Higher is lazier" },
  falloff: { value: 0.8, min: 0.05, max: 3, group: "Tyres", hint: "How suddenly grip lets go past the peak" },

  power: { value: 260, min: 40, max: 1000, group: "Engine and brakes", hint: "kW" },
  driveForce: { value: 18000, min: 2000, max: 42000, group: "Engine and brakes", hint: "Low-speed push, N" },
  topSpeed: { value: 52, min: 15, max: 100, group: "Engine and brakes", hint: "m/s" },
  rearDrive: { value: 1, min: 0, max: 1, group: "Engine and brakes", hint: "0 front, 1 rear" },
  diffLock: { value: 0.7, min: 0, max: 1, group: "Engine and brakes", hint: "Ties the driven wheels together" },
  brakeForce: { value: 24000, min: 3000, max: 60000, group: "Engine and brakes", hint: "N" },
  brakeBias: { value: 0.62, min: 0.3, max: 0.9, group: "Engine and brakes", hint: "Share on the front" },
  handbrake: { value: 18000, min: 2000, max: 40000, group: "Engine and brakes", hint: "Rear only, N" },

  steerLow: { value: 42, min: 10, max: 55, group: "Steering", hint: "Degrees at walking pace" },
  steerHigh: { value: 15, min: 2, max: 40, group: "Steering", hint: "Degrees at top speed" },
  steerRate: { value: 270, min: 30, max: 600, group: "Steering", hint: "Degrees per second" },
  counterSteer: { value: 0.75, min: 0, max: 1, group: "Steering", hint: "Wheels follow the slide by themselves" },
  yawDamping: { value: 1.6, min: 0, max: 8, group: "Steering", hint: "Resists spinning out" },
  driftLimit: { value: 42, min: 10, max: 90, group: "Steering", hint: "Degrees of slide before the catch kicks in" },
  driftCarry: { value: 0.7, min: 0, max: 1, group: "Steering", hint: "Share of the speed lost to sliding that the throttle keeps" },
  driftCatch: { value: 22, min: 0, max: 60, group: "Steering", hint: "Strength of the catch. Off while on the handbrake" },

  springRate: { value: 48000, min: 10000, max: 150000, group: "Suspension", hint: "N/m per wheel" },
  damping: { value: 4200, min: 500, max: 12000, group: "Suspension", hint: "Ns/m per wheel" },
  travel: { value: 0.35, min: 0.15, max: 0.8, group: "Suspension", hint: "m" },
  antiRoll: { value: 14000, min: 0, max: 60000, group: "Suspension", hint: "N/m" },

  mass: { value: 1150, min: 500, max: 2500, group: "Body", hint: "kg" },
  comHeight: { value: -0.12, min: -0.5, max: 0.4, group: "Body", hint: "Centre of mass, m from body centre" },
  comForward: { value: 0.05, min: -0.8, max: 0.8, group: "Body", hint: "m towards the nose" },
  bodyRoll: { value: 0.45, min: 0, max: 1, group: "Body", hint: "1 is realistic lean, 0 stays flat" },
  downforce: { value: 1.2, min: 0, max: 14, group: "Body", hint: "N per (m/s)²" },
  drag: { value: 0.7, min: 0, max: 4, group: "Body", hint: "N per (m/s)²" },

  gravity: { value: 13, min: 5, max: 30, group: "Air", hint: "m/s². Real is 9.8" },
  airControl: { value: 2.2, min: 0, max: 10, group: "Air", hint: "Steer turns, brake drops the nose, rad/s²" },
  airLevel: { value: 2.5, min: 0, max: 15, group: "Air", hint: "Pull back towards upright, 1/s²" },
  airDamping: { value: 1.2, min: 0, max: 6, group: "Air", hint: "Kills tumbling, 1/s" },
} as const satisfies Record<string, Knob>;

export type KnobName = keyof typeof KNOBS;
export type Tuning = Record<KnobName, number>;

export const KNOB_NAMES = Object.keys(KNOBS).filter((k): k is KnobName => k in KNOBS);

export function defaultTuning(): Tuning {
  return mapKnobs((name) => KNOBS[name].value);
}

/** Reads untrusted JSON. Unknown keys are dropped; missing or invalid ones fall back to defaults. */
export function parseTuning(data: unknown): Tuning {
  const saved = new Map<string, unknown>(typeof data === "object" && data !== null ? Object.entries(data) : []);
  return mapKnobs((name) => {
    const v = saved.get(name);
    const { min, max, value } = KNOBS[name];
    return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : value;
  });
}

function mapKnobs(read: (name: KnobName) => number): Tuning {
  const out: Partial<Tuning> = {};
  for (const name of KNOB_NAMES) out[name] = read(name);
  // Every key of KNOBS was just assigned.
  return out as Tuning;
}
