/* EMBER SKY - Ring Runner: pure simulation, no DOM.
   Classic script (file:// safe). Exposes window.Sim / global Sim. */
(function (global) {
  'use strict';

  var DIFF = {
    cadet: { id: 'cadet', label: 'CADET', sub: 'Morning patrol', ringR: 50, time: 170, mult: 1.0, wind: 2.0, rival: 80 },
    ace:   { id: 'ace',   label: 'ACE',   sub: 'Dusk run',       ringR: 42, time: 152, mult: 1.5, wind: 5.0, rival: 90 },
    storm: { id: 'storm', label: 'STORM', sub: 'Rain front',     ringR: 35, time: 138, mult: 2.2, wind: 7.5, rival: 98 }
  };

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  function dist3(a, b) { var dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }

  /* ---------- course generation (seeded, deterministic) ---------- */
  function buildCourse(seed) {
    var rng = mulberry32(seed);
    var rings = [], cells = [], islands = [], clouds = [];
    var x = 0;
    for (var i = 0; i < 12; i++) {
      var z = 950 + i * 525 + (rng() - 0.5) * 70;
      var swing = (i % 2 === 0 ? 1 : -1) * (82 + rng() * 92);
      if (i >= 9) swing *= (11 - i) / 3;            /* taper onto final approach */
      x = clamp(x * 0.22 + swing, -280, 280);
      if (i === 11) x = 0;
      var y = 118 + rng() * 62;
      if (i >= 9) y = [104, 88, 72][i - 9];
      rings.push({ x: x, y: y, z: z, index: i });
    }
    for (var c = 0; c < 11; c++) {
      var a = rings[c], b = rings[c + 1];
      cells.push({
        x: (a.x + b.x) / 2 + (rng() - 0.5) * 90,
        y: (a.y + b.y) / 2 + (rng() - 0.5) * 36,
        z: (a.z + b.z) / 2, taken: false, index: c
      });
    }
    var endZ = rings[11].z + 1150;
    for (var k = 0; k < 30; k++) {
      islands.push({
        x: (rng() - 0.5) * 5600, z: -900 + rng() * (endZ + 1800),
        r: 520 + rng() * 760, h: 42 + rng() * 104, phase: rng() * 6.28
      });
    }
    for (var n = 0; n < 44; n++) {
      clouds.push({
        x: (rng() - 0.5) * 4200, y: 215 + rng() * 150,
        z: -500 + rng() * (endZ + 900), w: 150 + rng() * 260, seed: rng()
      });
    }
    var start = { x: 0, z: 0, len: 780, wid: 66, name: '09' };
    var finalRwy = { x: 0, z: rings[11].z + 1120, len: 860, wid: 70, name: '18' };
    var controls = [{ x: 0, y: 12, z: -320 }];
    rings.forEach(function (r) { controls.push({ x: r.x, y: r.y, z: r.z }); });
    controls.push({ x: 0, y: 76, z: finalRwy.z - 680 });
    controls.push({ x: 0, y: 10, z: finalRwy.z - 140 });
    /* arc lengths along the control polyline (rival + progress) */
    var cum = [0];
    for (var s = 1; s < controls.length; s++) cum.push(cum[s - 1] + dist3(controls[s], controls[s - 1]));
    /* ring normals from neighbouring controls */
    rings.forEach(function (r, i2) {
      var p = controls[i2], q = controls[i2 + 2];
      var dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z;
      var m = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      r.nx = dx / m; r.ny = dy / m; r.nz = dz / m;
    });
    return {
      seed: seed, rings: rings, cells: cells, islands: islands, clouds: clouds,
      start: start, final: finalRwy, controls: controls, cum: cum,
      totalLen: cum[cum.length - 1], endZ: endZ
    };
  }

  function courseXAt(course, z) {
    var cs = course.controls;
    if (z <= cs[0].z) return cs[0].x;
    for (var i = 1; i < cs.length; i++) {
      if (z <= cs[i].z) {
        var t = (z - cs[i - 1].z) / Math.max(1, cs[i].z - cs[i - 1].z);
        return lerp(cs[i - 1].x, cs[i].x, clamp(t, 0, 1));
      }
    }
    return cs[cs.length - 1].x;
  }

  function hash2(x, z) {
    var h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return h - Math.floor(h);
  }
  function valueNoise(x, z) {
    var xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
    var u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
    return lerp(lerp(hash2(xi, zi), hash2(xi + 1, zi), u),
                lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u), v);
  }

  function runwayPad(course, x, z) {
    var pads = [course.start, course.final];
    for (var i = 0; i < pads.length; i++) {
      var p = pads[i];
      if (Math.abs(x - p.x) < p.wid * 1.9 && Math.abs(z - p.z) < p.len * 0.72) return true;
    }
    return false;
  }

  function terrainHeight(course, x, z) {
    var h = 0;
    for (var i = 0; i < course.islands.length; i++) {
      var isl = course.islands[i];
      var dx = x - isl.x, dz = z - isl.z;
      var d2 = (dx * dx + dz * dz) / (isl.r * isl.r);
      if (d2 < 4) {
        var bump = isl.h * Math.exp(-d2 * 1.65) *
          (0.72 + 0.5 * valueNoise(x * 0.004 + isl.phase, z * 0.004));
        if (bump > h) h = bump;
      }
    }
    h += valueNoise(x * 0.011, z * 0.011) * 7 * smoothstep(4, 40, h);
    /* keep the course corridor low so the slalom reads over water/low land */
    if (z > -700 && z < course.endZ + 700) {
      var off = Math.abs(x - courseXAt(course, z));
      h *= 0.06 + 0.94 * smoothstep(150, 560, off);
    }
    if (runwayPad(course, x, z)) h = Math.min(h, 6);
    return h < 1.6 ? 0 : h;
  }

  function onRunway(course, pos, which) {
    var p = which === 'final' ? course.final : course.start;
    return Math.abs(pos.x - p.x) <= p.wid / 2 && Math.abs(pos.z - p.z) <= p.len / 2;
  }

  function progressAt(course, pos) {
    var best = 0, bestD = 1e18;
    for (var i = 1; i < course.controls.length; i++) {
      var a = course.controls[i - 1], b = course.controls[i];
      var abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
      var t = clamp(((pos.x - a.x) * abx + (pos.y - a.y) * aby + (pos.z - a.z) * abz) /
        Math.max(1, abx * abx + aby * aby + abz * abz), 0, 1);
      var px = a.x + abx * t, py = a.y + aby * t, pz = a.z + abz * t;
      var d = (pos.x - px) * (pos.x - px) + (pos.y - py) * (pos.y - py) + (pos.z - pz) * (pos.z - pz);
      if (d < bestD) { bestD = d; best = course.cum[i - 1] + (course.cum[i] - course.cum[i - 1]) * t; }
    }
    return best;
  }
  function pointAt(course, s) {
    s = clamp(s, 0, course.totalLen);
    var i = 1;
    while (i < course.cum.length - 1 && course.cum[i] < s) i++;
    var a = course.controls[i - 1], b = course.controls[i];
    var t = (s - course.cum[i - 1]) / Math.max(1, course.cum[i] - course.cum[i - 1]);
    return {
      x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t),
      heading: Math.atan2(b.x - a.x, b.z - a.z)
    };
  }

  /* ---------- state ---------- */
  function create(diffId, seed) {
    var diff = DIFF[diffId] || DIFF.cadet;
    var course = buildCourse(seed == null ? 20261219 : seed);
    return {
      diff: diff, course: course, seed: course.seed,
      status: 'flying',           /* flying | landed | crashed | timeout */
      pos: { x: 0, y: 9, z: -280 }, prev: { x: 0, y: 9, z: -280 },
      heading: 0, pitch: 0, bank: 0, speed: 0, throttle: 0,
      burner: false, energy: 100, hull: 100, onGround: true, airborne: false,
      timeLeft: diff.time, elapsed: 0, score: 0, combo: 0, bestCombo: 0,
      nextRing: 0, ringResults: [], perfects: 0, passed: 0, cellsGot: 0,
      wind: 0, stall: false, assistUsed: false, landingQuality: 0,
      rivalS: 0, rivalPos: pointAt(course, 0), progress: 0, grade: null,
      events: [], banner: '', bannerT: 0, touchdownSink: 0
    };
  }

  function emit(st, type, text, points) {
    st.events.push({ type: type, text: text, points: points || 0 });
    if (text) { st.banner = text; st.bannerT = 2.2; }
  }

  function computeGrade(st) {
    var pts = 0;
    pts += (st.passed / 12) * 44;
    pts += (st.perfects / 12) * 18;
    pts += clamp(st.hull, 0, 100) * 0.14;
    pts += st.landingQuality * 16;
    pts += clamp(st.timeLeft / st.diff.time, 0, 1) * 8;
    var g;
    if (pts >= 76 && st.passed === 12 && st.hull >= 70 && st.landingQuality >= 0.7 && !st.assistUsed) g = 'S';
    else if (pts >= 70) g = 'A';
    else if (pts >= 55) g = 'B';
    else if (pts >= 38) g = 'C';
    else g = 'D';
    if (st.assistUsed && g === 'S') g = 'A';       /* assist can never take S */
    if (st.status !== 'landed' && (g === 'S' || g === 'A')) g = 'B';
    st.gradePoints = Math.round(pts);
    return g;
  }

  /* ---------- physics step ---------- */
  function stepOnce(st, input, dt) {
    var diff = st.diff, course = st.course;
    st.elapsed += dt;
    if (st.bannerT > 0) st.bannerT -= dt;
    if (input.throttleSet != null) st.throttle = clamp(input.throttleSet, 0, 1);
    else st.throttle = clamp(st.throttle + (input.throttleDelta || 0) * dt * 0.75, 0, 1);

    st.burner = !!(input.burner && st.energy > 0.5 && !st.onGround);
    if (st.burner) st.energy = Math.max(0, st.energy - 15 * dt);
    else st.energy = Math.min(100, st.energy + 3 * dt);

    var targetSpeed = 30 + st.throttle * 88 + (st.burner ? 44 : 0);
    var spool = st.burner ? 0.6 : 0.38;
    st.speed += (targetSpeed - st.speed) * Math.min(1, spool * dt * 2.2);
    st.speed -= Math.sin(st.pitch) * 20 * dt;
    st.speed = clamp(st.speed, 0, 185);

    /* wind gust: two detuned sines, stronger on harder difficulties */
    var ph = (st.seed % 97) * 0.37;
    st.wind = diff.wind * (Math.sin(st.elapsed * 0.63 + ph) + 0.55 * Math.sin(st.elapsed * 1.71 + ph * 2)) / 1.55;

    var steerX = clamp(input.steerX || 0, -1, 1);
    var steerY = clamp(input.steerY || 0, -1, 1);
    var bankTarget = st.onGround ? steerX * 0.12 : steerX * 1.16;
    st.bank += (bankTarget - st.bank) * Math.min(1, dt * 4.2);
    var pitchTarget = steerY * 0.5;
    if (st.onGround && st.speed < 52) pitchTarget = Math.min(pitchTarget, 0);
    st.pitch += (pitchTarget - st.pitch) * Math.min(1, dt * 3.8);
    st.pitch = clamp(st.pitch, -0.62, 0.58);

    if (st.onGround) st.heading += steerX * dt * 0.3 * clamp(st.speed / 60, 0, 1);
    else st.heading += Math.sin(st.bank) * dt * 1.68 * (62 / Math.max(44, st.speed));
    st.heading = wrapAngle(st.heading);

    st.stall = !st.onGround && st.speed < 45;
    if (st.stall) st.pitch -= dt * 0.35;           /* nose drops in the stall */

    st.prev = { x: st.pos.x, y: st.pos.y, z: st.pos.z };
    var horiz = Math.cos(st.pitch) * st.speed;
    var vy = Math.sin(st.pitch) * st.speed;
    if (!st.onGround && st.speed < 58) vy -= (58 - st.speed) * 0.22;
    if (st.stall) vy -= (45 - st.speed) * 0.5;
    st.vy = vy;
    st.pos.x += Math.sin(st.heading) * horiz * dt + (st.onGround ? 0 : st.wind * dt);
    st.pos.z += Math.cos(st.heading) * horiz * dt;
    if (!st.onGround) st.pos.y += vy * dt;
    st.pos.y = Math.min(st.pos.y, 420);

    var groundH = terrainHeight(course, st.pos.x, st.pos.z);

    if (st.onGround) {
      st.pos.y = groundH + 3;
      var onStrip = onRunway(course, st.pos, 'start') || onRunway(course, st.pos, 'final');
      if (st.pitch > 0.07 && st.speed > 54) {
        st.onGround = false;
        if (!st.airborne) { st.airborne = true; emit(st, 'takeoff', 'AIRBORNE'); }
      } else if (!onStrip && groundH < 2 && st.speed > 30) {
        st.onGround = false;                        /* rolled off into the air/sea */
      } else if (!onStrip && st.speed > 26 && groundH > 14) {
        return crash(st, 'RAN OFF THE STRIP');
      }
    } else if (st.pos.y <= groundH + 3) {
      return touchdown(st, groundH);
    }

    /* ring crossing */
    if (st.nextRing < 12 && !st.onGround) {
      var ring = course.rings[st.nextRing];
      var dPrev = (st.prev.x - ring.x) * ring.nx + (st.prev.y - ring.y) * ring.ny + (st.prev.z - ring.z) * ring.nz;
      var dNow = (st.pos.x - ring.x) * ring.nx + (st.pos.y - ring.y) * ring.ny + (st.pos.z - ring.z) * ring.nz;
      if (dPrev < 0 && dNow >= 0) scoreRing(st, ring);
    }
    /* energy cells */
    for (var i = 0; i < course.cells.length; i++) {
      var cell = course.cells[i];
      if (!cell.taken && dist3(st.pos, cell) < 32) {
        cell.taken = true; st.cellsGot++;
        st.energy = Math.min(100, st.energy + 38);
        var cp = Math.round(150 * diff.mult);
        st.score += cp;
        emit(st, 'cell', 'ENERGY CELL +' + cp, cp);
      }
    }

    /* rival ace on a fixed pace along the course */
    if (st.elapsed > 2.5) st.rivalS += diff.rival * (1 + 0.035 * Math.sin(st.elapsed * 0.4)) * dt;
    st.rivalPos = pointAt(course, st.rivalS);
    st.progress = progressAt(course, st.pos);

    if (st.airborne && st.status === 'flying') {
      st.timeLeft -= dt;
      if (st.timeLeft <= 0) {
        st.timeLeft = 0; st.status = 'timeout';
        st.grade = computeGrade(st);
        emit(st, 'timeout', 'TIME EXPIRED');
      }
    }
  }

  function scoreRing(st, ring) {
    var dx = st.pos.x - ring.x, dy = st.pos.y - ring.y, dz = st.pos.z - ring.z;
    var along = dx * ring.nx + dy * ring.ny + dz * ring.nz;
    var rx = dx - along * ring.nx, ry = dy - along * ring.ny, rz = dz - along * ring.nz;
    var radial = Math.sqrt(rx * rx + ry * ry + rz * rz);
    var R = st.diff.ringR, kind, base;
    if (radial <= R * 0.52) { kind = 'perfect'; base = 1000; }
    else if (radial <= R) { kind = 'pass'; base = 620; }
    else if (radial <= R * 1.2) { kind = 'scrape'; base = 260; }
    else { kind = 'miss'; base = 0; }
    st.ringResults[ring.index] = kind;
    st.nextRing++;
    if (kind === 'perfect' || kind === 'pass') {
      st.combo++; st.bestCombo = Math.max(st.bestCombo, st.combo);
      st.passed++; if (kind === 'perfect') st.perfects++;
    } else if (kind === 'scrape') {
      st.combo = 0; st.passed++; st.hull = Math.max(0, st.hull - 7);
    } else st.combo = 0;
    var pts = Math.round(base * (1 + Math.min(st.combo, 10) * 0.08) * st.diff.mult);
    st.score += pts;
    var label = { perfect: 'PERFECT', pass: 'RING ' + (ring.index + 1) + ' CLEAR', scrape: 'RIM SCRAPE', miss: 'RING MISSED' }[kind];
    emit(st, kind, label + (pts ? ' +' + pts : ''), pts);
    if (st.hull <= 0) crash(st, 'HULL GONE');
  }

  function touchdown(st, groundH) {
    var sink = -(st.vy || 0);
    st.touchdownSink = sink;
    var headErr = Math.abs(wrapAngle(st.heading));
    var gentle = sink < 17 && st.speed < 112 && Math.abs(st.bank) < 0.5 && headErr < 0.4;
    if (onRunway(st.course, st.pos, 'final') && gentle) {
      st.pos.y = groundH + 3; st.onGround = true; st.status = 'landed';
      var center = 1 - clamp(Math.abs(st.pos.x - st.course.final.x) / (st.course.final.wid / 2), 0, 1);
      st.landingQuality = clamp(
        0.45 * (1 - clamp(sink / 17, 0, 1)) +
        0.3 * (1 - clamp(Math.abs(st.speed - 64) / 48, 0, 1)) +
        0.25 * center, 0, 1);
      var bonus = Math.round(st.timeLeft * 10 * st.diff.mult);
      st.score += bonus;
      st.grade = computeGrade(st);
      emit(st, 'landed', 'TOUCHDOWN — RUNWAY 18', bonus);
    } else if (onRunway(st.course, st.pos, 'start') && gentle) {
      st.pos.y = groundH + 3; st.onGround = true; st.pitch = 0;
      emit(st, 'touchgo', 'TOUCH AND GO');
    } else {
      crash(st, groundH < 2 ? 'DITCHED IN THE SEA' : 'TERRAIN STRIKE');
    }
  }
  function crash(st, why) {
    if (st.status !== 'flying') return;
    st.status = 'crashed'; st.hull = 0; st.crashWhy = why;
    st.grade = computeGrade(st);
    emit(st, 'crash', why);
  }

  function step(st, input, dt) {
    if (st.status !== 'flying') {
      /* rollout / wreck settle: bleed speed, keep banner clock honest */
      st.speed = Math.max(0, st.speed - dt * 26);
      if (st.bannerT > 0) st.bannerT -= dt;
      st.pos.x += Math.sin(st.heading) * st.speed * dt;
      st.pos.z += Math.cos(st.heading) * st.speed * dt;
      var g = terrainHeight(st.course, st.pos.x, st.pos.z);
      st.pos.y = Math.max(g + 3, st.pos.y - dt * 8);
      st.pitch *= (1 - Math.min(1, dt * 2));
      st.bank *= (1 - Math.min(1, dt * 2));
      return st;
    }
    var n = Math.max(1, Math.ceil(dt / (1 / 60)));
    var h = dt / n;
    for (var i = 0; i < n && st.status === 'flying'; i++) stepOnce(st, input || {}, h);
    return st;
  }

  /* ---------- autopilot (clean demo/test pilot + sloppy assist) ---------- */
  function autopilot(st, mode) {
    var assist = mode === 'assist';
    var course = st.course;
    var input = { steerX: 0, steerY: 0, throttleSet: 1, burner: false };
    if (st.onGround) {
      input.steerX = clamp(-st.pos.x * 0.04, -0.6, 0.6);
      input.steerY = st.speed > 56 ? 0.62 : 0;
      input.throttleSet = st.status === 'landed' ? 0 : 1;
      return input;
    }
    var cruise = { cadet: 108, ace: 97, storm: 87 }[st.diff.id];
    var target, targetSpeed = assist ? cruise - 6 : cruise, finalPhase = false;
    if (st.nextRing < 12) {
      var ring = course.rings[st.nextRing];
      var off = assist ? st.diff.ringR * 0.58 : 0;
      target = {
        x: ring.x + Math.sin(ring.index * 2.3) * off,
        y: ring.y + (assist ? Math.cos(ring.index * 1.7) * off * 0.5 : 0),
        z: ring.z
      };
      /* aim a touch beyond the gate so the line runs through its centre */
      if (!assist) target = { x: ring.x + ring.nx * 95, y: ring.y + ring.ny * 95, z: ring.z + ring.nz * 95 };
    } else {
      var f = course.final;
      var approach = { x: 0, y: 80, z: f.z - 700 };
      if (st.pos.z < approach.z - 60) { target = approach; targetSpeed = 84; }
      else {
        finalPhase = true;
        target = { x: assist ? 15 : 0, y: 9, z: f.z + 280 };
        targetSpeed = assist ? 78 : 68;
      }
    }
    var dx = target.x - st.pos.x, dz = target.z - st.pos.z;
    var desiredHeading = Math.atan2(dx, dz) - st.wind / Math.max(60, st.speed);
    var err = wrapAngle(desiredHeading - st.heading);
    input.steerX = clamp(err * 3.6 - st.bank * 0.45, -1, 1);
    var dist = Math.max(60, Math.sqrt(dx * dx + dz * dz));
    var desiredClimb = clamp((target.y - st.pos.y) * 0.5, -22, 22);
    if (finalPhase) {
      /* glide slope to the touchdown point, then a committed flare */
      var glideY = 9 + Math.max(0, (course.final.z - 170) - st.pos.z) * 0.085;
      desiredClimb = clamp((glideY - st.pos.y) * 0.55, -13, 6);
      if (st.pos.y < 15) desiredClimb = -3.6;
      if (st.pos.z > course.final.z - 170) desiredClimb = -5.5;
    }
    var desiredPitch = Math.asin(clamp(desiredClimb / Math.max(50, st.speed), -0.5, 0.5));
    input.steerY = clamp(desiredPitch / 0.5, -1, 1);
    if (finalPhase && st.pos.y < 15) targetSpeed = 60;
    input.throttleSet = clamp((targetSpeed - 30) / 88, 0, 1);
    if (finalPhase && st.pos.y < 13) input.throttleSet = 0.3;
    input.burner = !assist && !finalPhase && Math.abs(err) < 0.22 &&
      st.speed < targetSpeed - 6 && st.energy > 26 && dist > 320;
    return input;
  }

  global.Sim = {
    DIFF: DIFF, create: create, step: step, autopilot: autopilot,
    terrainHeight: terrainHeight, courseXAt: courseXAt, onRunway: onRunway,
    pointAt: pointAt, progressAt: progressAt, mulberry32: mulberry32,
    clamp: clamp, lerp: lerp, wrapAngle: wrapAngle
  };
})(typeof window !== 'undefined' ? window : globalThis);
