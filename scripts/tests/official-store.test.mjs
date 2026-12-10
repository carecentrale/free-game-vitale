// SPEC-029: the Drenerics Official Store (/store/), built on SPEC-100's card payments (0.6.206).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_PAGES, FOOTER_LINKS, footerHasStore, siteFooter } from '../site-pages.mjs';
import { STORE_TEXT, storeFromApp, storeCountry, storeHave, storeCard, storeMine } from '../../www/store-rules.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const page = read('www/store/index.html'), code = read('www/store.mjs'), rules = read('www/store-rules.mjs');
const game = read('build/prototype-3d-v7.html'), parents = read('www/parents.mjs');
const PLANS = JSON.parse(read('www/data/portal.json')).plans.list;
const guardian = PLANS.find(p => p.id === 'guardian'), lifetime = PLANS.find(p => p.id === 'lifetime');

test('the store page: its own address, the official-store line, the currency line, no sales pressure', () => {
  assert.equal(SITE_PAGES['www/store/index.html'].path, '/store/');
  assert.match(page, /<h1>Drenerics Official Store<\/h1>/);
  assert.match(page, /This is the only official store for Adventurers of Drenerics\. We never sell through other sites or people\./);
  assert.match(page, /Prices are shown in your currency and may include your bank's conversion\./);
  assert.match(page, /href="\/contact\.html">Help with a purchase</);
  const words = (page + rules).replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(words, /limited offer|hurry|countdown|missing out|only today|last chance|Vital|Mirelo says/i);
  assert.ok(fs.existsSync(path.join(root, 'www/store/monthly.svg')) && fs.existsSync(path.join(root, 'www/store/lifetime.svg')));
  assert.match(read('www/sitemap.xml'), /https:\/\/dreneric\.com\/store\//);
});

test('the footer links the store everywhere except the home page and the pages the game opens', () => {
  assert.ok(FOOTER_LINKS.some(([h, t]) => h === '/store/' && t === 'Store'));
  assert.equal(footerHasStore('/'), false);
  assert.equal(footerHasStore('/parents'), false);
  assert.equal(footerHasStore('/help/playing/'), false);
  assert.equal(footerHasStore('/help/buying/'), false);
  assert.equal(footerHasStore('/privacy.html'), true);
  assert.equal(footerHasStore('/store/'), true);
  assert.doesNotMatch(siteFooter('/help/'), /\/store\//);
  assert.doesNotMatch(siteFooter('/help/'), /<script/);
  for (const f of ['www/index.html', 'www/admin.html', 'www/help/playing/index.html', 'www/help/grown-ups/index.html', 'www/help/buying/index.html'])
    assert.doesNotMatch(read(f), /href="\/store\/"/, f + ' must not link to the store');
  for (const f of ['www/privacy.html', 'www/terms.html', 'www/contact.html', 'www/store/index.html'])
    assert.match(read(f), /<a href="\/store\/">Store<\/a>/, f);
});

test('cards: Google Play\'s price for the country, renews or once, Buy only while card payments are open', () => {
  const price = { product_id: 'supporter_monthly', country: 'CA', currency: 'CAD', cents: 499 };
  const c = storeCard(guardian, price, { lang: 'en-CA', open: true, signedIn: true, have: false });
  assert.match(c, /\$4\.99/); assert.match(c, / a month/); assert.match(c, new RegExp(STORE_TEXT.renews));
  assert.match(c, /href="\/parents\?buy=guardian"/);
  assert.match(storeCard(lifetime, { cents: 9999, currency: 'CAD' }, { lang: 'en-CA', open: true, signedIn: true }), new RegExp(STORE_TEXT.once));
  assert.match(storeCard(guardian, price, { open: true, signedIn: false }), new RegExp(STORE_TEXT.signIn));
  assert.doesNotMatch(storeCard(guardian, price, { open: false, signedIn: true }), /buy=/, 'no Buy while web_pay or buy_live is off');
  assert.match(storeCard(guardian, price, { open: true, signedIn: true, have: true }), new RegExp(STORE_TEXT.have));
  assert.match(storeCard(guardian, null, { open: true, signedIn: false }), new RegExp(STORE_TEXT.noPrice), 'no price is guessed');
  assert.equal(storeCountry(['fr-CA']), 'CA'); assert.equal(storeCountry(['en-US']), 'US'); assert.equal(storeCountry(['en']), 'CA');
});

test('one monthly plan at a time, from either source; Lifetime once', () => {
  assert.equal(storeHave(guardian, null, [{ product: 'family_monthly', state: 'active' }]), true);
  assert.equal(storeHave(guardian, { kind: 'monthly' }, []), true);
  assert.equal(storeHave(guardian, null, [{ product: 'supporter_monthly', state: 'ended' }]), false);
  assert.equal(storeHave(lifetime, { kind: 'lifetime' }, []), true);
  assert.equal(storeHave(lifetime, { kind: 'monthly' }, []), false);
});

test('My packages: from the website or Google Play, end dates, order numbers, Manage only for card plans', () => {
  const card = storeMine(PLANS, { kind: 'monthly', product: 'family_monthly', source: 'stripe' }, [{ product: 'family_monthly', state: 'canceled', until: '2027-01-10T00:00:00Z' }],
    [{ order_id: 'pi_ABC123', product_id: 'family_monthly', state: 'paid', source: 'stripe' }], 'en-CA');
  assert.match(card, /Family/); assert.match(card, /stays active until the end of the paid month/); assert.match(card, /pi_ABC123/); assert.match(card, /data-store="manage"/);
  const play = storeMine(PLANS, { kind: 'monthly', product: 'supporter_monthly', source: 'play' }, [{ product: 'supporter_monthly', state: 'active', until: '2027-01-10T00:00:00Z' }],
    [{ order_id: 'GPA.1234', product_id: 'supporter_monthly', state: 'paid', source: 'play' }], 'en-CA');
  assert.match(play, /Bought on Google Play\. Manage it in the Google Play app\./); assert.doesNotMatch(play, /data-store="manage"/);
  assert.match(storeMine(PLANS, { kind: 'lifetime', source: 'stripe' }, [], [], 'en-CA'), /Lifetime/);
  assert.match(storeMine(PLANS, null, [], [], 'en-CA'), new RegExp(STORE_TEXT.none));
});

test('the page reads only the grown-up\'s own rows and never takes a payment itself', () => {
  assert.doesNotMatch(code + rules, /sk_(test|live)|card_number|cardNumber|cvc|STRIPE_SECRET/);
  assert.match(code, /sb\.rpc\('supporter_mine'\)/); assert.match(code, /sb\.rpc\('engine_mine'\)/);
  assert.match(code, /from\('purchases'\)\.select\('order_id,product_id,state,source,paid_at'\)/);
  assert.match(code, /from\('product_prices'\)/);
  assert.match(code, /'\{"action":"billing"\}'/, 'Manage or cancel opens Stripe\'s own page');
  assert.match(code, /kind: 'store_page', version: 'web', detail: `\$\{what\} \$\{device\(\)\}`/, 'records: game words and the kind of device only');
  assert.match(code, /setInterval\([^]*60e3\)/, 'a refund or cancel shows within a minute');
  assert.match(read('docs/EVENTS.md'), /`store_page`/);
});

test('Buy goes through the parent portal\'s own pay step, with Buying for, and comes back to the store', () => {
  assert.match(parents, /const STORE_PLANS = \['guardian', 'family', 'lifetime'\];/);
  assert.match(parents, /storeBuyOpen\(sp\)/);
  assert.match(parents, /await payRender\(\$\('payBox'\), p, 'support'\);\n\}\n\/\/ ---- end of pay by card ----/);
  assert.match(parents, /<p data-buying-for>Buying for: <b>\$\{esc\(buyer\)\}<\/b><\/p>/);
  assert.match(parents, /if \(from === 'store'\) \{ location\.replace\('\/store\/\?paid=' \+ \(ok \? '1' : '0'\)\); return null; \}/);
});

test('Google Play rule: the app never leads to the store or to paying by card', () => {
  const shown = game.replace(/\/\/[^\n]*/g, '');   // lines a player could read (comments left out)
  assert.doesNotMatch(shown, /Official Store|dreneric\.com\/store|['"`]\/store\//, 'the game file never names the website store');
  assert.match(game, /const appSiteUrl = url => /);
  const m = game.match(/const appSiteUrl = (url => [^\n]+);/);
  const appSiteUrl = eval(m[1]);
  assert.equal(appSiteUrl('https://dreneric.com/parents#purchases'), 'https://dreneric.com/parents?app=1#purchases');
  assert.equal(appSiteUrl('https://dreneric.com/help/playing/'), 'https://dreneric.com/help/playing/?app=1');
  assert.match(game, /if \(row && row\.url && appNative\(\)\) return appOpenSite\(row\.url\);/);
  assert.match(game, /location\.assign\(appSiteUrl\(url\)\); else window\.open\(url/);
  // the parents page opened from the app: no card payments and no store for that visit
  assert.match(parents, /PORTAL_CFG\.webPay = FROM_APP \? 0 : m\.web_pay \|\| 0;/);
  assert.match(parents, /if \(r\.key === 'web_pay'\) PORTAL_CFG\.webPay = FROM_APP \? 0 : Number\(r\.value\);/);
  assert.match(parents, /\(FROM_APP \? '' : `<div class="card"><b>Drenerics Official Store<\/b>/);
  const keep = { v: {}, setItem(k, v) { this.v[k] = v; }, getItem(k) { return this.v[k] || null; } };
  assert.equal(storeFromApp('', keep), false); assert.equal(storeFromApp('?app=1', keep), true); assert.equal(storeFromApp('', keep), true, 'kept for the visit');
  // a card-paid plan in the game: no Google Play manage button, and words that never name the website
  assert.match(game, /card: 'Paid by card\. Manage or cancel it where it was bought\.',/);
  assert.match(game, /\(NP && !card && x\.state !== 'ended' \?/);
  // the store's files are left out of the Android app's copy of the website
  const pkg = read('package.json');
  for (const f of ["public/store'", "public/store.mjs'", "public/store-rules.mjs'"]) assert.ok(pkg.includes(f), 'package.json removes ' + f);
});
