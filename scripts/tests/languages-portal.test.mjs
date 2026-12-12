// SPEC-119 parts B and C (EPIC-13): the parent portal's Language card (the grown-up's portal and email language, each
// child's game language), the game taking the grown-up's choice, and the parent emails in the grown-up's language.
// Run from the repository root:  node --test scripts/tests/languages-portal.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as M from '../../docs/functions/parent-email/logic.mjs';
import { langHash } from '../lang-tables.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const fnOf = (src, name) => { const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); };

test('SPEC-119 B: migration 0070 keeps the grown-up\'s language and each child\'s game language (codes only), with a rollback', () => {
  const m = read('docs/migrations/0070_languages_portal.sql'), r = read('docs/migrations/0070_languages_portal_rollback.sql');
  assert.match(m, /add column if not exists portal_lang text/);
  assert.match(m, /check \(portal_lang is null or portal_lang in \('en', 'fr', 'es'\)\)/);
  assert.match(m, /add column if not exists game_langs jsonb/);
  assert.match(m, /\(s -> k ->> 'lang'\) in \('auto', 'en', 'fr', 'es'\)/);
  assert.match(m, /\(select count\(\*\) from jsonb_object_keys\(s -> k\)\) = 2/, 'only lang and at: nothing else about a child');
  assert.match(m, /function public\.kid_prefs_get\(p_game uuid, p_secret text\)/);
  assert.match(m, /public\.trade_game\(p_game, p_secret\)/, 'only the game itself, with its secret');
  assert.doesNotMatch(m, /parent_changes_log/, 'does not replace the change history of another migration');
  assert.match(r, /drop column if exists game_langs/);
  assert.match(r, /drop column if exists portal_lang/);
  assert.match(r, /drop function if exists public\.kid_prefs_get/);
  assert.match(read('docs/migrations/README.md'), /0070_languages_portal\.sql/);
});

test('SPEC-119 B: the portal\'s Language card: the portal and email language, and a game language for each connected child; nothing typed', () => {
  const portal = JSON.parse(read('www/data/portal.json'));
  const row = portal.rows.find(r => r.id === 'language');
  assert.ok(row && row.part === 'account' && row.where.join() === 'web');
  const p = read('www/parents.mjs');
  const block = p.slice(p.indexOf('// ---- Language (SPEC-119 part B'), p.indexOf('// ---- end of language ----'));
  assert.ok(block.length > 500);
  assert.match(block, /portalSet\(\{ portal_lang: v \}, 'account'\)/);
  assert.match(block, /G\[el\.dataset\.glang\] = \{ lang: v, at: Date\.now\(\) \};/);
  assert.match(block, /\[\['auto', 'Automatic'\], \.\.\.LANG_WEB\]/);
  assert.doesNotMatch(block, /<input|<textarea/);
  assert.match(p, /langCardHtml\(P\) \+/);
  assert.match(p, /where === 'account' \? 'langMsg'/);
});

// setLang and langFromPortal from the game, in a made-up device
function device({ on = ['en', 'fr', 'es'], pref = 'auto', at = 0 } = {}) {
  const store = { 'kidsgame.langAt': String(at) }, recs = [];
  const ctx = { LANGS: ['en', 'fr', 'es'], langOn: l => on.includes(l), langPref: pref, LANG_KEY: 'kidsgame.lang', LANG_AT: 'kidsgame.langAt',
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    logEvent: (k, d) => recs.push(k + ' ' + d), langLoad: () => {} };
  vm.runInNewContext(fnOf(game, 'setLang') + '\n' + fnOf(game, 'langFromPortal') + '\nthis.setLang = setLang; this.portal = langFromPortal; this.pref = () => langPref;', ctx);
  return { ...ctx, store, recs };
}
test('SPEC-119 done when 6: the grown-up\'s game language reaches the game when it is newer than the child\'s own choice', () => {
  const d = device();
  assert.equal(d.portal({ lang: 'es', at: 1000 }), true);
  assert.equal(d.pref(), 'es');
  assert.equal(d.store['kidsgame.langAt'], '1000');
  assert.deepEqual(d.recs, ['language_changed es portal']);
  assert.equal(d.portal({ lang: 'es', at: 1000 }), false, 'the same choice again: nothing');
  // the child changes it later in Settings: the grown-up's older choice does not come back
  d.setLang('fr');
  assert.equal(d.pref(), 'fr');
  assert.equal(d.portal({ lang: 'es', at: 1000 }), false);
  assert.equal(d.pref(), 'fr');
  // a newer choice from the grown-up wins again
  assert.equal(d.portal({ lang: 'en', at: Date.now() + 5000 }), true);
  assert.equal(d.pref(), 'en');
  // a language that is not on for players waits (asked again on the next check)
  const off = device({ on: ['en'] });
  assert.equal(off.portal({ lang: 'fr', at: 5 }), false);
  assert.equal(off.pref(), 'auto');
  assert.equal(off.store['kidsgame.langAt'], '0');
  for (const bad of [null, {}, { lang: 'de', at: 9 }, { lang: '<b>', at: 9 }]) assert.equal(device().portal(bad), false);
  // one call for subjects and language, subjects_get when the database does not have it yet
  assert.match(game, /let \{ data, error \} = await tradeRpc\('kid_prefs_get', tg\(\)\);\n  if \(error\) \(\{ data, error \} = await tradeRpc\('subjects_get', tg\(\)\)\);/);
  assert.match(read('docs/EVENTS.md'), /\| `kid_prefs_get` \|/);
});

test('SPEC-119 C done when 5: the report email in the grown-up\'s language, English for any line not translated, the law\'s checks in every language', () => {
  // every word of the emails is a website line for the translation job (wg.: grown-ups)
  const site = JSON.parse(read('www/lang/site-en.json')).lines;
  for (const t of Object.values(M.MAIL_TEXT)) assert.equal(site['wg.' + M.mailHash(t)], t, t);
  assert.equal(M.mailHash('Hello {0}'), langHash('Hello {0}'), 'the same hash as the game and the website');
  // made-up French: every line in capitals, except one left untranslated
  const fr = {};
  for (const [id, t] of Object.entries(M.MAIL_TEXT)) if (id !== 'trades') fr['wg.' + M.mailHash(t)] = 'FR ' + t.toUpperCase().replace(/\{(\d+)\}/g, '{$1}');
  const T = M.mailWords(fr, 'fr'), now = Date.parse('2026-12-13T23:30:00Z');
  const save = { gems: { log: [[now - 3600e3, 5, 'quest:x']] }, pd: { '2026-12-13': { m: 75, w: { ABCD: 2 } } } };
  const p = M.reportParts(save, 2, 'weekly', now, [], [], T);
  assert.match(p.lines[0], /^FR PLAY TIME: FR 1 H 15 MIN\. GEMS FOUND: 5\./);
  assert.ok(p.lines.includes('Trades: 0.'), 'a line not translated yet stays English');
  assert.match(p.range, /décembre 2026/, 'dates in French');
  const mail = M.buildEmail({ kind: 'report', to: 'a@b.ca', ...p, period: 'weekly', address: '1 Main Street, Toronto ON', pageUrl: 'https://dreneric.com/unsubscribe.html?u=1', oneClickUrl: 'https://x.supabase.co/functions/v1/parent-email?u=1', T });
  assert.equal(mail.subject, "FR YOUR FAMILY'S WEEKLY PLAY REPORT");
  assert.match(mail.html, /<html lang="fr">/);
  assert.match(mail.text, /FR OUR MAILING ADDRESS: 1 Main Street/);
  assert.deepEqual(M.checkEmail(mail, { kind: 'report', consent: { email_reports: 'weekly' }, toIsParent: true, T }), []);
  // without the address or the unsubscribe line, the French email is stopped too
  const noAddr = M.buildEmail({ kind: 'report', to: 'a@b.ca', ...p, address: '', pageUrl: 'https://dreneric.com/u', oneClickUrl: 'https://x/y', T });
  assert.ok(M.checkEmail(noAddr, { kind: 'report', consent: { email_reports: 'weekly' }, toIsParent: true, T }).includes('no mailing address'));
  // English stays exactly as before
  const en = M.reportParts(save, 1, 'weekly', now);
  assert.match(en.lines[0], /^Play time: 1 h 15 min\. Gems found: 5\. Gems spent: 0\.$/);
  assert.equal(en.blocks.note, '1 request is waiting for your answer.');
  assert.equal(M.KINDS.report.subject('weekly'), "Your family's weekly play report");
  assert.deepEqual(M.requestLines({ label: 'Sky ticket', gems: 20 }), ['Your child asked: Sky ticket (20 gems).', 'Answer Yes or Not this time in the parent portal: https://dreneric.com/admin.html']);
  // the server function picks the words from portal_lang, reading the website's checked lines once a run
  const ix = read('docs/functions/parent-email/index.ts');
  assert.match(ix, /await wordsFor\(s\.portal_lang\)/);
  assert.match(ix, /fetch\(`\$\{SITE\}\/lang\/site-\$\{l\}\.json`/);
});

test('SPEC-119 B and C: the privacy page, the guide and the help centre say what is kept and where to choose', () => {
  const priv = read('www/privacy.html');
  assert.match(priv, /Last updated: [^<]*?11 December 2026[^<]*?languages, version 0\.6\.\d+:/);
  assert.match(priv, /the language of the parent portal and of our emails \(English, French or Spanish\), and for each connected child the game language you choose/);
  assert.match(read('www/how-to-play.html'), /<h3 id="languages">Languages \(0\.6\.\d+\)<\/h3>/);
  const h = JSON.parse(read('www/data/help.json')).articles.find(a => a.id === 'languages');
  assert.ok(h.text.some(t => t.startsWith("Can I choose my child's game language? Yes: in the parent portal, Account, Language")));
});
