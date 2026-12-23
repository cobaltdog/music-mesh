'use strict';
/* Small shared helpers. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtN = n => Number(n || 0).toLocaleString('en');
const nowISO = () => new Date().toISOString();
const normTxt = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const fmtT = s => { if (!isFinite(s) || s < 0) s = 0; const m = Math.floor(s / 60), x = Math.floor(s % 60); return m + ':' + String(x).padStart(2, '0'); };
const fmtBpm = b => b == null ? '' : (b % 1 ? b.toFixed(1) : String(b));
const APP_VERSION = '3.9.0';

/* IndexedDB key/value store: folder handle, tag cache, waveforms. Same database as Mesh 1 and 2, so the last folder carries over. */
const idb = (() => {
  let p;
  const db = () => p ||= new Promise((res, rej) => {
    const r = indexedDB.open('mesh-app', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return {
    async get(k) { const d = await db(); return new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
    async set(k, v) { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); },
    async del(k) { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = res; t.onerror = () => rej(t.error); }); },
  };
})();

/* Things you chose on this device: notation, the filter in use, the rating column and its sort. */
const Prefs = (() => {
  const P = 'mesh3.';
  const DEF = { notation: 'camelot', mcols: ['MOVE', 'TEMPO', 'ENERGY'], msort: { i: -1, dir: 0 }, rateFilter: 'todo' };
  const get = k => { try { const v = localStorage.getItem(P + k); return v == null ? structuredClone(DEF[k]) : JSON.parse(v); } catch { return structuredClone(DEF[k]); } };
  const set = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch {} };
  return { get, set, DEF };
})();

/* The Mesh mark, and icons each asked for by name: play/pause, previous/reset, the transition arrow, rating stars, the folder on the open button, hot and cold start. */
const ICON = {
  /* the Mesh mark: rings near, dots far; same drawing as icons/icon.svg, without the tile */
  logo: '<svg class="logo" viewBox="-2.0 -2.0 104.0 65.2" fill="currentColor" aria-hidden="true"><path d="M54.7 53.1 L54.6 54.4 L54.3 55.6 L53.8 56.8 L53.2 57.9 L52.3 58.9 L51.4 59.7 L50.3 60.3 L49.1 60.8 L47.9 61.1 L46.6 61.2 L45.4 61.1 L44.1 60.8 L43.0 60.3 L41.9 59.7 L40.9 58.9 L40.1 57.9 L39.4 56.8 L39.0 55.6 L38.7 54.4 L38.6 53.1 L38.7 51.9 L39.0 50.7 L39.4 49.5 L40.1 48.4 L40.9 47.4 L41.9 46.6 L43.0 46.0 L44.1 45.5 L45.4 45.2 L46.6 45.1 L47.9 45.2 L49.1 45.5 L50.3 46.0 L51.4 46.6 L52.3 47.4 L53.2 48.4 L53.8 49.5 L54.3 50.7 L54.6 51.9 Z" fill-rule="evenodd"/><path d="M100.0 48.6 L99.9 49.8 L99.6 51.1 L99.1 52.2 L98.5 53.3 L97.6 54.3 L96.7 55.1 L95.6 55.8 L94.4 56.2 L93.2 56.5 L91.9 56.6 L90.7 56.5 L89.4 56.2 L88.3 55.8 L87.2 55.1 L86.2 54.3 L85.4 53.3 L84.7 52.2 L84.3 51.1 L84.0 49.8 L83.9 48.6 L84.0 47.3 L84.3 46.1 L84.7 44.9 L85.4 43.8 L86.2 42.9 L87.2 42.0 L88.3 41.4 L89.4 40.9 L90.7 40.6 L91.9 40.5 L93.2 40.6 L94.4 40.9 L95.6 41.4 L96.7 42.0 L97.6 42.9 L98.5 43.8 L99.1 44.9 L99.6 46.1 L99.9 47.3 Z" fill-rule="evenodd"/><path d="M35.5 25.8 L35.3 28.6 L34.6 31.3 L33.6 33.9 L32.1 36.3 L30.3 38.4 L28.2 40.2 L25.8 41.6 L23.2 42.7 L20.5 43.4 L17.8 43.6 L15.0 43.4 L12.3 42.7 L9.7 41.6 L7.3 40.2 L5.2 38.4 L3.4 36.3 L1.9 33.9 L0.9 31.3 L0.2 28.6 L0.0 25.8 L0.2 23.0 L0.9 20.3 L1.9 17.8 L3.4 15.4 L5.2 13.3 L7.3 11.5 L9.7 10.0 L12.3 8.9 L15.0 8.3 L17.8 8.1 L20.5 8.3 L23.2 8.9 L25.8 10.0 L28.2 11.5 L30.3 13.3 L32.1 15.4 L33.6 17.8 L34.6 20.3 L35.3 23.0 Z M28.8 25.2 L28.5 23.5 L28.0 21.9 L27.3 20.3 L26.3 18.9 L25.1 17.6 L23.8 16.6 L22.2 15.7 L20.6 15.2 L18.9 14.9 L17.2 14.8 L15.5 15.0 L13.8 15.5 L12.2 16.3 L10.8 17.3 L9.6 18.4 L8.5 19.8 L7.7 21.3 L7.1 23.0 L6.8 24.7 L6.7 26.4 L7.0 28.1 L7.5 29.8 L8.2 31.3 L9.2 32.8 L10.4 34.0 L11.7 35.1 L13.3 35.9 L14.9 36.5 L16.6 36.8 L18.3 36.8 L20.0 36.6 L21.7 36.1 L23.3 35.4 L24.7 34.4 L25.9 33.2 L27.0 31.8 L27.8 30.3 L28.4 28.7 L28.7 27.0 Z" fill-rule="evenodd"/><path d="M86.1 17.8 L85.9 20.5 L85.2 23.2 L84.1 25.8 L82.7 28.2 L80.9 30.3 L78.8 32.1 L76.4 33.6 L73.8 34.6 L71.1 35.3 L68.3 35.5 L65.5 35.3 L62.8 34.6 L60.3 33.6 L57.9 32.1 L55.8 30.3 L54.0 28.2 L52.5 25.8 L51.4 23.2 L50.8 20.5 L50.6 17.8 L50.8 15.0 L51.4 12.3 L52.5 9.7 L54.0 7.3 L55.8 5.2 L57.9 3.4 L60.3 1.9 L62.8 0.9 L65.5 0.2 L68.3 0.0 L71.1 0.2 L73.8 0.9 L76.4 1.9 L78.8 3.4 L80.9 5.2 L82.7 7.3 L84.1 9.7 L85.2 12.3 L85.9 15.0 Z M79.3 17.2 L79.1 15.5 L78.6 13.8 L77.9 12.2 L76.9 10.8 L75.7 9.6 L74.3 8.5 L72.8 7.7 L71.2 7.1 L69.5 6.8 L67.7 6.7 L66.0 7.0 L64.4 7.5 L62.8 8.2 L61.4 9.2 L60.1 10.4 L59.1 11.7 L58.2 13.3 L57.7 14.9 L57.4 16.6 L57.3 18.3 L57.5 20.0 L58.0 21.7 L58.8 23.3 L59.8 24.7 L60.9 25.9 L62.3 27.0 L63.8 27.8 L65.5 28.4 L67.2 28.7 L68.9 28.8 L70.6 28.5 L72.3 28.0 L73.8 27.3 L75.3 26.3 L76.5 25.1 L77.6 23.8 L78.4 22.2 L79.0 20.6 L79.3 18.9 Z" fill-rule="evenodd"/><path d="M25.8 38.3 L45.0 54.9 L48.3 51.4 L30.6 33.2 Z" fill-rule="evenodd"/><path d="M48.7 54.4 L63.8 31.8 L57.8 28.2 L44.6 51.9 Z" fill-rule="evenodd"/><path d="M74.3 31.3 L90.0 50.0 L93.8 47.1 L79.8 27.0 Z" fill-rule="evenodd"/></svg>',
  play: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.6v14.8a.9.9 0 0 0 1.4.8l11.6-7.4a.9.9 0 0 0 0-1.6L8.4 3.8A.9.9 0 0 0 7 4.6z" fill="currentColor"/></svg>',
  pause: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="4" width="4.5" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4.5" height="16" rx="1" fill="currentColor"/></svg>',
  star: '<svg class="ic star" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.4 6.3-.9z" fill="currentColor"/></svg>',
  prev: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5.5M11 5.5 4.5 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  reset: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  arrow: '<svg class="arrow" viewBox="0 0 200 44" aria-hidden="true"><path d="M4 22h186M170 6l20 16-20 16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  back10: '<svg class="ic" viewBox="0 0 32 32" aria-hidden="true"><path d="M9.2 9.6A10 10 0 1 1 6 16.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M9.6 4.6v5.4H4.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><text x="16.4" y="20.2" text-anchor="middle" font-size="9.5" font-weight="700" font-family="system-ui, sans-serif" fill="currentColor">10</text></svg>',
  fwd10: '<svg class="ic" viewBox="0 0 32 32" aria-hidden="true"><path d="M22.8 9.6A10 10 0 1 0 26 16.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M22.4 4.6v5.4h5.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><text x="15.6" y="20.2" text-anchor="middle" font-size="9.5" font-weight="700" font-family="system-ui, sans-serif" fill="currentColor">10</text></svg>',
  filter: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 5h17l-6.6 7.6v5.6l-3.8 1.8v-7.4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  folder: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2.2h8.4A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  fire: '<svg class="flag hot" viewBox="0 0 12 14" aria-hidden="true"><path d="M6.2 0c.4 2-.6 3.2-1.6 4.4C3.6 5.6 2.4 7 2.4 9a3.6 3.6 0 0 0 7.2.2c0-1.4-.6-2.4-1.3-3.2-.1 1-.6 1.7-1.3 2 .5-2.3-.1-5.6-.8-8z" fill="currentColor"/></svg>',
  cold: '<svg class="flag cold" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1v12M1.8 4l10.4 6M1.8 10l10.4-6M5.4 1.8 7 3.2l1.6-1.4M5.4 12.2 7 10.8l1.6 1.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
};

if (typeof module !== 'undefined') module.exports = { normTxt, fmtT };
