// Google's own sign-in button on the website (Nick's report of 13 Dec 2026: Google's page said "to continue to
// rsrmuruskjtnxqmzvmnl.supabase.co"). Run:  node --test scripts/tests/google-signin.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const mod = read('www/google-signin.mjs'), code = read('www/parents.mjs'), game = read('build/prototype-3d-v7.html');

test('every website Google sign-in goes through Google\'s own button, never straight to the database\'s address', () => {
  assert.doesNotMatch(code, /signInWithOAuth/, 'parents.mjs never sends a grown-up to Google through the database\'s address');
  const calls = code.match(/googleSignIn\(sb, location\.origin \+ '[^']+', signRec\)/g) || [];
  assert.equal(calls.length, 4, 'admin sign-in, sign-up, pay step and money step');
  assert.match(code, /^import \{ googleSignIn \} from '\/google-signin\.mjs';/m);
});

test('Google\'s script loads only after a tap, once, and the old way is kept as the fallback', () => {
  assert.doesNotMatch(read('www/admin.html'), /accounts\.google\.com/, 'never loaded when the page opens');
  assert.match(mod, /let gsiLoad = null;/);
  assert.match(mod, /if \(!ok\) \{[^}]*rec\('google fallback'\);\n\s*return sb\.auth\.signInWithOAuth\(\{ provider: 'google', options: \{ redirectTo: back \} \}\);/);
});

test('the database checks Google\'s signed token with a new nonce each time', () => {
  assert.match(mod, /client_id: GOOGLE_WEB_CLIENT_ID, nonce: n\.hashed/);
  assert.match(mod, /signInWithIdToken\(\{ provider: 'google', token: resp\.credential, nonce: n\.raw \}\)/);
  assert.match(mod, /const n = await nonces\(\);/);
});

test('the web client is the same one the Android app uses (one Google sign-in, nothing new)', () => {
  const id = mod.match(/GOOGLE_WEB_CLIENT_ID = '([^']+)'/)[1];
  assert.ok(game.includes(id), 'the game\'s GOOGLE_WEB_CLIENT_ID');
});

test('nonces: Google gets the SHA-256 in hex of the raw one, and each is new', async () => {
  globalThis.crypto ??= (await import('node:crypto')).webcrypto;
  const { nonces } = await import('../../www/google-signin.mjs');
  const a = await nonces(), b = await nonces();
  assert.equal(a.hashed, createHash('sha256').update(a.raw).digest('hex'));
  assert.notEqual(a.raw, b.raw);
});

test('records hold words only: the outcome of the button', () => {
  const outs = [...mod.matchAll(/rec\('([^']+)'\)/g)].map(m => m[1]).sort();
  assert.deepEqual([...new Set(outs)], ['google button', 'google closed', 'google fallback', 'google refused']);
  assert.match(read('docs/EVENTS.md'), /`google button`, `google closed`, `google refused`, `google fallback`/);
});
