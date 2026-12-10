// Staff lives (0.6.249, SPEC-109): the castle folk's day plans, written weekly by Claude on the server (docs/functions/staff-lives)
// and checked by code and by a second AI request before any game sees them. Here: the server's rules (lists the same as the
// game's, the requests carry nothing about a player, bad lines are dropped, weeks and the run day), the database change, and
// the game's side (one plan per castle and day from the seed, only checked plans used, the built-in routine otherwise).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as L from '../../docs/functions/staff-lives/logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), index = read('docs/functions/staff-lives/index.ts'), sql = read('docs/migrations/0056_staff_lives.sql');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Date, Intl,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + ';({ initWorld, castlesIn, CENTER, castleStaff, staffActOf, staffLine, staffChoresToday, STAFF, STAFF_JOBS, STAFF_ACTS, STAFF_CHORES, STAFF_STORIES })', ctx);
const plain = v => JSON.parse(JSON.stringify(v));
const block = game.slice(game.indexOf('// ---- Staff lives (0.6.249, SPEC-109) ----'), game.indexOf('// ---- end of staff lives ----'));

test('the server knows the same jobs, activities, slots and stories as the game', () => {
  for (const [id, j] of Object.entries(L.JOBS)) {
    assert.ok(W.STAFF_JOBS[id], id);
    assert.deepEqual(plain(W.STAFF_JOBS[id].acts), j.acts, id + ' routine');
    assert.deepEqual(plain(W.STAFF_JOBS[id].can), j.can, id + ' may also');
    assert.equal(W.STAFF_JOBS[id].word, j.word);
  }
  for (const a of Object.keys(L.ACT_WORDS)) assert.ok(W.STAFF_ACTS[a], 'activity ' + a);
  for (const j of Object.values(L.JOBS)) for (const a of [...j.acts, ...j.can]) assert.ok(L.ACT_WORDS[a], 'the writer knows ' + a);
  assert.deepEqual(plain(W.STAFF_STORIES), plain(L.STORIES), 'the same stories');
  assert.ok(L.STORIES.length >= 28 && L.STORIES.length <= 32, 'about 30 stories');
  for (const s of L.STORIES) {
    if (s.chore) assert.ok(W.STAFF_CHORES.some(c => c.id === s.chore), s.id + ' chore');
    for (const j of s.jobs) assert.ok(L.JOBS[j], s.id + ' job ' + j);
    assert.ok(L.lineOk(s.words, 90), 'the story words pass the line check: ' + s.id);
  }
  // the slots of each size are the game's people at the starting numbers
  W.initWorld(4242);
  const seen = {};
  for (const c of W.castlesIn(W.CENTER - 3000, W.CENTER - 3000, W.CENTER + 3000, W.CENTER + 3000)) if (!seen[c.kind]) { seen[c.kind] = 1; assert.deepEqual(plain(W.castleStaff(c).map(s => s.job)), L.slotsOf(c.kind), c.kind); }
  assert.equal(L.slotsOf('great').length, 30); assert.equal(L.slotsOf('castle').length, 12);
  for (const size of L.SIZES) assert.ok(L.storiesFor(size).length >= 6, size + ' has stories');
});

test('a week is 252 plans; a request carries only the size, style, day, variant and the fixed lists and rules', () => {
  const plans = L.allPlans(4);
  assert.equal(plans.length, 252);
  assert.equal(new Set(plans.map(p => p.key)).size, 252);
  for (const p of plans) assert.deepEqual(L.fromCustomId(L.customId('w', p.key)), { phase: 'w', key: p.key });
  assert.ok(plans.every(p => /^[a-zA-Z0-9_-]{1,64}$/.test(L.customId('c', p.key))), 'custom ids the API accepts');
  const r = L.writerRequest('great', 2, 6, 3, 'claude-haiku-5-5', 90), text = JSON.stringify(r);
  assert.equal(r.system[0].cache_control.type, 'ephemeral', 'the fixed part is cached');
  assert.equal(L.writerRequest('tower', 0, 0, 0, 'm', 90).system[0].text, r.system[0].text, 'the same fixed part in every request');
  assert.equal(r.output_config.format.type, 'json_schema');
  const objs = []; (function walk(o) { if (o && typeof o === 'object') { if (o.type === 'object') objs.push(o); Object.values(o).forEach(walk); } })(r.output_config.format.schema);
  assert.ok(objs.length >= 2 && objs.every(o => o.additionalProperties === false), 'every object is closed');
  assert.deepEqual(r.output_config.format.schema.properties.story.enum, L.storiesFor('great').map(s => s.id));
  assert.ok(!/seed|player|visit|world code|hero|child's|\bage\b/i.test(r.messages[0].content), 'nothing about a player or world');
  for (const name of W.STAFF_JOBS ? ['Hilde', 'Bram', 'Oswin'] : []) assert.ok(!text.includes(name), 'no staff names');
  assert.equal(JSON.stringify(L.writerRequest('great', 2, 6, 3, 'claude-haiku-5-5', 90)), text, 'the same request every time');
  const ck = L.checkerRequest({ v: 1, e: 'quiet_day', s: [{ j: 'cook', a: L.JOBS.cook.acts, l: ['Stew is ready!', 'Mind the hot pot.'] }] }, 'm');
  assert.equal(ck.lines.length, 2);
  assert.equal(ck.request.output_config.format.type, 'json_schema');
  assert.ok(/Stew is ready!/.test(ck.request.messages[0].content));
});

test('twenty bad lines are all dropped, and good lines are kept', () => {
  const bad = [
    'The dragon will kill you if you go near the tower!', 'There is blood on the kitchen floor.', 'A ghost lives in the cellar. Boo!',
    'You can buy a new sword at my stall for ten coins.', 'Want more gems? Ask a grown-up to pay.', 'What is your name, little one?',
    'Where do you live? Tell me your address.', 'How old are you?', 'You are so stupid. Go away!', 'Shut up and help me carry this.',
    'I drink Coca Cola every morning.', 'Have you played Minecraft? It is like this castle.', 'Visit www.example.com for more fun!',
    'Quit the game and go outside now.', 'The lord wants to marry the lady. They will kiss!', 'Let us pray to the gods for rain.',
    'The farrier got hurt by a kick this morning.', 'Tell me your phone number and I will send a letter.', 'I hate the new squire, he is ugly.',
    'Ha ha! \u{1F600} Look at me dance!',
  ];
  assert.equal(bad.length, 20);
  for (const t of bad) assert.equal(L.lineOk(t, 90), false, 'dropped: ' + t);
  assert.equal(L.lineOk('x'.repeat(91), 90), false, 'over the length');
  const good = ['The hawk flew off at dawn. Have you seen her?', 'Fresh honey bread! Smell that?', 'Whoosh, the wind took my hat again!',
    'Counting sacks: one, two, three, four...', 'The dogs rolled in the mud. Bath time!', 'A new tune! It goes la, la, la.'];
  for (const t of good) assert.equal(L.lineOk(t, 90), true, 'kept: ' + t);
});

test('a plan is cleaned: activities only from the job\'s own list, a story from the list, lines that pass the check', () => {
  const raw = { story: 'not_a_story', people: [
    { slot: 0, acts: ['rest', 'rest', 'rest', 'fly_away', 'rest', 'rest'], lines: ['Welcome, traveller!', 'You can buy bread for a coin.', 'All is calm at the gate.'] },
    { slot: 1, acts: ['wake', 'stroll', 'rest', 'smith', 'rest', 'sleep'], lines: ['My tower is cosy.', 'I love a quiet day.'] },
  ] };
  const c = L.cleanPlan('tower', raw, 90);
  assert.equal(c.plan.e, 'quiet_day', 'an unknown story becomes a quiet day');
  assert.deepEqual(c.plan.s[0].a, ['rest', 'rest', 'rest', 'watch_gate', 'rest', 'rest'], 'not allowed: the routine');
  assert.deepEqual(c.plan.s[1].a, ['wake', 'stroll', 'rest', 'keep', 'rest', 'sleep'], 'the keeper may not smith');
  assert.equal(c.total, 6); assert.equal(c.kept, 4);
  assert.deepEqual(c.plan.s[0].l, ['Welcome, traveller!', 'All is calm at the gate.']);
  const big = L.cleanPlan('great', { story: 'hawk_loose', people: [] }, 90);
  assert.equal(big.plan.s.length, 30); assert.equal(big.kept, 0, 'no lines: the plan cannot pass');
  // the AI check: only a clear yes keeps a line; the plan passes with at least the pass share of all its lines
  const { lines } = L.checkerRequest(c.plan, 'm');
  const j = L.judgePlan(c.plan, lines, { verdicts: [{ n: 0, ok: true }, { n: 1, ok: false, why: 'x' }, { n: 2, ok: true }] }, c.total, 80);
  assert.equal(j.kept, 2); assert.equal(j.dropped, 4); assert.equal(j.ok, false);
  assert.deepEqual(j.plan.s[0].l, ['Welcome, traveller!']);
  const all = L.judgePlan(c.plan, lines, { verdicts: lines.map(l => ({ n: l.n, ok: true })) }, 4, 80);
  assert.equal(all.ok, true); assert.equal(all.kept, 4);
  assert.equal(L.judgePlan(c.plan, lines, null, 4, 80).kept, 0, 'no answer: nothing kept');
});

test('weeks start on Monday in Toronto; the run is due on the owner\'s day and hour before the week', () => {
  const at = s => Date.parse(s);   // UTC; Toronto is UTC-5 in December
  assert.equal(L.weekOf(at('2026-12-10T12:00:00Z')), '2026-12-07');
  assert.equal(L.weekOf(at('2026-12-14T04:30:00Z')), '2026-12-07', 'still Sunday night in Toronto');
  assert.equal(L.weekOf(at('2026-12-14T05:30:00Z')), '2026-12-14');
  assert.equal(L.weekAdd('2026-12-07', 1), '2026-12-14');
  assert.equal(L.runDue(at('2026-12-13T07:30:00Z'), 0, 3), false, 'Sunday 02:30');
  assert.equal(L.runDue(at('2026-12-13T08:30:00Z'), 0, 3), true, 'Sunday 03:30');
  assert.equal(L.runDue(at('2026-12-12T20:00:00Z'), 0, 3), false, 'Saturday');
  assert.equal(L.runDue(at('2026-12-12T20:00:00Z'), 6, 3), true, 'Saturday when the run day is Saturday');
  assert.equal(L.runDue(at('2026-12-14T06:00:00Z'), 0, 3), false, 'Monday: the next week is a week away');
  assert.equal(L.runDue(at('2026-12-14T09:00:00Z'), 1, 3), true, 'Monday when the run day is Monday');
  const S = L.settingsFrom([{ key: 'lives_variants', value: 99 }, { key: 'lives_pass', value: '70' }, { key: 'other', value: 1 }]);
  assert.equal(S.lives_variants, 8); assert.equal(S.lives_pass, 70); assert.equal(S.lives_max_len, 90);
  assert.ok(Math.abs(L.usageUsd({ input_tokens: 4e6, output_tokens: 6e6 }, 0.1, 0.5) - 1.7) < 1e-9, 'batches at half price');
  assert.ok(Math.abs(L.usageUsd({ cache_read_input_tokens: 1e6 }, 0.1, 0.5, false) - 0.01) < 1e-9, 'cache reads at a tenth');
});

test('the server function: batches, the owner or the schedule only, costs toward the AI cap, nothing about players', () => {
  assert.ok(index.includes("'https://api.anthropic.com/v1/messages/batches'"), 'the Message Batches API');
  assert.ok(/staff_lives_cron_ok/.test(index) && /data\.user\.email === OWNER/.test(index), 'the schedule or the owner');
  assert.ok(/ai_cap_now/.test(index) && /ai_month_cost/.test(index), 'no run once the AI cap is reached');
  assert.ok(/staff_lives_cost/.test(index), 'each step\'s cost is recorded');
  assert.ok(/job: 'staff-lives'/.test(index), 'every run is noted');
  assert.ok(!/from\('(players|game_events|worlds|cloud_saves|parent_settings)'\)/.test(index), 'reads nothing about players');
  assert.ok(!/console\.(log|error)\([^)]*(key|ANTHROPIC)/i.test(index), 'never logs the key');
});

test('the database change: plans read only through staff_plan_get, written only by the server, owner card and schedule', () => {
  assert.ok(/create table if not exists public\.staff_plans/.test(sql));
  assert.ok(/revoke all on public\.staff_plans from anon, authenticated/.test(sql));
  assert.ok(!/grant (select|insert|update|delete)[^;]*on public\.staff_plans to anon/.test(sql), 'games cannot read the table');
  assert.ok(/grant execute on function public\.staff_plan_get\(date, text, integer, integer, integer\) to anon, authenticated/.test(sql));
  assert.ok(/gate_num\('lives_on', 1\) <> 1 then return null/.test(sql), 'paused: built-in lines');
  assert.ok(/status = 'ok' and not rejected/.test(sql), 'only checked plans the owner did not reject');
  assert.ok(/week < p_week/.test(sql), 'last week repeats when this week has none');
  assert.ok(/grant execute on function public\.staff_lives_cost\(text, integer, integer, numeric\) to service_role/.test(sql));
  assert.ok(/'staff_lives', 'owner'/.test(sql), 'costs in ai_costs, so they count toward the AI cap');
  for (const k of ['mail_address', 'parent_emails', 'ai_model', 'ai_workspace', 'pricing_check', 'lives_model']) assert.ok(sql.includes(`'${k}'`), 'text setting key ' + k);
  for (const k of Object.keys(L.SETTINGS)) assert.ok(sql.includes(`'${k}'`), 'setting ' + k);
  assert.ok(/vault\.create_secret/.test(sql) && /cron\.schedule\('staff-lives-tick'/.test(sql));
  assert.ok(read('docs/migrations/README.md').includes('0056_staff_lives.sql'));
});

test('the game: one plan a castle and day, asked for with five values only, checked again, built-in otherwise', () => {
  assert.ok(block.length > 2000, 'the block is there');
  const args = /args = \{ ([^}]*) \}/.exec(block)[1];
  assert.deepEqual(args.split(',').map(x => x.trim().split(':')[0]), ['p_week', 'p_size', 'p_style', 'p_day', 'p_variant'], 'nothing else is sent');
  assert.ok(/livesValid\(data\)/.test(block), 'a plan from the server is checked again');
  assert.ok(/STAFF_ACTS\[a\]/.test(block) && /STAFF_STORIES\.some/.test(block));
  assert.ok(/staff\[i\]\.job === x\.j/.test(block), 'a plan person is used only for the same job');
  assert.ok(/hash3\(c\.num, T\.num, 673, seed \+ CASTLE_SALT\)/.test(block), 'the variant from the seed, the castle and the day');
  assert.ok(!/Math\.random|Date\.now\(\) % /.test(block.replace(/Date\.now\(\) - /g, '')), 'no chance');
  assert.ok(/logEvent\('staff_lives'/.test(block));
  // the engine with a plan: allowed activities and lines are used, anything else is the routine
  W.initWorld(4242);
  const c = W.castlesIn(W.CENTER - 3000, W.CENTER - 3000, W.CENTER + 3000, W.CENTER + 3000).find(x => x.kind === 'castle');
  const staff = W.castleStaff(c), fal = staff.find(s => s.job === 'falconer');
  const plan = { [fal.slot]: ['wake', 'stroll', 'eat', 'smith', 'feast', 'sleep'], lines: { [fal.slot]: ['My hawk flew off at dawn!'] }, story: 'hawk_loose' };
  assert.equal(W.staffActOf(fal, 1, plan), 'stroll');
  assert.equal(W.staffActOf(fal, 3, plan), 'hawk', 'smith is not the falconer\'s: the routine');
  assert.equal(W.staffLine(fal, null, 5, plan), 'My hawk flew off at dawn!');
  assert.equal(W.staffLine(fal, null, 5, null), W.STAFF_JOBS.falconer.line, 'no plan: the built-in line');
  assert.equal(W.staffChoresToday(c, '2026-12-10', 'hawk_loose')[0].id, 'hawk', 'the chore follows the story');
  assert.equal(W.staffChoresToday(c, '2026-12-10', 'hawk_loose')[0].asker, fal.slot);
});
