// Supabase Edge Function "grownup-pin" (SPEC-079 v4, game 0.6.156, migration 0040). Source kept here so every change has a
// commit. Deploy with verify_jwt off: the game calls it before any sign-in (a child's device with a forgotten PIN), with
// only the device's own random code. Sends through Resend (RESEND_API_KEY, set in Supabase only). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are given by Supabase. Words and checks: logic.mjs.
// POST {action:'email', device} : emails a one-time 6-digit code to the sign-in address of the grown-up linked to this
//   device (pin_devices), at most gate_email_hour an hour. Answers {ok, to:'n...@gmail.com'} or {error:'none'|'limit'|'mail'}.
//   The code is kept only as a hash; the game checks it with the database function pin_email_check.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { pinEmail, checkMail, makeCode, codeHashText, maskEmail, ORIGINS } from './logic.mjs';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = (req: Request) => {
  const o = req.headers.get('origin') || '';
  return { 'access-control-allow-origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'vary': 'origin', 'access-control-allow-headers': 'content-type, apikey, authorization', 'access-control-allow-methods': 'POST, OPTIONS' };
};
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
const verified = (u: any) => u && !u.is_anonymous && u.email && u.email_confirmed_at ? u.email : null;

async function emailCode(req: Request, device: string) {
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors(req), 'content-type': 'application/json' } });
  if (!/^[0-9a-f]{32,64}$/.test(device || '')) return json({ error: 'none' }, 400);
  const code = makeCode((n: number) => crypto.getRandomValues(new Uint8Array(n)));
  const deviceHash = await sha(device);
  const { data: who, error } = await db.rpc('pin_email_make', { p_device: device, p_code_hash: await sha(codeHashText(deviceHash, code)) });
  if (error || !who || who === 'none') return json({ error: 'none' }, 404);
  if (who === 'limit') return json({ error: 'limit' }, 429);
  const { data } = await db.auth.admin.getUserById(who);
  const to = verified(data?.user);
  if (!to) return json({ error: 'none' }, 404);
  const { data: set } = await db.from('market_settings').select('value').eq('key', 'gate_email_min').maybeSingle();
  const m = pinEmail({ to, code, minutes: Number(set?.value) || 15 });
  if (checkMail(m).length) { console.log('not sent', checkMail(m).join('; ')); return json({ error: 'mail' }, 502); }
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + Deno.env.get('RESEND_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ from: m.from, to: [m.to], reply_to: m.reply_to, subject: m.subject, text: m.text, html: m.html }) });
  if (!r.ok) { console.log('resend', r.status); return json({ error: 'mail' }, 502); }
  return json({ ok: true, to: maskEmail(to) });
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
  if (req.method !== 'POST') return new Response('{"error":"method"}', { status: 405, headers: cors(req) });
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  if (body.action === 'email') return emailCode(req, String(body.device || ''));
  return new Response('{"error":"action"}', { status: 400, headers: { ...cors(req), 'content-type': 'application/json' } });
});
