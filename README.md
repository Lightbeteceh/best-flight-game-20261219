# EMBER SKY — Ring Runner

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/Lightbeteceh/best-flight-game-20261219/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/Lightbeteceh/best-flight-game-20261219/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**A complete flight game in the browser.** Take off at sunset, thread
**12 target rings** over the Ember Isles, grab energy cells off the racing
line, outrun the **rival ace**, and put her down on **Runway 18** before
the clock dies. Chase view or lit-instrument cockpit, three difficulties
(noon / sunset / storm), a seeded course, wind gusts, stalls, rim strikes,
an afterburner, a wobbly autopilot assist, and fully synthesized sound —
engine, wind, chimes and fanfare, no audio files.

Built for the Make.fun bounty **best-flight-game-20261219-1200**
("Make the best flight game", $100, deadline 20 Dec 2026 12:00 UTC).

## Play

Open `game/index.html` in a desktop browser — straight from disk works.
No build step, no network requests, no dependencies: the 3D renderer is
hand-written projected polygons on a 2D canvas, fonts are embedded
locally, and every sound is synthesized with WebAudio.

- **Mouse** steers; **hold click** (or **Shift**) lights the afterburner.
- **W/S** throttle · **←→↑↓ / A D** stick · **C** cockpit/chase camera ·
  **F** autopilot assist · **P** pause · **H** help · **M** mute ·
  **R** restart · **1/2/3** difficulty and **N** new seed on the briefing.
- Touch drag steers; a second finger is the afterburner.

## The mission

Hold **W** for full throttle and pull up at ~140 kt. Fly through the
glowing orange ring — centre hits are **PERFECT** (+600 and +5 s), combos
stack, clipping the rim damages the hull, and a miss costs 4 seconds.
Green energy cells between rings pay +300 and +2 s. The rival ace flies
the same course at a fixed pace; beating her home pays a bonus. After
ring 12, line up Runway 18, slow down, wings level, gentle descent:
remaining time and hull convert to score, and the run is graded S–D.
Slow and nose-high stalls; the HUD warns before the terrain does.

Difficulties change the light and the course: **CADET** noon with wide
rings, **ACE** the coral-sunset course, **STORM** magenta dusk with rain,
tight rings and real gusts. Every course is seeded (shown on the HUD), so
a run can be replayed ring for ring.

## How it's built

- `game/sim.js` — pure simulation: seeded course and island terrain,
  flight model (bank-to-turn, stall, wind, ground roll, touchdown rules),
  ring/cell scoring, rival pace, grading, autopilot. No DOM.
- `game/render.js` — software 3D on canvas in a 1960s airline-poster
  art direction: limited muted palette, flat bands of sky, faceted
  triangle terrain with slope shading and fog, printed wave lines on
  flat water, physical striped gates with numbered pennants, block
  clouds with hard shadows, runways with sequenced edge lights, two
  polygon aircraft in cream-and-brick livery, rain, cream-faced cockpit
  gauges, and a printed-placard HUD (speed/altitude tapes, compass,
  target bracket). No glow, no neon, no gradient doing the work.
- Visual inspiration (no code or assets used): the flat-shaded,
  limited-palette low-poly look of Karim Maaloul's "The Aviator"
  (Codrops, 2016), reworked here as an original poster style.
- `game/app.js` — input, screens (briefing with live demo flight, pause,
  help, graded debrief), synthesized audio, frame loop.
- Classic scripts rather than ES modules, so the game also runs from
  `file://` where module CORS would block it.
- `test/unit.mjs` drives the exact `sim.js` the browser loads: course
  determinism, corridor clearance, full autopilot landings on all
  difficulties and several seeds, ring outcomes, stall and crash rules.
  Run it with `node test/unit.mjs` (24 assertions).
- Screenshots are genuine engine states, staged by fast-forwarding the
  simulation under autopilot to representative moments (`?shot=action`,
  `?shot=cockpit`, `?shot=title`, `?shot=finish` in `app.js`).
- `main.ts` (Node 22, standard library only) hands the entry in: it
  copies `game/` and `screenshots/` to `/output` and writes the dossier
  with the vendored make.fun library in `vendor/`.
