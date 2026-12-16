// Owner metrics (SPEC-149 parts B and C): the nightly server function (docs/functions/owner-metrics), its database step
// (migration 0083) and the Owner metrics tab in Insights. Here: when the job runs, the rows it saves (numbers only, no
// visit code, world code or name), the totals sent to PostHog, the Google and Play readers, owner-only rules, and the tab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as L from '../../docs/functions/owner-metrics/logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const index = read('docs/functions/owner-metrics/index.ts'), sql = read('docs/migrations/0083_owner_metrics_job.sql');
const at = s => Date.parse(s);

test('the job runs once a night at the owner\'s Toronto hour, through daylight saving time', () => {
  const S = { on: true, hour: 4, top_n: 10 };
  assert.equal(L.torontoParts(at('2026-12-16T09:20:00Z')).hour, 4);           // winter: UTC-5
  assert.equal(L.torontoParts(at('2026-07-16T08:20:00Z')).hour, 4);           // summer: UTC-4
  assert.equal(L.runDue(at('2026-12-16T09:20:00Z'), S, null), true);
  assert.equal(L.runDue(at('2026-12-16T10:20:00Z'), S, null), false, 'another hour');
  assert.equal(L.runDue(at('2026-12-16T09:40:00Z'), S, at('2026-12-16T09:20:00Z')), false, 'already ran tonight');
  assert.equal(L.runDue(at('2026-12-17T09:20:00Z'), S, at('2026-12-16T09:20:00Z')), true, 'the next night');
  assert.equal(L.runDue(at('2026-12-16T09:20:00Z'), { ...S, on: false }, null), false, 'metrics_on off');
  assert.equal(L.runDue(at('2026-12-16T14:20:00Z'), { ...S, hour: 9 }, null), true, 'the owner\'s hour');
  assert.equal(L.utcDay(at('2026-12-16T09:20:00Z')), '2026-12-15');
  assert.equal(L.nextDay('2026-12-31'), '2027-01-01');
});

test('game rows and the PostHog totals hold kinds, counts and days only', () => {
  const g = { active_players: 44, active_players_week: 300, new_games: 2, tutor_talks: 1,
    kinds: [{ kind: 'session_start', n: 42 }, { kind: 'castle_quest', n: 7 }, { kind: 'Bad Kind!', n: 3 }], plans: { supporter_monthly: 2, free: 1 } };
  const rows = L.gameRows('2026-12-15', g);
  const by = (m, d = '') => rows.find(r => r.metric === m && r.dimension === d);
  assert.equal(by('active_players').value, 44);
  assert.equal(by('kind_count', 'castle_quest').value, 7);
  assert.equal(by('records').value, 49, 'only the kinds that passed');
  assert.equal(by('plan_supporter_monthly').value, 2);
  assert.ok(!rows.some(r => r.dimension === 'Bad Kind!'));
  for (const r of rows) assert.deepEqual(Object.keys(r).sort(), ['day', 'dimension', 'metric', 'source', 'value']);
  const ev = L.gameEvents('2026-12-15', g);
  assert.equal(ev.length, 3, 'active players + two kinds');
  for (const e of ev) {
    assert.equal(e.event, 'game_daily_total');
    assert.equal(e.properties.distinct_id, 'dreneric-server');
    assert.deepEqual(Object.keys(e.properties).sort(), ['$lib', '$process_person_profile', 'count', 'day', 'distinct_id', 'kind']);
    assert.equal(e.properties.$process_person_profile, false);
  }
  assert.deepEqual(ev[0].properties.kind, 'active_players');
});

test('PostHog queries ask for one UTC day; rows keep paths without ? and # (portal part names stay)', () => {
  const q = L.phQueries('2026-12-15', 10);
  assert.match(q.totals, /toDateTime\('2026-12-15 00:00:00', 'UTC'\).*toDateTime\('2026-12-16 00:00:00', 'UTC'\)/);
  assert.match(q.pages, /limit 10$/);
  for (const e of L.PH_EVENTS) assert.ok(q.events.includes(`'${e}'`));
  assert.throws(() => L.phQueries("2026-12-15' or 1=1", 10));
  const rows = L.phRows('2026-12-15', { totals: [[120, 40]], pages: [['/', 80], ['/help/?q=x', 3], ['/parents#limits', 2]], referrers: [['google.com', 9]], events: [['play_now_clicked', 12], ['other', 1]] });
  const by = (m, d = '') => rows.find(r => r.metric === m && r.dimension === d);
  assert.equal(by('visitors').value, 40); assert.equal(by('pageviews').value, 120);
  assert.equal(by('page_views', '/help/').value, 3); assert.equal(by('page_views', '/parents#limits').value, 2);
  assert.equal(by('play_now_clicked').value, 12); assert.ok(!by('other'));
  assert.equal(L.phApp('us'), 'https://us.posthog.com'); assert.equal(L.phIngest('us'), 'https://us.i.posthog.com'); assert.equal(L.phIngest('eu'), 'https://eu.i.posthog.com');
});

test('Search Console rows, and "not connected yet" while Google refuses the account', () => {
  const rows = L.searchRows([{ keys: ['2026-12-12'], clicks: 5, impressions: 90, position: 12.345 }],
    { '2026-12-12': { query: [{ keys: ['kids building game'], clicks: 3, impressions: 40 }], page: [{ keys: ['https://dreneric.com/parents'], clicks: 2 }] } });
  const by = (m, d = '') => rows.find(r => r.metric === m && r.dimension === d);
  assert.equal(by('clicks').value, 5); assert.equal(by('position').value, 12.3);
  assert.equal(by('query_clicks', 'kids building game').value, 3); assert.equal(by('page_clicks', '/parents').value, 2);
  assert.equal(L.scNotConnected(403, ''), true); assert.equal(L.scNotConnected(500, ''), false);
  assert.match(L.scUrl(), /sites\/sc-domain%3Adreneric\.com\/searchAnalytics\/query$/);
  assert.match(index, /not connected yet: Search Console has not added the account/);
});

test('Play statistics: UTF-16 CSV files read by their headings', () => {
  const utf16 = t => { const b = Buffer.from(t, 'utf16le'); return new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xfe]), b])); };
  const overview = 'Date,Package Name,Daily Device Installs,Daily User Installs,Total User Installs\n2026-12-10,com.drenerics.adventurers,4,3,"1,200"\n2026-11-01,com.drenerics.adventurers,1,1,9\n';
  const rows = L.playRows('overview', L.decodeCsv(utf16(overview)), '2026-12-01');
  assert.equal(rows.find(r => r.metric === 'daily_user_installs').value, 3);
  assert.equal(rows.find(r => r.metric === 'total_user_installs').value, 1200);
  assert.ok(!rows.some(r => r.day === '2026-11-01'), 'older days than asked are skipped');
  const traffic = 'Date,Package name,Traffic source,Search term,UTM source,UTM campaign,Store listing acquisitions,Store listing visitors\n' +
    '2026-12-10,p,Google Play search,kids game,,,2,10\n2026-12-10,p,Google Play search,learning,,,1,5\n2026-12-10,p,Third-party referrals,,dreneric_site,,4,6\n';
  const t = L.playRows('traffic', traffic);
  const by = (m, d = '') => t.find(r => r.metric === m && r.dimension === d);
  assert.equal(by('store_listing_visitors').value, 21, 'the day total');
  assert.equal(by('source_visitors', 'Google Play search').value, 15, 'search terms added up, never kept');
  assert.equal(by('source_acquisitions', 'Third-party referrals, utm dreneric_site').value, 4);
  assert.ok(!t.some(r => /kids game|learning/.test(r.dimension)));
  const c = L.playRows('country', 'Date,Package Name,Country,Daily User Installs\n2026-12-10,p,CA,3\n');
  assert.equal(c[0].dimension, 'CA');
  assert.deepEqual(L.playMonths(at('2026-01-05T00:00:00Z')), ['202601', '202512']);
  assert.match(L.playUrl('stats/installs/x.csv'), /\/b\/pubsite_prod_8987665401217843877\/o\/stats%2Finstalls%2Fx\.csv\?alt=media$/);
});

test('the Google sign-in is a signed RS256 token with read-only scopes', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = L.parseServiceAccount(JSON.stringify({ client_email: 'drenerics-metrics@x.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
  assert.ok(sa); assert.equal(L.parseServiceAccount('{}'), null); assert.equal(L.parseServiceAccount('not json'), null);
  const jwt = await L.googleAssertion(sa, at('2026-12-16T09:20:00Z'));
  const [h, p, s] = jwt.split('.');
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/devstorage.read_only');
  assert.equal(claims.exp - claims.iat, 3600);
  assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + p), publicKey, Buffer.from(s, 'base64url')));
});

test('the server function: who may call, secrets only by name, one fixed sender, sources apart', () => {
  assert.match(index, /owner_metrics_cron_ok/);
  assert.match(index, /data\.user\.email === OWNER/);
  for (const k of ['POSTHOG_READ_KEY', 'GOOGLE_METRICS_SA']) assert.match(index, new RegExp(`Deno\\.env\\.get\\('${k}'\\)`));
  assert.doesNotMatch(index + read('docs/functions/owner-metrics/logic.mjs'), /phx_[A-Za-z0-9]{10}|BEGIN PRIVATE KEY-----[A-Za-z0-9]/, 'no key in the repository');
  assert.match(index, /source === 'posthog_send'|'posthog_send'/);
  // a failing source is noted and the next one still runs (done when 8)
  assert.match(index, /catch \(e\) \{ report\[source\] = why\(e\); await note\(/);
  assert.equal(L.why(new Error('posthog 401 "secret": phx_abc')), 'posthog 401 secret: phx_abc'.replace(/"/g, ''));
});

test('migration 0083: owner-only reading, the game numbers carry no codes, the hourly schedule', () => {
  assert.match(sql, /create policy "owner reads owner metrics runs" on public\.owner_metrics_runs for select to authenticated\s+using \(\(auth\.jwt\(\) ->> 'email'\) = 'yammay@gmail\.com'\)/);
  assert.match(sql, /owner_metrics_read[\s\S]*raise exception 'owner only'/);
  assert.match(sql, /grant execute on function public\.owner_metrics_game\(date\) to service_role/);
  assert.match(sql, /revoke all on function public\.owner_metrics_game\(date\) from public, anon, authenticated/);
  assert.match(sql, /where k\.p >= 3 or k\.p = 0/, 'kinds from 1 or 2 visit codes are left out');
  const game = sql.slice(sql.indexOf('owner_metrics_game(p_day date)'), sql.indexOf('revoke all on function public.owner_metrics_game'));
  assert.doesNotMatch(game.replace(/count\(distinct (nullif\()?player_id[^)]*\)/g, ''), /'player_id'|player_id\)|world_id/, 'player ids are only counted');
  assert.match(sql, /cron\.schedule\('owner-metrics-hourly', '20 \* \* \* \*'/);
  assert.ok(fs.existsSync(path.join(root, 'docs/migrations/0083_owner_metrics_job_rollback.sql')));
});

// ---- Part C: the Owner metrics tab (mockup 1) ----
const pm = read('www/parents.mjs'), card = read('www/owner-admin.html');
const omBlock = pm.slice(pm.indexOf('// ---- Owner metrics (SPEC-149 part C) ----'), pm.indexOf('// ---- end of owner metrics ----'));
const omModel = new Function('DAY', omBlock.slice(0, omBlock.indexOf('function renderOwnerMetrics')) + '; return omModel;')(864e5);
const sample = () => {
  const series = [];
  for (const [i, d] of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].entries()) {
    series.push({ day: d, source: 'game', metric: 'active_players', value: 10 + i }, { day: d, source: 'game', metric: 'active_players_week', value: 50 + i * 10 },
      { day: d, source: 'posthog', metric: 'visitors', value: 100 });
    if (d <= '2026-12-02') series.push({ day: d, source: 'search', metric: 'clicks', value: 4 });
  }
  return { from: '2026-12-03', to: '2026-12-04', top_n: 10, series, last_day: { game: '2026-12-04', posthog: '2026-12-04', search: '2026-12-02' },
    runs: { search: { ok: false, why: 'not connected yet: Search Console has not added the account' }, play: { ok: false, why: 'no Play statistics files yet' } },
    tops: [{ source: 'game', metric: 'kind_count', dimension: 'session_start', value: 90 }, { source: 'game', metric: 'kind_count', dimension: 'castle_quest', value: 40 }] };
};

test('done when 7: key numbers with the change against the period before, a block per source with "last updated", markers', () => {
  const m = omModel(sample(), [{ day: '2026-12-04', label: 'Titles changed' }]);
  assert.deepEqual(m.days, ['2026-12-03', '2026-12-04']);
  const key = l => m.keys.find(k => k.label === l);
  assert.equal(key('Website visitors').value, 200); assert.equal(key('Website visitors').change, 0);
  assert.equal(key('Active players (week)').value, 80); assert.equal(key('Active players (week)').change, Math.round((80 - 60) / 60 * 100));
  assert.equal(key('Store visitors').value, null, 'no Play numbers: Waiting for numbers');
  assert.equal(key('Top feature').word, 'castle_quest', 'opening the game is not a feature');
  assert.deepEqual(m.blocks.map(b => b.title), ['Google search', 'Google Play', 'Website', 'In the game']);
  const b = t => m.blocks.find(x => x.title === t);
  assert.equal(b('In the game').updated, '2026-12-04');
  assert.deepEqual(b('In the game').chart.marks, [{ i: 1, label: 'Titles changed' }]);
  assert.equal(b('Google search').status, 'Search numbers not connected yet', 'the set-up note: until Google adds the account');
  assert.equal(b('Google Play').waiting, true, 'done when 8: a source without numbers waits; the others still show');
  assert.equal(b('Website').waiting, false);
  assert.ok(b('In the game').csv.length > 2, 'a CSV for every block');
});

test('the tab: in Insights, owner-only reading, calm words, CSV, Collect now', () => {
  for (const t of ['data-instab="records"', 'data-instab="errors"', 'data-instab="metrics"', 'id="insTabMetrics"', 'data-omdays="7"', 'data-omdays="30"', 'data-omdays="90"', 'data-omdays="365"', 'data-omdays="custom"', 'id="omCollect"'])
    assert.ok(card.includes(t), t);
  assert.ok(card.indexOf('id="insTabMetrics"') > card.indexOf('id="insightsCard"') && card.indexOf('id="insTabMetrics"') < card.indexOf('id="visitsCard"'), 'inside the Insights card');
  assert.match(omBlock, /sb\.rpc\('owner_metrics_read'/);
  assert.match(omBlock, /'Waiting for numbers'/);
  assert.doesNotMatch(omBlock.slice(omBlock.indexOf('function renderOwnerMetrics')), /error\.message|Not available/, 'never an error code on the tab');
  assert.match(omBlock, /data-omcsv/);
  assert.match(omBlock, /site_settings_log[\s\S]*market_settings_log/, 'markers from the owner settings logs');
  assert.match(omBlock, /sb\.functions\.invoke\('owner-metrics', \{ body: \{ action: 'run'/);
  assert.doesNotMatch(read('www/admin.html') + read('www/portal.json'.replace('www/', 'www/data/')), /owner_metrics/, 'never in the parent portal\'s own parts');
});
