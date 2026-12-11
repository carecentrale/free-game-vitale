// Friends (SPEC-116, EPIC-12): the rules that must hold without a browser. Run:
//   node --test scripts/tests/friends.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const sql = read('docs/migrations/0054_friends.sql');
const i = game.indexOf('// ---- Friends (SPEC-116, EPIC-12) ----');
const j = game.indexOf('// ---- end of friends ----');
const block = game.slice(i, j);
const fnBody = name => { const a = sql.indexOf('function public.' + name + '('); assert.ok(a > 0, name); return sql.slice(a, sql.indexOf('end $$;', a)); };

test('the block and its marks are there, after the Worlds tabs, and it fills their hooks', () => {
  assert.ok(i > 0 && j > i);
  assert.ok(i > game.indexOf('// ---- end of worlds and my world tabs ----'));
  assert.match(block, /wtFriends\.html = frHtml; wtFriends\.click = frClick; wtFriends\.add = frAddHtml;/);
  assert.match(game, /id="logWDot"/, 'a gold dot on the Worlds tab');
});

// p_marks (SPEC-133): shared waymarks as numbers only (waymarks.test.mjs checks what goes in them)
test('rule 1: no chat and no typed text: the Friends block has no text box and sends only fixed words', () => {
  assert.doesNotMatch(block, /<input|<textarea|contenteditable/);
  const calls = [...block.matchAll(/frRpc\('([a-z_]+)', \{([^}]*)\}/g)].map(m => [m[1], m[2]]);
  assert.deepEqual([...new Set(calls.map(c => c[0]))].sort(), ['friend_answer', 'friend_ask', 'friend_invite', 'friend_join', 'friend_ping', 'friend_remove'].sort());
  for (const [, args] of calls) for (const k of [...args.matchAll(/(p_[a-z]+):/g)].map(m => m[1])) assert.ok(['p_code', 'p_doing', 'p_quest', 'p_show', 'p_visit', 'p_h', 'p_yes', 'p_marks'].includes(k), k);
});

test('rule 5: the activity words come from a fixed list; the server keeps the world code and never returns it to a friend', () => {
  assert.match(sql, /doing text not null default 'own' check \(doing in \('own', 'world', 'dungeon', 'quest'\)\)/);
  assert.match(sql, /quest text not null default '' check \(quest ~ '\^\[a-z\]\{0,12\}\$'\)/);
  const view = fnBody('friend_view');
  const keys = [...view.matchAll(/jsonb_build_object\(([^)]*)\)/g)].flatMap(m => [...m[1].matchAll(/'([a-z]+)',/g)].map(x => x[1]));
  assert.deepEqual([...new Set(keys)].sort(), ['doing', 'join', 'online', 'quest', 'where'].sort());
  assert.doesNotMatch(view, /'world'\s*,\s*s\.world|'code'/);
  assert.match(view, /public\.world_label\(r\)/, 'only the game-made world name');
  for (const k of Object.keys({ own: 1, world: 1, dungeon: 1, quest: 1 })) assert.match(block, new RegExp(`${k}: '`), k);
});

test('rule 2: friends see only the game-made hero name, by a handle, never a game id', () => {
  for (const f of ['friend_ping', 'friend_parent_list']) assert.doesNotMatch(fnBody(f).replace(/'game', t\.id/, ''), /'id',/, f);
  assert.match(fnBody('friend_ping'), /'name', left\(t\.name, 40\)/);
  assert.doesNotMatch(fnBody('friend_ping'), /own_name|name_key/);
  assert.match(fnBody('friend_h'), /left\(md5\(/);
});

test('rule 3: a friend can only be added while both are in the same world', () => {
  const ask = fnBody('friend_ask');
  assert.match(ask, /world_seats where world = p_code and game = g\.id and seen_at > now\(\) - interval '75 seconds'/);
  assert.match(ask, /world_seats where world = p_code and visit = p_visit and seen_at > now\(\) - interval '75 seconds'/);
  assert.doesNotMatch(block, /friend code|search/i);
});

test('rule 4: online status is a polled database call (owner setting, 30 seconds at the lowest), not a realtime message', () => {
  assert.match(block, /Math\.max\(30, \+\(FR\.data && FR\.data\.poll\) \|\| 60\) \* 1000/);
  assert.doesNotMatch(block, /sendSync\(|channel\.send|presence/);
  assert.match(game, /\['friend_poll_secs', 'worlds', 60, 30, 600\]/);
  assert.match(fnBody('friend_view'), /greatest\(60, 2 \* secs\)/, 'offline after twice the interval');
});

test('edge cases: asking each other makes friends at once; full lists; a grown-up\'s Friends Off gives no reason', () => {
  const ask = fnBody('friend_ask');
  assert.match(ask, /from_game = o and to_game = g\.id and state = 'wait'\) then\s+insert into public\.friends/);
  assert.match(ask, /'why', 'full'/);
  assert.match(ask, /not public\.friend_on\(o\) or public\.friend_blocked\(g\.id, o\) or public\.friend_n\(o\) >= lim then return jsonb_build_object\('ok', false, 'why', 'off'\)/);
  assert.match(block, /This player can't add friends right now\./);
  assert.match(block, /Your friends list is full\. Remove a friend to add a new one\./);
  assert.match(fnBody('friend_answer'), /state = 'no'/, 'No thanks ends the request, telling the sender nothing');
});

test('Show me as: the grown-up\'s Always offline or Always online wins and greys the choice', () => {
  assert.match(fnBody('friend_view'), /\(rule = 'on' or \(rule = 'choose' and s\.show\)\)/);
  assert.match(block, /rule !== 'choose' \? ' disabled' : ''/);
  assert.match(block, /A grown-up chose this\./);
});

test('Playing together Off also turns Friends off (question 1); Join and Invite only as part C allows', () => {
  assert.match(fnBody('friend_on'), /together', 'on'\) <> 'off' and coalesce\(s ->> 'friends', 'on'\) <> 'off'/);
  const view = fnBody('friend_view');
  assert.match(view, /r\.dreneric or \(r\.choice = 'open'/);
  assert.match(view, /world_invites i where i\.world = r\.world and i\.to_game = me/);
  assert.match(view, /world_been b where b\.world = r\.world and b\.game = me/);
  assert.match(block, /f\.online && mineShared \? `<button data-fri=/);
  assert.match(fnBody('friend_join'), /public\.world_seat\(/, 'joining a friend checks the seat like any join');
});

test('rule 7: Delete my data removes the game from every friends list', () => {
  assert.match(game, /sb\.rpc\('friend_forget', \{ p_game: g\.id, p_secret: g\.secret \}\)/);
  const f = fnBody('friend_forget');
  for (const t of ['friends', 'friend_asks', 'friend_blocks', 'friend_status', 'world_been', 'world_invites']) assert.match(f, new RegExp(`delete from public\\.${t} `), t);
});

test('rule 6: the six records, and they are in docs/EVENTS.md', () => {
  const events = read('docs/EVENTS.md');
  for (const k of ['friend_request', 'friend_accepted', 'friend_declined', 'friend_removed', 'friend_blocked', 'show_offline']) {
    assert.match(game, new RegExp(`logEvent\\('${k}'`), k);
    assert.ok(events.includes('`' + k + '`'), k + ' in EVENTS.md');
  }
});

test('grown-up controls: Friends and Show as in portal.json, the website, the game, the security email and the server', () => {
  const portal = JSON.parse(read('www/data/portal.json'));
  const web = read('www/parents.mjs'), signin = read('docs/functions/parent-signin/logic.mjs');
  assert.equal(portal.rows.find(r => r.key === 'friends').safe.join(), 'off,on');
  assert.equal(portal.rows.find(r => r.key === 'friends_show').safe.join(), 'off,choose,on');
  assert.ok(portal.rows.find(r => r.id === 'friends_list'));
  for (const k of ['friends', 'friends_show']) {
    assert.match(web, new RegExp(`  ${k}: S => psSel\\('${k}'`), k);
    assert.match(game, new RegExp(`${k}: \\['${k}', \\[`), k);
    assert.match(signin, new RegExp(`${k}: '`), k);
    assert.match(fnBody('parent_changes_log'), new RegExp(`'${k}'`), k + ' logged');
  }
  assert.match(sql, /when k = 'friends_show' then coalesce\(o, 'choose'\) = 'off' and n in \('choose', 'on'\)/);
  assert.match(web, /friends_list: \(\) =>/);
  assert.match(game, /async function renderFriendsCtl/);
  // Remove and Block for the grown-up's own games only
  assert.match(fnBody('friend_parent_set'), /where id = p_game and parent = auth\.uid\(\)/);
});

test('owner settings: the same rows in the game and the admin page, and the owner card shows the counts', () => {
  const web = read('www/parents.mjs');
  for (const [k, v] of [['friend_max', 50], ['friend_expire_days', 7], ['friend_asks_day', 20], ['friend_poll_secs', 60]]) {
    assert.match(sql, new RegExp(`\\('${k}', ${v}\\)`), k);
    assert.match(web, new RegExp(`\\['${k}', 'worlds', ${v},`), k);
  }
  assert.match(web, /sb\.rpc\('friend_admin_counts'\)/);
  assert.match(fnBody('friend_admin_counts'), /trade_is_owner\(\)/);
});

test('the weekly report lists new friends in its days (game-made names only)', async () => {
  const L = await import(path.join(root, 'docs/functions/parent-email/logic.mjs'));
  const now = Date.parse('2026-12-13T23:00:00Z');
  const lines = L.friendLines([{ hero: 'Sir Bram 2', friend: 'Pell 9', at: '2026-12-12T15:00:00Z' }, { hero: 'Sir Bram 2', friend: 'Old 1', at: '2026-11-01T15:00:00Z' }], 'weekly', now);
  assert.deepEqual(lines, ['Sir Bram 2 made a new friend: Pell 9.']);
  const p = L.reportParts(null, 0, 'weekly', now, [], [{ hero: 'Sir Bram 2', friend: 'Pell 9', at: '2026-12-12T15:00:00Z' }]);
  assert.ok(p.lines.includes('New friends:'));
  assert.ok(p.blocks.sections.some(([h]) => h === 'New friends'));
  assert.ok(!L.reportParts(null, 0, 'weekly', now).lines.includes('New friends:'), 'no section when there are none');
});
