// Supabase Edge Function "parent-signin" (SPEC-068, game 0.6.150, migration 0038). Source kept here so every change has a commit.
// Deploy with verify_jwt off: the schedule calls it with its own secret; the page calls it with the grown-up's sign-in, which
// is checked here. Sends through Resend (RESEND_API_KEY, set in Supabase only). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
// are given by Supabase. Words and checks: logic.mjs.
// POST {action:'send'} with the grown-up's sign-in: emails a second-step code. Refused when step 1 was an emailed code (two
//   codes to one inbox are one step), while the sign-in rests after wrong codes, or more than once a minute.
// POST {action:'flush'} with header x-cron-secret (every 5 minutes): sends the queued security emails and removes them.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { codeEmail, securityEmail, checkMail, makeCode, codeHashText, SITE } from './logic.mjs';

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
  if (body.action === 'flush') return flush(req);
  return json({ error: 'action' }, 400);
});
