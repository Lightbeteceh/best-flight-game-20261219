const Render = (() => {
// EMBER SKY — Ring Runner: software 3D renderer on a 2D canvas.
// Flat-shaded projected polygons (terrain, runways, rings, two aircraft),
// a painted sky, and a big instrument HUD. No libraries, no network:
// every pixel is drawn from the simulation state in sim.js.

const { RUNWAY_START, RUNWAY_END, terrainHeight, navTarget, headingVector } = Sim;

const VIEW_W = 1280;
const VIEW_H = 800;

const PALETTES = {
  // Art direction: 1960s airline poster. Limited muted palette, flat
  // bands of sky, faceted terrain, physical striped gates, cream placard
  // instruments. No glow, no neon, no gradients doing the work.
  cadet: { // morning, blue-grey over cream
    skyTop: '#a8c3cf', skyMid: '#d9e2dd', horizon: '#f2e3c8', sun: '#c8502e', sunGlow: 'rgba(200,80,46,0.25)',
    waterNear: '#2e7f86', waterFar: '#5ea3a0', sand: '#e0c491', grass: '#7fae56', grassDry: '#a8b45e',
    forest: '#4e7d46', rock: '#8a7360', snow: '#f4f1e8', cloud: '#f7f3e8', cloudShade: '#c9b8a6',
    fog: '#e8dfca', rain: 0,
  },
  ace: { // dusk, plum slate over peach
    skyTop: '#4a4468', skyMid: '#9a6a72', horizon: '#f0c297', sun: '#e0703c', sunGlow: 'rgba(224,112,60,0.25)',
    waterNear: '#27556e', waterFar: '#4a7d8c', sand: '#d9a878', grass: '#6f9a52', grassDry: '#9aa054',
    forest: '#40683f', rock: '#74504e', snow: '#f2e4d8', cloud: '#f2ddc8', cloudShade: '#a87a72',
    fog: '#d9a888', rain: 0,
  },
  storm: { // slate grey, rain
    skyTop: '#2e3a4a', skyMid: '#54626e', horizon: '#b8b4a4', sun: '#d8cfb8', sunGlow: 'rgba(216,207,184,0.2)',
    waterNear: '#1f4a56', waterFar: '#3a6a72', sand: '#b89a78', grass: '#5d8a52', grassDry: '#7d9455',
    forest: '#37573a', rock: '#5a5148', snow: '#e8e8e0', cloud: '#d8d8d2', cloudShade: '#7a8288',
    fog: '#9aa294', rain: 1,
  },
};

// ------------------------------------------------------------ colour math ---
function hexRgb(hex) {
  if (hex.startsWith('rgb')) return hex.match(/\d+/g).slice(0, 3).map(Number);
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  const A = hexRgb(a), B = hexRgb(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}
function shade(hex, f) {
  const [r, g, b] = hexRgb(hex);
  return `rgb(${Math.min(255, Math.round(r * f))},${Math.min(255, Math.round(g * f))},${Math.min(255, Math.round(b * f))})`;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------- 3D helpers ---
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({
  x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x,
});
function norm(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
function rotateAround(v, axis, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const d = dot(axis, v);
  const cr = cross(axis, v);
  return {
    x: v.x * c + cr.x * s + axis.x * d * (1 - c),
    y: v.y * c + cr.y * s + axis.y * d * (1 - c),
    z: v.z * c + cr.z * s + axis.z * d * (1 - c),
  };
}

// Aircraft orientation basis from yaw/pitch/roll.
function planeBasis(yaw, pitch, roll) {
  const fwd = headingVector(yaw, pitch);
  let right = norm(cross({ x: 0, y: 1, z: 0 }, fwd));
  if (Math.hypot(right.x, right.y, right.z) < 0.01) right = { x: 1, y: 0, z: 0 };
  let up = cross(fwd, right);
  right = rotateAround(right, fwd, -roll);
  up = rotateAround(up, fwd, -roll);
  return { fwd, right, up };
}
function localToWorld(origin, basis, p) {
  return {
    x: origin.x + basis.right.x * p.x + basis.up.x * p.y + basis.fwd.x * p.z,
    y: origin.y + basis.right.y * p.x + basis.up.y * p.y + basis.fwd.y * p.z,
    z: origin.z + basis.right.z * p.x + basis.up.z * p.y + basis.fwd.z * p.z,
  };
}

// ---------------------------------------------------------------- clouds ---
function buildClouds(seed) {
  let a = (seed ^ 0x51ab) >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const clouds = [];
  for (let i = 0; i < 62; i++) {
    clouds.push({
      x: (rng() - 0.5) * 4600, y: 360 + rng() * 430, z: -500 + rng() * 12500,
      s: 80 + rng() * 210, puffs: 4 + Math.floor(rng() * 4), seed: rng() * 10,
    });
  }
  return clouds;
}

function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let clouds = [];
  let cloudSeed = null;
  let trails = { left: [], right: [] };
  let particles = [];
  let lastT = 0;

  function draw(state, ui) {
    const pal = PALETTES[state.difficultyKey];
    const t = ui.time;
    const dt = clamp(t - lastT, 0, 0.05);
    lastT = t;
    if (cloudSeed !== state.seed) { clouds = buildClouds(state.seed); cloudSeed = state.seed; trails = { left: [], right: [] }; }

    // ---- camera -----------------------------------------------------------
    const basis = planeBasis(state.yaw, state.pitch, state.roll);
    let cam, look;
    if (ui.camera === 'cockpit') {
      cam = localToWorld(state.pos, basis, { x: 0, y: 3.4, z: 4 });
      look = localToWorld(state.pos, basis, { x: 0, y: 2.2, z: 220 });
    } else if (ui.camera === 'orbit') {
      const a = state.yaw + Math.sin(t * 0.24) * 0.85;
      cam = {
        x: state.pos.x - Math.sin(a) * 52, y: state.pos.y + 15,
        z: state.pos.z - Math.cos(a) * 52,
      };
      look = { x: state.pos.x + basis.fwd.x * 90, y: state.pos.y + 2, z: state.pos.z + basis.fwd.z * 90 };
    } else { // chase: low, and swinging against the bank for a 3/4 view
      const swing = -state.roll * 11;
      cam = {
        x: state.pos.x - basis.fwd.x * 41 + Math.cos(state.yaw) * swing,
        y: state.pos.y - basis.fwd.y * 41 + 8.5,
        z: state.pos.z - basis.fwd.z * 41 - Math.sin(state.yaw) * swing,
      };
      look = {
        x: state.pos.x + basis.fwd.x * 150,
        y: state.pos.y + basis.fwd.y * 150 - 2,
        z: state.pos.z + basis.fwd.z * 150,
      };
    }
    const fwd = norm(sub(look, cam));
    let right = norm(cross({ x: 0, y: 1, z: 0 }, fwd));
    let up = cross(fwd, right);
    const camRoll = ui.camera === 'cockpit' ? state.roll : state.roll * 0.45;
    right = rotateAround(right, fwd, -camRoll);
    up = rotateAround(up, fwd, -camRoll);
    const focal = VIEW_H * 0.92;
    const camSpace = (p) => {
      const d = sub(p, cam);
      return { x: dot(d, right), y: dot(d, up), z: dot(d, fwd) };
    };
    const project = (p) => {
      const c = camSpace(p);
      if (c.z < 2) return null;
      return {
        x: VIEW_W / 2 + (c.x / c.z) * focal,
        y: VIEW_H / 2 - (c.y / c.z) * focal,
        z: c.z, scale: focal / c.z,
      };
    };
    // Project a polygon, clipping against the near plane first, so big
    // ground quads (water, runway) survive the camera sitting over them.
    const clipProject = (pts3) => {
      let pts = pts3.map(camSpace);
      const clipped = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if (a.z >= 3) clipped.push(a);
        if ((a.z >= 3) !== (b.z >= 3)) {
          const f = (3 - a.z) / (b.z - a.z);
          clipped.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: 3 });
        }
      }
      pts = clipped;
      if (pts.length < 3) return null;
      return pts.map((c) => ({
        x: VIEW_W / 2 + (c.x / c.z) * focal,
        y: VIEW_H / 2 - (c.y / c.z) * focal,
        z: c.z, scale: focal / c.z,
      }));
    };
    const poly = (pts, fill) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };

    drawSky(pal, project, cam, state, t);
    drawWater(pal, clipProject, project, cam, fwd);
    drawTerrain(state, pal, project, cam);
    drawRunway(state, RUNWAY_START, project, clipProject, t, '36');
    drawRunway(state, RUNWAY_END, project, clipProject, t, '18');
    drawShadow(state, project);
    drawClouds(pal, project, cam, t);
    drawCells(state, project, t);
    drawRings(state, pal, project, t);
    drawRival(state, project, t, poly);
    updateTrails(state, basis, dt);
    drawTrails(project);
    if (ui.camera !== 'cockpit') {
      drawAircraft(state.pos, basis, project, poly, {
        body: '#f0e6d2', wing: '#f7f1e0', tip: '#c8502e', stripe: '#c8502e',
        canopy: '#23404e', dark: '#23202a',
      }, state.throttle, state.boost, t, true);
      drawParticles(state, basis, project, dt);
    } else {
      drawCockpit(state, pal, t);
    }
    if (pal.rain) drawRain(t, state.speed);
    if (ui.flash > 0) {
      ctx.fillStyle = `rgba(247,227,200,${ui.flash * 0.4})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (ui.hud) drawHud(state, pal, project, t, ui.camera);
    if (ui.vignette) {
      const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(10,6,30,0.42)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  }

  // ------------------------------------------------------------------ sky ---
  function drawSky(pal, project, cam, state, t) {
    // Flat bands of colour, horizon line riding with pitch — a printed
    // poster sky, not a gradient.
    const horizonY = VIEW_H * 0.56 + state.pitch * 300;
    ctx.fillStyle = pal.skyTop;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = pal.skyMid;
    ctx.fillRect(0, horizonY - VIEW_H * 0.30, VIEW_W, VIEW_H * 0.30);
    ctx.fillStyle = pal.horizon;
    ctx.fillRect(0, horizonY - VIEW_H * 0.13, VIEW_W, VIEW_H * 0.13 + 2);
    // Thin printed rule where sky meets sea.
    ctx.fillStyle = 'rgba(30,36,48,0.35)';
    ctx.fillRect(0, horizonY, VIEW_W, 2);

    // Sun: a flat disc with a hairline ring, fixed ahead-left.
    const sunPos = { x: cam.x - 3350, y: cam.y + 330, z: cam.z + 5200 };
    const sp = project(sunPos);
    if (sp) {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 58, 0, Math.PI * 2);
      ctx.fillStyle = pal.sun;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 74, 0, Math.PI * 2);
      ctx.strokeStyle = pal.sun;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    // Birds: little ink chevrons.
    ctx.strokeStyle = 'rgba(30,36,48,0.8)';
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 7; i++) {
      const bx = ((i * 311 + t * (26 + i * 4)) % (VIEW_W + 160)) - 80;
      const by = 120 + (i % 4) * 46 + Math.sin(t * 2 + i * 2) * 7;
      const flap = Math.sin(t * 9 + i * 1.7) * 5;
      ctx.beginPath();
      ctx.moveTo(bx - 11, by - flap);
      ctx.lineTo(bx, by + 3);
      ctx.lineTo(bx + 11, by - flap);
      ctx.stroke();
    }
  }

  function drawWater(pal, clipProject, project, cam, fwd) {
    // One huge ground-plane quad; the gradient sells the distance.
    const cx = cam.x + fwd.x * 2600, cz = cam.z + fwd.z * 2600;
    const corners = [
      { x: cx - 5200, y: 0, z: cz - 5200 }, { x: cx + 5200, y: 0, z: cz - 5200 },
      { x: cx + 5200, y: 0, z: cz + 5200 }, { x: cx - 5200, y: 0, z: cz + 5200 },
    ];
    const projected = clipProject(corners);
    if (!projected) return;
    corners.length = 0; corners.push(...projected);
    ctx.beginPath();
    corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.closePath();
    ctx.fillStyle = pal.waterNear;
    ctx.fill();
    // Printed wave lines: short ink-cream dashes on a world grid.
    ctx.strokeStyle = 'rgba(247,243,232,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let row = 0; row < 12; row++) {
      const wz = Math.floor((cam.z + 160) / 240) * 240 + row * 240;
      for (let col = -7; col <= 7; col++) {
        const wx = Math.floor(cam.x / 300) * 300 + col * 300 + ((row * 137) % 160);
        const a = project({ x: wx, y: 0.4, z: wz });
        const b = project({ x: wx + 90, y: 0.4, z: wz });
        if (!a || !b || a.z > 2800) continue;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.stroke();
  }

  // -------------------------------------------------------------- terrain ---
  function drawTerrain(state, pal, project, cam) {
    const step = 54;
    const x0 = Math.floor((cam.x - 1404) / step) * step;
    const z0 = Math.floor((cam.z - 270) / step) * step;
    const nx = 52, nz = 50;
    const heights = [];
    for (let j = 0; j <= nz; j++) {
      heights.push([]);
      for (let i = 0; i <= nx; i++) {
        heights[j].push(terrainHeight(state.world, x0 + i * step, z0 + j * step));
      }
    }
    const quads = [];
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const h = [heights[j][i], heights[j][i + 1], heights[j + 1][i + 1], heights[j + 1][i]];
        if (Math.max(...h) < 0.6) continue;
        const wx = x0 + i * step, wz = z0 + j * step;
        const pts3 = [
          { x: wx, y: Math.max(h[0], 0), z: wz },
          { x: wx + step, y: Math.max(h[1], 0), z: wz },
          { x: wx + step, y: Math.max(h[2], 0), z: wz + step },
          { x: wx, y: Math.max(h[3], 0), z: wz + step },
        ];
        const pts = pts3.map(project);
        if (pts.some((p) => !p)) continue;
        const avgH = (h[0] + h[1] + h[2] + h[3]) / 4;
        const avgZ = (pts[0].z + pts[2].z) / 2;
        quads.push({ pts, avgH, avgZ, tone: ((i * 73856093) ^ (j * 19349663)) % 3, dhx: h[1] - h[0], slope: Math.max(...h) - Math.min(...h) });
      }
    }
    quads.sort((a, b) => b.avgZ - a.avgZ);
    for (const q of quads) {
      let base;
      if (q.avgH < 1.4) base = pal.sand;
      else if (q.avgH < 13) base = pal.grassDry;
      else if (q.avgH < 70) base = pal.grass;
      else if (q.avgH < 150) base = pal.forest;
      else if (q.avgH < 240) base = pal.rock;
      else base = pal.snow;
      if (q.slope > 34 && q.avgH >= 42) base = pal.rock;
      const fogT = clamp((q.avgZ - 1100) / 2800, 0, 0.68);
      const tone = [0.96, 1, 1.04][Math.abs(q.tone)];
      const slopeShade = clamp(q.dhx * 0.014, -0.2, 0.2);
      const fill = shade(mix(base, pal.fog, fogT), tone + slopeShade);
      // Two triangles per quad, second a shade darker: the faceted
      // low-poly read, every face one flat colour.
      const tri = (pts, f) => {
        ctx.beginPath();
        pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.closePath();
        ctx.fillStyle = f;
        ctx.fill();
        ctx.strokeStyle = f;
        ctx.lineWidth = 1;
        ctx.stroke();
      };
      tri([q.pts[0], q.pts[1], q.pts[2]], fill);
      tri([q.pts[0], q.pts[2], q.pts[3]], shade(fill, 0.93));
    }
  }

  function drawRunway(state, rw, project, clipProject, t, number) {
    const y = 2.7;
    const corners = [
      { x: rw.x - rw.width, y, z: rw.z0 }, { x: rw.x + rw.width, y, z: rw.z0 },
      { x: rw.x + rw.width, y, z: rw.z1 }, { x: rw.x - rw.width, y, z: rw.z1 },
    ];
    const projected = clipProject(corners);
    if (!projected) return;
    corners.length = 0; corners.push(...projected);
    const quad = (pts, fill) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    };
    quad(corners, '#3a3f42');
    // Edge stripes
    for (const side of [-1, 1]) {
      const inner = side * (rw.width - 3), outer = side * rw.width;
      const pts = [
        { x: rw.x + inner, y: y + 0.1, z: rw.z0 }, { x: rw.x + outer, y: y + 0.1, z: rw.z0 },
        { x: rw.x + outer, y: y + 0.1, z: rw.z1 }, { x: rw.x + inner, y: y + 0.1, z: rw.z1 },
      ];
      const cp = clipProject(pts); if (cp) quad(cp, '#e8e2d2');
    }
    // Threshold piano keys + centreline dashes
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const pts = [
        { x: rw.x + i * 11 - 3.4, y: y + 0.12, z: rw.z0 + 14 }, { x: rw.x + i * 11 + 3.4, y: y + 0.12, z: rw.z0 + 14 },
        { x: rw.x + i * 11 + 3.4, y: y + 0.12, z: rw.z0 + 74 }, { x: rw.x + i * 11 - 3.4, y: y + 0.12, z: rw.z0 + 74 },
      ];
      const cp = clipProject(pts); if (cp) quad(cp, '#f3ecdc');
    }
    for (let z = rw.z0 + 130; z < rw.z1 - 60; z += 92) {
      const pts = [
        { x: rw.x - 2.2, y: y + 0.12, z }, { x: rw.x + 2.2, y: y + 0.12, z },
        { x: rw.x + 2.2, y: y + 0.12, z: z + 46 }, { x: rw.x - 2.2, y: y + 0.12, z: z + 46 },
      ];
      const cp = clipProject(pts); if (cp) quad(cp, '#e8c87a');
    }
    // Edge lights, pulsing in sequence toward the threshold.
    for (let z = rw.z0; z <= rw.z1; z += 92) {
      for (const side of [-1, 1]) {
        const p = project({ x: rw.x + side * (rw.width + 4), y: y + 1.6, z });
        if (!p || p.z > 2600) continue;
        const pulse = 0.55 + 0.45 * Math.sin(t * 5 - z * 0.02);
        ctx.beginPath();
        ctx.arc(p.x, p.y, clamp(2.6 * p.scale * 0.14, 1.4, 5), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(217,164,65,${pulse})`;
        ctx.fill();
      }
    }
    // Runway number painted flat (readable on final approach).
    const np = project({ x: rw.x, y: y + 0.2, z: rw.z0 + 150 });
    if (np && np.z < 1500) {
      ctx.save();
      ctx.translate(np.x, np.y);
      ctx.scale(1, 0.42);
      ctx.font = `700 ${clamp(54 * np.scale * 0.16, 8, 64)}px Montserrat, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(243,236,220,0.92)';
      ctx.fillText(number, 0, 0);
      ctx.restore();
    }
  }

  function drawShadow(state, project) {
    if (!state.airborne) return;
    const ground = terrainHeight(state.world, state.pos.x, state.pos.z);
    const alt = state.pos.y - ground;
    const p = project({ x: state.pos.x + alt * 0.35, y: Math.max(ground, 0) + 0.6, z: state.pos.z });
    if (!p) return;
    const w = clamp(26 * p.scale * 0.5, 6, 118);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, w, w * 0.26, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(8,10,40,${clamp(0.3 - alt * 0.0009, 0.06, 0.3)})`;
    ctx.fill();
  }

  function drawClouds(pal, project, cam, t) {
    const visible = clouds
      .map((c) => ({ c, p: project({ x: c.x + Math.sin(t * 0.05 + c.seed) * 30, y: c.y, z: c.z }) }))
      .filter((v) => v.p && v.p.z < 4200 && v.p.x > -500 && v.p.x < VIEW_W + 500)
      .sort((a, b) => b.p.z - a.p.z);
    for (const { c, p } of visible) {
      const s = c.s * p.scale * 0.42;
      if (s < 3) continue;
      // One flat silhouette: overlapping ellipses, hard shadow copy beneath.
      for (const [dx, dy, fill] of [[7, 9, pal.cloudShade], [0, 0, pal.cloud]]) {
        ctx.fillStyle = fill;
        for (let i = 0; i < c.puffs; i++) {
          const ox = (i - c.puffs / 2) * s * 0.62;
          const oy = Math.sin(c.seed + i * 1.9) * s * 0.16;
          const r = s * (0.52 - Math.abs(i - c.puffs / 2) * 0.06);
          ctx.beginPath();
          ctx.ellipse(p.x + ox + dx, p.y + oy + dy, r, r * 0.52, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        // Flat base line, like a cut-paper cloud.
        ctx.fillRect(p.x - s * 1.55 + dx, p.y + s * 0.1 + dy, s * 3.1, s * 0.34);
      }
    }
  }

  // --------------------------------------------------------- rings & cells ---
  function drawRings(state, pal, project, t) {
    const sorted = [...state.rings].sort((a, b) => Math.abs(b.z - state.pos.z) - Math.abs(a.z - state.pos.z));
    for (const ring of sorted) {
      if (ring.z < state.pos.z - 260) continue;
      const center = project(ring);
      if (!center || center.z > 3400) continue;
      const isActive = ring.state === 'active';
      const pulse = isActive ? 1 + Math.sin(t * 5.2) * 0.02 : 1;
      const R = ring.r * pulse;
      const SEG = 28;
      const pts = [];
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * Math.PI * 2;
        const p = project({ x: ring.x + Math.cos(a) * R, y: ring.y + Math.sin(a) * R, z: ring.z });
        if (!p) { pts.length = 0; break; }
        pts.push(p);
      }
      if (!pts.length) continue;
      // A physical gate: alternating painted segments, ink outline.
      // Active = brick/cream, upcoming = teal/cream, done = sage, missed = grey.
      const stripeA = isActive ? '#c8502e'
        : ring.state === 'passed' ? '#7d9a5e'
        : ring.state === 'pending' ? '#2e7f86' : '#8a8078';
      const stripeB = '#f3ecdc';
      const alpha = ring.state === 'passed' || ring.state === 'missed' || ring.state === 'scraped' ? 0.55 : 1;
      const width = clamp(R * center.scale * 0.16, 3, 19);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = 'rgba(30,36,48,0.85)';
      ctx.lineWidth = width + 4;
      ctx.stroke();
      for (let i = 0; i < SEG; i++) {
        ctx.beginPath();
        ctx.moveTo(pts[i].x, pts[i].y);
        ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
        ctx.strokeStyle = i % 2 === 0 ? stripeA : stripeB;
        ctx.lineWidth = width;
        ctx.stroke();
      }
      // Numbered pennant on top of the active gate.
      if (isActive && center.z < 1900) {
        const top = pts[Math.floor(SEG * 0.14)]; // upper-right of the gate, clear of the HUD tag
        const flagW = clamp(34 * center.scale * 0.4, 12, 44);
        ctx.beginPath();
        ctx.moveTo(top.x, top.y - width / 2);
        ctx.lineTo(top.x + flagW, top.y - width / 2 - flagW * 0.32);
        ctx.lineTo(top.x, top.y - width / 2 - flagW * 0.64);
        ctx.closePath();
        ctx.fillStyle = '#c8502e';
        ctx.fill();
        ctx.strokeStyle = 'rgba(30,36,48,0.85)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = `700 ${clamp(flagW * 0.52, 10, 24)}px Montserrat, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#f3ecdc';
        ctx.fillText(String(ring.i + 1), top.x + flagW * 0.34, top.y - width / 2 - flagW * 0.2);
      }
      ctx.restore();
    }
  }

  function drawCells(state, project, t) {
    for (const cell of state.cells) {
      if (cell.taken || cell.z < state.pos.z - 120) continue;
      const bob = Math.sin(t * 2.6 + cell.z * 0.01) * 4;
      const p = project({ x: cell.x, y: cell.y + bob, z: cell.z });
      if (!p || p.z > 2200) continue;
      const s = clamp(11 * p.scale, 2.5, 30);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(t * 1.8 + cell.z);
      
      ctx.beginPath();
      ctx.moveTo(0, -s); ctx.lineTo(s * 0.62, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.62, 0);
      ctx.closePath();
      ctx.fillStyle = '#d9a441';
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,36,48,0.9)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.55); ctx.lineTo(s * 0.34, 0); ctx.lineTo(0, s * 0.55); ctx.lineTo(-s * 0.34, 0);
      ctx.closePath();
      ctx.fillStyle = '#f7f3e8';
      ctx.fill();
      ctx.restore();
    }
  }

  // -------------------------------------------------------------- aircraft ---
  // One polygon aircraft, reused for the player (big, chase view) and the
  // rival ace (small, out on the course). Local space: +z nose, +x right wing.
  function drawAircraft(origin, basis, project, poly, colors, throttle, boost, t, detailed) {
    const P = (x, y, z) => project(localToWorld(origin, basis, { x, y, z }));
    const faces = [];
    const face = (pts, fill, depthBias = 0) => {
      const projected = pts.map((p) => P(p[0], p[1], p[2]));
      if (projected.some((p) => !p)) return;
      const depth = projected.reduce((s, p) => s + p.z, 0) / projected.length + depthBias;
      faces.push({ pts: projected, fill, depth });
    };

    // Fuselage: octagonal sections from tail to nose.
    const sections = [
      { z: -15, r: 1.7, y: 0.4 }, { z: -10, r: 2.7, y: 0.2 }, { z: -3, r: 3.3, y: 0 },
      { z: 4, r: 3.2, y: 0.1 }, { z: 10, r: 2.5, y: 0.3 }, { z: 15, r: 1.4, y: 0.5 },
      { z: 18.5, r: 0.25, y: 0.7 },
    ];
    for (let s = 0; s < sections.length - 1; s++) {
      const a = sections[s], b = sections[s + 1];
      for (let k = 0; k < 8; k++) {
        const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2;
        const light = 0.72 + 0.38 * Math.max(0, Math.sin((a0 + a1) / 2));
        face([
          [Math.cos(a0) * a.r, a.y + Math.sin(a0) * a.r, a.z],
          [Math.cos(a1) * a.r, a.y + Math.sin(a1) * a.r, a.z],
          [Math.cos(a1) * b.r, b.y + Math.sin(a1) * b.r, b.z],
          [Math.cos(a0) * b.r, b.y + Math.sin(a0) * b.r, b.z],
        ], shade(colors.body, light));
      }
    }
    // Brass cheatline along each flank.
    for (const side of [-1, 1]) {
      face([[side * 3.05, 0.7, -9], [side * 3.05, 1.5, -9], [side * 2.3, 1.6, 11], [side * 2.3, 0.9, 11]],
        colors.stripe, -0.4);
    }
    // Canopy: faceted bubble with a bright crown.
    face([[-1.7, 2.2, 2], [1.7, 2.2, 2], [1.35, 3.9, 6.5], [-1.35, 3.9, 6.5]], shade(colors.canopy, 0.75));
    face([[-1.35, 3.9, 6.5], [1.35, 3.9, 6.5], [0.7, 3.1, 11.5], [-0.7, 3.1, 11.5]], colors.canopy);
    face([[-0.8, 4.05, 6.8], [0.25, 4.05, 6.8], [0.1, 3.5, 10.6], [-0.5, 3.5, 10.6]], '#7fa8b8', -0.3);
    // Pilot helmet under the glass.
    face([[-0.85, 3.0, 5.2], [0.85, 3.0, 5.2], [0.85, 4.0, 5.2], [-0.85, 4.0, 5.2]], '#d9a441', -0.2);

    // Main wings: swept, white top, crimson tips, dark underside.
    for (const side of [-1, 1]) {
      const root = side * 2.4, tip = side * 17.5;
      face([[root, -0.6, 3.4], [tip, 0.7, -4.6], [tip, 0.7, -8.2], [root, -0.6, -4.4]], colors.wing);
      face([[side * 13.5, 0.42, -3.2], [tip, 0.72, -4.6], [tip, 0.72, -8.2], [side * 13.5, 0.42, -6.4]], colors.tip, -0.25);
      face([[root, -0.95, 3.4], [root, -0.95, -4.4], [tip, 0.35, -8.2], [tip, 0.35, -4.6]], shade(colors.wing, 0.55));
      // Aileron hinge line.
      face([[side * 7, 0.06, -5.4], [side * 16.8, 0.74, -7.6], [side * 16.8, 0.74, -8.0], [side * 7, 0.06, -5.9]],
        'rgba(28,36,56,0.55)', -0.3);
      // Intake box on each flank.
      face([[side * 3.1, -1.5, 5.5], [side * 4.3, -1.5, 5.5], [side * 4.3, 0.6, 5.5], [side * 3.1, 0.6, 5.5]], colors.dark);
      face([[side * 4.3, -1.5, 5.5], [side * 4.3, -1.5, -2], [side * 4.3, 0.6, -2], [side * 4.3, 0.6, 5.5]],
        shade(colors.body, 0.8));
    }
    // Tailplane + fin with a white roundel.
    for (const side of [-1, 1]) {
      face([[side * 1.2, 0.9, -11.5], [side * 8.6, 1.7, -15.5], [side * 8.6, 1.7, -17.6], [side * 1.2, 0.9, -15.2]],
        colors.wing);
      face([[side * 6.4, 1.5, -14.6], [side * 8.6, 1.72, -15.5], [side * 8.6, 1.72, -17.6], [side * 6.4, 1.5, -16.8]],
        colors.tip, -0.25);
    }
    face([[0, 1.2, -9.5], [0, 7.6, -14.8], [0, 7.6, -17.4], [0, 1.2, -15.8]], colors.tip);
    face([[0.06, 3.4, -13.2], [0.06, 6.4, -15.2], [0.06, 6.4, -16.8], [0.06, 3.4, -15.4]], '#ffffff', -0.3);
    face([[-0.06, 3.4, -13.2], [-0.06, 3.4, -15.4], [-0.06, 6.4, -16.8], [-0.06, 6.4, -15.2]], '#ffffff', -0.3);

    faces.sort((a, b) => b.depth - a.depth);

    // Afterburner flame: layered cones, flickering with throttle.
    // Drawn before the airframe so the fuselage occludes its core.
    if (throttle > 0.12) {
      const flick = 0.86 + Math.sin(t * 47) * 0.14;
      const len = (4 + throttle * 6 + (boost ? 6 : 0)) * flick;
      const layers = [
        { r: 1.8, l: len, fill: 'rgba(200,80,46,0.55)' },
        { r: 1.3, l: len * 0.78, fill: 'rgba(224,140,60,0.9)' },
        { r: 0.72, l: len * 0.52, fill: 'rgba(247,227,200,0.95)' },
      ];
      for (const layer of layers) {
        const tip = P(0, 0.4, -15 - layer.l);
        const ringPts = [];
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          ringPts.push(P(Math.cos(a) * layer.r, 0.4 + Math.sin(a) * layer.r, -15));
        }
        if (!tip || ringPts.some((p) => !p)) continue;
        for (let k = 0; k < 8; k++) {
          poly([ringPts[k], ringPts[(k + 1) % 8], tip], layer.fill);
        }
      }
    }
    for (const f of faces) poly(f.pts, f.fill);

    // Navigation lights + strobe.
    if (detailed) {
      const blink = Math.sin(t * 6) > 0.55;
      const lights = [
        { p: [-17.5, 0.8, -6.4], c: '#b8301e' }, { p: [17.5, 0.8, -6.4], c: '#4e7d46' },
        { p: [0, 7.7, -16], c: blink ? '#ffffff' : 'rgba(255,255,255,0.25)' },
      ];
      for (const l of lights) {
        const p = P(l.p[0], l.p[1], l.p[2]);
        if (!p) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, clamp(0.55 * p.scale, 2, 7), 0, Math.PI * 2);
        ctx.fillStyle = l.c;
        ctx.fill();
      }
    }
  }

  function drawRival(state, project, t, poly) {
    // The rival ace holds a line offset from the ring centres.
    const rz = state.rival.z;
    if (rz < state.pos.z - 200 || rz > state.pos.z + 2600) return;
    const rings = state.rings;
    let x = 60, y = 170;
    for (let i = 0; i < rings.length - 1; i++) {
      if (rz >= rings[i].z && rz <= rings[i + 1].z) {
        const f = (rz - rings[i].z) / (rings[i + 1].z - rings[i].z);
        x = rings[i].x + (rings[i + 1].x - rings[i].x) * f + 64;
        y = rings[i].y + (rings[i + 1].y - rings[i].y) * f + 16;
        break;
      }
    }
    if (rz > rings[rings.length - 1].z) { x = 64; y = 140; }
    const bank = Math.sin(t * 0.9) * 0.35;
    const basis = planeBasis(0.04 * Math.sin(t * 0.7), 0.02, bank);
    drawAircraft({ x, y, z: rz }, basis, project, poly, {
      body: '#2e7f86', wing: '#f0e6d2', tip: '#23404e', stripe: '#f0e6d2',
      canopy: '#1e2430', dark: '#23202a',
    }, 0.92, false, t, false);
  }

  // ------------------------------------------------------- trails/particles ---
  function updateTrails(state, basis, dt) {
    if (dt <= 0) return;
    const push = (arr, local) => {
      arr.push(localToWorld(state.pos, basis, local));
      if (arr.length > 42) arr.shift();
    };
    if (state.airborne && state.speed > 55) {
      push(trails.left, { x: -17.5, y: 0.7, z: -6.4 });
      push(trails.right, { x: 17.5, y: 0.7, z: -6.4 });
    } else {
      trails.left.shift(); trails.right.shift();
    }
  }
  function drawTrails(project) {
    for (const arr of [trails.left, trails.right]) {
      if (arr.length < 3) continue;
      for (let i = 1; i < arr.length; i++) {
        const a = project(arr[i - 1]), b = project(arr[i]);
        if (!a || !b) continue;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = `rgba(247,243,232,${(i / arr.length) * 0.55})`;
        ctx.lineWidth = 1 + (i / arr.length) * 4.5;
        ctx.stroke();
      }
    }
  }
  function drawParticles(state, basis, project, dt) {
    if (state.boost && dt > 0) {
      for (let i = 0; i < 3; i++) {
        particles.push({
          p: localToWorld(state.pos, basis, {
            x: (Math.random() - 0.5) * 46, y: (Math.random() - 0.5) * 26, z: 60 + Math.random() * 120,
          }),
          life: 0.5,
        });
      }
    }
    particles = particles.filter((pt) => (pt.life -= dt) > 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2;
    for (const pt of particles) {
      const a = project(pt.p);
      const b = project({ x: pt.p.x - basis.fwd.x * 14, y: pt.p.y - basis.fwd.y * 14, z: pt.p.z - basis.fwd.z * 14 });
      if (!a || !b) continue;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }

  function drawRain(t, speed) {
    ctx.strokeStyle = 'rgba(216,222,216,0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 130; i++) {
      const x = ((i * 197.3 + t * 620) % (VIEW_W + 200)) - 100;
      const y = ((i * 131.7 + t * (900 + speed * 6)) % (VIEW_H + 80)) - 40;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 7, y + 26);
    }
    ctx.stroke();
  }

  // -------------------------------------------------------------- cockpit ---
  function drawCockpit(state, pal, t) {
    // Nose + wing roots framing the view.
    ctx.fillStyle = '#a8432a';
    ctx.beginPath();
    ctx.moveTo(VIEW_W * 0.435, VIEW_H * 0.80);
    ctx.lineTo(VIEW_W * 0.50, VIEW_H * 0.655);
    ctx.lineTo(VIEW_W * 0.565, VIEW_H * 0.80);
    ctx.lineTo(VIEW_W * 0.56, VIEW_H);
    ctx.lineTo(VIEW_W * 0.44, VIEW_H);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.beginPath();
    ctx.moveTo(VIEW_W * 0.485, VIEW_H * 0.66);
    ctx.lineTo(VIEW_W * 0.50, VIEW_H * 0.60);
    ctx.lineTo(VIEW_W * 0.515, VIEW_H * 0.66);
    ctx.lineTo(VIEW_W * 0.515, VIEW_H);
    ctx.lineTo(VIEW_W * 0.485, VIEW_H);
    ctx.closePath(); ctx.fill();
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#e8e0cc';
      ctx.beginPath();
      ctx.moveTo(VIEW_W / 2 + side * VIEW_W * 0.10, VIEW_H * 0.86);
      ctx.lineTo(VIEW_W / 2 + side * VIEW_W * 0.52, VIEW_H * 0.99);
      ctx.lineTo(VIEW_W / 2 + side * VIEW_W * 0.52, VIEW_H);
      ctx.lineTo(VIEW_W / 2 + side * VIEW_W * 0.10, VIEW_H);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#c8502e';
      ctx.beginPath();
      ctx.moveTo(VIEW_W / 2 + side * VIEW_W * 0.40, VIEW_H * 0.955);
      ctx.lineTo(VIEW_W / 2 + side * VIEW_W * 0.52, VIEW_H * 0.99);
      ctx.lineTo(VIEW_W / 2 + side * VIEW_W * 0.52, VIEW_H);
      ctx.lineTo(VIEW_W / 2 + side * VIEW_W * 0.40, VIEW_H);
      ctx.closePath(); ctx.fill();
    }
    // Instrument panel: dark slab, lit gauges, sharp corners.
    const panelY = VIEW_H - 178;
    ctx.fillStyle = '#23202a';
    ctx.beginPath();
    ctx.moveTo(90, VIEW_H);
    ctx.lineTo(190, panelY);
    ctx.lineTo(VIEW_W - 190, panelY);
    ctx.lineTo(VIEW_W - 90, VIEW_H);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#c8502e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(190, panelY); ctx.lineTo(VIEW_W - 190, panelY);
    ctx.stroke();

    const gauge = (cx, cy, r, label, value, frac, color) => {
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#f3ecdc'; ctx.fill();
      ctx.strokeStyle = '#1e2430'; ctx.lineWidth = 4; ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r - 7, Math.PI * 0.75, Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5);
      ctx.strokeStyle = color; ctx.lineWidth = 7; ctx.stroke();
      ctx.font = '700 30px Montserrat, sans-serif';
      ctx.textAlign = 'center'; ctx.fillStyle = '#1e2430';
      ctx.fillText(value, cx, cy + 8);
      ctx.font = '700 13px Montserrat, sans-serif';
      ctx.fillStyle = '#6a6250';
      ctx.fillText(label, cx, cy + r - 20);
    };
    const spdKt = Math.round(state.speed * 3.2);
    const altFt = Math.max(0, Math.round(state.pos.y * 6));
    gauge(330, panelY + 84, 62, 'SPEED KT', String(spdKt), state.speed / 150, '#2e7f86');
    gauge(950, panelY + 84, 62, 'ALTITUDE FT', String(altFt), state.pos.y / 420, '#4e7d46');

    // Artificial horizon in the middle.
    const hx = VIEW_W / 2, hy = panelY + 84, hr = 66;
    ctx.save();
    ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.clip();
    ctx.translate(hx, hy);
    ctx.rotate(state.roll);
    const pitchOff = clamp(state.pitch, -0.6, 0.6) * 90;
    ctx.fillStyle = '#7fa8b8';
    ctx.fillRect(-hr, -hr + pitchOff, hr * 2, hr);
    ctx.fillStyle = '#a86a42';
    ctx.fillRect(-hr, pitchOff, hr * 2, hr);
    ctx.strokeStyle = '#f3ecdc'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-hr, pitchOff); ctx.lineTo(hr, pitchOff); ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2);
    ctx.strokeStyle = '#1e2430'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = '#c8502e'; ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(hx - 42, hy); ctx.lineTo(hx - 14, hy); ctx.lineTo(hx, hy + 10);
    ctx.lineTo(hx + 14, hy); ctx.lineTo(hx + 42, hy);
    ctx.stroke();
    ctx.font = '700 13px Montserrat, sans-serif';
    ctx.textAlign = 'center'; ctx.fillStyle = '#6a6250';
    ctx.fillText('ATTITUDE', hx, hy + hr - 10);

    // Warning lamps row.
    const lamps = [
      { label: 'STALL', on: state.stall, color: '#b8301e' },
      { label: 'BURNER', on: state.boost, color: '#c8502e' },
      { label: 'GEAR', on: !state.airborne, color: '#4e7d46' },
      { label: 'WIND', on: Math.abs(state.wind) > 0.55, color: '#8a4a72' },
    ];
    lamps.forEach((lamp, i) => {
      const x = VIEW_W / 2 - 150 + i * 100, y = panelY + 26;
      ctx.fillStyle = lamp.on ? lamp.color : '#3a3630';
      ctx.fillRect(x - 42, y - 13, 84, 26);
      ctx.font = '700 14px Montserrat, sans-serif';
      ctx.fillStyle = lamp.on ? '#f3ecdc' : '#6a6250';
      ctx.textAlign = 'center';
      ctx.fillText(lamp.label, x, y + 5);
    });
    // Canopy frame pillars.
    ctx.strokeStyle = 'rgba(35,32,42,0.94)';
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.moveTo(-10, -10); ctx.lineTo(215, panelY + 6);
    ctx.moveTo(VIEW_W + 10, -10); ctx.lineTo(VIEW_W - 215, panelY + 6);
    ctx.stroke();
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(VIEW_W / 2, -10); ctx.lineTo(VIEW_W / 2, 92);
    ctx.stroke();
    void pal; void t;
  }

  // ------------------------------------------------------------------ HUD ---
  function panel(x, y, w, h) {
    // Printed placard: cream card, ink border, brick rule on top.
    ctx.fillStyle = 'rgba(243,236,220,0.95)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#1e2430';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = '#c8502e';
    ctx.fillRect(x, y, w, 5);
    ctx.fillStyle = '#1e2430';
    ctx.fillRect(x, y + 8, w, 1.5);
  }
  function label(text, x, y, align = 'left', color = '#6a6250', size = 13) {
    ctx.font = `700 ${size}px Montserrat, sans-serif`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }
  function big(text, x, y, align = 'left', color = '#1e2430', size = 38) {
    ctx.font = `700 ${size}px Montserrat, sans-serif`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function drawHud(state, pal, project, t, camera) {
    const cockpit = camera === 'cockpit';
    const spdKt = Math.round(state.speed * 3.2);
    const altFt = Math.max(0, Math.round(state.pos.y * 6));
    const heading = ((Math.round(state.yaw * 180 / Math.PI) % 360) + 360) % 360;

    // Top-left: mission identity.
    panel(22, 20, 252, 74);
    label('EMBER SKY · RING RUNNER', 38, 46, 'left', '#c8502e', 14);
    label(`${state.diff.label} · SEED ${state.seed}`, 38, 72, 'left', '#1e2430', 16);
    // Top-centre: clock + ring progress.
    panel(VIEW_W / 2 - 150, 20, 300, 74);
    const urgent = state.timeLeft < 20 && state.airborne;
    big(state.timeLeft.toFixed(1), VIEW_W / 2, 62, 'center', urgent && Math.sin(t * 8) > 0 ? '#b8301e' : '#1e2430', 40);
    label('SECONDS', VIEW_W / 2, 84, 'center', '#6a6250', 11);
    for (let i = 0; i < state.rings.length; i++) {
      const x = VIEW_W / 2 - 132 + i * 24, y = 112;
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2);
      const st = state.rings[i].state;
      ctx.fillStyle = st === 'passed' ? '#4e7d46' : st === 'active' ? '#c8502e'
        : st === 'pending' ? 'rgba(30,36,48,0.22)' : '#b8301e';
      ctx.fill();
      ctx.strokeStyle = '#1e2430'; ctx.lineWidth = 2; ctx.stroke();
    }
    // Top-right: score + combo.
    panel(VIEW_W - 274, 20, 252, 74);
    label('SCORE', VIEW_W - 258, 44);
    big(state.score.toLocaleString('en-US'), VIEW_W - 258, 82, 'left', '#c8502e', 36);
    if (state.combo >= 2) label(`COMBO ×${state.combo}`, VIEW_W - 40, 46, 'right', '#8a4a72', 16);

    // Left tape: speed. Right tape: altitude. (Cockpit has real gauges.)
    if (!cockpit) {
      tape(22, 250, 'SPEED', spdKt, 'KT', state.speed / 150, '#2e7f86');
      tape(VIEW_W - 132, 250, 'ALTITUDE', altFt, 'FT', state.pos.y / 420, '#4e7d46');
    }

    if (!cockpit) {
    // Bottom-left: hull + throttle.
    panel(22, VIEW_H - 118, 252, 96);
    label('HULL', 38, VIEW_H - 92);
    bar(38, VIEW_H - 84, 220, 14, state.hull / 100, state.hull > 35 ? '#4e7d46' : '#b8301e');
    label(state.boost ? 'AFTERBURNER' : 'THROTTLE', 38, VIEW_H - 48, 'left', state.boost ? '#c8502e' : '#6a6250');
    bar(38, VIEW_H - 40, 220, 14, state.throttle, state.boost ? '#ff7a30' : '#2e7f86');

    // Bottom-right: rival + wind.
    panel(VIEW_W - 274, VIEW_H - 118, 252, 96);
    const ahead = state.ringsPassed > state.rival.rings
      || (state.ringsPassed === state.rival.rings && state.pos.z > state.rival.z);
    label('RIVAL ACE', VIEW_W - 258, VIEW_H - 92);
    big(ahead ? 'BEHIND YOU' : 'AHEAD', VIEW_W - 258, VIEW_H - 58, 'left', ahead ? '#4e7d46' : '#8a4a72', 27);
    const windTxt = Math.abs(state.wind) < 0.18 ? 'CALM' : state.wind > 0 ? 'WIND →→' : '←← WIND';
    label(windTxt, VIEW_W - 40, VIEW_H - 34, 'right', '#6a6250', 15);

    // Bottom-centre compass strip.
    panel(VIEW_W / 2 - 190, VIEW_H - 74, 380, 52);
    ctx.save();
    ctx.beginPath(); ctx.rect(VIEW_W / 2 - 182, VIEW_H - 70, 364, 44); ctx.clip();
    for (let d = -60; d <= 60; d += 15) {
      const deg = ((heading + d) % 360 + 360) % 360;
      const x = VIEW_W / 2 + d * 3;
      ctx.strokeStyle = 'rgba(30,36,48,0.55)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, VIEW_H - 66); ctx.lineTo(x, VIEW_H - 52); ctx.stroke();
      const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
      if (names[deg]) label(names[deg], x, VIEW_H - 34, 'center', '#1e2430', 15);
      else if (deg % 30 === 0) label(String(deg / 10).padStart(2, '0'), x, VIEW_H - 34, 'center', '#6a6250', 12);
    }
    ctx.restore();
    ctx.fillStyle = '#c8502e';
    ctx.beginPath();
    ctx.moveTo(VIEW_W / 2 - 9, VIEW_H - 74); ctx.lineTo(VIEW_W / 2 + 9, VIEW_H - 74); ctx.lineTo(VIEW_W / 2, VIEW_H - 60);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c8502e';
    ctx.fillRect(VIEW_W / 2 - 36, VIEW_H - 98, 72, 26);
    label(`${String(heading).padStart(3, '0')}°`, VIEW_W / 2, VIEW_H - 79, 'center', '#f3ecdc', 17);

    }
    // Centre reticle + target bracket.
    const cx = VIEW_W / 2, cy = VIEW_H / 2 - 26;
    ctx.strokeStyle = 'rgba(243,236,220,0.9)';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#1e2430';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy); ctx.lineTo(cx - 22, cy);
    ctx.moveTo(cx + 22, cy); ctx.lineTo(cx + 34, cy);
    ctx.moveTo(cx, cy - 34); ctx.lineTo(cx, cy - 22);
    ctx.stroke();

    const target = navTarget(state);
    const tp = project(target);
    const dist = Math.round(Math.hypot(target.x - state.pos.x, target.y - state.pos.y, target.z - state.pos.z));
    if (tp && tp.x > -80 && tp.x < VIEW_W + 80 && tp.y > -80 && tp.y < VIEW_H + 80) {
      const bx = clamp(tp.x, 70, VIEW_W - 70), by = clamp(tp.y, 150, VIEW_H - 170);
      const s = 30 + Math.sin(t * 5) * 4;
      ctx.strokeStyle = '#c8502e'; ctx.lineWidth = 4;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(bx + sx * s, by + sy * s - sy * 16);
        ctx.lineTo(bx + sx * s, by + sy * s);
        ctx.lineTo(bx + sx * s - sx * 16, by + sy * s);
        ctx.stroke();
      }
      const tag = `${target.label} · ${dist}m`;
      ctx.font = '700 17px Montserrat, sans-serif';
      const tagW = ctx.measureText(tag).width + 24;
      ctx.fillStyle = 'rgba(243,236,220,0.96)';
      ctx.fillRect(bx - tagW / 2, by - s - 40, tagW, 28);
      ctx.strokeStyle = '#c8502e'; ctx.lineWidth = 2;
      ctx.strokeRect(bx - tagW / 2, by - s - 40, tagW, 28);
      label(tag, bx, by - s - 19, 'center', '#c8502e', 17);
    }

    // Event banner + warnings.
    if (state.messageT > 0 && state.message) {
      ctx.font = '700 34px Montserrat, sans-serif';
      const w = ctx.measureText(state.message).width + 56;
      ctx.fillStyle = 'rgba(243,236,220,0.96)';
      ctx.fillRect(VIEW_W / 2 - w / 2, 138, w, 54);
      ctx.strokeStyle = '#c8502e'; ctx.lineWidth = 2;
      ctx.strokeRect(VIEW_W / 2 - w / 2, 138, w, 54);
      big(state.message, VIEW_W / 2, 175, 'center', '#1e2430', 30);
    }
    const groundClear = state.pos.y - terrainHeight(state.world, state.pos.x, state.pos.z);
    if (state.airborne && groundClear < 34 && state.phase !== 'landing') {
      if (Math.sin(t * 9) > -0.2) big('⚠ TERRAIN — PULL UP', VIEW_W / 2, 238, 'center', '#b8301e', 30);
    } else if (state.stall && state.airborne) {
      if (Math.sin(t * 9) > -0.2) big('⚠ STALL', VIEW_W / 2, 238, 'center', '#b8301e', 32);
    }
    void pal;
  }

  function tape(x, y, name, value, unit, frac, color) {
    panel(x, y, 110, 190);
    label(name, x + 55, y + 28, 'center', '#6a6250', 12);
    big(String(value), x + 55, y + 72, 'center', '#1e2430', 36);
    label(unit, x + 55, y + 94, 'center', color, 14);
    // Vertical fill gauge.
    ctx.fillStyle = 'rgba(30,36,48,0.14)';
    ctx.fillRect(x + 40, y + 108, 30, 64);
    const h = clamp(frac, 0, 1) * 64;
    ctx.fillStyle = color;
    ctx.fillRect(x + 40, y + 108 + 64 - h, 30, h);
  }
  function bar(x, y, w, h, frac, color) {
    ctx.fillStyle = 'rgba(30,36,48,0.14)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * clamp(frac, 0, 1), h);
  }

  return {
    draw,
    primeTrails(left, right) { trails = { left: [...left], right: [...right] }; },
  };
}

return { createRenderer, VIEW_W, VIEW_H };
})();
