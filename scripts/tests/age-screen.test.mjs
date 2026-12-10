// Age screen and safe starts (CF-022, Nick's decision of 9 Dec 2026): the rules that must hold without a browser. Run:
//   node --test scripts/tests/age-screen.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const portal = JSON.parse(read('www/data/portal.json'));
const web = read('www/parents.mjs');
const i = game.indexOf('// ---- Age screen and safe starts (CF-022');
const j = game.indexOf('// ---- end of age screen and safe starts ----');
const block = game.slice(i, j);

test('the block and its marks are there, before the Worlds tab', () => {
  assert.ok(i > 0 && j > i);
  assert.ok(j < game.indexOf('// ---- Worlds and My World tabs (SPEC-113, EPIC-12) ----'));
});

test('the answer stays on the device: never sent, never in a record, the saved game or the cloud save', () => {
  // (the grown-up's fix saves the grown-up's own switches with portalPush, as For grown-ups does; never the answer)
  const noFix = block.slice(0, block.indexOf('async function ageFix()')) + block.slice(block.indexOf('// A world this child is already in'));
  for (const w of ['sb.', 'fetch(', 'tradeRpc', 'wtRpc', 'sendBeacon', 'XMLHttpRequest', 'saveGame', 'portalPush']) assert.ok(!noFix.includes(w), 'the age block uses ' + w);
  for (const w of ['sb.', 'fetch(', 'tradeRpc', 'wtRpc', 'sendBeacon', 'saveGame']) assert.ok(!block.includes(w), 'the age block uses ' + w);
  assert.match(block, /const ch = \{\}; for \(const k of \['join_open', 'open_worlds', 'friends'\]\) if \(ageGrownup\(k\) !== 'on'\) ch\[k\] = 'on';/);
  const recs = [...block.matchAll(/logEvent\('(\w+)', '([^']*)'\)/g)].map(m => m[1] + ':' + m[2]);
  for (const r of recs) assert.match(r, /^(age_screen:(shown|answered|closed|changed|grownup_on|grownup_reset)|world_left:switch|world_unlisted:switch)$/, 'a record with the answer: ' + r);
  assert.doesNotMatch(block, /logEvent\([^)]*\b(v|a|ageAnswer)\b/, 'a record built from the answer');
  assert.match(block, /localStorage\.setItem\(AGE_KEY/);
  assert.equal((game.match(/AGE_KEY/g) || []).length, (block.match(/AGE_KEY/g) || []).length, 'the answer is read and written only in the age block');
});

test('a neutral age screen: two buttons of the same look, no words saying what an answer opens, no going back', () => {
  assert.match(block, /ask: 'Before you play with others: how old are you\?', under: 'Under 13', over: '13 or older'/);
  assert.match(block, /data-age="u13" class="aage"[^`]*data-age="o13" class="aage"/, 'both buttons share one class');
  assert.match(game, /#wtCard \.ano,#ageCard \.aage\{/, 'the age buttons have their own neutral look');
  assert.doesNotMatch(game, /#ageCard \.ayes|#ageCard \.ano/);
  const ask = block.slice(block.indexOf('ask:'), block.indexOf("over: '13 or older'"));
  assert.doesNotMatch(ask, /grown-up|friends|open|unlock|play with them|allowed/i, 'the question hints at an answer');
  // once answered it is not asked again: ageScreen only from ageCheck when the answer is missing; no button to change it
  assert.match(block, /if \(s === 'ask'\) \{ if \(!\(await ageScreen\(\)\)\) return false;/);
  assert.equal((game.match(/await ageScreen\(\)/g) || []).length, 1, 'the age screen opens from one place only');
  assert.equal((game.match(/ageScreen\(/g) || []).length, 3, 'the age screen opens from ageCheck and Settings (a few tries) only');
  assert.doesNotMatch(game, /removeItem\(AGE_KEY\)/);
});

test('Under 13: Off until the grown-up turns it On; 13 or older: On unless the grown-up chose Off', () => {
  assert.match(block, /if \(g\) return g === 'on' \? 'yes' : 'no';\s+const a = ageAnswer\(\);\s+return a === 'o13' \? 'yes' : a === 'u13' \? 'no' : 'ask';/);
  // the grown-up's "not chosen yet" is kept (null), not turned into On
  assert.match(game, /parentCfg\.friends = fr\.data\.friends === 'off' \? 'off' : fr\.data\.friends === 'on' \? 'on' : null;/);
  assert.match(game, /wj\.data\[k\] === 'on' \|\| !\['join_open', 'open_worlds'\]\.includes\(k\) \? 'on' : null/);
});

test('every way in asks first: Join from the list (Dreneric and Open), an Open world by code, making a world Open, Friends', () => {
  assert.match(game, /async function wtJoinNum\(n\) \{\n  if \(WT\.busy\) return;\n(  if \(WT\.list && [^\n]*wtHereCard\(w\)\)\)\) \{ WT\.msg = ''; wtDraw\(\); return; \}[^\n]*\n)?  if \(!\(await ageCheck\('join_open'\)\)\)/);
  assert.match(game, /data\.choice === 'open' && !\(await ageCheck\('join_open'\)\)/);
  assert.match(game, /if \(choice === 'open' && !\(await ageCheck\('open_worlds'\)\)\)/);
  assert.match(game, /ageLets\('friends'\) !== 'yes'\) \{ FR\.data = null; frDot\(\); return null; \}/, 'no friends status is sent before Friends may be used');
  assert.match(game, /b\.dataset\.frage\) return ageCheck\('friends'\)/);
  assert.match(game, /WT\.info\.can_open && ageLets\('open_worlds'\) !== 'no' \? \[WT_TEXT\.openNew\]/);
  // a visit or an Open world from before: checked after every world info
  assert.match(game, /WT\.info = data; WT\.infoAt = Date\.now\(\); WT\.infoCode = code; setTimeout\(\(\) => \{ ageReview\(\)/);
});

test('the grown-up sees Off until they choose, in the game and on the website, with the same words', () => {
  assert.match(game, /join_open: 'off', share_world: 'on', open_worlds: 'off', friends: 'off', friends_show: 'choose' \};/);
  assert.match(web, /join_open: 'off', share_world: 'on', open_worlds: 'off', friends: 'off', friends_show: 'choose' \};/);
  const row = id => portal.rows ? portal.rows.find(r => r.id === id) : JSON.stringify(portal).includes(id);
  const text = JSON.stringify(portal);
  assert.match(text, /"name": ?"Join Open and Dreneric worlds"/);
  for (const k of ['join_open', 'open_worlds', 'friends']) assert.ok(row(k), k);
  assert.equal((text.match(/Off until you turn it On for a child under 13/g) || []).length, 3);
});

test('a mistaken answer: only a grown-up, after the PIN, turns the switches on or asks the age again (Nick, 9 Dec 2026)', () => {
  const fix = block.slice(block.indexOf('async function ageFix()'), block.indexOf('// A world this child is already in'));
  assert.match(fix, /^async function ageFix\(\) \{\n  if \(!\(await grownupCheck\('age'\)\)\) return false;/, 'the PIN comes first');
  assert.match(fix, /await portalPush\(ch, 'limits'\)/, "Turn them on is the grown-up's own switch");
  assert.match(fix, /delete all\[ageGameKey\(\)\]/, "Ask the age question again forgets this game's answer");
  assert.match(game, /if \(b\.dataset\.agefix\) return ageFix\(\);/);
  assert.equal((game.match(/ageFix\(\)/g) || []).length, 4, 'opened from the Worlds tab button, the Under 13 card and Settings after the tries only');
  assert.match(game, /closest\('#settingsAge'\)\) \{ toggleSettings\(false\); ageChange\(\)/);
  // Nick, 9 Dec 2026: the child may answer again a few times (2), then only a grown-up with the PIN
  assert.match(block, /const AGE_TRIES = 2;/);
  assert.match(block, /async function ageChange\(\) \{\n  if \(!ageTriesLeft\(\)\) return ageFix\(\);/);
});
