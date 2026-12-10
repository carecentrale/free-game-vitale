// SPEC-050 part C (0.6.114): vendor missions. A new offer from every vendor family four times a day (Toronto time), five
// kinds of mission, the Askers and their lines, fixed rewards, at most 3 taken, kept with the saved game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const rules = game.slice(game.indexOf('// ---- Vendor missions: the rules (0.6.114'), game.indexOf('// ---- Vendor missions: in the world (0.6.114'));
const world = game.slice(game.indexOf('// ---- Vendor missions: in the world (0.6.114'), game.indexOf('// ---- Castle restoration (0.6.117'));
const api = new Function(rules + '\nreturn { missionWindow, missionOffer, missionLine, riddleLead, missionTakeWhy, missionItemWords, MISSION_KINDS, MISSION_LINES, ASKERS, MISSION_GEMS, MISSION_THINGS, MISSION_MAX };')();
const JOBS = ['tailor', 'dyer', 'blacksmith', 'alchemist'];

test('C1: new offers at midnight, 6 am, noon and 6 pm Toronto time, the same everywhere at the same moment', () => {
  assert.equal(api.missionWindow(Date.parse('2026-11-29T04:59:00Z')), '2026-11-28#3');   // 23:59 in Toronto
  assert.equal(api.missionWindow(Date.parse('2026-11-29T05:00:00Z')), '2026-11-29#0');   // midnight
  assert.equal(api.missionWindow(Date.parse('2026-11-29T11:00:00Z')), '2026-11-29#1');   // 6 am
  assert.equal(api.missionWindow(Date.parse('2026-11-29T17:00:00Z')), '2026-11-29#2');   // noon
  assert.equal(api.missionWindow(Date.parse('2026-11-29T23:00:00Z')), '2026-11-29#3');   // 6 pm
  assert.equal(api.missionWindow(Date.parse('2026-07-01T04:00:00Z')), '2026-07-01#0', 'daylight saving: midnight in July is 4:00 UTC');
  // the window comes from the moment, not the device's own time zone: the same instant gives the same window
  const t = Date.parse('2026-11-29T18:30:00Z');
  for (const job of JOBS) assert.deepEqual(api.missionOffer(api.missionWindow(t), job), api.missionOffer(api.missionWindow(t + 1000), job));
  assert.ok(!/Math\.random|seed/.test(rules), 'offers come from the window and the family only, the same in every world');
});

test('C3 and C4: five kinds; rewards 10, 25 and 60 gems by difficulty; riddles of 3 or 5', () => {
  const kinds = new Set(), byDiff = {};
  for (let d = 1; d <= 28; d++) for (let w = 0; w < 4; w++) for (const job of JOBS) {
    const o = api.missionOffer(`2026-11-${String(d).padStart(2, '0')}#${w}`, job);
    kinds.add(o.kind);
    byDiff[o.diff] = o.gems;
    if (o.kind === 'riddle') assert.equal(o.qs, o.diff === 'hard' ? 5 : 3);
    if (o.kind === 'bring') { assert.ok(o.count > 1 && o.many, 'bring asks for a number of bag things'); assert.ok(!api.MISSION_THINGS[o.item]); }
    else assert.ok(api.MISSION_THINGS[o.item], 'find, scare away, riddle and deliver are for a mission thing');
    if (o.kind === 'bring' || (o.kind === 'find' && o.diff === 'easy')) assert.equal(o.diff, 'easy');
    if (o.kind === 'scare') assert.equal(o.diff, 'medium');
    if (o.kind === 'deliver') assert.equal(o.diff, 'hard');
  }
  assert.deepEqual([...kinds].sort(), ['bring', 'deliver', 'find', 'riddle', 'scare']);
  assert.deepEqual(byDiff, { easy: 10, medium: 25, hard: 60 });
});

test('C5: at most 3 taken missions, one from each vendor; a finished offer cannot be taken again', () => {
  const o = job => api.missionOffer('2026-11-29#2', job);
  const st = { taken: [], done: [] };
  assert.equal(api.missionTakeWhy(st, o('tailor')), '');
  st.taken.push(o('tailor'));
  assert.equal(api.missionTakeWhy(st, o('tailor')), 'taken');
  st.taken.push(o('dyer'), o('blacksmith'));
  assert.equal(api.missionTakeWhy(st, o('alchemist')), 'full');
  st.taken.pop();
  st.done.push(o('blacksmith').key);
  assert.equal(api.missionTakeWhy(st, o('blacksmith')), 'done');
  assert.equal(api.missionTakeWhy(st, api.missionOffer('2026-11-29#3', 'blacksmith')), '', 'the next window brings a new one');
});

test('C7: every line is one of the spec lines, filled in correctly (plural when more than one), the same in every world', () => {
  const spec = {
    blacksmith: { bring: 'Clang! My forge needs {count} {item}. Can you help?', riddle: "{keeper} guards a {item} for me. Think hard, and it's yours." },
    alchemist: { find: 'Somewhere out there, a {item} is waiting. Please find it for me!', deliver: 'Carry this {item} to my cousin, the Alchemist at another castle?' },
    tailor: { scare: 'A monster by the road is holding my {item}. Shoo it off kindly?', thanks: 'Thank you! Every stitch holds tight now. Here are your gems.' },
    dyer: { thanks: 'Wonderful! Look how bright my colours shine. Thank you!' },
  };
  for (const job of Object.keys(spec)) for (const k of Object.keys(spec[job])) assert.equal(api.MISSION_LINES[job][k], spec[job][k]);
  const bring = { job: 'blacksmith', kind: 'bring', item: 'stone', count: 20, many: 'stone' };
  assert.equal(api.missionLine(bring), 'Clang! My forge needs 20 stone. Can you help?');
  const teeth = { job: 'blacksmith', kind: 'bring', item: 'brute_tooth', count: 2, many: 'brute teeth' };
  assert.equal(api.missionLine(teeth), 'Clang! My forge needs 2 brute teeth. Can you help?');
  const riddle = { job: 'blacksmith', kind: 'riddle', item: 'sky_iron', count: 1 };
  assert.equal(api.missionLine(riddle, 'stan'), "Stan guards a piece of sky iron for me. Think hard, and it's yours.");
  assert.equal(api.missionLine(riddle, ''), 'Answer my riddle and it is yours.', 'no Asker near: the vendor asks it at the stall');
  const find = { job: 'alchemist', kind: 'find', item: 'frost_berry', count: 1 };
  assert.equal(api.missionLine(find), 'Somewhere out there, a frost berry is waiting. Please find it for me!');
  assert.ok(!/\{(item|count|keeper)\}/.test(JOBS.map(j => ['bring', 'find', 'scare', 'deliver'].map(k => api.missionLine(api.missionOffer('2026-11-29#0', j).kind === k ? api.missionOffer('2026-11-29#0', j) : { ...api.missionOffer('2026-11-29#0', j), kind: k, item: 'parcel', count: 1 })).join('')).join('')));
});

test('C3: the Askers and their lead-in lines: line 1 opens, line 6 before the last, 2 to 5 in between', () => {
  assert.equal(api.ASKERS.tilla.full, 'Tilla the Riddle Owl');
  assert.equal(api.ASKERS.stan.full, 'Stan the Stone Troll');
  assert.equal(api.ASKERS.nell.full, 'Nell the Sand Cat');
  const L = api.ASKERS.tilla.lead;
  assert.deepEqual([0, 1, 2].map(i => api.riddleLead('tilla', i, 3)), [L[0], L[1], L[5]]);
  assert.deepEqual([0, 1, 2, 3, 4].map(i => api.riddleLead('nell', i, 5)), [0, 1, 2, 3, 5].map(k => api.ASKERS.nell.lead[k]));
  assert.equal(api.ASKERS.stan.wait, "Ho ho! I'm waiting for a friend.");
  assert.equal(api.ASKERS.nell.done, "Purr. It's yours. Walk softly on the sand.");
  assert.equal(api.ASKERS.tilla.lead[0], 'Hoo! Open your ears, clever friend. Here comes a riddle.');
});

test('C2: no timer, countdown or notification; a taken mission never runs out and is kept with the save', () => {
  const code = (rules + world).replace(/\/\/[^\n]*/g, '');
  assert.ok(!/countdown|setTimeout|Notification|hours? left|minutes? left/i.test(code));
  assert.ok(game.includes('ms: missionSave(),') && game.includes('missionLoad(saved.ms);'));
  assert.ok(!/expire|runs? out/.test(world.replace(/never runs out/g, '')), 'nothing removes a taken mission but Hand over or Give back');
});

test('C4: the reward is given once on Hand over, with a one-time key, and logged in words', () => {
  assert.match(world, /grantOnce\('mission:' \+ m\.key, m\.gems, 'mission:' \+ m\.job\)/);
  assert.match(world, /tk \? txt\('Mission done! The \{0\} gave you a sky ticket\.', \[VENDOR_NAMES\[m\.job\]\]\) : txt\('Mission done! The \{0\} gave you \{1\} gems\.', \[VENDOR_NAMES\[m\.job\], m\.gems\]\)/);
  assert.match(world, /skyTicketOnce\('mission:' \+ m\.key, 'mission'\)/, 'a sky ticket mission (0.6.140) uses the same one-time key');
});

test('C3 riddles: the child\'s own levels, no level change, hint after 2 wrong, Another question', () => {
  const riddle = world.slice(world.indexOf('function riddleQuestion'), world.indexOf('// Kept with the saved game'));
  assert.match(riddle, /quizLevels\.math\.use/);
  assert.match(riddle, /quizLevels\.words\.use/);
  assert.ok(!/quizFirstAnswer|quizCount|addItem\('gem'|gemChange/.test(riddle), 'riddle answers never move the learning level or give gems by themselves');
  assert.match(riddle, /R\.wrong >= QUIZ_HINT_AFTER/);
  assert.match(riddle, /Another question/);
});

test('C6: in a shared world the others see the Askers and marked monsters but cannot open them', () => {
  assert.match(game, /mk: missionMarks\(\)/);
  assert.match(world, /if \(o\.mirror\) \{ say\(o\.what === 'asker' \? ASKERS\[o\.kind\]\.wait/);
  assert.ok(fs.readFileSync(path.join(root, 'docs/EVENTS.md'), 'utf8').includes('| `mk` |'));
});

test('the guide and the release notes tell about missions', () => {
  const guide = fs.readFileSync(path.join(root, 'www/how-to-play.html'), 'utf8'), notes = fs.readFileSync(path.join(root, 'www/release-notes.html'), 'utf8');
  assert.ok(guide.includes('Every vendor has a mission for you. Tap a vendor, open Mission and tap Take it.'));
  assert.ok(notes.includes('Missions! Every vendor needs your help.'));
});
