'use strict';
/* Suggest (Mesh 3) — every song in the library is a candidate for the next song.
   Nothing is chosen by the Key Wheel any more: the wheel only filters songs out.
   A filter is a plain object, so it can be saved under a name and reused (custom filters). */
const Suggest = (() => {
  const TIER_RANK = { harmonic: 0, energy: 1, creative: 2, off: 3, unknown: 4 };
  const ALL_TIERS = ['harmonic', 'energy', 'creative', 'off', 'unknown'];

  /** An empty filter: lets every song through. */
  const blank = () => ({
    q: '',                               // words in title, artist, album, comment, file name
    tiers: ALL_TIERS.slice(),            // Key Wheel moves from the current song that stay in
    offKeys: [],                         // keys switched off on the wheel, e.g. ['3A', '10B']
    bpm: 0,                              // 0 = any; else ± percent from the current song (half/double time counts)
    min: { SINGALONG: 0, ENERGY: 0, GROOVE: 0, ICONIC: 0 },
    roles: [],                           // any of: chill, peak, cold
    langs: [],                           // any of
    hot: false,                          // only hot songs (every rating 4+)
    mesh: 'any',                         // any | new (not mixed from this song yet) | known
  });

  /** Fill in missing fields, so filters saved by older versions still work. */
  function norm(f) {
    const b = blank();
    if (!f || typeof f !== 'object') return b;
    return { ...b, ...f, min: { ...b.min, ...(f.min || {}) }, tiers: Array.isArray(f.tiers) ? f.tiers : b.tiers,
      offKeys: Array.isArray(f.offKeys) ? f.offKeys : [], roles: Array.isArray(f.roles) ? f.roles : [], langs: Array.isArray(f.langs) ? f.langs : [] };
  }

  /** Short descriptions of the conditions in use, e.g. ["harmonic only", "±6% BPM", "energy 4+"]. */
  function describe(f) {
    f = norm(f);
    const out = [];
    if (f.q.trim()) out.push(`"${f.q.trim()}"`);
    if (f.tiers.length < ALL_TIERS.length) out.push(f.tiers.length ? f.tiers.join(' + ') + ' moves' : 'no moves');
    if (f.offKeys.length) out.push(`${f.offKeys.length} ${f.offKeys.length === 1 ? 'key' : 'keys'} off`);
    if (f.bpm) out.push(`±${f.bpm}% bpm`);
    for (const d of Scheme.RATINGS) if (f.min[d.key]) out.push(`${d.label.toLowerCase()} ${f.min[d.key]}+`);
    if (f.roles.length) out.push(f.roles.map(r => Scheme.ROLES.find(o => o.id === r)?.label.toLowerCase() || r).join(' or '));
    if (f.langs.length) out.push(f.langs.map(l => Scheme.LANGUAGES.find(o => o.id === l)?.label || l).join(' or '));
    if (f.hot) out.push('hot');
    if (f.mesh === 'new') out.push('not mixed yet');
    if (f.mesh === 'known') out.push('mixed before');
    return out;
  }
  const count = f => describe(f).length;

  /**
   * Every song except the current one, with its move and BPM difference, filtered and sorted.
   * @param cur     library entry of the current song (or null)
   * @param pool    iterable of library entries
   * @param linked  Set of paths the current song already mixes into
   * @param f       filter (see blank)
   * @param sort    'bpm' (closest first) | 'key' (move, then BPM) | 'energy' | 'name'
   */
  function list(cur, pool, linked, f, sort = 'bpm') {
    f = norm(f);
    const toks = normTxt(f.q).split(/\s+/).filter(Boolean);
    const tiers = new Set(f.tiers), off = new Set(f.offKeys);
    const out = [];
    for (const e of pool) {
      if (cur && e.path === cur.path) continue;
      if (e.unreadable) continue;
      if (toks.length && !toks.every(t => e.hay.includes(t))) continue;
      const mv = cur ? KeyRules.classify(cur.k, e.k) : { tier: 'unknown', word: '', dir: '' };
      if (cur && !tiers.has(mv.tier)) continue;
      if (e.k && off.has(e.k.cam)) continue;
      const b = cur ? KeyRules.bpm(cur.bpm, e.bpm) : null;
      if (f.bpm && cur && (!b || b.abs > f.bpm)) continue;
      const r = e.rating || {};
      if (Scheme.RATINGS.some(d => (r[d.key] || 0) < (f.min[d.key] || 0))) continue;
      if (f.roles.length && !f.roles.some(x => (r.ROLE || []).includes(x))) continue;
      if (f.langs.length && !f.langs.some(x => (r.LANGUAGE || []).includes(x))) continue;
      if (f.hot && !Scheme.isHot(r)) continue;
      const known = linked.has(e.path);
      if (f.mesh === 'new' && known) continue;
      if (f.mesh === 'known' && !known) continue;
      out.push({ e, mv, b, known });
    }
    const bpmGap = x => x.b ? x.b.abs : cur ? 1e9 : (x.e.bpm ?? 1e9);
    const name = (x, y) => (x.e.title || '').localeCompare(y.e.title || '');
    const cmp = {
      bpm: (x, y) => bpmGap(x) - bpmGap(y) || TIER_RANK[x.mv.tier] - TIER_RANK[y.mv.tier] || name(x, y),
      key: (x, y) => TIER_RANK[x.mv.tier] - TIER_RANK[y.mv.tier] || bpmGap(x) - bpmGap(y) || name(x, y),
      energy: (x, y) => (y.e.rating?.ENERGY || 0) - (x.e.rating?.ENERGY || 0) || bpmGap(x) - bpmGap(y) || name(x, y),
      name: (x, y) => name(x, y) || (x.e.artist || '').localeCompare(y.e.artist || ''),
    }[sort] || ((x, y) => bpmGap(x) - bpmGap(y));
    out.sort(cmp);
    return out;
  }

  return { blank, norm, describe, count, list, TIER_RANK, ALL_TIERS };
})();
if (typeof module !== 'undefined') module.exports = Suggest;
