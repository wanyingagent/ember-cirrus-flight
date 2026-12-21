// Ember Cirrus Flight — pure simulation. No DOM, no canvas: the same module
// runs in the browser, in tools/selftest.mjs and inside main.ts, so the
// autopilot that proves the course can be finished flies the real rules.
//
// World model: the aircraft travels along +dist (metres) down a sunset
// canyon that opens onto a coast. `x` is lateral offset from the course
// centreline (-140..140), `alt` is height above the valley floor. Eight
// ember rings hang over the course; past the last one a lit runway waits.

export const COURSE = {
  length: 9200,
  runwayStart: 8280,
  runwayEnd: 9050,
  runwayHalfWidth: 26,
  startAlt: 132,
  startSpeed: 58,
  maxAlt: 340,
  minSpeed: 26,
  maxSpeed: 118,
  fuelSeconds: 150,
  rings: [
    { dist: 850, x: -18, alt: 128, r: 34, name: 'Canyon Gate' },
    { dist: 1780, x: 34, alt: 158, r: 33, name: 'River Bend' },
    { dist: 2720, x: -46, alt: 118, r: 32, name: 'Ember Arch' },
    { dist: 3680, x: 12, alt: 186, r: 33, name: 'Cirrus Shelf' },
    { dist: 4640, x: 58, alt: 142, r: 31, name: 'Town Lights' },
    { dist: 5620, x: -30, alt: 104, r: 31, name: 'Coast Turn' },
    { dist: 6620, x: 22, alt: 164, r: 30, name: 'Gull Spiral' },
    { dist: 7620, x: -8, alt: 96, r: 30, name: 'Final Ember' },
  ],
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// Deterministic wind: a slow sine gust field so every flight of the same
// inputs is the same flight (the self-test relies on this).
export function windAt(dist, time) {
  return Math.sin(dist * 0.0016 + time * 0.35) * 3.2 + Math.sin(dist * 0.004 - time * 0.8) * 1.4;
}

// Valley floor height profile: flat in the canyon, a gentle rise over the
// coastal bluff, flat again at the strip. Crashing is alt <= groundAt.
export function groundAt(dist) {
  if (dist < 5200) return 0;
  if (dist < 6200) return (dist - 5200) / 1000 * 14;
  if (dist < 7600) return 14;
  if (dist < 8280) return 14 * (1 - (dist - 7600) / 680);
  return 0;
}

export function newFlight() {
  return {
    mode: 'title', // title | flying | paused | won | crashed
    time: 0,
    dist: 0,
    x: 0,
    alt: COURSE.startAlt,
    speed: COURSE.startSpeed,
    throttle: 0.62,
    bank: 0, // -1..1, visual + turn rate
    pitch: 0, // -1..1 climb input smoothed
    heading: 284, // degrees, drifts with bank for the compass tape
    vSpeed: 0,
    fuel: 1,
    score: 0,
    ringIndex: 0,
    rings: COURSE.rings.map(() => 'pending'), // pending | hit | missed
    ringFlash: 0, // seconds of celebration left after a ring
    lastRingPoints: 0,
    message: '',
    messageTime: 0,
    boost: false,
    touchdown: null, // {quality, sinkRate, offset} once landed
    grade: '',
    endReason: '',
    particles: [],
    shake: 0,
  };
}

export function startFlight(s) {
  const fresh = newFlight();
  Object.assign(s, fresh, { mode: 'flying' });
  s.message = 'Thread the ember rings — land on the lit strip';
  s.messageTime = 3.2;
  return s;
}

// input: {pitch:-1..1, bank:-1..1, throttleDelta, boost}
export function step(s, input, dt) {
  if (s.mode !== 'flying') return s;
  dt = clamp(dt, 0, 0.05);
  s.time += dt;
  if (s.messageTime > 0) s.messageTime -= dt;
  if (s.ringFlash > 0) s.ringFlash -= dt;
  if (s.shake > 0) s.shake = Math.max(0, s.shake - dt * 2.2);

  // Controls ease toward the pilot's hands; nothing snaps.
  s.bank = lerp(s.bank, clamp(input.bank || 0, -1, 1), 1 - Math.exp(-dt * 4.5));
  s.pitch = lerp(s.pitch, clamp(input.pitch || 0, -1, 1), 1 - Math.exp(-dt * 4));
  s.throttle = clamp(s.throttle + (input.throttleDelta || 0) * dt, 0, 1);
  s.boost = !!input.boost && s.fuel > 0;

  // Fuel: cruise sips, boost gulps, an empty tank turns her into a glider.
  const burn = (0.35 + s.throttle * 0.75 + (s.boost ? 1.5 : 0)) / COURSE.fuelSeconds;
  s.fuel = clamp(s.fuel - burn * dt, 0, 1);
  const powered = s.fuel > 0;

  // Speed chases throttle (and gravity helps or hurts in a climb/dive).
  const target = powered
    ? lerp(34, 96, s.throttle) + (s.boost ? 22 : 0) - s.pitch * 9
    : 30 - s.pitch * 14;
  s.speed = clamp(lerp(s.speed, target, 1 - Math.exp(-dt * 0.9)), COURSE.minSpeed - 8, COURSE.maxSpeed);

  // Vertical: pitch authority grows with airspeed; no power, nose drops.
  const authority = clamp(s.speed / 60, 0.45, 1.5);
  s.vSpeed = s.pitch * 17 * authority + (powered ? 0 : -6.5);
  s.alt += s.vSpeed * dt;
  if (s.alt > COURSE.maxAlt) { s.alt = COURSE.maxAlt; s.vSpeed = Math.min(s.vSpeed, 0); }

  // Lateral: bank turns the aircraft, wind shoves it sideways.
  const wind = windAt(s.dist, s.time);
  s.x += (s.bank * s.speed * 0.42 + wind) * dt;
  s.heading = ((s.heading + s.bank * 14 * dt) % 360 + 360) % 360;
  if (s.x < -150) { s.x = -150; s.shake = Math.max(s.shake, 0.25); }
  if (s.x > 150) { s.x = 150; s.shake = Math.max(s.shake, 0.25); }

  const prevDist = s.dist;
  s.dist += s.speed * dt;

  // Exhaust / wingtip trail particles (visual only, deterministic-ish).
  if (s.particles.length < 90 && (s.boost || Math.abs(s.bank) > 0.55)) {
    s.particles.push({ x: s.x, alt: s.alt, dist: s.dist, life: 0.9, boost: s.boost });
  }
  for (const p of s.particles) p.life -= dt;
  s.particles = s.particles.filter((p) => p.life > 0);

  // Ring judgement: the instant the nose crosses a ring's plane.
  const ring = COURSE.rings[s.ringIndex];
  if (ring && prevDist < ring.dist && s.dist >= ring.dist) {
    const dx = s.x - ring.x;
    const dy = s.alt - ring.alt;
    const off = Math.hypot(dx, dy);
    if (off <= ring.r) {
      const centre = 1 - off / ring.r;
      s.lastRingPoints = Math.round(120 + centre * 180);
      s.score += s.lastRingPoints;
      s.rings[s.ringIndex] = 'hit';
      s.ringFlash = 1.4;
      s.message = centre > 0.82 ? `Dead centre! +${s.lastRingPoints}` : `${ring.name} threaded  +${s.lastRingPoints}`;
    } else {
      s.rings[s.ringIndex] = 'missed';
      s.lastRingPoints = 0;
      s.shake = Math.max(s.shake, 0.4);
      s.message = `${ring.name} missed — keep flying`;
    }
    s.messageTime = 2.4;
    s.ringIndex += 1;
    if (s.ringIndex >= COURSE.rings.length) {
      s.message = 'All rings done — line up on the lit runway';
      s.messageTime = 3;
    }
  }

  // Ground contact: a landing on the strip, a crash anywhere else.
  const ground = groundAt(s.dist);
  if (s.alt <= ground + 1.2) {
    const onStrip = s.dist >= COURSE.runwayStart && s.dist <= COURSE.runwayEnd;
    const centred = Math.abs(s.x) <= COURSE.runwayHalfWidth;
    if (onStrip && centred && s.ringIndex >= COURSE.rings.length) {
      const sink = Math.max(0, -s.vSpeed);
      const offset = Math.abs(s.x);
      const gentle = sink < 5 && s.speed < 72;
      const quality = sink < 2.6 && offset < 9 && s.speed < 62 ? 'Butter-smooth'
        : gentle ? 'Firm but fair' : 'Heavy arrival';
      s.touchdown = { quality, sinkRate: sink, offset, speed: s.speed };
      s.score += Math.round(300 + (gentle ? 150 : 40) + s.fuel * 220 + Math.max(0, 130 - s.time) * 2);
      s.grade = gradeFor(s);
      s.mode = 'won';
      s.endReason = quality;
    } else if (onStrip && s.ringIndex < COURSE.rings.length) {
      crash(s, 'You landed before finishing the rings');
    } else if (onStrip && !centred) {
      crash(s, 'Off the side of the strip');
    } else {
      crash(s, s.fuel <= 0 ? 'Glided into the valley floor' : 'Flew into the terrain');
    }
    s.alt = Math.max(s.alt, ground);
    return s;
  }

  if (s.dist > COURSE.length) crash(s, 'Overshot the strip into the dusk');
  return s;
}

function crash(s, reason) {
  s.mode = 'crashed';
  s.endReason = reason;
  s.grade = gradeFor(s);
  s.shake = 1;
}

export function gradeFor(s) {
  const hits = s.rings.filter((r) => r === 'hit').length;
  if (s.mode !== 'won' && hits < COURSE.rings.length) {
    return hits >= 6 ? 'C' : hits >= 4 ? 'D' : '—';
  }
  if (s.score >= 2100) return 'S';
  if (s.score >= 1800) return 'A';
  if (s.score >= 1450) return 'B';
  return 'C';
}

export function objective(s) {
  if (s.ringIndex < COURSE.rings.length) {
    const ring = COURSE.rings[s.ringIndex];
    return {
      kind: 'ring',
      label: `Ring ${s.ringIndex + 1}/${COURSE.rings.length} · ${ring.name}`,
      dist: Math.max(0, ring.dist - s.dist),
      dx: ring.x - s.x,
      dy: ring.alt - s.alt,
      ring,
    };
  }
  return {
    kind: 'runway',
    label: 'Land on the lit runway',
    dist: Math.max(0, COURSE.runwayStart + 260 - s.dist),
    dx: -s.x,
    dy: 6 - s.alt,
    ring: null,
  };
}

// A simple proportional pilot. Used by the self-test and by main.ts to prove
// the whole loop (rings -> runway -> grade) is completable, and offered in
// game as a demo autopilot toggle (key G) so anyone can watch a full flight.
export function autopilotInput(s) {
  const obj = objective(s);
  let targetX;
  let targetAlt;
  let targetSpeed;
  if (obj.kind === 'ring') {
    targetX = obj.ring.x;
    targetAlt = obj.ring.alt;
    targetSpeed = 74;
  } else {
    // Glide slope: be at ~55 m over the threshold, touch down past it.
    const toTouch = COURSE.runwayStart + 300 - s.dist;
    targetX = 0;
    targetAlt = clamp(toTouch * 0.085, 0, 90);
    targetSpeed = toTouch > 700 ? 66 : 52;
  }
  const bank = clamp((targetX - s.x) * 0.035 - s.bank * 0.25, -1, 1);
  const pitch = clamp((targetAlt - s.alt) * 0.045 - s.vSpeed * 0.03, -1, 1);
  const throttleDelta = clamp((targetSpeed - s.speed) * 0.05, -0.7, 0.7);
  return { bank, pitch, throttleDelta, boost: false };
}

export function flyAutopilot(maxSeconds = 240) {
  const s = startFlight(newFlight());
  const dt = 1 / 60;
  let steps = 0;
  while (s.mode === 'flying' && s.time < maxSeconds) {
    step(s, autopilotInput(s), dt);
    steps += 1;
  }
  return { state: s, steps };
}
