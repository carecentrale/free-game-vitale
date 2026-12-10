// ---- Your child at a glance (SPEC-098, with SPEC-084's Example card) ----
// One card, three places: the parent portal's Home (one card per connected game), the game's For grown-ups Home (that
// device's game, no plan line) and the parents landing page's Example card (fixed made-up numbers). The words come from
// one list, the "glance" part of www/data/portal.json; this file only turns a saved game into numbers and draws them.
// It reads only what the saved game already holds (levels, quiz counts, gem ledger): nothing new about a child.
// A packed cloud save (0.6.181) keeps these parts plain: only world.edits are packed, so no unpacking is needed.

const n = x => (Number.isInteger(x) && x >= 0 ? x : 0);
const fill = (t, v) => String(t).replace(/\{(\w+)\}/g, (m, k) => (v[k] === undefined ? m : String(v[k])));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The numbers of one card. save: a parsed saved game (or null); opts: { badges: the quiz badge thresholds,
// week: { earned, spent } gems this week, worked out by the caller's own Activity code so the two always match;
// at: when the save was made (ms); now; oldDays: after how many days the save is called old (owner setting) }
export function glanceNumbers(save, opts = {}) {
  const now = opts.now || Date.now();
  const week = opts.week || { earned: 0, spent: 0 };
  if (!save || typeof save !== 'object') return { empty: 'nosave', week: { earned: n(week.earned), spent: n(week.spent) } };
  const lv = save.levels && typeof save.levels === 'object' ? save.levels : {};
  const level = k => { const s = lv[k] && typeof lv[k] === 'object' ? lv[k] : {}; const use = Math.max(1, Math.min(150, n(s.use) || 1)); return { use, best: Math.max(use, Math.min(150, n(s.best))) }; };
  const q = save.quiz && typeof save.quiz === 'object' ? save.quiz : {};
  const part = k => (q[k] && typeof q[k] === 'object' ? q[k] : {});
  // French (0.6.268, SPEC-122 part F): counted with the others; its bar shows once a French question was seen
  const right = n(part('math').first) + n(part('math').later) + n(part('words').first) + n(part('words').later) + n(part('fr').first) + n(part('fr').later);
  const seen = n(part('math').opened) + n(part('words').opened) + n(part('fr').opened);
  const frSeen = n(part('fr').opened) > 0;
  const badges = Array.isArray(opts.badges) && opts.badges.length ? opts.badges : [1, 5, 25, 100, 500];
  const at = Number(opts.at) || Number(save.at) || 0;
  const oldDays = Number.isFinite(opts.oldDays) ? opts.oldDays : 7;
  const ageDays = at ? Math.floor((now - at) / 864e5) : 0;
  return {
    empty: '', tag: save.profile && typeof save.profile.tag === 'string' ? save.profile.tag : '',
    math: level('math'), words: level('words'), right, seen, ...(frSeen ? { fr: (L => ({ use: Math.min(100, L.use), best: Math.min(100, L.best) }))(level('fr')) } : {}),
    badges: { got: badges.filter(b => right >= b).length, of: badges.length },
    week: { earned: n(week.earned), spent: n(week.spent) },
    at, old: at && ageDays > oldDays ? ageDays : 0,
  };
}

// The card's HTML. G: the "glance" part of portal.json. d: glanceNumbers(...) or G.example for the Example card.
// opts: { title, when (words for the save's date), example, gemsOnly, planLine, links (show the two links), waiting }
export function glanceHtml(G, d, opts = {}) {
  const W = G.words || {};
  const title = opts.example ? W.exampleTitle : fill(W.title, { tag: opts.title || d.tag || W.noTag });
  let h = `<div class="glance${opts.example ? ' example' : ''}" data-glance="${esc(opts.id || '')}"><div class="ghead"><b>${esc(title)}</b>${opts.example ? `<span class="tag">${esc(W.example)}</span>` : ''}</div>`;
  if (opts.waiting) return h + `<p class="muted">${esc(W.waiting)}</p></div>`;
  if (!opts.example && opts.when) h += `<p class="muted gwhen">${esc(W.from)}${esc(opts.when)}</p>`;
  if (!opts.example && d.old) h += `<p class="muted">${esc(fill(W.old, { days: d.old }))}</p>`;
  const tile = (id, t, v) => `<div class="gtile" data-gline="${id}">${String(t).split(/(\{\w+\})/).map(x => /^\{\w+\}$/.test(x) ? `<b>${esc(v[x.slice(1, -1)])}</b>` : esc(x)).join('')}</div>`;
  const gems = tile('gems_week', W.gemsWeek, d.week);
  if (d.empty === 'nosave' && !opts.example) {
    return h + `<p>${esc(W.noSave)}</p>${opts.links === false ? '' : `<p><button class="secondary" data-glink="account">${esc(W.openAccount)}</button></p>`}<div class="gtiles">${gems}</div></div>`;
  }
  if (opts.gemsOnly) {
    return h + `<div class="gtiles">${gems}</div>${opts.planLine ? `<p class="muted">${esc(W.planLine)}</p><p><button class="secondary" data-glink="support">${esc(W.seePlans)}</button></p>` : ''}</div>`;
  }
  const bar = (id, name, L) => `<div class="gbar" data-gline="${id}"><div class="gname"><span>${esc(name)}</span><span>${esc(fill(W.level, L))}</span></div>` +
    `<div class="gtrack" role="img" aria-label="${esc(name + ': ' + fill(W.level, L))}"><i style="width:${Math.round(L.use)}%"></i></div></div>`;
  h += bar('math', W.math, d.math) + bar('words', W.words, d.words) + (d.fr ? bar('fr', W.french || 'French', d.fr) : '');
  h += '<div class="gtiles">' + tile('quiz_right', W.quizRight, { n: d.right }) + tile('quiz_badges', W.quizBadges, d.badges) + gems + '</div>';
  if (!opts.example && !d.seen && !d.right) h += `<p class="muted">${esc(W.noQuiz)}</p>`;
  if (opts.links !== false && !opts.example) h += `<p class="glinks"><a href="#learning" data-glink="learning">${esc(W.linkLearning)}</a> <a href="#activity" data-glink="gem_history">${esc(W.linkGems)}</a></p>`;
  return h + '</div>';
}
