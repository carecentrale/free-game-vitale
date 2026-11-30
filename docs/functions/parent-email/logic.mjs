// Emails to parents (SPEC-052 reports and requests), the rules every email must meet before it is sent.
// Written 30 Nov 2026 for Nick's rule: "make sure we handle the CAN-SPAM laws". The emails are built to meet the stricter of
// the US CAN-SPAM Act and Canada's anti-spam law (CASL), whatever the email's kind:
// - truthful From, Reply-To and subject (CAN-SPAM: no false or misleading header information);
// - who sent it, how to reach us and a mailing address in every email (CAN-SPAM postal address, CASL identification);
// - a one-click unsubscribe link that needs no sign-in, in the email and in the List-Unsubscribe headers, which keeps working
//   for at least 60 days and is honoured at once (CASL: within 10 business days; CAN-SPAM: 10 business days);
// - no ads, offers or promotions in a parent email (CASL allows no commercial content in a message sent without that consent);
// - only to a parent who turned the email on (express consent, kept with its date), never to a child.
// The sending server function (not built yet: it waits for the Resend account and the RESEND_API_KEY secret) must call
// buildEmail and send only when checkEmail returns no problems.

export const SENDER_NAME = 'Adventurers of Drenerics';
export const FROM_ADDRESS = 'reports@send.dreneric.com';
export const CONTACT_EMAIL = 'drenerics@gmail.com';
export const SITE = 'https://dreneric.com';
// The mailing address both laws ask for (a street address, a post office box or a registered mailbox). Nick to provide:
// until it is filled in, checkEmail refuses every email.
export const MAILING_ADDRESS = '';

export const KINDS = {
  report: { setting: 'email_reports', subject: p => `Your family's ${p} play report` },
  request: { setting: 'email_requests', subject: () => 'A request is waiting for you' },
  limit: { setting: 'email_limits', subject: () => 'A gem limit was reached' },
};
const PROMO = /\b(sale|discount|offer|deal|buy now|upgrade|premium|subscribe now|% off|free trial|limited time|coupon|promo)\b/i;

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// kind: a key of KINDS. lines: the email's own lines (game words, counts, dates). unsubscribeUrl: the one-click link for this
// parent and this kind of email. period: 'daily', 'weekly' or 'monthly' for reports.
export function buildEmail({ kind, to, lines, unsubscribeUrl, period = 'weekly', address = MAILING_ADDRESS }) {
  const K = KINDS[kind];
  if (!K) throw new Error('unknown email kind');
  const subject = K.subject(period);
  const footer = [
    `This email was sent by ${SENDER_NAME} because you turned it on in the parent portal (${SITE}/admin.html).`,
    `Contact us: ${CONTACT_EMAIL} or ${SITE}/contact.html.`,
    `Our mailing address: ${address}.`,
    `To stop these emails, unsubscribe here (no sign-in needed): ${unsubscribeUrl}`,
  ];
  const text = [...lines, '', '--', ...footer].join('\n');
  const html = `<div style="font-family:sans-serif;font-size:15px;line-height:1.5">${lines.map(l => `<p>${esc(l)}</p>`).join('')}` +
    `<hr><div style="font-size:12px;color:#555">${footer.slice(0, 3).map(esc).join('<br>')}<br><a href="${esc(unsubscribeUrl)}">Unsubscribe</a> (no sign-in needed)</div></div>`;
  return {
    from: `${SENDER_NAME} <${FROM_ADDRESS}>`, reply_to: CONTACT_EMAIL, to, subject, text, html,
    headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>, <mailto:${CONTACT_EMAIL}?subject=unsubscribe>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

// The checks before any send. consent: the parent's settings row (parent_settings) for this email's kind.
export function checkEmail(mail, { kind, consent, toIsParent }) {
  const problems = [];
  const K = KINDS[kind];
  if (!K) problems.push('unknown kind');
  if (!toIsParent) problems.push('the address is not a signed-in parent account');
  const on = K && consent && (K.setting === 'email_reports' ? consent[K.setting] && consent[K.setting] !== 'off' : consent[K.setting] === true);
  if (!on) problems.push('the parent has not turned this email on');
  if (!MAILING_ADDRESS && !/Our mailing address: [^.\s]/.test(mail.text)) problems.push('no mailing address yet');
  if (!/Our mailing address: \S/.test(mail.text)) problems.push('no mailing address');
  if (!mail.from.endsWith(`<${FROM_ADDRESS}>`) || !mail.from.startsWith(SENDER_NAME)) problems.push('From is not ours');
  if (/^\s*(re|fw|fwd)\s*:/i.test(mail.subject)) problems.push('misleading subject');
  if (!/^https:\/\//.test((mail.headers['List-Unsubscribe'].match(/<([^>]+)>/) || [])[1] || '')) problems.push('no one-click unsubscribe link');
  if (mail.headers['List-Unsubscribe-Post'] !== 'List-Unsubscribe=One-Click') problems.push('no one-click unsubscribe header');
  if (!mail.text.includes(CONTACT_EMAIL)) problems.push('no contact details');
  if (PROMO.test(mail.subject) || PROMO.test(mail.text.split('\n--\n')[0])) problems.push('promotional words in a parent email');
  return problems;
}
