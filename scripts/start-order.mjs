// Start-order check (0.6.142). Finds code that runs while the game is starting and reads a top-level `let`, `const` or
// `class` before the line that sets it up. In the browser that is "Cannot access 'X' before initialization": the game
// stops at that line, nothing after it is set up, and every later frame, tap and timer fails with more of the same
// errors (as on 2 Dec 2026, when a Gem Jar goal for a dye read DYES before the dye list existed).
//
// How it works: it reads the game's module script and goes through its top-level statements in order. For each one it
// follows every function the statement calls (and the functions those call, and so on) and lists the top-level names they
// read. A name read before its own line is reported. Code that only runs later is not followed: functions given to
// addEventListener, setTimeout, requestAnimationFrame, promises' then, and the like. Code given to array helpers
// (forEach, map, filter, ...) and to `new Promise` runs at once, so it is followed. Every branch of an `if` is followed,
// so a report can be a path that never happens; such a path is still a trap for the next change, so fix it the same way.
//
//   node scripts/start-order.mjs [file]     prints what it finds (default: build/prototype-3d-v7.html)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const NOW = new Set(['forEach', 'map', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'some', 'every', 'reduce', 'reduceRight', 'sort', 'flatMap', 'from', 'replace', 'replaceAll', 'toSorted']);
const isFn = n => n && (n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression' || n.type === 'FunctionDeclaration');

// Every name bound by a pattern (parameters, destructuring)
function patternNames(p, out) {
  if (!p) return out;
  if (p.type === 'Identifier') out.add(p.name);
  else if (p.type === 'ObjectPattern') for (const q of p.properties) patternNames(q.type === 'RestElement' ? q.argument : q.value, out);
  else if (p.type === 'ArrayPattern') for (const q of p.elements) patternNames(q, out);
  else if (p.type === 'RestElement') patternNames(p.argument, out);
  else if (p.type === 'AssignmentPattern') patternNames(p.left, out);
  return out;
}
// Names declared inside a function (not inside the functions nested in it). Block scopes are treated as the whole
// function: close enough here, and it can only hide a finding, never make one up.
function localNames(fn) {
  const out = new Set();
  for (const p of fn.params || []) patternNames(p, out);
  if (fn.id && fn.type === 'FunctionExpression') out.add(fn.id.name);
  const visit = n => {
    if (!n || typeof n.type !== 'string') return;
    if (n.type === 'VariableDeclaration') for (const d of n.declarations) patternNames(d.id, out);
    else if ((n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') && n.id) out.add(n.id.name);
    else if (n.type === 'CatchClause') patternNames(n.param, out);
    if (isFn(n) && n !== fn) return;
    for (const k of Object.keys(n)) {
      if (k === 'parent') continue;
      const v = n[k];
      if (Array.isArray(v)) v.forEach(visit); else if (v && typeof v.type === 'string') visit(v);
    }
  };
  visit(fn.body);
  return out;
}

export function startOrder(code) {
  const { Parser } = require('acorn');
  const ast = Parser.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  const top = new Map();   // name -> { ready: position where it is set up (0 for hoisted functions), line, fn }
  for (const s of ast.body) {
    const d = s.type === 'ExportNamedDeclaration' ? s.declaration : s;
    if (!d) continue;
    if (d.type === 'FunctionDeclaration') top.set(d.id.name, { ready: 0, line: d.loc.start.line, fn: d });
    else if (d.type === 'ClassDeclaration') top.set(d.id.name, { ready: d.end, line: d.loc.start.line, fn: null });
    else if (d.type === 'VariableDeclaration' && d.kind !== 'var') {
      for (const v of d.declarations) for (const name of patternNames(v.id, new Set()))
        top.set(name, { ready: v.end, line: v.loc.start.line, fn: v.id.type === 'Identifier' && isFn(v.init) ? v.init : null });
    }
  }

  // Start flags: a top-level `let`/`var` set to false, and set to true only by a top-level statement once start-up has
  // got far enough (like logReady). Until that statement, code that needs the flag to be true does not run, so it is not
  // followed: `if (F) ...`, `F && ...`, `F ? ... :`, and the rest of a function after `if (!F) return`.
  const flagOn = new Map();   // flag -> position of the top-level `F = true`
  {
    const declaredFalse = new Set(), setAt = new Map(), setElsewhere = new Set();
    for (const s of ast.body) {
      if (s.type === 'VariableDeclaration' && s.kind !== 'const') for (const v of s.declarations) if (v.id.type === 'Identifier' && v.init && v.init.type === 'Literal' && v.init.value === false) declaredFalse.add(v.id.name);
      if (s.type === 'ExpressionStatement' && s.expression.type === 'AssignmentExpression' && s.expression.left.type === 'Identifier' && s.expression.right.type === 'Literal' && s.expression.right.value === true && !setAt.has(s.expression.left.name)) setAt.set(s.expression.left.name, s.start);
    }
    const walkAll = (n, isTop) => {
      if (!n || typeof n.type !== 'string') return;
      if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && !isTop) setElsewhere.add(n.left.name);
      if (n.type === 'UpdateExpression' && n.argument.type === 'Identifier') setElsewhere.add(n.argument.name);
      for (const k of Object.keys(n)) { const v = n[k]; if (Array.isArray(v)) v.forEach(c => walkAll(c, false)); else if (v && typeof v.type === 'string') walkAll(v, false); }
    };
    for (const s of ast.body) {
      if (s.type === 'ExpressionStatement' && s.expression.type === 'AssignmentExpression') walkAll(s.expression.right, false);
      else walkAll(s, false);
    }
    for (const f of declaredFalse) if (setAt.has(f) && !setElsewhere.has(f)) flagOn.set(f, setAt.get(f));
  }
  // Whether a condition can only be true once a flag that is still off has been turned on
  const needsOn = (c, off) => {
    if (!c) return false;
    if (c.type === 'Identifier') return off.has(c.name);
    if (c.type === 'LogicalExpression' && c.operator === '&&') return needsOn(c.left, off) || needsOn(c.right, off);
    if (c.type === 'LogicalExpression' && c.operator === '||') return needsOn(c.left, off) && needsOn(c.right, off);
    return false;
  };
  // Whether a condition is surely true while a flag is still off (`!F`, `!F || ...`)
  const needsOff = (c, off) => {
    if (!c) return false;
    if (c.type === 'UnaryExpression' && c.operator === '!') return needsOn(c.argument, off);
    if (c.type === 'LogicalExpression' && c.operator === '||') return needsOff(c.left, off) || needsOff(c.right, off);
    if (c.type === 'LogicalExpression' && c.operator === '&&') return needsOff(c.left, off) && needsOff(c.right, off);
    return false;
  };
  const stops = b => b && (b.type === 'ReturnStatement' || (b.type === 'BlockStatement' && b.body.length === 1 && b.body[0].type === 'ReturnStatement'));

  // What running `node` (with these local names) reads from the top level, now, and which top-level functions it calls
  function scan(node, locals, reads, calls, off) {
    const visit = (n, parent, key) => {
      if (!n || typeof n.type !== 'string') return;
      if (n.type === 'IfStatement') {
        visit(n.test, n, 'test');
        if (!needsOn(n.test, off)) visit(n.consequent, n, 'consequent');
        if (!needsOff(n.test, off)) visit(n.alternate, n, 'alternate');
        return;
      }
      if (n.type === 'ConditionalExpression') {
        visit(n.test, n, 'test');
        if (!needsOn(n.test, off)) visit(n.consequent, n, 'consequent');
        if (!needsOff(n.test, off)) visit(n.alternate, n, 'alternate');
        return;
      }
      if (n.type === 'LogicalExpression' && n.operator === '&&' && needsOn(n.left, off)) { visit(n.left, n, 'left'); return; }
      if (n.type === 'LogicalExpression' && n.operator === '||' && needsOff(n.left, off)) { visit(n.left, n, 'left'); return; }
      if (n.type === 'BlockStatement' || n.type === 'Program') {
        for (const c of n.body) {
          visit(c, n, 'body');
          if (c.type === 'IfStatement' && needsOff(c.test, off) && stops(c.consequent)) break;   // if (!F) return;
        }
        return;
      }
      if (isFn(n)) {
        // A function made here runs now only when called straight away, given to an array helper, or to `new Promise`
        const callNow = parent && ((parent.type === 'CallExpression' && key === 'callee')
          || (parent.type === 'CallExpression' && key === 'arguments' && parent.callee.type === 'MemberExpression' && !parent.callee.computed && NOW.has(parent.callee.property.name))
          || (parent.type === 'NewExpression' && key === 'arguments' && parent.callee.type === 'Identifier' && parent.callee.name === 'Promise'));
        if (callNow) {
          const inner = new Set([...locals, ...localNames(n)]);
          for (const p of n.params) if (p.type === 'AssignmentPattern') scan(p.right, inner, reads, calls, off);
          scan(n.body, inner, reads, calls, off);
        }
        return;
      }
      if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') { if (n.superClass) visit(n.superClass, n, 'superClass'); return; }
      if (n.type === 'Identifier') {
        if (!locals.has(n.name) && top.has(n.name)) {
          reads.push({ name: n.name, pos: n.start, line: n.loc.start.line });
          if (parent && (parent.type === 'CallExpression' || parent.type === 'NewExpression') && key === 'callee') calls.push(n.name);
          // A top-level function given to an array helper is called now too
          if (parent && parent.type === 'CallExpression' && key === 'arguments' && parent.callee.type === 'MemberExpression' && !parent.callee.computed && NOW.has(parent.callee.property.name)) calls.push(n.name);
        }
        return;
      }
      for (const k of Object.keys(n)) {
        if (k === 'loc' || k === 'start' || k === 'end') continue;
        // Names that are not reads: property names, object keys, labels
        if (n.type === 'MemberExpression' && k === 'property' && !n.computed) continue;
        if ((n.type === 'Property' || n.type === 'MethodDefinition' || n.type === 'PropertyDefinition') && k === 'key' && !n.computed) continue;
        if ((n.type === 'LabeledStatement' || n.type === 'BreakStatement' || n.type === 'ContinueStatement') && k === 'label') continue;
        if (n.type === 'VariableDeclarator' && k === 'id') { visitParams(n.id); continue; }
        if ((n.type === 'ImportSpecifier' || n.type === 'ImportDefaultSpecifier' || n.type === 'ImportNamespaceSpecifier' || n.type === 'ExportSpecifier')) continue;
        if (n.type === 'MetaProperty') continue;
        const v = n[k];
        if (Array.isArray(v)) v.forEach(c => visit(c, n, k)); else if (v && typeof v.type === 'string') visit(v, n, k);
      }
    };
    // Default values and computed keys inside a pattern are reads; the bound names are not
    const visitParams = p => {
      if (!p) return;
      if (p.type === 'AssignmentPattern') { visitParams(p.left); visit(p.right, p, 'right'); }
      else if (p.type === 'ObjectPattern') for (const q of p.properties) { if (q.computed) visit(q.key, q, 'key'); visitParams(q.type === 'RestElement' ? q.argument : q.value); }
      else if (p.type === 'ArrayPattern') p.elements.forEach(visitParams);
      else if (p.type === 'RestElement') visitParams(p.argument);
    };
    visit(node, null, null);
  }

  // Everything a top-level function reads when called, with the path of calls that leads there (memoised)
  const memo = new Map();
  function fnReads(name, off) {
    const mk = name + '|' + [...off].sort().join(',');
    if (memo.has(mk)) return memo.get(mk);
    const out = new Map();   // name read -> path of calls
    memo.set(mk, out);
    const f = top.get(name).fn;
    if (!f) return out;
    const reads = [], calls = [];
    // Default parameter values run when the function is called
    const locals = localNames(f);
    for (const p of f.params) if (p.type === 'AssignmentPattern') scan(p.right, locals, reads, calls, off);
    if (f.body.type === 'BlockStatement') scan(f.body, locals, reads, calls, off);
    else scan(f.body, locals, reads, calls, off);
    for (const r of reads) if (!out.has(r.name)) out.set(r.name, [name]);
    for (const c of calls) for (const [n, p] of fnReads(c, off)) if (!out.has(n)) out.set(n, [name, ...p]);
    return out;
  }

  const found = [];
  for (const s of ast.body) {
    if (s.type === 'FunctionDeclaration' || s.type === 'ImportDeclaration') continue;
    const reads = [], calls = [];
    const off = new Set([...flagOn].filter(([, at]) => at > s.start).map(([f]) => f));
    scan(s, new Set(), reads, calls, off);
    const seen = new Set();
    const report = (name, at, line, via) => {
      const t = top.get(name);
      if (!t || t.ready <= at || seen.has(name)) return;
      seen.add(name);
      found.push({ line, name, declared: t.line, via });
    };
    for (const r of reads) report(r.name, r.pos, r.line, []);
    for (const c of calls) {
      const at = reads.find(r => r.name === c).pos, line = reads.find(r => r.name === c).line;
      for (const [n, p] of fnReads(c, off)) report(n, at, line, p);
    }
  }
  return found;
}

export const gameScript = html => {
  const m = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('module script not found in the game file');
  const before = html.slice(0, m.index + '<script type="module">'.length).split('\n').length - 1;
  return { code: m[1], lineOffset: before };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const file = process.argv[2] || path.join(root, 'build', 'prototype-3d-v7.html');
  const { code, lineOffset } = gameScript(fs.readFileSync(file, 'utf8'));
  const found = startOrder(code);
  for (const f of found) console.log(`line ${f.line + lineOffset} reads ${f.name} (set up on line ${f.declared + lineOffset})${f.via.length ? ' through ' + f.via.join(' > ') : ''}`);
  console.log(found.length ? `${found.length} found` : 'none found');
  process.exitCode = found.length ? 1 : 0;
}
