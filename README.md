# Sideways

A top-down 3D drift racer that runs in the browser: three.js for rendering, Rapier for physics.

    npm install
    npm run dev     # opens the game
    npm test        # headless physics and rules tests
    npm run build   # type check and production build
    npm run sweep   # AI lap times for every car and track, slow
    npm run server  # the race server for online races, next to npm run dev

Four modes: race against up to seven AI cars, time trial against your own ghost, police getaway, and practice on a test pad. It needs a keyboard or a gamepad; phones get a message that says so.

Difficulty changes the AI cars (`SKILL` in `src/sim/ai/personality.ts`) and the getaway (`CHALLENGES` in `src/sim/getaway/rules.ts`). On easy and medium, rivals wait a little for a player who falls behind.

## Racing online

Up to eight people race in a room, joined by link, by code, or from the list of open rooms. AI cars can fill the empty places. Online races have no slow motion, and pausing doesn't stop the others.

Every browser simulates all the cars. Each player's own car is decided by their own browser, and the AI cars by one player's browser, which hands them over if that player leaves. The race server only keeps the rooms and passes messages on, so it does not stop cheating.

- `server`: the race server, a Cloudflare Worker with one Durable Object per room. `npm run server` starts it on this computer, and the dev server passes `/api` on to it. `npm run server:check` plays through the life of a room and takes another address as an argument. `npm run server:deploy` puts it online.
- `src/net`: the messages, the shared clock and keeping other people's cars in step. Raise `PROTOCOL` in `protocol.ts` when messages change. A room only takes people with the same build of the game.
- When messages change, put the server online first and the website right after. The new server copes with old pages, but a new page can't end a race on an old server.
- The server has no address of its own. The website it runs on passes `api/` requests to it.

On a very busy computer the local server can fall seconds behind. The one online doesn't.

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Steer | A D or arrows | Left stick |
| Throttle, brake | W S or arrows | RT, LT |
| Handbrake | Space | A or RB |
| Put the car back on the road | R | Y |
| Camera | C | Select |
| Pause | Esc or P | Start |
| Start again (time trial, practice) | Enter | |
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
