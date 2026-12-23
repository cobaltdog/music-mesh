/* Mesh 3 core tests: node tests/core.test.js [some.flac]
   Serato cue + overview parsing, the cold-start attribute, Suggest (all songs, filters only remove), FLAC re-tag safety. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const { normTxt } = require('../js/util.js');
global.normTxt = normTxt;
global.KeyRules = require('../js/keyrules.js');
global.Scheme = require('../js/scheme.js');
const Serato = require('../js/serato.js');
const Suggest = require('../js/suggest.js');
const FlacTags = require('../js/flactags.js');
const Wave = require('../js/wave.js');

let n = 0;
const test = (name, fn) => Promise.resolve().then(fn).then(() => { n++; console.log('ok  ', name); }, e => { console.error('FAIL', name, '\n', e); process.exitCode = 1; });

/* Build Serato Markers2 the way Serato does (see tests/make_library.py). */
const bytes = s => Buffer.from(s, 'latin1');
function markers2(cues, { header = true } = {}) {
  const parts = [Buffer.from([1, 1])];
  for (const [i, ms, rgb, name] of cues) {
    const d = Buffer.concat([Buffer.from([0, i]), Buffer.from([ms >>> 24, (ms >> 16) & 255, (ms >> 8) & 255, ms & 255]), Buffer.from([0, ...rgb, 0, 0]), Buffer.from(name, 'utf8'), Buffer.from([0])]);
    const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
    parts.push(bytes('CUE\0'), len, d);
  }
  const loop = Buffer.concat([Buffer.from([0, 0]), Buffer.from([0, 0, 0x27, 0x10]), Buffer.from([0, 0, 0x4e, 0x20]), Buffer.from([255, 255, 255, 255, 0, 0x27, 0xaa, 0xe1, 0, 0]), bytes('Loop A\0')]);
  const ll = Buffer.alloc(4); ll.writeUInt32BE(loop.length); parts.push(bytes('LOOP\0'), ll, loop);
  parts.push(Buffer.from([0]));
  const b = Buffer.concat(parts).toString('base64').replace(/=+$/, '');
  const body = Buffer.concat([Buffer.from([1, 1]), bytes(b.match(/.{1,72}/g).join('\n')), Buffer.alloc(200)]);
  return header ? Buffer.concat([bytes('application/octet-stream\0\0Serato Markers2\0'), body]) : body;
}

(async () => {
  await test('Serato: cues and loops from a FLAC value', () => {
    const v = markers2([[0, 0, [0xcc, 0, 0], 'Start'], [2, 61250, [0, 0, 0xcc], 'Drop'], [1, 30500, [0xcc, 0x88, 0], '']]).toString('base64');
    const r = Serato.fromFlac({ SERATO_MARKERS_V2: [v] });
    assert.deepStrictEqual(r.cues.map(c => [c.i, c.ms, c.color, c.name]), [[0, 0, '#cc0000', 'Start'], [1, 30500, '#cc8800', ''], [2, 61250, '#0000cc', 'Drop']]);
    assert.deepStrictEqual(r.loops.map(l => [l.start, l.end, l.name]), [[10000, 20000, 'Loop A']]);
  });
  await test('Serato: base64 with line breaks and no padding', () => {
    const v = markers2([[3, 123456, [0, 0xcc, 0], 'Vocal']]).toString('base64').replace(/=+$/, '').replace(/(.{60})/g, '$1\n');
    assert.strictEqual(Serato.fromFlac({ SERATO_MARKERS_V2: [v] }).cues[0].ms, 123456);
  });
  await test('Serato: MP3 GEOB data (no header)', () => {
    const r = Serato.fromGeob(new Uint8Array(markers2([[4, 9000, [1, 2, 3], 'Hook']], { header: false })), null);
    assert.strictEqual(r.cues[0].name, 'Hook'); assert.strictEqual(r.cues[0].color, '#010203');
  });
  await test('Serato: overview is 240 levels, loudest = 255', () => {
    const d = Buffer.alloc(2 + 240 * 16); d[0] = 1; d[1] = 5;
    for (let c = 0; c < 240; c++) d.fill(c < 120 ? 40 : 160, 2 + c * 16, 2 + c * 16 + 16);
    const r = Serato.fromFlac({ SERATO_OVERVIEW: [Buffer.concat([bytes('application/octet-stream\0\0Serato Overview\0'), d]).toString('base64')] });
    assert.strictEqual(r.overview.length, 240); assert.strictEqual(r.overview[239], 255); assert.strictEqual(r.overview[0], Math.round(40 / 160 * 255));
  });
  await test('Serato: junk gives no cues, never throws', () => {
    assert.deepStrictEqual(Serato.fromFlac({ SERATO_MARKERS_V2: ['AQFDT0xPUgAAAAAEAP///0JQTUxPQ0sAAAAAAQAA'] }).cues, []);
    assert.deepStrictEqual(Serato.fromFlac({ SERATO_MARKERS_V2: ['%%%'] }).cues, []);
  });

  await test('Serato: beatgrid, bars counted from the first marker', () => {
    const d = Buffer.alloc(2 + 4 + 16 + 1); d[0] = 1; d[1] = 0; d.writeUInt32BE(2, 2);
    d.writeFloatBE(0.5, 6); d.writeUInt32BE(8, 10);            // 8 beats from 0.5 s to 4.5 s (120 bpm)
    d.writeFloatBE(4.5, 14); d.writeFloatBE(100, 18);          // then 100 bpm
    const g = Serato.fromFlac({ SERATO_BEATGRID: [Buffer.concat([bytes('application/octet-stream\0\0Serato BeatGrid\0'), d]).toString('base64')] }).grid;
    assert.deepStrictEqual(g, [{ pos: 0.5, beats: 8 }, { pos: 4.5, bpm: 100 }]);
    assert.strictEqual(Serato.gridBpm(g), 100);
    const b = Serato.beats(g, 0, 6);
    assert.deepStrictEqual(b.slice(0, 3).map(x => x.t), [0, 0.5, 1]);   // carried on before the first marker
    assert.deepStrictEqual(b.filter(x => x.down).map(x => x.t), [0.5, 2.5, 4.5]);
    assert.ok(Math.abs(b.at(-1).t - 5.7) < 1e-6);            // 4.5 + 2 × 0.6
    assert.deepStrictEqual(Serato.beats([{ pos: 1, bpm: 120 }], 0, 1).map(x => [x.t, x.down]), [[0, false], [0.5, false], [1, true]]);
  });
  await test('Wave: 100 columns a second, bands split by frequency', () => {
    const rate = 22050, len = rate * 2, x = new Float32Array(len);
    for (let i = 0; i < len; i++) x[i] = i < rate ? Math.sin(2 * Math.PI * 55 * i / rate) : 0.5 * Math.sin(2 * Math.PI * 6000 * i / rate);
    const w = Wave.analyse([x], len, rate);
    assert.strictEqual(w.res, 100); assert.strictEqual(w.pk.length, 200);
    assert.ok(w.lo[50] > 200 && w.hi[50] < 60, 'first second is bass');
    assert.ok(w.hi[150] > 200 && w.lo[150] < 60, 'second second is treble');
  });
  await test('Scheme: cold start reads, writes and is extra to Role', () => {
    const r = Scheme.read({ ROLE: ['chill;cold'] });
    assert.deepStrictEqual(r.ROLE, ['chill', 'cold']); assert.ok(Scheme.isCold(r));
    assert.deepStrictEqual(Scheme.read({ COMMENT: ['warm one #cold #peak @en'] }).ROLE, ['cold', 'peak']);
    const only = { ...Scheme.empty(), SINGALONG: 1, ENERGY: 1, GROOVE: 1, ICONIC: 1, ROLE: ['cold'], LANGUAGE: ['en'] };
    assert.deepStrictEqual(Scheme.missing(only), ['Role']);
    const out = Scheme.apply(['TITLE=x', 'COMMENT=nice'], { ...only, ROLE: ['peak', 'cold'] }, 'nice');
    assert.ok(out.includes('ROLE=peak;cold')); assert.ok(out.includes('COMMENT=nice #peak #cold @en'));
  });
  await test('Scheme: hot means every rating 4+', () => {
    assert.ok(Scheme.isHot({ SINGALONG: 4, ENERGY: 5, GROOVE: 4, ICONIC: 4 }));
    assert.ok(!Scheme.isHot({ SINGALONG: 4, ENERGY: 5, GROOVE: 3, ICONIC: 4 }));
  });

  /* a small library for Suggest */
  const mk = (path, bpm, cam, rating = {}) => ({ path, title: path, artist: 'A', bpm, k: KeyRules.parse(cam), rating: { ...Scheme.empty(), ...rating }, hay: normTxt(path) });
  const cur = mk('cur', 124, '8A');
  const lib = [cur, mk('same', 124, '8A'), mk('up', 125, '9A', { ENERGY: 5 }), mk('far', 140, '8A'), mk('off', 124, '3B'), mk('nokey', 124, null),
    mk('hot', 123, '7A', { SINGALONG: 4, ENERGY: 4, GROOVE: 5, ICONIC: 4, ROLE: ['peak'] }), mk('cold', 126, '8B', { ROLE: ['cold'] }), mk('half', 62, '8A')];

  await test('Suggest: every song except the current one, with no filter', () => {
    const r = Suggest.list(cur, lib, new Set(), Suggest.blank());
    assert.strictEqual(r.length, lib.length - 1); assert.ok(!r.some(x => x.e.path === 'cur'));
  });
  await test('Suggest: the Key Wheel only takes songs out', () => {
    const off = Suggest.list(cur, lib, new Set(), { offKeys: ['8A'] }).map(x => x.e.path);
    assert.ok(!off.includes('same') && !off.includes('far') && off.includes('up') && off.includes('nokey'));
    const harm = Suggest.list(cur, lib, new Set(), { tiers: ['harmonic'] }).map(x => x.e.path).sort();
    assert.deepStrictEqual(harm, ['cold', 'far', 'half', 'hot', 'same', 'up']);
  });
  await test('Suggest: BPM, ratings, roles, hot, mixed-before', () => {
    const p = f => Suggest.list(cur, lib, new Set(['same']), f).map(x => x.e.path).sort();
    assert.deepStrictEqual(p({ bpm: 3 }), ['cold', 'half', 'hot', 'nokey', 'off', 'same', 'up']);
    assert.deepStrictEqual(p({ min: { ENERGY: 4 } }), ['hot', 'up']);
    assert.deepStrictEqual(p({ roles: ['cold'] }), ['cold']);
    assert.deepStrictEqual(p({ hot: true }), ['hot']);
    assert.deepStrictEqual(p({ mesh: 'known' }), ['same']);
    assert.ok(!p({ mesh: 'new' }).includes('same'));
  });
  await test('Suggest: sorts', () => {
    assert.strictEqual(Suggest.list(cur, lib, new Set(), {}, 'bpm')[0].b.abs, 0);
    const k = Suggest.list(cur, lib, new Set(), {}, 'key').map(x => x.mv.tier);
    assert.deepStrictEqual(k, [...k].sort((a, b) => Suggest.TIER_RANK[a] - Suggest.TIER_RANK[b]));
    assert.strictEqual(Suggest.list(cur, lib, new Set(), {}, 'energy')[0].e.path, 'up');
  });
  await test('Suggest: describe and old saved filters', () => {
    assert.deepStrictEqual(Suggest.describe({ bpm: 6, hot: true, offKeys: ['1A'] }), ['1 key off', '±6% bpm', 'hot']);
    assert.strictEqual(Suggest.count(null), 0);
    assert.deepStrictEqual(Suggest.norm({ min: { ENERGY: 3 } }).min, { SINGALONG: 0, ENERGY: 3, GROOVE: 0, ICONIC: 0 });
  });

  const flac = process.argv[2];
  if (flac) await test('FlacTags: re-tag keeps audio and Serato tags byte for byte', async () => {
    const buf = fs.readFileSync(flac), file = new Blob([buf]);
    const parsed = await FlacTags.parse(file);
    const r = { ...Scheme.read(parsed.tags), ENERGY: 5, ROLE: ['peak', 'cold'] };
    const out = Buffer.from(await (await FlacTags.retag(file, parsed, Scheme.apply(parsed.entries, r, 'test'))).arrayBuffer());
    const again = await FlacTags.parse(new Blob([out]));
    assert.ok(buf.subarray(parsed.audioOffset).equals(out.subarray(again.audioOffset)));
    assert.deepStrictEqual(again.tags.SERATO_MARKERS_V2, parsed.tags.SERATO_MARKERS_V2);
    assert.deepStrictEqual(Scheme.read(again.tags).ROLE, ['peak', 'cold']);
    assert.ok(Serato.fromFlac(again.tags).cues.length >= 2);
  });
  console.log(`\n${n} passed`);
})();
