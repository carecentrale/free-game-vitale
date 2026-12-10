// SPEC-117 part G (EPIC-13): live AI talks (castle chats, Teacher Mirelo) answer in the player's language. The game sends
// only the language code it shows; the servers check each line's letters and words for that language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { talkLang, lettersOk, otherLangOk, writeIn } from '../../docs/functions/_shared/talk-lang.mjs';
import * as ST from '../../docs/functions/staff-talk/logic.mjs';
import * as ML from '../../docs/functions/mirelo-talk/logic.mjs';
const game = fs.readFileSync(new URL('../../build/prototype-3d-v7.html', import.meta.url), 'utf8');

test('part G: only en, fr or es is ever used; anything else is English', () => {
  for (const l of ['en', 'fr', 'es']) assert.equal(talkLang(l), l);
  for (const l of ['de', 'fr-CA', 'FR', '', null, undefined, 3, { x: 1 }]) assert.equal(talkLang(l), 'en');
  assert.equal(writeIn('en'), '');
  assert.match(writeIn('fr'), /French[^]*"tu"/);
  assert.match(writeIn('es'), /Spanish[^]*"tú"/);
});

test('part G: the words-in-code check works for French and Spanish lines', () => {
  const ok = (t, l) => lettersOk(t, l) && otherLangOk(t, l);
  assert.ok(ok('Je range les tonneaux. Le paysage est très beau !', 'fr'));
  assert.ok(ok('¡Estoy barriendo el patio! Comprendo tu pregunta.', 'es'));
  for (const t of ['Tu veux acheter une épée ?', 'Quel âge as-tu ?', 'Je paie le pain.', 'Un fantôme dans la cave.', 'Visite minecraft.com'])
    assert.ok(!ok(t, 'fr'), t);
  for (const t of ['¿Cuál es tu nombre?', 'Voy a comprar pan.', 'Hay un fantasma aquí.', 'Dónde vives?'])
    assert.ok(!ok(t, 'es'), t);
  assert.ok(!lettersOk('Привет', 'fr') && !lettersOk('ñandú', 'en') && lettersOk('ñandú', 'es'));
});

test('part G: castle chats take the language, write in it and check it', () => {
  const body = { game: '00000000-0000-0000-0000-000000000000', secret: 'x'.repeat(20), castle: { num: 1, size: 'castle', style: 0 },
    staff: { slot: 1, job: Object.keys(ST.JOBS || {})[0], name: 'Bram', mood: 'cheerful', act: 'idle' }, question: 0 };
  const a = ST.checkAsk({ ...body, lang: 'fr' });
  assert.ok(a.ok, a.why);
  {
    assert.equal(a.q.lang, 'fr');
    assert.equal(ST.checkAsk({ ...body, lang: 'de' }).q.lang, 'en');
    assert.match(ST.writerRequest(a.q, [], 'm', 120).messages[0].content, /simple French/);
  }
  assert.ok(ST.lineOk('Je range les tonneaux près de la cave.', 120, 'fr'));
  assert.ok(!ST.lineOk('Je range les tonneaux près de la cave.', 120, 'en'), 'English keeps its own letters');
  assert.ok(!ST.lineOk('Tu veux acheter du pain ?', 120, 'fr'));
  assert.match(ST.checkerRequest(0, 'Bram', 'Bonjour !', 'm', 'es').messages[0].content, /written in Spanish/);
  assert.deepEqual(ST.cleanAnswer({ line: '¡Hola! Barro el patio.', action: 'nod' }, Object.values(ST.JOBS || {})[0]?.[1] || 'kitchen', 120, 'es')?.line, '¡Hola! Barro el patio.');
});

test('part G: Teacher Mirelo takes the language and checks words and replies in it', () => {
  assert.ok(ML.textOk('Très bien ! On essaie encore ?', 12, 'fr'));
  assert.ok(!ML.textOk('Très bien ! On essaie encore ?', 12, 'en'));
  assert.ok(!ML.textOk('Tu veux acheter un gâteau ?', 12, 'fr'));
  assert.ok(!ML.textOk('¿Quieres comprar algo?', 12, 'es'));
  const src = fs.readFileSync(new URL('../../docs/functions/mirelo-talk/logic.mjs', import.meta.url), 'utf8');
  assert.match(src, /const lang = talkLang\(b\.lang\)/);
  assert.match(src, /writeIn\(q\.lang\)/);
});

test('part G: the game sends the language it shows with both live talks, and nothing else about the device', () => {
  assert.match(game, /chatTalk\(\{ lang: langNow\(\), game: tradeGame\.id/);
  assert.match(game, /mlTalk\(\{ lang: langNow\(\), game: tradeGame\.id/);
  assert.ok(!/navigator\.languages?[^\n]*(chatTalk|mlTalk)/.test(game));
  for (const f of ['staff-talk', 'mirelo-talk']) assert.match(fs.readFileSync(new URL('../../docs/functions/' + f + '/logic.mjs', import.meta.url), 'utf8'), /from '\.\.\/_shared\/talk-lang\.mjs'/);
});
