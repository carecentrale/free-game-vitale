// SPEC-117 (EPIC-13): makes www/lang/en.json, the game's English lines by key, from the tables the game registers with
// langTable('prefix', { ... }) in build/prototype-3d-v7.html. The English lines stay in the game's code (so the game always has
// every line, offline too); this file is what the translation job reads from the website. Run after any change to a table:
//   node scripts/lang-tables.mjs          (scripts/tests/languages.test.mjs fails when en.json is out of date)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as acorn from 'acorn';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The same rule as the game's langId: ids, colours, numbers and addresses are not lines
export function langHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
export const langId = s => /^[a-z0-9_]*$/.test(s) || !/[A-Za-z]/.test(s) || /^(#|https?:|\.\.?\/)/.test(s);

// keys: the game's langTable third argument (fields that hold lines); null: under such a field, every string is a line
const isLine = (v, keys) => keys === null ? /[A-Za-z]/.test(v) : !keys && !langId(v);
function walk(node, key, out, keys) {
  if (!node) return;
  if (node.type === 'Literal' && typeof node.value === 'string') { if (isLine(node.value, keys)) out[key] = node.value; return; }
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) { const v = node.quasis[0].value.cooked; if (isLine(v, keys)) out[key] = v; return; }
  if (node.type === 'ObjectExpression') {
    for (const p of node.properties) {
      if (p.type !== 'Property' || p.computed) continue;
      const k = p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null;
      if (k !== null) walk(p.value, key + '.' + k, out, keys && keys.includes(k) ? null : keys);
    }
    return;
  }
  if (node.type === 'ArrayExpression') node.elements.forEach((e, i) => walk(e, key + '.' + i, out, keys));
}
// Every English line of the game: { key: line }, and the prefixes in the order they are registered
export function gameLines(html) {
  const a = html.indexOf('<script type="module">') + '<script type="module">'.length, b = html.indexOf('</script>', a);
  const code = html.slice(a, b);
  const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
  const lines = {}, prefixes = [], objs = {};
  // tables written as const X_TEXT = { ... } and registered later with langTable('prefix', X_TEXT)
  (function decl(n) {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init && (n.init.type === 'ObjectExpression' || n.init.type === 'ArrayExpression')) objs[n.id.name] = n.init;
    for (const k of Object.keys(n)) { const v = n[k]; if (Array.isArray(v)) v.forEach(decl); else if (v && typeof v.type === 'string') decl(v); }
  })(ast);
  (function visit(n) {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'langTable' && (n.arguments.length === 2 || n.arguments.length === 3) &&
      n.arguments[0].type === 'Literal' && (n.arguments[1].type === 'ObjectExpression' || (n.arguments[1].type === 'Identifier' && objs[n.arguments[1].name]))) {
      const pre = n.arguments[0].value;
      prefixes.push(pre);
      const k3 = n.arguments[2];
      const keys = k3 && k3.type === 'ArrayExpression' ? k3.elements.map(e => e.value) : undefined;
      walk(n.arguments[1].type === 'Identifier' ? objs[n.arguments[1].name] : n.arguments[1], pre, lines, keys);
    }
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v.type === 'string') visit(v);
    }
  })(ast);
  // lines written in code as txt('English {0}', [values]) (0.6.265): key 'p.' + langHash(English), the same hash as the game's
  (function visit(n) {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && /^txt[GK]?$/.test(n.callee.name) && n.arguments[0] && n.arguments[0].type === 'Literal' && typeof n.arguments[0].value === 'string') {
      const pre = n.callee.name === 'txt' ? 'p' : n.callee.name === 'txtG' ? 'g' : 'k';   // g: a grown-up's safety line (txtG); k: a child's line a person checks (txtK, SPEC-118 B)
      lines[pre + '.' + langHash(n.arguments[0].value)] = n.arguments[0].value;
      if (!prefixes.includes(pre)) prefixes.push(pre);
    }
    for (const k of Object.keys(n)) { const v = n[k]; if (Array.isArray(v)) v.forEach(visit); else if (v && typeof v.type === 'string') visit(v); }
  })(ast);
  const version = (/const VERSION = '([^']+)'/.exec(code) || [])[1] || '';
  return { lines, prefixes, version };
}
export function enJson(html) {
  const { lines, version } = gameLines(html);
  const sorted = {};
  for (const k of Object.keys(lines).sort()) sorted[k] = lines[k];
  return JSON.stringify({ v: version, lang: 'en', about: 'The game\'s English lines by key (SPEC-117), made by scripts/lang-tables.mjs from the game. Do not edit by hand.', lines: sorted }, null, 1) + '\n';
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const html = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
  const out = enJson(html);
  fs.writeFileSync(path.join(root, 'www/lang/en.json'), out);
  console.log('www/lang/en.json: ' + Object.keys(JSON.parse(out).lines).length + ' lines');
}

// ---- Words still written in code (SPEC-117 step 2, done-when 4) ----
// Lines a player may read that are still written inside the game's code instead of a table. The test keeps this number from
// growing (a ratchet): every release that moves words into tables lowers it, and it reaches 0 when step 2 is finished.
// Not counted: the tables themselves, words sent in records or reports, shader and style text, the release notes
// (GAME_HISTORY: old release notes stay English, SPEC-117) and English-word puzzles and lessons that SPEC-118 rewrites per language.
// Names of places you meet keep their names in every language (SUP-014): trading posts.
export const NAMES_STAY = ['POST_NAMES'];
// Lists of selectors, not words: where the page's words go (SPEC-117 part H)
export const NOT_WORDS = ['PAGE_PLACES', 'DESK_WAKE', 'NS_STAR_CSV', 'AWAY_STAYS'];   // DESK_WAKE (SPEC-137): what the recogniser listens for in each language, never shown; NS_STAR_CSV (SPEC-157): the star table's keys and numbers, its names are in NS_TEXT; AWAY_STAYS (0.6.345): why a box stays open, for the builders only
// Single words that are never a line: record words (logs and reasons), the Settings language row written in all three
// languages on purpose, and names that stay (SUP-014: characters, the game's own name).
export const NOT_LINES = new Set(['below the island', 'outside the world', 'stuck in the air', 'old save', 'Language · Langue · Idioma', 'Dunna Deepwick']);
export const ENGLISH_ONLY = ['GAME_HISTORY', 'MIRELO_LESSONS', 'PZ_THINGS', 'QUIZ_TEEN_WORDS', 'QUIZ_WORD_ROWS'];   // QUIZ_TEEN_WORDS (SPEC-126): the PM writes the words and clues per language (www/quiz/words-teen-xx.tsv), never translated
const NOT_SHOWN_CALL = /^(logEvent|logOnce|logError|skyLog|skyRec|gateRec|debugLog|dunLog|col|Error|langTable|tx|txt|txtG|txtK|fetch|querySelector|querySelectorAll|getElementById|setAttribute|removeAttribute|addEventListener|removeEventListener|setProperty|rpc|from|select|eq|insert|update|upsert|getItem|setItem|removeItem|matchMedia|postMessage|send|track|test|match|replace|split|startsWith|endsWith|includes|indexOf)$/;
const NOT_SHOWN_PROP = /^(reason)$/;   // record fields
const NOT_SHOWN_SET = /^(vertexShader|fragmentShader|cssText|font|className|id|src|href|type|name|key)$/;
const STYLE_ONLY = /^\s*(@media|bold \d+px|[a-z-]+:[^;]+;([a-z-]+:[^;]*;?)*$|([\w-]+\s+)*[\w-]+="[^"]*"(\s+[\w-]+(="[^"]*")?)*\s*$)/;   // style, a font or HTML attributes: not a line
// words between tags count even as one word (a button's label in HTML: >Close<), placeholders apart
const tagWords = s => /<[a-z][^>]*>/i.test(s) && !/(uniform |varying |#include|gl_|vec[234]\()/.test(s) && s.split(/<[^>]*>|\{\}|\{\d+\}|&#?\w+;/).some(seg => /[A-Za-z]{2,}/.test(seg));
const prose = s => { if (STYLE_ONLY.test(s)) return false; if (tagWords(s)) return true; const t = s.replace(/<[^>]*>/g, ' '); return /[A-Za-z]{2,}[^{}]*\s[A-Za-z]{2,}/.test(t) && !/(uniform |varying |#include|gl_|vec[234]\()/.test(s) && !/:\s*[\w#.-]+;/.test(t); };
export function inlineLines(html) {
  const a = html.indexOf('<script type="module">') + '<script type="module">'.length, b = html.indexOf('</script>', a);
  const ast = acorn.parse(html.slice(a, b), { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  const tables = new Set([...ENGLISH_ONLY, ...NAMES_STAY, ...NOT_WORDS]);
  (function v(n) {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'langTable' && n.arguments[1] && n.arguments[1].type === 'Identifier') tables.add(n.arguments[1].name);
    for (const k of Object.keys(n)) { const x = n[k]; if (Array.isArray(x)) x.forEach(v); else if (x && typeof x.type === 'string') v(x); }
  })(ast);
  const out = [];
  const calleeName = c => c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' ? (c.object.type === 'Identifier' && c.object.name === 'console' ? 'logError' : c.property.name || '') : '';
  (function v(n) {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && tables.has(n.id.name)) return;
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && /^txt[GK]?$/.test(n.callee.name)) { n.arguments.slice(1).forEach(v); return; }   // the line is the first value; the values put in can hold lines too
    if ((n.type === 'CallExpression' || n.type === 'NewExpression') && NOT_SHOWN_CALL.test(calleeName(n.callee))) return;
    if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && NOT_SHOWN_SET.test(n.left.property.name || '')) return;
    if (n.type === 'Property') { if (!(n.key && NOT_SHOWN_PROP.test(n.key.name || ''))) v(n.value); return; }   // a key is not a line
    if (n.type === 'MemberExpression' && n.computed) { v(n.object); if (n.property.type !== 'Literal') v(n.property); return; }   // a table looked up by its key
    if (n.type === 'BinaryExpression' && /^[!=]==?$/.test(n.operator)) return;   // compared, so not shown
    if (n.type === 'SwitchCase') { (n.consequent || []).forEach(v); return; }
    if (n.type === 'Literal' && typeof n.value === 'string' && !NOT_LINES.has(n.value) && prose(n.value)) out.push({ line: n.loc.start.line, text: n.value });
    if (n.type === 'TemplateLiteral') { const t = n.quasis.map(q => q.value.cooked).join('{}'); if (prose(t)) out.push({ line: n.loc.start.line, text: t }); }
    for (const k of Object.keys(n)) { const x = n[k]; if (Array.isArray(x)) x.forEach(v); else if (x && typeof x.type === 'string') v(x); }
  })(ast);
  return out;
}
