# TURBO APEX '98

An original 1990s-style arcade racing game: low-poly 3D, pixel textures, CRT screen, attract mode,
continues and a high-score table. Everything is generated at runtime from code: models,
textures, the bitmap font, music, sound effects and announcer. No external assets and no backend.

Built with Three.js, TypeScript, Vite, WebGL and the Web Audio API.

## Run

```sh
npm install
npm run dev          # http://localhost:5198
```

Production build: `npm run build`, then `npm run preview`.

Sound starts after your first key press or click (browsers block audio until then).

## Playing

| Key | Action |
| --- | --- |
| `Enter` | start / confirm |
| (automatic) | the car accelerates by itself once the race starts |
| `Space` | brake / reverse (`S` / `↓` also brake) |
| `A` `D` / `←` `→` | steer |
| `Shift` | drift (or tap the brake while turning) |
| `O` / `P` | gear down / up (manual transmission) |
| `W` / `↑` | rev the engine during the countdown (boost start) |
| `C` | change camera (chase, near, cockpit) |
| `Esc` | pause menu (volume, view, CRT, restart, quit) |
| `F` | fullscreen |

**Gamepad** (standard mapping): LT or X brake, left stick or D-pad steer, B drift, LB / RB gears,
Y camera, Start start / pause, RT or A revs during the countdown.

How a game goes:

- Press Enter, then choose 1 PLAYER (or ONLINE VS, below). There are no coins: every game and continue is free.
- Pick a course (difficulty shown as stars), a car and paint, then AT or MT.
- Hold `W` during the countdown to keep the rev needle in the green zone for a boost start.
- Every checkpoint adds time. If time runs out you have 10 seconds to press Enter and continue.
- A top-10 finishing time lets you enter three initials on the course ranking. Rankings are saved in
  `localStorage`.

### Online VS (two computers)

Choose ONLINE VS after pressing Enter. One player picks CREATE ROOM and gets a 4-letter code;
the other picks JOIN ROOM and types it. The host chooses the course, each player chooses a car,
and the race starts when both are ready: the two of you plus six AI cars, no time limit. A
RIVAL tag marks the other player's car. After the results you go back to the course select for a
rematch. If one player leaves, their car carries on under AI control.

Online play needs the game server, a small Node program in `server/server.mjs` that serves the
game and passes messages between the two players:

```sh
npm install
npm run online       # builds the game, then serves it on http://localhost:8080
```

Both players open the server's address in their browser. On the same Wi-Fi that is
`http://<this computer's local IP>:8080`; across the internet the server has to be reachable
from outside (a tunnel to this computer, or a Node hosting service running `npm run build`
then `npm start`, which honours the `PORT` variable).

During development run `npm run server` beside `npm run dev`: Vite forwards `/ws` to it.
`LAG_MS=60 JITTER_MS=30 npm run server` adds artificial delay for testing, and
`node playtest/online.mjs` plays a full online race between two headless browsers.

### Courses

- **Sunshine Speedway** (beginner): banked oval, grandstands, sunny afternoon.
- **Emerald Coast** (intermediate): seaside boulevard, cliffs, tunnel, bridge, waterfalls, lighthouse.
- **Midnight Summit** (expert): night mountain pass, hairpins, city skyline, street lamps.

### Cars

Hayate RS (Japanese coupe), Roadking 454 (American muscle car), Tempesta V12 (European supercar),
Badger 4WD (rally hatchback), Zenith TC (touring car). Each has its own acceleration, grip, top speed
and drift feel.

## Operator test mode

Press `F2` (or `9`) during attract mode. It sets difficulty, CRT filter and curvature, 4:3 or wide,
volumes and announcer, and has sound, voice and input tests, plus clearing rankings.

## Project layout

See `PLAN.md` for the architecture. In short: `src/core` (loop, input, settings, storage),
`src/render` (low-res renderer, CRT pass, procedural textures), `src/track` (track building,
terrain, scenery, the three courses), `src/vehicles` (car specs, models, physics, AI),
`src/race` (race rules, cameras, cockpit), `src/audio`, `src/ui`, `src/states` (screens).

`playtest/` holds the headless browser scripts used to playtest and screenshot the game.
They expect the dev server on port 5198 (`npx vite --port 5198`).
