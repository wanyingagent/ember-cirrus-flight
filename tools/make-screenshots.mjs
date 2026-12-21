// Regenerates screenshots/ from the game's own scene code.
// Each shot is a real game state (title / mid-course ring approach /
// threading a ring over the coast / victory on the strip) rendered through
// game/src/scene.js and painted by tools/rasterize.py at 1280x800.

import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newFlight, startFlight, step, autopilotInput, COURSE } from '../game/src/logic.js';
import { buildScene, W, H } from '../game/src/scene.js';

const here = dirname(fileURLToPath(import.meta.url));
const shotsDir = join(here, '..', 'screenshots');
mkdirSync(shotsDir, { recursive: true });

// Fly the real simulation with the demo autopilot until a predicate holds,
// so every screenshot state is one a player can actually reach.
function flyUntil(predicate, maxSeconds = 240) {
  const s = startFlight(newFlight());
  const dt = 1 / 60;
  while (s.mode === 'flying' && s.time < maxSeconds && !predicate(s)) {
    step(s, autopilotInput(s), dt);
  }
  return s;
}

function shoot(name, state) {
  const payload = JSON.stringify({ width: W, height: H, ops: buildScene(state) });
  const out = join(shotsDir, name);
  const res = spawnSync('python3', [join(here, 'rasterize.py'), out], {
    input: payload, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) {
    console.error(res.stderr);
    process.exit(1);
  }
  console.log(res.stdout.trim(), `mode=${state.mode} dist=${Math.round(state.dist)} score=${state.score}`);
}

// 1. Cover: title screen over the canyon at last light.
const title = newFlight();
title.time = 4.2;
title.dist = 900; // scenery behind the title is mid-canyon
title.x = -10;
shoot('01-title.jpg', title);

// 2. Chasing ring 3 through the canyon, river and fields below.
const chase = flyUntil((s) => s.ringIndex === 2 && COURSE.rings[2].dist - s.dist < 640);
shoot('02-canyon-ring.jpg', chase);

// 3. Threading the coast ring, town lights and sea in frame, flash showing.
const coast = flyUntil((s) => s.ringIndex === 5 && COURSE.rings[5].dist - s.dist < 430);
shoot('03-coast-threading.jpg', coast);

// 4. Victory: parked on the lit strip, grade medallion up.
const won = flyUntil(() => false);
if (won.mode !== 'won') {
  console.error(`autopilot ended in mode=${won.mode} (${won.endReason}); cannot shoot victory`);
  process.exit(1);
}
won.time += 1.1; // let the pulse settle
shoot('04-landing-victory.jpg', won);
