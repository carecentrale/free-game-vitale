// Sign-in with a second step, and account security for grown-ups (SPEC-068, game 0.6.150): the words and rules of the two
// emails the server function parent-signin sends, through Resend (the mail service Nick chose on 30 Nov 2026):
// - the emailed second-step code (6 digits, 10 minutes, once), only to a grown-up whose first step was Google;
// - security emails, which no setting turns off: a sign-in from a new device, a safety control turned off or a limit raised.
// They say what happened, when and on what kind of device, with one link to Account. No tracking pictures, no marketing,
// nothing about a child. They are transactional emails (about the grown-up's own account), so they carry no unsubscribe link,
// but they still name the sender and how to reach us.
export const SENDER_NAME = 'Adventurers of Drenerics';
export const FROM_ADDRESS = 'reports@send.dreneric.com';
export const CONTACT_EMAIL = 'support@send.dreneric.com';   // 0.6.183 (Nick, 6 Dec 2026: the Gmail address is the old one): the support inbox, as in Get help
export const SITE = 'https://dreneric.com';
export const ACCOUNT_URL = SITE + '/parents#account';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const WORDS = { day_limit: 'Daily gem limit', month_limit: 'Monthly gem limit', ask_all: 'Ask me for every purchase', big_trade_on: 'Ask me for big trades',
  big_trade_amount: 'A big trade is', trading_on: 'Trading', own_names: 'Typed hero names', sky_on: 'Sky travel', sky_gems: 'Buy sky tickets with gems',
  together: 'Playing together', dragons: 'Dragons', power_ups: 'Power-ups',
  // 0.6.183 (Nick's report of 6 Dec 2026: "A control was changed to On"): the dungeon controls of migrations 0045 and 0047.
  // Every key the database's signin_less_safe can send has a name here (scripts/tests/signin-security.test.mjs checks it).
  dungeons_on: 'Dungeons', dungeon_max: 'How intense dungeons can be', leaderboard_on: 'Leaderboards',
  // SPEC-113 (migration 0053): the shared-world switches
  join_worlds: 'Join other worlds', join_open: 'Join Open worlds', share_world: "Share my child's world", open_worlds: 'Let my child make an Open world',
  friends: 'Friends', friends_show: 'Show as online or offline',
  // SPEC-110 (migration 0057): castle chats
  castle_chats: 'Castle chats', chat_spark_cap: 'Extra chats a day from sparks, at most', mirelo_live: 'Teacher Mirelo: live talks from an AI service',
  // SPEC-092 (migration 0058): Play time
  play_mins: 'Play time, minutes a day', play_bedtime: 'Play time, bedtime', play_scope: 'Play time counts',
  // SPEC-133 (migration 0069): waymarks; SPEC-137 (migration 0072): Mirelo's study desk
  share_spots: 'Share waymarks and travel invites with friends', wanderers: 'Wanderers', companions: 'Companions', tutor_mins: 'Study time a day with Mirelo', tutor_voice: 'Answer Mirelo by voice' };
// SPEC-092: Play time's values in words (play_mins comes as the database's array text, Sunday to Saturday)
const PLAY_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const playClockMail = m => { const h = Math.floor(m / 60); return (h % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };
function playValue(k, v) {
  if (k === 'play_scope') return v === 'each' ? 'Each device' : 'All devices';
  if (k === 'play_bedtime') return !Number(v) ? 'Off' : playClockMail(Number(v));
  const m = String(v || '').replace(/[{}\[\]]/g, '').split(',').map(Number);
  if (m.length !== 7 || m.some(x => !Number.isFinite(x))) return 'No limit';
  return m.map((x, i) => PLAY_DAY[i] + ' ' + (x ? x + ' min' : 'no limit')).join(', ');
}
const value = (k, v) => k === 'tutor_mins' ? (String(v) === '0' ? 'No limit' : v + ' minutes') : k === 'tutor_voice' ? 'On for a device' : k.startsWith('play_') ? playValue(k, v) : k === 'chat_spark_cap' ? v + ' a day' : k === 'friends_show' ? ({ choose: 'Let my child choose', on: 'Always online', off: 'Always offline' })[v] || v : v === 'true' ? 'On' : v === 'false' ? 'Off' : v === 'on' ? 'On' : v === 'high' ? 'Stay high' : (k.endsWith('limit') && v === '0') ? 'No limit' : k.endsWith('limit') || k === 'big_trade_amount' ? v + ' gems' : /^[a-z]+$/.test(v) ? v[0].toUpperCase() + v.slice(1) : v;

// A 6-digit code: rand(n) gives n random bytes
export function makeCode(rand) { const b = rand(4); return String(((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3]).slice(-6).padStart(6, '0'); }
export const codeHashText = (u, code) => u + ':' + code;   // hashed with SHA-256, the same way as the database's signin_sha

function shell(title, lines, button) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head>` +
    `<body style="margin:0;padding:24px 12px;background:#efe2cc;font-family:'Trebuchet MS',Verdana,Arial,sans-serif;color:#4a2e14">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="100%" style="max-width:560px;background:#f6e3c6;border:3px solid #9a6a3c;border-radius:14px" cellpadding="0" cellspacing="0">` +
    `<tr><td style="padding:20px 24px"><div style="font-size:13px;letter-spacing:1px;text-transform:uppercase;color:#6b4a2b">${esc(SENDER_NAME)}</div><h1 style="font-size:22px;margin:8px 0 12px">${esc(title)}</h1>` +
    lines.map(l => `<p style="font-size:16px;line-height:1.5;margin:0 0 10px">${esc(l)}</p>`).join('') +
    (button ? `<p style="margin:16px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#3aa83a;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">${esc(button.text)}</a></p>` : '') +
    `<p style="font-size:13px;color:#6b4a2b;margin:16px 0 0">Sent by ${esc(SENDER_NAME)} about your own parent account. Questions: ${esc(CONTACT_EMAIL)}.</p></td></tr></table></td></tr></table></body></html>`;
  const text = [title, '', ...lines, ...(button ? ['', button.text + ': ' + button.url] : []), '', `Sent by ${SENDER_NAME} about your own parent account. Questions: ${CONTACT_EMAIL}.`].join('\n');
  return { html, text };
}
const from = `${SENDER_NAME} <${FROM_ADDRESS}>`;
const when = at => new Date(at).toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'long', timeStyle: 'short' }) + ' (Toronto time)';

export function codeEmail({ to, code, minutes = 10 }) {
  const { html, text } = shell('Your sign-in code', [`Your second sign-in code for the parent portal is ${code}.`, `It works once, for ${minutes} minutes.`,
    'If you did not try to sign in, someone may know your Google sign-in. You can sign out everywhere in Account.'], { text: 'Open Account', url: ACCOUNT_URL });
  return { from, to, reply_to: CONTACT_EMAIL, subject: 'Your sign-in code: ' + code, html, text };
}
// 0.6.212 (Nick's report of 9 Dec 2026: "You never get a 6 digit code"): the first-step sign-in code. Sent by us through Resend,
// in place of the sign-in service's own email, which held only a link. The code comes from the sign-in service (generateLink).
export function signinEmail({ to, code }) {
  const { html, text } = shell('Your sign-in code', [`Your sign-in code for Adventurers of Drenerics is ${code}.`, 'Type it on the page where you asked for it. It works once.',
    'If you did not ask for it, you can ignore this email: nobody can sign in without the code.']);
  return { from, to, reply_to: CONTACT_EMAIL, subject: 'Your sign-in code: ' + code, html, text };
}
export const STEP1_GAP_MS = 60e3, STEP1_HOUR_MAX = 5;   // one email a minute, 5 an hour, for each address
// times: the earlier sends (ms) kept on the account; 'ok' or the reason to wait
export function step1Allowed(times, now) {
  const hour = (times || []).filter(t => now - t < 3600e3);
  if (hour.length && now - Math.max(...hour) < STEP1_GAP_MS) return 'wait';
  if (hour.length >= STEP1_HOUR_MAX) return 'hour';
  return 'ok';
}
export const step1Address = e => { const a = String(e || '').trim().toLowerCase(); return a.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/.test(a) ? a : null; };
// one security email; q: a row of security_mail_queue
export function securityEmail({ to, q }) {
  const dev = q.device ? 'a ' + q.device : 'a device';
  let title, lines;
  if (q.what === 'new_device') {
    title = 'A new device signed in to your parent account';
    lines = [`Your parent account was signed in on ${dev} we had not seen before, on ${when(q.at)}.`, 'If this was you, there is nothing to do.', 'If it was not you, open Account, sign out everywhere and set up your second step again.'];
  } else {
    const [k, v] = String(q.detail || '').split(':');
    title = 'A safety control was changed';
    lines = [`${WORDS[k] || 'A control'} was changed to ${value(k, v)} on ${dev}, on ${when(q.at)}.`, 'If this was you, there is nothing to do.', 'If it was not you, open Account to undo it, and sign out everywhere.'];
  }
  const { html, text } = shell(title, lines, { text: 'Open Account', url: ACCOUNT_URL });
  return { from, to, reply_to: CONTACT_EMAIL, subject: title, html, text };
}
// Checked before every send: our sender, a real address, no tracking pictures, no marketing words, one link (to Account)
const PROMO = /\b(sale|discount|offer|deal|buy now|upgrade|premium|subscribe|% off|free trial|limited time|coupon|promo)\b/i;
export function checkMail(m) {
  const p = [];
  if (m.from !== from) p.push('From is not ours');
  if (!m.to || !/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(m.to)) p.push('no address');
  if (/<img/i.test(m.html)) p.push('picture');
  if (PROMO.test(m.subject + ' ' + m.text)) p.push('marketing words');
  const links = [...m.html.matchAll(/href="([^"]+)"/g)].map(x => x[1]);
  if (links.some(l => l !== ACCOUNT_URL)) p.push('a link that is not Account');
  return p;
}
// ---- Reviewer accounts (hand-off of 13 Dec 2026, Play reviewer test account, EPIC-11; migration 0080) ----
// Google Play's reviewers sign in to the grown-up area with an email and a password. Only the owner makes that account
// and its password (owner tab, Players and safety, "Play reviewer account"); the password is made here, shown once on
// the owner's screen and never kept readable (the sign-in service keeps only its hash). Only accounts marked in
// review_accounts may sign in with a password: the parents page and the game sign anyone else out at once.
export const OWNER_EMAIL = 'yammay@gmail.com';
export const REVIEW_CHILD_NAME = 'Pebble Sprout';   // the test child's made-up, game-style name: no real child
const PW_ABC = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/l/I: easy to type from Play Console
// bytes: random bytes (at least 16). Four groups of four, about 92 bits.
export function reviewPassword(bytes) {
  const b = [...(bytes || [])];
  if (b.length < 16) throw new Error('bytes');
  const ch = b.slice(0, 16).map(x => PW_ABC[x % PW_ABC.length]);
  return [0, 4, 8, 12].map(i => ch.slice(i, i + 4).join('')).join('-');
}
// The caller is the owner: a verified address equal to OWNER_EMAIL, signed in with Google or an emailed code (never a password).
export function reviewOwnerOk(user, amr) {
  return !!(user && !user.is_anonymous && user.email_confirmed_at && String(user.email || '').toLowerCase() === OWNER_EMAIL
    && !(amr || []).includes('password'));
}
// The reviewer address: a real address, never the owner's own.
export const reviewAddress = e => { const a = step1Address(e); return a && a !== OWNER_EMAIL ? a : null; };
export const REVIEW_OPS = ['status', 'make', 'password', 'unmark'];
// ---- end of reviewer accounts ----
