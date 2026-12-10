// Supabase Edge Function "staff-talk" (SPEC-110, EPIC-10). Source kept here so every change has a commit. Deploy with verify_jwt
// off, with ../staff-lives/logic.mjs as a file of the deploy (the activity and story lists).
// A castle chat: the game sends one preset question's number and game facts (logic.mjs checks each); the database decides whether
// the child has a chat left (chat_take: the grown-up's switch, the month's AI cap, the plan's chats, then sparks within the
// grown-up's daily cap). Claude writes the answer (structured output), the line is checked in code and by a second, separate
// AI request, and only then saved (castle_chats, 30 days, for the child's grown-ups) and returned. A failed check, or the AI
// not answering, uses nothing and the game shows a written line. Nothing typed by anyone is ever sent.
// Secret, set only in Supabase (never in this repository): ANTHROPIC_API_KEY. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are
// given by Supabase.
//
// POST { game, secret, castle: { num, size, style, restored }, staff: { slot, job, name, mood, act, story }, question,
//        hero: { name, helped, what } }
// Answers { ok: true, line, action, left } or { ok: false, why: 'off' | 'cap' | 'none' | 'check' | 'busy' | 'bad' | 'server' }.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { checkAsk, settingsFrom, writerRequest, checkerRequest, answerJson, cleanAnswer, tokensOf, lineOk, JOBS } from './logic.mjs';

const SITE = 'https://dreneric.com';
const API = 'https://api.anthropic.com/v1/messages';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
// The game runs on the website and in the Android app (Capacitor serves it from its own origin)
const ORIGINS = [SITE, 'https://localhost', 'capacitor://localhost', 'http://localhost'];
const cors = (o: string | null) => ({ 'access-control-allow-origin': o && ORIGINS.includes(o) ? o : SITE, 'vary': 'origin',
  'access-control-allow-headers': 'content-type, apikey, authorization, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' });
let settingsAt = 0, settingsVal: any = null;
async function settings() {
  if (settingsVal && Date.now() - settingsAt < 60e3) return settingsVal;   // the owner's numbers, read once a minute at most
  const { data } = await db.from('market_settings').select('key,value').in('key', ['chat_max_len', 'chat_price_in', 'chat_price_out']);
  const { data: m } = await db.from('owner_text_settings').select('value').eq('key', 'chat_model').maybeSingle();
  settingsVal = { ...settingsFrom(data || []), model: (m && /^[a-z0-9.-]{3,60}$/.test(m.value) ? m.value : 'claude-haiku-5-5') };
  settingsAt = Date.now();
  return settingsVal;
}
async function ask(params: unknown): Promise<any> {
  const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(params), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('ai ' + r.status);
  return await r.json();
}
// One row in ai_runs when the AI did not answer, so a key that is out of credit or not working is seen (counts only)
async function note(why: string) {
  try { await db.from('ai_runs').insert({ job: 'staff-talk', source: 'owner', ok: false, made: 0, approved: 0, rejected: 0, why: why.slice(0, 120) }); } catch (_e) { /* best effort */ }
}

Deno.serve(async (req: Request) => {
  const C = cors(req.headers.get('origin'));
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...C, 'content-type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: C });
  if (req.method !== 'POST') return json({ ok: false, why: 'bad' }, 405);
  const A = checkAsk(await req.json().catch(() => null));
  if (!A.ok) return json({ ok: false, why: 'bad' }, 400);
  const q = A.q;
  let took = '';
  try {
    if (!Deno.env.get('ANTHROPIC_API_KEY')) { await note('the key ANTHROPIC_API_KEY is not set'); return json({ ok: false, why: 'busy' }); }
    const { data: t, error } = await db.rpc('chat_take', { p_game: q.game, p_secret: q.secret });
    if (error) return json({ ok: false, why: /slow_down/.test(error.message) ? 'busy' : 'bad' }, error.message.includes('unknown_game') ? 403 : 200);
    if (t !== 'plan' && t !== 'spark') return json({ ok: false, why: t === 'off' || t === 'cap' ? t : 'none' });
    took = t;
    const S = await settings();
    const { data: recent } = await db.rpc('chat_recent', { p_game: q.game, p_castle: q.castle.num, p_slot: q.staff.slot });
    const [jobWords, dept] = JOBS[q.staff.job];
    let tin = 0, tout = 0;
    const m1 = await ask(writerRequest(q, Array.isArray(recent) ? recent : [], S.model, S.chat_max_len));
    let u = tokensOf(m1.usage); tin += u.in; tout += u.out;
    const a = m1.stop_reason === 'end_turn' ? cleanAnswer(answerJson(m1), dept, S.chat_max_len, q.lang) : null;
    let ok = false;
    if (a) {
      const m2 = await ask(checkerRequest(q.question, q.staff.name + ', ' + jobWords, a.line, S.model, q.lang));
      u = tokensOf(m2.usage); tin += u.in; tout += u.out;
      const v = answerJson(m2);
      ok = !!(v && v.ok === true) && lineOk(a.line, S.chat_max_len, q.lang);
    }
    await db.rpc('chat_cost', { p_game: q.game, p_kind: took, p_model: S.model, p_in: tin, p_out: tout });
    if (!ok || !a) { await db.rpc('chat_give_back', { p_game: q.game, p_kind: took }); took = ''; return json({ ok: false, why: 'check' }); }
    await db.rpc('chat_save', { p_game: q.game, p_castle: q.castle.num, p_slot: q.staff.slot, p_staff: q.staff.name + ', ' + jobWords, p_question: q.question, p_answer: a.line, p_action: a.action });
    const { data: st } = await db.rpc('chat_left', { g: q.game }).then((r: any) => r, () => ({ data: null }));
    return json({ ok: true, line: a.line, action: a.action, kind: took, left: typeof st === 'number' ? st : null });
  } catch (e) {
    // what went wrong, in a few words (for example "ai 529"): never anything about a child, a key or a request
    const why = String((e as Error)?.message || e).replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 90);
    console.error('staff-talk: ' + why);
    if (took) { try { await db.rpc('chat_give_back', { p_game: q.game, p_kind: took }); } catch (_e) { /* best effort */ } }
    if (/^ai /.test(why) || /timeout|abort/i.test(why)) await note(why);
    return json({ ok: false, why: 'busy' });
  }
});
