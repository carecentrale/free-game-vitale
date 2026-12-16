// Takes the What is new page's pictures (SPEC-161 part C): one picture for every big version since 1 November 2026, each
// showing the new thing with the 3D hero in view where the new thing is in the world. A tool for releases, not part of the site.
//   CHROME_PATH=/usr/bin/google-chrome node scripts/whats-new-shots.mjs                     every missing picture, into www/
//   CHROME_PATH=/usr/bin/google-chrome node scripts/whats-new-shots.mjs --all               every picture again
//   CHROME_PATH=/usr/bin/google-chrome node scripts/whats-new-shots.mjs 0.6.356 0.6.349     only those versions (or scenes)
//   ... --out DIR     write somewhere else first, to look before replacing
// Which versions, scenes and words: WN_PICTURES in scripts/shots-list.mjs (the file name comes from wnPicFile). Each picture
// is 1280 x 720 WebP, at most WN_KB (and 80 KB) so all of them stay under 4 MB together (scripts/tests/whats-new.test.mjs).
// The game opens the same way as for the home page and store pictures (scripts/shots-game.mjs): the made-up test game
// (Kestrel, made-up numbers, no world code), never a real child's game. A new big version: add a row and a scene, run this.
import fs from 'node:fs';
import path from 'node:path';
import { WN_PICTURES, wnPicFile } from './shots-list.mjs';
import { root, serve, launch, openGame, settle, tidy, findCastles, openCastle, standNear, zoomOut, webp, vitalBeside, clearSky, frontView, testGame, PIN, VITAL_WITH, VITAL_ON } from './shots-game.mjs';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const OUT = outAt >= 0 ? path.resolve(args[outAt + 1]) : path.join(root, 'www');
const all = args.includes('--all') || outAt >= 0;
const asked = args.filter((a, i) => a !== '--out' && a !== '--all' && i !== outAt + 1);
const rows = WN_PICTURES.filter(r => asked.length ? asked.includes(r.v) || asked.includes(r.scene) : all || !fs.existsSync(path.join(OUT, wnPicFile(r.v))));
export const WN_KB = Math.min(80, Math.floor(4096 * 0.94 / Math.max(1, WN_PICTURES.length)));   // the 4 MB of the spec, with room
const tmp = fs.mkdirSync('/tmp/wn-shots', { recursive: true }) || '/tmp/wn-shots';
const DESK = { viewport: { width: 1280, height: 720 } };

// The shared clock of the sky (SPEC-156): a 20-minute day; midday, the Lantern Feast (sunset) and the middle of the night
const DAY0 = Math.floor(Date.UTC(2026, 5, 1) / 1200000) * 1200000;
const at = (page, ms) => page.evaluate(ms => window.gameTest.dayNight.at(ms), ms);
const NIGHT = DAY0 + 960000, SUNSET = DAY0 + 612000;
const g = (page, fn, arg) => page.evaluate(fn, arg);
const wait = (page, ms = 1500) => page.waitForTimeout(ms);
// The hero turned toward the camera, the castle behind (the store's first picture)
async function heroCastle(page, S, { d = 26, h = 2.4, ang = 0.45, cam = 4.6, sh = 1.2, up = 2.4 } = {}) {
  const K = openCastle(S.castles, S.C);
  await standNear(page, K, d, 0, 0.2);
  await g(page, K => { const G = window.gameTest; G.faceTo(G.pos[0] + (G.pos[0] - K.x), G.pos[2] + (G.pos[2] - K.z)); }, K);
  await frontView(page, { ang, d: cam, h, sh, up });
  await settle(page, 4);
}
// A card opened in a castle courtyard (the vendors: blacksmith, tailor, dyer, alchemist, boatmaker)
async function vendor(page, S, job) {
  await standNear(page, S.C, 14);
  await g(page, job => { const G = window.gameTest; G.missions.open(G.missions.vendor(job)); }, job);
  await wait(page);
}
// A quiz friend beside the hero, then a question card
async function quiz(page, S, kind, level) {
  await standNear(page, S.C, 70);
  await g(page, () => window.gameTest.callFriend('add'));
  await settle(page, 90);
  await g(page, ([kind, level]) => { const G = window.gameTest; if (level) G.setQuizLevels({ band: 0, math: { use: level, best: level }, words: { use: level, best: level, fast: false } }); G.askKind(kind); G.openQuiz(); }, [kind, level]);
  await wait(page);
}
// French on, with the game's own word lists (fetched from this local copy of the site)
const frenchOn = page => g(page, async () => { const F = window.gameTest.french, files = {}; for (const [k, f] of [['words', 'words'], ['sentences', 'sentences'], ['readings', 'readings'], ['names', 'world-names']]) files[k] = await (await fetch('/quiz/fr/' + f + '-fr.tsv')).text(); F.offer(true); F.lists(files); F.subjects({ maths: true, words_en: true, fr: true, speak: false }); });
// Inside the castle nearest to the harbour castle: the courtyard's middle, on the ground
const inCastle = (page, S) => g(page, C => { const G = window.gameTest, c = G.worldMap.castlesNear(900).filter(k => k.kind !== 'tower').sort((a, b) => Math.hypot(a.x - C.x, a.z - C.z) - Math.hypot(b.x - C.x, b.z - C.z))[0]; G.setPos(c.x + 0.5, 95, c.z + 4.5); for (let k = 0; k < 6; k++) G.stepFrames(Array(20).fill(0.05)); let y = 95; while (y > 1 && !G.isSolid(G.blockAt(Math.floor(c.x), y - 1, Math.floor(c.z + 4)))) y--; G.setPos(c.x + 0.5, y + 0.01, c.z + 4.5); G.clearEnemies(); G.stepFrames(Array(40).fill(0.05)); G.castleDetail.tick(0.05, 40); return c; }, S.C);
// The camera behind and above the hero, looking past the hero at a thing (a dragon, birds, a monster)
const lookAt = (page, t, back = 6, up = 2.5) => g(page, ([t, back, up]) => { const G = window.gameTest, [x, y, z] = G.pos, dx = t.x - x, dz = t.z - z, l = Math.hypot(dx, dz) || 1; G.faceTo(t.x, t.z); G.holdCamera([x - dx / l * back + dz / l * 1.5, y + up, z - dz / l * back - dx / l * 1.5], [t.x, t.y, t.z]); G.stepFrames(Array(4).fill(0.05)); }, [t, back, up]);
const clickText = (page, text) => g(page, text => { const b = [...document.querySelectorAll('button, [role=button], .tab, a')].find(e => e.offsetParent && e.textContent.trim().replace(/^[^A-Za-z]+/, '').startsWith(text)); if (b) b.click(); return !!b; }, text);
// The camera from above and behind the hero, for big things in the world
const wide = (page, o = {}) => frontView(page, { ang: Math.PI * 0.85, d: 11, h: 6, sh: 0, up: 1.5, turn: false, ...o });
// Aboard airship j, on the top deck near its middle
async function aboard(page, S, j = 0) {
  await standNear(page, S.C, 30);
  await g(page, j => { const G = window.gameTest; G.sky.hold(false); for (let k = 0; k < 40 && !G.sky.ship(j); k++) G.sky.step(5); const s = G.sky.ship(j); if (s) G.sky.toShip(j, [0, 2 + (s.s.deck || 0), s.L * 0.1]); G.sky.step(30); }, j);
  await settle(page, 30);
}

const SCENES = {
  // SPEC-173: a tree on fire beside the hero, the fire jumping to a touching tree, the grass scorched round it (midday)
  fire: async (page, S) => {
    await at(page, DAY0 + 360000);
    await standNear(page, S.C, 70);
    const t = await g(page, () => { const G = window.gameTest, F = G.fire, [x, , z] = G.pos;
      for (let r = 60; r < 600; r += 20) for (let k = 0; k < 12; k++) { const cx = Math.floor(x + Math.cos(k / 12 * 6.283) * r), cz = Math.floor(z + Math.sin(k / 12 * 6.283) * r);
        const list = F.trees(cx, cz, 12).filter(t => !F.noStart(t.x, t.z) && t.h >= 6); if (list.length >= 3) return list[0]; }
      return null; });
    if (!t) throw new Error('no forest for the fire picture');
    await g(page, t => { const G = window.gameTest; G.setPos(t.x + 6.5, 95, t.z + 4.5); }, t);
    await settle(page, 90);
    await g(page, t => { const G = window.gameTest, [x, , z] = G.pos; let y = 95; while (y > 1 && !G.isSolid(G.blockAt(Math.floor(x), y - 1, Math.floor(z)))) y--; G.setPos(x, y + 0.01, z); G.clearEnemies(); G.fire.light(t.x, t.z, 'hero'); G.fire.tick(0.1, 24); }, t);
    await lookAt(page, { x: t.x + 0.5, y: t.gy + 1 + t.h * 0.6, z: t.z + 0.5 }, 8, 7);
    await settle(page, 8);
  },
  roads: async (page, S) => { await g(page, () => { const G = window.gameTest, r = G.roadSample(0); G.setPos(r.x + 0.5, 95, r.z + 0.5); }); await settle(page, 120); await g(page, () => { const G = window.gameTest, [x, , z] = G.pos; let y = 95; while (y > 1 && !G.isSolid(G.blockAt(Math.floor(x), y - 1, Math.floor(z)))) y--; G.setPos(x, y + 0.01, z); G.clearEnemies(); }); await settle(page, 30); await wide(page, { d: 9, h: 4.5 }); },
  lock: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 60, 0.4, 0); await page.waitForFunction(() => { const t = window.gameTest; t.stepFrames([0.05]); return t.enemies.length >= 1 || (t.spawnKind('goblin'), false); }, null, { timeout: 60000 }); const e = await g(page, () => { const G = window.gameTest; G.stepFrames(Array(20).fill(0.05)); G.lock.press('keys'); G.lock.face(true); for (let k = 0; k < 10; k++) G.lock.tick(0.1); const [x, , z] = G.pos, en = G.enemies.slice().sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0], d = Math.hypot(en.x - x, en.z - z) || 1; if (d > 7) { G.setPos(en.x - (en.x - x) / d * 6, en.y + 0.5, en.z - (en.z - z) / d * 6); G.stepFrames(Array(5).fill(0.05)); G.lock.press('keys'); G.lock.face(true); for (let k = 0; k < 10; k++) G.lock.tick(0.1); } return { x: en.x, y: en.y + 0.8, z: en.z, locked: !!G.lock.target }; }); console.log('  lock:', e.locked); await lookAt(page, e, 5, 2.4); },
  heroCastle: async (page, S) => heroCastle(page, S),
  heroSize: async (page, S) => heroCastle(page, S, { d: 12, cam: 5.5, h: 2.2, up: 1.6, sh: 1.6 }),
  nightCreatures: async (page, S) => { await at(page, NIGHT); await standNear(page, openCastle(S.castles, S.C), 50, 0.6, 0); await g(page, () => { const N = window.gameTest.night; N.force(N.kinds()[0]); for (let k = 0; k < 40; k++) N.tick(0.1); }); await frontView(page, { ang: 0.6, d: 5, h: 2.2, sh: 1.2 }); },
  skyCard: async (page, S) => { await at(page, NIGHT); await standNear(page, openCastle(S.castles, S.C), 50); await g(page, () => { const B = window.gameTest.skyBook, c = B.cands(); if (c.length) B.open(c[0].id); }); await wait(page, 2500); },
  sterrow: async (page, S) => { await at(page, NIGHT); await aboard(page, S); await g(page, () => window.gameTest.sterrow.open()); await wait(page); },
  skyUp: async (page, S) => { await at(page, NIGHT); await standNear(page, openCastle(S.castles, S.C), 40, 1.2, 0); await frontView(page, { ang: Math.PI, d: 4, h: 1.2, up: 9, turn: false }); },
  skyFar: async (page, S) => { await at(page, NIGHT); await standNear(page, openCastle(S.castles, S.C), 40, 2.4, 0); await frontView(page, { ang: Math.PI, d: 3.5, h: 1.6, up: 6, turn: false }); },
  sunset: async (page, S) => { await at(page, SUNSET); await heroCastle(page, S, { d: 34 }); },
  moonJar: async (page, S) => { await at(page, NIGHT); await heroCastle(page, S, { d: 18, cam: 4.2 }); },
  moonFlowers: async (page, S) => { await at(page, NIGHT); await standNear(page, openCastle(S.castles, S.C), 40); await g(page, () => { const G = window.gameTest, f = G.mf.gather()[0]; if (f) { G.setPos(f.x + 2.5, f.y + 1, f.z + 0.5); G.faceTo(f.x, f.z); G.stepFrames(Array(30).fill(0.05)); } }); await frontView(page, { ang: 0.9, d: 4.5, h: 2, sh: -1 }); },
  scope: async (page, S) => { await aboard(page, S); await g(page, () => window.gameTest.things.scope(0)); await wait(page); },
  wanderers: async (page, S) => { await standNear(page, S.C, 40); await g(page, () => { const W = window.gameTest.wanderers; W.near(); window.gameTest.stepFrames(Array(60).fill(0.05)); }); await settle(page, 40); await g(page, () => { const G = window.gameTest, v = G.wanderers.drawn()[0]; if (v) { G.setPos(v.x + 2.5, G.pos[1], v.z + 1.5); G.faceTo(v.x, v.z); } G.stepFrames(Array(10).fill(0.05)); }); await frontView(page, { ang: 2.4, d: 5, h: 2.2, sh: -1.4, turn: false }); },
  wanderersNight: async (page, S) => { await at(page, NIGHT); await SCENES.wanderers(page, S); },
  wanCard: async (page, S) => { await SCENES.wanderers(page, S); await g(page, () => { const G = window.gameTest, v = G.wanderers.drawn()[0]; if (v) G.companions.open(v.n); }); await wait(page); },
  crew: async (page, S) => { await aboard(page, S); await frontView(page, { ang: 0.4, d: 5, h: 2.4, sh: 1.2 }); },
  harbour: async (page, S) => { await standNear(page, S.C, 30); await g(page, () => window.gameTest.sky.harbour(0)); await wait(page); },
  controller: async (page, S) => { await standNear(page, S.C, 60); await g(page, () => { const G = window.gameTest; G.ctl.pad(true); G.ctl.poll(); document.getElementById('settingsBtn').click(); }); await wait(page, 600); await g(page, () => { document.getElementById('settingsCtl').click(); const t = document.querySelector('[data-ctltab="pad"]'); if (t) t.click(); }); await wait(page); },
  run: async (page, S) => { await SCENES.roads(page, S); await g(page, () => { const G = window.gameTest; G.run.quick(true); G.sky.walk(0, 1, 25); }); await frontView(page, { ang: 0.5, d: 5, h: 2, turn: false }); await g(page, () => window.gameTest.holdFrames(true)); },
  // the study desk itself opens only for a game linked to a grown-up who turned tutoring on (a server answer): Mirelo's card
  mireloCard: async (page, S) => { await standNear(page, S.C, 60); await g(page, () => { const G = window.gameTest; G.mirelo.call(); G.stepFrames(Array(80).fill(0.05)); G.mirelo.open(); }); await wait(page); },
  teach: async (page, S) => { await standNear(page, S.C, 60); await g(page, () => { const G = window.gameTest; G.mirelo.call(); G.stepFrames(Array(80).fill(0.05)); G.teach.open(); }); await wait(page); },
  teachMaths: async (page, S) => { await SCENES.teach(page, S); await clickText(page, "Let's talk maths"); await wait(page, 2500); },
  mirelo: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 60, 0.6, 0); await g(page, () => { const G = window.gameTest; G.mirelo.call(); }); await settle(page, 160); await frontView(page, { ang: 0.5, d: 6, h: 2.4, sh: 1.5 }); },
  waymarks: async (page, S) => { await standNear(page, S.C, 50); await g(page, () => window.gameTest.waymarks.open && window.gameTest.waymarks.open()); await wait(page); },
  frenchQuiz: async (page, S) => { await standNear(page, S.C, 70); await frenchOn(page); await g(page, () => window.gameTest.callFriend('owl')); await settle(page, 90); await g(page, () => { const G = window.gameTest; G.french.ask(2, 5, { voice: false }); G.openQuiz(); }); await wait(page); },
  waystone: async (page, S) => { await g(page, () => { const G = window.gameTest, c = G.worldMap.castlesNear(1800).filter(c => c.kind !== 'tower').sort((a, b) => Math.hypot(a.x - 200000, a.z - 200000) - Math.hypot(b.x - 200000, b.z - 200000))[0]; G.teleport(c.x, 90, c.z + 60); G.stepFrames(Array(60).fill(0.05)); G.travel.update(); const w = G.travel.near().find(q => q.id === c.id); if (w) { G.teleport(w.x + 4, w.y + 0.01, w.z + 3); G.faceTo(w.x, w.z); G.travel.update(); } G.clearEnemies(); G.stepFrames(Array(30).fill(0.05)); }); await settle(page, 30); await frontView(page, { ang: 2.6, d: 6.5, h: 2.6, sh: -1.6, up: 1.2, turn: false }); },
  colours: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 60, 0.6, 0); await g(page, () => { const G = window.gameTest; G.looks.load({ dyes: ['red', 'blue', 'yellow'], owned: ['cape_plain_0'], me: { skin: 2, hairC: 3, hairS: 'curly', wear: { shirt: 'red', pants: 'blue', shoes: 'yellow', cape: 'cape_plain_0' } } }); for (const [k, v] of [['shirt', 'red'], ['pants', 'blue'], ['shoes', 'yellow'], ['cape', 'cape_plain_0']]) G.looks.set(k, v); G.stepFrames(Array(30).fill(0.05)); }); await settle(page, 40); await frontView(page, { ang: 0.35, d: 3.8, h: 1.8, sh: 0.7, up: 1.1 }); },
  map: async (page, S) => { await standNear(page, S.C, 40); await g(page, () => { window.gameTest.toggleMap(true); window.gameTest.worldMap.reveal(); }); await settle(page, 10); },
  frenchNames: async (page, S) => { await frenchOn(page); await SCENES.birdFact(page, S); },
  subjects: async (page, S) => { await standNear(page, S.C, 70); await g(page, async PIN => { const G = window.gameTest.gate; if (!document.getElementById('settingsGrown')) document.getElementById('settingsBtn').click(); document.getElementById('settingsGrown').click(); if (G.mode() === 'words') await G.type(G.words()); if (G.mode() === 'set') { await G.type(PIN); await G.type(PIN); } else { await G.type(PIN); if (G.mode() === 'words') await G.type(G.words()); } await new Promise(r => setTimeout(r, 300)); window.gameTest.portal.open('learning'); }, PIN); await wait(page); },
  quiz150: async (page, S) => quiz(page, S, 'mul', 150),
  quizWords: async (page, S) => quiz(page, S, 'spell', 60),
  quizMaths: async (page, S) => quiz(page, S, 'mul', 48),
  town: async (page, S) => { await g(page, () => { const G = window.gameTest; const c = G.worldMap.castlesNear(600)[0]; if (c) { G.setPos(c.x + 0.5, 95, c.z + 40.5); } }); await settle(page, 160); await g(page, () => { const G = window.gameTest, c = G.worldMap.castlesNear(600)[0], [x, , z] = G.pos; let y = 95; while (y > 1 && !G.isSolid(G.blockAt(Math.floor(x), y - 1, Math.floor(z)))) y--; G.setPos(x, y + 0.01, z); if (c) G.faceTo(c.x, c.z); G.clearEnemies(); G.stepFrames(Array(30).fill(0.05)); }); await wide(page, { d: 12, h: 9, up: 0 }); },
  chats: async (page, S) => { await standNear(page, S.C, 8); await settle(page, 60); await g(page, () => window.gameTest.chats.open()); await wait(page); },
  staffCard: async (page, S) => { await standNear(page, S.C, 8); await settle(page, 60); await g(page, () => { const C = window.gameTest.chats; C.open(); }); await wait(page); },
  courtyard: async (page, S, row) => { await inCastle(page, S); await settle(page, 80); await frontView(page, { ang: row.ang ?? 0.5, d: 12, h: 10, sh: 0, up: 0 }); },
  castleFolk: async (page, S, row) => { await inCastle(page, S); await settle(page, 80); await frontView(page, { ang: row.ang ?? 0.6, d: 6, h: 3, sh: 1.2, up: 1.4 }); },
  raft: async (page, S) => { await standNear(page, S.C, 40); const ok = await g(page, () => { const G = window.gameTest; G.raft.load({ has: true }); const [x0, , z0] = G.pos; for (let r = 4; r < 600; r += 4) for (let a = 0; a < 6.28; a += 0.15) { const x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r; if (G.raft.water(x, z) && G.raft.water(x + 6, z) && G.raft.water(x - 6, z) && G.raft.water(x, z + 6) && G.raft.water(x, z - 6)) { G.setPos(x + 3, 40, z); G.stepFrames(Array(40).fill(0.05)); let y = 40; while (y > 1 && !G.isSolid(G.blockAt(Math.floor(x + 3), y - 1, Math.floor(z)))) y--; G.setPos(x + 3, Math.max(y, 9) + 0.01, z); const said = G.raft.launch(x, z); G.stepFrames(Array(60).fill(0.05)); return said + ' ' + G.raft.ride(); } } return 'no water'; }); console.log('  raft:', ok); await settle(page, 40); await frontView(page, { ang: 0.6, d: 6, h: 3.5, sh: 1, up: 0.8 }); },
  weather: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 50, 0.5, 0); await g(page, () => { const W = window.gameTest.weather, t0 = Date.UTC(2026, 5, 1, 15); for (let k = 0; k < 600; k++) { W.at(t0 + k * 900000); W.tick(1 / 30); const s = W.now(); if (s.f && s.kind) break; } for (let k = 0; k < 90; k++) W.tick(1 / 30); }); await frontView(page, { ang: 0.4, d: 5.5, h: 2.4, sh: 1.2 }); },
  pet: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 50, 0.6, 0); await g(page, () => { const G = window.gameTest; G.looks.load({ owned: ['pet_plain_0'], me: { skin: 0, hairC: 0, hairS: 'curly', wear: { pet: 'pet_plain_0' } } }); G.stepFrames(Array(80).fill(0.05)); }); await settle(page, 40); await frontView(page, { ang: 0.9, d: 5, h: 2.2, sh: 0.6 }); },
  catapult: async (page, S) => { await g(page, () => { const n = window.gameTest.cat.near(); }); await page.waitForFunction(() => { const n = window.gameTest.cat.near(); return n.length && n[0].cats.every(k => k.body); }, null, { timeout: 150000 }); await g(page, () => { const G = window.gameTest, K = G.cat; K.goTo(); K.step(0); G.clearEnemies(); G.stepFrames(Array(20).fill(0.05)); }); await frontView(page, { ang: -0.35, d: 5.5, h: 3.4, sh: 2, up: 0.9, turn: false }); await wait(page, 600); },
  worlds: async (page, S) => { await standNear(page, S.C, 60); await g(page, () => { document.getElementById('chatBtn').click(); }); await wait(page, 500); await clickText(page, 'Worlds'); await wait(page); },
  friends: async (page, S) => SCENES.worlds(page, S),
  doubleJump: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 60, 0.6, 0); await g(page, () => { const G = window.gameTest, [x, y, z] = G.pos; G.setPos(x, y + 3.2, z); G.stepFrames([0.02]); G.holdFrames(true); }); await frontView(page, { ang: 0.6, d: 6, h: 1, up: 0.5, sh: 1 }); },
  winter: async (page, S) => { await g(page, () => window.gameTest.winter.at(Date.UTC(2026, 11, 20, 17))); await heroCastle(page, S, { d: 22 }); await g(page, () => window.gameTest.winter.open()); await wait(page); },
  // below in the Underhum: the first dungeon, on the row's floor (next: how many floors down from the first)
  puzzle: async (page, S, row) => {
    await standNear(page, S.C, 40);
    const inside = () => page.waitForFunction(() => window.gameTest.dun.inside() && !window.gameTest.dun.loading(), null, { timeout: 90000 });
    await g(page, () => window.gameTest.dun.start('hearthollow', 'bold')); await inside();
    for (let k = 0; k < (row.next || 0); k++) { await g(page, () => window.gameTest.dun.next()); await inside(); }
    await g(page, () => { const G = window.gameTest; G.dun.frames(Array(30).fill(0.05)); G.clearEnemies(); });
    await wait(page, 3000);
    await frontView(page, { ang: 0.6, d: 3.8, h: 2.2, sh: 0.8 });
    await wait(page, 1500);
  },
  quests: async (page, S) => { await standNear(page, S.C, 60); await g(page, () => window.gameTest.dun.quests()); await wait(page); },
  humstone: async (page, S) => { await standNear(page, S.C, 40); await g(page, () => window.gameTest.dun.openStone('hearthollow')); await wait(page, 2000); },
  hero3d: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 60, 0.6, 0); await frontView(page, { ang: 0.35, d: 3.6, h: 1.7, sh: 0.7, up: 1.1 }); },
  airship: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 50, 0.6, 0); await g(page, () => { const G = window.gameTest; G.sky.hold(false); G.sky.step(10); const [x, y, z] = G.pos, sh = G.sky.ships().filter(Boolean).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0]; if (sh) { const d = Math.hypot(sh.x - x, sh.z - z), k = Math.max(0, 1 - 70 / d); G.setPos(x + (sh.x - x) * k, 95, z + (sh.z - z) * k); G.stepFrames(Array(80).fill(0.05)); const [hx, , hz] = G.pos; let hy = 95; while (hy > 1 && !G.isSolid(G.blockAt(Math.floor(hx), hy - 1, Math.floor(hz)))) hy--; G.setPos(hx, hy + 0.01, hz); const s2 = G.sky.ships().filter(Boolean)[G.sky.ships().filter(Boolean).indexOf(sh)] || sh; G.holdCamera([hx + (hx - s2.x) * 0.06, hy + 4, hz + (hz - s2.z) * 0.06], [s2.x, s2.y || hy + 40, s2.z]); G.stepFrames(Array(4).fill(0.05)); } }); await wait(page, 1500); },
  treeCard: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 70, 0.6, 0.9); await g(page, () => { const G = window.gameTest, t = G.trees.near(40).find(k => k.h > 6) || G.trees.near(60)[0]; if (t) G.trees.card(t.no); }); await wait(page, 2000); },
  badges: async (page, S) => { await standNear(page, S.C, 60); await g(page, () => document.getElementById('powersBtn').click()); await wait(page, 500); await clickText(page, 'Badges'); await wait(page); },
  bigTrees: async (page, S) => { await standNear(page, S.C, 120, 0.5, 1.6); await wide(page, { d: 8, h: 3, up: 6 }); },
  story: async (page, S) => { await standNear(page, S.C, 60); await g(page, () => document.getElementById('settingsBtn').click()); await wait(page, 600); await clickText(page, 'Hear the story again'); await wait(page, 1200); await g(page, () => { for (let k = 0; k < 2; k++) { const b = document.querySelector('#story .snext'); if (b) b.click(); } }); await wait(page, 2000); },
  post: async (page, S) => { await standNear(page, S.C, 40); await g(page, () => { const G = window.gameTest, p = G.trading.near(900).sort((a, b) => Math.hypot(a.x - G.pos[0], a.z - G.pos[2]) - Math.hypot(b.x - G.pos[0], b.z - G.pos[2]))[0]; if (p) { G.setPos(p.x + 2, G.pos[1], p.z + 2); G.stepFrames(Array(40).fill(0.05)); G.trading.open({ post: true, p }); } }); await wait(page); },
  restore: async (page, S) => { await standNear(page, S.C, 14); await g(page, () => { const G = window.gameTest; G.missions.open(G.missions.vendor('restore')); }); await wait(page); },
  tailor: async (page, S) => vendor(page, S, 'tailor'),
  dyer: async (page, S) => vendor(page, S, 'dyer'),
  missions: async (page, S) => { await vendor(page, S, 'alchemist'); await clickText(page, 'Mission'); await wait(page); },
  blacksmith: async (page, S) => vendor(page, S, 'blacksmith'),
  stalls: async (page, S) => vendor(page, S, 'alchemist'),
  myLooks: async (page, S) => { await standNear(page, S.C, 60); await g(page, () => document.getElementById('bagBtn').click()); await wait(page, 600); await clickText(page, 'My looks'); await wait(page); },
  gemJar: async (page, S) => { await standNear(page, S.C, 60); await g(page, () => document.getElementById('bagBtn').click()); await wait(page); },
  living: async (page, S) => { await standNear(page, S.C, 90, 0.8, 1.2); await frontView(page, { ang: 0.5, d: 6, h: 2.2, sh: 1.2 }); },
  birdFact: async (page, S) => { await standNear(page, S.C, 60); await g(page, () => { const G = window.gameTest, b = G.birds()[0]; G.facts.open(b ? b.kind || b : 'robin'); }); await wait(page); },
  birds: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 70, 0.8, 0.9); await page.waitForFunction(() => { window.gameTest.stepFrames([0.05]); return window.gameTest.birds().length > 0; }, null, { timeout: 90000 }); const b = await g(page, () => { const G = window.gameTest, [x, , z] = G.pos; return G.birds().sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0]; }); await g(page, b => { const G = window.gameTest; G.setPos(b.x + 8, G.pos[1] + 0, b.z + 8); }, b); await settle(page, 30); await lookAt(page, b, 5, 2); await wait(page, 800); },
  monsters: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 60, 0.6, 0); await page.waitForFunction(() => { const t = window.gameTest; t.stepFrames([0.05]); return t.enemies.length >= 2 || (t.spawnKind('goblin'), false); }, null, { timeout: 60000 }); const e = await g(page, () => { const G = window.gameTest; G.stepFrames(Array(30).fill(0.05)); const [x, , z] = G.pos, en = G.enemies.slice().sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0], d = Math.hypot(en.x - x, en.z - z) || 1; if (d > 6) G.setPos(en.x - (en.x - x) / d * 5, en.y + 0.5, en.z - (en.z - z) / d * 5); G.stepFrames(Array(5).fill(0.05)); return { x: en.x, y: en.y + 1, z: en.z }; }); await lookAt(page, e, 5, 2.2); },
  dragons: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 60, 0.6, 0); await g(page, () => window.gameTest.setDragonMode('on')); await page.waitForFunction(() => { window.gameTest.stepFrames([0.05]); return window.gameTest.dragonsNear().length > 0; }, null, { timeout: 150000 }); const d = await g(page, () => { const G = window.gameTest; G.stepFrames(Array(20).fill(0.05)); const d = G.dragonsNear().sort((a, b) => a.dist - b.dist)[0], [x, y, z] = G.pos, h = Math.hypot(d.x - x, d.z - z) || 1, k = Math.max(0, 1 - 30 / h); G.setPos(x + (d.x - x) * k, 95, z + (d.z - z) * k); G.stepFrames(Array(40).fill(0.05)); const [hx, , hz] = G.pos; let hy = 95; while (hy > 1 && !G.isSolid(G.blockAt(Math.floor(hx), hy - 1, Math.floor(hz)))) hy--; G.setPos(hx, hy + 0.01, hz); G.clearEnemies(); G.stepFrames([0.05]); return G.dragonsNear().sort((a, b) => a.dist - b.dist)[0]; }); await lookAt(page, d, 5, 1.5); await wait(page, 800); },
  firstPerson: async (page, S) => { await heroCastle(page, S, { d: 40 }); await g(page, () => document.getElementById('viewBtn').click()); await settle(page, 10); },
  fireball: async (page, S) => { const K = openCastle(S.castles, S.C); await standNear(page, K, 30, 0, -0.6); const yaw = await g(page, K => { const G = window.gameTest; return Math.atan2(K.x - G.pos[0], K.z - G.pos[2]) + 2.2; }, K); const [cx, cz] = await frontView(page, { ang: 0, d: 5, h: 2.1, sh: 1.0, up: 1.6, yaw }); await g(page, ([cx, cz]) => { const G = window.gameTest, [x, , z] = G.pos, a = Math.atan2(cx - x, cz - z) + 0.75; G.castToward(Math.sin(a), 0.08, Math.cos(a)); G.stepFrames([0.03, 0.03, 0.03, 0.03, 0.03]); G.holdFrames(true); }, [cx, cz]); },
  vital: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 50, 0.6, 0); await vitalBeside(page); await frontView(page, { ang: 0.5, d: 6, h: 2.4, sh: 1.4 }); },
  vitalAdventure: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 50, 0.6, 0); await vitalBeside(page); await frontView(page, { ang: -0.5, d: 6, h: 2.6, sh: -1.2 }); },
  friend: async (page, S) => { await standNear(page, openCastle(S.castles, S.C), 60, 0.6, 0); await g(page, () => window.gameTest.callFriend('add')); await settle(page, 120); await frontView(page, { ang: 0.5, d: 6, h: 2.4, sh: 1.4 }); },
};
// Scenes that need their own made-up world or device state
const OPEN = {
  town: { save: testGame({ world: { v: 2, seed: 4242, gen: 2, maker: 3, town: { on: 1, great: 50, c: [60, 40, 6, 3, 8], g: [120, 60, 14, 5, 16] }, edits: [] } }) },
  catapult: { save: testGame({ world: { v: 2, seed: 4242, gen: 2, castleGap: 500, edits: [] }, pos: [200869.5, 30, 199611.5] }) },
  vital: { vital: VITAL_WITH },
  vitalAdventure: { vital: VITAL_ON },
};

if (!rows.length) { console.log('Every picture is there. Use --all or name versions to take them again.'); process.exit(0); }
const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await launch();
const failed = [];
try {
  const S = {};
  S.castles = await findCastles(browser, base);
  S.C = S.castles[0];
  if (!S.C) throw new Error('no castle near the start of the test world');
  for (const row of rows) {
    const scene = SCENES[row.scene];
    if (!scene) { failed.push(row.v + ': no scene ' + row.scene); continue; }
    const png = path.join(tmp, row.v + '.png'), out = path.join(OUT, wnPicFile(row.v));
    const page = await openGame(browser, base, DESK, OPEN[row.scene] || {});
    try {
      await clearSky(page);
      await scene(page, S, row);
      await tidy(page);
      await page.screenshot({ path: png });
      webp(png, out, 1280, 720, WN_KB);
    } catch (e) { failed.push(row.v + ' (' + row.scene + '): ' + e.message.split('\n')[0]); }
    await page.close();
  }
} finally { await browser.close(); server.close(); }
if (failed.length) { console.log('NOT TAKEN:\n' + failed.join('\n')); process.exitCode = 1; }
