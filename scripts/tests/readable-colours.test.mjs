// 0.6.155: readable colours (Nick's report of 3 Dec 2026: the Fireball card on "Magic unlocked!" was white words on
// parchment, barely visible). Every pair of words and background the game sets together must reach 4.5 to 1, the
// readability line for normal text (WCAG AA). The warm panels' own colours are checked too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');

const full = h => h.length === 4 ? '#' + [...h.slice(1)].map(c => c + c).join('') : h;
const lum = h => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(full(h).slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const LINE = 4.5;
// Kept as it is, on purpose: Facebook's own brand blue (its sign-in button, for grown-ups only, 4.23).
const ALLOWED = new Set(['#fff on #1877f2']);

test('every text and background colour set together in the game reads at 4.5 to 1 or better', () => {
  const re = /(?:style="|style=`|cssText = '|\{)([^"`'{}]{0,600})/g;
  const bad = [];
  let m;
  while ((m = re.exec(game))) {
    const s = m[1];
    const bg = s.match(/background(?:-color)?:\s*(#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b)/);
    const fg = s.match(/(?:^|[;\s])color:\s*(#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b)/);
    if (!bg || !fg) continue;
    const key = fg[1].toLowerCase() + ' on ' + bg[1].toLowerCase();
    const r = ratio(fg[1], bg[1]);
    if (r < LINE && !ALLOWED.has(key)) bad.push(`${key} (${r.toFixed(2)}) at line ${game.slice(0, m.index).split('\n').length}`);
  }
  assert.deepEqual(bad, [], 'colours below the readability line');
});

test('the warm panels\' own colours read on parchment and on the cards inside it', () => {
  const v = {};
  for (const [, k, c] of game.match(/:root\{([^}]*)\}/)[1].matchAll(/--(\w+):(#[0-9a-fA-F]{6})/g)) v[k] = c;
  for (const words of ['wt', 'wh', 'wa']) for (const back of ['wp', 'wp2'])
    assert.ok(ratio(v[words], v[back]) >= LINE, `--${words} on --${back}: ${ratio(v[words], v[back]).toFixed(2)}`);
  assert.ok(ratio('#ffffff', v.wg) >= LINE, 'white words on the green buttons');
  assert.ok(ratio('#ffffff', v.wbr) >= LINE, 'white words on the brown close buttons');
});

test('the skill choice ("Magic unlocked!") shows brown words on a light warm button', () => {
  const i = game.indexOf('function showSkillChoice(');
  const btn = game.slice(i, game.indexOf('function chooseSkill(', i)).match(/<button data-skill[^>]*>/)[0];
  const fg = btn.match(/;color:(#[0-9a-fA-F]{6})/)[1], bg = btn.match(/background:(#[0-9a-fA-F]{6})/)[1];
  assert.ok(ratio(fg, bg) >= LINE, `skill button words ${fg} on ${bg}`);
  assert.ok(ratio(fg, '#f6e3c6') >= LINE, 'and on the parchment around it');
  assert.doesNotMatch(btn, /opacity/, 'no faded words on the button');
});

test('an old see-through white button in a warm panel is turned light with brown words', () => {
  assert.match(game, /\[style\*="background:#1d2440"\] button\[style\*="background:rgba\(255,255,255"\]\{background:#fff6e6!important;color:var\(--wt\)!important/);
  assert.match(game, /\[style\*="background:#1e2236"\] button\[style\*="background:rgba\(255,255,255"\]/);
});
