// The translation job with Google's Cloud Translation API (Nick's choice of 11 Dec 2026): what is sent, what comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isGoogle, googleProtect, googleRestore, googleChunks, googleRequest, googleUsd, takeGoogle, GOOGLE_NOTE, GOOGLE_MAX_LINES, settingsFrom } from '../../docs/functions/translate/logic.mjs';

const names = { stay: ['Vital', 'Mirelo', 'Old Hum'] };
const fake = (req, f) => ({ data: { translations: req.q.map(q => ({ translatedText: f(q) })) } });

test('Google: chosen by the owner\'s model name only', () => {
  assert.equal(isGoogle(settingsFrom([], [{ key: 'tr_model', value: 'google-nmt' }])), true);
  assert.equal(isGoogle(settingsFrom([], [])), false);
});

test('Google: placeholders and names that stay are kept, tags and attributes untouched', () => {
  const p = googleProtect('Find {0} gems with Vital & Old Hum', names.stay);
  assert.match(p, /<span class="notranslate">\{0\}<\/span>/);
  assert.match(p, /<span class="notranslate">Vital<\/span>/);
  assert.match(p, /<span class="notranslate">Old Hum<\/span>/);
  assert.match(p, /&amp;/);
  const h = googleProtect('<b data-x="Vital">Mirelo</b>', names.stay);
  assert.equal(h, '<b data-x="Vital"><span class="notranslate">Mirelo</span></b>');
  assert.equal(googleRestore(p.replace('Find', 'Trouve').replace('gems with', 'gemmes avec').replace(/&amp;/, '&amp;'), 'Find {0} gems with Vital & Old Hum'), 'Trouve {0} gemmes avec Vital & Old Hum');
  assert.equal(googleRestore('l&#39;arbre', 'the tree'), "l'arbre");
});

test('Google: lines that pass the check in code are stored as checked with a note; the rest are held', () => {
  const en = { a: 'Dig {0} blocks', b: 'You have {0} gems' };
  const req = googleRequest('fr', ['a', 'b'], en, names);
  const rows = takeGoogle('fr', ['a', 'b'], en, fake(req, q => q.replace('Dig', 'Creuse').replace('You have <span class="notranslate">{0}</span> gems', 'Tu as des gemmes')));
  assert.equal(rows[0].state, 'checked'); assert.equal(rows[0].note, GOOGLE_NOTE); assert.equal(rows[0].text, 'Creuse {0} blocks');
  assert.equal(rows[1].state, 'held'); assert.equal(rows[1].note, 'placeholders differ');
  assert.deepEqual(takeGoogle('fr', ['a', 'b'], en, { data: { translations: [] } }), [], 'a short answer stores nothing (the next run asks again)');
});

test('Google: requests stay within Google\'s limits, and the cost is counted', () => {
  const en = Object.fromEntries(Array.from({ length: 250 }, (_, i) => ['k' + i, 'x'.repeat(i % 7 === 0 ? 3000 : 40)]));
  const parts = googleChunks(Object.keys(en), en);
  assert.equal(parts.flat().length, 250);
  for (const p of parts) { assert.ok(p.length <= GOOGLE_MAX_LINES); const r = googleRequest('es', p, en, names); assert.ok(r.q.join('').length <= 30000); assert.equal(r.format, 'html'); assert.equal(r.source, 'en'); }
  assert.ok(Math.abs(googleUsd({ q: ['x'.repeat(1e6)] }) - 20) < 1e-9);
});

test('Google: only game text is sent, with a key kept in Supabase', () => {
  const src = fs.readFileSync(new URL('../../docs/functions/translate/index.ts', import.meta.url), 'utf8');
  assert.match(src, /Deno\.env\.get\('GOOGLE_TRANSLATE_KEY'\)/);
  assert.doesNotMatch(src, /AIza[0-9A-Za-z_-]{20,}/, 'no key in the repository');
  assert.match(src, /translation\.googleapis\.com\/language\/translate\/v2/);
  const prov = fs.readFileSync(new URL('../../www/providers.html', import.meta.url), 'utf8');
  assert.match(prov, /Google Cloud Translation/);
});

test('0081: Google costs stay out of the AI cap, free characters, warning names what used the money', async () => {
  const fs = await import('node:fs');
  const sql = fs.readFileSync(new URL('../../docs/migrations/0081_google_costs.sql', import.meta.url), 'utf8');
  assert.match(sql, /function public\.ai_month_cost\(\)[\s\S]*?model not like 'google%'/);
  assert.match(sql, /function public\.ai_talk_take[\s\S]*?public\.ai_month_cost\(\) >=/);
  assert.match(sql, /500000/);
  assert.ok(fs.existsSync(new URL('../../docs/migrations/0081_google_costs_rollback.sql', import.meta.url)));
  const tr = fs.readFileSync(new URL('../../docs/functions/translate/index.ts', import.meta.url), 'utf8');
  assert.match(tr, /if \(isGoogle\(S\)\) return left;/);
  const pe = await import('../../docs/functions/purchase-engine/logic.mjs');
  assert.doesNotMatch(pe.WARN_WORDS.cap80, /^Mirelo/);
  const m = pe.warnEmail(['cap80'], '2026-12', { google_translate: 2.28, mirelo_talk: 0.5 });
  assert.match(m.text, /Translations \(Google, not counted in the cap\): CAD 2\.28[\s\S]*Mirelo's talks: CAD 0\.50/);
});

test('0082: AI talks and translations are two separate numbers for the owner', () => {
  const sql = fs.readFileSync(new URL('../../docs/migrations/0082_two_cost_metrics.sql', import.meta.url), 'utf8');
  assert.match(sql, /'translate_usd', round\(public\.tr_month_usd\(\), 2\)/);
  assert.match(sql, /product_id <> 'translate'/);
  assert.ok(fs.existsSync(new URL('../../docs/migrations/0082_two_cost_metrics_rollback.sql', import.meta.url)));
  const page = fs.readFileSync(new URL('../../www/parents.mjs', import.meta.url), 'utf8');
  assert.match(page, /\['tr', 'Translation spend this month \/ limit', 'money'\]/);
  assert.match(page, /todaySet\('tr'/);
  assert.match(page, /Translations this month/);
  assert.doesNotMatch(page, /Mirelo\\'s AI talks have used/);
});
