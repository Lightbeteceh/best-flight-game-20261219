/* EMBER SKY — app shell: screens, input, synthesized sound, screenshot staging.
   Classic script so the game runs from file:// with no build step. */
(function () {
  'use strict';
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var els = {
    title: document.getElementById('title'),
    help: document.getElementById('help'),
    pause: document.getElementById('pause'),
    result: document.getElementById('result'),
    seedLabel: document.getElementById('seedLabel'),
    gradeLetter: document.getElementById('gradeLetter'),
    resultTitle: document.getElementById('resultTitle'),
    resultKicker: document.getElementById('resultKicker'),
    resultTable: document.getElementById('resultTable')
  };

  var screen = 'title';            /* title | flying | result */
  var paused = false, helpOpen = false;
  var diffId = 'cadet', seed = 20261219;
  var st = Sim.create(diffId, seed);
  var view = 'chase', assist = false, muted = false;
  var time = 0, frozen = false, shotOpts = null;
  var mouse = { x: 0, y: 0, down: false, seen: false };
  var keys = {};
  var touchSteer = null, touchBurner = false;

  /* ---------- synthesized sound (WebAudio, no assets) ---------- */
  var audio = null;
  function initAudio() {
    if (audio || typeof AudioContext === 'undefined') return;
    try {
      var ac = new AudioContext();
      var master = ac.createGain(); master.gain.value = muted ? 0 : 0.5;
      master.connect(ac.destination);
      var engine = ac.createOscillator(); engine.type = 'sawtooth'; engine.frequency.value = 60;
      var engineGain = ac.createGain(); engineGain.gain.value = 0;
      var engineFilter = ac.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 420;
      engine.connect(engineFilter); engineFilter.connect(engineGain); engineGain.connect(master);
      engine.start();
      var noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      var data = noiseBuf.getChannelData(0);
      for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      var wind = ac.createBufferSource(); wind.buffer = noiseBuf; wind.loop = true;
      var windFilter = ac.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 700;
      var windGain = ac.createGain(); windGain.gain.value = 0;
      wind.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
      wind.start();
      audio = { ac: ac, master: master, engine: engine, engineGain: engineGain, windGain: windGain, windFilter: windFilter };
    } catch (e) { audio = null; }
  }
  function tone(freq, dur, type, vol, delay) {
    if (!audio) return;
    var ac = audio.ac, t0 = ac.currentTime + (delay || 0);
    var osc = ac.createOscillator(), gain = ac.createGain();
    osc.type = type || 'sine'; osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol || 0.16, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain); gain.connect(audio.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
  function playEvent(type) {
    if (!audio) return;
    if (type === 'perfect') { tone(880, 0.22, 'sine', 0.18); tone(1318, 0.34, 'sine', 0.16, 0.09); }
    else if (type === 'pass') tone(740, 0.2, 'sine', 0.14);
    else if (type === 'cell') { tone(587, 0.16, 'triangle', 0.16); tone(880, 0.24, 'triangle', 0.14, 0.07); }
    else if (type === 'scrape') tone(140, 0.3, 'sawtooth', 0.2);
    else if (type === 'miss') tone(220, 0.35, 'triangle', 0.14);
    else if (type === 'takeoff') tone(523, 0.3, 'triangle', 0.14);
    else if (type === 'landed') [523, 659, 784, 1046].forEach(function (f, i) { tone(f, 0.42, 'triangle', 0.17, i * 0.13); });
    else if (type === 'crash') { tone(90, 0.8, 'sawtooth', 0.24); tone(55, 1.0, 'square', 0.16, 0.05); }
    else if (type === 'timeout') { tone(392, 0.4, 'triangle', 0.15); tone(311, 0.6, 'triangle', 0.15, 0.22); }
  }
  function updateAudio() {
    if (!audio) return;
    var flying = screen === 'flying' && !paused;
    var rpm = flying ? 52 + st.throttle * 66 + (st.burner ? 34 : 0) + st.speed * 0.22 : 0;
    audio.engine.frequency.setTargetAtTime(Math.max(40, rpm), audio.ac.currentTime, 0.08);
    audio.engineGain.gain.setTargetAtTime(flying ? 0.05 + st.throttle * 0.05 : 0, audio.ac.currentTime, 0.1);
    audio.windGain.gain.setTargetAtTime(flying && !st.onGround ? clamp(st.speed / 160, 0, 1) * 0.11 : 0,
      audio.ac.currentTime, 0.15);
    audio.windFilter.frequency.setTargetAtTime(500 + st.speed * 5, audio.ac.currentTime, 0.15);
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* ---------- flow ---------- */
  function show(el, on) { el.classList.toggle('hidden', !on); }
  function refreshOverlays() {
    show(els.title, screen === 'title' && !helpOpen);
    show(els.help, helpOpen);
    show(els.pause, paused && screen === 'flying');
    show(els.result, screen === 'result');
  }
  function selectDiff(id) {
    diffId = id;
    document.querySelectorAll('.diff').forEach(function (b) {
      b.classList.toggle('selected', b.dataset.diff === id);
    });
    if (screen === 'title') st = Sim.create(diffId, seed);
  }
  function startFlight() {
    initAudio();
    if (audio && audio.ac.state === 'suspended') audio.ac.resume();
    st = Sim.create(diffId, seed);
    screen = 'flying'; paused = false; helpOpen = false;
    view = 'chase'; assist = false;
    refreshOverlays();
  }
  function toTitle() {
    screen = 'title'; paused = false; helpOpen = false;
    st = Sim.create(diffId, seed);
    refreshOverlays();
  }
  function finishFlight() {
    screen = 'result';
    els.gradeLetter.textContent = st.grade || 'D';
    els.resultKicker.textContent = st.diff.label + ' · ' + st.seed + ' · FLIGHT REPORT';
    els.resultTitle.textContent =
      st.status === 'landed' ? 'Touchdown — Runway 18' :
      st.status === 'timeout' ? 'The clock beat you' : (st.crashWhy || 'Down in the islands');
    var rows = [
      ['Score', st.score.toLocaleString('en-US')],
      ['Gates cleared', st.passed + ' / 12 (' + st.perfects + ' perfect)'],
      ['Energy cells', st.cellsGot + ' / 11'],
      ['Best combo', '×' + st.bestCombo],
      ['Hull remaining', Math.round(st.hull) + '%'],
      ['Time remaining', Math.max(0, Math.ceil(st.timeLeft)) + 's'],
      ['Rival ace', (st.progress >= st.rivalS ? 'Beaten by ' : 'Ahead by ') +
        Math.abs(Math.round(st.progress - st.rivalS)) + 'm']
    ];
    if (st.assistUsed) rows.push(['Autopilot assist', 'Used — grade capped below S']);
    els.resultTable.innerHTML = rows.map(function (r) {
      return '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>';
    }).join('');
    refreshOverlays();
  }

  /* ---------- input ---------- */
  function pointerPos(e) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
      y: ((e.clientY - rect.top) / rect.height) * 2 - 1
    };
  }
  canvas.addEventListener('mousemove', function (e) {
    var p = pointerPos(e);
    mouse.x = clamp(p.x * 1.25, -1, 1);
    mouse.y = clamp(-p.y * 1.25, -1, 1);
    mouse.seen = true;
  });
  canvas.addEventListener('mousedown', function () { mouse.down = true; initAudio(); });
  window.addEventListener('mouseup', function () { mouse.down = false; });
  canvas.addEventListener('touchstart', function (e) {
    e.preventDefault(); initAudio();
    if (e.touches.length === 1) {
      var p = pointerPos(e.touches[0]);
      touchSteer = { x: clamp(p.x * 1.4, -1, 1), y: clamp(-p.y * 1.4, -1, 1) };
    }
    touchBurner = e.touches.length >= 2;
  }, { passive: false });
  canvas.addEventListener('touchmove', function (e) {
    e.preventDefault();
    if (e.touches.length >= 1) {
      var p = pointerPos(e.touches[0]);
      touchSteer = { x: clamp(p.x * 1.4, -1, 1), y: clamp(-p.y * 1.4, -1, 1) };
    }
    touchBurner = e.touches.length >= 2;
  }, { passive: false });
  canvas.addEventListener('touchend', function (e) {
    if (e.touches.length === 0) { touchSteer = null; touchBurner = false; }
  });

  window.addEventListener('keydown', function (e) {
    var k = e.key.toLowerCase();
    keys[k] = true;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].indexOf(k) >= 0) e.preventDefault();
    if (k === '1') selectDiff('cadet');
    else if (k === '2') selectDiff('ace');
    else if (k === '3') selectDiff('storm');
    else if (k === 'enter') {
      if (screen === 'title' || screen === 'result') startFlight();
    } else if (k === 'n' && screen === 'title') {
      seed = 10000000 + Math.floor(Math.random() * 89999999);
      els.seedLabel.textContent = seed;
      st = Sim.create(diffId, seed);
    } else if (k === 'c' && screen === 'flying') {
      view = view === 'chase' ? 'cockpit' : 'chase';
    } else if (k === 'f' && screen === 'flying') {
      assist = !assist;
      if (assist) st.assistUsed = true;
    } else if (k === 'h') { helpOpen = !helpOpen; refreshOverlays(); }
    else if (k === 'm') {
      muted = !muted;
      if (audio) audio.master.gain.value = muted ? 0 : 0.5;
    } else if ((k === 'p' || k === 'escape') && screen === 'flying') {
      paused = !paused; refreshOverlays();
    } else if (k === 'r' && screen !== 'title') startFlight();
  });
  window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });

  document.querySelectorAll('.diff').forEach(function (b) {
    b.addEventListener('click', function () { selectDiff(b.dataset.diff); });
  });
  document.getElementById('takeoff').addEventListener('click', startFlight);
  document.getElementById('again').addEventListener('click', startFlight);
  document.getElementById('toTitle').addEventListener('click', toTitle);
  document.getElementById('resume').addEventListener('click', function () { paused = false; refreshOverlays(); });
  document.getElementById('restartPause').addEventListener('click', startFlight);
  document.getElementById('helpClose').addEventListener('click', function () { helpOpen = false; refreshOverlays(); });

  function playerInput() {
    if (assist) return Sim.autopilot(st, 'assist');
    var steerX = touchSteer ? touchSteer.x : (mouse.seen ? mouse.x : 0);
    var steerY = touchSteer ? touchSteer.y : (mouse.seen ? mouse.y : 0);
    if (keys['arrowleft'] || keys['a']) steerX = -1;
    if (keys['arrowright'] || keys['d']) steerX = 1;
    if (keys['arrowup']) steerY = 1;
    if (keys['arrowdown']) steerY = -1;
    var dead = 0.06;
    if (Math.abs(steerX) < dead) steerX = 0;
    if (Math.abs(steerY) < dead) steerY = 0;
    return {
      steerX: steerX, steerY: steerY,
      throttleDelta: (keys['w'] ? 1 : 0) - (keys['s'] ? 1 : 0),
      burner: mouse.down || keys['shift'] || touchBurner
    };
  }

  /* ---------- main loop ---------- */
  var last = performance.now(), acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (frozen) { draw(); return; }
    time += dt;
    if (!paused && !helpOpen) {
      acc += dt;
      var h = 1 / 60;
      while (acc >= h) {
        acc -= h;
        if (screen === 'title') {
          Sim.step(st, Sim.autopilot(st, 'clean'), h);
          if (st.status !== 'flying' || st.elapsed > 95) st = Sim.create(diffId, seed);
        } else if (screen === 'flying') {
          Sim.step(st, playerInput(), h);
          if (st.status !== 'flying' && st.speed < 6) finishFlight();
        } else if (screen === 'result') {
          Sim.step(st, {}, h);
        }
      }
      st.events.forEach(function (ev) { if (screen === 'flying') playEvent(ev.type); });
      st.events.length = 0;
    }
    updateAudio();
    draw();
  }
  function draw() {
    var opts = shotOpts || {
      view: screen === 'title' ? 'title' : view,
      hideHud: screen !== 'flying',
      topOnly: view === 'cockpit',
      assist: assist, time: time,
      offsetY: screen === 'title' ? 168 : 0,
      offsetX: screen === 'result' ? -385 : 0,
      camera: screen === 'result' ? 'side' : null
    };
    opts.time = time;
    Render.draw(ctx, st, opts);
  }

  /* ---------- screenshot staging (?shot=action|cockpit|title|finish) ----------
     Fast-forwards the real sim under the clean autopilot to a representative
     moment, then freezes. The screenshot is the real engine, not a mockup. */
  function fastForward(until, maxSeconds) {
    var h = 1 / 60;
    for (var t = 0; t < maxSeconds && st.status === 'flying' && !until(); t += h) {
      Sim.step(st, Sim.autopilot(st, 'clean'), h);
      time += h;
    }
    st.events.length = 0;
  }
  function stageShot(kind) {
    frozen = true;
    if (kind === 'action') {
      diffId = 'ace'; st = Sim.create('ace', seed); screen = 'flying';
      fastForward(function () {
        if (st.nextRing !== 4) return false;
        var ring = st.course.rings[4];
        var d = Math.hypot(ring.x - st.pos.x, ring.z - st.pos.z);
        return d < 400;
      }, 90);
      /* bank hard with the burner lit, banner up, gate ahead */
      st.energy = 100; st.banner = 'PERFECT +1500'; st.bannerT = 2;
      for (var i = 0; i < 27; i++) {
        Sim.step(st, { steerX: -0.82, steerY: 0.12, throttleSet: 1, burner: true }, 1 / 60);
        time += 1 / 60;
      }
      st.burner = true;
      shotOpts = { view: 'chase', hideHud: false, assist: false };
    } else if (kind === 'cockpit') {
      diffId = 'storm'; st = Sim.create('storm', seed); screen = 'flying';
      fastForward(function () { return st.nextRing >= 3 && st.rivalS - st.progress > 520; }, 120);
      for (var j = 0; j < 20; j++) {
        Sim.step(st, Sim.autopilot(st, 'clean'), 1 / 60);
        time += 1 / 60;
      }
      st.banner = ''; st.bannerT = 0;
      shotOpts = { view: 'cockpit', hideHud: false, topOnly: true, assist: false };
    } else if (kind === 'title') {
      diffId = 'cadet'; st = Sim.create('cadet', seed); screen = 'title';
      selectDiff('cadet');
      st = Sim.create('cadet', seed);
      fastForward(function () { return st.elapsed > 16; }, 30);
      st.banner = ''; st.bannerT = 0;
      shotOpts = { view: 'title', hideHud: true, assist: false, offsetY: 168 };
    } else if (kind === 'finish') {
      diffId = 'cadet'; st = Sim.create('cadet', seed); screen = 'flying';
      fastForward(function () { return false; }, 220);
      for (var k = 0; k < 150; k++) { Sim.step(st, {}, 1 / 60); time += 1 / 60; }
      st.banner = ''; st.bannerT = 0;
      finishFlight();
      shotOpts = { view: 'chase', hideHud: true, assist: false, camera: 'side', offsetX: -385 };
    }
    refreshOverlays();
    draw();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
  }

  var shot = new URLSearchParams(window.location.search).get('shot');
  if (shot) stageShot(shot);
  else refreshOverlays();
  requestAnimationFrame(frame);
})();
