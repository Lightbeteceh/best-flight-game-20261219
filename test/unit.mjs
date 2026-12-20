/* EMBER SKY unit tests: node test/unit.mjs (loads the pure sim, no DOM). */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'game', 'sim.js'), 'utf8');
eval(src); /* classic script: attaches Sim to globalThis */
const Sim = globalThis.Sim;

let passed = 0, failed = 0;
function ok(cond, name, extra) {
  if (cond) { passed++; console.log('ok   ' + name); }
  else { failed++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
function fly(diff, seed, mode, maxT) {
  const st = Sim.create(diff, seed);
  if (mode === 'assist') st.assistUsed = true;
  const dt = 1 / 60;
  for (let t = 0; t < (maxT || 240) && st.status === 'flying'; t += dt) {
    Sim.step(st, Sim.autopilot(st, mode), dt);
  }
  return st;
}

/* determinism: same seed, same course + same outcome */
{
  const a = Sim.create('ace', 20261219), b = Sim.create('ace', 20261219);
  ok(JSON.stringify(a.course.rings) === JSON.stringify(b.course.rings), 'seeded course is deterministic');
  const c = Sim.create('ace', 777);
  ok(JSON.stringify(a.course.rings) !== JSON.stringify(c.course.rings), 'different seed, different course');
  ok(a.course.rings.length === 12 && a.course.cells.length === 11, '12 rings, 11 energy cells');
}

/* corridor stays low, islands rise away from it */
{
  const st = Sim.create('cadet', 20261219);
  let corridorMax = 0;
  for (const r of st.course.rings) {
    corridorMax = Math.max(corridorMax, Sim.terrainHeight(st.course, r.x, r.z));
  }
  ok(corridorMax < 42, 'course corridor terrain stays low', 'max=' + corridorMax.toFixed(1));
  let islandMax = 0;
  for (let x = -2600; x <= 2600; x += 130) {
    for (let z = -600; z <= 7600; z += 260) {
      islandMax = Math.max(islandMax, Sim.terrainHeight(st.course, x, z));
    }
  }
  ok(islandMax > 55, 'islands rise away from the corridor', 'max=' + islandMax.toFixed(1));
  ok(Sim.terrainHeight(st.course, 0, 0) <= 6, 'start runway pad is flat');
  ok(Sim.terrainHeight(st.course, 0, st.course.final.z) <= 6, 'final runway pad is flat');
}

/* clean autopilot: lands grade S, 12/12, every difficulty, several seeds */
for (const diff of ['cadet', 'ace', 'storm']) {
  for (const seed of [20261219, 4242, 99173]) {
    const st = fly(diff, seed, 'clean');
    ok(st.status === 'landed', diff + '/' + seed + ' clean autopilot lands', st.status + ' ' + (st.crashWhy || ''));
    ok(st.passed === 12, diff + '/' + seed + ' clears 12/12 rings', 'passed=' + st.passed + ' ' + st.ringResults.join(','));
    ok(st.grade === 'S', diff + '/' + seed + ' earns grade S',
      'grade=' + st.grade + ' pts=' + st.gradePoints + ' perfects=' + st.perfects +
      ' hull=' + st.hull + ' lq=' + st.landingQuality.toFixed(2) + ' timeLeft=' + st.timeLeft.toFixed(0));
  }
}

/* assist is sloppy on purpose and can never take S */
{
  const st = fly('cadet', 20261219, 'assist');
  ok(st.status === 'landed', 'assist still lands the plane', st.status);
  ok(st.grade !== 'S', 'assist grade is capped below S', 'grade=' + st.grade);
}

/* ring classification: perfect / scrape / miss by radial offset */
function ringProbe(offset) {
  const st = Sim.create('cadet', 20261219);
  const ring = st.course.rings[0];
  st.onGround = false; st.airborne = true;
  st.pos = { x: ring.x + offset, y: ring.y, z: ring.z - 30 };
  st.heading = 0; st.speed = 100; st.throttle = 0.8;
  for (let t = 0; t < 2 && st.nextRing === 0; t += 1 / 60) {
    Sim.step(st, { steerX: 0, steerY: 0, throttleSet: 0.8 }, 1 / 60);
  }
  return st.ringResults[0];
}
ok(ringProbe(0) === 'perfect', 'dead-centre crossing is PERFECT', ringProbe(0));
ok(ringProbe(56) === 'scrape', 'rim crossing is a scrape', ringProbe(56));
ok(ringProbe(95) === 'miss', 'wide crossing is a miss', ringProbe(95));

/* stall: slow + nose up sinks and flags the stall */
{
  const st = Sim.create('cadet', 20261219);
  st.onGround = false; st.airborne = true;
  st.pos = { x: 0, y: 220, z: 600 }; st.speed = 38; st.pitch = 0.4;
  const y0 = st.pos.y;
  for (let t = 0; t < 1.5; t += 1 / 60) Sim.step(st, { steerX: 0, steerY: 0.8, throttleSet: 0 }, 1 / 60);
  ok(st.stall === true, 'stall flag sets at low speed');
  ok(st.pos.y < y0 - 4, 'stalled plane sinks', 'dy=' + (st.pos.y - y0).toFixed(1));
}

/* crash: flying into the sea ends the run with a grade */
{
  const st = Sim.create('cadet', 20261219);
  st.onGround = false; st.airborne = true;
  st.pos = { x: 900, y: 26, z: 600 }; st.speed = 95; st.pitch = -0.4; st.heading = 0;
  for (let t = 0; t < 4 && st.status === 'flying'; t += 1 / 60) {
    Sim.step(st, { steerX: 0, steerY: -0.8, throttleSet: 0.7 }, 1 / 60);
  }
  ok(st.status === 'crashed', 'sea impact crashes', st.status);
  ok(st.grade === 'D' || st.grade === 'C', 'crash grades low', 'grade=' + st.grade);
}

/* takeoff roll: throttle + rotate leaves the strip */
{
  const st = Sim.create('cadet', 20261219);
  for (let t = 0; t < 20 && (st.onGround || st.pos.y <= 12); t += 1 / 60) {
    Sim.step(st, Sim.autopilot(st, 'clean'), 1 / 60);
  }
  ok(!st.onGround && st.pos.y > 12, 'autopilot rotates off Runway 09', 'y=' + st.pos.y.toFixed(1));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
