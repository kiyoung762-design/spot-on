/* SPOT ON — audio engine: looping BGM file + Web Audio synthesized SFX */
(function () {
  'use strict';

  var BGM_VOL = 0.55;
  var A = {
    bgmOn: true,
    sfxOn: true,
    bgmEl: null,
    bgmStarted: false,
    bgmPausedByVis: false,
    ctx: null,
    master: null,
    vol: 0,
    target: 0,
    duckLevel: 1,
    fadeTimer: null,
  };

  function ensureEl() {
    if (A.bgmEl) return A.bgmEl;
    var el = document.getElementById('bgm');
    if (!el) {
      el = document.createElement('audio');
      el.id = 'bgm';
      el.src = 'assets/bgm-spot.mp3';
      el.loop = true;
      el.preload = 'auto';
      el.setAttribute('playsinline', '');
      document.body.appendChild(el);
    }
    A.bgmEl = el;
    el.volume = Math.max(0, Math.min(1, A.vol));
    return el;
  }

  function applyVolume() {
    var el = ensureEl();
    el.volume = Math.max(0, Math.min(1, A.vol));
  }

  function fadeTo(target, ms) {
    A.target = target;
    if (A.fadeTimer) { clearInterval(A.fadeTimer); A.fadeTimer = null; }
    var steps = Math.max(1, Math.round(ms / 40));
    var start = A.vol;
    var i = 0;
    A.fadeTimer = setInterval(function () {
      i++;
      var k = Math.min(1, i / steps);
      A.vol = start + (target - start) * k;
      applyVolume();
      if (k >= 1) { clearInterval(A.fadeTimer); A.fadeTimer = null; }
    }, 40);
    if (typeof timerPassiveSet === 'function') { /* noop */ }
  }

  function computeTarget() {
    return A.bgmOn ? BGM_VOL * A.duckLevel : 0;
  }

  function ensureCtx() {
    if (A.ctx) return A.ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      A.ctx = new AC();
      A.master = A.ctx.createGain();
      A.master.gain.value = 0.9;
      A.master.connect(A.ctx.destination);
    } catch (e) { A.ctx = null; }
    return A.ctx;
  }

  function unlock() {
    var ctx = ensureCtx();
    if (ctx && ctx.state === 'suspended') {
      try { ctx.resume(); } catch (e) {}
    }
  }

  /* ---------- SFX voices ---------- */
  function tone(freq, t0, dur, type, gain, slideTo, dest) {
    var ctx = A.ctx;
    if (!ctx) return;
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.02, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest || A.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  function noise(t0, dur, gain, freq) {
    var ctx = A.ctx;
    if (!ctx) return;
    try {
      var len = Math.floor(ctx.sampleRate * dur);
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var src = ctx.createBufferSource(); src.buffer = buf;
      var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 1400; f.Q.value = 1.2;
      var g = ctx.createGain(); g.gain.value = gain;
      src.connect(f); f.connect(g); g.connect(A.master);
      src.start(t0);
    } catch (e) {}
  }

  var SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98, 1760.0];

  var sfx = {
    click: function () {
      if (!A.sfxOn) return; unlock();
      var ctx = A.ctx; if (!ctx) return; var t = ctx.currentTime;
      tone(880, t, 0.07, 'triangle', 0.12, 660);
    },
    chime: function (step) {
      if (!A.sfxOn) return; unlock();
      var ctx = A.ctx; if (!ctx) return; var t = ctx.currentTime;
      var f = SCALE[Math.max(0, Math.min(SCALE.length - 1, step | 0))];
      tone(f, t, 0.5, 'triangle', 0.2);
      tone(f * 2, t, 0.32, 'sine', 0.08);
      tone(f * 1.5, t + 0.07, 0.42, 'sine', 0.1);
      noise(t, 0.15, 0.03, 5200);
    },
    wrong: function () {
      if (!A.sfxOn) return; unlock();
      var ctx = A.ctx; if (!ctx) return; var t = ctx.currentTime;
      var o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(190, t);
      o.frequency.exponentialRampToValueAtTime(95, t + 0.28);
      f.type = 'lowpass'; f.frequency.value = 700;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(f); f.connect(g); g.connect(A.master);
      o.start(t); o.stop(t + 0.32);
    },
    hint: function () {
      if (!A.sfxOn) return; unlock();
      var ctx = A.ctx; if (!ctx) return; var t = ctx.currentTime;
      tone(1318.51, t, 0.22, 'sine', 0.13);
      tone(1567.98, t + 0.09, 0.26, 'sine', 0.13);
      tone(2093.0, t + 0.18, 0.3, 'sine', 0.08);
    },
    clear: function () {
      if (!A.sfxOn) return; unlock();
      var ctx = A.ctx; if (!ctx) return; var t = ctx.currentTime;
      var notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
      for (var i = 0; i < notes.length; i++) {
        tone(notes[i], t + i * 0.085, 0.5, 'triangle', 0.17);
        tone(notes[i] * 2, t + i * 0.085, 0.3, 'sine', 0.05);
      }
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f) { tone(f, t + 0.62, 1.2, 'triangle', 0.11); });
      noise(t + 0.5, 0.6, 0.04, 6000);
      noise(t + 0.95, 0.5, 0.03, 7200);
    },
    over: function () {
      if (!A.sfxOn) return; unlock();
      var ctx = A.ctx; if (!ctx) return; var t = ctx.currentTime;
      var notes = [659.25, 523.25, 440.0, 329.63];
      for (var i = 0; i < notes.length; i++) tone(notes[i], t + i * 0.14, 0.42, 'triangle', 0.16);
      tone(164.81, t + 0.56, 0.8, 'sine', 0.14);
    },
  };

  /* ---------- BGM control ---------- */
  function startBgm() {
    var el = ensureEl();
    A.bgmStarted = true;
    if (!A.bgmOn) { A.vol = 0; applyVolume(); return; }
    A.vol = 0; applyVolume();
    var p;
    try { p = el.play(); } catch (e) { p = null; }
    if (p && p.catch) p.catch(function () {});
    A.duckLevel = 1;
    fadeTo(computeTarget(), 1300);
  }

  function setBgm(on) {
    A.bgmOn = !!on;
    var el = ensureEl();
    if (A.bgmOn) {
      if (A.bgmStarted && el.paused && !document.hidden) {
        var p;
        try { p = el.play(); } catch (e) { p = null; }
        if (p && p.catch) p.catch(function () {});
      }
      if (A.bgmStarted) fadeTo(computeTarget(), 500);
    } else {
      fadeTo(0, 260);
      setTimeout(function () { if (!A.bgmOn && A.bgmEl) { try { A.bgmEl.pause(); } catch (e) {} } }, 300);
    }
  }

  function setSfx(on) { A.sfxOn = !!on; }

  function duck(level) {
    A.duckLevel = level;
    if (A.bgmStarted && A.bgmOn) fadeTo(computeTarget(), 500);
  }

  function unduck() {
    A.duckLevel = 1;
    if (A.bgmStarted && A.bgmOn) fadeTo(computeTarget(), 500);
  }

  function pauseForHidden() {
    var el = ensureEl();
    if (!el.paused) {
      A.bgmPausedByVis = true;
      try { el.pause(); } catch (e) {}
    }
  }

  function resumeFromHidden() {
    var el = ensureEl();
    if (A.bgmPausedByVis) {
      A.bgmPausedByVis = false;
      if (A.bgmOn && A.bgmStarted) {
        var p;
        try { p = el.play(); } catch (e) { p = null; }
        if (p && p.catch) p.catch(function () {});
        A.vol = BGM_VOL * A.duckLevel;
        applyVolume();
      }
    }
  }

  function state() {
    var el = A.bgmEl;
    var ctx = A.ctx;
    return {
      bgmOn: A.bgmOn, sfxOn: A.sfxOn, bgmStarted: A.bgmStarted,
      bgmPlaying: !!(el && !el.paused && !el.ended),
      bgmVolume: el ? Math.round(el.volume * 100) / 100 : 0,
      bgmTime: el ? Math.round(el.currentTime * 10) / 10 : 0,
      bgmLoop: !!(el && el.loop), bgmDuration: el ? Math.round(el.duration * 10) / 10 : 0,
      ctxState: ctx ? ctx.state : 'none',
      bgmPausedByVis: A.bgmPausedByVis,
      duckLevel: A.duckLevel,
    };
  }

  window.SpotAudio = {
    unlock: unlock, sfx: sfx, startBgm: startBgm, setBgm: setBgm, setSfx: setSfx,
    duck: duck, unduck: unduck, pauseForHidden: pauseForHidden, resumeFromHidden: resumeFromHidden,
    state: state, ensureEl: ensureEl,
  };
})();
