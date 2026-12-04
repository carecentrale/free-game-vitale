// Get help in the game (SPEC-081 v2, game 0.6.157, migration 0041): the words and checks of the one email the server
// function support-message sends to the support inbox, through Resend (the mail service the game already uses; the
// inbox is support@send.dreneric.com, which Resend receives). Nothing about a child: a child's problem is a choice from a
// list (no typing); a grown-up's typed message comes only after the PIN, and the answer goes to the grown-up's own sign-in
// address (reply-to). Each message names the game version, the kind of device and the family's grown-up account id.
export const SENDER_NAME = 'Adventurers of Drenerics game';
export const FROM_ADDRESS = 'reports@send.dreneric.com';
export const SUPPORT_INBOX = 'support@send.dreneric.com';
export const ORIGINS = ['https://dreneric.com', 'https://localhost'];
export const PROBLEMS = { stuck: "I'm stuck", broken: 'Something is broken', lost: 'I lost my things', else: 'Something else' };
export const TOPICS = { playing: 'Playing', purchases: 'Purchases and refunds', pin: 'PIN and account', privacy: 'Privacy and data', other: 'Something else' };
export const MAX_TEXT = 1000;
const from = `${SENDER_NAME} <${FROM_ADDRESS}>`;
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// A grown-up's message: control characters out, at most MAX_TEXT characters, trimmed
export const cleanText = t => String(t || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, MAX_TEXT).trim();
// The request's own words, checked: returns { kind, topic, text, version, device } or null
export function readRequest(b) {
  if (!b || typeof b !== 'object') return null;
  const kind = b.kind === 'problem' || b.kind === 'grownup' ? b.kind : null;
  if (!kind) return null;
  const topic = kind === 'problem' ? (PROBLEMS[b.topic] ? b.topic : null) : (TOPICS[b.topic] ? b.topic : null);
  if (!topic) return null;
  const version = /^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,4}$/.test(String(b.version || '')) ? String(b.version) : 'unknown';
  const device = ['phone', 'tablet', 'computer'].includes(b.deviceKind) ? b.deviceKind : 'unknown';
  const text = kind === 'grownup' ? cleanText(b.text) : '';
  return { kind, topic, text, version, device };
}
export function supportEmail({ r, account, replyTo }) {
  const what = r.kind === 'problem' ? PROBLEMS[r.topic] : TOPICS[r.topic];
  const subject = (r.kind === 'problem' ? 'Game help, a child tapped: ' : 'Game help, from a grown-up: ') + what;
  const lines = [r.kind === 'problem' ? `A child tapped: ${what}. (Children cannot type.)` : `Topic: ${what}`,
    ...(r.kind === 'grownup' ? ['Message:', r.text || '(no message)'] : []),
    `Game version: ${r.version}`, `Device: ${r.device}`, `Family account: ${account || 'none (no grown-up has signed in on this device)'}`,
    replyTo ? 'Reply to this email to answer the grown-up.' : 'No grown-up address: this family cannot be answered by email.'];
  const text = lines.join('\n');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(subject)}</title></head><body style="font-family:Verdana,Arial,sans-serif;color:#222">` +
    lines.map(l => `<p style="margin:0 0 8px;white-space:pre-wrap">${esc(l)}</p>`).join('') + '</body></html>';
  return { from, to: SUPPORT_INBOX, ...(replyTo ? { reply_to: replyTo } : {}), subject, html, text };
}
export function checkMail(m) {
  const p = [];
  if (m.from !== from) p.push('From is not ours');
  if (m.to !== SUPPORT_INBOX) p.push('not the support inbox');
  if (/<img|href=/i.test(m.html)) p.push('a picture or a link');
  if (m.reply_to && !/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(m.reply_to)) p.push('reply-to is not an address');
  return p;
}
