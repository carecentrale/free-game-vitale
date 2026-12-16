// SPEC-154: a calmer owner tab. Part F's rule: every owner card and every setting group names one of the 8 sections, every
// section's address opens, no title says "(owner only)". Also the closed groups, pins, one search and Today's tiles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const owner = read('www/owner-admin.html'), code = read('www/parents.mjs'), css = read('www/parents.css');
const block = code.slice(code.indexOf('// ---- A calmer owner tab (SPEC-154) ----'), code.indexOf('// ---- end of a calmer owner tab ----'));
const SECS = ['today', 'safety', 'money', 'gems', 'tuning', 'content', 'site', 'health', 'log'];
const evalConst = name => new Function('return ' + code.slice(code.indexOf('const ' + name + ' = ') + ('const ' + name + ' = ').length, code.indexOf(';', code.indexOf('const ' + name + ' = ')) ))();
const MARKET_PARTS = evalConst('MARKET_PARTS'), MARKET_ELSEWHERE = evalConst('MARKET_ELSEWHERE');
const OWNER_PART_SEC = new Function('return ' + block.slice(block.indexOf('const OWNER_PART_SEC = ') + 23, block.indexOf('};', block.indexOf('const OWNER_PART_SEC = ')) + 1))();

// The owner page cut into its sections: each section's direct children, by a small parser of <div>, <details> and <h2>
function sections() {
  const out = {}, tok = /<(\/?)(div|details|h2|b)\b([^>]*)>/g;
  const start = owner.indexOf('<div class="omain">'); let depth = 0, sec = null, m;
  tok.lastIndex = start + '<div class="omain">'.length;
  while ((m = tok.exec(owner))) {
    const [, close, tag, attrs] = m;
    if (tag === 'b' || (tag === 'h2' && !close)) { if (depth === 1 && !close && sec) out[sec].push({ tag, attrs }); continue; }
    if (tag === 'h2') continue;
    if (close) { depth--; if (depth < 0) break; if (depth === 0) sec = null; continue; }
    if (depth === 0) { const s = /data-osec="([^"]+)"/.exec(attrs); assert.ok(s && /class="osec/.test(attrs), 'only sections in the main column: ' + attrs); sec = s[1]; out[sec] = []; }
    else if (depth === 1) out[sec].push({ tag, attrs });
    depth++;
  }
  return out;
}

test('part A: 8 sections and Change log (all), each in the menu, the phone drop-down and the page, in the spec\'s order', () => {
  const S = sections();
  assert.deepEqual(Object.keys(S), SECS);
  for (const s of SECS) {
    assert.match(owner, new RegExp(`data-osecgo="${s}"`), s + ' in the side menu');
    assert.match(owner, new RegExp(`<option value="${s}">`), s + ' in the phone\'s drop-down');
  }
  assert.match(block, /const OWNER_SECS = \[\['today', 'Today'\], \['safety', 'Players and safety'\], \['money', 'Money'\], \['gems', 'Gems economy'\], \['tuning', 'Game tuning'\],\s+\['content', 'Content and AI'\], \['site', 'Website, store and emails'\], \['health', 'Health and metrics'\], \['log', 'Change log \(all\)'\]\];/);
  assert.match(owner, /<div class="osec" data-osec="today">/, 'Today shows first');
  assert.equal((owner.match(/<div class="osec hide" data-osec=/g) || []).length, 8, 'the others start hidden');
});

test('part F: every owner card sits in exactly one section and has an id; nothing else lives outside a section', () => {
  const S = sections(), seen = new Map();
  for (const [sec, kids] of Object.entries(S)) for (const k of kids) {
    if (k.tag === 'h2' || k.tag === 'b' || /class="(ogroups|otiles|osub|obuilder)/.test(k.attrs) || /id="(stats|insightsBar)"/.test(k.attrs)) continue;
    if (/class="grid"/.test(k.attrs)) continue;   // Visits per day and What people did: two cards side by side, each with its id
    assert.match(k.attrs, /class="card/, sec + ': only cards: ' + k.attrs);
    const id = /id="([^"]+)"/.exec(k.attrs); assert.ok(id, sec + ': a card without an id: ' + k.attrs);
    assert.ok(!seen.has(id[1]), id[1] + ' twice'); seen.set(id[1], sec);
  }
  for (const id of ['visitsDayCard', 'whatDidCard']) assert.match(owner, new RegExp(`<div class="card" id="${id}">`));
  // the spec's table (part A): where each card is
  const where = { safety: ['reportsCard', 'worldsCard', 'tradingCard', 'pinResetCard', 'signinHelpCard', 'helpCountsCard', 'reviewCard'],
    money: ['engineCard', 'supporterCard', 'planCountsCard', 'aiCostsCard', 'refundCard'], gems: ['marketCard', 'catalogCard', 'badgesCard'],
    tuning: ['gapCard', 'trafficCard', 'guardsCard', 'dragonsCard', 'treesCard'], content: ['mireloCard', 'teachLiveCard', 'factsCard', 'livesCard', 'langCard'],
    site: ['siteCard', 'ageCard', 'shareRateCard', 'forceCard', 'parentEmailCard', 'teacherCard'], health: ['insightsCard', 'visitsCard', 'cloudSizeCard', 'startFailCard', 'errorsCard'],
    today: ['todayPinsCard', 'todayLogCard'], log: ['changeLogCard'] };
  for (const [sec, ids] of Object.entries(where)) for (const id of ids) assert.equal(seen.get(id), sec, id + ' belongs in ' + sec);
  assert.equal(seen.size, Object.values(where).flat().length, 'every card is in the spec\'s table: ' + [...seen.keys()].filter(k => !Object.values(where).flat().includes(k)));
  // Merchant prices and the daily economy chart are inside Market prices (Gems economy); the Enemy log under a closed Builder tools
  const mk = owner.slice(owner.indexOf('id="marketCard"'), owner.indexOf('id="catalogCard"'));
  assert.ok(mk.includes('id="priceRows"') && mk.includes('id="marketChart"') && !mk.includes('id="marketLog"'));
  assert.match(owner, /<details class="obuilder" id="builderTools"><summary><b>Builder tools<\/b>[\s\S]*?id="enemyCard"[\s\S]*?<\/details>/);
  assert.ok(owner.indexOf('id="builderTools"') > owner.indexOf('data-osec="health"') && owner.indexOf('id="builderTools"') < owner.indexOf('data-osec="log"'));
  // Change log (all): the one log with Undo, a filter by section, and the website settings' log
  const log = owner.slice(owner.indexOf('data-osec="log"'));
  assert.ok(log.includes('id="marketLog"') && log.includes('id="ologSec"') && log.includes('id="siteLogAll"'));
  assert.equal(owner.split('id="marketLog"').length, 2, 'one change log');
});

test('part F: every setting group names one of the 8 sections, the same one as the card it is drawn in', () => {
  const ok = SECS.filter(s => s !== 'today' && s !== 'log');
  assert.equal(MARKET_PARTS.length, 55, 'the 46 groups of the spec, Fire (SPEC-173), Sky and time (SPEC-156), Sterrow and the Long Glass (SPEC-160), the Sky book (SPEC-159), Night creatures (SPEC-162), Hero size (SPEC-165), Lock-on (SPEC-168), Roads (SPEC-150) and Collection books (SPEC-171) (a new group adds a section here and in OWNER_PART_SEC)');
  for (const [part, name] of MARKET_PARTS) {
    assert.ok(ok.includes(OWNER_PART_SEC[part]), `the group "${name}" (${part}) has no section: add it to OWNER_PART_SEC`);
    assert.ok(!/owner only/i.test(name), name);
  }
  for (const k of Object.keys(OWNER_PART_SEC)) assert.ok(MARKET_PARTS.some(p => p[0] === k), k + ' is not a group');
  const S = sections(), secOfId = id => { const i = owner.indexOf(`id="${id}"`); let best = null; for (const s of SECS) { const j = owner.indexOf(`data-osec="${s}"`); if (j >= 0 && j < i) best = s; } return best; };
  for (const [part, box] of Object.entries(MARKET_ELSEWHERE)) assert.equal(secOfId(box), OWNER_PART_SEC[part], part + ' is drawn in ' + box);
  for (const s of ok) if (s !== 'gems') assert.ok(S[s].some(k => k.attrs.includes(`id="mparts_${s}"`)), s + ' has its box for setting groups');
  // the spec's table, groups
  const table = { safety: 'grownup signin portal worlds', money: 'purchases engine signup products supporter', gems: 'vendors missions dyes blacksmith alchemist tailor boatmaker castle selling badges moonshop',
    tuning: 'trees heroes quests dungeons puzzles points firstdive jump run ctl catapult fire towns staff map sky aircrew skydo wanderers glow road', content: 'lives chats learning mirelo story', site: 'rate help' };
  for (const [s, parts] of Object.entries(table)) for (const p of parts.split(' ')) assert.equal(OWNER_PART_SEC[p], s, p);
  // a group added later with no section shows under Game tuning, labelled "No section yet"
  assert.match(block, /const ownerSecOf = part => OWNER_PART_SEC\[part\] \|\| 'tuning';/);
  assert.match(code, /\$\{OWNER_PART_SEC\[part\] \? '' : ' <span class="onot">No section yet<\/span>'\}/);
});

test('part E: no title says "(owner only)"; a note under the menu says it once; Insights tiles are rounded cards, 6 a row and 2 on a phone', () => {
  assert.ok(!/owner only\)/i.test(owner), 'no "(owner only)" in the owner page');
  assert.match(owner, /<div class="muted onote">Everything on this tab is for the owner's account only\.<\/div>/);
  assert.match(code, /<div class="grid instiles" id="insKinds" style="margin:8px 0">\$\{order\.map\(k => `<button class="secondary instile" data-inskind/);
  assert.match(css, /\.portal \.instiles\{grid-template-columns:repeat\(6,minmax\(0,1fr\)\)!important\}/);
  assert.match(css, /\.portal \.instiles button\.instile\{border-radius:12px;/);
  assert.match(css, /@media \(max-width:760px\)\{[\s\S]*?\.portal \.instiles\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important\}/);
});

test('part E: a section loads its cards\' data the first time it opens, once; Today only what its tiles read', () => {
  const loads = new Function('return ' + block.slice(block.indexOf('const OWNER_LOADS = ') + 20, block.indexOf('};', block.indexOf('const OWNER_LOADS = ')) + 1))();
  assert.deepEqual(Object.keys(loads), SECS);
  assert.deepEqual(loads.today, ['market', 'events', 'reports', 'refunds', 'lang', 'help', 'engine', 'emails']);
  for (const k of new Set(Object.values(loads).flat())) assert.match(block, new RegExp(`\\n  ${k}: \\(\\) => `), k + ' has a loader');
  assert.match(block, /if \(!ownerRuns\.has\(k\)\) ownerRuns\.set\(k,/, 'each loader runs once a page load');
  // the owner's start no longer loads every card: only the parents' parts and the quiz report
  const load = code.slice(code.indexOf('async function load() {'), code.indexOf('async function loadOwnerEvents()'));
  assert.ok(!/if \(session\.user\.email === OWNER_EMAIL\) load/.test(load), 'no owner loader at start');
  assert.match(load, /if \(portalIsOwner\) \{ loadQuizReport\(\)[^\n]*return; \}/);
});

test('part D: groups start closed with N numbers, N changed and Not saved; typed values are kept; one save listener for every group', () => {
  assert.match(code, /`<details class="ogrp" data-ogroup="\$\{part\}"\$\{marketOpen\.has\(part\) \? ' open' : ''\}>/);
  const G = new Function('MARKET', 'marketNow', 'marketTyped', block.slice(block.indexOf('function groupMeta(part)'), block.indexOf('function groupMetaShow')) + '\nreturn groupMeta;');
  const M = [['a', 'p', 5, 0, 10, false, 'A'], ['b', 'p', 1, 0, 10, false, 'B'], ['c', 'q', 1, 0, 10, false, 'C']];
  assert.equal(G(M, {}, {})('p'), '2 numbers');
  assert.equal(G(M, { a: 6 }, {})('p'), '2 numbers <span class="ochg">1 changed</span>');
  assert.equal(G(M, {}, { b: '3' })('p'), '2 numbers <span class="onot">Not saved</span>');
  assert.equal(G(M, {}, { b: '1' })('p'), '2 numbers', 'typed back to the saved value: nothing unsaved');
  assert.equal(G(M, {}, {})('q'), '1 number');
  assert.match(code, /\$\('partOwner'\)\.addEventListener\('click', marketClick\);/);
  assert.ok(!/\$\('(marketParts|rateParts|treesParts)'\)\.addEventListener\('click', marketClick\)/.test(code), 'no second listener (a save would run twice)');
  assert.match(code, /const untype = \(\) => \{ for \(const r of MARKET\.filter\(x => x\[1\] === part\)\) delete marketTyped\[r\[0\]\];/);
});

test('part D: pins are the owner\'s own key owner_pins (migration 0075), owner only like the whole table, with a rollback', () => {
  const sql = read('docs/migrations/0075_owner_pins.sql'), back = read('docs/migrations/0075_owner_pins_rollback.sql'), before = read('docs/migrations/0063_plan_changes.sql');
  const keys = s => [...s.slice(s.lastIndexOf('owner_text_settings_key_check\n')).matchAll(/'([a-z_]+)'/g)].map(m => m[1]);
  const old = keys(before).filter(k => !['plan_grace_days'].includes(k)).slice(0, 10);
  assert.deepEqual(keys(sql).slice(0, 11), [...old, 'owner_pins'], 'every earlier key is kept');
  assert.ok(!/grant |policy|security definer|disable row level/i.test(sql), 'no new access: the table stays owner only (0014)');
  assert.match(sql, /value ~ '\^\(\[gc\]:\[A-Za-z0-9_\]\{1,40\}\(,\[gc\]:\[A-Za-z0-9_\]\{1,40\}\)\*\)\?\$'/);
  assert.match(sql, /insert into public\.owner_text_settings \(key, value\) values \('owner_pins', ''\) on conflict \(key\) do nothing;/);
  assert.match(back, /delete from public\.owner_text_settings where key = 'owner_pins';/);
  assert.ok(!keys(back).includes('owner_pins'));
  const policies = read('docs/migrations/0014_teacher_interest.sql');
  assert.match(policies, /create policy "owner reads text settings" on public\.owner_text_settings\s+for select to authenticated using \(\(auth\.jwt\(\) ->> 'email'\) = 'yammay@gmail\.com'\);/, 'a grown-up who is not the owner reads no row');
  assert.match(read('docs/migrations/README.md'), /0075_owner_pins\.sql/);
  assert.match(block, /const pinOk = id => \/\^\[gc\]:\[A-Za-z0-9_\]\{1,40\}\$\/\.test\(id\);/);
  assert.match(block, /if \(value\.length > 300\)/);
});

test('part C: one search over card titles, group names, setting labels and keys, word by word, any case', () => {
  const F = new Function(block.slice(block.indexOf('const findWords'), block.indexOf('function ownerFindRun')) + '\nreturn { findWords, findHit };')();
  const q = t => F.findWords(t);
  assert.ok(F.findHit(q('stamina'), 'Running and stamina'));
  assert.ok(F.findHit(q('STAM'), 'Stamina (seconds): how long a full ring lasts while running run_stamina_s'));
  assert.ok(F.findHit(q('smith_base'), 'Upgrade base (gems for +1) smith_base'));
  assert.ok(F.findHit(q('smith base'), 'Upgrade base (gems for +1) smith_base'));
  assert.ok(!F.findHit(q('mina'), 'Running and stamina'), 'a word matches from its start');
  assert.ok(!F.findHit(q('stamina dragons'), 'Running and stamina'), 'every word must match');
  assert.match(block, /out\.push\(\['k:' \+ r\[0\], r\[6\], name \+ ' · ' \+ ownerSecName\(groupSec\(part\)\)/, 'results say their section');
  assert.match(block, /`\$\{shown\} group\$\{shown === 1 \? '' : 's'\} match` \+/);
  assert.match(block, /el\.classList\.add\('ohit'\); setTimeout\(\(\) => el\.classList\.remove\('ohit'\), 2000\)/, 'the row is lit for 2 seconds');
});

test('the look of mockups 1 and 2: a dark side menu down the left, section search with All / Changed from start / Pinned, groups as boxes', () => {
  assert.match(css, /\.onav\{position:fixed;left:0;top:0;bottom:0;width:240px;[^}]*background:#17202e/);
  assert.match(css, /\.portal:has\(#partOwner:not\(\.hide\)\) \.pwrap\{[^}]*margin:0 0 0 240px/);
  assert.match(block, /\[\['all', 'All'\], \['changed', 'Changed from start'\], \['pinned', 'Pinned'\]\]/);
  assert.match(block, /Other groups \(closed\)/);
  assert.match(block, /\.\.\. \$\{rest\} more in this group/);
  assert.match(code, /<span class="ogbtns"><button class="secondary" data-mreset="\$\{part\}">Back to starting values<\/button><button data-msave="\$\{part\}">Save<\/button><\/span>/);
  assert.match(owner, /<b class="onavhead">Owner admin<\/b>/);
});

test('part B: Today\'s tiles, calm words, a count in the menu', () => {
  // mockup 1's tiles, in its order, each with "Open in <section>"
  for (const t of ['Player reports waiting', 'Refund requests waiting', "Lines waiting for a person\\'s approval", 'New errors since yesterday', 'Active players this week', 'AI talks spend this month / cap', 'Translation spend this month / limit', 'Parent emails', 'Help centre messages'])
    assert.ok(block.includes(`'${t}'`), t);
  assert.match(block, /<span class="ogo">Open in \$\{esc\(ownerSecName\(sec\)\)\}<\/span>/);
  assert.match(block, />Waiting for numbers</);
  assert.ok(!/Not available|error/i.test(block.slice(block.indexOf('function todayShow'), block.indexOf('async function loadHelpCounts'))), 'never error words on a tile');
  for (const k of ['reports', 'refunds', 'lang', 'ai', 'tr', 'emails', 'active']) assert.match(code, new RegExp(`todaySet\\('${k}'`), k + ' feeds its tile');
  assert.match(code, /todaySet\('errors'/); assert.match(block, /todaySet\('help'/);
  assert.match(block, /marketLogRows\.slice\(0, 5\)\.map\(ownerLogLine\)/, 'the 5 newest changes, with Undo');
  assert.match(block, /data-undo="\$\{r\.id\}">Undo<\/button>/);
});

test('addresses: #owner/<section> opens it; #owner alone opens the last section used on this device', () => {
  assert.match(code, /if \(\/\^owner\\\/\/\.test\(id\)\) \{ osec = id\.slice\(6\); id = 'owner'; \}/);
  assert.match(block, /try \{ sec = localStorage\.getItem\('drenerics\.ownerSec'\); \} catch \(e\) \{\}/);
  assert.match(block, /if \(!OWNER_SECS\.some\(s => s\[0\] === sec\)\) sec = 'today';/);
  assert.match(block, /addEventListener\('hashchange'/);
});

test('CLAUDE.md keeps the rule', () => {
  const md = read('CLAUDE.md');
  assert.match(md, /## The owner tab \(SPEC-154\)/);
  assert.match(md, /every new owner card and every new `MARKET_PARTS` group names its section/);
});

// In a browser, with the stand-in database of the portal pictures (no real account): the owner tab on a computer and a phone
const require = createRequire(import.meta.url);
let chromium = null; try { ({ chromium } = require('playwright')); } catch (e) {}
const CHROME = process.env.CHROME_PATH || '';
test('done when 1, 2, 5, 6, 8 and 12 (browser): Today first, every address opens, search opens the row, typed values stay, no sideways scroll on a phone', { skip: !chromium || !CHROME ? 'needs Chromium (CHROME_PATH)' : false }, async () => {
  const { openPortal } = await import(pathToFileURL(path.join(root, 'scripts/portal-shots.mjs')).href);
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    for (const width of [1366, 412]) {
      const page = await openPortal(browser, { width, url: '/parents#owner', data: { rpc: { trade_is_owner: true } } });
      const errs = []; page.on('pageerror', e => errs.push(e.message));
      await page.waitForFunction(() => document.querySelector('#todayTiles .otile'), null, { timeout: 15000 });
      assert.equal(await page.evaluate(() => location.hash), '#owner/today', width + ': Today the first time');
      const vis = () => page.evaluate(() => [...document.querySelectorAll('#partOwner .osec')].filter(s => !s.classList.contains('hide')).map(s => s.dataset.osec).join());
      for (const s of SECS) {
        await page.evaluate(s => { location.hash = '#owner/' + s; }, s);
        await page.waitForFunction(s => location.hash === '#owner/' + s && !document.querySelector(`.osec[data-osec="${s}"]`).classList.contains('hide'), s);
        assert.equal(await vis(), s);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), width + ' ' + s + ': no sideways scroll');
      }
      assert.equal(await page.evaluate(() => localStorage.getItem('drenerics.ownerSec')), 'log', 'the last section is kept on the device');
      // search from Today: "stamina" lists Running and stamina under Game tuning; choosing a row opens it, lit
      await page.evaluate(() => { location.hash = '#owner/today'; });
      await page.fill('#ownerFind', 'stamina');
      const hits = await page.evaluate(() => [...document.querySelectorAll('#ownerFindOut button')].map(b => b.textContent));
      assert.ok(hits.some(h => h.startsWith('Running and stamina') && h.includes('Game tuning')), hits.join(' | '));
      await page.click('#ownerFindOut button[data-ogo="k:run_stamina_s"]');
      await page.waitForFunction(() => document.querySelector('[data-mkrow="run_stamina_s"]').classList.contains('ohit'));
      assert.equal(await vis(), 'tuning');
      assert.ok(await page.evaluate(() => document.querySelector('details[data-ogroup="run"]').open));
      await page.fill('#ownerFind', 'smith_base');
      assert.ok((await page.evaluate(() => document.getElementById('ownerFindOut').textContent)).includes('Blacksmith · Gems economy · smith_base'));
      await page.fill('#ownerFind', '');
      // groups closed when a section opens; a typed value survives a move to another section
      await page.evaluate(() => { location.hash = '#owner/gems'; });
      await page.waitForFunction(() => !document.querySelector('.osec[data-osec="gems"]').classList.contains('hide'));
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.osec[data-osec="gems"] details[data-ogroup]')].filter(d => d.open).length), 0);
      await page.evaluate(() => { const d = document.querySelector('details[data-ogroup="blacksmith"]'); d.open = true; const i = d.querySelector('[data-mk="smith_base"]'); i.value = '77'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      assert.match(await page.evaluate(() => document.getElementById('gmeta_blacksmith').textContent), /Not saved/);
      await page.evaluate(() => { location.hash = '#owner/money'; }); await page.evaluate(() => { location.hash = '#owner/gems'; });
      assert.equal(await page.evaluate(() => document.querySelector('[data-mk="smith_base"]').value), '77');
      // a click inside a short card (its email box) leaves it open; a long card's Open button still opens and closes it (bug of 13 Dec 2026)
      await page.evaluate(() => { location.hash = '#owner/safety'; });
      await page.waitForFunction(() => !document.querySelector('.osec[data-osec="safety"]').classList.contains('hide'));
      await page.click('#reviewOwnerEmail');
      assert.equal(await page.evaluate(() => document.getElementById('reviewCard').classList.contains('oclosed')), false, 'a click inside a card does not close it');
      assert.equal(await page.evaluate(() => document.querySelectorAll('#partOwner .card[data-ofold]').length), 0, 'no card carries the Open button mark');
      // the phone's drop-down
      if (width < 760) assert.ok(await page.evaluate(() => getComputedStyle(document.getElementById('ownerSecPick')).display !== 'none' && getComputedStyle(document.getElementById('ownerSecList')).display === 'none'));
      assert.deepEqual(errs, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
