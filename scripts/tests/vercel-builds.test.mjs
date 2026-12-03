// Vercel's free plan allows 100 deployments a day for the whole account, and a deployment that is created and then
// cancelled still counts (2 Dec 2026: 100 counted, 9 of them real releases; Vercel refused the 0.6.153 website).
// vercel.json therefore lets only main (the live site) and preview (Nick's test address) create a deployment at all.
// Every other branch (dev, the build laptop's build-remote and build-status, any work branch) creates none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));

// Vercel's rule: a branch is deployed when at least one matching pattern says true; '**' matches every branch, slashes too
const deploys = branch => {
  const rules = v.git.deploymentEnabled;
  const match = (pat, b) => pat === '**' || pat === b;
  const hits = Object.entries(rules).filter(([pat]) => match(pat, branch));
  return hits.length ? hits.some(([, on]) => on) : true;
};

test('only main and preview create a Vercel deployment', () => {
  assert.deepEqual(v.git.deploymentEnabled, { '**': false, main: true, preview: true });
  assert.equal(deploys('main'), true);
  assert.equal(deploys('preview'), true);
  for (const b of ['dev', 'build-remote', 'build-status', 'epic-5-sky', 'claude/0.6.146-grownup-pin', 'fix/startup-order']) assert.equal(deploys(b), false, b);
});
