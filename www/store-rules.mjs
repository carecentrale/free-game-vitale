// ---- Drenerics Official Store: the rules (SPEC-029) ----
// Words, cards and "My packages" for /store/ (www/store.mjs). No network, no page: scripts/tests/official-store.test.mjs runs them.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const STORE_TEXT = {
  renews: 'Renews every month. Cancel any time.', once: 'One payment. Does not renew.',
  perMonth: ' a month', noPrice: 'Price shown after you sign in.',
  buy: 'Buy', signIn: 'Sign in to buy', have: 'You already have this',
  closed: 'Buying on the website is not open yet. Grown-ups can buy in the Android app now: Settings, For grown-ups, Account, Support the game.',
  buyingFor: 'Buying for', notYou: 'Not you? Sign out on the parent portal.',
  noAccount: 'No parent account yet? Making one is free: start on the parents page.',
  thanks: 'Thank you! Your package is active as soon as Stripe confirms the payment, usually within a minute.',
  failed: "The payment didn't go through. Nothing was charged.",
  order: 'Order number', none: 'No packages yet.', until: 'until', ends: 'ends',
  byCard: 'Bought here by card.', play: 'Bought on Google Play. Manage it in the Google Play app.', gift: 'A gift from us. Thank you.',
  manage: 'Manage or cancel', manageFail: "Stripe's page did not open. Please try again.",
  states: { active: 'Active', canceled: 'Cancelled: stays active until the end of the paid month', cancelled: 'Cancelled: stays active until the end of the paid month', grace: 'Payment problem: Stripe is trying again', on_hold: 'On hold: payment problem', paused: 'Paused', ended: 'Ended', expired: 'Ended', refunded: 'Refunded' },
};
// SPEC-138 (EPIC-18): the plans table's row "Tutoring with Mirelo (AI)". The numbers are the owner's prod_<product>_talks
// (a monthly plan's talks a day, Lifetime's talks once), never typed in a page. Free: Mirelo's built-in lessons.
export const TUTOR_KEYS = ['prod_supporter_monthly_talks', 'prod_family_monthly_talks', 'prod_supporter_lifetime_talks'];
export function planTutorLine(plan, nums) {
  const head = 'Tutoring with Mirelo (AI): ';
  if (!plan.product) return head + 'built-in lessons';
  const n = Math.max(0, Math.round(Number((nums || {})['prod_' + plan.product + '_talks']) || 0));
  if (!n) return head + 'built-in lessons';
  if (plan.per === 'month') return head + (n === 1 ? '1 talk a day' : n + ' talks a day');
  return head + n.toLocaleString('en-US') + ' talks';
}
// The plans with their tutoring line added once (the list is portal.json's plans)
export function plansWithTutor(list, nums) {
  return (list || []).map(p => ({ ...p, gives: [...(p.gives || []).filter(g => !/^Tutoring with Mirelo/.test(g)), planTutorLine(p, nums)] }));
}
// Pictures of the packages (from assets/store/, SPEC-083): the chest with the moon for monthly plans, with the star for Lifetime
export const STORE_PICS = { month: '/store/monthly.svg', once: '/store/lifetime.svg' };

export function storeFromApp(search, keep) {
  try { if (/[?&]app=1\b/.test(search || '')) keep.setItem('drenerics.fromApp', '1'); return keep.getItem('drenerics.fromApp') === '1'; } catch (e) { return false; }
}
export function storeCountry(langs) {
  for (const l of langs || []) { const m = /-([A-Z]{2})$/i.exec(l || ''); if (m) return m[1].toUpperCase(); }
  return 'CA';
}
export function storeMoney(cents, cur, lang) {
  try { return new Intl.NumberFormat(lang || 'en-CA', { style: 'currency', currency: cur }).format(cents / 100); } catch (e) { return cur + ' ' + (cents / 100).toFixed(2); }
}
// Which plans the family already has: one monthly plan at a time from either source, Lifetime once
export function storeHave(plan, sup, subs) {
  if (!plan.product) return false;
  const live = (subs || []).filter(s => s.state !== 'ended' && s.state !== 'expired' && s.benefits !== false);
  if (plan.per === 'month') return live.some(s => /_monthly$/.test(s.product)) || !!(sup && sup.kind === 'monthly');
  return !!(sup && sup.kind === 'lifetime');
}
// One card per plan with a product (Free is the game itself)
export function storeCard(plan, price, opts) {
  const T = STORE_TEXT, pic = STORE_PICS[plan.per] || '';
  const cost = price ? esc(storeMoney(price.cents, price.currency, opts.lang)) + (plan.per === 'month' ? T.perMonth : '') : esc(T.noPrice);
  let btn = '';
  if (opts.have) btn = `<button class="btn" disabled>${esc(T.have)}</button>`;
  else if (!opts.open) btn = '';
  else if (!opts.signedIn) btn = `<a class="btn btn-line" data-store-buy="${esc(plan.id)}" href="/parents?buy=${encodeURIComponent(plan.id)}">${esc(T.signIn)}</a>`;
  else btn = `<a class="btn btn-play" data-store-buy="${esc(plan.id)}" href="/parents?buy=${encodeURIComponent(plan.id)}">${esc(T.buy)}</a>`;
  return `<div class="card storecard${plan.recommended ? ' rec' : ''}" data-plan="${esc(plan.id)}">` +
    (pic ? `<img src="${pic}" alt="" width="72" height="72">` : '') +
    `<h3>${esc(plan.name)}</h3><p class="price"><b>${cost}</b></p>` +
    `<ul>${plan.gives.map(g => `<li>${esc(g)}</li>`).join('')}</ul>` +
    `<p class="muted">${esc(plan.per === 'month' ? T.renews : T.once)}</p>${btn}</div>`;
}
// My packages: what the account has, from the website or the Android app, with end dates and order numbers
export function storeMine(plans, sup, subs, buys, lang) {
  const T = STORE_TEXT, name = id => ((plans.find(p => p.product === id)) || { name: id }).name;
  const day = d => d ? new Date(d).toLocaleDateString(lang || 'en-CA') : '';
  const rows = [];
  for (const s of subs || []) {
    const b = (buys || []).find(x => x.product_id === s.product && x.state !== 'refunded');
    const card = (b && b.source === 'stripe') || (sup && sup.product === s.product && sup.source === 'stripe');
    rows.push(`<li><b>${esc(name(s.product))}</b>: ${esc(T.states[s.state] || s.state)}${s.until ? ` (${esc(s.state === 'active' ? T.until : T.ends)} ${esc(day(s.until))})` : ''}. ` +
      `${esc(card ? T.byCard : T.play)}${b && b.order_id ? ` ${esc(T.order)}: ${esc(b.order_id)}.` : ''}` +
      (card && s.state !== 'ended' && s.state !== 'expired' ? ` <button class="btn btn-line" data-store="manage">${esc(T.manage)}</button>` : '') + '</li>');
  }
  if (sup && sup.kind === 'lifetime') {
    const b = (buys || []).find(x => x.product_id === 'supporter_lifetime' && x.state !== 'refunded');
    rows.push(`<li><b>${esc(name('supporter_lifetime'))}</b>: ${esc(T.states.active)}. ${esc(sup.source === 'stripe' ? T.byCard : T.play)}${b && b.order_id ? ` ${esc(T.order)}: ${esc(b.order_id)}.` : ''}</li>`);
  } else if (sup && sup.kind && !(subs || []).length) rows.push(`<li><b>${esc(name('supporter_monthly'))}</b>: ${esc(T.gift)}${sup.until ? ` (${esc(T.until)} ${esc(day(sup.until))})` : ''}</li>`);
  return rows.length ? `<ul class="storemine">${rows.join('')}</ul>` : `<p class="muted">${esc(T.none)}</p>`;
}

// ---- end of the store rules ----
