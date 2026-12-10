// 0.6.241 (Nick's report of 10 Dec 2026: "fun facts are great but the size for the phone is questionable"): the fact card
// (trees, bushes, stumps, birds, snow) has its own compact phone sizes. The browser tests "fact card on a phone" measure it;
// this fast check keeps the rules in the game file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const game = readFileSync(new URL('../../build/prototype-3d-v7.html', import.meta.url), 'utf8');
const at = game.indexOf('const BIRD_CARD_COMPACT');
const block = game.slice(at, game.indexOf('let birdCard = null', at));

test('the fact card has compact phone rules, upright and on its side', () => {
  assert.ok(at > 0, 'BIRD_CARD_COMPACT is in the game');
  assert.match(block, /@media \(max-width:600px\) and \(orientation:portrait\)\{' \+ BIRD_CARD_COMPACT/, 'upright phones use the compact card');
  assert.match(block, /@media \(max-height:500px\) and \(orientation:landscape\)\{' \+ BIRD_CARD_COMPACT/, 'phones on their side use the compact card');
  const name = +(/\.bcName\{font-size:(\d+)px/.exec(block) || [])[1];
  assert.ok(name && name <= 20, 'a smaller title on phones: ' + name);
  const pic = +(/canvas\{float:left;width:(\d+)px/.exec(block) || [])[1];
  assert.ok(pic && pic <= 80, 'a small picture beside the words: ' + pic);
  for (const m of block.matchAll(/min-(?:width|height):(\d+)px/g)) assert.ok(+m[1] >= 44, 'buttons stay finger-sized: ' + m[0]);
  assert.match(block, /bottom:calc\(clamp\(96px,30vmin,150px\) \+ \d+px\)/, 'upright, the card sits above the stick (same size as #stick)');
  assert.match(game, /#stick\{position:fixed;left:16px;bottom:16px;width:clamp\(96px,30vmin,150px\)/, 'the stick size the card counts on');
});
