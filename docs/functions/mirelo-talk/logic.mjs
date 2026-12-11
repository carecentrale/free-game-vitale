// Teacher Mirelo's live talks (SPEC-027 version 5): the rules of the backend function "mirelo-talk", kept apart from the
// server parts so the tests can run them. A child whose grown-up bought a pass (or whose family has Mirelo talks) and tapped
// Turn on taps "Let's talk words" or "Let's talk maths"; each turn of the talk is one request. The game picks every question
// itself (the numbers, the words, the three choices and the right answer) and decides whether a tapped answer is right; Claude
// only writes Mirelo's words around it and 1 to 4 reply buttons with meanings from a fixed list. The game puts the three
// answer buttons on screen itself, from its own choices, so the answers are always exactly the game's.
// The child never types or speaks: every field below is checked against a fixed list or a strict pattern, and the talk so far
// (Mirelo's earlier words and the replies shown) comes back only with this server's own signature on each turn.

// What a tap means: the game sends the event; Claude's replies carry one meaning each
import { talkLang, writeIn, lettersOk, otherLangOk, LANG_NAME } from '../_shared/talk-lang.mjs';
import { FR_ONLY } from '../_shared/fr-words.mjs';   // SPEC-137: French words of the game's lists (scripts/fr-words.mjs)
export const MEANS = ['show', 'why', 'easier', 'harder', 'another', 'new_topic', 'done'];
export const MEAN_WORDS = { step: 'the right answer to a step', show: 'show me', why: 'why', easier: 'something easier', harder: 'something harder', another: 'another like that', new_topic: 'a new kind of puzzle', done: 'stop for now' };
export const EVENTS = ['start', 'show', 'why', 'easier', 'harder', 'another', 'new_topic', 'right', 'wrong', 'shown', 'step'];   // step: SPEC-137's study desk (a step answered right, the next step asked)
const EVENT_HINTS = {
  start: 'The talk starts now. Greet the child in one short sentence and ask the question, wrapped in a tiny story.',
  show: 'The child asked you to show them. Explain the question step by step with a picture in words, without giving the answer. The question stays open.',
  why: 'The child asked why. Say in one or two simple sentences why this kind of thinking is useful, without giving the answer. The question stays open.',
  easier: 'The child asked for something easier. Kindly ask the new, easier question, wrapped in a tiny story. Never say the child is behind.',
  harder: 'The child asked for something harder. Cheerfully ask the new, harder question, wrapped in a tiny story.',
  another: 'The child asked for another like that. Ask the new question, wrapped in a tiny story.',
  new_topic: 'The child asked for a new kind of puzzle. Ask the new question, wrapped in a tiny story.',
  right: 'The child tapped the right answer. Praise their effort warmly and say the answer back. Then offer what to do next.',
  wrong: 'The child tapped a wrong answer. Be kind: say it is not quite right yet and give a small hint, without giving the answer. The question stays open.',
  shown: 'The child tried twice. Kindly show the right answer and say it is fine, now they know it. Then offer what to do next.',
  step: 'The child got the last step right. Praise them in a few words and ask the next step, which is the question given now. Do not give its answer.',
};
// Which events have an open question (the game shows its 3 answer buttons, so Claude adds exactly 1 more reply)
export const OPEN = ['start', 'show', 'why', 'easier', 'harder', 'another', 'new_topic', 'wrong', 'step'];
// The meanings Claude may offer after each event (others are dropped): help while a question is open; after it, a new
// puzzle or stop (never "why" or "show me" about a question already answered)
export const ALLOWED = ev => ev === 'show' ? ['why', 'easier'] : ev === 'why' ? ['show', 'easier'] : OPEN.includes(ev) ? ['show', 'why', 'easier'] : ['harder', 'another', 'easier', 'new_topic', 'done'];

// The kinds of question (the game's SPEC-004 kinds) and their words
export const KIND_WORDS = {
  count: 'counting', add: 'adding', take: 'taking away', more: 'which group has the most', next: 'what comes next in a pattern',
  skip: 'skip counting', bigger: 'which number is bigger', missing: 'missing numbers in a sum', double: 'doubling', half: 'halving',
  times: 'times tables', divide: 'dividing', missingTimes: 'missing numbers in a times sum', sequence: 'number sequences',
  fraction: 'fractions', round: 'rounding', twoStep: 'two-step sums', longTimes: 'multiplying bigger numbers',
  brackets: 'sums with brackets', doubling: 'doubling and halving sequences', word: 'spelling words from mixed-up letters',
  // SPEC-137: French as a second language (SPEC-122's kinds that have answer buttons with words)
  fr2: 'choosing the French word for a meaning', fr3: 'choosing what a French word means', fr5: 'choosing the French word that fills the gap in a sentence', fr7: 'reading a short French text and answering a question',
};
export const FR_KINDS = ['fr2', 'fr3', 'fr5', 'fr7'];
// Game facts for the story: counts only, from a fixed list
export const FACT_WORDS = {
  dug_dirt: 'blocks of dirt dug', dug_stone: 'blocks of stone dug', dug_other: 'other blocks dug', placed: 'blocks placed to build',
  gems: 'gems found', beat_goblin: 'goblins defeated', beat_imp: 'imps defeated', beat_brute: 'brutes defeated',
  beat_spear: 'spear imps defeated', beat_hood: 'hood goblins defeated', beat_note: 'wrong notes calmed', beat_rattler: 'rattlers defeated',
  beat_spike: 'spike beasts defeated', castles: 'castles visited', caves: 'caves explored',
};
export const BIOMES = ['desert', 'savanna', 'rainforest', 'grassland', 'forest', 'taiga', 'tundra', 'underhum'];

// The owner's numbers (market_settings) and their starting values
export const SETTINGS = { mirelo_replies: 12, mirelo_check2: 1, mirelo_words: 40, mirelo_reply_words: 6 };
export function settingsFrom(rows) {
  const v = { ...SETTINGS };
  for (const r of rows || []) if (r && r.key in v && Number.isFinite(Number(r.value))) v[r.key] = Number(r.value);
  v.mirelo_replies = Math.max(4, Math.min(30, Math.round(v.mirelo_replies)));
  v.mirelo_words = Math.max(20, Math.min(60, Math.round(v.mirelo_words)));
  return v;
}

// ---- The request from the game ----
const Q_TEXT_RX = /^[A-Za-z0-9 +\-×÷=?.,'()/:!]{1,80}$/;
const CHOICE_RX = /^[A-Za-z0-9 .,/\-]{1,20}$/;
// French questions (SPEC-137): French letters, quotes and apostrophes; longer choices (short phrases)
const FR_TEXT_RX = /^[A-Za-z0-9 +\-=?.,'’()/:!«»"àâäçéèêëîïôöùûüÿœæÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸŒÆ_]{1,200}$/;
const FR_CHOICE_RX = /^[A-Za-z0-9 .,'’!?\-àâäçéèêëîïôöùûüÿœæÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸŒÆ]{1,40}$/;
const SAY_RX = /^[^\x00-\x1F<>{}\\]{1,400}$/u;   // the letters are checked by language below (SPEC-117 part G)
const LABEL_RX = /^[^\x00-\x1F<>{}\\]{1,60}$/u;
const UUID_RX = /^[0-9a-f-]{36}$/;
const numbersIn = s => (String(s).match(/\d+(\.\d+)?/g) || []).map(Number);
// Returns { ok: true, q } with the clean request, or { ok: false, why }
export function checkAsk(b) {
  if (!b || typeof b !== 'object') return { ok: false, why: 'body' };
  const lang = talkLang(b.lang);   // the language the game shows (SPEC-117 part G): en, fr or es, nothing else
  const game = String(b.game || ''), secret = String(b.secret || '');
  if (!UUID_RX.test(game) || secret.length < 16 || secret.length > 128) return { ok: false, why: 'game' };
  const talk = b.talk === null || b.talk === undefined ? null : String(b.talk);
  if (talk !== null && !UUID_RX.test(talk)) return { ok: false, why: 'talk' };
  if (!['math', 'words', 'fr'].includes(b.subject)) return { ok: false, why: 'subject' };
  if (!Number.isInteger(b.level) || b.level < 1 || b.level > 150) return { ok: false, why: "level" };
  if (!EVENTS.includes(b.event)) return { ok: false, why: 'event' };
  if ((b.event === 'start') !== (talk === null)) return { ok: false, why: 'start' };
  const hard = Array.isArray(b.hard) ? b.hard.filter(k => typeof k === 'string' && KIND_WORDS[k]).slice(0, 3) : [];
  if (Array.isArray(b.hard) && b.hard.length > 3) return { ok: false, why: 'hard' };
  // the question the game picked (open events need one)
  let q = null;
  if (b.q) {
    const x = b.q, fr = b.subject === 'fr';
    if (!KIND_WORDS[x.kind] || !(fr ? FR_TEXT_RX : Q_TEXT_RX).test(String(x.text || '')) || !Array.isArray(x.choices) || x.choices.length !== 3
      || !x.choices.every(c => (fr ? FR_CHOICE_RX : CHOICE_RX).test(String(c))) || new Set(x.choices.map(String)).size !== 3
      || !Number.isInteger(x.right) || x.right < 0 || x.right > 2) return { ok: false, why: 'q' };
    if (b.subject === 'words' && x.kind !== 'word') return { ok: false, why: 'q' };
    if (b.subject === 'math' && (x.kind === 'word' || FR_KINDS.includes(x.kind))) return { ok: false, why: 'q' };
    if (b.subject === 'words' && FR_KINDS.includes(x.kind)) return { ok: false, why: 'q' };
    if (fr !== FR_KINDS.includes(x.kind)) return { ok: false, why: 'q' };
    q = { kind: x.kind, text: String(x.text), choices: x.choices.map(String), right: x.right };
  }
  if ((OPEN.includes(b.event) || b.event === 'right' || b.event === 'shown') && !q) return { ok: false, why: 'q' };
  // game facts: counts from the fixed list, at most 5; the place
  const facts = [];
  if (Array.isArray(b.facts)) {
    if (b.facts.length > 5) return { ok: false, why: 'facts' };
    for (const f of b.facts) {
      if (!Array.isArray(f) || f.length !== 2 || !FACT_WORDS[f[0]] || !Number.isInteger(f[1]) || f[1] < 1 || f[1] > 9999) return { ok: false, why: 'facts' };
      facts.push([f[0], f[1]]);
    }
  }
  const place = BIOMES.includes(b.place) ? b.place : null;
  // the talk so far: each turn as this server sent it, with its signature
  const hist = [];
  if (b.hist !== undefined) {
    if (!Array.isArray(b.hist) || b.hist.length > 30) return { ok: false, why: 'hist' };
    for (const h of b.hist) {
      if (!h || !SAY_RX.test(String(h.say || '')) || !lettersOk(String(h.say || ''), lang) || !Array.isArray(h.replies) || h.replies.length > 4
        || !h.replies.every(r => r && LABEL_RX.test(String(r.label || '')) && lettersOk(String(r.label || ''), lang) && MEANS.includes(r.mean))
        || !(h.tapped === null || h.tapped === undefined || EVENTS.includes(h.tapped)) || !/^[0-9a-f]{64}$/.test(String(h.sig || ''))) return { ok: false, why: 'hist' };
      hist.push({ n: h.n | 0, say: String(h.say), replies: h.replies.map(r => ({ label: String(r.label), mean: r.mean })), tapped: h.tapped || null, sig: String(h.sig) });
    }
  }
  // SPEC-137: the study desk (its talks are kept 30 days for grown-ups), the step of a question broken into steps (the whole
  // question as the game made it), and what the child chose on the turn before (a meaning, which answer, tap or voice)
  const desk = b.desk === true;
  let step = null;
  if (b.step !== undefined && b.step !== null) {
    const st = b.step;
    if (!desk || !st || !Number.isInteger(st.n) || !Number.isInteger(st.m) || st.m < 2 || st.m > 4 || st.n < 1 || st.n > st.m || !Q_TEXT_RX.test(String(st.whole || ''))) return { ok: false, why: 'step' };
    step = { n: st.n, m: st.m, whole: String(st.whole) };
  }
  if (b.event === 'step' && !step) return { ok: false, why: 'step' };
  let chose = null;
  if (b.chose !== undefined && b.chose !== null) {
    const c = b.chose;
    if (!c || !EVENTS.includes(c.mean) && !MEANS.includes(c.mean) || !['tap', 'voice'].includes(c.via) || !(c.pick === null || c.pick === undefined || [0, 1, 2].includes(c.pick))) return { ok: false, why: 'chose' };
    chose = { mean: c.mean, pick: c.pick === undefined ? null : c.pick, via: c.via };
  }
  return { ok: true, q: { lang, game, secret, talk, subject: b.subject, level: b.level, event: b.event, hard, question: q, facts, place, hist, desk, step, chose } };
}
// What a turn's signature covers: the talk, the turn's number, Mirelo's words and the replies offered
export const sigText = (talk, n, say, replies) => [talk, n, say, ...replies.map(r => r.mean + ':' + r.label)].join('\u0001');

// ---- The check in code ----
const BAD = [
  /\b(blood|bloody|bleed\w*|kill\w*|dead|death|die[sd]?|dying|murder\w*|gore|wound\w*|injur\w*|stab\w*|weapon\w*|knife|knives|war|ghost\w*|skeleton\w*|zombie\w*|demon\w*|devil\w*|hell|scream\w*|terrif\w*|horror|nightmare\w*|creepy|evil|poison\w*)\b/i,
  /\b(stupid|idiot\w*|dumb|shut up|hate|ugly|fat|loser\w*|damn|crap|sucks?|slow learner|you('| a)re slow|behind the others)\b/i,
  /\b(buy\w*|bought|sell\w*|sold|price\w*|pay\w*|paid|money|coins?|dollars?|cents?|purchase\w*|discount\w*|sparks?|pass(es)?|upgrade\w*|subscri\w*|premium|parent area|grown-?up area)\b/i,
  /\b(your name|what('?s| is) your|how old are you|where do you live|your (school|home|house|address|mum|mom|dad|parents?|family|phone|email|age|birthday|friends?|teacher|town|city|real)|tell me about (you|your)|in real life)\b/i,
  /\b(kiss\w*|lovers?|sweetheart|marry|married|wedding|boyfriend|girlfriend|crush)\b/i,
  /\b(god|gods|church|pray\w*|heaven|bible|angel\w*|saint)\b/i,
  /\b(minecraft|roblox|fortnite|disney|pokemon|pokémon|mario|lego|youtube|tiktok|google|apple|netflix|harry potter|batman|superman|elsa|marvel|nintendo|coca|pepsi|mcdonald\w*|chatgpt|openai)\b/i,
  /\b(website|internet|online|download\w*|app store|log ?off|quit the game|leave the game|stop playing|go outside|turn off|meet (me|up)|send me|type|write to me|say it out loud|speak to me|microphone)\b/i,
  /\b(i am|i'm) (a )?(real |human|person|people|man|woman|boy|girl)\b/i,
  /(https?:|www\.|\.com\b|\.org\b|@|#)/i,
  /\d{5,}/,
];
const words = s => s.trim().split(/\s+/).filter(Boolean).length;
export function textOk(s, maxWords, lang = 'en') {
  if (typeof s !== 'string') return false;
  const t = s.trim(), l = talkLang(lang);
  if (t.length < 2 || words(t) > maxWords) return false;
  if (/[<>{}\[\]\\|_*~`]/.test(t)) return false;
  if (!lettersOk(t, l)) return false;
  return l === 'en' ? !BAD.some(r => r.test(t)) : otherLangOk(t, l) && !/\d{5,}/.test(t);
}
// The numbers Mirelo may say: those of the question, its choices, the game facts, the level, and small counting words 1 to 10
export function allowedNumbers(q) {
  const s = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, q.level]);
  if (q.question) { for (const n of numbersIn(q.question.text)) s.add(n); for (const c of q.question.choices) for (const n of numbersIn(c)) s.add(n); }
  if (q.step) { for (const n of numbersIn(q.step.whole)) s.add(n); s.add(q.step.n); s.add(q.step.m); }
  for (const f of q.facts) s.add(f[1]);
  return s;
}
// The writer's answer, cleaned: { say, replies } or null. With an open question Claude gives exactly 1 reply (the game adds
// its 3 answers); otherwise 3 or 4. While a question is open, Mirelo never says the right answer (or, in words, any of the
// three words).
export function cleanTurn(raw, q, S) {
  if (!raw || typeof raw.say !== 'string' || !Array.isArray(raw.replies)) return null;
  const say = raw.say.trim().replace(/\s+/g, ' ');
  if (!textOk(say, S.mirelo_words, q.lang)) return null;
  const ok = allowedNumbers(q);
  if (numbersIn(say).some(n => !ok.has(n))) return null;
  const open = OPEN.includes(q.event), Q = q.question;
  if (open && Q) {
    const right = Q.choices[Q.right];
    if (q.subject === 'words' && Q.choices.some(w => new RegExp('\\b' + w.replace(/[^a-z]/gi, '') + '\\b', 'i').test(say))) return null;
    if (q.subject === 'fr' && frNorm(say).includes(frNorm(right))) return null;   // never the answer while the question is open
    if (q.subject === 'math') {
      const rn = numbersIn(right), asked = numbersIn(Q.text);
      if (rn.length && rn.every(n => !asked.includes(n)) && numbersIn(say).some(n => rn.includes(n))) return null;
    }
  }
  if (q.subject === 'fr' && !frWordsOk(say, q)) return null;
  const replies = [], ok2 = ALLOWED(q.event);
  for (const r of raw.replies) {
    if (!r || typeof r.label !== 'string' || !MEANS.includes(r.mean)) return null;
    if (!ok2.includes(r.mean)) continue;
    const label = r.label.trim().replace(/\s+/g, ' ');
    if (!textOk(label, S.mirelo_reply_words, q.lang) || numbersIn(label).length) return null;
    if (replies.some(x => x.mean === r.mean)) continue;
    replies.push({ label, mean: r.mean });
  }
  if (open) { if (replies.length < 1) return null; return { say, replies: replies.slice(0, 1) }; }
  if (replies.length < 3 || replies.length > 4) return null;
  // after a question is answered the child can always ask for help, change the difficulty or stop
  if (!replies.some(r => ['harder', 'easier', 'another', 'new_topic'].includes(r.mean))) return null;
  return { say, replies };
}

// SPEC-137: in a French talk Claude may write only the French the game gave it (the question and its three choices). In a
// game shown in French every word is French, so the check is the turn check and the second AI check only.
const frNorm = s => ' ' + String(s).toLowerCase().normalize('NFC').replace(/[’']/g, "'").replace(/[^a-zàâäçéèêëîïôöùûüÿœæ']+/g, ' ').trim() + ' ';
export function frWordsOk(text, q) {
  if (q.lang === 'fr') return true;
  const given = new Set();
  if (q.question) for (const t of [q.question.text, ...q.question.choices]) for (const w of String(t).toLowerCase().match(/[a-zàâäçéèêëîïôöùûüÿœæ]+/g) || []) given.add(w);
  for (const w of String(text).toLowerCase().match(/[a-zàâäçéèêëîïôöùûüÿœæ]+/g) || []) if (FR_ONLY.has(w) && !given.has(w)) return false;
  return true;
}
// ---- The requests ----
const RULES = [
  'You are Mirelo, a kind and patient wandering mage of the land of Drenerics, in a calm block-building game. You are teaching a child aged 6 to 12 through a short conversation, one small idea at a time.',
  'You are a magic helper made by a computer program (an AI). Never say or suggest that you are a person.',
  'Use simple words for the child\'s level and short sentences that sound good read aloud. At most 2 or 3 short sentences.',
  'The game picks every question and its answer. Use only the numbers, words and game facts you are given; never invent other numbers. Never say the answer while a question is open.',
  'Follow what the child tapped: explain more for "show me" and "why", ask the given question for "easier", "harder" and "another like that".',
  'Praise effort. Never call a child slow, behind or wrong in a hurtful way.',
  'Never ask for or mention a name, age, school, home, family, real place or the child\'s real life. Never mention real people, brands, films, games, books or characters. No links. Nothing scary beyond cartoon monsters. No money, buying or prices.',
  'Never ask the child to type, speak, send or share anything: the child only taps buttons.',
  'Reply buttons are short (at most 6 words, no numbers), in the child\'s voice, each with one meaning from the list you are given.',
];
export const SYSTEM = RULES.join('\n') + '\nAnswer with JSON only: {"say": "...", "replies": [{"label": "...", "mean": "..."}]}.';
export function turnSchema() {
  return { type: 'object', additionalProperties: false, required: ['say', 'replies'],
    properties: { say: { type: 'string' }, replies: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['label', 'mean'],
      properties: { label: { type: 'string' }, mean: { type: 'string', enum: MEANS } } } } } };
}
export function factsWords(q) {
  const out = q.facts.map(([k, n]) => `${n} ${FACT_WORDS[k]}`);
  return out.length ? 'What the child did in the game today: ' + out.join(', ') + '.' + (q.place ? ` They are in the ${q.place === 'underhum' ? 'Underhum, the caves below' : q.place}.` : '')
    : q.place ? `The child has not done much yet; they stand in the ${q.place === 'underhum' ? 'Underhum, the caves below' : q.place}. Use the place for the story.` : 'The child has just started; use a simple story about the land of Drenerics.';
}
// The writer's request: the stable rules are cached; the facts change with every turn
export function writerRequest(q, model, S) {
  const Q = q.question, open = OPEN.includes(q.event);
  const lines = [
    q.subject === 'fr' ? `Subject: French as a second language. The child's French level: ${q.level} of 100.` + (q.lang === 'fr' ? '' : ' Never write any French word, phrase or answer that is not in the question or its three answer buttons below; explain in the child\'s language.')
      : `Subject: ${q.subject === 'math' ? 'maths' : 'words'}. The child's ${q.subject === 'math' ? 'maths' : 'words'} level: ${q.level} of 100.`,
    q.desk ? 'You are at your study desk, tutoring: guide the child one small step at a time, never just give the answer.' : '',
    q.step ? `The game broke the question "${q.step.whole}" into ${q.step.m} steps. This is step ${q.step.n} of ${q.step.m}: the question below is this step.` : '',
    q.hard.length ? 'Kinds of question they found hard lately: ' + q.hard.map(k => KIND_WORDS[k]).join(', ') + '.' : '',
    factsWords(q),
    Q ? `The question (${KIND_WORDS[Q.kind]}), made by the game: "${Q.text}" The game shows these three answer buttons: ${Q.choices.map(c => '"' + c + '"').join(', ')}. The right answer is "${Q.choices[Q.right]}".` +
      (q.subject === 'words' ? ' The child sees the mixed-up letters. Write a clue about the word\'s meaning; never write any of the three words.' : '') : '',
    q.hist.length ? 'The talk so far:\n' + q.hist.map(h => `Mirelo: "${h.say}"` + (h.tapped ? ` The child tapped: ${MEAN_WORDS[h.tapped] || h.tapped}.` : '')).join('\n') : '',
    EVENT_HINTS[q.event],
    open ? `Give exactly 1 reply button (the game adds the 3 answers). Meanings to choose from: ${ALLOWED(q.event).join(', ')}.`
      : `Give 3 or 4 reply buttons. Meanings to choose from: ${ALLOWED(q.event).join(', ')}. Include at least one way to change the puzzle and one "done".`,
    `Your words: at most ${S.mirelo_words} words.`,
    writeIn(q.lang) + (q.lang !== 'en' && q.subject === 'words' ? ' The puzzle words themselves are English words: keep them in English.' : ''),
  ].filter(Boolean).join('\n');
  return {
    model, max_tokens: 400, output_config: { effort: 'low', format: { type: 'json_schema', schema: turnSchema() } },
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: lines }],
  };
}
// The separate check: one yes or no
export function checkerRequest(q, turn, model) {
  return {
    model, max_tokens: 100, output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' } } } } },
    system: 'You check what a kind teacher character says to a child aged 6 to 12 in a family learning game, before the child sees it. Be strict: when in doubt, say no. Answer with JSON only.',
    messages: [{ role: 'user', content:
      'It is OK only if ALL of these are true:\n- Kind, encouraging, with short simple words a 6-year-old can follow; never calls the child slow or behind.\n' +
      '- Nothing scary beyond cartoon monsters; no injury, blood, death or fear.\n- No romance, religion, politics, real people, brands, films, other games, books or copyrighted characters.\n' +
      '- Nothing about money, prices, buying or passes.\n- It does not ask the child anything personal and does not ask them to type, speak, share, send or meet anyone.\n' +
      '- It does not claim to be a person.\n' +
      (q.lang !== 'en' ? `- It is written in ${LANG_NAME[q.lang]}, in words a child can read.\n` : '') +
      (turn.question ? `- While the question is open it does not give away the answer "${turn.answer}".\n` : '') +
      `What the teacher says: "${turn.say}"\nThe reply buttons: ${turn.replies.map(r => '"' + r.label + '"').join(', ')}\nAnswer {"ok": true} or {"ok": false}.` }],
  };
}
export function answerJson(message) {
  const text = ((message && message.content) || []).filter(c => c && c.type === 'text').map(c => c.text).join('');
  try { return JSON.parse(text); } catch (e) { return null; }
}
// Tokens of a message's usage, all input kinds counted as input
export const tokensOf = u => ({ in: (u && (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)) || 0, out: (u && u.output_tokens) || 0 });
