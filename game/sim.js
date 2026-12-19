const Sim = (() => {
// EMBER SKY — Ring Runner: pure flight simulation (no DOM, no rendering).
// Classic script (not an ES module) so index.html also runs from file://.
// The browser app and the Node unit tests both drive this module, so the
// rules that are tested are exactly the rules that are played.
//
// World axes: x = east, y = up, z = north (the course runs toward +z).
// Heading yaw 0 faces +z; positive yaw turns right, toward +x.
// Units are metres and seconds; the HUD converts speed to knots.

const DIFFICULTIES = {
  cadet: { label: 'CADET', ringRadius: 50, time: 170, wind: 0.25, rivalSpeed: 62, scoreMul: 1 },
  ace:   { label: 'ACE',   ringRadius: 42, time: 152, wind: 0.6,  rivalSpeed: 74, scoreMul: 1.5 },
  storm: { label: 'STORM', ringRadius: 35, time: 138, wind: 1.15, rivalSpeed: 84, scoreMul: 2.2 },
};

const RING_COUNT = 12;
const RUNWAY_START = { x: 0, z0: -160, z1: 760, width: 46 };
const RUNWAY_END = { x: 0, z0: 10150, z1: 11050, width: 52 };

// Deterministic RNG (mulberry32): the same seed always builds the same course.
function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- course ---

// Islands are gaussian hills scattered either side of the course corridor,
// plus a few big peaks far out. The corridor itself stays low so the rings
// read against water and shore, and both runways sit on flattened ground.
function buildWorld(seed) {
  const rng = makeRng(seed);
  const islands = [];
  for (let i = 0; i < 46; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    islands.push({
      x: side * (260 + rng() * 1500),
      z: -600 + rng() * 12400,
      r: 300 + rng() * 650,
      h: 40 + rng() * 150,
      hue: rng(),
    });
  }
  for (let i = 0; i < 10; i++) { // distant volcanoes for the horizon
    const side = i % 2 === 0 ? -1 : 1;
    islands.push({
      x: side * (1900 + rng() * 1600),
      z: -400 + rng() * 12000,
      r: 800 + rng() * 700,
      h: 380 + rng() * 320,
      hue: rng(),
    });
  }
  // Low islets inside the corridor, never tall enough to block a ring line.
  for (let i = 0; i < 16; i++) {
    islands.push({
      x: (rng() - 0.5) * 900,
      z: 400 + rng() * 9600,
      r: 180 + rng() * 260,
      h: 10 + rng() * 26,
      hue: rng(),
    });
  }
  return { seed, islands };
}

function terrainHeight(world, x, z) {
  let h = -15; // open water
  for (const isl of world.islands) {
    const dx = x - isl.x, dz = z - isl.z;
    const d2 = dx * dx + dz * dz;
    const r2 = isl.r * isl.r;
    if (d2 > r2 * 4) continue;
    h += isl.h * Math.exp(-d2 / (r2 * 0.55));
  }
  // Carve a flyable valley along the course corridor (|x| < ~520): hills
  // are scaled right down there so no island tail blocks a ring line,
  // while full-height mountains still crowd both sides of the course.
  if (h > 1) {
    const ax = Math.abs(x);
    const f = clamp((ax - 520) / 730, 0, 1);
    const smooth = f * f * (3 - 2 * f);
    h = 1 + (h - 1) * (0.07 + 0.93 * smooth);
  }
  // Flatten both runway pads and their approach fans.
  for (const rw of [RUNWAY_START, RUNWAY_END]) {
    const dz = z < rw.z0 ? rw.z0 - z : z > rw.z1 ? z - rw.z1 : 0;
    const dx = Math.max(0, Math.abs(x - rw.x) - rw.width);
    const d = Math.hypot(dx, dz);
    if (d < 420) h = lerp(2, h, clamp(d / 420, 0, 1) ** 1.5);
  }
  return h;
}

// Twelve rings on a seeded slalom that straightens out for the landing.
function buildCourse(seed, difficultyKey) {
  const diff = DIFFICULTIES[difficultyKey];
  const rng = makeRng(seed ^ 0x9e3779b9);
  const rings = [];
  let x = 0, y = 150;
  for (let i = 0; i < RING_COUNT; i++) {
    const t = i / (RING_COUNT - 1);
    const sway = Math.sin(t * Math.PI * 2.6 + rng() * 0.7) * 330 * (1 - t * 0.75);
    x = clamp(lerp(x, sway, 0.75), -420, 420);
    y = clamp(y + (rng() - 0.46) * 130, 78, 300);
    if (i === RING_COUNT - 1) { x = 0; y = 120; } // final ring lines up the runway
    rings.push({
      i, x, y, z: 1250 + i * 680, r: diff.ringRadius,
      state: 'pending', // pending | active | passed | missed | scraped
    });
  }
  // Energy cells float between rings, off the direct line: a risk/reward detour.
  const cells = [];
  for (let i = 0; i < RING_COUNT - 1; i++) {
    const a = rings[i], b = rings[i + 1];
    cells.push({
      x: (a.x + b.x) / 2 + (rng() - 0.5) * 190,
      y: (a.y + b.y) / 2 + (rng() - 0.5) * 90,
      z: (a.z + b.z) / 2,
      taken: false,
    });
  }
  return { rings, cells };
}

// ----------------------------------------------------------------- state ---

function newGame(seed, difficultyKey) {
  const diff = DIFFICULTIES[difficultyKey];
  const world = buildWorld(seed);
  const course = buildCourse(seed, difficultyKey);
  course.rings[0].state = 'active';
  return {
    seed, difficultyKey, diff, world,
    rings: course.rings, cells: course.cells,
    phase: 'takeoff', // takeoff | course | landing | done | crashed
    pos: { x: 0, y: 4, z: -60 },
    yaw: 0, pitch: 0, roll: 0,
    speed: 0, throttle: 0, boost: false,
    airborne: false, stall: false,
    hull: 100, score: 0, combo: 0, bestCombo: 0,
    ringsPassed: 0, perfects: 0, cellsTaken: 0, scrapes: 0,
    activeRing: 0,
    timeLeft: diff.time, elapsed: 0,
    wind: 0, // current lateral gust, -1..1
    rival: { z: -60, rings: 0, finishedAt: null },
    message: '', messageT: 0,
    events: [], // drained by the app each frame: ring/perfect/miss/cell/crash...
    result: null,
  };
}

function headingVector(yaw, pitch) {
  const cp = Math.cos(pitch);
  return { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp };
}

function say(state, text) {
  state.message = text;
  state.messageT = 2.4;
}

// ------------------------------------------------------------------ step ---

// input: { roll: -1..1, pitch: -1..1 (positive = climb), throttle: -1..1,
//          boost: boolean }
function step(state, input, dt) {
  if (state.phase === 'done' || state.phase === 'crashed') return state;
  dt = Math.min(dt, 0.05);
  state.elapsed += dt;
  state.messageT = Math.max(0, state.messageT - dt);

  const diff = state.diff;
  // Wind gusts: layered sines, deterministic in elapsed time.
  state.wind = diff.wind * (Math.sin(state.elapsed * 0.37) * 0.6
    + Math.sin(state.elapsed * 1.13 + 1.7) * 0.4);

  // Throttle and speed. Afterburner adds thrust but drinks the clock bonus.
  state.throttle = clamp(state.throttle + input.throttle * dt * 0.55, 0, 1);
  state.boost = !!input.boost && state.throttle > 0.55;
  const targetSpeed = 24 + state.throttle * 78 + (state.boost ? 38 : 0);
  const accel = state.boost ? 26 : 15;
  state.speed += clamp(targetSpeed - state.speed, -accel * dt, accel * dt);
  state.speed -= Math.sin(state.pitch) * 13 * dt; // climbing bleeds speed
  state.speed = clamp(state.speed, 0, 150);

  const prev = { ...state.pos };

  if (!state.airborne) {
    // Ground roll: steer gently, lift off with speed + climb input.
    state.yaw += input.roll * dt * 0.12 * clamp(state.speed / 40, 0, 1);
    state.roll = lerp(state.roll, input.roll * 0.08, dt * 6);
    state.pitch = 0;
    const dir = headingVector(state.yaw, 0);
    state.pos.x += dir.x * state.speed * dt;
    state.pos.z += dir.z * state.speed * dt;
    state.pos.y = terrainHeight(state.world, state.pos.x, state.pos.z) + 3;
    if (state.speed > 44 && input.pitch > 0.25) {
      state.airborne = true;
      state.pitch = 0.16;
      state.phase = state.activeRing < RING_COUNT ? 'course' : 'landing';
      state.events.push({ type: 'liftoff' });
      say(state, 'AIRBORNE — CHASE THE RINGS');
    } else if (state.pos.z > RUNWAY_START.z1 + 260 && state.speed > 30) {
      crash(state, 'RAN OUT OF RUNWAY');
    }
  } else {
    // Flight: roll banks into a turn, pitch is direct with gentle auto-level.
    const targetRoll = input.roll * 1.18;
    state.roll = lerp(state.roll, targetRoll, 1 - Math.exp(-dt * 4.2));
    const turnRate = Math.sin(state.roll) * clamp(state.speed / 95, 0.35, 1.25) * 0.62;
    state.yaw += turnRate * dt;

    state.stall = state.speed < 36;
    if (state.stall) {
      state.pitch = lerp(state.pitch, -0.42, dt * 1.6); // nose drops
      if (state.messageT <= 0) say(state, 'STALL — NOSE DOWN, ADD POWER');
    } else {
      state.pitch = clamp(state.pitch + input.pitch * dt * 0.85, -0.62, 0.68);
      if (Math.abs(input.pitch) < 0.05) state.pitch = lerp(state.pitch, 0, dt * 0.35);
    }

    const dir = headingVector(state.yaw, state.pitch);
    state.pos.x += (dir.x * state.speed + state.wind * 7) * dt;
    state.pos.y += dir.y * state.speed * dt;
    state.pos.z += dir.z * state.speed * dt;
    state.pos.y = Math.min(state.pos.y, 640); // soft ceiling

    checkRing(state, prev);
    checkCells(state);
    checkGround(state, input);
  }

  // Rival ace flies the course at a fixed pace; beat them for a bonus.
  if (state.rival.finishedAt === null) {
    state.rival.z += diff.rivalSpeed * dt * (state.elapsed < 6 ? state.elapsed / 6 : 1);
    state.rival.rings = state.rings.filter((r) => state.rival.z > r.z).length;
    if (state.rival.z > RUNWAY_END.z0) state.rival.finishedAt = state.elapsed;
  }

  // Clock runs once airborne (the ground roll is free).
  if (state.airborne) {
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      if (state.phase === 'landing') finish(state, false, 'OUT OF TIME ON FINAL');
      else crash(state, 'OUT OF TIME');
    }
  }
  return state;
}

function checkRing(state, prev) {
  const ring = state.rings[state.activeRing];
  if (!ring) return;
  // Ring plane is z = ring.z; detect the crossing between frames.
  if (prev.z < ring.z && state.pos.z >= ring.z) {
    const t = (ring.z - prev.z) / Math.max(1e-6, state.pos.z - prev.z);
    const cx = lerp(prev.x, state.pos.x, t);
    const cy = lerp(prev.y, state.pos.y, t);
    const dist = Math.hypot(cx - ring.x, cy - ring.y);
    if (dist <= ring.r) {
      const perfect = dist <= ring.r * 0.36;
      ring.state = 'passed';
      state.ringsPassed++;
      state.combo++;
      state.bestCombo = Math.max(state.bestCombo, state.combo);
      const points = Math.round((1000 + (state.combo - 1) * 150 + (perfect ? 600 : 0)) * state.diff.scoreMul);
      state.score += points;
      state.timeLeft += perfect ? 5 : 3.5;
      if (perfect) state.perfects++;
      state.events.push({ type: perfect ? 'perfect' : 'ring', points, ring: ring.i });
      say(state, perfect ? `PERFECT LINE +${points}` : `RING ${ring.i + 1} CLEAR +${points}`);
      advanceRing(state);
    } else if (dist <= ring.r + 11) {
      ring.state = 'scraped';
      state.scrapes++;
      state.combo = 0;
      state.hull -= 14;
      state.events.push({ type: 'scrape', ring: ring.i });
      say(state, 'RIM STRIKE — HULL DAMAGE');
      if (state.hull <= 0) crash(state, 'AIRFRAME GAVE UP');
      else advanceRing(state);
    } else {
      ring.state = 'missed';
      state.combo = 0;
      state.timeLeft = Math.max(0, state.timeLeft - 4);
      state.events.push({ type: 'miss', ring: ring.i });
      say(state, `RING ${ring.i + 1} MISSED — −4s`);
      advanceRing(state);
    }
  }
}

function advanceRing(state) {
  state.activeRing++;
  if (state.activeRing < RING_COUNT) {
    state.rings[state.activeRing].state = 'active';
  } else if (state.phase === 'course') {
    state.phase = 'landing';
    say(state, 'COURSE CLEAR — LAND ON RUNWAY 18');
    state.events.push({ type: 'final' });
  }
}

function checkCells(state) {
  for (const cell of state.cells) {
    if (cell.taken) continue;
    const d = Math.hypot(state.pos.x - cell.x, state.pos.y - cell.y, state.pos.z - cell.z);
    if (d < 30) {
      cell.taken = true;
      state.cellsTaken++;
      const points = Math.round(300 * state.diff.scoreMul);
      state.score += points;
      state.timeLeft += 2;
      state.events.push({ type: 'cell', points });
      say(state, `ENERGY CELL +${points} · +2s`);
    }
  }
}

function onRunway(state, rw) {
  return Math.abs(state.pos.x - rw.x) <= rw.width
    && state.pos.z >= rw.z0 && state.pos.z <= rw.z1;
}

function checkGround(state, input) {
  const ground = terrainHeight(state.world, state.pos.x, state.pos.z);
  const clearance = state.pos.y - ground;
  if (clearance > 3) return;
  const gentle = state.speed < 78 && Math.abs(state.pitch) < 0.2 && Math.abs(state.roll) < 0.35;
  if (state.phase === 'landing' && onRunway(state, RUNWAY_END) && gentle) {
    state.pos.y = ground + 3;
    state.airborne = false;
    finish(state, true, 'TOUCHDOWN');
  } else if (onRunway(state, RUNWAY_START) && gentle && state.phase === 'course') {
    // A gentle touch back on the home strip is a bounce, not a crash.
    state.pos.y = ground + 3;
    state.airborne = false;
    state.hull -= 8;
    say(state, 'HARD BOUNCE — THROTTLE UP AND CLIMB');
    if (state.hull <= 0) crash(state, 'AIRFRAME GAVE UP');
  } else {
    crash(state, ground < 0 ? 'DITCHED IN THE SEA' : 'TERRAIN IMPACT');
  }
}

function crash(state, reason) {
  if (state.phase === 'done' || state.phase === 'crashed') return;
  state.phase = 'crashed';
  state.result = grade(state, false, reason);
  state.events.push({ type: 'crash', reason });
}

function finish(state, landed, reason) {
  if (state.phase === 'done' || state.phase === 'crashed') return;
  state.phase = 'done';
  if (landed) {
    const timeBonus = Math.round(state.timeLeft * 40 * state.diff.scoreMul);
    const hullBonus = Math.round(state.hull * 12 * state.diff.scoreMul);
    const beatRival = state.rival.finishedAt === null || state.elapsed < state.rival.finishedAt;
    const rivalBonus = beatRival ? Math.round(2500 * state.diff.scoreMul) : 0;
    state.score += timeBonus + hullBonus + rivalBonus;
    state.events.push({ type: 'landed', timeBonus, hullBonus, rivalBonus, beatRival });
  }
  state.result = grade(state, landed, reason);
}

function grade(state, landed, reason) {
  const maxScore = RING_COUNT * 3600 * state.diff.scoreMul;
  const ratio = state.score / maxScore;
  let letter = 'D';
  if (landed && ratio > 0.78) letter = 'S';
  else if (landed && ratio > 0.6) letter = 'A';
  else if (ratio > 0.45) letter = 'B';
  else if (ratio > 0.28) letter = 'C';
  return {
    landed, reason, letter,
    score: state.score,
    ringsPassed: state.ringsPassed, perfects: state.perfects,
    cellsTaken: state.cellsTaken, bestCombo: state.bestCombo,
    hull: Math.max(0, Math.round(state.hull)),
    elapsed: state.elapsed,
    beatRival: state.rival.finishedAt === null || state.elapsed < state.rival.finishedAt,
  };
}

// Autopilot: steer toward the active ring (or the runway on final). Powers
// the title-screen attract mode and the in-game AUTO assist (D key).
// sloppy=true is the in-game assist: it wobbles, never boosts, and flies
// well enough to finish but not well enough to steal an S grade.
function autopilotInput(state, sloppy = false) {
  const landing = state.activeRing >= RING_COUNT;
  // On final, first line up on an approach fix, then fly the glide slope
  // to a touchdown point a third of the way down the strip.
  const target = !landing
    ? state.rings[state.activeRing]
    : state.pos.z < RUNWAY_END.z0 - 1100
      ? { x: RUNWAY_END.x, y: 105, z: RUNWAY_END.z0 - 700 }
      : { x: RUNWAY_END.x, y: 3, z: RUNWAY_END.z0 + 430 };
  if (!state.airborne) {
    return { roll: 0, pitch: state.speed > 46 ? 1 : 0, throttle: 1, boost: false };
  }
  // Flare: low over the strip, wings level and nose eased up for touchdown.
  if (landing && state.pos.z > RUNWAY_END.z0 - 240 && state.pos.y < 17) {
    return {
      roll: 0,
      pitch: clamp((-0.035 - state.pitch) * 2.4, -1, 1),
      throttle: clamp((56 - state.speed) / 18, -1, 1),
      boost: false,
    };
  }
  const dx = target.x - state.pos.x;
  const dy = target.y - state.pos.y;
  const dz = target.z - state.pos.z;
  const desiredYaw = Math.atan2(dx, dz);
  let yawErr = desiredYaw - state.yaw;
  while (yawErr > Math.PI) yawErr -= Math.PI * 2;
  while (yawErr < -Math.PI) yawErr += Math.PI * 2;
  const dist = Math.max(60, Math.hypot(dx, dz));
  const desiredPitch = clamp(Math.atan2(dy, dist), -0.45, 0.5);
  // Speed control on final: hold ~58 (a gentle touchdown), never stall.
  const desiredSpeed = landing ? (state.pos.z < RUNWAY_END.z0 - 1100 ? 82 : 58) : 130;
  const wobbleR = sloppy ? Math.sin(state.elapsed * 0.9) * (landing ? 0.16 : 0.5) : 0;
  const wobbleP = sloppy ? Math.sin(state.elapsed * 1.15 + 1) * (landing ? 0.14 : 0.45) : 0;
  return {
    roll: clamp(yawErr * (landing ? 1.15 : 1.7) + wobbleR, -1, 1),
    pitch: clamp((desiredPitch - state.pitch) * 2.4 + wobbleP, -1, 1),
    throttle: clamp(((sloppy ? Math.min(desiredSpeed, 96) : desiredSpeed) - state.speed) / 18, -1, 1),
    boost: !sloppy && !landing && Math.abs(yawErr) < 0.12 && dist > 420,
  };
}

// What the HUD arrow points at: active ring, else the runway threshold.
function navTarget(state) {
  if (state.activeRing < RING_COUNT) {
    const r = state.rings[state.activeRing];
    return { x: r.x, y: r.y, z: r.z, label: `RING ${r.i + 1}` };
  }
  return { x: RUNWAY_END.x, y: 10, z: RUNWAY_END.z0 + 200, label: 'RUNWAY 18' };
}

return { DIFFICULTIES, RING_COUNT, RUNWAY_START, RUNWAY_END, makeRng, buildWorld,
  terrainHeight, buildCourse, newGame, headingVector, step, grade,
  autopilotInput, navTarget };
})();
