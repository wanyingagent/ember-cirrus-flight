// Ember Cirrus Flight — scene renderer.
//
// buildScene(state, w, h) returns a flat display list of drawing primitives
// (gradients, polygons, ellipses, glows, lines, text). The browser paints it
// on Canvas2D (game/src/main.js); tools/rasterize.py paints the identical
// list offline for screenshots/. One renderer, two backends, so the
// screenshots are exactly what a player sees.
//
// The look: last light over a red-rock canyon that opens onto a coast.
// Layered snow-capped ranges, a winding river, patchwork fields, a town
// switching its lights on, the sea catching the sunset on the right, and a
// cream-and-ember prop plane in chase view with lit instruments below.

import { COURSE, groundAt, objective, windAt } from './logic.js';

export const W = 1280;
export const H = 800;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// Small deterministic hash so terrain detail is stable frame to frame.
function hash(n) {
  let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

class Pen {
  constructor() { this.ops = []; }
  vgrad(x, y, w, h, stops, alpha = 1) { this.ops.push({ t: 'vgrad', x, y, w, h, stops, alpha }); }
  rect(x, y, w, h, fill, alpha = 1, r = 0) { this.ops.push({ t: 'rect', x, y, w, h, fill, alpha, r }); }
  poly(pts, fill, alpha = 1, stroke = null, lw = 1) { this.ops.push({ t: 'poly', pts, fill, alpha, stroke, lw }); }
  ellipse(x, y, rx, ry, fill, alpha = 1, stroke = null, lw = 1) {
    this.ops.push({ t: 'ellipse', x, y, rx, ry, fill, alpha, stroke, lw });
  }
  glow(x, y, r, color, alpha = 0.5) { this.ops.push({ t: 'glow', x, y, r, color, alpha }); }
  line(pts, stroke, lw = 2, alpha = 1) { this.ops.push({ t: 'line', pts, stroke, lw, alpha }); }
  text(x, y, s, size, fill, align = 'left', weight = 700, alpha = 1) {
    this.ops.push({ t: 'text', x, y, s, size, fill, align, weight, alpha });
  }
}

// Project a world point (lateral x, altitude, distance ahead) to screen.
// f is the focal length in pixels; the horizon sits at horizonY.
function makeProjector(s, w, h) {
  const horizonY = h * 0.42 - s.pitch * 46 + clamp((s.alt - 130) * 0.12, -26, 30);
  const cx = w / 2 - s.bank * 54;
  const f = h * 1.18;
  const camAlt = s.alt + 7;
  return {
    horizonY, cx, f,
    project(x, alt, ahead) {
      const z = Math.max(ahead, 6);
      return {
        x: cx + ((x - s.x) * f) / z,
        y: horizonY + ((camAlt - alt) * f) / z,
        scale: f / z,
      };
    },
  };
}

function sky(p, s, w, h, horizonY) {
  p.vgrad(0, 0, w, horizonY + 90, [
    [0, '#1d2a5e'], [0.34, '#4a3a7d'], [0.58, '#9c4a72'],
    [0.8, '#e06a4e'], [0.94, '#f7a54b'], [1, '#ffd98a'],
  ]);
  // Stars fading in overhead.
  for (let i = 0; i < 90; i++) {
    const x = hash(i * 3 + 1) * w;
    const y = hash(i * 7 + 2) * horizonY * 0.52;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(s.time * 0.7 + i));
    p.ellipse(x, y, 1.4, 1.4, '#ffffff', 0.5 * tw * (1 - y / (horizonY * 0.6)));
  }
  // The sun, low and huge, slightly right of the course.
  const sunX = w * 0.63 - s.bank * 30 - s.x * 0.35;
  const sunY = horizonY - 128;
  p.glow(sunX, sunY, 340, '#ff9a3c', 0.55);
  p.glow(sunX, sunY, 190, '#ffc46b', 0.65);
  p.ellipse(sunX, sunY, 62, 62, '#fff3c4', 0.98);
  p.ellipse(sunX, sunY, 52, 52, '#ffe9a8', 1);
  // Horizontal cirrus bands catching ember light.
  for (let i = 0; i < 9; i++) {
    const y = 34 + i * 34 + hash(i + 40) * 16;
    const drift = ((s.time * (3 + i) + i * 260 - s.dist * 0.012) % (w + 520)) - 260;
    const warm = i > 4;
    for (let k = 0; k < 5; k++) {
      p.ellipse(drift + k * 74, y + Math.sin(k * 1.7 + i) * 4, 88 - k * 9, 7.5 - k * 0.7,
        warm ? '#ffb37a' : '#c9b8e8', warm ? 0.34 : 0.22);
    }
  }
  // A few nearer puffy clouds with lit undersides.
  for (let i = 0; i < 7; i++) {
    const base = hash(i * 13 + 5);
    const x = ((base * (w + 700) - s.dist * 0.05 - s.time * 6) % (w + 700) + w + 700) % (w + 700) - 350;
    const y = 90 + hash(i * 17 + 3) * 190;
    const sc = 0.45 + hash(i * 19) * 0.55;
    cloud(p, x, y, sc, '#f2cdb8', '#ff9d6b');
  }
}

function cloud(p, x, y, sc, top, under) {
  const puffs = [[0, 0, 62, 24], [-46, 8, 44, 18], [48, 9, 48, 19], [-16, -14, 40, 20], [24, -11, 36, 17]];
  for (const [dx, dy, rx, ry] of puffs) p.ellipse(x + dx * sc, y + (dy + 7) * sc, rx * sc, ry * sc, under, 0.5);
  for (const [dx, dy, rx, ry] of puffs) p.ellipse(x + dx * sc, y + dy * sc, rx * sc, ry * sc, top, 0.82);
}

// One parallax mountain range: jagged ridge, shaded faces, snow on the
// high peaks, haze at the foot.
function range(p, s, w, horizonY, opt) {
  const { base, amp, color, shade, snow, seed, par, alpha } = opt;
  const pts = [];
  const peaks = [];
  const n = 26;
  const off = s.x * par + s.dist * par * 0.02;
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * (w + 240) - 120;
    const hgt = amp * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.93 + seed) * 0.6 + Math.sin(i * 0.71 + seed * 2) * 0.55));
    const y = horizonY + base - hgt;
    pts.push([x - (off % 90), y]);
    if (hgt > amp * 0.78) peaks.push([x - (off % 90), y, hgt]);
  }
  p.poly([...pts, [w + 160, horizonY + base + 60], [-160, horizonY + base + 60]], color, alpha);
  // Shaded facets: darker triangles down the right face of each high point.
  for (let i = 1; i < pts.length - 1; i++) {
    if (pts[i][1] < pts[i - 1][1] && pts[i][1] < pts[i + 1][1]) {
      p.poly([pts[i], [pts[i][0] + 46, horizonY + base + 8], pts[i + 1]], shade, alpha * 0.55);
    }
  }
  if (snow) {
    for (const [x, y] of peaks) {
      p.poly([[x, y], [x - 17, y + 21], [x - 6, y + 16], [x + 2, y + 24], [x + 9, y + 15], [x + 18, y + 22]],
        '#fff4e6', alpha * 0.95);
    }
  }
}

function terrain(p, s, w, h, proj) {
  const { horizonY } = proj;
  // Distant ranges, far to near.
  range(p, s, w, horizonY, { base: 6, amp: 150, color: '#6d5a9e', shade: '#574a86', snow: true, seed: 2.1, par: 0.14, alpha: 0.9 });
  range(p, s, w, horizonY, { base: 26, amp: 118, color: '#7c4a6e', shade: '#633c5c', snow: true, seed: 5.7, par: 0.3, alpha: 0.96 });
  p.rect(0, horizonY - 6, w, 44, '#f7a54b', 0.16); // haze band
  range(p, s, w, horizonY, { base: 58, amp: 92, color: '#8a4638', shade: '#6e372c', snow: false, seed: 9.3, par: 0.62, alpha: 1 });

  p.vgrad(0, horizonY + 30, w, h - horizonY, [[0, '#a8623f'], [0.4, '#7d6a3e'], [1, '#4f6636']]);
  // Ground: perspective strips from far to near. Each strip is a slice of
  // valley floor at a known distance ahead, split into fields / river /
  // sea / canyon walls by world x, so the world slides past coherently.
  const strips = [];
  for (let z = 2600; z >= 30; z *= 0.82) strips.push(z);
  strips.push(18);
  const fieldColors = ['#7d9b4a', '#a8a04e', '#5f8440', '#c2a15a', '#8fa653', '#6d8f57'];
  for (let si = 0; si < strips.length - 1; si++) {
    const zFar = strips[si];
    const zNear = strips[si + 1];
    const worldFar = s.dist + zFar;
    const worldNear = s.dist + zNear;
    const seg = Math.floor(worldNear / 260);
    const coastT = clamp((worldNear - 4700) / 1400, 0, 1); // sea creeps in
    const canyonT = clamp(1 - worldNear / 3600, 0, 1); // walls close early
    // Lateral slices across the valley.
    const slices = 14;
    const xFrom = -520;
    const xTo = 520;
    for (let xi = 0; xi < slices; xi++) {
      const x0 = xFrom + ((xTo - xFrom) * xi) / slices;
      const x1 = xFrom + ((xTo - xFrom) * (xi + 1)) / slices;
      const xm = (x0 + x1) / 2;
      const a = proj.project(x0, groundAt(worldFar), zFar);
      const b = proj.project(x1, groundAt(worldFar), zFar);
      const c = proj.project(x1, groundAt(worldNear), zNear);
      const d = proj.project(x0, groundAt(worldNear), zNear);
      if (c.y < horizonY - 4 && d.y < horizonY - 4) continue;
      let fill;
      let alpha = 1;
      const riverX = Math.sin(worldNear * 0.0011) * 85 - 40;
      if (xm > 150 + (1 - coastT) * 420) {
        fill = (seg + xi) % 2 ? '#2e6f8e' : '#357d9c'; // sea
      } else if (Math.abs(xm - riverX) < 19 && coastT < 0.85) {
        fill = '#2f7ea6'; // river catching sky
      } else if (Math.abs(xm) > 235 - canyonT * 60) {
        fill = (seg + xi) % 2 ? '#9c5138' : '#8a4630'; // canyon wall / bluff
      } else if (Math.abs(xm) < 30 && worldNear > COURSE.runwayStart - 500) {
        fill = '#5d7a44'; // airfield grass
      } else {
        fill = fieldColors[Math.floor(hash(seg * 31 + xi * 7) * fieldColors.length)];
      }
      // Sunset wash: far strips melt into the light.
      const fog = clamp(zFar / 2600, 0, 1);
      p.poly([[a.x, a.y], [b.x, b.y], [c.x, c.y], [d.x, d.y]], fill, alpha);
      if (fog > 0.25) p.poly([[a.x, a.y], [b.x, b.y], [c.x, c.y], [d.x, d.y]], '#e88a5a', (fog - 0.25) * 0.42);
      // Texture: crop rows on fields, strata bands on canyon walls, foam
      // flecks on the sea — cheap marks that break up the flat colour.
      if (zNear < 1100 && c.y - a.y > 7) {
        const kind = Math.abs(xm) > 235 - canyonT * 60 ? 'wall'
          : xm > 150 + (1 - coastT) * 420 ? 'sea' : 'field';
        for (let k = 1; k <= 2; k++) {
          const t = k / 3;
          const lx = lerp(a.x, d.x, t); const ly = lerp(a.y, d.y, t);
          const rx = lerp(b.x, c.x, t); const ry = lerp(b.y, c.y, t);
          if (kind === 'field' && hash(seg * 7 + xi * 13 + k) > 0.35) {
            p.line([[lx, ly], [rx, ry]], '#3f5c2e', 1.6, 0.28);
          } else if (kind === 'wall') {
            p.line([[lx, ly], [rx, ry]], k % 2 ? '#c47a4e' : '#6e372c', 2.2, 0.4);
          } else if (kind === 'sea' && hash(seg * 3 + xi + k * 9) > 0.45) {
            const mx = (lx + rx) / 2; const my = (ly + ry) / 2;
            p.line([[mx - 14, my], [mx + 14, my]], '#cfeefc', 1.8, 0.35);
          }
        }
      }
    }
    // River sparkle + road dashes on nearer strips.
    if (zNear < 900) {
      const riverX = Math.sin(worldNear * 0.0011) * 85 - 40;
      const rp = proj.project(riverX, groundAt(worldNear), zNear);
      p.ellipse(rp.x, rp.y, 26 * rp.scale * 0.4 + 4, 3.2, '#bfe9ff', 0.35);
      if (seg % 2 === 0) {
        const road = proj.project(96, groundAt(worldNear), zNear);
        p.ellipse(road.x, road.y, 7 * road.scale * 0.35 + 2, 2.4, '#f5e6c8', 0.5);
      }
    }
  }

  // Town: a cluster of rooftops with lit windows near the 4.6 km mark,
  // drawn when it is ahead; lights twinkle on as dusk deepens.
  const townAhead = 4720 - s.dist;
  if (townAhead > -300 && townAhead < 2400) {
    for (let i = 0; i < 46; i++) {
      const hx = 60 + hash(i * 3 + 90) * 170;
      const hd = 4520 + hash(i * 5 + 91) * 420;
      const ahead = hd - s.dist;
      if (ahead < 24) continue;
      const pt = proj.project(hx, groundAt(hd), ahead);
      const bw = clamp(15 * pt.scale, 2, 30);
      const bh = bw * (0.55 + hash(i + 7) * 0.5);
      if (pt.x < -40 || pt.x > w + 40) continue;
      p.rect(pt.x - bw / 2, pt.y - bh, bw, bh, i % 3 ? '#6e4636' : '#7d5240', 0.96);
      p.poly([[pt.x - bw / 2 - 2, pt.y - bh], [pt.x, pt.y - bh - bw * 0.34], [pt.x + bw / 2 + 2, pt.y - bh]], '#4c2f2c', 0.98);
      if (bw > 6) {
        p.rect(pt.x - bw * 0.28, pt.y - bh * 0.62, bw * 0.18, bh * 0.24, '#ffd98a', 0.95);
        p.rect(pt.x + bw * 0.12, pt.y - bh * 0.62, bw * 0.18, bh * 0.24, '#ffe9a8', 0.9);
        p.glow(pt.x, pt.y - bh * 0.5, bw * 0.9, '#ffb35c', 0.16);
      }
    }
  }

  // Pine trees scattered on the near slopes.
  for (let i = 0; i < 60; i++) {
    const td = Math.floor(s.dist / 90) * 90 + i * 90 + hash(i * 11) * 60;
    const ahead = td - s.dist;
    if (ahead < 40 || ahead > 1500) continue;
    const side = i % 2 ? 1 : -1;
    const tx = side * (150 + hash(i * 13 + Math.floor(td / 90)) * 130);
    const pt = proj.project(tx, groundAt(td), ahead);
    const th = clamp(17 * pt.scale, 2, 54);
    if (pt.x < -30 || pt.x > w + 30) continue;
    p.poly([[pt.x, pt.y - th], [pt.x - th * 0.26, pt.y], [pt.x + th * 0.26, pt.y]], '#2f5233', 0.95);
    p.poly([[pt.x, pt.y - th * 1.18], [pt.x - th * 0.18, pt.y - th * 0.42], [pt.x + th * 0.18, pt.y - th * 0.42]], '#3a6540', 0.95);
  }
}

function runway(p, s, proj) {
  const z0 = COURSE.runwayStart - s.dist;
  const z1 = COURSE.runwayEnd - s.dist;
  if (z1 < 10 || z0 > 2600) return;
  const near = Math.max(z0, 14);
  const hw = COURSE.runwayHalfWidth;
  const a = proj.project(-hw, 0, Math.max(z1, near + 60));
  const b = proj.project(hw, 0, Math.max(z1, near + 60));
  const c = proj.project(hw, 0, near);
  const d = proj.project(-hw, 0, near);
  p.poly([[a.x, a.y], [b.x, b.y], [c.x, c.y], [d.x, d.y]], '#33383f', 1);
  p.poly([[a.x, a.y], [b.x, b.y], [c.x, c.y], [d.x, d.y]], '#f7a54b', 0.07);
  // Threshold bars, centreline dashes, edge lights.
  for (let i = 0; i < 6; i++) {
    const lx = -hw + 6 + i * ((hw * 2 - 12) / 5);
    const t0 = proj.project(lx - 1.6, 0, z0 + 26);
    const t1 = proj.project(lx + 1.6, 0, z0 + 26);
    const t2 = proj.project(lx + 1.6, 0, z0 + 74);
    const t3 = proj.project(lx - 1.6, 0, z0 + 74);
    if (z0 > 0) p.poly([[t0.x, t0.y], [t1.x, t1.y], [t2.x, t2.y], [t3.x, t3.y]], '#f4f1e6', 0.92);
  }
  for (let dz = 130; dz < COURSE.runwayEnd - COURSE.runwayStart - 60; dz += 110) {
    const z = z0 + dz;
    if (z < 16) continue;
    const m0 = proj.project(-1.1, 0, z);
    const m1 = proj.project(1.1, 0, z);
    const m2 = proj.project(1.1, 0, z + 52);
    const m3 = proj.project(-1.1, 0, z + 52);
    p.poly([[m0.x, m0.y], [m1.x, m1.y], [m2.x, m2.y], [m3.x, m3.y]], '#ffffff', 0.85);
  }
  for (let dz = 0; dz <= COURSE.runwayEnd - COURSE.runwayStart; dz += 96) {
    const z = z0 + dz;
    if (z < 16 || z > 2400) continue;
    for (const side of [-1, 1]) {
      const pt = proj.project(side * (hw + 3), 0, z);
      const r = clamp(2.6 * pt.scale, 1.2, 7);
      p.glow(pt.x, pt.y, r * 3.4, '#ffd98a', 0.5);
      p.ellipse(pt.x, pt.y, r, r, '#ffeec2', 1);
    }
  }
  // Approach lights leading in.
  for (let i = 1; i <= 5; i++) {
    const z = z0 - i * 90;
    if (z < 16) continue;
    const pt = proj.project(0, 0, z);
    const r = clamp(2.2 * pt.scale, 1, 6);
    p.glow(pt.x, pt.y, r * 4, '#7df0ff', 0.45);
    p.ellipse(pt.x, pt.y, r, r, '#d8fbff', 1);
  }
}

function rings(p, s, proj, w) {
  // Far to near so nearer rings paint over farther ones.
  const order = COURSE.rings.map((r, i) => ({ r, i })).filter(({ r }) => r.dist - s.dist > -60 && r.dist - s.dist < 3000)
    .sort((a, b) => b.r.dist - a.r.dist);
  for (const { r, i } of order) {
    const ahead = Math.max(r.dist - s.dist, 8);
    const c = proj.project(r.x, r.alt, ahead);
    const rad = r.r * c.scale;
    if (rad < 3 || c.x < -rad * 2 || c.x > w + rad * 2) continue;
    const status = s.rings[i];
    const active = i === s.ringIndex && s.mode === 'flying';
    const col = status === 'hit' ? '#69f0ae' : status === 'missed' ? '#ff5a5a' : active ? '#ffb03a' : '#ff8a5c';
    const core = status === 'hit' ? '#d9ffe9' : active ? '#fff3c4' : '#ffd9b0';
    const pulse = active ? 1 + Math.sin(s.time * 4) * 0.03 : 1;
    // Beacon of light to the ground for the active ring.
    if (active) {
      const g = proj.project(r.x, groundAt(r.dist), ahead);
      p.poly([[c.x - rad * 0.16, c.y], [c.x + rad * 0.16, c.y], [g.x + rad * 0.3, g.y], [g.x - rad * 0.3, g.y]], '#ffb03a', 0.13);
      p.glow(c.x, c.y, rad * 1.9, '#ff9a3c', 0.4);
    }
    const lw = clamp(rad * 0.14, 2, 26);
    p.ellipse(c.x, c.y, rad * pulse, rad * pulse, null, 0.32, col, lw * 2.1);
    p.ellipse(c.x, c.y, rad * pulse, rad * pulse, null, 0.95, col, lw);
    p.ellipse(c.x, c.y, rad * pulse * 0.93, rad * pulse * 0.93, null, 0.9, core, Math.max(1.5, lw * 0.34));
    // Ember studs around the rim.
    const studs = rad > 26 ? 12 : 0;
    for (let k = 0; k < studs; k++) {
      const ang = (k / studs) * Math.PI * 2 + s.time * (active ? 0.5 : 0.08);
      const sx = c.x + Math.cos(ang) * rad * pulse;
      const sy = c.y + Math.sin(ang) * rad * pulse;
      p.glow(sx, sy, clamp(rad * 0.16, 3, 16), col, 0.55);
      p.ellipse(sx, sy, clamp(rad * 0.045, 1.4, 5), clamp(rad * 0.045, 1.4, 5), '#fff8e6', 1);
    }
    if (active && rad > 20) {
      p.text(c.x, c.y - rad - 44, r.name.toUpperCase(), clamp(rad * 0.24, 11, 19), '#ffd9a8', 'center', 700, 0.95);
      p.text(c.x, c.y - rad - 16, `${Math.round(ahead)} m`, clamp(rad * 0.3, 13, 24), '#fff3c4', 'center', 800);
    }
  }
}

// The aircraft, chase view, drawn big and detailed: cream fuselage with an
// ember cheatline, tapered wings with lit tips, tail feathers, a glassy
// canopy with a sunset highlight, spinning prop blur and nav lights.
function plane(p, s, w, h) {
  const bob = Math.sin(s.time * 2.1) * 3;
  const cx = w / 2 + s.bank * 26;
  const cy = h * 0.615 + bob - s.pitch * 16;
  const bankA = s.bank * 0.34;
  const cos = Math.cos(bankA);
  const sin = Math.sin(bankA);
  const T = (x, y) => [cx + x * cos - y * sin, cy + x * sin + y * cos];
  const poly = (pts, fill, alpha = 1, stroke = null, lw = 1) => p.poly(pts.map(([x, y]) => T(x, y)), fill, alpha, stroke, lw);
  const ell = (x, y, rx, ry, fill, alpha = 1, stroke = null, lw = 1) => {
    const [ex, ey] = T(x, y);
    p.ellipse(ex, ey, rx, ry, fill, alpha, stroke, lw);
  };

  // Soft shadow far below when low.
  const groundGap = clamp(1 - (s.alt - groundAt(s.dist)) / 220, 0, 1);
  if (groundGap > 0.05) p.ellipse(cx + 30, h * 0.9, 150 * groundGap + 30, 16, '#2c1c22', 0.3 * groundGap);

  // Trail particles behind the wingtips.
  for (const pt of s.particles) {
    const age = 0.9 - pt.life;
    const px = cx + (pt.x - s.x) * 2 - age * 30 * s.bank;
    const py = cy + 26 + age * 90;
    p.ellipse(px - 150 + age * 40, py, 7 + age * 16, 4 + age * 8, pt.boost ? '#ffb03a' : '#ffffff', 0.16 * pt.life);
    p.ellipse(px + 150 - age * 40, py, 7 + age * 16, 4 + age * 8, pt.boost ? '#ffb03a' : '#ffffff', 0.16 * pt.life);
  }

  // Propeller blur disc at the nose (top of the fuselage in chase view).
  const propSpin = s.time * (14 + s.throttle * 26);
  ell(0, -118, 58, 15, '#3a2c33', 0.2);
  for (let i = 0; i < 3; i++) {
    const a = propSpin + (i * Math.PI * 2) / 3;
    const bx = Math.cos(a) * 56;
    const by = -118 + Math.sin(a) * 13;
    p.line([T(0, -118), T(bx, by)], '#2c2229', 7, 0.75);
    const [tx, ty] = T(bx, by);
    p.ellipse(tx, ty, 6, 4, '#f7a54b', 0.9);
  }

  // Main wing (behind fuselage), tapered, ember tips, aileron lines.
  poly([[-196, 6], [-52, -22], [52, -22], [196, 6], [188, 30], [46, 16], [-46, 16], [-188, 30]], '#f2e3c8');
  poly([[-196, 6], [-150, -4], [-146, 24], [-188, 30]], '#e85d3d');
  poly([[196, 6], [150, -4], [146, 24], [188, 30]], '#e85d3d');
  poly([[-52, -22], [52, -22], [46, 16], [-46, 16]], '#e6d2ae');
  p.line([T(-150, 2), T(-58, -8)], '#c9ab7c', 2.5, 0.8);
  p.line([T(150, 2), T(58, -8)], '#c9ab7c', 2.5, 0.8);
  p.line([T(-186, 24), T(-52, 10)], '#b98d5f', 2, 0.7);
  p.line([T(186, 24), T(52, 10)], '#b98d5f', 2, 0.7);
  // Wing roundels.
  ell(-112, 4, 17, 8, '#33526e', 0.95);
  ell(-112, 4, 10, 4.6, '#f2e3c8', 0.95);
  ell(-112, 4, 4.6, 2.2, '#e85d3d', 1);
  ell(112, 4, 17, 8, '#33526e', 0.95);
  ell(112, 4, 10, 4.6, '#f2e3c8', 0.95);
  ell(112, 4, 4.6, 2.2, '#e85d3d', 1);
  // Nav lights: red left, green right, strobing white.
  const strobe = (s.time % 1.1) < 0.09;
  let [lx, ly] = T(-194, 16);
  p.glow(lx, ly, 26, '#ff4040', 0.75); p.ellipse(lx, ly, 5, 5, '#ffd9d9', 1);
  [lx, ly] = T(194, 16);
  p.glow(lx, ly, 26, '#2ee66b', 0.75); p.ellipse(lx, ly, 5, 5, '#dcffe6', 1);
  if (strobe) { const [sx, sy] = T(0, 108); p.glow(sx, sy, 34, '#ffffff', 0.8); }

  // Fuselage: teardrop from spinner to tail, warm shading down the sides.
  poly([[0, -126], [21, -96], [27, -44], [24, 18], [15, 74], [7, 104], [-7, 104], [-15, 74], [-24, 18], [-27, -44], [-21, -96]], '#f7ecd4');
  poly([[0, -126], [21, -96], [27, -44], [24, 18], [15, 74], [7, 104], [0, 104]], '#e8d3ac', 0.85);
  poly([[-27, -44], [-24, 18], [-15, 74], [-7, 104], [0, 104], [0, -126], [-21, -96]], '#fff8e8', 0.55);
  // Ember cheatline sweeping to the tail.
  poly([[-26, -30], [-9, -38], [-6, 66], [-13, 70], [-22, 10]], '#e85d3d', 0.95);
  poly([[26, -30], [9, -38], [6, 66], [13, 70], [22, 10]], '#d94f31', 0.95);
  // Engine cowling + spinner.
  ell(0, -104, 23, 30, '#33526e');
  ell(-6, -112, 10, 17, '#4a7196', 0.8);
  ell(0, -126, 9, 12, '#e85d3d');
  ell(-3, -130, 3.4, 5, '#ffb37a', 0.95);
  // Exhaust stubs with heat shimmer dots.
  ell(-24, -72, 5, 9, '#5a4636');
  ell(24, -72, 5, 9, '#5a4636');
  if (s.boost) {
    poly([[-27, -64], [-19, -64], [-22, -26]], '#ffb03a', 0.65);
    poly([[19, -64], [27, -64], [22, -26]], '#ffb03a', 0.65);
  }
  // Canopy: deep glass, frame, sunset streak, pilot silhouette.
  poly([[0, -82], [13, -64], [14, -26], [8, -4], [-8, -4], [-14, -26], [-13, -64]], '#2a425f');
  poly([[0, -82], [13, -64], [14, -26], [8, -4], [0, -4]], '#3a5a7d', 0.9);
  ell(0, -40, 8.5, 11, '#17263a', 0.95); // helmet
  ell(0, -47, 6, 4.6, '#f2c894', 0.9); // visor glint band
  poly([[-13, -70], [-4, -78], [2, -30], [-6, -14], [-12, -30]], '#ffd98a', 0.5);
  poly([[8, -72], [13, -60], [12, -24], [7, -30]], '#9fd8ff', 0.4);
  p.line([T(-16, -44), T(16, -44)], '#101c2c', 3, 0.9);
  p.line([T(0, -82), T(0, -4)], '#101c2c', 2.4, 0.55);
  // Headrest fairing + antenna.
  poly([[-8, -2], [8, -2], [5, 30], [-5, 30]], '#e8d3ac');
  p.line([T(0, 26), T(0, 6)], '#3a2c33', 2, 0.8);

  // Tail: horizontal stabiliser + tall ember fin with a cirrus swirl.
  poly([[-74, 88], [-14, 76], [14, 76], [74, 88], [68, 104], [12, 96], [-12, 96], [-68, 104]], '#f2e3c8');
  poly([[-74, 88], [-52, 83], [-50, 100], [-68, 104]], '#e85d3d');
  poly([[74, 88], [52, 83], [50, 100], [68, 104]], '#e85d3d');
  poly([[0, 40], [6, 78], [7, 108], [-7, 108], [-6, 78]], '#e85d3d');
  poly([[0, 40], [6, 78], [7, 108], [0, 108]], '#c9452a', 0.9);
  ell(0, 76, 4.6, 13, '#fff3c4', 0.92);
  ell(0, 62, 3.2, 7, '#ffd98a', 0.9);
  // Registration on the rear fuselage.
  const [rx, ry] = T(0, 52);
  p.text(rx, ry, 'EC-284', 12, '#33526e', 'center', 800, 0.85);
}

// ---------- HUD ----------
function gauge(p, cx, cy, r, frac, label, value, unit, color) {
  p.glow(cx, cy, r * 1.5, color, 0.22);
  p.ellipse(cx, cy, r, r, '#141c2e', 0.88, '#8fb7d9', 2.4);
  p.ellipse(cx, cy, r * 0.86, r * 0.86, null, 0.5, '#3d5a7a', 1.4);
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    const r1 = r * (i % 5 === 0 ? 0.68 : 0.76);
    p.line([[cx + Math.cos(a) * r1, cy + Math.sin(a) * r1], [cx + Math.cos(a) * r * 0.84, cy + Math.sin(a) * r * 0.84]],
      i >= 8 ? '#ff7a5c' : '#cfe6ff', i % 5 === 0 ? 3 : 1.6, 0.95);
  }
  const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  p.line([[cx, cy], [cx + Math.cos(na) * r * 0.72, cy + Math.sin(na) * r * 0.72]], color, 4, 1);
  p.ellipse(cx, cy, 6, 6, '#e8f4ff', 1);
  p.text(cx, cy + r * 0.52, label, 12, '#9fc4e8', 'center', 700);
  p.text(cx, cy + r + 24, `${value} ${unit}`, 19, '#ffffff', 'center', 800);
}

function hud(p, s, w, h) {
  // Compass tape across the top.
  p.rect(w / 2 - 250, 16, 500, 40, '#101828', 0.62, 10);
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -60; d <= 60; d += 5) {
    const heading = ((Math.round((s.heading + d) / 5) * 5) % 360 + 360) % 360;
    const x = w / 2 + (heading - s.heading + (heading - s.heading > 180 ? -360 : heading - s.heading < -180 ? 360 : 0)) * 4;
    if (heading % 45 === 0) p.text(x, 44, names[heading], 17, '#ffd98a', 'center', 800);
    else if (heading % 15 === 0) p.line([[x, 24], [x, 38]], '#cfe6ff', 2, 0.8);
    else p.line([[x, 30], [x, 38]], '#7d9cbd', 1.4, 0.6);
  }
  p.poly([[w / 2 - 9, 12], [w / 2 + 9, 12], [w / 2, 26]], '#ffb03a', 1);
  p.text(w / 2, 78, `${String(Math.round(s.heading)).padStart(3, '0')}°`, 16, '#ffffff', 'center', 800, 0.92);

  // Objective card, top-left, with a steering chevron.
  const obj = objective(s);
  p.rect(22, 18, 322, 86, '#101828', 0.66, 12);
  p.rect(22, 18, 322, 86, null, 1, 12);
  p.text(40, 46, obj.kind === 'ring' ? 'NEXT RING' : 'FINAL APPROACH', 12, '#ffb37a', 'left', 800);
  p.text(40, 72, obj.label, 19, '#ffffff', 'left', 800);
  p.text(40, 94, `${Math.round(obj.dist)} m ahead`, 15, '#cfe6ff', 'left', 600);
  const chev = clamp(obj.dx * 0.02, -1, 1);
  const cxp = 306;
  const cyp = 60;
  p.ellipse(cxp, cyp, 24, 24, '#1b2a44', 0.9, '#8fb7d9', 1.6);
  p.poly([[cxp + chev * 12, cyp - 13], [cxp + chev * 12 + 8, cyp + 8], [cxp + chev * 12, cyp + 3], [cxp + chev * 12 - 8, cyp + 8]],
    Math.abs(chev) < 0.25 ? '#69f0ae' : '#ffb03a', 1);

  // Score + ring pips, top-right.
  p.rect(w - 262, 18, 240, 86, '#101828', 0.66, 12);
  p.text(w - 42, 48, `${s.score}`, 30, '#ffffff', 'right', 800);
  p.text(w - 42, 68, 'SCORE', 11, '#9fc4e8', 'right', 700);
  COURSE.rings.forEach((r, i) => {
    const x = w - 232 + i * 26;
    const st = s.rings[i];
    const col = st === 'hit' ? '#69f0ae' : st === 'missed' ? '#ff5a5a' : i === s.ringIndex ? '#ffb03a' : '#5a718c';
    p.ellipse(x, 88, 9, 9, null, 1, col, i === s.ringIndex ? 4 : 3);
    if (st === 'hit') p.ellipse(x, 88, 3.4, 3.4, col, 1);
  });

  // Gauges: airspeed left, altimeter right, attitude ball centre-bottom.
  gauge(p, 108, h - 118, 66, s.speed / 120, 'AIRSPEED', Math.round(s.speed * 1.94), 'kt', '#ffb03a');
  gauge(p, w - 108, h - 118, 66, clamp(s.alt / 340, 0, 1), 'ALTITUDE', Math.round(s.alt * 3.28), 'ft', '#7df0ff');
  const ax = w / 2;
  const ay = h - 92;
  p.ellipse(ax, ay, 52, 52, '#2e6f8e', 0.92, '#8fb7d9', 2.4);
  const tilt = s.bank * 26;
  const pitchOff = clamp(s.pitch * 18, -20, 20);
  p.poly([[ax - 50, ay + pitchOff - tilt], [ax + 50, ay + pitchOff + tilt], [ax + 42, ay + 44], [ax - 42, ay + 44]], '#8a5a38', 0.95);
  p.line([[ax - 30, ay], [ax - 10, ay]], '#ffd98a', 4, 1);
  p.line([[ax + 10, ay], [ax + 30, ay]], '#ffd98a', 4, 1);
  p.ellipse(ax, ay, 4, 4, '#ffd98a', 1);
  p.text(ax, ay + 72, `VS ${s.vSpeed >= 0 ? '+' : ''}${Math.round(s.vSpeed * 197)} fpm`, 14, '#cfe6ff', 'center', 700);

  // Throttle + fuel bars flanking the attitude ball.
  bar(p, ax - 218, h - 64, 128, s.throttle, 'THROTTLE', '#ffb03a');
  bar(p, ax + 90, h - 64, 128, s.fuel, 'FUEL', s.fuel < 0.22 ? '#ff5a5a' : '#69f0ae');
  const wind = windAt(s.dist, s.time);
  p.text(ax - 218, h - 98, `WIND ${wind >= 0 ? '→' : '←'} ${Math.abs(wind).toFixed(1)} m/s`, 13, '#cfe6ff', 'left', 700, 0.9);
  p.text(ax + 218, h - 98, `${Math.floor(s.time / 60)}:${String(Math.floor(s.time % 60)).padStart(2, '0')}`, 15, '#ffffff', 'right', 800, 0.92);

  // Centre flight-path marker.
  const fx = w / 2 + s.bank * 30;
  const fy = h * 0.44 - s.pitch * 30;
  p.ellipse(fx, fy, 13, 13, null, 0.9, '#aef3ff', 2.6);
  p.line([[fx - 30, fy], [fx - 16, fy]], '#aef3ff', 2.6, 0.9);
  p.line([[fx + 16, fy], [fx + 30, fy]], '#aef3ff', 2.6, 0.9);
  p.line([[fx, fy - 13], [fx, fy - 24]], '#aef3ff', 2.6, 0.9);

  if (s.ringFlash > 0) {
    p.glow(w / 2, h * 0.46, 320, '#ffb03a', 0.3 * clamp(s.ringFlash, 0, 1));
    p.text(w / 2, h * 0.3, `+${s.lastRingPoints}`, 44, '#ffe9a8', 'center', 800, clamp(s.ringFlash, 0, 1));
  }
  if (s.messageTime > 0 && s.message) {
    const a = clamp(s.messageTime, 0, 1);
    p.rect(w / 2 - 330, h - 196, 660, 42, '#101828', 0.55 * a, 21);
    p.text(w / 2, h - 168, s.message, 19, '#fff3c4', 'center', 700, a);
  }
  if (s.fuel < 0.18 && s.mode === 'flying') {
    p.text(w / 2, 112, s.fuel <= 0 ? 'ENGINE OUT — GLIDE FOR THE STRIP' : 'LOW FUEL', 18,
      (s.time % 0.8) < 0.5 ? '#ff7a5c' : '#ffd9d9', 'center', 800);
  }
}

function bar(p, x, y, wdt, frac, label, color) {
  p.text(x, y - 8, label, 11, '#9fc4e8', 'left', 700);
  p.rect(x, y, wdt, 13, '#141c2e', 0.85, 6);
  p.rect(x + 2, y + 2, Math.max(0, (wdt - 4) * clamp(frac, 0, 1)), 9, color, 0.95, 4);
}

// ---------- Screens ----------
function titleScreen(p, s, w, h) {
  p.rect(0, 0, w, h, '#1d1440', 0.34);
  p.glow(w / 2, 196, 420, '#ff8a3c', 0.34);
  p.text(w / 2, 128, 'EMBER CIRRUS', 92, '#fff3c4', 'center', 800);
  p.text(w / 2, 188, 'F L I G H T', 44, '#ffb37a', 'center', 800);
  p.line([[w / 2 - 300, 214], [w / 2 + 300, 214]], '#ffb03a', 3, 0.85);
  p.text(w / 2, 252, 'Eight ember rings over a canyon at last light — then grease the landing.', 21, '#ffe9d2', 'center', 600);
  // Briefing card.
  p.rect(w / 2 - 360, 292, 720, 252, '#101828', 0.78, 18);
  const rows = [
    ['W / S  or  ↑ / ↓', 'climb / descend'],
    ['A / D  or  ← / →', 'bank left / right'],
    ['Shift / Ctrl', 'throttle up / down'],
    ['Space', 'boost (burns fuel fast)'],
    ['Mouse', 'steer · wheel = throttle'],
    ['G', 'demo autopilot flies the course'],
    ['P pause · R restart · M mute', ''],
  ];
  rows.forEach(([k, v], i) => {
    const y = 332 + i * 31;
    p.text(w / 2 - 320, y, k, 18, '#ffd98a', 'left', 800);
    p.text(w / 2 - 40, y, v, 18, '#e8f4ff', 'left', 600);
  });
  const pulse = 0.72 + 0.28 * Math.sin(s.time * 3.2);
  p.rect(w / 2 - 210, 576, 420, 62, '#e85d3d', pulse, 31);
  p.text(w / 2, 616, 'PRESS ENTER TO FLY', 26, '#ffffff', 'center', 800);
  p.text(w / 2, 676, 'Dead-centre rings pay 300 · gentle touchdown pays more · grades C to S', 16, '#cfe6ff', 'center', 600, 0.92);
}

function endScreen(p, s, w, h) {
  const won = s.mode === 'won';
  p.rect(0, 0, w, h, won ? '#14263a' : '#2a1220', 0.52);
  p.glow(w / 2, 210, 400, won ? '#ffb03a' : '#ff5a5a', 0.3);
  p.text(w / 2, 150, won ? 'FLIGHT COMPLETE' : 'FLIGHT OVER', 68, '#fff3c4', 'center', 800);
  p.text(w / 2, 196, s.endReason, 24, '#ffe9d2', 'center', 600);
  // Grade medallion.
  p.glow(w / 2, 300, 110, '#ffd98a', 0.45);
  p.ellipse(w / 2, 300, 66, 66, '#1b2a44', 0.94, '#ffd98a', 5);
  p.ellipse(w / 2, 300, 56, 56, null, 0.6, '#ffb03a', 2);
  p.text(w / 2, 330, s.grade, 76, '#ffd98a', 'center', 800);
  p.text(w / 2, 398, 'GRADE', 14, '#9fc4e8', 'center', 700);
  const hits = s.rings.filter((r) => r === 'hit').length;
  const lines = [
    `Rings threaded   ${hits} / ${COURSE.rings.length}`,
    `Score   ${s.score}`,
    `Flight time   ${Math.floor(s.time / 60)}:${String(Math.floor(s.time % 60)).padStart(2, '0')}   ·   Fuel left   ${Math.round(s.fuel * 100)}%`,
  ];
  if (s.touchdown) {
    lines.push(`Touchdown   ${s.touchdown.quality} · sink ${s.touchdown.sinkRate.toFixed(1)} m/s · ${s.touchdown.offset.toFixed(0)} m off centreline`);
  }
  p.rect(w / 2 - 360, 428, 720, 44 + lines.length * 36, '#101828', 0.8, 16);
  lines.forEach((line, i) => p.text(w / 2, 472 + i * 36, line, 21, '#e8f4ff', 'center', 700));
  const pulse = 0.72 + 0.28 * Math.sin(s.time * 3.2);
  p.rect(w / 2 - 210, 428 + 44 + lines.length * 36 + 26, 420, 58, '#e85d3d', pulse, 29);
  p.text(w / 2, 428 + 44 + lines.length * 36 + 64, 'ENTER — FLY AGAIN', 24, '#ffffff', 'center', 800);
}

export function buildScene(s, w = W, h = H) {
  const p = new Pen();
  const proj = makeProjector(s, w, h);
  const shakeX = s.shake > 0 ? Math.sin(s.time * 61) * 7 * s.shake : 0;
  const shakeY = s.shake > 0 ? Math.cos(s.time * 53) * 5 * s.shake : 0;
  sky(p, s, w, h, proj.horizonY);
  terrain(p, s, w, h, proj);
  runway(p, s, proj);
  rings(p, s, proj, w);
  // Speed streaks at the edges when fast.
  if (s.mode === 'flying' && s.speed > 78) {
    const a = clamp((s.speed - 78) / 40, 0, 1) * 0.5;
    for (let i = 0; i < 16; i++) {
      const side = i % 2 ? 1 : -1;
      const y = hash(i * 7 + Math.floor(s.time * 9)) * h;
      const x = side < 0 ? hash(i * 3) * 130 : w - hash(i * 3) * 130;
      p.line([[x, y], [x - side * (46 + s.speed), y + 8]], '#ffffff', 2.4, a);
    }
  }
  plane(p, s, w, h);
  if (shakeX || shakeY) {
    for (const op of p.ops) {
      if ('x' in op) op.x += shakeX;
      if ('y' in op) op.y += shakeY;
      if (op.pts) op.pts = op.pts.map(([x, y]) => [x + shakeX, y + shakeY]);
    }
  }
  if (s.mode === 'title') titleScreen(p, s, w, h);
  else if (s.mode === 'won' || s.mode === 'crashed') endScreen(p, s, w, h);
  else {
    hud(p, s, w, h);
    if (s.mode === 'paused') {
      p.rect(0, 0, w, h, '#101828', 0.55);
      p.text(w / 2, h / 2 - 10, 'PAUSED', 64, '#fff3c4', 'center', 800);
      p.text(w / 2, h / 2 + 42, 'P or Esc to resume · R to restart', 20, '#cfe6ff', 'center', 600);
    }
  }
  // Vignette to deepen the corners.
  p.glow(w / 2, h / 2, w * 0.72, '#000000', 0); // placeholder keeps op order stable
  p.ops.pop();
  return p.ops;
}
