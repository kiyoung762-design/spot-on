/* SPOT ON (스팟온) — spot-the-difference game logic */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var KEYS = { lang: 'spot_lang', bgm: 'spot_bgm', sfx: 'spot_sfx', mode: 'spot_mode', progress: 'spot_progress_v2', unlockAll: 'spot_unlock_all' };
  function load(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(sec) { sec = Math.max(0, Math.floor(sec)); return pad2(Math.floor(sec / 60)) + ':' + pad2(sec % 60); }
  function vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

  var CFG = { TIME: 150, HEARTS: 5, HINTS: 4, WRONG_CD: 400, MAX_ZOOM: 3 };

  var S = {
    ready: false,
    data: null, stages: [], byId: {}, chapters: [], totalPlanned: 30, spotsPerStage: 10,
    lang: load(KEYS.lang, 'ko') || 'ko',
    bgm: load(KEYS.bgm, true) !== false,
    sfx: load(KEYS.sfx, true) !== false,
    mode: load(KEYS.mode, 'heal') === 'challenge' ? 'challenge' : 'heal',
    progress: load(KEYS.progress, {}) || {},
    unlockAll: load(KEYS.unlockAll, false) === true,
    screen: 'title',
    stage: null, spots: [], found: [],
    hintsLeft: CFG.HINTS, hearts: CFG.HEARTS, mistakes: 0, hintsUsed: 0,
    timeLeft: CFG.TIME, elapsed: 0, timerId: null, lastTick: 0,
    active: false, ended: false, cooldownUntil: 0, activeSide: 'a',
    hintIdx: -1, hintEl: null, hintTimer: null,
    view: { s: 1, ox: 0, oy: 0 },
    panel: { w: 0, h: 0 }, sideBySide: false,
    imagesReady: false, runToken: 0,
    toastTimer: null, modalKind: null, modalData: null,
    confettiRAF: 0,
  };

  var el = {};
  ['screen-title', 'screen-gallery', 'screen-play', 'stageArea', 'panelA', 'panelB', 'layerA', 'layerB',
    'imgA', 'imgB', 'overlayA', 'overlayB', 'pStageNo', 'pStageName', 'pCount', 'pDots', 'pTimer', 'pHearts',
    'btnHint', 'pHintCount', 'challengeBox', 'zoomPct', 'foundChips', 'toast', 'modal', 'modalCard', 'confetti',
    'galleryChapters', 'galProgress', 'modeSeg', 'modeDesc', 'titleMeta', 'comingNote', 'fatal', 'galleryScroll',
    'gallerySummary', 'comingCard', 'galToast'
  ].forEach(function (id) { el[id] = document.getElementById(id); });

  /* ---------- i18n ---------- */
  function t(key, vars) {
    var d = window.SPOT_I18N || {};
    var s = (d[S.lang] && d[S.lang][key]) || (d.ko && d.ko[key]) || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), vars[k]); });
    return s;
  }
  function loc(obj) { return obj ? (obj[S.lang] || obj.ko || obj.en || '') : ''; }

  function applyLang() {
    document.documentElement.lang = S.lang;
    document.title = t('docTitle');
    $$('[data-i18n]').forEach(function (n) { n.textContent = t(n.getAttribute('data-i18n')); });
    $$('.lang-btn').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-lang') === S.lang); });
    el.titleMeta.textContent = t('titleMeta', { n: S.stages.length });
    updateAudioUI();
    if (S.screen === 'gallery') renderGallery();
    if (S.screen === 'play' && S.stage) refreshPlayTexts();
    if (S.modalKind) renderModal();
  }
  function setLang(l) {
    if (!window.SPOT_I18N[l] || l === S.lang) return;
    S.lang = l; save(KEYS.lang, l); applyLang();
  }

  /* ---------- audio UI ---------- */
  function updateAudioUI() {
    $$('[data-act="bgm"]').forEach(function (b) {
      b.classList.toggle('on', S.bgm); b.classList.toggle('off', !S.bgm); b.setAttribute('aria-pressed', S.bgm ? 'true' : 'false');
      b.setAttribute('title', t('soundBgm') + (S.bgm ? ' ON' : ' OFF'));
      b.firstElementChild.textContent = '🎵';
    });
    $$('[data-act="sfx"]').forEach(function (b) {
      b.classList.toggle('on', S.sfx); b.classList.toggle('off', !S.sfx); b.setAttribute('aria-pressed', S.sfx ? 'true' : 'false');
      b.setAttribute('title', t('soundSfx') + (S.sfx ? ' ON' : ' OFF'));
      b.firstElementChild.textContent = S.sfx ? '🔊' : '🔇';
    });
  }

  /* ---------- screens ---------- */
  function showScreen(name) {
    S.screen = name;
    ['title', 'gallery', 'play'].forEach(function (n) {
      document.getElementById('screen-' + n).classList.toggle('active', n === name);
    });
    document.body.setAttribute('data-screen', name);
    if (name !== 'play') stopTimer();
  }

  /* ---------- title ---------- */
  function bindTitle() {
    $('#btnStart').addEventListener('click', function () {
      SpotAudio.unlock();
      SpotAudio.startBgm();
      SpotAudio.sfx.click();
      openGallery();
    });
  }

  /* ---------- gallery ---------- */
  function clearedCount() {
    var c = 0;
    S.stages.forEach(function (st) { var p = S.progress[st.id]; if (p && p.stars > 0) c++; });
    return c;
  }
  function isCleared(id) { var p = S.progress[id]; return !!(p && p.stars > 0); }
  function totalStars() {
    var n = 0;
    S.stages.forEach(function (st) { var p = S.progress[st.id]; if (p && p.stars) n += p.stars; });
    return n;
  }
  function firstUnclearedId() {
    for (var i = 0; i < S.stages.length; i++) { var id = S.stages[i].id; if (!isCleared(id)) return id; }
    return null;
  }
  // Sequential unlock: cleared stages, stage 1 and the one next playable stage stay open
  function isUnlocked(st) {
    if (S.unlockAll) return true;
    if (st.id === 1 || isCleared(st.id)) return true;
    return st.id === firstUnclearedId();
  }
  function teaserOf(id) {
    var d = window.SPOT_TEASERS || {};
    var tt = d[id];
    return tt ? (tt[S.lang] || tt.ko || tt.en || '') : '';
  }
  function galToast(msg) {
    var n = el.galToast; if (!n) return;
    n.textContent = msg; n.classList.add('show');
    if (S.galToastTimer) clearTimeout(S.galToastTimer);
    S.galToastTimer = setTimeout(function () { n.classList.remove('show'); }, 2000);
  }
  function openGallery() {
    showScreen('gallery');
    renderGallery();
    el.galleryScroll.scrollTop = 0;
  }
  function starsHtml(n) {
    var out = '';
    for (var i = 1; i <= 3; i++) out += '<i class="' + (i <= n ? 'on' : '') + '">★</i>';
    return '<span class="stars" aria-label="' + t('starAria', { n: n || 0 }) + '">' + out + '</span>';
  }
  function renderSummary() {
    var ts = totalStars(), mx = S.stages.length * 3;
    var pct = mx ? Math.round(ts / mx * 100) : 0;
    el.gallerySummary.innerHTML =
      '<div class="gal-sum-card">' +
        '<div class="gal-sum-top">' +
          '<span class="gal-stars-val">' + esc(t('starCount', { s: ts, m: mx })) + '</span>' +
          '<span class="gal-stars-lab">' + esc(t('starsLabel')) + '</span>' +
          '<button id="btnUnlockToggle" class="unlock-toggle' + (S.unlockAll ? ' on' : '') + '" type="button" aria-pressed="' + (S.unlockAll ? 'true' : 'false') + '">' + esc(t(S.unlockAll ? 'seqUnlock' : 'unlockAll')) + '</button>' +
        '</div>' +
        '<div class="star-bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + mx + '" aria-valuenow="' + ts + '"><i style="width:' + pct + '%"></i></div>' +
        '<div class="bonus-badge">' + esc(t('bonusBadge')) + '</div>' +
      '</div>';
  }
  function renderComingCard() {
    var remain = S.totalPlanned > S.stages.length ? S.totalPlanned - S.stages.length : 0;
    if (!remain) { el.comingCard.innerHTML = ''; return; }
    var ids = [20, 22, 24].filter(function (id) { return S.byId[id]; });
    if (ids.length < 3) ids = S.stages.slice(-3).map(function (s) { return s.id; });
    var tiles = ids.slice(0, 3).map(function (id, i) {
      return '<span class="cc-tile cc-t' + (i + 1) + '"><img src="' + S.byId[id].thumb + '" alt="" draggable="false" loading="lazy"><i aria-hidden="true">🔒</i></span>';
    }).join('');
    el.comingCard.innerHTML =
      '<section class="coming-card" aria-label="' + esc(t('comingTitle')) + '">' +
        '<div class="cc-glow" aria-hidden="true"></div>' +
        '<span class="cc-badge">✨ ' + esc(t('comingBadge')) + '</span>' +
        '<div class="cc-tiles" aria-hidden="true">' + tiles + '</div>' +
        '<h3 class="cc-title">' + esc(t('comingTitle')) + '</h3>' +
        '<p class="cc-sub">' + esc(t('comingSub')) + '</p>' +
        '<span class="cc-dots" aria-hidden="true"><i></i><i></i><i></i></span>' +
      '</section>';
  }
  function renderGallery() {
    el.galProgress.textContent = t('cleared', { c: clearedCount(), n: S.stages.length });
    renderSummary();
    el.galleryChapters.innerHTML = '';
    S.chapters.forEach(function (ch) {
      var sec = document.createElement('section'); sec.className = 'chapter';
      var cStars = 0, cMax = ch.stages.length * 3;
      ch.stages.forEach(function (id) { var p = S.progress[id]; if (p && p.stars) cStars += p.stars; });
      var h = document.createElement('h3'); h.className = 'chapter-title';
      h.innerHTML = '<span class="ch-name">' + esc(loc(ch.title)) + '</span><span class="ch-stars">' + esc(t('chStars', { s: cStars, m: cMax })) + '</span>';
      sec.appendChild(h);
      var sk = 'chStory' + (ch.id || 0), storyTxt = t(sk);
      if (storyTxt && storyTxt !== sk) { var sp = document.createElement('p'); sp.className = 'chapter-story'; sp.textContent = storyTxt; sec.appendChild(sp); }
      var grid = document.createElement('div'); grid.className = 'grid';
      ch.stages.forEach(function (id) { var st = S.byId[id]; if (st) grid.appendChild(stageCard(st)); });
      sec.appendChild(grid); el.galleryChapters.appendChild(sec);
    });
    // stages without a chapter entry (safety for future expansion)
    var placed = {}; S.chapters.forEach(function (c) { c.stages.forEach(function (id) { placed[id] = 1; }); });
    var rest = S.stages.filter(function (st) { return !placed[st.id]; });
    if (rest.length) {
      var grid2 = document.createElement('div'); grid2.className = 'grid grid-rest';
      rest.forEach(function (st) { grid2.appendChild(stageCard(st)); });
      el.galleryChapters.appendChild(grid2);
    }
    renderComingCard();
    el.comingNote.textContent = S.totalPlanned > S.stages.length ? t('comingSoon', { n: S.totalPlanned }) : '';
    updateModeUI();
  }
  function stageCard(st) {
    var p = S.progress[st.id] || { stars: 0, best: null };
    var locked = !isUnlocked(st);
    var nextId = S.unlockAll ? null : firstUnclearedId();
    var isNext = !locked && !isCleared(st.id) && st.id === nextId;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'card' + (p.stars > 0 ? ' cleared' : '') + (locked ? ' locked' : '') + (isNext ? ' next' : '');
    b.setAttribute('data-stage', st.id);
    if (locked) b.setAttribute('data-locked', '1');
    if (isNext) b.setAttribute('data-next', '1');
    if (locked) {
      b.setAttribute('aria-label', t('stageNo', { n: st.id }) + ' ' + t('lockedStage') + ' — ' + teaserOf(st.id));
      b.innerHTML =
        '<span class="card-thumb"><img src="' + st.thumb + '" alt="" draggable="false" loading="lazy" aria-hidden="true">' +
        '<span class="card-no">' + st.id + '</span>' +
        '<span class="card-lock" aria-hidden="true">🔒</span></span>' +
        '<span class="card-info"><b class="card-title card-mystery">???</b>' +
        '<span class="card-sub card-teaser">' + esc(teaserOf(st.id)) + '</span>' +
        '<span class="card-foot"><span class="card-locked-tag">🔒 ' + esc(t('lockedStage')) + '</span></span></span>';
      b.addEventListener('click', function () {
        SpotAudio.unlock(); SpotAudio.sfx.click();
        var need = nextId;
        galToast(need ? t('unlockHint', { n: need }) : t('unlockHint', { n: Math.max(1, st.id - 1) }));
      });
      return b;
    }
    b.setAttribute('aria-label', t('stageNo', { n: st.id }) + ' ' + loc(st.title));
    b.innerHTML =
      '<span class="card-thumb"><img src="' + st.thumb + '" alt="" draggable="false" loading="lazy">' +
      '<span class="card-no">' + st.id + '</span>' +
      (p.stars > 0 ? '<span class="card-check">✓</span>' : '') +
      (isNext ? '<span class="card-next-chip">▶ ' + esc(t('nextChallenge')) + '</span>' : '') +
      '<span class="card-diff d' + st.difficulty.level + '">' + loc(st.difficulty.label) + '</span></span>' +
      '<span class="card-info"><b class="card-title">' + esc(loc(st.title)) + '</b>' +
      '<span class="card-sub">' + esc(loc(st.subtitle)) + '</span>' +
      '<span class="card-foot">' + starsHtml(p.stars) +
      (p.best !== null && p.best !== undefined ? '<em class="card-best">' + t('best') + ' ' + fmtTime(p.best) + '</em>' : '') +
      '</span></span>';
    b.addEventListener('click', function () { SpotAudio.unlock(); SpotAudio.sfx.click(); openStage(st.id); });
    return b;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  function updateModeUI() {
    $$('#modeSeg .seg-btn').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === S.mode); });
    el.modeDesc.textContent = S.mode === 'challenge' ? t('modeChallengeDesc') : t('modeHealDesc');
    $$('#modeSeg .seg-btn').forEach(function (b) {
      var on = b.getAttribute('data-mode') === S.mode;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  function bindGallery() {
    $('#btnGalBack').addEventListener('click', function () {
      SpotAudio.sfx.click(); showScreen('title'); applyLang();
    });
    $$('#modeSeg .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        S.mode = b.getAttribute('data-mode'); save(KEYS.mode, S.mode);
        SpotAudio.sfx.click(); updateModeUI();
      });
    });
    el.gallerySummary.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('#btnUnlockToggle') : null; if (!b) return;
      S.unlockAll = !S.unlockAll; save(KEYS.unlockAll, S.unlockAll);
      SpotAudio.unlock(); SpotAudio.sfx.click();
      renderGallery();
      galToast(t(S.unlockAll ? 'unlockAllToast' : 'seqUnlockToast'));
    });
  }

  /* ---------- play: open stage ---------- */
  function countFound() { var n = 0; for (var i = 0; i < S.found.length; i++) if (S.found[i]) n++; return n; }

  function openStage(id) {
    var st = S.byId[id]; if (!st) return;
    S.stage = st;
    S.spots = st.spots.slice();
    S.found = st.spots.map(function () { return false; });
    S.hintsLeft = CFG.HINTS; S.hearts = CFG.HEARTS; S.mistakes = 0; S.hintsUsed = 0;
    S.timeLeft = CFG.TIME; S.elapsed = 0; S.ended = false; S.active = false; S.imagesReady = false;
    S.view = { s: 1, ox: 0, oy: 0 }; S.hintIdx = -1; S.hintEl = null; S.activeSide = 'a';
    S.cooldownUntil = 0; stopTimer(); clearHintRing(); closeModal(true);
    S.runToken++;
    var token = S.runToken;

    showScreen('play');
    refreshPlayTexts();
    el.overlayA.innerHTML = ''; el.overlayB.innerHTML = '';
    el.toast.classList.remove('show');
    var imgA = el.imgA, imgB = el.imgB;
    imgA.alt = loc(st.title) + ' A'; imgB.alt = loc(st.title) + ' B';
    imgA.src = st.imageA; imgB.src = st.imageB;
    layoutStage(); applyView(); updateHud();

    Promise.all([waitImg(imgA), waitImg(imgB)]).then(function () {
      if (token !== S.runToken) return;
      S.imagesReady = true;
      layoutStage(); applyView();
      startPlay();
    });
  }
  function waitImg(img) {
    return new Promise(function (res) {
      if (img.complete && img.naturalWidth > 0) { res(); return; }
      var done = function () { img.removeEventListener('load', done); img.removeEventListener('error', done); res(); };
      img.addEventListener('load', done); img.addEventListener('error', done);
    });
  }
  function startPlay() {
    S.active = true; S.ended = false; S.lastTick = performance.now();
    stopTimer();
    S.timerId = setInterval(tick, 100);
    updateHud();
    showToast(t('readyToast'), 2000);
  }
  function tick() {
    var now = performance.now();
    if (document.hidden) { S.lastTick = now; return; }
    var dt = Math.min(0.5, (now - S.lastTick) / 1000); S.lastTick = now;
    if (!S.active || S.ended) return;
    S.elapsed += dt;
    if (S.mode === 'challenge') {
      S.timeLeft = Math.max(0, S.timeLeft - dt);
      renderTimer();
      if (S.timeLeft <= 0) {
        S.active = false; S.ended = true; stopTimer();
        setTimeout(function () { if (S.ended) gameOver('time'); }, 300);
      }
    }
  }
  function stopTimer() { if (S.timerId) { clearInterval(S.timerId); S.timerId = null; } }

  function refreshPlayTexts() {
    var st = S.stage; if (!st) return;
    el.pStageNo.textContent = '#' + st.id;
    el.pStageName.textContent = loc(st.title);
    el.pStageName.setAttribute('title', loc(st.title));
    $('#screen-play').setAttribute('data-mode', S.mode);
    el.challengeBox.style.display = S.mode === 'challenge' ? '' : 'none';
    updateHud();
  }

  function updateHud() {
    var total = S.spots.length, f = countFound();
    el.pCount.textContent = t('foundCount', { f: f, t: total });
    // pips
    if (el.pDots.children.length !== total) {
      el.pDots.innerHTML = '';
      for (var i = 0; i < total; i++) { var d = document.createElement('span'); d.className = 'pip'; el.pDots.appendChild(d); }
    }
    for (var k = 0; k < total; k++) el.pDots.children[k].classList.toggle('on', !!S.found[k]);
    // hint
    el.pHintCount.textContent = S.hintsLeft;
    el.btnHint.classList.toggle('disabled', S.hintsLeft <= 0 || !S.active || S.ended);
    // timer + hearts
    if (S.stage) {
      var diff = S.stage.difficulty;
      el.pStageNo.className = 'stage-chip d' + diff.level;
    }
    renderTimer();
    renderHearts();
    renderChips();
  }
  function renderTimer() {
    if (S.mode !== 'challenge') { el.pTimer.textContent = '⏱ --:--'; el.pTimer.classList.remove('low'); return; }
    var secs = Math.ceil(S.timeLeft);
    el.pTimer.textContent = '⏱ ' + fmtTime(secs);
    el.pTimer.classList.toggle('low', S.timeLeft <= 15);
  }
  function renderHearts() {
    if (S.mode !== 'challenge') { el.pHearts.innerHTML = ''; return; }
    var h = '';
    for (var i = 0; i < CFG.HEARTS; i++) h += '<i class="' + (i < S.hearts ? 'on' : 'off') + '">♥</i>';
    el.pHearts.innerHTML = h;
  }
  function renderChips() {
    var f = countFound();
    el.foundChips.innerHTML = '';
    var cap = document.createElement('span'); cap.className = 'chips-cap';
    cap.textContent = t('foundList'); el.foundChips.appendChild(cap);
    if (!f) { var e = document.createElement('span'); e.className = 'chips-empty'; e.textContent = '—'; el.foundChips.appendChild(e); return; }
    var shown = 0;
    for (var i = 0; i < S.spots.length; i++) {
      if (!S.found[i]) continue;
      shown++;
      if (shown > 10) break;
      var c = document.createElement('span'); c.className = 'chip'; c.textContent = loc(S.spots[i].label);
      el.foundChips.appendChild(c);
    }
  }

  /* ---------- zoom & pan (synchronised on both panels) ---------- */
  function clampView() {
    var v = S.view, Wp = S.panel.w, Hp = S.panel.h;
    v.s = clamp(v.s, 1, CFG.MAX_ZOOM);
    if (v.s <= 1.0001) { v.s = 1; v.ox = 0; v.oy = 0; return; }
    v.ox = clamp(v.ox, Wp - Wp * v.s, 0);
    v.oy = clamp(v.oy, Hp - Hp * v.s, 0);
  }
  function applyView() {
    var v = S.view;
    var tf = 'translate3d(' + v.ox.toFixed(2) + 'px,' + v.oy.toFixed(2) + 'px,0) scale(' + v.s.toFixed(4) + ')';
    el.layerA.style.transform = tf; el.layerB.style.transform = tf;
    el.zoomPct.textContent = Math.round(v.s * 100) + '%';
    $$('.zoom-btn').forEach(function (b) {
      var z = parseFloat(b.getAttribute('data-zoom'));
      b.classList.toggle('on', Math.abs(v.s - z) < 0.06);
    });
  }
  function setZoomLevel(ns) {
    ns = clamp(ns, 1, CFG.MAX_ZOOM);
    var Wp = S.panel.w, Hp = S.panel.h;
    if (ns <= 1) { S.view.s = 1; S.view.ox = 0; S.view.oy = 0; }
    else {
      // keep the current view centre anchored
      var cx = (Wp / 2 - S.view.ox) / (Wp * S.view.s);
      var cy = (Hp / 2 - S.view.oy) / (Hp * S.view.s);
      cx = clamp(cx, 0, 1); cy = clamp(cy, 0, 1);
      S.view.s = ns;
      S.view.ox = Wp / 2 - cx * Wp * ns;
      S.view.oy = Hp / 2 - cy * Hp * ns;
    }
    clampView(); applyView();
  }
  function zoomAtPanel(panel, factor, mx, my) {
    var rect = panel.getBoundingClientRect();
    var ns = clamp(S.view.s * factor, 1, CFG.MAX_ZOOM);
    var nx = (mx - S.view.ox) / (rect.width * S.view.s);
    var ny = (my - S.view.oy) / (rect.height * S.view.s);
    S.view.s = ns;
    S.view.ox = mx - nx * rect.width * ns;
    S.view.oy = my - ny * rect.height * ns;
    clampView(); applyView();
  }
  function centerOnSpot(sp, minScale) {
    var Wp = S.panel.w, Hp = S.panel.h;
    var ns = Math.max(S.view.s, minScale || 1.6);
    S.view.s = ns;
    S.view.ox = Wp / 2 - sp.x * Wp * ns;
    S.view.oy = Hp / 2 - sp.y * Hp * ns;
    clampView(); applyView();
  }
  function spotVisible(sp) {
    var Wp = S.panel.w, Hp = S.panel.h;
    var px = sp.x * Wp * S.view.s + S.view.ox, py = sp.y * Hp * S.view.s + S.view.oy;
    var mx = sp.rx * Wp * S.view.s, my = sp.ry * Hp * S.view.s;
    return px - mx >= 0 && px + mx <= Wp && py - my >= 0 && py + my <= Hp;
  }

  function layoutStage() {
    var area = el.stageArea;
    var aw = area.clientWidth, ah = area.clientHeight;
    if (!aw || !ah) return;
    var gap = aw < 700 ? 8 : 14;
    var side = (aw >= 700 && aw > ah * 1.1);
    var pw, ph;
    if (side) {
      pw = Math.floor((aw - gap) / 2);
      ph = Math.floor(pw * 3 / 4);
      if (ph > ah) { ph = ah; pw = Math.floor(ph * 4 / 3); }
    } else {
      pw = aw;
      ph = Math.floor(pw * 3 / 4);
      var maxH = Math.floor((ah - gap) / 2);
      if (ph > maxH) { ph = maxH; pw = Math.floor(ph * 4 / 3); }
    }
    S.sideBySide = side;
    S.panel = { w: pw, h: ph };
    el.stageArea.classList.toggle('row', side);
    el.stageArea.classList.toggle('col', !side);
    el.stageArea.style.gap = gap + 'px';
    [el.panelA, el.panelB].forEach(function (p) { p.style.width = pw + 'px'; p.style.height = ph + 'px'; });
    clampView(); applyView();
  }

  /* ---------- rings / particles ---------- */
  function makeRing(sp, cls) {
    var r = document.createElement('div');
    r.className = 'ring ' + (cls || '');
    r.style.left = ((sp.x - sp.rx) * 100).toFixed(3) + '%';
    r.style.top = ((sp.y - sp.ry) * 100).toFixed(3) + '%';
    r.style.width = (sp.rx * 2 * 100).toFixed(3) + '%';
    r.style.height = (sp.ry * 2 * 100).toFixed(3) + '%';
    return r;
  }
  function sparkle(ov, nx, ny) {
    var N = 16;
    var cols = ['#ffd75e', '#6ff5c9', '#ffffff', '#ffb347', '#ff8aa0'];
    for (var i = 0; i < N; i++) {
      var s = document.createElement('span');
      s.className = 'spark';
      var ang = (Math.PI * 2 * i) / N + Math.random() * 0.5;
      var dist = 26 + Math.random() * 62;
      s.style.left = (nx * 100) + '%'; s.style.top = (ny * 100) + '%';
      s.style.setProperty('--dx', (Math.cos(ang) * dist).toFixed(1) + 'px');
      s.style.setProperty('--dy', (Math.sin(ang) * dist).toFixed(1) + 'px');
      s.style.background = cols[i % cols.length];
      s.style.boxShadow = '0 0 8px ' + cols[i % cols.length];
      s.style.animationDelay = (Math.random() * 80).toFixed(0) + 'ms';
      ov.appendChild(s);
      (function (node) { setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 1100); })(s);
    }
  }

  /* ---------- hit detection ---------- */
  function handleTap(side, clientX, clientY) {
    if (!S.active || S.ended || !S.imagesReady) return;
    var panel = side === 'b' ? el.panelB : el.panelA;
    var rect = panel.getBoundingClientRect();
    var rx = clientX - rect.left, ry = clientY - rect.top;
    var v = S.view;
    var nx = (rx - v.ox) / (rect.width * v.s);
    var ny = (ry - v.oy) / (rect.height * v.s);
    S.activeSide = side;
    if (nx < -0.02 || nx > 1.02 || ny < -0.02 || ny > 1.02) return;
    var best = -1, bestD = Infinity;
    for (var i = 0; i < S.spots.length; i++) {
      if (S.found[i]) continue;
      var sp = S.spots[i];
      var dx = (nx - sp.x) / sp.rx, dy = (ny - sp.y) / sp.ry;
      var d2 = dx * dx + dy * dy;
      if (d2 <= 1 && d2 < bestD) { bestD = d2; best = i; }
    }
    if (best >= 0) foundSpot(best, side, nx, ny);
    else {
      var now = performance.now();
      if (now < S.cooldownUntil) return;
      wrongTap(side, nx, ny, now);
    }
  }

  function foundSpot(idx, side, nx, ny) {
    S.found[idx] = true;
    var sp = S.spots[idx];
    var ra = makeRing(sp, 'found'), rb = makeRing(sp, 'found');
    (side === 'a' ? ra : rb).classList.add('pop');
    el.overlayA.appendChild(ra); el.overlayB.appendChild(rb);
    var ov = side === 'b' ? el.overlayB : el.overlayA;
    sparkle(ov, nx, ny);
    var n = countFound();
    SpotAudio.sfx.chime(n - 1);
    vibrate([18, 30, 50]);
    if (S.hintIdx === idx) clearHintRing();
    updateHud();
    if (n >= S.spots.length) {
      S.active = false;
      setTimeout(function () { if (countFound() >= S.spots.length && !S.ended) stageClear(); }, 560);
    }
  }

  function wrongTap(side, nx, ny, now) {
    S.cooldownUntil = now + CFG.WRONG_CD;
    S.mistakes++;
    var ov = side === 'b' ? el.overlayB : el.overlayA;
    var x = document.createElement('div');
    x.className = 'xmark'; x.textContent = '✕';
    x.style.left = (nx * 100) + '%'; x.style.top = (ny * 100) + '%';
    ov.appendChild(x);
    setTimeout(function () { if (x.parentNode) x.parentNode.removeChild(x); }, 760);
    var p = side === 'b' ? el.panelB : el.panelA;
    p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake');
    setTimeout(function () { p.classList.remove('shake'); }, 420);
    SpotAudio.sfx.wrong();
    vibrate(110);
    if (S.mode === 'challenge') {
      S.hearts = Math.max(0, S.hearts - 1);
      renderHearts();
      var hEl = el.pHearts; hEl.classList.remove('hit'); void hEl.offsetWidth; hEl.classList.add('hit');
      if (S.hearts <= 0) {
        S.active = false; S.ended = true; stopTimer();
        setTimeout(function () { gameOver('hearts'); }, 650);
      }
    }
  }

  /* ---------- hint ---------- */
  function clearHintRing() {
    if (S.hintEl && S.hintEl.parentNode) S.hintEl.parentNode.removeChild(S.hintEl);
    S.hintEl = null; S.hintIdx = -1;
    if (S.hintTimer) { clearTimeout(S.hintTimer); S.hintTimer = null; }
  }
  function useHint() {
    if (!S.active || S.ended || !S.imagesReady) return;
    if (S.hintsLeft <= 0) { showToast(t('hintNone'), 1500); return; }
    var rem = [];
    for (var i = 0; i < S.spots.length; i++) if (!S.found[i]) rem.push(i);
    if (!rem.length) return;
    var idx = rem[Math.floor(Math.random() * rem.length)];
    S.hintsLeft--; S.hintsUsed++;
    SpotAudio.sfx.hint();
    var sp = S.spots[idx];
    if (!spotVisible(sp)) centerOnSpot(sp, 1.6);
    clearHintRing();
    var ov = S.activeSide === 'b' ? el.overlayB : el.overlayA;
    var ring = makeRing(sp, 'hint-ring');
    ov.appendChild(ring);
    S.hintEl = ring; S.hintIdx = idx;
    S.hintTimer = setTimeout(function () { clearHintRing(); }, 2600);
    updateHud();
    showToast(t('hintOn'), 1600);
  }

  /* ---------- toast ---------- */
  function showToast(msg, ms) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    if (S.toastTimer) clearTimeout(S.toastTimer);
    S.toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, ms || 1800);
  }

  /* ---------- clear / game over ---------- */
  function stageClear() {
    if (S.ended) return;
    S.ended = true; S.active = false; stopTimer(); clearHintRing();
    var st = S.stage;
    var timeUsed = S.mode === 'challenge' ? Math.max(0, CFG.TIME - S.timeLeft) : S.elapsed;
    timeUsed = Math.round(timeUsed * 10) / 10;
    var heartsLost = CFG.HEARTS - S.hearts;
    var stars = 3;
    if (S.hintsUsed > 0) stars -= 1;
    if (heartsLost >= 2) stars -= 1;
    if (S.hintsUsed >= 3) stars = 1;
    stars = clamp(stars, 1, 3);
    var prev = S.progress[st.id] || { stars: 0, best: null };
    var newRec = (stars > prev.stars) || (stars === prev.stars && (prev.best === null || prev.best === undefined || timeUsed < prev.best));
    var np = { stars: Math.max(prev.stars || 0, stars), best: (prev.best === null || prev.best === undefined) ? timeUsed : Math.min(prev.best, timeUsed) };
    S.progress[st.id] = np; save(KEYS.progress, S.progress);

    var idx = S.stages.findIndex(function (s) { return s.id === st.id; });
    var next = idx >= 0 && idx + 1 < S.stages.length ? S.stages[idx + 1].id : null;
    var allClear = S.stages.every(function (s) { return S.progress[s.id] && S.progress[s.id].stars > 0; });
    S.modalData = { kind: 'clear', stars: stars, time: timeUsed, newRec: newRec, best: np.best, next: next, allClear: allClear };
    S.modalKind = 'clear';
    renderModal();
    SpotAudio.sfx.clear();
    SpotAudio.duck(0.25);
    vibrate([30, 50, 30, 50, 90]);
    launchConfetti();
  }

  function gameOver(reason) {
    S.ended = true; S.active = false; stopTimer(); clearHintRing();
    S.modalData = { kind: 'over', reason: reason };
    S.modalKind = 'over';
    renderModal();
    SpotAudio.sfx.over();
    SpotAudio.duck(0.2);
    vibrate([60, 60, 120]);
  }

  function nextLineHtml(d) {
    if (d.next && S.byId[d.next]) {
      var nst = S.byId[d.next];
      return '<div class="mc-next"><span class="mc-next-label">' + esc(t('nextStageLine', { title: loc(nst.title) })) + '</span>' +
        '<em class="mc-next-teaser">' + esc(teaserOf(nst.id)) + '</em></div>';
    }
    return '<div class="mc-next mc-next-coming"><span class="mc-next-label">' + esc(t('nextChapterLine', { title: t('comingTitle') })) + '</span>' +
      '<em class="mc-next-teaser">' + esc(t('comingSub')) + '</em></div>';
  }

  function renderModal() {
    if (!S.modalKind || !S.modalData) return;
    var d = S.modalData, html = '';
    if (d.kind === 'clear') {
      var stHtml = '';
      for (var i = 1; i <= 3; i++) stHtml += '<span class="mstar' + (i <= d.stars ? ' on' : '') + '" style="animation-delay:' + (i * 0.18 + 0.15) + 's">★</span>';
      html =
        '<div class="mc-icon">🏆</div>' +
        '<h3 class="mc-title">' + esc(t(d.allClear ? 'allClearTitle' : 'clearTitle')) + '</h3>' +
        '<p class="mc-sub">' + esc(d.allClear ? t('allClearSub') : t('clearSub')) + '</p>' +
        '<div class="mc-stars">' + stHtml + '</div>' +
        '<div class="mc-stats">' +
        '<div><b>' + fmtTime(d.time) + '</b><span>' + esc(t('timeLabel')) + '</span></div>' +
        '<div><b>' + S.hintsUsed + '</b><span>' + esc(t('statHints')) + '</span></div>' +
        '<div><b>' + S.mistakes + '</b><span>' + esc(t('statMiss')) + '</span></div>' +
        '</div>' +
        '<p class="mc-best">' + esc(t('bestLabel')) + ' <b>' + fmtTime(d.best) + '</b>' +
        (d.newRec ? ' <span class="badge-new">' + esc(t('newRecord')) + '</span>' : '') + '</p>' +
        nextLineHtml(d) +
        '<div class="mc-actions">' +
        (d.next ? '<button class="btn btn-primary btn-next" type="button" data-mc="next">' + esc(t('nextStage')) + ' →</button>' : '') +
        '<button class="btn btn-ghost" type="button" data-mc="retry">' + esc(t('retry')) + '</button>' +
        '<button class="btn btn-ghost" type="button" data-mc="gallery">' + esc(t('toGallery')) + '</button>' +
        '</div>';
    } else {
      var timeUp = d.reason === 'time';
      html =
        '<div class="mc-icon">' + (timeUp ? '⏰' : '💔') + '</div>' +
        '<h3 class="mc-title">' + esc(t(timeUp ? 'timeUp' : 'heartsOut')) + '</h3>' +
        '<p class="mc-sub">' + esc(t(timeUp ? 'timeUpSub' : 'heartsOutSub')) + '</p>' +
        '<div class="mc-stats">' +
        '<div><b>' + countFound() + ' / ' + S.spots.length + '</b><span>' + esc(t('foundList')) + '</span></div>' +
        '<div><b>' + S.hintsUsed + '</b><span>' + esc(t('statHints')) + '</span></div>' +
        '<div><b>' + S.mistakes + '</b><span>' + esc(t('statMiss')) + '</span></div>' +
        '</div>' +
        '<div class="mc-actions">' +
        '<button class="btn btn-primary" type="button" data-mc="retry">' + esc(t('retryStage')) + '</button>' +
        '<button class="btn btn-ghost" type="button" data-mc="gallery">' + esc(t('toGallery')) + '</button>' +
        '</div>';
    }
    el.modalCard.innerHTML = html;
    el.modal.classList.remove('hidden');
    el.modal.setAttribute('data-kind', d.kind);
    // count-up star pop
    setTimeout(function () {
      var ms = el.modalCard.querySelectorAll('.mstar.on');
      ms.forEach(function (n) { n.classList.add('pop'); });
    }, 60);
  }

  function closeModal(silent) {
    el.modal.classList.add('hidden');
    el.modal.classList.remove('data-kind');
    el.modal.removeAttribute('data-kind');
    S.modalKind = null; S.modalData = null;
    stopConfetti();
  }
  function bindModal() {
    el.modal.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-mc]') : null;
      if (!b) return;
      var act = b.getAttribute('data-mc');
      SpotAudio.sfx.click(); SpotAudio.unduck();
      if (act === 'next' && S.modalData && S.modalData.next) openStage(S.modalData.next);
      else if (act === 'retry' && S.stage) openStage(S.stage.id);
      else if (act === 'gallery') { closeModal(); openGallery(); }
    });
  }

  /* ---------- confetti ---------- */
  function stopConfetti() {
    if (S.confettiRAF) cancelAnimationFrame(S.confettiRAF);
    S.confettiRAF = 0;
    var cv = el.confetti;
    if (cv) { var ctx = cv.getContext('2d'); if (ctx) ctx.clearRect(0, 0, cv.width, cv.height); }
  }
  function launchConfetti() {
    var cv = el.confetti; var ctx = cv.getContext('2d');
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var W = window.innerWidth, H = window.innerHeight;
    cv.width = Math.floor(W * dpr); cv.height = Math.floor(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var cols = ['#ffcf5c', '#ff7a94', '#5ff0c0', '#8b7bff', '#ffb347', '#ffffff'];
    var parts = [];
    for (var i = 0; i < 150; i++) {
      parts.push({
        x: Math.random() * W, y: -20 - Math.random() * H * 0.45,
        vx: (Math.random() - 0.5) * 2.4, vy: 2 + Math.random() * 3.4,
        w: 6 + Math.random() * 7, h: 8 + Math.random() * 8,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.28,
        c: cols[i % cols.length], shape: Math.random() < 0.32 ? 'circle' : 'rect',
        sway: Math.random() * 6.28
      });
    }
    var t0 = performance.now();
    if (S.confettiRAF) cancelAnimationFrame(S.confettiRAF);
    function frame(now) {
      var tm = (now - t0) / 1000;
      ctx.clearRect(0, 0, W, H);
      var alive = 0;
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        p.x += p.vx + Math.sin(tm * 3 + p.sway) * 0.9; p.y += p.vy; p.vy += 0.03; p.rot += p.vr;
        if (p.y < H + 40) alive++;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, 1 - tm / 4.0); ctx.fillStyle = p.c;
        if (p.shape === 'circle') { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, 6.2832); ctx.fill(); }
        else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (tm < 4.0 && alive > 0 && S.modalKind === 'clear') S.confettiRAF = requestAnimationFrame(frame);
      else { ctx.clearRect(0, 0, W, H); S.confettiRAF = 0; }
    }
    S.confettiRAF = requestAnimationFrame(frame);
  }

  /* ---------- pointer input on panels ---------- */
  function bindPanel(panel, side) {
    var pointers = new Map();
    var startInfo = null, pinch = null;

    function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

    panel.addEventListener('pointerdown', function (e) {
      if (!S.active || S.ended) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try { panel.setPointerCapture(e.pointerId); } catch (err) {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      e.preventDefault();
      if (pointers.size === 1) {
        startInfo = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, lastX: e.clientX, lastY: e.clientY };
      } else if (pointers.size === 2) {
        var pts = Array.from(pointers.values());
        pinch = { d0: Math.max(1, dist(pts[0], pts[1])), s0: S.view.s, ox0: S.view.ox, oy0: S.view.oy,
          mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 } };
        if (startInfo) startInfo.moved = true;
      }
    });

    panel.addEventListener('pointermove', function (e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1 && startInfo) {
        var dx = e.clientX - startInfo.lastX, dy = e.clientY - startInfo.lastY;
        startInfo.lastX = e.clientX; startInfo.lastY = e.clientY;
        if (Math.hypot(e.clientX - startInfo.x, e.clientY - startInfo.y) > 8) startInfo.moved = true;
        if (startInfo.moved && S.view.s > 1) {
          S.view.ox += dx; S.view.oy += dy; clampView(); applyView();
        }
      } else if (pointers.size === 2 && pinch) {
        var pts = Array.from(pointers.values());
        var d = Math.max(1, dist(pts[0], pts[1]));
        var ns = clamp(pinch.s0 * (d / pinch.d0), 1, CFG.MAX_ZOOM);
        var rect = panel.getBoundingClientRect();
        var mx = pinch.mid.x - rect.left, my = pinch.mid.y - rect.top;
        var nx = (mx - pinch.ox0) / (rect.width * pinch.s0);
        var ny = (my - pinch.oy0) / (rect.height * pinch.s0);
        S.view.s = ns;
        S.view.ox = mx - nx * rect.width * ns;
        S.view.oy = my - ny * rect.height * ns;
        clampView(); applyView();
      }
    });

    function endPointer(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0 && startInfo) {
        var dur = performance.now() - startInfo.t;
        var info = startInfo; startInfo = null;
        if (!info.moved && dur < 700 && e.type === 'pointerup') handleTap(side, e.clientX, e.clientY);
        else if (info.moved && pinch === null && pointers.size === 0) { /* pan finished */ }
      }
    }
    panel.addEventListener('pointerup', endPointer);
    panel.addEventListener('pointercancel', endPointer);

    panel.addEventListener('wheel', function (e) {
      if (!S.active || S.ended) return;
      e.preventDefault();
      var rect = panel.getBoundingClientRect();
      zoomAtPanel(panel, e.deltaY < 0 ? 1.18 : 1 / 1.18, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });

    panel.addEventListener('dblclick', function (e) {
      if (!S.active || S.ended) return;
      var rect = panel.getBoundingClientRect();
      if (S.view.s > 1.05) setZoomLevel(1);
      else zoomAtPanel(panel, 2 / S.view.s, e.clientX - rect.left, e.clientY - rect.top);
    });
  }

  /* ---------- global bindings ---------- */
  function bindGlobal() {
    bindTitle(); bindGallery(); bindModal();
    bindPanel(el.panelA, 'a'); bindPanel(el.panelB, 'b');

    $$('[data-lang]').forEach(function (b) {
      b.addEventListener('click', function () { SpotAudio.unlock(); SpotAudio.sfx.click(); setLang(b.getAttribute('data-lang')); });
    });
    $$('[data-act]').forEach(function (b) {
      b.addEventListener('click', function () {
        SpotAudio.unlock();
        var act = b.getAttribute('data-act');
        if (act === 'bgm') {
          S.bgm = !S.bgm; save(KEYS.bgm, S.bgm); SpotAudio.setBgm(S.bgm);
          if (S.bgm && S.screen !== 'title') SpotAudio.sfx.click();
        } else if (act === 'sfx') {
          S.sfx = !S.sfx; save(KEYS.sfx, S.sfx); SpotAudio.setSfx(S.sfx);
          if (S.sfx) SpotAudio.sfx.click();
        }
        updateAudioUI();
      });
    });
    $$('.zoom-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        SpotAudio.sfx.click();
        setZoomLevel(parseFloat(b.getAttribute('data-zoom')));
      });
    });
    el.btnHint.addEventListener('click', function () { SpotAudio.unlock(); useHint(); });
    $('#btnPlayBack').addEventListener('click', function () {
      SpotAudio.sfx.click(); SpotAudio.unduck();
      closeModal(true); stopTimer(); S.active = false; S.runToken++;
      openGallery();
    });

    window.addEventListener('resize', function () { if (S.screen === 'play') layoutStage(); });
    window.addEventListener('orientationchange', function () { setTimeout(function () { if (S.screen === 'play') layoutStage(); }, 200); });
    if (window.ResizeObserver) {
      try { new ResizeObserver(function () { if (S.screen === 'play') layoutStage(); }).observe(el.stageArea); } catch (e) {}
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { SpotAudio.pauseForHidden(); }
      else { SpotAudio.resumeFromHidden(); S.lastTick = performance.now(); }
    });

    // global keyboard shortcuts (desktop): 1 = 1x, 2 = 2x, H = hint, Esc = back
    window.addEventListener('keydown', function (e) {
      if (S.screen !== 'play') return;
      if (e.key === '1') setZoomLevel(1);
      else if (e.key === '2') setZoomLevel(2);
      else if (e.key === 'h' || e.key === 'H') useHint();
    });
  }

  function showFatal(msg) {
    el.fatal.textContent = msg;
    el.fatal.classList.remove('hidden');
  }

  /* ---------- init ---------- */
  function init() {
    SpotAudio.setBgm(S.bgm); SpotAudio.setSfx(S.sfx);
    bindGlobal();
    applyLang();
    fetch('stages.json').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      S.data = data;
      S.stages = data.stages || [];
      S.spotsPerStage = data.spotsPerStage || 10;
      S.totalPlanned = data.totalPlanned || S.stages.length;
      S.chapters = data.chapters || [];
      S.byId = {};
      S.stages.forEach(function (st) { S.byId[st.id] = st; });
      S.ready = true;
      document.body.classList.add('ready');
      applyLang();
    }).catch(function (err) {
      showFatal(t('notFound') + ' (' + (err && err.message ? err.message : err) + ')');
    });
  }

  /* ---------- test / debug hook ---------- */
  window.__spoton = {
    snapshot: function () {
      var audio = window.SpotAudio ? SpotAudio.state() : {};
      return {
        ready: S.ready, screen: S.screen, lang: S.lang, mode: S.mode,
        stagesOpen: S.stages.length, totalPlanned: S.totalPlanned, spotsPerStage: S.spotsPerStage,
        stageId: S.stage ? S.stage.id : null,
        stageTitle: S.stage ? loc(S.stage.title) : null,
        totalSpots: S.spots.length, foundCount: countFound(), found: S.found.slice(),
        spots: S.spots.map(function (sp) { return { x: sp.x, y: sp.y, rx: sp.rx, ry: sp.ry, label: loc(sp.label) }; }),
        hintsLeft: S.hintsLeft, hintsUsed: S.hintsUsed, hearts: S.hearts, timeLeft: Math.round(S.timeLeft * 100) / 100,
        elapsed: Math.round(S.elapsed * 100) / 100, mistakes: S.mistakes,
        active: S.active, ended: S.ended, imagesReady: S.imagesReady,
        view: { s: S.view.s, ox: Math.round(S.view.ox * 100) / 100, oy: Math.round(S.view.oy * 100) / 100 },
        panel: { w: S.panel.w, h: S.panel.h }, sideBySide: S.sideBySide,
        modal: S.modalKind, modalData: S.modalData ? JSON.parse(JSON.stringify(S.modalData)) : null,
        progress: JSON.parse(JSON.stringify(S.progress)),
        audio: audio,
        hintActive: !!S.hintEl, hintIdx: S.hintIdx, activeSide: S.activeSide,
        scroll: {
          docW: document.documentElement.scrollWidth, docH: document.documentElement.scrollHeight,
          winW: window.innerWidth, winH: window.innerHeight,
          bodyW: document.body.scrollWidth, bodyH: document.body.scrollHeight
        },
        titleMeta: el.titleMeta.textContent, galProgress: el.galProgress.textContent,
        footer: $('.screen.active .footer') ? $('.screen.active .footer').textContent : '',
        docTitle: document.title, htmlLang: document.documentElement.lang
      };
    },
    // helpers that do not alter game rules — used by automated tests only
    tapNorm: function (side, nx, ny) {
      var panel = side === 'b' ? el.panelB : el.panelA;
      var rect = panel.getBoundingClientRect();
      var v = S.view;
      var cx = rect.left + nx * rect.width * v.s + v.ox;
      var cy = rect.top + ny * rect.height * v.s + v.oy;
      handleTap(side, cx, cy);
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
