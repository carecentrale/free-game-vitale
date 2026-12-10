// Supabase Edge Function "staff-lives" (SPEC-109, EPIC-10). Source kept here so every change has a commit. Deploy with verify_jwt off.
// Once a week it has Claude write the next week's day plans for the castle folk, checks every line in code and with a second,
// separate AI request, and stores only checked plans in staff_plans (migration 0056). Games read one plan at a time through
// staff_plan_get. Nothing about any child or player is sent: only castle sizes, styles, jobs, the activity and story lists
// and the rules (see logic.mjs). Nothing a child does calls this function.
// It uses Anthropic's Message Batches API (half price, results within 24 hours): a run is a few steps, each started by the
// schedule's tick (every 20 minutes): write the plans, check their lines, write the failed plans again once, check those.
// Secret, set only in Supabase (never in this repository): ANTHROPIC_API_KEY (the owner's key). The schedule's call carries a
// secret made inside the database and kept in its vault (staff_lives_cron_ok checks it; this function never sees it stored).
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are given by Supabase.
//
// POST {action:'tick'} (the schedule, or the owner): carry on any run, and start next week's run when the owner's run day
// and hour have come. POST {action:'run', week:'this'|'next'} (the owner's Run now): start a run for that week now.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { settingsFrom, weekOf, weekAdd, runDue, allPlans, writerRequest, cleanPlan, checkerRequest, judgePlan, answerJson, customId, fromCustomId, keyParts, planKey, usageUsd } from './logic.mjs';

const OWNER = 'yammay@gmail.com';   // the owner's sign-in account (only it may start a run by hand), not the public contact
const SITE = 'https://dreneric.com';
const API = 'https://api.anthropic.com/v1/messages/batches';
const url = Deno.env.get('SUPABASE_URL')!;
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'access-control-allow-origin': SITE, 'access-control-allow-headers': 'content-type, apikey, authorization', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const KEEP_WEEKS = 8;
const headers = () => ({ 'content-type': 'application/json', 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2023-06-01' });
const aiErr = async (r: Response) => { const t = await r.text().catch(() => ''); return new Error('ai ' + r.status + ' ' + ((/"message":\s*"([^"]{0,70})/.exec(t) || [])[1] || '')); };

type Job = { id: number; week: string; phase: string; batch_id: string; source: string; model: string; again: string[]; started_at: string };
type Row = { key: string; plan: any; total: number };

async function submit(requests: { custom_id: string; params: unknown }[]): Promise<string> {
  const r = await fetch(API, { method: 'POST', headers: headers(), body: JSON.stringify({ requests }) });
  if (!r.ok) throw await aiErr(r);
  return (await r.json()).id;
}
// A batch's results once it has ended: null while it is still running
async function results(id: string): Promise<any[] | null> {
  const r = await fetch(API + '/' + id, { headers: headers() });
  if (!r.ok) throw await aiErr(r);
  const b = await r.json();
  if (b.processing_status !== 'ended') return null;
  const t = await fetch(b.results_url, { headers: headers() });
  if (!t.ok) throw await aiErr(t);
  return (await t.text()).split('\n').filter(l => l.trim()).map(l => { try { return JSON.parse(l); } catch (_e) { return null; } }).filter(Boolean);
}
async function settings() {
  const { data } = await db.from('market_settings').select('key,value').like('key', 'lives_%');
  const { data: m } = await db.from('owner_text_settings').select('value').eq('key', 'lives_model').maybeSingle();
  return { ...settingsFrom(data || []), model: (m && /^[a-z0-9.-]{3,60}$/.test(m.value) ? m.value : 'claude-haiku-5-5') };
}
// One row for every run step that ends (migration 0022), so a key that is out of credit, capped or not working is seen
async function note(source: string, ok: boolean, n: { made?: number; approved?: number; rejected?: number }, why: string) {
  try { await db.from('ai_runs').insert({ job: 'staff-lives', source, ok, made: n.made || 0, approved: n.approved || 0, rejected: n.rejected || 0, why: why ? why.slice(0, 120) : null }); } catch (_e) { /* best effort */ }
}
// The cost of a step's usage, in the AI costs (product staff_lives): it counts toward the month's AI cap
async function cost(model: string, res: any[], S: { lives_price_in: number; lives_price_out: number }) {
  const u = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  for (const x of res) { const m = x.result && x.result.type === 'succeeded' && x.result.message; if (m && m.usage) for (const k of Object.keys(u)) (u as any)[k] += m.usage[k] || 0; }
  const usd = usageUsd(u, S.lives_price_in, S.lives_price_out, true);
  await db.rpc('staff_lives_cost', { p_model: model, p_in: u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens, p_out: u.output_tokens, p_usd: usd });
}
const keyOf = (week: string, key: string) => { const k = keyParts(key); return { week, size: k.size, style: k.style, day: k.day, variant: k.variant }; };
const rowOf = (week: string, key: string, extra: Record<string, unknown>) => ({ ...keyOf(week, key), updated_at: new Date().toISOString(), ...extra });

// Start a run for a week: every plan is written in one batch
async function start(week: string, source: string, S: any): Promise<Record<string, unknown>> {
  const { data: busy } = await db.from('staff_lives_jobs').select('id').in('phase', ['write', 'check', 'rewrite', 'recheck']).limit(1);
  if (busy && busy.length) return { ok: false, error: 'busy' };
  // paused, or the month's AI cap reached: no run, last week's plans repeat (the week is marked, so the schedule does not ask again)
  const skip = async (why: string, error: string) => { await db.from('staff_lives_jobs').insert({ week, phase: 'skipped', batch_id: '', source, model: S.model, again: [] }); await note(source, false, {}, why); return { ok: false, error }; };
  if (!S.lives_on) return await skip('paused: games use the built-in lines', 'paused');
  const { data: cap } = await db.rpc('ai_cap_now'), { data: used } = await db.rpc('ai_month_cost');
  if (cap && Number(used) >= Number(cap.cap_cad)) return await skip('the AI cap is reached: last week repeats', 'cap');
  const plans = allPlans(S.lives_variants);
  const id = await submit(plans.map(p => ({ custom_id: customId('w', p.key), params: writerRequest(p.size, p.style, p.day, p.variant, S.model, S.lives_max_len) })));
  await db.from('staff_lives_jobs').insert({ week, phase: 'write', batch_id: id, source, model: S.model, again: [] });
  await db.from('staff_plans').delete().lt('week', weekAdd(weekOf(Date.now()), -KEEP_WEEKS));
  await db.from('staff_lives_jobs').delete().lt('started_at', new Date(Date.now() - KEEP_WEEKS * 7 * 864e5).toISOString());
  return { ok: true, started: week, plans: plans.length };
}

// Carry a run on by one step, when its batch has ended
async function step(job: Job, S: any): Promise<void> {
  const res = await results(job.batch_id);
  if (!res) {
    if (Date.now() - Date.parse(job.started_at) > 3 * 864e5) { await db.from('staff_lives_jobs').update({ phase: 'failed', updated_at: new Date().toISOString() }).eq('id', job.id); await note(job.source, false, {}, 'a batch took more than 3 days'); }
    return;
  }
  await cost(job.model, res, S);
  const writing = job.phase === 'write' || job.phase === 'rewrite', second = job.phase === 'rewrite' || job.phase === 'recheck';
  const now = new Date().toISOString(), again: string[] = [...(job.again || [])];
  if (writing) {
    // the plans as written, cleaned in code; then every one with enough good lines goes to the check
    const rows: Row[] = [], toCheck: { custom_id: string; params: unknown }[] = [], unused: string[] = [];
    for (const x of res) {
      const id = fromCustomId(x.custom_id); if (!id) continue;
      const msg = x.result && x.result.type === 'succeeded' ? x.result.message : null, raw = msg && msg.stop_reason === 'end_turn' ? answerJson(msg) : null;
      if (!raw) { (second ? unused : again).push(id.key); continue; }
      const c = cleanPlan(keyParts(id.key).size, raw, S.lives_max_len);
      if (c.kept / c.total * 100 < S.lives_pass) { (second ? unused : again).push(id.key); rows.push({ key: id.key, plan: c.plan, total: c.total }); continue; }
      rows.push({ key: id.key, plan: c.plan, total: c.total });
      toCheck.push({ custom_id: customId('c', id.key), params: checkerRequest(c.plan, S.model).request });
    }
    if (rows.length) await db.from('staff_plans').upsert(rows.map(r => rowOf(job.week, r.key, { plan: r.plan, lines_total: r.total, lines_checked: 0, lines_dropped: r.total, status: 'draft', tries: second ? 2 : 1 })));
    for (const k of unused) await db.from('staff_plans').update({ status: 'unused', updated_at: now }).match(keyOf(job.week, k)).neq('status', 'ok');
    if (toCheck.length) {
      const id = await submit(toCheck);
      await db.from('staff_lives_jobs').update({ phase: second ? 'recheck' : 'check', batch_id: id, again, updated_at: now }).eq('id', job.id);
      return;
    }
  } else {
    // the check's answers: a plan keeps only the lines with a clear yes; too few, and it is written again once (or not used)
    const { data: drafts } = await db.from('staff_plans').select('size,style,day,variant,plan,lines_total').eq('week', job.week).eq('status', 'draft');
    const byKey = new Map((drafts || []).map((d: any) => [planKey(d.size, d.style, d.day, d.variant), d]));
    for (const x of res) {
      const id = fromCustomId(x.custom_id), d = id && byKey.get(id.key); if (!d) continue;
      const msg = x.result && x.result.type === 'succeeded' ? x.result.message : null;
      const { lines } = checkerRequest(d.plan, S.model), j = judgePlan(d.plan, lines, msg ? answerJson(msg) : null, d.lines_total, S.lives_pass);
      if (j.ok) await db.from('staff_plans').update({ plan: j.plan, status: 'ok', lines_checked: d.lines_total, lines_dropped: j.dropped, updated_at: now }).match(keyOf(job.week, id!.key));
      else if (second) await db.from('staff_plans').update({ plan: j.plan, status: 'unused', lines_checked: d.lines_total, lines_dropped: j.dropped, updated_at: now }).match(keyOf(job.week, id!.key));
      else again.push(id!.key);
    }
    if (!second && again.length) {
      const id = await submit(again.map(k => { const p = keyParts(k); return { custom_id: customId('w', k), params: writerRequest(p.size, p.style, p.day, p.variant, S.model, S.lives_max_len, true) }; }));
      await db.from('staff_lives_jobs').update({ phase: 'rewrite', batch_id: id, again: [], updated_at: now }).eq('id', job.id);
      return;
    }
  }
  // the run is done: what is left as a draft is not used; one note with the week's numbers
  if (!second && again.length) {   // written plans all failed in code: write them again once
    const id = await submit(again.map(k => { const p = keyParts(k); return { custom_id: customId('w', k), params: writerRequest(p.size, p.style, p.day, p.variant, S.model, S.lives_max_len, true) }; }));
    await db.from('staff_lives_jobs').update({ phase: 'rewrite', batch_id: id, again: [], updated_at: now }).eq('id', job.id);
    return;
  }
  await db.from('staff_plans').update({ status: 'unused', updated_at: now }).eq('week', job.week).eq('status', 'draft');
  await db.from('staff_lives_jobs').update({ phase: 'done', updated_at: now }).eq('id', job.id);
  const { data: all } = await db.from('staff_plans').select('status,lines_total,lines_dropped').eq('week', job.week);
  const ok = (all || []).filter((r: any) => r.status === 'ok');
  await note(job.source, true, { made: ok.length, approved: ok.reduce((s: number, r: any) => s + r.lines_total - r.lines_dropped, 0), rejected: (all || []).reduce((s: number, r: any) => s + r.lines_dropped, 0) }, ok.length < (all || []).length ? (all!.length - ok.length) + ' plans not used' : '');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let source = '';
  try {
    // Who may call: the schedule (its secret), or the owner signed in on the admin page
    const cron = req.headers.get('x-cron-secret') || '';
    let byCron = false, allowed = false;
    if (cron.length >= 32 && cron.length <= 128) { const { data } = await db.rpc('staff_lives_cron_ok', { p: cron }); byCron = allowed = data === true; }
    if (!allowed) {
      const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
      const { data } = await asUser.auth.getUser();
      allowed = !!data && !!data.user && data.user.email === OWNER;
    }
    if (!allowed) return json({ ok: false, error: 'owner only' }, 403);
    source = byCron ? 'weekly' : 'owner';
    if (!Deno.env.get('ANTHROPIC_API_KEY')) { await note(source, false, {}, 'the key ANTHROPIC_API_KEY is not set'); return json({ ok: false, error: 'no key' }); }
    const body = await req.json().catch(() => ({}));
    const S = await settings(), now = Date.now(), thisWeek = weekOf(now), nextWeek = weekAdd(thisWeek, 1);
    // carry on every run that is waiting for a batch
    const { data: jobs } = await db.from('staff_lives_jobs').select('*').in('phase', ['write', 'check', 'rewrite', 'recheck']);
    for (const j of jobs || []) await step(j as Job, S);
    if (body.action === 'run' && !byCron) return json(await start(body.week === 'next' ? nextWeek : thisWeek, 'owner', S));
    if (S.lives_on && runDue(now, S.lives_run_day, S.lives_run_hour)) {
      const { data: had } = await db.from('staff_lives_jobs').select('id').eq('week', nextWeek).limit(1);
      if (!had || !had.length) return json(await start(nextWeek, source, S));
    }
    return json({ ok: true, waiting: (jobs || []).length });
  } catch (e) {
    // what went wrong, in a few words (for example "ai 404"): never anything about a caller, a key or a request
    const why = String((e as Error)?.message || e).replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 90);
    console.error('staff-lives: ' + why);
    if (source) await note(source, false, {}, why);
    return json({ ok: false, error: 'server', why });
  }
});
