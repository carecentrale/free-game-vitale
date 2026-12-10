// SPEC-050 part A (0.6.110): the Gem Jar. The jar block is cut out of the game file by its mark and run with stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const block = game.slice(game.indexOf('// ---- Gem Jar (0.6.110, SPEC-050 part A) ----'), game.indexOf("document.getElementById('jarBtn').addEventListener"));

function jar(gems = 0, ready = true) {
  const notes = [], says = [], sounds = [];
  const offers = [{ give: [['gem', 15]], gear: 'iron_sword' }, { give: [['gem', 3]], get: ['castle_stone', 10] }, { give: [['dirt', 8]], get: ['gem', 1] }];
  const btn = { classList: { on: false, full: false, toggle(k, v) { this[k] = v; } }, innerHTML: '' };
  const env = {
    inv: { gem: gems }, ALL_OFFERS: offers, GEAR: { iron_sword: { name: 'Iron sword' } }, ITEMS: { castle_stone: { name: 'Castle stone' }, dirt: { name: 'Dirt' } },
    priceKey: o => o.gear ? 'mp_' + o.gear : o.get[0] !== 'gem' ? 'mp_' + o.get[0] : 'ms_' + o.give[0][0],
    saveGame: () => {}, sfx: s => sounds.push(s), fxSparkle: () => {}, addNote: t => notes.push(t), say: t => says.push(t),
    esc: s => String(s), itemIcon: id => id + '.png', anyPanelOpen: () => false, px: 0, py: 0, pz: 0, paused: false,
    document: { getElementById: () => btn, createElement: () => ({ addEventListener() {}, remove() {} }), body: { appendChild() {} } },
  };
  env.ready = ready;
  const f = new Function(...Object.keys(env), block + '\njarReady = ready;\nreturn { jarSet, jarLoad, jarCheck, jarPrice, jarCan, jarText, renderJar, openJar, get goal() { return jarGoal; }, set goal(g) { jarGoal = g; }, get panel() { return jarPanel; } };');
  return { api: f(...Object.values(env)), env, notes, says, sounds, btn, offers };
}

test('A1: a thing the child cannot afford shows Save for this; tapping it puts it in the jar beside the gem count', () => {
  const j = jar(6);
  assert.equal(j.api.jarCan(j.offers[0]), true);
  assert.equal(j.api.jarCan(j.offers[1]), false, 'affordable: no Save for this');
  assert.equal(j.api.jarCan(j.offers[2]), false, 'selling gives gems: nothing to save for');
  assert.equal(j.api.jarSet(j.offers[0]), true);
  assert.equal(j.api.goal.name, 'Iron sword');
  assert.equal(j.btn.classList.on, true);
  assert.match(j.btn.innerHTML, /height:40%/);
  assert.match(j.btn.innerHTML, /6\/15/);
  assert.ok(game.includes('<div id="jarBtn" role="button" aria-label="Gem Jar" title="Gem Jar"></div>'), 'in the top bar');
  assert.ok(game.includes('Save for this'));
});

test('A2: "N more to go" is the price minus the gems the child has, in a short line', () => {
  const j = jar(41);
  assert.equal(j.api.jarText(41, 75), 'You have 41 of 75 gems. 34 more to go!');
  const words = j.api.jarText(41, 75).replace(/\d+/g, '').split(/\s+/).filter(Boolean);
  assert.ok(words.length <= 12);
  j.api.jarSet({ give: [['gem', 75]], gear: 'iron_sword' });
  assert.equal(j.api.jarPrice(), 15, 'the price comes from the merchant list, not from when it was saved');
});

test('A3: reaching the price cheers once and writes one log line; spending below it again only moves the bar back', () => {
  const j = jar(10);
  j.api.jarSet(j.offers[0]);
  j.env.inv.gem = 15; j.api.jarCheck();
  j.env.inv.gem = 16; j.api.jarCheck();
  assert.deepEqual(j.notes, ['You saved enough for the Iron sword! Trade for it at a castle merchant.']);
  assert.equal(j.sounds.filter(s => s === 'gem').length, 1);
  assert.equal(j.btn.classList.full, true);
  j.env.inv.gem = 5; j.api.jarCheck();
  assert.equal(j.notes.length, 1, 'no message when the bar moves back');
  assert.equal(j.says.length, 0);
  assert.match(j.btn.innerHTML, /5\/15/);
  j.env.inv.gem = 15; j.api.jarCheck();
  assert.equal(j.notes.length, 2, 'reaching it again cheers again');
});

test('A4: buying the thing empties the jar, Empty the jar works, and the goal is kept in the save', () => {
  assert.ok(game.includes("if (jarGoal && !o.parts && jarGoal.key === priceKey(o)) { jarGoal = null; addNote(txt('Goal reached!')); saveGame(); renderJar(); }"));
  assert.ok(game.includes('gems: gemSave(), jar: jarGoal,'));
  assert.ok(game.includes('jarLoad(saved.jar);'));
  const j = jar(3);
  j.api.jarSet(j.offers[0]);
  const saved = JSON.parse(JSON.stringify(j.api.goal));
  const k = jar(3);
  k.api.jarLoad(saved);
  assert.equal(k.api.goal.key, 'mp_iron_sword');
  k.api.jarLoad({ key: 'mp_gone', icon: 'x', name: 'Gone' });
  assert.equal(k.api.goal, null, 'a thing no longer sold is not kept');
  assert.match(block, /if \(b\.dataset\.j === 'empty'\) \{ jarGoal = null; saveGame\(\); \}/);
  assert.match(block, /data-j="change">Change goal<\/button><button data-j="empty">Empty the jar<\/button><button data-j="close">Close<\/button>/);
});

test('one goal at a time; a thing no longer sold empties the jar with "That is not sold any more."', () => {
  const j = jar(1);
  j.api.jarSet(j.offers[0]);
  j.api.jarSet(j.offers[1]);
  assert.equal(j.api.goal.key, 'mp_castle_stone', 'a new goal replaces the old one with no question');
  j.offers.splice(1, 1);
  j.api.jarCheck();
  assert.equal(j.api.goal, null);
  assert.deepEqual(j.says, ['That is not sold any more.']);
});

test('A5 and product rule 6: the jar is never sent, never buys, and shows no time or hurry', () => {
  assert.ok(!/sendSync|logEvent|sb\.|fetch\(/.test(block), 'nothing about the jar leaves the device');
  assert.ok(!/gemChange|inv\.gem\s*[-+]?=/.test(block), 'the jar never takes or adds gems');
  assert.ok(!/hurry|minutes|seconds|countdown|Date\.now|setTimeout/i.test(block));
});

test('the guide and the release notes tell about the Gem Jar', () => {
  const guide = fs.readFileSync(path.join(root, 'www/how-to-play.html'), 'utf8');
  assert.ok(guide.includes('Saving up: when something costs more gems than you have, tap Save for this.'));
  assert.ok(fs.readFileSync(path.join(root, 'www/release-notes.html'), 'utf8').includes('Save up for something big: tap Save for this and watch your Gem Jar fill.'));
});

// 0.6.142: the jar waits for the end of start-up. Before then a saved goal is only kept: its price is not read (the dye
// and Tailor lists are not set up yet), nothing is drawn and nothing is said. After start-up it is checked and shown.
test('0.6.142 before start-up is done, a saved goal is kept and the jar reads no price; after it, the goal is checked and shown', () => {
  const j = jar(3, false);
  j.env.ALL_OFFERS.length = 0;   // reading a price now would find nothing and empty the jar
  j.api.jarLoad({ key: 'v_dye_red', icon: 'gem', name: 'Red dye' });
  assert.equal(j.api.goal.key, 'v_dye_red', 'the goal is kept until start-up is done');
  j.api.jarCheck(); j.api.renderJar();
  assert.equal(j.btn.innerHTML, '', 'nothing is drawn before start-up is done');
  assert.deepEqual(j.says, []);
  assert.ok(block.includes('var jarReady = false;'), 'a var, so reading it early is never an error');
  const end = game.slice(game.indexOf('// ---- Start-up done (0.6.142) ----'));
  assert.match(end, /^\/\/ ---- Start-up done \(0\.6\.142\) ----\n(?:\/\/[^\n]*\n)+(?:if \(window\.__startup\) window\.__startup\.done = true;\n)?jarReady = true;\nif \(jarGoal && jarPrice\(\) === null\) jarGoal = null;\nrenderJar\(\);\nwindow\.gameProbe = /);
});
