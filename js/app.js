'use strict';
/* Mesh 3 — one song in focus at a time.
   Djay (one page): left, the song playing with its coloured waveform, Serato cues and the mixes you know;
   right, every other song with search, filter and order in place.
   Transition (one page): the song to transition from → arrow and notes → the song to transition into.
   Rate (one page): left, the songs (to rate / rated / all); right, the ratings for the one in focus.
   The menu lives in one hidden layer that replaces the page. */
(() => {
  const player = $('#player');
  const S = {
    view: 'deck', now: null, history: [], open: null,
    mcols: Prefs.get('mcols'), msort: Prefs.get('msort'), colPick: null,
    rate: { drafts: new Map(), filter: Prefs.get('rateFilter'), q: '', busy: false },
    mix: { from: null, into: null, active: 'from', q: '', note: '', limit: 100 },
    layer: null, notice: null,
  };

  /* ================================================================ song info */
  function info(path) {
    const e = Library.get(path), s = MeshStore.byPath.get(path);
    const o = e ? { ...e } : s ? { title: s.title, artist: s.artist, album: '', bpm: s.bpm ?? null, k: KeyRules.parse(s.key), keyRaw: s.key || '', rating: Scheme.empty(), comment: '', flac: false, cues: [], duration: null }
      : { title: path.split('/').pop(), artist: '', bpm: null, k: null, keyRaw: '', rating: Scheme.empty(), comment: '', flac: false, cues: [] };
    o.path = path; o.title = o.title || path.split('/').pop(); o.artist = o.artist || 'Unknown artist';
    o.song = s || null; o.entry = e || null;
    const d = S.rate.drafts.get(path);
    if (d) { o.rating = d.rating; o.comment = d.comment; o.draft = true; }
    return o;
  }
  const keyLabel = k => !k ? '' : Prefs.get('notation') === 'names' ? k.name : k.cam;
  const keyText = i => i.k ? keyLabel(i.k) : i.keyRaw || '';
  const flags = r => (Scheme.isHot(r) ? ICON.fire : '') + (Scheme.isCold(r) ? ICON.cold : '');
  const pct = b => !b ? '' : (b.abs < 0.05 ? 'same tempo' : `${b.pct >= 0 ? '+' : '−'}${b.abs.toFixed(1)}%`) + (b.mode ? ' ' + b.mode : '');
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
  const moveWord = mv => mv.tier === 'unknown' ? 'key unknown' : mv.tier === 'off' ? 'off-wheel' : mv.word.toLowerCase();

  /* artwork, loaded when it scrolls near */
  const artHTML = p => `<span class="art" data-art="${esc(p)}"></span>`;
  const artIO = new IntersectionObserver(es => { for (const en of es) if (en.isIntersecting) { artIO.unobserve(en.target); fillArt(en.target); } }, { rootMargin: '400px' });
  function fillArt(el) {
    Library.art(el.dataset.art).then(u => {
      if (!u || !el.isConnected || el.firstChild) return;
      const img = new Image(); img.alt = ''; img.decoding = 'async'; img.onload = () => el.classList.add('loaded'); img.src = u; el.appendChild(img);
    });
  }
  const hydrate = (root = document) => $$('[data-art]:not([data-h])', root).forEach(el => { el.dataset.h = 1; artIO.observe(el); });

  /* ================================================================ toast */
  let toastT;
  function toast(msg, { bad = false, action, ms = 3200 } = {}) {
    const t = $('#toast');
    t.textContent = msg; t.classList.toggle('bad', bad);
    if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { t.classList.remove('on'); action.run(); }; t.appendChild(b); }
    t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), action ? 6500 : ms);
  }

  /* ================================================================ focus follows pointer and keyboard */
  function setOn(list, it) {
    list.classList.add('has-on');
    $$(':scope > .it.on', list).forEach(x => x !== it && x.classList.remove('on'));
    it?.classList.add('on');
  }
  function clearOn(list) { list.classList.remove('has-on'); $$(':scope > .it.on', list).forEach(x => x.classList.remove('on')); }
  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const list = e.target.closest('.list');
    $$('.list.has-on').forEach(l => l !== list && !l.contains(document.activeElement) && clearOn(l));
    if (list) setOn(list, e.target.closest('.list > .it'));
  });
  document.addEventListener('pointerout', e => { const l = e.target.closest?.('.list'); if (l && !l.contains(e.relatedTarget) && !l.contains(document.activeElement)) clearOn(l); });
  document.addEventListener('focusin', e => {
    const list = e.target.closest?.('.list');
    $$('.list.has-on').forEach(l => l !== list && clearOn(l));
    if (list) setOn(list, e.target.closest('.list > .it'));
  });

  /* ================================================================ player */
  let curURL = null, loadTok = 0;
  const Player = {
    async load(path, { autoplay = !player.paused, at = 0 } = {}) {
      const tok = ++loadTok;
      player.pause();
      if (curURL) { URL.revokeObjectURL(curURL); curURL = null; }
      S.now = path; S.open = null;
      const e = Library.get(path);
      render();
      if (!e) { player.removeAttribute('src'); player.load(); if (Library.scan.state === 'done') toast('That file is no longer in the folder.', { bad: true }); return; }
      try {
        const f = await e.handle.getFile();
        if (tok !== loadTok) return;
        curURL = URL.createObjectURL(f); player.src = curURL;
        if (at) player.addEventListener('loadedmetadata', () => { player.currentTime = Math.min(at, player.duration || at); }, { once: true });
        if (autoplay) await player.play().catch(() => {});
      } catch (err) { toast('Could not load the audio: ' + err.message, { bad: true }); }
      syncTransport();
    },
    stop() { ++loadTok; player.pause(); player.removeAttribute('src'); player.load(); if (curURL) { URL.revokeObjectURL(curURL); curURL = null; } },
    toggle() { if (!player.src) return; player.paused ? player.play().catch(() => {}) : player.pause(); },
    seek(t) { if (!player.src || !isFinite(t)) return; player.currentTime = Math.max(0, Math.min(player.duration || t, t)); drawWaves(); syncTime(); },
    skip(s) { Player.seek(player.currentTime + s); },
    /* Let go of the file before it is rewritten; returns a function that loads it again at the same spot. */
    release() {
      const path = S.now, playing = !player.paused, at = player.currentTime;
      Player.stop();
      return () => Player.load(path, { autoplay: playing, at });
    },
  };
  /* Go to a new song in the deck, remembering where you came from. */
  function take(path, { autoplay } = {}) {
    if (S.now && S.now !== path) { S.history.push(S.now); if (S.history.length > 200) S.history.shift(); }
    S.view = 'deck';
    Player.load(path, { autoplay: autoplay ?? !player.paused });
    scrollTo(0, 0);
  }
  function back() { const p = S.history.pop(); if (p) { Player.load(p); scrollTo(0, 0); } }
  /* Reset Djay: an empty deck and no history. Undo brings the set back. */
  function newSet() {
    const was = { now: S.now, history: S.history.slice(), at: player.currentTime };
    if (!was.now) return;
    Player.stop(); S.now = null; S.history = []; S.open = null; S.view = 'deck';
    closeLayer(true); render(); scrollTo(0, 0);
    toast('Djay reset. Pick the first song.', { action: { label: 'Undo', run: () => { S.history = was.history; Player.load(was.now, { autoplay: false, at: was.at }); } } });
  }

  function syncTime() {
    const d = player.duration || (S.now ? info(S.now).duration : 0) || 0;
    $$('.js-time').forEach(x => x.textContent = `${fmtT(player.currentTime || 0)} / ${fmtT(d)}`);
  }
  function syncTransport() {
    $$('.js-play').forEach(b => { b.innerHTML = player.paused ? ICON.play : ICON.pause; b.setAttribute('aria-label', player.paused ? 'Play' : 'Pause'); b.disabled = !player.src; });
    syncTime(); drawWaves();
  }
  ['play', 'pause', 'ended', 'loadedmetadata', 'emptied'].forEach(ev => player.addEventListener(ev, syncTransport));
  player.addEventListener('timeupdate', syncTime);
  player.addEventListener('error', () => { if (player.getAttribute('src')) toast('This browser can’t play that file.', { bad: true }); });
  (function tick() { if (!player.paused) drawWaves(); requestAnimationFrame(tick); })();

  /* ================================================================ waveform: 8 bars around a fixed playhead, scrolling like a DJ deck.
     Coloured like Serato (red lows, green mids, blue highs), bar lines from Serato's beatgrid, Serato cues on it.
     A thin line under it shows where you are in the whole song. */
  const BARS = 8;
  const waveHTML = i => `<div class="wave" data-wave="${esc(i.path)}">
      <canvas class="zoom" aria-label="Waveform, ${BARS} bars around the playhead. Drag to move through the song."></canvas>
      <canvas class="pos" aria-label="Position in the whole song. Click or drag to jump."></canvas>
      <div class="cues"></div><span class="pending mono">reading the waveform</span></div>`;
  const waveRO = new ResizeObserver(es => es.forEach(en => drawWave(en.target)));
  const nowT = el => S.now === el.dataset.wave && player.getAttribute('src') ? player.currentTime : 0;
  const durOf = el => (S.now === el.dataset.wave && player.duration) || el._dur || el._w?.duration || 0;
  function winOf(el) {
    const bpm = Serato.gridBpm(el._grid) || el._bpm || 120;
    return BARS * 4 * 60 / bpm;
  }
  function mountWaves(root) {
    $$('[data-wave]:not([data-m])', root).forEach(el => {
      el.dataset.m = 1;
      const path = el.dataset.wave, e = Library.get(path);
      el._w = Wave.overview(e); el._dur = e?.duration || 0; el._grid = e?.grid || null; el._bpm = e?.bpm || null;
      placeCues(el); drawWave(el); waveRO.observe(el);
      if (!e) { $('.pending', el).textContent = ''; return; }
      Wave.get(e).then(r => {
        if (!el.isConnected) return;
        $('.pending', el).textContent = r || el._w ? '' : 'no waveform for this file';
        if (r) { el._w = r; el._dur = el._dur || r.duration; placeCues(el); drawWave(el); }
      });
      const ensure = async () => { if (S.now !== path) await Player.load(path, { autoplay: false }); };
      /* zoomed view: drag moves the song under the playhead; a click without dragging jumps to that spot */
      const z = $('canvas.zoom', el);
      z.onpointerdown = async ev => {
        await ensure();
        z.setPointerCapture(ev.pointerId);
        const x0 = ev.clientX, t0 = player.currentTime, pps = z.clientWidth / winOf(el);
        let moved = false;
        z.onpointermove = m => { if (Math.abs(m.clientX - x0) > 3) moved = true; if (moved) Player.seek(t0 - (m.clientX - x0) / pps); };
        z.onpointerup = u => {
          z.onpointermove = z.onpointerup = null;
          if (!moved) { const r = z.getBoundingClientRect(); Player.seek(t0 + (u.clientX - r.left - r.width / 2) / pps); }
        };
      };
      /* whole-song line: click or drag to jump */
      const pos = $('canvas.pos', el);
      const at = ev => { const r = pos.getBoundingClientRect(); return Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)); };
      pos.onpointerdown = async ev => {
        await ensure(); pos.setPointerCapture(ev.pointerId);
        const go = m => { const d = durOf(el); if (d) Player.seek(at(m) * d); };
        go(ev); pos.onpointermove = go; pos.onpointerup = () => { pos.onpointermove = pos.onpointerup = null; };
      };
      $('.cues', el).onclick = ev => { const c = ev.target.closest('[data-ms]'); if (c) jumpCue(path, +c.dataset.ms); };
    });
  }
  async function jumpCue(path, ms) {
    if (S.now !== path) await Player.load(path, { autoplay: false });
    Player.seek(ms / 1000);
  }
  /* The cue list under the waveform: Serato's colour, number and name. Click (or press 1–8) to jump. */
  function placeCues(el) {
    const e = Library.get(el.dataset.wave);
    $('.cues', el).innerHTML = (e?.cues || []).map(c =>
      `<button class="cue" style="--c:${esc(c.color)}" data-ms="${c.ms}" title="${fmtT(c.ms / 1000)}" aria-label="Jump to cue ${c.i + 1}${c.name ? ', ' + esc(c.name) : ''}" aria-keyshortcuts="${c.i + 1}">${c.i + 1}${c.name ? ' ' + esc(c.name) : ''}</button>`).join('');
  }
  function drawWaves() { $$('[data-wave][data-m]').forEach(drawWave); }
  function fit(cv) {
    const w = cv.clientWidth, h = cv.clientHeight; if (!w) return null;
    const dpr = devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    return { g, w, h };
  }
  function drawWave(el) {
    const cs = getComputedStyle(document.documentElement);
    const C = { ink: cs.getPropertyValue('--ink').trim(), ink2: cs.getPropertyValue('--ink2').trim(), ink3: cs.getPropertyValue('--ink3').trim(), light: cs.colorScheme === 'light' };
    drawZoom(el, C); drawPos(el, C);
  }
  function colourOf(W, a, b, light) {
    let L = 0, M = 0, H = 0;
    for (let i = a; i < b; i++) { if (W.lo[i] > L) L = W.lo[i]; if (W.mi[i] > M) M = W.mi[i]; if (W.hi[i] > H) H = W.hi[i]; }
    const k = (light ? 200 : 255) / Math.max(L, M, H, 1);
    return `rgb(${Math.round(L * k)},${Math.round(M * k)},${Math.round(H * k)})`;
  }
  function drawZoom(el, C) {
    const f = fit($('canvas.zoom', el)); if (!f) return;
    const { g, w, h } = f, W = el._w, dur = durOf(el), t = nowT(el), win = winOf(el), pps = w / win, t0 = t - win / 2, mid = h / 2;
    /* bar lines (and short beat ticks) from Serato's beatgrid, or from the tagged BPM if there is no grid */
    const grid = el._grid || (el._bpm ? [{ pos: 0, bpm: el._bpm }] : null);
    for (const b of Serato.beats(grid, Math.max(0, t0), Math.min(dur || Infinity, t0 + win))) {
      const x = Math.round((b.t - t0) * pps);
      g.fillStyle = C.ink3;
      if (b.down) g.fillRect(x, 0, 1, h); else { g.fillRect(x, 0, 1, 5); g.fillRect(x, h - 5, 1, 5); }
    }
    if (W) {
      const step = 2, n = W.pk.length;
      for (let x = 0; x < w; x += step) {
        const tx = t0 + x / pps; if (tx < 0 || (dur && tx > dur)) continue;
        const a = Math.floor(tx * W.res), b = Math.min(n, Math.max(a + 1, Math.floor((tx + step / pps) * W.res)));
        if (a >= n) break;
        let v = 0; for (let i = a; i < b; i++) if (W.pk[i] > v) v = W.pk[i];
        g.fillStyle = W.lo ? colourOf(W, a, b, C.light) : C.ink;
        g.globalAlpha = tx < t ? 0.5 : 1;
        const bh = Math.max(1, v / 255 * (h - 6));
        g.fillRect(x, mid - bh / 2, step, bh);
      }
      g.globalAlpha = 1;
    } else { g.fillStyle = C.ink3; g.fillRect(0, mid, w, 1); }
    /* Serato cues inside the window */
    const e = Library.get(el.dataset.wave);
    g.font = '600 11px "Atkinson Next", system-ui, sans-serif'; g.textBaseline = 'top';
    for (const c of e?.cues || []) {
      const x = Math.round((c.ms / 1000 - t0) * pps); if (x < -20 || x > w) continue;
      g.fillStyle = c.color; g.fillRect(x, 0, 2, h); g.fillRect(x, 0, 14, 14);
      g.fillStyle = '#fff'; g.fillText(String(c.i + 1), x + 4, 2);
    }
    /* the playhead stays in the middle */
    g.fillStyle = C.ink; g.fillRect(Math.round(w / 2) - 1, 0, 2, h);
  }
  function drawPos(el, C) {
    const f = fit($('canvas.pos', el)); if (!f) return;
    const { g, w, h } = f, dur = durOf(el), t = nowT(el), mid = Math.round(h / 2);
    g.fillStyle = C.ink3; g.fillRect(0, mid - 1, w, 2);
    if (!dur) return;
    const x = Math.round(t / dur * w);
    g.fillStyle = C.ink2; g.fillRect(0, mid - 1, x, 2);
    const e = Library.get(el.dataset.wave);
    for (const c of e?.cues || []) { g.fillStyle = c.color; g.fillRect(Math.round(c.ms / 1000 / dur * w), mid - 4, 2, 8); }
    /* the part of the song showing above */
    const win = winOf(el), a = Math.max(0, (t - win / 2) / dur * w), b = Math.min(w, (t + win / 2) / dur * w);
    g.fillStyle = C.ink2; g.globalAlpha = 0.35; g.fillRect(a, 0, b - a, h); g.globalAlpha = 1;
    g.fillStyle = C.ink; g.fillRect(x - 1, 0, 2, h);
  }

  /* ================================================================ shared pieces */
  function where() {
    const sc = Library.scan, el = $('#where');
    let t = S.view === 'rate' ? 'rate' : S.view === 'mix' ? 'transition' : 'djay';
    if (sc.state === 'walking') t += ' · looking through the folder';
    else if (sc.state === 'reading') t += ` · reading ${fmtN(sc.done)} of ${fmtN(sc.total)}`;
    if (MeshStore.memoryOnly) t += ' · not saved';
    el.textContent = t;
    el.classList.toggle('warn', !!MeshStore.memoryOnly);
    $('#btn-deck').setAttribute('aria-pressed', S.view === 'deck');
    $('#btn-mix').setAttribute('aria-pressed', S.view === 'mix');
    $('#btn-rate').setAttribute('aria-pressed', S.view === 'rate');
  }
  function render() {
    if ($('#app').hidden) return;
    where();
    if (S.view === 'rate') renderRate(); else if (S.view === 'mix') renderMix(); else renderDeck();
  }
  let rafR = 0;
  const renderSoon = () => { if (!rafR) rafR = requestAnimationFrame(() => { rafR = 0; render(); }); };
  function rise(root) { $$(':scope > *', root).forEach((el, i) => { el.classList.add('rise'); el.style.setProperty('--i', Math.min(i, 6)); }); }

  function deckHead(i) {
    const alt = i.k ? (Prefs.get('notation') === 'names' ? i.k.cam : i.k.name) : '';
    const meta = [i.bpm ? `<b>${fmtBpm(i.bpm)}</b> bpm` : 'no bpm', keyText(i) ? `<b>${esc(keyText(i))}</b> ${esc(alt)}` : 'no key',
      i.duration ? fmtT(i.duration) : '', i.cues?.length ? `${i.cues.length} ${i.cues.length === 1 ? 'cue' : 'cues'}` : ''].filter(Boolean).join(' · ');
    return `<div class="deck"><span class="flags">${flags(i.rating)}</span>${artHTML(i.path)}
      <div><p class="t">${esc(i.title)}</p><p class="a">${esc(i.artist)}${i.album ? ' · ' + esc(i.album) : ''}</p><p class="m mono">${meta}</p></div></div>`;
  }
  function transportHTML({ prevNext = false, dj = false } = {}) {
    const prev = S.history.length ? info(S.history.at(-1)) : null;
    return `<div class="transport">
      <button class="ib-plain js-back" aria-label="Back 10 seconds" title="Back 10 seconds">${ICON.back10}</button>
      <button class="play js-play" aria-label="Play" aria-keyshortcuts="Space">${ICON.play}</button>
      <button class="ib-plain js-fwd" aria-label="Forward 10 seconds" title="Forward 10 seconds">${ICON.fwd10}</button>
      <span class="time mono js-time">0:00 / 0:00</span><span class="gap"></span>
      ${prevNext ? `<button class="btn sm js-prev" aria-keyshortcuts="[">Previous</button><button class="btn sm js-next" aria-keyshortcuts="]">Next</button>` : ''}
    </div>`;
  }
  function bindTransport(root) {
    $$('.js-play', root).forEach(b => b.onclick = () => Player.toggle());
    $$('.js-back', root).forEach(b => b.onclick = () => Player.skip(-10));
    $$('.js-fwd', root).forEach(b => b.onclick = () => Player.skip(10));
    $$('.js-hist', root).forEach(b => b.onclick = back);
    $$('.js-reset', root).forEach(b => b.onclick = newSet);
    syncTransport();
  }
  function songRow(i, { ix, meta, right = '', note = '', key, cur = false, col }) {
    return `<li class="it${cur ? ' cur' : ''}" data-k="${esc(key)}"><button class="row${col == null ? '' : Array.isArray(col) ? ' wc' + col.length : ' wc'}" data-p="${esc(i.path)}" aria-expanded="${S.open === key}" ${cur ? 'aria-current="true"' : ''}>
      <span class="gut"><i class="mk"></i>${ix != null ? `<span class="ix">${String(ix).padStart(2, '0')}</span>` : ''}</span>
      <span class="flags">${flags(i.rating)}</span>${artHTML(i.path)}
      <span class="tx"><span class="t">${esc(i.title)}</span><span class="m">${meta}</span>${note ? `<span class="note">${esc(note)}</span>` : ''}</span>
      ${col == null ? '' : (Array.isArray(col) ? col : [col]).map((c, k) => `<span class="c c${k}">${c}</span>`).join('')}<span class="r">${right}</span></button>${S.open === key ? `<div class="more" data-more="${esc(key)}"></div>` : ''}</li>`;
  }
  /* ---------------------------------------------------------------- the rating card: hover (or move with the keyboard to) a song
     to see its ratings with stars, one per line, plus role and language. One card for the whole app. */
  const tip = document.createElement('div');
  tip.className = 'tip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true; document.body.appendChild(tip);
  let tipFor = null, tipT = 0;
  function tipHTML(i) {
    const r = i.rating || Scheme.empty(), rated = Scheme.RATINGS.some(d => r[d.key]);
    const star = v => `<span class="ts">${[1, 2, 3, 4, 5].map(n => `<i class="${n <= v ? 'on' : ''}">★</i>`).join('')}</span>`;
    const names = (list, all) => list.map(x => all.find(o => o.id === x)?.label || x).join(', ');
    return `<p class="tt">${flags(r)}<span>${esc(i.title)}</span></p>
      ${rated ? Scheme.RATINGS.map(d => `<p class="tr"><span class="tl">${d.label}</span>${r[d.key] ? star(r[d.key]) : '<span class="tn">not rated</span>'}</p>`).join('') : '<p class="tn" style="margin:2px 0 6px">Not rated yet.</p>'}
      ${r.ROLE.length ? `<p class="tr"><span class="tl">Role</span><span>${esc(names(r.ROLE, Scheme.ROLES))}</span></p>` : ''}
      ${r.LANGUAGE.length ? `<p class="tr"><span class="tl">Language</span><span>${esc(names(r.LANGUAGE, Scheme.LANGUAGES))}</span></p>` : ''}
      <p class="tr"><span class="tl">Key · BPM</span><span class="mono">${esc([keyText(i), fmtBpm(i.bpm)].filter(Boolean).join(' · ') || '—')}</span></p>`;
  }
  function showTip(row) {
    const p = row.dataset.p; if (!p) return hideTip();
    tipFor = row; tip.innerHTML = tipHTML(info(p)); tip.hidden = false;
    const r = row.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, gap = 14;
    /* beside the song: to its right if there is room, otherwise to its left; kept inside the window */
    const titleEl = row.querySelector('.tx') || row, tr = titleEl.getBoundingClientRect();
    let x = tr.left + Math.min(tr.width, 260) + gap;
    if (x + w > innerWidth - 8) x = r.left - w - gap - 48;
    if (x < 8) x = Math.max(8, Math.min(innerWidth - w - 8, r.left));
    let y = r.top + r.height / 2 - h / 2;
    y = Math.max(8, Math.min(innerHeight - h - 8, y));
    tip.style.left = Math.round(x) + 'px'; tip.style.top = Math.round(y) + 'px';
  }
  function hideTip() { clearTimeout(tipT); tipFor = null; tip.hidden = true; }
  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const row = e.target.closest?.('.list .row[data-p]');
    if (row === tipFor) return;
    clearTimeout(tipT);
    if (!row) { hideTip(); return; }
    tipT = setTimeout(() => showTip(row), tip.hidden ? 280 : 60);
  });
  document.addEventListener('focusin', e => { const row = e.target.closest?.('.list .row[data-p]'); if (row && e.target.matches(':focus-visible')) showTip(row); else if (!row) hideTip(); });
  document.addEventListener('pointerdown', hideTip, true);
  addEventListener('scroll', hideTip, true);
  addEventListener('blur', hideTip);

  const keyBpm = i => [keyText(i), fmtBpm(i.bpm)].filter(Boolean).map(esc).join(' ');
  const keepScroll = fn => { const y = scrollY; fn(); scrollTo(0, y); };

  /* ================================================================ DJAY (one page): a viewer for the transitions you have.
     Left: the song playing. Right: the songs it transitions into, each with its longest chain and your notes.
     Clicking a song moves to it; the back arrow undoes the move. */
  function renderDeck() {
    const page = $('#page');
    if (!$('#page > .deck-page')) {
      page.innerHTML = `<div class="two deck-page"><div class="colL" id="L"></div><div class="colR" id="R"></div></div>`;
      $('#R').onclick = onRightClick; $('#L').onclick = onLeftClick;
      rise(page.firstElementChild);
    }
    renderLeft(); renderRight();
  }
  function knownOf(cur) {
    const out = [];
    if (cur?.song) for (const t of cur.song.transitions) { const d = MeshStore.byId.get(t.to); if (d) out.push({ t, d: info(d.path) }); }
    return out;
  }
  const chainOf = path => { const s = MeshStore.byPath.get(path); return s ? MeshStore.chainFrom(s.id) : { n: 1, approx: false }; };
  const chainHTML = path => { const c = chainOf(path); return `<span class="chain" title="Longest chain of transitions from this song: ${c.approx ? 'at least ' : ''}${c.n} songs">${c.approx ? '≥' : ''}${c.n}</span>`; };
  function renderLeft() {
    const L = $('#L'), cur = S.now ? info(S.now) : null;
    const prev = S.history.length ? info(S.history.at(-1)) : null;
    const navs = `<p class="navs"><button class="ib js-hist" ${prev ? `title="Back to ${esc(prev.title)}"` : 'disabled title="Nothing to go back to yet"'} aria-label="Back${prev ? ' to ' + esc(prev.title) : ''}" aria-keyshortcuts="b">${ICON.prev}</button><button class="ib js-reset" ${cur ? '' : 'disabled'} title="Reset: empty the Djay and start again" aria-label="Reset Djay" aria-keyshortcuts="n">${ICON.reset}</button></p>`;
    if (!cur) { L.innerHTML = `${navs}<p class="say">Pick a song to start.</p><p class="lede">The songs on the right have transitions saved. Click one to play it.</p>`; bindTransport(L); return; }
    L.innerHTML = `${navs}${deckHead(cur)}${waveHTML(cur)}${transportHTML({ dj: true })}
      ${cur.flac ? '<p class="acts" style="margin-top:36px"><button class="act dim" id="go-rate">Rate this song</button></p>' : ''}`;
    hydrate(L); mountWaves(L); bindTransport(L);
  }
  function onLeftClick(ev) {
    const t = ev.target;
    if (t.closest('#go-rate')) return go('rate');
    if (t.closest('#go-add') || t.closest('#go-add2')) { Object.assign(S.mix, { from: S.now, into: null, active: 'into', note: null, q: '' }); return go('mix'); }
  }
  function renderRight() {
    const R = $('#R'), cur = S.now ? info(S.now) : null;
    const head = right => `<div class="lhead simple" role="row"><span class="hs">Song · notes</span><span class="hr">${right}</span></div>`;
    if (cur) {
      const known = knownOf(cur).sort((a, b) => chainOf(b.d.path).n - chainOf(a.d.path).n);
      /* the last option is always “Add a transition”: it opens the Transition page with this song on the left */
      const addRow = `<li class="it add-it"><button class="row" id="go-add2"><span class="gut"><i class="mk"></i></span><span class="flags"></span><span class="art plus-art" aria-hidden="true">+</span>
        <span class="tx"><span class="t">Add a transition</span><span class="m">opens the Transition page</span></span><span class="r"></span></button></li>`;
      R.innerHTML = `<h2 class="h top0">Transition into <span class="gap"></span><span>${known.length || ''}</span></h2>
        ${known.length ? '' : `<p class="lede">No transitions saved from ${esc(cur.title)} yet.</p>`}
        ${head(known.length ? 'Longest chain' : '')}<ul class="list" id="next">${known.map(({ t, d }, n) => songRow(d, { ix: n + 1, key: 'k:' + d.path, meta: esc(d.artist), note: t.notes || '', right: chainHTML(d.path) })).join('')}${addRow}</ul>`;
    } else {
      const starts = MeshStore.mesh.songs.filter(s => s.transitions.length).map(s => s.path).sort((a, b) => chainOf(b).n - chainOf(a).n);
      R.innerHTML = `<h2 class="h top0">Start with <span class="gap"></span><span>${starts.length || ''}</span></h2>
        ${starts.length ? `${head('Longest chain')}<ul class="list" id="next">${starts.map((p, n) => { const d = info(p); return songRow(d, { ix: n + 1, key: 's:' + p, meta: esc(d.artist), right: chainHTML(p) }); }).join('')}</ul>`
          : `<p class="lede">No transitions saved yet.</p><p class="acts"><button class="act" id="go-mix">Add your first transition</button></p>`}`;
    }
    hydrate(R);
  }
  function onRightClick(ev) {
    const t = ev.target;
    if (t.closest('#go-add2')) return onLeftClick(ev);
    if (t.closest('#go-mix')) return go('mix');
    const row = t.closest('#next .row[data-p]'); if (row) take(row.dataset.p, { autoplay: S.now ? undefined : true });
  }

  /* ---------------------------------------------------------------- the rating column on Next: pick which rating it shows, and sort by it */
  const attrLabel = k => Scheme.RATINGS.find(d => d.key === k)?.label || k;
  function miniStars(v, k) {
    return v ? `<span class="mini" title="${esc(attrLabel(k))} ${v} of 5" aria-label="${esc(attrLabel(k))} ${v} of 5"><b>${'★'.repeat(v)}</b>${'★'.repeat(5 - v)}</span>` : '<span class="mini none" aria-label="not rated">—</span>';
  }
  /* Column headers. A column's name opens a short list above it to choose what it shows; its arrow sorts by it
     (↓ high to low, ↑ low to high, ↕ off). The Transition list has three columns you choose. */
  const NONE = '<span class="none">—</span>';
  const TIER_RANK = { harmonic: 0, energy: 1, creative: 2, off: 3, unknown: 4 };
  /* What a Transition column can show. ctx: { other, w } — the song on the other side and which side the list fills. */
  const MIXCOLS = {
    MOVE: { label: 'Move', rel: true,
      val: (i, c) => c.other ? (c.w === 'into' ? KeyRules.classify(c.other.k, i.k) : KeyRules.classify(i.k, c.other.k)) : null,
      html: v => v ? esc(moveWord(v)) : NONE, num: v => v ? -TIER_RANK[v.tier] : -9 },
    TEMPO: { label: 'Tempo', rel: true,
      val: (i, c) => c.other ? (c.w === 'into' ? KeyRules.bpm(c.other.bpm, i.bpm) : KeyRules.bpm(i.bpm, c.other.bpm)) : null,
      html: v => v ? esc(pct(v)) : NONE, num: v => v ? -v.abs : -1e9 },
    KEY: { label: 'Key', val: i => i.k, html: (v, i) => esc(keyText(i)) || NONE, num: v => v ? v.n * 2 + (v.m === 'B' ? 1 : 0) : -1 },
    BPM: { label: 'BPM', val: i => i.bpm, html: v => v ? esc(fmtBpm(v)) : NONE, num: v => v ?? -1 },
    ...Object.fromEntries(Scheme.RATINGS.map(d => [d.key, { label: d.label, val: i => i.rating?.[d.key] || 0, html: v => miniStars(v, d.key), num: v => v }])),
    ROLE: { label: 'Role', val: i => (i.rating?.ROLE || []), html: v => v.length ? esc(v.map(x => Scheme.ROLES.find(o => o.id === x)?.label || x).join(', ')) : NONE, num: v => v.length ? -v.join().charCodeAt(0) : -1e9 },
    LANGUAGE: { label: 'Language', val: i => (i.rating?.LANGUAGE || []), html: v => v.length ? esc(v.map(x => Scheme.LANGUAGES.find(o => o.id === x)?.label || x).join(', ')) : NONE, num: v => v.length ? -v.join().charCodeAt(0) : -1e9 },
  };
  const mixCols = () => S.mcols.map(k => MIXCOLS[k] ? k : 'ENERGY');
  const arrow = dir => dir === -1 ? '↓' : dir === 1 ? '↑' : '↕';
  function headCell({ kind, label, dir, options, chosen, title }) {
    const open = S.colPick === kind;
    return `<span class="hc"><button class="hb" data-colname="${kind}" aria-haspopup="listbox" aria-expanded="${open}" title="${esc(title)}">${esc(label)}<span class="caret">▾</span></button><button class="hb dir${dir ? ' on' : ''}" data-coldir="${kind}" aria-label="${dir === -1 ? 'Sorted high to low. Click for low to high.' : dir === 1 ? 'Sorted low to high. Click to stop sorting.' : 'Sort by ' + esc(label)}" title="${dir ? 'Sorted by ' + esc(label) : 'Sort by this column'}">${arrow(dir)}</button>
      ${open ? `<span class="colmenu" role="listbox" aria-label="What this column shows">${options.map(([k, l]) => `<button role="option" aria-selected="${k === chosen}" data-colpick="${kind}" data-col="${k}">${esc(l)}</button>`).join('')}</span>` : ''}</span>`;
  }
  function renderMixHead() {
    const H = $('#mlhead'); if (!H) return;
    const opts = Object.entries(MIXCOLS).map(([k, c]) => [k, c.label]);
    H.innerHTML = `<span class="hs">Song</span>${mixCols().map((k, n) => headCell({ kind: 'mix:' + n, label: MIXCOLS[k].label, dir: S.msort.i === n ? S.msort.dir : 0, chosen: k, options: opts, title: 'Choose what this column shows' })).join('')}<span class="hr">Key · BPM</span>`;
  }
  document.addEventListener('click', e => {
    const t = e.target;
    const nm = t.closest('[data-colname]'), dr = t.closest('[data-coldir]'), pk = t.closest('[data-colpick]');
    const redo = () => renderMixList();
    const save = () => { Prefs.set('mcols', S.mcols); Prefs.set('msort', S.msort); };
    if (nm) { const k = nm.dataset.colname; S.colPick = S.colPick === k ? null : k; redo(k); $(`[data-colpick="${k}"][aria-selected="true"]`)?.focus(); return; }
    if (pk) {
      const k = pk.dataset.colpick, v = pk.dataset.col;
      const n = +k.split(':')[1]; S.mcols = mixCols().map((x, j) => j === n ? v : x);
      S.colPick = null; save(); redo(k); $(`[data-colname="${k}"]`)?.focus(); return;
    }
    if (dr) {
      const k = dr.dataset.coldir, cyc = d => d === 0 ? -1 : d === -1 ? 1 : 0;
      const n = +k.split(':')[1]; S.msort = { i: n, dir: S.msort.i === n ? cyc(S.msort.dir) : -1 }; if (!S.msort.dir) S.msort.i = -1;
      S.open = null; S.colPick = null; save(); redo(k); $(`[data-coldir="${k}"]`)?.focus(); return;
    }
    if (S.colPick && !t.closest('.colmenu')) { const k = S.colPick; S.colPick = null; redo(k); }
  });


  /* ---------------------------------------------------------------- stars */
  function starsHTML(v, { attr, label }) {
    return `<span class="stars" ${attr} role="radiogroup" aria-label="${esc(label)}">${[1, 2, 3, 4, 5].map(n => `<button role="radio" aria-checked="${v === n}" aria-label="${n} of 5" data-n="${n}" class="${n <= v ? 'on' : ''}">${ICON.star}</button>`).join('')}</span>`;
  }
  function bindStarHover(root) {
    $$('.stars', root).forEach(s => {
      s.onpointerover = ev => { const b = ev.target.closest('[data-n]'); if (b) { s.classList.add('hovering'); $$('[data-n]', s).forEach(x => x.classList.toggle('hov', +x.dataset.n <= +b.dataset.n)); } };
      s.onpointerleave = () => { s.classList.remove('hovering'); $$('[data-n]', s).forEach(x => x.classList.remove('hov')); };
    });
  }

  /* ================================================================ TRANSITION (one page): the song to transition from → arrow and notes → the song to transition into.
     The list below fills whichever side is marked. Saving keeps the “from” song, so several transitions out of one song go quickly. */
  const otherSide = w => w === 'from' ? 'into' : 'from';
  function mixExisting() {
    const a = S.mix.from && MeshStore.byPath.get(S.mix.from), b = S.mix.into && MeshStore.byPath.get(S.mix.into);
    return a && b ? a.transitions.find(t => t.to === b.id) || null : null;
  }
  function slotHTML(w) {
    const p = S.mix[w], on = S.mix.active === w, label = w === 'from' ? 'Transition from' : 'Transition into';
    const head = `<p class="slab"><i class="mk"></i><span class="h">${label}</span></p>`;
    if (!p) return `<div class="slot${on ? ' on' : ''}" data-slot="${w}">${head}<button class="pick empty" data-pick="${w}" aria-label="Choose the song to ${w === 'from' ? 'transition from' : 'transition into'}"><span class="plus">+</span></button><p class="a">${on ? 'Choose a song from the list below.' : 'Click to choose a song.'}</p></div>`;
    const i = info(p), playing = S.now === p && !player.paused;
    return `<div class="slot${on ? ' on' : ''}" data-slot="${w}">${head}
      <button class="pick" data-pick="${w}" title="Choose another song">${artHTML(p)}<span class="flags">${flags(i.rating)}</span></button>
      <p class="t">${esc(i.title)}</p><p class="a">${esc(i.artist)}</p>
      <p class="m mono">${[i.bpm ? fmtBpm(i.bpm) + ' bpm' : 'no bpm', keyText(i) || 'no key'].map(esc).join(' · ')}</p>
      <p class="opts"><button class="btn sm" data-listen="${w}">${playing ? ICON.pause : ICON.play}${playing ? 'Pause' : 'Play'}</button><button class="btn sm" data-pick="${w}">Change</button><button class="btn sm" data-clear="${w}">Clear</button></p></div>`;
  }
  function midHTML() {
    const A = S.mix.from ? info(S.mix.from) : null, B = S.mix.into ? info(S.mix.into) : null, ex = mixExisting(), ro = MeshStore.newer;
    const state = A && B ? 'full' : A || B ? 'half' : '';
    const mv = A && B ? [moveWord(KeyRules.classify(A.k, B.k)), pct(KeyRules.bpm(A.bpm, B.bpm))].filter(Boolean).join(' · ') : '';
    if (A && B && S.mix.note == null) S.mix.note = ex?.notes || '';
    return `<div class="mid ${state}">${ICON.arrow}<p class="mv mono">${esc(mv) || '&nbsp;'}</p>
      ${A && B ? `<label class="field"><textarea class="in" id="mix-note" rows="3" placeholder="How you mix it: where to start, what to swap, what to watch" aria-label="Notes for this transition" ${ro ? 'disabled' : ''}>${esc(S.mix.note || '')}</textarea></label>
        ${ro ? '<p class="mono dim">Made by a newer Mesh, so changes are not saved.</p>' : `<p class="opts"><button class="act" id="mix-save">${ex ? 'Save changes' : 'Save transition'}</button>${ex ? '<button class="act dim" id="mix-del">Remove transition</button>' : ''}<button class="act dim" id="mix-swap">Swap</button></p>`}
        ${ex ? '<p class="mono dim">You already have this transition. Edit its notes or remove it.</p>' : ''}`
      : `<p class="dim">${A || B ? 'Now choose the other song.' : 'Choose the two songs.'}</p>`}</div>`;
  }
  function renderMix() {
    const page = $('#page');
    if (!$('#page > .mix-page')) {
      page.innerHTML = `<div class="mix-page"><div class="mixrow" id="mixrow"></div>
        <section><h2 class="h" id="mhead"></h2>
          <label class="field"><input id="mq" type="search" placeholder="Search title, artist, comment or file" autocomplete="off" spellcheck="false" aria-label="Search songs" aria-keyshortcuts="/"></label>
          <div class="lhead mix" id="mlhead" role="row" style="margin-top:20px"></div>
          <ul class="list" id="mlist"></ul><button class="btn sm show-more" id="mmore" hidden></button></section>
        <section id="mfrom"></section></div>`;
      $('#mq').oninput = () => { S.mix.q = $('#mq').value; S.mix.limit = 100; renderMixList(); };
      $('#mq').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#mlist .row')?.click(); } else if (e.key === 'ArrowDown') { e.preventDefault(); $('#mlist .row')?.focus(); } };
      page.firstElementChild.onclick = onMixClick;
      page.firstElementChild.oninput = e => { if (e.target.id === 'mix-note') S.mix.note = e.target.value; };
      page.firstElementChild.onkeydown = e => { if (e.target.id === 'mix-note' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('#mix-save')?.click(); } };
      rise(page.firstElementChild);
    }
    $('#mq').value = S.mix.q;
    renderMixTop(); renderMixList(); renderMixFrom();
  }
  function renderMixTop() {
    const focusNote = document.activeElement?.id === 'mix-note';
    $('#mixrow').innerHTML = slotHTML('from') + midHTML() + slotHTML('into');
    hydrate($('#mixrow'));
    if (focusNote) $('#mix-note')?.focus();
    $('#mhead').innerHTML = `Choose the song to transition ${S.mix.active === 'from' ? 'from' : 'into'} <span class="gap"></span><span id="mcount"></span>`;
  }
  function renderMixList() {
    const w = S.mix.active, other = S.mix[otherSide(w)] ? info(S.mix[otherSide(w)]) : null;
    const toks = normTxt(S.mix.q).split(/\s+/).filter(Boolean), out = [];
    const known = new Set(), from = S.mix.from && MeshStore.byPath.get(S.mix.from);
    if (w === 'into' && from) for (const t of from.transitions) { const d = MeshStore.byId.get(t.to); if (d) known.add(d.path); }
    for (const p of Library.sorted) {
      if (p === S.mix[otherSide(w)]) continue;
      const e = Library.get(p);
      if (toks.length && !toks.every(t => e.hay.includes(t))) continue;
      out.push(p);
    }
    /* with the other song chosen, closest tempo first */
    if (other?.bpm) out.sort((x, y) => (KeyRules.bpm(other.bpm, Library.get(x).bpm)?.abs ?? 1e9) - (KeyRules.bpm(other.bpm, Library.get(y).bpm)?.abs ?? 1e9));
    const ctx = { other, w }, cols = mixCols();
    if (S.msort.dir && S.msort.i >= 0 && cols[S.msort.i]) {
      const C = MIXCOLS[cols[S.msort.i]], key = new Map(out.map(p => [p, C.num(C.val(info(p), ctx))]));
      out.sort((x, y) => S.msort.dir * (key.get(x) - key.get(y)));
    }
    renderMixHead();
    const shown = out.slice(0, S.mix.limit);
    $('#mcount') && ($('#mcount').textContent = `${fmtN(out.length)} ${out.length === 1 ? 'song' : 'songs'}`);
    $('#mlist').innerHTML = shown.length ? shown.map((p, n) => {
      const i = info(p);
      return songRow(i, { ix: n + 1, key: 'm:' + p, cur: p === S.mix[w], meta: [esc(i.artist), known.has(p) ? 'already a transition' : ''].filter(Boolean).join(' · '), right: keyBpm(i),
        col: cols.map(k => { const C = MIXCOLS[k]; return C.html(C.val(i, ctx), i); }) });
    }).join('') : `<li class="empty">${Library.scan.state !== 'done' ? 'Still reading the folder.' : 'No song matches.'}</li>`;
    const more = $('#mmore'), left = out.length - shown.length;
    more.hidden = left <= 0; more.textContent = `Show ${fmtN(Math.min(100, left))} more of ${fmtN(left)}`;
    hydrate($('#mlist'));
  }
  function renderMixFrom() {
    const box = $('#mfrom'), A = S.mix.from ? info(S.mix.from) : null, ts = A ? knownOf(A) : [];
    box.innerHTML = ts.length ? `<h2 class="h">Transitions from ${esc(A.title)} <span class="gap"></span><span>${ts.length}</span></h2>
      <ul class="list" id="mknown">${ts.map(({ t, d }, n) => songRow(d, { ix: n + 1, key: 'mk:' + d.path, cur: d.path === S.mix.into, meta: [esc(d.artist), moveWord(KeyRules.classify(A.k, d.k)), pct(KeyRules.bpm(A.bpm, d.bpm))].filter(Boolean).join(' · '), note: t.notes, right: keyBpm(d) })).join('')}</ul>` : '';
    hydrate(box);
  }
  function setSlot(w, p) {
    S.mix[w] = p; S.mix.note = null;
    if (!S.mix[otherSide(w)]) S.mix.active = otherSide(w);
    renderMixTop(); renderMixList(); renderMixFrom();
    if (S.mix.from && S.mix.into) $('#mix-note')?.focus(); else { $('#mq').value = S.mix.q = ''; renderMixList(); $('#mq').focus({ preventScroll: true }); }
  }
  async function onMixClick(ev) {
    const t = ev.target;
    const pk = t.closest('[data-pick]'); if (pk) { S.mix.active = pk.dataset.pick; renderMixTop(); renderMixList(); $('#mq').focus({ preventScroll: true }); $('#mq').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const cl = t.closest('[data-clear]'); if (cl) { S.mix[cl.dataset.clear] = null; S.mix.active = cl.dataset.clear; S.mix.note = null; return renderMix(); }
    const ls = t.closest('[data-listen]'); if (ls) { const p = S.mix[ls.dataset.listen]; if (S.now === p) Player.toggle(); else await Player.load(p, { autoplay: true }); return renderMixTop(); }
    if (t.closest('#mmore')) { S.mix.limit += 100; return renderMixList(); }
    if (t.closest('#mix-swap')) { [S.mix.from, S.mix.into] = [S.mix.into, S.mix.from]; S.mix.note = null; return renderMix(); }
    if (t.closest('#mix-save')) return saveTransition();
    if (t.closest('#mix-del')) return removeTransition();
    const r = t.closest('#mlist .row[data-p]'); if (r) return setSlot(S.mix.active, r.dataset.p);
    const k = t.closest('#mknown .row[data-p]'); if (k) { S.mix.active = 'into'; return setSlot('into', k.dataset.p); }
  }
  async function saveTransition() {
    const a = S.mix.from, b = S.mix.into; if (!a || !b) return;
    const notes = ($('#mix-note')?.value || '').trim(), ex = mixExisting(), A = info(a), B = info(b);
    if (ex) { ex.notes = notes; ex.modified = nowISO(); MeshStore.ver++; }
    else {
      const sa = MeshStore.ensureSong(a, { title: A.title, artist: A.artist, bpm: A.bpm, key: A.k ? A.k.cam : A.keyRaw || null });
      const sb = MeshStore.ensureSong(b, { title: B.title, artist: B.artist, bpm: B.bpm, key: B.k ? B.k.cam : B.keyRaw || null });
      const t = nowISO(); sa.transitions.push({ to: sb.id, notes, created: t, modified: t }); MeshStore.index();
    }
    await persist();
    toast(ex ? `Notes saved: ${A.title} → ${B.title}` : `Saved: ${A.title} → ${B.title}`);
    S.mix.into = null; S.mix.active = 'into'; S.mix.note = null; S.mix.q = '';
    renderMix(); $('#mq').focus({ preventScroll: true });
  }
  async function removeTransition() {
    const sa = MeshStore.byPath.get(S.mix.from), sb = MeshStore.byPath.get(S.mix.into); if (!sa || !sb) return;
    const i = sa.transitions.findIndex(x => x.to === sb.id); if (i < 0) return;
    const [old] = sa.transitions.splice(i, 1); MeshStore.ver++;
    await persist(); S.mix.note = null; renderMix();
    toast(`Removed ${info(S.mix.from).title} → ${info(S.mix.into).title}`, { action: { label: 'Undo', run: async () => { sa.transitions.splice(i, 0, old); MeshStore.ver++; await persist(); S.mix.note = null; renderMix(); } } });
  }

  /* ================================================================ RATE (one page): songs left, ratings right */
  function rateList() {
    const f = S.rate.filter, toks = normTxt(S.rate.q).split(/\s+/).filter(Boolean), out = [];
    for (const p of Library.sorted) {
      const e = Library.get(p), d = S.rate.drafts.has(p);
      if (f === 'todo' && !(Library.isToRate(e) || d)) continue;
      if (f === 'rated' && !(Library.isRated(e) || d)) continue;
      if (toks.length && !toks.every(t => e.hay.includes(t))) continue;
      out.push(p);
    }
    return out;
  }
  function draftOf(path) {
    const d = S.rate.drafts.get(path), e = Library.get(path);
    return d ? structuredClone(d) : { rating: structuredClone(e?.rating || Scheme.empty()), comment: e?.comment || '' };
  }
  function setDraft(path, next) {
    const e = Library.get(path);
    if (JSON.stringify(next.rating) === JSON.stringify(e.rating) && (next.comment || '') === (e.comment || '')) S.rate.drafts.delete(path);
    else S.rate.drafts.set(path, next);
  }
  function tagPreview(path) {
    const { rating: r, comment } = draftOf(path);
    const codes = Scheme.RATINGS.filter(d => r[d.key]).map(d => d.code + r[d.key]).join(' ');
    const toks = [...r.ROLE.map(x => '#' + x), ...r.LANGUAGE.map(x => '@' + x)].join(' ');
    return [['GROUPING', codes], ['COMMENT', [comment, toks].filter(Boolean).join(' ')], ['DESCRIPTION', toks], ...Scheme.RATINGS.map(d => [d.key, r[d.key] || '']), ['ROLE', r.ROLE.join(';')], ['LANGUAGE', r.LANGUAGE.join(';')]]
      .map(([k, v]) => `<b>${k}</b>=${esc(v || '—')}`).join('\n');
  }

  function renderRate() {
    const page = $('#page');
    let path = S.now && Library.get(S.now) ? S.now : null;
    if (!path) { const l = rateList(); if (l.length) { Player.load(l[0], { autoplay: false }); return; } }
    if (!$('#page > .rate-page')) {
      page.innerHTML = `<div class="two rate-page"><div class="colL" id="RL">
          <h2 class="h top0">Songs <span class="gap"></span><span id="rcount"></span></h2>
          <p class="opts" id="rq">${[['todo', 'To rate'], ['rated', 'Rated'], ['all', 'All']].map(([v, l]) => `<button class="opt" data-rf="${v}" aria-pressed="${S.rate.filter === v}">${l}</button>`).join('')}</p>
          <label class="field"><input id="rq-q" type="search" placeholder="Find a song" autocomplete="off" aria-label="Find a song to rate" aria-keyshortcuts="/"></label>
          <ul class="list" id="rlist"></ul></div>
        <div class="colR" id="RR"></div></div>`;
      $('#rq-q').oninput = () => { S.rate.q = $('#rq-q').value; renderRateList(); };
      $('#rq-q').onkeydown = e => { if (e.key === 'ArrowDown') { e.preventDefault(); $('#rlist .row')?.focus(); } };
      $('#RL').onclick = ev => {
        const f = ev.target.closest('[data-rf]'); if (f) { S.rate.filter = f.dataset.rf; Prefs.set('rateFilter', S.rate.filter); $$('[data-rf]').forEach(b => b.setAttribute('aria-pressed', b === f)); return renderRateList(); }
        const r = ev.target.closest('#rlist .row[data-p]'); if (r && r.dataset.p !== S.now) Player.load(r.dataset.p, { autoplay: !player.paused });
      };
      rise(page.firstElementChild);
    }
    $('#rq-q').value = S.rate.q;
    renderRateList(); renderRateRight();
  }
  function renderRateList() {
    const list = rateList(), c = Library.counts();
    $('#rcount').textContent = `${fmtN(c.rated)} of ${fmtN(c.flac)} rated`;
    $('#rlist').innerHTML = list.length ? list.slice(0, 400).map((p, n) => {
      const q = info(p);
      return songRow(q, { ix: n + 1, key: 'q:' + p, cur: p === S.now, meta: [esc(q.artist), q.flac ? `${6 - Scheme.missing(q.rating).length} of 6` : 'mp3 · read only', q.draft ? 'unsaved' : ''].filter(Boolean).join(' · ') });
    }).join('') : `<li class="empty">${Library.scan.state !== 'done' ? 'Reading your songs.' : S.rate.q ? 'No song matches.' : S.rate.filter === 'todo' ? 'Everything here is rated.' : 'Nothing here yet.'}</li>`;
    hydrate($('#rlist'));
    requestAnimationFrame(() => { const c = $('#rlist .it.cur'); if (c) { const L = $('#RL'), r = c.getBoundingClientRect(), b = L.getBoundingClientRect(); if (r.top < b.top + 120 || r.bottom > b.bottom) c.scrollIntoView({ block: 'center' }); } });
  }
  function renderRateRight() {
    const R = $('#RR'), path = S.now && Library.get(S.now) ? S.now : null;
    if (!path) { R.innerHTML = `<p class="say">${Library.scan.state !== 'done' ? 'Reading your songs.' : 'Nothing to rate here.'}</p><p class="lede">Choose “All” on the left to see every song.</p>`; return; }
    const i = info(path);
    R.innerHTML = deckHead(i) + waveHTML(i) + transportHTML({ prevNext: true }) + '<div id="rate-form"></div>';
    hydrate(R); mountWaves(R); bindTransport(R);
    $('.js-prev', R).onclick = () => stepRate(-1); $('.js-next', R).onclick = () => stepRate(1);
    fillRateForm(path);
  }
  function fillRateForm(path) {
    const box = $('#rate-form'); if (!box) return;
    const e = Library.get(path), i = info(path), { rating: r, comment } = draftOf(path);
    const ok = e.flac && !e.unreadable;
    box.innerHTML = `${ok ? '' : `<p class="mono dim" style="margin-top:28px">${e.unreadable ? 'This file could not be read.' : 'Ratings are saved into FLAC files only. This one is read only.'}</p>`}
      <div class="grid" ${ok ? '' : 'inert'}>
        ${Scheme.RATINGS.map(d => `<span class="lab">${d.label}</span><span class="rate-cell">${starsHTML(r[d.key], { attr: `data-rk="${d.key}"`, label: d.label })}<span class="hint">${r[d.key] ? (r[d.key] <= 2 ? d.low.toLowerCase() : r[d.key] >= 4 ? d.high.toLowerCase() : '') : ''}</span></span>`).join('')}
        <span class="lab">Role</span><span class="opts">${Scheme.ROLES.filter(o => o.id !== 'cold').map(o => `<button class="opt" data-role="${o.id}" aria-pressed="${r.ROLE.includes(o.id)}">${o.label}</button>`).join('')}</span>
        <span class="lab">Cold start</span><span class="opts"><button class="opt with-ic cold-opt" data-role="cold" aria-pressed="${r.ROLE.includes('cold')}">${ICON.cold}${r.ROLE.includes('cold') ? 'Opens a set from silence' : 'Can it open a set from silence?'}</button></span>
        <span class="lab">Language</span><span class="opts">${Scheme.LANGUAGES.map(o => `<button class="opt" data-lang="${o.id}" aria-pressed="${r.LANGUAGE.includes(o.id)}">${o.label}</button>`).join('')}</span>
        <span class="lab">Comment</span><label class="field"><textarea class="in" rows="1" id="rate-comment" placeholder="Shows in Serato's comment column" aria-label="Song comment">${esc(comment)}</textarea></label>
      </div>
      <p class="rate-acts">${ok ? `<button class="act" id="rate-next" aria-keyshortcuts="Enter">${i.draft ? 'Save and next' : 'Next'}</button>${i.draft ? '<button class="act dim" id="rate-save">Save</button><button class="act dim" id="rate-undo">Undo changes</button><span class="mono unsaved">unsaved</span>' : ''}` : '<button class="act" id="rate-next">Next</button>'}</p>
      ${ok ? `<details><summary>tags to be written</summary><pre class="tags">${tagPreview(path)}</pre></details>` : ''}`;
    const upd = mut => {
      const d = draftOf(path); mut(d); setDraft(path, d);
      const open = $('details', box)?.open, a = document.activeElement, sel = a && box.contains(a) ? [...a.attributes].filter(x => x.name.startsWith('data-')).map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('') : '';
      const parent = a?.closest?.('[data-rk]')?.dataset.rk;
      fillRateForm(path); if (open) $('details', box).open = true;
      if (sel) $((parent ? `[data-rk="${parent}"] ` : '') + sel, box)?.focus({ preventScroll: true });
      const row = $(`#rlist .it[data-k="${CSS.escape('q:' + path)}"]`); if (row) { const q = info(path); $('.m', row).textContent = [q.artist, `${6 - Scheme.missing(q.rating).length} of 6`, q.draft ? 'unsaved' : ''].filter(Boolean).join(' · '); }
    };
    $$('.stars', box).forEach(s => { const k = s.dataset.rk; s.onclick = ev => { const b = ev.target.closest('[data-n]'); if (b) upd(d => { d.rating[k] = d.rating[k] === +b.dataset.n ? 0 : +b.dataset.n; }); }; });
    bindStarHover(box);
    $$('[data-role]', box).forEach(b => b.onclick = () => upd(d => toggleIn(d.rating.ROLE, b.dataset.role)));
    $$('[data-lang]', box).forEach(b => b.onclick = () => upd(d => toggleIn(d.rating.LANGUAGE, b.dataset.lang)));
    const ta = $('#rate-comment', box);
    const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }; grow();
    ta.oninput = () => {
      grow(); const d = draftOf(path); d.comment = ta.value.replace(/[\r\n]+/g, ' '); setDraft(path, d);
      const pre = $('pre.tags', box); if (pre) pre.innerHTML = tagPreview(path);
      if (!!$('#rate-save', box) !== S.rate.drafts.has(path)) { const pos = ta.selectionStart; fillRateForm(path); const n = $('#rate-comment'); n.focus(); n.setSelectionRange(pos, pos); }
    };
    ta.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); saveRating(path, true); } };
    $('#rate-next', box).onclick = () => S.rate.drafts.has(path) ? saveRating(path, true) : stepRate(1);
    $('#rate-save', box) && ($('#rate-save', box).onclick = () => saveRating(path, false));
    $('#rate-undo', box) && ($('#rate-undo', box).onclick = () => { S.rate.drafts.delete(path); fillRateForm(path); renderRateList(); });
  }
  function stepRate(d) {
    const list = rateList(), i = list.indexOf(S.now), n = list[i < 0 ? 0 : i + d];
    if (n) Player.load(n, { autoplay: !player.paused });
    else toast(d > 0 ? (S.rate.filter === 'todo' ? 'That was the last song to rate.' : 'End of the list.') : 'Start of the list.');
  }
  /* Write one rating into its FLAC: refuse if the file changed since it was read, verify the new header, read it back. */
  async function writeRating(path) {
    const e = Library.get(path), d = S.rate.drafts.get(path);
    if (!e || !d) return true;
    const file = await e.handle.getFile();
    if (file.size !== e.size || file.lastModified !== e.mtime) {
      const v = await ask({ title: 'This file changed since Mesh read it', text: `Another app changed “${esc(e.title)}”. Reload it to see its current tags. Your unsaved ratings stay.`, actions: [['reload', 'Reload it'], ['cancel', 'Leave it']] });
      if (v === 'reload') { await Library.refresh(path); render(); }
      return false;
    }
    const resume = S.now === path ? Player.release() : null;
    try {
      if (Library.root && (await Library.root.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await Library.root.requestPermission({ mode: 'readwrite' })) !== 'granted') throw Object.assign(new Error('Permission to change files was not given'), { name: 'NotAllowedError' });
      const parsed = await FlacTags.parse(file);
      const blob = await FlacTags.retag(file, parsed, Scheme.apply(parsed.entries, d.rating, d.comment));
      const w = await e.handle.createWritable({ keepExistingData: false });
      try { await w.write(blob); await w.close(); } catch (err) { try { await w.abort(); } catch {} throw err; }
      const fresh = await Library.refresh(path);
      if (JSON.stringify(fresh.rating) !== JSON.stringify(d.rating) || (fresh.comment || '') !== (d.comment || '').replace(/\s+/g, ' ').trim()) throw new Error('the saved tags read back differently');
      S.rate.drafts.delete(path);
      return true;
    } catch (err) {
      toast('Not saved: ' + (err.name === 'NoModificationAllowedError' ? 'the file is open in another app. Close it in Serato and try again.' : err.message), { bad: true, ms: 6000 });
      return false;
    } finally { if (resume) await resume(); }
  }
  async function saveRating(path, next) {
    if (S.rate.busy) return;
    S.rate.busy = true;
    const list = rateList(), at = list.indexOf(path);
    const ok = await writeRating(path);
    S.rate.busy = false;
    if (!ok) { render(); return; }
    toast('Saved into the file');
    if (next) { const after = rateList(); const n = after.find(p => !list.includes(p) || list.indexOf(p) > at) || after[0]; if (n && n !== path) { Player.load(n, { autoplay: !player.paused }); return; } }
    render();
  }
  async function saveAllDrafts() { for (const p of [...S.rate.drafts.keys()]) if (!(await writeRating(p))) return false; return true; }
  function toggleIn(arr, v) { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); }

  /* ================================================================ navigation */
  async function go(view) {
    if (S.view === view) { closeLayer(true); return true; }
    if (S.view === 'rate' && S.rate.drafts.size) {
      const v = await ask({ title: 'Save your ratings?', text: `${S.rate.drafts.size === 1 ? 'One song has' : S.rate.drafts.size + ' songs have'} ratings that are not in the file yet.`, actions: [['save', 'Save them'], ['drop', 'Throw them away'], ['stay', 'Stay here']] });
      if (v === 'stay' || v == null) return false;
      if (v === 'save' && !(await saveAllDrafts())) return false;
      if (v === 'drop') S.rate.drafts.clear();
    }
    closeLayer(true);
    S.view = view; S.open = null;
    $('#page').innerHTML = '';
    if (view === 'mix' && !S.mix.from && !S.mix.into && S.now) { S.mix.from = S.now; S.mix.active = 'into'; }
    if (view === 'rate' && S.now && !Library.get(S.now)?.flac) { const l = rateList(); if (l[0]) { await Player.load(l[0], { autoplay: false }); scrollTo(0, 0); return true; } }
    render(); scrollTo(0, 0);
    return true;
  }

  /* ================================================================ the hidden layer: menu, or a question */
  let layerPrev = null, askDone = null;
  function openLayer(kind, mount) {
    if (!S.layer) layerPrev = document.activeElement;
    if (askDone && kind !== 'ask') { const d = askDone; askDone = null; d(null); }
    S.layer = kind;
    const L = $('#layer');
    L.hidden = false; $('#app').inert = true; L.scrollTop = 0;
    if (kind === 'menu') renderMenu(); else mount?.();
    rise($('#layer-body'));
  }
  function closeLayer(quiet) {
    if (!S.layer) return;
    S.layer = null;
    if (askDone) { const d = askDone; askDone = null; d(null); }
    $('#layer').hidden = true; $('#app').inert = false;
    if (!quiet) layerPrev?.focus?.({ preventScroll: true });
  }
  $('#layer-close').onclick = () => closeLayer();

  function ask({ title, text = '', actions }) {
    return new Promise(res => {
      openLayer('ask', () => {
        $('#layer-h').textContent = 'a question';
        $('#layer-body').innerHTML = `<div class="ask"><p class="t">${esc(title)}</p>${text ? `<p>${text}</p>` : ''}<p class="acts">${actions.map(([v, l], n) => `<button class="act ${n ? 'dim' : ''}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</p></div>`;
        $$('[data-v]', $('#layer-body')).forEach(b => b.onclick = () => { const d = askDone; askDone = null; closeLayer(); d?.(b.dataset.v); });
        setTimeout(() => $('[data-v]', $('#layer-body'))?.focus(), 30);
      });
      askDone = res;
    });
  }

  function renderMenu() {
    $('#layer-h').textContent = 'menu';
    const st = MeshStore.stats(), c = Library.counts();
    const dark = (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')) === 'dark';
    $('#layer-body').innerHTML = `<div class="narrow">
      <ul class="list menu-list">
        ${[['deck', 'Djay', S.now ? info(S.now).title : ''], ['mix', 'Transition', ''], ['rate', 'Rate', c.toRate ? `${fmtN(c.toRate)} to rate` : ''], ['new', 'Reset Djay', S.now ? '' : 'nothing playing']]
          .map(([k, l, r], n) => `<li class="it"><button class="row" data-m="${k}" ${k === 'new' && !S.now ? 'disabled' : ''}><span class="gut"><i class="mk"></i><span class="ix">0${n + 1}</span></span><span class="t">${l}</span><span class="r">${esc(r)}</span></button></li>`).join('')}
      </ul>
      <h2 class="h">This library</h2>
      <div class="facts mono">
        <p>${esc(MeshStore.dir?.name || '')} · ${esc(MeshStore.handle?.name || '')} · ${esc(MeshStore.status || '')}</p>
        <p>${fmtN(c.total)} songs · ${fmtN(st.edges)} mixes · ${fmtN(c.rated)} rated · longest run ${st.approx ? '≥' : ''}${fmtN(st.longest)} songs</p>
        ${c.unreadable ? `<details><summary>${fmtN(c.unreadable)} ${c.unreadable === 1 ? 'file' : 'files'} could not be read</summary><ul class="facts" style="padding:0;list-style:none;margin:8px 0 0">${Library.unreadable.map(u => `<li>${esc(u.path)} · ${esc(u.error)}</li>`).join('')}</ul></details>` : ''}
        ${MeshStore.newer ? '<p class="warn">Made by a newer Mesh. You can play and look, but changes are not saved.</p>' : ''}
        ${MeshStore.memoryOnly ? '<p class="warn">This browser stopped Mesh from saving. Your mixes are kept until you close the tab.</p>' : ''}
      </div>
      <h2 class="h">Settings</h2>
      <p class="opts"><button class="act dim" id="m-lights">${dark ? 'Lights on' : 'Lights off'}</button>
        <button class="act dim" id="m-note">${Prefs.get('notation') === 'names' ? 'Show keys as 8A' : 'Show keys as Am'}</button>
        ${MeshStore.memoryOnly ? '<button class="act dim" id="m-dl">Download the .mesh file</button>' : ''}
        <button class="act dim" id="m-folder">Open another folder</button></p>
      <details><summary>Keys</summary><pre class="tags">${[['space', 'play or pause'], ['← →', '10 seconds back or on'], ['1–8', 'jump to a Serato cue'], ['/', 'search'], ['f', 'filter'], ['d', 'djay'], ['t', 'transition'], ['r', 'rate'], ['b', 'djay: previous song'], ['n', 'djay: reset'], ['esc', 'close'], ['[ ]', 'rate: previous, next'], ['enter', 'rate: save and next']].map(([k, v]) => `<b>${k.padEnd(6)}</b>${v}`).join('\n')}</pre></details>
      <details><summary>The waveform's colours</summary><p class="mono dim" style="margin:10px 0 0">Like Serato: red is low (kick, bass), green is mid (vocals, keys), blue is high (hats, cymbals). White means all three at once. The faded part has played.</p></details>
      <p class="note mono">Mesh ${APP_VERSION}. Music, ratings and the .mesh file stay on this computer.</p></div>`;
    const B = $('#layer-body');
    $$('[data-m]', B).forEach(b => b.onclick = () => { const k = b.dataset.m; if (k === 'new') newSet(); else go(k); });
    $('#m-lights').onclick = () => { const t = dark ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { sessionStorage.setItem('mesh3.lights', t); } catch {} renderMenu(); drawWaves(); };
    $('#m-note').onclick = () => { Prefs.set('notation', Prefs.get('notation') === 'names' ? 'camelot' : 'names'); renderMenu(); $('#page').innerHTML = ''; render(); };
    $('#m-dl') && ($('#m-dl').onclick = () => MeshStore.download());
    $('#m-folder').onclick = () => { closeLayer(true); backToOpen(); };
  }

  /* ================================================================ open a folder */
  const openMore = $('#open-more');
  async function verifyPermission(h) {
    try { const o = { mode: 'readwrite' }; if ((await h.queryPermission(o)) === 'granted') return true; return (await h.requestPermission(o)) === 'granted'; } catch { return true; }
  }
  async function pickFolder() {
    try { await openRoot(await window.showDirectoryPicker({ id: 'mesh-music', mode: 'readwrite' })); }
    catch (e) { if (e.name !== 'AbortError') toast(e.message, { bad: true }); }
  }
  async function openRoot(h) {
    if (!(await verifyPermission(h))) { toast('Mesh needs to read and write that folder.', { bad: true }); return; }
    try { await idb.set('lastRoot', h); } catch {}
    const meshes = [];
    for await (const e of h.values()) if (e.kind === 'file' && /\.mesh$/i.test(e.name) && !/\.v\d+-backup\.mesh$/i.test(e.name)) meshes.push(e);
    meshes.sort((a, b) => a.name.localeCompare(b.name));
    if (meshes.length === 1) return openMesh(meshes[0], h);
    if (meshes.length > 1) {
      openMore.innerHTML = `<h2 class="h">Which mesh in ${esc(h.name)}?</h2><ul class="list">${meshes.map((m, n) => `<li class="it"><button class="row" data-i="${n}" style="grid-template-columns:1fr"><span class="gut"><i class="mk"></i><span class="ix">0${n + 1}</span></span><span class="t">${esc(m.name)}</span></button></li>`).join('')}</ul>`;
      $$('[data-i]', openMore).forEach(b => b.onclick = () => openMesh(meshes[+b.dataset.i], h));
      return $('[data-i]', openMore).focus();
    }
    openMore.innerHTML = `<h2 class="h">Start a mesh in ${esc(h.name)}</h2><p class="dim" style="margin:0">One file in the folder's root keeps your mixes. Song paths inside it are relative, so the folder can move.</p>
      <form class="field" id="create" style="margin-top:20px"><input id="create-name" aria-label="Name" maxlength="80" value="${esc(h.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'library')}"><span class="mono dim">.mesh</span><button class="act" type="submit">Start it</button></form>`;
    const inp = $('#create-name'); inp.focus(); inp.select();
    $('#create').onsubmit = async ev => {
      ev.preventDefault();
      const name = inp.value.replace(/[\\/:*?"<>|]/g, '').trim().replace(/\.mesh$/i, ''); if (!name) return inp.focus();
      try { await openMesh(await MeshStore.create(h, name), h); } catch (e) { toast(e.message.startsWith('That') ? e.message : 'Could not make the file: ' + e.message, { bad: true }); }
    };
  }
  async function openMesh(fh, dir) {
    let r;
    try { r = await MeshStore.load(fh, dir); } catch (e) { toast(`${fh.name}: ${e.message}`, { bad: true }); return; }
    S.notice = r.migrated ? 'migrated' : null;
    S.now = null; S.history = []; S.rate.drafts.clear(); S.view = 'deck';
    Library.artCache.clear();
    $('#v-open').hidden = true; $('#app').hidden = false; openMore.innerHTML = ''; $('#page').innerHTML = '';
    Library.onProgress = scanProgress; Library.onDone = afterScan;
    render();
    Library.scan(dir).catch(e => toast('Could not read the folder: ' + e.message, { bad: true }));
  }
  function backToOpen() {
    Library.cancel(); Player.stop(); S.now = null;
    $('#app').hidden = true; $('#v-open').hidden = false; showReopen();
  }
  async function afterScan() {
    if (!MeshStore.newer) {
      let changed = false;
      for (const s of MeshStore.mesh.songs) {
        const e = Library.get(s.path); if (!e) continue;
        const snap = { title: e.title, artist: e.artist, bpm: e.bpm, key: e.k ? e.k.cam : (e.keyRaw || null) };
        for (const k in snap) if ((s[k] ?? null) !== (snap[k] ?? null)) { s[k] = snap[k]; changed = true; }
      }
      if (changed || MeshStore.needsBackup) { MeshStore.ver++; await persist(); }
    }
    renderSoon();
  }
  let scanRaf = 0;
  function scanProgress() {
    if (scanRaf) return;
    scanRaf = requestAnimationFrame(() => {
      scanRaf = 0; where();
      if (Library.scan.done % 150 === 0 || Library.scan.state === 'done') { if (S.view === 'mix' && $('#mlist')) renderMixList(); else if (S.view === 'deck' && $('#R')) renderRight(); else if (S.view === 'rate' && $('#rlist')) { if (!S.now) render(); else renderRateList(); } }
    });
  }

  async function persist() {
    let r;
    try { r = await MeshStore.save(); } catch (e) { toast('Could not write the .mesh file: ' + e.message, { bad: true }); return false; }
    if (r === 'saved' && S.notice === 'migrated' && MeshStore.backupName) { S.notice = null; toast(`Your .mesh file moved to the new format. The original is kept as ${MeshStore.backupName}.`, { ms: 7000 }); }
    if (r === 'memory') { where(); toast('This browser stopped Mesh from saving. Download the .mesh file from the menu to keep your mixes.', { bad: true, ms: 7000 }); }
    if (r === 'readonly') toast('Made by a newer Mesh, so changes are not saved.', { bad: true });
    return r === 'saved' || r === 'reloaded';
  }
  MeshStore.onStatus = () => { if (S.layer === 'menu') renderMenu(); };
  MeshStore.onReload = () => renderSoon();
  MeshStore.onConflict = n => ask({
    title: 'This mesh changed on another computer',
    text: `${n === 1 ? 'One mix was' : n + ' mixes were'} changed in both places, so they can't be joined on their own.`,
    actions: [['mine', 'Keep this computer’s version'], ['theirs', 'Use the other version'], ['cancel', 'Don’t save yet']],
  });
  addEventListener('focus', async () => { if (!$('#app').hidden && await MeshStore.checkDisk()) { toast('Updated with changes from another computer.'); renderSoon(); } });

  /* ================================================================ keyboard */
  function focusSearch() { const i = $(S.view === 'rate' ? '#rq-q' : S.view === 'mix' ? '#mq' : '#dq'); if (i) { i.focus(); i.select(); } }
  document.addEventListener('keydown', e => {
    const typing = e.target.matches('input, textarea, select, [contenteditable]');
    if (e.key === 'Escape') {
      if (S.layer) { e.preventDefault(); closeLayer(); return; }
      if (S.colPick) { const k = S.colPick; S.colPick = null; renderMixList(); $(`[data-colname="${k}"]`)?.focus(); return; }
      if (typing) { e.target.blur(); return; }
      return;
    }
    if ($('#app').hidden) return;
    if (S.layer) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') moveRow(e); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return moveRow(e);
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ' && !e.target.matches('button')) { e.preventDefault(); Player.toggle(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); Player.skip(-10); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); Player.skip(10); }
    else if (e.key === '/') { e.preventDefault(); focusSearch(); }
    else if (e.key === 'r') go('rate');
    else if (e.key === 'd') go('deck');
    else if (e.key === 't') go('mix');
    else if (e.key === 'b' && S.view === 'deck') back();
    else if (e.key === 'n' && S.view === 'deck') newSet();
    else if (/^[1-8]$/.test(e.key) && S.now) { const c = info(S.now).cues?.find(x => x.i === +e.key - 1); if (c) jumpCue(S.now, c.ms); }
    else if (S.view === 'rate' && e.key === '[') stepRate(-1);
    else if (S.view === 'rate' && e.key === ']') stepRate(1);
    else if (S.view === 'rate' && e.key === 'Enter' && !e.target.matches('button')) { e.preventDefault(); $('#rate-next')?.click(); }
  });
  function moveRow(e) {
    const t = e.target, inSearch = t.matches?.('#dq, #rq-q, #mq');
    const list = t.closest?.('.list') || (inSearch ? $({ dq: '#next', 'rq-q': '#rlist', mq: '#mlist' }[t.id]) : null);
    if (!list) return;
    const rows = $$(':scope > .it > .row', list), i = rows.indexOf(t);
    if (i < 0 && !inSearch) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i <= 0) { const sel = { next: '#dq', rlist: '#rq-q', mlist: '#mq' }[list.id]; return sel && $(sel)?.focus(); }
    rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  }

  /* ================================================================ start */
  $('#btn-pick').onclick = pickFolder;
  $('#btn-menu').onclick = () => openLayer('menu');
  $('#btn-deck').onclick = () => go('deck');
  $('#btn-mix').onclick = () => go('mix');
  $('#btn-rate').onclick = () => go('rate');
  async function showReopen() {
    const b = $('#btn-reopen');
    try { const h = await idb.get('lastRoot'); if (h) { b.hidden = false; $('span', b).textContent = h.name; b.onclick = () => openRoot(h); } } catch {}
  }
  $('#btn-pick').insertAdjacentHTML('afterbegin', ICON.folder);
  $$('.brand').forEach(el => el.innerHTML = ICON.logo);
  if (!window.showDirectoryPicker) { $('#open-unsupported').hidden = false; $('#btn-pick').disabled = true; }
  else showReopen();
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => drawWaves());
  addEventListener('beforeunload', e => { if (S.rate.drafts.size || MeshStore.memoryOnly) { e.preventDefault(); e.returnValue = ''; } });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  console.log('%cMesh ' + APP_VERSION, 'font-weight:bold', '— red is bass, green is mids, blue is hats. Serato taught us that.');

  window.Mesh = { S, info, go, take, newSet, Player };
})();
