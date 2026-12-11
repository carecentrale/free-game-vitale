// The bug log (Nick, 11 Dec 2026: "Ideally we should track the bugs so we consider them during our development").
// docs/BUGS.md lists every reported bug; CLAUDE.md step 0 tells builders to read it; it never holds player data. Run:
//   node --test scripts/tests/bugs-log.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const bugs = read('docs/BUGS.md'), lessons = read('docs/LESSONS.md'), claude = read('CLAUDE.md'), changelog = read('CHANGELOG.md');
const table = name => { const i = bugs.indexOf('## ' + name + '\n'); assert.ok(i >= 0, 'section ' + name); const rest = bugs.slice(i + name.length + 4); const end = rest.search(/\n## /);
  return (end < 0 ? rest : rest.slice(0, end)).split('\n').filter(l => /^\| /.test(l) && !/^\| (Reported|---)/.test(l)).map(l => l.split('|').slice(1, -1).map(c => c.trim())); };
const sections = [...lessons.matchAll(/^## (.+)$/gm)].map(m => m[1]);

test('CLAUDE.md step 0 sends every builder to the bug log', () => {
  assert.match(claude, /0\. Before building, read `docs\/BUGS\.md`/);
});

test('every row is complete; a fixed bug names its fix version, which has a CHANGELOG entry, and a lesson section that exists', () => {
  const open = table('Open'), fixed = table('Fixed');
  assert.ok(fixed.length >= 10);
  for (const r of open) assert.equal(r.length, 5, 'open row ' + r.join(' | '));
  for (const r of fixed) {
    assert.equal(r.length, 7, 'fixed row ' + r.join(' | '));
    assert.ok(r.every(c => c.length > 0), 'no empty cell ' + r.join(' | '));
    const v = (r[5].match(/0\.6\.\d+/) || [])[0];
    assert.ok(v && changelog.includes('## ' + v + ':'), 'fix version with a CHANGELOG entry: ' + r[5]);
    if (r[6] !== 'none') for (const s of r[6].split(';').map(x => x.trim())) assert.ok(sections.some(h => h.startsWith(s)), 'LESSONS.md section "' + s + '"');
  }
});

test('this bug: the next room\'s sign seen through the toll gate is logged as fixed', () => {
  assert.ok(table('Fixed').some(r => /C py he atte n/.test(r[2]) && r[3] === '0.6.275'));
});

test('no player data in a public file: no email address, no world code, no web link', () => {
  assert.doesNotMatch(bugs, /[\w.+-]+@[\w-]+\.[\w.]+/);
  assert.doesNotMatch(bugs, /world code [A-Z0-9]{4}\b/i);
  assert.doesNotMatch(bugs, /https?:\/\//);
});
