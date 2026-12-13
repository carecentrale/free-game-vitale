// Supabase Edge Function "parent-email" (SPEC-052 emails, 30 Nov 2026). Source kept here so every change has a commit.
// Deploy with verify_jwt off: the schedule calls it with its own secret, and unsubscribe links are opened from an email.
// Sends parents the emails they turned on in the parent portal, through Resend (from reports@send.dreneric.com). Every email
// is made by buildEmail and checked by checkEmail (logic.mjs: CAN-SPAM and CASL); nothing is sent if a check fails.
// Secret, set only in Supabase (never in this repository): RESEND_API_KEY. The schedule's secret and the unsubscribe signing
// key were made inside the database (migration 0028) and stay in its vault. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are
// given by Supabase.
//
// POST {action:'run'} with header x-cron-secret: sends request notes for waiting requests of the last day, and the reports
//   that are due now. At most 100 emails in one run (Resend's free plan: 100 a day).
// POST {action:'test'} with the owner's sign-in: a sample report to the owner's own address.
// POST ?u=<user>&k=<report|request|all>&t=<token>   one-click unsubscribe (List-Unsubscribe-Post), or the website's
//   unsubscribe page (www/unsubscribe.html). Turns that email off in parent_settings at once. Needs no sign-in.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { buildEmail, checkEmail, unsubPage, tokenText, unsubChange, reportDue, reportParts, requestLines, verifiedAddress, emailsOn, withoutReview, tday, SITE, mailWords, MAIL_LANGS } from './logic.mjs';

const OWNER = 'yammay@gmail.com';   // the owner's sign-in account: may send itself a test email; never shown in an email

const url = Deno.env.get('SUPABASE_URL')!;
const FN_URL = url + '/functions/v1/parent-email';
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'access-control-allow-origin': SITE, 'access-control-allow-headers': 'content-type, apikey, authorization', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const MAX_PER_RUN = 100;

let tokenKey: CryptoKey | null = null;
async function sign(u: string, k: string) {
  if (!tokenKey) {
    const { data } = await db.rpc('parent_email_token_key');
    if (!data) throw new Error('no token key');
    tokenKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(data as string), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  }
  const s = new Uint8Array(await crypto.subtle.sign('HMAC', tokenKey, new TextEncoder().encode(tokenText(u, k))));
  return [...s].map(b => b.toString(16).padStart(2, '0')).join('');
}
function same(a: string, b: string) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

async function unsubscribe(u: string, k: string, t: string) {
  const change = unsubChange(k);
  if (!change || !/^[0-9a-f-]{36}$/.test(u) || !/^[0-9a-f]{64}$/.test(t) || !same(await sign(u, k), t)) return json({ error: 'link' }, 400);
  await db.from('parent_settings').update({ ...change, updated_at: new Date().toISOString() }).eq('user_id', u);
  return json({ ok: true });
}

async function parentAddress(u: string) {
  const { data } = await db.auth.admin.getUserById(u);
  return verifiedAddress(data?.user);
}

// The owner's test: a sample report to the owner's own verified address (not logged, no settings needed). Works while paused.
async function testEmail(req: Request) {
  const { data } = await db.auth.getUser((req.headers.get('authorization') || '').replace(/^Bearer /, ''));
  if (data?.user?.email !== OWNER) return json({ error: 'owner_only' }, 403);
  const to = verifiedAddress(data.user);
  const { address } = await ownerSettings();
  const t = await sign(data.user.id, 'report');
  // example numbers, so the owner sees the whole design
  const now = Date.now(), day = (n: number) => tday(now - n * 86400e3);
  const sample = { pd: { [day(4)]: { m: 65, w: { K7QP: 2 } }, [day(1)]: { m: 40 }, [day(0)]: { m: 55, w: { K7QP: 1 } } },
    gems: { log: [[now - 7200e3, 120, 'monster'], [now - 7000e3, -60, 'tailor:cape_red'], [now - 6000e3, -15, 'dyer:dye_sky_blue'], [now - 5000e3, 10, 'trade']] } };
  const p = reportParts(sample, 1, 'weekly', now);
  const mail = buildEmail({ kind: 'report', to, period: 'weekly', address, lines: ['This is a test with example numbers.', '', ...p.lines], blocks: { ...p.blocks, note: 'This is a test with example numbers. ' + p.blocks.note },
    range: p.range, preheader: 'Test: ' + p.preheader, pageUrl: unsubPage(data.user.id, 'report', t), oneClickUrl: `${FN_URL}?u=${data.user.id}&k=report&t=${t}` });
  const problems = checkEmail(mail, { kind: 'report', consent: { email_reports: 'weekly' }, toIsParent: !!to });
  if (problems.length) return json({ error: 'checks', problems });
  const r = await fetch('https://api.resend.com/emails', { method: 'POST',
    headers: { authorization: 'Bearer ' + Deno.env.get('RESEND_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ from: mail.from, to: [mail.to], reply_to: mail.reply_to, subject: 'Test: ' + mail.subject, text: mail.text, html: mail.html, headers: mail.headers }) });
  return r.ok ? json({ ok: true }) : json({ error: 'resend', status: r.status });
}

type Parts = { lines: string[]; blocks?: unknown; range?: string; preheader?: string };
// SPEC-119 part C: the words of the grown-up's language (parent_settings.portal_lang), from the website's checked lines
// (www/lang/site-<code>.json); read once a run per language, English when the file or a line is missing
const wordsCache = new Map<string, any>();
async function wordsFor(lang: unknown) {
  const l = typeof lang === 'string' && lang !== 'en' && (MAIL_LANGS as any)[lang] ? lang : 'en';
  if (!wordsCache.has(l)) {
    let lines = null;
    if (l !== 'en') try { const r = await fetch(`${SITE}/lang/site-${l}.json`, { cache: 'no-store' }); if (r.ok) lines = (await r.json()).lines || null; } catch (_e) { /* English */ }
    wordsCache.set(l, mailWords(lines, l));
  }
  return wordsCache.get(l);
}
async function send(u: string, kind: 'report' | 'request', key: string, parts: Parts, consent: Record<string, unknown>, address: string, period = 'weekly', T: any = mailWords(null)) {
  const { data: seen } = await db.from('parent_email_log').select('id').eq('user_id', u).eq('kind', kind).eq('key', key).maybeSingle();
  if (seen) return false;
  const to = await parentAddress(u);
  const t = await sign(u, kind);
  const mail = buildEmail({ kind, to, ...parts, period, address, pageUrl: unsubPage(u, kind, t),
    oneClickUrl: `${FN_URL}?u=${u}&k=${kind}&t=${t}`, T });
  const problems = checkEmail(mail, { kind, consent, toIsParent: !!to, T });
  if (problems.length) { console.log('not sent', kind, problems.join('; ')); return false; }
  // the log row first: if two runs overlap, only one gets it
  const { error } = await db.from('parent_email_log').insert({ user_id: u, kind, key });
  if (error) return false;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST',
    headers: { authorization: 'Bearer ' + Deno.env.get('RESEND_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ from: mail.from, to: [mail.to], reply_to: mail.reply_to, subject: mail.subject, text: mail.text, html: mail.html, headers: mail.headers }) });
  if (!r.ok) { await db.from('parent_email_log').delete().eq('user_id', u).eq('kind', kind).eq('key', key); console.log('resend', r.status); return false; }
  return true;
}

async function ownerSettings() {
  const { data } = await db.from('owner_text_settings').select('key,value').in('key', ['mail_address', 'parent_emails']);
  const m = new Map((data || []).map(r => [r.key, r.value]));
  return { address: String(m.get('mail_address') || '').trim(), on: emailsOn(m.get('parent_emails')) };
}

async function run() {
  const { address, on: allOn } = await ownerSettings();
  if (!allOn) return json({ ok: true, paused: true, sent: 0 });   // the owner paused all parent emails
  let sent = 0;
  // request notes: waiting requests of the last day, for parents who turned them on
  const { data: on0 } = await db.from('parent_settings').select('*').or('email_requests.eq.true,email_reports.neq.off');
  const { data: review, error: reviewErr } = await db.from('review_accounts').select('user_id');
  if (reviewErr) return json({ ok: false, error: 'review_accounts' }, 500);   // never email a reviewer account by mistake: try again next run
  const on = withoutReview(on0, review);
  const settings = new Map((on || []).map(s => [s.user_id, s]));
  const reqUsers = (on || []).filter(s => s.email_requests === true).map(s => s.user_id);
  if (reqUsers.length) {
    const { data: reqs } = await db.from('parent_requests').select('id,user_id,kind,what,label,gems,created_at').eq('status', 'waiting')
      .in('user_id', reqUsers).gte('created_at', new Date(Date.now() - 86400e3).toISOString()).order('id').limit(200);
    for (const r of reqs || []) {
      if (sent >= MAX_PER_RUN) break;
      { const T = await wordsFor((settings.get(r.user_id) || {}).portal_lang); if (await send(r.user_id, 'request', 'req-' + r.id, { lines: requestLines(r, T) }, settings.get(r.user_id), address, 'weekly', T)) sent++; }
    }
  }
  // reports that are due now
  for (const s of (on || []).filter(s => s.email_reports && s.email_reports !== 'off')) {
    if (sent >= MAX_PER_RUN) break;
    const key = reportDue(s.email_reports);
    if (!key) continue;
    const { data: cs } = await db.from('cloud_saves').select('save').eq('user_id', s.user_id).maybeSingle();
    let save = null; try { save = typeof cs?.save === 'string' ? JSON.parse(cs.save) : (cs?.save || null); } catch (_e) { /* no save */ }
    const { count } = await db.from('parent_requests').select('id', { count: 'exact', head: true }).eq('user_id', s.user_id).eq('status', 'waiting');
    // SPEC-113: worlds this grown-up's children made Open (game-made hero names and world numbers only)
    let opened: { hero: string; num: number; at: string }[] = [];
    try {
      const { data: gs } = await db.from('trade_games').select('id,name').eq('parent', s.user_id);
      if (gs && gs.length) {
        const { data: ws } = await db.from('world_share').select('num,opened_at,owner_game').in('owner_game', gs.map(g => g.id)).not('opened_at', 'is', null);
        opened = (ws || []).map(w => ({ hero: String((gs.find(g => g.id === w.owner_game) || {}).name || '').slice(0, 40), num: w.num, at: w.opened_at }));
      }
    } catch (_e) { /* not set up yet (migration 0053) */ }
    // SPEC-116: new friends of this grown-up's games in the last month (game-made names only); reportParts keeps the report's days
    let friends: { hero: string; friend: string; at: string }[] = [];
    try {
      const { data: gs } = await db.from('trade_games').select('id,name').eq('parent', s.user_id);
      if (gs && gs.length) {
        const ids = gs.map(g => g.id), since = new Date(Date.now() - 32 * 86400e3).toISOString();
        const { data: fs } = await db.from('friends').select('a,b,made_at').or(`a.in.(${ids.join(',')}),b.in.(${ids.join(',')})`).gte('made_at', since).limit(200);
        const others = [...new Set((fs || []).map(f => ids.includes(f.a) ? f.b : f.a))];
        const { data: os } = others.length ? await db.from('trade_games').select('id,name').in('id', others) : { data: [] };
        const nameOf = (id: string) => String(((os || []).find(o => o.id === id) || (gs.find(g => g.id === id)) || {}).name || '').slice(0, 40);
        for (const f of fs || []) for (const mine of [f.a, f.b]) if (ids.includes(mine)) friends.push({ hero: nameOf(mine), friend: nameOf(mine === f.a ? f.b : f.a), at: f.made_at });
      }
    } catch (_e) { /* not set up yet (migration 0054) */ }
    const T = await wordsFor(s.portal_lang);
    if (await send(s.user_id, 'report', key, reportParts(save, count || 0, s.email_reports, Date.now(), opened, friends, T), s, address, s.email_reports, T)) sent++;
  }
  return json({ ok: true, sent });
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const q = new URL(req.url).searchParams;
  try {
    if (q.get('u') !== null) return await unsubscribe(q.get('u') || '', q.get('k') || '', q.get('t') || '');
    if (req.headers.get('authorization') && !req.headers.get('x-cron-secret')) {
      let body: Record<string, unknown> = {}; try { body = await req.json(); } catch (_e) { /* none */ }
      if (body.action === 'test') return await testEmail(req);
    }
    const cron = req.headers.get('x-cron-secret') || '';
    if (cron.length < 32 || cron.length > 128) return json({ error: 'not allowed' }, 403);
    const { data } = await db.rpc('parent_email_cron_ok', { p: cron });
    if (data !== true) return json({ error: 'not allowed' }, 403);
    return await run();
  } catch (e) { console.log('error', String(e)); return json({ error: 'server' }, 500); }
});
