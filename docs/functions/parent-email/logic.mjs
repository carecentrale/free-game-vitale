// Emails to parents (SPEC-052 reports and requests): the rules every email must meet before it is sent, and the report's
// words. Written 30 Nov 2026 for Nick's rule: "make sure we handle the CAN-SPAM laws". The emails are built to meet the
// stricter of the US CAN-SPAM Act and Canada's anti-spam law (CASL), whatever the email's kind:
// - truthful From, Reply-To and subject (CAN-SPAM: no false or misleading header information);
// - who sent it, how to reach us and a mailing address in every email (CAN-SPAM postal address, CASL identification);
//   the address is the owner's setting `mail_address` in owner_text_settings (the same one the teacher emails use);
// - a one-click unsubscribe link that needs no sign-in, in the email and in the List-Unsubscribe headers, which keeps working
//   (no expiry) and is honoured at once (CASL: within 10 business days; CAN-SPAM: 10 business days);
// - no ads, offers or promotions in a parent email (CASL allows no commercial content in a message sent without that consent);
// - only to a parent who turned the email on in the parent portal (express consent), never to a child.
// The server function index.ts calls buildEmail and sends only when checkEmail returns no problems.

export const SENDER_NAME = 'Adventurers of Drenerics';
export const FROM_ADDRESS = 'reports@send.dreneric.com';
export const CONTACT_EMAIL = 'support@send.dreneric.com';   // 0.6.183 (Nick, 6 Dec 2026: the Gmail address is the old one): the support inbox, as in Get help
export const SITE = 'https://dreneric.com';
export const OWNER_EMAIL = 'yammay@gmail.com';   // the owner's sign-in account: never shown in an email

export const KINDS = {
  report: { setting: 'email_reports', subject: p => `Your family's ${p} play report` },
  request: { setting: 'email_requests', subject: () => 'A request is waiting for you' },
};
const PROMO = /\b(sale|discount|offer|deal|buy now|upgrade|premium|subscribe now|% off|free trial|limited time|coupon|promo)\b/i;

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// The only address an email may go to: the parent's own sign-in address, and only once it is proven. Email-code sign-in proves
// it (the code was sent to that address); Google or Facebook sign-in counts only when the provider says the address is
// verified (Supabase then sets email_confirmed_at). Nobody can type an address for the emails: there is no such field.
export function verifiedAddress(user) {
  if (!user || user.is_anonymous || !user.email || !user.email_confirmed_at) return null;
  return /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(user.email) ? user.email : null;
}
// The owner's switch (owner_text_settings 'parent_emails'): anything but 'on' stops every send
export const emailsOn = value => String(value || '').trim() === 'on';

// The unsubscribe page on the website for this parent and kind (u: user id, k: kind or 'all', t: the signed token)
export const unsubPage = (u, k, t) => `${SITE}/unsubscribe.html?u=${encodeURIComponent(u)}&k=${encodeURIComponent(k)}&t=${encodeURIComponent(t)}`;
// What the token signs (HMAC-SHA256 with a secret kept in the database's vault): one parent, one kind
export const tokenText = (u, k) => 'parent-email-unsubscribe|' + u + '|' + k;
// What unsubscribing changes in parent_settings
export function unsubChange(k) {
  if (k === 'report') return { email_reports: 'off' };
  if (k === 'request') return { email_requests: false };
  if (k === 'all') return { email_reports: 'off', email_requests: false, email_limits: false };
  return null;
}

// The warm look of the game's menus (0.6.124): parchment, a wooden frame, brown words, a green pill button. Built the way
// mail apps show reliably (tables, styles on each tag, no pictures, 600 px at most, readable on a phone).
const W = { page: '#efe2cc', card: '#f6e3c6', wood: '#9a6a3c', ink: '#4a2e14', soft: '#6b4a2b', tile: '#fff8ec', line: '#d9b98e', green: '#3aa83a', greenEdge: '#2b7f2b', note: '#fff3d6', noteEdge: '#e0a63a' };
const FONT = "'Trebuchet MS',Verdana,Arial,sans-serif";
export function warmShell({ title, range, preheader, bodyHtml, footer, pageUrl }) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>` +
    `<body style="margin:0;padding:0;background:${W.page};"><div style="display:none;max-height:0;overflow:hidden;">${esc(preheader || '')}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${W.page};padding:24px 12px;"><tr><td align="center">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${W.card};border:4px solid ${W.wood};border-radius:18px;font-family:${FONT};color:${W.ink};">` +
    `<tr><td style="background:${W.wood};border-radius:12px 12px 0 0;padding:16px 24px;text-align:center;"><div style="font-size:13px;letter-spacing:1px;color:${W.card};text-transform:uppercase;">${esc(SENDER_NAME)}</div>` +
    `<div style="font-size:22px;font-weight:bold;color:#fff8ec;margin-top:4px;">${esc(title)}</div>${range ? `<div style="font-size:13px;color:${W.card};margin-top:4px;">${esc(range)}</div>` : ''}</td></tr>` +
    bodyHtml +
    `<tr><td align="center" style="padding:22px 24px;"><a href="${SITE}/admin.html" style="display:inline-block;background:${W.green};color:#ffffff;font-size:17px;font-weight:bold;text-decoration:none;padding:14px 30px;border-radius:999px;border:2px solid ${W.greenEdge};">Open the parent portal</a></td></tr>` +
    `<tr><td style="padding:14px 24px 20px;border-top:2px solid ${W.line};font-size:12px;line-height:1.6;color:${W.soft};">${footer.slice(0, 3).map(esc).join('<br>')}<br>` +
    `<a href="${esc(pageUrl)}" style="color:${W.soft};">Unsubscribe</a> (no sign-in needed) &middot; <a href="${SITE}/admin.html" style="color:${W.soft};">Change your emails</a></td></tr>` +
    `</table></td></tr></table></body></html>`;
}
const section = (head, html) => `<tr><td style="padding:12px 24px 0;"><div style="font-size:17px;font-weight:bold;border-bottom:2px dashed ${W.line};padding-bottom:6px;">${esc(head)}</div><div style="font-size:15px;line-height:1.5;margin:10px 0;">${html}</div></td></tr>`;
const tile = (big, small) => `<td width="33%" align="center" style="padding:6px;"><div style="background:${W.tile};border:2px solid ${W.line};border-radius:14px;padding:12px 4px;"><div style="font-size:24px;font-weight:bold;">${esc(big)}</div><div style="font-size:13px;">${esc(small)}</div></div></td>`;
const noteBox = html => `<tr><td style="padding:8px 24px 0;"><div style="background:${W.note};border:2px solid ${W.noteEdge};border-radius:14px;padding:12px 14px;font-size:15px;">${html}</div></td></tr>`;

// kind: a key of KINDS. lines: the email's plain-text lines (game words, counts, dates). blocks: the designed parts
// ({tiles, sections, note}); without them the lines are shown as paragraphs. pageUrl: the website's unsubscribe page;
// oneClickUrl: the server's one-click address (List-Unsubscribe-Post). period: 'daily', 'weekly' or 'monthly' for reports.
export function buildEmail({ kind, to, lines, blocks, range, preheader, pageUrl, oneClickUrl, period = 'weekly', address }) {
  const K = KINDS[kind];
  if (!K) throw new Error('unknown email kind');
  const subject = K.subject(period);
  const footer = [
    `This email was sent by ${SENDER_NAME} because you turned it on in the parent portal (${SITE}/admin.html).`,
    `Contact us: ${CONTACT_EMAIL} or ${SITE}/contact.html.`,
    `Our mailing address: ${String(address || '').trim()}`,
    `To stop these emails, unsubscribe here (no sign-in needed): ${pageUrl}`,
  ];
  const text = [...(range ? [range, ''] : []), ...lines, '', '--', ...footer].join('\n');
  let body = '';
  if (blocks && blocks.tiles) body += `<tr><td style="padding:20px 24px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${blocks.tiles.map(([b, l]) => tile(b, l)).join('')}</tr></table></td></tr>`;
  if (blocks && blocks.sections) for (const [h, ls] of blocks.sections) body += section(h, ls.map(esc).join('<br>'));
  if (blocks && blocks.note) body += noteBox(esc(blocks.note));
  if (!blocks) body = `<tr><td style="padding:20px 24px 0;font-size:15px;line-height:1.5;">${lines.map(l => `<p style="margin:0 0 10px;">${esc(l)}</p>`).join('')}</td></tr>`;
  const html = warmShell({ title: subject.replace(/^Your/, 'Your'), range, preheader: preheader || lines[0], bodyHtml: body, footer, pageUrl });
  return {
    from: `${SENDER_NAME} <${FROM_ADDRESS}>`, reply_to: CONTACT_EMAIL, to, subject, text, html,
    headers: { 'List-Unsubscribe': `<${oneClickUrl}>, <mailto:${CONTACT_EMAIL}?subject=unsubscribe>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

// The checks before any send. consent: the parent's settings row (parent_settings).
export function checkEmail(mail, { kind, consent, toIsParent }) {
  const problems = [];
  const K = KINDS[kind];
  if (!K) problems.push('unknown kind');
  if (!toIsParent) problems.push('the address is not a signed-in parent account');
  const on = K && consent && (K.setting === 'email_reports' ? consent[K.setting] && consent[K.setting] !== 'off' : consent[K.setting] === true);
  if (!on) problems.push('the parent has not turned this email on');
  if (!/Our mailing address: \S.{5,}/.test(mail.text)) problems.push('no mailing address');
  if (mail.text.includes(OWNER_EMAIL) || mail.html.includes(OWNER_EMAIL)) problems.push("the owner's sign-in address is in the email");
  if (!mail.from.endsWith(`<${FROM_ADDRESS}>`) || !mail.from.startsWith(SENDER_NAME)) problems.push('From is not ours');
  if (/^\s*(re|fw|fwd)\s*:/i.test(mail.subject)) problems.push('misleading subject');
  if (!/^https:\/\//.test((mail.headers['List-Unsubscribe'].match(/<([^>]+)>/) || [])[1] || '')) problems.push('no one-click unsubscribe link');
  if (mail.headers['List-Unsubscribe-Post'] !== 'List-Unsubscribe=One-Click') problems.push('no one-click unsubscribe header');
  if (!/unsubscribe here \(no sign-in needed\): https:\/\//.test(mail.text)) problems.push('no unsubscribe link in the email');
  if (!mail.text.includes(CONTACT_EMAIL)) problems.push('no contact details');
  if (PROMO.test(mail.subject) || PROMO.test(mail.text.split('\n--\n')[0])) problems.push('promotional words in a parent email');
  return problems;
}

// ---- When reports go out (Toronto time, the parent portal's day): daily at 18:00, weekly on Sunday at 18:00 (Monday to
// Sunday), monthly on the month's last day at 18:00. The schedule runs every 15 minutes; the key stops a second send. ----
const tz = (ms, o) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', ...o }).format(new Date(ms));
export const tday = ms => tz(ms, { year: 'numeric', month: '2-digit', day: '2-digit' });
const thour = ms => +tz(ms, { hour: '2-digit', hourCycle: 'h23' });
const tweekday = ms => tz(ms, { weekday: 'short' });
export function reportDue(period, now = Date.now()) {
  if (thour(now) !== 18) return null;
  const d = tday(now);
  if (period === 'daily') return 'daily:' + d;
  if (period === 'weekly') return tweekday(now) === 'Sun' ? 'weekly:' + d : null;
  if (period === 'monthly') return tday(now + 86400e3).slice(0, 7) !== d.slice(0, 7) ? 'monthly:' + d.slice(0, 7) : null;
  return null;
}

// ---- The report's lines, from the parent's own cloud save (its gem ledger) and requests: the same sums as the portal ----
const SPEND = new Set(['dyer', 'tailor', 'blacksmith', 'alchemist', 'castle', 'merchant', 'trade']);
const PART_WORDS = { merchant: 'Merchant', tailor: 'Tailor', dyer: 'Dyer', blacksmith: 'Blacksmith', alchemist: 'Alchemist', castle: 'Castle restoration', trade: 'Trade' };
const reasonWords = r => { const [p, id] = String(r).split(':'); return (PART_WORDS[p] || p) + (id ? ': ' + id.replace(/^(dye_)/, '').replace(/_/g, ' ') : ''); };
// The days a report covers (Toronto days): daily that day, weekly the last 7 days ending today, monthly this month so far
export function reportDays(period, now = Date.now()) {
  if (period === 'daily') return [tday(now)];
  if (period === 'monthly') { const m = tday(now).slice(0, 7), out = []; for (let i = 0; i < 31; i++) { const d = tday(now - i * 86400e3); if (d.slice(0, 7) !== m) break; out.unshift(d); } return out; }
  return Array.from({ length: 7 }, (_, i) => tday(now - (6 - i) * 86400e3));
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dayWords = d => { const [y, m, dd] = d.split('-'); return `${+dd} ${MONTHS[+m - 1]} ${y}`; };
export function rangeWords(period, now = Date.now()) {
  const days = reportDays(period, now), a = days[0], b = days[days.length - 1];
  if (period === 'daily') return dayWords(a);
  if (period === 'monthly') return `${MONTHS[+a.slice(5, 7) - 1]} ${a.slice(0, 4)} (1 to ${+b.slice(8)})`;
  const [ay, am] = a.split('-'), [by, bm] = b.split('-');
  return ay !== by ? `${dayWords(a)} to ${dayWords(b)}` : am !== bm ? `${+a.slice(8)} ${MONTHS[+am - 1]} to ${dayWords(b)}` : `${+a.slice(8)} to ${dayWords(b)}`;
}
export const playWords = min => { const m = Math.round(min || 0); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
// Play time and shared worlds from the game's play diary (save field pd): counts and world codes only
export function diarySummary(save, period, now = Date.now()) {
  const pd = save && save.pd && typeof save.pd === 'object' ? save.pd : {}, minutes = [], worlds = {};
  let total = 0;
  for (const d of reportDays(period, now)) {
    const e = pd[d]; if (!e) continue;
    total += Math.max(0, Math.min(1440, +e.m || 0));
    if (e.w && typeof e.w === 'object') for (const [c, n] of Object.entries(e.w)) {
      if (!/^[A-Z0-9]{3,8}$/.test(c)) continue;
      const w = worlds[c] || (worlds[c] = { days: 0, joined: 0 }); w.days++; w.joined += Math.max(0, n | 0);
    }
  }
  return { minutes: total, worlds: Object.entries(worlds).map(([code, w]) => ({ code, ...w })).sort((a, b) => b.days - a.days).slice(0, 5) };
}
function inPeriod(period, now) {
  const days = new Set(reportDays(period, now));
  return e => days.has(tday(e[0]));
}
// SPEC-113 (the PM's question 6, Nick's yes): one line for each world the child made Open in the report's days.
// opened: [{ hero (game-made), num, at }] from the server (world_share.opened_at of this grown-up's games)
export function openedLines(opened, period, now = Date.now()) {
  const days = new Set(reportDays(period, now));
  return (opened || []).filter(o => o && o.at && days.has(tday(Date.parse(o.at)))).slice(0, 5)
    .map(o => `${o.hero || 'Your child'} made WorldGame-${o.num} an Open world on ${tz(Date.parse(o.at), { weekday: 'long' })}.`);
}
<<<<<<< HEAD
// SPEC-116: the friends this grown-up's children made in the report's days (game-made names only), at most 10 lines.
// friends: [{ hero, friend, at }] from the server (the friends table of this grown-up's games)
export function friendLines(friends, period, now = Date.now()) {
  const days = new Set(reportDays(period, now));
  const list = (friends || []).filter(f => f && f.at && days.has(tday(Date.parse(f.at))));
  if (!list.length) return [];
  const out = list.slice(0, 10).map(f => `${f.hero || 'Your child'} made a new friend: ${f.friend || 'a player'}.`);
  if (list.length > 10) out.push(`And ${list.length - 10} more new friends. See them all in the parent portal.`);
  return out;
}
export function reportParts(save, waiting, period, now = Date.now(), opened = [], friends = []) {
=======
export function reportParts(save, waiting, period, now = Date.now(), opened = []) {
>>>>>>> 28d4ea8 (0.6.218: Worlds and My World tabs, Open and Dreneric worlds, grown-up switches, free-plan throttle (EPIC-12, SPEC-113))
  const log = save && save.gems && Array.isArray(save.gems.log) ? save.gems.log.filter(e => Array.isArray(e) && typeof e[0] === 'number') : [];
  const list = log.filter(inPeriod(period, now)), part = e => String(e[2]).split(':')[0];
  const earned = list.filter(e => e[1] > 0 && !['start', 'earlier', 'admin_fix', 'trade'].includes(part(e))).reduce((a, e) => a + e[1], 0);
  const spent = list.filter(e => e[1] < 0 && SPEND.has(part(e)) && part(e) !== 'trade').reduce((a, e) => a - e[1], 0);
  const trades = list.filter(e => part(e) === 'trade').length;
  const top = {}; for (const e of list) if (e[1] < 0 && SPEND.has(part(e))) top[e[2]] = (top[e[2]] || 0) + 1;
  const topWords = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r]) => reasonWords(r));
  const { minutes, worlds } = diarySummary(save, period, now);
  const worldLines = worlds.length ? worlds.map(w => `Played in world ${w.code} on ${w.days} day${w.days === 1 ? '' : 's'}. ${w.joined ? 'Friends joined ' + w.joined + ' time' + (w.joined === 1 ? '' : 's') + ' while your child was there.' : 'No one else joined.'}`)
    : ['No shared worlds in this time.'];
  worldLines.push(...openedLines(opened, period, now));
<<<<<<< HEAD
  const friendL = friendLines(friends, period, now);
  const didLines = [topWords.length ? 'Most bought: ' + topWords.join(', ') + '.' : 'Nothing bought.', `Trades: ${trades}.`];
  const note = waiting > 0 ? `${waiting} request${waiting === 1 ? ' is' : 's are'} waiting for your answer.` : '';
  const range = rangeWords(period, now);
  const lines = [`Play time: ${playWords(minutes)}. Gems found: ${earned}. Gems spent: ${spent}.`, '', 'Shared worlds:', ...worldLines, ...(friendL.length ? ['', 'New friends:', ...friendL] : []), '', 'What they did:', ...didLines,
    ...(note ? ['', note] : []), '', `Open the parent portal: ${SITE}/admin.html`];
  return { range, lines, preheader: `${playWords(minutes)} of play, ${earned} gems found, ${worlds.length} shared world${worlds.length === 1 ? '' : 's'}.`,
    blocks: { tiles: [[playWords(minutes), 'Play time'], [String(earned), 'Gems found'], [String(spent), 'Gems spent']], sections: [['Shared worlds', worldLines], ...(friendL.length ? [['New friends', friendL]] : []), ['What they did', didLines]], note } };
=======
  const didLines = [topWords.length ? 'Most bought: ' + topWords.join(', ') + '.' : 'Nothing bought.', `Trades: ${trades}.`];
  const note = waiting > 0 ? `${waiting} request${waiting === 1 ? ' is' : 's are'} waiting for your answer.` : '';
  const range = rangeWords(period, now);
  const lines = [`Play time: ${playWords(minutes)}. Gems found: ${earned}. Gems spent: ${spent}.`, '', 'Shared worlds:', ...worldLines, '', 'What they did:', ...didLines,
    ...(note ? ['', note] : []), '', `Open the parent portal: ${SITE}/admin.html`];
  return { range, lines, preheader: `${playWords(minutes)} of play, ${earned} gems found, ${worlds.length} shared world${worlds.length === 1 ? '' : 's'}.`,
    blocks: { tiles: [[playWords(minutes), 'Play time'], [String(earned), 'Gems found'], [String(spent), 'Gems spent']], sections: [['Shared worlds', worldLines], ['What they did', didLines]], note } };
>>>>>>> 28d4ea8 (0.6.218: Worlds and My World tabs, Open and Dreneric worlds, grown-up switches, free-plan throttle (EPIC-12, SPEC-113))
}
// kept for the plain lines (and older callers)
export const reportLines = (save, waiting, period, now = Date.now()) => reportParts(save, waiting, period, now).lines;
export function requestLines(r) {
  const what = String(r.label || r.what || 'something').replace(/[<>]/g, '').slice(0, 80);
  return [`Your child asked: ${what}${r.gems ? ' (' + r.gems + ' gems)' : ''}.`,
    `Answer Yes or Not this time in the parent portal: ${SITE}/admin.html`];
}
