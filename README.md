# Sideways

A top-down 3D drift racer that runs in the browser: three.js for rendering, Rapier for physics.

    npm install
    npm run dev     # opens the game
    npm test        # headless physics and rules tests
    npm run build   # type check and production build
    npm run sweep   # AI lap times for every car and track, slow

Four modes: race against up to seven AI cars, time trial against your own ghost, police getaway, and practice on a test pad.

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Steer | A D or arrows | Left stick |
| Throttle, brake | W S or arrows | RT, LT |
| Handbrake | Space | A or RB |
| Put the car back on the road | R | Y |
| Camera | C | Select |
| Pause | Esc or P | Start |
| Restart | Enter | |
| Tuning panel | T | |
| Physics outlines | F | |

## Where things are

- `src/sim`: the whole game without graphics. Car, tracks, damage, AI, race rules and getaway rules. Runs at a fixed 120 steps per second, so tests and the game behave the same.
- `src/render`: draws it. Cars, world, scenery, effects and camera, each in its own folder.
- `src/audio`: every sound is synthesised in code. There are no sound files.
- `src/ui`: menus, dashboard, input and the tuning panel.
- `src/game`: ties the parts together. `contracts.ts` has the types they share.
- `dev`: pages that show one part at a time (for example `/dev/cars.html` while the dev server runs).

Handling numbers live in `src/sim/tuning.ts`, and each car changes some of them in `src/sim/carSpecs.ts`. Press **T** while driving to change them live. Changes are kept per car in the browser, and "Copy values as JSON" exports them.
