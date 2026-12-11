// SPEC-138 v2 (EPIC-18): tutoring talks in the paid plans and the Tutoring pack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planTutorLine, plansWithTutor, TUTOR_KEYS } from '../../www/store-rules.mjs';

const root = new URL('../../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const sql = read('docs/migrations/0071_tutoring_talks.sql');
const back = read('docs/migrations/0071_tutoring_talks_rollback.sql');
const game = read('build/prototype-3d-v7.html');
const web = read('www/parents.mjs');
const portal = JSON.parse(read('www/data/portal.json'));
const help = JSON.parse(read('www/data/help.json'));
const fn = (src, name) => { const i = src.indexOf('create or replace function public.' + name + '('); assert.ok(i >= 0, name); return src.slice(i, src.indexOf('$$;', i)); };

test('one product on the engine: tutoring_pack_100, 100 talks, CAD 19.99, 365 days, off until the owner turns it on', () => {
  assert.match(sql, /'tutoring_pack_100', 'consumable'/);
  assert.match(sql, /'CA\$19\.99'/);
  for (const [k, v] of [['prod_tutoring_pack_100_on', 0], ['prod_tutoring_pack_100_talks', 100], ['prod_tutoring_pack_100_days', 365], ['prod_supporter_monthly_talks', 1], ['prod_family_monthly_talks', 2], ['prod_supporter_lifetime_talks', 365], ['tutor_note_days', 30]])
    assert.match(sql, new RegExp("\\('" + k + "', " + v + '\\b'), k);
  assert.match(sql, /talk_kind text not null default 'sparks'/, 'Q3: a kind on the product, not a second balance');
  for (const k of ['prod_tutoring_pack_100_on', 'prod_tutoring_pack_100_talks', 'prod_tutoring_pack_100_days', 'tutor_note_days', 'tutor_plan_cost'])
    assert.ok(game.includes("['" + k + "'") && web.includes("'" + k + "'"), k + ' in the game and the admin Market list');
});

test('plan talks first each day, then the pack with the nearest use-by; sparks stay for Castle chats', () => {
  const begin = fn(sql, 'mirelo_talk_begin');
  assert.ok(begin.indexOf("'daily'") < begin.indexOf("'pack'"), 'daily before pack');
  assert.match(begin, /order by l\.use_by/);
  assert.ok(!/talk_balances[\s\S]*bank\s*-\s*1/.test(begin), 'Mirelo never takes talk sparks');
  const grant = fn(sql, 'engine_grant');
  assert.match(grant, /talk_kind/); assert.match(grant, /tutor_lots/); assert.match(grant, /talks_bought/);
});

test('refund takes back unused pack talks; expired talks are noted once and never refunded', () => {
  assert.match(fn(sql, 'engine_take_back'), /talks_left = 0/);
  const exp = fn(sql, 'tutor_expire');
  assert.match(exp, /talk_expired/); assert.match(exp, /expired_noted/);
  assert.match(sql, /cron\.schedule\('tutor_expire_daily'/);
  assert.match(back, /drop table if exists public\.tutor_lots/); assert.match(back, /cron\.unschedule/);
});

test('plans table line comes from the owner numbers', () => {
  const n = { prod_supporter_monthly_talks: 1, prod_family_monthly_talks: 2, prod_supporter_lifetime_talks: 365 };
  assert.equal(planTutorLine({ id: 'free' }, n), 'Tutoring with Mirelo (AI): built-in lessons');
  assert.equal(planTutorLine({ product: 'supporter_monthly', per: 'month' }, n), 'Tutoring with Mirelo (AI): 1 talk a day');
  assert.equal(planTutorLine({ product: 'family_monthly', per: 'month' }, n), 'Tutoring with Mirelo (AI): 2 talks a day');
  assert.equal(planTutorLine({ product: 'supporter_lifetime', per: 'once' }, n), 'Tutoring with Mirelo (AI): 365 talks');
  const twice = plansWithTutor(plansWithTutor([{ product: 'family_monthly', per: 'month', gives: ['x'] }], n), n);
  assert.deepEqual(twice[0].gives, ['x', 'Tutoring with Mirelo (AI): 2 talks a day'], 'added once');
  assert.deepEqual(TUTOR_KEYS.sort(), Object.keys(n).sort());
});

test('grown-ups: the offer words, the Tutoring talks row, the use-by note; a child never sees a price or the pack', () => {
  const offer = '100 tutoring talks with Mirelo, for all the children on your account. One-time purchase. Does not renew. Use the talks within 12 months. Talks from your plan are used first each day, then the pack. Tutoring must be turned on in Limits and safety for talks to be used.';
  assert.ok(game.includes(offer.replace('100', '{0}')), 'game offer'); assert.ok(web.includes(offer), 'website offer');
  assert.ok(web.includes('Thank you. Tutoring pack is ready.') && game.includes("txtG('Tutoring pack')"), 'thanks on both');
  const g = portal.groups.limits.find(x => x.id === 'tutor'); assert.equal(g.name, 'Tutoring with Mirelo (AI)');
  for (const id of ['mirelo_live', 'tutor_talks']) assert.equal(portal.rows.find(r => r.id === id).group, 'tutor', id);
  assert.match(web, /Talks not used by then end, and are not refunded\./);
  const a = game.indexOf("// ---- Teacher Mirelo: talks from lessons"), b = game.indexOf("// ---- end of Teacher Mirelo's live talks ----");
  assert.ok(a > 0 && b > a); const desk = game.slice(a, b);
  assert.ok(!/tutoring pack|CA\$|price/i.test(desk), 'no pack or price words in the child\'s talks');
});

test('help, terms and guide say how talks work, and that expired talks are not refunded', () => {
  const a = help.articles.find(x => x.id === 'mirelo-talks');
  assert.ok(a && a.section === 'grownups');
  const t = a.text.join(' ');
  for (const w of ['Guardian includes 1 talk a day', 'Family 2 a day', 'Lifetime 365 talks', '100 extra talks', 'within 12 months', 'Can my child buy talks? No', 'not refunded', '30 days before'])
    assert.ok(t.includes(w), w);
  const terms = read('www/terms.html'); assert.match(terms, /<b>Tutoring packs\.<\/b>[^<]*12 months[^<]*not refunded/);
  assert.match(read('www/how-to-play.html'), /Guardian includes 1 talk a day, Family 2 a day for the whole family, Lifetime 365 talks/);
  const ev = read('docs/EVENTS.md'); for (const k of ['talks_bought', 'talk_expired', 'tutor_mine']) assert.ok(ev.includes('`' + k + '`'), k);
});
