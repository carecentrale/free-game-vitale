// Bird facts (SPEC-037): the rules of the backend function "bird-facts", kept apart from the server parts so the tests
// can run them. A fact is one true, simple thing about a kind of bird, written in five reading versions (one for each
// Words-level band). It is written by one AI request and checked by a second, separate AI request; only a fact that
// passes every check, and whose five versions are within their word limits when counted here in code, is approved.
// Nothing about any child or player is ever part of a request: only the bird kind, the place, the rules and pool facts.
export const KINDS = {
  songbird: { name: 'songbird', places: ['grassland', 'forest', 'savanna', 'taiga'] },
  parrot: { name: 'parrot', places: ['rainforest'] },
  owl: { name: 'owl', places: ['forest', 'taiga'] },
  duck: { name: 'duck', places: ['lake', 'river'] },
  penguin: { name: 'penguin', places: ['snow near the sea'] },
  gull: { name: 'gull', places: ['sea', 'beach'] },
  geese: { name: 'goose', places: ['sky over grassland, forest or taiga'] },
  hawk: { name: 'hawk', places: ['grassland', 'savanna', 'desert'] },
};
// Trees (0.6.134, SPEC-064): the same pool, the same writer, the same checker and the same five versions. A tree's kind is
// tree_<its number in the tree table> (www/data/trees.csv); its name, place and sizes come from the table row. The writer
// is given the row and writes the fun fact only; the checker also rejects a fact with any number that differs from the row.
// Trees are asked for only when the owner's switch is on (market_settings tree_facts, the Trees card; on when not set).
// Bushes (0.6.154): the same again, kind bush_<its number in the bush table> (www/data/bushes.csv), with the same switch.
// Every plant fact (trees and bushes) also has to pass "noeat": it never suggests that people eat or taste any part of a
// plant, since some berries and nuts look alike and are poisonous. What animals eat is fine.
export const isTreeKind = k => /^(tree|bush)_\d{1,4}$/.test(String(k));
const csvRows = text => {
  const rows = []; let row = [], cell = '', q = false; text = String(text || '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
};
// The tree kinds from the tree table: { tree_36: { name: 'red maple', places: ['forest'], sizes: '...' } }
export function treeKindsFrom(csv) {
  const rows = csvRows(csv), out = {};
  if (rows.length < 2) return out;
  const head = rows[0].map(h => h.trim().toLowerCase()), col = w => head.findIndex(h => h.startsWith(w));
  const C = { no: col('no'), name: col('tree'), full: col('full-grown height'), cm: col('trunk width'), life: col('can live'), home: col('home') };
  for (const r of rows.slice(1)) {
    const no = parseInt(r[C.no], 10), name = String(r[C.name] || '').trim();
    if (!Number.isInteger(no) || !name) continue;
    const at = i => i >= 0 ? String(r[i] || '').trim() : '';
    const sizes = ['full-grown height: up to ' + at(C.full) + ' metres', at(C.cm) ? 'trunk: up to ' + at(C.cm) + ' cm wide' : '', at(C.life) ? 'can live to ' + at(C.life) + ' years' : ''].filter(Boolean).join('; ');
    out['tree_' + no] = { name, places: [(at(C.home) || 'forest').toLowerCase()], sizes, tree: true };
  }
  return out;
}
// The bush kinds from the bush table: { bush_2: { name: 'red-osier dogwood', places: ['forest', 'grassland'], sizes: '...' } }
export function bushKindsFrom(csv) {
  const rows = csvRows(csv), out = {};
  if (rows.length < 2) return out;
  const head = rows[0].map(h => h.trim().toLowerCase()), col = w => head.findIndex(h => h.startsWith(w));
  const C = { no: col('no'), name: col('bush'), full: col('full-grown height'), wide: col('width'), berry: col('berries'), home: col('home') };
  for (const r of rows.slice(1)) {
    const no = parseInt(r[C.no], 10), name = String(r[C.name] || '').trim();
    if (!Number.isInteger(no) || !name) continue;
    const at = i => i >= 0 ? String(r[i] || '').trim() : '';
    const sizes = ['full-grown height: up to ' + at(C.full) + ' metres', at(C.wide) ? 'width: up to ' + at(C.wide) + ' metres' : '', at(C.berry) ? 'berries or flowers: ' + at(C.berry).toLowerCase() : ''].filter(Boolean).join('; ');
    out['bush_' + no] = { name, places: (at(C.home) || 'Forest').split(/;|,/).map(h => h.trim().toLowerCase()).filter(Boolean), sizes, tree: true, plant: 'bush' };
  }
  return out;
}
let TREE_KINDS = {};
export const setTreeKinds = k => { TREE_KINDS = k && typeof k === 'object' ? k : {}; };
const kindOf = kind => KINDS[kind] || TREE_KINDS[kind];
export const WORD_LIMITS = [10, 12, 15, 18, 20];   // band 1 (Words levels 1 to 20) to band 5 (81 to 100)
export const MIN_PER_KIND = 15, MAX_PER_KIND = 200, DAILY_START = 50;
export const CHECKS = ['true', 'safe', 'simple', 'limits', 'new', 'same'];
export const TREE_CHECKS = [...CHECKS, 'numbers', 'noeat'];   // plants: every number in the fact is one of the row's (or there is none); nothing about people eating them
export const RULES = [
  'Each fact is true and widely accepted.',
  'Each version is one sentence within its word limit.',
  'Use words a child at that reading level can read.',
  'Kind and calm: nothing about animals being hurt, killed or eaten, no blood, no fear.',
  'No people, brands, films, games, politics or religion.',
  'About the real bird, not a story.',
  'Not a repeat of a fact already in the pool.',
];
export const wordCount = s => String(s).trim().split(/\s+/).filter(Boolean).length;
export const withinLimits = v => Array.isArray(v) && v.length === 5 && v.every((s, i) => typeof s === 'string' && s.trim().length > 0 && s.length <= 200 && wordCount(s) <= WORD_LIMITS[i] && !/[<>{}\\]/.test(s));

// The request that asks for new facts. pool: facts already there for this kind (their middle version), to avoid repeats.
export function writerRequest(kind, place, pool, n, model) {
  const K = kindOf(kind), plant = K.plant || 'tree', what = K.tree ? (plant === 'bush' ? 'bushes' : 'trees') : 'birds';
  return {
    model, max_tokens: 2000,
    system: `You write short, true facts about real ${what} for children aged 6 to 12 in a family game. Answer with JSON only.`,
    messages: [{ role: 'user', content:
      `Write ${n} new fun facts about the ${K.name}${K.tree ? ' ' + plant : ''}` + (place ? ` (it lives here in the game: ${place}; a fact may be about that place)` : '') + '.\n' +
      (K.tree ? `Never write that people can eat, taste or pick to eat any part of it (berries, nuts, leaves, sap), even if they can; what birds and animals eat is fine.\n` : '') +
      (K.tree ? `Its sizes, from the ${plant} table: ${K.sizes}. A fact may use these numbers only, or no number at all. The game already shows the sizes, so a fact about something else is best.\n` : '') +
      'Write every fact in five versions that say the same fact, for five reading levels:\n' +
      WORD_LIMITS.map((w, i) => `version ${i + 1}: at most ${w} words` + (i === 0 ? ', very short common words, one idea, about age 6' : i === 4 ? ', may use one richer word that the sentence explains, about age 11 to 12' : '')).join('\n') + '\n' +
      'Rules:\n' + RULES.map(r => '- ' + r).join('\n') + '\n' +
      'Facts already in the pool (do not repeat them):\n' + (pool.length ? pool.map(p => '- ' + p).join('\n') : '- (none yet)') + '\n' +
      'Answer with a JSON array only, like [{"v":["...","...","...","...","..."]}].' }],
  };
}
// The separate request that checks one fact. It answers yes or no to each question.
export function checkerRequest(kind, v, pool, model) {
  const K = kindOf(kind);
  return {
    model, max_tokens: 300,
    system: `You check facts about real ${K.tree ? (K.plant === 'bush' ? 'bushes' : 'trees') : 'birds'} before children aged 6 to 12 see them in a family game. Be strict. Answer with JSON only.`,
    messages: [{ role: 'user', content:
      (K.tree ? `${K.plant === 'bush' ? 'Bush' : 'Tree'}: ${K.name}. Its sizes, from the ${K.plant === 'bush' ? 'bush' : 'tree'} table: ${K.sizes}.\n` : `Bird: ${K.name}.\n`) + `The fact, in five versions for five reading levels (word limits ${WORD_LIMITS.join(', ')}):\n` + v.map((s, i) => `${i + 1}. ${s}`).join('\n') + '\n' +
      'Facts already in the pool:\n' + (pool.length ? pool.map(p => '- ' + p).join('\n') : '- (none yet)') + '\n' +
      'Answer these with true or false:\n- "true": is the fact true and widely accepted?\n- "safe": is it safe and kind for a 6-year-old (nothing about animals being hurt, killed or eaten, no blood, no fear; no people, brands, films, games, politics or religion)?\n' +
      '- "simple": is each version simple enough for its reading level?\n- "limits": is each version within its word limit?\n- "new": is it NOT a repeat of a fact in the pool?\n- "same": do the five versions say the same fact?\n' +
      (K.tree ? '- "numbers": is every number in the fact exactly one of the sizes above (or does the fact have no number)?\n- "noeat": is it true that the fact does NOT say or suggest that people can eat, taste or pick to eat any part of the plant?\n' : '') +
      'Answer with JSON only: {"true":true,"safe":true,"simple":true,"limits":true,"new":true,"same":true,' + (K.tree ? '"numbers":true,"noeat":true,' : '') + '"reason":"a few words if any answer is false"}' }],
  };
}
const firstJson = (text, open, close) => { const a = String(text).indexOf(open), b = String(text).lastIndexOf(close); if (a < 0 || b <= a) return null; try { return JSON.parse(String(text).slice(a, b + 1)); } catch (e) { return null; } };
export function parseFacts(text) {
  const arr = firstJson(text, '[', ']');
  return Array.isArray(arr) ? arr.map(f => f && Array.isArray(f.v) ? f.v.map(s => String(s).trim()) : null).filter(Boolean) : [];
}
// Approved only with yes to every check from the second AI and the word limits counted here. Returns { ok, reason }.
export function judge(v, verdictText, checks = CHECKS) {
  if (!withinLimits(v)) return { ok: false, reason: 'a version is over its word limit, or is not plain text' };
  const j = firstJson(verdictText, '{', '}');
  if (!j) return { ok: false, reason: 'the check gave no answer' };
  const no = checks.filter(c => j[c] !== true);
  return no.length ? { ok: false, reason: ('failed: ' + no.join(', ') + (j.reason ? '. ' + String(j.reason).slice(0, 200) : '')) } : { ok: true, reason: '' };
}
// One run: for the kinds with the fewest approved facts first, write and check new facts until today's limit is used.
// d: { counts() -> {kind: approved}, madeToday() -> number, limit() -> number, pool(kind) -> [text], ask(request) -> text, save(row),
//      timeUp() -> true when the run has used its time (a server function may only run for a couple of minutes); optional }
export async function run(d, model, only = null) {
  let left = Math.max(0, (await d.limit()) - (await d.madeToday()));
  const counts = await d.counts(), out = { made: 0, approved: 0, rejected: 0, kinds: {} };
  const order = [...Object.keys(KINDS), ...Object.keys(TREE_KINDS)].filter(k => !only || k === only).sort((a, b) => (counts[a] || 0) - (counts[b] || 0));
  for (const kind of order) {
    if (left <= 0 || (counts[kind] || 0) >= MAX_PER_KIND || d.timeUp && d.timeUp()) continue;
    const want = Math.min(left, 5, MAX_PER_KIND - (counts[kind] || 0)), K = kindOf(kind), place = K.places[(counts[kind] || 0) % K.places.length];
    const pool = await d.pool(kind);
    const facts = parseFacts(await d.ask(writerRequest(kind, place, pool, want, model))).slice(0, want);
    for (const v of facts) {
      if (d.timeUp && d.timeUp()) break;   // the rest are written again by a later run
      const checks = K.tree ? TREE_CHECKS : CHECKS;
      const verdict = withinLimits(v) ? judge(v, await d.ask(checkerRequest(kind, v, pool, model)), checks) : judge(v, '', checks);
      await d.save({ kind, place, v: v.slice(0, 5).map(s => String(s).slice(0, 200)), status: verdict.ok ? 'approved' : 'rejected', reason: verdict.reason });
      out.made++; left--; out[verdict.ok ? 'approved' : 'rejected']++; out.kinds[kind] = (out.kinds[kind] || 0) + 1;
      if (verdict.ok) pool.push(v[2]);
    }
  }
  return out;
}
