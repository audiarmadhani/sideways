import GUI from "lil-gui";
import { type CarId, carSpec, tuningFor } from "../sim/carSpecs";
import { type CarSetup, setupTuning } from "../sim/parts";
import { readStored, writeStored } from "../sim/race/storage";
import { KNOB_NAMES, KNOBS, parseTuning, type Tuning } from "../sim/tuning";

const storageKey = (car: CarId) => `sideways.tuning.${car}`;

/** The car with its parts, and the player's sliders on top. */
export function loadTuning(car: CarId, setup: CarSetup): Tuning {
  const bare = tuningFor(carSpec(car));
  const fitted = setupTuning(carSpec(car), setup);
  const saved = readStored(storageKey(car));
  if (typeof saved !== "object" || saved === null) return fitted;
  const moved = parseTuning({ ...bare, ...saved });
  return parseTuning(Object.fromEntries(KNOB_NAMES.map((name) => [name, fitted[name] + moved[name] - bare[name]])));
}

/** Only the sliders that were moved are kept, as they would stand on a bare car, so parts still count. */
function saveTuning(car: CarId, setup: CarSetup, tuning: Tuning): void {
  const bare = tuningFor(carSpec(car));
  const fitted = setupTuning(carSpec(car), setup);
  const changed = KNOB_NAMES.filter((name) => Math.abs(tuning[name] - fitted[name]) > 1e-9).map((name) => [name, bare[name] + tuning[name] - fitted[name]]);
  writeStored(storageKey(car), Object.fromEntries(changed));
}

/** Live sliders for every handling number of one car. Changes apply immediately and survive a reload. */
export function createPanel(car: CarId, setup: CarSetup, tuning: Tuning, onChange: () => void): GUI {
  const gui = new GUI({ title: `Tuning: ${carSpec(car).name}`, width: 330 });
  const folders = new Map<string, GUI>();
  for (const name of KNOB_NAMES) {
    const { group, hint, min, max } = KNOBS[name];
    let folder = folders.get(group);
    if (!folder) {
      folder = gui.addFolder(group);
      if (group !== "Tyres" && group !== "Steering") folder.close();
      folders.set(group, folder);
    }
    folder.add(tuning, name, min, max).name(label(name)).domElement.title = hint;
  }

  const changed = () => {
    saveTuning(car, setup, tuning);
    onChange();
  };
  const actions = {
    copy: () => void navigator.clipboard.writeText(JSON.stringify(tuning, null, 2)),
    reset: () => {
      Object.assign(tuning, setupTuning(carSpec(car), setup));
      for (const control of gui.controllersRecursive()) control.updateDisplay();
      changed();
    },
  };
  gui.add(actions, "copy").name("Copy values as JSON");
  gui.add(actions, "reset").name("Back to standard");
  gui.onChange(({ object }) => {
    if (object === tuning) changed();
  });
  return gui;
}

function label(name: string): string {
  const words = name.replace(/([A-Z])/g, (c) => ` ${c.toLowerCase()}`);
  return words.charAt(0).toUpperCase() + words.slice(1);
}
