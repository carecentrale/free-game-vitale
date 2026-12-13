// Day, night and sky records (0.6.337, Nick's yes of 13 Dec 2026: "track everything")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const game = readFileSync(new URL('../../build/prototype-3d-v7.html', import.meta.url), 'utf8');
const events = readFileSync(new URL('../../docs/EVENTS.md', import.meta.url), 'utf8');
const KINDS = ['sky_setting', 'sky_night', 'bead_night', 'sky_key', 'sky_card', 'night_creature', 'sterrow_talk', 'long_glass', 'sleepy_monster'];
const block = game.slice(game.indexOf('// ---- Day, night and sky records (0.6.337'), game.indexOf('// ---- end of day, night and sky records ----'));

test('every EPIC-20 record kind is made through skyRec and listed in EVENTS.md', () => {
  const made = [...new Set([...game.matchAll(/skyRec\('([a-z_]+)'/g)].map(m => m[1]))].sort();
  assert.deepEqual(made, [...KINDS].sort());
  for (const k of KINDS) assert.match(events, new RegExp('\\| `' + k + '` \\|[^\\n]*13 Dec 2026[^\\n]*"Gameplay records"'), k);
});

test('skyRec sends game words through logEvent only, once a visit for a key', () => {
  assert.ok(block.length > 100);
  assert.doesNotMatch(block, /fetch\(|sb\.|channel\.send|localStorage/);
  const sent = [];
  const ctx = { logEvent: (k, d) => sent.push(k + ' ' + d), Set };
  vm.runInNewContext(block + '\nthis.skyRec = skyRec;', ctx);
  ctx.skyRec('sky_card', 'imphat new', 'imphat:new'); ctx.skyRec('sky_card', 'imphat new', 'imphat:new'); ctx.skyRec('bead_night', 'heard'); ctx.skyRec('bead_night', 'heard');
  assert.deepEqual(sent, ['sky_card imphat new', 'bead_night heard', 'bead_night heard']);
});

test('the records carry no names or typed words', () => {
  for (const m of game.matchAll(/skyRec\(([^;]*)\);/g)) assert.doesNotMatch(m[1], /playerName|heroName|\.name\b|input|\.value\b/, m[1]);
});
