// Supabase Edge Function "bird-facts" (SPEC-037). Source kept here so every change has a commit. Deploy with verify_jwt off.
// It writes new fun facts about the game's birds with Anthropic's API (Claude) and has each one checked by a second,
// separate request before it can reach any game. Nothing about any child or player is sent: only the bird kind, the
// place, the rules and facts already in the pool (see logic.mjs). Nothing a child does calls this function.
// Secret, set only in Supabase (never in this repository): ANTHROPIC_API_KEY (the owner's key). Optional: FACTS_MODEL (the
// Claude model to use; a small, low-cost one is enough). The weekly call (migration 0021) carries a secret that was made
// inside the database and is kept in its vault; this function asks the database whether it is the right one, and never sees it.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are given by Supabase.
//
// POST {action:'run', kind?} with the owner's sign-in, or with the weekly call's header x-cron-secret: writes and checks new
// facts, for 100 seconds at most in one call (the weekly schedule calls three times, ten minutes apart).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { run, DAILY_START, KINDS, treeKindsFrom, bushKindsFrom, setTreeKinds, isTreeKind } from './logic.mjs';

const OWNER = 'yammay@gmail.com';   // the owner's sign-in account (only it may ask for new facts), not the public contact
const SITE = 'https://dreneric.com';
const MODEL = Deno.env.get('FACTS_MODEL') || 'claude-haiku-5-5';
const url = Deno.env.get('SUPABASE_URL')!;
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'access-control-allow-origin': SITE, 'access-control-allow-headers': 'content-type, apikey, authorization', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });

async function ask(request: Record<string, unknown>): Promise<string> {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(request),
  });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error('ai ' + r.status + ' ' + ((/"message":\s*"([^"]{0,70})/.exec(t) || [])[1] || '')); }   // Anthropic's own short reason, for example "credit balance is too low"
  const j = await r.json();
  return (j.content || []).map((c: { text?: string }) => c.text || '').join('');
}

// One row for every run (migration 0022), so a key that is out of credit, capped or not working is seen and can be dealt with
async function note(source: string, ok: boolean, n: { made?: number; approved?: number; rejected?: number }, why: string) {
  try {
    await db.from('ai_runs').insert({ job: 'bird-facts', source, ok, made: n.made || 0, approved: n.approved || 0, rejected: n.rejected || 0, why: why || null });
    await db.from('ai_runs').delete().lt('at', new Date(Date.now() - 365 * 86400000).toISOString());
  } catch (_e) { /* the note is best effort */ }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let source = '';
  try {
    // Who may call: the weekly call (its secret), or the owner signed in on the admin page
    const cron = req.headers.get('x-cron-secret') || '';
    let allowed = false;
    if (cron.length >= 32 && cron.length <= 128) { const { data } = await db.rpc('bird_facts_cron_ok', { p: cron }); allowed = data === true; }
    const byCron = allowed;
    if (!allowed) {
      const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
      const { data } = await asUser.auth.getUser();
      allowed = !!data && !!data.user && data.user.email === OWNER;
    }
    if (!allowed) return json({ ok: false, error: 'owner only' }, 403);
    source = byCron ? 'weekly' : 'owner';
    if (!Deno.env.get('ANTHROPIC_API_KEY')) { await note(source, false, {}, 'the key ANTHROPIC_API_KEY is not set'); return json({ ok: false, error: 'no key' }); }
    const body = await req.json().catch(() => ({}));
    // Trees (0.6.134, SPEC-064): only when the owner's switch is on (market_settings tree_facts, on when not set). Their names and sizes
    // come from the tree table on our own site; nothing else is read or sent.
    setTreeKinds({});
    const { data: tf } = await db.from('market_settings').select('value').eq('key', 'tree_facts').maybeSingle();
    // on unless the owner turned it off (on by default since 0.6.139)
    if (!tf || Number(tf.value) === 1) {
      const [rt, rb] = await Promise.all([fetch(SITE + '/data/trees.csv'), fetch(SITE + '/data/bushes.csv')]);   // bushes since 0.6.154, the same switch
      setTreeKinds({ ...(rt.ok ? treeKindsFrom(await rt.text()) : {}), ...(rb.ok ? bushKindsFrom(await rb.text()) : {}) });
    }
    const only = typeof body.kind === 'string' && (KINDS[body.kind as keyof typeof KINDS] || isTreeKind(body.kind)) ? body.kind : null;
    const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
    const began = Date.now();
    const out = await run({
      counts: async () => { const { data } = await db.from('bird_facts').select('kind').eq('status', 'approved'); const c: Record<string, number> = {}; for (const r of data || []) c[r.kind] = (c[r.kind] || 0) + 1; return c; },
      madeToday: async () => { const { count } = await db.from('bird_facts').select('id', { count: 'exact', head: true }).gte('created_at', dayStart.toISOString()); return count || 0; },
      limit: async () => { const { data } = await db.from('game_settings').select('value').eq('key', 'facts_per_day').maybeSingle(); return data ? data.value : DAILY_START; },
      pool: async (kind: string) => { const { data } = await db.from('bird_facts').select('v3').eq('kind', kind).in('status', ['approved', 'held']).limit(200); return (data || []).map((r: { v3: string }) => r.v3); },
      ask,
      timeUp: () => Date.now() - began > 100000,
      save: async (row: { kind: string; place: string; v: string[]; status: string; reason: string }) => { await db.from('bird_facts').insert({ kind: row.kind, place: row.place, v1: row.v[0] || '', v2: row.v[1] || '', v3: row.v[2] || '', v4: row.v[3] || '', v5: row.v[4] || '', status: row.status, reason: row.reason }); },
    }, MODEL, only);
    await note(source, true, out, '');
    return json({ ok: true, ...out });
  } catch (e) {
    // what went wrong, in a few words (for example "ai 404"): never anything about a caller, a key or a request
    const why = String((e as Error)?.message || e).replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 90);
    console.error('bird-facts: ' + why);
    if (source) await note(source, false, {}, why);   // only for a caller that was let in
    return json({ ok: false, error: 'server', why });
  }
});
