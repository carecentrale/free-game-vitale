// Supabase Edge Function "translate" (SPEC-117 part D, EPIC-13). Source kept here so every change has a commit. Deploy with verify_jwt off.
// It translates the game's new or changed English lines into each language with Claude, checks every line in code and with a
// second, separate AI request, and stores them in translations (migration 0059) with their state. The website's build pulls the
// checked and approved lines into www/lang/<code>.json (scripts/lang-pull.mjs). Only game text is sent: never anything about a
// child or a player. Nothing a child does calls this function.
// With tr_batch 1 it uses Anthropic's Message Batches API (half price, results within 24 hours): a run is two steps (write, then
// check), each carried on by the schedule's tick (every 30 minutes). With tr_batch 0 it asks directly, a few requests a tick.
// It stops at the month's AI cap and at its own limit tr_cap_month (US dollars): new lines then stay in English.
// With the owner's tr_model starting with "google" (Nick's choice of 11 Dec 2026) it translates with Google's Cloud Translation API
// instead (secret GOOGLE_TRANSLATE_KEY, an API key limited to that API), a few requests a tick, with the check in code only.
// Secret, set only in Supabase (never in this repository): ANTHROPIC_API_KEY. The schedule's call carries a secret made inside the
// database and kept in its vault (tr_cron_ok checks it). SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are given by Supabase.
//
// POST {action:'tick'} (the schedule): carry on a run, or start one when lines are waiting. POST {action:'run'} (the owner's
// Translate now): the same, started by the owner.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { settingsFrom, usageUsd, enLines, factLines, needWork, chunks, customId, fromCustomId, writerRequest, checkerRequest, answerJson, takeWritten, takeChecked, LANG_WORDS,
  FR_CHECK_FILES, frCheckItems, frCheckNeed, frBackRequest, frMatchRequest, takeBack, takeMatch,
  isGoogle, googleChunks, googleRequest, googleUsd, takeGoogle, GOOGLE_PRICE_PER_M } from './logic.mjs';

const OWNER = 'yammay@gmail.com';   // the owner's sign-in account (only it may start a run by hand), not the public contact
const SITE = 'https://dreneric.com';
const LANGS = Object.keys(LANG_WORDS);   // fr, es
const API = 'https://api.anthropic.com/v1/messages';
const url = Deno.env.get('SUPABASE_URL')!;
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'access-control-allow-origin': SITE, 'access-control-allow-headers': 'content-type, apikey, authorization', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const headers = () => ({ 'content-type': 'application/json', 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2023-06-01' });
const aiErr = async (r: Response) => { const t = await r.text().catch(() => ''); return new Error('ai ' + r.status + ' ' + ((/"message":\s*"([^"]{0,70})/.exec(t) || [])[1] || '')); };
const DIRECT_PER_TICK = 4;   // without batches: requests a tick (each writes and checks one chunk)
const GOOGLE_CHARS_PER_TICK = 150000;   // Google: characters sent a tick (the whole game and website, about 430,000 a language, in a few hours)
const GOOGLE_API = 'https://translation.googleapis.com/language/translate/v2';
async function google(body: unknown): Promise<any> {
  const r = await fetch(GOOGLE_API, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': Deno.env.get('GOOGLE_TRANSLATE_KEY')! }, body: JSON.stringify(body) });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error('google ' + r.status + ' ' + ((/"message":\s*"([^"]{0,70})/.exec(t) || [])[1] || '')); }
  return await r.json();
}

type Job = { id: number; phase: string; batch_id: string; source: string; model: string; lines: number; plan: any; started_at: string };

async function submit(requests: { custom_id: string; params: unknown }[]): Promise<string> {
  const r = await fetch(API + '/batches', { method: 'POST', headers: headers(), body: JSON.stringify({ requests }) });
  if (!r.ok) throw await aiErr(r);
  return (await r.json()).id;
}
async function results(id: string): Promise<any[] | null> {
  const r = await fetch(API + '/batches/' + id, { headers: headers() });
  if (!r.ok) throw await aiErr(r);
  const b = await r.json();
  if (b.processing_status !== 'ended') return null;
  const t = await fetch(b.results_url, { headers: headers() });
  if (!t.ok) throw await aiErr(t);
  return (await t.text()).split('\n').filter(l => l.trim()).map(l => { try { return JSON.parse(l); } catch (_e) { return null; } }).filter(Boolean);
}
async function ask(params: unknown): Promise<any> {
  const r = await fetch(API, { method: 'POST', headers: headers(), body: JSON.stringify(params) });
  if (!r.ok) throw await aiErr(r);
  return await r.json();
}
async function settings() {
  const { data } = await db.from('market_settings').select('key,value').like('key', 'tr_%');
  const { data: t } = await db.from('owner_text_settings').select('key,value').in('key', ['tr_model', 'tr_check_model']);
  return settingsFrom(data || [], t || []);
}
async function note(source: string, ok: boolean, n: { made?: number; approved?: number; rejected?: number }, why: string) {
  try { await db.from('ai_runs').insert({ job: 'translate', source: source === 'schedule' ? 'weekly' : 'owner', ok, made: n.made || 0, approved: n.approved || 0, rejected: n.rejected || 0, why: why ? why.slice(0, 120) : null }); } catch (_e) { /* best effort */ }
}
async function cost(model: string, msgs: any[], pin: number, pout: number, batch: boolean) {
  const u = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  for (const m of msgs) if (m && m.usage) for (const k of Object.keys(u)) (u as any)[k] += m.usage[k] || 0;
  const usd = usageUsd(u, pin, pout, batch);
  await db.rpc('tr_cost', { p_model: model, p_in: u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens, p_out: u.output_tokens, p_usd: usd });
  return usd;
}
// The English lines and the name table, from the website (the files the game ships), with the website's own lines (SPEC-119)
async function sources() {
  const [e, n, w] = await Promise.all(['/lang/en.json', '/lang/names.json', '/lang/site-en.json'].map(f => fetch(SITE + f, { cache: 'no-store' })));
  if (!e.ok) throw new Error('en.json ' + e.status);
  return { en: { ...enLines(await e.json()), ...(w.ok ? enLines(await w.json()) : {}) }, names: n.ok ? await n.json() : {} };
}
async function rowsOf(lang: string) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('translations').select('key,en,en_now,state').eq('lang', lang).range(from, from + 999);
    if (error) throw new Error('read ' + error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
// What is left of this month's limits, in US dollars (the job's own limit and the game's AI cap)
async function room(S: any): Promise<number> {
  const { data: spent } = await db.rpc('tr_month_usd');
  let left = S.tr_cap_month - Number(spent || 0);
  if (isGoogle(S)) return left;   // Google is not counted in the game's AI cap (0081): only the job's own limit
  const { data: cap } = await db.rpc('ai_cap_now'), { data: used } = await db.rpc('ai_month_cost');
  if (cap && Number.isFinite(Number(cap.cap_cad))) left = Math.min(left, (Number(cap.cap_cad) - Number(used || 0)) / 1.4);
  return left;
}
// A rough cost of one chunk (write and check), to stop before the limit: about 4 characters a token, the answer as long again
const chunkUsd = (keys: string[], en: Record<string, string>, S: any) => {
  const chars = keys.reduce((s, k) => s + en[k].length + k.length + 20, 0), tin = chars / 4 + 3000, tout = chars / 3;
  return ((tin * S.tr_price_in + tout * S.tr_price_out) + (tin + tout) * S.tr_check_price_in + keys.length * 15 * S.tr_check_price_out) / 1e6 * (S.tr_batch ? 0.5 : 1);
};

// The languages the owner turned on for players, and their server-made lines (SPEC-117 part G): the approved facts
async function langsOn(): Promise<string[]> {
  const { data } = await db.from('market_settings').select('key,value').in('key', LANGS.map(l => 'lang_' + l));
  return LANGS.filter(l => (data || []).some((r: any) => r.key === 'lang_' + l && Number(r.value) === 1));
}
async function serverLines(): Promise<Record<string, string>> {
  const rows: any[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await db.from('bird_facts').select('id,v1,v2,v3,v4,v5').eq('status', 'approved').order('id').range(from, from + 999);
    if (error) throw new Error('facts ' + error.message);
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return factLines(rows);
}
// Plan a run: every language's waiting lines in chunks, as many as the month's limits allow
async function plan(S: any) {
  const src = await sources(), names = src.names;
  const on = await langsOn(), server = on.length ? await serverLines() : {};
  const en = { ...src.en, ...server };
  let left = await room(S);
  const out: { lang: string; keys: string[] }[] = [];
  let capped = false, waiting = 0;
  for (const lang of LANGS) {
    const need = needWork(on.includes(lang) ? en : src.en, await rowsOf(lang));
    waiting += need.length;
    const src_ = on.includes(lang) ? en : src.en;
    for (const keys of (isGoogle(S) ? googleChunks(need, src_) : chunks(need, S.tr_chunk))) {
      const c = isGoogle(S) ? keys.reduce((n, k) => n + src_[k].length, 0) / 1e6 * GOOGLE_PRICE_PER_M : chunkUsd(keys, en, S);
      if (c > left) { capped = true; break; }
      left -= c; out.push({ lang, keys });
    }
  }
  return { en, names, out, capped, waiting };
}

async function start(source: string, S: any): Promise<Record<string, unknown>> {
  const { data: busy } = await db.from('tr_jobs').select('id').in('phase', ['write', 'check']).limit(1);
  if (busy && busy.length) return { ok: false, error: 'busy' };
  const p = await plan(S);
  if (!p.waiting) return { ok: true, waiting: 0 };
  if (!p.out.length) {
    const { data: last } = await db.from('tr_jobs').select('phase,started_at').order('id', { ascending: false }).limit(1);
    if (!(last && last[0] && last[0].phase === 'skipped' && Date.now() - Date.parse(last[0].started_at) < 864e5)) {
      await db.from('tr_jobs').insert({ phase: 'skipped', source, model: S.model, lines: p.waiting, why: 'the monthly limit is reached: new lines stay in English' });
      await note(source, false, {}, 'the monthly limit is reached: new lines stay in English');
    }
    return { ok: false, error: 'cap', waiting: p.waiting };
  }
  const en: Record<string, string> = {};
  for (const c of p.out) for (const k of c.keys) en[k] = p.en[k];
  const lines = p.out.reduce((s, c) => s + c.keys.length, 0);
  if (isGoogle(S)) {
    // Google: requests until GOOGLE_CHARS_PER_TICK characters, the rest on the next ticks
    let made = 0, held = 0, sent = 0;
    for (const c of p.out) {
      const req = googleRequest(c.lang, c.keys, en, p.names), chars = req.q.reduce((n: number, t: string) => n + t.length, 0);
      if (sent && sent + chars > GOOGLE_CHARS_PER_TICK) break;
      const a = await google(req);
      sent += chars;
      await db.rpc('tr_cost', { p_model: S.model, p_in: chars, p_out: 0, p_usd: googleUsd(req) });
      const rows = takeGoogle(c.lang, c.keys, en, a);
      if (rows.length) await db.rpc('tr_put', { p_rows: rows, p_who: 'ai' });
      made += rows.length; held += rows.filter(r => r.state === 'held').length;
    }
    await db.from('tr_jobs').insert({ phase: 'done', source, model: S.model, lines: made, why: (held ? held + ' lines held for a person; ' : '') + 'Google, ' + sent + ' characters' });
    await note(source, true, { made, approved: made - held, rejected: held }, p.capped ? 'Google, stopped at the monthly limit' : 'Google');
    return { ok: true, lines: made, chars: sent, waiting: p.waiting };
  }
  if (!S.tr_batch) {
    // without batches: a few chunks now, the rest on the next ticks
    let made = 0, held = 0;
    for (const c of p.out.slice(0, DIRECT_PER_TICK)) {
      const w = await ask(writerRequest(c.lang, c.keys, en, p.names, S.model));
      await cost(S.model, [w], S.tr_price_in, S.tr_price_out, false);
      const t = takeWritten(c.lang, c.keys, en, w.stop_reason === 'end_turn' ? answerJson(w) : null);
      await db.rpc('tr_put', { p_rows: t.rows, p_who: 'ai' });
      if (t.toCheck.length) {
        const k = await ask(checkerRequest(c.lang, t.toCheck, p.names, S.checkModel));
        await cost(S.checkModel, [k], S.tr_check_price_in, S.tr_check_price_out, false);
        const ck = takeChecked(t.toCheck, k.stop_reason === 'end_turn' ? answerJson(k) : null);
        await db.rpc('tr_put', { p_rows: ck, p_who: 'check' });
        held += ck.filter(r => r.state === 'held').length;
      }
      made += t.rows.length; held += t.rows.filter(r => r.state === 'held').length;
    }
    await db.from('tr_jobs').insert({ phase: 'done', source, model: S.model, lines: made, why: held ? held + ' lines held for a person' : '' });
    await note(source, true, { made, rejected: held }, p.capped ? 'stopped at the monthly limit' : '');
    return { ok: true, lines: made, waiting: p.waiting };
  }
  const chunksBy: Record<string, string[][]> = {};
  const reqs = p.out.map(c => { (chunksBy[c.lang] = chunksBy[c.lang] || []).push(c.keys); return { custom_id: customId('w', c.lang, chunksBy[c.lang].length - 1), params: writerRequest(c.lang, c.keys, en, p.names, S.model) }; });
  const id = await submit(reqs);
  await db.from('tr_jobs').insert({ phase: 'write', batch_id: id, source, model: S.model, lines, plan: { chunks: chunksBy, en, names: p.names }, why: p.capped ? 'part only: the monthly limit' : '' });
  return { ok: true, started: lines, waiting: p.waiting };
}

// Carry a run on by one step, when its batch has ended
async function step(job: Job, S: any): Promise<void> {
  const res = await results(job.batch_id);
  const now = new Date().toISOString();
  if (!res) {
    if (Date.now() - Date.parse(job.started_at) > 3 * 864e5) { await db.from('tr_jobs').update({ phase: 'failed', why: 'a batch took more than 3 days', updated_at: now }).eq('id', job.id); await note(job.source, false, {}, 'a batch took more than 3 days'); }
    return;
  }
  const P = job.plan || {}, en = P.en || {}, names = P.names || {};
  const msgOf = (x: any) => x.result && x.result.type === 'succeeded' ? x.result.message : null;
  if (job.phase === 'write') {
    await cost(S.model, res.map(msgOf), S.tr_price_in, S.tr_price_out, true);
    const check: Record<string, any[][]> = {}, reqs: { custom_id: string; params: unknown }[] = [];
    let made = 0, held = 0;
    for (const x of res) {
      const id = fromCustomId(x.custom_id), keys = id && P.chunks && P.chunks[id.lang] && P.chunks[id.lang][id.i];
      if (!id || !keys) continue;
      const m = msgOf(x), t = takeWritten(id.lang, keys, en, m && m.stop_reason === 'end_turn' ? answerJson(m) : null);
      if (t.rows.length) await db.rpc('tr_put', { p_rows: t.rows, p_who: 'ai' });
      made += t.rows.length; held += t.rows.length - t.toCheck.length;
      if (t.toCheck.length) { (check[id.lang] = check[id.lang] || []).push(t.toCheck); reqs.push({ custom_id: customId('c', id.lang, check[id.lang].length - 1), params: checkerRequest(id.lang, t.toCheck, names, S.checkModel) }); }
    }
    if (reqs.length) {
      const bid = await submit(reqs);
      await db.from('tr_jobs').update({ phase: 'check', batch_id: bid, model: S.checkModel, plan: { check }, updated_at: now }).eq('id', job.id);
      return;
    }
    await db.from('tr_jobs').update({ phase: 'done', plan: {}, why: held ? held + ' lines held for a person' : '', updated_at: now }).eq('id', job.id);
    await note(job.source, true, { made, rejected: held }, '');
    return;
  }
  // the check's answers
  await cost(S.checkModel, res.map(msgOf), S.tr_check_price_in, S.tr_check_price_out, true);
  let ok = 0, held = 0;
  for (const x of res) {
    const id = fromCustomId(x.custom_id), items = id && P.check && P.check[id.lang] && P.check[id.lang][id.i];
    if (!id || !items) continue;
    const m = msgOf(x), rows = takeChecked(items, m && m.stop_reason === 'end_turn' ? answerJson(m) : null);
    if (rows.length) await db.rpc('tr_put', { p_rows: rows, p_who: 'check' });
    ok += rows.filter(r => r.state === 'checked').length; held += rows.filter(r => r.state === 'held').length;
  }
  await db.from('tr_jobs').update({ phase: 'done', plan: {}, why: held ? held + ' lines held for a person' : '', updated_at: now }).eq('id', job.id);
  await note(job.source, true, { made: job.lines, approved: ok, rejected: held }, '');
}

// ---- French list check (SPEC-122 version 3, EPIC-14) ----
// Each tick, while entries of the French lists are new or changed, a few chunks are translated back (blind) and checked against
// the lists' meanings, directly (not in a batch: about 825 short entries in all, well under US$ 0.50). Results go to fr_checks
// (migration 0067); flagged entries wait for the owner's Languages card. It stops at the same monthly limits as translating.
const FR_CHECK_CHUNK = 60, FR_CHECK_PER_TICK = 2;
async function frCheckTick(S: any): Promise<Record<string, unknown>> {
  const texts: Record<string, string> = {};
  for (const [k, f] of Object.entries(FR_CHECK_FILES)) { const r = await fetch(SITE + '/quiz/fr/' + f, { cache: 'no-store' }); if (r.ok) texts[k] = await r.text(); }
  const items = frCheckItems(texts);
  if (!items.length) return { fr_check: 'no lists' };
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('fr_checks').select('file,french,english,spanish').range(from, from + 999);
    if (error) return { fr_check: 'not set up (migration 0067)' };
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const need = frCheckNeed(items, rows);
  if (!need.length) return { fr_check: 'done' };
  let done = 0, flagged = 0;
  for (const part of chunks(need, FR_CHECK_CHUNK).slice(0, FR_CHECK_PER_TICK)) {
    if (await room(S) < 0.05) { await note('schedule', false, {}, 'French list check: the monthly limit is reached'); break; }
    const b = await ask(frBackRequest(part, S.checkModel));
    await cost(S.checkModel, [b], S.tr_check_price_in, S.tr_check_price_out, false);
    const back = takeBack(part, b.stop_reason === 'end_turn' ? answerJson(b) : null);
    if (!back.length) continue;
    const m = await ask(frMatchRequest(back, S.model));
    await cost(S.model, [m], S.tr_price_in, S.tr_price_out, false);
    const out = takeMatch(back, m.stop_reason === 'end_turn' ? answerJson(m) : null);
    if (out.length) { const { error } = await db.from('fr_checks').upsert(out, { onConflict: 'file,french' }); if (error) throw new Error('fr_checks ' + error.message); }
    done += out.length; flagged += out.filter(r => r.state === 'flagged').length;
  }
  if (done) await note('schedule', true, { made: done, rejected: flagged }, 'French list check');
  return { fr_check: done + ' checked, ' + flagged + ' flagged, ' + Math.max(0, need.length - done) + ' waiting' };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let source = '';
  try {
    const cron = req.headers.get('x-cron-secret') || '';
    let byCron = false, allowed = false;
    if (cron.length >= 32 && cron.length <= 128) { const { data } = await db.rpc('tr_cron_ok', { p: cron }); byCron = allowed = data === true; }
    if (!allowed) {
      const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
      const { data } = await asUser.auth.getUser();
      allowed = !!data && !!data.user && data.user.email === OWNER;
    }
    if (!allowed) return json({ ok: false, error: 'owner only' }, 403);
    source = byCron ? 'schedule' : 'owner';
    const S = await settings();
    const keyName = isGoogle(S) ? 'GOOGLE_TRANSLATE_KEY' : 'ANTHROPIC_API_KEY';
    if (!Deno.env.get(keyName)) { await note(source, false, {}, 'the key ' + keyName + ' is not set'); return json({ ok: false, error: 'no key' }); }
    // the French list check needs Claude (it compares meanings): it waits while Google translates
    const fc = isGoogle(S) ? { fr_check: 'waits: needs Claude' } : await frCheckTick(S).catch(e => ({ fr_check: 'failed: ' + String((e as Error)?.message || e).replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 80) }));
    const { data: jobs } = await db.from('tr_jobs').select('*').in('phase', ['write', 'check']);
    if (!isGoogle(S)) for (const j of jobs || []) await step(j as Job, S);   // Claude batches only
    const { data: still } = await db.from('tr_jobs').select('id').in('phase', ['write', 'check']).limit(1);
    if (still && still.length) return json({ ok: true, waiting: 'batch', ...fc });
    return json({ ...(await start(source, S)), ...fc });
  } catch (e) {
    const why = String((e as Error)?.message || e).replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 90);
    console.error('translate: ' + why);
    if (source) await note(source, false, {}, why);
    return json({ ok: false, error: 'server', why });
  }
});
