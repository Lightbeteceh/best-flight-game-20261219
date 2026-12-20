# EMBER SKY — Ring Runner

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/Lightbeteceh/best-flight-game-20261219/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/Lightbeteceh/best-flight-game-20261219/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

A complete offline flight game in the browser, drawn as a 1960s aviation
poster: flat sky bands, faceted islands, striped physical gates and cream
instrument placards. Take off from Runway 09, thread **12 gates** over an
archipelago, sip teal energy cells, outrun the rival ace, and put her down
on **Runway 18** before the clock dies.

No build step, no network, no dependencies. Open `game/index.html` from
`file://` or any static host and fly.

## The mission

- **Takeoff** — throttle up, rotate past 55 knots, climb away from Runway 09.
- **12 striped gates** in a seeded slalom. Dead-centre is a **PERFECT**,
  clipping the rim is a **RIM SCRAPE** (hull damage), wide is a miss.
  Combos multiply gate points.
- **Energy cells** between gates refill the afterburner tank.
- **Rival ace** flies the same course on a fixed pace — the HUD shows the
  gap in metres.
- **Wind gusts, stall, hull** — fly too slow nose-up and she stalls; scrape
  too many rims and the hull gives out.
- **Landing** — Runway 18, gentle sink, centred, wings level. Grade **S**
  wants all 12 gates, a sound hull, a greased touchdown and no autopilot.
  Time left converts to bonus points.

## Difficulties

| | Sky | Gate radius | Clock | Score × |
|---|---|---|---|---|
| **1 · Cadet** | Morning | 50 m | 2:50 | 1.0 |
| **2 · Ace** | Dusk | 42 m | 2:32 | 1.5 |
| **3 · Storm** | Rain front | 35 m | 2:18 | 2.2 |

The course is seeded (default `20261219`); press **N** on the briefing
screen for a fresh archipelago. Same seed, same course, every time.

## Controls

| Input | Action |
|---|---|
| Mouse | Steer (bank + pitch) |
| Hold click / Shift | Afterburner |
| W / S | Throttle up / down |
| Arrows / A D | Stick |
| C | Cockpit / chase view |
| F | Autopilot assist (grade capped below S) |
| H | Help |
| M | Mute |
| P / Esc | Pause |
| R | Restart course |
| Enter | Take off / fly again |
| Touch | Drag to steer, second finger = afterburner |

Sound is synthesized live with WebAudio — engine, wind, gate chimes and a
touchdown fanfare. No audio assets.

## Architecture

Classic scripts with two namespaces, so `file://` works (ES modules are
CORS-blocked there):

- `game/sim.js` — pure simulation, no DOM. Seeded course generation
  (mulberry32), island terrain height function with a flattened course
  corridor, bank-to-turn flight model, stall, gusts, gate scoring, rival
  pace, landing grading, and both autopilots (the clean demo pilot and the
  deliberately sloppy assist).
- `game/render.js` — software 3D on canvas 2D at a logical 1280×800:
  projected flat-shaded terrain facets, striped gate rings with numbered
  pennants, low-poly poster plane, block clouds, rain, cockpit gauges and
  the placard HUD.
- `game/app.js` — screens, keyboard/mouse/touch input, WebAudio synth, and
  `?shot=action|cockpit|title|finish` staging that fast-forwards the real
  sim under the autopilot to freeze representative moments for screenshots.
- `game/index.html` + `game/style.css` — briefing, help, pause and flight
  report overlays in the same poster language (embedded Montserrat +
  Playfair Display, both OFL).
- `test/unit.mjs` — Node tests over the pure sim: seed determinism,
  corridor terrain, clean autopilot landing grade S with 12/12 gates on all
  three difficulties across several seeds, assist capped below S,
  perfect/scrape/miss classification, stall and crash. Run `node test/unit.mjs`.
- `main.ts` — Node 22 entry builder: copies `game/` + `screenshots/` to
  `MAKEFUN_OUTPUT_DIR` (or `/output`) and writes `dossier.json` via the
  kit's `buildDossier` from `vendor/makefun-game.ts`.

## Visual inspiration

The flat-shaded, limited-palette look is inspired by **The Aviator** by
Karim Maaloul (Codrops, 2016) — inspiration only; no code or assets from it
are used. Everything here is original: the engine, the poster art
direction, the plane, the gates and the HUD are drawn from scratch in
canvas 2D.

## License

MIT — see `LICENSE`. Embedded fonts are licensed under the SIL Open Font
License 1.1 (Montserrat, Playfair Display).
