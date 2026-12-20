/* EMBER SKY - software 3D renderer on canvas 2D.
   Art direction: 1960s aviation poster. Flat bands, limited muted palette,
   hard shadows, cream placards. No glow, no gradients, no vignette. */
(function (global) {
  'use strict';
  var W = 1280, H = 800, FOCAL = 760;
  var INK = '#1e2430', CREAM = '#f3ecdc', BRICK = '#c8502e', TEAL = '#1f6f78';

  var PALETTES = {
    cadet: {
      sky: ['#a8c3cf', '#d9e2dd', '#f2e3c8'], sun: '#e8a13c', sunYaw: 0.72, sunElev: 0.46,
      air: '#2e7f86', sand: '#e0c491', grass: '#7fae56', grass2: '#a8b45e',
      forest: '#4e7d46', rock: '#8a7360', cloud: '#f6efdd', cloudShade: '#b9c4bd', rain: false
    },
    ace: {
      sky: ['#4a4468', '#9a6a72', '#f0c297'], sun: '#e0703c', sunYaw: -0.58, sunElev: 0.15,
      air: '#27556e', sand: '#d9b183', grass: '#6f9a52', grass2: '#97a45c',
      forest: '#41663f', rock: '#7d6656', cloud: '#f2d8bd', cloudShade: '#8a6a72', rain: false
    },
    storm: {
      sky: ['#2e3a4a', '#54626e', '#b8b4a4'], sun: '#cfc8ae', sunYaw: 0.4, sunElev: 0.34,
      air: '#1f4a56', sand: '#c9b18a', grass: '#5f8a54', grass2: '#7f9a5e',
      forest: '#39573c', rock: '#6e6258', cloud: '#c8cbc0', cloudShade: '#5d6a72', rain: true
    }
  };

  var shadeCache = {};
  function shade(hex, f) {
    var key = hex + '|' + f.toFixed(2);
    if (shadeCache[key]) return shadeCache[key];
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, ((n >> 16) & 255) * f), g = Math.min(255, ((n >> 8) & 255) * f),
        b = Math.min(255, (n & 255) * f);
    var out = 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
    shadeCache[key] = out;
    return out;
  }
  function mix(hexA, hexB, t) {
    var a = parseInt(hexA.slice(1), 16), b = parseInt(hexB.slice(1), 16);
    var r = ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t;
    var g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t;
    var bl = (a & 255) + ((b & 255) - (a & 255)) * t;
    return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (bl | 0) + ')';
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* camera basis from yaw/pitch/roll (heading 0 = +z, bank right positive) */
  function makeCamera(pos, yaw, pitch, roll) {
    var cp = Math.cos(pitch), sp = Math.sin(pitch);
    var F = { x: Math.sin(yaw) * cp, y: sp, z: Math.cos(yaw) * cp };
    var R0 = { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
    var U0 = { x: -Math.sin(yaw) * sp, y: cp, z: -Math.cos(yaw) * sp };
    var cr = Math.cos(roll), sr = Math.sin(roll);
    var R = { x: R0.x * cr - U0.x * sr, y: R0.y * cr - U0.y * sr, z: R0.z * cr - U0.z * sr };
    var U = { x: R0.x * sr + U0.x * cr, y: R0.y * sr + U0.y * cr, z: R0.z * sr + U0.z * cr };
    return { pos: pos, F: F, R: R, U: U, yaw: yaw, pitch: pitch, roll: roll };
  }
  var OFFSET_X = 0, OFFSET_Y = 0;
  function project(cam, p) {
    var dx = p.x - cam.pos.x, dy = p.y - cam.pos.y, dz = p.z - cam.pos.z;
    var cz = dx * cam.F.x + dy * cam.F.y + dz * cam.F.z;
    if (cz < 2) return null;
    var cx = dx * cam.R.x + dy * cam.R.y + dz * cam.R.z;
    var cy = dx * cam.U.x + dy * cam.U.y + dz * cam.U.z;
    return {
      x: W / 2 + OFFSET_X + FOCAL * cx / cz,
      y: H / 2 + OFFSET_Y - FOCAL * cy / cz, z: cz, s: FOCAL / cz
    };
  }
  function poly(ctx, pts, fill) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = fill; ctx.lineWidth = 1; ctx.stroke();
  }

  function drawSky(ctx, cam, pal) {
    var horizonY = H / 2 + OFFSET_Y + Math.tan(cam.pitch) * FOCAL;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-cam.roll);
    ctx.translate(-W / 2, -H / 2);
    ctx.fillStyle = pal.sky[0]; ctx.fillRect(-500, -600, W + 1000, horizonY - 150 + 600);
    ctx.fillStyle = pal.sky[1]; ctx.fillRect(-500, horizonY - 150, W + 1000, 105);
    ctx.fillStyle = pal.sky[2]; ctx.fillRect(-500, horizonY - 45, W + 1000, H - horizonY + 645);
    ctx.restore();
    /* flat sun disc with a hairline ring */
    var sd = {
      x: Math.sin(pal.sunYaw) * Math.cos(pal.sunElev),
      y: Math.sin(pal.sunElev),
      z: Math.cos(pal.sunYaw) * Math.cos(pal.sunElev)
    };
    var sp = project(cam, { x: cam.pos.x + sd.x * 3000, y: cam.pos.y + sd.y * 3000, z: cam.pos.z + sd.z * 3000 });
    if (sp && sp.x > -160 && sp.x < W + 160 && sp.y > -160 && sp.y < H + 160) {
      ctx.beginPath(); ctx.arc(sp.x, sp.y, 56, 0, 6.2832);
      ctx.fillStyle = pal.sun; ctx.fill();
      ctx.beginPath(); ctx.arc(sp.x, sp.y, 74, 0, 6.2832);
      ctx.strokeStyle = pal.sun; ctx.lineWidth = 2; ctx.stroke();
    }
  }

  function terrainColor(pal, h, slope, depth) {
    var base;
    if (h < 1.6) base = pal.air;
    else if (h < 2.8) base = pal.sand;
    else if (h < 27) base = pal.grass;
    else if (h < 54) base = pal.grass2;
    else if (h < 88) base = pal.forest;
    else base = pal.rock;
    var f = slope > 6 ? 0.82 : (slope < -6 ? 1.1 : 0.97);
    var fog = depth < 700 ? 0 : depth < 1300 ? 0.16 : depth < 2000 ? 0.34 : depth < 2700 ? 0.55 : 0.74;
    if (fog === 0) return shade(base, f);
    return mix(shade(base, f).indexOf('#') === 0 ? base : base, pal.sky[2], fog);
  }

  function drawTerrain(ctx, st, cam, pal) {
    var Sim = global.Sim;
    var rows = [], depths = [];
    for (var i = 0; i < 34; i++) depths.push(50 * Math.pow(1.138, i));
    var fwdH = { x: Math.sin(cam.yaw), z: Math.cos(cam.yaw) };
    var rightH = { x: Math.cos(cam.yaw), z: -Math.sin(cam.yaw) };
    for (var r = 0; r < depths.length; r++) {
      var d = depths[r], row = [];
      for (var c = -21; c <= 21; c++) {
        var lat = c * d * 0.07;
        var wx = cam.pos.x + fwdH.x * d + rightH.x * lat;
        var wz = cam.pos.z + fwdH.z * d + rightH.z * lat;
        var wy = Sim.terrainHeight(st.course, wx, wz);
        row.push({ w: { x: wx, y: wy, z: wz }, p: project(cam, { x: wx, y: wy, z: wz }), h: wy });
      }
      rows.push(row);
    }
    for (var rr = rows.length - 2; rr >= 0; rr--) {
      for (var cc = 0; cc < rows[rr].length - 1; cc++) {
        var a = rows[rr][cc], b = rows[rr][cc + 1], c2 = rows[rr + 1][cc + 1], d2 = rows[rr + 1][cc];
        if (!a.p || !b.p || !c2.p || !d2.p) continue;
        var hAvg = (a.h + b.h + c2.h + d2.h) / 4;
        var slope = (b.h + c2.h) - (a.h + d2.h);
        var col = terrainColor(pal, hAvg, slope, depths[rr]);
        poly(ctx, [a.p, b.p, c2.p], col);
        poly(ctx, [a.p, c2.p, d2.p], terrainColor(pal, hAvg, -slope, depths[rr]));
        /* printed wave marks on open water */
        if (hAvg < 1.6 && depths[rr] < 1500) {
          var hash = Math.abs(Math.sin(a.w.x * 0.37 + a.w.z * 0.91)) ;
          if (hash > 0.86) {
            ctx.strokeStyle = 'rgba(243,236,220,0.55)';
            ctx.lineWidth = Math.max(1, a.p.s * 1.6);
            ctx.beginPath();
            ctx.moveTo(a.p.x, a.p.y);
            ctx.lineTo(a.p.x + a.p.s * 15, a.p.y);
            ctx.stroke();
          }
        }
      }
    }
  }

  function drawRunway(ctx, st, cam, rwy, isFinal) {
    var hw = rwy.wid / 2, hl = rwy.len / 2;
    var corners = [
      { x: rwy.x - hw, y: 6.4, z: rwy.z - hl }, { x: rwy.x + hw, y: 6.4, z: rwy.z - hl },
      { x: rwy.x + hw, y: 6.4, z: rwy.z + hl }, { x: rwy.x - hw, y: 6.4, z: rwy.z + hl }
    ].map(function (p) { return project(cam, p); });
    if (corners.some(function (p) { return !p; })) return;
    poly(ctx, corners, '#2c3138');
    ctx.strokeStyle = CREAM; ctx.lineWidth = 3;
    ctx.beginPath();
    corners.forEach(function (p, i) { i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
    ctx.closePath(); ctx.stroke();
    /* centreline dashes + threshold bars */
    ctx.fillStyle = CREAM;
    for (var i = 0; i < 9; i++) {
      var z0 = rwy.z - hl + 60 + i * (rwy.len - 120) / 9;
      var q = [
        { x: rwy.x - 1.6, y: 6.6, z: z0 }, { x: rwy.x + 1.6, y: 6.6, z: z0 },
        { x: rwy.x + 1.6, y: 6.6, z: z0 + 26 }, { x: rwy.x - 1.6, y: 6.6, z: z0 + 26 }
      ].map(function (p) { return project(cam, p); });
      if (q.every(Boolean)) poly(ctx, q, CREAM);
    }
    for (var t = -2; t <= 2; t++) {
      var bq = [
        { x: rwy.x + t * 11 - 3, y: 6.6, z: rwy.z - hl + 14 },
        { x: rwy.x + t * 11 + 3, y: 6.6, z: rwy.z - hl + 14 },
        { x: rwy.x + t * 11 + 3, y: 6.6, z: rwy.z - hl + 52 },
        { x: rwy.x + t * 11 - 3, y: 6.6, z: rwy.z - hl + 52 }
      ].map(function (p) { return project(cam, p); });
      if (bq.every(Boolean)) poly(ctx, bq, isFinal ? BRICK : CREAM);
    }
    var np = project(cam, { x: rwy.x, y: 6.6, z: rwy.z - hl + 105 });
    if (np && np.s > 0.35) {
      ctx.fillStyle = CREAM;
      ctx.font = '700 ' + Math.min(64, 30 * np.s) + 'px Montserrat, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(rwy.name, np.x, np.y);
    }
  }

  function drawClouds(ctx, st, cam, pal) {
    var list = st.course.clouds.map(function (cl) {
      return { cl: cl, p: project(cam, cl) };
    }).filter(function (e) { return e.p && e.p.z > 120 && e.p.z < 3400; })
      .sort(function (a, b) { return b.p.z - a.p.z; });
    list.forEach(function (e) {
      var w = e.cl.w * e.p.s * 0.82, h = w * 0.15;
      if (w < 14) return;
      var x = e.p.x - w / 2, y = e.p.y;
      ctx.fillStyle = pal.cloudShade;
      ctx.fillRect(x + w * 0.06, y + h * 0.55, w * 0.88, h * 0.5);
      ctx.fillStyle = pal.cloud;
      ctx.fillRect(x, y, w, h * 0.62);
      ctx.fillRect(x + w * 0.18, y - h * 0.5, w * 0.5, h * 0.55);
      ctx.fillRect(x + w * 0.55, y - h * 0.32, w * 0.34, h * 0.4);
    });
  }

  function ringBasis(ring) {
    var n = { x: ring.nx, y: ring.ny, z: ring.nz };
    var r = { x: n.z, y: 0, z: -n.x };
    var m = Math.sqrt(r.x * r.x + r.z * r.z) || 1;
    r.x /= m; r.z /= m;
    var u = {
      x: n.y * r.z - n.z * r.y,
      y: n.z * r.x - n.x * r.z,
      z: n.x * r.y - n.y * r.x
    };
    return { r: r, u: u };
  }

  function drawRing(ctx, st, cam, ring) {
    var center = project(cam, ring);
    if (!center || center.z > 3600) return;
    var R = st.diff.ringR;
    var state = ring.index < st.nextRing
      ? (st.ringResults[ring.index] === 'miss' ? 'missed' : 'passed')
      : (ring.index === st.nextRing ? 'active' : (ring.index === st.nextRing + 1 ? 'next' : 'far'));
    var cols = {
      active: [BRICK, CREAM], next: [TEAL, CREAM],
      passed: ['#8fa382', '#c9cdb4'], missed: ['#7a4a42', '#a08b7d'], far: ['#5d7a80', '#d8d2bd']
    }[state];
    var basis = ringBasis(ring);
    /* support pylons down to the ground */
    [-0.72, 0.72].forEach(function (side) {
      var top = {
        x: ring.x + basis.r.x * R * side, y: ring.y - R * 0.7, z: ring.z + basis.r.z * R * side
      };
      var gy = global.Sim.terrainHeight(st.course, top.x, top.z);
      var a = project(cam, top), b = project(cam, { x: top.x, y: gy, z: top.z });
      if (a && b) {
        ctx.strokeStyle = INK;
        ctx.lineWidth = Math.max(1.5, center.s * 2.2);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    });
    var SEG = 30, pts = [];
    for (var i = 0; i <= SEG; i++) {
      var a2 = (i / SEG) * Math.PI * 2;
      var px = ring.x + (basis.r.x * Math.cos(a2) + basis.u.x * Math.sin(a2)) * R;
      var py = ring.y + (basis.r.y * Math.cos(a2) + basis.u.y * Math.sin(a2)) * R;
      var pz = ring.z + (basis.r.z * Math.cos(a2) + basis.u.z * Math.sin(a2)) * R;
      pts.push(project(cam, { x: px, y: py, z: pz }));
    }
    ctx.lineCap = 'butt';
    for (var s = 0; s < SEG; s++) {
      if (!pts[s] || !pts[s + 1]) continue;
      ctx.strokeStyle = cols[s % 2];
      ctx.lineWidth = Math.max(2.5, R * center.s * 0.17);
      ctx.beginPath(); ctx.moveTo(pts[s].x, pts[s].y); ctx.lineTo(pts[s + 1].x, pts[s + 1].y); ctx.stroke();
    }
    /* numbered pennant on top */
    var topP = project(cam, { x: ring.x, y: ring.y + R, z: ring.z });
    if (topP && center.s > 0.32) {
      var pw = Math.max(20, R * center.s * 0.62), ph = pw * 0.62;
      ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(topP.x, topP.y); ctx.lineTo(topP.x, topP.y - ph * 1.5); ctx.stroke();
      poly(ctx, [
        { x: topP.x, y: topP.y - ph * 1.5 },
        { x: topP.x + pw, y: topP.y - ph * 1.18 },
        { x: topP.x, y: topP.y - ph * 0.86 }
      ], state === 'active' ? BRICK : TEAL);
      ctx.fillStyle = CREAM;
      ctx.font = '700 ' + Math.max(11, ph * 0.52) + 'px Montserrat, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(String(ring.index + 1), topP.x + pw * 0.14, topP.y - ph * 1.18);
    }
    return center;
  }

  function drawCells(ctx, st, cam, time) {
    st.course.cells.forEach(function (cell) {
      if (cell.taken) return;
      var bob = Math.sin(time * 2.4 + cell.index * 1.3) * 3;
      var p = project(cam, { x: cell.x, y: cell.y + bob, z: cell.z });
      if (!p || p.z > 2400) return;
      var r = Math.max(4, 11 * p.s);
      poly(ctx, [
        { x: p.x, y: p.y - r }, { x: p.x + r * 0.72, y: p.y },
        { x: p.x, y: p.y + r }, { x: p.x - r * 0.72, y: p.y }
      ], TEAL);
      poly(ctx, [
        { x: p.x, y: p.y - r * 0.45 }, { x: p.x + r * 0.32, y: p.y },
        { x: p.x, y: p.y + r * 0.45 }, { x: p.x - r * 0.32, y: p.y }
      ], CREAM);
    });
  }

  /* low-poly poster plane; local axes x right, y up, z forward */
  function planeFaces(livery) {
    var body = livery.body, accent = livery.accent, dark = livery.dark;
    function quad(a, b, c, d, col) { return { pts: [a, b, c, d], col: col }; }
    function tri(a, b, c, col) { return { pts: [a, b, c], col: col }; }
    var nose = [0, 0.2, 17], cowlT = [0, 2.4, 11], cowlB = [0, -2.2, 11];
    var midT = [0, 2.9, -1], midB = [0, -2.6, -1], tailT = [0, 1.7, -14], tailB = [0, -0.8, -14];
    var L = function (p, w) { return [-w, p[1] * 0.72, p[2]]; };
    var Rr = function (p, w) { return [w, p[1] * 0.72, p[2]]; };
    var faces = [
      quad(L(cowlT, 2.1), Rr(cowlT, 2.1), Rr(midT, 2.7), L(midT, 2.7), body),
      quad(L(midT, 2.7), Rr(midT, 2.7), Rr(tailT, 1.1), L(tailT, 1.1), body),
      quad(L(cowlB, 2.1), L(midB, 2.7), Rr(midB, 2.7), Rr(cowlB, 2.1), shade(body, 0.8)),
      quad(L(midB, 2.7), L(tailB, 1.1), Rr(tailB, 1.1), Rr(midB, 2.7), shade(body, 0.8)),
      quad(L(cowlT, 2.1), L(midT, 2.7), L(midB, 2.7), L(cowlB, 2.1), shade(body, 0.92)),
      quad(Rr(midT, 2.7), Rr(cowlT, 2.1), Rr(cowlB, 2.1), Rr(midB, 2.7), shade(body, 0.92)),
      quad(L(midT, 2.7), L(tailT, 1.1), L(tailB, 1.1), L(midB, 2.7), shade(body, 0.9)),
      quad(Rr(tailT, 1.1), Rr(midT, 2.7), Rr(midB, 2.7), Rr(tailB, 1.1), shade(body, 0.9)),
      tri(L(cowlT, 2.1), nose, Rr(cowlT, 2.1), accent),
      tri(Rr(cowlT, 2.1), nose, Rr(cowlB, 2.1), accent),
      tri(Rr(cowlB, 2.1), nose, L(cowlB, 2.1), shade(accent, 0.8)),
      tri(L(cowlB, 2.1), nose, L(cowlT, 2.1), accent),
      /* main wing with accent tips */
      quad([-21, 0.4, 2.6], [-15, 0.4, 2.6], [-15, 0.4, -3.4], [-21, 0.4, -3.4], accent),
      quad([15, 0.4, 2.6], [21, 0.4, 2.6], [21, 0.4, -3.4], [15, 0.4, -3.4], accent),
      quad([-15, 0.45, 2.6], [15, 0.45, 2.6], [15, 0.45, -3.4], [-15, 0.45, -3.4], body),
      quad([-15, -0.25, 2.6], [-15, -0.25, -3.4], [15, -0.25, -3.4], [15, -0.25, 2.6], shade(body, 0.78)),
      quad([-21, 0.4, 2.6], [-21, 0.4, -3.4], [-21, -0.25, -3.4], [-21, -0.25, 2.6], shade(accent, 0.85)),
      quad([21, 0.4, -3.4], [21, 0.4, 2.6], [21, -0.25, 2.6], [21, -0.25, -3.4], shade(accent, 0.85)),
      /* tailplane + fin */
      quad([-8.5, 1.2, -11.5], [8.5, 1.2, -11.5], [8.5, 1.2, -15], [-8.5, 1.2, -15], body),
      quad([-8.5, 1.2, -11.5], [-6, 1.2, -11.5], [-6, 1.2, -15], [-8.5, 1.2, -15], accent),
      quad([6, 1.2, -11.5], [8.5, 1.2, -11.5], [8.5, 1.2, -15], [6, 1.2, -15], accent),
      quad([0, 1.6, -8.5], [0, 8.2, -13.5], [0, 8.2, -15.5], [0, 1.2, -15.5], accent),
      quad([0.01, 5.4, -11.6], [0.01, 8.2, -13.5], [0.01, 8.2, -15.5], [0.01, 5.4, -14.6], CREAM),
      /* canopy */
      quad([-1.7, 2.2, 7.5], [1.7, 2.2, 7.5], [1.9, 3.6, 2.5], [-1.9, 3.6, 2.5], dark),
      quad([-1.9, 3.6, 2.5], [1.9, 3.6, 2.5], [1.5, 2.4, -2.5], [-1.5, 2.4, -2.5], shade(dark, 1.25)),
      quad([-1.7, 2.2, 7.5], [-1.9, 3.6, 2.5], [-1.5, 2.4, -2.5], [-2.2, 2.0, 2.0], shade(dark, 0.85)),
      quad([1.9, 3.6, 2.5], [1.7, 2.2, 7.5], [2.2, 2.0, 2.0], [1.5, 2.4, -2.5], shade(dark, 0.85)),
      /* cheatline stripe */
      quad([-2.75, 0.6, 9], [-2.85, 0.6, -8], [-2.85, -0.5, -8], [-2.75, -0.5, 9], accent),
      quad([2.85, 0.6, -8], [2.75, 0.6, 9], [2.75, -0.5, 9], [2.85, -0.5, -8], accent)
    ];
    return faces;
  }

  function transformLocal(p, pos, heading, pitch, bank) {
    var x = p[0], y = p[1], z = p[2];
    var cb = Math.cos(bank), sb = Math.sin(bank);
    var x1 = x * cb + y * sb, y1 = -x * sb + y * cb;
    var cp = Math.cos(pitch), sp = Math.sin(pitch);
    var y2 = y1 * cp + z * sp, z2 = -y1 * sp + z * cp;
    var ch = Math.cos(heading), sh = Math.sin(heading);
    return { x: pos.x + x1 * ch + z2 * sh, y: pos.y + y2, z: pos.z - x1 * sh + z2 * ch };
  }

  function drawPlane(ctx, cam, pos, heading, pitch, bank, livery, opts) {
    opts = opts || {};
    if (opts.flame) {
      var flick = 0.85 + 0.3 * Math.sin(opts.time * 47);
      var layers = [
        { len: 30 * flick, w: 3.4, col: BRICK },
        { len: 22 * flick, w: 2.3, col: '#e07b39' },
        { len: 13 * flick, w: 1.3, col: '#f2d38a' }
      ];
      layers.forEach(function (lay) {
        var pts = [
          transformLocal([-lay.w, 0, -14.5], pos, heading, pitch, bank),
          transformLocal([lay.w, 0, -14.5], pos, heading, pitch, bank),
          transformLocal([0, 0, -14.5 - lay.len], pos, heading, pitch, bank)
        ].map(function (p) { return project(cam, p); });
        if (pts.every(Boolean)) poly(ctx, pts, lay.col);
      });
    }
    var faces = planeFaces(livery).map(function (f) {
      var world = f.pts.map(function (p) { return transformLocal(p, pos, heading, pitch, bank); });
      var scr = world.map(function (p) { return project(cam, p); });
      var depth = scr.reduce(function (a, p) { return a + (p ? p.z : 0); }, 0) / scr.length;
      return { scr: scr, col: f.col, depth: depth, ok: scr.every(Boolean) };
    }).filter(function (f) { return f.ok; })
      .sort(function (a, b) { return b.depth - a.depth; });
    faces.forEach(function (f) {
      poly(ctx, f.scr, f.col);
      ctx.strokeStyle = 'rgba(30,36,48,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      f.scr.forEach(function (p, i) { i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
      ctx.closePath(); ctx.stroke();
    });
    /* spinning prop: two flat blades + hub */
    var hub = project(cam, transformLocal([0, 0.2, 17.6], pos, heading, pitch, bank));
    if (hub && opts.prop !== false) {
      var ang = opts.time * 38;
      var tipA = project(cam, transformLocal([Math.cos(ang) * 6.2, 0.2 + Math.sin(ang) * 6.2, 17.6], pos, heading, pitch, bank));
      var tipB = project(cam, transformLocal([-Math.cos(ang) * 6.2, 0.2 - Math.sin(ang) * 6.2, 17.6], pos, heading, pitch, bank));
      if (tipA && tipB) {
        ctx.strokeStyle = 'rgba(30,36,48,0.5)';
        ctx.lineWidth = Math.max(1.5, hub.s * 1.5);
        ctx.beginPath(); ctx.moveTo(tipA.x, tipA.y); ctx.lineTo(tipB.x, tipB.y); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(hub.x, hub.y, Math.max(2, hub.s * 2.2), 0, 6.2832);
      ctx.fillStyle = INK; ctx.fill();
    }
  }

  /* ---------- HUD placards ---------- */
  function placard(ctx, x, y, w, h) {
    ctx.fillStyle = INK;
    ctx.fillRect(x + 6, y + 6, w, h);
    ctx.fillStyle = CREAM;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = BRICK;
    ctx.fillRect(x, y, w, 6);
  }
  function label(ctx, text, x, y, size, color, align, weight) {
    ctx.fillStyle = color || INK;
    ctx.font = (weight || 700) + ' ' + size + 'px Montserrat, sans-serif';
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }
  function bar(ctx, x, y, w, frac, color) {
    ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, 13);
    ctx.fillStyle = color;
    ctx.fillRect(x + 2, y + 2, Math.max(0, (w - 4) * clamp(frac, 0, 1)), 9);
  }

  function drawCompass(ctx, st) {
    var x = 465, y = 22, w = 350, h = 56;
    placard(ctx, x, y, w, h);
    var deg = ((st.heading * 180 / Math.PI) % 360 + 360) % 360;
    ctx.save();
    ctx.beginPath(); ctx.rect(x + 8, y + 10, w - 16, h - 16); ctx.clip();
    for (var d = -60; d <= 60; d += 5) {
      var hd = Math.round((deg + d) / 5) * 5;
      var sx = x + w / 2 + (hd - deg) * 2.6;
      var norm = ((hd % 360) + 360) % 360;
      var major = norm % 45 === 0;
      ctx.strokeStyle = INK; ctx.lineWidth = major ? 2.5 : 1.2;
      ctx.beginPath(); ctx.moveTo(sx, y + h - 12); ctx.lineTo(sx, y + h - (major ? 26 : 19)); ctx.stroke();
      if (major) {
        var card = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[norm];
        label(ctx, card, sx, y + 24, 15, norm === 0 ? BRICK : INK, 'center');
      }
    }
    ctx.restore();
    poly(ctx, [
      { x: x + w / 2 - 9, y: y + 8 }, { x: x + w / 2 + 9, y: y + 8 }, { x: x + w / 2, y: y + 20 }
    ], BRICK);
    ctx.fillStyle = INK; ctx.fillRect(x + w - 74, y + 10, 62, 28);
    label(ctx, String(Math.round(deg)).padStart(3, '0') + '°', x + w - 43, y + 25, 16, CREAM, 'center');
  }

  function drawTape(ctx, x, y, title, value, unit, step, fmt) {
    var w = 78, h = 300;
    placard(ctx, x, y, w, h);
    label(ctx, title, x + w / 2, y + 24, 13, BRICK, 'center');
    ctx.save();
    ctx.beginPath(); ctx.rect(x + 6, y + 40, w - 12, h - 84); ctx.clip();
    var base = Math.round(value / step) * step;
    for (var i = -5; i <= 5; i++) {
      var v = base + i * step;
      if (v < 0) continue;
      var sy = y + h / 2 - (v - value) * (150 / (step * 4));
      ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x + 12, sy); ctx.lineTo(x + 26, sy); ctx.stroke();
      label(ctx, fmt(v), x + w - 10, sy, 14, INK, 'right', 400);
    }
    ctx.restore();
    ctx.fillStyle = INK;
    ctx.fillRect(x + 6, y + h / 2 - 17, w - 12, 34);
    label(ctx, fmt(Math.round(value)), x + w / 2, y + h / 2, 21, CREAM, 'center');
    label(ctx, unit, x + w / 2, y + h - 20, 12, INK, 'center');
  }

  function drawHUD(ctx, st, cam, opts) {
    if (opts.topOnly) {
      drawCompass(ctx, st);
      if (st.bannerT > 0 && st.banner) {
        ctx.font = '700 30px Montserrat, sans-serif';
        var bw0 = ctx.measureText(st.banner).width + 56;
        placard(ctx, W / 2 - bw0 / 2, 96, bw0, 58);
        label(ctx, st.banner, W / 2, 128, 30, INK, 'center');
      }
      return;
    }
    /* score placard */
    placard(ctx, 24, 22, 262, 118);
    label(ctx, 'SCORE', 42, 46, 13, BRICK);
    label(ctx, String(st.score).padStart(6, '0'), 42, 78, 36, INK);
    label(ctx, 'COMBO ×' + st.combo, 196, 46, 15, TEAL, 'right');
    for (var i = 0; i < 12; i++) {
      var cx = 48 + i * 19.5, cy = 118;
      ctx.beginPath(); ctx.arc(cx, cy, 7, 0, 6.2832);
      var res = st.ringResults[i];
      ctx.fillStyle = res === 'perfect' ? BRICK : res === 'pass' ? TEAL :
        res === 'scrape' ? '#e07b39' : res === 'miss' ? '#9a8f7d' :
        i === st.nextRing ? CREAM : '#d8d2bd';
      ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = i === st.nextRing ? 3 : 1.6; ctx.stroke();
    }
    drawCompass(ctx, st);
    /* time / rival / wind placard */
    placard(ctx, 994, 22, 262, 118);
    label(ctx, 'TIME', 1012, 46, 13, BRICK);
    var t = Math.max(0, Math.ceil(st.timeLeft));
    var tStr = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
    label(ctx, tStr, 1238, 72, 38, st.timeLeft < 20 ? BRICK : INK, 'right');
    var diffM = Math.round(st.progress - st.rivalS);
    label(ctx, 'RIVAL ' + (diffM >= 0 ? '+' : '') + diffM + 'm', 1012, 104, 16, diffM >= 0 ? TEAL : BRICK);
    label(ctx, 'WIND ' + (st.wind >= 0 ? '→' : '←') + Math.abs(st.wind).toFixed(0), 1238, 104, 16, INK, 'right');
    /* tapes */
    drawTape(ctx, 24, 252, 'SPEED', st.speed * 1.35, 'KNOTS', 20, function (v) { return String(v); });
    drawTape(ctx, 1178, 252, 'ALTITUDE', Math.max(0, st.pos.y * 11), 'FEET', 200, function (v) { return String(v); });
    /* hull + afterburner */
    placard(ctx, 24, 668, 282, 108);
    label(ctx, 'HULL', 42, 692, 13, BRICK);
    bar(ctx, 122, 685, 166, st.hull / 100, st.hull > 45 ? TEAL : BRICK);
    label(ctx, 'BURNER', 42, 722, 13, BRICK);
    bar(ctx, 122, 715, 166, st.energy / 100, '#e07b39');
    label(ctx, 'THROTTLE', 42, 752, 12, BRICK);
    bar(ctx, 122, 745, 166, st.throttle, INK);
    /* status placard */
    placard(ctx, 974, 668, 282, 108);
    var objective = st.nextRing < 12
      ? 'RING ' + (st.nextRing + 1) + ' OF 12'
      : 'LAND — RUNWAY 18';
    label(ctx, objective, 992, 696, 19, INK);
    label(ctx, st.diff.label + ' · SEED ' + st.seed, 992, 724, 14, TEAL);
    label(ctx, opts.assist ? 'AUTOPILOT ASSIST ON' : (opts.view === 'cockpit' ? 'COCKPIT VIEW' : 'CHASE VIEW'),
      992, 750, 14, opts.assist ? BRICK : INK);
    /* target bracket + tag */
    var target = st.nextRing < 12 ? st.course.rings[st.nextRing]
      : { x: 0, y: 26, z: st.course.final.z - 200 };
    var tp = project(cam, target);
    if (tp && tp.z < 3200) {
      var rr = st.nextRing < 12 ? Math.max(20, st.diff.ringR * tp.s * 1.18) : 34;
      var bx = clamp(tp.x, 90, W - 90), by = clamp(tp.y, 170, H - 170);
      ctx.strokeStyle = BRICK; ctx.lineWidth = 4;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (s) {
        ctx.beginPath();
        ctx.moveTo(bx + s[0] * rr, by + s[1] * rr - s[1] * 20);
        ctx.lineTo(bx + s[0] * rr, by + s[1] * rr);
        ctx.lineTo(bx + s[0] * rr - s[0] * 20, by + s[1] * rr);
        ctx.stroke();
      });
      var dist = Math.round(Math.sqrt(
        Math.pow(target.x - st.pos.x, 2) + Math.pow(target.z - st.pos.z, 2)));
      var tag = (st.nextRing < 12 ? 'RING ' + (st.nextRing + 1) : 'RUNWAY 18') + ' · ' + dist + 'm';
      ctx.font = '700 15px Montserrat, sans-serif';
      var tw = ctx.measureText(tag).width + 26;
      var tx = clamp(bx - tw / 2, 16, W - tw - 16), ty = clamp(by + rr + 14, 150, H - 196);
      ctx.fillStyle = INK; ctx.fillRect(tx + 4, ty + 4, tw, 30);
      ctx.fillStyle = CREAM; ctx.fillRect(tx, ty, tw, 30);
      ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(tx, ty, tw, 30);
      label(ctx, tag, tx + tw / 2, ty + 16, 15, INK, 'center');
    }
    /* event banner */
    if (st.bannerT > 0 && st.banner) {
      ctx.font = '700 30px Montserrat, sans-serif';
      var bw = ctx.measureText(st.banner).width + 56;
      placard(ctx, W / 2 - bw / 2, 138, bw, 58);
      label(ctx, st.banner, W / 2, 170, 30, INK, 'center');
    }
    if (st.stall && Math.sin(opts.time * 10) > -0.2) {
      placard(ctx, W / 2 - 110, 212, 220, 52);
      label(ctx, 'STALL', W / 2, 240, 28, BRICK, 'center');
    }
  }

  function gauge(ctx, x, y, r, title, value, max, unit) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832);
    ctx.fillStyle = CREAM; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.stroke();
    for (var i = 0; i <= 10; i++) {
      var a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      ctx.strokeStyle = INK; ctx.lineWidth = i % 5 === 0 ? 3 : 1.6;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
      ctx.lineTo(x + Math.cos(a) * r * 0.93, y + Math.sin(a) * r * 0.93);
      ctx.stroke();
    }
    var na = Math.PI * 0.75 + clamp(value / max, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = BRICK; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(na) * r * 0.74, y + Math.sin(na) * r * 0.74); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.2832); ctx.fillStyle = INK; ctx.fill();
    label(ctx, title, x, y + r * 0.52, 13, INK, 'center');
    label(ctx, unit, x, y - r * 0.52, 12, TEAL, 'center');
  }

  function drawCockpit(ctx, st, opts) {
    /* canopy pillars */
    ctx.fillStyle = INK;
    poly(ctx, [{ x: 0, y: 0 }, { x: 128, y: 0 }, { x: 300, y: 800 }, { x: 0, y: 800 }], INK);
    poly(ctx, [{ x: W, y: 0 }, { x: W - 128, y: 0 }, { x: W - 300, y: 800 }, { x: W, y: 800 }], INK);
    ctx.fillRect(0, 0, W, 34);
    /* instrument panel */
    ctx.fillStyle = '#232a36';
    ctx.fillRect(190, 566, 900, 234);
    ctx.fillStyle = BRICK;
    ctx.fillRect(190, 566, 900, 7);
    ctx.strokeStyle = INK; ctx.lineWidth = 3;
    ctx.strokeRect(190, 566, 900, 234);
    gauge(ctx, 330, 692, 78, 'SPEED', st.speed * 1.35, 260, 'KT');
    /* attitude ball: flat sky/ground bands, banked */
    var ax = 640, ay = 694, ar = 80;
    ctx.save();
    ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 6.2832); ctx.clip();
    ctx.translate(ax, ay);
    ctx.rotate(-st.bank);
    var pitchOff = clamp(st.pitch, -0.6, 0.6) * 90;
    ctx.fillStyle = '#a8c3cf'; ctx.fillRect(-ar, -ar, ar * 2, ar + pitchOff);
    ctx.fillStyle = '#7fae56'; ctx.fillRect(-ar, pitchOff, ar * 2, ar);
    ctx.fillStyle = CREAM; ctx.fillRect(-ar, pitchOff - 2, ar * 2, 4);
    ctx.restore();
    ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 6.2832);
    ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = BRICK; ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(ax - 46, ay); ctx.lineTo(ax - 14, ay); ctx.lineTo(ax, ay + 12);
    ctx.lineTo(ax + 14, ay); ctx.lineTo(ax + 46, ay); ctx.stroke();
    label(ctx, 'ATTITUDE', ax, ay + ar + 2, 12, CREAM, 'center');
    gauge(ctx, 950, 692, 78, 'ALTITUDE', Math.max(0, st.pos.y * 11), 4000, 'FT');
    /* warning lamps */
    var lamps = [
      ['STALL', st.stall], ['BURNER', st.burner],
      ['GEAR', st.onGround], ['WIND', Math.abs(st.wind) > 4]
    ];
    lamps.forEach(function (lamp, i) {
      var lx = 468 + i * 118, ly = 592;
      ctx.fillStyle = lamp[1] ? BRICK : '#39414f';
      ctx.fillRect(lx - 50, ly - 15, 100, 30);
      ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(lx - 50, ly - 15, 100, 30);
      label(ctx, lamp[0], lx, ly + 1, 14, lamp[1] ? CREAM : '#8b94a3', 'center');
    });
    /* centre sight */
    ctx.strokeStyle = 'rgba(30,36,48,0.8)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(W / 2, H / 2 - 40, 26, 0, 6.2832); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W / 2 - 44, H / 2 - 40); ctx.lineTo(W / 2 - 16, H / 2 - 40);
    ctx.moveTo(W / 2 + 16, H / 2 - 40); ctx.lineTo(W / 2 + 44, H / 2 - 40);
    ctx.stroke();
  }

  function drawRain(ctx, time) {
    ctx.strokeStyle = 'rgba(243,236,220,0.5)';
    ctx.lineWidth = 2;
    var frame = Math.floor(time * 16);
    for (var i = 0; i < 130; i++) {
      var h1 = Math.abs(Math.sin(i * 127.1 + frame * 311.7)) % 1;
      var h2 = Math.abs(Math.sin(i * 269.5 + frame * 183.3)) % 1;
      var x = h1 * (W + 120) - 60, y = h2 * H;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 9, y + 30); ctx.stroke();
    }
  }

  /* ---------- main draw ---------- */
  function draw(ctx, st, opts) {
    opts = opts || {};
    OFFSET_X = opts.offsetX || 0;
    OFFSET_Y = opts.offsetY || 0;
    var time = opts.time || 0;
    var pal = PALETTES[st.diff.id];
    var cam;
    if (opts.camera === 'side') {
      var side = {
        x: st.pos.x + Math.cos(st.heading) * 105 - Math.sin(st.heading) * 26,
        y: st.pos.y + 30,
        z: st.pos.z - Math.sin(st.heading) * 105 - Math.cos(st.heading) * 26
      };
      cam = makeCamera(side, st.heading - Math.PI / 2 + 0.3, -0.08, 0);
    } else if (opts.view === 'cockpit') {
      cam = makeCamera(
        { x: st.pos.x + Math.sin(st.heading) * 4, y: st.pos.y + 4.2, z: st.pos.z + Math.cos(st.heading) * 4 },
        st.heading, st.pitch, st.bank * 0.85);
    } else {
      var back = 54, up = 17;
      cam = makeCamera({
        x: st.pos.x - Math.sin(st.heading) * back,
        y: st.pos.y + up - Math.sin(st.pitch) * back * 0.4,
        z: st.pos.z - Math.cos(st.heading) * back
      }, st.heading, st.pitch * 0.55 - 0.055, st.bank * 0.34);
    }
    drawSky(ctx, cam, pal);
    drawTerrain(ctx, st, cam, pal);
    drawRunway(ctx, st, cam, st.course.start, false);
    drawRunway(ctx, st, cam, st.course.final, true);
    drawCells(ctx, st, cam, time);
    var ringOrder = st.course.rings.slice().sort(function (a, b) {
      return Math.abs(b.z - st.pos.z) - Math.abs(a.z - st.pos.z);
    });
    var activeCenter = null;
    ringOrder.forEach(function (ring) {
      var c = drawRing(ctx, st, cam, ring);
      if (ring.index === st.nextRing) activeCenter = c;
    });
    drawClouds(ctx, st, cam, pal);
    /* rival ace */
    if (st.rivalS > 30) {
      var rp = st.rivalPos;
      var rProj = project(cam, rp);
      if (rProj && rProj.z < 2600) {
        drawPlane(ctx, cam, rp, rp.heading, 0.02, Math.sin(time * 0.9) * 0.3,
          { body: TEAL, accent: CREAM, dark: INK }, { time: time });
      }
    }
    if (opts.view !== 'cockpit') {
      drawPlane(ctx, cam, st.pos, st.heading, st.pitch, st.bank,
        { body: CREAM, accent: BRICK, dark: '#173f4a' },
        { time: time, flame: st.burner, prop: st.speed > 4 || st.throttle > 0.05 });
    }
    if (pal.rain && opts.view !== 'title') drawRain(ctx, time);
    if (opts.view === 'cockpit') drawCockpit(ctx, st, opts);
    if (!opts.hideHud) drawHUD(ctx, st, cam, opts);
    return cam;
  }

  global.Render = { draw: draw, PALETTES: PALETTES, W: W, H: H };
})(typeof window !== 'undefined' ? window : globalThis);
