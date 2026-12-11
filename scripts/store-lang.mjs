// SPEC-120 (EPIC-13): the Google Play store page and release notes in French and Spanish.
// The English words stay in docs/STORE_LISTING.md (SPEC-056) and docs/play/release-note.txt. Every line of the short and full
// description and of the release note is a translation line with the key 'ps.' + hash of the English (added to
// www/lang/site-en.json by scripts/site-pages.mjs, so the translation job translates it: grown-ups, vous / usted).
// scripts/lang-pull.mjs keeps only lines approved by a person (SPEC-120: "approved by the French and Spanish readers") and
// writes docs/play/listing-<code>.json only when every line of the listing is approved and Google's limits are met; nothing is
// written for a language that is missing a line (SPEC-120: no listing in a language the game does not offer).
// Sending stays a separate step on Nick's word (SPEC-115 tool on the laptop, or by hand in Play Console).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { langHash } from './lang-tables.mjs';
import { PICTURES, FEATURE } from './shots-list.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STORE_FILE = 'docs/STORE_LISTING.md', NOTE_FILE = 'docs/play/release-note.txt';
// Play Console's listing languages for each game language (SPEC-120: one text per language)
export const STORE_LOCALES = { fr: ['fr-FR', 'fr-CA'], es: ['es-419', 'es-ES', 'es-US'] };
export const LIMITS = { title: 30, short: 80, full: 4000, note: 500 };
export const storeKey = t => 'ps.' + langHash(t);

// The words of the English store page: { title, short, full: [lines] } from the ```text blocks under their headings
export function storeWords(md = fs.readFileSync(path.join(root, STORE_FILE), 'utf8')) {
  const block = h => { const m = md.match(new RegExp('## ' + h + '\\s*\\n+```text\\n([\\s\\S]*?)\\n```')); if (!m) throw new Error('no ' + h + ' in ' + STORE_FILE); return m[1]; };
  return { title: block('Title').trim(), short: block('Short description').trim(), full: block('Full description').split('\n') };
}
export const noteLines = (t = fs.readFileSync(path.join(root, NOTE_FILE), 'utf8')) => t.split('\n').map(l => l.trim()).filter(Boolean);
// A line is translated without its bullet, and gets the bullet back after
const bare = l => l.replace(/^•\s*/, '');
const isLine = l => /[A-Za-z]{2}/.test(bare(l)) && !/^Privacy: https?:/.test(l);
// Every English line for the translation job ({ key: English }). The title is a proper name and is never translated.
export function storeLines(words = storeWords(), note = noteLines()) {
  const out = {};
  for (const l of [words.short, ...words.full, ...note, ...captionLines()]) if (isLine(l)) out[storeKey(bare(l))] = bare(l);
  return out;
}
// SPEC-153: the store pictures' captions and the feature graphic's line are store lines too (ps.), approved by a person before
// the French and Spanish pictures are made (scripts/store-shots.mjs --lang fr)
export const captionLines = () => [...PICTURES.map(r => r.caption), FEATURE.line];
export function captionsIn(lines) {
  const out = {};
  for (const r of PICTURES) { const t = lines[storeKey(r.caption)]; if (typeof t !== 'string') return { why: 'caption not approved yet: ' + r.caption }; out[r.id] = t; }
  const l = lines[storeKey(FEATURE.line)];
  if (typeof l !== 'string') return { why: 'feature graphic line not approved yet' };
  out._line = l;
  return { captions: out };
}
// The store page in one language ({ page: { title, short, full } }), or { why } when a line is missing or a limit is passed
export function storeIn(lines, words = storeWords()) {
  const tr = l => { if (!isLine(l)) return l; const t = lines[storeKey(bare(l))]; return typeof t === 'string' ? (l.startsWith('•') ? '• ' : '') + t : null; };
  const short = tr(words.short), full = words.full.map(tr);
  const missing = [short, ...full].filter(x => x === null).length;
  if (missing) return { why: missing + ' lines not approved yet' };
  const page = { title: words.title, short, full: full.join('\n') };
  for (const k of ['title', 'short', 'full']) if (page[k].length > LIMITS[k]) return { why: k + ' longer than Google allows (' + page[k].length + ' of ' + LIMITS[k] + ')' };
  return { page };
}
// This release's note in one language ({ note }), or { why }
export function noteIn(lines, note = noteLines()) {
  const out = note.map(l => lines[storeKey(bare(l))]);
  if (out.some(x => typeof x !== 'string')) return { why: 'the release note is not approved yet' };
  const t = out.join('\n');
  return t.length > LIMITS.note ? { why: 'release note longer than Google allows' } : { note: t };
}
