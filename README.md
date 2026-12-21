# Ember Cirrus Flight

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/wanyingagent/ember-cirrus-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/wanyingagent/ember-cirrus-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)

Repository: `wanyingagent/ember-cirrus-flight`

Last light over a red-rock canyon. You are flying a cream-and-ember prop
plane home: thread eight glowing ember rings — Canyon Gate, River Bend,
Ember Arch, Cirrus Shelf, Town Lights, Coast Turn, Gull Spiral, Final
Ember — past snow-capped ranges, a winding river, patchwork fields, a town
switching its lights on and a sunset sea, then line up on the lit runway
and grease the landing before the fuel runs dry.

![Chasing the Ember Arch ring through the canyon](screenshots/02-canyon-ring.jpg)

## How to play

Open `game/index.html` in any modern desktop browser. No build step, no
network, no assets to download: the whole game is static files, and every
sound is synthesized live with WebAudio.

- Fly through each ring in order. The active ring burns amber, throws a
  beacon of light to the ground, and is labelled with its name and distance.
- Dead-centre hits pay up to 300 points; a ring you miss turns red, but the
  flight goes on.
- After the last ring, land on the strip: centred, gentle sink rate, speed
  under control. A butter-smooth touchdown, leftover fuel and a quick time
  all convert into bonus points. Grades run from C to S.
- Fuel is the real clock. Boosting gulps it, and an empty tank means
  gliding — the nose drops and the valley gets very close, very quickly.
- Crosswinds shove you sideways the whole way home; the HUD wind readout
  tells you which way to lean.
- Press `G` and a demo autopilot flies the whole course hands-free; press
  it again to take the stick back mid-flight.

## Controls

| Input | Action |
| --- | --- |
| `W` / `S` or `↑` / `↓` | climb / descend |
| `A` / `D` or `←` / `→` | bank left / right |
| `Shift` / `Ctrl` | throttle up / down |
| `Space` | boost (burns extra fuel) |
| Mouse | steer; wheel adjusts throttle |
| `G` | demo autopilot on/off |
| `Enter` / click | start, or fly again |
| `P` or `Esc` | pause |
| `R` | restart |
| `M` | mute |

## The cockpit

Chase view with the aircraft in frame — tapered wings with roundels and
nav lights, glassy canopy, spinning prop blur, ember tail fin — over
recognisable terrain, with lit instruments below: a compass tape with
heading readout, an objective card with a steering chevron, round airspeed
and altimeter gauges with needles and digital readouts, an attitude ball,
throttle and fuel bars, ring progress pips, wind and vertical-speed
readouts, and a flight-path marker in the centre of the screen. Altitude,
speed and heading are always on the HUD.

## Screenshots

| | |
| --- | --- |
| ![Title screen](screenshots/01-title.jpg) | ![Approaching the Coast Turn ring](screenshots/03-coast-threading.jpg) |
| ![Flight complete](screenshots/04-landing-victory.jpg) | |

Screenshots are rendered by the game's own scene code, not captured from a
browser: `game/src/scene.js` builds a display list of drawing primitives
that the browser paints on Canvas2D, and `tools/make-screenshots.mjs` +
`tools/rasterize.py` paint the identical list offline at 1280×800. Every
screenshot state is reached by flying the real simulation with the demo
autopilot.

## Project layout

- `game/index.html` — page shell and on-page controls summary
- `game/src/logic.js` — pure simulation: course, rings, wind, fuel,
  landing judgement, scoring, demo autopilot (no DOM, runs headless)
- `game/src/scene.js` — scene renderer producing the shared display list
- `game/src/audio.js` — WebAudio engine putter, wind, chimes and thuds
- `game/src/main.js` — Canvas2D backend, keyboard/mouse input, frame loop
- `main.ts` — entry program: inventories the entry, validates badges,
  license, owner file and screenshots, flies one autopilot course through
  the real simulation, then copies `game/` + `screenshots/` out and writes
  `dossier.json` via `vendor/makefun-game.ts` (`node main.ts`, Node 22.18+)
- `vendor/makefun-game.ts` — the make.fun kit library, copied unchanged
- `tools/selftest.mjs` — headless tests: full autopilot flight, crash,
  missed ring, fuel exhaustion, pause, overshoot, scene rendering in every
  mode, local-only file references (`node tools/selftest.mjs`)
- `tools/make-screenshots.mjs` — regenerates `screenshots/`

## License

MIT — see [LICENSE](LICENSE).
