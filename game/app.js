(() => {
// EMBER SKY — Ring Runner: browser shell.
// Owns input (keyboard + mouse), screens, synthesized audio and the frame
// loop; all rules live in sim.js and all drawing in render.js.

const { newGame, step, autopilotInput, navTarget } = Sim;
const { createRenderer } = Render;

const canvas = document.getElementById('game');
const renderer = createRenderer(canvas);
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const shotMode = params.get('shot'); // action | cockpit | title | finish (screenshot staging)

let difficulty = 'ace';
let seed = 20261219;
let screen = 'title'; // title | playing | paused | help | result
let camera = 'chase'; // chase | cockpit | orbit
let autopilot = false;
let flash = 0;
let demo = newGame(seed, 'cadet');
let game = null;
let startTime = performance.now();

// --------------------------------------------------------------- audio -----
// Everything is synthesized: engine + wind loops, event chimes, fanfare.
const audio = {
  ctx: null, master: null, engine: null, engineGain: null, windGain: null, muted: false,
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 420;
    this.engineGain = this.ctx.createGain(); this.engineGain.gain.value = 0;
    this.engine = [this.ctx.createOscillator(), this.ctx.createOscillator()];
    this.engine[0].type = 'sawtooth'; this.engine[1].type = 'square';
    this.engine.forEach((o) => { o.connect(filter); o.start(); });
    filter.connect(this.engineGain); this.engineGain.connect(this.master);
    // Wind: filtered noise, gain follows airspeed.
    const len = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer; noise.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6;
    this.windGain = this.ctx.createGain(); this.windGain.gain.value = 0;
    noise.connect(bp); bp.connect(this.windGain); this.windGain.connect(this.master);
    noise.start();
  },
  update(state) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 55 + state.throttle * 95 + (state.boost ? 45 : 0);
    this.engine[0].frequency.setTargetAtTime(rpm, t, 0.08);
    this.engine[1].frequency.setTargetAtTime(rpm * 1.5 + 3, t, 0.08);
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : 0.015 + state.throttle * 0.05, t, 0.1);
    this.windGain.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.11, state.speed / 150 * 0.11), t, 0.15);
  },
  tone(freq, dur, type = 'sine', gain = 0.16, when = 0, slide = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  },
  event(type) {
    if (!this.ctx || this.muted) return;
    if (type === 'ring') { this.tone(880, 0.18, 'sine', 0.18); this.tone(1318, 0.26, 'sine', 0.16, 0.07); }
    else if (type === 'perfect') [1046, 1318, 1568, 2093].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.18, i * 0.07));
    else if (type === 'cell') this.tone(1568, 0.22, 'triangle', 0.15, 0, 700);
    else if (type === 'miss') this.tone(220, 0.35, 'sawtooth', 0.1, 0, -90);
    else if (type === 'scrape') { this.tone(140, 0.3, 'square', 0.14, 0, -60); this.tone(2400, 0.12, 'square', 0.05); }
    else if (type === 'liftoff') this.tone(523, 0.3, 'triangle', 0.14, 0, 260);
    else if (type === 'final') [784, 1046, 1318].forEach((f, i) => this.tone(f, 0.32, 'triangle', 0.16, i * 0.1));
    else if (type === 'landed') [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.18, i * 0.12));
    else if (type === 'crash') { this.tone(90, 0.9, 'sawtooth', 0.28, 0, -55); this.tone(55, 1.1, 'sine', 0.3, 0.05, -25); }
  },
};

// --------------------------------------------------------------- input -----
const keys = new Set();
const mouse = { x: 0.5, y: 0.5, active: false, down: false };

function readInput() {
  let roll = 0, pitch = 0, throttle = 0;
  if (keys.has('arrowleft') || keys.has('a')) roll -= 1;
  if (keys.has('arrowright') || keys.has('d')) roll += 1;
  if (keys.has('arrowup')) pitch += 1;
  if (keys.has('arrowdown')) pitch -= 1;
  if (keys.has('w')) throttle += 1;
  if (keys.has('s')) throttle -= 1;
  if (mouse.active && roll === 0 && pitch === 0) {
    const dx = (mouse.x - 0.5) * 2, dy = (0.5 - mouse.y) * 2;
    if (Math.abs(dx) > 0.07) roll = Math.max(-1, Math.min(1, dx * 1.5));
    if (Math.abs(dy) > 0.07) pitch = Math.max(-1, Math.min(1, dy * 1.4));
  }
  return { roll, pitch, throttle, boost: keys.has('shift') || mouse.down };
}

canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) / r.width;
  mouse.y = (e.clientY - r.top) / r.height;
  mouse.active = true;
});
canvas.addEventListener('mousedown', () => { mouse.down = true; audio.init(); });
window.addEventListener('mouseup', () => { mouse.down = false; });
canvas.addEventListener('mouseleave', () => { mouse.active = false; mouse.down = false; });
// Touch: drag steers, second finger is the afterburner.
canvas.addEventListener('touchmove', (e) => {
  const r = canvas.getBoundingClientRect();
  const t = e.touches[0];
  mouse.x = (t.clientX - r.left) / r.width;
  mouse.y = (t.clientY - r.top) / r.height;
  mouse.active = true;
  mouse.down = e.touches.length > 1;
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', () => { mouse.down = false; });

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
  audio.init();
  // 'f' toggles autopilot; A/D are the stick.
  if (key === 'f' && screen === 'playing') {
    autopilot = !autopilot;
    $('auto-badge').classList.toggle('hidden', !autopilot);
    return;
  }
  keys.add(key);

  if (screen === 'title') {
    if (key === '1') setDifficulty('cadet');
    if (key === '2') setDifficulty('ace');
    if (key === '3') setDifficulty('storm');
    if (key === 'n') { seed = 10000000 + Math.floor(Math.random() * 89999999); resetDemo(); }
    if (key === 'enter' || key === ' ') startRun();
    if (key === 'h') showHelp(true);
  } else if (screen === 'playing') {
    if (key === 'p' || key === 'escape') pause(true);
    if (key === 'h') showHelp(true);
    if (key === 'c') camera = camera === 'chase' ? 'cockpit' : 'chase';
    if (key === 'm') audio.muted = !audio.muted;
    if (key === 'r') startRun();
  } else if (screen === 'paused') {
    if (key === 'p' || key === 'enter') pause(false);
    if (key === 'r') startRun();
    if (key === 'escape') toTitle();
  } else if (screen === 'help') {
    if (key === 'h' || key === 'escape' || key === 'enter') showHelp(false);
  } else if (screen === 'result') {
    if (key === 'enter' || key === ' ') startRun();
    if (key === 'escape') toTitle();
  }
});
window.addEventListener('keyup', (e) => {
  const key = e.key.toLowerCase();
  keys.delete(key);
});

// -------------------------------------------------------------- screens ----
function setDifficulty(d) {
  difficulty = d;
  document.querySelectorAll('.diff-btn').forEach((b) => b.classList.toggle('selected', b.dataset.diff === d));
  resetDemo();
}
function resetDemo() {
  demo = newGame(seed, difficulty);
  $('seed-label').textContent = String(seed);
}
function show(id, visible) { $(id).classList.toggle('hidden', !visible); }

function toTitle() {
  screen = 'title';
  camera = 'orbit';
  autopilot = false;
  show('title-screen', true); show('pause-screen', false);
  show('help-screen', false); show('result-screen', false);
  show('auto-badge', false);
  resetDemo();
}
function startRun() {
  audio.init();
  game = newGame(seed, difficulty);
  game.message = 'HOLD W — FULL THROTTLE · ↑ AT 140 KT';
  game.messageT = 4;
  screen = 'playing';
  camera = 'chase';
  autopilot = false;
  show('title-screen', false); show('pause-screen', false);
  show('help-screen', false); show('result-screen', false);
  show('auto-badge', false);
}
function pause(on) {
  screen = on ? 'paused' : 'playing';
  show('pause-screen', on);
}
let helpReturn = 'title';
function showHelp(on) {
  if (on) { helpReturn = screen; screen = 'help'; }
  else screen = helpReturn;
  show('help-screen', on);
}
function showResult() {
  screen = 'result';
  const r = game.result;
  $('result-kicker').textContent = r.landed ? 'MISSION COMPLETE' : 'MISSION OVER';
  $('grade-letter').textContent = r.letter;
  $('grade-letter').style.color = r.letter === 'S' || r.letter === 'A' ? '#c8502e' : r.letter === 'B' ? '#2e7f86' : '#8a4a72';
  $('result-reason').textContent = r.reason;
  $('result-score').textContent = r.score.toLocaleString('en-US');
  $('result-rival').textContent = r.beatRival ? '🏆 Rival ace beaten — bonus paid' : 'Rival ace got home first';
  const mins = Math.floor(r.elapsed / 60), secs = (r.elapsed % 60).toFixed(1).padStart(4, '0');
  $('result-stats').innerHTML = [
    ['Rings cleared', `${r.ringsPassed} / 12`],
    ['Perfect lines', r.perfects],
    ['Energy cells', r.cellsTaken],
    ['Best combo', `×${r.bestCombo}`],
    ['Hull remaining', `${r.hull}%`],
    ['Flight time', `${mins}:${secs}`],
    ['Course', `${game.diff.label} · seed ${game.seed}`],
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  show('result-screen', true);
}

document.querySelectorAll('.diff-btn').forEach((b) => b.addEventListener('click', () => { audio.init(); setDifficulty(b.dataset.diff); }));
$('start-btn').addEventListener('click', startRun);
$('resume-btn').addEventListener('click', () => pause(false));
$('restart-btn').addEventListener('click', startRun);
$('quit-btn').addEventListener('click', toTitle);
$('help-close').addEventListener('click', () => showHelp(false));
$('again-btn').addEventListener('click', startRun);
$('briefing-btn').addEventListener('click', toTitle);

// ------------------------------------------------- screenshot staging ------
// ?shot=… fast-forwards the real simulation under autopilot to a
// representative moment, renders it, and freezes. Screenshots are genuine
// engine states, staged the way a player would reach them.
function stageShot(name) {
  const conf = {
    action: { diff: 'ace', camera: 'chase', hud: true },
    cockpit: { diff: 'storm', camera: 'cockpit', hud: true },
    title: { diff: 'cadet', camera: 'orbit', hud: false },
    finish: { diff: 'ace', camera: 'chase', hud: false },
  }[name] || { diff: 'ace', camera: 'chase', hud: true };
  difficulty = conf.diff;
  camera = conf.camera;
  game = newGame(seed, conf.diff);
  screen = 'playing';
  show('title-screen', false);

  const dt = 1 / 60;
  let best = null, bestScore = -Infinity, bestTrails = null;
  const history = { left: [], right: [] };
  for (let i = 0; i < 60 * 240; i++) {
    step(game, autopilotInput(game), dt);
    game.events.length = 0;
    const rx = Math.cos(game.yaw), rz = -Math.sin(game.yaw);
    history.left.push({ x: game.pos.x - rx * 18.5, y: game.pos.y, z: game.pos.z - rz * 18.5 });
    history.right.push({ x: game.pos.x + rx * 18.5, y: game.pos.y, z: game.pos.z + rz * 18.5 });
    if (history.left.length > 42) { history.left.shift(); history.right.shift(); }
    if (name === 'finish') {
      if (game.phase === 'done' || game.phase === 'crashed') break;
      continue;
    }
    if (!game.airborne) continue;
    const target = navTarget(game);
    const dist = Math.hypot(target.x - game.pos.x, target.y - game.pos.y, target.z - game.pos.z);
    // Score the frame: ring framed ahead, plane banked hard, burner lit,
    // event banner up, mid-course. The cover shot must read as ACTION.
    let s = -Math.abs(dist - 505) * 0.02 + Math.abs(game.roll) * 5
      + (game.boost ? 2.2 : 0) + game.throttle
      + (game.messageT > 0.6 ? 1.4 : 0);
    if (name === 'action' && (game.activeRing < 2 || game.activeRing > 6
      || Math.abs(game.roll) < 0.38 || dist < 380 || dist > 810)) s -= 50;
    if (name === 'cockpit' && (game.activeRing < 4 || game.activeRing > 8
      || dist < 360 || dist > 600)) s -= 50;
    if (name === 'title' && (game.activeRing < 1 || game.activeRing > 3
      || dist < 420 || dist > 820)) s -= 50;
    if (s > bestScore) {
      bestScore = s; best = structuredClone(game);
      bestTrails = { left: [...history.left], right: [...history.right] };
    }
    if (game.phase === 'done' || game.phase === 'crashed') break;
  }
  if (name !== 'finish' && best) game = best;
  if (name === 'title') {
    screen = 'title';
    demo = game;
    show('title-screen', true);
    document.querySelectorAll('.diff-btn').forEach((b) => b.classList.toggle('selected', b.dataset.diff === 'cadet'));
  }
  if (name === 'finish') {
    // Roll out a little past touchdown so the runway fills the frame.
    game.throttle = 0; game.boost = false;
    for (let i = 0; i < 60 * 1.6 && game.phase === 'done'; i++) {
      game.pos.z += game.speed * dt;
      game.speed = Math.max(0, game.speed - 16 * dt);
    }
    showResult();
  }
  // Prime the wingtip trails from the recorded flight path, render once.
  if (bestTrails) renderer.primeTrails(bestTrails.left, bestTrails.right);
  renderer.draw(name === 'title' ? demo : game, {
    time: 40, camera, hud: conf.hud, flash: 0, vignette: false,
  });
  return conf;
}

// ------------------------------------------------------------ main loop ----
let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const t = (now - startTime) / 1000;
  flash = Math.max(0, flash - dt * 2.4);

  if (screen === 'title') {
    // Attract mode: the autopilot flies the course behind the briefing.
    step(demo, autopilotInput(demo), dt);
    demo.events.length = 0;
    if (demo.phase === 'done' || demo.phase === 'crashed') resetDemo();
    renderer.draw(demo, { time: t, camera: 'orbit', hud: false, flash: 0, vignette: false });
  } else if (game) {
    if (screen === 'playing') {
      const input = autopilot ? autopilotInput(game, true) : readInput();
      step(game, input, dt);
      for (const ev of game.events) {
        audio.event(ev.type);
        if (ev.type === 'ring' || ev.type === 'perfect' || ev.type === 'cell') flash = Math.max(flash, 0.35);
        if (ev.type === 'crash') flash = 1;
      }
      game.events.length = 0;
      audio.update(game);
      if ((game.phase === 'done' || game.phase === 'crashed') && screen === 'playing') {
        setTimeout(showResult, game.phase === 'done' ? 900 : 1400);
        screen = 'ending';
      }
    }
    renderer.draw(game, { time: t, camera, hud: screen !== 'result', flash, vignette: false });
  }
  requestAnimationFrame(frame);
}

if (shotMode) {
  stageShot(shotMode);
  document.title = `EMBER SKY — shot:${shotMode} ready`;
} else {
  toTitle();
  requestAnimationFrame(frame);
}

})();
