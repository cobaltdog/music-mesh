'use strict';
/* Serato — reads the cue points and overview waveform that Serato DJ stores in a file's tags.
   FLAC: Vorbis comments SERATO_MARKERS_V2 and SERATO_OVERVIEW (base64 of the GEOB-style payload).
   MP3:  ID3 GEOB frames "Serato Markers2" and "Serato Overview".
   Read-only: Mesh never writes these tags. */
const Serato = (() => {
  const utf8 = new TextDecoder('utf-8');

  /* Serato writes base64 without padding and with line breaks; atob needs it tidy. */
  function unb64(s) {
    s = String(s || '').replace(/[^A-Za-z0-9+/]/g, '');
    const r = s.length % 4;
    if (r === 1) s = s.slice(0, -1); else if (r) s += '='.repeat(4 - r);
    const bin = atob(s), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  function find(hay, needle) {
    const n = new TextEncoder().encode(needle);
    outer: for (let i = 0; i + n.length <= hay.length; i++) { for (let j = 0; j < n.length; j++) if (hay[i + j] !== n[j]) continue outer; return i + n.length; }
    return -1;
  }
  /* A FLAC value carries "application/octet-stream\0\0Serato Markers2\0" before the data; a GEOB frame body does not. */
  function payload(bytes, name) { const at = find(bytes.subarray(0, 96), name + '\0'); return at >= 0 ? bytes.subarray(at) : bytes; }
  const hex = (r, g, b) => '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');

  /** Cue points and loops from Markers2 data. Returns { cues:[{i, ms, color, name}], loops:[{i, start, end, name}] } or null. */
  function markers(bytes) {
    if (!bytes || bytes.length < 4) return null;
    const d = payload(bytes, 'Serato Markers2');
    if (d[0] !== 1 || d[1] !== 1) return null;
    let end = d.indexOf(0, 2); if (end < 0) end = d.length;
    const inner = unb64(String.fromCharCode(...d.subarray(2, end)));
    if (inner[0] !== 1 || inner[1] !== 1) return null;
    const cues = [], loops = [];
    let p = 2;
    while (p < inner.length) {
      const z = inner.indexOf(0, p); if (z <= p) break;
      const type = String.fromCharCode(...inner.subarray(p, z)); p = z + 1;
      if (p + 4 > inner.length) break;
      const len = u32(inner, p); p += 4;
      const e = inner.subarray(p, p + len); p += len;
      if (type === 'CUE' && e.length >= 12) {
        const nz = e.indexOf(0, 12);
        cues.push({ i: e[1], ms: u32(e, 2), color: hex(e[7], e[8], e[9]), name: utf8.decode(e.subarray(12, nz < 0 ? e.length : nz)) });
      } else if (type === 'LOOP' && e.length >= 20) {
        const nz = e.indexOf(0, 20);
        loops.push({ i: e[1], start: u32(e, 2), end: u32(e, 6), name: utf8.decode(e.subarray(20, nz < 0 ? e.length : nz)) });
      }
    }
    cues.sort((a, b) => a.i - b.i);
    return { cues, loops };
  }

  /** Serato's overview: 240 columns. Returns an array of 240 levels, 0–255, or null. */
  function overview(bytes) {
    if (!bytes || bytes.length < 16) return null;
    const d = payload(bytes, 'Serato Overview');
    if (d[0] !== 1 || d.length < 2 + 240 * 16) return null;
    const out = new Array(240); let max = 1;
    for (let c = 0; c < 240; c++) {
      let m = 0; for (let k = 0; k < 16; k++) m = Math.max(m, d[2 + c * 16 + k]);
      out[c] = m; if (m > max) max = m;
    }
    return out.map(v => Math.round(v / max * 255));
  }

  /** Serato's beatgrid: 01 00, u32 count, then markers of 8 bytes each — f32 seconds + u32 beats to the next marker,
      and for the last one f32 seconds + f32 bpm. Returns [{pos, beats}|{pos, bpm}] or null. */
  function beatgrid(bytes) {
    if (!bytes || bytes.length < 14) return null;
    const d = payload(bytes, 'Serato BeatGrid');
    if (d[0] !== 1 || d[1] !== 0) return null;
    const n = u32(d, 2), dv = new DataView(d.buffer, d.byteOffset, d.byteLength), out = [];
    if (!n || 6 + n * 8 > d.length) return null;
    for (let i = 0, p = 6; i < n; i++, p += 8) {
      const pos = dv.getFloat32(p);
      if (i === n - 1) { const bpm = dv.getFloat32(p + 4); if (!(bpm > 20 && bpm < 400)) return null; out.push({ pos, bpm }); }
      else out.push({ pos, beats: dv.getUint32(p + 4) });
    }
    return out;
  }

  /** Beats between t0 and t1 (seconds) on a grid, each { t, down } where down marks the first beat of a bar.
      Bars count from the first marker; the grid is carried on before the first marker and after the last. */
  function beats(grid, t0, t1, max = 600) {
    const out = [];
    if (!grid?.length) return out;
    let idx = 0;
    for (let i = 0; i < grid.length; i++) {
      const m = grid[i], last = i === grid.length - 1;
      const sp = last ? 60 / m.bpm : (grid[i + 1].pos - m.pos) / m.beats;
      if (!(sp > 0.05)) { idx += last ? 0 : m.beats; continue; }
      const end = last ? Infinity : grid[i + 1].pos;
      let k = i === 0 ? Math.ceil((t0 - m.pos) / sp) : Math.max(0, Math.ceil((t0 - m.pos) / sp));
      for (; m.pos + k * sp < end && m.pos + k * sp <= t1; k++) {
        out.push({ t: m.pos + k * sp, down: (((idx + k) % 4) + 4) % 4 === 0 });
        if (out.length >= max) return out;
      }
      idx += last ? 0 : m.beats;
    }
    return out;
  }
  /** Tempo the grid ends on, or null. */
  const gridBpm = g => g?.length ? g[g.length - 1].bpm : null;

  /** From FLAC Vorbis tags (map of UPPERCASE key → values). */
  function fromFlac(tags) {
    let m = null, o = null, g = null;
    try { if (tags.SERATO_MARKERS_V2) m = markers(unb64(tags.SERATO_MARKERS_V2[0])); } catch (e) { /* malformed: no cues */ }
    try { if (tags.SERATO_OVERVIEW) o = overview(unb64(tags.SERATO_OVERVIEW[0])); } catch (e) { /* no overview */ }
    try { if (tags.SERATO_BEATGRID) g = beatgrid(unb64(tags.SERATO_BEATGRID[0])); } catch (e) { /* no grid */ }
    return { cues: m ? m.cues : [], loops: m ? m.loops : [], overview: o, grid: g };
  }
  /** From raw GEOB data (MP3). */
  function fromGeob(markersData, overviewData, gridData) {
    let m = null, o = null, g = null;
    try { m = markers(markersData); } catch (e) {}
    try { o = overview(overviewData); } catch (e) {}
    try { g = beatgrid(gridData); } catch (e) {}
    return { cues: m ? m.cues : [], loops: m ? m.loops : [], overview: o, grid: g };
  }

  return { markers, overview, beatgrid, beats, gridBpm, fromFlac, fromGeob, unb64 };
})();
if (typeof module !== 'undefined') module.exports = Serato;
