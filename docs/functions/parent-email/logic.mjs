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
export const CONTACT_EMAIL = 'drenerics@gmail.com';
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

// kind: a key of KINDS. lines: the email's own lines (game words, counts, dates). pageUrl: the website's unsubscribe page;
// oneClickUrl: the server's one-click address (List-Unsubscribe-Post). period: 'daily', 'weekly' or 'monthly' for reports.
export function buildEmail({ kind, to, lines, pageUrl, oneClickUrl, period = 'weekly', address }) {
  const K = KINDS[kind];
  if (!K) throw new Error('unknown email kind');
  const subject = K.subject(period);
  const footer = [
    `This email was sent by ${SENDER_NAME} because you turned it on in the parent portal (${SITE}/admin.html).`,
    `Contact us: ${CONTACT_EMAIL} or ${SITE}/contact.html.`,
    `Our mailing address: ${String(address || '').trim()}`,
    `To stop these emails, unsubscribe here (no sign-in needed): ${pageUrl}`,
  ];
  const text = [...lines, '', '--', ...footer].join('\n');
  const html = `<div style="font-family:sans-serif;font-size:15px;line-height:1.5">${lines.map(l => `<p>${esc(l)}</p>`).join('')}` +
    `<hr><div style="font-size:12px;color:#555">${footer.slice(0, 3).map(esc).join('<br>')}<br><a href="${esc(pageUrl)}">Unsubscribe</a> (no sign-in needed)</div></div>`;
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
function inPeriod(period, now) {
  const d = tday(now);
  if (period === 'daily') return e => tday(e[0]) === d;
  if (period === 'monthly') return e => tday(e[0]).slice(0, 7) === d.slice(0, 7);
  return e => e[0] > now - 7 * 86400e3 && e[0] <= now;
}
export function reportLines(save, waiting, period, now = Date.now()) {
  const log = save && save.gems && Array.isArray(save.gems.log) ? save.gems.log.filter(e => Array.isArray(e) && typeof e[0] === 'number') : [];
  const list = log.filter(inPeriod(period, now)), part = e => String(e[2]).split(':')[0];
  const earned = list.filter(e => e[1] > 0 && !['start', 'earlier', 'admin_fix', 'trade'].includes(part(e))).reduce((a, e) => a + e[1], 0);
  const spent = list.filter(e => e[1] < 0 && SPEND.has(part(e)) && part(e) !== 'trade').reduce((a, e) => a - e[1], 0);
  const trades = list.filter(e => part(e) === 'trade').length;
  const top = {}; for (const e of list) if (e[1] < 0 && SPEND.has(part(e))) top[e[2]] = (top[e[2]] || 0) + 1;
  const topWords = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r]) => reasonWords(r));
  const when = { daily: 'today', weekly: 'in the last 7 days', monthly: 'this month' }[period] || 'lately';
  const lines = [`Here is your family's Adventurers of Drenerics play ${when}:`,
    `Gems found: ${earned}. Gems spent: ${spent}. Trades: ${trades}.`];
  if (topWords.length) lines.push('Most bought: ' + topWords.join(', ') + '.');
  if (!list.length) lines.push('No gems were found or spent in this time.');
  if (waiting > 0) lines.push(`${waiting} request${waiting === 1 ? ' is' : 's are'} waiting for your answer.`);
  lines.push(`See everything, and change your limits and emails, in the parent portal: ${SITE}/admin.html`);
  return lines;
}
export function requestLines(r) {
  const what = String(r.label || r.what || 'something').replace(/[<>]/g, '').slice(0, 80);
  return [`Your child asked: ${what}${r.gems ? ' (' + r.gems + ' gems)' : ''}.`,
    `Answer Yes or Not this time in the parent portal: ${SITE}/admin.html`];
}
