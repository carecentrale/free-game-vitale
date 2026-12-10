// 0.6.126 (SPEC-059, The opening story, version 3): the welcome card, the 4-card story, the hero maker's lines, the
// arrival cards, Read to me, the one-time offer and the replays, the owner's switch and the record opening_story.
// The rules are run straight from the game file (the marked block "Story cards"); what the screen looks like on a device
// is for the owner to check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build');
const between = (a, b) => { const i = game.indexOf(a); assert.ok(i >= 0, 'missing: ' + a); const j = game.indexOf(b, i); assert.ok(j > i, 'missing: ' + b); return game.slice(i, j); };
const block = between('// ---- Story cards (0.6.126, SPEC-059) ----', '// ---- Story cards on screen ----');
const screen = between('// ---- Story cards on screen ----', '// ---- end of story cards ----');
const S = vm.runInContext(block + '; ({ STORY_TEXT, STORIES, storyText, storyPic, storyCardHtml, storyStep, storyShows, storyCardNo, storySpoken, STORY_NEXT_MS })', vm.createContext({ txt, Math }));
const plain = o => JSON.parse(JSON.stringify(o));
const words = t => t.trim().split(/\s+/).length;

test('the words are the spec\'s final lines, each under 15 words, kept by text id', () => {
  const T = S.STORY_TEXT;
  assert.equal(T['welcome.title'], 'Welcome to Drenerics!');
  assert.equal(T['welcome.sub'], 'Your world of learning and solving');
  assert.equal(T['welcome.line'], 'Solve puzzles, learn new things, win gems and grow stronger!');
  assert.equal(T['story.1'], 'Long ago, there was only the Hush. Grey blocks, floating in the quiet.');
  assert.equal(T['story.2'], 'Every note set a block in place. Hills, seas, forests and snow!');
  assert.equal(T['story.3'], 'Maths, words and puzzles are notes too. Solve them and earn gems!');
  assert.equal(T['story.4'], 'Old Hum is singing a brand-new land, just for you. Who will you be?');
  assert.equal(T['arrive.1'], 'The song hums... and you are here! A new land, a new morning.');
  assert.equal(T['arrive.1.friend'], "The song hums... and you are here! Your friend's land, a new morning.");
  assert.equal(T['arrive.2'], 'A small grey elephant waits by the tower. He hears roads through his feet.');
  assert.equal(T['arrive.3'], 'Vital: "There you are! Let\'s learn, solve and earn your first gem together."');
  assert.equal(T['hero.welcome'], 'Every voice is welcome.');
  assert.equal(T['hero.human'], 'Humans walk the roads, trade fair, and ask a hundred questions.');
  assert.equal(T['hero.elf'], 'Elves are patient listeners. They hear the song in leaves and rivers.');
  assert.equal(T['hero.dwarf'], 'Dwarves build strong and true. They hear the song in stone and gems.');
  assert.equal(T['hero.wizard'], 'Wizards learn to hum notes of the song. Magic starts by listening.');
  assert.equal(T['hero.warrior'], 'Warriors keep travellers safe and send lost monsters home.');
  assert.equal(T['hero.rogue'], 'Rogues are finders. They go off the road to find hidden things.');
  assert.equal(T['hero.explorer'], 'Explorers love maps. They walk past the edge to see what is there.');   // 0.6.161 (SPEC-078): the builder's lines, for the Lore Keeper to check
  assert.equal(T['hero.ranger'], 'Rangers know the wild places. They read tracks in mud and snow.');
  assert.equal(T['hero.powers'], 'Every hero can learn every power, whichever you pick.');
  assert.equal(T['hero.ready'], 'Ready? Listen... the song is starting!');
  assert.equal(T['offer.line'], 'New: the story of Drenerics. Want to hear it?');
  for (const [id, t] of Object.entries(T)) {
    assert.ok(words(t) < 15, id + ' has ' + words(t) + ' words');
    assert.doesNotMatch(t, /\b(buy|pay|price|scary|bad|evil|your name|how old|play longer)\b/i, id + ': nothing about buying, about the child, or scary monsters');
  }
});

test('one story card player: a story is only a list; the welcome, the mini story and the arrival all use it', () => {
  const { opening, arrival } = plain(S.STORIES);
  assert.deepEqual(opening.map(c => c.id), ['welcome.line', 'story.1', 'story.2', 'story.3', 'story.4']);
  assert.deepEqual(opening.map(c => c.pic), ['welcome', 'hush', 'song', 'notes', 'map']);
  assert.equal(opening[0].btn, 'Hear the story'); assert.equal(opening[0].skip, 'Skip the story');
  assert.equal(opening[4].btn, 'Make my hero');
  assert.deepEqual(arrival.map(c => c.id), ['arrive.1', 'arrive.2', 'arrive.3']);
  assert.deepEqual(arrival.map(c => c.pic), [undefined, 'vital', 'vital'], 'card 1 shows the real world behind it');
  assert.equal(arrival[2].btn, "Let's go!");
  for (const c of [...opening, ...arrival]) for (const id of [c.id, c.title, c.sub].filter(Boolean)) assert.ok(S.storyText(id), id + ' has words');
  assert.match(screen, /playStory\(STORIES\.opening,/); assert.match(screen, /playStory\(STORIES\.arrival,/);
  assert.equal(game.split('function playStory(').length, 2, 'one player');
});

test('pictures are drawn by the game: no picture, sound or font files', () => {
  for (const key of ['welcome', 'hush', 'song', 'notes', 'map', 'vital']) {
    const s = S.storyPic(key);
    assert.match(s, /^<svg viewBox="0 0 320 180" role="img"/, key);
    assert.ok(!/<image|href=|url\((?!#)|@font-face|src=/.test(s), key + ': no outside files');
    assert.ok(s.length > 400, key + ' is a real drawing');
  }
  assert.equal(S.storyPic('nothing'), '');
  assert.ok(!/new Audio|\.mp3|\.ogg|\.png|\.jpg|\.woff/.test(block + screen), 'the story adds no files');
});

test('nothing moves on by itself: a card changes only on a tap, Next is ready after half a second, Skip always works', () => {
  const cards = S.STORIES.opening;
  assert.equal(S.STORY_NEXT_MS, 500);
  assert.deepEqual(plain(S.storyStep(cards, 1, 'next', 100)), { i: 1 }, 'a double tap does not skip a card');
  assert.deepEqual(plain(S.storyStep(cards, 1, 'next', 600)), { i: 2 });
  assert.deepEqual(plain(S.storyStep(cards, 4, 'next', 600)), { end: 'finished', i: 4 });
  assert.deepEqual(plain(S.storyStep(cards, 4, 'next', 100)), { i: 4 });
  for (let i = 0; i < 5; i++) assert.deepEqual(plain(S.storyStep(cards, i, 'skip', 0)), { end: 'skipped', i }, 'Skip is always there');
  assert.deepEqual(plain(S.storyStep(cards, 2, 'read', 0)), { read: true, i: 2 }, 'Read to me never changes the card');
  assert.ok(!/setTimeout|setInterval|requestAnimationFrame|autoplay/.test(block + screen), 'no timers in the story code');
  assert.deepEqual([0, 1, 2, 3, 4].map(i => S.storyCardNo(cards, i)), [0, 1, 2, 3, 4], 'the welcome card is card 0 in the records');
  assert.deepEqual([0, 1, 2].map(i => S.storyCardNo(S.STORIES.arrival, i)), [1, 2, 3]);
});

test('what a card shows: welcome, Next, 4 dots, Skip, Read to me only on a device with a voice', () => {
  const { opening, arrival } = S.STORIES;
  const w = S.storyCardHtml(opening, 0, { voice: true });
  assert.match(w, /<h2>Welcome to Drenerics!<\/h2><div class="ssub">Your world of learning and solving<\/div>/);
  assert.match(w, /data-snext="1">Hear the story<\/button>/); assert.match(w, /class="sskip under" data-sskip="1">Skip the story<\/button>/);
  assert.ok(!w.includes('sdots'), 'no dots on the welcome card');
  const c2 = S.storyCardHtml(opening, 2, { voice: true });
  assert.match(c2, /<div class="sline" data-text="story\.2">Every note set a block in place\. Hills, seas, forests and snow!<\/div>/);
  assert.equal((c2.match(/<i/g) || []).length, 4, '4 dots'); assert.match(c2, /aria-label="Card 2 of 4"/);
  assert.match(c2, /<button class="sskip" data-sskip="1">Skip<\/button>/); assert.match(c2, /data-snext="1">Next<\/button>/);
  assert.match(c2, /class="sread" data-sread="1">[^<]*Read to me<\/button><button class="snext"/, 'Read to me at the bottom left, before Next');
  assert.ok(!S.storyCardHtml(opening, 2, { voice: false }).includes('sread'), 'no voice on the device: no button');
  assert.match(S.storyCardHtml(opening, 4, {}), />Make my hero<\/button>/);
  assert.match(S.storyCardHtml(opening, 4, { end: 'Done' }), />Done<\/button>/, 'a replay ends back where it started');
  assert.match(S.storyCardHtml(arrival, 0, {}), /A new land, a new morning\./);
  assert.match(S.storyCardHtml(arrival, 0, { swap: { 'arrive.1': 'arrive.1.friend' } }), /Your friend&#?[a-z0-9]*;?s land|Your friend's land/);
  assert.match(S.storyCardHtml(arrival, 2, {}), />Let's go!<\/button>/);
  assert.equal(S.storySpoken(opening[1]), S.STORY_TEXT['story.1'], 'only the card\'s line is spoken');
  assert.equal(S.storySpoken(opening[0]), 'Welcome to Drenerics!. Your world of learning and solving. Solve puzzles, learn new things, win gems and grow stronger!');
});

test('when it shows: once per device, the one-time offer, replays, and the owner\'s switch', () => {
  const sh = S.storyShows, f = (o = {}) => ({ on: true, seen: false, offered: false, arrived: false, saves: 0, ...o });
  assert.equal(sh.opening(f()), true, 'first new game on a device with no saved games');
  assert.equal(sh.opening(f({ seen: true })), false, 'only once');
  assert.equal(sh.opening(f({ saves: 2 })), false, 'a device with saved games gets the offer instead');
  assert.equal(sh.offer(f({ saves: 2 })), true); assert.equal(sh.offer(f({ saves: 2, offered: true })), false, 'either answer hides it for good');
  assert.equal(sh.offer(f({ saves: 2, seen: true })), false); assert.equal(sh.offer(f()), false);
  assert.equal(sh.arrival(f({ seen: true })), true, 'the arrival shows even if the story was skipped'); assert.equal(sh.arrival(f({ arrived: true })), false);
  assert.equal(sh.replay(f({ seen: true, offered: true, arrived: true })), true, 'anyone can replay any time');
  for (const k of ['opening', 'offer', 'arrival', 'replay']) assert.equal(sh[k](f({ on: false, saves: k === 'offer' ? 1 : 0 })), false, k + ': nothing with the owner\'s switch off');
  // closing the game in the middle: the story is marked seen only when it ends; the arrival is marked when it starts
  assert.match(screen, /const how = await playStory\(STORIES\.opening, [^\n]+\n  storyMark\(STORY_SEEN_KEY\);/);
  assert.match(screen, /storyMark\(STORY_ARRIVED_KEY\);[^\n]*\n  await playStory\(STORIES\.arrival,/);
  assert.match(screen, /try \{ return localStorage\.getItem\(k\) === '1'; \}/, 'yes/no marks kept on this device only');
});

test('wired into the game: start, hero maker lines, arrival with Vital beside the hero, start menu, Settings', () => {
  assert.match(game, /else beginNewGame\(\);/); assert.match(game, /else \{ hideSlotMenu\(\); beginNewGame\(\); \}/);
  assert.match(screen, /if \(storyShows\.opening\(storyFacts\(\)\)\) await storyOpening\(false\);\n  openWizard\(\);/);
  const maker = between('function heroMakerHtml(', 'function heroNameHtml(');
  assert.match(maker, /storyText\('hero\.welcome'\)/); assert.match(maker, /storyText\('hero\.' \+ \(h\.last === 'race' \? h\.race : h\.cls\)\)/); assert.match(maker, /storyText\('hero\.powers'\)/);
  assert.match(game, /P\.h\.last = 'cls';/, 'the class line shows when the hero maker opens');
  assert.match(game, /id="wizReady">' \+ esc\(storyText\('hero\.ready'\)\)/);
  assert.match(game, /await storyArrival\(wiz\.mode === 'join' && !!worldId\);/);
  assert.match(screen, /tutRun\.arrived = true;/, 'the first adventure starts where the arrival cards end (0.6.129, SPEC-041)');
  assert.match(game, /d = beside && tries < 20 \? 2\.5 \+ Math\.random\(\)/);
  assert.match(screen, /paused = true;/); assert.match(screen, /paused = was;/, 'the world is paused while a card is open');
  assert.match(game, /id="slotStory" data-story="1"[^>]*>\$\{txt\('The story of Drenerics'\)\}<\/button>/);
  assert.match(game, /data-offer="no">\$\{txt\('Not now'\)\}<\/button><button class="play" data-offer="yes">\$\{txt\('Yes'\)\}<\/button>/);
  assert.match(game, /storyMark\(STORY_OFFER_KEY\);\n    logEvent\('opening_story', o\.dataset\.offer === 'yes' \? 'offer yes' : 'offer not now'\);/);
  assert.match(game, /<button id="meStoryBtn">\$\{txt\('Hear the story again'\)\}<\/button>/); assert.match(game, /closest\('#meStoryBtn'\)\) storyOpening\(true\);/);
  // warm look at full size: the card uses the warm panel colours and is not shrunk
  const css = between('/* Story cards (0.6.126, SPEC-059)', '.hlooks{');
  assert.match(css, /#story \.sbox\{[^}]*background:var\(--wp\);color:var\(--wt\);border:5px solid var\(--wb\);border-radius:22px/);
  assert.ok(!/zoom/.test(css), 'full size, like the start wizard');
  assert.match(css, /#story \.spic\{flex:0 1 auto;min-height:0/, 'the picture shrinks first on a small screen');
  assert.match(css, /#story \.sline\{flex:none/); assert.match(css, /#story\.world\{background:rgba\(10,12,25,\.35\)\}/);
});

test('Read to me: the device\'s own voice, only on a tap; stopped by the next card', () => {
  assert.match(screen, /window\.speechSynthesis\.getVoices\(\)\.length > 0/, 'hidden on a device with no voice');
  assert.match(screen, /u\.rate = 0\.8;/, 'slowly');
  assert.match(screen, /function storyRender\(\) \{\n  const S = storyNow;\n  if \(!S\) return;\n  storyHush\(\);/, 'moving to the next card stops the voice');
  assert.equal(screen.split('storyRead(').length, 3, 'spoken in one place only: the tap on Read to me');
  assert.ok(!/fetch\(|sb\.|XMLHttpRequest/.test(screen), 'the game sends nothing for it');
  assert.match(read('www/privacy.html'), /<strong>Read to me\.<\/strong>[^<]*On a story card[\s\S]*?On some devices the voice is made online by the device's maker/);
});

test('the owner\'s switch Opening story: on to start, with the other owner settings, logged with who, when and undo', () => {
  assert.match(game, /\['story_on', 'story', 1, 0, 1\]/); assert.match(game, /STORY_ON = v\.story_on !== 0;/);
  assert.match(admin, /\['story_on', 'story', 1, 0, 1, false, 'Opening story on \(1\) or off \(0\)/); assert.match(admin, /\['story', 'Opening story', \[\]\]/);
  assert.match(read('docs/migrations/0025_market_prices.sql'), /create trigger market_settings_log_trigger/, 'every change to that table is logged by the database');
  assert.match(game, /await ownerFirst;/, 'a new game waits for the switch before the welcome');
});

test('the record opening_story: a count with its outcome only, listed in docs/EVENTS.md', () => {
  const kinds = [...(block + screen + game.slice(game.indexOf('// ---- Saved games menu'))).matchAll(/logEvent\('opening_story', ([^\n]+?)\);/g)].map(m => m[1]);
  assert.equal(kinds.length, 4, kinds.join(' | '));
  assert.ok(kinds.every(k => !/playerName|profile|wiz\./.test(k)), 'never a name or anything about the child');
  const ev = read('docs/EVENTS.md');
  assert.match(ev, /\| `opening_story` \|/);
  for (const w of ['finished', 'skipped at card N', 'replayed', 'offer yes', 'offer not now', 'read to me']) assert.ok(ev.includes('`' + w + '`'), w);
  assert.match(screen, /if \(!o\.replay\) logEvent\('opening_story',/, 'a replay records only that it was replayed');
});

test('the guide and the release notes show it', () => {
  const guide = read('www/how-to-play.html');
  assert.match(guide, /the game welcomes you to Drenerics, your world of learning and solving, and tells a short story: four cards/);
  assert.match(guide, /Tap <em>Read to me<\/em> on a card to hear it read aloud\./);
  assert.match(guide, /<em>The story of Drenerics<\/em> on the start menu, or <em>Hear the story again<\/em> in Settings/);
  assert.match(game, /'New games start with a welcome to your world of learning and solving, and a short story, and Vital is waiting when you arrive\.'/);
  assert.match(read('www/release-notes.html'), /New games start with a welcome to your world of learning and solving/);
});
