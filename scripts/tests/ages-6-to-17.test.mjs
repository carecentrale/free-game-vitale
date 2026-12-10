// SPEC-125 v2 (EPIC-15, 0.6.230): the game is for ages 6 to 17 and their families, said the same way everywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FOOTER_LINE } from '../site-pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const pages = (dir => {
  const out = [];
  const walk = d => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) { if (!['play', 'models', 'audio', 'node_modules'].includes(e.name)) walk(f); }
    else if (e.name.endsWith('.html')) out.push(f);
  } };
  walk(dir); return out;
})('www');

test('SPEC-125 done when 1: the home page lead is unchanged with no age range; every footer says the new line', () => {
  assert.equal(FOOTER_LINE, 'For ages 6 to 17 and their families.');
  const home = read('www/index.html');
  assert.ok(home.includes('<p class="lead">A block-building adventure for kids, families and anyone who loves to build. Play alone or in the same world as your friends.</p>'));
  const body = home.slice(home.indexOf('<body'), home.indexOf('<footer'));
  assert.doesNotMatch(body, /6 to 17|aged \d|ages \d/, 'no age range on the home page itself');
  for (const f of pages) {
    const html = read(f);
    assert.ok(!html.includes('players of every age'), f);
    if (html.includes('<footer class="foot">')) assert.ok(html.slice(html.indexOf('<footer class="foot">')).includes(FOOTER_LINE), f + ' footer');
  }
});

test('SPEC-125 done when 2: no meta, og or share text says "for children and families"; they say kids, teens and their families, no numbers', () => {
  for (const f of pages) {
    for (const m of read(f).matchAll(/<meta (?:name="description"|property="og:description") content="([^"]*)">/g)) {
      assert.ok(!/for children and families/.test(m[1]), f + ': ' + m[1]);
      if (/kids, teens/.test(m[1])) assert.doesNotMatch(m[1], /\d/, f + ' meta has no age numbers');
    }
  }
  for (const f of ['www/index.html', 'www/privacy.html', 'www/terms.html']) assert.ok(read(f).includes('for kids, teens and their families'), f);
  for (const f of ['build/prototype-3d-v7.html', 'www/parents.mjs']) assert.ok(read(f).includes('a block-building adventure for kids, teens and their families.'), f);
});

test('SPEC-125 done when 3: the terms show the approved line and a new date', () => {
  const t = read('www/terms.html');
  assert.ok(t.includes("The Game is made for players aged 6 to 17 and their families. Children should play with a parent's or guardian's agreement, and younger children with a grown-up nearby."));
  assert.ok(!t.includes('The Game is made for children and their families.'));
  assert.match(t, /Last updated: 9 December 2026 \(who the Game is for/);
});

test('SPEC-125 done when 4: the Play listing starts with the kids-and-teens line; target audience unchanged', () => {
  const full = read('docs/STORE_LISTING.md').match(/## Full description\n\n```text\n([\s\S]*?)\n```/)[1];
  assert.ok(full.startsWith('A block-building adventure for kids, teens and their families.'));
  const settings = read('docs/play/release-settings.json');
  assert.doesNotMatch(settings, /6-8|ages 6/, 'no 6 to 8 audience');
});

test('SPEC-125 done when 5 and 6: help answers under For grown-ups, the guide line and the release note', () => {
  const help = JSON.parse(read('www/data/help.json'));
  const art = id => help.articles.find(a => a.id === id);
  assert.equal(art('who-is-it-for').section, 'grownups');
  assert.equal(art('who-is-it-for').text[0], 'Players aged 6 to 17 and their families. Grown-ups are welcome to play too.');
  assert.equal(art('play-nine-and-over').section, 'grownups');
  assert.match(art('play-nine-and-over').text[0], /Everyone 10\+/);
  assert.ok(fs.existsSync(path.join(root, 'www/help/who-is-it-for/index.html')));
  assert.ok(read('www/how-to-play.html').includes('Adventurers of Drenerics is for players aged 6 to 17 and their families.'));
  assert.ok(read('build/prototype-3d-v7.html').includes("'Adventurers of Drenerics is for everyone aged 6 to 17 and their families. Same safe rules for every player.'"));
});

test('SPEC-125 rule: no new age question, birth date or age screen; only the CF-022 one', () => {
  const game = read('build/prototype-3d-v7.html');
  assert.doesNotMatch(game, /birth ?date|date of birth|year you were born/i);
  assert.equal((game.match(/function ageScreen\(/g) || []).length, 1);
});

test('SPEC-125 done when 3 (privacy, wording corrected by Nick on 9 Dec 2026 for the 0.6.223 age question) and the teen-rules answer', () => {
  const p = read('www/privacy.html');
  const kids = p.slice(p.indexOf("<h2>Children's privacy</h2>"), p.indexOf('<h2>Changes to this policy</h2>'));
  assert.ok(kids.includes('The game is made for players aged 6 to 17 and their families. Every player under 18 gets the same protections: no chat and no typed messages between players, purchases only through a grown-up, and no personal information asked of the player. The only age question is "Under 13 or 13 or older", asked before playing with others, and the answer stays on the device. When a grown-up makes a parent account and connects a child, they give consent for that child, whatever their age.'));
  assert.ok(!/not even their age|never ask a player's age/.test(p));
  assert.match(p, /9 December 2026[ (,]+who the game is for, version 0\.6\.230/);   // 0.6.256 put a newer date in front
  const teen = JSON.parse(read('www/data/help.json')).articles.find(a => a.id === 'teen-rules');
  assert.equal(teen.section, 'grownups');
  assert.match(teen.text.join(' '), /Under 13 or 13 or older before playing with others, and the answer stays on the device/);
  assert.ok(!/never ask a player's age/.test(read('www/data/help.json')));
});
