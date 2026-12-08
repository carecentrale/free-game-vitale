// Fighting without a sword (0.6.184, Nick's report of 8 Dec 2026: "if I don't have a sword I need to be able to fight with
// my hands or the pickaxe, it's just less damage and less effective"). The rules are run here from the game file's block;
// the browser tests "a tap on a close monster swings the sword" and "0.6.184" play it up in the world and in a dungeon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const game = fs.readFileSync(new URL('../../build/prototype-3d-v7.html', import.meta.url), 'utf8');
const a = game.indexOf('// ---- Fighting without a sword (0.6.184) ----'), b = game.indexOf('// ---- end of fighting without a sword ----');
const block = game.slice(a, b);

// The block with a small stand-in for the bag: the starting pickaxe (g1), a sword (g2), an axe (g3), a broken pickaxe (g4)
function rules(lvl) {
  const GEAR = { pick: { kind: 'tool' }, axe: { kind: 'tool' }, sword: { kind: 'weapon', dmg: 1 }, gold_sword: { kind: 'weapon', dmg: 6 } };
  const ITEMS = { dirt: { kind: 'block' } };
  const gear = [{ uid: 'g1', t: 'pick', dur: 100 }, { uid: 'g2', t: 'sword', dur: 60 }, { uid: 'g3', t: 'axe', dur: 80 }, { uid: 'g4', t: 'pick', dur: 0 }, { uid: 'g5', t: 'gold_sword', dur: 120 }];
  const gearOf = id => gear.find(g => g.uid === id) || null;
  const defOf = id => ITEMS[id] || (gearOf(id) ? GEAR[gearOf(id).t] : null);
  const pw = { fight: { lvl } };
  const weaponDamage = id => pw.fight.lvl + (defOf(id).dmg - 1);
  return new Function('defOf', 'gearOf', 'pw', 'weaponDamage', block + '\nreturn { fightWith, hitDamage, fightSlow, FIGHT_BY };')(defOf, gearOf, pw, weaponDamage);
}

test('the block is marked, and every tap on a close monster fights: no more "Put a sword on a hand button"', () => {
  assert.ok(a > 0 && b > a, 'the marks are there');
  const tap = game.slice(game.indexOf("if (swordGap(a.enemy) > SWORD_REACH) { say('Too far away! Get closer.'); return; }"));
  assert.match(tap.slice(0, 2500), /if \(!isWeapon\(held\(\)\) && !borrowed\) \{\n      const by = held\(\);\n      if \(swingCool <= 0\) swingOnce\(a\.enemy, by\);\n      if \(!handFightTold\)[^\n]*\n      if \(enemies\.includes\(a\.enemy\)\) fight = \{ e: a\.enemy, t: 0, id: by \};/);
  assert.doesNotMatch(tap.slice(0, 2500), /Put a sword on a hand button/, 'only the straw target still asks for a sword (it is sword practice)');
});
test('a pickaxe or axe hits softer than a sword, bare hands softer still; never less than 1', () => {
  for (const lvl of [1, 2, 4, 8, 12]) {
    const R = rules(lvl);
    assert.equal(R.fightWith('g2'), 'sword');
    assert.equal(R.fightWith('g1'), 'tool');
    assert.equal(R.fightWith('g3'), 'tool', 'the axe is a tool too');
    assert.equal(R.fightWith('g4'), 'hand', 'a broken pickaxe is like bare hands');
    assert.equal(R.fightWith(null), 'hand', 'an empty hand');
    assert.equal(R.fightWith('dirt'), 'hand', 'a block in the hand');
    const sword = R.hitDamage('g2'), pick = R.hitDamage('g1'), hand = R.hitDamage(null);
    assert.ok(pick >= 1 && hand >= 1, 'at least 1 a hit');
    assert.ok(pick <= sword && hand <= pick, `level ${lvl}: sword ${sword} >= pickaxe ${pick} >= hands ${hand}`);
    if (lvl >= 4) assert.ok(hand < pick && pick < sword, `level ${lvl}: clearly less damage`);
    assert.ok(R.hitDamage('g5') > sword, 'a better sword still hits harder');
  }
});
test('and slower: a tool takes 1.5 times as long a hit, bare hands twice as long; a sword is as before', () => {
  const R = rules(3);
  assert.equal(R.fightSlow('g2'), 1);
  assert.equal(R.fightSlow('g1'), 1.5);
  assert.equal(R.fightSlow(null), 2);
  assert.match(game, /const hitTime = fightTime\(\) \* ENEMY_KINDS\[en\.kind\]\.fight \* fightSlow\(fight\.id\);/, 'holding on a monster');
  assert.match(game, /swingCool = 0\.3 \* fightSlow\(weapon\);/, 'taps');
});
test('one path up in the world and in the dungeons; the sword only shows for a sword swing; a tool wears, hands do not', () => {
  assert.match(game, /\} else \{   \/\/ below: the same fights, spells and life bars as up in the world \(0\.6\.172\)[^\n]*\n    updateFight\(dt\);/);
  assert.match(game, /hurtEnemy\(en, damageTo\(en, hitDamage\(weapon\), w === 'sword' \? 'sword' : 'hit'\)\);\n  wear\(weapon\);/);
  assert.match(game, /const showSword = \(swingT > 0 && swingBy === 'sword'\) \|\| /);
  assert.match(game, /function wear\(id, n = 1\) \{\n  const g = gearOf\(id\);\n  if \(!g\) return;/, 'bare hands (no gear) never wear');
});
