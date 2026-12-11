// SPEC-117 (EPIC-13): makes www/lang/<code>.json for every language other than English, before a release. It reads the
// translations the server's job made (the public table translations, migration 0058), keeps only lines that are checked by the
// AI check or approved by a person and made from the current English line (shipLines), and adds the name table's hero titles
// and lines (www/lang/names.json, the Lore Keeper's SUP-014). Nothing about any player is read or written.
//   node scripts/lang-pull.mjs            (needs the internet; offline it leaves the files as they are)
// It also writes www/lang/site-<code>.json, the website's lines (SPEC-119): run node scripts/site-pages.mjs after it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shipLines, LANG_WORDS } from '../docs/functions/translate/logic.mjs';
import { storeIn, noteIn, STORE_LOCALES } from './store-lang.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SB_URL = 'https://rsrmuruskjtnxqmzvmnl.supabase.co', SB_KEY = 'sb_publishable_htNBh34wAtN_LnqK3Nv6_A_OYT-v_MU';   // the public (publishable) key, as in the game

// The name table's lines for a language: hero titles (title.Sir, and title.Scout.f for the girl form) and fixed lines
export function nameLines(names, lang) {
  const out = {};
  for (const t of (names && names.titles) || []) {
    if (t[lang]) out['title.' + t.en] = t[lang];
    if (t[lang + '_f']) out['title.' + t.en + '.f'] = t[lang + '_f'];
  }
  for (const l of (names && names.lines) || []) if (l.key && l[lang]) out[l.key] = l[lang];
  return out;
}
export function langFile(lang, en, rows, names) {
  const lines = { ...shipLines(en.lines, rows), ...nameLines(names, lang) };
  const sorted = {};
  for (const k of Object.keys(lines).sort()) sorted[k] = lines[k];
  return JSON.stringify({ v: en.v, lang, about: 'Lines in this language (SPEC-117): checked by the AI check or approved by a person, made by scripts/lang-pull.mjs. Do not edit by hand: approve or edit lines in the owner\'s Languages card.', lines: sorted }, null, 1) + '\n';
}
// SPEC-119: the website's lines for a language. Policy lines (wp.) only with a person's approval: a policy page is shown
// in another language only when every one of its lines is approved (scripts/site-lang.mjs translatePage).
export function siteLangFile(lang, siteEn, rows) {
  const ok = new Set((rows || []).filter(r => r && (!/^(wp|ps)\./.test(String(r.key)) || r.state === 'approved')).map(r => r.key));   // ps.: the Google Play page (SPEC-120)
  const lines = shipLines(siteEn.lines || {}, (rows || []).filter(r => r && ok.has(r.key)));
  const sorted = {};
  for (const k of Object.keys(lines).sort()) sorted[k] = lines[k];
  return JSON.stringify({ lang, about: 'The website\'s lines in this language (SPEC-119), made by scripts/lang-pull.mjs: checked by the AI check or approved by a person; policy lines (wp.) approved by a person only. Then run node scripts/site-pages.mjs.', lines: sorted }, null, 1) + '\n';
}
async function rowsOf(lang) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${SB_URL}/rest/v1/translations?select=key,en,text,state&lang=eq.${lang}&order=key`, { headers: { apikey: SB_KEY, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error('translations: ' + r.status);
    const d = await r.json();
    out.push(...d);
    if (d.length < 1000) break;
  }
  return out;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const en = JSON.parse(fs.readFileSync(path.join(root, 'www/lang/en.json'), 'utf8'));
  const names = JSON.parse(fs.readFileSync(path.join(root, 'www/lang/names.json'), 'utf8'));
  for (const lang of Object.keys(LANG_WORDS)) {
    let rows = null;
    try { rows = await rowsOf(lang); } catch (e) { console.log(lang + ': not read (' + e.message + '), file left as it is'); continue; }
    const siteEn = JSON.parse(fs.readFileSync(path.join(root, 'www/lang/site-en.json'), 'utf8'));
    const site = siteLangFile(lang, siteEn, rows);
    fs.writeFileSync(path.join(root, 'www/lang/site-' + lang + '.json'), site);
    console.log(`www/lang/site-${lang}.json: ${Object.keys(JSON.parse(site).lines).length} website lines`);
    // SPEC-120: the Google Play page and this release's note, only when every line is approved by a person
    const sl = JSON.parse(site).lines, page = storeIn(sl), note = noteIn(sl);
    const pf = path.join(root, 'docs/play/listing-' + lang + '.json'), nf = path.join(root, 'docs/play/release-note-' + lang + '.txt');
    if (page.page) fs.writeFileSync(pf, JSON.stringify({ about: 'The Google Play page in this language (SPEC-120), made by scripts/lang-pull.mjs from lines approved by a person. Send only on Nick\'s word.', locales: STORE_LOCALES[lang], ...page.page }, null, 1) + '\n');
    else if (fs.existsSync(pf)) fs.unlinkSync(pf);
    if (note.note) fs.writeFileSync(nf, note.note + '\n'); else if (fs.existsSync(nf)) fs.unlinkSync(nf);
    console.log(`Google Play page in ${lang}: ${page.page ? 'ready' : page.why}; release note: ${note.note ? 'ready' : note.why}`);
    const out = langFile(lang, en, rows, names);
    fs.writeFileSync(path.join(root, 'www/lang/' + lang + '.json'), out);
    console.log(`www/lang/${lang}.json: ${Object.keys(JSON.parse(out).lines).length} lines (${rows.length} rows in the database)`);
  }
}
