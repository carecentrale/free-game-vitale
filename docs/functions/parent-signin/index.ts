// Supabase Edge Function "parent-signin" (SPEC-068, game 0.6.150, migration 0038). Source kept here so every change has a commit.
// Deploy with verify_jwt off: the schedule calls it with its own secret; the page calls it with the grown-up's sign-in, which
// is checked here. Sends through Resend (RESEND_API_KEY, set in Supabase only). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
// are given by Supabase. Words and checks: logic.mjs.
// POST {action:'send'} with the grown-up's sign-in: emails a second-step code. Refused when step 1 was an emailed code (two
//   codes to one inbox are one step), while the sign-in rests after wrong codes, or more than once a minute.
// POST {action:'step1', email, create, data} with no sign-in (0.6.212): emails the first-step sign-in code. The code is made by
//   the sign-in service (admin generateLink, which sends nothing) and sent by us, because the service's own email held only a
//   link. create: make the account if there is none (sign-up); otherwise an unknown address gets the same answer and no email.
//   One email a minute and 5 an hour for each address (kept in the account's app_metadata.code_mail).
// POST {action:'review', op, email} with the owner's sign-in (hand-off of 13 Dec 2026, migration 0080): the Play reviewer
//   account. op status: the marked accounts; make: make (or mark) the account, its test child and a new password; password: a new
//   password; unmark: take the mark off. A password is answered once and never kept or logged.
// POST {action:'peek', email} with no sign-in: { password: true } only for a marked reviewer account (the page then shows a
//   password box in place of Email me a code).
// POST {action:'flush'} with header x-cron-secret (every 5 minutes): sends the queued security emails and removes them.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { codeEmail, securityEmail, signinEmail, step1Allowed, step1Address, checkMail, makeCode, codeHashText, SITE,
  reviewPassword, reviewOwnerOk, reviewAddress, REVIEW_CHILD_NAME, REVIEW_OPS } from './logic.mjs';

const url = Deno.env.get('SUPABASE_URL')!;
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'access-control-allow-origin': SITE, 'access-control-allow-headers': 'content-type, apikey, authorization', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
const verified = (u: any) => u && !u.is_anonymous && u.email && u.email_confirmed_at ? u.email : null;

async function resend(m: { from: string; to: string; reply_to: string; subject: string; text: string; html: string }) {
  if (checkMail(m).length) { console.log('not sent', checkMail(m).join('; ')); return false; }
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + Deno.env.get('RESEND_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ from: m.from, to: [m.to], reply_to: m.reply_to, subject: m.subject, text: m.text, html: m.html }) });
  if (!r.ok) console.log('resend', r.status);
  return r.ok;
}
function claims(token: string) { try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; } }

async function sendCode(req: Request) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  const { data } = await db.auth.getUser(token);
  const user = data?.user;
  if (!user) return json({ error: 'sign_in' }, 401);
  const amr = (claims(token).amr || []).map((a: any) => a.method);
  if (amr.some((m: string) => ['otp', 'magiclink', 'email/signup', 'email_change'].includes(m))) return json({ error: 'same_inbox' }, 403);
  const { data: rest } = await db.from('parent_signin_rest').select('until').eq('user_id', user.id).maybeSingle();
  if (rest?.until && Date.parse(rest.until) > Date.now()) return json({ error: 'rest' }, 429);
  const { data: last } = await db.from('parent_signin_codes').select('made_at').eq('user_id', user.id).maybeSingle();
  if (last && Date.now() - Date.parse(last.made_at) < 60e3) return json({ error: 'wait' }, 429);
  const to = verified(user);
  if (!to) return json({ error: 'address' }, 400);
  const { data: set } = await db.from('market_settings').select('value').eq('key', 'signin_code_min').maybeSingle();
  const code = makeCode((n: number) => crypto.getRandomValues(new Uint8Array(n)));
  await db.from('parent_signin_codes').upsert({ user_id: user.id, code_hash: await sha(codeHashText(user.id, code)), made_at: new Date().toISOString(), tries: 0, used: false });
  const ok = await resend(codeEmail({ to, code, minutes: set?.value || 10 }));
  return ok ? json({ ok: true }) : json({ error: 'mail' }, 502);
}

const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
async function findUser(email: string) {
  const r = await fetch(url + '/auth/v1/admin/users?per_page=50&filter=' + encodeURIComponent(email), { headers: { apikey: key, authorization: 'Bearer ' + key } });
  if (!r.ok) return null;
  const j = await r.json();
  return (j.users || []).find((u: any) => String(u.email || '').toLowerCase() === email) || null;
}
async function step1(body: any) {
  const email = step1Address(body.email);
  if (!email) return json({ error: 'address' }, 400);
  const user = await findUser(email);
  if (!user && !body.create) return json({ ok: true });   // the same answer whether or not the address has an account
  if (user?.is_anonymous) return json({ error: 'address' }, 400);
  if (user) {   // a marked reviewer account (migration 0080) gets no code: the page asks for its password instead (Nick, 13 Dec 2026)
    const { data: rv } = await db.rpc('is_review_account', { u: user.id });
    if (rv === true) return json({ ok: true, password: true });
  }
  const now = Date.now(), times = (user?.app_metadata?.code_mail || []).filter((t: number) => now - t < 3600e3);
  const allowed = step1Allowed(times, now);
  if (allowed !== 'ok') return json({ error: allowed }, 429);
  let signup: unknown = body.data && typeof body.data === 'object' ? body.data.signup : undefined;
  if (signup !== undefined && JSON.stringify(signup).length > 2000) signup = undefined;
  const { data: link, error } = await db.auth.admin.generateLink({ type: 'magiclink', email, options: signup !== undefined ? { data: { signup } } : {} });
  const code = (link as any)?.properties?.email_otp, u = (link as any)?.user;
  if (error || !code || !u) { console.log('generateLink', error?.message); return json({ error: 'mail' }, 502); }
  await db.auth.admin.updateUserById(u.id, { app_metadata: { ...(u.app_metadata || {}), code_mail: [...times, now] } });
  const ok = await resend(signinEmail({ to: email, code }));
  return ok ? json({ ok: true }) : json({ error: 'mail' }, 502);
}

// ---- Reviewer accounts (hand-off of 13 Dec 2026, migration 0080) ----
// POST {action:'peek', email} with no sign-in (Nick, 13 Dec 2026: "No email me a code when the review email is there. Just a
// password box"): true only for a marked reviewer account; every other address, with or without an account, gets false.
async function peek(body: any) {
  const email = step1Address(body.email);
  const user = email ? await findUser(email) : null;
  if (!user || user.is_anonymous) return json({ password: false });
  const { data: rv } = await db.rpc('is_review_account', { u: user.id });
  return json({ password: rv === true });
}
async function reviewList() {
  const { data } = await db.from('review_accounts').select('user_id,made_at').order('made_at');
  const out = [];
  for (const r of data || []) {
    const { data: g } = await db.auth.admin.getUserById(r.user_id);
    const { count } = await db.from('trade_games').select('id', { count: 'exact', head: true }).eq('parent', r.user_id);
    out.push({ email: g?.user?.email || '', since: r.made_at, children: count || 0, last: g?.user?.last_sign_in_at || null });
  }
  return out;
}
async function newPassword(id: string) {
  const password = reviewPassword(crypto.getRandomValues(new Uint8Array(16)));
  const { error } = await db.auth.admin.updateUserById(id, { password, email_confirm: true });   // an account first made by an emailed code that was never used is still unconfirmed, and the sign-in service then refuses the password (13 Dec 2026)
  return error ? null : password;
}
async function review(req: Request, body: any) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  const { data } = await db.auth.getUser(token);
  if (!reviewOwnerOk(data?.user, (claims(token).amr || []).map((a: any) => a.method))) return json({ error: 'owner_only' }, 403);
  const op = String(body.op || '');
  if (!REVIEW_OPS.includes(op)) return json({ error: 'op' }, 400);
  if (op === 'status') return json({ ok: true, accounts: await reviewList() });
  const email = reviewAddress(body.email);
  if (!email) return json({ error: 'address' }, 400);
  let user = await findUser(email);
  if (op === 'make') {
    if (!user) {
      const { data: made, error } = await db.auth.admin.createUser({ email, email_confirm: true, app_metadata: { review: true } });
      if (error || !made?.user) { console.log('review make', error?.message); return json({ error: 'make' }, 502); }
      user = made.user;
    }
    if (user.is_anonymous) return json({ error: 'address' }, 400);
    const { error: e1 } = await db.from('review_accounts').upsert({ user_id: user.id });
    if (e1) return json({ error: 'mark' }, 502);
    const { count } = await db.from('trade_games').select('id', { count: 'exact', head: true }).eq('parent', user.id);
    if (!count) await db.from('trade_games').insert({ name: REVIEW_CHILD_NAME, parent: user.id, secret_hash: await sha(crypto.randomUUID() + crypto.randomUUID()) });
  }
  if (!user) return json({ error: 'none' }, 404);
  const { data: marked } = await db.rpc('is_review_account', { u: user.id });
  if (!marked && op !== 'unmark') return json({ error: 'not_marked' }, 409);   // never give a password to an unmarked account
  if (op === 'unmark') {
    await db.from('review_accounts').delete().eq('user_id', user.id);
    await db.auth.admin.updateUserById(user.id, { password: crypto.randomUUID() + crypto.randomUUID() });   // the old password stops working
    return json({ ok: true, accounts: await reviewList() });
  }
  const password = await newPassword(user.id);
  if (!password) return json({ error: 'password' }, 502);
  return json({ ok: true, email, password, accounts: await reviewList() });
}
// ---- end of reviewer accounts ----

async function flush(req: Request) {
  const { data: ok } = await db.rpc('parent_signin_cron_ok', { p: req.headers.get('x-cron-secret') || '' });
  if (!ok) return json({ error: 'secret' }, 403);
  const { data: rows } = await db.from('security_mail_queue').select('*').order('at').limit(50);
  let sent = 0;
  for (const q of rows || []) {
    const { data } = await db.auth.admin.getUserById(q.user_id);
    const to = verified(data?.user);
    const done = !to || await resend(securityEmail({ to, q }));
    if (done || Date.now() - Date.parse(q.at) > 3 * 864e5) await db.from('security_mail_queue').delete().eq('id', q.id);
    if (done && to) sent++;
  }
  return json({ ok: true, sent });
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  if (body.action === 'send') return sendCode(req);
  if (body.action === 'step1') return step1(body);
  if (body.action === 'review') return review(req, body);
  if (body.action === 'peek') return peek(body);
  if (body.action === 'flush') return flush(req);
  return json({ error: 'action' }, 400);
});
