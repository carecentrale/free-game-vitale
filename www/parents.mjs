// The parent portal and the parents page (www/admin.html at /parents). Moved out of the page in SPEC-084, so the page a
// visitor receives holds only what a visitor may see. The owner's cards are in www/owner-admin.html.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { googleSignIn } from '/google-signin.mjs';   // Google's own button: Google names dreneric.com, not the database's address (13 Dec 2026)
import { glanceNumbers, glanceHtml } from '/glance.mjs';
import { TUTOR_KEYS, plansWithTutor } from '/store-rules.mjs';   // SPEC-138: the plans' tutoring row   // SPEC-098: Your child at a glance, the same card as the game and the parents page

const SUPABASE_URL = 'https://rsrmuruskjtnxqmzvmnl.supabase.co';
const SUPABASE_KEY = 'sb_publishable_htNBh34wAtN_LnqK3Nv6_A_OYT-v_MU';
let payPend = null, payResult = null;   // SPEC-100 E: the pay step's sign-in, and the answer of Stripe's page (block "Pay by card")
const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true } });
// ---- The Official Store's links (SPEC-029) ----
// A visit that started in the Android app (the game opens /parents?app=1) never shows the store or paying by card: Google
// Play forbids leading from the app to another way to pay. Kept for the tab's visit (sessionStorage), like the footer's rule.
const FROM_APP = (() => { try { if (/[?&]app=1\b/.test(location.search)) sessionStorage.setItem('drenerics.fromApp', '1'); return sessionStorage.getItem('drenerics.fromApp') === '1'; } catch (e) { return false; } })();
// Buy in the store opens /parents?buy=<plan>: kept for 30 minutes through a sign-in, then the Support part opens that plan's pay step
const STORE_PLANS = ['guardian', 'family', 'lifetime'];
{ const b = new URLSearchParams(location.search).get('buy'); if (b && STORE_PLANS.includes(b) && !FROM_APP) { try { sessionStorage.setItem('drenerics.storeBuy', JSON.stringify({ plan: b, at: Date.now() })); } catch (e) {} } }
function storeBuyTake() {
  let m = null; try { m = JSON.parse(sessionStorage.getItem('drenerics.storeBuy') || 'null'); sessionStorage.removeItem('drenerics.storeBuy'); } catch (e) {}
  return m && STORE_PLANS.includes(m.plan) && Date.now() - m.at < 30 * 60e3 ? m.plan : null;
}
// ---- end of the Official Store's links ----

// SPEC-084: the owner's address is not in the page either. The database's own owner rule (trade_is_owner, migration 0027)
// answers whether the signed-in account is the owner's; only then is OWNER_EMAIL set, to that account's address.
let OWNER_EMAIL = '\u0000';
// SPEC-084: the owner's cards are not in the page. For the owner's account they are loaded into Owner admin before anything
// else runs; for everyone else, $ hands the owner code a spare element that is never shown, so the page works the same.
const SPARE = new Map();
const $ = id => document.getElementById(id) || SPARE.get(id) || SPARE.set(id, document.createElement('div')).get(id);
async function ownerCheck() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return false;
  try { const { data } = await sb.rpc('trade_is_owner'); if (data === true) { OWNER_EMAIL = session.user.email; return true; } } catch (e) {}
  return false;
}
{
  if (await ownerCheck()) {
    try { const t = await (await fetch('/owner-admin.html', { cache: 'no-cache' })).text(); document.getElementById('partOwner').insertAdjacentHTML('beforeend', t); document.getElementById('partOwner').dataset.loaded = '1'; } catch (e) {}
  }
}

// ---- The page's own yes/no box (0.6.181, Nick's report of 6 Dec 2026) ----
// Never the browser's alert(), confirm() or prompt(): they show the site's address and the browser's own look, not the portal's.
// askBox(words, yes, no) answers true for yes; no = null shows one button only. Tapping outside, the X or Escape answers no.
function askBox(text, yes = 'Yes', no = 'Cancel') {
  return new Promise(done => {
    const bg = document.createElement('div');
    bg.id = 'askBox';
    bg.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:1000;padding:16px;box-sizing:border-box';
    bg.innerHTML = '<div class="card" role="dialog" aria-modal="true" style="position:relative;max-width:440px;width:100%;margin:0;text-align:left">' +
      '<button type="button" data-ask="no" aria-label="Close" class="secondary" style="position:absolute;top:8px;right:8px;width:40px;height:40px;padding:0;border-radius:50%">&#10005;</button>' +
      '<div class="askText" style="margin:6px 44px 16px 0;line-height:1.45"></div><div class="row" style="justify-content:flex-end;gap:8px">' +
      (no ? '<button type="button" data-ask="no" class="secondary"></button>' : '') + '<button type="button" data-ask="yes"></button></div></div>';
    bg.querySelector('.askText').textContent = text;
    bg.querySelector('[data-ask="yes"]').textContent = yes;
    if (no) bg.querySelector('.row [data-ask="no"]').textContent = no;
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); end(false); } };
    const end = v => { bg.remove(); document.removeEventListener('keydown', key, true); done(v); };
    bg.addEventListener('click', e => { if (e.target === bg) return end(false); const b = e.target.closest('[data-ask]'); if (b) { e.stopPropagation(); end(b.dataset.ask === 'yes'); } });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(bg);
    bg.querySelector('[data-ask="yes"]').focus();
  });
}
// ---- end of the page's own yes/no box ----
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000;
let allEvents = [];
let selectedPid = '';

function show(view) {
  for (const v of ['step2', 'dash', 'funnel']) $(v).classList.toggle('hide', v !== view);
  if (view !== 'funnel' && view !== 'step2') $('funnelBar').classList.add('hide');   // SPEC-100: the step bar only during sign-up
  $('signOut').classList.toggle('hide', view === 'signin');   // SPEC-098: Sign out sits in the top bar
  // SPEC-084: the sign-in card is part of the parents page; a visitor sees the page, a signed-in grown-up the portal
  document.documentElement.classList.toggle('signedin', view !== 'signin');
  // SPEC-149: in the signed-in portal the website's counter sends only the fixed part name (www/site-counts.js)
  if (view === 'signin') { try { if (window.dreSite && window.dreSite.signedOut) window.dreSite.signedOut(); } catch (e) {} }
  if (view === 'signin') landingStart();
}

// ---- Sign in with a one-time code emailed to the admin ----
// Step 1 with Google (SPEC-068): back to this page, which then asks for the second step
// 0.6.212 (Nick's report of 9 Dec 2026: "You never get a 6 digit code"): the sign-in code is emailed by our server function
// parent-signin (Resend, from our own address), not by the sign-in service, whose email held only a link. Answers
// { error } in words for the page, or {} when sent.
const STEP1_WORDS = { wait: 'A code was sent less than a minute ago. Please check your email.', hour: 'Too many emails to this address. Please try again in an hour.',
  address: 'That email does not look right. Please check it.', mail: 'We could not send the email. Please try again in a minute.' };
async function emailCode(email, create, data) {
  const r = await fetch(SUPABASE_URL + '/functions/v1/parent-signin', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + SUPABASE_KEY },
    body: JSON.stringify({ action: 'step1', email, create: !!create, data: data || null }) }).catch(() => null);
  if (r && r.ok) { const j = await r.json().catch(() => ({})); return j.password === true ? { password: true } : {}; }   // the app reviewer's account: a password, no code
  const j = r ? await r.json().catch(() => ({})) : {};
  return { error: STEP1_WORDS[j.error] || STEP1_WORDS.mail };
}
$('googleIn').addEventListener('click', async () => {
  $('signinErr').textContent = '';
  const { error } = await googleSignIn(sb, location.origin + '/admin.html', signRec);
  if (error) $('signinErr').textContent = 'Google sign-in is not available right now. Use your email instead.';
});
$('sendCode').addEventListener('click', async () => {
  const email = $('email').value.trim();
  if (!email) return;
  $('signinErr').textContent = '';
  const { error, password } = await emailCode(email, true);
  if (error) { $('signinErr').textContent = error; return; }
  if (password) { reviewMode(true); $('reviewPw').focus(); return; }
  $('codeRow').classList.remove('hide');
  $('signinMsg').textContent = 'A 6-digit code was emailed to ' + email + '. Type it below.';
});
$('verifyCode').addEventListener('click', async () => {
  const email = $('email').value.trim();
  const token = $('code').value.trim();
  const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
  if (error) { $('signinErr').textContent = error.message; return; }
  load();
});
$('signOut').addEventListener('click', async () => { await sb.auth.signOut(); show('signin'); });
// ---- Reviewer sign-in (hand-off of 13 Dec 2026, Play reviewer test account, EPIC-11; migration 0080) ----
// Google Play's reviewers sign in with the email and password the owner made in the owner tab. No family has a password:
// anyone else who signs in with one is signed out at once (review_me answers false). Records: parent_signin only.
const pwOf = session => { try { return (JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).amr || []).some(a => a && a.method === 'password'); } catch (e) { return false; } };
async function reviewGate(session) {
  if (!pwOf(session)) return true;
  const { data: ok, error } = await sb.rpc('review_me');
  if (ok === true && !error) return true;
  await sb.auth.signOut(); signRec('review refused');
  show('signin'); $('signinErr').textContent = 'Password sign-in is only for the app reviewer account. Please use Google or an emailed code.';
  return false;
}
// No link for reviewers (Nick, 13 Dec 2026: "No email me a code when the review email is there. Just a password box"): while
// an address is typed, the page asks parent-signin (action peek) once it looks complete; for the marked reviewer account the
// code button and code box hide and the password box shows. Step 1 also answers "password" for it, so no code is ever sent.
let peekFor = '', peekT = 0;
function reviewMode(on) {
  $('sendCode').classList.toggle('hide', on); $('reviewRow').classList.toggle('hide', !on);
  if (on) { $('codeRow').classList.add('hide'); $('signinMsg').textContent = 'Type the password for this account.'; }
  else if ($('signinMsg').textContent === 'Type the password for this account.') $('signinMsg').textContent = '';
}
async function reviewPeek() {
  const email = ($('email').value || '').trim().toLowerCase();
  if (email === peekFor) return;
  peekFor = email;
  if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/.test(email)) { reviewMode(false); return; }
  const r = await fetch(SUPABASE_URL + '/functions/v1/parent-signin', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + SUPABASE_KEY },
    body: JSON.stringify({ action: 'peek', email }) }).catch(() => null);
  const j = r && r.ok ? await r.json().catch(() => ({})) : {};
  if (peekFor === email) reviewMode(j.password === true);
}
$('email').addEventListener('input', () => { clearTimeout(peekT); peekT = setTimeout(reviewPeek, 500); });
$('email').addEventListener('change', () => { clearTimeout(peekT); reviewPeek(); });
$('reviewPw').addEventListener('keydown', e => { if (e.key === 'Enter') $('reviewIn').click(); });
$('reviewIn').addEventListener('click', async () => {
  const email = ($('email').value || '').trim(), password = $('reviewPw').value || '';
  $('signinErr').textContent = '';
  if (!email || !password) return;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  $('reviewPw').value = '';
  if (error) { $('signinErr').textContent = 'That email and password did not match.'; signRec('review wrong'); return; }
  signRec('review ok'); load();
});
// ---- end of reviewer sign-in ----

// Deletes only this signed-in account's cloud save (the database allows nothing else)
$('deleteCloud').addEventListener('click', async () => {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { show('signin'); return; }
  if (!await askBox('Delete the cloud save for ' + (session.user.email || 'this account') + '? The game on each device is not changed.')) return;
  const { error } = await sb.from('cloud_saves').delete().eq('user_id', session.user.id);
  if (error) { $('loadErr').textContent = 'Could not delete the cloud save: ' + error.message; return; }
  // Same key the game uses, so the game stops re-creating the cloud save until Save now is pressed
  try { localStorage.setItem('cloudPaused', '1'); } catch (e) {}
  $('cloudNote').textContent = 'Cloud save deleted. Automatic cloud saves are off until a game presses Save now.';
});

// ---- Dashboard ----
async function load() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { show('signin'); return; }
  if (!(await reviewGate(session))) return;   // hand-off of 13 Dec 2026: a password is for the Play reviewer account only
  // SPEC-100: a new grown-up goes through the sign-up steps first, and comes back to the same step at the next sign-in
  const pr = await payBack('paid'); if (pr) payResult = pr;   // SPEC-100 E: back from Stripe's page
  if (new URLSearchParams(location.search).get('payback') === '1') setTimeout(() => payBack('google').catch(() => {}), 800);   // SPEC-100 E: back from Google for the money level before paying
  const prof = await funnelProfile(session);
  if (prof && prof.step < 8 && await funnelHold(session, prof)) return;
  if (!(await step2Gate(session))) return;   // SPEC-068: the second step before any part
  if (landingPeek()) {   // SPEC-084: Account's "What the parent portal can do": the parents page, still signed in
    document.documentElement.classList.remove('signedin'); document.documentElement.classList.add('peek');
    for (const v of ['step2', 'dash']) $(v).classList.add('hide');
    landingStart(); return;
  }
  show('dash');
  $('who').textContent = 'Signed in as ' + (session.user.email || 'admin');
  // The parent portal (0.6.148, SPEC-067): its own address, five parts, Owner admin for the owner only.
  // The old address /admin.html takes a parent to /parents and the owner to Owner admin.
  const fromOld = /\/admin\.html$/.test(location.pathname);
  if (session.user.email !== OWNER_EMAIL) await ownerCheck();   // signed in on this page: ask the database's owner rule again
  portalIsOwner = session.user.email === OWNER_EMAIL;
  if (portalIsOwner && !document.getElementById('partOwner').dataset.loaded && sessionStorage.getItem('drenerics.ownerReload') !== '1') { sessionStorage.setItem('drenerics.ownerReload', '1'); location.reload(); return; }   // SPEC-084: signed in on this page: load the owner's cards
  sessionStorage.removeItem('drenerics.ownerReload');
  await portalStart();
  showPart(fromOld && portalIsOwner ? 'owner' : (location.hash || '#home').slice(1));
  setTimeout(() => moneyBackWeb().catch(() => {}), 500);   // SPEC-079: back from Google for the money level
  { const sp = storeBuyTake(); if (sp && !payResult) storeBuyOpen(sp).catch(() => {}); }   // SPEC-029: Buy in the Official Store
  if (payResult) { const pr2 = payResult; payResult = null; showPart('membership'); const m = $('memberMsg'); if (m) m.textContent = pr2.ok && pr2.plan === TUTOR_PACK_WEB.id ? 'Thank you. Tutoring pack is ready.' : pr2.ok ? 'Thank you! Your plan turns on as soon as Stripe confirms the payment (usually within a minute).' : "The payment didn't go through. Nothing was charged."; }
  $('insightsBar').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // Insights: the owner's account only (SPEC-040)
  if (session.user.email !== OWNER_EMAIL) $('insightsCard').classList.add('hide');
  $('marketCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // Market prices: the owner's account only (SPEC-050 J)
  loadActivity().then(() => loadFamilyTrades()).catch(e => { $('activityBody').textContent = 'Not available: ' + e.message; });   // SPEC-052, SPEC-051
  loadPurchases().catch(() => { $('purchasesBody').textContent = 'Not available right now.'; });   // SPEC-080
  $('tradingCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // Trading: the owner's account only (SPEC-051)
  $('shareRateCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);
  $('treesCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);
  $('badgesCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // Badges: the owner's account only (0.6.133, SPEC-070)   // Trees: the owner's account only (0.6.132, SPEC-063)   // Share and rate: the owner's account only, so the parent portal never mentions rating (SPEC-058)
  $('parentEmailCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // parent emails switch: the owner's account only
  $('pinResetCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);
  $('helpCountsCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);
  $('refundCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);
  $('engineCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL); $('aiCostsCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL); $('supporterCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // SPEC-082, SPEC-083: owner only, and checked by the database
  $('signinHelpCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // Sign-in help (SPEC-068): owner only, and checked by the database   // PIN reset (SPEC-061): owner only, and checked by the database function
  $('startFailCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);
  $('cloudSizeCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // 0.6.182: owner only, and the database lets only the owner read every record
  $('planCountsCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // SPEC-127: owner only, and checked by the database
  $('livesCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // SPEC-109: owner only, and checked by the database
  $('teachLiveCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // SPEC-027: owner only, and checked by the database
  $('langCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // SPEC-117: owner only, and checked by the database
  $('worldsCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // SPEC-113: owner only, and checked by the database
  $('siteCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // SPEC-102: owner only, and checked by the database
  $('ageCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL);   // SPEC-148: owner only, and checked by the database

  // SPEC-154: the owner's cards load their data the first time their section opens (ownerLoad); Today loads only the cards
  // its tiles read. Everyone else keeps the old start below (the owner code then writes into spare elements, never shown).
  if (portalIsOwner) { loadQuizReport().catch(e => { $('quizReport').textContent = 'Report not available: ' + e.message; }); return; }
  if (!(await loadOwnerEvents())) return;
  loadQuizReport().catch(e => { $('quizReport').textContent = 'Report not available: ' + e.message; });
  loadDebugLog();
  loadCastleGap();
  loadMirelo().catch(() => {});
  loadFacts().catch(() => {});
  loadDragons().catch(() => {});
  loadCatalog().catch(() => {});
  loadForceDays();
  loadMerchantCards();
  loadShare().catch(() => {});
  loadTeachers().catch(() => {});
  loadReports().catch(e => { $('reportMsg').textContent = 'Reports not available: ' + e.message; });
}
// The visits and errors of the last 14 days (Health and metrics, and Today's key numbers). Answers false when they could not load.
async function loadOwnerEvents() {
  const since = new Date(Date.now() - 14 * DAY).toISOString();
  const [ev, er] = await Promise.all([
    sb.from('game_events').select('created_at,kind,player_id,version,detail').gte('created_at', since).order('created_at', { ascending: false }).limit(10000),
    sb.from('game_errors').select('id,created_at,version,message,stack,where_seen').order('created_at', { ascending: false }).limit(100),
  ]);

  if (ev.error || er.error) {
    $('loadErr').textContent = 'Could not load data: ' + ((ev.error || er.error).message);
    return false;
  }
  $('loadErr').textContent = '';
  allEvents = ev.data;
  renderStats(ev.data, er.data);
  renderErrors(er.data);
  renderPlayers(ev.data);
  renderDetail();
  todaySet('errors', (er.data || []).filter(e => Date.now() - new Date(e.created_at).getTime() < DAY).length);   // SPEC-154: new errors since yesterday
  return true;
}

// ---- Insights (SPEC-040): charts of every record kind and of errors, from counts made by the database (migration 0020).
// Owner only: the button shows for the owner's account, and the database functions refuse everyone else. Counts only:
// no visit code or world code comes back from the database. The charts are drawn here as SVG; nothing is loaded.
const INS_COLORS = ['#3b6fd8', '#e08a2e', '#3aa27a', '#b44fc4', '#d04a4a', '#2aa7c9', '#c9a227', '#7a8699'];
let insData = null, insKind = null, insCsv = {};
const insDayList = n => { const out = []; for (let i = n - 1; i >= 0; i--) out.push(new Date(Date.now() - i * DAY).toISOString().slice(0, 10)); return out; };
const insNice = m => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, m)))); for (const k of [1, 2, 5, 10]) if (k * p >= m) return k * p; return 10 * p; };
const csvCell = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
const toCsv = rows => rows.map(r => r.map(csvCell).join(',')).join('\n');
// One chart: labels along the bottom (days), one or more series. Bars are stacked; opts.line draws lines instead.
function insSvg(labels, series, opts = {}) {
  const W = opts.w || 640, H = opts.h || 230, L = opts.mini ? 30 : 48, B = opts.mini ? 16 : 40, T = 8, R = 8, n = Math.max(1, labels.length);
  const totals = labels.map((_, i) => series.reduce((s, x) => s + (x.values[i] || 0), 0));
  const top = opts.top || insNice(Math.max(1, ...(opts.line ? series.flatMap(s => s.values) : totals)));
  const bw = (W - L - R) / n, y = v => T + (H - T - B) * (1 - v / top), fs = opts.mini ? 10 : 11;
  let h = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || 'Chart')}" style="width:100%;max-width:${W}px;height:auto;display:block">`;
  for (const g of opts.mini ? [0, 1] : [0, 0.5, 1]) h += `<line x1="${L}" x2="${W - R}" y1="${y(top * g)}" y2="${y(top * g)}" style="stroke:var(--line)"/><text x="${L - 4}" y="${y(top * g) + 4}" text-anchor="end" style="fill:var(--muted);font-size:${fs}px">${Math.round(top * g * 10) / 10}${opts.unit || ''}</text>`;
  const every = Math.max(1, Math.ceil(n / (opts.mini ? 2 : 8)));
  labels.forEach((d, i) => { if (i % every === 0 || i === n - 1 && n > 1 && (n - 1) % every > every / 2) h += `<text x="${L + bw * (i + 0.5)}" y="${H - B + 13}" text-anchor="middle" style="fill:var(--muted);font-size:${fs}px">${esc(String(d).slice(5))}</text>`; });
  if (opts.line) {
    for (const s of series) h += `<polyline fill="none" style="stroke:${s.color || 'var(--accent)'};stroke-width:2" points="${s.values.map((v, i) => v === null ? '' : (L + bw * (i + 0.5)).toFixed(1) + ',' + y(v || 0).toFixed(1)).filter(Boolean).join(' ')}"/>` + s.values.map((v, i) => v === null ? '' : `<circle cx="${(L + bw * (i + 0.5)).toFixed(1)}" cy="${y(v || 0).toFixed(1)}" r="2.5" style="fill:${s.color || 'var(--accent)'}"><title>${esc(labels[i])}: ${v || 0}${opts.unit || ''}${series.length > 1 ? ' ' + esc(s.name) : ''}</title></circle>`).join('');
  } else {
    labels.forEach((d, i) => { let acc = 0; for (const s of series) { const v = s.values[i] || 0; if (!v) continue; h += `<rect x="${(L + bw * i + bw * 0.12).toFixed(1)}" y="${y(acc + v).toFixed(1)}" width="${(bw * 0.76).toFixed(1)}" height="${(y(acc) - y(acc + v)).toFixed(1)}" rx="1.5" style="fill:${s.color || 'var(--accent)'}"><title>${esc(d)}: ${v}${series.length > 1 ? ' ' + esc(s.name) : ''}</title></rect>`; acc += v; } });
  }
  for (const m of opts.marks || []) if (m.i >= 0 && m.i < n) { const mx = (L + bw * (m.i + 0.5)).toFixed(1); h += `<line x1="${mx}" x2="${mx}" y1="${T}" y2="${H - B}" style="stroke:#b8862b" stroke-dasharray="4 3"/><text x="${(+mx + 3).toFixed(1)}" y="${T + 10}" style="fill:#8a6414;font-size:${fs}px">${esc(m.label)}</text>`; }   // SPEC-149: owner setting changes
  if (!opts.mini) h += `<text x="${L + (W - L - R) / 2}" y="${H - 4}" text-anchor="middle" style="fill:var(--muted);font-size:11px">${esc(opts.xTitle || 'Day')}</text><text transform="translate(11 ${T + (H - T - B) / 2}) rotate(-90)" text-anchor="middle" style="fill:var(--muted);font-size:11px">${esc(opts.yTitle || 'Count')}</text>`;
  return h + '</svg>';
}
// A chart with its title, its legend, its numbers in a small table and a Download CSV button
function insBlock(id, title, labels, series, opts = {}) {
  const head = [opts.xTitle || 'Day', ...series.map(s => s.name)], rows = labels.map((d, i) => [d, ...series.map(s => (s.values[i] || 0) + (opts.unit || ''))]);
  insCsv[id] = toCsv([head, ...labels.map((d, i) => [d, ...series.map(s => s.values[i] || 0)])]);
  return `<div class="card" style="margin-bottom:10px"><b>${esc(title)}</b>${opts.note ? `<div class="muted">${esc(opts.note)}</div>` : ''}` + insSvg(labels, series, { ...opts, label: title }) +
    (series.length > 1 ? `<div class="row muted" style="margin:4px 0">${series.map(s => `<span><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${s.color || 'var(--accent)'}"></i> ${esc(s.name)}</span>`).join('')}</div>` : '') +
    `<div style="max-height:150px;overflow:auto;margin-top:6px"><table><tr>${head.map(x => `<th>${esc(x)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>` +
    `<div class="row" style="margin-top:6px"><button class="secondary" data-csv="${esc(id)}">Download CSV</button></div></div>`;
}
function renderInsights(data) {
  insData = data; insCsv = {};
  const days = insDayList(data.days), at = Object.fromEntries(days.map((d, i) => [d, i])), zero = () => days.map(() => 0);
  // Activity
  const kinds = {}, perDay = zero();
  for (const r of data.activity || []) { const i = at[r.day]; if (i === undefined) continue; (kinds[r.kind] = kinds[r.kind] || zero())[i] += r.n; perDay[i] += r.n; }
  const visits = zero(), shared = zero();
  for (const r of data.visits || []) { const i = at[r.day]; if (i === undefined) continue; visits[i] = r.visits; shared[i] = r.shared; }
  const vSum = visits.reduce((a, b) => a + b, 0), sSum = shared.reduce((a, b) => a + b, 0), pct = (a, b) => b ? Math.round(a / b * 1000) / 10 : 0;
  const order = Object.keys(kinds).sort((a, b) => kinds[b].reduce((x, y) => x + y, 0) - kinds[a].reduce((x, y) => x + y, 0) || a.localeCompare(b));
  if (insKind && !kinds[insKind]) insKind = null;
  $('insActivity').innerHTML =
    `<div class="grid" style="margin-bottom:10px">${[['Records', perDay.reduce((a, b) => a + b, 0)], ['Record kinds', order.length], ['Visits (added up per day)', vSum], ['Visits in shared worlds', pct(sSum, vSum) + '%']].map(([l, v]) => `<div class="stat card"><b>${v}</b><span>${esc(l)}</span></div>`).join('')}</div>` +
    insBlock('records', 'Records per day', days, [{ name: 'Records', values: perDay }], { yTitle: 'Records' }) +
    insBlock('visits', 'Visits per day', days, [{ name: 'Visits', values: visits, color: INS_COLORS[0] }, { name: 'In a shared world', values: shared, color: INS_COLORS[1] }], { line: true, yTitle: 'Visits', note: 'A visit is one opening of the game (a visit code is new each time). Only the number of visits is shown.' }) +
    insBlock('share', 'Share of visits in shared worlds', days, [{ name: 'In a shared world', values: visits.map((v, i) => pct(shared[i], v)) }], { line: true, unit: '%', top: 100, yTitle: 'Share of visits' }) +
    `<b>Every kind of record</b><div class="muted">Sorted by how many. Tap a kind for its chart per day, its numbers and its most frequent details.</div>` +
    `<div class="grid instiles" id="insKinds" style="margin:8px 0">${order.map(k => `<button class="secondary instile" data-inskind="${esc(k)}" style="text-align:left;padding:8px;color:var(--ink)${k === insKind ? ';border-color:var(--accent)' : ''}"><b>${esc(k)}</b> <span class="muted">${kinds[k].reduce((a, b) => a + b, 0)}</span>${insSvg(days, [{ name: k, values: kinds[k] }], { mini: true, w: 220, h: 80, label: k + ' per day' })}</button>`).join('') || '<span class="muted">No records in this period.</span>'}</div>` +
    `<div id="insKindDetail">${insKind ? insBlock('kind_' + insKind, insKind + ' per day', days, [{ name: insKind, values: kinds[insKind] }], { yTitle: 'Records' }) + '<div id="insDetails" class="muted">Loading the details...</div>' : ''}</div>` +
    (order.length ? (() => { insCsv.all_kinds = toCsv([['Day', ...order], ...days.map((d, i) => [d, ...order.map(k => kinds[k][i])])]); return '<div class="row"><button class="secondary" data-csv="all_kinds">Download CSV: every kind per day</button></div>'; })() : '');
  // Errors
  const vers = [...new Set((data.errors || []).map(r => r.version))].sort(), byVer = Object.fromEntries(vers.map(v => [v, zero()]));
  for (const r of data.errors || []) { const i = at[r.day]; if (i !== undefined) byVer[r.version][i] += r.n; }
  const top = data.top_errors || [];
  insCsv.top_errors = toCsv([['Error', 'Where', 'Count', 'First day', 'Last day', 'Versions'], ...top.map(e => [e.message, e.where_seen, e.n, e.first_day, e.last_day, (e.versions || []).join(' ')])]);
  $('insErrors').innerHTML =
    insBlock('errors', 'Errors per day, by game version', days, vers.length ? vers.map((v, i) => ({ name: v, values: byVer[v], color: INS_COLORS[i % INS_COLORS.length] })) : [{ name: 'Errors', values: zero() }], { yTitle: 'Errors' }) +
    `<div class="card"><b>The 20 most frequent errors</b><div class="muted">The same error from many devices is one row (numbers in the message are taken out). Tap a row for its latest stack trace.</div>` +
    (top.length ? `<div style="overflow-x:auto"><table><tr><th>Error</th><th>Where</th><th>Count</th><th>First day</th><th>Last day</th><th>Versions</th></tr>${top.map((e, i) => `<tr data-inserr="${i}" style="cursor:pointer"><td>${esc(e.message)}</td><td>${esc(e.where_seen || '')}</td><td>${e.n}</td><td>${esc(e.first_day)}</td><td>${esc(e.last_day)}</td><td>${esc((e.versions || []).join(', '))}</td></tr><tr class="hide" id="insStack${i}"><td colspan="6"><pre style="white-space:pre-wrap;margin:0;font-size:12px">${esc(e.stack || 'No stack trace was recorded.')}</pre></td></tr>`).join('')}</table></div>` : '<div class="muted" style="margin-top:6px">No errors in this period.</div>') +
    `<div class="row" style="margin-top:6px"><button class="secondary" data-csv="top_errors">Download CSV</button></div></div>`;
  // the versions to choose from
  const sel = $('insVersion'), cur = sel.value;
  sel.innerHTML = '<option value="">All versions</option>' + (data.versions || []).map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
  sel.value = (data.versions || []).includes(cur) ? cur : '';
  if (insKind) loadInsDetails();
}
function renderInsDetails(rows) {
  const el = $('insDetails'); if (!el) return;
  if (!rows.length) { el.textContent = 'No detail to show: this kind has none, or fewer than 3 different visits share one.'; return; }
  insCsv.details = toCsv([['Detail', 'Count'], ...rows.map(r => [r.detail, r.n])]);
  el.innerHTML = `<b style="color:var(--ink)">Top ${rows.length} details of ${esc(insKind)}</b><div class="bars">${barsHtml(rows.map(r => [r.detail, r.n]), 160)}</div><div class="row"><button class="secondary" data-csv="details">Download CSV</button></div>`;
}
async function loadInsDetails() {
  const kind = insKind;
  const { data, error } = await sb.rpc('insights_details', { p_days: Number($('insDays').value), p_version: $('insVersion').value || null, p_kind: kind });
  if (kind !== insKind) return;
  if (error) { const el = $('insDetails'); if (el) el.textContent = 'Details not available: ' + error.message; return; }
  renderInsDetails(Array.isArray(data) ? data : []);
}
async function loadInsights() {
  $('insMsg').textContent = 'Loading...';
  const t0 = performance.now();
  const { data, error } = await sb.rpc('insights', { p_days: Number($('insDays').value), p_version: $('insVersion').value || null });
  if (error || !data) { $('insMsg').textContent = 'Not available: ' + (error ? error.message : 'no answer') + ' (migration 0020 may not be applied yet, or this is not the owner\'s account).'; return; }
  renderInsights(data);
  $('insMsg').textContent = 'Loaded in ' + ((performance.now() - t0) / 1000).toFixed(1) + ' seconds.';
}
$('openInsights').addEventListener('click', () => { $('insightsCard').classList.remove('hide'); loadInsights(); $('insightsCard').scrollIntoView({ behavior: 'smooth' }); });
$('closeInsights').addEventListener('click', () => $('insightsCard').classList.add('hide'));
$('insDays').addEventListener('change', loadInsights);
$('insVersion').addEventListener('change', loadInsights);
$('insightsCard').addEventListener('click', e => {
  const c = e.target.closest('[data-csv]'), k = e.target.closest('[data-inskind]'), r = e.target.closest('[data-inserr]');
  if (c && insCsv[c.dataset.csv] !== undefined) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([insCsv[c.dataset.csv] + '\n'], { type: 'text/csv' })); a.download = 'insights-' + c.dataset.csv + '-' + $('insDays').value + 'days.csv'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  else if (k) { insKind = insKind === k.dataset.inskind ? null : k.dataset.inskind; renderInsights(insData); const d = $('insKindDetail'); if (insKind && d) d.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  else if (r) $('insStack' + r.dataset.inserr).classList.toggle('hide');
});
window.insightsTest = { render: d => { $('dash').classList.remove('hide'); $('insightsBar').classList.remove('hide'); $('insightsCard').classList.remove('hide'); renderInsights(d); }, details: (kind, rows) => { insKind = kind; renderInsights(insData); renderInsDetails(rows); }, csv: () => insCsv, svg: insSvg };

// ---- Reports (0.6.91, SPEC-038): readable and changeable by the owner's account only (migration 0015) ----
// The charts are always shown at the top. Actions: mark done; for a build, put the land back in the 32 by 32 box
// (the games in that world do it as ordinary block changes); for a player, stop multiplayer for that visit code.
const R_KINDS = { ai: 'AI line', build: 'Build', player: 'Player', other: 'Other' };
const R_CATS = { rude: 'Rude or mean', scary: 'Scary', wrong: 'Not right' };
let reportRows = [], mpStops = [];
const sameThing = r => r.kind === 'ai' ? 'ai:' + r.ai_line : r.kind === 'player' ? 'p:' + r.player_code
  : r.kind === 'build' ? 'b:' + r.world_code + ':' + Math.floor(r.x / 32) + ':' + Math.floor(r.z / 32) : 'o:' + r.id;
function barsHtml(pairs, width) {
  const max = Math.max(1, ...pairs.map(p => p[1]));
  return pairs.map(([k, n]) => `<div><span style="width:${width}px">${esc(k)}</span><i style="width:${(n / max) * 60}%"></i><span>${n}</span></div>`).join('');
}
async function loadReports() {
  await sb.rpc('reports_purge');   // older than the keep period: deleted (also done when a report comes in)
  const [r, k, m] = await Promise.all([
    sb.from('reports').select('id,created_at,kind,category,ai_line,world_code,x,y,z,look,changed,player_code,reporter,status,done_at').order('created_at', { ascending: false }).limit(2000),
    sb.from('game_settings').select('value').eq('key', 'reports_keep_months').maybeSingle(),
    sb.from('mp_stops').select('*'),
  ]);
  if (r.error) { $('reportMsg').textContent = 'Not available yet: ' + r.error.message; return; }
  reportRows = r.data || []; mpStops = (m && m.data) || [];
  $('reportsKeep').value = k && k.data ? k.data.value : 12;
  renderReports();
}
function renderReports() {
  const now = Date.now(), recent = reportRows.filter(r => now - new Date(r.created_at).getTime() < 30 * DAY);
  const open = reportRows.filter(r => r.status === 'open');
  todaySet('reports', open.length);   // SPEC-154
  $('reportStats').innerHTML = [['Open reports', open.length], ['Reports (last 30 days)', recent.length], ['Multiplayer stopped now', mpStops.filter(s => !s.until || new Date(s.until) > now).length]]
    .map(([label, n]) => `<div class="stat card"><b>${n}</b><span>${esc(label)}</span></div>`).join('');
  const days = [];
  for (let i = 29; i >= 0; i--) days.push(new Date(now - i * DAY).toISOString().slice(0, 10));
  const perDay = Object.fromEntries(days.map(d => [d, 0]));
  for (const x of recent) { const d = x.created_at.slice(0, 10); if (d in perDay) perDay[d]++; }
  $('reportDaily').innerHTML = barsHtml(days.map(d => [d.slice(5), perDay[d]]), 52);
  const count = (key, names) => Object.entries(names).map(([k, label]) => [label, recent.filter(x => x[key] === k).length]);
  $('reportKinds').innerHTML = barsHtml(count('kind', R_KINDS), 90);
  $('reportCats').innerHTML = barsHtml(count('category', R_CATS), 110);
  const counts = {};
  for (const x of reportRows) counts[sameThing(x)] = (counts[sameThing(x)] || 0) + 1;
  const list = $('reportsDoneToo').checked ? reportRows : open;
  const stopOf = code => mpStops.find(s => s.visit_code === code && (!s.until || new Date(s.until) > now));
  $('reportRows').innerHTML = list.length ? '<table style="width:100%;font-size:13px"><tr class="muted"><td>When</td><td>Kind</td><td>Category</td><td>About</td><td>Same thing</td><td>Actions</td></tr>' +
    list.slice(0, 300).map(x => {
      const about = x.kind === 'ai' ? 'AI line ' + esc(x.ai_line)
        : x.kind === 'build' ? `World ${esc(x.world_code)} at ${x.x}, ${x.y}, ${x.z} (looking ${x.look}&deg;); ${x.changed ?? '?'} blocks placed or removed in the 32 by 32 box`
        : x.kind === 'player' ? `Visit code ${esc(x.player_code)} in world ${esc(x.world_code)}` : 'Something else';
      const st = x.kind === 'player' ? stopOf(x.player_code) : null;
      const acts = (x.status === 'open' ? `<button class="secondary" data-rdone="${x.id}">Mark done</button> ` : '<span class="muted">Done</span> ') +
        (x.kind === 'build' ? `<button class="danger" data-rrestore="${x.id}">Put the land back</button>` : '') +
        (x.kind === 'player' ? (st ? `<span class="muted">Stopped ${st.until ? 'until ' + new Date(st.until).toLocaleDateString() : 'until lifted'}</span> <button class="secondary" data-rlift="${esc(x.player_code)}">Lift</button>`
          : `<select data-rlen="${x.id}"><option value="1">1 day</option><option value="7" selected>7 days</option><option value="30">30 days</option><option value="0">Until I lift it</option></select> <button class="danger" data-rstop="${x.id}">Stop multiplayer</button>`) : '') +
        (x.kind === 'ai' ? '<span class="muted">' + (/^[bs]-/.test(String(x.ai_line)) ? 'Comes with the game: the builder checks and changes it' : 'Remove it in the Bird facts card if it is wrong') + '</span>' : '');
      return `<tr><td>${new Date(x.created_at).toLocaleString()}</td><td>${R_KINDS[x.kind] || esc(x.kind)}</td><td>${R_CATS[x.category] || esc(x.category)}</td><td>${about}</td><td>${counts[sameThing(x)]}</td><td>${acts}</td></tr>`;
    }).join('') + '</table>' : '<div class="muted">No reports to show.</div>';
}
// Tells the games in a shared world, on its live channel. The games check with the server before doing anything.
async function worldSay(code, event, payload) {
  const ch = sb.channel('world-' + code, { config: { broadcast: { self: false } } });
  await new Promise(ok => { ch.subscribe(st => { if (st === 'SUBSCRIBED') ok(); }); setTimeout(ok, 5000); });
  await ch.send({ type: 'broadcast', event, payload: Object.assign({ from: 'owner' }, payload) }).catch(() => {});
  setTimeout(() => sb.removeChannel(ch), 1500);
}
$('reportsDoneToo').addEventListener('change', renderReports);
$('reportRows').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const row = reportRows.find(x => String(x.id) === (b.dataset.rdone || b.dataset.rrestore || b.dataset.rstop));
  let res;
  if (b.dataset.rdone) res = await sb.from('reports').update({ status: 'done', done_at: new Date().toISOString() }).eq('id', row.id).select('id');
  else if (b.dataset.rrestore) {
    if (!await askBox(`Put the land back as the seed made it in the 32 by 32 box around ${row.x}, ${row.z} in world ${row.world_code}? Everything players built or dug there goes, for everyone.`)) return;
    res = await sb.from('world_restores').insert({ world_code: row.world_code, x: row.x, z: row.z }).select('id');
    if (!res.error) await worldSay(row.world_code, 'restore', {});
  } else if (b.dataset.rstop) {
    const days = +document.querySelector(`[data-rlen="${row.id}"]`).value;
    res = await sb.from('mp_stops').upsert({ visit_code: row.player_code, world_code: row.world_code, until: days ? new Date(Date.now() + days * DAY).toISOString() : null }).select('visit_code');
    if (!res.error) await worldSay(row.world_code, 'mpstop', { code: row.player_code });
  } else if (b.dataset.rlift) res = await sb.from('mp_stops').delete().eq('visit_code', b.dataset.rlift).select('visit_code');
  else return;
  $('reportMsg').textContent = res.error ? 'Not done: ' + res.error.message : (res.data && res.data.length ? 'Done.' : 'Not done: only the owner\'s account can do this.');
  loadReports();
});
$('saveReportsKeep').addEventListener('click', async () => {
  const v = Math.round(Number($('reportsKeep').value));
  if (!(v >= 1 && v <= 120)) { $('reportMsg').textContent = 'Choose from 1 to 120 months.'; return; }
  const { data, error } = await sb.from('game_settings').update({ value: v, updated_at: new Date().toISOString() }).eq('key', 'reports_keep_months').select('value');
  $('reportMsg').textContent = error ? 'Not saved: ' + error.message : (data && data.length ? 'Saved: reports are kept ' + v + ' months.' : 'Not saved: only the owner\'s account can change this.');
  loadReports();
});

// ---- Share the game (SPEC-030): a signed-in parent shares the plain home page address with the device's own share
// window. As the window opens, one "shared" mark goes on this account (parent_shares, migration 0013): nothing about
// who the link went to. A game signed in to this account in the parent area then gets the gems once.
const SHARE_URL = 'https://dreneric.com/';
const SHARE_TEXT = 'Adventurers of Drenerics: a block-building adventure for kids, teens and their families. Play free in your browser:';
let shareReward = { on: true, gems: 1000 };   // 1,000 to start since 0.6.130 (SPEC-058)
async function loadShare() {
  const { data } = await sb.from('game_settings').select('key,value').in('key', ['share_on', 'share_gems']);
  const map = Object.fromEntries((data || []).map(r => [r.key, r.value]));
  shareReward = { on: map.share_on !== 0, gems: Number.isInteger(map.share_gems) ? map.share_gems : 1000 };
  $('shareOn').value = shareReward.on ? '1' : '0';
  $('shareGems').value = shareReward.gems;
  const { data: { session } } = await sb.auth.getSession();
  const mine = session ? await sb.from('parent_shares').select('shared_at').eq('user_id', session.user.id).maybeSingle() : { data: null };
  $('shareLine').textContent = !shareReward.on ? 'Tell another family about Adventurers of Drenerics.'
    : mine.data ? 'Thank you! A game signed in to this account in the parent area gets the ' + shareReward.gems + ' gems, once.'
    : 'Tell another family about Adventurers of Drenerics. As a thank-you, a game signed in to this account in the parent area gets ' + shareReward.gems + ' gems, once.';
}
$('shareGame').addEventListener('click', async () => {
  let opened = false;
  if (navigator.share) {
    const p = navigator.share({ title: 'Adventurers of Drenerics', text: SHARE_TEXT, url: SHARE_URL }).catch(() => {});
    opened = true;
    p.then(() => {});
  } else {
    try { await navigator.clipboard.writeText(SHARE_TEXT + ' ' + SHARE_URL); $('shareMsg').textContent = 'Link copied'; opened = true; }
    catch (e) { $('shareMsg').textContent = SHARE_TEXT + ' ' + SHARE_URL; opened = true; }
  }
  if (!opened || !shareReward.on) return;
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  const { error } = await sb.from('parent_shares').insert({ user_id: session.user.id });
  if (error && !/duplicate|unique/i.test(error.message)) { $('shareMsg').textContent = 'Shared. The thank-you is not set up yet: ' + error.message; return; }
  $('shareMsg').textContent = 'Thank you for sharing! A game signed in to this account in the parent area gets ' + shareReward.gems + ' gems, once.';
  loadShare();
});
$('saveShare').addEventListener('click', async () => {
  const on = Number($('shareOn').value), gems = Math.round(Number($('shareGems').value));
  if (!(gems >= 1 && gems <= 5000)) { $('shareSetMsg').textContent = 'Choose a number of gems from 1 to 5000.'; return; }
  for (const [key, value] of [['share_on', on], ['share_gems', gems]]) {
    const { data, error } = await sb.from('game_settings').update({ value, updated_at: new Date().toISOString() }).eq('key', key).select('value');
    if (error) { $('shareSetMsg').textContent = 'Not saved: ' + error.message; return; }
    if (!data || !data.length) { $('shareSetMsg').textContent = 'Not saved: only the owner\'s account can change this (or migration 0013 is not applied yet).'; return; }
  }
  $('shareSetMsg').textContent = on ? 'Saved: ' + gems + ' gems, once per game.' : 'Saved: the reward is off. Sharing still works.';
  loadShare();
});

// ---- Teacher interest (SPEC-032): owner-only list, readable and deletable only by the owner's account ----
let teacherList = [];
async function loadTeachers() {
  const { data, error } = await sb.from('teacher_interest').select('id,name,school,country,email,verified_at,consent_at').order('verified_at', { ascending: false });
  if (error) { $('teacherCount').textContent = 'Not available: ' + error.message; return; }
  teacherList = data || [];
  $('teacherCount').textContent = teacherList.length + (teacherList.length === 1 ? ' person' : ' people') + ' on the list' + (teacherList.length ? '' : ' (or you are not signed in as the owner)');
  $('teacherRows').innerHTML = teacherList.length ? '<table style="width:100%;font-size:13px"><tr class="muted"><td>Name</td><td>School</td><td>Country</td><td>Email</td><td>Checked</td><td>Consent</td><td></td></tr>' +
    teacherList.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.school)}</td><td>${esc(r.country)}</td><td>${esc(r.email)}</td><td>${new Date(r.verified_at).toLocaleDateString()}</td><td>${new Date(r.consent_at).toLocaleDateString()}</td><td><button class="danger" data-del="${r.id}">Delete</button></td></tr>`).join('') + '</table>' : '';
  const t = await sb.from('owner_text_settings').select('value').eq('key', 'mail_address').maybeSingle();
  if (!t.error && t.data) $('mailAddress').value = t.data.value;
}
$('teacherRows').addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  const row = teacherList.find(r => String(r.id) === b.dataset.del);
  if (!row || !await askBox('Delete ' + row.email + ' from the list? This cannot be undone.')) return;
  const { data, error } = await sb.from('teacher_interest').delete().eq('id', row.id).select('id');
  $('teacherMsg').textContent = error ? 'Not deleted: ' + error.message : (data && data.length ? 'Deleted.' : 'Not deleted: only the owner\'s account can delete.');
  loadTeachers();
});
$('teacherCsv').addEventListener('click', () => {
  const cell = v => '"' + String(v).replace(/"/g, '""') + '"';
  const csv = [['name', 'school', 'country', 'email', 'date checked', 'consent date']].concat(teacherList.map(r => [r.name, r.school, r.country, r.email, r.verified_at, r.consent_at]))
    .map(r => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'teacher-interest.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('saveMail').addEventListener('click', async () => {
  const value = $('mailAddress').value.trim();
  const { data, error } = await sb.from('owner_text_settings').update({ value, updated_at: new Date().toISOString() }).eq('key', 'mail_address').select('value');
  $('teacherMsg').textContent = error ? 'Not saved: ' + error.message : (data && data.length ? (value ? 'Saved.' : 'Saved. It is empty, so no news email can be sent.') : 'Not saved: only the owner\'s account can change this.');
});
$('teacherTest').addEventListener('click', async () => {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  $('teacherMsg').textContent = 'Sending...';
  const r = await fetch(SUPABASE_URL + '/functions/v1/teacher-interest', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ action: 'test_news' }) })
    .then(x => x.json()).catch(() => ({ ok: false, error: 'network' }));
  $('teacherMsg').textContent = r.ok ? 'Sent to your own address. Check that it shows the sender, the mailing address, the Contact link and an unsubscribe link.'
    : r.error === 'no_mailing_address' ? 'Not sent: the mailing address is empty.' : 'Not sent (' + (r.error || 'error') + ').';
});

// ---- Bird facts (0.6.98, SPEC-037): the pool written by the backend function "bird-facts" (migration 0019) ----
let factRows = [], factFlags = {};
async function loadFacts() {
  const [f, k, r] = await Promise.all([
    sb.from('bird_facts').select('id,created_at,kind,place,v1,v2,v3,v4,v5,status,reason').order('id', { ascending: false }).limit(4000),
    sb.from('game_settings').select('value').eq('key', 'facts_per_day').maybeSingle(),
    sb.from('reports').select('ai_line,reporter').eq('kind', 'ai').limit(5000),
  ]);
  loadFactRuns().catch(() => {});
  if (f.error) { $('factsMsg').textContent = 'Not in the database yet (migration 0019).'; return; }
  factRows = f.data || [];
  $('factsPerDay').value = k && k.data ? k.data.value : 50;
  const by = {};
  for (const x of (r && r.data) || []) (by[x.ai_line] = by[x.ai_line] || new Set()).add(x.reporter);
  factFlags = Object.fromEntries(Object.entries(by).map(([id, s]) => [id, s.size]));
  renderFacts();
}
// Every run of the AI writer is noted (migration 0022): a failed last run shows in red at the top of the card, with
// Anthropic's own short reason, because the games are then living on the facts they already have or on the built-in ones.
async function loadFactRuns() {
  const { data, error } = await sb.from('ai_runs').select('at,source,ok,made,approved,rejected,why').eq('job', 'bird-facts').order('at', { ascending: false }).limit(30);
  if (error) { $('factsRuns').innerHTML = '<tr><td class="muted">Not in the database yet (migration 0022).</td></tr>'; return; }
  const rows = data || [], last = rows[0];
  $('factsAlert').textContent = last && !last.ok ? 'The AI writer could not write new facts on ' + new Date(last.at).toLocaleString() + ': ' + (last.why || 'no reason given') + '. Games keep using the facts they have, or the built-in ones.' : '';
  $('factsRuns').innerHTML = '<tr class="muted"><td>When</td><td>Started by</td><td>Result</td><td>Written</td><td>Approved</td><td>Rejected</td></tr>' +
    (rows.length ? rows.map(r => `<tr><td>${esc(new Date(r.at).toLocaleString())}</td><td>${r.source === 'weekly' ? 'weekly schedule' : 'your button'}</td><td style="${r.ok ? '' : 'color:var(--bad)'}">${r.ok ? 'worked' : 'failed: ' + esc(r.why || '')}</td><td>${r.made}</td><td>${r.approved}</td><td>${r.rejected}</td></tr>`).join('') : '<tr><td colspan="6" class="muted">No run yet.</td></tr>');
}
function renderFacts() {
  const kinds = ['songbird', 'parrot', 'owl', 'duck', 'penguin', 'gull', 'geese', 'hawk'], n = st => factRows.filter(x => x.status === st).length;
  const per = kinds.map(k => [k, factRows.filter(x => x.kind === k && x.status === 'approved').length]);
  $('factsStats').innerHTML = [['Approved', n('approved')], ['Held (flagged)', n('held')], ['Rejected', n('rejected')], ['Kinds with fewer than 15', per.filter(p => p[1] < 15).length]]
    .map(([label, v]) => `<div class="stat card"><b>${v}</b><span>${esc(label)}</span></div>`).join('') + `<div class="card bars">${barsHtml(per, 80)}</div>`;
  const show = $('factsShow').value, rows = factRows.filter(x => x.status === show).slice(0, 400);
  $('factsTable').innerHTML = '<tr class="muted"><td>No.</td><td>Bird</td><td>The five reading versions (levels 1-20 to 81-100)</td><td>Flags</td><td></td></tr>' +
    (rows.length ? rows.map(x => `<tr><td>${x.id}</td><td>${esc(x.kind)}</td><td>${[x.v1, x.v2, x.v3, x.v4, x.v5].map((t, i) => (i + 1) + '. ' + esc(t)).join('<br>')}${x.reason ? '<br><span class="muted">Why: ' + esc(x.reason) + '</span>' : ''}</td><td>${factFlags[x.id] || 0}</td>` +
      `<td>${x.status === 'approved' || x.status === 'held' ? `<button class="secondary" data-factdo="removed" data-fact="${x.id}">Remove</button>` : ''}${x.status === 'held' || x.status === 'removed' ? ` <button class="secondary" data-factdo="approved" data-fact="${x.id}">Put back</button>` : ''}</td></tr>`).join('')
      : '<tr><td colspan="5" class="muted">None.</td></tr>');
}
$('factsShow').addEventListener('change', renderFacts);
$('factsTable').addEventListener('click', async e => {
  const b = e.target.closest('[data-fact]'); if (!b) return;
  const to = b.dataset.factdo;
  const { data, error } = await sb.from('bird_facts').update(to === 'removed' ? { status: 'removed', reason: 'removed by the owner' } : { status: 'approved', reason: null }).eq('id', Number(b.dataset.fact)).select('id');
  $('factsMsg').textContent = error ? 'Not done: ' + error.message : (data && data.length ? 'Done. Games take it up the next time they open.' : 'Not done: only the owner\'s account can do this.');
  loadFacts().catch(() => {});
});
$('saveFacts').addEventListener('click', async () => {
  const v = Math.round(Number($('factsPerDay').value));
  if (!(v >= 1 && v <= 200)) { $('factsMsg').textContent = 'Choose from 1 to 200.'; return; }
  const { data, error } = await sb.from('game_settings').update({ value: v, updated_at: new Date().toISOString() }).eq('key', 'facts_per_day').select('value');
  $('factsMsg').textContent = error ? 'Not saved: ' + error.message : (data && data.length ? 'Saved.' : 'Not saved: only the owner\'s account can change this (or migration 0019 is not applied yet).');
});
$('runFacts').addEventListener('click', async () => {
  $('factsMsg').textContent = 'Writing and checking new facts. This can take a minute...';
  const { data, error } = await sb.functions.invoke('bird-facts', { body: { action: 'run' } });
  $('factsMsg').textContent = error || !data || !data.ok ? 'Not done' + (data && data.error === 'no key' ? ': the Anthropic key is not set in Supabase yet.' : data && data.error === 'owner only' ? ': only the owner\'s account can do this.' : data && data.why ? ': ' + data.why + (/credit balance/i.test(data.why) ? ' (add credit to the Anthropic account, then try again).' : '') : ': the function is not set up yet, or it failed.')
    : `Done: ${data.made} written, ${data.approved} approved, ${data.rejected} rejected.` + (data.made === 0 ? ' (Today\'s limit is used, or every kind is full.)' : '');
  loadFacts().catch(() => {});
});

// ---- Dragons (0.6.94, SPEC-033): rarity weights (game settings) and the owner's names for the kinds (migration 0018) ----
const DRAGON_START = { dragon_w_drake: 45, dragon_w_wyvern: 30, dragon_w_great: 15, dragon_w_family: 10, dragon_rare_pct: 5, dragon_gap: 3 };
const DRAGON_NAMES = { drake: 'Meadow Drake', wyvern: 'Long-tail Wyvern', great: 'Great Sky Dragon', family: 'Dragon with babies' };
// ---- Market catalog (0.6.109, SPEC-050 part K): everyone reads, only the owner changes (migration 0023) ----
async function loadCatalog() {
  const { data, error } = await sb.from('market_catalog').select('id,part,name_id,currency,base,growth,steps,is_on').order('part').order('id');
  if (error) { $('catalogList').innerHTML = ''; $('catalogMsg').textContent = 'Not in the database yet (migration 0023): the catalog is empty.'; return; }
  $('catalogMsg').textContent = data.length ? '' : 'No goods yet: each part of the Market adds its rows when it ships.';
  $('catalogList').innerHTML = data.length ? '<table style="width:100%"><tr class="muted"><td>Part</td><td>Thing</td><td>Price</td><td>Sold</td></tr>' +
    data.map(r => `<tr><td>${esc(r.part)}</td><td>${esc(r.name_id)}</td><td>${esc(String(r.base))} ${esc(r.currency)}${r.steps > 1 ? ' (x' + esc(String(r.growth)) + ' per step, ' + esc(String(r.steps)) + ' steps)' : ''}</td>` +
      `<td><button class="secondary" data-cat="${esc(r.id)}" data-on="${r.is_on ? 1 : 0}">${r.is_on ? 'On' : 'Off'}</button></td></tr>`).join('') + '</table>' : '';
}
$('catalogList').addEventListener('click', async e => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  const { data, error } = await sb.from('market_catalog').update({ is_on: b.dataset.on !== '1', changed_at: new Date().toISOString() }).eq('id', b.dataset.cat).select('id');
  $('catalogMsg').textContent = error ? 'Not saved: ' + error.message : data && data.length ? 'Saved.' : 'Not saved: only the owner\'s account can change this.';
  loadCatalog().catch(() => {});
});
async function loadDragons() {
  const [w, n] = await Promise.all([sb.from('game_settings').select('key,value').like('key', 'dragon_%'), sb.from('dragon_names').select('kind,name')]);
  const have = Object.fromEntries((w.data || []).map(r => [r.key, r.value])), names = Object.fromEntries((n.data || []).map(r => [r.kind, r.name]));
  for (const el of document.querySelectorAll('[data-dragon]')) el.value = have[el.dataset.dragon] ?? DRAGON_START[el.dataset.dragon];
  for (const el of document.querySelectorAll('[data-dname]')) el.value = names[el.dataset.dname] ?? DRAGON_NAMES[el.dataset.dname];
  if (w.error || n.error || !(w.data || []).length) $('dragonsMsg').textContent = 'Not in the database yet (migration 0018): the game uses the starting values.';
}
$('saveDragons').addEventListener('click', async () => {
  const rows = [...document.querySelectorAll('[data-dragon]')].map(el => ({ key: el.dataset.dragon, v: Math.round(Number(el.value)) }));
  if (rows.some(r => r.key === 'dragon_gap' ? !(r.v >= 3 && r.v <= 30) : !(r.v >= 0 && r.v <= 100))) { $('dragonsMsg').textContent = 'Choose from 0 to 100 (landing distance: 3 to 30).'; return; }
  const names = [...document.querySelectorAll('[data-dname]')].map(el => ({ kind: el.dataset.dname, name: el.value.trim().slice(0, 30) }));
  if (names.some(n => !n.name)) { $('dragonsMsg').textContent = 'Every kind needs a name.'; return; }
  let ok = 0, err = '';
  for (const r of rows) {
    const { data, error } = await sb.from('game_settings').update({ value: r.v, updated_at: new Date().toISOString() }).eq('key', r.key).select('value');
    if (error) err = error.message; else if (data && data.length) ok++;
  }
  const nres = await sb.from('dragon_names').upsert(names.map(n => ({ ...n, updated_at: new Date().toISOString() }))).select('kind');
  if (nres.error) err = nres.error.message;
  $('dragonsMsg').textContent = err ? 'Not saved: ' + err : ok === rows.length && nres.data && nres.data.length === names.length ? 'Saved.' : 'Not saved: only the owner\'s account can change this (or migration 0018 is not applied yet).';
});

// ---- Mirelo's timings (0.6.93, SPEC-028): game settings everyone reads and only the owner changes (migration 0017) ----
const MIRELO_START = { mirelo_visit_min: 15, mirelo_stay_min: 3, mirelo_away_hours: 24, mirelo_unlock_min: 5, mirelo_retry_min: 2 };
async function loadMirelo() {
  const { data, error } = await sb.from('game_settings').select('key,value').like('key', 'mirelo_%');
  const have = Object.fromEntries((data || []).map(r => [r.key, r.value]));
  for (const el of document.querySelectorAll('[data-mirelo]')) el.value = have[el.dataset.mirelo] ?? MIRELO_START[el.dataset.mirelo];
  if (error || !(data || []).length) $('mireloMsg').textContent = 'Not in the database yet (migration 0017): the game uses the starting values.';
}
$('saveMirelo').addEventListener('click', async () => {
  const rows = [...document.querySelectorAll('[data-mirelo]')].map(el => ({ key: el.dataset.mirelo, v: Math.round(Number(el.value)), lo: +el.min, hi: +el.max }));
  const bad = rows.find(r => !(r.v >= r.lo && r.v <= r.hi));
  if (bad) { $('mireloMsg').textContent = 'Out of range: choose from ' + bad.lo + ' to ' + bad.hi + '.'; return; }
  let saved = 0, err = '';
  for (const r of rows) {
    const { data, error } = await sb.from('game_settings').update({ value: r.v, updated_at: new Date().toISOString() }).eq('key', r.key).select('value');
    if (error) err = error.message; else if (data && data.length) saved++;
  }
  $('mireloMsg').textContent = err ? 'Not saved: ' + err : saved === rows.length ? 'Saved. Games use the new values the next time they open.' : 'Not saved: only the owner\'s account can change this (or migration 0017 is not applied yet).';
});

// ---- Teacher Mirelo's live talks (SPEC-027, migration 0064): this month's counts and the flagged talks, owner only ----
async function loadTeachLive() {
  const [{ data: m, error }, { data: f }] = await Promise.all([sb.rpc('mirelo_owner'), sb.rpc('mirelo_flags_owner')]);
  if (error) { $('teachLiveMsg').textContent = 'Not set up in the database yet (migration 0064).'; return; }
  const o = m || {}, flags = Array.isArray(f) ? f : [];
  $('teachLiveBody').innerHTML = `<div style="margin:6px 0">This month: <b>${o.talks | 0}</b> talks, <b>${o.turns | 0}</b> turns, <b>CAD ${Number(o.cost || 0).toFixed(2)}</b>. Families with live talks on: <b>${o.live_on | 0}</b>. Flagged talks waiting: <b>${o.flags | 0}</b>.</div>` +
    (flags.length ? flags.map(x => `<div class="card" style="margin:8px 0;padding:10px"><div class="muted">${esc(new Date(x.at).toLocaleString())}</div>` +
      (Array.isArray(x.talk) ? x.talk : []).map(t => `<div style="margin:6px 0"><b>Mirelo:</b> ${esc(t.say)}<div class="muted">Replies shown: ${(Array.isArray(t.replies) ? t.replies : []).map((r, i) => i === t.tapped ? '<b>' + esc(r) + ' (tapped)</b>' : esc(r)).join(' · ')}</div></div>`).join('') +
      `<button class="secondary" data-tlflag="${Number(x.id)}">Done</button></div>`).join('') : '<div class="muted">No flagged talks.</div>');
}
$('teachLiveBody').addEventListener('click', async e => {
  const b = e.target.closest('[data-tlflag]');
  if (!b) return;
  const { error } = await sb.rpc('mirelo_flag_done', { p_id: Number(b.dataset.tlflag) });
  $('teachLiveMsg').textContent = error ? 'Not done: ' + error.message : 'Done.';
  await loadTeachLive();
});

// ---- Castle spacing (0.6.76, SPEC-016 part G): a game setting everyone can read and only the owner can change ----
async function loadCastleGap() {
  const { data, error } = await sb.from('game_settings').select('value').eq('key', 'castle_gap').maybeSingle();
  if (error) { $('gapMsg').textContent = 'Not available yet: ' + error.message; return; }
  $('castleGap').value = data ? data.value : 500;
}
$('saveGap').addEventListener('click', async () => {
  const v = Math.round(Number($('castleGap').value));
  if (!(v >= 250 && v <= 2000)) { $('gapMsg').textContent = 'Choose a number from 250 to 2000.'; return; }
  const { data, error } = await sb.from('game_settings').update({ value: v, updated_at: new Date().toISOString() }).eq('key', 'castle_gap').select('value');
  if (error) { $('gapMsg').textContent = 'Not saved: ' + error.message; return; }
  if (!data || !data.length) { $('gapMsg').textContent = 'Not saved: only the owner\'s account can change this.'; return; }
  $('gapMsg').textContent = 'Saved: one castle about every ' + data[0].value + ' blocks, in worlds started from now on.';
});

// ---- Forced update (0.6.80, SPEC-019): a game setting everyone can read and only the owner can change ----
const showForceDays = row => {
  $('forceDays').value = row ? row.value : 30;
  $('forceNow').textContent = row
    ? 'Now: ' + row.value + (row.value === 1 ? ' day' : ' days') + ', last changed ' + new Date(row.updated_at).toLocaleDateString() + '.'
    : 'Not set up in the database yet (migration 0011): the game uses 30 days.';
};
async function loadForceDays() {
  const { data, error } = await sb.from('game_settings').select('value,updated_at').eq('key', 'force_update_days').maybeSingle();
  if (error) { $('forceMsg').textContent = 'Not available yet: ' + error.message; return; }
  showForceDays(data);
}
$('saveForce').addEventListener('click', async () => {
  const raw = String($('forceDays').value).trim(), v = Number(raw);
  if (raw === '' || !Number.isInteger(v) || v < 0 || v > 180) { $('forceMsg').textContent = 'Choose a whole number from 0 to 180.'; return; }
  const { data, error } = await sb.from('game_settings').update({ value: v, updated_at: new Date().toISOString() }).eq('key', 'force_update_days').select('value,updated_at');
  if (error) { $('forceMsg').textContent = 'Not saved: ' + error.message; return; }
  if (!data || !data.length) { $('forceMsg').textContent = 'Not saved: only the owner\'s account can change this.'; return; }
  showForceDays(data[0]);
  $('forceMsg').textContent = 'Saved. Every game uses it the next time it opens.';
});

// ---- Merchants (0.6.81): prices (SPEC-020), traffic (SPEC-023) and guards (SPEC-021). Game settings everyone can read
// and only the owner can change; they hold nothing about any player. Each game picks them up the next time it opens.
// A price row is mp_<thing> (the child buys) or ms_<thing> (the child sells): gem price x 100 + amount.
const PRICE_ROWS = [
  ['mp_castle_stone', 'Castle Stone', 310], ['mp_roof_tile', 'Roof Tile', 206], ['mp_roof_tile_blue', 'Blue Roof Tile', 206], ['mp_wood_floor', 'Wood Floor', 208],
  ['mp_pale_stone', 'Pale Stone', 310], ['mp_sandstone', 'Sandstone', 310], ['mp_dark_stone', 'Dark Stone', 310], ['mp_slate_roof', 'Slate Roof', 310],
  ['mp_window', 'Window', 306], ['mp_iron_bars', 'Iron Bars', 306],
  ['mp_pick', 'Pickaxe', 401], ['mp_wood_sword', 'Wooden Sword', 501], ['mp_leather_armor', 'Leather Armour', 801], ['mp_iron_sword', 'Iron Sword', 1501], ['mp_iron_helmet', 'Iron Helmet', 1501], ['mp_gold_sword', 'Gold Sword', 3001],
  ['ms_dirt', 'Dirt (the child sells)', 108], ['ms_stone', 'Stone (the child sells)', 106], ['ms_castle_stone', 'Castle Stone (the child sells)', 106], ['mp_parts', 'Each monster part (the child sells)', 101],
];
const FIXED_ONE = k => k === 'mp_parts' || ['pick', 'wood_sword', 'leather_armor', 'iron_sword', 'iron_helmet', 'gold_sword'].some(g => k === 'mp_' + g);
const GUARD_KEYS = ['guard_max', 'guard_step1', 'guard_step2', 'guard_step3', 'guard_step4'], GUARD_DEFAULT = [4, 30, 40, 50, 58];
function priceTable(map) {
  $('priceRows').innerHTML = PRICE_ROWS.map(([k, name, start]) => {
    const v = map[k] || start, gems = Math.floor(v / 100), n = v % 100;
    return `<tr><td>${name}</td><td><input data-k="${k}" data-f="n" type="number" min="1" max="64" value="${n}" style="max-width:64px"${FIXED_ONE(k) ? ' disabled' : ''}></td>` +
      `<td><input data-k="${k}" data-f="g" type="number" min="1" max="500" value="${gems}" style="max-width:70px"></td><td class="muted">${Math.floor(start / 100)} gems for ${start % 100}</td></tr>`;
  }).join('');
}
const showGuardSteps = () => {
  const v = GUARD_KEYS.map(k => Math.round(Number($(k).value)));
  const steps = v.slice(1);
  while (steps.length < 6) steps.push(steps[steps.length - 1] + 8);
  $('guardInfo').textContent = v[0] ? 'Guards: ' + steps.slice(0, v[0]).map((s, i) => (i + 1) + ' from ' + s + ' gems').join(', ') + '.' : 'Guards are off.';
};
async function loadMerchantCards() {
  const { data, error } = await sb.from('game_settings').select('key,value');
  if (error) { $('priceMsg').textContent = $('trafficMsg').textContent = $('guardMsg').textContent = 'Not available yet: ' + error.message; return; }
  const map = {};
  for (const r of data || []) map[r.key] = r.value;
  priceTable(map);
  $('cartsMax').value = map.carts_max || 6;
  GUARD_KEYS.forEach((k, i) => { $(k).value = map[k] !== undefined ? map[k] : GUARD_DEFAULT[i]; });
  showGuardSteps();
  if (map.carts_max === undefined) $('trafficMsg').textContent = 'Not set up in the database yet (migration 0012): the game uses 6.';
}
async function saveRows(rows, msgId) {
  const now = new Date().toISOString();
  for (const [key, value] of rows) {
    const { data, error } = await sb.from('game_settings').update({ value, updated_at: now }).eq('key', key).select('value');
    if (error) { $(msgId).textContent = 'Not saved: ' + error.message; return false; }
    if (!data || !data.length) { $(msgId).textContent = 'Not saved: only the owner\'s account can change this (or migration 0012 is not applied yet).'; return false; }
  }
  return true;
}
$('savePrices').addEventListener('click', async () => {
  const rows = [];
  for (const [k] of PRICE_ROWS) {
    const n = FIXED_ONE(k) ? 1 : Math.round(Number(document.querySelector(`[data-k="${k}"][data-f="n"]`).value));
    const g = Math.round(Number(document.querySelector(`[data-k="${k}"][data-f="g"]`).value));
    if (!(n >= 1 && n <= 64 && g >= 1 && g <= 500)) { $('priceMsg').textContent = 'Each amount must be 1 to 64 and each price 1 to 500 gems.'; return; }
    rows.push([k, g * 100 + n]);
  }
  if (await saveRows(rows, 'priceMsg')) $('priceMsg').textContent = 'Saved. Merchants show the new prices the next time a game opens.';
});
$('saveTraffic').addEventListener('click', async () => {
  const v = Math.round(Number($('cartsMax').value));
  if (!(v >= 1 && v <= 20)) { $('trafficMsg').textContent = 'Choose a number from 1 to 20.'; return; }
  if (await saveRows([['carts_max', v]], 'trafficMsg')) $('trafficMsg').textContent = 'Saved: at most ' + v + ' carts on screen, the next time a game opens.';
});
for (const k of GUARD_KEYS) $(k).addEventListener('input', showGuardSteps);
$('saveGuards').addEventListener('click', async () => {
  const v = GUARD_KEYS.map(k => Math.round(Number($(k).value)));
  if (!(v[0] >= 0 && v[0] <= 6)) { $('guardMsg').textContent = 'The most guards must be 0 to 6.'; return; }
  if (!v.slice(1).every((n, i, a) => n >= 1 && n <= 500 && (i === 0 || n > a[i - 1]))) { $('guardMsg').textContent = 'Each step must be 1 to 500 gems and bigger than the one before.'; return; }
  if (await saveRows(GUARD_KEYS.map((k, i) => [k, v[i]]), 'guardMsg')) $('guardMsg').textContent = 'Saved. Carts get their guards the next time a game opens.';
});

// Quiz badge milestones (0.6.78) moved to the Badges card in 0.6.133 (SPEC-070): market_settings badge_quiz_1 to 5, logged

// ---- Quiz friends report (0.6.65). Read from the signed-in account's own cloud save: the database shows an account
// nothing but its own save. It holds counts only: how many questions were seen and answered right. Loaded separately,
// so a problem here cannot break the rest of the dashboard.
function quizReportHtml(save) {
  let q = null;
  try { q = JSON.parse(save).quiz; } catch (e) {}
  const n = x => Number.isInteger(x) && x >= 0 ? x : 0;
  const part = k => { const c = (q && q[k]) || {}; return { opened: n(c.opened), first: n(c.first), later: n(c.later) }; };
  const math = part('math'), words = part('words');
  const all = { opened: math.opened + words.opened, first: math.first + words.first, later: math.later + words.later };
  if (!all.opened) return 'No quiz questions yet in the game saved to the cloud.';
  const day = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '-';
  const pct = c => c.opened ? Math.round((c.first + c.later) / c.opened * 100) + '%' : '-';
  const row = (name, c) => `<tr><td>${name}</td><td>${c.opened}</td><td>${c.first}</td><td>${c.later}</td><td>${Math.max(0, c.opened - c.first - c.later)}</td><td>${pct(c)}</td></tr>`;
  return `<table id="quizReportTable"><tr><th></th><th>Seen</th><th>Right first time</th><th>Right after a retry</th><th>Not finished</th><th>Answered right</th></tr>` +
    row('Maths', math) + row('Words', words) + row('All', all) + `</table>` +
    `<div class="muted" style="margin-top:6px">First question on ${esc(day(q.since))}, last on ${esc(day(q.last))}. Only these counts are kept, not the questions or the answers. The report is part of the cloud save: deleting the cloud save deletes it here.</div>`;
}
async function loadQuizReport() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  const { data, error } = await sb.from('cloud_saves').select('save,updated_at').eq('user_id', session.user.id).maybeSingle();
  if (error) { $('quizReport').textContent = 'Report not available: ' + error.message; return; }
  if (!data || !data.save) { $('quizReport').textContent = 'No cloud save for this account yet. In the game, open the parent area, sign in and press Save now. The report for one device is always in that game\'s parent area.'; return; }
  $('quizReport').innerHTML = quizReportHtml(data.save) + `<div class="muted">Cloud save last updated ${esc(new Date(data.updated_at).toLocaleString())}.</div>`;
}

// ---- Enemy debug log. Loaded separately, so a problem here cannot break the rest of the dashboard ----
async function loadDebugLog() {
  $('debugErr').textContent = '';
  const [purge, keep, rows] = await Promise.all([
    sb.rpc('purge_debug_log'),   // deletes entries older than the chosen number of days
    sb.from('debug_settings').select('retention_days').eq('id', 1).maybeSingle(),
    sb.from('debug_log').select('created_at,kind,version,world_id,x,y,z,detail').order('created_at', { ascending: false }).limit(200),
  ]);
  if (purge.error) $('debugErr').textContent = 'Could not delete old entries: ' + purge.error.message;
  if (keep.error || rows.error) {
    $('debugErr').textContent = 'Enemy log not available: ' + ((keep.error || rows.error).message);
    $('debugLog').innerHTML = '';
    return;
  }
  if (keep.data) $('keepDays').value = String(keep.data.retention_days);
  $('debugLog').innerHTML = rows.data.length
    ? `<table><tr><th>When</th><th>Kind</th><th>Instance (world)</th><th>Position (x, y, z)</th><th>Detail</th><th>Version</th></tr>` +
      rows.data.map(r => `<tr><td>${esc(new Date(r.created_at).toLocaleString())}</td><td>${esc(r.kind)}</td><td>${esc(r.world_id || '-')}</td><td>${esc(r.x)}, ${esc(r.y)}, ${esc(r.z)}</td><td>${esc(r.detail)}</td><td>${esc(r.version)}</td></tr>`).join('') +
      `</table>`
    : '<div class="muted">No entries.</div>';
}
$('saveKeep').addEventListener('click', async () => {
  const { error } = await sb.from('debug_settings').upsert({ id: 1, retention_days: Number($('keepDays').value) });
  if (error) $('debugErr').textContent = error.message; else loadDebugLog();
});
$('purgeLog').addEventListener('click', async () => {
  const { data, error } = await sb.rpc('purge_debug_log');
  if (error) { $('debugErr').textContent = error.message; return; }
  $('debugErr').textContent = '';
  $('debugErr').textContent = 'Deleted ' + data + ' old entries.';
  loadDebugLog();
});

function renderStats(events, errors) {
  const now = Date.now();
  const within = d => now - new Date(d.created_at).getTime() < d.ms;
  const last24 = events.filter(e => now - new Date(e.created_at).getTime() < DAY);
  const last7 = events.filter(e => now - new Date(e.created_at).getTime() < 7 * DAY);
  const uniq = arr => new Set(arr.map(e => e.player_id).filter(Boolean)).size;
  const startsWeek = last7.filter(e => e.kind === 'game_started').length;

  todaySet('active', { n: uniq(last7), sub: 'Different visits in the last 7 days' });   // SPEC-154 (SPEC-149's active players replace it once built)
  $('stats').innerHTML = [
    ['Visits today', uniq(last24)],
    ['Visits this week', uniq(last7)],
    ['Game starts this week', startsWeek],
    ['Errors (latest 100)', errors.length],
  ].map(([label, n]) => `<div class="stat card"><b>${n}</b><span>${esc(label)}</span></div>`).join('');

  // Events per day, last 14 days
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now - i * DAY);
    const key = d.toISOString().slice(0, 10);
    days.push({ key, n: 0 });
  }
  const idx = Object.fromEntries(days.map((d, i) => [d.key, i]));
  const perDayPlayers = days.map(() => new Set());
  for (const e of events) {
    const k = e.created_at.slice(0, 10);
    if (k in idx && e.player_id) perDayPlayers[idx[k]].add(e.player_id);
  }
  days.forEach((d, i) => d.n = perDayPlayers[i].size);
  const max = Math.max(1, ...days.map(d => d.n));
  $('daily').innerHTML = days.map(d =>
    `<div><span style="width:52px">${d.key.slice(5)}</span><i style="width:${(d.n / max) * 70}%"></i><span>${d.n}</span></div>`
  ).join('');

  // Most common events, last 7 days
  const counts = {};
  for (const e of last7) counts[e.kind] = (counts[e.kind] || 0) + 1;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const maxC = Math.max(1, ...top.map(t => t[1]));
  $('kinds').innerHTML = top.length
    ? top.map(([k, n]) => `<div><span style="width:160px">${esc(k)}</span><i style="width:${(n / maxC) * 60}%"></i><span>${n}</span></div>`).join('')
    : '<div class="muted">No events yet.</div>';
}

function renderPlayers(events) {
  const players = {};
  for (const e of events) {               // newest first
    if (!e.player_id) continue;
    let p = players[e.player_id];
    if (!p) p = players[e.player_id] = { id: e.player_id, first: e.created_at, last: e.created_at, version: e.version, starts: 0, kills: 0, powers: 0 };
    if (e.created_at < p.first) p.first = e.created_at;
    if (e.kind === 'game_started') p.starts++;
    if (e.kind === 'enemy_defeated') p.kills++;
    if (e.kind === 'power_up') p.powers++;
  }
  const list = Object.values(players).sort((a, b) => b.last.localeCompare(a.last));
  $('players').innerHTML = list.length
    ? `<table><tr><th>Visit</th><th>Last seen</th><th>Games started</th><th>Enemies defeated</th><th>Power-ups</th><th>Version</th></tr>` +
      list.map(p => `<tr data-pid="${esc(p.id)}" style="cursor:pointer;${p.id === selectedPid ? 'background:var(--line)' : ''}"><td>${esc(p.id.slice(0, 8))}</td><td>${esc(new Date(p.last).toLocaleString())}</td><td>${p.starts}</td><td>${p.kills}</td><td>${p.powers}</td><td>${esc(p.version)}</td></tr>`).join('') +
      `</table><div class="muted" style="margin-top:6px">Tap a visit to see what happened. A visit is one opening of the game. Visits are not linked to each other or to a child.</div>`
    : '<div class="muted">No visits in the last 14 days.</div>';
}

function renderDetail() {
  if (!selectedPid) { $('playerDetail').innerHTML = ''; return; }
  const rows = allEvents.filter(e => e.player_id === selectedPid).slice(0, 100);
  $('playerDetail').innerHTML = rows.length
    ? `<table><tr><th>When</th><th>What</th><th>Detail</th><th>Version</th></tr>` +
      rows.map(e => `<tr><td>${esc(new Date(e.created_at).toLocaleString())}</td><td>${esc(e.kind)}</td><td>${esc(e.detail || '')}</td><td>${esc(e.version)}</td></tr>`).join('') + `</table>`
    : '<div class="muted">No activity for this visit in the last 14 days.</div>';
}
$('players').addEventListener('click', e => {
  const row = e.target.closest('tr[data-pid]');
  if (!row) return;
  selectedPid = row.dataset.pid;
  renderPlayers(allEvents);
  renderDetail();
});

function renderErrors(errors) {
  $('errors').innerHTML = errors.length
    ? `<table><tr><th>When</th><th>Version</th><th>Where</th><th>Message</th></tr>` +
      errors.map(e => `<tr><td>${esc(new Date(e.created_at).toLocaleString())}</td><td>${esc(e.version)}</td><td>${esc(e.where_seen)}</td><td>${esc(e.message)}${e.stack ? `<details><summary class="muted">stack</summary><pre style="white-space:pre-wrap;font-size:11px">${esc(e.stack)}</pre></details>` : ''}</td></tr>`).join('') +
      `</table>`
    : '<div class="muted">No errors recorded. 🎉</div>';
}

// ---- Games that failed to start (0.6.144) ----
// One row per game version: games that stopped while starting, games still not started after 90 seconds, the last one,
// and the error seen most. Reports moved in by the website's backup are counted too (via 'backup').
// ---- Cloud save size (0.6.182, Nick's request of 6 Dec 2026) ----
// The game's cloud_save_size records: "main|slot P% LETTERS near|too-big|failed". A warning line when any save was refused or
// too big; then one row per world (its code, the largest share seen, how many records, the newest outcome and day).
function cloudSizeRows(rows) {
  const by = new Map();
  for (const r of rows || []) {
    const m = /^(main|slot) (\d+)% (\d+) (near|too-big|failed)$/.exec(r.detail || '');
    if (!m) continue;
    const k = r.world_id || '?', o = by.get(k) || { world: k, pct: 0, n: 0, bad: 0, last: null, outcome: '' };
    o.n++; o.pct = Math.max(o.pct, +m[2]); if (m[4] !== 'near') o.bad++;
    if (!o.last || r.created_at > o.last) { o.last = r.created_at; o.outcome = m[4]; }
    by.set(k, o);
  }
  return [...by.values()].sort((a, b) => b.bad - a.bad || b.pct - a.pct);
}
function cloudSizeHtml(list) {
  if (!list.length) return 'No cloud save came near the limit.';
  const bad = list.filter(x => x.bad).length;
  return (bad ? `<div class="err" style="margin-bottom:6px">${bad} world(s) had a cloud save refused or too big. Time to raise the limit or slim the save.</div>` : '') +
    '<table><tr><th>World</th><th>Largest</th><th>Records</th><th>Refused or too big</th><th>Newest</th></tr>' +
    list.map(x => `<tr><td>${esc(x.world)}</td><td>${x.pct}%</td><td>${x.n}</td><td>${x.bad}</td><td>${esc(x.outcome)}, ${esc(new Date(x.last).toLocaleDateString())}</td></tr>`).join('') + '</table>';
}
async function loadCloudSizes() {
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const { data, error } = await sb.from('game_events').select('created_at,world_id,detail').eq('kind', 'cloud_save_size').gte('created_at', since).order('created_at', { ascending: false }).limit(2000);
  if (error) throw error;
  $('cloudSizes').innerHTML = cloudSizeHtml(cloudSizeRows(data));
}
// ---- end of cloud save size ----
async function loadStartFails() {
  const since = new Date(Date.now() - 14 * DAY).toISOString();
  const { data, error } = await sb.from('game_errors').select('created_at,seen_at,version,message,where_seen,via,player_id')
    .like('where_seen', 'startup%').gte('created_at', since).order('created_at', { ascending: false }).limit(2000);
  if (error) { $('startFails').textContent = 'Not available: ' + error.message + ' (needs migration 0035)'; return; }
  $('startFails').innerHTML = startFailTable(data);
  fetch('/api/report-sync?count=1').then(r => r.json()).then(j => {
    $('backupWaiting').textContent = j.waiting ? j.waiting + ' report(s) waiting in the website\'s backup.' : 'Nothing waiting in the website\'s backup.';
  }, () => { $('backupWaiting').textContent = 'The website\'s backup could not be asked.'; });
}
function startFailTable(rows) {
  const by = new Map();
  for (const r of rows) {
    const v = r.version || '?', g = by.get(v) || { v, stopped: new Set(), slow: new Set(), last: '', backup: 0, msgs: new Map() };
    const when = r.seen_at || r.created_at;
    (r.where_seen === 'startup slow' ? g.slow : g.stopped).add(r.player_id || when);   // one game is one visit code
    if (when > g.last) g.last = when;
    if (r.via === 'backup') g.backup++;
    if (r.where_seen !== 'startup slow') g.msgs.set(r.message, (g.msgs.get(r.message) || 0) + 1);
    by.set(v, g);
  }
  if (!by.size) return '<div class="muted">No game failed to start. 🎉</div>';
  const list = [...by.values()].sort((a, b) => b.last.localeCompare(a.last));
  return '<table><tr><th>Version</th><th>Stopped while starting</th><th>Not started after 90 s</th><th>Last one</th><th>Error seen most</th><th>Via backup</th></tr>' +
    list.map(g => { const top = [...g.msgs].sort((a, b) => b[1] - a[1])[0]; return `<tr><td>${esc(g.v)}</td><td>${g.stopped.size}</td><td>${g.slow.size}</td><td>${esc(new Date(g.last).toLocaleString())}</td><td>${top ? esc(top[0]) : ''}</td><td>${g.backup}</td></tr>`; }).join('') +
    '</table>';
}
$('backupMove').addEventListener('click', async () => {
  $('backupWaiting').textContent = 'Moving...';
  try {
    const j = await (await fetch('/api/report-sync', { method: 'POST' })).json();
    $('backupWaiting').textContent = j.error ? 'Could not move them: ' + j.error : `Moved ${j.moved}; ${j.waiting} still waiting.`;
    if (!j.error) loadStartFails().catch(() => {});
  } catch (e) { $('backupWaiting').textContent = 'Could not move them: ' + e.message; }
});

$('refresh').addEventListener('click', load);
$('clearErrors').addEventListener('click', async () => {
  if (!await askBox('Clear all recorded errors? This cannot be undone.')) return;
  const { error } = await sb.from('game_errors').delete().gt('id', 0);
  if (error) $('loadErr').textContent = error.message; else load();
});

// 0.6.207 (Nick's report of 8 Dec 2026): the sign-in service also says "signed in" when the tab comes back into view, when the
// session is refreshed and when a step-2 code passes. Each of those ran load(), which started step 2 over: the set-up made a new
// key, so the code from the app (made with the first key) was refused. While the second-step screen is open, keep it as it is.
sb.auth.onAuthStateChange((_evt, session) => { if (!session) { show('signin'); return; } if (s2Keep(session)) return; load(); });
// ---- The parents page (SPEC-084) ----
// The page a visitor sees before signing in is in www/admin.html, readable without this code. Here: the records of the
// page (parent_landing: page seen with the name of the site the visitor came from, each part seen once a visit, taps by
// name, a question opened, sign-in started with the way in, and the kind of device), the free account button, the
// Support block while Offers in For grown-ups is on, and "What the parent portal can do" for a signed-in grown-up.
// No cookie, nothing stored on the device, no IP address, nothing typed, nothing that links two visits.
let landingOn = false;
const landingPeek = () => new URLSearchParams(location.search).has('page');
function landingRec(what, x) {
  try { sb.from('game_events').insert({ kind: 'parent_landing', version: 'web', detail: `${what} ${x} ${portalDevice()}` }).then(() => {}, () => {}); } catch (e) {}
}
function landingFrom() {
  try { if (!document.referrer) return 'direct'; return new URL(document.referrer).hostname.replace(/^www\./, '').slice(0, 60) || 'direct'; } catch (e) { return 'direct'; }
}
async function landingSupport() {
  // A4's Support block: only while Offers in For grown-ups is on (the page itself has no Support block)
  try {
    const { data } = await sb.from('market_settings').select('key,value').eq('key', 'buy_live');
    if (!data || !data[0] || Number(data[0].value) !== 1) return;
    const list = await (await fetch('/data/portal.json', { cache: 'no-cache' })).json();
    const p = list.parts.find(x => x.id === 'support'), box = document.querySelector('#landing .lparts');
    if (!p || !box || box.querySelector('[data-lportal="support"]')) return;
    box.insertAdjacentHTML('beforeend', `<div class="lpart" data-lportal="support"><h3>${esc(p.name)}</h3><p>${esc(p.line)}</p></div>`);
    const n = document.getElementById('lpartsLine'); if (n && n.dataset.six) n.textContent = n.dataset.six;
    let nums = {}; try { nums = await sb.from('market_settings').select('key,value').in('key', TUTOR_KEYS); } catch (e) {}   // SPEC-138: the tutoring row
    landingPlans({ ...list.plans, list: plansWithTutor(list.plans.list, Object.fromEntries(((nums && nums.data) || []).map(r => [r.key, Number(r.value)]))) });
  } catch (e) {}
}
// A7, Plans for families (SPEC-084 with SPEC-100): only while offers are on. Prices are Google Play's for the visitor's
// country, read from the server; no Buy button and no payment here: each button opens step 1 with that plan picked.
async function landingPlans(L) {
  const box = document.getElementById('landingPlans'); if (!box || !L || box.dataset.done) return;
  box.dataset.done = '1';
  const country = funnelGuessCountry(), cards = [];
  for (const p of L.list) {
    const price = p.product ? await funnelPrice(p.product, country) : null;
    cards.push(`<div class="fplan${p.recommended ? ' rec' : ''}"><b>${esc(p.name)}</b>${p.recommended ? ' <span class="tag">Recommended</span>' : ''}` +
      `<span class="fprice">${p.product ? (price ? esc(price) + (p.per === 'month' ? ' a month' : ' once') : esc(L.noPrice)) : 'Free'}</span>` +
      `<ul>${p.gives.map(g => `<li>${esc(g)}</li>`).join('')}</ul><button data-lplan="${p.id}" data-ltap="plan_${p.id}">${esc(p.button)}</button></div>`);
  }
  box.innerHTML = `<section data-lpart="A7"><h2>Plans for families who want to support the game</h2><p>${esc(L.line)}</p><div class="fplans">${cards.join('')}</div>` +
    `<p class="muted">You choose after making your free parent account. Pay in the Android app. ${esc(L.proceeds)} ${esc(L.afford)}</p></section>`;
  landingRec('part', 'A7');
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-lplan], [data-ltap="ready_make_account"]');
  if (!b) return;
  e.preventDefault();
  const id = b.dataset.lplan || 'free';
  if (b.dataset.lplan) landingRec('signin', id === 'free' ? 'start_free' : 'choose_' + id); else landingRec('signin', 'make_account');
  funnelOpen(b.dataset.lplan ? (id === 'free' ? 'start_free' : 'choose_' + id) : 'make_account', id);
});
function landingStart() {
  if (landingOn) return;
  landingOn = true;
  landingRec('seen', landingFrom());
  const seen = new Set();
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => { for (const e of es) { const k = e.target.dataset.lpart; if (e.isIntersecting && !seen.has(k)) { seen.add(k); landingRec('part', k); io.unobserve(e.target); } } }, { threshold: 0.35 });
    document.querySelectorAll('#landing [data-lpart]').forEach(el => io.observe(el));
  }
  document.getElementById('landing').addEventListener('click', e => {
    const t = e.target.closest('[data-ltap]'); if (t) landingRec('tap', t.dataset.ltap);
  });
  document.querySelectorAll('#landing details[data-q]').forEach(d => d.addEventListener('toggle', () => { if (d.open) landingRec('question', d.dataset.q); }));
  landingSupport();
}
document.getElementById('makeAccount').addEventListener('click', () => {
  // SPEC-100: Make a free parent account opens the sign-up steps (parent_landing hands over to signup_step here)
  landingRec('signin', 'make_account');
  funnelOpen('make_account');
});
// 0.6.213 (Nick, 9 Dec 2026): the card is for sign-ups; the top bar's Sign in (href #signin) opens the sign-in part
function landingPart(signin) {
  $('signupPart').classList.toggle('hide', !!signin); $('signinPart').classList.toggle('hide', !signin);
  $('signinMsg').textContent = ''; $('signinErr').textContent = '';
}
document.querySelectorAll('a[href="#signin"]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); landingPart(true); $('signin').scrollIntoView({ block: 'center' }); }));
document.getElementById('toSignup').addEventListener('click', e => { e.preventDefault(); landingPart(false); });
if (location.hash === '#signin') landingPart(true);
document.getElementById('googleIn').addEventListener('click', () => landingRec('signin', 'google'));
document.getElementById('sendCode').addEventListener('click', () => { if ($('email').value.trim()) landingRec('signin', 'email'); });
// ---- end of the parents page ----

// ---- Parent sign-up steps (0.6.203, SPEC-100 parts A to D and I) ----
// Seven steps with a step bar, Back and the main button on the right: 1 Account, 2 Plan, 4 Pay, 5 Connect your children,
// 6 Your child's spending, 3 Keep your account safe (last since 0.6.213, Nick's wish), 7 You're all set. Steps 2 and 4 show only while Offers in For
// grown-ups (buy_live) is on; 5 and 6 are parts F and G (0.6.208, block "Connect your children"). The step reached is kept on the
// server (parent_profiles, migration 0048), so a grown-up who leaves comes back to it. Grown-ups who had an account
// before never see these steps. Records: signup_step (shown or done, the step, the plan, the way in, the device kind).
// The mobile number is only kept (Nick, 8 Dec 2026): no texts, no code check.
const AGREED = { terms: '11 December 2026', privacy: '15 December 2026' };   // the "Last updated" dates of the two pages (parents-page.test.mjs checks)
const FUNNEL_NAMES = { 1: 'Make your free parent account', 2: 'Choose your plan', 3: 'Keep your account safe', 4: 'Pay', 5: 'Connect your children', 6: "Your child's spending", 7: "You're all set", 9: 'What to teach' };   // 9: SPEC-121 (between 6 and 7)
let funnelWay = 'make_account', funnelPlan = 'free', funnelPrices = null, funnelCountry = '';
function funnelRec(what, step, plan) {
  try { sb.from('game_events').insert({ kind: 'signup_step', version: 'web', detail: `${what} ${step} ${plan || funnelPlan} ${funnelWay} ${portalDevice()}` }).then(() => {}, () => {}); } catch (e) {}
}
const funnelOffers = () => PORTAL_CFG.buyLive === 1;
const funnelSteps = plan => [1, ...(funnelOffers() ? [2] : []), ...(funnelOffers() && plan && plan !== 'free' ? [4] : []), 5, 6, 9, 7];   // 0.6.215: no second step in the sign-up (Account); 9: What to teach (SPEC-121)
function funnelBar(step, plan) {
  const list = funnelSteps(plan), i = list.indexOf(step) + 1;
  const bar = $('funnelBar');
  bar.innerHTML = `<div class="fbar" role="progressbar" aria-valuemin="1" aria-valuemax="${list.length}" aria-valuenow="${i}" aria-label="Step ${i} of ${list.length}">` +
    list.map((s, k) => `<i class="${k < i ? 'on' : ''}"></i>`).join('') + `</div><div class="muted">Step ${i} of ${list.length}: ${esc(FUNNEL_NAMES[step])}</div>`;
  bar.classList.remove('hide');
}
// The country for prices: from the browser's language (en-CA), Canada when it cannot tell
function funnelGuessCountry() {
  for (const l of navigator.languages || [navigator.language || '']) { const m = /-([A-Z]{2})$/i.exec(l || ''); if (m) return m[1].toUpperCase(); }
  return 'CA';
}
async function funnelPlans() {
  if (!PORTAL) { try { PORTAL = await (await fetch('/data/portal.json', { cache: 'no-cache' })).json(); } catch (e) { return null; } }
  if (PORTAL.plans && !PORTAL.plans.tutorDone) {   // SPEC-138: each plan's tutoring talks, from the owner's numbers (read once)
    PORTAL.plans.tutorDone = true;
    try { const { data } = await sb.from('market_settings').select('key,value').in('key', TUTOR_KEYS); PORTAL.plans.list = plansWithTutor(PORTAL.plans.list, Object.fromEntries((data || []).map(r => [r.key, Number(r.value)]))); } catch (e) {}
  }
  return PORTAL.plans;
}
// Google Play's price for the country, from the server; null when it cannot be read (nothing is guessed)
async function funnelPrice(product, country) {
  if (!product) return null;
  if (!funnelPrices) { try { const { data } = await sb.from('product_prices').select('product_id,country,currency,cents'); funnelPrices = data || []; } catch (e) { funnelPrices = []; } }
  const p = funnelPrices.find(r => r.product_id === product && r.country === country);
  return p ? new Intl.NumberFormat(navigator.language || 'en-CA', { style: 'currency', currency: p.currency }).format(p.cents / 100) : null;
}
function funnelShow(html, step, plan) {
  show('funnel'); funnelBar(step, plan);
  $('funnelBody').innerHTML = html;
  window.scrollTo(0, 0);
  funnelRec('shown', step, plan);
}
const fBtns = (back, main, label) => `<div class="fbtns">${back ? `<button class="secondary" data-fn="${back}">Back</button>` : '<span></span>'}<button data-fn="${main}">${esc(label)}</button></div>`;
const agreeLine = '<p class="muted">By continuing, you confirm you are the parent or guardian (18 or older) and agree to the <a href="/terms.html">terms of use</a> and <a href="/privacy.html">privacy policy</a>.</p>';

// Step 1 (signed out): Continue with Google, or first name, email and a code; an optional mobile number; one news box
async function funnelOpen(way, plan) {
  funnelWay = way || 'make_account'; funnelPlan = plan || 'free'; funnelCountry = funnelCountry || funnelGuessCountry();
  try { const { data } = await sb.from('market_settings').select('key,value').eq('key', 'buy_live'); PORTAL_CFG.buyLive = Number(((data || [])[0] || {}).value || 0); } catch (e) {}
  let country = '';
  if (funnelOffers()) {
    const names = new Intl.DisplayNames([navigator.language || 'en'], { type: 'region' });
    country = `<p class="muted">Prices for <b id="fCountryName">${esc(names.of(funnelCountry) || funnelCountry)}</b> <a href="#" data-fn="country">(change)</a></p>`;
  }
  funnelShow(`<div class="card fcard"><h2>Make your free parent account</h2>
    <p>Free. No card needed. The game plays fully without an account.</p>
    <p><button id="fGoogle" class="secondary gbtn">Continue with Google</button></p>
    <div class="muted">Or with your email. No password: we email you a 6-digit code.</div>
    <label>First name<input id="fFirst" autocomplete="given-name" maxlength="40"></label>
    <label>Email<input id="fEmail" type="email" autocomplete="email"></label>
    <label>Mobile number (optional)<input id="fMobile" type="tel" autocomplete="tel" maxlength="20"></label>
    <div class="muted">Later, if you choose, we may text you your child's progress. We send no texts now, and the number is used for nothing else. You can remove it any time in Account.</div>
    <label class="fcheck"><input type="checkbox" id="fNews"> Send me news about the game</label>
    ${country}<div id="fCodeRow" class="row hide"><input id="fCode" inputmode="numeric" autocomplete="one-time-code" placeholder="6-digit code" aria-label="6-digit code"><button data-fn="verify">Continue</button></div>
    <div id="fMsg" class="muted"></div><div id="fErr" class="err"></div>
    ${fBtns('landing', 'email', 'Email me a code')}${agreeLine}</div>`, 1, funnelPlan);
}
function funnelPending() {
  return { first: ($('fFirst').value || '').trim().slice(0, 40), mobile: ($('fMobile').value || '').trim().slice(0, 20), news: !!$('fNews').checked,
    country: funnelCountry, plan: funnelPlan, way: funnelWay, terms: AGREED.terms, privacy: AGREED.privacy };
}
// After step 1: the grown-up's row, made once for a new account from what step 1 held (the sign-up's own details, or for
// Google what was typed before going to Google, kept for this tab only and removed straight after)
async function funnelProfile(session) {
  let mine = null;
  try { const r = await sb.rpc('signup_mine'); if (!r.error) mine = r.data && r.data.user_id ? r.data : null; } catch (e) { return null; }
  if (mine) { funnelPlan = mine.plan; funnelWay = mine.way || funnelWay; funnelCountry = mine.country || funnelCountry; return mine; }
  let p = session.user.user_metadata && session.user.user_metadata.signup;
  try { const t = sessionStorage.getItem('drenerics.signup'); if (t) { p = p || JSON.parse(t); sessionStorage.removeItem('drenerics.signup'); } } catch (e) {}
  if (!p) return null;
  const first = p.first || (session.user.user_metadata || {}).given_name || ((session.user.user_metadata || {}).full_name || '').split(' ')[0] || '';
  const { data, error } = await sb.rpc('signup_begin', { p_first: first, p_mobile: p.mobile || '', p_country: p.country || '', p_news: !!p.news, p_plan: p.plan || 'free', p_way: p.way || 'make_account', p_terms: p.terms || AGREED.terms, p_privacy: p.privacy || AGREED.privacy });
  if (error || !data || !data.user_id) return null;   // an account from before: no sign-up steps
  funnelPlan = data.plan; funnelWay = data.way || funnelWay; funnelCountry = data.country || funnelCountry;
  funnelRec('done', 1, data.plan);
  // the sign-up's details are kept in parent_profiles only: take them off the sign-in service's own record
  if (session.user.user_metadata && session.user.user_metadata.signup) sb.auth.updateUser({ data: { signup: null } }).then(() => {}, () => {});
  return data;
}
async function funnelGo(step, plan) {
  const { data } = await sb.rpc('signup_set', { p_step: step, p_plan: plan || null });
  return data;
}
// Where the grown-up is: shows their step and answers true, or false once the steps are done (the portal opens)
async function funnelHold(session, prof) {
  await portalStart();
  let step = prof.step, plan = prof.plan;
  // 0.6.213 (Nick, 9 Dec 2026: "Having the authenticator should be the end of the signup flow"): Keep your account safe
  // (step 3, the second step) now comes after Your child's spending, just before You're all set. Step numbers are kept.
  if (step === 2) { if (funnelOffers()) { await funnelPlanStep(plan); return true; } step = 4; await funnelGo(4); }
  if (step === 4 && payResult && payResult.ok) { payResult = null; funnelRec('done', 4, plan); step = 5; await funnelGo(5); }
  if (step === 4) {
    if (funnelOffers() && plan !== 'free') {
      await funnelPayStep(plan);
      if (payResult && !payResult.ok && $('payMsg')) { payResult = null; $('payMsg').textContent = "The payment didn't go through. Nothing was charged."; }
      return true;
    }
    step = 5; await funnelGo(5);
  }
  if (step === 5) { await kidsStep(plan); return true; }   // part F
  if (step === 6) { await spendStep(plan); return true; }   // part G
  if (step === 9) { await teachStep(plan); return true; }   // SPEC-121: What would you like to teach?
  if (step === 3) { step = 7; await funnelGo(7); }   // 0.6.215: the second step is no longer a sign-up step (optional, in Account)
  if (step === 7) { await funnelDoneStep(prof, plan); return true; }
  return false;
}
async function funnelPlanStep(plan) {
  const P = await funnelPlans(); if (!P) return;
  const cards = [];
  for (const p of P.list) {
    const price = p.product ? await funnelPrice(p.product, funnelCountry) : null;
    cards.push(`<label class="fplan${p.recommended ? ' rec' : ''}"><input type="radio" name="fPlan" value="${p.id}"${p.id === plan ? ' checked' : ''}>` +
      `<b>${esc(p.name)}</b>${p.recommended ? ' <span class="tag">Recommended</span>' : ''}` +
      `<span class="fprice">${p.product ? (price ? esc(price) + (p.per === 'month' ? ' a month' : ' once') : esc(P.noPrice)) : 'Free'}</span>` +
      `<ul>${p.gives.map(g => `<li>${esc(g)}</li>`).join('')}</ul></label>`);
  }
  funnelShow(`<div class="card fcard"><h2>${esc(P.heading)}</h2><p>${esc(P.line)}</p><div class="fplans">${cards.join('')}</div>` +
    `<p class="muted">${esc(P.proceeds)} ${esc(P.afford)} <a href="/contact.html">Contact</a></p>${fBtns('', 'plan', 'Continue')}</div>`, 2, plan);
}
async function funnelPayStep(plan) {
  const P = await funnelPlans(), p = P.list.find(x => x.id === plan) || P.list[0];
  if (await payWebOn()) { funnelShow(`<div class="card fcard" id="payBox"></div>`, 4, plan); await payRender($('payBox'), p, 'funnel'); return; }
  const price = await funnelPrice(p.product, funnelCountry);
  funnelShow(`<div class="card fcard"><h2>Pay</h2><p><b>${esc(p.name)}</b>${price ? ': ' + esc(price) + (p.per === 'month' ? ' a month' : ' once') : ''}</p>` +
    (p.per === 'month' ? '<p class="muted">Renews every month until you cancel. Cancel any time in Google Play, Subscriptions.</p>' : '') +
    `<p>Pay in the Android app: Settings, For grown-ups, Account, Support the game, Finish now. Your pick is kept.</p><p class="muted">${esc(P.proceeds)}</p>` +
    fBtns('back-plan', 'pay-later', 'Continue'), 4, plan);
}
// ---- Pay by card on the website (0.6.206, SPEC-100 version 4, part E) ----
// Step 4 of the sign-up steps and the Support part's plans: Stripe's own checkout page (card, Google Pay, Apple Pay; Stripe
// Tax adds the tax), opened by the server function purchase-engine (action checkout) after the money level: a new sign-in
// each time (SPEC-079) and the grown-up's own limit for real money (a monthly budget, and an optional one-time top-up this
// month; nothing is ever raised by itself). The price is Google Play's for the country, read again by the server. The
// plan turns on only when Stripe's signed notice reaches the server. Card numbers never reach our servers or this page.
// Shown only while the owner's web_pay and buy_live are 1 and the product is switched on.
const PAY_BACK = 'drenerics.payBack';
async function payWebOn() {
  try { const { data } = await sb.from('market_settings').select('key,value').in('key', ['buy_live', 'web_pay', 'pay_budget_default']);
    const m = Object.fromEntries((data || []).map(r => [r.key, Number(r.value)]));
    PORTAL_CFG.buyLive = m.buy_live || 0; PORTAL_CFG.webPay = FROM_APP ? 0 : m.web_pay || 0; PORTAL_CFG.payDefault = m.pay_budget_default || 20; } catch (e) {}
  return PORTAL_CFG.buyLive === 1 && PORTAL_CFG.webPay === 1;
}
const payMoney = (c, cur) => { try { return new Intl.NumberFormat(navigator.language || 'en-CA', { style: 'currency', currency: cur }).format(c / 100); } catch (e) { return cur + ' ' + (c / 100).toFixed(2); } };
// The pay card for one plan: what is bought, the price and tax, the grown-up's limit, and the button to Stripe's page
async function payRender(box, p, where) {
  if (!funnelPrices) await funnelPrice('x', 'CA');
  funnelCountry = funnelCountry || (parentState && parentState.profile && parentState.profile.country) || funnelGuessCountry();
  const row = (funnelPrices || []).find(r => r.product_id === p.product && r.country === funnelCountry);
  const P = await funnelPlans();
  await moneyLoad();
  const M = moneyWeb || { budget: null, spent: 0, topup: 0, left: null, currency: row ? row.currency : 'CAD', max: 20000 };
  const back = where === 'funnel' ? 'back-plan' : 'pay-close';
  if (!row) { box.innerHTML = `<h2>Pay</h2><p><b>${esc(p.name)}</b></p><p>${esc(P.noPrice)}</p><p>You can also pay in the Android app: Settings, For grown-ups, Account, Support the game, Finish now.</p>` + fBtns(back, where === 'funnel' ? 'pay-later' : 'pay-close', 'Continue'); return; }
  const cur = row.currency, price = row.cents, sameCur = !M.currency || M.budget === null || M.currency === cur;
  const left = M.budget === null || !sameCur ? null : M.left;
  const budgets = MONEY_AMOUNTS_WEB.map(a => a * 100).filter(c => c <= (M.max || 20000));
  const pick = M.budget !== null && sameCur ? M.budget : PORTAL_CFG.payDefault * 100;
  const need = left === null ? Math.max(0, price - pick) : Math.max(0, price - left);
  const topup = need > 0 ? Math.ceil(need / 100) * 100 : 0;
  box.dataset.plan = p.id; box.dataset.product = p.product; box.dataset.cents = price; box.dataset.currency = cur; box.dataset.where = where; box.dataset.name = p.name;
  const buyer = ((await sb.auth.getSession()).data.session || { user: {} }).user.email || '';
  // One column, as the PM's mockup 18 (SPEC-100 part E): what is bought, then the grown-up's limit, then the reason (if any) right above the button
  box.innerHTML = `<h2>Pay for ${esc(p.name)}</h2>${buyer ? `<p data-buying-for>Buying for: <b>${esc(buyer)}</b></p>` : ''}
    <p data-pay-what><b>${esc(p.name)}</b>: ${esc(payMoney(price, cur))}${p.per === 'month' ? ' a month' : ' once'}, plus tax where it applies (shown on the next page).</p>
    ${p.per === 'month' ? '<p class="muted">Renews every month until you cancel. Cancel any time in the parent portal, Support.</p>' : ''}
    <div class="paylimit"><b>Your limit for real money</b><div class="muted">Every purchase needs a limit you set. Nothing is ever spent above it. Only you can change it.</div>
    <div class="paysel"><label>Monthly budget <select id="payBudget">${budgets.map(c => `<option value="${c}"${c === pick ? ' selected' : ''}>${esc(payMoney(c, cur))}</option>`).join('')}</select></label>
    <label>One-time top-up (this month only) <select id="payTopup"><option value="0">None</option>${[...new Set([topup, 1000, 2000, 5000, 10000].filter(c => c > 0))].sort((a, b) => a - b).map(c => `<option value="${c}">${esc(payMoney(c, cur))}</option>`).join('')}</select></label></div>
    <div id="payLeft" class="muted"></div></div>
    <p class="muted">${esc(P.proceeds)}</p>
    <p class="muted">You pay on Stripe's secure page: card, Google Pay or Apple Pay. Card numbers never reach us. The plan turns on as soon as Stripe confirms the payment.</p>
    <div id="payMsg" class="muted" role="status"></div>
    <div class="row hide" id="payCodeRow"><input id="payCode" inputmode="numeric" maxlength="6" placeholder="6-digit code" style="max-width:160px"><button data-pay="verify">Confirm</button></div>
    <div id="payOver" class="payover hide" role="status"></div>
    <div class="fbtns"><button class="secondary" data-${where === 'funnel' ? 'fn' : 'pay'}="${back}">Back</button><button data-pay="go">Continue to payment</button></div>
    ${where === 'funnel' ? '<p class="muted"><a href="#" data-fn="pay-later">Pay later in the Android app instead</a> (Settings, For grown-ups, Account, Support the game, Finish now). Your pick is kept.</p>' : ''}`;
  payCheck(box);
}
// Why Continue to payment is off, right above it, with one tap that picks the top-up that covers the price (bug of 11 Dec 2026:
// the line named the grown-up's email instead of the plan, sat far from the button, and asked for too small a top-up when one was picked).
// The tap only picks a value in the top-up list, as the grown-up could by hand: nothing is raised until the payment's new sign-in.
const payTopNeed = (price, budget, spent) => Math.ceil(Math.max(0, price - budget + spent) / 100) * 100;
function payCheck(box) {
  const price = Number(box.dataset.cents), cur = box.dataset.currency, M = moneyWeb || {};
  const budget = Number($('payBudget').value), top = Number($('payTopup').value);
  const spent = M.budget !== null && M.currency === cur ? (M.spent || 0) : 0, had = M.budget !== null && M.currency === cur ? (M.topup || 0) : 0;
  const room = budget + Math.max(top, had) - spent, name = box.dataset.name || 'This plan';
  const over = price > room, needTop = payTopNeed(price, budget, spent), el = $('payOver');
  el.classList.toggle('hide', !over);
  el.innerHTML = over ? `<b>Continue to payment is off:</b> ${esc(name)} is ${esc(payMoney(price, cur))}, more than your limit of ${esc(payMoney(Math.max(0, room), cur))} left this month. ` +
    `Add a one-time top-up of ${esc(payMoney(needTop, cur))} or raise your monthly budget. <button class="secondary" data-pay="fixtop" data-cents="${needTop}">Add a one-time top-up of ${esc(payMoney(needTop, cur))}</button>` : '';
  $('payLeft').textContent = over ? '' : `After this: ${payMoney(room - price, cur)} left this month.`;
  box.querySelector('[data-pay="go"]').disabled = over;
}
document.addEventListener('change', e => { if (e.target && (e.target.id === 'payBudget' || e.target.id === 'payTopup')) { const b = e.target.closest('[data-plan]'); if (b) payCheck(b); } });
// The money level, then the server: a new sign-in (Google, or a code by email), then Stripe's page
async function payGo(box) {
  const { data: token, error } = await sb.rpc('money_step_begin');
  if (error || !token) { $('payMsg').textContent = 'Connect to the internet to go on.'; return; }
  payPend = { token, plan: box.dataset.plan, product: box.dataset.product, cents: Number(box.dataset.cents), currency: box.dataset.currency,
    budget: Number($('payBudget').value), topup: Number($('payTopup').value), where: box.dataset.where, country: funnelCountry };
  moneyRec('money_signin_asked');
  $('payMsg').innerHTML = '<b>Spending real money needs a new sign-in each time.</b> ' +
    '<button class="secondary" data-pay="google">Continue with Google</button> <button class="secondary" data-pay="email">Email me a code</button>';
}
async function payFinish() {
  const p = payPend; payPend = null;
  if (!p) return;
  const { data } = await sb.rpc('money_step_finish', { p_token: p.token });
  if (data !== 'ok') { $('payMsg').textContent = data === 'old' ? 'That sign-in was made before. Please try again.' : 'That did not work. Please try again.'; return; }
  moneyRec('money_passed');
  if (p.change) return memberSend(p.change, p.token);   // SPEC-127
  $('payMsg').textContent = 'Opening Stripe\'s secure page...';
  const { data: { session } } = await sb.auth.getSession();
  const M = moneyWeb || {};
  const r = await fetch(SUPABASE_URL + '/functions/v1/purchase-engine', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + session.access_token },
    body: JSON.stringify({ action: 'checkout', product: p.product, country: p.country || 'CA', cents: p.cents, currency: p.currency, step: p.token,
      budget: M.budget === p.budget && M.currency === p.currency ? null : p.budget, topup: p.topup > 0 ? p.topup : null }) }).then(x => x.json()).catch(() => ({ error: 'offline' }));
  if (r && r.ok && r.url) { try { sessionStorage.setItem(PAY_BACK + '.plan', p.plan); } catch (e) {} location.href = r.url; return; }
  $('payMsg').textContent = PAY_ERRORS[r && r.error] || PAY_ERRORS.server;
}
const PAY_ERRORS = {
  have: 'Your family already has a plan. Change it in the parent portal, Membership.',
  budget: 'That is more than your limit for real money. Raise your limit or add a one-time top-up.',
  no_budget: 'Please choose a monthly budget first.', currency: 'Your limit is in another currency. Change it in Limits and safety.',
  step: 'The new sign-in did not go through. Please try again.', off: 'Paying on the website is not open right now. You can pay in the Android app.',
  price: 'There is no price for your country yet. You can pay in the Android app.', offline: 'Connect to the internet and try again.',
  server: 'The payment page did not open. Nothing was charged. Please try again.',
};
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-pay]');
  if (!t) return;
  e.preventDefault();
  const a = t.dataset.pay, box = t.closest('[data-plan]') || document.querySelector('[data-plan]');
  if (a === 'go' && box) return payGo(box);
  if (a === 'fixtop' && box) { const sel = $('payTopup'), c = String(Number(t.dataset.cents) || 0); if (![...sel.options].some(o => o.value === c)) { const o = document.createElement('option'); o.value = c; o.textContent = payMoney(Number(c), box.dataset.currency); sel.add(o); } sel.value = c; payCheck(box); sel.focus(); return; }
  if (a === 'close') { renderPortal(); return; }
  if (a === 'choose') { try { sessionStorage.removeItem('drenerics.payFrom'); } catch (er) {} const L = PORTAL && PORTAL.plans, p = L && L.list.find(x => x.id === t.dataset.plan); const el = $('memberBody'); if (p && el) { el.innerHTML = '<div class="card" id="payBox"></div>'; await payRender($('payBox'), p, 'support'); } return; }
  if (a === 'billing') {
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(SUPABASE_URL + '/functions/v1/purchase-engine', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + session.access_token }, body: '{"action":"billing"}' }).then(x => x.json()).catch(() => null);
    if (r && r.url) location.href = r.url; else { const m = $('memberMsg') || $('supportMsg'); if (m) m.textContent = 'Stripe\'s page did not open. Please try again.'; }
    return;
  }
  if (a === 'google' && payPend) {
    try { sessionStorage.setItem(PAY_BACK, JSON.stringify({ ...payPend, at: Date.now() })); } catch (er) {}
    const { error } = await googleSignIn(sb, location.origin + '/parents?payback=1', signRec);
    if (error) $('payMsg').textContent = 'Google sign-in is not available right now. Use Email me a code.';
    return;
  }
  if (a === 'email' && payPend) {
    const em = (parentState && parentState.email) || ((await sb.auth.getUser()).data.user || {}).email;
    const { error } = await emailCode(em, false);
    if (error) { $('payMsg').textContent = error; return; }
    payPend.email = em;
    $('payMsg').textContent = 'We emailed a code to your sign-in address.'; $('payCodeRow').classList.remove('hide');
    return;
  }
  if (a === 'verify' && payPend) {
    const { error } = await sb.auth.verifyOtp({ email: payPend.email, token: $('payCode').value.trim(), type: 'email' });
    if (error) { $('payMsg').textContent = 'That code does not work. Check it and try again.'; return; }
    return payFinish();
  }
});
// Back from Google's page (the money level) or from Stripe's page (?paid=1 or ?paid=0)
async function payBack(kind) {
  const q = new URLSearchParams(location.search);
  if (kind === 'google' && q.get('payback') === '1') {
    let m = null;
    try { m = JSON.parse(sessionStorage.getItem(PAY_BACK) || 'null'); sessionStorage.removeItem(PAY_BACK); } catch (e) {}
    history.replaceState(null, '', '/parents');
    if (!m || !m.token || !(Date.now() - m.at < 30 * 60e3)) return;
    const P = await funnelPlans(), p = (P && P.list.find(x => x.id === m.plan)) || (m.plan === WM_PACK_WEB.id ? WM_PACK_WEB : m.plan === TUTOR_PACK_WEB.id ? TUTOR_PACK_WEB : null);   // SPEC-133: extra waymarks; SPEC-138: the tutoring pack
    let box = $('payBox');
    if (m.change) { showPart('membership'); memberView = 'step'; renderMembership(parentState); payPend = m; return payFinish(); }   // SPEC-127: a plan change after the new sign-in
    if (!box && p) { if (m.where === 'funnel') { funnelShow('<div class="card fcard" id="payBox"></div>', 4, m.plan); } else { showPart('membership'); $('memberBody').innerHTML = '<div class="card" id="payBox"></div>'; } box = $('payBox'); await payRender(box, p, m.where); }
    payPend = m; funnelCountry = m.country || funnelCountry;
    return payFinish();
  }
  if (kind === 'paid' && (q.get('paid') === '1' || q.get('paid') === '0')) {
    const ok = q.get('paid') === '1';
    let from = ''; try { from = sessionStorage.getItem('drenerics.payFrom') || ''; sessionStorage.removeItem('drenerics.payFrom'); } catch (e) {}
    if (from === 'store') { location.replace('/store/?paid=' + (ok ? '1' : '0')); return null; }   // SPEC-029: back in the store
    history.replaceState(null, '', '/parents');
    let plan = 'free'; try { plan = sessionStorage.getItem(PAY_BACK + '.plan') || 'free'; sessionStorage.removeItem(PAY_BACK + '.plan'); } catch (e) {}
    funnelRec(ok ? 'paid' : 'pay_back', 4, plan);
    return { ok, plan };
  }
  return null;
}
// SPEC-029: Buy in the Official Store opens the same pay step in Support (the money level and the limit are the same)
async function storeBuyOpen(plan) {
  const L = await funnelPlans(), p = L && L.list.find(x => x.id === plan);
  if (!p || !(await payWebOn())) { showPart('membership'); return; }
  try { sessionStorage.setItem('drenerics.payFrom', 'store'); } catch (e) {}
  showPart('membership');
  const el = $('memberBody'); if (!el) return;
  el.innerHTML = '<div class="card" id="payBox"></div>'; await payRender($('payBox'), p, 'support');
}
// ---- end of pay by card ----
// Step 7's summary (0.6.268, SPEC-100 part H, the rest): the plan and when it renews, the grown-up's own limit for real money,
// each child and their gems a day, and where the receipt is. Read once when the step opens (four reads in one go, nothing written).
// "Get the Android app" opens Google Play's page only once the game is public there (APP_PUBLIC follows PLAY_PUBLIC in
// scripts/site-pages.mjs); until then it says how to play in a browser.
const APP_PUBLIC = false;
const APP_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.drenerics.adventurers';
const DONE_TEXT = {
  appSoon: 'The Android app is coming to Google Play. Until then your children can play in any browser at dreneric.com/play, on a tablet, phone or computer.',
  noLimit: 'No limit set yet. Real-money purchases stay off until you set one in Limits and safety.',
  noKids: "No children connected yet. You can connect them any time: Account, Your children.",
};
const doneDate = t => { try { return new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }); } catch (e) { return ''; } };
async function doneLoad() {
  const one = q => Promise.resolve(q).then(r => r, () => ({}));
  let uid = null; try { const { data: { session } } = await sb.auth.getSession(); uid = session && session.user.id; } catch (e) {}
  const [sup, , ps, kids] = await Promise.all([one(sb.rpc('supporter_mine')), moneyLoad(),
    uid ? one(sb.from('parent_settings').select('day_limit,ask_all').eq('user_id', uid).maybeSingle()) : {}, kidsLoad().catch(() => ({ games: [], reqs: [] }))]);
  return { sup: sup && !sup.error ? sup.data || {} : {}, money: moneyWeb, set: (ps && ps.data) || {}, kids };
}
function donePlanLine(D, plan, name) {
  const s = D.sup || {}, prod = s.product === 'family_monthly' ? 'family' : 'guardian';
  if (s.kind === 'lifetime') return `<b>${esc(name('lifetime'))}</b>, paid once, for good.`;
  if (s.kind === 'monthly') {
    const end = s.state === 'cancelled' || s.state === 'ended';
    return `<b>${esc(name(prod))}</b>${s.until ? `, ${end ? 'ends' : 'renews'} on ${esc(doneDate(s.until))}` : ''}${end ? '' : '. Cancel any time in Support'}.`;
  }
  if (s.kind) return `<b>${esc(name('guardian'))}</b>, a gift from us${s.until ? ' until ' + esc(doneDate(s.until)) : ''}.`;
  if (plan !== 'free') return `<b>${esc(name(plan))}</b>, not paid yet: finish in the Android app (Settings, For grown-ups, Account, Support the game)${PORTAL_CFG.buyLive === 1 && PORTAL_CFG.webPay === 1 ? ' or by card in Support' : ''}.`;
  return `<b>${esc(name('free'))}</b>. Every safety control is free, for every child.`;
}
function doneSummaryHtml(D, plan, P) {
  const name = id => ((P && P.list.find(x => x.id === id)) || { name: id === 'free' ? 'Free' : id }).name;
  const M = D.money, day = Number(D.set.day_limit) || 0;
  const gems = day ? `${day} gems a day` : 'no daily gem limit';
  const kids = (D.kids.games || []).map(g => `<li><b>${esc(g.tag || g.name || 'A game')}</b>: ${esc(gems)}${D.set.ask_all ? ', asks you before spending' : ''}</li>`)
    .concat((D.kids.reqs || []).filter(q => q.state === 'waiting').map(q => `<li><b>${esc(q.tag)}</b>: ${esc(KIDS_TEXT.states.waiting)}</li>`));
  const paid = D.sup && (D.sup.kind === 'monthly' || D.sup.kind === 'lifetime');
  return '<dl class="fsum">' +
    `<dt>Plan</dt><dd>${donePlanLine(D, plan, name)}</dd>` +
    `<dt>Your limit for real money</dt><dd>${M && M.budget !== null && M.budget !== undefined ? `${esc(moneyFmtWeb(M.budget, M.currency))} a month${M.spent ? ` (${esc(moneyFmtWeb(M.spent, M.currency))} spent this month)` : ''}` : esc(M ? DONE_TEXT.noLimit : 'Not available right now. See Limits and safety.')}</dd>` +
    `<dt>Your children</dt><dd>${kids.length ? `<ul class="kids">${kids.join('')}</ul>` : esc(DONE_TEXT.noKids)}</dd>` +
    (paid ? '<dt>Receipt</dt><dd>In Activity, Purchases (real money).</dd>' : '') + '</dl>';
}
async function funnelDoneStep(prof, plan) {
  const P = await funnelPlans();
  let D = null; try { D = await doneLoad(); } catch (e) {}
  funnelShow(`<div class="card fcard"><h2>You're all set${prof.first_name ? ', ' + esc(prof.first_name) : ''}</h2>` +
    (D ? doneSummaryHtml(D, plan, P) : '<p class="muted">Your summary is not available right now. Everything is in your portal.</p>') +
    `<p class="muted">${esc((P && P.proceeds) || 'All proceeds go to running and growing the game.')}</p>` +
    '<p class="muted">Your parent portal has six parts: Home, Activity, Limits and safety, Learning, Account and Support.</p>' +
    `<div id="fAppMsg" class="muted hide" role="status">${esc(DONE_TEXT.appSoon)}</div>` +
    `<div class="fbtns f3"><button class="secondary" data-fn="finish">Skip and go to the portal</button>` +
    (APP_PUBLIC ? `<a class="btn btn-line" href="${APP_PLAY_URL}" target="_blank" rel="noopener" data-fn="app">Get the Android app</a>` : '<button class="secondary" data-fn="app">Get the Android app</button>') +
    `<button data-fn="tour">Start the tour</button></div></div>`, 7, plan);
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-fn], #fGoogle');
  if (!t || !document.getElementById('funnel').contains(t)) return;
  e.preventDefault();
  const a = t.id === 'fGoogle' ? 'google' : t.dataset.fn;
  if (a === 'landing') { show('signin'); return; }
  if (a === 'country') {
    const names = new Intl.DisplayNames([navigator.language || 'en'], { type: 'region' });
    if (!funnelPrices) await funnelPrice('x', 'CA');
    const list = [...new Set(funnelPrices.map(r => r.country))].sort((x, y) => (names.of(x) || x).localeCompare(names.of(y) || y));
    t.outerHTML = `<select id="fCountry" aria-label="Country for prices">${list.map(c => `<option value="${c}"${c === funnelCountry ? ' selected' : ''}>${esc(names.of(c) || c)}</option>`).join('')}</select>`;
    return;
  }
  if (a === 'google') {
    try { sessionStorage.setItem('drenerics.signup', JSON.stringify(funnelPending())); } catch (er) {}
    landingRec('signin', 'google');
    const { error } = await googleSignIn(sb, location.origin + '/parents', signRec);
    if (error) $('fErr').textContent = 'Google sign-in is not available right now. Use your email instead.';
    return;
  }
  if (a === 'email') {
    const email = ($('fEmail').value || '').trim(), first = ($('fFirst').value || '').trim();
    $('fErr').textContent = '';
    if (!first) { $('fErr').textContent = 'Please add your first name.'; return; }
    if (!email) { $('fErr').textContent = 'Please add your email.'; return; }
    const m = ($('fMobile').value || '').trim();
    if (m && !/^\+?[0-9 ().-]{7,20}$/.test(m)) { $('fErr').textContent = 'That mobile number does not look right. You can leave it empty.'; return; }
    const sel = document.getElementById('fCountry'); if (sel) funnelCountry = sel.value;
    const { error } = await emailCode(email, true, { signup: funnelPending() });
    if (error) { $('fErr').textContent = error; return; }
    landingRec('signin', 'email');
    $('fCodeRow').classList.remove('hide');
    $('fMsg').textContent = 'A 6-digit code was emailed to ' + email + '. Type it below.';
    return;
  }
  if (a === 'verify') {
    const { error } = await sb.auth.verifyOtp({ email: ($('fEmail').value || '').trim(), token: ($('fCode').value || '').trim(), type: 'email' });
    if (error) { $('fErr').textContent = error.message; return; }
    return load();
  }
  if (a === 'plan') {
    const v = (document.querySelector('input[name="fPlan"]:checked') || {}).value || 'free';
    funnelRec('done', 2, v); await funnelGo(4, v); return load();
  }
  if (a === 'back-plan') { await funnelGo(2); return load(); }
  if (a === 'pay-later') { funnelRec('done', 4); await funnelGo(5); return load(); }
  if (a === 'kids-next' || a === 'kids-later') { funnelRec(a === 'kids-later' ? 'later' : 'done', 5); await funnelGo(6); return load(); }
  if (a === 'spend-back') { await funnelGo(5); return load(); }
  if (a === 'spend-next') { if (await spendSave()) { funnelRec('done', 6); await funnelGo(9); return load(); } return; }   // then What to teach (SPEC-121)
  if (a === 'teach-back') { await funnelGo(6); return load(); }
  if (a === 'teach-next') { if (await teachSave()) { funnelRec('done', 9); await funnelGo(7); return load(); } return; }
  if (a === 'app') { funnelRec('app', 7); if (APP_PUBLIC) { open(APP_PLAY_URL, '_blank', 'noopener'); return; } $('fAppMsg').classList.remove('hide'); return; }
  if (a === 'finish' || a === 'tour') { funnelRec('done', 7); await funnelGo(8); show('dash'); await load(); if (a === 'tour') tourStart('signup'); return; }
});
// The parents page's own buttons ?signup=<plan> (the Plans block) open step 1 with that plan picked
{ const q = new URLSearchParams(location.search).get('signup'); if (q && ['free', 'guardian', 'family', 'lifetime'].includes(q)) setTimeout(() => sb.auth.getSession().then(({ data: { session } }) => { if (!session) funnelOpen(q === 'free' ? 'start_free' : 'choose_' + q, q); }), 0); }
// ---- Connect your children (0.6.208, SPEC-100 parts F and G) ----
// Step 5 and Account, Your children: the grown-up types a game's user name (made by the game, seen in Settings, Me) and the
// request waits until someone says Yes on that device, after the grown-up PIN (connect_ask, connect_mine, connect_cancel,
// migration 0050). Nothing shows on a child's screen. After the owner's connect_tries wrong names, a rest of connect_rest_min
// minutes. Step 6: the family's gem limits (SPEC-052's day_limit and ask_all in parent_settings), for every child.
const KIDS_TEXT = {
  line: "Connecting your children gives you access to reports and parental controls over your child's learning experience.",
  where: 'In the game: Settings, Me. It is the user name under the hero’s name, for example brave-mossa-4821.',
  ok: "Request sent. On your child's device, open Settings, For grown-ups, enter your grown-up PIN and say Yes.",
  none: "We couldn't find that name. Check Settings, Me in the game.",
  rest: m => `That's a few names that didn't match. Please try again in ${m} minutes.`,
  already: 'That game is already connected to you.', waiting: 'A request for that game is already waiting for Yes on that device.',
  many: 'Many requests are waiting. Cancel some first.', signin: 'Please sign in again.', off: 'Could not reach the server. Please try again.',
  states: { yes: 'Connected', waiting: 'Waiting for your Yes on that device', expired: 'Expired, try again', no: 'Said No on that device', cancelled: 'Cancelled' },
  shared: 'Connected (another grown-up’s settings apply to this game for now)',
};
let kidsRest = 15;
async function kidsLoad() {
  const [g, r, m] = await Promise.all([sb.rpc('hero_tags_for_parent'), sb.rpc('connect_mine'), sb.from('market_settings').select('key,value').eq('key', 'connect_rest_min')].map(q => Promise.resolve(q).catch(() => ({}))));
  const row = ((m && m.data) || [])[0]; if (row) kidsRest = Number(row.value) || 15;
  return { games: Array.isArray(g && g.data) ? g.data : [], reqs: Array.isArray(r && r.data) ? r.data : [] };
}
function kidsListHtml({ games, reqs }) {
  const tags = new Set(games.map(x => x.tag).filter(Boolean));
  const rows = games.map(x => `<li><b>${esc(x.tag || x.name || 'A game')}</b> <span class="muted">${KIDS_TEXT.states.yes}</span></li>`)
    .concat(reqs.filter(q => !(q.state === 'yes' && tags.has(q.tag)) && q.state !== 'cancelled').map(q => `<li><b>${esc(q.tag)}</b> <span class="muted">${esc(q.shared ? KIDS_TEXT.shared : KIDS_TEXT.states[q.state] || q.state)}</span>` +
      (q.state === 'waiting' ? ` <button class="secondary" data-kid="cancel:${Number(q.id)}">Cancel</button>` : '') + '</li>'));
  return rows.length ? `<ul class="kids">${rows.join('')}</ul>` : '<div class="muted">No children connected yet.</div>';
}
async function kidsRender(el) {
  if (!el) return;
  el.innerHTML = `<p>${esc(KIDS_TEXT.line)}</p><label>Your child's user name<input id="kidTag" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="40" placeholder="brave-mossa-4821"></label>` +
    `<div class="row"><button data-kid="ask">Connect</button><a href="#" data-kid="where">Where do I find it?</a></div><div id="kidWhere" class="muted hide">${esc(KIDS_TEXT.where)}</div>` +
    '<div id="kidMsg" class="muted" role="status"></div><div id="kidList" class="muted">Loading...</div>';
  try { $('kidList').innerHTML = kidsListHtml(await kidsLoad()); } catch (e) { $('kidList').textContent = ''; }
}
async function kidsStep(plan) {
  funnelShow(`<div class="card fcard"><h2>Connect your children</h2><div id="kidsFunnel"></div>` +
    `<div class="fbtns"><button class="secondary" data-fn="kids-later">I'll do this later</button><button data-fn="kids-next">Continue</button></div></div>`, 5, plan);
  await kidsRender($('kidsFunnel'));
}
const SPEND_DAY = [[100, '100'], [250, '250'], [500, '500'], [0, 'No limit']];   // SPEC-052's daily gem limit (the allowed values)
async function spendStep(plan) {
  let S = {}, kids = { games: [], reqs: [] };
  try { const { data: { session } } = await sb.auth.getSession(); const r = await sb.from('parent_settings').select('day_limit,ask_all').eq('user_id', session.user.id).maybeSingle(); S = (r && r.data) || {}; } catch (e) {}
  try { kids = await kidsLoad(); } catch (e) {}
  const day = S.day_limit !== undefined && S.day_limit !== null && S.day_limit !== 0 ? S.day_limit : 250;
  const waiting = kids.reqs.filter(q => q.state === 'waiting').map(q => q.tag);
  funnelShow(`<div class="card fcard"><h2>Your child's spending</h2>` +
    '<p>Setting limits helps children learn to spend and save responsibly. Gems are earned by playing; you decide how many they can spend.</p>' +
    (kids.games.length ? `<p class="muted">For ${kids.games.map(g => '<b>' + esc(g.tag || g.name || 'your game') + '</b>').join(', ')} and every child you connect later.</p>` : '<p class="muted">For every child you connect.</p>') +
    (waiting.length ? `<p class="muted">${waiting.map(esc).join(', ')}: you can set this once it is connected. These limits will apply to it then.</p>` : '') +
    `<fieldset class="fspend"><legend>Gems they can spend each day</legend>${SPEND_DAY.map(([v, n]) => `<label class="fcheck"><input type="radio" name="fDay" value="${v}"${v === day ? ' checked' : ''}> ${n}</label>`).join('')}</fieldset>` +
    `<label class="fcheck"><input type="checkbox" id="fAsk"${S.ask_all ? ' checked' : ''}> Ask me before they spend gems (every purchase waits for your yes)</label>` +
    '<p class="muted">Earning gems is never limited. You can change these any time in Limits and safety. All of these are free.</p><div id="spendMsg" class="err"></div>' +
    fBtns('spend-back', 'spend-next', 'Continue') + '</div>', 6, plan);
}
async function spendSave() {
  const v = Number((document.querySelector('input[name="fDay"]:checked') || {}).value || 0), ask = !!($('fAsk') || {}).checked;
  try {
    const { data: { session } } = await sb.auth.getSession();
    const { error } = await sb.from('parent_settings').upsert({ user_id: session.user.id, day_limit: v, ask_all: ask, changed_from: 'website', changed_device: portalDevice(), updated_at: new Date().toISOString() });
    if (error) throw error;
    return true;
  } catch (e) { $('spendMsg').textContent = 'Not saved. Please try again.'; return false; }
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-kid]');
  if (!t) return;
  e.preventDefault();
  const a = t.dataset.kid, msg = $('kidMsg');
  if (a === 'where') { $('kidWhere').classList.toggle('hide'); return; }
  if (a === 'ask') {
    const tag = ($('kidTag').value || '').trim().toLowerCase();
    if (!tag) { msg.textContent = KIDS_TEXT.none; return; }
    t.disabled = true;
    let r = null; try { r = await sb.rpc('connect_ask', { p_tag: tag }); } catch (er) {}
    t.disabled = false;
    const ans = r && !r.error ? r.data : 'off';
    msg.textContent = ans === 'rest' ? KIDS_TEXT.rest(kidsRest) : KIDS_TEXT[ans] || KIDS_TEXT.off;
    try { sb.from('game_events').insert({ kind: 'connect_child', version: 'web', detail: `ask ${['ok', 'none', 'rest', 'already', 'waiting', 'many'].includes(ans) ? ans : 'fail'} ${portalDevice()}` }).then(() => {}, () => {}); } catch (er) {}
    if (ans === 'ok') { $('kidTag').value = ''; try { $('kidList').innerHTML = kidsListHtml(await kidsLoad()); } catch (er) {} }
    return;
  }
  if (a.startsWith('cancel:')) {
    try { await sb.rpc('connect_cancel', { p_id: Number(a.slice(7)) }); } catch (er) {}
    try { $('kidList').innerHTML = kidsListHtml(await kidsLoad()); } catch (er) {}
  }
});
// ---- end of connect your children ----
// ---- end of parent sign-up steps ----
// ---- The sign-up chart (0.6.268, SPEC-100 part A) ----
// Owner admin, Insights, Sign-ups: one joined funnel from the parents page seen to the portal tour finished, with how many
// carry on at each step, week by week (Toronto weeks). Counts made by the database (signup_funnel, migration 0062, owner
// only): records are not linked to each other (no cookie), so a step's share is its count against the step before.
// Step 3 is left out (no longer a sign-up step since 0.6.215); 2 and 4 show only while offers are on. Step 9 (What to teach,
// SPEC-121) sits between 6 and 7 since 0.6.276 (migration 0065).
const FUN_STAGES = [['seen', 'Parents page seen'], ['signin', 'Sign-up started'], ['shown_1', 'Step 1 shown'], ['done_1', 'Account made'],
  ['done_2', 'Plan chosen'], ['done_4', 'Paid'], ['done_5', 'Children step done'], ['done_6', 'Spending step done'], ['done_9', 'What to teach done'], ['done_7', 'All set'], ['tour_done', 'Tour finished']];
let funData = null, funCsv = {};
const funPct = (a, b) => b ? Math.round(a / b * 1000) / 10 : null;
function funWeeks(n, since) { const out = [], t0 = Date.parse(since + 'T12:00:00Z'); for (let i = 0; i < n; i++) out.push(new Date(t0 + i * 7 * DAY).toISOString().slice(0, 10)); return out; }
function renderFunnel(data) {
  funData = data; funCsv = {};
  const weeks = funWeeks(data.weeks, data.since), at = Object.fromEntries(weeks.map((w, i) => [w, i]));
  const by = Object.fromEntries(FUN_STAGES.map(([k]) => [k, weeks.map(() => 0)]));
  for (const r of data.rows || []) { const i = at[r.week]; if (i !== undefined && by[r.stage]) by[r.stage][i] += r.n; }
  const stages = FUN_STAGES.filter(([k]) => !['done_2', 'done_4'].includes(k) || by[k].some(v => v));   // plan and pay steps only when they happened
  const total = k => by[k].reduce((a, b) => a + b, 0), top = Math.max(1, ...stages.map(([k]) => total(k)));
  const rows = stages.map(([k, name], j) => { const n = total(k), prev = j ? total(stages[j - 1][0]) : null; return { k, name, n, prev: j ? funPct(n, prev) : null, first: funPct(n, total(stages[0][0])) }; });
  funCsv.totals = toCsv([['Step', 'Count', 'Carried on from the step before (%)', 'Of parents page seen (%)'], ...rows.map(r => [r.name, r.n, r.prev === null ? '' : r.prev, r.first === null ? '' : r.first])]);
  const drops = stages.slice(1).map(([k, name], j) => ({ name, values: weeks.map((_, i) => funPct(by[k][i], by[stages[j][0]][i])) }));
  funCsv.weeks = toCsv([['Week of', ...stages.map(s => s[1])], ...weeks.map((w, i) => [w, ...stages.map(([k]) => by[k][i])])]);
  funCsv.drops = toCsv([['Week of', ...drops.map(d => d.name + ' (% of the step before)')], ...weeks.map((w, i) => [w, ...drops.map(d => d.values[i] === null ? '' : d.values[i])])]);
  const main = ['seen', 'signin', 'done_1', 'done_7', 'tour_done'].filter(k => stages.some(s => s[0] === k));
  const cell = v => v === null ? '<span class="muted">-</span>' : v + '%';
  $('insFunnel').innerHTML = `<div class="card" style="margin-bottom:10px"><b>The sign-up funnel</b><div class="muted">From the parents page to the end of the portal tour, ${data.weeks} weeks. Each step against the one before it. Counts only: the records of one grown-up are not linked.</div>` +
    `<div style="overflow-x:auto;margin-top:8px"><table><tr><th>Step</th><th>Count</th><th>Carried on</th><th>Of page seen</th><th style="width:40%"></th></tr>${rows.map(r => `<tr><td>${esc(r.name)}</td><td>${r.n}</td><td>${cell(r.prev)}</td><td>${cell(r.first)}</td><td><i style="display:block;height:10px;border-radius:3px;background:var(--accent);width:${(r.n / top * 100).toFixed(1)}%"></i></td></tr>`).join('')}</table></div>` +
    `<div class="row" style="margin-top:6px"><button class="secondary" data-fcsv="totals">Download CSV</button></div></div>` +
    `<div class="card" style="margin-bottom:10px"><b>Week by week</b>` + insSvg(weeks, main.map((k, i) => ({ name: FUN_STAGES.find(s => s[0] === k)[1], values: by[k], color: INS_COLORS[i % INS_COLORS.length] })), { line: true, xTitle: 'Week of', yTitle: 'Count', label: 'Sign-up funnel week by week' }) +
    `<div class="row muted" style="margin:4px 0">${main.map((k, i) => `<span><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${INS_COLORS[i % INS_COLORS.length]}"></i> ${esc(FUN_STAGES.find(s => s[0] === k)[1])}</span>`).join('')}</div>` +
    `<b class="muted" style="display:block;margin-top:8px">Carried on at each step, by week</b><div style="overflow-x:auto;max-height:260px;margin-top:6px"><table><tr><th>Week of</th>${drops.map(d => `<th>${esc(d.name)}</th>`).join('')}</tr>${weeks.map((w, i) => `<tr><td>${esc(w)}</td>${drops.map(d => `<td>${cell(d.values[i])}</td>`).join('')}</tr>`).join('')}</table></div>` +
    `<div class="row" style="margin-top:6px"><button class="secondary" data-fcsv="weeks">Download CSV: counts by week</button><button class="secondary" data-fcsv="drops">Download CSV: carried on by week</button></div></div>`;
}
async function loadFunnel() {
  $('funMsg').textContent = 'Loading...';
  const { data, error } = await sb.rpc('signup_funnel', { p_weeks: Number($('funWeeks').value) || 8 });
  if (error || !data) { $('funMsg').textContent = 'Not available: ' + (error ? error.message : 'no answer') + ' (migration 0062 may not be applied yet).'; $('insFunnel').innerHTML = ''; return; }
  $('funMsg').textContent = '';
  renderFunnel(data);
}
$('openInsights').addEventListener('click', () => { loadFunnel(); });
$('funWeeks').addEventListener('change', loadFunnel);
$('insFunnel').addEventListener('click', e => {
  const c = e.target.closest('[data-fcsv]'); if (!c || funCsv[c.dataset.fcsv] === undefined) return;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([funCsv[c.dataset.fcsv] + '\n'], { type: 'text/csv' })); a.download = 'signups-' + c.dataset.fcsv + '-' + $('funWeeks').value + 'weeks.csv'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
window.funnelTest = { render: d => { $('dash').classList.remove('hide'); $('insightsBar').classList.remove('hide'); $('insightsCard').classList.remove('hide'); renderFunnel(d); }, csv: () => funCsv };
// ---- end of the sign-up chart ----

load();
// ---- Market prices (0.6.118, SPEC-050 part J): every Market price in one place, owner only (migration 0025) ----
// The same list as MARKET_SETTINGS in the game (scripts/tests/market-prices.test.mjs checks they match):
// [key, part, start, min, max, decimals allowed, label]
const MARKET = [
  ['vendor_spread', 'vendors', 15, 0, 50, false, 'Castle prices differ by up to (percent)'], ['mission_easy', 'missions', 10, 1, 500, false, 'Easy mission (gems)'], ['mission_medium', 'missions', 25, 1, 1000, false, 'Medium mission (gems)'], ['mission_hard', 'missions', 60, 1, 2000, false, 'Hard mission (gems)'], ['mission_offers', 'missions', 1, 1, 3, false, 'Offers per vendor family every 6 hours'],
  ['dye_basic', 'dyes', 15, 1, 100000, false, 'Basic colour (gems)'], ['dye_bright', 'dyes', 60, 1, 100000, false, 'Bright colour'], ['dye_shiny', 'dyes', 250, 1, 100000, false, 'Shiny colour'], ['dye_glow', 'dyes', 800, 1, 100000, false, 'Glow colour'], ['dye_rainbow', 'dyes', 2500, 1, 100000, false, 'Rainbow'], ['dye_open', 'dyes', 3, 1, 6, false, 'Colours of a step that open the next'],
  ['smith_base', 'blacksmith', 10, 1, 1000, false, 'Upgrade base (gems for +1)'], ['smith_growth', 'blacksmith', 1.6, 1, 5, true, 'Upgrade growth per level'], ['smith_repair', 'blacksmith', 2, 0, 100, false, 'Repair (gems)'], ['ringtrue_gems', 'blacksmith', 2500, 1, 100000, false, 'Ringtrue sword (gems)'], ['ringtrue_iron', 'blacksmith', 10, 1, 100, false, 'Ringtrue sword (sky iron)'],
  ['pu_spring_berries', 'alchemist', 3, 1, 30, false, 'Spring berries (minutes)'], ['pu_quick_feet', 'alchemist', 5, 1, 30, false, 'Quick feet (minutes)'], ['pu_quick_dig', 'alchemist', 5, 1, 30, false, 'Quick dig (minutes)'], ['pu_glow_drink', 'alchemist', 10, 1, 30, false, 'Glow drink (minutes)'], ['pu_traders_charm', 'alchemist', 30, 1, 30, false, "Trader's charm (minutes)"],
  ['tailor_plain', 'tailor', 25, 1, 100000, false, 'Plain look (gems)'], ['tailor_fine', 'tailor', 75, 1, 100000, false, 'Fine look'], ['tailor_grand', 'tailor', 250, 1, 100000, false, 'Grand look'], ['tailor_royal', 'tailor', 800, 1, 100000, false, 'Royal look'], ['tailor_legend', 'tailor', 2500, 1, 100000, false, 'Legend look'], ['tailor_dragon', 'tailor', 20000, 1, 1000000, false, 'Baby dragon pet'],
  ['castle_base', 'castle', 50, 1, 10000, false, 'Step 1 (gems)'], ['castle_growth', 'castle', 3, 1, 10, true, 'Growth per step'], ['castle_blocks', 'castle', 10, 1, 200, false, 'Blocks per step (times the step)'], ['castle_share', 'castle', 50, 10, 100, false, 'Most one child gives in a shared world (percent of a step)'],
  ['castle_on_bridge', 'castle', 1, 0, 1, false, 'Mend the bridge on (1) or off (0)'], ['castle_on_towers', 'castle', 1, 0, 1, false, 'Light the towers on (1) or off (0)'], ['castle_on_hall', 'castle', 1, 0, 1, false, 'Open the market hall on (1) or off (0)'], ['castle_on_garden', 'castle', 1, 0, 1, false, 'Plant the garden on (1) or off (0)'], ['castle_on_banners', 'castle', 1, 0, 1, false, 'Raise the banners on (1) or off (0)'],
  ['sell_step', 'selling', 64, 8, 1000, false, 'Blocks a day at each value'], ['sell_f2', 'selling', 2, 1, 100, false, 'Second value: times as many blocks'], ['sell_f3', 'selling', 4, 1, 100, false, 'Third value'], ['sell_f4', 'selling', 8, 1, 100, false, 'From then on'],
  // 0.6.130, SPEC-058: Rate the game. Shown in the card "Share and rate (owner only)", saved and logged like the rest
  ['rate_on', 'rate', 1, 0, 1, false, 'Rate button on (1) or off (0)'], ['rate_card', 'rate', 1, 0, 1, false, 'Rating card on (1) or off (0)'], ['rate_opens', 'rate', 3, 1, 50, false, 'Parent area openings before the card first shows'],
  ['rate_days', 'rate', 3, 0, 365, false, 'Days since the game was first played before the card shows'], ['rate_later', 'rate', 30, 1, 365, false, 'Days before a reminder (after Remind me later)'], ['rate_year', 'rate', 3, 1, 12, false, 'Most times the card shows in a year'],
  ['story_on', 'story', 1, 0, 1, false, 'Opening story on (1) or off (0): the welcome, the story, the start-menu offer and the arrival cards'],   // 0.6.126, SPEC-059
  // 0.6.132, SPEC-063: the Trees card
  ['tree_mpb', 'trees', 1, 0.25, 2, true, 'Metres per block (1: a 25 m tree is 25 blocks)'], ['tree_young', 'trees', 30, 0, 100, false, 'Young trees (percent; 25 to 50% of full height)'], ['tree_grown', 'trees', 55, 0, 100, false, 'Grown trees (percent; 50 to 80%)'], ['tree_full', 'trees', 15, 0, 100, false, 'Full-size trees (percent; 80 to 100%)'],
  ['tree_autumn', 'trees', 15, 0, 100, false, 'Trees in autumn colour (percent, where the table gives one)'],
  ['tree_forest', 'trees', 1, 0, 10, true, 'Trees per 100 ground blocks: forest'], ['tree_taiga', 'trees', 1, 0, 10, true, 'Trees per 100 ground blocks: taiga'], ['tree_grass', 'trees', 0.3, 0, 10, true, 'Trees per 100 ground blocks: grassland'], ['tree_cold', 'trees', 0.2, 0, 10, true, 'Trees per 100 ground blocks: cold edge'],
  ['tree_common', 'trees', 70, 0, 100, false, 'Common kinds (percent)'], ['tree_uncommon', 'trees', 25, 0, 100, false, 'Uncommon kinds (percent)'], ['tree_rare', 'trees', 5, 0, 100, false, 'Rare kinds (percent)'],
  ['tree_facts', 'trees', 1, 0, 1, false, 'Tree fun facts on (1) or off (0). On by default since 0.6.139'],   // 0.6.134, SPEC-064
  ['bush_b1', 'trees', 5, 1, 1000, false, 'Bush badge 1 (kinds of bush found)'], ['bush_b2', 'trees', 10, 1, 1000, false, 'Bush badge 2'], ['bush_b3', 'trees', 15, 1, 1000, false, 'Bush badge 3'], ['bush_b4', 'trees', 18, 1, 1000, false, 'Bush badge 4 (all 18 kinds in the bush table)'],   // 0.6.154
  ['tree_b1', 'trees', 10, 1, 1000, false, 'Tree badge 1, Leafspotter (kinds found)'], ['tree_b2', 'trees', 25, 1, 1000, false, 'Tree badge 2, Barkreader'], ['tree_b3', 'trees', 50, 1, 1000, false, 'Tree badge 3, Ringreader'], ['tree_b4', 'trees', 100, 1, 1000, false, 'Tree badge 4, Keeper of Years'],   // 0.6.135, SPEC-065
  // 0.6.133, SPEC-070: the Badges card
  ['badge_g1', 'badges', 25, 0, 100000, false, 'Gems for a level 1 badge'], ['badge_g2', 'badges', 75, 0, 100000, false, 'Gems for a level 2 badge'], ['badge_g3', 'badges', 250, 0, 100000, false, 'Gems for a level 3 badge'], ['badge_g4', 'badges', 800, 0, 100000, false, 'Gems for a level 4 badge'], ['badge_g5', 'badges', 2500, 0, 100000, false, 'Gems for a level 5 badge'],
  ['badge_quiz_1', 'badges', 1, 1, 100000, false, 'Quiz badge 1 (right answers)'], ['badge_quiz_2', 'badges', 5, 1, 100000, false, 'Quiz badge 2'], ['badge_quiz_3', 'badges', 25, 1, 100000, false, 'Quiz badge 3'], ['badge_quiz_4', 'badges', 100, 1, 100000, false, 'Quiz badge 4'], ['badge_quiz_5', 'badges', 500, 1, 100000, false, 'Quiz badge 5'],
  ['badge_mir_1', 'badges', 5, 1, 10000, false, 'Learning with Mirelo 1 (puzzles)'], ['badge_mir_2', 'badges', 20, 1, 10000, false, 'Learning with Mirelo 2'], ['badge_mir_3', 'badges', 50, 1, 10000, false, 'Learning with Mirelo 3'], ['badge_mir_4', 'badges', 100, 1, 10000, false, 'Learning with Mirelo 4'],
  ['badge_trade_1', 'badges', 1, 1, 12, false, "Trader's collection 1 (toys)"], ['badge_trade_2', 'badges', 4, 1, 12, false, "Trader's collection 2"], ['badge_trade_3', 'badges', 8, 1, 12, false, "Trader's collection 3"], ['badge_trade_4', 'badges', 12, 1, 12, false, "Trader's collection 4"],
  // 0.6.140 (EPIC-5): the Sky travel card (owner only)
  ['sky_harbours', 'sky', 3, 0, 8, false, 'Sky harbours (Lanternmasts) per world'],
  ['sky_charts', 'sky', 5, 0, 5, false, 'Sky charts per world (Hesper)'],
  ['sky_ticket', 'sky', 40, 1, 100000, false, 'Sky ticket price (gems)'],
  ['sky_first', 'sky', 1, 0, 1, false, 'Free first ticket on (1) or off (0)'],
  ['sky_chore_wood', 'sky', 10, 1, 200, false, 'Harbour chore: wood to bring'],
  ['sky_chore_stone', 'sky', 10, 1, 200, false, 'Harbour chore: stone to bring'],
  ['sky_chore_dirt', 'sky', 10, 1, 200, false, 'Harbour chore: dirt to bring'],
  ['sky_chore_tickets', 'sky', 1, 1, 5, false, 'Tickets a harbour chore gives'],
  ['sky_mission_share', 'sky', 25, 0, 100, false, 'Easy missions that give a sky ticket instead of gems (percent)'],
  ['sky_ships', 'sky', 4, 1, 8, false, 'Airships in the sky at once'],
  ['sky_kinds', 'sky', 10, 1, 10, false, 'Airship kinds that take turns'],
  ['sky_speed', 'sky', 16, 4, 40, false, 'Airship top speed (blocks a second)'],
  ['sky_size', 'sky', 60, 30, 90, false, 'Airship length (blocks)'],
  ['sky_lane', 'sky', 20, 20, 60, false, 'Height between airship lanes (blocks)'],
  ['sky_gap', 'sky', 40, 20, 300, false, 'Nearest any two airships may come (blocks; checked by the tests)'],
  ['sky_dock', 'sky', 20, 8, 90, false, 'Seconds an airship waits at a stop'],
  ['sky_linked', 'sky', 6, 0, 6, false, 'Sky islands on the tour'],
  ['sky_secret', 'sky', 5, 0, 5, false, 'Secret sky islands (one per sky chart)'],
  ['sky_far', 'sky', 3, 0, 3, false, 'Far sky islands (no route)'],
  ['sky_top', 'sky', 84, 74, 88, false, 'Height of the island grass (blocks; the world is 96 tall). Changes only land no player has changed'],
  ['sky_chest_first', 'sky', 60, 0, 10000, false, 'Sky challenge chest: first time (gems)'],
  ['sky_chest_day', 'sky', 5, 0, 1000, false, 'Sky challenge chest: once a day after (gems)'],
  ['sky_glider_1', 'sky', 250, 1, 1000000, false, 'Driftwing glider (level 1)'],
  ['sky_glider_2', 'sky', 750, 1, 1000000, false, 'Upgrade to Broadwing (level 2)'],
  ['sky_glider_3', 'sky', 2000, 1, 1000000, false, 'Upgrade to Steadytail (level 3)'],
  ['sky_glider_4', 'sky', 5000, 1, 1000000, false, 'Upgrade to Breezecatcher (level 4)'],
  ['sky_glider_5', 'sky', 12000, 1, 1000000, false, 'Upgrade to Goldengear (level 5)'],
  ['sky_goggles', 'sky', 150, 1, 1000000, false, 'Sky goggles (a look)'],
  ['sky_backpack', 'sky', 400, 1, 1000000, false, 'Brass backpack (a look)'],
  ['sky_umbrella', 'sky', 10, 1, 100000, false, 'Spare umbrella'],
  ['sky_glide_fall', 'sky', 30, 10, 90, false, 'A glider opens on a fall of this many blocks'],
  ['sky_badge_1', 'sky', 1, 1, 14, false, 'Sky explorer badge 1 (islands visited)'],
  ['sky_badge_2', 'sky', 3, 1, 14, false, 'Sky explorer badge 2'],
  ['sky_badge_3', 'sky', 6, 1, 14, false, 'Sky explorer badge 3'],
  ['sky_badge_4', 'sky', 11, 1, 14, false, 'Sky explorer badge 4'],
  ['sky_records', 'sky', 0, 0, 1, false, 'Sky travel records sent (1) or not (0). Set to 1 on 2 Dec 2026 after your privacy review'],  // 0.6.146 (SPEC-061): the grown-up PIN (owner only)
  ['gate_len', 'grownup', 4, 4, 6, false, 'Grown-up PIN length (digits; a PIN already chosen keeps its length)'],
  ['gate_tries', 'grownup', 5, 3, 20, false, 'Wrong PIN tries before the pad rests'],
  ['gate_rest', 'grownup', 5, 1, 60, false, 'Minutes the PIN pad rests'],
  ['gate_days', 'grownup', 7, 1, 30, false, 'Days an unlock code works'],
  // 0.6.156 (SPEC-079 v4): the number-words check, the money level, the monthly budget's highest amount, emailed codes
  ['gate_words', 'grownup', 3, 2, 5, false, 'Numbers in the number-words check'],
  ['gate_word_lo', 'grownup', 11, 1, 98, false, 'Lowest number in the words check'],
  ['gate_word_hi', 'grownup', 99, 12, 999, false, 'Highest number in the words check'],
  ['gate_words_tries', 'grownup', 3, 1, 10, false, 'Wrong tries before the words check rests'],
  ['gate_words_rest', 'grownup', 5, 1, 60, false, 'Minutes the words check rests'],
  ['gate_money_fresh', 'grownup', 0, 0, 60, false, 'Money: minutes a sign-in counts (0: a new sign-in every time)'],
  ['gate_budget_max', 'grownup', 200, 5, 10000, false, 'Highest monthly budget a grown-up can set (whole units of their currency, CAD to start)'],
  ['gate_email_min', 'grownup', 15, 5, 60, false, 'Minutes an emailed PIN code works'],
  ['gate_email_hour', 'grownup', 3, 1, 10, false, 'Emailed PIN codes a device can ask for in an hour'],
  // 0.6.157 (SPEC-081): the help centre (owner only)
  ['help_popular', 'help', 5, 1, 20, false, 'Articles on the help home page\'s Popular list'],
  ['help_reply_days', 'help', 3, 1, 30, false, 'Reply time we promise (working days; shown on Contact and in the game)'],
  ['help_msgs_day', 'help', 3, 1, 20, false, 'Game messages a device can send a day (Get help)'],
  ['help_keep_days', 'help', 30, 7, 365, false, 'Days a game message\'s note is kept (delete support emails 30 days after closing)'],
  // 0.6.158 (SPEC-080): purchases and refunds (owner only)
  ['refund_window_hours', 'purchases', 48, 1, 168, false, 'Hours Google Play handles refunds (the receipt sends grown-ups to Google Play inside it)'],
  ['purchase_lines', 'purchases', 4, 2, 20, false, 'Purchase lines shown before Show more'],
  // 0.6.159 (SPEC-082): the purchase engine and AI costs (owner only); the server and the database read them
  ['buy_live', 'engine', 0, 0, 1, false, 'Offers in For grown-ups: 1 shows the products switched on (only after the lawyer review, CF-001)'],
  ['buy_fee', 'engine', 15, 0, 50, true, 'Google Play service fee (%)'],
  ['ai_usd_cad', 'engine', 1.4, 0.5, 3, true, 'US dollar to Canadian dollar, for Anthropic costs'],
  ['ai_in_usd', 'engine', 2, 0, 100, true, "Model price: US dollars per million tokens in"],
  ['ai_out_usd', 'engine', 10, 0, 300, true, "Model price: US dollars per million tokens out"],
  ['ai_base', 'engine', 20, 0, 10000, false, 'AI cap: base amount each month (CAD)'],
  ['ai_share', 'engine', 100, 0, 200, false, 'AI cap: share of money kept from purchases with talks (%)'],
  ['ai_margin', 'engine', 10, 0, 100, false, "Anthropic's limit: margin above the AI cap (%)"],
  ['ai_high', 'engine', 15, 0, 500, false, 'High-usage line: AI cost above what talks earned (%)'],
  ['ai_warn', 'engine', 80, 10, 100, false, 'Warn at this share of the AI cap (%)'],
  ['prod_supporter_monthly_on', 'products', 0, 0, 1, false, 'Supporter Monthly: offered (1) or not (0)'],
  ['prod_supporter_monthly_gems', 'products', 0, 0, 100000, false, 'Supporter Monthly: gems with the first month'],
  ['prod_supporter_monthly_talks', 'products', 1, 0, 1000, false, 'Guardian (Supporter Monthly): tutoring talks with Mirelo a day (SPEC-138)'],
  ['prod_supporter_lifetime_on', 'products', 0, 0, 1, false, 'Supporter Lifetime: offered (1) or not (0)'],
  ['prod_supporter_lifetime_gems', 'products', 1000, 0, 100000, false, 'Supporter Lifetime: gems once (the first gift)'],
  ['prod_supporter_lifetime_talks', 'products', 365, 0, 10000, false, 'Lifetime: tutoring talks with Mirelo (in all, once)'],
  ['prod_family_monthly_on', 'products', 0, 0, 1, false, 'Family (monthly): offered (1) or not (0). Create family_monthly in Play Console first'],
  ['prod_family_monthly_gems', 'products', 0, 0, 100000, false, 'Family: gems with the first month'],
  ['prod_family_monthly_talks', 'products', 2, 0, 1000, false, 'Family: tutoring talks with Mirelo a day, shared by the family\'s children (SPEC-138)'],
  // 0.6.206 (SPEC-100 E): paying by card on the website through Stripe (owner only); the server and the database read them
  ['web_pay', 'engine', 0, 0, 1, false, 'Pay by card on the website (Stripe): 1 on. Only once the Stripe keys are set in Supabase'],
  ['stripe_tax', 'engine', 0, 0, 1, false, 'Stripe Tax adds sales tax at checkout: 1 on (needs Stripe Tax set up in Stripe)'],
  ['pay_budget_default', 'engine', 20, 5, 200, false, 'Pay step: the monthly budget picked first when a grown-up has none (in their currency)'],
  // 0.6.208 (SPEC-100 F and J): connecting children and the plan rules (owner only); the database and the portal read them
  ['connect_tries', 'signup', 5, 1, 20, false, 'Connect a child: wrong user names in a row before a rest'],
  ['connect_rest_min', 'signup', 15, 1, 240, false, 'Connect a child: minutes of rest after too many wrong names'],
  ['connect_days', 'signup', 7, 1, 30, false, 'Connect a child: days a request waits for Yes on the child\'s device'],
  ['plan_kids_free', 'signup', 1, 1, 20, false, 'Free plan: children with full learning reports (safety controls are for every child)'],
  ['plan_kids_paid', 'signup', 6, 1, 20, false, 'Guardian, Family and Lifetime: children with full learning reports'],
  ['plan_adults_family', 'signup', 3, 1, 10, false, 'Family and Lifetime: grown-ups who share everything'],
  // 0.6.209 (SPEC-100 H): the portal tour's stops, on (1) or off (0)
  ['tour_home', 'signup', 1, 0, 1, false, 'Portal tour: the Home stop'], ['tour_activity', 'signup', 1, 0, 1, false, 'Portal tour: the Activity stop'],
  ['tour_limits', 'signup', 1, 0, 1, false, 'Portal tour: the Limits and safety stop'], ['tour_learning', 'signup', 1, 0, 1, false, 'Portal tour: the Learning stop'],
  ['tour_account', 'signup', 1, 0, 1, false, 'Portal tour: the Account stop'], ['tour_membership', 'signup', 1, 0, 1, false, 'Portal tour: the Membership stop (SPEC-127)'], ['tour_support', 'signup', 1, 0, 1, false, 'Portal tour: the Support stop'],
  // 0.6.160 (SPEC-083): Supporter packages (owner only); the database reads them
  ['sup_chest', 'supporter', 50, 0, 1000, false, 'Gems in each daily chest (each player in a Supporter family)'],
  ['sup_buildup', 'supporter', 1, 0, 1, false, "Monthly: unopened days add up (1) or not (0)"],
  ['sup_slots', 'supporter', 10, 0, 50, false, 'Extra cloud saves for a Supporter family'],
  ['sup_history', 'supporter', 180, 90, 730, false, 'Days of gem history in the parent portal for a Supporter family'],
  ['sup_hold', 'supporter', 365, 30, 1095, false, 'Days extra cloud saves are kept, locked, after Supporter ends'],
  // SPEC-127 (migration 0063): changing or cancelling a plan (owner only)
  ['plan_grace_days', 'supporter', 7, 1, 30, false, 'Days a plan keeps working while a failed payment is tried again (match Google Play\'s grace period)'],
  ['plan_remind_days', 'supporter', 7, 1, 30, false, 'Days before a move down or an end that the payer gets a reminder email'],
  ['plan_reason_cost', 'supporter', 1, 0, 1, false, 'Cancel reason shown: Costs too much (1 shown, 0 hidden)'],
  ['plan_reason_use', 'supporter', 1, 0, 1, false, "Cancel reason shown: We don't use it enough"],
  ['plan_reason_stopped', 'supporter', 1, 0, 1, false, 'Cancel reason shown: My child stopped playing'],
  ['plan_reason_other', 'supporter', 1, 0, 1, false, 'Cancel reason shown: Something else'],
  // 0.6.148 (SPEC-067): the parent portal (owner only)
  ['portal_idle', 'portal', 2, 1, 10, false, 'Minutes before For grown-ups in the game closes by itself'],
  ['portal_lines', 'portal', 4, 2, 20, false, 'Lines shown before Show more'],
  ['portal_days', 'portal', 90, 30, 365, false, 'Days the change history is kept'],
  // 0.6.150 (SPEC-068): sign-in with a second step (owner only); the database reads them
  ['signin_trust', 'signin', 30, 1, 90, false, 'Days "Trust this device" lasts'],
  ['signin_tries', 'signin', 5, 3, 20, false, 'Wrong codes before a rest'],
  ['signin_rest', 'signin', 15, 5, 120, false, 'Minutes of rest after too many wrong codes'],
  ['signin_code_min', 'signin', 10, 5, 30, false, 'Minutes an emailed code works'],
  ['signin_backup', 'signin', 10, 5, 20, false, 'Backup codes in a set'],
  ['signin_days', 'signin', 90, 30, 365, false, 'Days sign-in events are kept (Recent sign-ins, Sign-in help)'],
  // 0.6.161 (SPEC-078): 3D heroes
  ['hero_far', 'heroes', 40, 8, 200, false, 'Blocks past which other heroes are drawn simpler'],
  ['hero_most', 'heroes', 8, 0, 30, false, 'Most other heroes drawn in 3D at once'],
  ['hero_turn', 'heroes', 12, 3, 60, false, 'Seconds for one turn of the hero picture'],
  // 0.6.163 (EPIC-8): Quests (SPEC-085), Dungeons (SPEC-086) and Puzzle rooms (SPEC-087), owner only
  ['q_drop1', 'quests', 15, 0, 90, false, 'Quests: the first shuffle takes this share of the reward (%)'],
  ['q_step', 'quests', 5, 0, 50, false, 'Quests: each next shuffle takes this much more (% points)'],
  ['q_floor', 'quests', 25, 0, 100, false, 'Quests: a shuffled reward never goes below this share (%)'],
  ['q_reset_hour', 'quests', 0, 0, 23, false, 'Quests: the new list comes at this hour, Toronto time (0 is midnight)'],
  ['q_special_days', 'quests', 3, 1, 7, false, 'Quests: days an unfinished special quest stays'],
  ['q_mix_short', 'quests', 10, 3, 60, false, 'Quests: the first daily run (about minutes)'],
  ['q_mix_mid', 'quests', 30, 5, 120, false, 'Quests: the second daily run (about minutes)'],
  ['q_mix_long', 'quests', 60, 10, 240, false, 'Quests: the third daily run (about minutes)'],
  ['q_mix_special', 'quests', 75, 30, 300, false, 'Quests: the special quest (about minutes, 60 or more)'],
  ['q_mix_team', 'quests', 30, 5, 120, false, 'Quests: the team dungeon (about minutes)'],
  ['q_glow', 'quests', 1, 0, 1, false, 'Quests: the Golden glow on (1) or off (0)'],
  ['dun_count', 'dungeons', 10, 3, 10, false, 'Dungeons per world (the first six are solo, the last four team)'],
  ['dun_stones', 'dungeons', 20, 10, 60, false, 'Humstones per world'],
  ['dun_door', 'dungeons', 3, 0, 1000, false, 'Hidden doors: chance in 1,000 when digging a block at level 6 or below'],
  ['dun_hearts_g', 'dungeons', 8, 1, 20, false, 'Hearts in Gentle'],
  ['dun_hearts_b', 'dungeons', 6, 1, 20, false, 'Hearts in Bold'],
  ['dun_hearts_d', 'dungeons', 4, 1, 20, false, 'Hearts in Daring'],
  ['dun_refill', 'dungeons', 8, 1, 120, false, 'Seconds for one heart to come back at a rest stone'],
  ['dun_tries', 'dungeons', 25, 1, 200, false, 'Tries a day across all dungeons'],
  ['dun_rest', 'dungeons', 5, 2, 20, false, 'A rest stone every this many floors'],
  ['dun_b2', 'dungeons', 11, 2, 1000, false, 'Knee-deep starts at floor'],
  ['dun_b3', 'dungeons', 26, 3, 1000, false, 'Chin-deep starts at floor'],
  ['dun_b4', 'dungeons', 51, 4, 1000, false, 'Over-my-head starts at floor'],
  ['dun_b5', 'dungeons', 101, 5, 1000, false, 'Bottomless starts at floor'],
  ['dun_l2', 'dungeons', 5, 1, 100, false, 'Knee-deep opens at Delving level'],
  ['dun_l3', 'dungeons', 15, 1, 100, false, 'Chin-deep opens at Delving level'],
  ['dun_l4', 'dungeons', 30, 1, 100, false, 'Over-my-head opens at Delving level'],
  ['dun_l5', 'dungeons', 50, 1, 100, false, 'Bottomless opens at Delving level'],
  ['dun_xp_base', 'dungeons', 60, 1, 10000, false, 'Delving: XP for level 2'],
  ['dun_xp_growth', 'dungeons', 1.06, 1, 2, true, 'Delving: each level needs this many times more XP'],
  ['dun_xp_floor', 'dungeons', 8, 0, 1000, false, 'Delving XP for a floor cleared (times the band, 1 to 5)'],
  ['dun_xp_puzzle', 'dungeons', 12, 0, 1000, false, 'Delving XP for a puzzle solved'],
  ['dun_xp_end', 'dungeons', 40, 0, 10000, false, 'Delving XP for reaching the chest'],
  ['dun_run_min', 'dungeons', 3, 1, 20, false, 'Daily runs: fewest floors'],
  ['dun_run_max', 'dungeons', 10, 1, 40, false, 'Daily runs: most floors (the special quest: 2 more)'],
  ['dun_time_pct', 'dungeons', 170, 20, 500, false, "Time labels: our guess of a room's time, in % (correct it from real times in Insights, record run_ended)"],
  ['dun_look_mine', 'dungeons', 1, 0, 10, false, 'Look pieces: old mine (weight)'],
  ['dun_look_halls', 'dungeons', 1, 0, 10, false, 'Look pieces: stone halls (weight)'],
  ['dun_look_runes', 'dungeons', 1, 0, 10, false, 'Look pieces: rune floors (weight)'],
  ['dun_look_crystal', 'dungeons', 1, 0, 10, false, 'Look pieces: crystal caverns (weight)'],
  ['dun_look_float', 'dungeons', 1, 0, 10, false, 'Look pieces: floating rocks (weight, more with depth)'],
  ['dun_look_lava', 'dungeons', 1, 0, 10, false, 'Look pieces: lava (weight, more with depth)'],
  ['dun_hint', 'dungeons', 30, 0, 100, false, 'Chance a character gives a humstone hint when you talk to them (%)'],
  ['dun_lights', 'dungeons', 6, 1, 12, false, 'Underhum lights: how many lights may light a dungeon at once, the hero\'s lamp included (the nearest torches, crystals, lava). Fewer is faster on phones'],
  ['dun_shadows', 'dungeons', 1, 0, 1, false, 'Underhum shadows: lights that cast shadows below (0 or 1; slow phones turn them off by themselves)'],
  ['dun_gentle_light', 'dungeons', 40, 0, 100, false, 'Gentle brightness: how much brighter Gentle dungeons are than Bold (%)'],
  ['dun_records', 'dungeons', 0, 0, 1, false, 'Dungeon records sent (1) or not (0). Set to 1 after your privacy review'],
  ['pz_code_on', 'puzzles', 1, 0, 1, false, 'Hidden number code: on (1) or off (0)'],
  ['pz_code_w', 'puzzles', 10, 0, 100, false, 'Hidden number code: how often (weight)'],
  ['pz_arrow_on', 'puzzles', 1, 0, 1, false, 'Arrow lock: on (1) or off (0)'],
  ['pz_arrow_w', 'puzzles', 10, 0, 100, false, 'Arrow lock: how often (weight)'],
  ['pz_tiles_on', 'puzzles', 1, 0, 1, false, 'Safe-path tile floor: on (1) or off (0)'],
  ['pz_tiles_w', 'puzzles', 10, 0, 100, false, 'Safe-path tile floor: how often (weight)'],
  ['pz_statues_on', 'puzzles', 1, 0, 1, false, 'Statues onto plates: on (1) or off (0)'],
  ['pz_statues_w', 'puzzles', 8, 0, 100, false, 'Statues onto plates: how often (weight)'],
  ['pz_riddle_on', 'puzzles', 1, 0, 1, false, 'Riddle door: on (1) or off (0)'],
  ['pz_riddle_w', 'puzzles', 8, 0, 100, false, 'Riddle door: how often (weight)'],
  ['pz_levers_on', 'puzzles', 1, 0, 1, false, 'Lever order: on (1) or off (0)'],
  ['pz_levers_w', 'puzzles', 10, 0, 100, false, 'Lever order: how often (weight)'],
  ['pz_mirrors_on', 'puzzles', 1, 0, 1, false, 'Mirrors and light beams: on (1) or off (0)'],
  ['pz_mirrors_w', 'puzzles', 8, 0, 100, false, 'Mirrors and light beams: how often (weight)'],
  ['pz_runes_on', 'puzzles', 1, 0, 1, false, 'Rune board: on (1) or off (0)'],
  ['pz_runes_w', 'puzzles', 10, 0, 100, false, 'Rune board: how often (weight)'],
  ['pz_scale_on', 'puzzles', 1, 0, 1, false, 'Balance scale: on (1) or off (0)'],
  ['pz_scale_w', 'puzzles', 10, 0, 100, false, 'Balance scale: how often (weight)'],
  ['pz_lava_on', 'puzzles', 1, 0, 1, false, 'Platforms over lava: on (1) or off (0)'],
  ['pz_lava_w', 'puzzles', 6, 0, 100, false, 'Platforms over lava: how often (weight)'],
  ['pz_symbols_on', 'puzzles', 1, 0, 1, false, 'Symbol code: on (1) or off (0)'],
  ['pz_symbols_w', 'puzzles', 8, 0, 100, false, 'Symbol code: how often (weight)'],
  ['pz_count_on', 'puzzles', 1, 0, 1, false, 'Counting room: on (1) or off (0)'],
  ['pz_count_w', 'puzzles', 8, 0, 100, false, 'Counting room: how often (weight)'],
  ['pz_colours_on', 'puzzles', 1, 0, 1, false, 'Colour code: on (1) or off (0)'],
  ['pz_colours_w', 'puzzles', 8, 0, 100, false, 'Colour code: how often (weight)'],
  ['pz_mixing_on', 'puzzles', 1, 0, 1, false, 'Colour mixing: on (1) or off (0)'],
  ['pz_mixing_w', 'puzzles', 6, 0, 100, false, 'Colour mixing: how often (weight)'],
  ['pz_memory_on', 'puzzles', 1, 0, 1, false, 'Memory tiles: on (1) or off (0)'],
  ['pz_memory_w', 'puzzles', 8, 0, 100, false, 'Memory tiles: how often (weight)'],
  ['pz_latin_on', 'puzzles', 1, 0, 1, false, 'Logic grid: on (1) or off (0)'],
  ['pz_latin_w', 'puzzles', 8, 0, 100, false, 'Logic grid: how often (weight)'],
  ['pz_fraction_on', 'puzzles', 1, 0, 1, false, 'Fraction ring: on (1) or off (0)'],
  ['pz_fraction_w', 'puzzles', 8, 0, 100, false, 'Fraction ring: how often (weight)'],
  ['pz_times_on', 'puzzles', 1, 0, 1, false, 'Times-table door: on (1) or off (0)'],
  ['pz_times_w', 'puzzles', 8, 0, 100, false, 'Times-table door: how often (weight)'],
  ['pz_change_on', 'puzzles', 1, 0, 1, false, 'Exact change: on (1) or off (0)'],
  ['pz_change_w', 'puzzles', 8, 0, 100, false, 'Exact change: how often (weight)'],
  ['pz_letters_on', 'puzzles', 1, 0, 1, false, 'Letter runes: on (1) or off (0)'],
  ['pz_letters_w', 'puzzles', 8, 0, 100, false, 'Letter runes: how often (weight)'],
  ['pz_jigsaw_on', 'puzzles', 1, 0, 1, false, 'Jigsaw: on (1) or off (0)'],
  ['pz_jigsaw_w', 'puzzles', 8, 0, 100, false, 'Jigsaw: how often (weight)'],
  ['pz_spot_on', 'puzzles', 1, 0, 1, false, 'Spot the difference: on (1) or off (0)'],
  ['pz_spot_w', 'puzzles', 8, 0, 100, false, 'Spot the difference: how often (weight)'],
  ['pz_bells_on', 'puzzles', 1, 0, 1, false, 'Bell tune: on (1) or off (0)'],
  ['pz_bells_w', 'puzzles', 6, 0, 100, false, 'Bell tune: how often (weight)'],
  ['pz_sorting_on', 'puzzles', 1, 0, 1, false, 'Sorting room: on (1) or off (0)'],
  ['pz_sorting_w', 'puzzles', 8, 0, 100, false, 'Sorting room: how often (weight)'],
  ['pz_power_on', 'puzzles', 1, 0, 1, false, 'Power path: on (1) or off (0)'],
  ['pz_power_w', 'puzzles', 8, 0, 100, false, 'Power path: how often (weight)'],
  ['pz_lights_on', 'puzzles', 1, 0, 1, false, 'Light switches: on (1) or off (0)'],
  ['pz_lights_w', 'puzzles', 6, 0, 100, false, 'Light switches: how often (weight)'],
  ['pz_water_on', 'puzzles', 1, 0, 1, false, 'Water levels: on (1) or off (0)'],
  ['pz_water_w', 'puzzles', 6, 0, 100, false, 'Water levels: how often (weight)'],
  ['pz_ice_on', 'puzzles', 1, 0, 1, false, 'Ice floor: on (1) or off (0)'],
  ['pz_ice_w', 'puzzles', 6, 0, 100, false, 'Ice floor: how often (weight)'],
  ['pz_gears_on', 'puzzles', 1, 0, 1, false, 'Gears: on (1) or off (0)'],
  ['pz_gears_w', 'puzzles', 6, 0, 100, false, 'Gears: how often (weight)'],
  ['pz_slide_on', 'puzzles', 1, 0, 1, false, 'Sliding blocks: on (1) or off (0)'],
  ['pz_slide_w', 'puzzles', 6, 0, 100, false, 'Sliding blocks: how often (weight)'],
  ['pz_pipes_on', 'puzzles', 1, 0, 1, false, 'Pipes: on (1) or off (0)'],
  ['pz_pipes_w', 'puzzles', 6, 0, 100, false, 'Pipes: how often (weight)'],
  ['pz_pattern_on', 'puzzles', 1, 0, 1, false, 'Pattern copy: on (1) or off (0)'],
  ['pz_pattern_w', 'puzzles', 8, 0, 100, false, 'Pattern copy: how often (weight)'],
  ['pz_shadow_on', 'puzzles', 1, 0, 1, false, 'Shadow match: on (1) or off (0)'],
  ['pz_shadow_w', 'puzzles', 6, 0, 100, false, 'Shadow match: how often (weight)'],
  ['pz_coded_on', 'puzzles', 1, 0, 1, false, 'Coded path: on (1) or off (0)'],
  ['pz_coded_w', 'puzzles', 6, 0, 100, false, 'Coded path: how often (weight)'],
  ['pz_map_on', 'puzzles', 1, 0, 1, false, 'Map reading: on (1) or off (0)'],
  ['pz_map_w', 'puzzles', 8, 0, 100, false, 'Map reading: how often (weight)'],
  ['pz_climb_on', 'puzzles', 1, 0, 1, false, 'Block climb: on (1) or off (0)'],
  ['pz_climb_w', 'puzzles', 6, 0, 100, false, 'Block climb: how often (weight)'],
  ['pz_bridge_on', 'puzzles', 1, 0, 1, false, 'Falling bridge: on (1) or off (0)'],
  ['pz_bridge_w', 'puzzles', 6, 0, 100, false, 'Falling bridge: how often (weight)'],
  ['pz_mod_base', 'puzzles', 5, 0, 100, false, 'Modifiers (dark, mirrored, a moving hazard, fewer hints): chance on any room (%)'],
  ['pz_mod_step', 'puzzles', 2, 0, 50, false, 'Modifiers: more for every 10 floors down (% points)'],
  ['pz_hint', 'puzzles', 180, 30, 1800, false, 'Seconds stuck before a gentle hint glows'],
  ['pz_moves', 'puzzles', 50000, 1000, 500000, false, 'Solver: most moves before a room counts as too long to check'],
  ['pz_ms', 'puzzles', 200, 20, 2000, false, 'Solver: about this many milliseconds (moves decide, so every phone agrees)'],
  ['pz_misses', 'puzzles', 3, 1, 10, false, 'Solver: misses before a room is made one step easier'],
  ['pz_secret', 'puzzles', 10, 0, 100, false, 'Chance of a secret side room on a floor (%)'],
  // 0.6.164 (SPEC-089), owner only
  ['pts_base', 'points', 10, 1, 10000, false, 'Dungeon points: base points of a run'],
  ['pts_band_1', 'points', 1, 0, 100, true, 'Points: times for Toe-deep'],
  ['pts_band_2', 'points', 1.5, 0, 100, true, 'Points: times for Knee-deep'],
  ['pts_band_3', 'points', 2.5, 0, 100, true, 'Points: times for Chin-deep'],
  ['pts_band_4', 'points', 4, 0, 100, true, 'Points: times for Over-my-head'],
  ['pts_band_5', 'points', 6, 0, 100, true, 'Points: times for Bottomless'],
  ['pts_10', 'points', 1, 0, 100, true, 'Points: times for the about-10-minute run'],
  ['pts_30', 'points', 2.5, 0, 100, true, 'Points: times for the about-30-minute run'],
  ['pts_60', 'points', 5, 0, 100, true, 'Points: times for the about-1-hour run'],
  ['pts_sp', 'points', 8, 0, 100, true, 'Points: times for the special quest'],
  ['pts_speed_1', 'points', 10, 1, 99, false, 'Speed bonus step 1 (% faster, % more points)'],
  ['pts_speed_2', 'points', 25, 1, 99, false, 'Speed bonus step 2 (%)'],
  ['pts_speed_3', 'points', 50, 1, 99, false, 'Speed bonus step 3 (%, the most)'],
  ['lb_on', 'points', 0, 0, 1, false, 'Leaderboards on (1) or off (0). Off until your privacy review; a child appears only after a grown-up turns it on'],
  ['lb_top', 'points', 100, 10, 500, false, 'Leaderboards: how many places shown'],
  // 0.6.165 (SPEC-088), owner only
  ['pz_switches_on', 'puzzles', 1, 0, 1, false, 'Two switches far apart (team): on (1) or off (0)'],
  ['pz_switches_w', 'puzzles', 10, 0, 100, false, 'Two switches far apart: how often (weight)'],
  ['pz_plates_on', 'puzzles', 1, 0, 1, false, 'Weight plates (team): on (1) or off (0)'],
  ['pz_plates_w', 'puzzles', 10, 0, 100, false, 'Weight plates: how often (weight)'],
  ['pz_gate_on', 'puzzles', 1, 0, 1, false, 'Hold the gate (team): on (1) or off (0)'],
  ['pz_gate_w', 'puzzles', 8, 0, 100, false, 'Hold the gate: how often (weight)'],
  ['pz_split_on', 'puzzles', 1, 0, 1, false, 'Split clue (team): on (1) or off (0)'],
  ['pz_split_w', 'puzzles', 8, 0, 100, false, 'Split clue: how often (weight)'],
  ['pz_twin_on', 'puzzles', 1, 0, 1, false, 'Twin rune boards (team): on (1) or off (0)'],
  ['pz_twin_w', 'puzzles', 8, 0, 100, false, 'Twin rune boards: how often (weight)'],
  ['pts_team', 'points', 1.5, 1, 10, true, 'Points: times for a team run'],
  ['badge_team_1', 'badges', 1, 1, 1000, false, 'Team diver 1: team dungeons finished'],
  ['badge_team_2', 'badges', 5, 1, 1000, false, 'Team diver 2'],
  ['badge_team_3', 'badges', 15, 1, 1000, false, 'Team diver 3'],
  ['badge_team_4', 'badges', 40, 1, 1000, false, 'Team diver 4'],
  ['badge_note_1', 'badges', 1, 1, 1000, false, 'Note-finder 1: secret rooms cracked'],
  ['badge_note_2', 'badges', 3, 1, 1000, false, 'Note-finder 2: secret rooms cracked'],
  ['badge_note_3', 'badges', 10, 1, 1000, false, 'Note-finder 3: secret rooms cracked'],
  ['badge_note_4', 'badges', 25, 1, 1000, false, 'Note-finder 4: secret rooms cracked'],
  // 0.6.183 (SPEC-099), owner only: the First dive
  ['fd_on', 'firstdive', 1, 0, 1, false, 'First dive on (1) or off (0)'],
  ['fd_floors', 'firstdive', 2, 1, 5, false, 'First dive: floors'],
  ['fd_band', 'firstdive', 1, 1, 5, false, 'First dive: band (1 Toe-deep, 2 Knee-deep, 3 Chin-deep, 4 Over-my-head, 5 Bottomless)'],
  ['fd_code', 'firstdive', 1, 0, 1, false, 'First dive rooms: Hidden number code on (1) or off (0)'],
  ['fd_arrow', 'firstdive', 1, 0, 1, false, 'First dive rooms: Arrow lock on (1) or off (0)'],
  ['fd_hint', 'firstdive', 60, 10, 1800, false, 'First dive: seconds stuck before a room\'s hint glows'],
  ['fd_badge', 'firstdive', 1, 0, 1, false, 'First dive badge on (1) or off (0)'],
  // 0.6.298 (SPEC-143): Running and stamina, owner only. Each change shows as a marker on the economy chart (the spec's part D)
  ['run_on', 'run', 1, 0, 1, false, 'Running on (1) or off (0): Shift, W twice, the RUN button and L3 for every player'],
  ['run_speed', 'run', 1.4, 1, 2, true, 'Running speed (times walking): 1.4 = 7 blocks a second'],
  ['run_max_speed', 'run', 10.5, 5, 15, true, 'Fastest speed (blocks a second): running with Quick feet never goes faster than this'],
  ['run_stamina_s', 'run', 8, 1, 60, true, 'Stamina (seconds): how long a full ring lasts while running'],
  ['run_refill_delay_s', 'run', 1, 0, 10, true, 'Rest before refilling (seconds): the ring starts to fill this long after running stops'],
  ['run_refill_s', 'run', 4, 1, 60, true, 'Refill time (seconds): from empty to full'],
  ['run_low_s', 'run', 2, 0, 10, true, 'Almost out (seconds left): the ring turns orange and pulses'],
  ['run_restart_pct', 'run', 25, 0, 100, false, 'Run again at (% full): after the ring empties, running starts again once it is this full'],
  ['run_dbl_tap_ms', 'run', 300, 100, 1000, false, 'Double tap of W (milliseconds): two taps this close start running'],
  ['run_in_dungeons', 'run', 0, 0, 1, false, 'Running in the Underhum on (1) or off (0): the lava gaps and rooms are made for walking'],
  ['run_tip', 'run', 1, 0, 1, false, 'First-time tip on (1) or off (0): "Hold Shift to run!" once per hero after a long walk'],
  // SPEC-168: Lock-on, owner only. Every change: who, when, Undo and a marker on the economy chart. The ring's colours are hues
  // in degrees (orange 15 to 45, gold 40 to 60), so the ring can never be red
  ['lock_on', 'lock', 1, 0, 1, false, 'Lock-on on (1) or off (0) for every player: R, Tab, the LOCK button and R3'],
  ['lock_range', 'lock', 12, 4, 30, false, 'Lock range (blocks): R, LOCK and R3 lock the nearest monster this close that the hero can see'],
  ['lock_drop', 'lock', 16, 6, 40, false, 'Let go at (blocks): the lock ends when the target is further away than this (never less than the lock range)'],
  ['lock_lost_s', 'lock', 2, 0.5, 10, true, 'Out of sight (seconds): the lock ends when the target has been hidden this long'],
  ['lock_cam_speed', 'lock', 1, 0, 4, true, 'Camera turn speed: how quickly the camera turns to keep the target in view (0 = never turns; Calm motion never turns)'],
  ['lock_pulse_s', 'lock', 1.5, 1, 5, true, 'Ring pulse (seconds): one gentle pulse this often, never faster than once a second; steady with Calm motion'],
  ['lock_ring_monster', 'lock', 30, 15, 45, false, 'Ring colour for a monster (hue in degrees): 30 = soft orange; 15 to 45 only, never red'],
  ['lock_ring_friend', 'lock', 46, 40, 60, false, 'Ring colour for a friendly thing (hue in degrees): 46 = soft gold; 40 to 60 only'],
  ['lock_friendly', 'lock', 1, 0, 1, false, 'Friendly things (1) or monsters only (0): with no monster near, the lock goes to a seller, quiz friend, humstone, chest, staff, catapult or straw target'],
  ['lock_lesson', 'lock', 1, 0, 1, false, 'Lock-on lesson on (1) or off (0): once per device, for heroes who finished the first adventure before lock-on'],
  // SPEC-144 (0.6.300): game controllers
  ['ctl_on', 'ctl', 1, 0, 1, false, 'Game controllers on (1) or off (0): off, a controller does nothing and the touch controls stay'],
  ['ctl_dead', 'ctl', 0.15, 0.02, 0.6, true, 'How far a stick must move before it counts (0 to 1 of its way); smaller is more sensitive'],
  ['ctl_look_speed', 'ctl', 1, 0.2, 4, true, 'How fast the right stick turns the view, times the player\'s own Turning setting'],
  ['ctl_ready_line', 'ctl', 1, 0, 1, false, 'The "Controller ready!" line once per session on (1) or off (0)'],
  // SPEC-165: Hero size, owner only. Every change: who, when, Undo and a marker on the economy chart. 1.6, 1.77 and 1.5 give back the hero of 0.6.334
  ['hero_body_h', 'herosize', 1.9, 1.6, 1.95, true, 'Body height (blocks): the box the hero bumps into things with; under 2 so a 2-high gap always fits'],
  ['hero_head_top', 'herosize', 1.85, 1.6, 1.95, true, 'Head top (blocks): every outfit is drawn with the top of its head here (hats not counted); at most 0.2 over the body height'],
  ['hero_eye_h', 'herosize', 1.75, 1.4, 1.85, true, 'Eye height (blocks): the view through the eyes; the camera behind rises by the same amount over 1.5; at least 0.1 under the body height'],
  ['hero_dwarf_share', 'herosize', 0.9, 0.8, 1, true, 'Dwarf height (share of the head top): 0.9 = 90%, about 1.67 blocks'],
  // 0.6.190 (SPEC-101): Jumping and climbing, owner only (not economy numbers: no marker on the economy chart)
  ['dj_on', 'jump', 1, 0, 1, false, 'Double jump on (1) or off (0): the double jump and the pull-up for every player'],
  ['dj_height', 'jump', 2.5, 1.3, 4, true, 'Double jump height (blocks): how high the feet go from the ground with the second jump. 2.5 clears 2 blocks, not 3'],
  ['dj_air_jumps', 'jump', 1, 0, 3, false, 'Jumps in the air: extra jumps before landing (1 = double jump)'],
  ['ledge_reach', 'jump', 2, 1, 3, true, 'Highest ledge to pull up (blocks): the highest ledge the hero catches and climbs onto'],
  ['ledge_time', 'jump', 0.5, 0.2, 2, true, 'Pull-up time (seconds): how long the pull-up move takes'],
  ['mon_climb_on', 'jump', 1, 0, 1, false, 'Monsters climb on (1) or off (0): every monster chases and can pull up a 2-block ledge while chasing'],
  ['mon_climb_fast', 'jump', 0.5, 0.2, 3, true, 'Climb time, power 3 and up (seconds): strong monsters climb quickly'],
  ['mon_climb_slow', 'jump', 1, 0.2, 5, true, 'Climb time, power 1 and 2 (seconds): Goblins and Imps scramble'],
  ['mon_detour', 'jump', 6, 0, 12, false, 'Easy way first (blocks): how far a monster looks for a lower way up before climbing'],
  ['mon_giveup', 'jump', 10, 3, 60, false, 'Give up after (seconds): a monster stops chasing a hero it cannot reach and wanders home'],
  ['dj_tip', 'jump', 1, 0, 1, false, 'First-time tip on (1) or off (0): "Tap JUMP twice to climb up!" once per hero'],
  // SPEC-113 (EPIC-12): shared worlds, Open worlds and the Dreneric worlds (owner only)
  ['world_msgs_sec', 'worlds', 90, 10, 2500, false, 'Live messages a second the whole game aims for: every device sends less often when many play (the free plan allows 100)'],
  ['world_move_ms', 'worlds', 500, 250, 5000, false, 'Fastest a hero sends its moves (milliseconds), with few players'],
  ['world_ws_ms', 'worlds', 330, 200, 3000, false, 'Fastest the leading device sends monsters (milliseconds), with few players'],
  ['world_slow_ms', 'worlds', 60000, 1000, 120000, false, 'Slowest a hero sends its moves (milliseconds), when the game is busy'],
  ['world_list_secs', 'worlds', 30, 30, 300, false, 'Worlds tab: seconds between list refreshes'],
  ['world_prompt_min', 'worlds', 15, 1, 240, false, '"Want friends to visit?" card: minutes of play in a Just me world first'],
  ['world_msgs_month_k', 'worlds', 1900, 100, 1000000, false, 'Live messages a month the game aims for, in thousands (the free plan stops at 2,000): play slows down when the month runs ahead'],
  ['world_lim_free', 'worlds', 4, 2, 32, false, 'Players in a world at once, owner Free (or no grown-up)'],
  ['world_lim_guardian', 'worlds', 8, 2, 32, false, 'Players in a world at once, owner Guardian'],
  ['world_lim_family', 'worlds', 10, 2, 32, false, 'Players in a world at once, owner Family or Lifetime'],
  ['world_lim_dreneric', 'worlds', 32, 2, 64, false, 'Players in each Dreneric world at once'],
  ['world_all_max', 'worlds', 0, 0, 10000, false, 'Players in shared worlds at once across the game (0 = no limit)'],
  ['world_home_short', 'worlds', 5, 1, 120, false, 'Send home: the short time (minutes)'],
  ['world_home_long', 'worlds', 1440, 60, 10080, false, 'Send home: the long time (minutes)'],
  ['world_list_max', 'worlds', 20, 1, 100, false, 'Open worlds shown in the list at most'],
  ['world_pause', 'worlds', 0, 0, 1, false, 'Pause: no new joins to any shared world (1) or open (0)'],
  // SPEC-116 (EPIC-12): friends
  ['friend_max', 'worlds', 50, 5, 200, false, 'Friends: the most friends a child can have'],
  ['friend_expire_days', 'worlds', 7, 1, 30, false, 'Friends: days a friend request waits before it ends'],
  ['friend_asks_day', 'worlds', 20, 1, 100, false, 'Friends: the most friend requests a child can send a day'],
  ['friend_poll_secs', 'worlds', 60, 30, 600, false, "Friends: seconds between online status checks (30 at the lowest; a friend counts as offline after twice this)"],
  // 0.6.195 (SPEC-103): the Catapult range card (owner only)
  ['cat_on', 'catapult', 1, 0, 1, false, 'Catapult ranges on (1) or off (0): the ranges at every castle, the practice and Fire Boots'],
  ['cat_gravity', 'catapult', 9.8, 3, 20, true, 'Gravity (m/s²): how fast throws fall. Earth is 9.8'],
  ['cat_vmax', 'catapult', 26, 10, 40, true, 'Top speed (m/s): how fast a throw leaves the catapult at pull 10'],
  ['cat_speed_pumpkin', 'catapult', 1.1, 0.5, 1.5, true, 'Pumpkin speed factor: a light pumpkin flies a bit farther'],
  ['cat_speed_rock', 'catapult', 1, 0.5, 1.5, true, 'Rock speed factor'],
  ['cat_speed_fireball', 'catapult', 1, 0.5, 1.5, true, 'Fireball speed factor'],
  ['cat_speed_cannonball', 'catapult', 0.85, 0.5, 1.5, true, 'Cannonball speed factor: a heavy cannonball does not go as far'],
  ['cat_stage_2', 'catapult', 10, 1, 500, false, 'Hits for stage 2 (Steady): no aim line, the last 3 paths show'],
  ['cat_stage_3', 'catapult', 25, 2, 1000, false, 'Hits for stage 3 (Sure Shot): no lines at all'],
  ['cat_dist_1_lo', 'catapult', 12, 3, 100, false, 'Stage 1 ring: nearest (m)'],
  ['cat_dist_1_hi', 'catapult', 25, 4, 100, false, 'Stage 1 ring: farthest (m)'],
  ['cat_dist_2_lo', 'catapult', 20, 3, 100, false, 'Stage 2 ring: nearest (m)'],
  ['cat_dist_2_hi', 'catapult', 40, 4, 100, false, 'Stage 2 ring: farthest (m)'],
  ['cat_dist_3_lo', 'catapult', 30, 3, 100, false, 'Stage 3 ring: nearest (m)'],
  ['cat_dist_3_hi', 'catapult', 60, 4, 100, false, 'Stage 3 ring: farthest (m)'],
  ['cat_hit_r', 'catapult', 2.5, 1, 6, true, "Hit radius (m): a landing this close to the ring's middle is a hit"],
  ['cat_hut_pumpkin', 'catapult', 3, 1, 10, false, 'Pumpkins to knock the hut down'],
  ['cat_hut_rock', 'catapult', 2, 1, 10, false, 'Rocks to knock the hut down'],
  ['cat_hut_fireball', 'catapult', 1, 1, 10, false, 'Fireballs to knock the hut down'],
  ['cat_hut_cannonball', 'catapult', 1, 1, 10, false, 'Cannonballs to knock the hut down'],
  ['cat_hut_move_1', 'catapult', 30, 5, 60, false, 'Hut moves at least this far (metres) when rebuilt: Learner stage'],
  ['cat_hut_move_2', 'catapult', 38, 5, 60, false, 'Hut moves at least this far (metres) when rebuilt: Steady stage'],
  ['cat_hut_move_3', 'catapult', 45, 5, 60, false, 'Hut moves at least this far (metres) when rebuilt: Sure Shot stage (the field allows about 45 at most)'],
  ['cat_hut_rebuild', 'catapult', 30, 5, 300, false, 'Hut rebuild time (seconds) after it falls'],
  ['cat_tree_burn', 'catapult', 1, 0, 1, false, 'Catapult fireballs set trees on fire (1) or not (0): the same fire as the hero fireball (the Fire card, SPEC-173)'],
  ['cat_tip_after', 'catapult', 2, 1, 10, false, 'Misses in a row before a resident gives a tip'],
  ['cat_res_every', 'catapult', 12, 3, 120, false, "Seconds between the residents' practice throws"],
  ['cat_quest_lo', 'catapult', 3, 1, 20, false, 'Daily practice: fewest targets to hit'],
  ['cat_quest_hi', 'catapult', 6, 1, 20, false, 'Daily practice: most targets to hit'],
  ['cat_badge_1', 'catapult', 10, 1, 1000, false, 'Hits for the Steady Arm badge'],
  ['cat_badge_2', 'catapult', 25, 1, 1000, false, 'Hits for the Sure Shot badge'],
  ['cat_badge_3', 'catapult', 50, 1, 5000, false, 'Hits for the Far Flinger badge'],
  ['cat_badge_4', 'catapult', 100, 1, 10000, false, 'Hits for the Range Champion badge'],
  ['cat_per_castle', 'catapult', 1, 1, 2, false, "Catapults at a castle's range"],
  ['cat_per_great', 'catapult', 2, 1, 3, false, "Catapults at a great castle's range"],
  ['cat_boots_on', 'catapult', 1, 0, 1, false, "Fire Boots on (1) or off (0) as the daily practice's reward"],
  ['cat_boots_fade', 'catapult', 1, 0.3, 3, true, 'Fire Boots flames fade time (seconds)'],
  // 0.6.222 (SPEC-111): holes, trees and finer aiming
  ['cat_dig_on', 'catapult', 1, 0, 1, false, 'Throws dig holes (1) or not (0): rocks, cannonballs and fireballs dig where they land; read at the next game load'],
  ['cat_dig_rock', 'catapult', 1, 0, 4, false, 'Blocks a rock digs straight down where it lands'],
  ['cat_dig_big', 'catapult', 3, 0, 3, false, 'Cannonball and fireball crater: blocks across the top (the middle is also dug 2 deep; 4 blocks a throw at most)'],
  ['cat_deeper_on', 'catapult', 1, 0, 1, false, 'Hitting the same spot again digs 1 block deeper (1) or not (0)'],
  ['cat_deeper_r', 'catapult', 1, 0.2, 5, true, 'Same spot: a landing this close to a hole (metres)'],
  ['cat_deeper_s', 'catapult', 30, 1, 600, false, 'Same spot: within this many seconds of the hole'],
  ['cat_dig_max', 'catapult', 4, 1, 8, false, 'A hole is never deeper than this (blocks below the ground there)'],
  ['cat_tree_down', 'catapult', 1, 0, 1, false, 'Rocks and cannonballs knock trees down (1) or not (0): the tree grows back like a chopped one, no wood'],
  ['cat_angle_step', 'catapult', 1, 1, 10, false, 'Aiming: the angle moves this many degrees a step'],
  ['cat_pull_step', 'catapult', 0.1, 0.1, 1, true, 'Aiming: the pull moves this much a step (of 10)'],
  ['cat_drag_gain', 'catapult', 0.5, 0.1, 1, true, 'Aiming: a dragged slider moves this share of the finger or mouse (0.5: half as fast)'],
  ['cat_shift_steps', 'catapult', 5, 1, 20, false, 'Aiming: steps for Shift with an arrow key (computer)'],
  // SPEC-173: the Fire card (owner only). Every change is logged with who and when, can be undone, and marks the economy chart
  ['fire_on', 'fire', 1, 0, 1, false, 'Fire on (1) or off (0) in every world: fireballs set wild trees on fire'],
  ['fire_light_cool', 'fire', 3, 0.5, 60, true, 'A hero lights at most one new tree every (seconds)'],
  ['fire_burn_s', 'fire', 6, 1, 60, true, 'Burning time (seconds) before a tree becomes a dark stump (hero and catapult fireballs)'],
  ['fire_spread_s', 'fire', 2, 0.2, 30, true, 'Seconds after a tree catches before touching trees catch'],
  ['fire_spread_gap', 'fire', 1, 0, 4, true, 'Fire jumps to a tree whose crown is at most this many blocks away'],
  ['fire_chain_max', 'fire', 12, 1, 100, false, 'One fire burns at most this many trees and blocks'],
  ['fire_scorch_r', 'fire', 3, 0, 8, false, 'Grass scorched within this many blocks of a burning trunk (0: none)'],
  ['fire_scorch_days', 'fire', 1, 1, 14, false, 'Days before scorched grass is green again'],
  ['fire_scorch_max', 'fire', 4000, 0, 10000, false, 'Scorched grass blocks kept per world at most (the oldest greens first)'],
  ['fire_block_s', 'fire', 4, 1, 60, true, 'Fire burns everything: seconds a wooden block burns before it is gone'],
  ['fire_burning_max', 'fire', 6, 1, 12, false, 'Trees and blocks burning at once at most (more wait their turn)'],
  ['fire_lights_max', 'fire', 2, 0, 4, false, 'Glow lights for all fires together at most'],
  ['fire_smoke_max', 'fire', 40, 0, 80, false, 'Smoke puffs at once at most'],
  ['fire_dreneric', 'fire', 0, 0, 1, false, 'Fire in the Dreneric worlds (1) or not (0); Fire burns everything is never on there'],
  ['fire_calm_scale', 'fire', 0.6, 0.2, 1, true, 'Calm motion: flames this size, steady'],
  // 0.6.243 (SPEC-106): the Castle staff card (owner only); only the chore's gems are an economy number (a marker on the chart)
  ['town_on', 'towns', 1, 0, 1, false, 'Castle towns on (1) or off (0) in worlds made from now on (never changes a world already made)'],
  ['town_great', 'towns', 50, 0, 100, false, 'Share of castles that are great castles, in new worlds (%; 25 before towns)'],
  ['town_castle_w', 'towns', 60, 40, 64, false, 'Town width outside a castle (blocks), new worlds only'],
  ['town_castle_d', 'towns', 40, 30, 60, false, 'Town depth outside a castle (blocks), new worlds only'],
  ['town_great_w', 'towns', 120, 80, 160, false, 'Town width outside a great castle (blocks), new worlds only'],
  ['town_great_d', 'towns', 60, 40, 80, false, 'Town depth outside a great castle (blocks), new worlds only'],
  ['town_castle_houses', 'towns', 6, 0, 12, false, 'Houses in a castle town, new worlds only'],
  ['town_great_houses', 'towns', 14, 0, 24, false, 'Houses in a great castle town, new worlds only'],
  ['town_castle_shops', 'towns', 3, 0, 5, false, 'Workshops in a castle town (windmill, wood yard, potter, candle-maker, weaver, in that order), new worlds only'],
  ['town_great_shops', 'towns', 5, 0, 5, false, 'Workshops in a great castle town, new worlds only'],
  ['town_castle_folk', 'towns', 8, 0, 12, false, 'Townsfolk in a castle town, new worlds only'],
  ['town_great_folk', 'towns', 16, 0, 24, false, 'Townsfolk in a great castle town, new worlds only'],
  ['staff_on', 'staff', 1, 0, 1, false, 'Castle staff on (1) or off (0): off brings back the two wandering villagers'],
  ['staff_castle_guard', 'staff', 3, 0, 12, false, 'People in guard, in a castle'],
  ['staff_castle_kitchen', 'staff', 2, 0, 12, false, 'People in kitchen, in a castle'],
  ['staff_castle_stables', 'staff', 2, 0, 12, false, 'People in stables and crafts, in a castle'],
  ['staff_castle_running', 'staff', 1, 0, 12, false, 'People in running the castle, in a castle'],
  ['staff_castle_lords', 'staff', 2, 0, 12, false, "People in the lord's rooms, in a castle"],
  ['staff_castle_hunting', 'staff', 2, 0, 12, false, 'People in hunting and music, in a castle'],
  ['staff_great_guard', 'staff', 8, 0, 12, false, 'People in guard, in a great castle'],
  ['staff_great_kitchen', 'staff', 6, 0, 12, false, 'People in kitchen, in a great castle'],
  ['staff_great_stables', 'staff', 5, 0, 12, false, 'People in stables and crafts, in a great castle'],
  ['staff_great_running', 'staff', 3, 0, 12, false, 'People in running the castle, in a great castle'],
  ['staff_great_lords', 'staff', 5, 0, 12, false, "People in the lord's rooms, in a great castle"],
  ['staff_great_hunting', 'staff', 3, 0, 12, false, 'People in hunting and music, in a great castle'],
  ['staff_rig_near', 'staff', 24, 0, 64, false, 'Full 3D bodies for staff this near (blocks)'],
  ['staff_rig_max', 'staff', 12, 0, 30, false, 'Most staff with full 3D bodies at once (the nearest)'],
  ['staff_alarm_r', 'staff', 24, 4, 64, false, 'A monster this near the walls rings the alarm bell (blocks)'],
  ['staff_chase_r', 'staff', 16, 2, 48, false, 'Guards chase monsters this near the walls (blocks)'],
  ['staff_chores', 'staff', 1, 0, 3, false, 'Chores a day at each castle, for each hero'],
  ['staff_chore_gems', 'staff', 5, 0, 100, false, 'Gems for a finished chore (economy number: shows on the economy chart)'],
  ['staff_step_aside', 'staff', 1.2, 0.5, 4, true, 'Staff walking toward a hero step aside at this distance (blocks)'],
  ['staff_need_hungry', 'staff', 1, 0, 3, true, 'How fast staff get hungry (1: normal)'],
  ['staff_need_tired', 'staff', 1, 0, 3, true, 'How fast staff get tired (1: normal)'],
  ['staff_need_bored', 'staff', 1, 0, 3, true, 'How fast staff get bored (1: normal)'],
  ['cd_props', 'staff', 1, 0, 1, false, 'Castle detail: workplaces and animals on (1) or off (0)'],
  ['cd_chickens_castle', 'staff', 4, 0, 12, false, 'Chickens in a castle'],
  ['cd_chickens_great', 'staff', 8, 0, 16, false, 'Chickens in a great castle'],
  ['cd_dogs', 'staff', 2, 0, 4, false, "Dogs at a castle's kennel"],
  ['cd_horses_castle', 'staff', 2, 0, 6, false, 'Horses in a castle stable'],
  ['cd_horses_great', 'staff', 4, 0, 8, false, 'Horses in a great castle stable'],
  ['cd_smoke', 'staff', 1, 0, 1, false, 'Chimney smoke on (1) or off (0)'],
  ['cd_sound_r', 'staff', 20, 5, 60, false, 'Castle sounds heard within (blocks)'],
  ['cd_slow_fps', 'staff', 25, 10, 60, false, 'Light detail below this frame rate (frames a second)'],
  ['cd_slow_secs', 'staff', 10, 2, 60, false, '... for this many seconds near a castle'],
  ['cd_restore_staff', 'staff', 1, 0, 1, false, 'Restoration brings new staff on (1) or off (0)'],
  // 0.6.255 (SPEC-097): the Boat maker (rafts)
  ['raft_wood', 'boatmaker', 8, 1, 200, false, 'Wood needed to build a raft in the bag'],
  ['raft_price', 'boatmaker', 100, 1, 100000, false, 'A ready raft from the Boat maker (gems)'],
  ['raft_look_price', 'boatmaker', 40, 1, 100000, false, 'Each raft look: Painted red, Sky blue, Leafy green (gems)'],
  ['raft_crate_gems', 'boatmaker', 10, 0, 500, false, 'Gems in a floating crate (when the crate gives gems)'],
  // 0.6.256 (SPEC-109): Staff lives (AI): the staff-lives function reads these; the game reads lives_variants
  ['lives_on', 'lives', 1, 0, 1, false, 'Staff lives on (1) or paused (0): paused, every castle uses the built-in lines and no run starts'],
  ['lives_price_in', 'lives', 0.10, 0, 100, true, 'Model price in (US dollars per million input tokens; batches pay half)'],
  ['lives_price_out', 'lives', 0.50, 0, 500, true, 'Model price out (US dollars per million output tokens; batches pay half)'],
  ['lives_variants', 'lives', 4, 1, 8, false, 'Plans for each castle size, style and day (4: 252 plans a week)'],
  ['lives_max_len', 'lives', 90, 30, 140, false, 'Longest line (characters)'],
  ['lives_pass', 'lives', 80, 0, 100, false, 'Pass share: a plan keeps at least this percent of its lines, or it is written again once'],
  ['lives_run_day', 'lives', 0, 0, 6, false, 'Run day (0 Sunday to 6 Saturday, Toronto), for the week after'],
  ['lives_run_hour', 'lives', 3, 0, 23, false, 'Run hour (Toronto)'],
  // 0.6.257 (SPEC-110): castle chats; the switch and the daily spark cap are the grown-up's (parent_settings)
  ['chat_free', 'chats', 3, 0, 100, false, 'Castle chats a day, Free plan (per child)'],
  ['chat_guardian', 'chats', 20, 0, 100, false, 'Castle chats a day, Guardian (Supporter Monthly, or a free grant)'],
  ['chat_family', 'chats', 40, 0, 100, false, 'Castle chats a day, Family'],
  ['chat_lifetime', 'chats', 40, 0, 100, false, 'Castle chats a day, Lifetime'],
  ['spark_chat', 'chats', 1, 1, 100, false, 'Talk sparks a castle chat uses (economy marker)'],
  ['spark_mirelo', 'chats', 10, 1, 100, false, 'Talk sparks a live talk with Mirelo uses (SPEC-027; economy marker)'],
  ['spark_cap_default', 'chats', 10, 0, 40, false, 'Extra chats a day from sparks, at most, until a grown-up sets it'],
  ['chat_max_len', 'chats', 160, 60, 200, false, 'Longest answer (characters)'],
  ['chat_price_in', 'chats', 0.10, 0, 100, true, 'Model price in (US dollars per million input tokens)'],
  ['chat_price_out', 'chats', 0.50, 0, 500, true, 'Model price out (US dollars per million output tokens)'],
  // SPEC-027 (migration 0064): Teacher Mirelo's live talks
  ['mirelo_on', 'mirelo', 1, 0, 1, false, 'Teacher Mirelo for everyone: on (1) or off (0). A safety and cost switch, never to hide him from a Google review'],
  ['mirelo_replies', 'mirelo', 12, 4, 30, false, 'Replies in one talk, at most'],
  ['mirelo_check2', 'mirelo', 1, 0, 1, false, 'A second AI check of each turn: on (1) or off (0)'],
  ['mirelo_price_in', 'mirelo', 0.10, 0, 100, true, 'Model price in (US dollars per million input tokens)'],
  ['mirelo_price_out', 'mirelo', 0.50, 0, 500, true, 'Model price out (US dollars per million output tokens)'],
  ['prod_talk_sparks_500_on', 'products', 0, 0, 1, false, 'Talk sparks, 500: offered (1) or not (0). Create talk_sparks_500 in Play Console first; offers wait for buy_live'],
  ['prod_talk_sparks_500_gems', 'products', 0, 0, 100000, false, 'Talk sparks: gems with it (0)'],
  ['prod_talk_sparks_500_talks', 'products', 500, 0, 1000, false, 'Talk sparks in a pack (the family\'s talk bank)'],
  // SPEC-121 and SPEC-122 (EPIC-14): subjects, the mix and the French numbers
  ['subj_maths_on', 'learning', 1, 0, 1, false, 'Maths offered to grown-ups (1) or not (0)'],
  ['subj_words_en_on', 'learning', 1, 0, 1, false, 'English words offered (1) or not (0)'],
  ['subj_fr_on', 'learning', 0, 0, 1, false, 'French offered (1) or not (0). Off until you turn it on: then grown-ups see French in sign-up, the portal and For grown-ups'],
  ['subj_maths_default', 'learning', 1, 0, 1, false, 'Maths on for a new child (1) or off (0)'],
  ['subj_words_en_default', 'learning', 1, 0, 1, false, 'English words on for a new child (1) or off (0)'],
  ['subj_fr_default', 'learning', 0, 0, 1, false, 'French on for a new child (1) or off (0)'],
  ['subject_weight_maths', 'learning', 1, 0, 10, false, 'Mix: how often quiz friends ask maths (weight)'],
  ['subject_weight_words_en', 'learning', 1, 0, 10, false, 'Mix: how often quiz friends ask English words (weight)'],
  ['subject_weight_fr', 'learning', 1, 0, 10, false, 'Mix: how often quiz friends ask French (weight)'],
  ['fr_voice_rate', 'learning', 0.9, 0.5, 1.5, true, 'French voice speed (1 is normal)'],
  ['fr_speak_tries', 'learning', 2, 1, 5, false, 'Speaking: misses before the tap version'],
  ['fr_band_below_share', 'learning', 0.25, 0, 1, true, 'French: share of questions from the band below (0 to 1)'],
  ['fr_world_names', 'learning', 1, 0, 1, false, 'French names in the world (SPEC-123) on (1) or off (0)'],
  ['fr_kind_1', 'learning', 1, 0, 1, false, 'French question kind 1 on (1) or off (0): listen, tap the picture'],
  ['fr_kind_2', 'learning', 1, 0, 1, false, 'French question kind 2 on (1) or off (0): tap the French word'],
  ['fr_kind_3', 'learning', 1, 0, 1, false, 'French question kind 3 on (1) or off (0): what does it mean'],
  ['fr_kind_4', 'learning', 1, 0, 1, false, 'French question kind 4 on (1) or off (0): spell it (from 21)'],
  ['fr_kind_5', 'learning', 1, 0, 1, false, 'French question kind 5 on (1) or off (0): finish the sentence (from 41)'],
  ['fr_kind_6', 'learning', 1, 0, 1, false, 'French question kind 6 on (1) or off (0): say it (speaking practice)'],
  ['fr_kind_7', 'learning', 1, 0, 1, false, 'French question kind 7 on (1) or off (0): read, then answer (from 81)'],  // SPEC-131 (EPIC-17): the world map
  ['map_cell', 'map', 16, 8, 64, false, 'Size of an explored square on the world map (blocks; a change starts every map again)'],
  ['map_reveal', 'map', 48, 16, 128, false, 'Blocks near the hero that count as explored'],
  ['map_zoom_steps', 'map', 4, 1, 8, false, 'Zoom steps from the hero\'s surroundings to all the land explored'],
  // SPEC-132 (EPIC-17): waystones and travel
  ['waystone_wake', 'map', 15, 5, 40, false, 'Blocks from a castle\'s waystone that wake it'],
  ['travel_shimmer', 'map', 3, 1, 10, false, 'Seconds of the shimmer when travelling from a waystone'],
  ['travel_cast', 'map', 10, 3, 60, false, 'Seconds to cast travel from anywhere (the Travel button)'],
  ['travel_rest', 'map', 10, 0, 120, false, 'Minutes travel from anywhere rests after use (a waystone never rests)'],
  ['travel_cancel_move', 'map', 3, 1, 10, false, 'Blocks of moving that stop a cast'],
  ['travel_gems', 'map', 0, 0, 100, false, 'Gems a travel from anywhere costs (0: free, as approved)'],
  // SPEC-133 (EPIC-17): waymarks (migration 0069)
  ['wm_free', 'map', 3, 0, 20, false, 'Waymarks for a hero on the Free plan'],
  ['wm_guardian', 'map', 5, 0, 30, false, 'Waymarks with Guardian (Supporter Monthly, or Supporter as a gift)'],
  ['wm_family', 'map', 10, 0, 50, false, 'Waymarks with Family'],
  ['wm_lifetime', 'map', 10, 0, 50, false, 'Waymarks with Lifetime'],
  ['wm_pack', 'map', 5, 1, 20, false, 'Waymarks in one top-up (5 extra waymarks, for one hero)'],
  ['wm_pack_live', 'map', 0, 0, 1, false, 'Top-up on sale (1) or hidden (0). Create waymarks_5 in Play Console first; also turns prod_waymarks_5_on. Offers wait for buy_live'],
  ['wm_move_gems', 'map', 10, 0, 500, false, 'Gems to pick up a waymark and move it'],
  ['wm_rest_days', 'map', 30, 1, 365, false, 'Days a resting waymark is kept before it goes away'],
  ['wm_names', 'map', 12, 1, 12, false, 'Waymark names offered (the first N of the 12)'],
  ['wm_colours', 'map', 8, 1, 8, false, 'Waymark colours offered (the first N of the 8)'],
  ['wm_gap', 'map', 5, 0, 50, false, 'Blocks between two of a hero\'s own waymarks, at least'],
  ['invite_secs', 'map', 120, 30, 600, false, 'Seconds an Invite to my spot waits for the friend'],
  ['invite_per_friend_secs', 'map', 120, 30, 3600, false, 'Seconds before the same friend can be invited again'],
  ['invite_per_day', 'map', 20, 1, 100, false, 'Spot invites a child can send a day'],
  ['prod_waymarks_5_on', 'products', 0, 0, 1, false, '5 extra waymarks: offered (1) or not (0). Follows wm_pack_live'],
  ['prod_waymarks_5_gems', 'products', 0, 0, 100000, false, '5 extra waymarks: gems with it (0)'],
  ['prod_waymarks_5_talks', 'products', 0, 0, 1000, false, '5 extra waymarks: talks with it (0)'],
  // SPEC-138 (EPIC-18): the Tutoring pack and tutoring talks (the database reads them)
  ['prod_tutoring_pack_100_on', 'products', 0, 0, 1, false, 'Tutoring pack, 100 talks: offered (1) or not (0). Create tutoring_pack_100 in Play Console (and Stripe) first; offers wait for buy_live'],
  ['prod_tutoring_pack_100_gems', 'products', 0, 0, 100000, false, 'Tutoring pack: gems with it (0)'],
  ['prod_tutoring_pack_100_talks', 'products', 100, 0, 1000, false, 'Tutoring pack: tutoring talks in a pack'],
  ['prod_tutoring_pack_100_days', 'products', 365, 30, 1095, false, 'Tutoring pack: days to use the talks (use-by date after the purchase)'],
  ['tutor_note_days', 'mirelo', 30, 1, 90, false, 'Days before a pack\'s use-by date when grown-ups see a note in Activity'],
  ['tutor_plan_cost', 'mirelo', 0.13, 0, 5, true, 'Planning cost of one full tutoring talk (CAD), used by the AI costs card until there are real talks'],
  // SPEC-140 (EPIC-19): the Wanderers card (owner only). Not economy numbers: no marker on the economy chart
  ['wan_on', 'wanderers', 1, 0, 1, false, 'Wanderers on (1) or off (0) in the whole game. The lantern mark, the wanderer name style and the first-meeting card can never be turned off'],
  ['wan_dreneric', 'wanderers', 1, 0, 1, false, 'Wanderers in Dreneric worlds: on (1) or off (0)'],
  ['wan_shared', 'wanderers', 1, 0, 1, false, 'Wanderers in Open and Private shared worlds: on (1) or off (0)'],
  ['wan_justme', 'wanderers', 1, 0, 1, false, 'Wanderers in Just me worlds: on (1) or off (0)'],
  ['wan_share', 'wanderers', 100, 0, 400, false, 'How many: percent of the world\'s seats (100 = as many as the seats), added on top so children keep every seat'],
  ['wan_min', 'wanderers', 2, 0, 64, false, 'At least this many wanderers in a world'],
  ['wan_max', 'wanderers', 32, 0, 64, false, 'At most this many wanderers in a world'],
  ['wan_hours', 'wanderers', 8, 0, 24, false, 'Playing hours a day (outside them wanderers rest at camp)'],
  ['wan_hours_follow', 'wanderers', 1, 0, 1, false, 'Playing hours follow the players\' 8 busiest hours of the weekly count (1), or start at the fixed hour below (0)'],
  ['wan_hours_start', 'wanderers', 15, 0, 23, false, 'Fixed start of the playing hours, Toronto time (15 = 3 pm), used until the weekly count has the busiest hours'],
  ['wan_rest_day', 'wanderers', 0, 0, 999999, false, 'All rest now: type today as YYMMDD (for example 261211) and every wanderer goes to camp until the next day; 0 or Undo brings them back'],
  ['wan_pause_a', 'wanderers', 0, 0, 999999, false, 'Pause wanderers in the world with this number (its WorldGame number in Shared worlds; 0 = none)'],
  ['wan_pause_b', 'wanderers', 0, 0, 999999, false, 'Pause wanderers in the world with this number (its WorldGame number in Shared worlds; 0 = none)'],
  ['wan_pause_c', 'wanderers', 0, 0, 999999, false, 'Pause wanderers in the world with this number (its WorldGame number in Shared worlds; 0 = none)'],
  ['wan_pause_d', 'wanderers', 0, 0, 999999, false, 'Pause wanderers in the world with this number (its WorldGame number in Shared worlds; 0 = none)'],
  ['wan_rig_max', 'wanderers', 8, 0, 16, false, 'Wanderers drawn as full 3D heroes at once (the nearest)'],
  ['wan_near', 'wanderers', 40, 10, 80, false, 'Blocks within which wanderers are full 3D heroes'],
  ['wan_far', 'wanderers', 80, 20, 160, false, 'Blocks within which wanderers are drawn at all (simple figures past the 3D ones)'],
  ['wan_build_gap', 'wanderers', 6, 0, 20, false, 'Blocks wanderers keep away from blocks a player built'],
  ['wan_w_1', 'wanderers', 1, 0, 1, false, 'Wanderer Brisk (explorer): on (1) or off (0) in every world'],
  ['wan_w_2', 'wanderers', 1, 0, 1, false, 'Wanderer Bramble (woodcutter): on (1) or off (0) in every world'],
  ['wan_w_3', 'wanderers', 1, 0, 1, false, 'Wanderer Puddle (angler): on (1) or off (0) in every world'],
  ['wan_w_4', 'wanderers', 1, 0, 1, false, 'Wanderer Nutmeg (camper): on (1) or off (0) in every world'],
  ['wan_w_5', 'wanderers', 1, 0, 1, false, 'Wanderer Thimble (diver): on (1) or off (0) in every world'],
  ['wan_w_6', 'wanderers', 1, 0, 1, false, 'Wanderer Pippin (courier): on (1) or off (0) in every world'],
  ['wan_w_7', 'wanderers', 1, 0, 1, false, 'Wanderer Marrow (treasure): on (1) or off (0) in every world'],
  ['wan_w_8', 'wanderers', 1, 0, 1, false, 'Wanderer Tansy (birder): on (1) or off (0) in every world'],
  ['wan_w_9', 'wanderers', 1, 0, 1, false, 'Wanderer Burdock (stones): on (1) or off (0) in every world'],
  ['wan_w_10', 'wanderers', 1, 0, 1, false, 'Wanderer Dapple (mapmaker): on (1) or off (0) in every world'],
  ['wan_w_11', 'wanderers', 1, 0, 1, false, 'Wanderer Thistle (gardener): on (1) or off (0) in every world'],
  ['wan_w_12', 'wanderers', 1, 0, 1, false, 'Wanderer Jolly (minstrel): on (1) or off (0) in every world'],
  ['wan_w_13', 'wanderers', 1, 0, 1, false, 'Wanderer Tumble (explorer): on (1) or off (0) in every world'],
  ['wan_w_14', 'wanderers', 1, 0, 1, false, 'Wanderer Gorse (woodcutter): on (1) or off (0) in every world'],
  ['wan_w_15', 'wanderers', 1, 0, 1, false, 'Wanderer Kettle (angler): on (1) or off (0) in every world'],
  ['wan_w_16', 'wanderers', 1, 0, 1, false, 'Wanderer Mallow (camper): on (1) or off (0) in every world'],
  ['wan_w_17', 'wanderers', 1, 0, 1, false, 'Wanderer Inkcap (diver): on (1) or off (0) in every world'],
  ['wan_w_18', 'wanderers', 1, 0, 1, false, 'Wanderer Parsnip (courier): on (1) or off (0) in every world'],
  ['wan_w_19', 'wanderers', 1, 0, 1, false, 'Wanderer Quince (treasure): on (1) or off (0) in every world'],
  ['wan_w_20', 'wanderers', 1, 0, 1, false, 'Wanderer Larkspur (birder): on (1) or off (0) in every world'],
  ['wan_w_21', 'wanderers', 1, 0, 1, false, 'Wanderer Cobble (stones): on (1) or off (0) in every world'],
  ['wan_w_22', 'wanderers', 1, 0, 1, false, 'Wanderer Furrow (mapmaker): on (1) or off (0) in every world'],
  ['wan_w_23', 'wanderers', 1, 0, 1, false, 'Wanderer Clover (gardener): on (1) or off (0) in every world'],
  ['wan_w_24', 'wanderers', 1, 0, 1, false, 'Wanderer Fiddle (minstrel): on (1) or off (0) in every world'],
  ['wan_w_25', 'wanderers', 1, 0, 1, false, 'Wanderer Wicket (explorer): on (1) or off (0) in every world'],
  ['wan_w_26', 'wanderers', 1, 0, 1, false, 'Wanderer Teasel (woodcutter): on (1) or off (0) in every world'],
  ['wan_w_27', 'wanderers', 1, 0, 1, false, 'Wanderer Dewdrop (angler): on (1) or off (0) in every world'],
  ['wan_w_28', 'wanderers', 1, 0, 1, false, 'Wanderer Barley (camper): on (1) or off (0) in every world'],
  ['wan_w_29', 'wanderers', 1, 0, 1, false, 'Wanderer Rushlight (diver): on (1) or off (0) in every world'],
  ['wan_w_30', 'wanderers', 1, 0, 1, false, 'Wanderer Saffron (courier): on (1) or off (0) in every world'],
  ['wan_w_31', 'wanderers', 1, 0, 1, false, 'Wanderer Umber (treasure): on (1) or off (0) in every world'],
  ['wan_w_32', 'wanderers', 1, 0, 1, false, 'Wanderer Yarrow (birder): on (1) or off (0) in every world'],
  ['wan_w_33', 'wanderers', 1, 0, 1, false, 'Wanderer Flint (stones): on (1) or off (0) in every world'],
  ['wan_w_34', 'wanderers', 1, 0, 1, false, 'Wanderer Zephyr (mapmaker): on (1) or off (0) in every world'],
  ['wan_w_35', 'wanderers', 1, 0, 1, false, 'Wanderer Vetch (gardener): on (1) or off (0) in every world'],
  ['wan_w_36', 'wanderers', 1, 0, 1, false, 'Wanderer Tinkle (minstrel): on (1) or off (0) in every world'],
  ['wan_w_37', 'wanderers', 1, 0, 1, false, 'Wanderer Acorn (explorer): on (1) or off (0) in every world'],
  ['wan_w_38', 'wanderers', 1, 0, 1, false, 'Wanderer Nettle (woodcutter): on (1) or off (0) in every world'],
  ['wan_w_39', 'wanderers', 1, 0, 1, false, 'Wanderer Sorrel (angler): on (1) or off (0) in every world'],
  ['wan_w_40', 'wanderers', 1, 0, 1, false, 'Wanderer Elder (diver): on (1) or off (0) in every world'],
  ['wan_k_explorer', 'wanderers', 1, 0, 1, false, 'Kind explorer: on (1) or off (0)'],
  ['wan_k_woodcutter', 'wanderers', 1, 0, 1, false, 'Kind woodcutter: on (1) or off (0)'],
  ['wan_k_angler', 'wanderers', 1, 0, 1, false, 'Kind angler: on (1) or off (0)'],
  ['wan_k_camper', 'wanderers', 1, 0, 1, false, 'Kind camp builder: on (1) or off (0)'],
  ['wan_k_diver', 'wanderers', 1, 0, 1, false, 'Kind dungeon diver: on (1) or off (0)'],
  ['wan_k_courier', 'wanderers', 1, 0, 1, false, 'Kind courier: on (1) or off (0)'],
  ['wan_k_treasure', 'wanderers', 1, 0, 1, false, 'Kind treasure hunter: on (1) or off (0)'],
  ['wan_k_birder', 'wanderers', 1, 0, 1, false, 'Kind bird watcher: on (1) or off (0)'],
  ['wan_k_stones', 'wanderers', 1, 0, 1, false, 'Kind stone collector: on (1) or off (0)'],
  ['wan_k_mapmaker', 'wanderers', 1, 0, 1, false, 'Kind map maker: on (1) or off (0)'],
  ['wan_k_gardener', 'wanderers', 1, 0, 1, false, 'Kind gardener: on (1) or off (0)'],
  ['wan_k_minstrel', 'wanderers', 1, 0, 1, false, 'Kind minstrel: on (1) or off (0)'],
  ['wan_mix_explore', 'wanderers', 100, 0, 400, false, 'Activity mix, exploring: 100 = the built-in share, 0 = never, 200 = twice as often'],
  ['wan_mix_chop', 'wanderers', 100, 0, 400, false, 'Activity mix, chopping wood: 100 = the built-in share, 0 = never, 200 = twice as often'],
  ['wan_mix_gather', 'wanderers', 100, 0, 400, false, 'Activity mix, gathering: 100 = the built-in share, 0 = never, 200 = twice as often'],
  ['wan_mix_fish', 'wanderers', 100, 0, 400, false, 'Activity mix, fishing: 100 = the built-in share, 0 = never, 200 = twice as often'],
  ['wan_mix_camp', 'wanderers', 100, 0, 400, false, 'Activity mix, camping: 100 = the built-in share, 0 = never, 200 = twice as often'],
  ['wan_mix_carry', 'wanderers', 100, 0, 400, false, 'Activity mix, carrying a parcel: 100 = the built-in share, 0 = never, 200 = twice as often'],
  ['wan_mix_birds', 'wanderers', 100, 0, 400, false, 'Activity mix, watching birds: 100 = the built-in share, 0 = never, 200 = twice as often'],
  ['wan_mix_view', 'wanderers', 100, 0, 400, false, 'Activity mix, looking at the view: 100 = the built-in share, 0 = never, 200 = twice as often'],
  ['wan_mix_tune', 'wanderers', 100, 0, 400, false, 'Activity mix, playing a tune: 100 = the built-in share, 0 = never, 200 = twice as often'],
  ['wan_mix_dive', 'wanderers', 100, 0, 400, false, 'Activity mix, diving into a humstone: 100 = the built-in share, 0 = never, 200 = twice as often'],
  ['wan_l_h1', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Hello, hero! Lovely day for a walk."'],
  ['wan_l_h2', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Oh, hello! Mind the lantern, it is warm."'],
  ['wan_l_h3', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Well met! Have you been far today?"'],
  ['wan_l_b1', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Busy, busy! Come and see me later."'],
  ['wan_l_b2', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Shh, I am nearly done here."'],
  ['wan_l_b3', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Almost finished. Then off I go!"'],
  ['wan_l_t1', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Thank you, friend!"'],
  ['wan_l_t2', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "That was kind of you."'],
  ['wan_l_t3', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "You are a good hero."'],
  ['wan_l_c1', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Hooray!"'],
  ['wan_l_c2', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Well done, you!"'],
  ['wan_l_r1', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Zzz... back on the road at 3 o\'clock!"'],
  ['wan_l_r2', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Resting by the fire. See you later!"'],
  ['wan_l_k1', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "You are a good friend." (heart)'],
  ['wan_l_k2', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "I like having you around!" (heart)'],
  ['wan_l_f1', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Hello again, friend!" (friend hello)'],
  ['wan_l_f2', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Oh, it is you! Good to see you." (friend hello)'],
  ['wan_l_j1', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Lead the way, friend!" (coming along)'],
  ['wan_l_j2', 'wanderers', 1, 0, 1, false, 'Line on (1) or off (0): "Off on an adventure together!" (coming along)'],
  ['wan_hearts_day', 'wanderers', 2, 1, 5, false, 'Hearts a hero can get from one wanderer in a day'],
  ['wan_book_max', 'wanderers', 12, 1, 40, false, 'Wanderers in the Companion book at most'],
  ['wan_recruit_hearts', 'wanderers', 3, 1, 5, false, 'Hearts before Ask to come along shows'],
  ['wan_help_cap', 'wanderers', 10, 0, 100, false, 'Things a companion can chop for a hero in an hour at most'],
  ['wan_help_secs', 'wanderers', 60, 10, 600, false, 'Seconds of help for a heart'],
  ['wan_dmg', 'wanderers', 50, 0, 100, false, 'A companion\'s hit, percent of a hero\'s hit'],
  ['wan_team_pts', 'wanderers', 1, 0.5, 2, true, 'Team points rate when a companion is in the team (solo rate 1)'],
  ['wan_away_min', 'wanderers', 30, 1, 240, false, 'Minutes with the hero gone before a companion goes back to their day'],
  ['air_crew_min', 'aircrew', 3, 2, 20, false, 'Crew aboard besides the captain, at least (an engineer and a lookout are always aboard)'],
  ['air_crew_max', 'aircrew', 9, 2, 20, false, 'Crew aboard besides the captain, at most (longer airships, 64 to 96 blocks, have more)'],
  ['air_crew_watch_min', 'aircrew', 1, 1, 6, false, 'Rounds a crew works before the next crew comes aboard at a Lanternmast, at least'],
  ['air_crew_watch_max', 'aircrew', 3, 1, 6, false, 'Rounds a crew works before the next crew comes aboard, at most'],
  ['air_pass_avg', 'aircrew', 6, 0, 24, true, 'Travellers aboard on average'],
  ['air_pass_min', 'aircrew', 0, 0, 24, false, 'Travellers aboard, never fewer'],
  ['air_pass_max', 'aircrew', 16, 0, 24, false, 'Travellers aboard, never more (and never more than the airship has room for)'],
  ['air_pass_rush', 'aircrew', 1.5, 0.5, 3, true, 'More travellers boarding in the castle day\'s Morning work and Evening feast'],
  ['air_pass_mast', 'aircrew', 1.3, 0.1, 3, true, 'Boarding at Lanternmasts (more than 1: busier)'],
  ['air_pass_isle', 'aircrew', 0.7, 0.1, 3, true, 'Boarding at islands (less than 1: quieter)'],
  ['air_pass_festival', 'aircrew', 1.3, 0.5, 3, true, 'More travellers in the winter festival (18 December to 7 January)'],
  ['air_pass_trip_min', 'aircrew', 1, 1, 12, false, 'Stops a traveller rides, at least'],
  ['air_pass_trip_max', 'aircrew', 6, 1, 12, false, 'Stops a traveller rides, at most'],
  ['air_rig_max', 'aircrew', 10, 0, 30, false, 'Nearest people aboard drawn as 3D heroes (lower it if phones get slow)'],
  ['air_people_near', 'aircrew', 60, 0, 200, false, 'People are drawn only on airships within this many blocks'],
  ['air_lives_on', 'aircrew', 0, 0, 1, false, 'AI-written crew days (part F): off (0). Waits for the weekly writer, which is not built yet: turning it on changes nothing for now'],
  ['air_variants', 'aircrew', 2, 1, 4, false, 'AI-written crew days: day plans for each airship kind and day (used once the writer is built)'],
  // SPEC-142: learn from how everyone plays (anonymous weekly counts, table wanderer_habits, counted every Monday 03:00 Toronto)
  ['wan_learn', 'wanderers', 1, 0, 1, false, 'Learn from this week: Monday\'s count is used (1), or kept aside so wanderers keep the week last used (0)'],
  ['wan_learn_min', 'wanderers', 50, 2, 10000, false, 'Smallest group used: a habit is kept only when at least this many different games gave it'],
  ['wan_learn_mix', 'wanderers', 70, 0, 100, false, 'How much wanderers follow the habits, percent (the rest is the built-in mix)'],
  ['wan_learn_builtin', 'wanderers', 0, 0, 1, false, 'Use built-in mix (1): wanderers ignore the habits and the busiest hours'],
  ['sky_chore_gems_min', 'skydo', 1, 0, 50, false, 'Gems for one crew chore, at least (rolled)'],
  ['sky_chore_gems_max', 'skydo', 3, 0, 50, false, 'Gems for one crew chore, at most (rolled)'],
  ['sky_chore_gems_day', 'skydo', 10, 0, 500, false, 'Most gems a day from chores (after that, a thank-you only)'],
  ['sky_chore_taps_min', 'skydo', 3, 1, 20, false, 'Taps or steps a chore takes, at least (rolled)'],
  ['sky_chore_taps_max', 'skydo', 6, 1, 20, false, 'Taps or steps a chore takes, at most (rolled)'],
  ['sky_spot_day', 'skydo', 10, 1, 50, false, 'Things a hero can spot through the telescope in a day'],
  ['sky_spot_badge', 'skydo', 10, 1, 200, false, 'Spots for the Sky spotter badge'],
  ['sky_stamp_round_tickets', 'skydo', 1, 0, 5, false, 'Sky tickets for a full round of stamps'],
  ['sky_stamp_rounds_week', 'skydo', 1, 0, 7, false, 'Rewarded rounds of stamps a week'],
  ['sky_parcel_chance', 'skydo', 0.3, 0, 1, true, 'Chance a parcel is offered on a leg (0.3 = 30%; at most one a leg)'],
  ['sky_parcel_tickets_day', 'skydo', 1, 0, 3, false, 'Parcels a day that give a sky ticket (the first ones)'],
  ['sky_parcel_gems_min', 'skydo', 3, 0, 100, false, 'Gems for a later parcel, at least (rolled)'],
  ['sky_parcel_gems_max', 'skydo', 6, 0, 100, false, 'Gems for a later parcel, at most (rolled)'],
  ['sky_parcel_day', 'skydo', 5, 0, 20, false, 'Most parcels a day'],
  ['sky_song_chance', 'skydo', 0.5, 0, 1, true, 'Chance the captain sings when leaving a stop (0.5 = 50%; at most once a leg)'],
  // SPEC-156 (EPIC-20): Sky and time, one day for the sky, the castles and the airship crews (replaces staff_day_len and staff_part_1 to 6)
  ['sky_on', 'skytime', 1, 0, 1, false, 'Day and night on (1), or always day for everyone (0): the safety valve'],
  ['sky_day_len', 'skytime', 20, 10, 60, true, 'Length of one day (minutes, real time), for the sky and the castles'],
  ['sky_part_1', 'skytime', 1, 0.25, 30, true, 'Waking Bell (sunrise): its share of the day (minutes in a 20-minute day)'],
  ['sky_part_2', 'skytime', 3.5, 0.25, 30, true, 'Busy Morning: its share of the day (minutes in a 20-minute day)'],
  ['sky_part_3', 'skytime', 2, 0.25, 30, true, 'Long Table (midday, sun highest): its share of the day'],
  ['sky_part_4', 'skytime', 3.5, 0.25, 30, true, 'Humming Afternoon: its share of the day'],
  ['sky_part_5', 'skytime', 1.5, 0.25, 30, true, 'Lantern Feast (sunset and dusk): its share of the day'],
  ['sky_part_6', 'skytime', 8.5, 0.25, 30, true, 'Night Watch (night): its share of the day'],
  ['sky_night_light', 'skytime', 0.36, 0.1, 0.6, true, 'Light at night, as a share of the day light (0.36 since 0.6.348, Nick: a little brighter; 0.27 was about Minecraft\'s 4 of 15)'],
  ['sky_night_tint', 'skytime', 7309000, 0, 16777215, false, 'Colour of the night light, as a number (7309000 is the blue #6f86c8)'],
  ['sky_twilight_glow', 'skytime', 1, 0, 2, true, 'How strongly the horizon glows at sunrise and sunset (0 none, 1 normal)'],
  ['sky_stars', 'skytime', 1500, 200, 4000, false, 'Stars at night with the full sky'],
  ['sky_stars_simple', 'skytime', 300, 100, 1000, false, 'Stars at night with Simple sky'],
  ['sky_simple_mem_gb', 'skytime', 4, 2, 8, false, 'Simple sky starts on for devices with this much memory (GB) or less'],
  // SPEC-157: the night sky and Bead Night
  ['sky_spark_every', 'skytime', 90, 10, 600, false, 'Homesparks (shooting stars): one every this many seconds at night, on average'],
  ['sky_spark_from', 'skytime', 14, 1, 30, false, 'Homespark days start on this day of November (one every 8 seconds, like the real Leonids)'],
  ['sky_spark_to', 'skytime', 21, 1, 30, false, 'Homespark days end on this day of November'],
  ['moon_size', 'skytime', 2.5, 1, 4, true, 'Size of each moon, in sun pictures'],
  ['bead_every', 'skytime', 33, 5, 99, false, 'Bead Night comes every this many game nights'],
  ['bead_notice', 'skytime', 3, 0, 10, false, 'The quest log shows Bead Night this many game days before'],
  ['bead_gems', 'skytime', 25, 0, 200, false, 'Gems for each Bead Night attended (a quest reward)'],
  ['roundmere_on', 'skytime', 1, 0, 1, false, 'Roundmere and Bead Night on (1) or off (0)'],
  ['sky_dusky_share', 'skytime', 0.2, 0, 1, true, 'Share of worlds with a honey sky (warm by day, blue sunsets). This changes the sky of existing worlds.'],
  ['sky_none_share', 'skytime', 0.15, 0, 1, true, 'Share of worlds with no far world (clearer skies, more stars). This changes the sky of existing worlds.'],
  ['sky_two_share', 'skytime', 0.1, 0, 1, true, 'Share of worlds with two far worlds. This changes the sky of existing worlds.'],
  ['sky_ot_circlet', 'skytime', 1, 0, 1, false, 'Far world: the Circlet (a ringed world) on (1) or off (0). This changes the sky of existing worlds.'],
  ['sky_ot_pale', 'skytime', 1, 0, 1, false, 'Far world: the Great Pale on (1) or off (0). This changes the sky of existing worlds.'],
  ['sky_ot_banded', 'skytime', 1, 0, 1, false, 'Far world: the Banded Giant on (1) or off (0). This changes the sky of existing worlds.'],
  ['sky_ot_harmony', 'skytime', 1, 0, 1, false, 'Far world: the Harmony Sun (a second small sun) on (1) or off (0). This changes the sky of existing worlds.'],
  ['sky_ot_twostep', 'skytime', 1, 0, 1, false, 'Far world: the Two-Step (two small worlds circling) on (1) or off (0). This changes the sky of existing worlds.'],
  ['sky_ot_size', 'skytime', 1, 0.5, 2, true, 'Size of the far worlds in the sky'],
  ['sky_land_tint', 'skytime', 1, 0, 2, true, 'How strongly each land tints the sky near the hero (0 off)'],
  ['sky_green_flash', 'skytime', 0.2, 0, 1, true, 'Chance of a green flash at sunset over open sea'],
  // SPEC-160: Sterrow and the Long Glass. Every change: who, when, Undo and a marker on the economy chart
  ['ster_on', 'sterrow', 1, 0, 1, false, 'Sterrow the Skyreader rides every airship (1) or not (0); off also hides the Long Glass'],
  ['ster_finds', 'sterrow', 6, 1, 12, false, 'Long Glass finds a night, per hero'],
  ['ster_zoom', 'sterrow', 4, 2, 8, true, 'How many times the Long Glass zooms in'],
  ['ster_k_moon', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): a moon\'s face'],
  ['ster_k_bead', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): Tissa\'s Bead (Bead Night only)'],
  ['ster_k_stillfold', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): a Stillfold'],
  ['ster_k_morelings', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): the Morelings to count'],
  ['ster_k_double', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): a double star'],
  ['ster_k_colours', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): star colours'],
  ['ster_k_holdstill', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): the Holdstill\'s rings'],
  ['ster_k_homespark', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): a homespark (Homespark days)'],
  ['ster_k_homecomer', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): the Homecomer (its year)'],
  ['ster_k_overtone', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): the world\'s far world close up'],
  ['ster_k_glint', 'sterrow', 1, 0, 1, false, 'Long Glass find on (1) or off (0): a light in the clouds (a secret island)'],
  ['book_hint', 'books', 3, 0, 99, false, 'Collection books: the hint line shows while a side has fewer finds than this (SPEC-171)'],
  ['sb_photo', 'skybook', 1, 0, 1, false, 'Sky cards show the NASA photo (1) or not (0)'],
  ['sb_level', 'skybook', 60, 1, 150, false, 'Learning level from which sky cards show the fuller fact'],
  ['sb_b1', 'skybook', 3, 1, 99, false, 'Sky watcher badge 1: sky things found'],
  ['sb_b2', 'skybook', 8, 1, 99, false, 'Sky watcher badge 2: sky things found'],
  ['sb_b3', 'skybook', 15, 1, 99, false, 'Sky watcher badge 3: sky things found'],
  ['sb_b4', 'skybook', 22, 1, 99, false, 'Sky watcher badge 4: sky things found'],
  ['sb_b5', 'skybook', 31, 1, 99, false, 'Sky watcher badge 5: sky things found'],
  ['sb_on_sun', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Sun'],
  ['sb_on_borda', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): Borda'],
  ['sb_on_onda', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): Onda'],
  ['sb_on_tinni', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): Tinni'],
  ['sb_on_crossing', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Crossing'],
  ['sb_on_bead', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): Tissa\'s Bead'],
  ['sb_on_morelings', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Morelings'],
  ['sb_on_homecomer', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Homecomer'],
  ['sb_on_homespark', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): A homespark'],
  ['sb_on_roads', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Star Roads'],
  ['sb_on_holdstill', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Holdstill'],
  ['sb_on_firstegg', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The First Egg'],
  ['sb_on_skimstone', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Skimstone Three'],
  ['sb_on_longtable', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Long Table'],
  ['sb_on_lanternmast', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Lanternmast'],
  ['sb_on_umbrella', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Umbrella'],
  ['sb_on_deepfoot', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Deepfoot'],
  ['sb_on_whenkle', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Whenkle Shell'],
  ['sb_on_imphat', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Imp\'s Hat'],
  ['sb_on_bell', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Keeping Bell'],
  ['sb_on_lark', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Climbing Lark'],
  ['sb_on_door', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Open Door'],
  ['sb_on_circlet', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Circlet'],
  ['sb_on_pale', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Great Pale'],
  ['sb_on_banded', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Banded Giant'],
  ['sb_on_harmony', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Harmony Sun'],
  ['sb_on_twostep', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The Two-Step'],
  ['sb_on_blue', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The blue sky'],
  ['sb_on_honey', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The honey sky'],
  ['sb_on_sunset', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The sunset glow'],
  ['sb_on_dawn', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The dawn glow'],
  ['sb_on_welcome', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): The welcome picture'],
  ['sb_on_daystars', 'skybook', 1, 0, 1, false, 'Sky thing can be tapped and found (1) or not (0): Day stars'],
  ['nc_on_bat', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Bats'],
  ['nc_on_owl', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Owls'],
  ['nc_on_snowyowl', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Snowy owls'],
  ['nc_on_moth', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Moths'],
  ['nc_on_fox', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Red foxes'],
  ['nc_on_fennec', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Fennec foxes'],
  ['nc_on_arcticfox', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Arctic foxes'],
  ['nc_on_hedgehog', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Hedgehogs'],
  ['nc_on_cricket', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Crickets'],
  ['nc_on_treefrog', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Tree frogs'],
  ['nc_on_seasparkle', 'night', 1, 0, 1, false, 'Night creature shows at night (1) or not (0): Sea sparkle'],
  ['nc_max', 'night', 12, 0, 30, false, 'Most night creatures drawn at once'],
  ['nc_max_simple', 'night', 6, 0, 30, false, 'Most night creatures drawn at once with Simple sky'],
  ['nc_sleepy', 'night', 1, 0, 1, false, 'Monsters are sleepy at night (1) or not (0)'],
  // SPEC-151: the Merchant's moon flowers (Market prices, gems) and the Glow lights card. Every change: who, when, Undo and a marker on the economy chart
  ['glow_gold', 'moonshop', 5, 1, 99, false, 'Amberhush seedling (gems)'], ['glow_pink', 'moonshop', 8, 1, 99, false, 'Rosewick seedling (gems)'], ['glow_blue', 'moonshop', 8, 1, 99, false, 'Moonlilt seedling (gems)'], ['glow_jar', 'moonshop', 3, 1, 99, false, 'Empty jar (gems)'],
  ['glow_radius', 'glow', 6, 2, 16, false, 'Blocks a moon flower lights around it (glow_radius)'], ['glow_power', 'glow', 2, 0.2, 8, true, 'Brightness of a moon flower (glow_power)'],
  ['glow_jar_radius', 'glow', 9, 4, 20, false, 'Blocks a moon jar lights around it (glow_jar_radius)'], ['glow_jar_power', 'glow', 3, 0.2, 10, true, 'Brightness of a moon jar (glow_jar_power)'],
  ['glow_jar_bugs', 'glow', 12, 5, 30, false, 'Moonmotes a jar calls, give or take 2 (glow_jar_bugs)'], ['glow_shine', 'glow', 1, 0.3, 3, true, 'How strongly petals, jars and moonmotes glow to the eye; not the light on blocks (glow_shine)'],
  ['glow_day', 'glow', 0.15, 0, 1, true, 'Light in open daylight, share of full (glow_day; full under a roof)'], ['glow_real_max', 'glow', 8, 0, 8, false, 'Lights nearest the hero that cast real light (glow_real_max, at most 8)'],
  ['glow_bugs', 'glow', 7, 3, 20, false, 'Moonmotes a flower calls, give or take 2 (glow_bugs)'], ['glow_bugs_max', 'glow', 200, 0, 400, false, 'Moonmotes drawn at once, nearest first (glow_bugs_max)'],
  ['glow_arrive_s', 'glow', 10, 1, 60, false, 'Seconds the moonmotes take to arrive (glow_arrive_s)'], ['glow_world_max', 'glow', 400, 0, 5000, false, 'Planted flowers and jars in a world, at most (glow_world_max)'],
  ['glow_chunk_max', 'glow', 24, 0, 200, false, 'Planted flowers and jars in one 16 x 16 chunk, at most (glow_chunk_max)'], ['glow_pick_day', 'glow', 1, 0, 10, false, 'Seedlings a hero can pick a day from each wild patch (glow_pick_day)'],
  ['glow_patch_gap_min', 'glow', 80, 30, 500, false, 'Wild patches along lake shores: gap at least (blocks)'], ['glow_patch_gap_max', 'glow', 160, 30, 1000, false, 'Wild patches along lake shores: gap at most (blocks)'],
  ['castle_jars', 'glow', 6, 0, 20, false, 'Moon jars hanging in a castle (castle_jars)'], ['castle_jars_great', 'glow', 12, 0, 30, false, 'Moon jars hanging in a great castle (castle_jars_great)'], ['castle_jar_take', 'glow', 2, 0, 20, false, 'Castle jars a hero can take from each castle per castle day (castle_jar_take)'],
  // SPEC-150: natural roads (worlds made, or first opened in 0.6.356 or later, after a change; each world keeps the numbers it got)
  ['road_lane_sway', 'road', 0.3, 0, 1, true, 'How much quiet lanes sway from side to side on open land (road_lane_sway; 0: none)'],
  ['road_bend_main', 'road', 14, 6, 40, false, 'Tightest bend on a main road, radius in blocks (road_bend_main)'],
  ['road_bend_lane', 'road', 8, 4, 30, false, 'Tightest bend on a lane, radius in blocks (road_bend_lane)'],
  ['road_water_detour', 'road', 1.4, 1, 3, true, 'Go round a lake when that stretch gets at most this much longer, else a bridge (road_water_detour; 1.4: 40% longer)'],
  ['road_hill_detour', 'road', 1.5, 1, 3, true, 'Go round or over a mountain when at most this much longer, else a tunnel if allowed (road_hill_detour)'],
  ['road_cut_max', 'road', 4, 2, 8, false, 'Deepest cut into the land in blocks; deeper is a tunnel (road_cut_max)'],
  ['road_tunnel_max', 'road', 160, 0, 400, false, 'Longest tunnel in blocks (road_tunnel_max; 0: no tunnels)'],
  ['road_tunnel_saving', 'road', 0.3, 0.05, 0.9, true, 'A tunnel only when it saves at least this share of the way (road_tunnel_saving)'],
  ['road_tunnel_cover', 'road', 3, 1, 10, false, 'Blocks of land over a tunnel roof, at least (road_tunnel_cover)'],
  ['road_lamp_every', 'road', 10, 4, 40, false, 'Blocks between tunnel lamps (road_lamp_every)'],
  ['road_straighten_ahead', 'road', 12, 2, 40, false, 'Grid points each straightening step looks ahead (road_straighten_ahead; more: straighter roads, slower to work out)'],
];
const MARKET_PARTS = [['vendors', 'Vendors', []], ['missions', 'Missions', ['mission']], ['dyes', 'Dyes and free looks', ['dyer']], ['blacksmith', 'Blacksmith', ['blacksmith']], ['alchemist', 'Alchemist', ['alchemist']],
  ['tailor', 'Tailor', ['tailor']], ['boatmaker', 'Boat maker', ['boatmaker', 'raft_crate']], ['castle', 'Castle restoration', ['castle']], ['selling', 'Selling to merchants', ['selling']], ['story', 'Opening story', []], ['rate', 'Rate the game', []], ['trees', 'Trees', []], ['badges', 'Badges', ['badges']], ['sky', 'Sky travel', ['sky', 'workshop', 'sky_chest']], ['grownup', 'Grown-up PIN', []], ['portal', 'Parent portal', []], ['signin', 'Sign-in', []], ['help', 'Help centre', []], ['purchases', 'Purchases and refunds', []], ['engine', 'Purchase engine and AI costs', []], ['signup', 'Parent sign-up and plans', []], ['products', 'Products', []], ['supporter', 'Supporter packages', ['supporter_chest']], ['heroes', '3D heroes', []], ['quests', 'Quests', ['dungeon']], ['dungeons', 'Dungeons', []], ['puzzles', 'Puzzle rooms', []], ['points', 'Dungeon points', []], ['firstdive', 'First dive', []], ['jump', 'Jumping and climbing', []], ['herosize', 'Hero size', []], ['run', 'Running and stamina', []], ['ctl', 'Game controllers', []], ['lock', 'Lock-on', []], ['catapult', 'Catapult range', []], ['fire', 'Fire', []], ['towns', 'Castle towns, new worlds only', []], ['staff', 'Castle staff', ['castle_chore']], ['lives', 'Staff lives, AI', []], ['chats', 'Castle chats, AI', []], ['learning', 'Learning subjects and French', []], ['map', 'Map and travel', ['travel', 'waymark']], ['mirelo', 'Teacher Mirelo, live talks', []], ['worlds', 'Shared worlds', []], ['wanderers', 'Wanderers', []], ['aircrew', 'Sky crew', []], ['skydo', 'Sky things to do', ['sky_chore', 'sky_parcel']], ['moonshop', 'Moon flowers at the Merchant', ['moon']], ['glow', 'Glow lights', []], ['road', 'Roads, natural roads', []], ['skytime', 'Sky and time', ['bead_night']], ['sterrow', 'Sterrow and the Long Glass', []], ['skybook', 'Sky book', []], ['books', 'Collection books', []], ['night', 'Night creatures', []]];
const MARKET_ELSEWHERE = { rate: 'rateParts', trees: 'treesParts', badges: 'badgesParts', engine: 'engineParts', products: 'productParts', supporter: 'supporterParts', worlds: 'worldsParts', mirelo: 'teachLiveParts' };   // parts drawn in another card of this page (same saving, same log)
const marketOk = (row, v) => { const n = Number(v); return String(v).trim() !== '' && Number.isFinite(n) && n >= row[3] && n <= row[4] && (row[5] || Number.isInteger(n)); };
let marketNow = {}, marketTotals = {};
function marketCurve(part) {
  const v = k => Number((document.querySelector(`[data-mk="${k}"]`) || {}).value);
  if (part === 'blacksmith') return Array.from({ length: 15 }, (_, i) => Math.round(v('smith_base') * Math.pow(v('smith_growth'), i)));
  if (part === 'castle') return Array.from({ length: 5 }, (_, i) => Math.round(v('castle_base') * Math.pow(v('castle_growth'), i)) + ' gems + ' + v('castle_blocks') * (i + 1) + ' blocks');
  return null;
}
function showCurve(part) {
  const el = $('curve_' + part), c = marketCurve(part);
  if (!el || !c) return;
  el.innerHTML = c.some(x => typeof x === 'number' && !Number.isFinite(x)) ? 'Check the numbers.' : '<table><tr>' + c.map((x, i) => `<td class="muted">${part === 'castle' ? 'Step ' : '+'}${i + 1}</td>`).join('') + '</tr><tr>' + c.map(x => `<td>${esc(x)}</td>`).join('') + '</tr></table>';
}
function renderMarket() {
  // SPEC-154 part D: every group is one closed line (name, N numbers, N changed, Not saved, ★) until tapped; values typed
  // but not saved stay while the owner moves between sections (marketTyped) and through a save of another group.
  const html = {};
  const card = ([part, name, reasons]) => {
    const t = reasons.reduce((a, r) => ({ e: a.e + ((marketTotals[r] || {}).earned || 0), s: a.s + ((marketTotals[r] || {}).spent || 0) }), { e: 0, s: 0 });
    const val = r => marketTyped[r[0]] !== undefined ? marketTyped[r[0]] : marketNow[r[0]] !== undefined ? marketNow[r[0]] : r[2];
    return `<details class="ogrp" data-ogroup="${part}"${marketOpen.has(part) ? ' open' : ''}><summary>${pinBtn('g:' + part, name)}<b>${esc(name)}</b>${OWNER_PART_SEC[part] ? '' : ' <span class="onot">No section yet</span>'}<span class="ometa" id="gmeta_${part}">${groupMeta(part)}</span>` +
      `<span class="ogbtns"><button class="secondary" data-mreset="${part}">Back to starting values</button><button data-msave="${part}">Save</button></span><span class="ochev" aria-hidden="true"></span></summary>` +
      (reasons.length ? `<div class="muted">Last 14 days (Insights): ${t.e.toLocaleString('en-US')} gems earned, ${t.s.toLocaleString('en-US')} gems spent.</div>` : '') +
      '<table class="orows">' + MARKET.filter(r => r[1] === part).map(r => `<tr data-mkrow="${r[0]}"><td>${esc(r[6])}</td><td><input data-mk="${r[0]}" type="number" min="${r[3]}" max="${r[4]}" step="${r[5] ? '0.1' : '1'}" value="${val(r)}"></td><td class="ostart">Starts at ${r[2]} (${r[3]} to ${r[4]})</td></tr>`).join('') + '</table>' +
      (part === 'blacksmith' || part === 'castle' ? `<div id="curve_${part}" class="muted" style="overflow:auto;margin-top:6px"></div>` : '') +
      (part === 'wanderers' ? '<div id="wanHabits" style="overflow:auto;margin-top:8px"></div>' : '') +   // SPEC-142
      `<div id="mmsg_${part}" class="muted"></div></details>`;
  };
  for (const p of MARKET_PARTS) {
    if (MARKET_ELSEWHERE[p[0]]) { if ($(MARKET_ELSEWHERE[p[0]])) $(MARKET_ELSEWHERE[p[0]]).innerHTML = card(p); continue; }
    const box = ownerSecOf(p[0]) === 'gems' ? 'marketParts' : 'mparts_' + ownerSecOf(p[0]);
    html[box] = (html[box] || '') + card(p);
  }
  for (const box of ['marketParts', ...OWNER_SECS.map(s => 'mparts_' + s[0])]) if (document.getElementById(box) || box === 'marketParts') $(box).innerHTML = html[box] || '';
  showCurve('blacksmith'); showCurve('castle');
  wanHabitsShow();
  ownerFindRun();
}
// ---- A calmer owner tab (SPEC-154) ----
// Owner admin has a side menu of 8 sections and Change log (all); only the chosen one shows, at /parents#owner/<section>, and
// #owner alone opens the last one used on this device (Today the first time). Every card sits in one section in
// www/owner-admin.html (data-osec; an owner card is a .card with an id, not inside another card); every setting group names its section here (OWNER_PART_SEC). A section's cards
// load their data the first time it opens (OWNER_LOADS), and Today only the cards its tiles read: each call runs once a page
// load, and the cards' own buttons reload what they change. Pins are the owner's own setting (owner_text_settings key
// owner_pins, migration 0075, read and written by the owner's account only). Nothing here changes a setting, a value, a log
// or Undo: only where things are shown. scripts/tests/owner-sections.test.mjs checks the sections.
const OWNER_SECS = [['today', 'Today'], ['safety', 'Players and safety'], ['money', 'Money'], ['gems', 'Gems economy'], ['tuning', 'Game tuning'],
  ['content', 'Content and AI'], ['site', 'Website, store and emails'], ['health', 'Health and metrics'], ['log', 'Change log (all)']];
const OWNER_PART_SEC = {
  grownup: 'safety', signin: 'safety', portal: 'safety', worlds: 'safety',
  purchases: 'money', engine: 'money', signup: 'money', products: 'money', supporter: 'money',
  vendors: 'gems', moonshop: 'gems', missions: 'gems', dyes: 'gems', blacksmith: 'gems', alchemist: 'gems', tailor: 'gems', boatmaker: 'gems', castle: 'gems', selling: 'gems', badges: 'gems',
  trees: 'tuning', heroes: 'tuning', quests: 'tuning', dungeons: 'tuning', puzzles: 'tuning', points: 'tuning', firstdive: 'tuning', jump: 'tuning', herosize: 'tuning', run: 'tuning', ctl: 'tuning', lock: 'tuning',
  catapult: 'tuning', fire: 'tuning', towns: 'tuning', staff: 'tuning', map: 'tuning', sky: 'tuning', aircrew: 'tuning', skydo: 'tuning', wanderers: 'tuning', glow: 'tuning', road: 'tuning', skytime: 'tuning', sterrow: 'tuning', skybook: 'tuning', books: 'tuning', night: 'tuning',
  lives: 'content', chats: 'content', learning: 'content', mirelo: 'content', story: 'content',
  rate: 'site', help: 'site',
};
const ownerSecOf = part => OWNER_PART_SEC[part] || 'tuning';   // a group with no section shows under Game tuning, labelled "No section yet"
const ownerSecName = id => (OWNER_SECS.find(s => s[0] === id) || ['', ''])[1];
const OWNER_LOADS = {
  today: ['market', 'events', 'reports', 'refunds', 'lang', 'help', 'engine', 'emails'],
  safety: ['market', 'reports', 'worlds', 'trading', 'pinResets', 'help', 'review'],
  money: ['market', 'engine', 'supporters', 'planCounts', 'refunds'],
  gems: ['market', 'catalog', 'merchant'],
  tuning: ['market', 'gap', 'merchant', 'dragons'],
  content: ['market', 'mirelo', 'teachLive', 'facts', 'lives', 'lang'],
  site: ['market', 'site', 'share', 'force', 'emails', 'teachers'],
  health: ['events', 'cloud', 'startFails', 'debug'],
  log: ['market', 'site'],
};
const OWNER_LOADERS = {
  market: () => loadMarketPrices().catch(e => { $('marketMsg').textContent = 'Not available: ' + e.message; }),
  events: () => loadOwnerEvents(),
  reports: () => loadReports().catch(e => { $('reportMsg').textContent = 'Reports not available: ' + e.message; }),
  refunds: () => loadRefunds().catch(() => {}),
  lang: () => loadLangCard().catch(e => { $('langMsg').textContent = 'Not available: ' + e.message; }),
  help: () => loadHelpCounts().catch(() => {}),
  engine: () => loadEngine().catch(() => {}),
  emails: () => loadParentEmails().catch(() => {}),
  worlds: () => loadWorldsAdmin().catch(e => { $('worldsMsg').textContent = 'Not available: ' + e.message; }),
  trading: () => loadTrading().catch(e => { $('tradingMsg').textContent = 'Not available: ' + e.message; }),
  pinResets: () => loadPinResets().catch(() => {}),
  review: () => reviewOwner('status').catch(e => { $('reviewMsg').textContent = 'Not available: ' + e.message; }),
  supporters: () => loadSupporters().catch(() => {}),
  planCounts: () => loadPlanCounts().catch(e => { $('planCounts').textContent = 'Not available: ' + e.message; }),
  catalog: () => loadCatalog().catch(() => {}),
  merchant: () => loadMerchantCards(),
  gap: () => loadCastleGap(),
  dragons: () => loadDragons().catch(() => {}),
  mirelo: () => loadMirelo().catch(() => {}),
  teachLive: () => loadTeachLive().catch(e => { $('teachLiveMsg').textContent = 'Not available: ' + e.message; }),
  facts: () => loadFacts().catch(() => {}),
  lives: () => loadLives().catch(e => { $('livesMsg').textContent = 'Not available: ' + e.message; }),
  site: () => loadSiteCard().catch(e => { $('siteMsg').textContent = 'Not available: ' + e.message; }),
  share: () => loadShare().catch(() => {}),
  force: () => loadForceDays(),
  teachers: () => loadTeachers().catch(() => {}),
  cloud: () => loadCloudSizes().catch(e => { $('cloudSizes').textContent = 'Not available: ' + e.message; }),
  startFails: () => loadStartFails().catch(e => { $('startFails').textContent = 'Not available: ' + e.message; }),
  debug: () => loadDebugLog(),
};
const OWNER_NO_MARKET = new Set(['events', 'cloud', 'startFails', 'debug', 'review']);   // the rest may read the settings (marketNow): they wait for them
const ownerRuns = new Map();
function ownerRun(k) {
  if (!ownerRuns.has(k)) ownerRuns.set(k, (OWNER_NO_MARKET.has(k) || k === 'market' ? Promise.resolve() : ownerRun('market')).then(() => OWNER_LOADERS[k]()).catch(() => {}));
  return ownerRuns.get(k);
}
// ---- Play reviewer account (hand-off of 13 Dec 2026, EPIC-11; migration 0080) ----
// The owner makes the reviewer account, its test child and its password through the server function parent-signin
// (action review). A new password is shown once, on this screen only: it is never kept in the page or sent anywhere else.
const REVIEW_ERR = { owner_only: 'Owner only, signed in with Google or an emailed code.', address: 'Type the reviewer address (not your own).', none: 'No account with that address.',
  not_marked: 'That account is not marked as a reviewer account.', make: 'Could not make the account.', mark: 'Could not mark the account.', password: 'Could not make a password.' };
async function reviewOwner(op) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  const email = ($('reviewOwnerEmail').value || '').trim();
  if (op !== 'status' && !email) { $('reviewMsg').textContent = REVIEW_ERR.address; return; }
  $('reviewMsg').textContent = op === 'status' ? '' : 'Working...'; $('reviewOut').innerHTML = '';
  const r = await fetch(SUPABASE_URL + '/functions/v1/parent-signin', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + session.access_token },
    body: JSON.stringify({ action: 'review', op, email }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok) { $('reviewMsg').textContent = REVIEW_ERR[j.error] || 'Not available right now. Please try again in a minute.'; return; }
  const list = j.accounts || [];
  $('reviewList').innerHTML = list.length ? list.map(a => `<div><b>${esc(a.email)}</b>, marked ${esc(String(a.since || '').slice(0, 10))}, ${a.children | 0} test child${a.children === 1 ? '' : 'ren'}, last sign-in ${a.last ? esc(String(a.last).slice(0, 10)) : 'never'}</div>`).join('') : 'No reviewer account yet.';
  if (!$('reviewOwnerEmail').value && list.length === 1) $('reviewOwnerEmail').value = list[0].email;
  if (j.password) {
    $('reviewOut').innerHTML = `<div class="card" style="background:#fff"><div class="muted">Password for ${esc(j.email)} (shown once):</div><code id="reviewPwOut" style="font-size:20px;user-select:all">${esc(j.password)}</code> <button class="secondary" data-rv="copy">Copy</button> <button class="secondary" data-rv="hide">Hide</button></div>`;
  }
  $('reviewMsg').textContent = op === 'make' ? 'Done. The account is marked and has its test child.' : op === 'password' ? 'New password made. The old one no longer works.' : op === 'unmark' ? 'Mark taken off. The password no longer works.' : '';
  signRec('review owner ' + op);
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('#reviewCard [data-rv]');
  if (!b) return;
  const op = b.dataset.rv;
  if (op === 'copy') { const t = $('reviewPwOut'); if (t && navigator.clipboard) navigator.clipboard.writeText(t.textContent).then(() => { $('reviewMsg').textContent = 'Copied.'; }, () => {}); return; }
  if (op === 'hide') { $('reviewOut').innerHTML = ''; return; }
  b.disabled = true; reviewOwner(op).catch(() => { $('reviewMsg').textContent = 'Not available right now.'; }).finally(() => { b.disabled = false; });
});
// ---- end of play reviewer account ----
function ownerLoad(sec) { for (const k of OWNER_LOADS[sec] || []) ownerRun(k); ownerPinsLoad(); }
let ownerSec = null;
function ownerSecShow(want) {
  let sec = OWNER_SECS.some(s => s[0] === want) ? want : null;
  if (!sec) { try { sec = localStorage.getItem('drenerics.ownerSec'); } catch (e) {} }
  if (!OWNER_SECS.some(s => s[0] === sec)) sec = 'today';
  ownerSec = sec;
  for (const el of document.querySelectorAll('#partOwner .osec')) el.classList.toggle('hide', el.dataset.osec !== sec);
  for (const b of document.querySelectorAll('#ownerSecList [data-osecgo]')) b.setAttribute('aria-current', String(b.dataset.osecgo === sec));
  if (document.getElementById('ownerSecPick')) $('ownerSecPick').value = sec;
  try { localStorage.setItem('drenerics.ownerSec', sec); } catch (e) {}
  if (portalIsOwner && document.getElementById('partOwner').dataset.loaded) { ownerFoldSetup(); todayShow(); ownerLoad(sec); ownerFindRun(); }
  return sec;
}
$('partOwner').addEventListener('click', e => {
  const g = e.target.closest('[data-osecgo]');
  if (g) { e.preventDefault(); showPart('owner/' + g.dataset.osecgo); }
});
$('partOwner').addEventListener('change', e => { if (e.target.id === 'ownerSecPick') showPart('owner/' + e.target.value); });
addEventListener('hashchange', () => { if (portalIsOwner && /^#owner(\/|$)/.test(location.hash)) showPart(location.hash.slice(1)); });

// Part B: Today's to-do tiles, from the numbers the cards already load. A tile waits for its number ("Waiting for numbers"), a red
// edge when something waits, green when nothing does; the menu shows the same counts beside the sections.
const TODAY_TILES = [
  ['reports', 'Player reports waiting', 'safety'], ['refunds', 'Refund requests waiting', 'money'], ['lang', 'Lines waiting for a person\'s approval', 'content'],
  ['errors', 'New errors since yesterday', 'health'], ['active', 'Active players this week', 'health'], ['ai', 'AI talks spend this month / cap', 'money'],
  ['tr', 'Translation spend this month / limit', 'money'],
  ['emails', 'Parent emails', 'site'], ['help', 'Help centre messages', 'safety'],
];
const TODAY_COUNTS = { reports: true, refunds: true, lang: true, errors: true, help: true };   // tiles whose number is a count of things waiting
const TODAY = {};
function todaySet(key, v) { TODAY[key] = typeof v === 'object' && v !== null ? v : { n: v }; todayShow(); }
function todayShow() {
  if (!document.getElementById('todayTiles')) return;
  $('todayTiles').innerHTML = TODAY_TILES.map(([k, label, sec]) => {
    const t = TODAY[k], wait = t ? (t.wait !== undefined ? t.wait : TODAY_COUNTS[k] && t.n > 0) : false;
    const cls = !t ? '' : wait ? ' owait' : TODAY_COUNTS[k] || t.wait === false ? ' ook' : '';
    return `<button type="button" class="otile${cls}" data-osecgo="${sec}"><span class="olab">${esc(label)}</span>` +
      (t ? `<b>${esc(t.text !== undefined ? t.text : t.n)}</b>${t.sub ? `<span class="osubt">${esc(t.sub)}</span>` : ''}` : '<span class="owaitn">Waiting for numbers</span>') +
      `<span class="ogo">Open in ${esc(ownerSecName(sec))}</span></button>`;
  }).join('');
  const per = {};
  for (const [k, , sec] of TODAY_TILES) if (TODAY_COUNTS[k] && TODAY[k]) per[sec] = (per[sec] || 0) + (TODAY[k].n || 0);
  for (const b of document.querySelectorAll('[data-osecn]')) { const n = per[b.dataset.osecn] || 0; b.textContent = n; b.classList.toggle('hide', !n); }
}
async function loadHelpCounts() {
  const { data, error } = await sb.rpc('support_message_counts');
  $('helpCounts').innerHTML = error ? 'Not set up in the database yet (migration 0041).' : (data || []).length ? '<table><tr><th>Day</th><th>Kind</th><th>Topic</th><th>Messages</th></tr>' + data.map(r => `<tr><td>${esc(r.day)}</td><td>${r.kind === 'problem' ? 'A child tapped' : 'A grown-up wrote'}</td><td>${esc(r.topic)}</td><td>${r.n}</td></tr>`).join('') + '</table>' : 'No messages in the last 30 days.';
  if (!error) { const from = new Date(Date.now() - 7 * DAY).toISOString().slice(0, 10); todaySet('help', { n: (data || []).filter(r => String(r.day) >= from).reduce((a, r) => a + Number(r.n || 0), 0), sub: 'Reply from the support inbox' }); }
}

// Change log (all): every saved change of the setting groups, newest first, with Undo and a filter by section; Today shows the 5 newest
let marketLogRows = [];
function ownerLogRow(r) {
  const row = MARKET.find(x => x[0] === r.key) || [r.key, '', '', '', '', '', r.key];
  return `<tr><td>${esc(row[6])}<div class="muted">${esc(ownerSecName(ownerSecOf(row[1])))}</div></td><td>${r.old_value ?? '(start)'}</td><td>${r.new_value ?? '(start)'}</td><td>${new Date(r.changed_at).toLocaleString()}</td><td>${r.auto ? 'Automatic' : 'Owner'}</td><td><button class="secondary" data-undo="${r.id}">Undo</button></td></tr>`;
}
// Today's Last changes (mockup 1): "run_stamina_max 100 → 120 · today 14:02 · Undo"; the key opens its row
const ownerWhen = t => { const d = new Date(t), now = new Date(), y = new Date(now - DAY); return d.toDateString() === now.toDateString() ? 'today ' + d.toTimeString().slice(0, 5) : d.toDateString() === y.toDateString() ? 'yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const ownerLogLine = r => `<div class="orow"><button type="button" class="olink" data-ogo="k:${esc(r.key)}">${esc(r.key)} ${r.old_value ?? 'start'} &rarr; ${r.new_value ?? 'start'}</button><span class="muted">${ownerWhen(r.changed_at)} · <button type="button" class="olink" data-undo="${r.id}">Undo</button></span></div>`;
const OWNER_LOG_HEAD = '<table><tr class="muted"><td>What</td><td>Old</td><td>New</td><td>When</td><td>Who</td><td></td></tr>';
function ownerLogShow() {
  const f = document.getElementById('ologSec') ? $('ologSec').value : '';
  const rows = marketLogRows.filter(r => !f || ownerSecOf((MARKET.find(x => x[0] === r.key) || [])[1]) === f);
  $('marketLog').innerHTML = rows.length ? OWNER_LOG_HEAD + rows.map(ownerLogRow).join('') + '</table>' : '<span class="muted">No changes yet.</span>';
  $('siteLogAllBox').classList.toggle('hide', !!f && f !== 'site');
  $('todayLog').innerHTML = (marketLogRows.length ? marketLogRows.slice(0, 5).map(ownerLogLine).join('') : '<div class="orow muted">No changes yet.</div>') +
    '<div class="orow"><span class="muted">Full log: <button type="button" class="olink" data-osecgo="log">Change log (all)</button></span></div>';
}
$('partOwner').addEventListener('change', e => { if (e.target.id === 'ologSec') ownerLogShow(); });

// Part D: a group's closed line, and long cards that start closed
const marketTyped = {}, marketOpen = new Set();
function groupMeta(part) {
  const rows = MARKET.filter(r => r[1] === part);
  const changed = rows.filter(r => marketNow[r[0]] !== undefined && marketNow[r[0]] !== r[2]).length;
  const unsaved = rows.some(r => marketTyped[r[0]] !== undefined && String(marketTyped[r[0]]) !== String(marketNow[r[0]] !== undefined ? marketNow[r[0]] : r[2]));
  return `${rows.length} number${rows.length === 1 ? '' : 's'}` + (changed ? ` <span class="ochg">${changed} changed</span>` : '') + (unsaved ? ' <span class="onot">Not saved</span>' : '');
}
function groupMetaShow(part) { const el = part && document.getElementById('gmeta_' + part); if (el) el.innerHTML = groupMeta(part); }
document.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.ogroup) { if (d.open) marketOpen.add(d.dataset.ogroup); else marketOpen.delete(d.dataset.ogroup); } }, true);
const OWNER_LONG = new Set(['reportsCard', 'worldsCard', 'tradingCard', 'engineCard', 'supporterCard', 'aiCostsCard', 'factsCard', 'livesCard', 'langCard', 'teachLiveCard', 'catalogCard', 'teacherCard', 'visitsCard', 'siteCard']);
// The owner cards: every .card with an id in a section (not Today's own cards), not inside another card
const ownerCards = () => [...document.querySelectorAll('#partOwner .osec .card[id]')].filter(c => !c.parentElement.closest('.card') && c.closest('.osec').dataset.osec !== 'today');
function ownerFoldSetup() {
  for (const c of ownerCards()) {
    if (c.dataset.ofoldset) continue;
    c.dataset.ofoldset = '1';   // not data-ofold: that marks the Open/Close button, and a card carrying it closed on every click inside it (13 Dec 2026)
    const t = c.querySelector('b'); if (!t) continue;
    if (t.parentElement === c) { const w = document.createElement('div'); w.className = 'ocardsum'; c.insertBefore(w, t); w.appendChild(t); }   // the closed line keeps the title, ★ and Open
    t.insertAdjacentHTML('beforebegin', pinBtn('c:' + c.id, t.textContent));
    t.insertAdjacentHTML('afterend', (OWNER_LONG.has(c.id) ? '<button type="button" class="secondary ofold" data-ofold="1" aria-expanded="false">Open &#9662;</button>' : ''));
    if (OWNER_LONG.has(c.id)) c.classList.add('oclosed');
  }
  pinsMark();
}
function ownerCardOpen(c, open) { c.classList.toggle('oclosed', !open); const b = c.querySelector('[data-ofold]'); if (b) { b.innerHTML = open ? 'Close &#9652;' : 'Open &#9662;'; b.setAttribute('aria-expanded', String(open)); } }
$('partOwner').addEventListener('click', e => { const b = e.target.closest('button[data-ofold]'); if (b) { const c = b.closest('.card[id]'); ownerCardOpen(c, c.classList.contains('oclosed')); } });

// Pins (★): kept on the owner's account (owner_text_settings, key owner_pins: "g:<group>" and "c:<card>", comma-separated, 300 letters
// at most). Until migration 0075 is applied the row does not exist: pins are then kept on this device, and the card says so.
let ownerPins = [], ownerPinsWhere = null, ownerPinsAsked = false;
const pinBtn = (id, name) => `<button type="button" class="opin" data-pin="${esc(id)}" aria-pressed="false" aria-label="Pin ${esc(name)} to Today" title="Pin to Today">&#9733;</button>`;
const pinOk = id => /^[gc]:[A-Za-z0-9_]{1,40}$/.test(id);
async function ownerPinsLoad() {
  if (ownerPinsAsked) return; ownerPinsAsked = true;
  let list = null;
  try { const { data, error } = await sb.from('owner_text_settings').select('value').eq('key', 'owner_pins').maybeSingle(); if (!error && data) { list = data.value; ownerPinsWhere = 'account'; } } catch (e) {}
  if (list === null) { ownerPinsWhere = 'device'; try { list = localStorage.getItem('drenerics.ownerPins') || ''; } catch (e) { list = ''; } }
  ownerPins = String(list || '').split(',').filter(pinOk);
  pinsMark();
}
function pinName(id) {
  const [k, x] = [id[0], id.slice(2)];
  if (k === 'g') { const p = MARKET_PARTS.find(q => q[0] === x); return p ? [p[1], ownerSecName(ownerSecOf(x))] : null; }
  const c = ownerCards().find(k => k.id === x); if (!c) return null;
  const t = c.querySelector('b'), s = c.closest('.osec');
  return [t ? t.textContent : x, s ? ownerSecName(s.dataset.osec) : ''];
}
function pinsMark() {
  for (const b of document.querySelectorAll('#partOwner [data-pin]')) b.setAttribute('aria-pressed', String(ownerPins.includes(b.dataset.pin)));
  if (!document.getElementById('todayPins')) return;
  const items = ownerPins.map(id => [id, pinName(id)]).filter(x => x[1]);
  $('todayPins').innerHTML = (items.length ? items.map(([id, [n, sec]]) => `<div class="orow"><button type="button" class="olink" data-ogo="${esc(id)}"><span class="ostar">&#9733;</span> ${esc(n)}</button><span>${esc(sec)}</span></div>`).join('') : '<div class="orow muted">Nothing pinned yet. Open a group and tap its &#9733;.</div>') +
    (ownerPinsWhere === 'device' ? '<div class="muted" style="margin-top:6px">Pins are kept on this device until the database step for pins (migration 0075) is applied.</div>' : '');
}
async function pinToggle(id) {
  if (!pinOk(id)) return;
  const next = ownerPins.includes(id) ? ownerPins.filter(x => x !== id) : ownerPins.concat(id), value = next.join(',');
  if (value.length > 300) { $('todayPins').insertAdjacentHTML('beforeend', '<div class="muted">Not pinned: too many pins. Take one off first.</div>'); return; }
  if (ownerPinsWhere === 'account') {
    const { data, error } = await sb.from('owner_text_settings').update({ value, updated_at: new Date().toISOString() }).eq('key', 'owner_pins').select('key');
    if (error || !data || !data.length) return;
  } else { try { localStorage.setItem('drenerics.ownerPins', value); } catch (e) {} }
  ownerPins = next; pinsMark(); ownerFindRun();
}
$('partOwner').addEventListener('click', e => {
  const p = e.target.closest('[data-pin]');
  if (p) { e.preventDefault(); e.stopPropagation(); pinToggle(p.dataset.pin); return; }
  const g = e.target.closest('[data-ogo]');
  if (g) ownerGo(g.dataset.ogo);
});
// Opens what a pin or a search result names: its section, its group or card, the row lit for 2 seconds
function ownerGo(id) {
  const [k, x] = [id[0], id.slice(2)];
  let el = null, sec = null;
  if (k === 'g' || k === 'k') {
    const part = k === 'g' ? x : (MARKET.find(r => r[0] === x) || [])[1];
    if (!part) return;
    sec = MARKET_ELSEWHERE[part] ? (($(MARKET_ELSEWHERE[part]).closest && $(MARKET_ELSEWHERE[part]).closest('.osec')) || { dataset: {} }).dataset.osec : ownerSecOf(part);
    showPart('owner/' + (sec || ownerSecOf(part)));
    const d = document.querySelector(`#partOwner details[data-ogroup="${part}"]`);
    if (d) { d.open = true; marketOpen.add(part); if (k === 'k') { d.dataset.oall = '1'; ownerFindRun(); } const c = d.closest('.card[id]'); if (c) ownerCardOpen(c, true); }
    el = k === 'k' ? document.querySelector(`#partOwner [data-mkrow="${x}"]`) : d;
  } else {
    el = ownerCards().find(k => k.id === x); if (!el) return;
    showPart('owner/' + el.closest('.osec').dataset.osec); ownerCardOpen(el, true);
    const det = el.closest('details'); if (det) det.open = true;   // Builder tools
  }
  if (!el) return;
  setTimeout(() => { el.scrollIntoView({ block: 'center' }); el.classList.add('ohit'); setTimeout(() => el.classList.remove('ohit'), 2000); }, 50);
}

// Part C: one search over card titles, group names, setting labels and keys, matched word by word (a word matches the start of a
// word, any case), with the filters Changed from start and Pinned. In a section, groups that don't match are hidden.
const findWords = t => String(t || '').toLowerCase().split(/[^a-z0-9_]+/).flatMap(w => w.includes('_') ? [w, ...w.split('_')] : [w]).filter(Boolean);
const findHit = (q, hay) => { const w = findWords(hay); return q.every(x => w.some(y => y.startsWith(x)) || (x.includes('_') && w.includes(x))); };
let ownerFilter = 'all', ownerSecQ = '';
const OWNER_TOOLS = new Set(['safety', 'money', 'gems', 'tuning', 'content', 'site']);   // sections with setting groups get a search box and the pills
const OWNER_SUBS = { today: 'What needs you first.', health: 'Insights, visits, saves and errors.', log: 'Every saved change, newest first, with Undo.' };
const groupSecOf = part => { const box = MARKET_ELSEWHERE[part] && document.getElementById(MARKET_ELSEWHERE[part]); return box && box.closest('.osec') ? box.closest('.osec').dataset.osec : ownerSecOf(part); };
// Each section's title has one line under it, and the sections of settings their search box and pills (mockup 2)
function ownerHeads() {
  for (const sec of document.querySelectorAll('#partOwner .osec')) {
    const id = sec.dataset.osec, h = sec.querySelector('.osechead'); if (!h) continue;
    let sub = sec.querySelector('.osecsub');
    if (!sub) { h.insertAdjacentHTML('afterend', '<p class="osecsub"></p>'); sub = sec.querySelector('.osecsub'); }
    const parts = MARKET_PARTS.filter(p => groupSecOf(p[0]) === id), n = MARKET.filter(r => parts.some(p => p[0] === r[1])).length;
    sub.textContent = OWNER_SUBS[id] || (parts.length ? `${parts.length} group${parts.length === 1 ? '' : 's'}, ${n} numbers. Every group starts closed.` : '');
    if (OWNER_TOOLS.has(id) && !sec.querySelector('.otools')) sub.insertAdjacentHTML('afterend', `<div class="otools"><input type="search" class="ofindsec" placeholder="Search in ${esc(ownerSecName(id))}" aria-label="Search in ${esc(ownerSecName(id))}" autocomplete="off" spellcheck="false">` +
      `<span class="opills" role="group" aria-label="Show">${[['all', 'All'], ['changed', 'Changed from start'], ['pinned', 'Pinned']].map(([k, w]) => `<button type="button" data-ofilter="${k}" aria-pressed="${k === ownerFilter}">${w}</button>`).join('')}</span></div><div class="ocount"></div>`);
  }
}
function ownerFindRun() {
  if (!document.getElementById('ownerFind')) return;
  ownerHeads();
  const changed = r => marketNow[r[0]] !== undefined && marketNow[r[0]] !== r[2];
  const chg = ownerFilter === 'changed', pin = ownerFilter === 'pinned';
  for (const b of document.querySelectorAll('#partOwner [data-ofilter]')) b.setAttribute('aria-pressed', String(b.dataset.ofilter === ownerFilter));
  for (const i of document.querySelectorAll('#partOwner .ofindsec')) if (i.value !== ownerSecQ) i.value = ownerSecQ;
  // the side menu's box: every card, group and setting of every section (with the pills' filter)
  const q = findWords($('ownerFind').value), out = [];
  if (q.length) {
    if (!chg) for (const c of ownerCards()) {
      const t = c.querySelector('b'), name = t ? t.textContent : c.id;
      if ((!pin || ownerPins.includes('c:' + c.id)) && findHit(q, name)) out.push(['c:' + c.id, name, 'Card · ' + ownerSecName(c.closest('.osec').dataset.osec)]);
    }
    for (const [part, name] of MARKET_PARTS) {
      if (pin && !ownerPins.includes('g:' + part)) continue;
      const groupSec = groupSecOf;
      if (!chg && findHit(q, name)) out.push(['g:' + part, name, 'Settings · ' + ownerSecName(groupSec(part))]);
      for (const r of MARKET.filter(x => x[1] === part)) if ((!chg || changed(r)) && findHit(q, r[6] + ' ' + r[0])) out.push(['k:' + r[0], r[6], name + ' · ' + ownerSecName(groupSec(part)) + ' · ' + r[0] + (changed(r) ? ' · changed' : '')]);
    }
  }
  const box = $('ownerFindOut');
  box.classList.toggle('hide', !q.length);
  box.innerHTML = out.length ? `<div class="muted" style="padding:2px 8px">${out.length} found</div>` + out.slice(0, 60).map(([id, n, w]) => `<button type="button" data-ogo="${esc(id)}">${esc(n)}<small>${esc(w)}</small></button>`).join('') : '<div class="muted" style="padding:4px 8px">Nothing found.</div>';
  // the open section: groups that match come first (the first one opens, its matching rows lit), the rest under "Other groups (closed)"
  const sec = document.querySelector(`#partOwner .osec[data-osec="${ownerSec}"]`); if (!sec) return;
  const sq = findWords(ownerSecQ), on = !!(sq.length || chg || pin);
  let shown = 0, all = 0, first = null;
  for (const d of sec.querySelectorAll('details[data-ogroup]')) {
    const part = d.dataset.ogroup, name = (MARKET_PARTS.find(p => p[0] === part) || [part, part])[1], rows = MARKET.filter(r => r[1] === part);
    const ok = (!pin || ownerPins.includes('g:' + part)) && (!chg || rows.some(changed)) && (!sq.length || findHit(sq, name) || rows.some(r => findHit(sq, r[6] + ' ' + r[0])));
    all++; if (ok) { shown++; if (!first) first = d; }
    d.classList.toggle('omatch', on && ok);
    let hits = 0, rest = 0;
    for (const tr of d.querySelectorAll('tr[data-mkrow]')) { const r = MARKET.find(x => x[0] === tr.dataset.mkrow), hit = !!(r && on && ok && ((sq.length && findHit(sq, r[6] + ' ' + r[0])) || (chg && changed(r)))); tr.classList.toggle('orowhit', hit); if (hit) hits++; else rest++; }
    // mockup 2: an open group that matched by its rows shows those rows and "... N more in this group"
    const few = hits > 0 && rest > 0 && !d.dataset.oall;
    for (const tr of d.querySelectorAll('tr[data-mkrow]')) tr.classList.toggle('orowoff', few && !tr.classList.contains('orowhit'));
    for (const m of d.querySelectorAll('tr.omore')) m.remove();
    if (few) d.querySelector('table.orows').insertAdjacentHTML('beforeend', `<tr class="omore"><td colspan="3"><button type="button" data-oall="${part}">... ${rest} more in this group</button></td></tr>`);
  }
  for (const o of sec.querySelectorAll('.oother')) o.remove();
  if (on) for (const g of sec.querySelectorAll('.ogroups,#marketParts')) if (g.querySelector('.omatch') && g.querySelector('details[data-ogroup]:not(.omatch)')) g.insertAdjacentHTML('beforeend', '<div class="oother">Other groups (closed)</div>');
  if (sq.length && first && !first.open && !first.dataset.oauto) { first.dataset.oauto = '1'; first.open = true; marketOpen.add(first.dataset.ogroup); }
  const note = sec.querySelector('.ocount');
  if (note) note.textContent = all && on ? `${shown} group${shown === 1 ? '' : 's'} match` + (sq.length ? ` "${ownerSecQ.trim()}"` : '') : '';
}
$('partOwner').addEventListener('input', e => {
  if (e.target.id === 'ownerFind') ownerFindRun();
  if (e.target.classList.contains('ofindsec')) { ownerSecQ = e.target.value; for (const d of document.querySelectorAll('#partOwner details[data-oauto],#partOwner details[data-oall]')) { delete d.dataset.oauto; delete d.dataset.oall; } ownerFindRun(); }
});
$('partOwner').addEventListener('click', e => {
  const f = e.target.closest('[data-ofilter]'); if (f) { ownerFilter = f.dataset.ofilter; ownerFindRun(); return; }
  const m = e.target.closest('button[data-oall]'); if (m) { m.closest('details').dataset.oall = '1'; ownerFindRun(); return; }
  if (e.target.closest('summary button')) e.preventDefault();   // Save, Back to starting values and ★ on a group's line don't open or close it
});
// ---- end of a calmer owner tab ----
// ---- Wanderer habits on the owner card (SPEC-142, EPIC-19) ----
// This week's and last week's habits (the two newest weeks counted), and Use this week for a week kept aside. Counts only:
// no game, child or world is in the table.
const WAN_HABIT_WORDS = { games: 'Games counted', busy_start: 'Busiest hours start (Toronto)', share_dive: 'Dungeons', share_quest: 'Quests and errands', share_chop: 'Chopping and gathering',
  share_fish: 'Fishing', share_build: 'Building', share_sky: 'Sky travel and catapults', set_gentle: 'Gentle', set_bold: 'Bold', set_daring: 'Daring' };
const wanHabitWord = h => WAN_HABIT_WORDS[h] || (h.startsWith('quest_') ? 'Quest time ' + h.slice(6) : h.startsWith('run_min_') ? 'Run length, minutes (' + h.slice(8) + ')'
  : h.startsWith('floor_min_') ? 'Minutes a floor (' + h.slice(10) + ')' : h.startsWith('hour_') ? 'Play at ' + h.slice(5) + ':00' : h);
const wanHabitVal = (h, v) => /^(share_|quest_|set_|hour_)/.test(h) ? Math.round(v * 100) + '%' : h === 'busy_start' ? v + ':00 to ' + ((v + 8) % 24) + ':00' : String(v);
async function wanHabitsShow() {
  const el = $('wanHabits');
  if (!el) return;
  const { data, error } = await sb.from('wanderer_habits').select('week,habit,value,games,used').order('week', { ascending: false }).limit(200);
  if (error) { el.innerHTML = '<span class="muted">The weekly habits are not ready yet (migration 0074).</span>'; return; }
  const weeks = [...new Set((data || []).map(r => r.week))].slice(0, 2);
  if (!weeks.length) { el.innerHTML = '<span class="muted">No weekly habits yet: the first count is made on Monday at 3 am Toronto, from groups of at least the smallest group above.</span>'; return; }
  const by = {}; for (const r of data) if (weeks.includes(r.week)) (by[r.habit] = by[r.habit] || {})[r.week] = r;
  const order = Object.keys(by).sort((a, b) => (WAN_HABIT_WORDS[a] ? 0 : 1) - (WAN_HABIT_WORDS[b] ? 0 : 1) || a.localeCompare(b));
  const used = w => (data.find(r => r.week === w) || {}).used;
  el.innerHTML = '<b>Weekly habits</b> <span class="muted">(anonymous counts of all players; a habit with fewer games than the smallest group keeps the week before)</span>' +
    '<table><tr class="muted"><td>Habit</td>' + weeks.map((w, i) => `<td>${i ? 'Last week' : 'This week'} (from ${esc(w)})${used(w) ? '' : ` <button class="secondary" data-wanuse="${esc(w)}">Use this week</button>`}</td>`).join('') + '</tr>' +
    order.map(h => `<tr><td>${esc(wanHabitWord(h))}</td>` + weeks.map(w => `<td>${by[h][w] ? esc(wanHabitVal(h, Number(by[h][w].value))) + ` <span class="muted">(${by[h][w].games} games)</span>` : '<span class="muted">(kept)</span>'}</td>`).join('') + '</tr>').join('') + '</table>';
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-wanuse]');
  if (!b) return;
  const { error } = await sb.from('wanderer_habits').update({ used: true }).eq('week', b.dataset.wanuse);
  if (error) { b.textContent = 'Not saved'; return; }
  wanHabitsShow();
});
// ---- end of wanderer habits on the owner card ----
async function saveMarket(part, reset) {
  const rows = [];
  for (const r of MARKET.filter(x => x[1] === part)) {
    const el = document.querySelector(`[data-mk="${r[0]}"]`);
    if (reset) el.value = r[2];
    if (!marketOk(r, el.value)) { $('mmsg_' + part).textContent = 'Not saved: "' + r[6] + '" must be a ' + (r[5] ? 'number' : 'whole number') + ' from ' + r[3] + ' to ' + r[4] + '.'; return; }
    rows.push({ key: r[0], value: Number(el.value), changed_at: new Date().toISOString() });
  }
  const valOf = k => (rows.find(r => r.key === k) || {}).value;   // SPEC-165: the head at most 0.2 over the body (1.6 and 1.77 give back 0.6.334's hero), the eyes at least 0.1 under its top
  if (part === 'herosize' && valOf('hero_head_top') > Math.round((valOf('hero_body_h') + 0.2) * 100) / 100) { $('mmsg_' + part).textContent = 'Not saved: the head top must be at most 0.2 over the body height.'; return; }
  if (part === 'herosize' && valOf('hero_eye_h') > Math.round((valOf('hero_body_h') - 0.1) * 100) / 100) { $('mmsg_' + part).textContent = 'Not saved: the eyes must be at least 0.1 under the body height.'; return; }
  if (part === 'selling' && !(rows[1].value <= rows[2].value && rows[2].value <= rows[3].value)) { $('mmsg_' + part).textContent = 'Not saved: each selling value must be at least the one before.'; return; }
  const sumOf = keys => keys.reduce((a, k) => a + (rows.find(r => r.key === k) || { value: 0 }).value, 0);   // 0.6.132: the Trees card's shares make 100
  if (part === 'trees' && sumOf(['tree_young', 'tree_grown', 'tree_full']) !== 100) { $('mmsg_' + part).textContent = 'Not saved: young, grown and full-size trees must add up to 100 percent.'; return; }
  const rising = keys => keys.every((k, i) => i === 0 || rows.find(r => r.key === k).value > rows.find(r => r.key === keys[i - 1]).value);   // 0.6.133: thresholds go up
  if (part === 'badges' && !['quiz', 'mir', 'trade'].every(w => rising(rows.filter(r => r.key.startsWith('badge_' + w + '_')).map(r => r.key)))) { $('mmsg_' + part).textContent = 'Not saved: each threshold must be bigger than the one before.'; return; }
  if (part === 'sky' && !rising(['sky_badge_1', 'sky_badge_2', 'sky_badge_3', 'sky_badge_4'])) { $('mmsg_' + part).textContent = 'Not saved: each Sky explorer badge must need more islands than the one before.'; return; }
  if (part === 'trees' && !rising(['tree_b1', 'tree_b2', 'tree_b3', 'tree_b4'])) { $('mmsg_' + part).textContent = 'Not saved: each tree badge must need more kinds than the one before.'; return; }
  if (part === 'trees' && !rising(['bush_b1', 'bush_b2', 'bush_b3', 'bush_b4'])) { $('mmsg_' + part).textContent = 'Not saved: each bush badge must need more kinds than the one before.'; return; }
  if (part === 'trees' && sumOf(['tree_common', 'tree_uncommon', 'tree_rare']) !== 100) { $('mmsg_' + part).textContent = 'Not saved: Common, Uncommon and Rare must add up to 100 percent.'; return; }
  const changed = rows.filter(r => marketNow[r.key] === undefined ? r.value !== MARKET.find(x => x[0] === r.key)[2] || reset : marketNow[r.key] !== r.value);
  const untype = () => { for (const r of MARKET.filter(x => x[1] === part)) delete marketTyped[r[0]]; groupMetaShow(part); };   // SPEC-154
  if (!changed.length) { untype(); $('mmsg_' + part).textContent = 'Nothing changed.'; return; }
  const { data, error } = await sb.from('market_settings').upsert(changed).select('key,value');
  if (error) { $('mmsg_' + part).textContent = 'Not saved: ' + (/relation|does not exist/.test(error.message) ? 'the database is not ready yet (migration 0025).' : error.message); return; }
  if (!data || !data.length) { $('mmsg_' + part).textContent = 'Not saved: only the owner\'s account can change this.'; return; }
  for (const r of data) marketNow[r.key] = Number(r.value);
  untype();
  await loadMarketPrices();
  $('mmsg_' + part).textContent = 'Saved. Running games use it within 5 minutes.';
}
async function loadMarketPrices() {
  const [st, tot, log, snap] = await Promise.all([
    sb.from('market_settings').select('key,value'), sb.rpc('market_part_totals', { p_days: 14 }),
    sb.from('market_settings_log').select('id,key,old_value,new_value,changed_at,who,auto').order('changed_at', { ascending: false }).limit(60),
    sb.from('economy_snapshots').select('day,earned,spent,traded,fees,held_avg,sessions').order('day', { ascending: false }).limit(90),
  ]);
  $('marketMsg').textContent = st.error ? 'The database is not ready yet (migration 0025): the games use the starting values shown.' : '';
  marketNow = {}; for (const r of st.data || []) marketNow[r.key] = Number(r.value);
  marketTotals = {}; for (const r of tot.data || []) marketTotals[r.part] = r;
  renderMarket();
  // SPEC-154: the table is drawn by ownerLogShow (Change log (all), filtered by section)
  $('marketLog').dataset.log = JSON.stringify(log.data || []);
  marketLogRows = log.data || []; ownerLogShow();   // SPEC-154: Change log (all) by section, and Today's last 5 changes
  const days = (snap.data || []).slice().reverse();
  $('marketChart').innerHTML = days.length ? snapChart(days, (log.data || []).filter(r => CHART_MARK_KEYS.has(r.key) || !CHART_NO_MARK.has((MARKET.find(x => x[0] === r.key) || [])[1])).map(r => r.changed_at.slice(0, 10)).concat(CHART_EVENTS)) : '<span class="muted">No daily snapshots yet: the first one is made after midnight (Toronto time).</span>';
}
// Days that changed the numbers without a price change. 12 Dec 2026 (migration 0078): old repeated heroes were unlinked from grown-ups, so game and player counts drop that day
// ---- Owner metrics (SPEC-149 part C) ----
// The Insights card's third tab (mockup 1). The server function owner-metrics saves each night's numbers in
// owner_metrics_daily (migrations 0076, 0083); owner_metrics_read gives the owner's account the period, the period before it
// (for the changes), the top lists, the last day of each source and its latest run, and refuses everyone else. A source
// with no numbers says "Waiting for numbers" calmly (never an error code); charts carry a marker for each owner setting change.
const OM_KIND_WORDS = { castle_quest: 'Castle quests', quest_started: 'Quests started', mirelo_talk: 'Talks with Mirelo', trade: 'Market trades', world_joined: 'Shared worlds joined', session_start: 'Games opened', world_loaded: 'Worlds loaded', parent_portal: 'Parent portal opened', catapult: 'Catapult throws', map_opened: 'World map opened' };
const OM_PLAN_WORDS = { supporter_lifetime: 'Supporter Lifetime', supporter_monthly: 'Supporter Monthly', family_monthly: 'Family plan', free: 'Supporter given free' };
const OM_PH_EVENTS = [['play_now_clicked', 'Play now clicked'], ['get_app_clicked', 'Get the app clicked'], ['parents_signin_started', 'Parents sign-in started'], ['help_search_used', 'Help search used']];
const omState = { days: 30, from: null, to: null }, omCsv = {};
let omData = null, omMarks = [];
const omDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const omDayList = (f, t) => { const out = []; for (let d = f; d <= t && out.length < 400; d = omDay(d, 1)) out.push(d); return out; };
const omShort = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const omNum = v => Math.round(v).toLocaleString('en-CA');
const omKindWord = k => OM_KIND_WORDS[k] || k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
// What the tab shows, from owner_metrics_read's answer. Pure, so the tests can run it (window.ownerMetricsTest).
function omModel(data, marks = []) {
  const days = omDayList(data.from, data.to), len = days.length, before = omDay(data.from, -len);
  const ser = {}, prev = {};
  for (const r of data.series || []) {
    const k = r.source + '.' + r.metric;
    if (r.day >= data.from) { (ser[k] = ser[k] || {})[r.day] = r.value; } else if (r.day >= before) prev[k] = (prev[k] || 0) + r.value;
  }
  const values = k => days.map(d => (ser[k] || {})[d] || 0), lastDaySrc = src => (data.last_day || {})[src] || '';
  const line = (k, src) => days.map(d => d > lastDaySrc(src) ? null : (ser[k] || {})[d] || 0);   // a source's late days are left blank, not drawn as 0
  const sum = k => values(k).reduce((a, b) => a + b, 0), has = k => !!ser[k];
  const lastOf = k => { const s = ser[k] || {}; const d = Object.keys(s).sort().pop(); return d ? s[d] : null; };
  const prevLast = k => { const s = (data.series || []).filter(r => r.source + '.' + r.metric === k && r.day < data.from && r.day >= before).sort((a, b) => a.day < b.day ? -1 : 1).pop(); return s ? s.value : null; };
  const change = (now, was) => was === null || was === undefined || !was ? null : Math.round((now - was) / was * 100);
  const tops = {}; for (const r of data.tops || []) (tops[r.source + '.' + r.metric] = tops[r.source + '.' + r.metric] || []).push([r.dimension, r.value]);
  const top = k => tops[k] || [];
  const installK = has('play.daily_user_installs') ? 'play.daily_user_installs' : 'play.store_listing_acquisitions';
  const keys = [
    { label: 'Website visitors', value: has('posthog.visitors') ? sum('posthog.visitors') : null, change: change(sum('posthog.visitors'), prev['posthog.visitors']) },
    { label: 'Store visitors', value: has('play.store_listing_visitors') ? sum('play.store_listing_visitors') : null, change: change(sum('play.store_listing_visitors'), prev['play.store_listing_visitors']) },
    { label: 'Installs', value: has(installK) ? sum(installK) : null, change: change(sum(installK), prev[installK]) },
    { label: 'Active players (week)', value: lastOf('game.active_players_week'), change: change(lastOf('game.active_players_week') || 0, prevLast('game.active_players_week')) },
    { label: 'Top feature', word: (top('game.kind_count').find(([k]) => !/^(session_start|world_loaded|music_downloaded|frame_rate|staff_lives|parent_landing|help_centre|economy_session)$/.test(k)) || [])[0], kind: true },
    { label: 'Top search', word: (top('search.query_clicks')[0] || [])[0] },
  ];
  const runs = data.runs || {}, lastDay = data.last_day || {};
  const status = src => {
    const r = runs[src];
    if (r && !r.ok && /not connected yet/.test(r.why || '')) return src === 'search' ? 'Search numbers not connected yet' : 'Not connected yet';
    return '';
  };
  const markIdx = marks.map(m => ({ i: days.indexOf(m.day), label: m.label })).filter(m => m.i >= 0);
  const block = (src, title, tool, chart, rows, csvRows) => ({ src, title, tool, updated: lastDay[src] || null, status: status(src),
    waiting: !Object.keys(ser).some(k => k.startsWith(src + '.')) && !rows.length, chart, rows, csv: csvRows });
  const csvOf = (keysList) => [['Day', ...keysList.map(k => k.split('.')[1])], ...days.map(d => [d, ...keysList.map(k => (ser[k] || {})[d] ?? '')])];
  const blocks = [
    block('search', 'Google search', 'Search Console', { kind: 'line', name: 'Clicks', values: line('search.clicks', 'search'), color: '#1f5fa8' },
      top('search.query_clicks').slice(0, 5).map(([k, v]) => [k, omNum(v) + ' clicks']).concat(top('search.page_clicks').slice(0, 3).map(([k, v]) => ['Page ' + k, omNum(v)])),
      csvOf(['search.clicks', 'search.impressions', 'search.position']).concat([[], ['Search', 'Clicks'], ...top('search.query_clicks')], [[], ['Page', 'Clicks'], ...top('search.page_clicks')])),
    block('play', 'Google Play', 'Play Console', { kind: 'bars', name: 'Installs', values: values(installK), color: '#1f7a4c' },
      [...top('play.source_acquisitions').slice(0, 4).map(([k, v]) => [/dreneric_site/.test(k) ? 'Installs from dreneric.com' : k, omNum(v)]),
        ...(has('play.store_listing_visitors') ? [['Store listing visitors', omNum(sum('play.store_listing_visitors'))]] : []),
        ...top('play.country_installs').slice(0, 3).map(([k, v]) => ['Installs in ' + k, omNum(v)])],
      csvOf(Object.keys(ser).filter(k => k.startsWith('play.'))).concat([[], ['Traffic source', 'Installs'], ...top('play.source_acquisitions')], [[], ['Country', 'Installs'], ...top('play.country_installs')])),
    block('posthog', 'Website', 'PostHog', { kind: 'line', name: 'Visitors', values: line('posthog.visitors', 'posthog'), color: '#6a3fb5' },
      [...top('posthog.page_views').slice(0, 3).map(([k, v]) => [k === '/' ? '/ (home)' : k, omNum(v) + ' views']), ...OM_PH_EVENTS.filter(([e]) => has('posthog.' + e)).map(([e, w]) => [w, omNum(sum('posthog.' + e))]),
        ...top('posthog.referrers').slice(0, 2).map(([k, v]) => ['From ' + k, omNum(v)])],
      csvOf(['posthog.visitors', 'posthog.pageviews', ...OM_PH_EVENTS.map(([e]) => 'posthog.' + e)]).concat([[], ['Page', 'Views'], ...top('posthog.page_views')], [[], ['Referrer', 'Views'], ...top('posthog.referrers')])),
    block('game', 'In the game', 'our records', { kind: 'line', name: 'Active players a day', values: line('game.active_players', 'game'), color: '#1f5fa8' },
      [...top('game.kind_count').slice(0, 5).map(([k, v]) => [omKindWord(k), omNum(v)]), ['New games started', omNum(sum('game.new_games'))], ['Tutoring talks', omNum(sum('game.tutor_talks'))],
        ...Object.keys(ser).filter(k => k.startsWith('game.plan_')).sort().map(k => [(OM_PLAN_WORDS[k.slice(10)] || k.slice(10).replace(/_/g, ' ')) + ' (families now)', omNum(lastOf(k))])],
      csvOf(['game.active_players', 'game.active_players_week', 'game.new_games', 'game.tutor_talks', 'game.records']).concat([[], ['Record kind', 'Times'], ...top('game.kind_count')])),
  ];
  for (const b of blocks) b.chart.marks = markIdx;
  return { days, keys, blocks };
}
function renderOwnerMetrics(data, marks = omMarks) {
  omData = data;
  const m = omModel(data, marks);
  $('omKeys').innerHTML = m.keys.map(k => `<div class="card"><span>${esc(k.label)}</span>` + (k.word !== undefined || k.kind
    ? `<b class="w">${k.word ? esc(k.kind ? omKindWord(k.word) : k.word) : 'Waiting for numbers'}</b>`
    : k.value === null ? '<b class="w">Waiting for numbers</b>' : `<b>${omNum(k.value)}</b>${k.change === null ? '' : `<i class="${k.change < 0 ? 'down' : 'up'}">${k.change > 0 ? '+' : ''}${k.change}%</i>`}`) + '</div>').join('');
  $('omBlocks').innerHTML = m.blocks.map(b => {
    omCsv[b.src] = toCsv(b.csv);
    const head = `<div class="omhead"><b>${esc(b.title)}</b><span class="muted">${esc(b.tool)}${b.updated ? ', last updated ' + esc(omShort(b.updated)) : ''}</span></div>`;
    if (b.waiting || b.status) return `<div class="card" data-omblock="${b.src}">${head}<div class="omwait">${esc(b.status || 'Waiting for numbers')}</div></div>`;
    const chart = insSvg(m.days, [{ name: b.chart.name, values: b.chart.values, color: b.chart.color }], { line: b.chart.kind === 'line', h: 170, label: b.title, yTitle: b.chart.name, marks: b.chart.marks });
    return `<div class="card" data-omblock="${b.src}">${head}${chart}<div class="omlist">${b.rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>` +
      `<div class="row" style="margin-top:6px"><a href="#" data-omcsv="${b.src}">Download CSV</a></div></div>`;
  }).join('');
}
function omRange() {
  if (omState.days === 'custom' && omState.from && omState.to) return [omState.from, omState.to];
  const t = new Date(Date.now() - DAY).toISOString().slice(0, 10);
  return [omDay(t, -(Number(omState.days) - 1)), t];
}
async function loadOwnerMetrics() {
  const [f, t] = omRange();
  $('omMsg').textContent = 'Loading...';
  const [r, s1, s2] = await Promise.all([
    sb.rpc('owner_metrics_read', { p_from: f, p_to: t }),
    sb.from('site_settings_log').select('key,changed_at').gte('changed_at', f).order('changed_at').limit(200),
    sb.from('market_settings_log').select('key,changed_at').gte('changed_at', f).order('changed_at').limit(200),
  ]);
  if (r.error || !r.data) { $('omMsg').textContent = ''; $('omKeys').innerHTML = ''; $('omBlocks').innerHTML = '<div class="card omwait">Waiting for numbers</div>'; return; }
  const byDay = {};
  for (const x of [...(s1.data || []).map(x => ({ ...x, w: SITE_KEYS[x.key] || x.key })), ...(s2.data || []).map(x => ({ ...x, w: 'Game settings' }))]) {
    const d = String(x.changed_at).slice(0, 10); (byDay[d] = byDay[d] || new Set()).add(x.w);
  }
  omMarks = Object.entries(byDay).map(([day, w]) => ({ day, label: w.size === 1 ? [...w][0] + ' changed' : w.size + ' settings changed' }));
  renderOwnerMetrics(r.data, omMarks);
  $('omMsg').textContent = '';
}
$('insTabs').addEventListener('click', e => {
  const b = e.target.closest('[data-instab]'); if (!b) return;
  for (const x of $('insTabs').querySelectorAll('[data-instab]')) x.classList.toggle('on', x === b);
  $('insTabRecords').classList.toggle('hide', b.dataset.instab !== 'records');
  $('insTabErrors').classList.toggle('hide', b.dataset.instab !== 'errors');
  $('insTabMetrics').classList.toggle('hide', b.dataset.instab !== 'metrics');
  if (b.dataset.instab === 'metrics' && !omData) loadOwnerMetrics();
});
$('omRange').addEventListener('click', e => {
  const b = e.target.closest('[data-omdays]'); if (!b) return;
  for (const x of $('omRange').querySelectorAll('[data-omdays]')) x.classList.toggle('on', x === b);
  omState.days = b.dataset.omdays === 'custom' ? 'custom' : Number(b.dataset.omdays);
  $('omCustom').classList.toggle('hide', omState.days !== 'custom');
  if (omState.days !== 'custom') loadOwnerMetrics();
});
$('omApply').addEventListener('click', () => {
  const f = $('omFrom').value, t = $('omTo').value;
  if (!f || !t || f > t) { $('omMsg').textContent = 'Choose a start day before the end day.'; return; }
  omState.from = f; omState.to = t; loadOwnerMetrics();
});
$('omBlocks').addEventListener('click', e => {
  const c = e.target.closest('[data-omcsv]'); if (!c) return; e.preventDefault();
  const [f, t] = omRange(), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([omCsv[c.dataset.omcsv] + '\n'], { type: 'text/csv' })); a.download = 'owner-metrics-' + c.dataset.omcsv + '-' + f + '-to-' + t + '.csv';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
$('omCollect').addEventListener('click', async () => {
  $('omMsg').textContent = 'Collecting... (up to 2 minutes)';
  const { data, error } = await sb.functions.invoke('owner-metrics', { body: { action: 'run', days: 1 } });
  $('omMsg').textContent = error || !data || !data.ok ? 'Not collected now; the nightly run carries on.' : 'Collected.';
  loadOwnerMetrics();
});
window.ownerMetricsTest = { model: omModel, render: (d, marks) => { omData = d; $('dash').classList.remove('hide'); $('insightsBar').classList.remove('hide'); $('insightsCard').classList.remove('hide'); $('insTabs').querySelector('[data-instab="metrics"]').click(); renderOwnerMetrics(d, marks || []); }, csv: () => omCsv };
// ---- end of owner metrics ----

const CHART_EVENTS = ['2026-12-12'];
const CHART_NO_MARK = new Set(['jump', 'catapult', 'staff', 'map', 'wanderers']);   // SPEC-140: no wanderer number touches gems   // SPEC-131: the world map's numbers are not economy numbers   // 0.6.190 (SPEC-101), 0.6.195 (SPEC-103), 0.6.243 (SPEC-106): parts that are not economy numbers get no marker
const CHART_MARK_KEYS = new Set(['staff_chore_gems', 'travel_gems', 'wm_move_gems', 'wm_pack']);   // SPEC-133: the move price and the pack mark it too   // SPEC-132: the travel price marks the economy chart   // 0.6.243 (SPEC-106): an economy number inside an owner-only part: it gets its marker
// Earned and spent per day, with a marker for every change in the log, so the owner sees what each change did
function snapChart(days, marks) {
  const W = 640, H = 180, P = 30, max = Math.max(1, ...days.map(d => Math.max(d.earned, d.spent)));
  const x = i => P + (days.length === 1 ? (W - 2 * P) / 2 : i * (W - 2 * P) / (days.length - 1)), y = v => H - P - v / max * (H - 2 * P);
  const line = (k, col) => `<polyline fill="none" stroke="${col}" stroke-width="2" points="${days.map((d, i) => x(i) + ',' + y(d[k])).join(' ')}"/>`;
  const tick = days.map((d, i) => marks.includes(String(d.day)) ? `<line x1="${x(i)}" x2="${x(i)}" y1="${P / 2}" y2="${H - P}" stroke="#e8a23a" stroke-dasharray="4 3"/>` : '').join('');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:${W}px" role="img" aria-label="Gems earned and spent each day">${tick}${line('earned', '#3b9a4a')}${line('spent', '#3b6fd8')}` +
    `<text x="${P}" y="${H - 8}" font-size="11" fill="currentColor">${esc(days[0].day)}</text><text x="${W - P}" y="${H - 8}" font-size="11" text-anchor="end" fill="currentColor">${esc(days[days.length - 1].day)}</text>` +
    `<text x="${P}" y="12" font-size="11" fill="#3b9a4a">Earned</text><text x="${P + 60}" y="12" font-size="11" fill="#3b6fd8">Spent</text><text x="${P + 110}" y="12" font-size="11" fill="#e8a23a">A price change</text></svg>` +
    `<div class="muted">Latest day: ${days[days.length - 1].sessions} play sessions, ${Number(days[days.length - 1].held_avg)} gems held on average (trimmed).</div>`;
}
$('partOwner').addEventListener('input', e => { if (!e.target.dataset || !e.target.dataset.mk) return; marketTyped[e.target.dataset.mk] = e.target.value; groupMetaShow((MARKET.find(r => r[0] === e.target.dataset.mk) || [])[1]); showCurve('blacksmith'); showCurve('castle'); });   // SPEC-154: typed values are kept
const marketClick = e => {
  const s = e.target.closest('[data-msave]'), r = e.target.closest('[data-mreset]');
  if (s) saveMarket(s.dataset.msave, false); else if (r) saveMarket(r.dataset.mreset, true);
};
$('partOwner').addEventListener('click', marketClick);   // SPEC-154: one listener for every group in every section (Purchase engine, Products and Supporter packages had none before)
$('partOwner').addEventListener('click', async e => {
  const b = e.target.closest('[data-undo]');
  if (!b) return;
  const r = JSON.parse($('marketLog').dataset.log || '[]').find(x => String(x.id) === b.dataset.undo);
  if (!r) return;
  const q = r.old_value === null ? sb.from('market_settings').delete().eq('key', r.key).select('key') : sb.from('market_settings').upsert({ key: r.key, value: Number(r.old_value), changed_at: new Date().toISOString() }).select('key');
  const { data, error } = await q;
  $('marketMsg').textContent = error ? 'Not undone: ' + error.message : data && data.length ? 'Undone: the old value is back.' : 'Not undone: only the owner\'s account can change this.';
  loadMarketPrices();
});
// ---- Website and search (SPEC-102 part H): the owner's card ----
// Five settings in site_settings (migration 0066), each change logged by the database with who and when, and Undo here.
// The website reads them through /api/site-settings (kept 5 minutes); Search Console codes and the app's details for
// Google are written into the home page when the site is built (scripts/site-tags.mjs, 0.6.297). The checks below match the database's own.
const SITE_KEYS = { site_counts_on: 'Website visit counts', play_listing_live: 'Google Play badge', ga_on: 'Google Analytics 4', ga_id: 'Google Analytics 4 ID', gsc_codes: 'Search Console codes',
  ph_key: 'PostHog project key', ph_region: 'PostHog region', metrics_on: 'Owner metrics', metrics_hour: 'Owner metrics hour', metrics_top_n: 'Owner metrics top list',   // SPEC-149 (migration 0076)
  ratings_on: 'Age ratings on the website', age_ratings: 'Age ratings' };   // SPEC-148 (migration 0077)
const sitePhOk = v => v === '' || /^phc_[A-Za-z0-9_-]{20,80}$/.test(v);
const siteIntOk = (v, lo, hi) => /^\d{1,2}$/.test(v) && +v >= lo && +v <= hi;
const siteGaOk = v => v === '' || /^G-[A-Z0-9]{4,16}$/.test(v);
const siteGscClean = v => String(v || '').split(/[\r\n]+/).map(x => x.trim()).filter(Boolean);
const siteGscOk = list => list.length <= 5 && list.every(c => /^[A-Za-z0-9_-]{10,100}$/.test(c));
let siteNow = {}, siteLogRows = [];
async function loadSiteCard() {
  const [st, log] = await Promise.all([
    sb.from('site_settings').select('key,value'),
    sb.from('site_settings_log').select('id,key,old_value,new_value,changed_at,who').order('changed_at', { ascending: false }).limit(40),
  ]);
  if (st.error) { $('siteMsg').textContent = /relation|does not exist/.test(st.error.message) ? 'The database is not ready yet (migration 0066).' : 'Not available: ' + st.error.message; return; }
  siteNow = {}; for (const r of st.data || []) siteNow[r.key] = r.value;
  $('siteCounts').value = siteNow.site_counts_on ?? '1'; $('sitePlay').value = siteNow.play_listing_live ?? '0'; $('siteGa').value = siteNow.ga_on ?? '0';
  $('siteGaId').value = siteNow.ga_id ?? ''; $('siteGsc').value = siteNow.gsc_codes ?? '';
  $('sitePhKey').value = siteNow.ph_key ?? ''; $('sitePhRegion').value = siteNow.ph_region ?? 'eu';
  $('siteMetricsOn').value = siteNow.metrics_on ?? '1'; $('siteMetricsHour').value = siteNow.metrics_hour ?? '4'; $('siteMetricsTop').value = siteNow.metrics_top_n ?? '10';
  siteLogRows = log.data || [];
  renderAgeCard();
  const shown = v => v === null || v === undefined ? '(start)' : v === '' ? '(empty)' : v === '1' ? 'On' : v === '0' ? 'Off' : v.startsWith('{') ? ageLogWords(v) : v.replace(/\n/g, ', ');
  $('siteLog').innerHTML = $('siteLogAll').innerHTML = siteLogRows.length ? '<table><tr class="muted"><td>What</td><td>Old</td><td>New</td><td>When</td><td>Who</td><td></td></tr>' + siteLogRows.map(r =>
    `<tr><td>${esc(SITE_KEYS[r.key] || r.key)}</td><td>${esc(shown(r.old_value))}</td><td>${esc(shown(r.new_value))}</td><td>${new Date(r.changed_at).toLocaleString()}</td><td>${r.who === 'owner' ? 'Owner' : 'Automatic'}</td><td>${r.old_value === null ? '' : `<button class="secondary" data-siteundo="${r.id}">Undo</button>`}</td></tr>`).join('') + '</table>' : '<span class="muted">No changes yet.</span>';
}
async function saveSiteCard() {
  const gaId = $('siteGaId').value.trim().toUpperCase(), gsc = siteGscClean($('siteGsc').value);
  if (!siteGaOk(gaId)) { $('siteMsg').textContent = 'Not saved: the Google Analytics 4 ID is G- followed by capital letters and digits (for example G-AB12CD34EF), or empty.'; return; }
  if (!siteGscOk(gsc)) { $('siteMsg').textContent = 'Not saved: a Search Console code has only letters, digits, - and _ (10 to 100 of them), up to 5 codes, one per line. Paste only what is between the quotes after content=.'; return; }
  if ($('siteGa').value === '1' && !gaId) { $('siteMsg').textContent = 'Not saved: fill the Google Analytics 4 ID before turning it on.'; return; }
  const phKey = $('sitePhKey').value.trim(), mHour = String($('siteMetricsHour').value).trim(), mTop = String($('siteMetricsTop').value).trim();
  if (!sitePhOk(phKey)) { $('siteMsg').textContent = 'Not saved: the PostHog project key starts with phc_ followed by letters and digits, or is empty.'; return; }
  if (!siteIntOk(mHour, 0, 23)) { $('siteMsg').textContent = 'Not saved: the owner metrics hour is a whole number from 0 to 23.'; return; }
  if (!siteIntOk(mTop, 3, 50)) { $('siteMsg').textContent = 'Not saved: the owner metrics top list is a whole number from 3 to 50.'; return; }
  const want = { site_counts_on: $('siteCounts').value, play_listing_live: $('sitePlay').value, ga_on: $('siteGa').value, ga_id: gaId, gsc_codes: gsc.join('\n'),
    ph_key: phKey, ph_region: $('sitePhRegion').value, metrics_on: $('siteMetricsOn').value, metrics_hour: String(+mHour), metrics_top_n: String(+mTop) };
  const changed = Object.entries(want).filter(([k, v]) => k in siteNow && siteNow[k] !== v);   // a key not in the database yet (before 0076) is left alone
  if (!changed.length) { $('siteMsg').textContent = 'Nothing changed.'; return; }
  for (const [key, value] of changed) {
    const { data, error } = await sb.from('site_settings').update({ value, changed_at: new Date().toISOString() }).eq('key', key).select('key');
    if (error || !data || !data.length) { $('siteMsg').textContent = 'Not saved: ' + (error ? error.message : 'only the owner\'s account can change this.'); await loadSiteCard(); return; }
  }
  await loadSiteCard();
  $('siteMsg').textContent = 'Saved. The website uses it within 5 minutes; Search Console codes reach the home page at the next website release.';
}
$('siteSave').addEventListener('click', () => saveSiteCard().catch(e => { $('siteMsg').textContent = 'Not saved: ' + e.message; }));
$('partOwner').addEventListener('click', async e => {   // SPEC-154: the card's log and its copy in Change log (all)
  const b = e.target.closest('[data-siteundo]'); if (!b) return;
  const r = siteLogRows.find(x => String(x.id) === b.dataset.siteundo); if (!r || r.old_value === null) return;
  const { data, error } = await sb.from('site_settings').update({ value: r.old_value, changed_at: new Date().toISOString() }).eq('key', r.key).select('key');
  await loadSiteCard();
  $('siteMsg').textContent = error ? 'Not undone: ' + error.message : data && data.length ? 'Undone: the old value is back.' : 'Not undone: only the owner\'s account can change this.';
});

// ---- Age ratings (SPEC-148 part D): the owner's card ----
// Two keys of site_settings (migration 0077): ratings_on and age_ratings (one JSON value), saved, logged and undone like
// the other Website and search keys. The lists and checks are www/age-ratings.js's, the same file the website uses.
const AR = () => window.dreRatings || { REGIONS: [], BOARDS: [], clean: () => null, iconOf: () => '' };
const ageLogWords = v => { try { const R = AR().clean(JSON.parse(v)); return R ? R.rows.map(r => r.board + ' ' + r.rating + (r.shown === 'on' ? '' : ' (' + r.shown + ')')).join(', ') : '(none)'; } catch (e) { return '(not readable)'; } };
let ageNow = null;
function arRowHtml(r) {
  const R = AR(), sel = (k, list, v) => `<select data-ar="${k}">` + list.map(([x, t]) => `<option value="${esc(x)}"${x === v ? ' selected' : ''}>${esc(t)}</option>`).join('') + '</select>';
  const inp = (k, v, w) => `<input data-ar="${k}" value="${esc(v)}" maxlength="80" style="width:${w}px">`;
  return `<tr>${'<td>' + sel('region', R.REGIONS, r.region) + '</td><td>' + sel('board', R.BOARDS.map(b => [b, b]), r.board) + '</td><td>' + inp('rating', r.rating, 170) +
    (r.rating && !R.iconOf(r) ? '<br><small>No official icon file: words only</small>' : '') + '</td><td>' + inp('short', r.short, 90) + '</td><td>' + inp('desc', r.desc, 190) + '</td><td>' + inp('inter', r.inter, 130) + '</td><td>' +
    sel('shown', [['on', 'On'], ['help', 'Help only'], ['off', 'Off']], r.shown)}</td><td><button class="secondary" data-ardrop>Remove</button></td></tr>`;
}
function renderAgeCard() {
  if (!$('ageCard')) return;
  if (!('age_ratings' in siteNow)) { $('arMsg').textContent = 'The database is not ready yet (migration 0077).'; return; }
  let raw = null; try { raw = JSON.parse(siteNow.age_ratings); } catch (e) {}
  ageNow = AR().clean(raw) || { cert: '', rated: '', checked: '', rows: [] };
  $('arOn').value = siteNow.ratings_on ?? '0'; $('arCert').value = ageNow.cert; $('arRated').value = ageNow.rated; $('arChecked').value = ageNow.checked;
  $('arRows').innerHTML = '<tr class="muted"><td>Region</td><td>Board</td><td>Rating</td><td>Short words</td><td>Descriptors</td><td>Interactive elements</td><td>Shown</td><td></td></tr>' +
    ageNow.rows.map(arRowHtml).join('') + '<tr><td colspan="8"><button class="secondary" data-aradd>Add a region</button></td></tr>';
}
function ageFromCard() {
  const rows = [...$('arRows').querySelectorAll('tr')].filter(tr => tr.querySelector('[data-ar]')).map(tr => {
    const o = {}; for (const el of tr.querySelectorAll('[data-ar]')) o[el.dataset.ar] = el.value.trim(); return o; });
  return { cert: $('arCert').value.trim().toLowerCase(), rated: $('arRated').value, checked: $('arChecked').value, rows };
}
async function saveAgeCard() {
  const want = ageFromCard(), R = AR().clean(want);
  if (want.cert && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(want.cert)) { $('arMsg').textContent = 'Not saved: the certificate ID is the 36-character ID on the IARC notice (letters a to f, digits and -).'; return; }
  if (!R || R.rows.length !== want.rows.length) { $('arMsg').textContent = 'Not saved: every row needs its rating words, a region only once, and words without < > " & (80 characters at most).'; return; }
  if ($('arOn').value === '1' && !R.rows.some(r => r.shown === 'on')) { $('arMsg').textContent = 'Not saved: turn at least one region On before showing the ratings.'; return; }
  const value = JSON.stringify(R), changed = [];
  if (siteNow.age_ratings !== value) changed.push(['age_ratings', value]);
  if (siteNow.ratings_on !== $('arOn').value) changed.push(['ratings_on', $('arOn').value]);
  if (!changed.length) { $('arMsg').textContent = 'Nothing changed.'; return; }
  for (const [key, v] of changed) {
    const { data, error } = await sb.from('site_settings').update({ value: v, changed_at: new Date().toISOString() }).eq('key', key).select('key');
    if (error || !data || !data.length) { $('arMsg').textContent = 'Not saved: ' + (error ? error.message : 'only the owner\'s account can change this.'); await loadSiteCard(); return; }
  }
  await loadSiteCard();
  $('arMsg').textContent = 'Saved. The website uses it within 5 minutes.';
}
async function undoAgeCard() {
  const r = siteLogRows.find(x => (x.key === 'age_ratings' || x.key === 'ratings_on') && x.old_value !== null);
  if (!r) { $('arMsg').textContent = 'Nothing to undo.'; return; }
  const { data, error } = await sb.from('site_settings').update({ value: r.old_value, changed_at: new Date().toISOString() }).eq('key', r.key).select('key');
  await loadSiteCard();
  $('arMsg').textContent = error ? 'Not undone: ' + error.message : data && data.length ? 'Undone: ' + SITE_KEYS[r.key] + ' is back as before.' : 'Not undone: only the owner\'s account can change this.';
}
$('partOwner').addEventListener('click', e => {
  if (e.target.id === 'arSave') saveAgeCard().catch(x => { $('arMsg').textContent = 'Not saved: ' + x.message; });
  else if (e.target.id === 'arUndo') undoAgeCard().catch(x => { $('arMsg').textContent = 'Not undone: ' + x.message; });
  else if (e.target.closest('[data-ardrop]')) e.target.closest('tr').remove();
  else if (e.target.closest('[data-aradd]')) e.target.closest('tr').insertAdjacentHTML('beforebegin', arRowHtml({ region: 'other', board: 'IARC', rating: '', short: '', desc: '', inter: '', shown: 'off' }));
});
// ---- end of age ratings ----

// ---- Trading (0.6.121, SPEC-051): the owner's card, and a parent's trades and world codes ----
const TRADE_SETTING_NAMES = { fee_pct: 'Weekly trading fee (%)', giveaway_cap: 'Most gems a game can give away a day', rare_line: 'Rare line (usual value in gems)', shelf_size: 'Things on one shelf', per_player: 'Things one game can put up', shelf_days: 'Days on a shelf', moves_per_day: 'Moves between games a day', chest_storage: 'Chest storage spaces', actions_per_min: 'Trading actions a minute', big_trade_default: 'Big trade line to start' };
let tradingState = null;
async function loadTrading() {
  const { data, error } = await sb.rpc('trade_counts', { p_days: 14 });
  if (error) { $('tradingMsg').textContent = 'Not available: ' + error.message; return; }
  tradingState = data; renderTrading();
}
function renderTrading(note = '') {
  const T = tradingState;
  if (!T) return;
  const days = T.per_day || [], tot = k => days.reduce((a, d) => a + (+d[k] || 0), 0);
  let h = `<div class="row" style="gap:16px;flex-wrap:wrap;margin:6px 0"><span>Trades (14 days): <b>${tot('trades')}</b></span><span>Moves: <b>${tot('moves')}</b></span><span>Gems traded: <b>${tot('gems')}</b></span><span>Fees: <b>${tot('fees')}</b></span><span>On shelves now: <b>${T.listings}</b> on ${T.shelves} shelves</span><span>Waiting in chests: <b>${T.chest_waiting}</b></span></div>`;
  h += '<div style="margin-top:8px"><b>Pauses</b></div>' + ((T.pauses || []).map(p => `<div class="row" style="justify-content:space-between"><span>${esc(p.level)} ${esc(p.key || '')}: ${esc(p.why || '')} (${esc(p.by_whom || '')}, ${new Date(p.at).toLocaleString()})</span><button class="secondary" data-tresume="${p.id}">Resume</button></div>`).join('') || '<div class="muted">No pauses.</div>') +
    `<div class="row" style="gap:6px;margin-top:4px"><select id="tpLevel"><option value="all">All trading</option><option value="world">One world</option><option value="post">One post (world code/post id)</option><option value="game">One game (game id)</option></select><input id="tpKey" placeholder="World code or game id" style="max-width:180px"><button class="secondary" id="tpGo">Pause</button></div>`;
  h += '<div style="margin-top:8px"><b>Alerts</b></div>' + ((T.alerts || []).map(a => `<div>${esc(a.kind)}: ${esc(a.what)} <span class="muted">${new Date(a.at).toLocaleString()}</span></div>`).join('') || '<div class="muted">No alerts.</div>');
  h += '<div style="margin-top:8px"><b>Last trades</b></div>' + ((T.recent || []).map(r => `<div class="row" style="justify-content:space-between"><span>${esc(r.kind)}: ${esc(r.seller_name)} to ${esc(r.buyer_name)}, ${esc(r.item)}${r.gems ? ', ' + r.gems + ' gems' : ''}${r.fee ? ' (fee ' + r.fee + ')' : ''} <span class="muted">world ${esc(r.world)}, ${new Date(r.at).toLocaleString()}</span>${r.reversed ? ' <b>reversed</b>' : ''}</span>${r.reversed || r.kind === 'move' || r.kind === 'reversed' ? '' : `<button class="secondary" data-treverse="${r.id}">Reverse</button>`}</div>`).join('') || '<div class="muted">No trades yet.</div>');
  h += '<div style="margin-top:8px"><b>Settings</b></div>' + Object.entries(T.settings || {}).map(([k, v]) => `<div class="row" style="justify-content:space-between"><span>${esc(TRADE_SETTING_NAMES[k] || k)}</span><span><input type="number" min="0" step="1" data-tset="${esc(k)}" value="${esc(v)}" style="width:110px"></span></div>`).join('') +
    `<div class="row" style="margin-top:6px"><button id="tsSave">Save settings</button></div><div class="muted">${esc(note)}</div>`;
  $('tradingBody').innerHTML = h;
}
document.addEventListener('click', async e => {
  const t = e.target;
  if (!t.closest || !t.closest('#tradingBody')) return;
  let r = null;
  if (t.dataset.tresume) r = await sb.rpc('trade_resume', { p_pause: +t.dataset.tresume });
  else if (t.dataset.treverse) { if (!await askBox('Reverse this trade? Both sides get their things back and both games rest for 3 days.')) return; r = await sb.rpc('trade_reverse', { p_trade: +t.dataset.treverse, p_rest_both: true }); }
  else if (t.id === 'tpGo') { const lv = $('tpLevel').value, key = $('tpKey').value.trim(); if (lv !== 'all' && !/^[A-Za-z0-9_\-\/,>.]{4,90}$/.test(key)) return renderTrading('Type a world code or a game id.'); r = await sb.rpc('trade_pause', { p_level: lv, p_key: lv === 'all' ? '' : key, p_why: 'Paused from the admin page' }); }
  else if (t.id === 'tsSave') {
    for (const inp of document.querySelectorAll('[data-tset]')) { const v = Number(inp.value); if (!Number.isFinite(v) || v < 0 || v > 1e6) return renderTrading('Check the numbers: whole numbers from 0.'); }
    for (const inp of document.querySelectorAll('[data-tset]')) if (Number(inp.value) !== Number(tradingState.settings[inp.dataset.tset])) { r = await sb.rpc('trade_set', { p_key: inp.dataset.tset, p_value: Number(inp.value) }); if (r.error) break; }
  } else return;
  if (r && r.error) return renderTrading('Not done: ' + r.error.message);
  await loadTrading(); renderTrading('Done.');
});
// ---- Shared worlds for the owner (SPEC-113, EPIC-12) ----
let worldsAdmin = null;
async function loadWorldsAdmin() {
  const { data, error } = await sb.rpc('world_admin_list');
  if (error) { $('worldsMsg').textContent = /world_admin_list/.test(error.message) ? 'Not set up in the database yet (migration 0053).' : 'Not available: ' + error.message; return; }
  worldsAdmin = data;
  const fc = await sb.rpc('friend_admin_counts');   // SPEC-116 (migration 0054)
  worldsAdmin.friends = fc.error ? null : fc.data;
  renderWorldsAdmin();
}
function renderWorldsAdmin(note = '') {
  const A = worldsAdmin; if (!A) return;
  const mo = A.month || {}, pct = mo.cap ? Math.round(100 * (+mo.est || 0) / mo.cap) : 0;
  let h = `<div class="row" style="gap:16px;flex-wrap:wrap;margin:6px 0"><span>Players in shared worlds now: <b>${+A.all_count || 0}</b></span>` +
    `<span>Live messages this month (estimate): <b>${(+mo.est || 0).toLocaleString()}</b> of ${(+mo.cap || 0).toLocaleString()} (${pct}%)</span>` +
    `<span>Messages a second allowed now: <b>${mo.budget != null ? +mo.budget : '-'}</b></span>` +
    `<span>Worlds shared (30 days): <b>${+A.shared_30 || 0}</b></span><span>Sent home (30 days): <b>${+A.sent_30 || 0}</b></span></div>`;
  const F = A.friends, fc = (F && F.counts) || {};   // SPEC-116: friends, counts for 30 days
  h += F ? `<div class="row" style="gap:16px;flex-wrap:wrap;margin:6px 0"><span>Friends (30 days): requests <b>${+fc.request || 0}</b>, accepted <b>${+fc.accept || 0}</b>, ` +
    `No thanks <b>${+fc.decline || 0}</b>, removed <b>${+fc.remove || 0}</b>, blocked <b>${+fc.block || 0}</b>, invites <b>${+fc.invite || 0}</b></span>` +
    `<span>Friend pairs: <b>${+F.pairs || 0}</b></span><span>Showing online now: <b>${+F.online || 0}</b></span></div>`
    : '<div class="muted">Friends: not set up in the database yet (migration 0054).</div>';
  h += (A.worlds || []).map(w => `<div class="card" style="margin:6px 0"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px">` +
    `<span><b>${esc(w.name)}</b> <span class="muted">${esc(w.code)}${w.dreneric ? ', Dreneric' : ''}${w.paused ? ', paused' : ''}${w.unlisted ? ', off the list (' + esc(w.unlisted) + ')' : ''}</span></span>` +
    `<span>${+w.count || 0} of ${+w.limit || 0}</span></div><div class="row" style="gap:6px;flex-wrap:wrap;margin-top:4px">` +
    `<button data-wa="${w.paused ? 'resume' : 'pause'}" data-wc="${esc(w.code)}">${w.paused ? 'Let heroes join again' : 'Pause joining'}</button>` +
    (w.dreneric ? (w.unlisted ? `<button data-wa="relist" data-wc="${esc(w.code)}">Put back on the list</button>` : `<button data-wa="unlist" data-wc="${esc(w.code)}">Take off the list</button>`) : `<button data-wa="unlist" data-wc="${esc(w.code)}">Take off the list</button>`) +
    `</div>` + ((w.players || []).length ? '<div style="margin-top:4px">' + w.players.map(v => `<div class="row" style="justify-content:space-between"><span class="muted">${esc(v)}</span><span><button data-wa="home_short" data-wc="${esc(w.code)}" data-wv="${esc(v)}">Send home (short)</button> <button data-wa="home_long" data-wc="${esc(w.code)}" data-wv="${esc(v)}">Send home (long)</button></span></div>`).join('') + '</div>' : '') + `</div>`).join('') ||
    '<div class="muted">No Dreneric or Open worlds yet.</div>';
  h += `<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap"><input id="wdCode" placeholder="World code (4 letters)" maxlength="4" style="width:9em"><input id="wdName" placeholder="Name, e.g. Dreneric shared world 1" maxlength="40"><button id="wdMake">Make it a Dreneric world</button></div>` +
    `<div style="margin-top:10px"><b>Support: a lost world</b> <span class="muted">(CF-010, migration 0055) Only after the family's proof has been checked.</span></div>` +
    `<div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap"><input id="wsCode" placeholder="World code (4 letters)" maxlength="4" style="width:9em"><input id="wsTag" placeholder="New game's user name, e.g. lady-talia-4821" maxlength="64"><button id="wsGive">Give the world to this game</button><button class="secondary" id="wsDel">Delete the world</button></div><div class="muted">${esc(note)}</div>`;
  $('worldsBody').innerHTML = h;
}
document.addEventListener('click', async e => {
  const t = e.target;
  if (!t.closest || !t.closest('#worldsBody')) return;
  let r = null;
  if (t.dataset.wa) {
    if (/^home_/.test(t.dataset.wa) && !await askBox('Send this hero home? They can come back after the ' + (t.dataset.wa === 'home_short' ? 'short' : 'long') + ' time.')) return;
    r = await sb.rpc('world_admin_set', { p_code: t.dataset.wc, p_action: t.dataset.wa, p_visit: t.dataset.wv || null });
  } else if (t.id === 'wdMake') {
    const code = $('wdCode').value.trim().toUpperCase(), name = $('wdName').value.trim();
    if (!/^[A-Z]{4}$/.test(code) || name.length < 3) return renderWorldsAdmin('Type the 4-letter world code and a name.');
    r = await sb.rpc('world_dreneric_make', { p_code: code, p_name: name });
  } else if (t.id === 'wsGive' || t.id === 'wsDel') {   // CF-010: support for a lost world (migration 0055)
    const code = $('wsCode').value.trim().toUpperCase(), tag = $('wsTag').value.trim().toLowerCase();
    if (!/^[A-Z0-9]{4}$/.test(code)) return renderWorldsAdmin('Type the 4-letter world code.');
    if (t.id === 'wsGive') {
      if (!/^[a-z]{2,20}(-[a-z]{2,20}){0,2}-[0-9]{4}$/.test(tag)) return renderWorldsAdmin("Type the new game's user name (like lady-talia-4821).");
      if (!await askBox('Give world ' + code + ' to the game ' + tag + '? The old game can no longer save over it.')) return;
      r = await sb.rpc('world_support_give', { p_code: code, p_tag: tag });
    } else {
      if (!await askBox('Delete world ' + code + ' for everyone? This cannot be undone.')) return;
      r = await sb.rpc('world_support_delete', { p_code: code });
    }
    if (r && !r.error && r.data && r.data.ok === false) return renderWorldsAdmin('Not done: ' + String(r.data.why || '').replace(/_/g, ' ') + '.');
  } else return;
  if (r && r.error) return renderWorldsAdmin('Not done: ' + r.error.message);
  await loadWorldsAdmin(); renderWorldsAdmin('Done.');
});
// ---- end of shared worlds for the owner ----
// ---- Your child's world now (SPEC-113): each game's world, players inside, sent home lately; Take off the list, Close it now ----
const WORLD_CHOICE_WORDS = { just_me: 'Just me', private: 'Private (friends with the code)', open: 'Open (listed)' };
async function loadWorldsNow(note = '') {
  const box = $('worldsNow'); if (!box) return;
  const { data, error } = await sb.rpc('world_parent_list');
  if (error) { box.textContent = /world_parent_list/.test(error.message) ? 'Coming soon.' : 'Not available right now.'; return; }
  const rows = (data || []).filter(r => r.world);
  box.classList.remove('muted');
  box.innerHTML = (rows.map(r => `<div style="margin:6px 0"><b>${esc(r.hero || 'Hero')}</b>: ${esc(r.world)}, ${esc(WORLD_CHOICE_WORDS[r.choice] || r.choice)}, ${+r.count || 0} of ${+r.limit || 0} inside` +
    `<div class="muted">Sent home lately (30 days): by this hero ${+r.sent_by || 0}, this hero ${+r.sent_of || 0}${r.unlisted ? '. Taken off the list by ' + (r.unlisted === 'owner' ? 'the game' : 'a grown-up') : ''}</div>` +
    `<div class="row" style="gap:6px;margin-top:4px">${r.choice === 'open' ? `<button class="secondary" data-wpset="private" data-wpg="${esc(r.game)}">Take off the list</button>` : ''}${r.choice !== 'just_me' ? `<button class="secondary" data-wpset="just_me" data-wpg="${esc(r.game)}">Close it now</button>` : ''}</div></div>`).join('') ||
    '<span class="muted">No shared world yet.</span>') + (note ? `<div class="muted">${esc(note)}</div>` : '');
}
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('[data-wpset]'); if (!b) return;
  const { error } = await sb.rpc('world_parent_set', { p_game: b.dataset.wpg, p_choice: b.dataset.wpset });
  await loadWorldsNow(error ? 'Not done: ' + error.message : 'Done. Heroes inside go home at their next check (within a minute).');
});
// SPEC-116: each game's friends (game-made names, date added, new this week) with Remove and Block; blocked players with Unblock
async function loadFriendsNow(note = '') {
  const box = $('friendsNow'); if (!box) return;
  const { data, error } = await sb.rpc('friend_parent_list');
  if (error) { box.textContent = /friend_parent_list/.test(error.message) ? 'Coming soon.' : 'Not available right now.'; return; }
  box.classList.remove('muted');
  const day = d => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const btn = (a, g, h, label) => `<button class="secondary" data-frpa="${a}" data-frpg="${esc(g)}" data-frph="${esc(h)}">${label}</button>`;
  box.innerHTML = ((data || []).map(G => `<div style="margin:6px 0"><b>${esc(G.hero || 'Hero')}</b>` +
    (G.friends.length ? G.friends.map(f => `<div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px;margin:4px 0"><span>${esc(f.name)}, added ${esc(day(f.added))}${f.new ? ' <b>(new this week)</b>' : ''}</span><span class="row" style="gap:6px">${btn('remove', G.game, f.h, 'Remove')}${btn('block', G.game, f.h, 'Block')}</span></div>`).join('')
      : '<div class="muted">No friends yet.</div>') +
    (G.blocked.length ? '<div style="margin-top:4px"><b>Blocked players</b></div>' + G.blocked.map(b => `<div class="row" style="justify-content:space-between;gap:6px;margin:4px 0"><span>${esc(b.name)}</span>${btn('unblock', G.game, b.h, 'Unblock')}</div>`).join('') : '') + '</div>').join('') ||
    '<span class="muted">No games linked to your account yet.</span>') + (note ? `<div class="muted">${esc(note)}</div>` : '');
}
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('[data-frpa]'); if (!b) return;
  if (b.dataset.frpa === 'unblock' && !(await portalSafe({ safe: ['block', 'unblock'] }, 'block', 'unblock'))) return;   // less safe: asked again
  const { data, error } = await sb.rpc('friend_parent_set', { p_game: b.dataset.frpg, p_h: b.dataset.frph, p_action: b.dataset.frpa });
  await loadFriendsNow(error || !data || !data.ok ? 'Not done: ' + (error ? error.message : 'not found') : 'Done. Your child sees the change within a minute.');
});
// ---- Castle chats for grown-ups (0.6.257, SPEC-110) ----
// Each linked game: chats used today (from the plan and from sparks), the family's talk sparks left, and what was said in
// the last 30 days (castle_chats_parent: the question the child tapped, the answer, the castle and staff member). Read only.
const CHAT_QUESTIONS_WEB = ['What are you doing?', 'Can I help?', 'Tell me about this castle.', 'How do you do your job?', 'What happened today?', 'What is your favourite thing?', 'Tell me a short story.', 'Do you remember me?'];
let chatsOpen = '';
async function loadChatsNow() {
  const box = $('chatsNow'); if (!box) return;
  const { data, error } = await sb.rpc('castle_chat_kids_parent');
  if (error || !data) { box.textContent = error && /castle_chat_kids_parent/.test(error.message) ? 'Coming soon.' : 'Not available right now.'; return; }
  box.classList.remove('muted');
  const per = Math.max(1, data.per || 1), sparks = data.sparks || 0;
  let h = `<div>Talk sparks left: <b>${sparks}</b> (about ${Math.floor(sparks / per)} castle chats). <span class="muted">Add sparks comes with the store.</span></div>`;
  h += (data.games || []).map(G => `<div style="margin:6px 0"><b>${esc(G.name || 'Hero')}</b>${G.tag ? ' <span class="muted">(' + esc(G.tag) + ')</span>' : ''}: today ${G.plan_used} of ${G.allow} chats from your plan, ${G.spark_used} from sparks. ` +
    `<button class="secondary" data-chatsg="${esc(G.id)}">${chatsOpen === G.id ? 'Hide' : 'What was said'}</button><div id="chatsOf${esc(G.id)}"></div></div>`).join('') || '<span class="muted">No games linked to your account yet.</span>';
  box.innerHTML = h;
  if (chatsOpen) showChatsOf(chatsOpen);
}
async function showChatsOf(g) {
  const el = $('chatsOf' + g); if (!el) return;
  const { data, error } = await sb.rpc('castle_chats_parent', { p_game: g });
  if (error) { el.textContent = 'Not available right now.'; return; }
  el.innerHTML = (data || []).length ? '<table><tr><th>When</th><th>Who</th><th>Question</th><th>Answer</th></tr>' + data.map(r => `<tr><td>${esc(new Date(r.at).toLocaleString())}</td><td>${esc(r.staff)}</td><td>${esc(CHAT_QUESTIONS_WEB[r.question] || '')}</td><td>${esc(r.answer)}</td></tr>`).join('') + '</table>'
    : '<div class="muted">No castle chats in the last 30 days.</div>';
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-chatsg]'); if (!b) return;
  chatsOpen = chatsOpen === b.dataset.chatsg ? '' : b.dataset.chatsg;
  loadChatsNow().catch(() => {});
});
// ---- end of castle chats for grown-ups ----
async function loadFamilyTrades() {
  const box = $('familyTrades');
  const { data, error } = await sb.rpc('parent_trades');
  if (error) { box.textContent = 'Trading is not set up in the database yet.'; return; }
  const world = (parentState && parentState.save && parentState.save.worldId) || '';
  let links = [];
  if (world) { const l = await sb.rpc('trade_links', { p_world: world }); links = l.data || []; }
  box.innerHTML = ((data || []).map(r => `<div>${new Date(r.at).toLocaleDateString()}: ${esc(r.kind === 'move' ? 'Moved' : r.kind === 'swap' ? 'Swapped' : r.kind === 'reversed' ? 'Reversed' : 'Sold or bought')} ${esc(r.item.replace(/^gear_/, '').replace(/_/g, ' '))}${r.n > 1 ? ' x' + r.n : ''}${r.gems ? ', ' + r.gems + ' gems' : ''} <span class="muted">${esc(r.seller_name)} to ${esc(r.buyer_name)}${r.world ? ', world ' + esc(r.world) : ''}</span></div>`).join('') || '<div class="muted">No trades yet.</div>') +
    (world ? `<div style="margin-top:8px"><b>Trade with other worlds</b><div class="muted">Your child's world is ${esc(world)}. Add up to 5 world codes of friends you know: their trading posts' shelves then show here too.</div>` +
      links.map(c => `<div class="row" style="justify-content:space-between"><span>${esc(c)}</span><button class="secondary" data-tlink="${esc(c)}">Remove</button></div>`).join('') +
      `<div class="row" style="gap:6px;margin-top:4px"><input id="tlCode" placeholder="World code" maxlength="8" style="max-width:140px"><button class="secondary" id="tlAdd">Add</button></div><div id="tlMsg" class="muted"></div></div>` : '');
  box.onclick = async e => {
    const t = e.target; let r = null;
    if (t.dataset.tlink) r = await sb.rpc('trade_link_world', { p_world: world, p_code: t.dataset.tlink, p_on: false });
    else if (t.id === 'tlAdd') { const c = $('tlCode').value.trim().toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(c)) { $('tlMsg').textContent = 'A world code is 4 to 8 letters or numbers.'; return; } r = await sb.rpc('trade_link_world', { p_world: world, p_code: c, p_on: true }); }
    else return;
    if (r.error) { $('tlMsg').textContent = r.error.message.includes('too_many') ? 'Five codes at most.' : 'Not done: ' + r.error.message; return; }
    loadFamilyTrades();
  };
}
// ---- Parent emails, owner's card (30 Nov 2026): the switch for all parent emails, a test, and how many went out ----
let peOn = true;
// ---- PIN reset (0.6.146, SPEC-061): the owner turns a reset code into an unlock code (database function pin_unlock_make,
// which checks the owner's account itself). Only made and used times are listed back, never a code.
async function loadPinResets() {
  const { data, error } = await sb.rpc('pin_resets_recent');
  $('pinResetList').innerHTML = error ? 'Not set up in the database yet (migration 0036).' : (data || []).length
    ? '<table><tr><th>Made</th><th>Used</th></tr>' + data.map(r => `<tr><td>${new Date(r.made_at).toLocaleString()}</td><td>${r.used_at ? new Date(r.used_at).toLocaleString() : 'Not yet'}</td></tr>`).join('') + '</table>'
    : 'No unlock codes made yet.';
}
document.addEventListener('click', async e => {
  if (e.target.id !== 'pinResetMake') return;
  const code = $('pinResetCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  $('pinResetOut').textContent = ''; $('pinResetMsg').textContent = '';
  if (!/^[A-Z0-9]{8}$/.test(code)) { $('pinResetMsg').textContent = 'A reset code has 8 letters and numbers.'; return; }
  // 0.6.156 (SPEC-079 part D): does the device that showed this code have a signed-in grown-up? One yes or no, nothing else
  const { data: linked } = await sb.rpc('pin_reset_linked', { p_reset: code });
  $('pinResetLinked').textContent = linked === 'yes' ? 'Device has a signed-in grown-up: Yes. Answer only an email sent from that grown-up\'s own sign-in address (check it on Sign-in help; each look-up is logged). Otherwise reply: "Sign in on the game, tap Email me a code, or use Reset a game\'s grown-up PIN in the parent portal."'
    : linked === 'no' ? 'Device has a signed-in grown-up: No. Reply with the unlock code below, and suggest signing in once as a grown-up.' : 'Device has a signed-in grown-up: not known (the game is older than 0.6.156). Reply with the unlock code below.';
  if (linked === 'yes' && !await askBox('This device has a signed-in grown-up. Did the email come from that grown-up\'s own sign-in address (checked on Sign-in help)?')) { $('pinResetMsg').textContent = 'Not made.'; return; }
  const { data, error } = await sb.rpc('pin_unlock_make', { p_reset: code });
  if (error || !data) { $('pinResetMsg').textContent = 'Not made: ' + (error ? error.message : 'only the owner\'s account can do this.'); return; }
  $('pinResetOut').textContent = data;
  $('pinResetMsg').textContent = 'Send this unlock code back to the grown-up who wrote. It works once.';
  $('pinResetCode').value = '';
  loadPinResets().catch(() => {});
});
async function loadParentEmails() {
  const [st, ct] = await Promise.all([sb.from('owner_text_settings').select('value').eq('key', 'parent_emails').maybeSingle(), sb.rpc('parent_email_counts', { p_days: 14 })]);
  if (st.error || !st.data) { $('peState').textContent = 'Not set up in the database yet (migration 0028).'; return; }
  peOn = st.data.value === 'on';
  $('peState').textContent = peOn ? 'Parent emails: ON' : 'Parent emails: PAUSED (nothing is sent)';
  $('peToggle').textContent = peOn ? 'Pause all parent emails' : 'Resume parent emails';
  const rows = ct.data || [];
  { const today = new Date().toISOString().slice(0, 10); todaySet('emails', { text: peOn ? 'On' : 'Paused', sub: rows.filter(r => String(r.day) === today).reduce((a, r) => a + Number(r.sent || 0), 0) + ' sent today', wait: !peOn }); }   // SPEC-154
  $('peCounts').textContent = rows.length ? 'Sent in the last 14 days: ' + rows.map(r => r.day + ' ' + r.kind + ' ' + r.sent).join(', ') : 'No parent emails sent in the last 14 days.';
}
document.addEventListener('click', async e => {
  if (e.target.id === 'peToggle') {
    if (peOn && !await askBox('Pause every parent email, for everyone, until you resume?')) return;
    const { error } = await sb.from('owner_text_settings').update({ value: peOn ? 'paused' : 'on', updated_at: new Date().toISOString() }).eq('key', 'parent_emails');
    $('peMsg').textContent = error ? 'Not saved: ' + error.message : (peOn ? 'Paused.' : 'Resumed.');
    loadParentEmails();
  } else if (e.target.id === 'peTest') {
    const { data: { session } } = await sb.auth.getSession();
    $('peMsg').textContent = 'Sending...';
    const r = await fetch(SUPABASE_URL + '/functions/v1/parent-email', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ action: 'test' }) });
    const d = await r.json().catch(() => ({}));
    $('peMsg').textContent = d.ok ? 'Sent to your sign-in address. Check your inbox (and spam).' : 'Not sent: ' + (d.problems ? d.problems.join('; ') : d.error || r.status);
  }
});
// ---- Activity, limits and reports (0.6.120, SPEC-052): for every signed-in grown-up, about their own child's game ----
// Everything comes from the grown-up's own cloud save (its gem ledger: 90 days kept) and their own rows in
// parent_settings and parent_requests (migration 0026). Nothing new is recorded about the child.
const SKY_TOPUPS_ON = false;   // ticket packs and gem top-ups (SPEC-073): off until the purchase flow (X2) exists and the parent purchase consent rules are decided; nothing is shown or sold until then
const PARENT_DEFAULTS = { day_limit: 0, month_limit: 0, ask_all: false, big_trade_on: true, big_trade_amount: 200, trading_on: true, email_reports: 'off', email_requests: false, email_limits: false, setup_seen: false, own_names: false, neutral_avatars: false, sky_on: true, sky_gems: true, dungeons_on: true, dungeon_max: 'bold', leaderboard_on: false };
const SPEND = new Set(['dyer', 'tailor', 'blacksmith', 'alchemist', 'castle', 'merchant', 'trade']);
const PART_WORDS = { quiz: 'Quiz friend', monster: 'Monster', mining: 'Found while digging', pickup: 'Picked up', selling: 'Sold to a merchant', mission: 'Mission', adventure: 'First adventure', share_reward: 'Thank you for sharing',
  supporter_chest: 'Supporter chest', store_grant: 'Gift', merchant: 'Merchant', tailor: 'Tailor', dyer: 'Dyer', blacksmith: 'Blacksmith', alchemist: 'Alchemist', castle: 'Castle restoration', trade: 'Trade', sky: 'Sky harbour', workshop: "Ottie's workshop", sky_chest: 'Sky challenge chest', sky_chore: 'Airship chore', sky_parcel: 'Parcel delivered', start: 'Gems the game had already', earlier: 'Earlier changes', admin_fix: 'Fixed by the game' };
const tday = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const reasonWords = r => { const [p, id] = String(r).split(':'); return (PART_WORDS[p] || p) + (id ? ': ' + id.replace(/^(dye_)/, '').replace(/_/g, ' ') : ''); };
let parentState = null, actPeriod = 'day', actFilter = 'all', actShown = 4;   // 0.6.148: the newest lines first (the owner's portal_lines), Show more for the rest
function actSince(period, now = Date.now()) {
  const d = tday(now);
  if (period === 'day') return e => tday(e[0]) === d;
  if (period === 'month') return e => tday(e[0]).slice(0, 7) === d.slice(0, 7);
  const days = new Set(); for (let i = 0; i < 7; i++) { const x = tday(now - i * 86400e3); days.add(x); if (new Date(x + 'T12:00:00').getDay() === 1) break; }   // since Monday
  return e => days.has(tday(e[0]));
}
function actSummary(log, period, now = Date.now()) {
  const inP = actSince(period, now), list = log.filter(inP), part = e => String(e[2]).split(':')[0];
  const earned = list.filter(e => e[1] > 0 && !['start', 'earlier', 'admin_fix'].includes(part(e)) && part(e) !== 'trade').reduce((a, e) => a + e[1], 0);
  const spent = list.filter(e => e[1] < 0 && SPEND.has(part(e)) && part(e) !== 'trade').reduce((a, e) => a - e[1], 0);
  const trades = list.filter(e => part(e) === 'trade').length;
  const top = {}; for (const e of list) if (e[1] < 0 && SPEND.has(part(e))) top[e[2]] = (top[e[2]] || 0) + 1;
  return { earned, spent, trades, top: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r]) => reasonWords(r)) };
}
// 0.6.160 (SPEC-083): days of gem history (180 for a Supporter family), and the note before extra saves are deleted
const histDays = P => P && P.sup && P.sup.kind ? Math.max(90, Number(P.sup.history) || 180) : 90;
function supHoldNote(P) {
  const h = P && P.sup && !P.sup.kind && P.sup.hold_until && (P.sup.saved || []).length ? new Date(P.sup.hold_until) : null;
  if (!h) return '';
  const days = Math.ceil((h - Date.now()) / 864e5);
  return days <= 30 ? `<div class="card" style="border-color:#c0392b"><b>Extra cloud saves</b>: your ${P.sup.saved.length} extra saves will be deleted on ${h.toLocaleDateString()} (in ${days} days). Become a Supporter again in the Android app to keep them.</div>` : '';
}
async function loadActivity() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  const uid = session.user.id;
  const [cs, ps, rq, tags, sup, prof, plan] = await Promise.all([
    sb.from('cloud_saves').select('save,updated_at').eq('user_id', uid).maybeSingle(),
    sb.from('parent_settings').select('*').eq('user_id', uid).maybeSingle(),
    sb.from('parent_requests').select('id,kind,what,label,gems,status,created_at').order('id', { ascending: false }).limit(50),
    sb.rpc('hero_tags_for_parent'),   // each of this grown-up's games: name, user name, approved typed name (0.6.125)
    sb.rpc('supporter_mine'),   // 0.6.160 (SPEC-083): a Supporter family keeps 180 days of history; extra saves held after the end
    sb.rpc('signup_mine').then(r => r, () => ({ data: null })),   // SPEC-100: first name, mobile, news, the plan picked
    sb.rpc('plan_mine').then(r => r, () => ({ data: null })),   // SPEC-127: the Your plan card (migration 0063)
  ]).then(r => r);
  let save = null; try { save = cs.data ? JSON.parse(cs.data.save) : null; } catch (e) {}
  parentState = { uid, email: session.user.email || '', save, saveAt: cs.data && cs.data.updated_at ? Date.parse(cs.data.updated_at) : 0, settings: { ...PARENT_DEFAULTS, ...(ps.data || {}) }, ready: !ps.error, requests: rq.data || [], games: Array.isArray(tags && tags.data) ? tags.data : [], sup: sup && !sup.error ? sup.data : null , profile: prof && prof.data && prof.data.user_id ? prof.data : null , plan: plan && !plan.error ? plan.data : null };
  renderActivity();
}
// Dungeons (0.6.163, SPEC-090): runs, the deepest floor, time and puzzles by school subject for the last 90 days, from the
// cloud save's dungeon log (dg.log: one line per Toronto day). Counts only.
const DUN_SUBJECTS = { Number: 'Number', Algebra: 'Algebra', Spatial: 'Spatial sense', Data: 'Data', Money: 'Financial literacy', Logic: 'Logic', Words: 'Words', Timing: 'Timing', Team: 'Teamwork', Memory: 'Memory' };
function dunWebHtml(P) {
  const log = P.save && P.save.dg && Array.isArray(P.save.dg.log) ? P.save.dg.log : [], cut = Date.now() - 90 * 864e5, t = { runs: 0, deepest: 0, minutes: 0, subj: {} };
  for (const e of log) { if (!Array.isArray(e) || Date.parse(e[0] + 'T12:00:00Z') < cut) continue; t.runs += e[1] || 0; t.deepest = Math.max(t.deepest, e[2] || 0); t.minutes += e[3] || 0; for (const [k, v] of Object.entries(e[4] || {})) t.subj[k] = (t.subj[k] || 0) + v; }
  return `<div class="card" style="margin-top:10px" id="dunWeb"><b>Dungeons (last 90 days)</b><div class="muted">` + (t.runs ? `Runs: ${t.runs} · Deepest floor: ${t.deepest} · Time in dungeons: ${t.minutes} min<br>Puzzles solved: ${Object.entries(t.subj).map(([k, v]) => esc(DUN_SUBJECTS[k] || k) + ' ' + v).join(', ') || '0'}` : 'No dungeon runs yet.') + '</div></div>';
}
function renderActivity() {
  const P = parentState;
  if (!P) return;
  const log = P.save && P.save.gems && Array.isArray(P.save.gems.log) ? P.save.gems.log.filter(e => Array.isArray(e) && e[0] >= Date.now() - histDays(P) * 86400e3) : [];
  const waiting = P.requests.filter(r => r.status === 'waiting');
  let h = '';
  renderPortal();   // 0.6.148 (SPEC-067): Home, Limits and safety, Learning and Account are drawn from the same state
  if (!P.ready) h += '<div class="muted">Limits and requests are not set up in the database yet (migration 0026). The Activity below works already.</div>';
  // 0.6.125: a typed hero name waits like a purchase; the grown-up checks it is not the child's real name
  const reqWords = r => r.kind === 'chats'
    ? `${esc(gameOfChat(r))} would like more castle chats today. Say yes to add talk sparks (when the store is open), or not this time.`
    : r.kind === 'name'
    ? `${esc(gameOf(r))} would like to be called <b>${esc(r.label)}</b>. Check it is not your child's full real name; only friends in their shared worlds see it.`
    : `${esc(P.save && P.save.name ? P.save.name : 'Your child')} asks: buy ${esc(r.label)} (${r.gems} gems)`;
  const gameOfChat = r => { const g = (P.games || []).find(x => 'chats:' + x.id === r.what); return g ? g.name + (g.tag ? ' (' + g.tag + ')' : '') : 'Your child'; };
  const gameOf = r => { const g = (P.games || []).find(x => 'name:' + x.id === r.what); return g ? g.name + (g.tag ? ' (' + g.tag + ')' : '') : 'Your child'; };
  // Requests waiting are answered on Home (0.6.148); the set-up card is there too
  P.homeTop = (!P.ready ? '' : !P.settings.setup_seen ? setupCardHtml() : '') +
    (waiting.length ? '<div class="card" style="border-color:var(--accent)"><b>Requests waiting</b>' + waiting.map(r => `<div class="row" style="justify-content:space-between;margin-top:6px"><span>${reqWords(r)}</span><span class="row"><button data-req="${r.id}:yes">Yes</button><button class="secondary" data-req="${r.id}:no">Not this time</button></span></div>`).join('') + '</div>'
      : '<div class="muted">No requests waiting.</div>');
  renderPortal();   // SPEC-098: drawn again now that Home's requests are known (the first draw above came before them, so Waiting for you was missing on opening)
  if (!P.save) h += '<div class="muted">No game in the cloud yet. In the game, open the parent area, sign in and turn on cloud save: then your child\'s gems show here.</div>';
  else {
    const s = actSummary(log, actPeriod);
    h += `<div class="row" style="margin:6px 0">${[['day', 'Today'], ['week', 'This week'], ['month', 'This month']].map(([k, l]) => `<button class="${k === actPeriod ? '' : 'secondary'}" data-period="${k}">${l}</button>`).join('')}</div>` +
      `<div class="grid"><div class="stat"><b>${s.earned}</b><span>gems earned</span></div><div class="stat"><b>${s.spent}</b><span>spent at the Market</span></div><div class="stat"><b>${s.trades}</b><span>trades</span></div></div>` +
      `<div class="muted" style="margin-top:6px">Top things bought: ${s.top.length ? s.top.map(esc).join(', ') : 'none'}. Game: ${esc(P.save.name || '')}${P.save.worldId ? ', shared world ' + esc(P.save.worldId) : ', a world on its own'}. Trades are in the card below.</div>`;
    const part = e => String(e[2]).split(':')[0];
    const f = { all: () => true, earned: e => e[1] > 0, spent: e => e[1] < 0, trades: e => part(e) === 'trade' }[actFilter];
    let bal = log.reduce((a, e) => a + e[1], 0);
    const rows = []; for (const e of log.slice().reverse()) { if (f(e)) rows.push([e, bal]); bal -= e[1]; }
    h += `<div class="row" style="margin-top:10px"><b>Gem history (last ${histDays(P)} days)</b>${['all', 'earned', 'spent', 'trades'].map(k => `<button class="${k === actFilter ? '' : 'secondary'}" data-afilter="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>` +
      '<table><tr><th>When</th><th>What</th><th>Balance after</th></tr>' + rows.slice(0, actShown).map(([e, b]) => `<tr><td>${new Date(e[0]).toLocaleString()}</td><td>${e[1] > 0 ? '+' : ''}${e[1]} ${esc(reasonWords(e[2]))}</td><td>${b}</td></tr>`).join('') + '</table>' +
      (rows.length > actShown ? '<button class="secondary" data-amore="1">Show more</button>' : '') +
      `<div class="muted">This is the game last saved to the cloud (${new Date((P.save.at || Date.now())).toLocaleString()}).</div>`;
  }
  h += dunWebHtml(P);   // 0.6.163 (SPEC-090): dungeon counts from the cloud save, last 90 days
  $('activityBody').innerHTML = supHoldNote(P) + '<div id="tutorSoon"></div>' + h;   // SPEC-083: the note 30 days (and 7) before extra saves are deleted
  tutorSoonNote().then(x => { const el = $('tutorSoon'); if (el) el.innerHTML = x; });   // SPEC-138: the note before pack talks reach their use-by date
  if ($('emailBody')) $('emailBody').innerHTML = P.ready ? portalRows(['email_reports', 'email_requests'], P.settings) + '<div class="muted" style="margin-top:6px">Emails go only to your verified sign-in address' + (P.email ? ' (' + esc(P.email) + ')' : '') + ', from reports@send.dreneric.com. Every email has an unsubscribe link.</div>' : '';
}
const psSel = (k, list, cur, label, bare) => bare ? `<select data-ps="${k}" aria-label="${label}" style="padding:8px;min-width:140px">${list.map(([v, l]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${l}</option>`).join('')}</select>`
  : `<label class="muted">${label}<select data-ps="${k}" style="display:block;padding:8px;margin-top:4px">${list.map(([v, l]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
function limitsFields(S) {
  return `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">` +
    psSel('trading_on', [['true', 'On'], ['false', 'Off']], S.trading_on, 'Trading (comes with the Trading posts)') +
    psSel('big_trade_on', [['true', 'On'], ['false', 'Off']], S.big_trade_on, 'Ask me first for big trades') +
    psSel('big_trade_amount', [50, 100, 200, 500, 1000].map(n => [n, n + ' gems or more']), S.big_trade_amount, 'A big trade is') +
    psSel('day_limit', [[0, 'No limit'], ...[50, 100, 250, 500, 1000].map(n => [n, n + ' gems'])], S.day_limit, 'Gem spending limit per day') +
    psSel('month_limit', [[0, 'No limit'], ...[500, 1000, 2500, 5000].map(n => [n, n.toLocaleString('en-US') + ' gems'])], S.month_limit, 'Gem spending limit per month') +
    psSel('ask_all', [['false', 'Off'], ['true', 'On']], S.ask_all, 'Ask me for every purchase') +
    psSel('email_reports', [['off', 'Off'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']], S.email_reports, 'Email reports') +
    psSel('email_requests', [['false', 'Off'], ['true', 'On']], S.email_requests, 'Email me when a request is waiting') +
    psSel('email_limits', [['false', 'Off'], ['true', 'On']], S.email_limits, 'Email me when a limit is reached (coming later)') +
    psSel('own_names', [['false', 'Off'], ['true', 'On']], S.own_names, 'Let my child ask for a typed hero name (I approve each one)') + '</div>' +
    // Your child's hero (0.6.126, SPEC-060, migration 0030): Off to start; it never changes a hero the child already has
    '<div style="margin-top:10px"><b>Your child\'s hero</b></div>' +
    psSel('neutral_avatars', [['false', 'Off'], ['true', 'On']], S.neutral_avatars, 'Neutral avatars: also show avatars with a neutral body when your child makes or changes their hero.') +
    '<div class="muted">Turning it off later never changes a hero your child already has.</div>' +
    // Sky travel (0.6.140, SPEC-073, migration 0033): free controls. Ticket packs and gem top-ups come after the purchase flow (X2) and stay hidden until then (SKY_TOPUPS_ON)
    '<div style="margin-top:10px"><b>Sky travel</b></div><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">' +
    psSel('sky_on', [['true', 'On'], ['false', 'Off']], S.sky_on, 'Sky travel (the airships and sky harbours)') +
    psSel('sky_gems', [['true', 'On'], ['false', 'Off']], S.sky_gems, 'Buy sky tickets with gems (counts toward the gem limits)') + '</div>' +
    ((parentState && parentState.games || []).length ? '<div class="muted" style="margin-top:6px">Your games: ' + parentState.games.map(g => `${esc(g.name)}${g.tag ? ' <b>' + esc(g.tag) + '</b>' : ''}${g.own ? ' (friends see ' + esc(g.own) + ')' : ''}`).join(' · ') + '</div>' : '') +
    '<div class="muted" style="margin-top:6px">Emails go only to your verified sign-in address' + (parentState && parentState.email ? ' (' + esc(parentState.email) + ')' : '') + ', from reports@send.dreneric.com: reports at 6 pm (Toronto time), weekly on Sundays, monthly on the last day; request notes within 15 minutes. Every email has an unsubscribe link. Playing together and Power-ups stay in the game\'s parent area.</div>';
}
function limitsHtml() {
  return `<div class="card" style="margin-top:10px"><b>Limits</b><div class="muted">Earning gems is never limited. A yes to a request is for that request only. Changes reach the game within a minute while it is online.</div>${limitsFields(parentState.settings)}<div class="row" style="margin-top:8px"><button data-psave="1">Save</button><span id="psMsg" class="muted"></span></div></div>`;
}
function setupCardHtml() {
  return '<div class="card" style="border-color:var(--accent)"><b>Set up in one minute</b><div class="muted">Trading is On to start, and big trades wait for your yes. You can set daily and monthly gem limits, ask to approve every purchase, and choose report emails (Off until you choose). Pick what suits your family, then Done; Skip keeps the starting values. You can change everything later under Limits.</div>' +
    limitsFields(parentState.settings) + '<div class="row" style="margin-top:8px"><button data-psave="setup">Done</button><button class="secondary" data-pskip="1">Skip</button></div></div>';
}
async function saveParent(extra, readFields = true) {
  const P = parentState, row = { ...P.settings, ...extra, user_id: P.uid, changed_from: 'website', changed_device: portalDevice(), updated_at: new Date().toISOString() };
  if (readFields) for (const el of $('activityBody').querySelectorAll('[data-ps]')) { const k = el.dataset.ps, v = el.value; row[k] = v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? Number(v) : v; }
  let { data, error } = await sb.from('parent_settings').upsert(row).select('*');
  let late = false;   // 0.6.126: until migration 0030 is applied the database has no neutral_avatars; the other settings are still saved
  if (error && /neutral_avatars/.test(error.message || '')) { late = true; delete row.neutral_avatars; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }
  let skyLate = false;   // 0.6.140: until migration 0033 is applied the database has no sky_on or sky_gems; the rest is still saved
  if (error && /sky_on|sky_gems/.test(error.message || '')) { skyLate = true; delete row.sky_on; delete row.sky_gems; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }
  if (error && /friends_show|friends/.test(error.message || '')) { skyLate = true; delete row.friends; delete row.friends_show; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }   // SPEC-116: until migration 0054 is applied
  if (error && /join_worlds|join_open|share_world|open_worlds/.test(error.message || '')) { skyLate = true; for (const k of ['join_worlds', 'join_open', 'share_world', 'open_worlds']) delete row[k]; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }   // SPEC-113: until migration 0053 is applied
  if (error && /castle_chats|chat_spark_cap/.test(error.message || '')) { skyLate = true; delete row.castle_chats; delete row.chat_spark_cap; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }   // SPEC-110: until migration 0057 is applied
  if (error && /share_spots/.test(error.message || '')) { skyLate = true; delete row.share_spots; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }   // SPEC-133: until migration 0069 is applied
  if (error && /daytime_only/.test(error.message || '')) { skyLate = true; delete row.daytime_only; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }   // SPEC-156: until migration 0079 is applied
  if (error && /wanderers|companions/.test(error.message || '')) { skyLate = true; delete row.wanderers; delete row.companions; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }   // SPEC-140: until migration 0073 is applied
  if (error && /tutor_mins|tutor_voice/.test(error.message || '')) { skyLate = true; delete row.tutor_mins; delete row.tutor_voice; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }   // SPEC-137: until migration 0072 is applied
  if (error && /mirelo_live/.test(error.message || '')) { skyLate = true; delete row.mirelo_live; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }   // SPEC-027: until migration 0064 is applied
  if (error && /dungeons_on|dungeon_max|leaderboard_on/.test(error.message || '')) { skyLate = true; delete row.dungeons_on; delete row.dungeon_max; delete row.leaderboard_on; ({ data, error } = await sb.from('parent_settings').upsert(row).select('*')); }   // 0.6.163: until migration 0045 is applied
  if (error || !data || !data.length) { const m = $('psMsg'); if (m) m.textContent = 'Not saved: ' + (error ? error.message : 'please sign in again.'); return; }
  const wasOn = P.settings.own_names;
  P.settings = { ...PARENT_DEFAULTS, ...data[0] };
  if (wasOn && !P.settings.own_names) { try { await sb.rpc('hero_names_off_for_parent'); } catch (e) {} }
  renderActivity();
  const m = $('psMsg'); if (m) m.textContent = late || skyLate ? 'Saved, except ' + [late ? 'Neutral avatars' : '', skyLate ? 'Sky travel' : ''].filter(Boolean).join(' and ') + ': the database is not ready for it yet.' : 'Saved.';
}
$('activityBody').addEventListener('click', async e => {
  const t = e.target;
  if (t.dataset.period) { actPeriod = t.dataset.period; return renderActivity(); }
  if (t.dataset.afilter) { actFilter = t.dataset.afilter; actShown = PORTAL_CFG.lines; return renderActivity(); }
  if (t.dataset.amore) { actShown += Math.max(PORTAL_CFG.lines, 20); return renderActivity(); }
  if (t.dataset.psave) return saveParent(t.dataset.psave === 'setup' ? { setup_seen: true } : {});
  if (t.dataset.pskip) return saveParent({ setup_seen: true }, false);   // Skip keeps the starting values
  if (t.dataset.req) {
    const [id, ans] = t.dataset.req.split(':');
    const { error } = await sb.from('parent_requests').update({ status: ans }).eq('id', Number(id)).eq('status', 'waiting');
    if (error) askBox('Not saved: ' + error.message, 'OK', null);
    return loadActivity();
  }
});
// ---- The parent portal in five parts (0.6.148, SPEC-067) ----
// One list of parts and rows, www/data/portal.json, also read by the game's For grown-ups panel, so a control has the same
// name, line and place in both. Owner admin is a sixth part for the owner's account only; every owner card's data is
// checked by the database itself (owner rules on its tables and functions), the tab only hides the frames.
// A change here is written to parent_settings with where it came from; the database lists it in parent_changes (Undo).
let PORTAL = null, portalPart = 'home', portalIsOwner = false, histShown = 0, histRows = [];
const PORTAL_CFG = { lines: 4, days: 90, buyLive: 0, webPay: 0, payDefault: 20, badges: [1, 5, 25, 100, 500], oldDays: 7 };   // the owner's portal_lines and portal_days (market_settings), read at start; SPEC-098: buy_live, the quiz badge steps, glance_old_days
// SPEC-133 (migration 0069): Share waymarks and travel invites with friends starts On (Friends itself starts Off for a child under 13)
const PORTAL_DEFAULTS = { play_mode: 'same', play_bedtime: 0, play_scope: 'all', together: 'on', dragons: 'on', calm: false, power_ups: true, join_worlds: 'on', join_open: 'off', share_world: 'on', open_worlds: 'off', friends: 'off', friends_show: 'choose' };   // CF-022: Open worlds, the Dreneric worlds and Friends start Off until a grown-up chooses (13 or older: the game's age screen)   // the game's own starting values, until a grown-up chooses here
PORTAL_DEFAULTS.share_spots = 'on';
PORTAL_DEFAULTS.daytime_only = 'off';   // SPEC-156 (migration 0079): off to start, free on every plan
PORTAL_DEFAULTS.wanderers = 'on'; PORTAL_DEFAULTS.companions = 'on';   // SPEC-140 (migration 0073): On to start, free on every plan
PORTAL_DEFAULTS.tutor_mins = 20;   // SPEC-137: 20 minutes at Mirelo's study desk to start
const portalDevice = () => { const m = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent); return !m ? 'computer' : Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'phone'; };
// parent_portal records: which part was opened, a part that did not load or a change that did not save; the part's name,
// web, and the kind of device. Nothing about the child or the account.
function portalRec(what, part) {
  try { sb.from('game_events').insert({ kind: 'parent_portal', version: 'web', detail: `${what} ${part} web ${portalDevice()}` }).then(() => {}, () => {}); } catch (e) {}
}
const portalRow = id => (PORTAL && PORTAL.rows.find(r => r.id === id)) || null;
const portalHere = r => !r.where || r.where.includes('web');
// Is going from a to b less safe? (Undo of a change that made things safer asks again; SPEC-068 uses it too)
function portalLessSafe(row, a, b) {
  if (!row || !row.safe) return false;
  if (row.safe === 'limit') { const n = x => Number(x) === 0 ? Infinity : Number(x); return n(b) > n(a); }
  if (row.safe === 'limits') { const arr = x => { if (typeof x === 'string') { try { x = JSON.parse(x); } catch (e) { x = null; } } return x; }; return playMinsLessSafeWeb(arr(a), arr(b)); }   // play time (SPEC-092)
  const i = v => row.safe.findIndex(x => String(x) === String(v));
  return i(b) > i(a) && i(a) >= 0;
}
const onOff = [['true', 'On'], ['false', 'Off']], offOn = [['false', 'Off'], ['true', 'On']];
// ---- Play time on the website (0.6.262, SPEC-092) ----
const PLAY_DAYS_WEB = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const playClockWeb = m => { const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0'); return (h % 12 || 12) + ':' + mm + (h < 12 ? ' am' : ' pm'); };
const playMinsWeb = S => Array.isArray(S.play_mins) && S.play_mins.length === 7 ? S.play_mins.map(Number) : [0, 0, 0, 0, 0, 0, 0];
const playMinWordsWeb = m => m === 0 ? 'No limit' : m < 60 ? m + ' minutes' : Math.floor(m / 60) + (m >= 120 ? ' hours' : ' hour') + (m % 60 ? ' ' + (m % 60) + ' minutes' : '');
const PLAY_CHOICES_WEB = [0, ...Array.from({ length: 144 }, (_, i) => (i + 1) * 5)];
function playCtlWeb(S) {
  const mode = ['same', 'weekend', 'days'].includes(S.play_mode) ? S.play_mode : 'same', mins = playMinsWeb(S);
  const groups = mode === 'same' ? [['0,1,2,3,4,5,6', 'Every day', 1]] : mode === 'weekend' ? [['1,2,3,4,5', 'Monday to Friday', 1], ['0,6', 'Saturday and Sunday', 6]] : PLAY_DAYS_WEB.map((d, i) => [String(i), d, i]);
  return `<div><select data-ps="play_mode" aria-label="Play time days" style="padding:8px;min-width:140px">${[['same', 'Every day the same'], ['weekend', 'Weekdays and weekends'], ['days', 'Each day of the week']].map(([v, l]) => `<option value="${v}"${v === mode ? ' selected' : ''}>${l}</option>`).join('')}</select>` +
    groups.map(([days, label, d]) => `<div class="row" style="margin-top:4px"><span style="min-width:150px">${label}</span><select data-ps="play_mins" data-pdays="${days}" aria-label="${label}: minutes a day" style="padding:8px">${PLAY_CHOICES_WEB.map(m => `<option value="${m}"${m === mins[d] ? ' selected' : ''}>${playMinWordsWeb(m)}</option>`).join('')}</select></div>`).join('') + '</div>';
}
function playMinsLessSafeWeb(a, b) { const n = x => Number(x) === 0 ? Infinity : Number(x), A = Array.isArray(a) ? a : [0, 0, 0, 0, 0, 0, 0], B = Array.isArray(b) ? b : [0, 0, 0, 0, 0, 0, 0]; return B.some((m, i) => n(m) > n(A[i])); }
const playRecWeb = what => { try { sb.from('game_events').insert({ kind: 'play_time_set', version: 'web', detail: what }).then(() => {}, () => {}); } catch (e) {} };
// Activity: minutes played each day for each linked game (play_days_parent: 90 days, counts only)
async function loadPlayDays() {
  const box = $('playBody'); if (!box) return;
  const { data, error } = await sb.rpc('play_days_parent');
  if (error || !data) { box.textContent = error && /play_days_parent/.test(error.message) ? 'Coming soon.' : 'Not available right now.'; return; }
  const games = data.filter(G => (G.days || []).length);
  box.innerHTML = games.length ? games.map(G => `<div style="margin:8px 0"><b>${esc(G.name || 'Hero')}</b>${G.tag ? ' <span class="muted">(' + esc(G.tag) + ')</span>' : ''}` +
    `<table><tr><th>Day</th><th>Minutes played</th><th>Time added</th><th>Time ran out</th></tr>${G.days.slice(0, 31).map(d => `<tr><td>${esc(d.day)}</td><td>${d.mins}</td><td>${d.added ? d.added * 15 + ' minutes' : ''}</td><td>${d.ups ? 'Yes' : ''}</td></tr>`).join('')}</table></div>`).join('')
    : '<div class="muted">Nothing yet. Minutes played show here once Play time is on (Limits and safety) and your child has played.</div>';
}
// ---- end of play time on the website ----
// Each row's control on the website: one select (no typing); the same keys as the game's controls
const WEB_CTL = {
  together: S => psSel('together', [['on', 'On'], ['off', 'Off']], S.together ?? PORTAL_DEFAULTS.together, 'Playing together', true),
  // SPEC-113 (EPIC-12, migration 0053): the server keeps these rules for every game of this grown-up
  join_worlds: S => psSel('join_worlds', [['on', 'On'], ['off', 'Off']], S.join_worlds ?? PORTAL_DEFAULTS.join_worlds, 'Join other worlds', true),
  join_open: S => psSel('join_open', [['on', 'On'], ['off', 'Off']], S.join_open ?? PORTAL_DEFAULTS.join_open, 'Join Open and Dreneric worlds', true),
  share_world: S => psSel('share_world', [['on', 'On'], ['off', 'Off']], S.share_world ?? PORTAL_DEFAULTS.share_world, "Share my child's world", true),
  worlds_now: () => { setTimeout(() => loadWorldsNow().catch(() => { const b = $('worldsNow'); if (b) b.textContent = 'Not available right now.'; }), 0); return '<div id="worldsNow" class="muted">Loading...</div>'; },
  open_worlds: S => psSel('open_worlds', [['on', 'On'], ['off', 'Off']], S.open_worlds ?? PORTAL_DEFAULTS.open_worlds, 'Let my child make an Open world', true),
  // SPEC-116 (EPIC-12, migration 0054): Friends, and every friend with Remove and Block
  friends: S => psSel('friends', [['on', 'On'], ['off', 'Off']], S.friends ?? PORTAL_DEFAULTS.friends, 'Friends', true),
  friends_show: S => psSel('friends_show', [['choose', 'Let my child choose'], ['off', 'Always offline'], ['on', 'Always online']], S.friends_show ?? PORTAL_DEFAULTS.friends_show, 'Show as online or offline', true),
  share_spots: S => psSel('share_spots', [['on', 'On'], ['off', 'Off']], S.share_spots ?? PORTAL_DEFAULTS.share_spots, 'Share waymarks and travel invites with friends', true),   // SPEC-133 (migration 0069)
  wanderers: S => psSel('wanderers', [['on', 'On'], ['off', 'Off']], S.wanderers ?? PORTAL_DEFAULTS.wanderers, 'Wanderers', true),   // SPEC-140 (migration 0073)
  companions: S => psSel('companions', [['on', 'On'], ['off', 'Off']], S.companions ?? PORTAL_DEFAULTS.companions, 'Companions', true),
  extra_waymarks: () => { setTimeout(() => wmPackRender().catch(() => { const b = $('wmPackBox'); if (b) b.textContent = 'Not available right now.'; }), 0); return '<div id="wmPackBox" class="muted">Loading...</div>'; },   // SPEC-133: only while on sale (wmPackShown)
  friends_list: () => { setTimeout(() => loadFriendsNow().catch(() => { const b = $('friendsNow'); if (b) b.textContent = 'Not available right now.'; }), 0); return '<div id="friendsNow" class="muted">Loading...</div>'; },
  trading: S => psSel('trading_on', onOff, S.trading_on, 'Trading', true),
  big_trade: S => psSel('big_trade_on', onOff, S.big_trade_on, 'Ask me for big trades', true),
  big_trade_amount: S => psSel('big_trade_amount', [50, 100, 200, 500, 1000].map(n => [n, n + ' gems or more']), S.big_trade_amount, 'A big trade is', true),
  typed_names: S => psSel('own_names', offOn, S.own_names, 'Typed hero names', true),
  day_limit: S => psSel('day_limit', [[0, 'No limit'], ...[50, 100, 250, 500, 1000].map(n => [n, n + ' gems'])], S.day_limit, 'Daily gem limit', true),
  month_limit: S => psSel('month_limit', [[0, 'No limit'], ...[500, 1000, 2500, 5000].map(n => [n, n.toLocaleString('en-US') + ' gems'])], S.month_limit, 'Monthly gem limit', true),
  ask_all: S => psSel('ask_all', offOn, S.ask_all, 'Ask me for every purchase', true),
  power_ups: S => psSel('power_ups', onOff, S.power_ups ?? PORTAL_DEFAULTS.power_ups, 'Power-ups', true),
  sky_gems: S => psSel('sky_gems', onOff, S.sky_gems, 'Buy sky tickets with gems', true),
  dragons: S => psSel('dragons', [['on', 'On'], ['high', 'Stay high'], ['off', 'Off']], S.dragons ?? PORTAL_DEFAULTS.dragons, 'Dragons', true),
  calm: S => psSel('calm', offOn, S.calm ?? PORTAL_DEFAULTS.calm, 'Calm motion', true),
  neutral_avatars: S => psSel('neutral_avatars', offOn, S.neutral_avatars, 'Neutral avatars', true),
  sky_on: S => psSel('sky_on', onOff, S.sky_on, 'Sky travel', true),
  dungeon_max: S => psSel('dungeon_max', [['gentle', 'Gentle (about 6+)'], ['bold', 'Bold (about 10+)'], ['daring', 'Daring (about 16+)']], S.dungeon_max || 'bold', 'How intense can dungeons be?', true),   // 0.6.163 (SPEC-090)
  dungeons_on: S => psSel('dungeons_on', onOff, S.dungeons_on !== false, 'Dungeons', true),
  leaderboard_on: S => psSel('leaderboard_on', offOn, S.leaderboard_on === true, 'Leaderboards', true),   // 0.6.166 (SPEC-089, migration 0046)
  // 0.6.257 (SPEC-110, migration 0057): castle chats, off until a grown-up turns them on; the cap of extra chats from sparks; what was said
  castle_chats: S => psSel('castle_chats', [['off', 'Off'], ['on', 'On']], S.castle_chats || 'off', 'Castle chats', true),
  chat_spark_cap: S => psSel('chat_spark_cap', [0, 5, 10, 20, 40].map(n => [n, n === 0 ? 'None' : n + ' a day']), S.chat_spark_cap ?? 10, 'Extra chats a day from sparks, at most', true),
  // SPEC-027 (migration 0064): Teacher Mirelo's live talks, off until a grown-up turns them on
  mirelo_live: S => psSel('mirelo_live', [['off', 'Off'], ['on', 'On']], S.mirelo_live || 'off', 'Tutoring with Mirelo', true),
  tutor_talks: () => { setTimeout(() => tutorTalksRender().catch(() => { const b = $('tutorTalksBox'); if (b) b.textContent = 'Not available right now.'; }), 0); return '<div id="tutorTalksBox" class="muted">Loading...</div>'; },   // SPEC-138
  tutor_subjects: () => '<button class="secondary" data-part="learning" data-tutorsubj="1">What to teach</button>',   // SPEC-137: the subjects come from What to teach
  tutor_mins: S => psSel('tutor_mins', [[10, '10 minutes'], [15, '15 minutes'], [20, '20 minutes'], [30, '30 minutes'], [45, '45 minutes'], [60, '60 minutes'], [0, 'No limit']], S.tutor_mins ?? 20, 'Study time a day', true),
  tutor_voice: S => tutorVoiceHtml(S.tutor_voice),
  tutor_history: () => { setTimeout(() => tutorHistLoad().catch(() => { const b = $('tutorHist'); if (b) b.textContent = 'Not available right now.'; }), 0); return '<div id="tutorHist" class="muted">Loading...</div>'; },
  chat_history: () => { setTimeout(() => loadChatsNow().catch(() => { const b = $('chatsNow'); if (b) b.textContent = 'Not available right now.'; }), 0); return '<div id="chatsNow" class="muted">Loading...</div>'; },
  // 0.6.262 (SPEC-092): play time, off to start. Minutes: one select a day group (5-minute steps up to 12 hours, or No limit),
  // for every day, weekdays and weekends, or each day; bedtime 6:00 to 10:00 pm or Off; all devices or each device
  play_mins: S => playCtlWeb(S),
  play_bedtime: S => psSel('play_bedtime', [[0, 'Off'], ...Array.from({ length: 17 }, (_, i) => 1080 + i * 15).map(m => [m, playClockWeb(m)])], S.play_bedtime || 0, 'Bedtime', true),
  play_scope: S => psSel('play_scope', [['all', 'All devices'], ['each', 'Each device']], S.play_scope || 'all', 'Count play time on', true),
  daytime_only: S => psSel('daytime_only', [['off', 'Off'], ['on', 'On']], S.daytime_only || 'off', 'Daytime only', true),   // SPEC-156 (migration 0079): off to start, free on every plan
  email_reports: S => psSel('email_reports', [['off', 'Off'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']], S.email_reports, 'Email me a report', true),
  email_requests: S => psSel('email_requests', offOn, S.email_requests, 'Email me when a request is waiting', true),
  money_budget: () => moneyCtl(), money_fewer: () => moneyFewerCtl(),   // 0.6.156 (SPEC-079)
};
function portalRows(ids, S) {
  return '<div class="prows">' + ids.map(portalRow).filter(r => r && portalHere(r) && WEB_CTL[r.id] && (r.id !== 'extra_waymarks' || wmPackShown)).map(r =>
    `<div class="prow" data-row="${r.id}"><div><b>${esc(r.name)}</b><div class="muted">${esc(r.line)}</div></div>${WEB_CTL[r.id](S)}</div>`).join('') + '</div>';
}
// ---- Tutoring talks and the Tutoring pack (SPEC-138, EPIC-18) ----
// The grown-up's Tutoring talks line: today's plan talks used and left, the pack talks left and each pack's use-by date
// (tutor_mine), and Buy a tutoring pack (product tutoring_pack_100) with the website's card payment: the same pay step as
// the plans (a new sign-in and the limit for real money). The pack shows only while it is on sale: the owner's buy_live,
// web_pay and prod_tutoring_pack_100_on, and a price for this country. In the Android app the pack is in For grown-ups,
// Account, Support the game (Google Play). Tutoring talks are their own balance, apart from Castle chats' talk sparks.
const TUTOR_PACK_WEB = { id: 'tutoring', product: 'tutoring_pack_100', name: 'Tutoring pack, 100 talks', per: 'once' };
const TUTOR_PACK_LINE = '100 tutoring talks with Mirelo, for all the children on your account. One-time purchase. Does not renew. Use the talks within 12 months. Talks from your plan are used first each day, then the pack. Tutoring must be turned on in Limits and safety for talks to be used.';
let tutorPackShown = false, tutorPackChecked = 0;
async function tutorPackCheck() {
  if (Date.now() - tutorPackChecked < 60000) return tutorPackShown;
  tutorPackChecked = Date.now();
  let on = false;
  try { const { data } = await sb.from('market_settings').select('key,value').eq('key', 'prod_tutoring_pack_100_on'); on = !!(data && data[0] && Number(data[0].value) === 1); } catch (e) {}
  tutorPackShown = on && !FROM_APP && await payWebOn() && !!(await funnelPrice('tutoring_pack_100', funnelCountry || (parentState && parentState.profile && parentState.profile.country) || funnelGuessCountry()));
  return tutorPackShown;
}
let tutorMineAt = 0, tutorMineVal = null;   // tutor_mine, read at most once a minute (Activity and Limits both show it)
async function tutorMine(force) {
  if (!force && tutorMineVal && Date.now() - tutorMineAt < 60000) return tutorMineVal;
  const r = await sb.rpc('tutor_mine');
  if (!r.error) { tutorMineVal = r; tutorMineAt = Date.now(); }
  return r;
}
const tutorDate = d => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
function tutorTalksHtml(T, packOn) {
  if (!T) return '<span class="muted">Not available right now.</span>';
  const lines = [];
  lines.push(T.plan_day > 0 ? `Today from your plan: <b>${T.plan_used}</b> used, <b>${T.plan_left}</b> left (of ${T.plan_day} a day).` : 'Your plan has no tutoring talks a day (Free: Mirelo teaches with his built-in lessons).');
  lines.push(`Pack talks left: <b>${Number(T.pack_left) || 0}</b>.`);
  for (const l of T.lots || []) lines.push(`${Number(l.left)} of ${Number(l.talks)} talks${l.use_by ? `, use by ${esc(tutorDate(l.use_by))}` : ''}${l.soon ? ' <b style="color:#c0392b">(soon)</b>' : ''}.`);
  if (!T.live) lines.push('<span class="muted">Tutoring with Mirelo is off, so no talks are used.</span>');
  return lines.map(x => `<div>${x}</div>`).join('') + (packOn ? `<div style="margin-top:6px"><b>${esc(TUTOR_PACK_WEB.name)}</b><div class="muted">${esc(TUTOR_PACK_LINE)}</div><button data-tutorpack="buy">Buy a tutoring pack</button></div>` : '');
}
async function tutorTalksRender() {
  const box = $('tutorTalksBox'); if (!box) return;
  const [{ data, error }, packOn] = await Promise.all([tutorMine(), tutorPackCheck()]);
  box.classList.remove('muted');
  box.innerHTML = error ? 'Not available right now.' : tutorTalksHtml(data, packOn);
}
// Activity: a note 30 days (the owner's tutor_note_days) before a pack's talks reach their use-by date (as Supporter saves)
async function tutorSoonNote() {
  try {
    const { data } = await tutorMine();
    const soon = ((data && data.lots) || []).filter(l => l.soon && l.use_by);
    return soon.map(l => `<div class="card" style="border-color:#c0392b"><b>Tutoring pack</b>: ${Number(l.left)} talks left, to use by ${esc(tutorDate(l.use_by))}. Talks not used by then end, and are not refunded.</div>`).join('');
  } catch (e) { return ''; }
}
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('[data-tutorpack]'); if (!b) return;
  const box = $('tutorTalksBox'); if (!box) return;
  box.innerHTML = '<div class="card" id="payBox"></div>';
  await payRender($('payBox'), TUTOR_PACK_WEB, 'support');
});
// ---- end of tutoring talks ----
// ---- Mirelo's study desk for grown-ups (SPEC-137, EPIC-18) ----
// Answer by voice is turned on in the Android app only (For grown-ups, behind the PIN, where the microphone is asked for);
// here each device is listed by kind and date, and can be turned Off (tutor_voice_set, p_from 'website').
// What was said with Mirelo: every live talk of the last 30 days (tutor_parent), the week's summary, and Delete.
const TUTOR_SUBJ_WEB = { math: 'Maths', words: 'English words', fr: 'French' };
const TUTOR_ANSWER_MEANS = ['right', 'wrong', 'shown', 'step'];   // what the game sends for an answer button (a step right is right)
// Which button was chosen: an answer is the pick-th answer button, any other button is found by its meaning
const tutorChosen = u => { const c = u.chose, B = u.buttons || []; if (!c) return -1;
  if (c.pick != null) { let k = -1; return B.findIndex(b => b && b.mean === 'answer' && ++k === c.pick); }
  return B.findIndex(b => b && b.mean === c.mean); };
function tutorVoiceHtml(V) {
  const devs = Object.entries(V && typeof V === 'object' ? V : {}).filter(([, d]) => d && d.on);
  if (!devs.length) return '<span class="muted">Off on every device.</span>';
  return '<div>' + devs.map(([id, d], i) => `<div class="row" style="gap:6px">Android device ${i + 1}${d.at ? ', on since ' + esc(new Date(d.at).toLocaleDateString()) : ''} <button class="secondary" data-tvoff="${esc(id)}">Turn off</button></div>`).join('') + '</div>';
}
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('[data-tvoff]'); if (!b) return;
  b.disabled = true;
  const { data, error } = await sb.rpc('tutor_voice_set', { p_device: b.dataset.tvoff, p_on: false, p_from: 'website' });
  if (error || !data) { b.disabled = false; b.insertAdjacentHTML('afterend', '<span class="err"> Not saved. Please try again.</span>'); return; }
  const V = { ...(parentState.settings.tutor_voice || {}) }; if (V[b.dataset.tvoff]) V[b.dataset.tvoff] = { ...V[b.dataset.tvoff], on: false };
  parentState.settings.tutor_voice = V; renderActivity();
});
let tutorHistOpen = '';
// The week's summary from the talks themselves: talks, minutes at the desk and, per subject, answers right of answers tried
function tutorWeek(T) {
  const since = Date.now() - 7 * 864e5, talks = (T.talks || []).filter(t => new Date(t.at).getTime() >= since);
  const mins = (T.days || []).reduce((n, d) => n + (Number(d.mins) || 0), 0), per = {};
  for (const t of talks) {
    const P = per[t.subject] || (per[t.subject] = { talks: 0, right: 0, tries: 0 });
    P.talks++;
    for (const u of t.turns || []) if (u.chose && TUTOR_ANSWER_MEANS.includes(u.chose.mean)) { P.tries++; if (u.chose.mean === 'right' || u.chose.mean === 'step') P.right++; }
  }
  const parts = Object.entries(per).map(([k, P]) => `${esc(TUTOR_SUBJ_WEB[k] || k)}: ${P.talks} talk${P.talks === 1 ? '' : 's'}${P.tries ? `, ${P.right} of ${P.tries} answers right` : ''}`);
  return `<div><b>This week:</b> ${talks.length} talk${talks.length === 1 ? '' : 's'}, ${mins} minute${mins === 1 ? '' : 's'} at the study desk.${parts.length ? ' ' + parts.join('; ') + '.' : ''}</div>`;
}
function tutorTalkHtml(t) {
  const turns = (t.turns || []).map(u => `<div style="margin:4px 0"><div><b>Mirelo:</b> ${esc(u.say || '')}</div>` +
    ((u.buttons || []).length ? `<div class="muted">Buttons: ${(u.buttons || []).map((x, i) => { const l = esc(x && typeof x === 'object' ? x.label : String(x || '')); return i === tutorChosen(u) ? '<b>' + l + '</b> (chosen)' : l; }).join(' · ')}</div>` : '') + '</div>').join('');
  return `<details style="margin:4px 0"><summary>${esc(new Date(t.at).toLocaleString())}: ${esc(TUTOR_SUBJ_WEB[t.subject] || t.subject || '')}${t.failed ? ' <span class="muted">(Mirelo lost his words once)</span>' : ''}</summary>${turns || '<div class="muted">No words kept for this talk.</div>'}</details>`;
}
async function tutorHistLoad() {
  const box = $('tutorHist'); if (!box) return;
  const games = (parentState && parentState.games) || [];
  box.classList.remove('muted');
  box.innerHTML = games.length ? games.map(G => `<div style="margin:6px 0"><b>${esc(G.name || 'Hero')}</b>${G.tag ? ' <span class="muted">(' + esc(G.tag) + ')</span>' : ''} ` +
    `<button class="secondary" data-tutorhist="${esc(G.id)}">${tutorHistOpen === G.id ? 'Hide' : 'What was said'}</button><div id="tutorHistOf${esc(G.id)}"></div></div>`).join('') : '<span class="muted">No games linked to your account yet.</span>';
  if (tutorHistOpen) tutorHistOf(tutorHistOpen);
}
async function tutorHistOf(g) {
  const el = $('tutorHistOf' + g); if (!el) return;
  const { data, error } = await sb.rpc('tutor_parent', { p_game: g });
  if (error || !data) { el.textContent = error && /tutor_parent/.test(error.message) ? 'Coming soon.' : 'Not available right now.'; return; }
  const talks = data.talks || [];
  el.innerHTML = tutorWeek(data) + (talks.length ? talks.map(tutorTalkHtml).join('') : '<div class="muted">No talks with Mirelo in the last 30 days.</div>') +
    (talks.length ? `<button class="secondary" data-tutordel="${esc(g)}" style="margin-top:6px">Delete all of this child's talks now</button>` : '');
}
document.addEventListener('click', async e => {
  if (e.target.closest && e.target.closest('[data-tutorsubj]')) return showPart('learning');
  const h = e.target.closest && e.target.closest('[data-tutorhist]');
  if (h) { tutorHistOpen = tutorHistOpen === h.dataset.tutorhist ? '' : h.dataset.tutorhist; return tutorHistLoad().catch(() => {}); }
  const d = e.target.closest && e.target.closest('[data-tutordel]'); if (!d) return;
  if (d.dataset.sure !== '1') { d.dataset.sure = '1'; d.textContent = 'Tap again to delete. This cannot be undone.'; return; }
  const { error } = await sb.rpc('tutor_parent_delete', { p_game: d.dataset.tutordel });
  if (error) { d.insertAdjacentHTML('afterend', '<span class="err"> Not deleted. Please try again.</span>'); return; }
  tutorHistOf(d.dataset.tutordel);
});
// ---- end of Mirelo's study desk for grown-ups ----
// ---- Extra waymarks (SPEC-133, EPIC-17) ----
// 5 more waymarks for one hero the grown-up picks (product waymarks_5), bought with the website's card payment (the same pay
// step: a new sign-in and the limit for real money). Shown only while it is on sale: the owner's wm_pack_live, buy_live and
// web_pay, and a price for this country (product_prices). Nothing about buying waymarks shows otherwise.
let wmPackShown = false, wmPackChecked = 0;
const WM_PACK_WEB = { id: 'waymarks', product: 'waymarks_5', name: '5 extra waymarks', per: 'once' };
async function wmPackCheck() {
  if (Date.now() - wmPackChecked < 60000) return wmPackShown;
  wmPackChecked = Date.now();
  let live = false;
  try { const { data } = await sb.from('market_settings').select('key,value').eq('key', 'wm_pack_live'); live = !!(data && data[0] && Number(data[0].value) === 1); } catch (e) {}
  const was = wmPackShown;
  wmPackShown = live && !FROM_APP && await payWebOn() && !!(await funnelPrice('waymarks_5', funnelCountry || (parentState && parentState.profile && parentState.profile.country) || funnelGuessCountry()));
  if (was !== wmPackShown && parentState) renderPortal();
  return wmPackShown;
}
async function wmPackRender(note = '') {
  const box = $('wmPackBox'); if (!box) return;
  if (!(await wmPackCheck())) { const r = box.closest('.prow'); if (r) r.remove(); return; }
  const { data, error } = await sb.rpc('wm_packs_for_parent');
  if (error) { box.textContent = 'Not available right now.'; return; }
  const games = data || [];
  box.classList.remove('muted');
  box.innerHTML = games.length ? `<label>For the hero <select id="wmPackHero">${games.map(g => `<option value="${esc(g.id)}">${esc(g.name)}${g.extra ? ' (' + Number(g.extra) + ' extra already)' : ''}</option>`).join('')}</select></label> <button data-wmpack="buy">Buy 5 extra waymarks</button>` +
    (note ? `<div class="muted">${esc(note)}</div>` : '') : '<span class="muted">No games linked to your account yet.</span>';
}
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('[data-wmpack]'); if (!b) return;
  const sel = $('wmPackHero'); if (!sel) return;
  const { data, error } = await sb.rpc('wm_pack_pick', { p_game: sel.value });
  if (error || data !== 'ok') return wmPackRender('That did not work. Please try again.');
  const box = $('wmPackBox'); box.innerHTML = '<div class="card" id="payBox"></div>';
  await payRender($('payBox'), WM_PACK_WEB, 'support');
});
// ---- end of extra waymarks ----
// SPEC-098: six parts on the website (Support only while offers are on, or for a family with Supporter); a picture and a
// short label on the phone's bottom bar, the full name on a computer and in each part's heading
const PART_PIC = { home: '&#127968;', activity: '&#128142;', limits: '&#128737;', learning: '&#128218;', account: '&#128100;', membership: '&#127915;', support: '&#128155;', owner: '&#128295;' };
const offersShown = () => PORTAL_CFG.buyLive === 1 || !!(parentState && parentState.sup && parentState.sup.kind);
const portalParts = () => (PORTAL ? PORTAL.parts : []).filter(p => (!p.where || p.where.includes('web')) && (p.when !== 'offers' || offersShown()));
function portalTabs() {
  const parts = portalParts().concat(portalIsOwner ? [{ id: 'owner', name: 'Owner admin', short: 'Owner' }] : []);
  const wait = parentState ? parentState.requests.filter(r => r.status === 'waiting').length : 0;
  $('portalTabs').innerHTML = parts.map(p => `<button class="${p.id === portalPart ? '' : 'secondary'}" data-part="${p.id}" aria-current="${p.id === portalPart}" aria-label="${esc(p.name)}"><span class="pic" aria-hidden="true">${PART_PIC[p.id] || ''}</span><span class="full">${esc(p.name)}</span><span class="short">${esc(p.short || p.name)}</span>${p.id === 'home' && wait ? ` <span class="pcount">${wait}</span>` : ''}</button>`).join('');
}
function showPart(id, rec = true) {
  let osec = null;   // SPEC-154: #owner/<section>
  if (/^owner\//.test(id)) { osec = id.slice(6); id = 'owner'; }
  if (id === 'owner' && !portalIsOwner) id = 'home';
  const toPurchases = id === 'purchases';   // 0.6.158 (SPEC-080): the game's Purchases and receipts row opens /parents#purchases
  if (toPurchases) id = 'activity';
  if (!portalParts().map(p => p.id).concat(['owner']).includes(id)) id = 'home';
  if (toPurchases) setTimeout(() => { const c = $('purchasesCard'); if (c) c.scrollIntoView(); }, 300);
  portalPart = id;
  for (const el of document.querySelectorAll('section.part')) el.classList.toggle('hide', el.dataset.part !== id);
  $('partHead').textContent = id === 'owner' ? 'Owner admin' : (portalParts().find(p => p.id === id) || { name: '' }).name;   // SPEC-098: the full name
  portalTabs();
  if (id === 'owner') osec = ownerSecShow(osec);
  try { history.replaceState(null, '', '/parents#' + (id === 'owner' ? 'owner/' + osec : id)); } catch (e) {}
  if (id === 'membership') { memberView = 'card'; if (parentState) renderMembership(parentState); }   // SPEC-127
  if (id === 'activity') loadPlayDays().catch(() => { const b = $('playBody'); if (b) b.textContent = 'Not available right now.'; });   // SPEC-092
  if (id === 'account') { loadHistory().catch(() => { $('historyBody').textContent = 'Not available right now.'; portalRec('fail', 'account'); }); renderSecurity().catch(() => portalRec('fail', 'account')); }
  if (rec) portalRec('open', id);
  try { if (window.dreSite && window.dreSite.portal) window.dreSite.portal(id); } catch (e) {}   // SPEC-149: fixed part names only
  scrollTo(0, 0);
}
// ---- The portal tour (0.6.209, SPEC-100 part H) ----
// On the real portal: each stop shows one part, lights its tab and the part itself, and one card (1 of 6) with Back, Next
// and Skip the tour. The words are in www/data/portal.json (tour). Started from step 7 (Start the tour) or Account (Take the
// tour again). The owner's tour_<part> rows (part "signup") switch a stop off. The tour never changes a setting.
// Records: parent_portal (tour, tour_done, tour_skip) with the stop's part.
let tourAt = -1, tourStops = [], tourFrom = 'signup';
async function tourStart(from) {
  if (!PORTAL || !PORTAL.tour) return;
  let off = {};
  try { const { data } = await sb.from('market_settings').select('key,value').in('key', PORTAL.tour.stops.map(x => 'tour_' + x.part)); for (const r of data || []) off[r.key.slice(5)] = Number(r.value) === 0; } catch (e) {}
  const here = portalParts().map(p => p.id);
  tourStops = PORTAL.tour.stops.filter(x => here.includes(x.part) && !off[x.part]);
  if (!tourStops.length) return;
  tourFrom = from || 'account'; tourAt = 0; tourShow();
}
function tourEnd(what) {
  if (tourAt < 0) return;
  portalRec(what, (tourStops[tourAt] || {}).part || 'home');
  tourAt = -1;
  for (const el of document.querySelectorAll('.tourdim, .tourcard')) el.remove();
  for (const el of document.querySelectorAll('.tourlit')) el.classList.remove('tourlit');
  document.body.classList.remove('touring');
}
function tourShow() {
  const st = tourStops[tourAt], n = tourStops.length, last = tourAt === n - 1;
  showPart(st.part, false);
  for (const el of document.querySelectorAll('.tourlit')) el.classList.remove('tourlit');
  document.body.classList.add('touring');
  const tab = document.querySelector(`#portalTabs [data-part="${st.part}"]`), sec = document.querySelector(`section.part[data-part="${st.part}"]`);
  if (tab) tab.classList.add('tourlit'); if (sec) sec.classList.add('tourlit');
  if (!document.querySelector('.tourdim')) document.body.insertAdjacentHTML('beforeend', '<div class="tourdim" aria-hidden="true"></div>');
  let card = document.querySelector('.tourcard');
  if (!card) { document.body.insertAdjacentHTML('beforeend', '<div class="tourcard" role="dialog" aria-modal="false" aria-labelledby="tourHead"></div>'); card = document.querySelector('.tourcard'); }
  card.innerHTML = `<div class="muted" id="tourHead">${esc(PORTAL.tour.title)}: ${tourAt + 1} of ${n}</div><p>${esc(st.line)}</p>` +
    (last ? `<p class="muted">${esc(PORTAL.tour.last)} <a href="/how-to-play.html" data-tour="out">How to play</a> · <a href="/help/" data-tour="out">Help centre</a></p>` : '') +
    `<div class="row"><button class="secondary" data-tour="skip">Skip the tour</button><span class="row">${tourAt ? '<button class="secondary" data-tour="back">Back</button>' : ''}<button data-tour="next">${last ? 'Finish' : 'Next'}</button></span></div>`;
  portalRec('tour', st.part);
  const nb = card.querySelector('[data-tour="next"]'); if (nb) nb.focus();
}
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('[data-tour], #tourAgain');
  if (!t) return;
  if (t.id === 'tourAgain') { e.preventDefault(); tourStart('account'); return; }
  const a = t.dataset.tour;
  if (a === 'out') { tourEnd('tour_done'); return; }   // the link opens as usual
  e.preventDefault();
  if (a === 'skip') tourEnd('tour_skip');
  else if (a === 'back' && tourAt > 0) { tourAt--; tourShow(); }
  else if (a === 'next') { if (tourAt === tourStops.length - 1) tourEnd('tour_done'); else { tourAt++; tourShow(); } }
});
document.addEventListener('keydown', e => { if (tourAt >= 0 && e.key === 'Escape') tourEnd('tour_skip'); });
// ---- end of the portal tour ----
function renderPortal() {
  const P = parentState;
  if (!P || !PORTAL) return;
  const S = P.settings;
  const log = P.save && P.save.gems && Array.isArray(P.save.gems.log) ? P.save.gems.log : [];
  const t = actSummary(log, 'day');
  $('homeBody').innerHTML = glanceCards(P) + (P.homeTop || '') +
    `<div class="card"><b>Today</b><div class="grid" style="margin-top:6px"><div class="stat"><b>${t.earned}</b><span>gems earned</span></div><div class="stat"><b>${t.spent}</b><span>gems spent</span></div></div>${P.save ? '' : '<div class="muted">No game in the cloud yet: turn on cloud save in the game, under For grown-ups, Account.</div>'}</div>` +
    (P.ready ? `<div class="card"><b>Used most</b>${portalRows(PORTAL.home, S)}<div id="homeMsg" class="muted"></div></div>` : '') +
    `<div class="card"><b>${esc(portalRow('protected').name)}</b><div class="muted">Signed in as ${esc(P.email || 'your account')}. ${esc(portalProtection())}</div></div>`;
  $('limitsBody').innerHTML = !P.ready ? '<div class="muted">Not set up in the database yet.</div>' :
    PORTAL.groups.limits.map(g => `<div class="card"><b>${esc(g.name)}</b>${portalRows(PORTAL.rows.filter(r => r.part === 'limits' && r.group === g.id).map(r => r.id), S)}</div>`).join('') +
    '<div class="muted">Earning gems is never limited. A yes to a request is for that request only. Changes reach the game the next time it is online. All of these are free.</div><div id="limitsMsg" class="muted"></div>' +
    ((P.games || []).length ? '<div class="muted" style="margin-top:6px">Your games: ' + P.games.map(g => `${esc(g.name)}${g.tag ? ' <b>' + esc(g.tag) + '</b>' : ''}${g.own ? ' (friends see ' + esc(g.own) + ')' : ''}`).join(' · ') + '</div>' : '');
  wmPackCheck().catch(() => {});   // SPEC-133: Extra waymarks shows only while on sale
  renderLearnPart();
  renderSupportPart(P);   // SPEC-098 / SPEC-100 part I
  renderMembership(P);   // SPEC-127
  renderDetails(P);   // SPEC-100: Your details (first name, mobile, news)
  kidsRender($('kidsBody'));   // SPEC-100 F: Your children (connect another)
  $('accountBody').innerHTML = `<div class="card"><b>${esc(portalRow('signin').name)}</b><div class="row" style="justify-content:space-between"><span class="muted">Signed in as ${esc(P.email || 'your account')}. ${esc(portalProtection())}</span><button class="secondary" data-portalout="1">Sign out</button></div><div id="securityBody" style="margin-top:8px"></div></div>` +
    langCardHtml(P) +
    `<div class="card"><b>${esc(portalRow('pin').name)}</b><div class="muted">Each device has its own PIN, chosen in the game: Settings, For grown-ups. It stays on that device. Forgot it? Tap Forgot the PIN? there.</div></div>` +
    `<div class="card" id="pinPortalCard"><b>${esc((portalRow('pin_reset') || { name: 'Reset a game\'s grown-up PIN' }).name)}</b><div class="muted">${esc((portalRow('pin_reset') || { line: '' }).line)}</div>` +
    `<div class="row" style="margin-top:8px"><input id="pinPortalCode" placeholder="Reset code" maxlength="12" autocomplete="off" style="max-width:180px;text-transform:uppercase;font-family:ui-monospace,monospace"><button id="pinPortalMake">Get an unlock code</button></div>` +
    `<div id="pinPortalOut" style="margin-top:8px;font-size:22px;font-weight:700;font-family:ui-monospace,monospace"></div><div id="pinPortalMsg" class="muted"></div></div>` +
    `<div class="card"><b>Purchases and refunds</b><div class="muted">Every real-money purchase, with its receipt, is in Activity, <a href="/parents#purchases">Purchases (real money)</a>. How refunds work: <a href="/help/refunds/">Help, Refunds</a>.</div></div>` +
    `<div class="card"><b>${esc(portalRow('delete').name)}</b><div class="row" style="justify-content:space-between"><span class="muted">${esc(portalRow('delete').line)}</span><a href="/delete-my-data.html">Delete my data</a></div></div>`;
  portalTabs();
}
// ---- Language (SPEC-119 part B, EPIC-13, migration 0070) ----
// The language of this portal and of our emails (parent_settings.portal_lang), and each connected child's game language
// (parent_settings.game_langs, keyed by the game's id, { lang, at }): the game uses it the next time it connects, unless the
// child changed it in the game after (the later change wins). Free on every plan. Nothing is typed; nothing about the child.
const LANG_WEB = [['en', 'English'], ['fr', 'Français'], ['es', 'Español']];
function langCardHtml(P) {
  const r = portalRow('language');
  if (!r || !P.ready) return '';
  const S = P.settings || {}, G = (S.game_langs && typeof S.game_langs === 'object') ? S.game_langs : {};
  const sel = (attr, list, cur, label) => `<select ${attr} aria-label="${esc(label)}" style="padding:8px;min-width:140px">${list.map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const kids = (P.games || []).map(g => `<div class="prow"><div><b>${esc(g.tag || g.name || 'Your child')}</b><div class="muted">Game language</div></div>` +
    sel(`data-glang="${esc(g.id)}"`, [['auto', 'Automatic'], ...LANG_WEB], (G[g.id] && G[g.id].lang) || 'auto', 'Game language') + '</div>').join('');
  return `<div class="card" id="langCard"><b>${esc(r.name)}</b><div class="muted">${esc(r.line)}</div><div class="prows">` +
    `<div class="prow"><div><b>Language of this portal and our emails</b></div>${sel('data-plang="1"', LANG_WEB, S.portal_lang || 'en', 'Language of this portal and our emails')}</div>` +
    (kids || '<div class="muted">Connect your child\'s game (Your children) to choose its language here.</div>') +
    '</div><div class="muted">Your child can still change the game language in the game\'s Settings.</div><div id="langMsg" class="muted"></div></div>';
}
document.addEventListener('change', async e => {
  const el = e.target;
  if (!el.dataset || !(el.dataset.plang || el.dataset.glang) || !el.closest('#langCard')) return;
  const P = parentState, v = el.value;
  if (el.dataset.plang) { if (await portalSet({ portal_lang: v }, 'account')) portalRec('portal_lang_' + v, 'account'); return; }
  const G = { ...((P.settings && P.settings.game_langs) || {}) };
  G[el.dataset.glang] = { lang: v, at: Date.now() };
  if (await portalSet({ game_langs: G }, 'account')) portalRec('game_lang_' + v, 'account');
});
// ---- end of language ----
// ---- Your child at a glance (SPEC-098) ----
// The first cards on Home: one per game connected to this grown-up, newest save first. Today that is the grown-up's one
// cloud save (SPEC-100 part F adds the others); every card is full until SPEC-100 part J. Numbers are read from the save
// the same way Learning and Activity read them (actSummary for the week), so they always match.
function glanceCards(P) {
  if (!PORTAL || !PORTAL.glance) return '';
  const log = P.save && P.save.gems && Array.isArray(P.save.gems.log) ? P.save.gems.log : [];
  const week = actSummary(log, 'week');
  const d = glanceNumbers(P.save, { badges: PORTAL_CFG.badges, week, at: P.saveAt, oldDays: PORTAL_CFG.oldDays });
  const tag = d.tag || ((P.games || []).length === 1 ? P.games[0].tag || '' : '');
  return glanceHtml(PORTAL.glance, d, { id: 'cloud', title: tag, when: P.saveAt ? new Date(P.saveAt).toLocaleString() : '' });
}
// The Support part (SPEC-098 frame; SPEC-100 part I): your family's plan and how it is paid, the four plans, the spending
// limit and Can't afford it. Plan names come from portal.json's plans (Guardian is Google Play's Supporter Monthly). Paying
// is in the Android app (Google Play) until card payments (part E). Receipts stay in Activity (SPEC-080).
function renderSupportPart(P) {
  const el = $('supportBody'); if (!el) return;
  // SPEC-127: the plan card and the plans are in Membership; Support keeps one line with a link
  const h = `<div class="card"><b>Your family</b><div>${esc(memberWords(P).supportLine)} <a href="/parents#membership" data-goto="membership">Manage it in Membership</a></div>` +
    '<div id="supportMsg" class="muted" role="status"></div></div>' +
    `<div class="card"><b>Spending limit</b><div class="muted">Your own limit for real money is in Limits and safety.</div><p><button class="secondary" data-goto="limits">Open Limits and safety</button></p></div>` +
    (FROM_APP ? '' : `<div class="card"><b>Drenerics Official Store</b><div class="muted">Every plan, with its price for your country, in one place: <a href="/store/">Store</a>.</div></div>`) +
    `<div class="card"><b>Can't afford it?</b><div class="muted">Write to us and we'll give your family Supporter for free: <a href="/contact.html">Contact</a>.</div></div>`;
  el.innerHTML = h;
}
// ---- Membership (SPEC-127 v2, EPIC-7) ----
// The Your plan card: the plan, how it is paid, the price, the next payment date, a change waiting for its date (with Undo),
// and for the grown-up who pays: Change plan, Card and invoices (Stripe's page: only the card and invoices) and Cancel
// plan. A card plan changes here (the server, after the money step: a new sign-in); a Google Play plan is changed in the
// app or in Google Play (Manage in Google Play). Lifetime: "Yours for good". Every word is in MEMBER_TEXT. Records:
// parent_portal (open membership, and plan_view with what was opened); the server records plan_change.
const MEMBER_TEXT = {
  safe: 'Every safety control is free, for every child, on every plan.',
  plan: 'Plan', paidWith: 'Paid with', next: 'Next payment', card: 'Card on dreneric.com (Stripe)', play: 'Google Play', gift: 'A gift from us', free: 'Free, always',
  change: 'Change plan', billing: 'Card and invoices', cancel: 'Cancel plan', undo: 'Undo', keep: 'Keep my plan', yours: 'Yours for good.',
  ends: 'Ends on {d}. You keep your plan until then, then your family is on Free.', moves: 'Moves to {p} on {d}.',
  problem: 'Payment needs a look. You keep your plan for {n} days while it is tried again. Update your card in Card and invoices.',
  problemPlay: 'Payment needs a look. You keep your plan for {n} days while it is tried again. Update your card in Google Play.',
  playHow: 'This plan is paid through Google Play, so it is changed in the Android app or in Google Play. In the app: Settings, For grown-ups, Membership. To cancel, change your card or restart it: Manage in Google Play.',
  playBtn: 'Manage in Google Play', readOnly: 'Only the grown-up who pays can change the plan.',
  pickHead: 'Change plan', current: 'Your plan', recommended: 'Recommended',
  upToday: 'Today: about {a} for the days left this month. From {d}: {p} a month. Your payment date stays the same.',
  upGo: 'Move to {p} now', downGo: 'Move to {p} on {d}', downHead: 'Move to {p} on {d}',
  downKeep: 'You keep {p} until then. Every safety control stays on for every child. Gems your children already have stay theirs.',
  whoReports: 'Which child keeps full learning reports? The others keep everything else, with short reports.',
  onDay: 'On that day:', dayChest: 'The daily gem chest stops.', dayHistory: 'Activity history goes back 90 days instead of 180; older lines are deleted.',
  daySaves: 'Extra cloud saves are locked, not deleted, for 12 months. Come back to a paid plan to open them.', remind: 'We email you 7 days before.',
  daySeats: 'The third grown-up loses access on that day.',
  lifeGo: 'Buy Lifetime', lifeLine: 'Lifetime is paid once. Your monthly plan then stops at once and its unused days are refunded the way you paid.',
  cancelHead: 'Cancel plan', cancelLine: 'You keep {p} until {d}, then your family is on Free. No part refund for the rest of the month. You can Undo until then.',
  cancelPlay: 'You cancel a Google Play plan in Google Play. Tap Cancel plan to open your subscription there.',
  why: 'Why are you cancelling? (optional)', reasons: { cost: 'Costs too much', use: "We don't use it enough", stopped: 'My child stopped playing', other: 'Something else' },
  step: 'Changing your plan needs a new sign-in each time.',
  done: { up: 'Done: your plan is now {p}. A receipt is on its way to your email.', down: 'Done: your plan moves to {p} on {d}. We email you 7 days before.',
    cancel: 'Done: your plan ends on {d}. Tap Undo before then if you change your mind.', undo: 'Done: your plan renews as before, with no new charge.' },
  errors: { step: 'The new sign-in did not go through. Please try again.', over: 'That is more than your limit for real money this month. Raise it in Limits and safety.',
    card: 'Your card was not accepted. Nothing changed. Update it in Card and invoices.', play: 'This plan is paid through Google Play: change it in the Android app.',
    off: 'Changing a card plan is not open right now. Nothing changed.', price: 'There is no price for that plan in your currency yet. Nothing changed.',
    lifetime: 'Lifetime is yours for good: there is nothing to change.', none: 'Your family has no plan to change.', server: 'That did not go through. Nothing changed. Please try again.' },
  freeHow: 'Choose a plan in the Android app: Settings, For grown-ups, Membership.', freeWeb: 'Or pay by card below.',
  receipts: 'All proceeds go to running and growing the game. Receipts are in Activity, Purchases (real money).',
};
const MEMBER_PRODUCT = { guardian: 'supporter_monthly', family: 'family_monthly', lifetime: 'supporter_lifetime' };
const MEMBER_ID = { supporter_monthly: 'guardian', family_monthly: 'family', supporter_lifetime: 'lifetime' };
let memberView = 'card', memberPick = '';
const fillW = (t, v) => String(t).replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const cadWords = (c, cur) => (cur || 'CAD') + ' ' + (Number(c) / 100).toFixed(2);   // the spec's style: "CAD 8.99"
const longDay = iso => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
function memberPrice(id) {
  const prod = MEMBER_PRODUCT[id]; if (!prod || !funnelPrices) return null;
  const r = funnelPrices.find(x => x.product_id === prod && x.country === (funnelCountry || 'CA')) || funnelPrices.find(x => x.product_id === prod && x.country === 'CA');
  return r ? { cents: r.cents, currency: r.currency } : null;
}
// What the card says, from plan_mine (or, before migration 0063, from supporter_mine)
function memberWords(P) {
  const M = (P && P.plan) || {}, now = M.now || (P && P.sup) || {}, sub = M.sub || null;
  const L = (PORTAL && PORTAL.plans) || { list: [] }, nm = id => ((L.list.find(p => p.id === id)) || { name: id }).name;
  const life = M.lifetime || now.kind === 'lifetime';
  const id = life ? 'lifetime' : sub && benefitsWeb(sub) ? MEMBER_ID[sub.product] || 'guardian' : now.kind === 'monthly' ? MEMBER_ID[now.product] || 'guardian' : now.kind === 'free' ? 'gift' : 'free';
  const source = life ? (now.source || 'play') : sub ? sub.source : now.source || null;
  const name = id === 'gift' ? nm('guardian') + ' (' + MEMBER_TEXT.gift.toLowerCase() + ')' : nm(id);
  return { id, name, source, sub, life, M, supportLine: 'Your plan: ' + name + '.' };
}
const benefitsWeb = s => s && (s.state === 'active' || s.state === 'grace' || (s.state === 'cancelled' && s.until && Date.parse(s.until) > Date.now()));
async function renderMembership(P) {
  const el = $('memberBody'); if (!el || !P) return;
  if (!funnelPrices) { await funnelPrice('supporter_monthly', funnelCountry || 'CA'); }
  const W = memberWords(P), L = (PORTAL && PORTAL.plans) || null, sub = W.sub, M = W.M, card = W.source === 'stripe';
  const web = PORTAL_CFG.buyLive === 1 && PORTAL_CFG.webPay === 1;
  const pr = memberPrice(W.id), per = id => (L && (L.list.find(p => p.id === id) || {}).per) || '';
  const priceLine = id => { const q = memberPrice(id); return q ? cadWords(q.cents, q.currency) + (per(id) === 'month' ? ' a month' : per(id) === 'once' ? ' once' : '') : ''; };
  const change = M.change && M.change.at ? M.change : null, pending = change || (sub && sub.pending ? { kind: 'down', to: sub.pending, at: sub.until } : null);
  let status = '';
  if (W.life) status = MEMBER_TEXT.yours;
  else if (sub && sub.state === 'cancelled') status = fillW(MEMBER_TEXT.ends, { d: longDay(sub.until) });
  else if (pending && pending.kind === 'down') status = fillW(MEMBER_TEXT.moves, { p: (memberWords({ plan: { sub: { product: pending.to, state: 'active', source: W.source } } }).name), d: longDay(pending.at) });
  const problem = sub && sub.state === 'grace' ? fillW(card ? MEMBER_TEXT.problem : MEMBER_TEXT.problemPlay, { n: M.grace_days || 7 }) : '';
  const nextPay = sub && sub.state === 'active' && sub.until ? longDay(sub.until) + (pr ? ', ' + cadWords(pr.cents, pr.currency) + (card ? ' plus tax' : '') : '') : '';
  const paid = sub || W.life ? (card ? MEMBER_TEXT.card : MEMBER_TEXT.play) : W.id === 'gift' ? MEMBER_TEXT.gift : '';
  const canUndo = card && sub && (sub.state === 'cancelled' || sub.pending);
  let h = '';
  if (memberView === 'card' || memberView === 'step') {
    h += `<div class="card" id="memberCard"><b>Your plan</b><div class="mgrid" style="display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;margin:8px 0">` +
      `<span class="muted">${MEMBER_TEXT.plan}</span><b>${esc(W.name)}${W.id !== 'free' && W.id !== 'gift' && priceLine(W.id) ? '. ' + esc(priceLine(W.id)) : ''}</b>` +
      (paid ? `<span class="muted">${MEMBER_TEXT.paidWith}</span><span>${esc(paid)}</span>` : '') +
      (nextPay ? `<span class="muted">${MEMBER_TEXT.next}</span><span>${esc(nextPay)}</span>` : '') + '</div>' +
      (W.id === 'free' && P.profile && P.profile.plan && P.profile.plan !== 'free' ? `<p>You picked <b>${esc(((L && L.list.find(x => x.id === P.profile.plan)) || { name: P.profile.plan }).name)}</b>. Finish in the Android app: Settings, For grown-ups, Membership, Finish now.${web ? ' Or pay for it below by card.' : ''}</p>` : '') +
      (status ? `<p><b>${esc(status)}</b>${canUndo ? ` <button class="secondary" data-member="undo">${MEMBER_TEXT.undo}</button>` : ''}</p>` : '') +
      (problem ? `<p class="err">${esc(problem)}</p>` : '') +
      `<p class="muted">${MEMBER_TEXT.safe}</p>` +
      (sub && !card ? `<p>${esc(MEMBER_TEXT.playHow)}</p><p><a class="button" href="${esc(memberPlayUrl(sub.product))}" target="_blank" rel="noopener" data-member-out="play">${MEMBER_TEXT.playBtn}</a> ${sub.state !== 'cancelled' ? `<button class="secondary" data-member="cancel">${MEMBER_TEXT.cancel}</button>` : ''}</p>` : '') +
      (sub && card && !W.life ? `<div class="row" style="gap:8px;flex-wrap:wrap">${sub.state !== 'cancelled' ? `<button data-member="pick">${MEMBER_TEXT.change}</button>` : ''}<button class="secondary" data-pay="billing">${MEMBER_TEXT.billing}</button>${sub.state !== 'cancelled' ? `<button class="secondary" data-member="cancel">${MEMBER_TEXT.cancel}</button>` : ''}</div>` : '') +
      `<div id="memberMsg" role="status" style="margin-top:8px"></div>` +
      (memberView === 'step' ? `<div id="payMsg" class="muted" role="status"></div><div class="row hide" id="payCodeRow"><input id="payCode" inputmode="numeric" maxlength="6" placeholder="6-digit code" style="max-width:160px"><button data-pay="verify">Confirm</button></div>` : '') + '</div>';
    if (L) h += `<div class="card"><b>Plans</b><div class="muted">${esc(L.line)}</div><div class="fplans">` + L.list.map(p =>
      `<div class="fplan${p.recommended ? ' rec' : ''}${p.id === W.id ? ' chosen' : ''}"><b>${esc(p.name)}</b>${p.recommended ? ` <span class="tag">${MEMBER_TEXT.recommended}</span>` : ''}${p.id === W.id ? ` <span class="tag">${MEMBER_TEXT.current}</span>` : ''}` +
      `<div class="muted">${esc(p.id === 'free' ? MEMBER_TEXT.free : priceLine(p.id))}</div><ul>${p.gives.map(g => `<li>${esc(g)}</li>`).join('')}</ul>` +
      (web && W.id === 'free' && p.product ? `<button data-pay="choose" data-plan="${esc(p.id)}">${esc(p.button || 'Choose')}</button>` : '') + '</div>').join('') +
      `</div><div class="muted">${W.id === 'free' ? esc(MEMBER_TEXT.freeHow) + (web ? ' ' + esc(MEMBER_TEXT.freeWeb) : '') + ' ' : ''}${esc(MEMBER_TEXT.receipts)}</div></div>`;
  } else if (memberView === 'pick') {
    const order = ['free', 'guardian', 'family', 'lifetime'], cur = order.indexOf(W.id);
    h += `<div class="card"><b>${MEMBER_TEXT.pickHead}</b><div class="fplans" style="margin-top:8px">` + order.map(id => { const p = L.list.find(x => x.id === id) || { name: id, gives: [] };
      return `<div class="fplan${id === W.id ? ' chosen' : ''}${id === memberPick ? ' rec' : ''}"><b>${esc(p.name)}</b>${id === W.id ? ` <span class="tag">${MEMBER_TEXT.current}</span>` : ''}<div class="muted">${esc(id === 'free' ? MEMBER_TEXT.free : priceLine(id))}</div>` +
        (id !== W.id ? `<button class="${id === memberPick ? '' : 'secondary'}" data-member="choose" data-to="${id}">${esc(p.name)}</button>` : '') + '</div>'; }).join('') + '</div>';
    if (memberPick) {
      const to = memberPick, toName = (L.list.find(x => x.id === to) || { name: to }).name, at = sub && sub.until ? longDay(sub.until) : '';
      if (to === 'lifetime') h += `<p>${esc(MEMBER_TEXT.lifeLine)}</p><p><button data-pay="choose" data-plan="lifetime">${MEMBER_TEXT.lifeGo}</button></p>`;
      else if (order.indexOf(to) > cur) {
        const a = memberPrice(to), b = pr, start = sub && sub.until ? Date.parse(sub.until) - 30 * 864e5 : Date.now();
        const left = a && b ? Math.max(0, Math.round((a.cents - b.cents) * Math.max(0, Date.parse(sub.until) - Date.now()) / Math.max(1, Date.parse(sub.until) - start))) : null;
        h += `<p>${esc(fillW(MEMBER_TEXT.upToday, { a: left !== null ? cadWords(left, a.currency) : '', d: at, p: a ? cadWords(a.cents, a.currency) : '' }))}</p><p><button data-member="go" data-to="${to}">${esc(fillW(MEMBER_TEXT.upGo, { p: toName }))}</button> <button class="secondary" data-member="back">${MEMBER_TEXT.keep}</button></p>`;
      } else {
        const games = (P.games || []), chosen = (M.choices && M.choices.game) || '';
        h += `<h3>${esc(fillW(MEMBER_TEXT.downHead, { p: toName, d: at }))}</h3><p>${esc(fillW(MEMBER_TEXT.downKeep, { p: W.name }))}</p>` +
          (to === 'free' && games.length > 1 ? `<p><b>${MEMBER_TEXT.whoReports}</b></p><div class="row" style="flex-wrap:wrap;gap:8px">` + games.map(g => `<label class="fcheck"><input type="radio" name="memberGame" value="${esc(g.tag || g.name)}"${(g.tag || g.name) === chosen ? ' checked' : ''}> ${esc(g.name)}${g.tag ? ' <b>' + esc(g.tag) + '</b>' : ''}</label>`).join('') + '</div>' : '') +
          (to === 'free' ? `<p><b>${MEMBER_TEXT.onDay}</b></p><ul><li>${MEMBER_TEXT.dayChest}</li><li>${MEMBER_TEXT.dayHistory}</li><li>${MEMBER_TEXT.daySaves}</li></ul>` : W.id === 'family' ? `<ul><li>${MEMBER_TEXT.daySeats}</li></ul>` : '') +
          `<p class="muted">${MEMBER_TEXT.remind}</p><p><button data-member="${to === 'free' ? 'docancel' : 'go'}" data-to="${to}">${esc(fillW(MEMBER_TEXT.downGo, { p: toName, d: at }))}</button> <button class="secondary" data-member="back">${esc(fillW('Keep {p}', { p: W.name }))}</button></p>`;
      }
    } else h += `<p><button class="secondary" data-member="back">${MEMBER_TEXT.keep}</button></p>`;
    h += `<div id="memberMsg" role="status"></div><div id="payMsg" class="muted" role="status"></div><div class="row hide" id="payCodeRow"><input id="payCode" inputmode="numeric" maxlength="6" placeholder="6-digit code" style="max-width:160px"><button data-pay="verify">Confirm</button></div></div>`;
  } else if (memberView === 'cancel') {
    const at = sub && sub.until ? longDay(sub.until) : '', reasons = (M.reasons && M.reasons.length ? M.reasons : Object.keys(MEMBER_TEXT.reasons)).filter(k => MEMBER_TEXT.reasons[k]);
    h += `<div class="card"><b>${MEMBER_TEXT.cancelHead}</b><p>${esc(card ? fillW(MEMBER_TEXT.cancelLine, { p: W.name, d: at }) : MEMBER_TEXT.cancelPlay)}</p><p class="muted">${MEMBER_TEXT.safe}</p>` +
      `<fieldset style="border:0;padding:0"><legend>${MEMBER_TEXT.why}</legend>` + reasons.map(k => `<label class="fcheck"><input type="radio" name="memberWhy" value="${k}"> ${esc(MEMBER_TEXT.reasons[k])}</label>`).join('') + '</fieldset>' +
      `<p><button data-member="docancel">${MEMBER_TEXT.cancel}</button> <button class="secondary" data-member="back">${MEMBER_TEXT.keep}</button></p>` +
      `<div id="memberMsg" role="status"></div><div id="payMsg" class="muted" role="status"></div><div class="row hide" id="payCodeRow"><input id="payCode" inputmode="numeric" maxlength="6" placeholder="6-digit code" style="max-width:160px"><button data-pay="verify">Confirm</button></div></div>`;
  }
  el.innerHTML = h;
}
const memberPlayUrl = product => 'https://play.google.com/store/account/subscriptions?sku=' + encodeURIComponent(product || '') + '&package=com.drenerics.adventurers';
// A card plan's change, cancel or undo: the money step first (a new sign-in, as paying), then the server
async function memberStep(change) {
  const { data: token, error } = await sb.rpc('money_step_begin');
  const m = $('payMsg') || $('memberMsg');
  if (error || !token) { if (m) m.textContent = 'Connect to the internet to go on.'; return; }
  payPend = { token, change, where: 'membership', at: Date.now() };
  moneyRec('money_signin_asked');
  if (m) m.innerHTML = `<b>${MEMBER_TEXT.step}</b> <button class="secondary" data-pay="google">Continue with Google</button> <button class="secondary" data-pay="email">Email me a code</button>`;
}
async function memberSend(change, step) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(SUPABASE_URL + '/functions/v1/purchase-engine', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + session.access_token },
    body: JSON.stringify({ ...change, step }) }).then(x => x.json()).catch(() => ({ error: 'server' }));
  portalRec('plan_' + change.action, 'membership');
  if (r && r.ok && r.play) { location.href = memberPlayUrl(((parentState.plan || {}).sub || {}).product); return; }
  const L = (PORTAL && PORTAL.plans) || { list: [] }, toName = change.to ? ((L.list.find(x => x.id === MEMBER_ID[change.to]) || { name: change.to }).name) : '';
  const msg = r && r.ok ? fillW(MEMBER_TEXT.done[r.kind || change.action] || MEMBER_TEXT.done.undo, { p: toName, d: r.at ? longDay(r.at) : '' }) : (MEMBER_TEXT.errors[r && r.error] || MEMBER_TEXT.errors.server);
  if (r && r.ok) { const { data } = await sb.rpc('plan_mine').then(x => x, () => ({ data: null })); if (data) parentState.plan = data; }
  memberView = 'card'; memberPick = ''; renderMembership(parentState);
  setTimeout(() => { const m = $('memberMsg'); if (m) m.textContent = msg; }, 50);
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-member]');
  if (!t || !parentState) return;
  e.preventDefault();
  const a = t.dataset.member, W = memberWords(parentState);
  if (a === 'pick') { memberView = 'pick'; memberPick = ''; portalRec('plan_view', 'membership'); return renderMembership(parentState); }
  if (a === 'cancel') { memberView = 'cancel'; portalRec('plan_view', 'membership'); return renderMembership(parentState); }
  if (a === 'back') { memberView = 'card'; memberPick = ''; return renderMembership(parentState); }
  if (a === 'choose') { memberPick = t.dataset.to; return renderMembership(parentState); }
  if (a === 'go') { const g = document.querySelector('input[name="memberGame"]:checked'); if (g) await sb.rpc('plan_choice_set', { p_game: g.value, p_seat: null }).then(() => {}, () => {}); return memberStep({ action: 'change', to: MEMBER_PRODUCT[t.dataset.to] }); }
  if (a === 'docancel') {
    const why = document.querySelector('input[name="memberWhy"]:checked'), g = document.querySelector('input[name="memberGame"]:checked');
    if (g) await sb.rpc('plan_choice_set', { p_game: g.value, p_seat: null }).then(() => {}, () => {});
    const change = { action: 'cancel', reason: why ? why.value : null };
    if (W.source !== 'stripe') return memberSend(change, null);   // a Google Play plan: the reason is kept, then Google Play opens
    return memberStep(change);
  }
  if (a === 'undo') return memberStep({ action: 'undo' });
});
// ---- end of membership ----
// Account, Your details (SPEC-100): what the sign-up steps kept, to change or remove. Only for a grown-up who has them.
function renderDetails(P) {
  const el = $('detailsCard'); if (!el) return;
  const d = P.profile; el.classList.toggle('hide', !d); if (!d) return;
  el.innerHTML = `<b>Your details</b><div class="muted">From when you made your account. Nothing here is about your child.</div>` +
    `<label>First name<input id="dFirst" maxlength="40" value="${esc(d.first_name || '')}"></label>` +
    `<label>Mobile number (optional)<input id="dMobile" type="tel" maxlength="20" value="${esc(d.mobile || '')}"></label>` +
    `<div class="muted">We send no texts now. Leave it empty to remove it.</div>` +
    `<label class="fcheck"><input type="checkbox" id="dNews"${d.news ? ' checked' : ''}> Send me news about the game</label>` +
    `<div class="muted">You agreed to the terms (${esc(d.agreed_terms || '')}) and the privacy policy (${esc(d.agreed_privacy || '')}) on ${esc(new Date(d.agreed_at).toLocaleDateString())}.</div>` +
    `<p><button data-details="save">Save</button> <span id="dMsg" class="muted"></span></p>`;
}
document.addEventListener('click', async e => {
  if (!e.target.closest || !e.target.closest('[data-details="save"]')) return;
  const m = $('dMobile').value.trim();
  if (m && !/^\+?[0-9 ().-]{7,20}$/.test(m)) { $('dMsg').textContent = 'That mobile number does not look right.'; return; }
  const { data, error } = await sb.rpc('profile_set', { p_first: $('dFirst').value.trim(), p_mobile: m, p_news: $('dNews').checked });
  $('dMsg').textContent = error ? 'Not saved. Please try again.' : 'Saved.';
  if (!error && parentState) parentState.profile = data;
});
// On/Off switches (SPEC-098): a select with only On and Off gets a switch in front of it (green on, grey off, with the
// words); the switch sets the select and sends the same change, so every control keeps its own rules (portalSafe, Undo).
function portalSwitches(root) {
  for (const sel of root.querySelectorAll('select[data-ps]')) {
    const opts = [...sel.options].map(o => o.textContent);
    if (opts.length !== 2 || !opts.includes('On') || !opts.includes('Off')) continue;
    let sw = sel.previousElementSibling;
    if (!sw || !sw.classList.contains('sw')) { sw = document.createElement('button'); sw.type = 'button'; sw.className = 'sw'; sw.setAttribute('role', 'switch'); sw.innerHTML = '<i></i><span></span>'; sel.before(sw); }
    const on = sel.options[sel.selectedIndex].textContent === 'On';
    if (sw.getAttribute('aria-checked') !== String(on)) sw.setAttribute('aria-checked', String(on));
    if (!sw.hasAttribute('aria-label')) sw.setAttribute('aria-label', sel.getAttribute('aria-label') || ((sel.closest('label') || {}).textContent || '').replace(/OnOff$/, '').trim());
    const sp = sw.querySelector('span'); if (sp.textContent !== (on ? 'On' : 'Off')) sp.textContent = on ? 'On' : 'Off';   // only when it changed: the watcher below sees every change
  }
}
document.addEventListener('click', e => {
  const sw = e.target.closest && e.target.closest('button.sw');
  if (!sw || !sw.nextElementSibling) return;
  const sel = sw.nextElementSibling, want = sw.getAttribute('aria-checked') === 'true' ? 'Off' : 'On';
  const o = [...sel.options].find(x => x.textContent === want); if (!o) return;
  sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true }));
  portalSwitches(sel.parentElement);
});
new MutationObserver(() => { const d = $('dash'); if (d && !d.classList.contains('hide')) portalSwitches(d); }).observe(document.body, { childList: true, subtree: true });
// The card's two links and Open Account: which link was used goes on the parent_portal record (glance_link, counts only)
document.addEventListener('click', e => {
  const g = e.target.closest && e.target.closest('[data-goto]');
  if (g) return showPart(g.dataset.goto);
  const a = e.target.closest && e.target.closest('[data-glink]');
  if (!a) return;
  e.preventDefault();
  const id = a.dataset.glink;
  portalRec('glance_link', id);
  showPart(id === 'gem_history' ? 'activity' : id);
});
// ---- end of your child at a glance ----
// How the account is protected (SPEC-068 adds the second step)
const portalProtection = () => portalProtectionWords(s2Status);
// ---- What to teach (0.6.274, SPEC-121, EPIC-14) ----
// One switch per subject for each connected child (parent_settings.subjects, keyed by the game's id; "new" for children not
// connected yet, from the sign-up step). The game reads its own entry with its id and secret (subjects_get) and keeps the later
// change. French shows only while the owner offers it (subj_fr_on); Speaking practice only with French on; one subject stays on.
const SUBJ_WEB = [['maths', 'Maths'], ['words_en', 'English words'], ['fr', 'French']];
let subjWebCfg = null;
async function subjCfgWeb() {
  if (subjWebCfg) return subjWebCfg;
  const c = { on: { maths: 1, words_en: 1, fr: 0 }, def: { maths: 1, words_en: 1, fr: 0 } };
  try {
    const { data } = await sb.from('market_settings').select('key,value').like('key', 'subj_%');
    for (const r of data || []) { const m = /^subj_(maths|words_en|fr)_(on|default)$/.exec(r.key); if (m) c[m[2] === 'on' ? 'on' : 'def'][m[1]] = Number(r.value); }
  } catch (e) {}
  return (subjWebCfg = c);
}
function subjCleanWeb(v, C) {
  const d = { maths: C.def.maths === 1, words_en: C.def.words_en === 1, fr: C.def.fr === 1, speak: false, at: 0 }, out = {};
  for (const [id] of SUBJ_WEB) out[id] = v && typeof v[id] === 'boolean' ? v[id] : d[id];
  out.speak = !!(v && v.speak === true && out.fr);
  if (!SUBJ_WEB.some(([id]) => out[id])) out.maths = true;
  out.at = v && Number.isFinite(v.at) ? v.at : 0;
  return out;
}
// The switches of one child (key: a game id, or "new"). The words of each switch are plain checkboxes: nothing is typed.
function subjSwitchesHtml(key, e, C, title) {
  const box = (id, name, dis, note) => `<label class="fcheck"${id === 'speak' ? ' style="margin-left:22px"' : ''}><input type="checkbox" data-subjk="${esc(key)}" data-subj="${id}"${e[id] ? ' checked' : ''}${dis ? ' disabled' : ''}> ${esc(name)}${note ? ` <span class="muted">${esc(note)}</span>` : ''}</label>`;
  return `<fieldset class="fspend"><legend>${esc(title)}</legend>` + SUBJ_WEB.filter(([id]) => C.on[id] === 1).map(([id, n]) => box(id, n, false, id === 'fr' ? '(as a second language)' : '')).join('') +
    (C.on.fr === 1 ? box('speak', 'Speaking practice', !e.fr, '(the microphone listens only while your child holds the button; nothing is kept or sent)') : '') + '</fieldset>';
}
// Reads the boxes of one key; '' or why not ('last': no subject on)
function subjFromBoxes(key, e) {
  const n = { ...e };
  for (const el of document.querySelectorAll(`input[data-subjk="${CSS.escape(key)}"]`)) n[el.dataset.subj] = el.checked;
  n.speak = !!(n.speak && n.fr);
  if (!SUBJ_WEB.some(([id]) => n[id] && (subjWebCfg || { on: {} }).on[id] === 1)) return { why: 'last' };
  n.at = Date.now();
  return { n };
}
async function subjSaveWeb(all) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await sb.from('parent_settings').select('subjects').eq('user_id', session.user.id).maybeSingle();
  const cur = (r && r.data && r.data.subjects) || {};
  const { error } = await sb.from('parent_settings').upsert({ user_id: session.user.id, subjects: { ...cur, ...all }, changed_from: 'website', changed_device: portalDevice(), updated_at: new Date().toISOString() });
  if (error) throw error;
  for (const [k, v] of Object.entries(all)) for (const [id] of [...SUBJ_WEB, ['speak']]) if (!cur[k] || cur[k][id] !== v[id]) portalRec('subject_' + id + '_' + (v[id] ? 'on' : 'off'), 'learning');
  return true;
}
let teachKeys = [];
async function teachStep(plan) {
  const C = await subjCfgWeb();
  let kids = { games: [] }, S = {};
  try { kids = await kidsLoad(); } catch (e) {}
  try { const { data: { session } } = await sb.auth.getSession(); const r = await sb.from('parent_settings').select('subjects').eq('user_id', session.user.id).maybeSingle(); S = (r && r.data && r.data.subjects) || {}; } catch (e) {}
  teachKeys = kids.games.length ? kids.games.map(g => g.id) : ['new'];
  funnelShow('<div class="card fcard"><h2>What would you like to teach?</h2>' +
    '<p>Quiz friends in the game ask questions at your child\'s own level. Choose the subjects for each child. You can change this any time in Learning.</p>' +
    teachKeys.map(k => { const g = kids.games.find(x => x.id === k); return subjSwitchesHtml(k, subjCleanWeb(S[k] || S.new, C), C, g ? (g.tag || g.name || 'Your child') : 'Every child you connect'); }).join('') +
    '<p class="muted">All of these are free. Nothing about your child is asked.</p><div id="teachMsg" class="err"></div>' + fBtns('teach-back', 'teach-next', 'Continue') + '</div>', 9, plan);
}
async function teachSave() {
  const C = await subjCfgWeb(), all = {};
  for (const k of teachKeys) { const r = subjFromBoxes(k, subjCleanWeb(null, C)); if (r.why) { $('teachMsg').textContent = 'Keep at least one subject on for each child.'; return false; } all[k] = r.n; }
  try { return await subjSaveWeb(all); } catch (e) { $('teachMsg').textContent = 'Not saved. Please try again.'; return false; }
}
// Speaking practice needs French: the box follows French at once
document.addEventListener('change', e => {
  const el = e.target;
  if (!el.dataset || !el.dataset.subjk || el.dataset.subj !== 'fr') return;
  const sp = document.querySelector(`input[data-subjk="${CSS.escape(el.dataset.subjk)}"][data-subj="speak"]`);
  if (sp) { sp.disabled = !el.checked; if (!el.checked) sp.checked = false; }
});
// The Learning part: the switches of each connected child, and this week's numbers from the cloud save
function subjPortalHtml() {
  const P = parentState, C = subjWebCfg;
  if (!C) { subjCfgWeb().then(() => renderLearnPart()).catch(() => {}); return ''; }
  const S = (P.settings && P.settings.subjects) || {}, keys = (P.games || []).length ? P.games.map(g => g.id) : ['new'];
  const q = P.save && P.save.quiz, lv = P.save && P.save.levels, wk = q && q.week;
  const sub = { maths: 'math', words_en: 'words', fr: 'fr' };
  const table = q ? '<table style="margin-top:8px"><tr><th></th><th>Level</th><th>Best</th><th>This week: seen</th><th>Right first time</th><th>Right after a retry</th><th>Hints</th><th>Swaps</th>' + (C.on.fr === 1 ? '<th>Said in French</th>' : '') + '</tr>' +
    SUBJ_WEB.filter(([id]) => C.on[id] === 1).map(([id, n]) => { const L = lv && lv[sub[id]], w = (wk && wk[sub[id]]) || {};
      return `<tr><td>${esc(n)}</td><td>${L ? L.use : '-'}</td><td>${L ? L.best : '-'}</td><td>${w.opened || 0}</td><td>${w.first || 0}</td><td>${w.later || 0}</td><td>${w.hints || 0}</td><td>${w.swaps || 0}</td>` + (C.on.fr === 1 ? `<td>${id === 'fr' ? w.spoke || 0 : ''}</td>` : '') + '</tr>'; }).join('') + '</table>' +
    (C.on.fr === 1 ? '<div class="muted">French words are said with the device\'s own French voice. If a device has no French voice, listening questions are not asked there. On Android: Settings, Text-to-speech, add French.</div>' : '') : '';
  return '<h3 style="margin:4px 0">What quiz friends teach</h3>' + keys.map(k => { const g = (P.games || []).find(x => x.id === k); return subjSwitchesHtml(k, subjCleanWeb(S[k] || S.new, C), C, g ? (g.tag || g.name || 'Your child') : 'Every child you connect'); }).join('') +
    '<div class="row"><button data-subjsave="1">Save subjects</button><span id="subjMsg" class="muted"></span></div>' + table + '<hr>';
}
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('[data-subjsave]');
  if (!b) return;
  const P = parentState, C = await subjCfgWeb(), S = (P.settings && P.settings.subjects) || {}, keys = (P.games || []).length ? P.games.map(g => g.id) : ['new'], all = {};
  for (const k of keys) { const r = subjFromBoxes(k, subjCleanWeb(S[k] || S.new, C)); if (r.why) { $('subjMsg').textContent = 'Keep at least one subject on for each child.'; return; } all[k] = r.n; }
  try { await subjSaveWeb(all); P.settings.subjects = { ...S, ...all }; $('subjMsg').textContent = 'Saved. The game uses it within a few minutes, the next time it is online.'; }
  catch (err) { $('subjMsg').textContent = 'Not saved. Please try again.'; }
});
// ---- end of what to teach ----
// ---- Learning: the levels from the cloud save; a choice here is applied by the game the next time it is online ----
const LEARN_BANDS_WEB = ['Auto', 'Levels 1 to 20 (about ages 6 to 7)', 'Levels 21 to 40 (about ages 7 to 8)', 'Levels 41 to 60 (about ages 9 to 10)', 'Levels 61 to 80 (about ages 10 to 11)', 'Levels 81 to 100 (about ages 11 to 12)', 'Levels 101 to 120 (about ages 12 to 14)', 'Levels 121 to 150 (about ages 14 to 17)'];   // the last two: SPEC-126
const LEARN_RANGES_WEB = [[1, 150], [1, 20], [21, 40], [41, 60], [61, 80], [81, 100], [101, 120], [121, 150]];   // the game's QUIZ_BANDS
const learnRange = b => LEARN_RANGES_WEB[b] || LEARN_RANGES_WEB[0];
let learnDraft = null;
function renderLearnPart() {
  const P = parentState, lv = P.save && P.save.levels, S = P.settings;
  if (!learnDraft) learnDraft = { band: lv && Number.isInteger(lv.band) ? lv.band : 0, math: lv && lv.math ? lv.math.use || 1 : 1, words: lv && lv.words ? lv.words.use || 1 : 1 };
  const [lo, hi] = learnRange(learnDraft.band), D = learnDraft;
  const pend = S.learn && S.learn.at && (!P.save || !P.save.at || P.save.at < S.learn.at);
  $('learnBody').innerHTML = subjPortalHtml() + `<div class="muted">${esc(portalRow('levels').line)} The quiz never asks an age: the ages are a rough guide.</div>` +
    (lv ? `<div class="muted" style="margin:6px 0">In the game now: Maths level ${lv.math ? lv.math.best : 1}, Words level ${lv.words ? lv.words.best : 1}${lv.fr && lv.fr.best > 1 ? ', French level ' + lv.fr.best : ''}.</div>` : '<div class="muted" style="margin:6px 0">The levels show here when cloud save is on.</div>') +
    psSel('learn_band', LEARN_BANDS_WEB.map((n, i) => [i, n]), D.band, 'Range', false) +
    ['math', 'words'].map(k => `<div class="row" style="margin-top:6px"><span style="min-width:60px">${k === 'math' ? 'Maths' : 'Words'}</span><button class="secondary" data-lstep="${k}:-1" aria-label="${k} level down">&minus;</button><b>${Math.max(lo, Math.min(hi, D[k]))}</b><button class="secondary" data-lstep="${k}:1" aria-label="${k} level up">+</button></div>`).join('') +
    `<div class="row" style="margin-top:8px"><button data-learn="set">Set the level</button><button class="secondary" data-learn="restart">Start again</button><span id="learnMsg" class="muted">${pend ? 'Waiting for the game to be online.' : ''}</span></div>`;
}
async function portalSet(changes, where) {
  const P = parentState, row = { user_id: P.uid, ...changes, changed_from: 'website', changed_device: portalDevice(), updated_at: new Date().toISOString() };
  const { data, error } = await sb.from('parent_settings').upsert(row).select('*');
  const msg = $(where === 'home' ? 'homeMsg' : where === 'learning' ? 'learnMsg' : where === 'activity' ? 'emailBody' : where === 'account' ? 'langMsg' : 'limitsMsg');
  if (error || !data || !data.length) { portalRec('nosave', where); if (msg) msg.insertAdjacentHTML('beforeend', '<div class="err">Not saved. Please try again.</div>'); return false; }
  const wasOn = P.settings.own_names;
  P.settings = { ...PARENT_DEFAULTS, ...data[0] };
  if (wasOn && !P.settings.own_names) { try { await sb.rpc('hero_names_off_for_parent'); } catch (e) {} }
  renderActivity();
  return true;
}
const psValue = v => v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? Number(v) : v;
document.addEventListener('change', e => {
  const el = e.target;
  if (!el.dataset || !el.dataset.ps || !el.closest('.prow,#learnBody')) return;
  if (el.dataset.ps === 'learn_band') { learnDraft.band = Number(el.value); const [lo, hi] = learnRange(learnDraft.band); learnDraft.math = Math.max(lo, Math.min(hi, learnDraft.math)); learnDraft.words = Math.max(lo, Math.min(hi, learnDraft.words)); return renderLearnPart(); }
  if (el.dataset.ps === 'play_mode' || el.dataset.ps === 'play_mins') {   // SPEC-092: the minutes of a day group, or how the days are grouped
    const S = parentState.settings, mins = playMinsWeb(S), row = PORTAL.rows.find(r => r.key === 'play_mins');
    let next = mins.slice(), mode = ['same', 'weekend', 'days'].includes(S.play_mode) ? S.play_mode : 'same';
    if (el.dataset.ps === 'play_mode') { mode = el.value; next = mode === 'same' ? Array(7).fill(mins[1]) : mode === 'weekend' ? [mins[6], mins[1], mins[1], mins[1], mins[1], mins[1], mins[6]] : mins.slice(); }
    else for (const d of el.dataset.pdays.split(',')) next[Number(d)] = Number(el.value);
    portalSafe(row, mins, next).then(ok => { if (!ok) return renderActivity(); playRecWeb(el.dataset.ps === 'play_mode' ? 'mode ' + mode : 'mins'); portalSet({ play_mode: mode, play_mins: next }, 'limits'); });
    return;
  }
  const k = el.dataset.ps, row = PORTAL.rows.find(r => r.key === k);
  if (k === 'play_bedtime' || k === 'play_scope') playRecWeb(k === 'play_scope' ? 'scope ' + el.value : 'bedtime');
  portalSafe(row, parentState.settings[k] ?? PORTAL_DEFAULTS[k], psValue(el.value)).then(ok => ok ? portalSet({ [k]: psValue(el.value) }, el.closest('#homeBody') ? 'home' : el.closest('#emailBody') ? 'activity' : 'limits') : renderActivity());
});
// Making things less safe (a safety control turned off, a limit raised): SPEC-068 asks for the second step here
let portalSafe = async (row, from, to) => true;   // SPEC-068 below replaces it with the asked-again check
document.addEventListener('click', async e => {
  const t = e.target;
  const tab = t.closest && t.closest('#portalTabs [data-part]');
  if (tab) return showPart(tab.dataset.part);
  if (t.dataset && t.dataset.portalout) { await sb.auth.signOut(); show('signin'); return; }
  if (t.dataset && t.dataset.lstep) { const [k, d] = t.dataset.lstep.split(':'); const [lo, hi] = learnRange(learnDraft.band); learnDraft[k] = Math.max(lo, Math.min(hi, learnDraft[k] + Number(d))); return renderLearnPart(); }
  if (t.dataset && t.dataset.learn) {
    if (t.dataset.learn === 'restart' && !await askBox('Start both levels again? Your child starts at the first level of the range.')) return;
    const ok = await portalSet({ learn: { band: learnDraft.band, math: learnDraft.math, words: learnDraft.words, restart: t.dataset.learn === 'restart', at: Date.now() } }, 'learning');
    if (ok && $('learnMsg')) $('learnMsg').textContent = 'Saved. The game uses it the next time it is online.';
    return;
  }
  if (t.closest && t.closest('#homeBody')) {   // requests and the set-up card moved to Home
    if (t.dataset.psave) return saveParentFrom('homeBody', { setup_seen: true });
    if (t.dataset.pskip) return saveParent({ setup_seen: true }, false);
    if (t.dataset.req) {
      const [id, ans] = t.dataset.req.split(':');
      const { error } = await sb.from('parent_requests').update({ status: ans }).eq('id', Number(id)).eq('status', 'waiting');
      if (error) portalRec('nosave', 'home');
      return loadActivity();
    }
  }
  if (t.dataset && t.dataset.hmore) { histShown += Math.max(PORTAL_CFG.lines, 10); return drawHistory(); }
  if (t.dataset && t.dataset.undo2) return portalUndo(histRows.find(r => String(r.id) === t.dataset.undo2));
});
function saveParentFrom(where, extra) {   // the set-up card's fields, read from where it is shown
  const P = parentState, row = { ...extra };
  for (const el of $(where).querySelectorAll('.card [data-ps]')) row[el.dataset.ps] = psValue(el.value);
  return portalSet(row, 'home');
}
// ---- Change history with Undo ----
const HIST_WORDS = { day_limit: 'Daily gem limit', month_limit: 'Monthly gem limit', ask_all: 'Ask me for every purchase', big_trade_on: 'Ask me for big trades', big_trade_amount: 'A big trade is',
  trading_on: 'Trading', email_reports: 'Email me a report', email_requests: 'Email me when a request is waiting', email_limits: 'Email me when a limit is reached', own_names: 'Typed hero names',
  neutral_avatars: 'Neutral avatars', daytime_only: 'Daytime only', sky_on: 'Sky travel', sky_gems: 'Buy sky tickets with gems', dungeon_max: 'How intense dungeons can be', dungeons_on: 'Dungeons', leaderboard_on: 'Leaderboards', castle_chats: 'Castle chats', chat_spark_cap: 'Extra chats a day from sparks', mirelo_live: 'Tutoring with Mirelo', tutor_mins: 'Study time a day', tutor_voice: 'Answer by voice', share_spots: 'Share waymarks and travel invites with friends', wanderers: 'Wanderers', companions: 'Companions', friends: 'Friends', friends_show: 'Show as online or offline', join_worlds: 'Join other worlds', join_open: 'Join Open and Dreneric worlds', share_world: "Share my child's world", open_worlds: 'Let my child make an Open world', together: 'Playing together', dragons: 'Dragons', calm: 'Calm motion', power_ups: 'Power-ups', learn: 'Learning level', play_mode: 'Play time days', play_mins: 'Daily play time', play_bedtime: 'Bedtime', play_scope: 'Count play time on', subjects: 'What quiz friends teach' };
const histVal = (k, v) => k === 'subjects' ? subjHistWords(v) : k === 'play_mins' && v ? (() => { try { const m = JSON.parse(v); return PLAY_DAYS_WEB.map((d, i) => d.slice(0, 3) + ' ' + (m[i] ? m[i] + ' min' : 'no limit')).join(', '); } catch (e) { return v; } })() : k === 'play_bedtime' && v !== null && v !== undefined ? (v === '0' ? 'Off' : playClockWeb(Number(v))) : v === null || v === undefined ? 'not set' : v === 'true' ? 'On' : v === 'false' ? 'Off' : k === 'learn' ? 'a new level' : (k.endsWith('limit') && v === '0') ? 'No limit' : v === 'high' ? 'Stay high' : v === 'choose' ? 'Let my child choose' : k === 'friends_show' && v === 'on' ? 'Always online' : k === 'friends_show' && v === 'off' ? 'Always offline' : v === 'on' ? 'On' : v === 'off' ? 'Off' : v;
async function loadHistory() {
  const { data, error } = await sb.from('parent_changes').select('id,key,old_value,new_value,changed_at,from_where,device').order('changed_at', { ascending: false }).limit(200);
  if (error) throw error;
  histRows = data || []; histShown = PORTAL_CFG.lines;
  drawHistory();
}
function drawHistory() {
  $('historyBody').innerHTML = histRows.length ? '<table><tr><th>What changed</th><th>When</th><th>From</th><th></th></tr>' + histRows.slice(0, histShown).map(r =>
    `<tr><td>${esc(HIST_WORDS[r.key] || r.key)}: ${esc(histVal(r.key, r.old_value))} to ${esc(histVal(r.key, r.new_value))}</td><td>${new Date(r.changed_at).toLocaleString()}</td><td>${r.from_where === 'game' ? 'The game' : 'This website'}${r.device ? ', ' + esc(r.device) : ''}</td><td>${r.key === 'learn' ? '' : `<button class="secondary" data-undo2="${r.id}">Undo</button>`}</td></tr>`).join('') + '</table>' +
    (histRows.length > histShown ? '<button class="secondary" data-hmore="1">Show more</button>' : '') + `<div class="muted">Kept ${PORTAL_CFG.days} days.</div>` : `<span class="muted">No changes yet. Changes are kept ${PORTAL_CFG.days} days.</span>`;
}
// SPEC-121: the subjects in words (each child's switches that are on)
function subjHistWords(v) {
  try { const o = JSON.parse(v); if (!o) return 'not set'; return Object.values(o).map(e => SUBJ_WEB.filter(([id]) => e[id]).map(([, n]) => n).concat(e.speak ? ['Speaking practice'] : []).join(', ')).join('; '); } catch (e) { return 'not set'; }
}
const histParse = (k, v) => (k === 'play_mins' || k === 'subjects') && v ? (() => { try { return JSON.parse(v); } catch (e) { return null; } })() : v === null ? null : v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? Number(v) : v;
async function portalUndo(r) {
  if (!r) return;
  const row = PORTAL.rows.find(x => x.key === r.key), back = histParse(r.key, r.old_value);
  if (!(await portalSafe(row, histParse(r.key, r.new_value), back))) return;
  if (await portalSet({ [r.key]: back }, 'account')) loadHistory().catch(() => {});
}
// ---- Monthly budget for real money (0.6.156, SPEC-079 part C) ----
// Kept and checked on the server: parent_settings.money_budget (cents), money_currency, money_fewer, money_tz; Spent and Left
// this month from money_status, in the grown-up's own time zone. A first budget, a higher one, another currency or Fewer
// requests turned on is the money level: the grown-up signs in again, every time (the database refuses it otherwise:
// money_step_finish reads the new sign-in's time from the signed sign-in token). Lowering or No budget needs nothing more.
let moneyWeb = null;
const MONEY_CURRENCIES = ['CAD', 'USD', 'EUR', 'GBP', 'AUD', 'NZD'];
const MONEY_AMOUNTS_WEB = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
const moneyFmtWeb = (c, cur) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'CAD' }).format(c / 100); } catch (e) { return (cur || 'CAD') + ' ' + (c / 100).toFixed(2); } };
async function moneyLoad() { try { const { data } = await sb.rpc('money_status'); moneyWeb = data || null; } catch (e) { moneyWeb = null; } }
function moneyCtl() {
  const M = moneyWeb;
  if (!M) return '<span class="muted">Not available right now.</span>';
  const cur = M.currency || 'CAD';
  return `<div><select data-money="amount" aria-label="Monthly budget for real money"><option value="">No budget</option>${MONEY_AMOUNTS_WEB.filter(a => a * 100 <= M.max).map(a => `<option value="${a * 100}"${M.budget === a * 100 ? ' selected' : ''}>${esc(moneyFmtWeb(a * 100, cur))}</option>`).join('')}</select>` +
    ` <select data-money="currency" aria-label="Currency of the budget">${MONEY_CURRENCIES.map(c => `<option${c === cur ? ' selected' : ''}>${c}</option>`).join('')}</select>` +
    (M.budget !== null ? `<div class="muted">Spent this month: <b>${esc(moneyFmtWeb(M.spent, cur))}</b>. Left this month: <b>${esc(moneyFmtWeb(M.left, cur))}</b>.</div>` : '<div class="muted">Real-money purchases stay off until a budget is set.</div>') + '</div>';
}
function moneyFewerCtl() {
  const M = moneyWeb;
  if (!M) return '';
  if (M.budget === null) return '<span class="muted">Set a budget first.</span>';
  return `<select data-money="fewer" aria-label="Fewer requests within my budget"><option value="false"${!M.fewer ? ' selected' : ''}>Off</option><option value="true"${M.fewer ? ' selected' : ''}>On</option></select>`;
}
const MONEY_BACK_WEB = 'drenerics.moneyBackWeb';
// Saves a budget change; a raise first asks for the new sign-in (moneySignIn), which comes back here
async function moneyChange(ch, signedNow) {
  const M = moneyWeb || {};
  const up = ('money_budget' in ch && ch.money_budget !== null && (M.budget === null || M.budget === undefined || ch.money_budget > M.budget || (ch.money_currency && ch.money_currency !== M.currency))) || (ch.money_fewer === true && !M.fewer);
  if (up && !signedNow) return moneySignIn(ch);
  if ('money_budget' in ch && ch.money_budget !== null) { ch.money_currency = ch.money_currency || M.currency || 'CAD'; try { ch.money_tz = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e) {} }
  const P = parentState, row = { user_id: P.uid, ...ch, changed_from: 'website', changed_device: portalDevice(), updated_at: new Date().toISOString() };
  const { error } = await sb.from('parent_settings').upsert(row);
  const msg = $('limitsMsg');
  if (error) { portalRec('nosave', 'limits'); if (msg) msg.textContent = /money_signin/.test(error.message) ? 'Please sign in again to raise the budget.' : /money_budget_max/.test(error.message) ? 'That is more than the highest budget allowed.' : 'Not saved. Please try again.'; }
  else { moneyRec('money_budget_set'); if (msg) msg.textContent = 'Saved.'; }
  await moneyLoad(); renderPortal();
}
const moneyRec = what => { try { sb.from('game_events').insert({ kind: 'grownup_gate', version: 'web', detail: what }).then(() => {}, () => {}); } catch (e) {} };
// The new sign-in for the money level: Google (this page reloads; the change waits in this tab) or a code by email (here)
let moneyPend = null;
async function moneySignIn(ch) {
  const { data: token, error } = await sb.rpc('money_step_begin');
  if (error || !token) { $('limitsMsg').textContent = 'Connect to the internet to sign in.'; return; }
  moneyPend = { token, ch };
  moneyRec('money_signin_asked');
  const P = parentState;
  $('limitsMsg').innerHTML = `<div class="card"><b>Spending real money needs a new sign-in each time.</b><div class="muted">Sign in again to go on.</div>` +
    `<div class="row" style="margin-top:8px"><button class="secondary" data-money="google">Continue with Google</button><button class="secondary" data-money="email">Email me a code</button><button class="secondary" data-money="cancel">Not now</button></div>` +
    `<div class="row hide" id="moneyCodeRow" style="margin-top:8px"><input id="moneyCode" inputmode="numeric" maxlength="6" placeholder="6-digit code" style="max-width:160px"><button data-money="verify">Sign in</button></div><div id="moneyMsg" class="muted"></div></div>`;
  if (!P.email) $('limitsBody').querySelector('[data-money="email"]')?.classList.add('hide');
}
async function moneyFinish() {
  const p = moneyPend; moneyPend = null;
  if (!p) return;
  const { data } = await sb.rpc('money_step_finish', { p_token: p.token });
  if (data === 'ok') { moneyRec('money_passed'); return moneyChange(p.ch, true); }
  $('limitsMsg').textContent = data === 'old' ? 'That sign-in was made before. Please sign in again.' : 'Not saved. Please try again.';
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-money]');
  if (!t || t.tagName === 'SELECT') return;
  const a = t.dataset.money;
  if (a === 'cancel') { moneyPend = null; $('limitsMsg').textContent = ''; return; }
  if (a === 'google' && moneyPend) {
    try { sessionStorage.setItem(MONEY_BACK_WEB, JSON.stringify({ ...moneyPend, at: Date.now() })); } catch (e) {}
    const { error } = await googleSignIn(sb, location.origin + '/parents#limits', signRec);
    if (error) $('moneyMsg').textContent = 'Google sign-in is not available right now. Use Email me a code.';
    return;
  }
  if (a === 'email' && moneyPend) {
    const { error } = await emailCode(parentState.email, false);
    $('moneyMsg').textContent = error || 'We emailed a code to your sign-in address.';
    if (!error) $('moneyCodeRow').classList.remove('hide');
    return;
  }
  if (a === 'verify' && moneyPend) {
    const { error } = await sb.auth.verifyOtp({ email: parentState.email, token: $('moneyCode').value.trim(), type: 'email' });
    if (error) { $('moneyMsg').textContent = 'That code does not work. Check it and try again.'; return; }
    return moneyFinish();
  }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (!el.dataset || !el.dataset.money) return;
  if (el.dataset.money === 'amount') moneyChange({ money_budget: el.value ? Number(el.value) : null });
  if (el.dataset.money === 'currency' && moneyWeb && moneyWeb.budget !== null) moneyChange({ money_budget: moneyWeb.budget, money_currency: el.value });
  if (el.dataset.money === 'fewer') moneyChange({ money_fewer: el.value === 'true' });
});
// after Google's page: the change that asked for the sign-in is finished here
async function moneyBackWeb() {
  let m = null;
  try { m = JSON.parse(sessionStorage.getItem(MONEY_BACK_WEB) || 'null'); sessionStorage.removeItem(MONEY_BACK_WEB); } catch (e) {}
  if (!m || !m.token || !(Date.now() - m.at < 30 * 60e3)) return;
  moneyPend = { token: m.token, ch: m.ch };
  showPart('limits');
  await moneyFinish();
}
// ---- Purchases, receipts and refunds (0.6.158, SPEC-080) ----
// One purchase record for every paid thing, written only on the server from Google Play's verified information. The
// grown-up sees their own: newest first, Show more, a filter, Download (CSV), a receipt that prints, and Ask for a refund
// (in Google Play's first hours: Google Play's own page; after that: a reason from a list, sent to the owner's card).
// Records: purchase_history (website), counts only.
const PURCH = { window: 48, rows: [], shown: 0, period: 'month', open: null, seller: null };
const PURCH_STATE = { pending: 'Pending', paid: 'Paid', refund_asked: 'Refund asked', refunded: 'Refunded', refused: 'Refused by the budget' };
const PURCH_HOW = { signin: 'PIN and sign-in', pin: 'PIN, inside the budget' };
const REFUND_REASONS = [['mistake', 'Bought by mistake'], ['child', 'A child bought it'], ['not_arrived', 'It did not arrive'], ['not_working', 'It does not work'], ['other', 'Something else']];
const REFUND_PLAY_URL = 'https://support.google.com/googleplay/answer/15574897';
const purchRec = what => { try { sb.from('game_events').insert({ kind: 'purchase_history', version: 'web', detail: what }).then(() => {}, () => {}); } catch (e) {} };
const purchMoney = (c, cur) => moneyFmtWeb(c, cur);
const purchWhen = r => new Date(r.paid_at || r.created_at);
function purchIn(r) {
  const t = purchWhen(r), now = new Date();
  if (PURCH.period === 'month') return t.getFullYear() === now.getFullYear() && t.getMonth() === now.getMonth();
  if (PURCH.period === 'three') return now - t < 92 * 864e5;
  if (PURCH.period === 'year') return t.getFullYear() === now.getFullYear();
  return true;
}
async function loadPurchases() {
  if (navigator.onLine === false) { $('purchasesBody').innerHTML = '<div class="muted">Connect to the internet to see purchases.</div>'; return; }
  const [p, s] = await Promise.all([sb.from('purchases').select('id,order_id,product_name,gives,game_name,currency,price_cents,tax_cents,total_cents,state,approved_how,approved_mask,created_at,paid_at,refunded_at,refund_route').order('created_at', { ascending: false }).limit(1000), PURCH.seller ? null : sb.rpc('seller_info')]);
  if (s && s.data) PURCH.seller = s.data;
  if (p.error) { $('purchasesBody').innerHTML = '<div class="muted">Not set up in the database yet (migration 0042).</div>'; return; }
  PURCH.rows = p.data || []; if (!PURCH.shown) PURCH.shown = PORTAL_CFG.lines;
  drawPurchases();
}
function drawPurchases() {
  const M = moneyWeb, list = PURCH.rows.filter(purchIn);
  if (PURCH.open) return drawReceipt(PURCH.rows.find(r => r.id === PURCH.open));
  $('purchasesBody').innerHTML = (M && M.budget !== null ? `<div>Spent this month: <b>${esc(purchMoney(M.spent, M.currency))}</b>. Left this month: <b>${esc(purchMoney(M.left, M.currency))}</b>.</div>` : '<div class="muted">No monthly budget yet: real-money purchases stay off until you set one in Limits and safety.</div>') +
    `<div class="row" style="margin:8px 0">${[['month', 'This month'], ['three', 'Last 3 months'], ['year', 'This year'], ['all', 'All']].map(([k, l]) => `<button class="${k === PURCH.period ? '' : 'secondary'}" data-purch="period:${k}">${l}</button>`).join('')}<button class="secondary" data-purch="csv">Download</button></div>` +
    (list.length ? '<table><tr><th>When</th><th>What</th><th>Game</th><th>Price</th><th>Approved</th><th>State</th></tr>' + list.slice(0, PURCH.shown).map(r =>
      `<tr><td>${purchWhen(r).toLocaleString()}</td><td><button class="secondary" data-purch="open:${r.id}">${esc(r.product_name)}</button></td><td>${esc(r.game_name || '')}</td><td>${esc(purchMoney(r.total_cents, r.currency))}</td><td>${esc(PURCH_HOW[r.approved_how] || '')}</td><td>${esc(PURCH_STATE[r.state] || r.state)}</td></tr>`).join('') + '</table>' +
      (list.length > PURCH.shown ? '<button class="secondary" data-purch="more">Show more</button>' : '') : '<div class="muted">No purchases in this time.</div>') +
    '<div class="muted" style="margin-top:6px">Purchases are made in the Android app, by a grown-up. Kept six years for the tax records. How refunds work: <a href="/help/refunds/">Help, Refunds</a>.</div>';
}
function drawReceipt(r) {
  if (!r) { PURCH.open = null; return drawPurchases(); }
  const S = PURCH.seller || {}, inWindow = Date.now() - purchWhen(r).getTime() < PURCH.window * 3600e3;
  $('purchasesBody').innerHTML = `<div id="receipt"><h3 style="margin:6px 0">Receipt</h3>` +
    `<div><b>${esc(S.name || 'Adventurers of Drenerics')}</b><br>${esc(S.address || '')}<br>${esc(S.email || 'support@send.dreneric.com')}</div>` +
    '<table style="margin-top:8px">' + [['Google Play order number', r.order_id], ['Date and time', purchWhen(r).toLocaleString()], ['Item', r.product_name], ['What it gives', r.gives || ''], ['Game', r.game_name || ''],
      ['Price', purchMoney(r.price_cents, r.currency)], ['Tax', purchMoney(r.tax_cents, r.currency)], ['Total', purchMoney(r.total_cents, r.currency)], ['Paid', 'Paid through Google Play'],
      ['Approved by', (r.approved_mask || '') + (r.approved_how ? ', ' + PURCH_HOW[r.approved_how] : '')], ['State', (PURCH_STATE[r.state] || r.state) + (r.refunded_at ? ' on ' + new Date(r.refunded_at).toLocaleDateString() : '')]]
      .map(([k, v]) => `<tr><td class="muted">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('') + '</table></div>' +
    `<div class="row" style="margin-top:8px"><button class="secondary" data-purch="print">Print or save as PDF</button>${r.state === 'paid' ? '<button class="secondary" data-purch="refund">Ask for a refund</button>' : ''}<button class="secondary" data-purch="close">Back to purchases</button></div>` +
    `<div id="refundBox" style="margin-top:8px"></div><div class="muted">How refunds work: <a href="/help/refunds/">Help, Refunds</a>.</div>`;
  PURCH.inWindow = inWindow;
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-purch]'); if (!t) return;
  const [a, v] = t.dataset.purch.split(':');
  if (a === 'period') { PURCH.period = v; PURCH.shown = PORTAL_CFG.lines; return drawPurchases(); }
  if (a === 'more') { PURCH.shown += Math.max(PORTAL_CFG.lines, 10); return drawPurchases(); }
  if (a === 'open') { PURCH.open = Number(v); purchRec('receipt'); return drawPurchases(); }
  if (a === 'close') { PURCH.open = null; return drawPurchases(); }
  if (a === 'print') return window.print();
  if (a === 'csv') {
    const rows = PURCH.rows.filter(purchIn), q = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
    const csv = ['Date,Order number,Item,Game,Currency,Price,Tax,Total,Approved,State'].concat(rows.map(r => [purchWhen(r).toISOString(), r.order_id, r.product_name, r.game_name || '', r.currency,
      (r.price_cents / 100).toFixed(2), (r.tax_cents / 100).toFixed(2), (r.total_cents / 100).toFixed(2), PURCH_HOW[r.approved_how] || '', PURCH_STATE[r.state] || r.state].map(q).join(','))).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), link = document.createElement('a');
    link.href = url; link.download = 'drenerics-purchases.csv'; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    purchRec('download'); return;
  }
  if (a === 'refund') {
    $('refundBox').innerHTML = PURCH.inWindow
      ? `<div class="card">Google Play handles refunds in the first ${PURCH.window} hours.<div class="row" style="margin-top:8px"><a class="btn btn-line" href="${REFUND_PLAY_URL}" target="_blank" rel="noopener" data-purch="playpage">Ask Google Play for a refund</a></div></div>`
      : `<div class="card"><b>Why do you ask for a refund?</b>${REFUND_REASONS.map(([k, l]) => `<label style="display:block;margin:6px 0;min-height:44px"><input type="radio" name="refundWhy" value="${k}"> ${esc(l)}</label>`).join('')}<button data-purch="send">Send</button><div id="refundMsg" class="muted"></div></div>`;
    return;
  }
  if (a === 'playpage') { purchRec('refund play'); return; }
  if (a === 'send') {
    const why = (document.querySelector('input[name="refundWhy"]:checked') || {}).value;
    if (!why) { $('refundMsg').textContent = 'Pick one reason.'; return; }
    const { data } = await sb.rpc('refund_ask', { p_purchase: PURCH.open, p_reason: why });
    if (data === 'ok') { purchRec('refund us ' + why); await loadPurchases(); return; }
    $('refundMsg').textContent = data === 'play' ? 'Google Play handles refunds in the first hours: ask there.' : 'Not sent. Please try again.';
  }
});
// The owner's card: refund requests
async function loadRefunds() {
  const { data, error } = await sb.rpc('refund_requests_owner');
  if (error) { $('refundList').textContent = 'Not set up in the database yet (migration 0042).'; return; }
  const reasonWord = k => (REFUND_REASONS.find(x => x[0] === k) || [k, k])[1];
  todaySet('refunds', (data || []).filter(r => r.decision === 'waiting').length);   // SPEC-154
  $('refundList').innerHTML = (data || []).length ? '<table><tr><th>Asked</th><th>Order</th><th>Item</th><th>Total</th><th>Reason</th><th>Policy says</th><th></th></tr>' + data.map(r =>
    `<tr><td>${new Date(r.at).toLocaleString()}</td><td>${esc(r.order_id)}</td><td>${esc(r.product_name)}</td><td>${esc(moneyFmtWeb(r.total_cents, r.currency))}</td><td>${esc(reasonWord(r.reason))}</td><td>${r.in_policy === null ? 'Your call' : r.in_policy ? 'Refund' : 'Outside the policy'}</td>` +
    `<td>${r.decision === 'waiting' ? `<button class="secondary" data-refund="approved:${r.id}">Approve</button> <select data-refundwhy="${r.id}" aria-label="Reason to refuse"><option value="outside_policy">Outside the policy</option><option value="already_refunded_this_year">Already refunded this year</option><option value="used_or_received">Used or received</option><option value="not_found">Order not found</option><option value="other">Other</option></select> <button class="secondary" data-refund="refused:${r.id}">Refuse</button>`
      : esc(r.decision === 'approved' ? 'Approved: refund it in Play Console' : 'Refused (' + (r.refuse_reason || '') + ')')}</td></tr>`).join('') + '</table>' : '<span class="muted">No refund requests.</span>';
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-refund]'); if (!t) return;
  const [d, id] = t.dataset.refund.split(':');
  const why = d === 'refused' ? (document.querySelector(`[data-refundwhy="${id}"]`) || {}).value : null;
  const { data } = await sb.rpc('refund_decide', { p_request: Number(id), p_decision: d, p_reason: why });
  if (data) purchRec('decided ' + d);
  loadRefunds();
});
// ---- end of purchases ----
// ---- Purchase engine and AI costs (0.6.159, SPEC-082) ----
// Owner only (engine_owner and ai_costs_owner answer nothing to anyone else). Every number is a Market prices row (who,
// when, Undo, chart marker); accepting a pricing-check suggestion saves the product's talks the same way.
const ENGINE = { data: null, ai: null };
const centsOf = t => { const m = String(t || '').replace(/[^0-9.]/g, ''); return m ? Math.round(Number(m) * 100) : null; };
const SYNC_WORDS = { not_yet: 'Not set yet', ok: 'Set', no_key: 'Anthropic limit not synced: no Admin key yet. Set it in the Console.', no_access: 'Anthropic limit not synced: set it in the Console (Admin API access not granted yet).', failed: 'Anthropic limit not synced: set it in the Console.' };
async function loadEngine() {
  const [e, a] = await Promise.all([sb.rpc('engine_owner'), sb.rpc('ai_costs_owner')]);
  if (e.error || a.error) { $('engineProducts').textContent = $('aiCosts').textContent = 'Not set up in the database yet (migration 0043).'; return; }
  ENGINE.data = e.data; ENGINE.ai = a.data;
  const live = Number(marketNow.buy_live || 0) === 1;
  $('engineProducts').innerHTML = (live ? '' : '<div class="muted"><b>Offers are off</b> ("Offers in For grown-ups" is 0).</div>') + '<table><tr><th>Product</th><th>Kind</th><th>Game text</th><th>Google (Canada)</th><th>Offered</th></tr>' +
    (e.data.products || []).map(p => { const diff = p.play_price_cents !== null && centsOf(p.display_price) !== null && centsOf(p.display_price) !== p.play_price_cents;
      return `<tr><td>${esc(p.name)}<div class="muted">${esc(p.product_id)}${p.plan_id ? ' (' + esc(p.plan_id) + ')' : ''}: ${esc(p.gives)}</div></td><td>${p.kind === 'subs' ? 'Subscription' : p.kind === 'consumable' ? 'Consumable' : 'One-time'}</td><td>${esc(p.display_price || '')}</td>` +
        `<td>${p.play_price ? esc(p.play_price) + (diff ? ' <b style="color:#c0392b">Differs from the game\'s text</b>' : '') : '<span class="muted">Not read yet</span>'}</td><td>${Number(marketNow['prod_' + p.product_id + '_on'] || 0) === 1 ? 'Yes' : 'No'}</td></tr>`; }).join('') + '</table>' +
    `<div class="muted">Paid purchases: ${e.data.paid}. Gifts given: ${e.data.grants}. Subscriptions: ${Object.entries(e.data.subs || {}).map(([k, n]) => esc(k) + ' ' + n).join(', ') || 'none'}.</div>`;
  renderAi();
}
function renderAi() {
  const A = ENGINE.ai; if (!A) return;
  const fee = Number(marketNow.buy_fee ?? 15), cost = (A.models || []).reduce((s, m) => s + m.talks * m.per_talk, 0), n = (A.models || []).reduce((s, m) => s + m.talks, 0);
  const per = n ? cost / n : 0, lastN = (A.last_month || []).reduce((s, m) => s + m.talks, 0), lastPer = lastN ? (A.last_month || []).reduce((s, m) => s + m.talks * m.per_talk, 0) / lastN : per;
  const cap = A.cap || {}, capCad = Number(cap.cap_cad || marketNow.ai_base || 20), used = Number(A.month_cost || 0);
  const due = new Date().getDate() >= 1 && A.pricing_check !== A.month;
  const prods = (A.products || []).filter(p => p.talks > 0);
  const sug = p => p.per_talk !== null && lastPer > 0 ? Math.floor(p.price_cents * (1 - fee / 100) / 100 / lastPer / (p.kind === 'subs' ? 30 : 1)) : null;
  const sugPrice = p => p.talks > 0 && lastPer > 0 ? Math.ceil(p.talks * lastPer / (1 - fee / 100)) - 0.01 : null;
  const warn = [];
  todaySet('ai', { text: 'CAD ' + used.toFixed(2), sub: 'of the CAD ' + capCad.toFixed(2) + ' cap', wait: capCad > 0 && used >= capCad * Number(marketNow.ai_warn ?? 80) / 100 });   // SPEC-154
  if (capCad > 0 && used >= capCad * Number(marketNow.ai_warn ?? 80) / 100) warn.push('AI talks (Mirelo, castle chats, castle day plans) have used ' + Math.round(used / capCad * 100) + '% of this month\'s cap.');
  // 0082 (Nick, 13 Dec 2026): translations are their own number, against the translation job's own limit, never the AI cap
  const trUsd = Number(A.translate_usd || 0), trCap = Number(A.translate_cap ?? 20);
  todaySet('tr', { text: 'US$ ' + trUsd.toFixed(2), sub: 'of the US$ ' + trCap.toFixed(2) + ' translation limit', wait: trCap > 0 && trUsd >= trCap * Number(marketNow.ai_warn ?? 80) / 100 });
  if (cap.sync_state === 'ok' && cap.limit_usd_cents / 100 * Number(marketNow.ai_usd_cad ?? 1.4) < capCad) warn.push('Anthropic\'s monthly limit is below the game\'s AI cap.');
  if ((cap.sync_fails || 0) >= 2) warn.push('Anthropic\'s limit could not be set twice in a row.');
  $('aiCosts').innerHTML = (warn.length ? '<div style="color:#c0392b;font-weight:700">' + warn.map(esc).join('<br>') + '</div>' : '') +
    `<div><b>AI talks this month</b> (Mirelo, castle chats, castle day plans): CAD ${used.toFixed(2)} of the cap CAD ${capCad.toFixed(2)} (money kept from purchases with talks CAD ${Number(cap.kept_cad || 0).toFixed(2)}). ` +
    `Anthropic's limit: ${esc(SYNC_WORDS[cap.sync_state || 'not_yet'])}${cap.sync_state === 'ok' ? ' (US$ ' + (cap.limit_usd_cents / 100).toFixed(2) + ')' : ''}` +
    (cap.sync_state && cap.sync_state !== 'ok' ? ' <a href="https://platform.claude.com/settings/limits" target="_blank" rel="noopener"><button class="secondary">Open Anthropic billing</button></a>' : '') + '</div>' +
    `<div style="margin-top:6px"><b>Translations this month</b> (a separate number, not in the AI cap): US$ ${trUsd.toFixed(2)} of the translation limit US$ ${trCap.toFixed(2)}. Google's first 500,000 characters a month count as free.</div>` +
    '<div style="margin-top:6px"><b>Cost per talk, last 30 days</b>: ' + ((A.models || []).length ? A.models.map(m => esc(m.model) + ' CAD ' + Number(m.per_talk).toFixed(4) + ' (' + m.talks + ' talks)').join('; ') : 'no live talks yet') + '</div>' +
    // SPEC-138: a tutoring product (a plan's talks, the Tutoring pack) is compared with this month's cost of a tutoring talk
    // (Mirelo's talks, up to 12 turns), or the owner's planning cost (tutor_plan_cost) before there are any; Castle chats'
    // talk sparks with the cost of all AI talks
    '<table style="margin-top:6px"><tr><th>Product</th><th>Kind</th><th>Talks it gives</th><th>Cost per talk</th><th>Money kept per talk</th><th>Break-even</th></tr>' + (A.products || []).map(p => {
      const tut = A.kinds && A.kinds[p.product_id] === 'tutoring', pp = tut ? (A.tutor_per !== null && A.tutor_per !== undefined ? Number(A.tutor_per) : Number(marketNow.tutor_plan_cost ?? 0.13)) : per;
      const below = p.per_talk !== null && pp > 0 && p.per_talk < pp;
      const sugT = q => q.per_talk !== null && pp > 0 ? Math.floor(q.price_cents * (1 - fee / 100) / 100 / pp / (q.kind === 'subs' ? 30 : 1)) : null;
      return `<tr><td>${esc(p.name)}</td><td>${tut ? 'Tutoring talks' : 'Talk sparks'}</td><td>${p.talks ? p.talks + (p.kind === 'subs' ? ' a month' : '') : '<span class="muted">none</span>'}</td>` +
        `<td>${pp > 0 ? 'CAD ' + pp.toFixed(4) + (tut && (A.tutor_per === null || A.tutor_per === undefined) ? ' <span class="muted">(planning)</span>' : '') : '<span class="muted">-</span>'}</td><td>${p.per_talk !== null ? 'CAD ' + Number(p.per_talk).toFixed(4) : '<span class="muted">-</span>'}</td>` +
        `<td>${below ? '<b style="color:#c0392b">Below break-even</b>: ' + (tut ? sugT(p) : sug(p)) + (p.kind === 'subs' ? ' talks a day' : ' talks') + ' would break even' : p.per_talk !== null && pp > 0 ? 'Above' : '<span class="muted">-</span>'}</td></tr>`; }).join('') + '</table>' +
    (due && prods.length ? '<div class="card" style="margin:8px 0"><b>Pricing check due</b> (' + esc(A.month) + '). Last month\'s cost per talk: CAD ' + lastPer.toFixed(4) + '.<table>' + prods.map(p =>
      `<tr><td>${esc(p.name)}</td><td>Kept per talk CAD ${p.per_talk !== null ? Number(p.per_talk).toFixed(4) : '-'}</td><td>Suggested: ${sug(p) ?? '-'} ${p.kind === 'subs' ? 'talks a day' : 'talks'}${sugPrice(p) ? ', or a Google price of CAD ' + sugPrice(p).toFixed(2) + ' (set in Play Console)' : ''}</td>` +
      `<td>${sug(p) !== null ? `<button class="secondary" data-aiaccept="${esc(p.product_id)}:${sug(p)}">Accept</button>` : ''}</td></tr>`).join('') + '</table><button class="secondary" data-aiaccept="none">Leave as it is</button></div>' : '') +
    '<div style="margin-top:6px"><b>High usage, last 30 days</b> (more than ' + esc(marketNow.ai_high ?? 15) + '% above what their talks earned; shown only, nothing is sent or changed): ' +
    ((A.high || []).length ? '<table><tr><th>Family</th><th>Talks</th><th>AI cost</th><th>Talks earned</th><th>Over</th></tr>' + A.high.map(h => `<tr><td>${esc(h.family)}</td><td>${h.talks}</td><td>CAD ${Number(h.cost).toFixed(2)}</td><td>CAD ${Number(h.earned).toFixed(2)}</td><td>${h.over === null ? '-' : h.over + '%'}</td></tr>`).join('') + '</table>' : 'none') + '</div>';
  $('aiModel').value = A.model || ''; $('aiWorkspace').value = A.workspace || '';
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-aiaccept]');
  if (t) {
    const [id, n] = t.dataset.aiaccept.split(':');
    if (id !== 'none') {
      const { data } = await sb.from('market_settings').upsert([{ key: 'prod_' + id + '_talks', value: Number(n), changed_at: new Date().toISOString() }]).select('key,value');
      if (!data || !data.length) { $('aiTextMsg').textContent = 'Not saved.'; return; }
    }
    await sb.from('owner_text_settings').update({ value: ENGINE.ai.month, updated_at: new Date().toISOString() }).eq('key', 'pricing_check');
    await loadMarketPrices(); await loadEngine();
    $('aiTextMsg').textContent = id === 'none' ? 'Left as it is for this month.' : 'Saved. Listed with who, when and Undo in Market prices.';
    return;
  }
  if (e.target && e.target.id === 'aiTextSave') {
    const model = $('aiModel').value.trim(), ws = $('aiWorkspace').value.trim();
    if (!/^[a-z0-9.-]{3,60}$/.test(model) || (ws && !/^wrkspc_[A-Za-z0-9]+$/.test(ws))) { $('aiTextMsg').textContent = 'Not saved: check the model name and the workspace id (wrkspc_...).'; return; }
    const a = await sb.from('owner_text_settings').update({ value: model, updated_at: new Date().toISOString() }).eq('key', 'ai_model').select('key');
    const b = await sb.from('owner_text_settings').update({ value: ws, updated_at: new Date().toISOString() }).eq('key', 'ai_workspace').select('key');
    $('aiTextMsg').textContent = a.data && a.data.length && b.data && b.data.length ? 'Saved. Anthropic\'s limit follows within the hour.' : 'Not saved: only the owner\'s account can change this.';
  }
});
// ---- end of purchase engine and AI costs ----
// ---- Plan changes per week (SPEC-127, owner only) ----
// Counts only: moves up, moves down, cancels, undos, Lifetime over a monthly plan, two plans merged, and cancel reasons.
async function loadPlanCounts() {
  const { data, error } = await sb.rpc('plan_counts_owner');
  if (error) { $('planCounts').textContent = 'Not set up in the database yet (migration 0063).'; return; }
  const rows = data || [];
  $('planCounts').innerHTML = rows.length ? '<table><tr><th>Week of</th><th>Up</th><th>Down</th><th>Cancel</th><th>Undo</th><th>Lifetime</th><th>Merged</th><th>Costs too much</th><th>Not used enough</th><th>Child stopped</th><th>Other</th></tr>' +
    rows.map(r => `<tr><td>${esc(r.week)}</td>${['up', 'down', 'cancel', 'undo', 'lifetime', 'merge', 'cost', 'use', 'stopped', 'other'].map(k => `<td>${Number(r[k]) || 0}</td>`).join('')}</tr>`).join('') + '</table>' : 'No plan changes in the last 12 weeks.';
}
// ---- Staff lives, AI (0.6.256, SPEC-109) ----
// Owner only: staff_lives_owner and the staff_plans table answer nothing to anyone else. Pause is the Market prices row
// lives_on (who, when, Undo); Reject marks one plan, which games then do not use (the built-in lines instead).
const LIVES = { sum: null, rows: [] };
const LIVES_PHASE = { write: 'writing the plans', check: 'checking the lines', rewrite: 'writing failed plans again', recheck: 'checking them again', done: 'done', failed: 'failed', skipped: 'not run (paused or the AI cap reached)' };
async function loadLives() {
  const { data, error } = await sb.rpc('staff_lives_owner');
  if (error || !data) { $('livesSum').textContent = 'Not set up in the database yet (migration 0056).'; return; }
  LIVES.sum = data;
  const on = Number(marketNow.lives_on ?? 1) === 1;
  $('livesPause').textContent = on ? 'Pause' : 'Turn back on';
  $('livesModel').value = data.model || 'claude-haiku-5-5';
  const { data: runs } = await sb.from('ai_runs').select('at,ok,why').eq('job', 'staff-lives').order('at', { ascending: false }).limit(1);
  const last = runs && runs[0];
  $('livesAlert').textContent = (on ? '' : 'Paused: every castle uses the built-in lines. ') + (last && !last.ok ? 'The last run did not work on ' + new Date(last.at).toLocaleString() + ': ' + (last.why || 'no reason given') + '.' : '');
  $('livesSum').innerHTML = `<div><b>Cost</b>: CAD ${Number(data.cost_week).toFixed(2)} in the last 7 days, CAD ${Number(data.cost_month).toFixed(2)} this month (in the AI costs card too).</div>` +
    '<table style="margin-top:6px"><tr><th>Week (Monday)</th><th>Plans used</th><th>Not used</th><th>Rejected by you</th><th>Lines checked</th><th>Lines dropped</th></tr>' +
    ((data.weeks || []).length ? data.weeks.map(w => `<tr><td>${esc(w.week)}</td><td>${w.ok}</td><td>${w.unused}${w.draft ? ' (' + w.draft + ' still being checked)' : ''}</td><td>${w.rejected}</td><td>${w.checked}</td><td>${w.dropped}</td></tr>`).join('') : '<tr><td colspan="6" class="muted">No plans yet.</td></tr>') + '</table>' +
    '<div class="muted" style="margin-top:6px">Last runs: ' + ((data.jobs || []).length ? data.jobs.slice(0, 4).map(j => esc(j.week) + ' ' + esc(LIVES_PHASE[j.phase] || j.phase) + ' (' + (j.source === 'weekly' ? 'schedule' : 'your button') + ', ' + esc(new Date(j.updated_at).toLocaleString()) + ')').join('; ') : 'none') + '</div>';
  const weeks = (data.weeks || []).map(w => w.week), sel = $('livesWeek'), was = sel.value;
  sel.innerHTML = weeks.map(w => `<option>${esc(w)}</option>`).join('');
  if (weeks.includes(was)) sel.value = was;
  await loadLivesWeek();
}
async function loadLivesWeek() {
  const week = $('livesWeek').value;
  if (!week) { $('livesTable').innerHTML = ''; return; }
  const { data, error } = await sb.from('staff_plans').select('size,style,day,variant,status,rejected,lines_total,lines_checked,lines_dropped,plan').eq('week', week).order('size').order('style').order('day').order('variant');
  if (error) { $('livesTable').innerHTML = '<tr><td class="muted">' + esc(error.message) + '</td></tr>'; return; }
  LIVES.rows = data || [];
  const styles = ['Fortress', 'Fairy-tale', 'Palace'], days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], sizes = { tower: 'Tower house', castle: 'Castle', great: 'Great castle' };
  $('livesTable').innerHTML = '<tr class="muted"><td>Castle</td><td>Style</td><td>Day</td><td>Plan</td><td>Story</td><td>State</td><td>Lines kept</td><td></td></tr>' + LIVES.rows.map((r, i) =>
    `<tr><td>${sizes[r.size]}</td><td>${styles[r.style]}</td><td>${days[r.day]}</td><td>${r.variant + 1}</td><td>${esc((r.plan && r.plan.e) || '')}</td>` +
    `<td>${r.rejected ? '<b>Rejected</b>' : r.status === 'ok' ? 'Used' : r.status === 'draft' ? 'Being checked' : 'Not used'}</td><td>${r.lines_total - r.lines_dropped} of ${r.lines_total}</td>` +
    `<td><button class="secondary" data-livesread="${i}">Read</button> <button class="secondary" data-livesrej="${i}">${r.rejected ? 'Put back' : 'Reject'}</button></td></tr>`).join('');
}
$('livesWeek').addEventListener('change', () => loadLivesWeek().catch(() => {}));
$('livesTable').addEventListener('click', async e => {
  const rd = e.target.closest('[data-livesread]'), rj = e.target.closest('[data-livesrej]');
  if (rd) {
    const r = LIVES.rows[Number(rd.dataset.livesread)], p = r && r.plan;
    $('livesPlan').innerHTML = p ? `<b>Story: ${esc(p.e)}</b><table>` + (p.s || []).map((x, i) => x ? `<tr><td>${i}. ${esc(x.j)}</td><td>${esc((x.a || []).join(', '))}</td><td>${(x.l || []).map(t => '&ldquo;' + esc(t) + '&rdquo;').join('<br>')}</td></tr>` : '').join('') + '</table>' : '';
  }
  if (rj) {
    const r = LIVES.rows[Number(rj.dataset.livesrej)];
    const { data, error } = await sb.from('staff_plans').update({ rejected: !r.rejected }).match({ week: $('livesWeek').value, size: r.size, style: r.style, day: r.day, variant: r.variant }).select('rejected');
    $('livesMsg').textContent = error ? 'Not done: ' + error.message : data && data.length ? (r.rejected ? 'Put back.' : 'Rejected: that castle and day uses the built-in lines.') + ' Games take it up the next time they ask.' : 'Not done: only the owner\'s account can do this.';
    loadLives().catch(() => {});
  }
});
const livesRun = async week => {
  $('livesMsg').textContent = 'Starting a run. The plans are written within a few hours (Anthropic\'s batches), then checked...';
  const { data, error } = await sb.functions.invoke('staff-lives', { body: { action: 'run', week } });
  $('livesMsg').textContent = !error && data && data.ok ? 'Started: ' + data.plans + ' plans for the week of ' + data.started + '. This card shows the steps as they finish.' :
    'Not started' + (data && data.error === 'busy' ? ': a run is still going.' : data && data.error === 'paused' ? ': Staff lives is paused.' : data && data.error === 'cap' ? ': the AI cap is reached this month.' : data && data.error === 'no key' ? ': the Anthropic key is not set in Supabase yet.' : data && data.why ? ': ' + data.why : ': the function is not set up yet, or it failed.');
  loadLives().catch(() => {});
};
$('livesRunThis').addEventListener('click', () => livesRun('this'));
$('livesRunNext').addEventListener('click', () => livesRun('next'));
$('livesPause').addEventListener('click', async () => {
  const on = Number(marketNow.lives_on ?? 1) === 1;
  const { data, error } = await sb.from('market_settings').upsert([{ key: 'lives_on', value: on ? 0 : 1, changed_at: new Date().toISOString() }]).select('key');
  $('livesMsg').textContent = error || !data || !data.length ? 'Not saved: only the owner\'s account can change this.' : on ? 'Paused: games use the built-in lines from their next ask. Listed with who, when and Undo in Market prices.' : 'Turned back on.';
  await loadMarketPrices(); loadLives().catch(() => {});
});
$('livesModelSave').addEventListener('click', async () => {
  const model = $('livesModel').value.trim();
  if (!/^[a-z0-9.-]{3,60}$/.test(model)) { $('livesMsg').textContent = 'Not saved: check the model name.'; return; }
  const { data } = await sb.from('owner_text_settings').update({ value: model, updated_at: new Date().toISOString() }).eq('key', 'lives_model').select('key');
  $('livesMsg').textContent = data && data.length ? 'Saved. The next run uses it; set its prices in Market prices.' : 'Not saved: only the owner\'s account can change this (or migration 0056 is not applied yet).';
});
// ---- end of staff lives ----
// ---- Languages and translations (0.6.263, SPEC-117) ----
// Owner only: tr_owner, tr_review, tr_set and tr_undo answer nothing to anyone else (migration 0059). Turning a language on or
// off is its Market prices row (lang_fr, lang_es: who, when and Undo there, and a mark on the chart); the database refuses
// "on" until every safety line is approved by a person.
const TR = { sum: null, rows: [], offset: 0, set: {} };
const TR_STATE = { ai: 'AI', checked: 'Checked by AI', held: 'Held by a check', approved: 'Approved by a person' };
const TR_LANGS = { fr: 'Français', es: 'Español' };
const TR_NUMS = { trPriceIn: 'tr_price_in', trPriceOut: 'tr_price_out', trCheckIn: 'tr_check_price_in', trCheckOut: 'tr_check_price_out', trCap: 'tr_cap_month' };
async function loadLangCard() {
  const { data, error } = await sb.rpc('tr_owner');
  if (error || !data) { $('langSum').textContent = 'Not set up in the database yet (migration 0059).'; return; }
  TR.sum = data;
  const { data: rows } = await sb.from('market_settings').select('key,value').or('key.like.lang_%,key.like.tr_%');
  TR.set = Object.fromEntries((rows || []).map(r => [r.key, Number(r.value)]));
  for (const [id, k] of Object.entries(TR_NUMS)) if (TR.set[k] !== undefined) $(id).value = TR.set[k];
  $('trBatch').checked = TR.set.tr_batch !== 0;
  $('trModel').value = (data.models && data.models.tr_model) || 'claude-sonnet-5-5';
  $('trCheckModel').value = (data.models && data.models.tr_check_model) || 'claude-haiku-5-5';
  const cap = TR.set.tr_cap_month ?? 20, spent = Number(data.cost_month_usd || 0), last = (data.jobs || [])[0];
  $('langAlert').textContent = (spent >= cap ? 'The monthly limit is reached (US$ ' + spent.toFixed(2) + ' of ' + cap + '): new lines stay in English until the 1st, or raise the limit. ' : '') +
    (last && last.phase === 'failed' ? 'The last run did not work: ' + (last.why || 'no reason given') + '. ' : '') + (last && last.phase === 'skipped' ? 'The last run did not start: ' + (last.why || '') + '.' : '');
  const L = data.langs || {};
  todaySet('lang', Object.keys(TR_LANGS).reduce((a, l) => a + Number((L[l] || {}).checked || 0) + Number((L[l] || {}).held || 0), 0));   // SPEC-154: checked by AI or held, waiting for a person
  $('langSum').innerHTML = '<table><tr><th>Language</th><th>For players</th><th>AI</th><th>Checked by AI</th><th>Held</th><th>Approved</th><th>Safety lines waiting</th><th>English changed</th><th></th></tr>' +
    Object.entries(TR_LANGS).map(([l, name]) => { const x = L[l] || {}, on = TR.set['lang_' + l] === 1;
      return `<tr><td>${name}</td><td>${on ? '<b>On</b>' : 'Off'}</td><td>${x.ai || 0}</td><td>${x.checked || 0}</td><td>${x.held || 0}</td><td>${x.approved || 0}</td><td>${x.safety_waiting || 0} of ${x.safety || 0}</td><td>${x.stale || 0}</td>` +
        `<td><button class="secondary" data-langon="${l}">${on ? 'Turn off' : 'Turn on'}</button></td></tr>`; }).join('') + '</table>' +
    `<div class="muted" style="margin-top:6px">Cost this month: US$ ${spent.toFixed(2)} of the US$ ${cap} limit. Last runs: ` +
    ((data.jobs || []).length ? data.jobs.slice(0, 4).map(j => esc(j.phase) + ' ' + j.lines + ' lines (' + (j.source === 'schedule' ? 'schedule' : 'your button') + ', ' + esc(new Date(j.updated_at).toLocaleString()) + (j.why ? ', ' + esc(j.why) : '') + ')').join('; ') : 'none yet') + '</div>';
  $('trLog').innerHTML = '<tr class="muted"><td>When</td><td>Line</td><td>Before</td><td>After</td><td></td></tr>' + ((data.changes || []).map(c =>
    `<tr><td>${esc(new Date(c.at).toLocaleString())}</td><td>${esc(c.lang)} ${esc(c.key)}</td><td>${esc(c.old_text || '')} <span class="muted">(${esc(TR_STATE[c.old_state] || c.old_state || '')})</span></td>` +
    `<td>${esc(c.new_text || '')} <span class="muted">(${esc(TR_STATE[c.new_state] || c.new_state || '')}${c.who === 'undo' ? ', Undo' : ''})</span></td><td>${c.old_text !== null ? `<button class="secondary" data-trundo="${c.id}">Undo</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No changes yet.</td></tr>');
  await loadTrReview();
  await loadFrCheck();
}
// French list check (SPEC-122 version 3): fr_checks (migration 0067) answers only the owner; fr_check_decide is owner only
const FRC = { rows: [] };
const FRC_STATE = { flagged: 'Flagged', fixed: 'Fixed (goes into the list at the next release)', dropped: 'Dropped (left out at the next release)', kept: 'Kept (the check was wrong)', checked: 'Checked' };
async function loadFrCheck() {
  const { data: all, error } = await sb.from('fr_checks').select('state').limit(5000);
  if (error) { $('frChkSum').textContent = 'Not set up in the database yet (migration 0067).'; return; }
  const n = {}; for (const r of all || []) n[r.state] = (n[r.state] || 0) + 1;
  $('frChkSum').textContent = (all || []).length ? Object.keys(FRC_STATE).map(k => FRC_STATE[k].split(' (')[0] + ': ' + (n[k] || 0)).join('. ') + '.' + (n.flagged ? ' French cannot be offered to players until no entry is flagged.' : '') : 'The check has not run yet (it runs with the translate job every 30 minutes).';
  const { data } = await sb.from('fr_checks').select('file,french,english,spanish,back_en,back_es,state,why,fix').eq('state', $('frChkFilter').value).order('file').order('french').limit(200);
  FRC.rows = data || [];
  $('frChkTable').innerHTML = '<tr class="muted"><td>List</td><td>French</td><td>List says</td><td>Translated back</td><td>Why</td><td></td></tr>' + (FRC.rows.length ? FRC.rows.map((r, i) =>
    `<tr><td>${esc(r.file)}</td><td>${esc(r.french)}${r.fix ? '<div><b>Fix:</b> ' + esc(r.fix) + '</div>' : ''}</td><td>${esc(r.english)}${r.spanish ? '<div class="muted">' + esc(r.spanish) + '</div>' : ''}</td>` +
    `<td>${esc(r.back_en)}<div class="muted">${esc(r.back_es)}</div></td><td>${esc(r.why)}</td><td>` +
    (r.state === 'flagged' ? `<textarea data-frcfix="${i}" rows="2" style="width:100%;min-width:140px" placeholder="New French">${esc(r.french)}</textarea><button class="secondary" data-frc="${i}:fixed">Fix</button> <button class="secondary" data-frc="${i}:dropped">Drop</button> <button class="secondary" data-frc="${i}:kept">Keep</button>`
      : r.state === 'checked' ? '' : `<button class="secondary" data-frc="${i}:flagged">Undo</button>`) + '</td></tr>').join('') : '<tr><td colspan="6" class="muted">Nothing here.</td></tr>');
}
$('frChkFilter').addEventListener('change', () => { loadFrCheck().catch(() => {}); });
$('frChkTable').addEventListener('click', async e => {
  const b = e.target.closest('[data-frc]'); if (!b) return;
  const [i, state] = b.dataset.frc.split(':'), r = FRC.rows[Number(i)];
  if (!r) return;
  const fix = state === 'fixed' ? (document.querySelector(`[data-frcfix="${i}"]`).value || '').trim() : null;
  if (state === 'fixed' && (!fix || fix === r.french)) { $('frChkMsg').textContent = 'Not saved: write the new French first.'; return; }
  const { data, error } = await sb.rpc('fr_check_decide', { p_file: r.file, p_french: r.french, p_state: state, p_fix: fix });
  $('frChkMsg').textContent = error || !data ? 'Not saved: only the owner\'s account can do this.' : 'Saved: ' + FRC_STATE[state].split(' (')[0] + '.';
  loadFrCheck().catch(() => {});
});
async function loadTrReview() {
  const { data, error } = await sb.rpc('tr_review', { p_lang: $('trLang').value, p_filter: $('trFilter').value, p_q: $('trFind').value.trim(), p_offset: TR.offset });
  if (error) { $('trTable').innerHTML = '<tr><td class="muted">' + esc(error.message) + '</td></tr>'; return; }
  TR.rows = data || [];
  $('trTable').innerHTML = '<tr class="muted"><td>Key</td><td>English</td><td>Translation</td><td>State</td><td></td></tr>' + (TR.rows.length ? TR.rows.map((r, i) =>
    `<tr><td>${esc(r.key)}${r.safety ? ' <b>(safety)</b>' : ''}</td><td>${esc(r.en)}</td><td><textarea data-trtext="${i}" rows="2" style="width:100%;min-width:180px">${esc(r.text)}</textarea></td>` +
    `<td>${esc(TR_STATE[r.state] || r.state)}${r.note ? '<div class="muted">' + esc(r.note) + '</div>' : ''}</td>` +
    `<td><button class="secondary" data-trok="${i}">Approve</button> <button class="secondary" data-trsave="${i}">Save my words</button></td></tr>`).join('') : '<tr><td colspan="5" class="muted">Nothing here.</td></tr>');
}
for (const id of ['trLang', 'trFilter']) $(id).addEventListener('change', () => { TR.offset = 0; loadTrReview().catch(() => {}); });
$('trFind').addEventListener('change', () => { TR.offset = 0; loadTrReview().catch(() => {}); });
$('trMore').addEventListener('click', () => { TR.offset = TR.rows.length < 50 ? 0 : TR.offset + 50; loadTrReview().catch(() => {}); });
$('trTable').addEventListener('click', async e => {
  const ok = e.target.closest('[data-trok]'), sv = e.target.closest('[data-trsave]');
  if (!ok && !sv) return;
  const i = Number((ok || sv).dataset.trok ?? (ok || sv).dataset.trsave), r = TR.rows[i];
  const text = sv ? document.querySelector(`[data-trtext="${i}"]`).value.trim() : null;
  if (sv && !text) { $('langMsg').textContent = 'Not saved: the line is empty.'; return; }
  const { data, error } = await sb.rpc('tr_set', { p_key: r.key, p_lang: $('trLang').value, p_text: text });
  $('langMsg').textContent = error || !data ? 'Not saved: only the owner\'s account can do this.' : (sv ? 'Saved your words' : 'Approved') + ': ' + r.key + '. Players see it after the next release. Listed below with Undo.';
  loadLangCard().catch(() => {});
});
$('trLog').addEventListener('click', async e => {
  const u = e.target.closest('[data-trundo]'); if (!u) return;
  const { data } = await sb.rpc('tr_undo', { p_id: Number(u.dataset.trundo) });
  $('langMsg').textContent = data ? 'Undone.' : 'Not undone.';
  loadLangCard().catch(() => {});
});
$('langSum').addEventListener('click', async e => {
  const b = e.target.closest('[data-langon]'); if (!b) return;
  const l = b.dataset.langon, on = TR.set['lang_' + l] === 1;
  const { data, error } = await sb.from('market_settings').upsert([{ key: 'lang_' + l, value: on ? 0 : 1, changed_at: new Date().toISOString() }]).select('key');
  $('langMsg').textContent = error ? (/not ready/.test(error.message) ? 'Not turned on: every safety line must be approved by a person first (Show: Safety lines waiting).' : 'Not saved: ' + error.message) :
    !data || !data.length ? 'Not saved: only the owner\'s account can change this.' : on ? TR_LANGS[l] + ' is off for players from their next start.' : TR_LANGS[l] + ' is on: players whose device is set to it, or who pick it in Settings, get it from their next start (within 5 minutes). Listed with who, when and Undo in Market prices.';
  loadLangCard().catch(() => {});
});
$('trModelSave').addEventListener('click', async () => {
  const m = $('trModel').value.trim(), c = $('trCheckModel').value.trim();
  if (!/^[a-z0-9.-]{3,60}$/.test(m) || !/^[a-z0-9.-]{3,60}$/.test(c)) { $('langMsg').textContent = 'Not saved: check the model names.'; return; }
  const now = new Date().toISOString();
  const a = await sb.from('owner_text_settings').update({ value: m, updated_at: now }).eq('key', 'tr_model').select('key');
  const b = await sb.from('owner_text_settings').update({ value: c, updated_at: now }).eq('key', 'tr_check_model').select('key');
  $('langMsg').textContent = a.data && a.data.length && b.data && b.data.length ? 'Saved. The next run uses them; set their prices here.' : 'Not saved: only the owner\'s account can change this.';
});
$('trNumSave').addEventListener('click', async () => {
  const rows = [], now = new Date().toISOString();
  for (const [id, k] of Object.entries(TR_NUMS)) { const v = Number($(id).value); if (!Number.isFinite(v) || v < 0 || v > 100000) { $('langMsg').textContent = 'Not saved: check the numbers.'; return; } if (v !== TR.set[k]) rows.push({ key: k, value: v, changed_at: now }); }
  const b = $('trBatch').checked ? 1 : 0; if (b !== (TR.set.tr_batch ?? 1)) rows.push({ key: 'tr_batch', value: b, changed_at: now });
  if (!rows.length) { $('langMsg').textContent = 'Nothing changed.'; return; }
  const { data, error } = await sb.from('market_settings').upsert(rows).select('key');
  $('langMsg').textContent = error || !data || !data.length ? 'Not saved: only the owner\'s account can change this.' : 'Saved. Listed with who, when and Undo in Market prices.';
  loadLangCard().catch(() => {});
});
$('trRun').addEventListener('click', async () => {
  $('langMsg').textContent = 'Starting...';
  const { data, error } = await sb.functions.invoke('translate', { body: { action: 'run' } });
  $('langMsg').textContent = !error && data && data.ok ? (data.started ? 'Started: ' + data.started + ' lines. With Batch on, results come within a day; this card shows the steps as they finish.' : data.waiting === 'batch' ? 'A run is still going.' : data.lines ? 'Done: ' + data.lines + ' lines.' : 'Nothing to translate: every line is done.') :
    'Not started' + (data && data.error === 'busy' ? ': a run is still going.' : data && data.error === 'cap' ? ': the monthly limit is reached.' : data && data.error === 'no key' ? ': the Anthropic key is not set in Supabase.' : data && data.why ? ': ' + data.why : ': the function is not set up yet, or it failed.');
  loadLangCard().catch(() => {});
});
// ---- end of languages and translations ----

// ---- Supporters (0.6.160, SPEC-083): owner only (supporters_owner and the free grants answer nothing to anyone else) ----
const SUP_REASONS = { cost: "Can't afford it", school: 'School', tester: 'Tester', other: 'Other' };
async function loadSupporters() {
  const { data, error } = await sb.rpc('supporters_owner');
  if (error || !data) { $('supOwner').textContent = 'Not set up in the database yet (migration 0044).'; return; }
  $('supOwner').innerHTML = `<div>Lifetime: ${data.lifetime}. Monthly: ${data.monthly}. Free: ${(data.free || []).filter(f => !f.ended && (!f.until || new Date(f.until) > new Date())).length}. Extra saves held after the end: ${data.held}.</div>` +
    ((data.free || []).length ? '<table style="margin-top:6px"><tr><th>Account</th><th>Reason</th><th>From</th><th>Until</th><th>Ended</th></tr>' + data.free.map(f =>
      `<tr><td>${esc(f.email)}</td><td>${esc(SUP_REASONS[f.reason] || f.reason)}</td><td>${new Date(f.from).toLocaleDateString()}</td><td>${f.until ? new Date(f.until).toLocaleDateString() : 'No end'}</td><td>${f.ended ? new Date(f.ended).toLocaleDateString() : ''}</td></tr>`).join('') + '</table>' : '');
}
document.addEventListener('click', async e => {
  if (!e.target || (e.target.id !== 'supGrant' && e.target.id !== 'supEnd')) return;
  const email = $('supEmail').value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $('supMsg').textContent = 'Type the grown-up\'s sign-in address.'; return; }
  const { data } = e.target.id === 'supGrant'
    ? await sb.rpc('supporter_free_set', { p_email: email, p_until: $('supUntil').value || null, p_reason: $('supReason').value })
    : await sb.rpc('supporter_free_end', { p_email: email });
  $('supMsg').textContent = data === 'ok' ? (e.target.id === 'supGrant' ? 'Free Supporter given.' : 'Free Supporter ended.') : data === 'not_found' ? 'No account with that address (they must sign in once first).' : 'Not saved.';
  if (data === 'ok') { $('supEmail').value = ''; loadSupporters(); }
});
// ---- end of supporters ----
// ---- Reset a game's grown-up PIN (0.6.156, SPEC-079 part D) ----
// The grown-up types the reset code shown on the game's Forgot the PIN? card and gets an unlock code to type in the game.
// Only for a device where this grown-up's account signed in before (the database checks it: pin_portal_unlock).
document.addEventListener('click', async e => {
  if (!e.target || e.target.id !== 'pinPortalMake') return;
  const code = $('pinPortalCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  $('pinPortalOut').textContent = ''; $('pinPortalMsg').textContent = '';
  if (!/^[A-Z0-9]{8}$/.test(code)) { $('pinPortalMsg').textContent = 'A reset code has 8 letters and numbers.'; return; }
  const { data, error } = await sb.rpc('pin_portal_unlock', { p_reset: code });
  if (error || !data || data === 'sign_in') { $('pinPortalMsg').textContent = 'Please sign in again to do this.'; return; }
  if (data === 'not_linked') { $('pinPortalMsg').textContent = 'This game is not connected to your account yet. Sign in on the game once, or write to support.'; return; }
  moneyRec('reset_portal_made');
  $('pinPortalOut').textContent = data;
  $('pinPortalMsg').textContent = 'Type this unlock code on the game\'s Forgot the PIN? card, then choose a new PIN. It works once.';
  $('pinPortalCode').value = '';
});
async function portalStart() {
  try { PORTAL = await (await fetch('/data/portal.json', { cache: 'no-cache' })).json(); } catch (e) { portalRec('fail', 'all'); }
  await funnelPlans().catch(() => null);   // SPEC-138: the plans' tutoring row, before any plan is drawn
  try {
    const { data } = await sb.from('market_settings').select('key,value').in('key', ['portal_lines', 'portal_days', 'refund_window_hours', 'purchase_lines', 'buy_live', 'web_pay', 'glance_old_days', 'badge_quiz_1', 'badge_quiz_2', 'badge_quiz_3', 'badge_quiz_4', 'badge_quiz_5']);
    const bq = {};
    for (const r of data || []) { if (r.key === 'buy_live') PORTAL_CFG.buyLive = Number(r.value); if (r.key === 'web_pay') PORTAL_CFG.webPay = FROM_APP ? 0 : Number(r.value); if (r.key === 'glance_old_days' && r.value >= 1 && r.value <= 90) PORTAL_CFG.oldDays = Number(r.value); if (/^badge_quiz_\d$/.test(r.key)) bq[r.key] = Number(r.value); }
    if (Object.keys(bq).length) PORTAL_CFG.badges = [1, 2, 3, 4, 5].map((i, j) => bq['badge_quiz_' + i] || PORTAL_CFG.badges[j]);   // SPEC-098: the same steps as the game's Badges
    for (const r of data || []) { if (r.key === 'portal_lines' && r.value >= 2 && r.value <= 20) PORTAL_CFG.lines = r.value; if (r.key === 'portal_days' && r.value >= 30 && r.value <= 365) PORTAL_CFG.days = r.value;
      if (r.key === 'refund_window_hours' && r.value >= 1 && r.value <= 168) PURCH.window = Number(r.value); if (r.key === 'purchase_lines' && r.value >= 2 && r.value <= 20) PURCH.shown = Number(r.value); }   // SPEC-080
  } catch (e) {}
  actShown = PORTAL_CFG.lines;
  await moneyLoad();   // SPEC-079
}
// ---- end of the parent portal ----
// ---- Sign-in with a second step (0.6.150, SPEC-068) ----
// Every grown-up account needs a second step on the website: an authenticator app (the sign-in service's own, aal2) or a
// code we email (only when step 1 was Google: two codes to one inbox are one step). 10 backup codes, Trust this device for
// 30 days, asked again before anything less safe, Account security (devices, sign out, recent sign-ins) and the owner's
// Sign-in help. The rules live in the database (migration 0038) and the server function parent-signin; this page asks them.
// Codes and keys are never kept here or in a record. The game is not changed: there the PIN (SPEC-061) is the check.
// Note: the database still answers a sign-in that has only step 1, because the game signs in that way (behind its PIN).
// While the step-2 screen is open for this account, an auth event must not start it over (0.6.207)
const s2Keep = session => !!(s2 && s2.uid && session && session.user && s2.uid === session.user.id);
let s2 = null;                                   // { status, mode: 'choose'|'app'|'email'|'backup'|'setup-app'|'setup-email'|'codes'|'again', ... }
const S2_MARK_KEY = 'drenerics.deviceMark';
const signinDevice = () => portalDevice();
function deviceMark() {
  let m = null;
  try { m = localStorage.getItem(S2_MARK_KEY); } catch (e) {}
  if (!/^[0-9a-f]{32}$/.test(m || '')) { m = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); try { localStorage.setItem(S2_MARK_KEY, m); } catch (e) {} }
  return m;
}
// parent_signin records (for Insights' chart): the outcome and the kind of device only
function signRec(outcome) { try { sb.from('game_events').insert({ kind: 'parent_signin', version: 'web', detail: `${outcome} web ${signinDevice()}` }).then(() => {}, () => {}); } catch (e) {} }
let s2Status = null;
async function step2Status() { const { data, error } = await sb.rpc('step2_status'); if (error) throw error; s2Status = data; return data; }
const portalProtectionWords = st => !st ? '' : st.method === 'app' ? 'Two-step sign-in is on: an authenticator app.' : st.method === 'email' ? 'Two-step sign-in is on: a code we email you.' : 'Two-step sign-in is not set up yet.';
// Called by load(): true when this sign-in may open the portal
async function step2Gate(session) {
  let st;
  try { st = await step2Status(); } catch (e) { show('step2'); $('step2Body').innerHTML = '<div class="err">The sign-in check is not available right now. Please try again in a minute.</div><button data-s2="retry">Try again</button>'; return false; }
  const sid = (() => { try { return JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id; } catch (e) { return ''; } })();
  try { if (sessionStorage.getItem('drenerics.step1') !== sid) { sessionStorage.setItem('drenerics.step1', sid); const how = st.step1_email ? 'step 1 email' : 'step 1 google'; sb.rpc('signin_note', { p_outcome: how, p_device: signinDevice() }); signRec(how); } } catch (e) {}
  if (st.done) return true;
  // 0.6.215 (Nick, 9 Dec 2026: "Fully optional"): a grown-up who has not turned on a second step goes straight in; it is
  // turned on (or not) in Account, Sign-in and security. Once on, it is asked on each new device as before.
  if (!st.method) { s2Status.done = true; return true; }
  if (st.method) { const { data: ok } = await sb.rpc('device_check', { p_mark: deviceMark(), p_device: signinDevice() }); if (ok) { signRec('signed in'); s2Status.done = true; return true; } }
  s2 = { status: st, mode: !st.method ? 'choose' : st.method === 'app' ? 'app' : 'email', trust: true, msg: '', who: session.user.email || '', uid: session.user.id };
  show('step2'); drawStep2();
  if (st.method === 'app') s2AppEntry();   // 11 Dec 2026: name the entry to open in the app
  return false;
}
// 0.6.181 (Nick's report of 6 Dec 2026): the sign-in service gives the QR as an SVG picture (raw, or a data: address with the
// SVG's quotes and angle brackets left in). Written straight into src="..." it broke the tag. Always hand over an encoded data: address.
const qrSrc = q => {
  q = String(q || '');
  const svg = q.startsWith('<') ? q : /^data:image\/svg\+xml[^,]*,\s*</.test(q) ? q.slice(q.indexOf(',') + 1) : null;
  return esc(svg !== null ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) : q);
};
// ---- Which app entry to open (website, after 0.6.300, Nick's report of 11 Dec 2026) ----
// "Second step / Type the 6 numbers from your authenticator app" did not say that this was set up earlier, nor which entry
// in the app to open. The set-up's key keeps the time it was made in its friendly name ("Drenerics parent portal <ms>"),
// the same moment as the entry's name (totpIssuer, since 0.6.210), so the page can name the entry and the day. Nothing is sent.
const S2_NAMED_SINCE = Date.UTC(2026, 11, 9);   // set-ups before 0.6.210 have an entry called just "Drenerics"
function s2EntryOf(f) {
  const m = /^Drenerics parent portal (\d{12,14})$/.exec((f && f.friendly_name) || '');
  const ms = m ? Number(m[1]) : Date.parse((f && f.created_at) || '');
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms), M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return { since: `${d.getDate()} ${M[d.getMonth()]} ${d.getFullYear()}`, name: m && ms >= S2_NAMED_SINCE ? totpIssuer(d) : null };
}
async function s2AppEntry() {
  const keep = s2;
  try {
    const { data: f } = await sb.auth.mfa.listFactors();
    const v = ((f && f.totp) || []).filter(x => x.status === 'verified').pop();
    const e = v && s2EntryOf(v);
    if (e && s2 === keep && keep.mode === 'app') { keep.entry = e; drawStep2(); }
  } catch (e) {}
}
const s2AppHelp = () => {
  const e = s2.entry;
  return `<div style="margin:8px 0">You turned on two-step sign-in with an authenticator app${e ? ` on ${esc(e.since)}` : ' earlier'}, so on a new device the parent portal asks for the 6 numbers it shows.</div>` +
    `<ol style="padding-left:20px;margin:6px 0"><li>On your phone, open your authenticator app (for example Google Authenticator or Microsoft Authenticator).</li>` +
    `<li>Find the entry called ${e && e.name ? `<b>${esc(e.name)}</b>` : '<b>Drenerics</b>'}. If there are several Drenerics entries, use ${e && e.name ? 'that one' : 'the newest'}.</li>` +
    `<li>Type the 6 numbers it shows now, then Continue. They change every 30 seconds.</li></ol>`;
};
const S2_NO_PHONE = '<div class="muted" style="margin-top:10px">Phone not with you? Use one of the backup codes you saved when you turned this on. Lost the phone and the codes? Tap I lost my phone.</div>';
// ---- end of which app entry to open ----
const s2Btn = (act, label, sec) => `<button data-s2="${act}"${sec ? ' class="secondary"' : ''}>${label}</button>`;
const s2Code = (id, ph = '6 numbers') => `<input id="${id}" inputmode="numeric" autocomplete="one-time-code" maxlength="12" placeholder="${ph}" style="max-width:200px;font-size:20px;letter-spacing:3px">`;
const s2Trust = () => `<label class="muted" style="display:flex;align-items:center;gap:8px;margin-top:8px;cursor:pointer"><input type="checkbox" id="s2trust" style="width:auto;min-height:0;margin:0;flex:none"${s2.trust ? ' checked' : ''}> Trust this device for ${(s2.status && s2.status.trust_days) || 30} days</label>`;
function drawStep2() {
  // 0.6.211 (Nick, 9 Dec 2026: "Can we not have it lock"): no lock while the app is being set up. The rest guards against
  // guessing a code at sign-in; in the set-up the grown-up holds the new key, so there is nothing to guess.
  const st = s2.status, rest = !!st.method && s2.mode !== 'setup-app' && st.rest_until && Date.parse(st.rest_until) > Date.now();
  let h = s2.mode === 'again' ? '<h2 style="margin:0 0 6px">Please confirm it is you</h2><div class="muted">This makes things less safe, so we ask for your second step again.</div>' : '<h2 style="margin:0 0 6px">Second step</h2>' +
    // 0.6.181 (Nick's report of 6 Dec 2026): coming from the game, the grown-up is already signed in; say so, so this step does not look like a second sign-in
    (s2.who && s2.mode !== 'codes' ? `<div class="muted" id="s2who">You are signed in as ${esc(s2.who)}. The parent portal asks for one more step on each new device, to keep your family's settings safe.${s2.mode === 'email' ? ' You chose an emailed code when you set this step up.' : ''}</div>` : '');
  if (rest) h += '<div style="margin:10px 0">Too many tries. Please try again a little later.</div>';
  else if (s2.mode === 'choose') {
    h += '<div style="margin:8px 0">Choose your second step. You use it each time you sign in on a new device.</div>' +
      `<div class="card"><b>Authenticator app</b> <span class="muted">(the stronger of the two)</span><div class="muted">Google Authenticator, Microsoft Authenticator, or one you already use.</div><div style="margin-top:8px">${s2Btn('setup-app', 'Set up the app')}</div></div>` +
      (st.step1_email ? '<div class="muted">You already used your email for step 1, so step 2 is the app.</div>'
        : `<div class="card"><b>Code sent to my email</b><div class="muted">We email you a second 6-digit code each time.</div><div style="margin-top:8px">${s2Btn('setup-email', 'Use an emailed code', true)}</div></div>`);
  } else if (s2.mode === 'setup-app') {
    h += '<ol style="padding-left:20px"><li>Get an authenticator app (Google Authenticator, Microsoft Authenticator, or one you already use).</li><li>Scan this picture with the app, or type the key shown under it.</li><li>Type the 6 numbers the app shows, then Turn on 2-step sign-in.</li></ol>' +
      (s2.qr ? `<div style="background:#fff;display:inline-block;padding:8px;border-radius:8px"><img alt="QR code for your authenticator app" src="${qrSrc(s2.qr)}" width="180" height="180"></div><div class="muted" style="margin:6px 0">Key: <code style="user-select:all">${esc(s2.secret)}</code></div>${s2.issuer ? `<div class="muted" style="margin:6px 0">In your app it is called <b>${esc(s2.issuer)}</b>.</div>` : ''}` : '<div class="muted">Getting the picture...</div>') +
      `<div class="row">${s2Code('s2code')}${s2Btn('verify-setup-app', 'Turn on 2-step sign-in')}</div>` + s2Trust() +
      (s2.qr ? `<div style="margin-top:8px">${s2Btn('new-key', 'Start again with a new picture', true)}</div>` : '') +
      (st.step1_email ? '' : `<div style="margin-top:8px"><a href="#" data-s2="setup-email">No authenticator app? Use an emailed code</a></div>`);
  } else if (s2.mode === 'app' || (s2.mode === 'again' && st.method === 'app')) {
    h += (s2.mode === 'again' ? '<div style="margin:8px 0">Type the 6 numbers from your authenticator app.</div>' : s2AppHelp()) +
      `<div class="row">${s2Code('s2code')}${s2Btn('verify-app', 'Continue')}</div>` + (s2.mode === 'again' ? '' : s2Trust()) +
      S2_NO_PHONE + `<div class="row" style="margin-top:6px">${s2Btn('backup', 'Use a backup code', true)}${s2Btn('lost', 'I lost my phone', true)}</div>`;
  } else if (s2.mode === 'email' || s2.mode === 'setup-email' || (s2.mode === 'again' && st.method === 'email')) {
    h += `<div style="margin:8px 0">We email a 6-digit code to your sign-in address. It works once, for 10 minutes.</div><div class="row">${s2Btn('send-email', s2.sent ? 'Send a new code' : 'Email me a code', !!s2.sent)}</div>` +
      (s2.sent ? `<div class="row" style="margin-top:8px">${s2Code('s2code')}${s2Btn('verify-email', 'Continue')}</div>` : '') + (s2.mode === 'again' ? '' : s2Trust()) +
      (s2.mode === 'setup-email' ? '' : `<div class="row" style="margin-top:10px">${s2Btn('backup', 'Use a backup code', true)}</div>`);
  } else if (s2.mode === 'backup') {
    h += `<div style="margin:8px 0">Type one of your backup codes. Each works once.</div><div class="row">${s2Code('s2code', 'Backup code')}${s2Btn('verify-backup', 'Continue')}</div>` + s2Trust() +
      `<div style="margin-top:8px">${s2Btn('back', 'Back', true)}</div>`;
  } else if (s2.mode === 'lost') {
    h += `<div style="margin:8px 0">No phone and no backup codes? Write to <b>${esc(SUPPORT_EMAIL_WEB)}</b> from your sign-in address. After a check, we reset your second step and you set it up again.</div>${s2Btn('back', 'Back', true)}`;
  } else if (s2.mode === 'codes') {
    h += '<div style="margin:8px 0"><b>Your backup codes.</b> Save or print them now: they are shown once. Each works once in place of your second step.</div>' +
      `<pre id="s2codes" style="font-size:18px;line-height:1.6;background:#fff;padding:10px;border-radius:8px;user-select:all">${(s2.codes || []).map(esc).join('\n')}</pre>` +
      `<div class="row">${s2Btn('print', 'Print', true)}${s2Btn('copy', 'Copy', true)}${s2Btn('codes-done', 'I saved them')}</div>`;
  }
  if (s2.mode !== 'codes' && (s2.mode === 'again' || s2.resolve)) h += `<div style="margin-top:12px">${s2Btn('cancel', 'Cancel', true)}</div>`;   // 0.6.215: from Account
  else if (s2.mode !== 'codes') h += `<div style="margin-top:12px">${s2Btn('signout', 'Sign out', true)}</div>`;
  $('step2Body').innerHTML = h + `<div id="s2msg" class="muted" style="margin-top:8px">${esc(s2.msg || '')}</div>`;
}
const SUPPORT_EMAIL_WEB = 'support@send.dreneric.com';
async function s2SetupApp() {
  if (s2.enrolling) return;   // one set-up at a time: a double tap must not make two keys (0.6.207)
  s2.enrolling = true; try { await s2SetupAppNow(); } finally { if (s2) s2.enrolling = false; }
}
// ---- Set-up code check on the page (0.6.210, Nick's report of 9 Dec 2026) ----
// During the set-up the page holds the new key, so it can tell, before sending, whether the 6 numbers come from this key:
// a code from an older Drenerics entry in the app, or from a phone whose clock is off, is answered here and is not counted
// as a wrong try. Nothing is kept or sent: the key and the code stay in this page's memory only.
function totpKey(b32) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const out = [];
  for (const ch of String(b32 || '').toUpperCase().replace(/[^A-Z2-7]/g, '')) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
async function totpAt(b32, step) {
  const key = await crypto.subtle.importKey('raw', totpKey(b32), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new Uint8Array(8); let n = step; for (let i = 7; i >= 0; i--) { msg[i] = n % 256; n = Math.floor(n / 256); }
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg)); const o = h[19] & 15;
  const v = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(v % 1e6).padStart(6, '0');
}
// 'ok' (this key, clock within a minute), { off: minutes } (this key, the app's clock is off), 'other' (not from this key)
async function totpWhich(b32, code, nowMs) {
  const t = Math.floor(nowMs / 30000);
  for (let d = -2; d <= 2; d++) if (await totpAt(b32, t + d) === code) return 'ok';
  for (let d = 3; d <= 240; d++) for (const s of [d, -d]) if (await totpAt(b32, t + s) === code) return { off: Math.round(s / 2) };
  return 'other';
}
// The name of the entry in the app: one per set-up, so an older entry is easy to tell apart (never a child's name or anything typed)
function totpIssuer(d = new Date()) {
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], p = n => String(n).padStart(2, '0');
  return `Drenerics ${d.getDate()} ${M[d.getMonth()]} ${p(d.getHours())}.${p(d.getMinutes())}`;
}
// ---- end of set-up code check on the page ----
async function s2SetupAppNow() {
  s2.mode = 'setup-app'; s2.qr = null; s2.factorId = null; drawStep2(); signRec('set-up started'); sb.rpc('signin_note', { p_outcome: 'set-up started', p_device: signinDevice() });
  const { data: f } = await sb.auth.mfa.listFactors();
  for (const x of (f && f.all) || []) if (x.factor_type === 'totp' && x.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: x.id });
  const issuer = totpIssuer();
  const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', issuer, friendlyName: 'Drenerics parent portal ' + Date.now() });
  if (error) { s2.msg = 'The app set-up is not available right now: ' + error.message; return drawStep2(); }
  Object.assign(s2, { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret, issuer }); drawStep2();
}
// Drop a set-up that was not finished (its key is no longer good for anything), so a key that was seen is never turned on later
async function s2DropSetup() {
  const fid = s2 && s2.mode === 'setup-app' && s2.factorId;
  if (fid) { s2.factorId = null; try { await sb.auth.mfa.unenroll({ factorId: fid }); } catch (e) {} }
}
async function s2Wrong(kind) {
  if (kind === 'app' && s2.mode !== 'setup-app') { const { data } = await sb.rpc('signin_app_wrong', { p_device: signinDevice() }); if (data) { s2.status.rest_until = data; signRec('rested'); } }
  signRec('wrong code');
  s2.msg = 'That code did not work. Please check it and try again.' +
    (s2.mode === 'setup-app' ? ' If your app shows more than one Drenerics entry, delete them all, tap Start again with a new picture, and scan the new one.' : '');
  drawStep2();
}
async function s2Passed(how, setup) {
  signRec('step 2 ' + how); if (s2.trust && s2.mode !== 'again') signRec('device trusted');
  if (setup) { signRec('set-up finished'); const { data } = await sb.rpc('backup_codes_make'); s2.codes = data || []; s2.mode = 'codes'; return drawStep2(); }
  if (s2.resolve) { const r = s2.resolve; s2 = null; $('step2').classList.add('hide'); $('dash').classList.remove('hide'); return r(true); }
  s2 = null; load();
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-s2]');
  if (!t || !s2 && t.dataset.s2 !== 'retry') return;
  e.preventDefault();
  const a = t.dataset.s2, code = () => (($('s2code') || {}).value || '').replace(/\s/g, ''), trust = () => !!($('s2trust') && $('s2trust').checked);
  if ($('s2trust')) s2.trust = trust();
  s2 && (s2.msg = '');
  if (a === 'retry') return load();
  if (a === 'signout') { await s2DropSetup(); s2 = null; await sb.auth.signOut(); return show('signin'); }
  if (a === 'cancel') { await s2DropSetup(); const r = s2.resolve; s2 = null; $('step2').classList.add('hide'); $('dash').classList.remove('hide'); return r && r(false); }
  if (a === 'setup-app' || a === 'new-key') return s2SetupApp();
  if (a === 'setup-email') { await s2DropSetup(); s2.mode = 'setup-email'; s2.sent = false; return drawStep2(); }
  if (a === 'backup') { s2.prev = s2.mode; s2.mode = 'backup'; return drawStep2(); }
  if (a === 'lost') { s2.prev = s2.mode; s2.mode = 'lost'; return drawStep2(); }
  if (a === 'back') { s2.mode = s2.prev || 'choose'; return drawStep2(); }
  if (a === 'print') { const w = open('', '_blank'); if (w) { w.document.write('<pre style="font-size:20px">Adventurers of Drenerics: backup codes\n\n' + (s2.codes || []).join('\n') + '</pre>'); w.print(); } return; }
  if (a === 'copy') { try { await navigator.clipboard.writeText((s2.codes || []).join('\n')); s2.msg = 'Copied.'; } catch (x) {} return drawStep2(); }
  if (a === 'codes-done') { const r = s2.resolve; s2 = null; if (r) { $('step2').classList.add('hide'); $('dash').classList.remove('hide'); return r(true); } return load(); }
  if (a === 'verify-setup-app' || a === 'verify-app') {
    let fid = s2.factorId;
    if (!fid) { const { data: f } = await sb.auth.mfa.listFactors(); const v = ((f && f.totp) || []).find(x => x.status === 'verified'); fid = v && v.id; }
    if (!fid) { s2.msg = 'No authenticator app is set up on this account.'; return drawStep2(); }
    const digits = code().replace(/\D/g, '');
    if (digits.length !== 6) { s2.msg = 'Please type the 6 numbers your app shows.'; return drawStep2(); }
    if (a === 'verify-setup-app' && s2.secret) {   // 0.6.210: check against this picture's key first; a mismatch is not a wrong try
      let w = 'ok'; try { w = await totpWhich(s2.secret, digits, Date.now()); } catch (e) {}
      if (w === 'other') { s2.msg = `Those numbers are not from this picture. In your app, use the entry called "${s2.issuer || 'Drenerics'}". If it is not there, delete every Drenerics entry, scan this picture again, and type the new numbers. This did not count as a wrong try.`; return drawStep2(); }
      if (w && w.off) { s2.msg = `Your app's clock is about ${Math.abs(w.off)} minute${Math.abs(w.off) === 1 ? '' : 's'} ${w.off > 0 ? 'ahead' : 'behind'}. On the phone, turn on automatic date and time, then type the new numbers. This did not count as a wrong try.`; return drawStep2(); }
    }
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: fid, code: digits });
    if (error) return s2Wrong('app');
    await sb.auth.refreshSession();
    const { data: ok } = await sb.rpc('step2_app_done', { p_device: signinDevice(), p_trust: s2.mode !== 'again' && s2.trust, p_mark: deviceMark(), p_setup: a === 'verify-setup-app' });
    if (!ok) { s2.msg = 'Please try again.'; return drawStep2(); }
    return s2Passed('app', a === 'verify-setup-app');
  }
  if (a === 'send-email') {
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(SUPABASE_URL + '/functions/v1/parent-signin', { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + session.access_token }, body: '{"action":"send"}' }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : { error: 'mail' };
    if (r && r.ok) { s2.sent = true; s2.msg = 'Sent. Check your email.'; }
    else s2.msg = { same_inbox: 'You already used your email for step 1, so step 2 is the app.', rest: 'Too many tries. Please try again a little later.', wait: 'A code was sent less than a minute ago. Please check your email.' }[j.error] || 'We could not send the email. Use your app or a backup code.';
    return drawStep2();
  }
  if (a === 'verify-email' || a === 'verify-backup') {
    const fn = a === 'verify-email' ? 'step2_email_check' : 'backup_code_use';
    const args = { p_code: code(), p_device: signinDevice(), p_trust: s2.mode !== 'again' && s2.trust, p_mark: deviceMark() };
    if (a === 'verify-email') args.p_setup = s2.mode === 'setup-email';
    const { data } = await sb.rpc(fn, args);
    if (data === 'ok') return s2Passed(a === 'verify-email' ? 'email' : 'backup', a === 'verify-email' && s2.mode === 'setup-email');
    if (data === 'rest') { s2.status.rest_until = new Date(Date.now() + 15 * 60e3).toISOString(); signRec('rested'); return drawStep2(); }
    if (data === 'old') { s2.msg = 'That code is too old or was used. Ask for a new one.'; return drawStep2(); }
    if (data === 'same_inbox') { s2.msg = 'You already used your email for step 1, so step 2 is the app.'; return drawStep2(); }
    return s2Wrong(a === 'verify-email' ? 'email' : 'backup');
  }
});
// Asked again: before anything less safe on the website (a safety control off, a limit raised, an Undo of a safer change,
// Delete my data, changing the second step, new backup codes). Making things safer never asks.
function askAgain() {
  return new Promise(async res => {
    let st; try { st = await step2Status(); } catch (e) { return res(false); }
    if (!st.method) return res(true);   // no second step yet (it is set up at the next sign-in)
    s2 = { status: st, mode: 'again', trust: false, resolve: res, msg: '' };
    $('dash').classList.add('hide'); $('step2').classList.remove('hide'); drawStep2();
  });
}
portalSafe = async (row, from, to) => !portalLessSafe(row, from, to) || await askAgain();
// ---- Account: Sign-in and security ----
let signinRows = [], signinShown = 0;
async function renderSecurity() {
  const el = $('securityBody'); if (!el) return;
  let st = s2Status; try { st = await step2Status(); } catch (e) {}
  const { data: devs } = await sb.from('parent_devices').select('id,kind,first_at,last_at,trusted_until,session_id').order('last_at', { ascending: false });
  const { data: ev } = await sb.from('parent_signin_events').select('at,device,outcome').order('at', { ascending: false }).limit(200);
  signinRows = ev || []; if (!signinShown) signinShown = PORTAL_CFG.lines;
  const now = Date.now();
  el.innerHTML = `<div class="muted">${esc(portalProtectionWords(st))}${st && st.method ? ` Backup codes left: ${st.backup_left}.` : ''}</div>` +
    `<div class="row" style="margin:8px 0">${st && st.method ? '<button class="secondary" data-sec="codes">Make new backup codes</button><button class="secondary" data-sec="restep">Change the second step</button>' : '<button data-sec="turnon">Turn on two-step sign-in</button> <span class="muted">Optional: an authenticator app or a second emailed code, asked on each new device.</span>'}</div>` +
    '<b>Devices signed in</b>' + ((devs || []).length ? '<table><tr><th>Device</th><th>Last use</th><th>Trusted</th><th></th></tr>' + devs.map(d => `<tr><td>${esc(d.kind)}</td><td>${new Date(d.last_at).toLocaleString()}</td><td>${d.trusted_until && Date.parse(d.trusted_until) > now ? 'until ' + new Date(d.trusted_until).toLocaleDateString() : 'No'}</td>` +
      `<td>${d.session_id ? `<button class="secondary" data-sec="out:${d.id}">Sign out</button>` : ''}${d.trusted_until && Date.parse(d.trusted_until) > now ? ` <button class="secondary" data-sec="forget:${d.id}">Forget this device</button>` : ''}</td></tr>`).join('') + '</table>' : '<div class="muted">None yet.</div>') +
    '<div class="row" style="margin:8px 0"><button class="secondary" data-sec="everywhere">Sign out everywhere</button><button class="secondary" data-sec="forgetall">Forget all devices</button></div>' +
    '<b>Recent sign-ins</b>' + (signinRows.length ? '<table><tr><th>When</th><th>Device</th><th>What happened</th></tr>' + signinRows.slice(0, signinShown).map(r => `<tr><td>${new Date(r.at).toLocaleString()}</td><td>${esc(r.device || '')}</td><td>${esc(r.outcome)}</td></tr>`).join('') + '</table>' +
      (signinRows.length > signinShown ? '<button class="secondary" data-sec="more">Show more</button>' : '') : '<div class="muted">None yet.</div>');
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-sec]'); if (!t) return;
  const [a, id] = t.dataset.sec.split(':');
  if (a === 'more') { signinShown += 20; return renderSecurity(); }
  if (a === 'turnon') {   // 0.6.215: the optional second step, turned on from Account
    const { data: { session } } = await sb.auth.getSession(); if (!session) return;
    s2 = { status: { ...(s2Status || {}), method: null }, mode: 'choose', trust: true, msg: '', who: '', uid: session.user.id, resolve: () => renderSecurity() };
    $('dash').classList.add('hide'); $('step2').classList.remove('hide'); return drawStep2();
  }
  if (a === 'forget') { await sb.rpc('device_forget', { p_id: Number(id) }); signRec('device forgotten'); return renderSecurity(); }
  if (a === 'forgetall') { await sb.rpc('device_forget', { p_id: null }); signRec('device forgotten'); return renderSecurity(); }
  if (a === 'out') { await sb.rpc('device_sign_out', { p_id: Number(id) }); return renderSecurity(); }
  if (a === 'everywhere') { if (!await askBox('Sign out on every device, this one too?')) return; await sb.rpc('signin_everywhere_out'); signRec('signed out everywhere'); await sb.auth.signOut({ scope: 'global' }); return show('signin'); }
  if (a === 'codes') { if (!(await askAgain())) return; const { data } = await sb.rpc('backup_codes_make'); s2 = { status: s2Status, mode: 'codes', codes: data || [], resolve: () => renderSecurity() }; $('dash').classList.add('hide'); $('step2').classList.remove('hide'); return drawStep2(); }
  if (a === 'restep') { if (!(await askAgain())) return; await sb.rpc('step2_restart'); s2 = { status: { ...s2Status, method: null }, mode: 'choose', trust: true, resolve: () => renderSecurity() }; $('dash').classList.add('hide'); $('step2').classList.remove('hide'); return drawStep2(); }
});
// Delete my data asks again first
document.addEventListener('click', async e => {
  const a = e.target.closest && e.target.closest('a[href="/delete-my-data.html"]');
  if (!a || !a.closest('#accountBody')) return;
  e.preventDefault();
  if (await askAgain()) location.href = '/delete-my-data.html';
}, true);
// ---- the owner's Sign-in help (Owner admin) ----
let helpEmail = '';
document.addEventListener('click', async e => {
  const t = e.target;
  if (t.id === 'helpLook') {
    helpEmail = $('helpEmail').value.trim();
    const { data, error } = await sb.rpc('signin_help', { p_email: helpEmail });
    if (error || !data) { $('helpOut').textContent = 'Not available: only the owner\'s account can look up.'; return; }
    if (!data.found) { $('helpOut').textContent = 'No account with that email.'; return; }
    $('helpOut').innerHTML = `<div>Second step: <b>${esc(data.method || 'not set up')}</b>${data.app ? ' (an app is set up)' : ''}. Backup codes left: ${data.backup_left}.</div>` +
      '<b>Devices</b>' + (data.devices.length ? '<table>' + data.devices.map(d => `<tr><td>${esc(d.kind)}</td><td>last ${new Date(d.last_at).toLocaleString()}</td><td>${d.trusted_until ? 'trusted until ' + new Date(d.trusted_until).toLocaleDateString() : ''}</td></tr>`).join('') + '</table>' : ' none') +
      '<br><b>Sign-ins, last 90 days</b>' + (data.events.length ? '<table>' + data.events.slice(0, 50).map(r => `<tr><td>${new Date(r.at).toLocaleString()}</td><td>${esc(r.device || '')}</td><td>${esc(r.outcome)}</td></tr>`).join('') + '</table>' : ' none') +
      '<div class="row" style="margin-top:8px"><button class="secondary" id="helpReset">Reset the second step</button><button class="secondary" id="helpOutAll">Sign out everywhere</button></div>';
  }
  if (t.id === 'helpReset' || t.id === 'helpOutAll') {
    const what = t.id === 'helpReset' ? 'reset the second step' : 'sign out everywhere';
    if (!await askBox('For ' + helpEmail + ': ' + what + '?')) return;
    const { data } = await sb.rpc('signin_help_act', { p_email: helpEmail, p_what: what });
    $('helpOut').insertAdjacentHTML('beforeend', `<div class="muted">${data ? 'Done: ' + esc(what) + '.' : 'Not done.'}</div>`);
    if (data && what === 'reset the second step') signRec('reset by support');
  }
});
// ---- end of sign-in with a second step ----
