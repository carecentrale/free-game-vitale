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
export const langId = s => /^[a-z0-9_]*$/.test(s) || !/[A-Za-z]/.test(s) || /^(#|https?:|\.\.?\/)/.test(s);

function walk(node, key, out) {
  if (!node) return;
  if (node.type === 'Literal' && typeof node.value === 'string') { if (!langId(node.value)) out[key] = node.value; return; }
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) { const v = node.quasis[0].value.cooked; if (!langId(v)) out[key] = v; return; }
  if (node.type === 'ObjectExpression') {
    for (const p of node.properties) {
      if (p.type !== 'Property' || p.computed) continue;
      const k = p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null;
      if (k !== null) walk(p.value, key + '.' + k, out);
    }
    return;
  }
  if (node.type === 'ArrayExpression') node.elements.forEach((e, i) => walk(e, key + '.' + i, out));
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
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init && n.init.type === 'ObjectExpression') objs[n.id.name] = n.init;
    for (const k of Object.keys(n)) { const v = n[k]; if (Array.isArray(v)) v.forEach(decl); else if (v && typeof v.type === 'string') decl(v); }
  })(ast);
  (function visit(n) {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'langTable' && n.arguments.length === 2 &&
      n.arguments[0].type === 'Literal' && (n.arguments[1].type === 'ObjectExpression' || (n.arguments[1].type === 'Identifier' && objs[n.arguments[1].name]))) {
      const pre = n.arguments[0].value;
      prefixes.push(pre);
      walk(n.arguments[1].type === 'Identifier' ? objs[n.arguments[1].name] : n.arguments[1], pre, lines);
    }
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v.type === 'string') visit(v);
    }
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
