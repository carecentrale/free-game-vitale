// The portal tour (0.6.209, SPEC-100 part H). Run:  node --test scripts/tests/portal-tour.test.mjs
// The browser part needs Chrome:  CHROME_PATH=/usr/bin/google-chrome node --test scripts/tests/portal-tour.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const code = read('www/parents.mjs'), page = read('www/admin.html'), list = JSON.parse(read('www/data/portal.json'));
const block = code.slice(code.indexOf('// ---- The portal tour (0.6.209, SPEC-100 part H) ----'), code.indexOf('// ---- end of the portal tour ----'));

test('H: six stops in the order of the parts, words in the list, no library, never a setting changed', () => {
  assert.ok(block.length > 2000);
  assert.deepEqual(list.tour.stops.map(s => s.part), ['home', 'activity', 'limits', 'learning', 'account', 'membership', 'support']);
  assert.deepEqual(list.tour.stops.map(s => s.part), list.parts.map(p => p.id));
  assert.match(list.tour.stops[2].line, /^Limits and safety\. Review these first/);
  assert.ok(!/upsert|\.insert\(|\.update\(|\.rpc\(/.test(block), 'the tour writes nothing but its record');
  assert.match(block, /Skip the tour/); assert.match(block, /\$\{tourAt \+ 1\} of \$\{n\}/);
  assert.match(block, /href="\/how-to-play\.html"/); assert.match(block, /href="\/help\/"/);
  assert.ok(!/<script|import\(/.test(block));
  // started from step 7 and from Account
  assert.match(code, /if \(a === 'tour'\) tourStart\('signup'\);/);
  assert.match(code, /<button data-fn="tour">Start the tour<\/button>/);
  assert.match(page, /<button class="secondary" id="tourAgain">Take the tour again<\/button>/);
  // the owner's switches for each stop, in the game and the admin page
  for (const s of list.tour.stops) { assert.ok(code.includes(`['tour_${s.part}', 'signup', 1, 0, 1,`), s.part); assert.ok(read('build/prototype-3d-v7.html').includes(`['tour_${s.part}', 'signup', 1, 0, 1]`), s.part); }
  assert.match(read('docs/EVENTS.md'), /`tour_skip`/);
});

test('in Chrome: Take the tour again walks the seven parts (Membership since SPEC-127) with Back, Next and Skip', { skip: !process.env.CHROME_PATH && 'needs CHROME_PATH' }, async () => {
  const { openPortal } = await import(pathToFileURL(path.join(root, 'scripts/portal-shots.mjs')).href);
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    for (const width of [412, 1366]) {
      const p = await openPortal(browser, { width, signedIn: true, data: { tables: { market_settings: [{ key: 'buy_live', value: 1 }] } } });   // Support shows while offers are on
      await p.waitForFunction(() => !document.getElementById('dash').classList.contains('hide'));
      await p.waitForTimeout(500);
      await p.evaluate(() => document.getElementById('tourAgain').click());
      await p.waitForSelector('.tourcard');
      const seen = [];
      for (let i = 0; i < 7; i++) {
        seen.push(await p.evaluate(() => ({ head: document.getElementById('tourHead').textContent, lit: [...document.querySelectorAll('.tourlit')].map(e => e.dataset.part), part: location.hash })));
        if (i === 1) { await p.click('[data-tour="back"]'); assert.match(await p.textContent('#tourHead'), /1 of 7/); await p.click('[data-tour="next"]'); }
        if (i < 6) await p.click('[data-tour="next"]');
      }
      assert.deepEqual(seen.map(s => s.head.replace(/.*: /, '')), ['1 of 7', '2 of 7', '3 of 7', '4 of 7', '5 of 7', '6 of 7', '7 of 7']);
      assert.deepEqual(seen.map(s => s.part), ['#home', '#activity', '#limits', '#learning', '#account', '#membership', '#support']);
      for (const s of seen) assert.equal(s.lit.length, 2, 'the tab and the part are lit');
      assert.match(await p.textContent('.tourcard'), /How to play/);
      // the card's buttons can be tapped (above the dimmed page)
      const box = await p.evaluate(() => { const r = document.querySelector('[data-tour="next"]').getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return el && el.dataset.tour; });
      assert.equal(box, 'next');
      await p.click('[data-tour="next"]');
      assert.equal(await p.$('.tourcard'), null); assert.equal(await p.$('.tourdim'), null);
      // Skip ends it at once
      await p.evaluate(() => document.getElementById('tourAgain').click()); await p.waitForSelector('.tourcard');
      await p.click('[data-tour="skip"]'); assert.equal(await p.$('.tourcard'), null);
      await p.close();
    }
  } finally { await browser.close(); }
});
