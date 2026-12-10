// SPEC-069 (0.6.272): more music, downloaded while you play, with a grown-up's choice of music.
// Reads the files and runs the rules block on its own; the browser test "SPEC-069" plays it in the game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { audioRows, siteOnlyMusic } from '../audio-credits.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const rows = audioRows(read('docs/ASSETS.md'));
const credits = JSON.parse(read('www/audio/credits.json')).files.filter(f => f.use === 'music');
const pieces = credits.map(f => ({ file: f.file, kind: f.kind, app: f.app }));
const block = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b); assert.ok(i > 0 && j > i, a); return game.slice(i, j); };
const R = vm.runInNewContext(block('// ---- More music: the rules (SPEC-069) ----', '// ---- end of more music rules ----') +
  '\n({ musicKinds, musicKindsOn, musicReady, musicFirst, musicNext })', {});

test('the pieces: 15, two kinds as data, one piece of each kind carried in the app, the rest on the site', () => {
  assert.equal(pieces.length, 15);
  assert.deepEqual([...R.musicKinds(pieces)], ['classical', 'playful']);
  assert.equal(pieces.filter(p => p.kind === 'classical').length, 9);
  assert.equal(pieces.filter(p => p.kind === 'playful').length, 6);
  assert.deepEqual(pieces.filter(p => p.app).map(p => p.file), ['music/morning-mood.mp3', 'music/carefree.mp3']);
  for (const r of rows.filter(r => r.use === 'music')) { assert.match(r.kind, /^[a-z]+$/, r.file); assert.match(r.app, /^(yes|no)$/, r.file); }
  assert.equal(siteOnlyMusic(rows).length, 13);
  // kind is data: the game reads kind and app from credits.json and names no piece or kind in its code
  assert.match(game, /list\.music\.push\(\{ file: f\.file, kind: String\(f\.kind \|\| 'music'\), app: f\.app !== false \}\)/);
  const code = block('// ---- More music on the device (SPEC-069) ----', '// The tab is hidden or the app is in the background');
  assert.ok(!/morning-mood|carefree|'classical'|'playful'/.test(code.replace(/const MUSIC_TEXT = \{[\s\S]*?\};/, '')), 'no piece or kind written in the player code');
});

test('the first piece after the first tap is one the app carries: Morning Mood with Classical on, else Carefree', () => {
  assert.equal(R.musicFirst(pieces, ['classical', 'playful']).file, 'music/morning-mood.mp3');
  assert.equal(R.musicFirst(pieces, ['playful']).file, 'music/carefree.mp3');
  assert.equal(R.musicFirst(pieces, ['classical']).file, 'music/morning-mood.mp3');
});

test('kinds that play: those not turned off, and never none', () => {
  assert.deepEqual([...R.musicKindsOn(pieces, [])], ['classical', 'playful']);
  assert.deepEqual([...R.musicKindsOn(pieces, ['classical'])], ['playful']);
  assert.deepEqual([...R.musicKindsOn(pieces, ['classical', 'playful'])], ['classical'], 'the last kind stays on');
});

test('the next piece: kinds that are on, never twice in a row, only pieces on the device without downloading, one alone plays again', () => {
  const have = new Set(), all = ['classical', 'playful'];
  for (let i = 0; i < 200; i++) {
    const n = R.musicNext(pieces, { on: ['playful'], have, last: 'music/wallpaper.mp3', fetchOk: true, rnd: Math.random() });
    assert.equal(n.kind, 'playful'); assert.notEqual(n.file, 'music/wallpaper.mp3');
    const off = R.musicNext(pieces, { on: all, have, last: 'music/morning-mood.mp3', fetchOk: false, rnd: Math.random() });
    assert.equal(off.file, 'music/carefree.mp3', 'offline with nothing downloaded: the other carried piece');
  }
  assert.equal(R.musicNext(pieces, { on: ['classical'], have, last: 'music/morning-mood.mp3', fetchOk: false, rnd: 0.5 }).file, 'music/morning-mood.mp3', 'only one piece: it plays again');
  assert.equal(R.musicNext(pieces, { on: ['classical'], have: new Set(['music/gymnopedie-1.mp3']), last: 'music/morning-mood.mp3', fetchOk: false, rnd: 0.99 }).file, 'music/gymnopedie-1.mp3', 'a downloaded piece plays offline');
  assert.equal(R.musicNext([], { on: all, have, last: null, fetchOk: true, rnd: 0 }), null);
});

test('done when 2 (simulated): 25 minutes of play with both kinds on hear at least 5 pieces, none twice in a row', () => {
  let seed = 69;   // a fixed series of chances, so the test gives the same answer every run
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let run = 0; run < 50; run++) {
    const have = new Set(), heard = [];
    let t = 0, cur = R.musicFirst(pieces, ['classical', 'playful']), plan = null;
    while (t < 25 * 60) {
      heard.push(cur.file);
      plan = R.musicNext(pieces, { on: ['classical', 'playful'], have, last: cur.file, fetchOk: true, rnd: rnd() });
      if (!R.musicReady(plan, have)) have.add(plan.file);   // downloaded while this piece plays
      t += 175 + 4;
      cur = plan;
    }
    assert.ok(new Set(heard).size >= 5, 'pieces heard: ' + new Set(heard).size);
    for (let i = 1; i < heard.length; i++) assert.notEqual(heard[i], heard[i - 1]);
  }
});

test('the app leaves out the 13 pieces that download from the site (capacitor:sync:after, inside the one node -e step)', () => {
  // 0.6.275: the laptop builds in its own folder, which has www/ and package.json but not scripts/, so the step is self-contained
  const hook = JSON.parse(read('package.json')).scripts['capacitor:sync:after'];
  const code = hook.match(/^node -e "(.*)"$/s)[1];
  assert.ok(!/scripts\//.test(hook), 'the step needs nothing from scripts/');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-music-'));
  const pub = path.join(dir, 'android/app/src/main/assets/public/audio/music');
  fs.mkdirSync(pub, { recursive: true });
  fs.mkdirSync(path.join(dir, 'www/audio'), { recursive: true });
  fs.copyFileSync(path.join(root, 'www/audio/credits.json'), path.join(dir, 'www/audio/credits.json'));
  for (const p of pieces) fs.writeFileSync(path.join(dir, 'android/app/src/main/assets/public/audio', ...p.file.split('/')), 'x');
  const at = p => path.join(dir, p), log = [];
  const fakeFs = { ...fs, existsSync: p => fs.existsSync(at(p)), readFileSync: (p, e) => fs.readFileSync(at(p), e), rmSync: (p, o) => fs.rmSync(at(p), o), cpSync: () => {}, writeFileSync: () => {} };
  new Function('require', 'process', 'console', code)(m => (m === 'fs' ? fakeFs : null), process, { log: l => log.push(l) });
  assert.deepEqual(fs.readdirSync(pub).sort(), ['carefree.mp3', 'morning-mood.mp3']);
  assert.ok(log.includes('Music in the app: 13 pieces left out (they download while music plays, SPEC-069)'), log.join(' | '));
  fs.rmSync(dir, { recursive: true });
  assert.equal(siteOnlyMusic(rows).length, 13);
});

test('downloads: from our own site only, one piece ahead, kept on the device, never when Download more music is off', () => {
  assert.match(game, /const MUSIC_SITE = 'https:\/\/dreneric\.com\/audio\/';/);
  assert.match(game, /fetch\(\(musicInApp\(\) \? MUSIC_SITE : AUDIO_BASE\) \+ p\.file/);
  assert.match(game, /const musicCanFetch = \(\) => musicDl && navigator\.onLine !== false/);
  assert.match(game, /if \(!p \|\| p\.app \|\| musicGetting \|\| musicHave\.has\(p\.file\) \|\| !musicCanFetch\(\)\) return;/, 'one download at a time, never twice');
  assert.match(game, /await c\.put\(MUSIC_SITE \+ p\.file, r\)/);
  assert.match(game, /fetchOk: false, rnd: Math\.random\(\) \}\);   \/\/ no waiting/, 'a piece starts from what is already on the device');
  assert.match(game, /caches\.delete\(MUSIC_CACHE\)/, 'Delete my data removes the downloaded music');
  // the app downloads from dreneric.com: the site lets it read the music files
  const h = JSON.parse(read('vercel.json')).headers;
  assert.deepEqual(h.find(x => x.source === '/audio/music/(.*)'), { source: '/audio/music/(.*)', headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }] });
  assert.ok(!h.some(x => x.source.startsWith('/audio') && x.source !== '/audio/music/(.*)'), 'no other audio headers');
});

test('part B: the Music part in For grown-ups, kept on this device, the last kind stays on', () => {
  assert.match(game, /<div id="musicCtl" style=/);
  const at = id => game.indexOf(`'<div id="${id}" style=`);
  assert.ok(at('musicCtl') > at('calmCtl') && at('musicCtl') < at('pShows'), 'in What the game shows, under Calm motion');
  assert.match(game, /lastOn: 'At least one kind of music stays on\. To turn music off, use the Music slider in Settings\.'/);
  assert.match(game, /localStorage\.setItem\('kidsgame\.music'/);
  assert.match(game, /langTable\('music', MUSIC_TEXT\);/);
  const row = JSON.parse(read('www/data/portal.json')).rows.find(r => r.id === 'music');
  assert.deepEqual([row.part, row.group, row.where], ['limits', 'shows', ['game']]);
  const save = game.slice(game.indexOf('function saveGame() {'), game.indexOf('\n}\n', game.indexOf('function saveGame() {')));
  assert.ok(save.length > 100 && !/musicOff|musicDl|kidsgame\.music/.test(save), 'not in the saved game');
});

test('records, guide, help and release note', () => {
  const ev = read('docs/EVENTS.md');
  for (const k of ['parent_music', 'music_downloaded']) { assert.ok(ev.includes('| `' + k + '` |'), k); assert.match(game, new RegExp(`logEvent\\('${k}'`)); }
  assert.ok(read('www/how-to-play.html').includes('playful game music by Kevin MacLeod. New pieces download while you play.'));
  assert.ok(read('www/how-to-play.html').includes('<tr><td>Music</td><td>Choose Classical, Playful or both'));
  assert.ok(JSON.parse(read('www/data/help.json')).articles.some(a => a.id === 'music'));
  assert.ok(game.includes("'More music! Eight classical pieces and six playful tunes now take turns while you play. Grown-ups can choose which kinds play.'"));
});
