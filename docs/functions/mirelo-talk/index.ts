// Supabase Edge Function "mirelo-talk" (SPEC-027 version 5). Source kept here so every change has a commit. Deploy with verify_jwt
// off. One turn of a live talk with Teacher Mirelo: the game sends the subject, the child's level, up to 3 hard kinds, the question
// the game picked (text, three choices, the right one), up to 5 game facts, the place, what the child tapped and the talk so far
// (each earlier turn carries this function's signature, so only words this function sent come back). logic.mjs checks every
// field. The first turn asks the database for a talk (mirelo_talk_begin: the grown-up's switch, the owner's switch, the month's
// AI cap, then the pass, top-up, Supporter talks or the family's talk bank). Claude writes Mirelo's words and the reply buttons
// (structured output); the words are checked in code and, while the owner's mirelo_check2 is 1, by a second, separate request.
// A failed check is written once more; a second failure answers { ok: false, why: 'check' } and the game goes on with its
// built-in talk. Nothing typed or said by anyone is ever sent: the child only taps.
// Secret, set only in Supabase (never in this repository): ANTHROPIC_API_KEY. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are
// given by Supabase; the signature key is made from the service key and never leaves this function.
//
// SPEC-137 (EPIC-18): a study-desk talk (desk: true) may break a question into steps (step: { n, m, whole }); every talk sends what
// the child chose on the turn before (chose: { mean, pick, via: 'tap' | 'voice' }), and every live talk's turns (at the desk or in
// the world) are kept 30 days for the child's grown-ups (tutor_turn_save; tutor_turn_fail marks a turn that failed the checks). French (subject 'fr') is checked so Claude
// writes no French the game did not give (../_shared/fr-words.mjs). Deploy with ../_shared/talk-lang.mjs and ../_shared/fr-words.mjs.
//
// POST { game, secret, talk, subject, level, event, hard, q: { kind, text, choices, right }, facts, place, hist, desk, step, chose }
// Answers { ok: true, talk, n, say, replies: [{ label, mean }], sig } or { ok: false, why: 'off' | 'owner' | 'cap' | 'none' | 'end' | 'check' | 'busy' | 'bad' }.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { checkAsk, settingsFrom, writerRequest, checkerRequest, answerJson, cleanTurn, tokensOf, sigText } from './logic.mjs';

const SITE = 'https://dreneric.com';
const API = 'https://api.anthropic.com/v1/messages';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const ORIGINS = [SITE, 'https://localhost', 'capacitor://localhost', 'http://localhost'];
const cors = (o: string | null) => ({ 'access-control-allow-origin': o && ORIGINS.includes(o) ? o : SITE, 'vary': 'origin',
  'access-control-allow-headers': 'content-type, apikey, authorization, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' });
let settingsAt = 0, settingsVal: any = null;
async function settings() {
  if (settingsVal && Date.now() - settingsAt < 60e3) return settingsVal;   // the owner's numbers, read once a minute at most
  const { data } = await db.from('market_settings').select('key,value').in('key', ['mirelo_replies', 'mirelo_check2', 'mirelo_words']);
  const { data: m } = await db.from('owner_text_settings').select('value').eq('key', 'chat_model').maybeSingle();   // the castle chats' model (Haiku)
  const model = m && /^[a-z0-9.-]{3,60}$/.test(m.value) ? m.value : 'claude-haiku-5-5';
  settingsVal = { ...settingsFrom(data || []), model, checker: model };
  settingsAt = Date.now();
  return settingsVal;
}
// The signature key: made once from the service key, so it is never stored and changes when that key is changed
let sigKey: CryptoKey | null = null;
async function sign(text: string) {
  if (!sigKey) {
    const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mirelo-talk:' + Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')));
    sigKey = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  }
  const s = new Uint8Array(await crypto.subtle.sign('HMAC', sigKey, new TextEncoder().encode(text)));
  return Array.from(s, b => b.toString(16).padStart(2, '0')).join('');
}
async function ask(params: unknown, ms: number): Promise<any> {
  const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(params), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('ai ' + r.status);
  return await r.json();
}
async function note(why: string) {
  try { await db.from('ai_runs').insert({ job: 'mirelo-talk', source: 'owner', ok: false, made: 0, approved: 0, rejected: 0, why: why.slice(0, 120) }); } catch (_e) { /* best effort */ }
}

Deno.serve(async (req: Request) => {
  const C = cors(req.headers.get('origin'));
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...C, 'content-type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: C });
  if (req.method !== 'POST') return json({ ok: false, why: 'bad' }, 405);
  const A = checkAsk(await req.json().catch(() => null));
  if (!A.ok) return json({ ok: false, why: 'bad' }, 400);
  const q = A.q;
  let talk = q.talk, fresh = false;
  try {
    if (!Deno.env.get('ANTHROPIC_API_KEY')) { await note('the key ANTHROPIC_API_KEY is not set'); return json({ ok: false, why: 'busy' }); }
    // the talk so far must be this function's own words
    for (const h of q.hist) if (await sign(sigText(talk, h.n, h.say, h.replies)) !== h.sig) return json({ ok: false, why: 'bad' }, 400);
    if (!talk) {
      const { data: b, error } = await db.rpc('mirelo_talk_begin', { p_game: q.game, p_secret: q.secret });
      if (error) return json({ ok: false, why: 'bad' }, error.message.includes('unknown_game') ? 403 : 200);
      if (!b || !b.ok) return json({ ok: false, why: ['off', 'owner', 'cap', 'none'].includes(b && b.why) ? b.why : 'none' });
      talk = b.talk; fresh = true;
    }
    const { data: n } = await db.rpc('mirelo_talk_turn', { p_talk: talk, p_game: q.game });
    if (!n) return json({ ok: false, why: 'end' });
    const S = await settings();
    let tin = 0, tout = 0, turn: any = null;
    const t0 = Date.now();
    for (let tries = 0; tries < 2 && !turn && Date.now() - t0 < 1200; tries++) {
      const m1 = await ask(writerRequest(q, S.model, S), 2500);
      let u = tokensOf(m1.usage); tin += u.in; tout += u.out;
      const a = m1.stop_reason === 'end_turn' ? cleanTurn(answerJson(m1), q, S) : null;
      if (!a) continue;
      if (S.mirelo_check2 > 0) {
        const Q = q.question, open = !['right', 'shown'].includes(q.event);
        const m2 = await ask(checkerRequest(q, { say: a.say, replies: a.replies, question: !!(Q && open), answer: Q ? Q.choices[Q.right] : '' }, S.checker), 1500);
        u = tokensOf(m2.usage); tin += u.in; tout += u.out;
        const v = answerJson(m2);
        if (!(v && v.ok === true)) continue;
      }
      turn = a;
    }
    await db.rpc('mirelo_talk_cost', { p_talk: talk, p_model: S.model, p_in: tin, p_out: tout });
    if (!turn) {
      if (!fresh) await db.rpc('tutor_turn_fail', { p_talk: talk, p_game: q.game, p_subject: q.subject });   // "Mirelo lost his words once"
      if (fresh) await db.rpc('mirelo_talk_back', { p_talk: talk, p_game: q.game });
      return json({ ok: false, why: 'check' });
    }
    {   // SPEC-137: the turn as the child saw it, kept 30 days for the grown-ups (the game's answer buttons while a question is open, then Mirelo's replies)
      const open = q.question && !['right', 'shown'].includes(q.event);
      const buttons = [...(open ? q.question.choices.map((c: string) => ({ label: c, mean: 'answer' })) : []), ...turn.replies.map((r: any) => ({ label: r.label, mean: r.mean }))];
      await db.rpc('tutor_turn_save', { p_talk: talk, p_game: q.game, p_subject: q.subject, p_n: n, p_say: turn.say, p_buttons: buttons, p_prev: q.chose });
    }
    return json({ ok: true, talk, n, say: turn.say, replies: turn.replies, sig: await sign(sigText(talk, n, turn.say, turn.replies)) });
  } catch (e) {
    const why = String((e as Error)?.message || e).replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 90);
    console.error('mirelo-talk: ' + why);
    if (fresh && talk) { try { await db.rpc('mirelo_talk_back', { p_talk: talk, p_game: q.game }); } catch (_e) { /* best effort */ } }
    if (/^ai /.test(why) || /timeout|abort/i.test(why)) await note(why);
    return json({ ok: false, why: 'busy' });
  }
});
