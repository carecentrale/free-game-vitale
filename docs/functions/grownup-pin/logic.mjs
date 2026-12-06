// The grown-up PIN's "Email me a code" (SPEC-079 v4, game 0.6.156, migration 0040): the words and checks of the one email
// the server function grownup-pin sends, through Resend (the mail service the game already uses for parent emails; no new
// company). The code goes only to the sign-in address of the grown-up who signed in behind the PIN on that device. The
// email says only what the spec says. It is a transactional email about the grown-up's own account: no unsubscribe link,
// no links at all, no pictures, nothing about a child.
export const SENDER_NAME = 'Adventurers of Drenerics';
export const FROM_ADDRESS = 'reports@send.dreneric.com';
export const CONTACT_EMAIL = 'support@send.dreneric.com';   // 0.6.183 (Nick, 6 Dec 2026: the Gmail address is the old one): the support inbox, as in Get help
export const SITE = 'https://dreneric.com';
// Where the game runs: the website and the Android app (Capacitor's own address). Other pages get the website's address
// back, so a browser does not let them read the answer.
export const ORIGINS = [SITE, 'https://localhost'];
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const from = `${SENDER_NAME} <${FROM_ADDRESS}>`;

// A 6-digit code: rand(n) gives n random bytes
export function makeCode(rand) { const b = rand(4); return String((((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3]) % 1000000).padStart(6, '0'); }
// What is hashed (SHA-256) and kept: the device's hash and the code, the same way as the database's pin_email_check
export const codeHashText = (deviceHash, code) => deviceHash + ':' + code;
// The address shown on the card: first letter and the domain only ("n...@gmail.com")
export function maskEmail(e) { const m = /^([^@\s])[^@\s]*@([^@\s]+)$/.exec(String(e || '')); return m ? m[1] + '...@' + m[2] : ''; }

export function pinEmail({ to, code, minutes = 15 }) {
  const line = `Your Adventurers of Drenerics grown-up PIN code is ${code}. It works for ${minutes} minutes. If you did not ask for it, you can ignore this email.`;
  const text = [line, '', `Sent by ${SENDER_NAME}. Questions: ${CONTACT_EMAIL}.`].join('\n');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Your grown-up PIN code</title></head>` +
    `<body style="margin:0;padding:24px 12px;background:#efe2cc;font-family:'Trebuchet MS',Verdana,Arial,sans-serif;color:#4a2e14">` +
    `<div style="max-width:560px;margin:0 auto;background:#f6e3c6;border:3px solid #9a6a3c;border-radius:14px;padding:20px 24px">` +
    `<p style="font-size:16px;line-height:1.5;margin:0 0 12px">${esc(line)}</p>` +
    `<p style="font-size:13px;color:#6b4a2b;margin:16px 0 0">Sent by ${esc(SENDER_NAME)}. Questions: ${esc(CONTACT_EMAIL)}.</p></div></body></html>`;
  return { from, to, reply_to: CONTACT_EMAIL, subject: 'Your grown-up PIN code', html, text };
}
// Checked before every send: our sender, a real address, no pictures, no links, no marketing words
const PROMO = /\b(sale|discount|offer|deal|buy now|upgrade|premium|subscribe|% off|free trial|limited time|coupon|promo)\b/i;
export function checkMail(m) {
  const p = [];
  if (m.from !== from) p.push('From is not ours');
  if (!m.to || !/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(m.to)) p.push('no address');
  if (/<img/i.test(m.html)) p.push('picture');
  if (/href=/i.test(m.html)) p.push('a link');
  if (PROMO.test(m.subject + ' ' + m.text)) p.push('marketing words');
  return p;
}
