// Supabase Edge Function "support-message" (SPEC-081 v2, game 0.6.157, migration 0041). Source kept here so every change has
// a commit. Deploy with verify_jwt off: a child's problem is sent with no sign-in. Sends through Resend (RESEND_API_KEY, set
// in Supabase only) to the support inbox. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are given by Supabase. Words: logic.mjs.
// POST { device, kind: 'problem' | 'grownup', topic, text?, version, deviceKind }, with the grown-up's sign-in when there is
//   one. A grown-up's message needs a grown-up account (signed in, or the one linked to this device), so we can answer.
//   Answers { ok } or { error: 'limit' | 'account' | 'bad' | 'mail' }. At most help_msgs_day messages a device a day.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { readRequest, supportEmail, checkMail, ORIGINS } from './logic.mjs';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = (req: Request) => { const o = req.headers.get('origin') || ''; return { 'access-control-allow-origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'vary': 'origin', 'access-control-allow-headers': 'content-type, apikey, authorization', 'access-control-allow-methods': 'POST, OPTIONS' }; };
const verified = (u: any) => u && !u.is_anonymous && u.email && u.email_confirmed_at ? u.email : null;

Deno.serve(async req => {
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors(req), 'content-type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
  if (req.method !== 'POST') return json({ error: 'bad' }, 405);
  let b: any = {};
  try { b = await req.json(); } catch { /* empty */ }
  const r = readRequest(b), device = String(b.device || '');
  if (!r || !/^[0-9a-f]{32,64}$/.test(device)) return json({ error: 'bad' }, 400);
  // the grown-up signed in on the game, if any
  let user: any = null;
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (token && token.split('.').length === 3) { const { data } = await db.auth.getUser(token); user = data?.user || null; }
  if (r.kind === 'grownup' && !user) {
    // no sign-in: the grown-up linked to this device (migration 0040), if there is one
    const { data: link } = await db.rpc('support_message_account', { p_device: device });
    if (link) { const { data } = await db.auth.admin.getUserById(link); user = data?.user || null; }
  }
  const replyTo = r.kind === 'grownup' ? verified(user) : null;
  if (r.kind === 'grownup' && !replyTo) return json({ error: 'account' }, 403);
  const { data: account, error } = await db.rpc('support_message_note', { p_device: device, p_kind: r.kind, p_topic: r.topic, p_user: user?.id || null });
  if (error) return json({ error: 'mail' }, 502);
  if (account === 'limit') return json({ error: 'limit' }, 429);
  // a child's problem: the family's grown-up address too, so the answer reaches a grown-up in the family
  let to = replyTo;
  if (!to && account) { const { data } = await db.auth.admin.getUserById(account); to = verified(data?.user); }
  const m = supportEmail({ r, account, replyTo: to });
  if (checkMail(m).length) { console.log('not sent', checkMail(m).join('; ')); return json({ error: 'mail' }, 502); }
  const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + Deno.env.get('RESEND_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ from: m.from, to: [m.to], ...(m.reply_to ? { reply_to: m.reply_to } : {}), subject: m.subject, text: m.text, html: m.html }) });
  if (!res.ok) { console.log('resend', res.status); return json({ error: 'mail' }, 502); }
  return json({ ok: true });
});
