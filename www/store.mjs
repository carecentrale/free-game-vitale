// ---- Drenerics Official Store (SPEC-029, built on SPEC-100's card payments) ----
// The store page at /store/. Anyone can look; a grown-up signed in with their parent account buys. Nothing here takes
// a payment: Buy opens the parent portal's own pay step (/parents?buy=<plan>), which asks for the money level (a new
// sign-in, SPEC-079) and the grown-up's limit, then Stripe's page. Plans and words come from /data/portal.json (plans),
// prices are Google Play's for the visitor's country (product_prices, read by everyone; nothing is guessed). The page
// reads only the signed-in grown-up's own rows (engine_mine, supporter_mine, purchases). Records: store_page only, with
// game words and the kind of device. Nothing in the game or in a page opened from the Android app leads here
// (Google Play's payments rule): a visit that started in the app hides every Store link (drenerics.fromApp).
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { STORE_TEXT, storeFromApp, storeCountry, storeHave, storeCard, storeMine, TUTOR_KEYS, plansWithTutor } from '/store-rules.mjs';

const SUPABASE_URL = 'https://rsrmuruskjtnxqmzvmnl.supabase.co';
const SUPABASE_KEY = 'sb_publishable_htNBh34wAtN_LnqK3Nv6_A_OYT-v_MU';
const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true } });
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- The page ----
const device = () => { const m = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent); return !m ? 'computer' : Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'phone'; };
function storeRec(what) { try { sb.from('game_events').insert({ kind: 'store_page', version: 'web', detail: `${what} ${device()}` }).then(() => {}, () => {}); } catch (e) {} }
let shown = null;   // the last answers, kept so a refused or failed call never blanks the page

async function storeStart() {
  if (!$('storeCards')) return;
  if (storeFromApp(location.search, sessionStorage)) { document.querySelectorAll('a[href="/store/"]').forEach(a => (a.closest('li') || a).remove()); }
  const q = new URLSearchParams(location.search), paid = q.get('paid');
  if (paid === '1' || paid === '0') { history.replaceState(null, '', '/store/'); const m = $('storeMsg'); m.textContent = paid === '1' ? STORE_TEXT.thanks : STORE_TEXT.failed; m.classList.remove('hide'); storeRec(paid === '1' ? 'paid' : 'back'); }
  else storeRec('seen');
  const lang = navigator.language || 'en-CA', country = storeCountry(navigator.languages || [navigator.language]);
  const [plansR, pricesR, setR, sessR] = await Promise.all([
    fetch('/data/portal.json', { cache: 'no-cache' }).then(r => r.json()).catch(() => null),
    sb.from('product_prices').select('product_id,country,currency,cents').eq('country', country),
    sb.from('market_settings').select('key,value').in('key', ['buy_live', 'web_pay', ...TUTOR_KEYS]),
    sb.auth.getSession(),
  ].map(p => Promise.resolve(p).catch(() => ({}))));
  const prices = (pricesR && pricesR.data) || [];
  const set = Object.fromEntries(((setR && setR.data) || []).map(r => [r.key, Number(r.value)]));
  const plans = plansWithTutor(((plansR && plansR.plans && plansR.plans.list) || []).filter(p => p.product), set);   // SPEC-138: the tutoring row
  const open = set.buy_live === 1 && set.web_pay === 1;
  const session = sessR && sessR.data && sessR.data.session;
  let sup = null, subs = [], buys = [];
  if (session) {
    const [a, b, c] = await Promise.all([sb.rpc('supporter_mine'), sb.rpc('engine_mine'), sb.from('purchases').select('order_id,product_id,state,source,paid_at').order('created_at', { ascending: false }).limit(50)].map(p => Promise.resolve(p).catch(() => ({}))));
    sup = (a && a.data) || null; subs = (b && b.data && b.data.subs) || []; buys = (c && c.data) || [];
    const who = $('storeWho');
    who.innerHTML = `${esc(STORE_TEXT.buyingFor)}: <b>${esc(session.user.email || '')}</b><div class="muted">${esc(STORE_TEXT.notYou)} <a href="/parents">Parent portal</a></div>`;
    who.classList.remove('hide');
  } else if (open) { const who = $('storeWho'); who.innerHTML = `<span class="muted">${esc(STORE_TEXT.noAccount)}</span> <a href="/parents">Parents page</a>`; who.classList.remove('hide'); }
  shown = { plans, prices, open, session: !!session, sup, subs, buys, lang };
  $('storeCards').innerHTML = plans.map(p => storeCard(p, prices.find(r => r.product_id === p.product), { lang, open, signedIn: !!session, have: session && storeHave(p, sup, subs) })).join('') || '<p class="muted">The plans could not be loaded. Please try again.</p>';
  $('storeOpen').textContent = open ? '' : STORE_TEXT.closed;
  if (session) { $('storeMineBody').innerHTML = storeMine(plans, sup, subs, buys, lang); $('storeMine').classList.remove('hide'); }
}
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('[data-store-buy]');
  if (b) { try { sessionStorage.setItem('drenerics.payFrom', 'store'); } catch (er) {} storeRec('buy ' + b.dataset.storeBuy); return; }
  const m = e.target.closest && e.target.closest('[data-store="manage"]');
  if (!m) return;
  e.preventDefault(); m.disabled = true; storeRec('manage');
  const { data: { session } } = await sb.auth.getSession();
  const r = session ? await fetch(SUPABASE_URL + '/functions/v1/purchase-engine', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + session.access_token }, body: '{"action":"billing"}' }).then(x => x.json()).catch(() => null) : null;
  if (r && r.url) location.href = r.url; else { m.disabled = false; const msg = $('storeMsg'); msg.textContent = STORE_TEXT.manageFail; msg.classList.remove('hide'); }
});
// Changes in Stripe (a refund, a cancel) show within a minute: the list is read again every 60 seconds while the page is open
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  storeStart().catch(() => {});
  setInterval(() => { if (document.visibilityState === 'visible' && shown && shown.session) storeStart().catch(() => {}); }, 60e3);
}
// ---- end of the Drenerics Official Store ----
