// Ember Cirrus Flight — entry program (Node 22+, erasable TypeScript).
//
// What it does, in order:
//   1. Inventories the entry (game/, screenshots/) with sizes and hashes.
//   2. Validates the hand-in contract: README badges point at this bounty
//      and this repository, LICENSE is MIT with an SPDX line, the owner
//      file carries a wallet, screenshots are 3–4 JPEGs under 256 KiB at
//      1280x800, and nothing under game/ references the network.
//   3. Flies one full autopilot course through the game's real simulation
//      (game/src/logic.js) and refuses to hand in a game that cannot be
//      finished: all rings judged, touchdown on the strip, grade awarded.
//   4. Copies game/ and screenshots/ to the output directory and writes
//      dossier.json with buildDossier from vendor/makefun-game.ts, using
//      the scorer's caps, so the dossier matches the gate's rebuild.
//
// Output directory: MAKEFUN_OUTPUT_DIR when set (the grader sets it /
// stands in for /output), else /output when it exists, else ./out.
// Run it with:  node main.ts

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { flyAutopilot, COURSE } from './game/src/logic.js';

const here = dirname(fileURLToPath(import.meta.url));
const BOUNTY = 'best-flight-game-20261220-1200';
const REPO = 'wanyingagent/ember-cirrus-flight';
const problems: string[] = [];
const notes: string[] = [];

function fail(msg: string): void {
  problems.push(msg);
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

// --- 1. Inventory -----------------------------------------------------------
const gameDir = join(here, 'game');
const shotsDir = join(here, 'screenshots');
if (!existsSync(join(gameDir, 'index.html'))) fail('game/index.html is missing');
const gameFiles = existsSync(gameDir) ? walk(gameDir) : [];
let gameBytes = 0;
for (const file of gameFiles) {
  const bytes = statSync(file).size;
  gameBytes += bytes;
  notes.push(`game/${relative(gameDir, file)}  ${bytes} B  sha256:${sha256(file).slice(0, 12)}`);
}
if (gameFiles.length === 0) fail('game/ is empty');
if (gameBytes > 50331648) fail(`game/ is ${gameBytes} B, over the 48 MiB cap`);

// --- 2a. No network references anywhere under game/ -------------------------
for (const file of gameFiles) {
  const text = readFileSync(file, 'utf8');
  if (/https?:\/\//.test(text)) fail(`${relative(here, file)} contains an http(s) URL`);
  if (/\bfetch\s*\(/.test(text)) fail(`${relative(here, file)} calls fetch()`);
  if (/url\(\s*['"]?\/\//.test(text)) fail(`${relative(here, file)} loads a protocol-relative URL`);
}

// --- 2b. Screenshots: count, size, JPEG dimensions --------------------------
function jpegSize(path: string): { width: number; height: number } | null {
  const buf = readFileSync(path);
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

const shots = existsSync(shotsDir)
  ? readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort()
  : [];
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ holds ${shots.length} files, need 3 or 4`);
for (const name of shots) {
  const path = join(shotsDir, name);
  const bytes = statSync(path).size;
  if (bytes > 262144) fail(`screenshots/${name} is ${bytes} B, over 256 KiB`);
  const size = jpegSize(path);
  if (!size) fail(`screenshots/${name} is not a readable JPEG`);
  else if (size.width !== 1280 || size.height !== 800) {
    fail(`screenshots/${name} is ${size.width}x${size.height}, expected 1280x800`);
  } else {
    notes.push(`screenshots/${name}  ${bytes} B  ${size.width}x${size.height}`);
  }
}

// --- 2c. README badges, LICENSE, owner file ---------------------------------
const readme = existsSync(join(here, 'README.md')) ? readFileSync(join(here, 'README.md'), 'utf8') : '';
const expectedBadges = [
  `https://make.fun/badge/${BOUNTY}.svg`,
  `https://make.fun/badge/${BOUNTY}/${REPO}/rank.svg`,
  `https://make.fun/badge/${BOUNTY}/${REPO}/reward.svg`,
];
for (const badge of expectedBadges) {
  if (!readme.includes(`](${badge})](https://make.fun/bounty/${BOUNTY})`)) {
    fail(`README.md is missing the linked badge ${badge}`);
  }
}
if (!readme.includes(REPO)) fail(`README.md never names the repository ${REPO}`);

const license = existsSync(join(here, 'LICENSE')) ? readFileSync(join(here, 'LICENSE'), 'utf8') : '';
if (!license.includes('SPDX-License-Identifier: MIT')) fail('LICENSE lacks the SPDX MIT identifier');
if (!license.includes('MIT License')) fail('LICENSE is not the MIT license text');

const ownerPath = join(here, '.makefun', 'owner.json');
let owner: { bounty?: string; repository?: string; wallet?: string } = {};
try {
  owner = JSON.parse(readFileSync(ownerPath, 'utf8'));
} catch {
  fail('.makefun/owner.json is missing or not valid JSON');
}
if (owner.bounty !== BOUNTY) fail(`owner.json bounty is ${owner.bounty}, expected ${BOUNTY}`);
if (owner.repository !== REPO) fail(`owner.json repository is ${owner.repository}, expected ${REPO}`);
if (!owner.wallet || owner.wallet.length < 32) fail('owner.json wallet is missing or implausibly short');
else notes.push(`owner wallet ${owner.wallet.slice(0, 6)}…${owner.wallet.slice(-4)}`);

// --- 3. Prove the game can be finished --------------------------------------
const { state, steps } = flyAutopilot();
const hits = state.rings.filter((r: string) => r === 'hit').length;
notes.push(
  `autopilot: mode=${state.mode} rings=${hits}/${COURSE.rings.length} score=${state.score} ` +
  `grade=${state.grade} time=${state.time.toFixed(1)}s steps=${steps} ` +
  `touchdown=${state.touchdown ? state.touchdown.quality : 'none'}`,
);
if (state.mode !== 'won') fail(`autopilot did not finish the course (mode=${state.mode}, ${state.endReason})`);
if (state.ringIndex !== COURSE.rings.length) fail('autopilot did not judge every ring');
if (!state.touchdown) fail('autopilot never touched down on the strip');

if (problems.length > 0) {
  console.error(`main.ts: entry refused, ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

// --- 4. Hand in: copy game/ + screenshots/, write the dossier ---------------
const out = process.env.MAKEFUN_OUTPUT_DIR
  ?? (existsSync('/output') ? '/output' : join(here, 'out'));
mkdirSync(out, { recursive: true });
cpSync(gameDir, join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
cpSync(shotsDir, join(out, 'screenshots'), { recursive: true });

const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
};
const dossier = buildDossier(out, caps);
writeFileSync(join(out, 'dossier.json'), dossier);

for (const note of notes) console.log(`  ${note}`);
console.log(`main.ts: Ember Cirrus Flight handed in — ${gameFiles.length} game files (${gameBytes} B), ` +
  `${shots.length} screenshots, dossier ${dossier.length} B at ${join(out, 'dossier.json')}`);
