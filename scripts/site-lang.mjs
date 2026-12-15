// SPEC-119 part A (EPIC-13): the website in English, French and Spanish.
// The English pages stay where they are. scripts/site-pages.mjs cuts every English page it translates into lines (one line per
// paragraph, list item, heading, table cell, button, title, description and picture words), keyed by the kind of page and a hash
// of the English, and writes them to www/lang/site-en.json, which the translation job reads (as it reads www/lang/en.json for
// the game). scripts/lang-pull.mjs writes the lines that may be shown to www/lang/site-<code>.json. For every language the
// owner turned on for the website (SITE_LANGS_ON), site-pages.mjs then writes real pages under /fr/ and /es/ (search engines
// need real pages), each line in that language or, where it has none yet, in English.
// Rules (SPEC-119): no IP address, no location and no location headers, ever; the browser's language only on the first visit
// to the home page; a choice in the picker is kept in this browser (localStorage, not a cookie, nothing sent).
import { langHash } from './lang-tables.mjs';
import { MAIL_TEXT } from '../docs/functions/parent-email/logic.mjs';   // SPEC-119 part C: the emails' words are website lines (wg.)
import { storeLines } from './store-lang.mjs';   // SPEC-120: the Google Play page and release note (ps., approved by a person)

export const SITE_LANGS = ['en', 'fr', 'es'];
// The languages turned on for the website. Add 'fr' and 'es' only on the owner's word, once the review table shows the lines
// a person must approve (privacy, terms, providers) approved; until then the website stays English only, with no picker.
export const SITE_LANGS_ON = [];
export const SITE_LANG_NAMES = { en: 'English', fr: 'Français', es: 'Español' };
// Release notes from this version on are translated; older ones stay English (SPEC-119), marked translate="no"
export const SITE_LANG_FROM = '0.6.291';
export const SITE_LINES_FILE = 'www/lang/site-en.json';
export const siteLangFile = lang => `www/lang/site-${lang}.json`;

// Which pages are translated, and how: w. (read by children too: tu / tú), wg. (grown-ups: vous / usted), wp. (policy pages:
// shown in another language only when a person approved every line, else the English page with a line saying so).
// Pages built by their own code in the browser (the parents page and portal, the store, unsubscribe, delete my data) are
// not here: their words come with SPEC-119 part B.
// The help articles on signing up, purchases and money are approved by a person too (SPEC-119: "the parent sign-up and
// purchase pages are approved by a person").
export const SITE_PERSON = ['www/privacy.html', 'www/terms.html', 'www/providers.html', ...['parent-sign-up', 'budget', 'purchases', 'buying', 'membership', 'supporter', 'refunds', 'privacy', 'delete-my-data'].map(a => `www/help/${a}/index.html`)];
export function siteKind(file) {
  if (file === 'www/index.html' || file === 'www/help/playing/index.html') return 'w';
  if (SITE_PERSON.includes(file)) return 'wp';
  if (file.startsWith('www/help/') || file.startsWith('www/whats-new/') || ['www/release-notes.html', 'www/contact.html', 'www/teachers.html'].includes(file)) return 'wg';
  return null;
}
// Lines added to translated pages only
export const SITE_EXTRA = {
  official: ['wp', 'This is a careful translation. The English version of this page is the official one.'],
  notYet: ['wg', 'This page is in English until a person has checked its translation.'],
  oldNotes: ['wg', 'Changes made before the game spoke French and Spanish are listed in English.'],
};

export const siteKey = (kind, text) => kind + '.' + langHash(text);
export const langPath = (lang, p) => lang === 'en' ? p : '/' + lang + p;
export const langFileOf = (lang, file) => lang === 'en' ? file : file.replace(/^www\//, 'www/' + lang + '/');

const BLOCK = new Set('address article aside blockquote body button caption dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header html label legend li main nav ol option p section select summary table tbody td tfoot th thead title tr ul'.split(' '));
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const INLINE = new Set('a span strong em b i small'.split(' '));
const SIBLING = new Set(['li', 'option', 'tr']), IMPLIED = new Set(['p', 'li', 'dt', 'dd', 'td', 'th', 'tr', 'option']);
const RAW = new Set(['script', 'style', 'svg', 'template', 'textarea']);
const ATTRS = /\s(alt|aria-label|placeholder|title)="([^"]*)"/g;
const META = /^\s*(?:name="description"|property="og:(?:title|description|image:alt)")\s+content="([^"]*)"/;
const hasWords = s => /[A-Za-zÀ-ÿ]{2}/.test(s.replace(/<[^>]*>/g, '').replace(/&[a-z]+;|&#\d+;/g, ' '));
const norm = s => s.replace(/\s+/g, ' ').trim();

// The lines of one page: { start, end, text, region } (start and end in the html; region 'page', 'top' or 'foot')
export const LONG = 1500;
function splitLong(x) {
  const parts = [];
  let depth = 0, from = 0;
  for (let i = 0; i < x.text.length; i++) {
    const c = x.text[i];
    if (c === '<') { const j = x.text.indexOf('>', i); const t = x.text.slice(i, j + 1); if (!/^<(br|img|wbr)\b/i.test(t)) depth += t[1] === '/' ? -1 : 1; i = j; continue; }
    if (depth === 0 && i - from >= LONG * 0.6 && /[.!?:;]/.test(c) && x.text[i + 1] === ' ') { parts.push([from, i + 1]); from = i + 2; }
  }
  parts.push([from, x.text.length]);
  return parts.filter(([a, b]) => b > a).map(([a, b]) => ({ start: x.start + a, end: x.start + b, text: x.text.slice(a, b), region: x.region }));
}
export function segments(html) {
  const out = [], stack = [], loose = [];
  const top = [html.indexOf('<!-- site-header -->'), html.indexOf('<!-- /site-header -->')];
  const foot = [html.indexOf('<!-- site-footer -->'), html.indexOf('<!-- /site-footer -->')];
  const region = i => (i > top[0] && i < top[1] && top[0] >= 0) ? 'top' : (i > foot[0] && i < foot[1] && foot[0] >= 0) ? 'foot' : 'page';
  const noTr = () => stack.some(e => e.noTr);
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  function closeAt(i, end, clean) {
    const e = stack[i];
    stack.length = i;
    if (!clean || e.noTr) return;
    let s = e.from, t = end;
    while (s < t && /\s/.test(html[s])) s++;
    while (t > s && /\s/.test(html[t - 1])) t--;
    const text = html.slice(s, t);
    if (!hasWords(text)) return;
    // words in a link or span that sits beside blocks (a button in a card, the brand in the top bar)
    if (INLINE.has(e.tag)) { if (e.blk) loose.push({ start: s, end: t, text, region: region(s), blk: e.blk }); return; }
    if (BLOCK.has(e.tag) && !e.blockKids) out.push({ start: s, end: t, text, region: region(s) });
  }
  let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith('<!--')) continue;
    const close = m[1] === '/', tag = m[2].toLowerCase(), attrs = m[3] || '';
    if (!close) {
      const blocked = noTr() || /\stranslate="no"/.test(attrs) || /class="[^"]*\bnotranslate\b/.test(attrs);
      // words in attributes: picture words, button names, the description and link-preview words
      if (!blocked) {
        const base = m.index + 1 + tag.length;
        if (tag === 'meta') { const mm = attrs.match(META); if (mm && hasWords(mm[1])) { const s = base + attrs.indexOf('content="') + 9; out.push({ start: s, end: s + mm[1].length, text: mm[1], region: region(m.index), attr: true }); } }
        else for (const a of attrs.matchAll(ATTRS)) if (hasWords(a[2])) { const s = base + a.index + a[0].indexOf('"') + 1; out.push({ start: s, end: s + a[2].length, text: a[2], region: region(m.index), attr: true }); }
      }
      if (RAW.has(tag)) { const end = html.indexOf('</' + tag, re.lastIndex); re.lastIndex = end < 0 ? html.length : end; continue; }
      if (VOID.has(tag) || attrs.trim().endsWith('/')) continue;
      // a block closes an open <p>, a new <li>, <dt>, <dd>, <tr>, <td>, <th> or <option> closes the one before it
      const top = stack[stack.length - 1];
      if (top && BLOCK.has(tag) && (top.tag === 'p' || (top.tag === tag && SIBLING.has(tag)) || ((tag === 'td' || tag === 'th') && (top.tag === 'td' || top.tag === 'th')) || ((tag === 'dt' || tag === 'dd') && (top.tag === 'dt' || top.tag === 'dd')))) closeAt(stack.length - 1, m.index, true);
      if (BLOCK.has(tag) && stack.length) for (const e of stack) e.blockKids = true;
      let blk = null;
      for (let j = stack.length - 1; j >= 0; j--) if (BLOCK.has(stack[j].tag)) { blk = stack[j]; break; }
      stack.push({ tag, from: re.lastIndex, blockKids: false, noTr: blocked || /\saria-hidden="true"/.test(attrs), blk });
    } else {
      let i = stack.length - 1;
      while (i >= 0 && stack[i].tag !== tag) i--;
      if (i < 0) continue;
      // elements left open inside (a <p> or <li> without its end tag) end here too
      while (stack.length - 1 > i) closeAt(stack.length - 1, m.index, IMPLIED.has(stack[stack.length - 1].tag));
      closeAt(i, m.index, true);
    }
  }
  let last = -1;
  for (const c of loose.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (!c.blk.blockKids || c.start < last) continue;
    out.push({ start: c.start, end: c.end, text: c.text, region: c.region }); last = c.end;
  }
  // a very long paragraph is cut into lines at the end of a sentence, outside any tag (the job takes lines of 4,000 at most)
  for (const x of out.splice(0)) out.push(...(x.attr || x.text.length <= LONG ? [x] : splitLong(x)));
  const els = out.filter(x => !x.attr);
  return out.filter(x => !x.attr || !els.some(e => e.start <= x.start && x.end <= e.end)).sort((a, b) => a.start - b.start);
}
const keyOf = (seg, kind) => siteKey(seg.region === 'page' ? kind : 'wg', norm(seg.text));

// Every English line of the translated pages, with the extra lines: { key: English }
export function siteLines(pages) {
  const lines = {};
  for (const [file, html] of Object.entries(pages)) {
    const kind = siteKind(file);
    if (!kind) continue;
    for (const s of segments(html)) lines[keyOf(s, kind)] = norm(s.text);
  }
  for (const [kind, text] of Object.values(SITE_EXTRA)) lines[siteKey(kind, text)] = text;
  for (const text of Object.values(MAIL_TEXT)) lines[siteKey('wg', text)] = text;
  Object.assign(lines, storeLines());
  const sorted = {};
  for (const k of Object.keys(lines).sort()) sorted[k] = lines[k];
  return sorted;
}
export function siteLinesJson(lines) {
  return JSON.stringify({ about: 'The website\'s English lines (SPEC-119), made by scripts/site-pages.mjs from the pages it translates. Do not edit by hand.', lines }, null, 1) + '\n';
}

// The language picker in the top bar (shown only while a language other than English is on). Each language's name is
// written in that language; the page's own language is marked. The choice is kept by /site-lang.js.
export function sitePicker(pagePath, lang, on = SITE_LANGS_ON, translated = true) {
  if (!on.length) return '';
  const langs = ['en', ...SITE_LANGS.filter(l => l !== 'en' && on.includes(l))];
  return `<nav class="langs" aria-label="Language" translate="no"><span aria-hidden="true">🌐</span>` + langs.map(l =>
    `<a href="${langPath(l, translated ? pagePath : '/')}" hreflang="${l}" lang="${l}" data-lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${SITE_LANG_NAMES[l]}</a>`).join('') + '</nav>';
}
// Alternate links to the page in every language that is on, and x-default (English)
export function siteAlternates(site, pagePath, on = SITE_LANGS_ON) {
  if (!on.length) return '';
  const langs = ['en', ...SITE_LANGS.filter(l => l !== 'en' && on.includes(l))];
  return langs.map(l => `<link rel="alternate" hreflang="${l}" href="${site}${langPath(l, pagePath)}">`).join('\n') +
    `\n<link rel="alternate" hreflang="x-default" href="${site}${pagePath}">`;
}
export const SITE_LANG_TAG = on => on.length ? `<script defer src="/site-lang.js" data-langs="${on.join(' ')}"></script>` : '';

// One page in another language: every line from `lines` (English where it has none), the page's language, its address,
// links to pages that exist in that language, the picker. Policy pages (wp.) only when every line has a person's approval
// (lang-pull puts only approved wp. lines in the file); otherwise English with a line saying so.
export function translatePage({ file, html, lang, lines, site, paths, pagePath, on = SITE_LANGS_ON }) {
  const kind = siteKind(file), segs = segments(html);
  const wpAll = kind !== 'wp' || segs.filter(s => s.region === 'page').every(s => lines[keyOf(s, kind)] != null);
  let outHtml = '', at = 0, missing = 0, done = 0;
  for (const s of segs) {
    const k = keyOf(s, kind), use = (s.region !== 'page' || wpAll) ? lines[k] : null;
    if (use == null) { missing++; continue; }
    outHtml += html.slice(at, s.start) + use; at = s.end; done++;
  }
  outHtml += html.slice(at);
  const extra = k => lines[siteKey(...SITE_EXTRA[k])];
  let note = '';
  if (kind === 'wp') note = wpAll ? extra('official') : extra('notYet');
  if (file === 'www/release-notes.html' && extra('oldNotes')) note = extra('oldNotes');
  if (note) outHtml = outHtml.replace(/(<main\b[^>]*>)/, `$1\n<p class="lang-note">${note}</p>`);
  outHtml = outHtml
    .replace(/<html lang="en"/, `<html lang="${lang}"`)
    .replace(/(<link rel="canonical" href=")[^"]*"/, `$1${site}${langPath(lang, pagePath)}"`)
    .replace(/(<meta property="og:url" content=")[^"]*"/, `$1${site}${langPath(lang, pagePath)}"`)
    // links to pages that exist in this language go to them; then the picker, with this language marked
    .replace(/<a\b([^>]*?)\shref="(\/[^"#?]*)([^"]*)"/g, (m, pre, p, rest) => paths.has(p) ? `<a${pre} href="/${lang}${p}${rest}"` : m)
    .replace(/<nav class="langs"[\s\S]*?<\/nav>/g, () => sitePicker(pagePath, lang, on, true));
  return { html: outHtml, missing, done, policyShown: kind === 'wp' ? wpAll : null };
}
