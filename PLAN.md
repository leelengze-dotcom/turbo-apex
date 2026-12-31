# TURBO APEX '98 — Development Plan

An original 1990s-style arcade racing game. Three.js + TypeScript + Vite,
fully procedural (no external assets): geometry, textures, bitmap font,
music, sound effects and announcer are all generated at runtime.

## Architecture

```
src/
  main.ts                 bootstrap
  core/      Game (state machine + fixed-timestep loop), Input (keyboard+gamepad),
             Settings, Storage (leaderboard), math helpers
  render/    RetroRenderer (low-res target + CRT post pass + HUD composite),
             PixelFont (bitmap font), SevenSeg, Textures (procedural canvas textures),
             Sky, Particles, SkidMarks, materials (night-light shader injection)
  audio/     AudioSystem (buses), Sfx, EngineSound, Music (sequencer) + Songs,
             Announcer (speech synthesis), ambience (crowd/wind/skid)
  track/     TrackDef + Track (turtle-built spline, frames, projection queries),
             TrackBuilder (road, verges, walls, tunnels, bridges), Terrain (heightfield),
             Props + Scenery, RacingLine, tracks/{sunshine,emerald,midnight}
  vehicles/  CarSpecs (5 cars), CarModel (lofted low-poly bodies), CarPhysics
             (fixed-step arcade model with kinematic drift), AIDriver, Collisions
  race/      Race (grid, laps, checkpoints, timer, positions), Cameras, Cockpit
  ui/        Hud + screens (boot, attract, selects, results, name entry,
             continue, game over, pause, test mode)
```

## Key technical decisions
- Render at 384 lines (512x384 in 4:3, wider in widescreen) into a nearest-filtered
  render target; HUD drawn on a matching 2D canvas; both composited through one CRT
  shader (scanlines, curvature, mask, glow) so the HUD gets the same CRT treatment.
- Colour management disabled: colours are authored in gamma space like 90s hardware.
- Track = turtle segments (straights/arcs) -> smoothed curvature -> integrated
  centreline with closure correction. All gameplay queries use track-local
  (s, d) coordinates: road height, off-road, walls, checkpoints, laps, positions, AI.
- Physics: fixed 120 Hz step with render interpolation. Grip model + controllable
  kinematic drift (angle and line steered with counter-steer), slipstream,
  forgiving wall/car collisions.
- Terrain: heightfield = IDW of road heights + per-track shape function, carved
  around the road corridor; tunnels are shell meshes over the carved trench.

## Phases
1. Scaffold, renderer/CRT, font, textures, Sunshine Speedway, car model, physics,
   chase camera, AI opponents.
2. Race progression: grid, countdown, checkpoints, time extensions, laps, positions,
   collisions, retro HUD, minimap.
3. Arcade shell: boot, attract mode (demo races, rankings), coin/credits, track /
   car / transmission select, results, initials entry, continue, game over,
   pause, test mode; audio (music, SFX, engine, announcer).
4. Emerald Coast + Midnight Summit, all five cars, visual polish, optimisation.
5. Automated playtesting with headless Chrome (Playwright): screenshots of every
   screen and track, autopilot laps, FPS checks, bug fixing.

## Status
All five phases are done. Verified with headless Chrome (real GPU) on an Apple M3 Mac:
- Full coin → course → car → transmission → race → results → initials → ranking → game over →
  attract loop driven with real key presses, in the dev server and the production build.
- TIME OVER → continue countdown → continue with a credit; pause menu (resume, restart, quit);
  manual gears on Q/E; every car's cockpit view; 4:3 and 16:9 on every course.
- Autopilot races finish on all three courses with time to spare. The time limits were tuned
  against those runs (tightest margin 8 s on Midnight Summit).
- 60 fps on every course: frame p95 16.7 ms, about 3 ms of JavaScript per frame.

### Later change (user request, 2026-12-30)

Coins and credits were removed: Enter starts a game and continues are free. The car now
accelerates by itself once the race is on (W/↑ only revs during the countdown for the boost start).
Controls: Space brake, Shift drift, O/P gear down/up, Esc pause. The coin/credit items in the
lines above describe the original build.
