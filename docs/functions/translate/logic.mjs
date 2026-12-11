// Translate (SPEC-117 part D, EPIC-13): the rules of the backend function "translate", kept apart from the server parts so the
// tests can run them. The game's English lines are in www/lang/en.json on the website (made from the game's tables by
// scripts/lang-tables.mjs); the name table is www/lang/names.json (the Lore Keeper's SUP-014). For every language the job
// translates the lines that are new or whose English changed, with the name table and a style guide, then a second, separate
// AI request checks meaning, tone, length and child safety. Each line is stored with a state: ai (written, not checked yet),
// checked (the check said yes), held (the check in code or the AI check said no: a person must look) or approved (a person
// approved it; the job never changes it). Only game text is sent: never anything about a child or a player.

export const LANG_WORDS = {
  fr: { name: 'French', who: 'French as spoken in France and Quebec, understood by both', child: 'tu', grown: 'vous' },
  es: { name: 'Spanish', who: 'neutral Latin American Spanish (es-419), understood across Latin America and by Spanish speakers in the US', child: 'tú', grown: 'usted' },
};
// Keys of lines a grown-up reads (the parent area, purchases, the grown-up check): vous / usted there
export const GROWN_KEYS = /^(gate|buy|sup|dunParent|parent|connect|age|g|wg|wp|ps)\./;   // g.: lines written in the game's safety parts (txtG); wg., wp.: the website's pages for grown-ups and its policy pages (SPEC-119)
// The safety lines (the same list as the database's tr_safety): a person approves them before a language is turned on
// 0068 (SPEC-118 part B): also the child's lines a person checks first: k. (start wizard, Settings, first dive, quiz panel), story., quizTeen., frQ.
export const SAFETY_KEYS = /^(gate|buy|sup|help|report|deleteData|age|dunParent|connect|parent|g|k|story|quizTeen|frQ)\./;
// Website policy lines (wp., SPEC-119) are not safety lines for the game's switch: they are shown only once a person approved
// them, page by page (scripts/lang-pull.mjs keeps only approved wp. lines; scripts/site-lang.mjs shows a page only when all are).

export const DEFAULTS = { tr_price_in: 2, tr_price_out: 10, tr_check_price_in: 0.10, tr_check_price_out: 0.50, tr_batch: 1, tr_cap_month: 20, tr_chunk: 60 };
export function settingsFrom(rows, texts) {
  const S = { ...DEFAULTS };
  for (const r of rows || []) if (r && Object.prototype.hasOwnProperty.call(DEFAULTS, r.key) && Number.isFinite(Number(r.value))) S[r.key] = Number(r.value);
  S.tr_chunk = Math.max(5, Math.min(150, Math.round(S.tr_chunk)));
  const t = new Map((texts || []).map(r => [r.key, r.value]));
  const ok = v => typeof v === 'string' && /^[a-z0-9.-]{3,60}$/.test(v);
  S.model = ok(t.get('tr_model')) ? t.get('tr_model') : 'claude-sonnet-5-5';
  S.checkModel = ok(t.get('tr_check_model')) ? t.get('tr_check_model') : 'claude-haiku-5-5';
  return S;
}
export function usageUsd(u, priceIn, priceOut, batch = true) {
  const t = (u && u.input_tokens || 0) * priceIn + (u && u.cache_read_input_tokens || 0) * priceIn * 0.1 + (u && u.cache_creation_input_tokens || 0) * priceIn * 1.25 + (u && u.output_tokens || 0) * priceOut;
  return t / 1e6 * (batch ? 0.5 : 1);
}

// The English lines from en.json ({ v, lines: { key: line } }): only keys and lines of the right shape
export function enLines(j) {
  const out = {};
  const L = j && j.lines && typeof j.lines === 'object' ? j.lines : {};
  for (const [k, v] of Object.entries(L)) if (/^[A-Za-z0-9_.]{1,120}$/.test(k) && typeof v === 'string' && v.trim() && v.length <= 4000) out[k] = v;
  return out;
}
// The lines a language needs: no row yet, or the English changed and no person approved the row (approved rows are only marked)
// Server-made text (SPEC-117 part G): the approved bird, tree and bush facts, as lines sf.f<id>.v<band>. They are translated
// only for a language the owner turned on for players (no cost before that); the game reads them from the translations table.
export function factLines(rows) {
  const out = {};
  for (const r of rows || []) {
    if (!r || !Number.isInteger(Number(r.id))) continue;
    for (let b = 1; b <= 5; b++) { const t = r['v' + b]; if (typeof t === 'string' && t.trim() && t.length <= 400) out['sf.f' + Number(r.id) + '.v' + b] = t; }
  }
  return out;
}
export function needWork(en, rows) {
  const have = new Map((rows || []).map(r => [r.key, r]));
  return Object.keys(en).filter(k => { const r = have.get(k); return !r || (r.en !== en[k] && (r.state !== 'approved' || (r.en_now || r.en) !== en[k])); }).sort();
}
export function chunks(list, n) {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}
export const customId = (kind, lang, i) => `${kind}-${lang}-${i}`;
export function fromCustomId(id) {
  const m = /^(w|c)-([a-z]{2})-(\d{1,5})$/.exec(String(id || ''));
  return m ? { kind: m[1], lang: m[2], i: Number(m[3]) } : null;
}

// The name table as lines for the prompt: names that stay, words translated in this language, hero titles with their forms
export function namesText(names, lang) {
  const N = names || {}, out = [];
  if (Array.isArray(N.stay) && N.stay.length) out.push('Names that stay exactly as in English (never translate them; only a title in front of them is translated): ' + N.stay.join(', ') + '.');
  if (Array.isArray(N.words)) {
    const w = N.words.filter(x => x && x.en && x[lang]);
    if (w.length) out.push('Words that are always translated this way:\n' + w.map(x => `- ${x.en} = ${x[lang]}`).join('\n'));
  }
  if (Array.isArray(N.titles)) {
    const t = N.titles.filter(x => x && x.en && x[lang]);
    if (t.length) out.push('Hero titles (only ever in front of a name, never alone):\n' + t.map(x => `- ${x.en} = ${x[lang]}${x[lang + '_f'] ? ' (girl form: ' + x[lang + '_f'] + ')' : ''}`).join('\n'));
  }
  return out.join('\n\n');
}
export function writerSystem(lang, names) {
  const L = LANG_WORDS[lang];
  return [
    `You translate the words of "Adventurers of Drenerics", a gentle 3D block-building adventure game for children aged 6 to 12 and their families, from English into ${L.name} (${L.who}).`,
    `Rules:`,
    `- Children read most lines: use short, simple, warm words a 7-year-old understands, and "${L.child}" when talking to the child. Lines whose key starts with gate., buy., sup., dunParent., parent., connect., age., g., wg., wp. or ps. are read by grown-ups: use "${L.grown}" there.`,
    '- Keep the meaning, the tone and the fun. Never add anything: no new facts, no links, no names, no brands.',
    '- Keep every {placeholder} exactly as written (same name or number in curly brackets), every HTML tag with all its attributes exactly as written (only the words between tags are translated), every emoji and every number as they are.',
    '- Keep the length close to the English: at most about one third longer. Buttons stay short.',
    '- Nothing scary, rude, religious or grown-up. Never ask for a name, an age, a place or any personal detail.',
    '- Measurement words for distances are not translated here (the game adds them).',
    '- Keys starting with ps. are the game\'s Google Play store page and release notes, read by parents: keep Google\'s rules (no prices, offers, rankings or calls to action, nothing promotional to children), keep it as short as the English; in French use Canadian words where they differ (courriel).',
    '- Keys starting with w., wg. or wp. are paragraphs of the game\'s website (wp.: the privacy policy, terms and the pages about signing up and money, translated exactly and formally; a person checks them).',
    names ? '\nThe name table (the Lore Keeper\'s choices: follow it exactly):\n' + names : '',
    '\nAnswer with JSON only: an object with "lines", a list of { "key": the same key, "text": the translation } for every line you are given, in the same order.',
  ].join('\n');
}
const trSchema = { type: 'object', properties: { lines: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, text: { type: 'string' } }, required: ['key', 'text'], additionalProperties: false } } }, required: ['lines'], additionalProperties: false };
const ckSchema = { type: 'object', properties: { lines: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, ok: { type: 'boolean' }, why: { type: 'string' } }, required: ['key', 'ok', 'why'], additionalProperties: false } } }, required: ['lines'], additionalProperties: false };
export function writerRequest(lang, keys, en, names, model) {
  return {
    model, max_tokens: 16000,
    system: [{ type: 'text', text: writerSystem(lang, namesText(names, lang)), cache_control: { type: 'ephemeral' } }],
    output_config: { format: { type: 'json_schema', schema: trSchema } },
    messages: [{ role: 'user', content: 'Translate these lines (JSON, key and English line):\n' + JSON.stringify(keys.map(k => ({ key: k, en: en[k] }))) }],
  };
}
export function checkerSystem(lang, names) {
  const L = LANG_WORDS[lang];
  return [
    `You check translations from English into ${L.name} (${L.who}) for "Adventurers of Drenerics", a gentle game for children aged 6 to 12.`,
    'For each line say ok true only when all of these are true:',
    '- It means the same as the English, with nothing added or left out.',
    `- It is kind, simple and right for a child of 6 to 12 (or, for keys starting with gate., buy., sup., dunParent., parent., connect., age., g., wg., wp., right for a grown-up with "${L.grown}"); "${L.child}" is used for the child.`,
    '- It has no rude, scary, religious or grown-up words, and no double meaning a grown-up could find unkind.',
    '- It keeps every {placeholder}, HTML tag, emoji and number, and is at most about one third longer than the English.',
    '- It follows the name table.',
    'Otherwise ok false, with "why" in a few English words. Answer JSON only: { "lines": [ { "key", "ok", "why" } ] } for every line, in the same order.',
    names ? '\nThe name table:\n' + names : '',
  ].join('\n');
}
export function checkerRequest(lang, items, names, model) {
  return {
    model, max_tokens: 8000,
    system: [{ type: 'text', text: checkerSystem(lang, namesText(names, lang)), cache_control: { type: 'ephemeral' } }],
    output_config: { format: { type: 'json_schema', schema: ckSchema } },
    messages: [{ role: 'user', content: 'Check these lines (JSON):\n' + JSON.stringify(items.map(x => ({ key: x.key, en: x.en, translation: x.text }))) }],
  };
}
export function answerJson(message) {
  const text = ((message && message.content) || []).filter(c => c && c.type === 'text').map(c => c.text).join('');
  try { return JSON.parse(text); } catch (e) { return null; }
}

// ---- The check in code: a translation must pass this before the AI check ----
const holes = s => (String(s).match(/\{\w+\}/g) || []).sort().join(' ');
// whole tags with their attributes (0.6.265): lines written in code carry HTML whose classes and data- fields the game reads
const tags = s => (String(s).match(/<\/?[a-z][^>]*>/gi) || []).sort().join(' ');
const nums = s => (String(s).match(/\d+/g) || []).sort().join(' ');
const outside = /(https?:|www\.|\.com\b|@)/i;
export function codeCheck(en, text) {
  if (typeof text !== 'string' || !text.trim()) return 'empty';
  if (text.length > 6000) return 'too long';
  if (holes(en) !== holes(text)) return 'placeholders differ';
  if (tags(en) !== tags(text)) return 'HTML tags differ';
  if (nums(en) !== nums(text)) return 'numbers differ';
  if (outside.test(text) && !outside.test(en)) return 'a link or address was added';
  if (text.length > Math.max(en.length * 1.6 + 12, 24)) return 'much longer than the English';
  return '';
}
// The writer's answer for one chunk: rows to store (ai, or held with the code check's reason), and the rows for the check
export function takeWritten(lang, keys, en, answer) {
  const got = new Map(((answer && Array.isArray(answer.lines)) ? answer.lines : []).filter(x => x && typeof x.key === 'string').map(x => [x.key, x.text]));
  const rows = [], toCheck = [];
  for (const k of keys) {
    if (!got.has(k)) continue;   // missing: the next run asks again
    const text = String(got.get(k) || '').trim(), why = codeCheck(en[k], text);
    const row = { key: k, lang, en: en[k], text: text || en[k], state: why ? 'held' : 'ai', note: why };
    rows.push(row);
    if (!why) toCheck.push(row);
  }
  return { rows, toCheck };
}
// The check's answer: checked with a clear yes, held (with the reason) otherwise; a line the check did not answer stays ai
export function takeChecked(items, answer) {
  const got = new Map(((answer && Array.isArray(answer.lines)) ? answer.lines : []).filter(x => x && typeof x.key === 'string').map(x => [x.key, x]));
  const rows = [];
  for (const it of items) {
    const a = got.get(it.key);
    if (!a) continue;
    rows.push({ ...it, state: a.ok === true ? 'checked' : 'held', note: a.ok === true ? '' : String(a.why || 'the check said no').slice(0, 200) });
  }
  return rows;
}
// What the build may ship (scripts/lang-pull.mjs): only checked or approved lines whose English is still the current one
export function shipLines(en, rows) {
  const out = {};
  for (const r of rows || []) {
    if (!r || !(r.state === 'checked' || r.state === 'approved')) continue;
    if (!Object.prototype.hasOwnProperty.call(en, r.key)) continue;
    if (r.state === 'checked' && r.en !== en[r.key]) continue;   // made from an old English line
    if (codeCheck(en[r.key], r.text) && r.state !== 'approved') continue;
    out[r.key] = r.text;
  }
  return out;
}

// ---- French list check (SPEC-122 version 3, EPIC-14) ----
// Until a native French reader is found, the French lists and the quiz friends' French lines are checked by this job: each
// French entry is translated back into English and Spanish without the list's meaning (blind), then a second, separate request
// says whether the back translation means the same as the list's english and spanish columns. Entries that do not match are
// flagged in fr_checks (migration 0067) for the owner. Only the lists' own words are sent.
export const FR_CHECK_FILES = { words: 'words-fr.tsv', sentences: 'sentences-fr.tsv', readings: 'readings-fr.tsv', names: 'world-names-fr.tsv', lines: 'lines-fr.tsv' };
export function tsvRows(text) {
  const lines = String(text || '').normalize('NFC').replace(/\r/g, '').split('\n').filter(l => l.trim());
  if (!lines.length) return [];
  const head = lines[0].split('\t').map(h => h.trim());
  return lines.slice(1).map(l => { const c = l.split('\t'), o = {}; head.forEach((h, i) => { o[h] = (c[i] || '').trim(); }); return o; });
}
// Every entry to check: { file, french (as in the list), english, spanish }. Readings give two: the passage and its question.
export function frCheckItems(texts) {
  const out = [], seen = new Set();
  const add = (file, french, english, spanish) => {
    if (!french || !english || seen.has(file + '\t' + french)) return;
    seen.add(file + '\t' + french);
    out.push({ file, french, english, spanish: spanish || '' });
  };
  for (const [file] of Object.entries(FR_CHECK_FILES)) {
    for (const r of tsvRows(texts && texts[file])) {
      if (file === 'readings') { add('readings', r.french, r.english, r.spanish); add('questions', r.question, r.question_english, ''); }
      else add(file, r.french, r.english, r.spanish);
    }
  }
  return out;
}
// The entries that need the check: never checked, or the list's meaning changed since
export function frCheckNeed(items, rows) {
  const have = new Map((rows || []).map(r => [r.file + '\t' + r.french, r]));
  return items.filter(it => { const r = have.get(it.file + '\t' + it.french); return !r || r.english !== it.english || r.spanish !== it.spanish; });
}
const frPlain = s => String(s).replace(/[{}]/g, '');   // a sentence's blank is shown filled in
const backSchema = { type: 'object', properties: { lines: { type: 'array', items: { type: 'object', properties: { i: { type: 'integer' }, en: { type: 'string' }, es: { type: 'string' } }, required: ['i', 'en', 'es'], additionalProperties: false } } }, required: ['lines'], additionalProperties: false };
const matchSchema = { type: 'object', properties: { lines: { type: 'array', items: { type: 'object', properties: { i: { type: 'integer' }, ok: { type: 'boolean' }, why: { type: 'string' } }, required: ['i', 'ok', 'why'], additionalProperties: false } } }, required: ['lines'], additionalProperties: false };
export function frBackRequest(items, model) {
  return {
    model, max_tokens: 16000,
    system: [{ type: 'text', cache_control: { type: 'ephemeral' }, text: [
      'You translate short French words, phrases and sentences from a game that teaches French to children into English and into neutral Latin American Spanish.',
      'Translate each entry on its own, closely and plainly, keeping its article (un, une, le, la, des, du, de la) as the matching English and Spanish words. Do not guess a game meaning: translate only what the French says.',
      'Answer with JSON only: { "lines": [ { "i": the same number, "en": English, "es": Spanish } ] } for every entry, in the same order.'].join('\n') }],
    output_config: { format: { type: 'json_schema', schema: backSchema } },
    messages: [{ role: 'user', content: 'Translate these French entries (JSON):\n' + JSON.stringify(items.map((it, i) => ({ i, fr: frPlain(it.french) }))) }],
  };
}
export function frMatchRequest(items, model) {
  return {
    model, max_tokens: 8000,
    system: [{ type: 'text', cache_control: { type: 'ephemeral' }, text: [
      'You check a French list from a game that teaches French to children aged 6 to 17.',
      'Each entry has the French, the list\'s English and Spanish meaning, and a separate translation of the French back into English and Spanish made without seeing the list.',
      'Say ok true when the French means what the list says (small wording differences, synonyms, and "a/an" against "the" are fine) and the French is correct, kind and right for children.',
      'Say ok false when the meaning differs, the French has a mistake, or the words are not right for children, with "why" in a few English words. An empty Spanish meaning is not checked.',
      'Answer JSON only: { "lines": [ { "i", "ok", "why" } ] } for every entry, in the same order.'].join('\n') }],
    output_config: { format: { type: 'json_schema', schema: matchSchema } },
    messages: [{ role: 'user', content: 'Check these entries (JSON):\n' + JSON.stringify(items.map((it, i) => ({ i, fr: frPlain(it.french), list_en: it.english, list_es: it.spanish, back_en: it.back_en, back_es: it.back_es }))) }],
  };
}
// The back translations put on the entries (an entry with no answer is left for the next run)
export function takeBack(items, answer) {
  const got = new Map(((answer && Array.isArray(answer.lines)) ? answer.lines : []).filter(x => x && Number.isInteger(x.i)).map(x => [x.i, x]));
  return items.map((it, i) => { const a = got.get(i); return a ? { ...it, back_en: String(a.en || '').slice(0, 2000), back_es: String(a.es || '').slice(0, 2000) } : null; }).filter(Boolean);
}
// The rows to store: checked with a clear yes, flagged otherwise (an entry the check did not answer is left for the next run)
export function takeMatch(items, answer) {
  const got = new Map(((answer && Array.isArray(answer.lines)) ? answer.lines : []).filter(x => x && Number.isInteger(x.i)).map(x => [x.i, x]));
  const out = [];
  items.forEach((it, i) => {
    const a = got.get(i);
    if (!a) return;
    out.push({ file: it.file, french: it.french, english: it.english, spanish: it.spanish, back_en: it.back_en || '', back_es: it.back_es || '',
      state: a.ok === true ? 'checked' : 'flagged', why: a.ok === true ? '' : String(a.why || 'the check said no').slice(0, 300), fix: null, decided_at: null, checked_at: new Date().toISOString() });
  });
  return out;
}
// What scripts/fr-pull.mjs does to a list file with the owner's fixes and drops: a fix replaces the French cell (a sentence's
// fix must keep exactly one {blank}), a drop removes the row. Lines written in the game's code (file 'lines') are not here.
export function applyFrDecisions(file, text, rows) {
  const col = file === 'questions' ? 'question' : 'french';
  const target = file === 'questions' ? 'readings' : file;
  const mine = (rows || []).filter(r => r && (r.file === file) && (r.state === 'fixed' || r.state === 'dropped'));
  if (!mine.length) return { text, fixed: 0, dropped: 0, skipped: 0, target };
  const lines = String(text).replace(/\r/g, '').split('\n'), head = lines[0].split('\t'), ci = head.indexOf(col);
  if (ci < 0) return { text, fixed: 0, dropped: 0, skipped: mine.length, target };
  let fixed = 0, dropped = 0, skipped = 0;
  const out = [lines[0]];
  for (const l of lines.slice(1)) {
    const c = l.split('\t'), r = c[ci] !== undefined ? mine.find(m => m.french === c[ci].trim().normalize('NFC')) : null;
    if (!r) { out.push(l); continue; }
    if (r.state === 'dropped') { dropped++; continue; }
    const fix = String(r.fix || '').trim();
    const blanks = s => (s.match(/\{[^}]+\}/g) || []).length;
    if (!fix || /[\t\n]/.test(fix) || (file === 'sentences' && blanks(fix) !== 1)) { skipped++; out.push(l); continue; }
    c[ci] = fix; fixed++; out.push(c.join('\t'));
  }
  return { text: out.join('\n'), fixed, dropped, skipped, target };
}

// ---- Google Cloud Translation (Nick's choice of 11 Dec 2026, decision card) ----
// When the owner's tr_model starts with "google" (the Languages card, model box), the job translates with Google's Cloud
// Translation API (basic, v2) instead of Claude. Only the English lines are sent, as HTML: {placeholders} and the names that
// stay (the name table) are wrapped so Google leaves them as they are, and the tags of lines written as HTML are kept by
// Google's HTML mode. Google cannot follow the style guide (tu / vous, words for a 7-year-old) or the name table's word list,
// and there is no second AI check: a line that passes the check in code is stored as checked with the note GOOGLE_NOTE, so
// the owner can find them; safety lines (tr_safety), policy lines (wp.) and store lines (ps.) still wait for a person.
export const GOOGLE_NOTE = 'google: code check only';
export const isGoogle = S => /^google/.test(String(S && S.model || ''));
export const GOOGLE_PRICE_PER_M = 20;   // US dollars per million characters sent (the first 500,000 a month are free: counted anyway)
export const GOOGLE_MAX_LINES = 100, GOOGLE_MAX_CHARS = 25000;   // per request (Google: 128 segments, about 30,000 characters)
const KEEP = '<span class="notranslate">', KEEP_END = '</span>';
const hasTags = s => /<\/?[a-z][^>]*>/i.test(s);
const escHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The English line as Google gets it
export function googleProtect(en, stay = []) {
  let s = hasTags(en) ? en : escHtml(en);
  const names = (stay || []).filter(n => typeof n === 'string' && n.trim()).sort((a, b) => b.length - a.length);
  const parts = [/\{\w+\}/.source, ...names.map(n => '\\b' + reEsc(n) + '\\b')];
  // only outside tags, so attributes are never touched
  return s.split(/(<[^>]*>)/).map(p => p.startsWith('<') ? p : p.replace(new RegExp(parts.join('|'), 'g'), m => KEEP + m + KEEP_END)).join('');
}
// Google's answer back to a line like the English one
export function googleRestore(out, en) {
  let s = String(out || '').replace(/<span class="notranslate">([\s\S]*?)<\/span>/g, '$1');
  const ent = { '&#39;': "'", '&quot;': '"', '&#x27;': "'" };
  for (const [e, c] of Object.entries(ent)) if (!en.includes(e)) s = s.split(e).join(c);
  if (!hasTags(en)) s = s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return s.replace(/ /g, ' ').trim();
}
// The lines in requests of at most GOOGLE_MAX_LINES lines and GOOGLE_MAX_CHARS characters
export function googleChunks(keys, en, maxLines = GOOGLE_MAX_LINES, maxChars = GOOGLE_MAX_CHARS) {
  const out = []; let cur = [], n = 0;
  for (const k of keys) {
    const c = en[k].length * 1.3 + 40;
    if (cur.length && (cur.length >= maxLines || n + c > maxChars)) { out.push(cur); cur = []; n = 0; }
    cur.push(k); n += c;
  }
  if (cur.length) out.push(cur);
  return out;
}
export function googleRequest(lang, keys, en, names) {
  const stay = (names && Array.isArray(names.stay)) ? names.stay : [];
  return { q: keys.map(k => googleProtect(en[k], stay)), source: 'en', target: lang, format: 'html' };
}
export const googleUsd = req => (req.q || []).reduce((s, t) => s + t.length, 0) / 1e6 * GOOGLE_PRICE_PER_M;
// Google's answer ({ data: { translations: [{ translatedText }] } }) as rows: checked with GOOGLE_NOTE, or held with the code check's reason
export function takeGoogle(lang, keys, en, answer) {
  const list = answer && answer.data && Array.isArray(answer.data.translations) ? answer.data.translations : [];
  if (list.length !== keys.length) return [];
  return keys.map((k, i) => {
    const text = googleRestore(list[i] && list[i].translatedText, en[k]), why = codeCheck(en[k], text);
    return { key: k, lang, en: en[k], text: text || en[k], state: why ? 'held' : 'checked', note: why || GOOGLE_NOTE };
  });
}
