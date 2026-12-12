// The same hero twice (Nick's choice of 11 Dec 2026): one hero opened in two windows or on two devices is in a shared world
// only once. A window that finds its own hero already playing asks first; on Play here the other one stops saving, leaves
// the live world and shows "You're playing somewhere else". The block is cut out of the game file and run here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const a = "// ---- The same hero twice (Nick's choice of 11 Dec 2026) ----", b = '// ---- end of the same hero twice ----';
const block = game.slice(game.indexOf(a), game.indexOf(b));
assert.ok(block.length > 500, 'the block');

function device(o = {}) {
  const els = {};
  const el = id => (els[id] = els[id] || { id, style: {}, innerHTML: '', innerText: '', addEventListener(e, f) { this.click = f; } });
  const ctx = vm.createContext({
    Math, Number, Object, Array, JSON, String,
    document: { createElement: () => ({ style: {}, set id(v) { els[v] = this; }, innerHTML: '' }), getElementById: el, body: { appendChild() {} } },
    sessionStorage: { getItem: () => o.here ? '1' : null, setItem() {}, removeItem() {} }, location: { reload() { ctx.reloaded = true; } },
    updCard: { style: { cssText: '' } }, txt: s => s, sfx() {}, scene: { remove() {} }, sb: { removeChannel() {} }, onLeaderChange() {},
    tradeGame: { id: o.hero || 'hero-1', secret: 's' }, worldId: o.world || 'ABCD', localWorld: false, pid: o.pid, joinedAt: o.at,
    channel: {}, channelJoined: true, others: new Map(), leaderKey: null, syncClock: 0, paused: false, worldDirty: true,
  });
  vm.runInContext(block + ';this.T = { twinTag, twinCheck, twinGate, twinAsking, twinSame };', ctx);
  return { ctx, T: ctx.T, els };
}
const meta = (d, extra = {}) => ({ tw: d.T.twinTag(), tq: d.T.twinAsking(), since: d.ctx.joinedAt, ...extra });

test('the tag is the same only for the same hero in the same world, and never the character id itself', () => {
  const x = device({ pid: 'a', at: 1 }), y = device({ pid: 'b', at: 2 }), z = device({ pid: 'c', at: 3, hero: 'hero-2' }), w = device({ pid: 'd', at: 4, world: 'WXYZ' });
  assert.equal(x.T.twinTag(), y.T.twinTag());
  assert.notEqual(x.T.twinTag(), z.T.twinTag());
  assert.notEqual(x.T.twinTag(), w.T.twinTag(), 'different in every world');
  assert.ok(!x.T.twinTag().includes('hero-1'));
});

test('a newer window asks first; on Play here the older one steps out and stops saving', () => {
  const old = device({ pid: 'a', at: 100 }), neu = device({ pid: 'b', at: 200 });
  assert.equal(old.T.twinCheck({}), false); assert.equal(old.T.twinGate.state, 'ok', 'alone: plays');
  // the new window joins while asking (tq): the old one plays on and does not draw it
  const st1 = { a: [meta(old)], b: [meta(neu)] };
  assert.equal(neu.T.twinCheck(st1), false);
  assert.equal(neu.T.twinGate.state, 'ask'); assert.equal(neu.els.twinAsk.style.display, 'block'); assert.equal(neu.ctx.paused, true);
  assert.equal(old.T.twinCheck({ a: [meta(old)], b: [meta(neu)] }), false, 'a window that is asking makes nobody step out');
  assert.ok(old.T.twinSame(meta(neu)), 'never drawn as a second copy');
  // Play here
  neu.els.twinYes.click();
  assert.equal(neu.T.twinGate.state, 'ok'); assert.equal(neu.ctx.paused, false); assert.equal(neu.T.twinAsking(), undefined);
  assert.equal(old.T.twinCheck({ a: [meta(old)], b: [meta(neu)] }), true, 'the older one steps out');
  assert.equal(old.T.twinGate.out, true); assert.equal(old.ctx.channel, null); assert.equal(old.ctx.worldDirty, false); assert.equal(old.ctx.paused, true);
  assert.equal(old.els.twinCard.style.display, 'block');
  assert.equal(neu.T.twinCheck({ b: [meta(neu)] }), false, 'the newer one plays on');
  assert.match(game, /if \(wiping \|\| activeSlot === null \|\| saveTooNew \|\| twinGate\.out\) return;/, 'no save after stepping out');
  assert.match(game, /!worldDirty \|\| resumeWait \|\| localWorld \|\| twinGate\.out\) return;/, 'no world save after stepping out');
});

test('Not now steps the new window out instead; Play here on the stopped window opens the game again and plays at once', () => {
  const old = device({ pid: 'a', at: 100 }), neu = device({ pid: 'b', at: 200 });
  old.T.twinCheck({});
  neu.T.twinCheck({ a: [meta(old)], b: [meta(neu)] });
  neu.els.twinNo.click();
  assert.equal(neu.T.twinGate.out, true); assert.equal(neu.els.twinCard.style.display, 'block');
  assert.equal(old.T.twinCheck({ a: [meta(old)] }), false, 'the first one plays on');
  neu.els.twinHere.click(); assert.equal(neu.ctx.reloaded, true);
  const back = device({ pid: 'c', at: 300, here: true });
  assert.equal(back.T.twinGate.state, 'ok', 'opened by Play here: no question');
  assert.equal(old.T.twinCheck({ a: [meta(old)], c: [meta(back)] }), true);
});

test('another hero, a Just me world or no character id: never stops anyone; presence and the guide list it', () => {
  const x = device({ pid: 'a', at: 100 }), y = device({ pid: 'b', at: 200, hero: 'hero-2' });
  x.T.twinCheck({}); y.T.twinCheck({ a: [meta(x)] });
  assert.equal(y.T.twinGate.state, 'ok');
  assert.equal(x.T.twinCheck({ a: [meta(x)], b: [meta(y)] }), false);
  const solo = device({ pid: 'e', at: 1 }); solo.ctx.localWorld = true;
  assert.equal(solo.T.twinTag(), undefined);
  assert.match(game, /tw: twinTag\(\), tq: twinAsking\(\)/);
  const ev = read('docs/EVENTS.md');
  assert.match(ev, /\| `tw` \|/); assert.match(ev, /\| `tq` \|/);
  assert.match(read('www/how-to-play.html'), /playing somewhere else/);
});
