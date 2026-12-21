// Headless self-test: flies the real simulation end to end and checks the
// failure paths, the renderer in every mode, and that the game references
// only local files. Run: node tools/selftest.mjs

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COURSE, newFlight, startFlight, step, autopilotInput, flyAutopilot, objective,
} from '../game/src/logic.js';
import { buildScene } from '../game/src/scene.js';

const here = dirname(fileURLToPath(import.meta.url));
let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`  ok   ${name}${detail ? ` — ${detail}` : ''}`); }
  else { failed += 1; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
const dt = 1 / 60;

console.log('full flight (autopilot through the real rules)');
const { state: won, steps } = flyAutopilot();
check('autopilot reaches the victory screen', won.mode === 'won', `mode=${won.mode} reason=${won.endReason}`);
check('all 8 rings judged', won.ringIndex === COURSE.rings.length);
const hits = won.rings.filter((r) => r === 'hit').length;
check('autopilot threads at least 7 rings', hits >= 7, `${hits}/8 hit`);
check('touchdown recorded on the strip', !!won.touchdown, won.touchdown ? won.touchdown.quality : 'none');
check('grade awarded', ['S', 'A', 'B', 'C'].includes(won.grade), `grade=${won.grade} score=${won.score}`);
check('flight time sane', won.time > 60 && won.time < 220, `${won.time.toFixed(1)}s in ${steps} steps`);
check('fuel remains at touchdown', won.fuel > 0, `${Math.round(won.fuel * 100)}%`);

console.log('failure paths');
{
  const s = startFlight(newFlight());
  s.alt = 40;
  for (let i = 0; i < 60 * 30 && s.mode === 'flying'; i++) step(s, { pitch: -1, bank: 0 }, dt);
  check('diving into terrain crashes', s.mode === 'crashed', s.endReason);
}
{
  const s = startFlight(newFlight());
  // Park far left of ring 1 and fly through its plane: a miss, flight goes on.
  s.x = -130;
  s.alt = COURSE.rings[0].alt;
  for (let i = 0; i < 60 * 40 && s.ringIndex === 0; i++) step(s, { pitch: 0, bank: 0 }, dt);
  check('missing a ring is recorded, not fatal', s.rings[0] === 'missed' && s.mode === 'flying');
}
{
  const s = startFlight(newFlight());
  s.fuel = 0.001;
  s.alt = 90;
  let sawGlide = false;
  for (let i = 0; i < 60 * 60 && s.mode === 'flying'; i++) {
    step(s, { pitch: 0.2, bank: 0, boost: true }, dt);
    if (s.fuel === 0 && s.vSpeed < 0) sawGlide = true;
  }
  check('empty tank means gliding down', sawGlide && s.mode === 'crashed', s.endReason);
}
{
  const s = startFlight(newFlight());
  s.ringIndex = COURSE.rings.length;
  s.dist = COURSE.runwayEnd + 400;
  s.alt = 200;
  step(s, { pitch: 0, bank: 0 }, dt);
  check('overshooting the strip ends the flight', s.mode === 'crashed', s.endReason);
}
{
  const s = startFlight(newFlight());
  s.mode = 'paused';
  const before = s.dist;
  step(s, { pitch: 1, bank: 1 }, dt);
  check('paused flight does not move', s.dist === before);
}
{
  const s = startFlight(newFlight());
  const obj = objective(s);
  check('objective starts at ring 1', obj.kind === 'ring' && obj.dist > 0, obj.label);
  const input = autopilotInput(s);
  check('autopilot input is bounded', Math.abs(input.bank) <= 1 && Math.abs(input.pitch) <= 1);
}

console.log('renderer in every mode');
for (const mode of ['title', 'flying', 'paused', 'won', 'crashed']) {
  const s = startFlight(newFlight());
  s.mode = mode;
  s.dist = 4300;
  s.ringIndex = 4;
  s.rings = ['hit', 'hit', 'missed', 'hit', 'pending', 'pending', 'pending', 'pending'];
  if (mode === 'won') { s.grade = 'A'; s.endReason = 'Butter-smooth'; s.touchdown = { quality: 'Butter-smooth', sinkRate: 1.8, offset: 4 }; }
  if (mode === 'crashed') { s.grade = 'D'; s.endReason = 'Flew into the terrain'; }
  const ops = buildScene(s);
  const kinds = new Set(ops.map((o) => o.t));
  check(`scene(${mode}) paints a rich frame`, ops.length > 400 && kinds.has('text') && kinds.has('poly') && kinds.has('glow'),
    `${ops.length} ops`);
  const texts = ops.filter((o) => o.t === 'text').map((o) => o.s).join(' ');
  if (mode === 'flying') {
    check('HUD shows altitude, speed, heading', /ALTITUDE/.test(texts) && /AIRSPEED/.test(texts) && /°/.test(texts));
  }
}

console.log('offline / local-only references');
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const gameFiles = walk(join(here, '..', 'game'));
check('game/ has index.html plus sources', gameFiles.length >= 5, `${gameFiles.length} files`);
let networkRefs = 0;
for (const file of gameFiles) {
  const text = readFileSync(file, 'utf8');
  if (/https?:\/\//.test(text) || /url\(\s*['"]?\/\//.test(text) || /fetch\s*\(/.test(text)) {
    networkRefs += 1;
    console.log(`    network reference in ${file}`);
  }
}
check('no network references in game/', networkRefs === 0);
const html = readFileSync(join(here, '..', 'game', 'index.html'), 'utf8');
check('index.html loads only the local module', /src="src\/main\.js"/.test(html) && !/src="http/.test(html));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
