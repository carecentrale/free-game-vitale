// Rate the game, for grown-ups (0.6.130, SPEC-058 version 2): when the rating card shows (with the date moved), what its
// answers do, the words, the owner's settings, and the rules: Android app only, parent area only, nothing given for
// rating, no question first, no stars, no new library. The rules are read from the game file and run for real.
// No browser needed (the browser tests tap the row and the card).
// Run from the repository root:  node --test scripts/tests/rate-the-game.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build');
const A = '// ---- Rate the game (0.6.130, SPEC-058) ----', B = '// ---- end of rate the game ----';
const C = '// ---- Rate the game on screen ----', D = '// ---- end of rate the game on screen ----';
const a = game.indexOf(A), b = game.indexOf(B), c = game.indexOf(C), d = game.indexOf(D);
if (a < 0 || b < a || c < b || d < c) throw new Error('rate the game marks not found in the game file');
const rules = game.slice(a, b), screen = game.slice(c, d), plain = s => s.replace(/\/\/.*$/gm, '');
// The rules run with a pretend device: a store, a clock and a place to keep things
function load({ online = true, plugin = { openAppStore: async () => { plugin.opened = (plugin.opened || 0) + 1; } }, seen = '1' } = {}) {
  const store = new Map(seen ? [['kidsgame.playStore', seen]] : []);
  const ctx = vm.createContext({ Math, Number, JSON, Array, String, Object, localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) },
    trustedNow: () => 1.8e12, navigator: { onLine: online }, updPlugin: () => plugin, window: { open: () => { throw new Error('no web page is opened for the store'); } } });
  const R = vm.runInContext(rules + '\n;({ RATE_KEY, RATE_PLAY_KEY, RATE_DAY, RATE_WORDS, OUTSIDE_PAGES, rateFrom, rateCardDue, rateAnswer, rateStore, openOutside, ratePlaySeen, get state() { return rateState; } })', ctx);
  return { R, store, plugin };
}
const { R } = load();
const DAY = 86400e3, CFG = { on: true, card: true, opens: 3, days: 3, later: 30, year: 3 }, T0 = 1.8e12;
const st = o => R.rateFrom({ opens: 3, first: T0 - 3 * DAY, ...o });
const clean = v => JSON.parse(JSON.stringify(v));
const WEB_LINE = `"Grown-ups can open the game's Google Play page from the parent area to rate it."`;

test('the words are the spec\'s, the same for everyone', () => {
  assert.deepEqual(clean(R.RATE_WORDS), {
    heading: 'Help other families find the game', row: 'Rate the game', card: 'Rate the game?',
    line: 'A rating on Google Play helps other families find the game. This opens Google Play.',
    go: 'Rate on Google Play', later: 'Remind me later', never: 'Never again',
    failed: 'Google Play did not open. Try again when you are online.' });
});

test('done when 5: the card shows from the third opening, not before 3 days after the first play', () => {
  assert.equal(R.rateCardDue(st({ opens: 2 }), CFG, T0), false, 'second opening: not yet');
  assert.equal(R.rateCardDue(st({ opens: 3 }), CFG, T0), true, 'third opening, 3 days after the first play');
  assert.equal(R.rateCardDue(st({ opens: 9 }), CFG, T0), true, 'or later');
  assert.equal(R.rateCardDue(st({ first: T0 - 3 * DAY + 1000 }), CFG, T0), false, 'one second short of 3 days');
  assert.equal(R.rateCardDue(st({ opens: 50, first: T0 - 2 * DAY }), CFG, T0), false, 'many openings on day 2: still not');
  assert.equal(R.rateCardDue(R.rateFrom({ opens: 5 }), CFG, T0), false, 'no first day known: not shown');
});

test('done when 5: Remind me later hides it for 30 days (the date is moved)', () => {
  const later = R.rateAnswer(st({ shown: [T0] }), 'later', T0);
  assert.equal(later.end, '');
  assert.equal(R.rateCardDue(later, CFG, T0 + 1000), false);
  assert.equal(R.rateCardDue(later, CFG, T0 + 29 * DAY), false, 'day 29');
  assert.equal(R.rateCardDue(later, CFG, T0 + 30 * DAY), true, 'day 30');
});

test('done when 5: at most 3 times in a year, then again when a year has passed', () => {
  let s = st({}), t = T0, times = 0;
  for (let day = 0; day < 365; day++, t += DAY) {
    s.opens++;
    if (R.rateCardDue(s, CFG, t)) { times++; s.shown.push(t); s = R.rateAnswer(s, 'later', t); }
  }
  assert.equal(times, 3, 'opened every day for a year with Remind me later each time');
  assert.equal(R.rateCardDue(s, CFG, T0 + 364 * DAY), false);
  assert.equal(R.rateCardDue(s, CFG, T0 + 365 * DAY + 1000), true, 'the first showing is now more than a year old');
});

test('done when 5: Never again and Rate on Google Play hide it for good', () => {
  for (const what of ['never', 'rated']) {
    const s = R.rateAnswer(st({}), what, T0);
    assert.equal(s.end, what);
    for (const days of [0, 31, 400, 4000]) assert.equal(R.rateCardDue({ ...s, opens: 999 }, CFG, T0 + days * DAY), false, what + ' after ' + days + ' days');
    assert.equal(R.rateFrom(clean(s)).end, what, 'kept when read back from the device');
  }
});

test('done when 4: with the Rating card switch off the card never shows; the owner\'s numbers are used', () => {
  assert.equal(R.rateCardDue(st({ opens: 99 }), { ...CFG, card: false }, T0), false);
  assert.equal(R.rateCardDue(st({ opens: 3 }), { ...CFG, opens: 5 }, T0), false);
  assert.equal(R.rateCardDue(st({ opens: 5 }), { ...CFG, opens: 5 }, T0), true);
  assert.equal(R.rateCardDue(st({ first: T0 - 6 * DAY }), { ...CFG, days: 7 }, T0), false);
  assert.equal(R.rateCardDue(st({ later: T0 - 10 * DAY }), { ...CFG, later: 7 }, T0), true);
  assert.equal(R.rateCardDue(st({ shown: [T0 - DAY] }), { ...CFG, year: 1 }, T0), false);
  // the row and the card each have their own switch, in the game's code
  assert.match(plain(screen), /function rateRowHtml\(note\) \{\s*if \(!RATE\.on \|\| !rateStore\(\)\) return '';/);
  assert.match(plain(rules), /function rateCardDue\(st, cfg, now\) \{\s*if \(!cfg\.card \|\| st\.end\) return false;/);
});

test('what the device keeps is made safe: broken values start again, and nothing but numbers and one word is kept', () => {
  assert.deepEqual(clean(R.rateFrom(null)), { opens: 0, first: 0, later: 0, shown: [], end: '' });
  assert.deepEqual(clean(R.rateFrom({ opens: -4, first: 'x', later: NaN, shown: 'no', end: 'maybe', name: 'Sam' })), { opens: 0, first: 0, later: 0, shown: [], end: '' });
  assert.equal(R.rateFrom({ shown: Array.from({ length: 40 }, (_, i) => i + 1) }).shown.length, 12);
  assert.equal(load().R.state.first, 1.8e12, 'the first day is set the first time the game is seen on the device');
});

test('done when 1, 2 and edge cases: the store opens only in the Android app, on a device where Google Play has answered, when online', async () => {
  let x = load();
  assert.equal(await x.R.openOutside('play'), true);
  assert.equal(x.plugin.opened, 1, 'the app update plugin opens this app\'s own page in the Play Store app');
  x = load({ plugin: null });
  assert.equal(x.R.rateStore(), null, 'the web game: no store');
  assert.equal(await x.R.openOutside('play'), false);
  x = load({ seen: '' });
  assert.equal(x.R.rateStore(), null, 'Google Play has never answered on this device (no Play Store app): no row, no card');
  x.R.ratePlaySeen();
  assert.ok(x.R.rateStore(), 'after Google Play has answered once, the row can show');
  x = load({ online: false });
  assert.equal(await x.R.openOutside('play'), false, 'no connection: not opened (the row says so)');
  assert.equal(x.plugin.opened, undefined);
  x = load({ plugin: { openAppStore: async () => { throw new Error('no store'); } } });
  assert.equal(await x.R.openOutside('play'), false, 'the store did not open: no error, the row says so');
  assert.equal(await load().R.openOutside('somewhere'), false, 'only pages in the list can be opened');
  assert.deepEqual(clean(R.OUTSIDE_PAGES), { play: { store: true }, purchases: { url: 'https://dreneric.com/parents#purchases' }, membership: { url: 'https://dreneric.com/parents#membership' } }, 'one helper, one row per outside page (0.6.158, SPEC-080: Purchases and receipts; SPEC-127: Membership)');
  // Google Play answering is noted by the new-version check
  assert.match(game, /const info = await updWait\(p\.getAppUpdateInfo\(\), 5000\);\s*if \(!info\) return;\s*try \{ ratePlaySeen\(\); \} catch \(e\) \{\}/);
});

test('done when 3: nothing is given for rating: the code of the row and the card never touches gems, items or the saved game', () => {
  const code = plain(rules) + plain(screen);
  for (const word of ['addItem', 'giveShareReward', 'gemKeys', 'shareGems', 'saveGame', 'inv[', 'inv.', 'spend', 'badge', 'reward'])
    assert.ok(!code.includes(word), 'the rate code must not use ' + word);
  assert.doesNotMatch(code, /thank/i, 'no thanks that depends on rating');
});

test('no question first, no stars, no countdown, no Google rating card and no new library', () => {
  const code = plain(rules) + plain(screen);
  assert.doesNotMatch(code, /\bstars?\b|★|&#9733;|Do you like|enjoy/i);
  assert.doesNotMatch(code, /setInterval|setTimeout|countdown|red dot/i, 'nothing counts down and nothing shows by a timer');
  assert.doesNotMatch(game + admin, /requestReview|ReviewManager|in-app-review|InAppReview|launchReviewFlow/i, 'Google\'s in-app review card is not used');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(!Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some(k => /review|rating/i.test(k)));
  // the card has exactly three buttons, and they are the three answers
  const buttons = [...screen.matchAll(/data-rate="([a-z]+)"/g)].map(m => m[1]);
  assert.deepEqual(buttons, ['rated', 'later', 'never']);
});

test('done when 1: rating is mentioned only in the parent area: not on a child\'s screens, the web pages for players, or the parent portal', () => {
  // in the game file, the words about rating live only between the marks (and in comments, settings and test hooks)
  const outside = plain(game.slice(0, a) + game.slice(b, c) + game.slice(d));
  for (const m of outside.matchAll(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g)) {
    const text = m[0];
    if (/^'rate_[a-z]+'$|^'rate'$/.test(text)) continue;   // setting keys
    if (text === WEB_LINE) continue;   // the website-only line of What is new (checked below: Settings never shows it)
    assert.doesNotMatch(text, /\brat(e|ing) (the game|on Google Play)|a rating\b|\brate it\b/i, 'outside the parent area: ' + text.slice(0, 80));
  }
  // the game's Settings list of changes shows items only; the line about rating is a website-only line
  const hist = game.slice(game.indexOf('const GAME_HISTORY = ['), game.indexOf("{ v: '0.6.129'"));
  const entry = new Function('return [' + hist.slice(hist.indexOf("{ v: '0.6.130'")) + ']')()[0];
  assert.doesNotMatch(entry.title + entry.items.join(' '), /\brat(e|ing)\b/i, 'a child can read Settings');
  assert.match(entry.web.join(' '), /Google Play page from the parent area to rate it/);
  // SPEC-161 part G: Settings shows the last 10 versions by week (wnGameHtml), with title and items, never the web lines
  const wn = game.slice(game.indexOf('function wnGameHtml()'), game.indexOf('// ---- end of what has changed in settings ----'));
  assert.match(wn, /<b>\$\{esc\(h\.v\)\}: \$\{esc\(h\.title\)\}<\/b>[\s\S]*\$\{h\.items\.map/, 'Settings shows title and items');
  assert.ok(!/\.web\b/.test(wn), 'never the web lines');
  assert.match(game, /\$\{txtK\('What has changed, newest first'\)\}<\/summary>` \+\s*wnGameHtml\(\)/);
  // the card is only opened from the parent area's opening
  assert.equal((game.match(/rateOpened\(\)/g) || []).length, 2, 'rateOpened is defined once and called once');
  assert.match(game, /panel\.style\.display = 'flex';\s*rateOpened\(\);/, 'called when the parent area opens');
  assert.match(plain(screen), /rateCardDue\(rateState, RATE, now\) && panel\.style\.display === 'flex'/, 'only on top of the open parent area');
  // the parent portal: the card with the settings is the owner's only, and no other part of the page mentions rating
  assert.match(admin, /\$\('shareRateCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\)/);
  assert.match(admin, /<div class="card hide" id="shareRateCard">/);
  const card = admin.slice(admin.indexOf('id="shareRateCard"'), admin.indexOf('id="parentEmailCard"'));
  const rest = admin.replace(card, '').replace(/^.*\['rate_[^\n]*$/gm, '').replace("['rate', 'Rate the game', []]", '')   /* the name of the owner's own settings part */.replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(rest, /rate the game|rate on google play|\ba rating\b/i, 'outside the owner\'s card the parent portal does not mention rating');
  // the home page, the guide's other parts and the start menu do not ask for a rating
  assert.doesNotMatch(read('www/index.html'), /\brate (the game|on Google Play)\b/i);
});

test('Back, Esc and a tap outside the card mean Remind me later; the card can always be closed', () => {
  assert.match(game, /function backAction\(\) \{\s*if \(rateHooks\.cardOpen\(\)\) \{ rateHooks\.answer\('later'\); return; \}/, 'first thing Back and Esc do');
  assert.match(plain(screen), /else if \(!e\.target\.closest\('#rateCardBox'\)\) rateCardAnswer\('later'\);/);
  assert.match(game, /getElementById\('parentClose'\)\.addEventListener\('click', \(\) => \{ rateHooks\.answer\('later'\);/);
});

test('done when 6: the two record kinds are written, with counts only, and listed in docs/EVENTS.md', () => {
  const calls = [...plain(screen).matchAll(/logEvent\(([^;]*)\);/g)].map(m => m[1]);
  assert.deepEqual(calls, ["'rate_opened', where", "'rate_card', what === 'never' ? 'never' : 'later'", "'rate_card', 'shown'"]);
  assert.match(game, /else if \(e\.target\.closest\('#rateBtn'\)\) rateTap\('row'\);/); assert.match(plain(screen), /rateTap\('card'\)/);
  assert.match(plain(screen), /if \(ok\) logEvent\('rate_opened', where\);/, 'one count for each tap that opens the store');
  const events = read('docs/EVENTS.md');
  assert.match(events, /\| `rate_opened` \|[^\n]*`row` or `card`[^\n]*"Gameplay records" \|/);
  assert.match(events, /\| `rate_card` \|[^\n]*`shown`, `later`[^\n]*`never`[^\n]*"Gameplay records" \|/);
  assert.match(events, /kidsgame\.rate/, 'the card\'s state is listed as kept on the device only');
  // the state never leaves the device: it is not in the saved game, the cloud save or any request
  assert.doesNotMatch(plain(game.slice(0, a) + game.slice(b, c) + game.slice(d)).replace(/rate: \{[^\n]*\n[^\n]*\n[^\n]*/, ''), /rateState/, 'only the rate code and the test hook read the card\'s state');
});

test('done when 4 and 6: the owner\'s settings: six rows in the game and the admin page, logged like the rest; share reward starts at 1,000', () => {
  const rows = [['rate_on', 'rate', 1, 0, 1], ['rate_card', 'rate', 1, 0, 1], ['rate_opens', 'rate', 3, 1, 50], ['rate_days', 'rate', 3, 0, 365], ['rate_later', 'rate', 30, 1, 365], ['rate_year', 'rate', 3, 1, 12]];
  for (const r of rows) {
    assert.ok(game.includes(JSON.stringify(r).replace(/"/g, "'").replace(/,/g, ', ')), 'game: ' + r[0]);
    assert.ok(admin.includes(JSON.stringify(r).replace(/"/g, "'").replace(/,/g, ', ').replace(']', ', false, ')), 'admin page: ' + r[0]);
  }
  assert.match(game, /RATE\.on = v\.rate_on !== 0; RATE\.card = v\.rate_card !== 0; RATE\.opens = v\.rate_opens; RATE\.days = v\.rate_days; RATE\.later = v\.rate_later; RATE\.year = v\.rate_year;/);
  assert.match(admin, /<b>Share and rate<\/b>/);
  assert.doesNotMatch(admin, /<b>Share reward/);
  assert.match(admin, /const MARKET_ELSEWHERE = \{ rate: 'rateParts'[,} ]/);   // 0.6.132: other cards (Trees) follow it
  assert.match(admin, /\$\('partOwner'\)\.addEventListener\('click', marketClick\);/, 'saved through the same code, so every change is logged with who, when and Undo');
  // share reward
  assert.match(game, /let shareOn = true, shareGems = 1000, shareGiven = false;/);
  assert.match(game, /map\.share_gems <= 5000 \? map\.share_gems : 1000;/);
  assert.match(admin, /let shareReward = \{ on: true, gems: 1000 \};/);
  assert.match(admin, /it starts at 1,000/);
  assert.match(read('docs/migrations/0031_share_reward_1000.sql'), /update public\.game_settings set value = 1000, updated_at = now\(\) where key = 'share_gems' and value = 500;/);
});

test('done when 7: the guide (part 25) and What is new show the feature; the guide says 1,000 gems', () => {
  const guide = read('www/how-to-play.html'), part = guide.slice(guide.indexOf('<h2 id="grownups">'));
  assert.ok(part.includes("Rate the game: in the parent area, tap Rate on Google Play to open the game's page on Google Play. A rating helps other families find the game. There is no reward for rating. Sometimes a card in the parent area asks if you want to rate: tap Remind me later, or Never again to stop it."));
  assert.match(part, /As a thank-you, the game gets 1,000 gems, once\./);
  assert.doesNotMatch(part, /500 gems/);
  const notes = read('www/release-notes.html'), mine = notes.slice(notes.indexOf('id="v0.6.130"'), notes.indexOf('id="v0.6.129"'));
  assert.match(mine, /Grown-ups can open the game&#39;s Google Play page from the parent area to rate it\./);
  assert.match(mine, /Sharing the game now gives 1,000 gems, once\./);
});

test('the row and the card wear the warm look, with large buttons', () => {
  assert.match(screen, /background:#f6e3c6;border:5px solid #9a6a3c/, 'parchment and a wooden frame');
  assert.match(screen, /min-height:48px/);
  assert.match(screen, /border-radius:999px/, 'pill buttons');
});
