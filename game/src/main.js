// Ember Cirrus Flight — browser shell: Canvas2D backend for the shared
// display list, keyboard + mouse input, and the frame loop.

import { newFlight, startFlight, step, autopilotInput } from './logic.js';
import { buildScene, W, H } from './scene.js';
import { FlightAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const state = newFlight();
const audio = new FlightAudio();
const keys = new Set();
let mouse = null; // {x,y} in logical coords while steering
let autopilot = false;
let prevRingIndex = 0;
let prevMode = state.mode;

function fitCanvas() {
  const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = `${Math.floor(W * scale)}px`;
  canvas.style.height = `${Math.floor(H * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

function paint(ops) {
  for (const op of ops) {
    ctx.save();
    ctx.globalAlpha = op.alpha == null ? 1 : op.alpha;
    if (op.t === 'vgrad') {
      const g = ctx.createLinearGradient(0, op.y, 0, op.y + op.h);
      for (const [at, color] of op.stops) g.addColorStop(at, color);
      ctx.fillStyle = g;
      ctx.fillRect(op.x, op.y, op.w, op.h);
    } else if (op.t === 'rect') {
      if (op.fill) {
        ctx.fillStyle = op.fill;
        ctx.beginPath();
        ctx.roundRect(op.x, op.y, op.w, op.h, op.r || 0);
        ctx.fill();
      }
    } else if (op.t === 'poly') {
      ctx.beginPath();
      op.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      if (op.fill) { ctx.fillStyle = op.fill; ctx.fill(); }
      if (op.stroke) { ctx.strokeStyle = op.stroke; ctx.lineWidth = op.lw || 1; ctx.stroke(); }
    } else if (op.t === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(op.x, op.y, Math.max(op.rx, 0.1), Math.max(op.ry, 0.1), 0, 0, Math.PI * 2);
      if (op.fill) { ctx.fillStyle = op.fill; ctx.fill(); }
      if (op.stroke) { ctx.strokeStyle = op.stroke; ctx.lineWidth = op.lw || 1; ctx.stroke(); }
    } else if (op.t === 'glow') {
      const g = ctx.createRadialGradient(op.x, op.y, 0, op.x, op.y, op.r);
      g.addColorStop(0, op.color);
      g.addColorStop(1, 'transparent');
      ctx.globalAlpha = op.alpha;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(op.x, op.y, op.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (op.t === 'line') {
      ctx.beginPath();
      op.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.strokeStyle = op.stroke;
      ctx.lineWidth = op.lw || 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    } else if (op.t === 'text') {
      ctx.fillStyle = op.fill;
      ctx.font = `${op.weight || 700} ${op.size}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
      ctx.textAlign = op.align || 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = 'rgba(20,10,30,0.55)';
      ctx.shadowBlur = op.size > 30 ? 10 : 4;
      ctx.shadowOffsetY = 2;
      ctx.fillText(op.s, op.x, op.y);
    }
    ctx.restore();
  }
  // Vignette.
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, W * 0.72);
  v.addColorStop(0, 'transparent');
  v.addColorStop(1, 'rgba(16,8,28,0.42)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
}

function readInput() {
  if (autopilot) return autopilotInput(state);
  let pitch = 0;
  let bank = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) pitch += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) pitch -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) bank -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) bank += 1;
  if (mouse && !pitch && !bank) {
    bank = Math.max(-1, Math.min(1, (mouse.x - W / 2) / 260));
    pitch = Math.max(-1, Math.min(1, (H * 0.46 - mouse.y) / 210));
  }
  let throttleDelta = 0;
  if (keys.has('ShiftLeft') || keys.has('ShiftRight')) throttleDelta += 0.55;
  if (keys.has('ControlLeft') || keys.has('ControlRight')) throttleDelta -= 0.55;
  return { pitch, bank, throttleDelta, boost: keys.has('Space') };
}

function begin() {
  audio.ensure();
  startFlight(state);
  prevRingIndex = 0;
}

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'Enter' && state.mode !== 'flying' && state.mode !== 'paused') begin();
  else if (e.code === 'KeyR' && state.mode !== 'title') begin();
  else if ((e.code === 'KeyP' || e.code === 'Escape')) {
    if (state.mode === 'flying') state.mode = 'paused';
    else if (state.mode === 'paused') state.mode = 'flying';
  } else if (e.code === 'KeyM') audio.toggleMute();
  else if (e.code === 'KeyG') {
    autopilot = !autopilot;
    if (autopilot && state.mode === 'title') begin();
    state.message = autopilot ? 'Demo autopilot on — G to take the stick' : 'You have the stick';
    state.messageTime = 2.4;
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

function logicalPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
}
canvas.addEventListener('mousemove', (e) => { mouse = logicalPos(e); });
canvas.addEventListener('mouseleave', () => { mouse = null; });
canvas.addEventListener('click', () => {
  audio.ensure();
  if (state.mode === 'title' || state.mode === 'won' || state.mode === 'crashed') begin();
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  state.throttle = Math.max(0, Math.min(1, state.throttle - Math.sign(e.deltaY) * 0.06));
}, { passive: false });

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (state.mode === 'title' || state.mode === 'won' || state.mode === 'crashed') {
    state.time += dt; // idle animation: prop, clouds, pulses
  } else if (state.mode === 'flying') {
    step(state, readInput(), dt);
    if (state.ringIndex !== prevRingIndex) {
      const hit = state.rings[prevRingIndex] === 'hit';
      if (hit) audio.ring(state.lastRingPoints >= 270);
      else audio.miss();
      prevRingIndex = state.ringIndex;
    }
    if (state.mode !== prevMode) {
      if (state.mode === 'won') { audio.thump(state.touchdown && state.touchdown.sinkRate > 5); audio.victory(); }
      if (state.mode === 'crashed') audio.thump(true);
    }
  }
  prevMode = state.mode;
  audio.update(state);
  paint(buildScene(state));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
