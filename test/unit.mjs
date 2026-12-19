// EMBER SKY unit tests: drive the exact sim.js the browser loads.
// Run: node test/unit.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert';

const Sim = eval(readFileSync(new URL('../game/sim.js', import.meta.url), 'utf8') + ';Sim');
const { newGame, step, autopilotInput, buildCourse, terrainHeight, RUNWAY_END } = Sim;
let passed = 0;
const ok = (cond, name) => { assert(cond, name); passed++; console.log('ok -', name); };

// Course generation is deterministic per seed and differs across seeds.
const a = buildCourse(20261219, 'ace'), b = buildCourse(20261219, 'ace'), c = buildCourse(42, 'ace');
ok(JSON.stringify(a.rings) === JSON.stringify(b.rings), 'same seed builds the same course');
ok(JSON.stringify(a.rings) !== JSON.stringify(c.rings), 'different seed builds a different course');
ok(a.rings.length === 12 && a.cells.length === 11, 'course has 12 rings and 11 energy cells');
ok(a.rings[11].x === 0, 'final ring lines up Runway 18');

// Runway pads are flat; the corridor valley stays below ring altitude.
const g0 = newGame(20261219, 'ace');
ok(Math.abs(terrainHeight(g0.world, 0, RUNWAY_END.z0 + 400) - 2) < 0.6, 'landing runway pad is flat');
let corridorMax = -Infinity;
for (let z = 800; z < 10000; z += 120) corridorMax = Math.max(corridorMax, terrainHeight(g0.world, 0, z));
ok(corridorMax < 60, `course corridor stays low (max ${corridorMax.toFixed(0)}m)`);

// Full autopilot missions land on every difficulty and several seeds.
for (const diff of ['cadet', 'ace', 'storm']) {
  for (const seed of [20261219, 1, 42, 777]) {
    const g = newGame(seed, diff);
    for (let i = 0; i < 60 * 240 && g.phase !== 'done' && g.phase !== 'crashed'; i++) {
      step(g, autopilotInput(g), 1 / 60); g.events.length = 0;
    }
    ok(g.phase === 'done' && g.result.landed && g.ringsPassed === 12,
      `autopilot lands ${diff} seed ${seed} (${g.result.letter}, ${g.score})`);
  }
}

// The sloppy in-game assist finishes but cannot steal the top grade.
{
  const g = newGame(20261219, 'ace');
  for (let i = 0; i < 60 * 240 && g.phase !== 'done' && g.phase !== 'crashed'; i++) {
    step(g, autopilotInput(g, true), 1 / 60); g.events.length = 0;
  }
  ok(g.result.landed && g.result.letter !== 'S', `assist lands below S (got ${g.result.letter})`);
}

// Ring outcomes: centre = perfect, rim = scrape + damage, wide = miss.
function flyThrough(offsetX) {
  const g = newGame(20261219, 'ace');
  const ring = g.rings[0];
  g.airborne = true; g.phase = 'course'; g.throttle = 1; g.speed = 100;
  g.pos = { x: ring.x + offsetX, y: ring.y, z: ring.z - 30 };
  for (let i = 0; i < 60 && g.activeRing === 0; i++) step(g, { roll: 0, pitch: 0, throttle: 0, boost: false }, 1 / 60);
  return g;
}
ok(flyThrough(0).perfects === 1, 'centre pass scores PERFECT');
const scraped = flyThrough(48); // ring r=42, rim band +11
ok(scraped.scrapes === 1 && scraped.hull === 86, 'rim clip scrapes and damages hull');
const missed = flyThrough(160);
ok(missed.rings[0].state === 'missed' && missed.combo === 0, 'wide pass misses and breaks combo');

// Stall: slow and airborne drops the nose.
{
  const g = newGame(20261219, 'ace');
  g.airborne = true; g.phase = 'course'; g.speed = 30; g.throttle = 0;
  g.pos = { x: 0, y: 300, z: 2000 }; g.pitch = 0.4;
  for (let i = 0; i < 90; i++) step(g, { roll: 0, pitch: 1, throttle: -1, boost: false }, 1 / 60);
  ok(g.stall && g.pitch < 0, 'stall drops the nose despite climb input');
}

// Terrain impact ends the run; the clock ending on final is not a crash.
{
  const g = newGame(20261219, 'ace');
  g.airborne = true; g.phase = 'course'; g.speed = 120; g.throttle = 1;
  g.pos = { x: 0, y: 6, z: 3000 }; g.pitch = -0.4;
  for (let i = 0; i < 120 && g.phase !== 'crashed'; i++) step(g, { roll: 0, pitch: -1, throttle: 0, boost: false }, 1 / 60);
  ok(g.phase === 'crashed', 'diving into the ground crashes');
}

console.log(`\n${passed} assertions passed`);
