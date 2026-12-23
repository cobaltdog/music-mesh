'use strict';
/* Wave — the waveform for one song, coloured by frequency the way Serato draws it:
   red = lows (kick, bass), green = mids (vocals, keys), blue = highs (hats, cymbals).
   Detailed enough for a zoomed, scrolling view: 100 columns per second of audio (one every 10 ms),
   each with a peak level and three band levels. Decoded in the browser once, cached per file size + date
   (about 140 KB for a 6-minute song). Serato's own 240-column overview stands in, uncoloured, while it loads.
   One decode at a time, so a long library never floods memory. */
const Wave = (() => {
  const RES = 100, RATE = 22050;
  const mem = new Map();
  let chain = Promise.resolve();

  const keyOf = e => `wave3:${e.path}:${e.size}:${e.mtime}`;

  /** Instant stand-in: Serato's overview (needs the song's length to place it), or null. */
  function overview(e) {
    if (!e?.overview || !e.duration) return null;
    return { pk: Uint8Array.from(e.overview), lo: null, mi: null, hi: null, res: e.overview.length / e.duration, duration: e.duration };
  }

  /* Split into three bands with two one-pole low-pass filters (≈200 Hz and ≈2.2 kHz); keep the peak of each per column. */
  function analyse(ch, len, rate = RATE) {
    const N = Math.max(1, Math.ceil(len / rate * RES)), per = rate / RES;
    const a1 = 1 - Math.exp(-2 * Math.PI * 200 / rate), a2 = 1 - Math.exp(-2 * Math.PI * 2200 / rate);
    const pk = new Float32Array(N), lo = new Float32Array(N), mi = new Float32Array(N), hi = new Float32Array(N);
    let l1 = 0, l2 = 0;
    for (let i = 0; i < N; i++) {
      const a = Math.floor(i * per), b = Math.min(len, Math.max(a + 1, Math.floor((i + 1) * per)));
      let p = 0, L = 0, M = 0, H = 0;
      for (let j = a; j < b; j++) {
        let x = ch[0][j]; for (let c = 1; c < ch.length; c++) x += ch[c][j]; x /= ch.length;
        l1 += a1 * (x - l1); l2 += a2 * (x - l2);
        const ax = x < 0 ? -x : x, al = l1 < 0 ? -l1 : l1, m = l2 - l1, am = m < 0 ? -m : m, h = x - l2, ah = h < 0 ? -h : h;
        if (ax > p) p = ax; if (al > L) L = al; if (am > M) M = am; if (ah > H) H = ah;
      }
      pk[i] = p; lo[i] = L; mi[i] = M; hi[i] = H;
    }
    const q = arr => { let m = 1e-6; for (const v of arr) if (v > m) m = v; return Uint8Array.from(arr, v => Math.round(v / m * 255)); };
    return { pk: q(pk), lo: q(lo), mi: q(mi), hi: q(hi), res: RES };
  }

  async function decode(e) {
    const buf = await (await e.handle.getFile()).arrayBuffer();
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const audio = await new Ctx(1, 1, RATE).decodeAudioData(buf);
    const ch = [...Array(Math.min(2, audio.numberOfChannels)).keys()].map(c => audio.getChannelData(c));
    return { ...analyse(ch, ch[0].length, audio.sampleRate), duration: audio.duration };
  }

  /** { pk, lo, mi, hi, res, duration } for a library entry: levels 0–255, res columns per second. Resolves null if it can't be read. */
  function get(e) {
    if (!e) return Promise.resolve(null);
    const k = keyOf(e);
    if (mem.has(k)) return mem.get(k);
    const p = (async () => {
      try { const c = await idb.get(k); if (c?.pk) return c; } catch {}
      const job = chain.then(() => decode(e));
      chain = job.catch(() => {});
      try { const r = await job; try { await idb.set(k, r); } catch {} return r; }
      catch (err) { console.warn('waveform', e.path, err); mem.delete(k); return null; }
    })();
    mem.set(k, p);
    if (mem.size > 40) mem.delete(mem.keys().next().value);   // keep the 40 most recent in memory; the rest stay cached on disk
    return p;
  }

  return { get, overview, analyse, RES };
})();
if (typeof module !== 'undefined') module.exports = Wave;
