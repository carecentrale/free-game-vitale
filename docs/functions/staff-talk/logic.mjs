// Castle chats (SPEC-110, EPIC-10): the rules of the backend function "staff-talk", kept apart from the server parts so the
// tests can run them. A child whose grown-up turned Castle chats on taps one preset question on a castle staff member's card;
// the function has Claude answer in character (structured output: a line and an action), checks the line in code and with a
// second, separate AI request, and only then returns it. The child never types: the request holds only game facts, each
// checked here against a fixed list or a strict pattern (nothing free-form reaches the AI). The activity and story words come
// from the staff-lives rules (one list for both functions).
import { ACT_WORDS, STORIES } from '../staff-lives/logic.mjs';
import { talkLang, writeIn, lettersOk, otherLangOk, LANG_NAME } from '../_shared/talk-lang.mjs';

// The preset questions, by number (the same list is the game's CHAT_QUESTIONS; scripts/tests/castle-chats.test.mjs checks)
export const QUESTIONS = [
  'What are you doing?',
  'Can I help?',
  'Tell me about this castle.',
  'How do you do your job?',
  'What happened today?',
  'What is your favourite thing?',
  'Tell me a short story.',
  'Do you remember me?',
];
// What each question asks the staff member to talk about
const QUESTION_HINTS = [
  'Say what you are doing right now, in your job.',
  'Say kindly how the visitor could help, or that today all is done. If a chore is waiting, you may mention it.',
  'Tell one nice thing about this castle (its size, style and what has been restored).',
  'Explain one real, simple thing about how your job was done long ago (how bread is baked, how a horse is shod, how a hawk is flown).',
  'Tell about the story of the day, or a small thing that happened today.',
  'Say your favourite thing, something that fits your job and your character.',
  'Tell a tiny, gentle story of two sentences about the castle or your job.',
  'Say whether you remember this hero, using only how many times they helped you and with what.',
];
// Characters, from the seed in the game (CHAT_MOODS there)
export const MOODS = ['cheerful', 'shy', 'proud', 'funny'];
// What a staff member may do while answering (the game draws it): by department
export const ACTIONS = { guard: ['wave', 'nod', 'salute', 'point'], kitchen: ['wave', 'laugh', 'nod', 'show'], stables: ['wave', 'laugh', 'nod', 'show'],
  running: ['wave', 'nod', 'point', 'show'], lords: ['wave', 'bow', 'laugh', 'nod'], hunting: ['wave', 'laugh', 'show', 'point'], town: ['wave', 'laugh', 'nod', 'show'] };
// The jobs: their words and department (the same as the game's STAFF_JOBS)
export const JOBS = {
  gatekeeper: ['the gatekeeper', 'guard'], watchman: ['a watchman', 'guard'], archer: ['an archer', 'guard'], squire: ['a squire', 'guard'], marshal: ['the marshal', 'guard'],
  cook: ['the cook', 'kitchen'], undercook: ['the undercook', 'kitchen'], spitturner: ['the spit-turner', 'kitchen'], baker: ['the baker', 'kitchen'], pantler: ['the pantler', 'kitchen'], butler: ['the butler', 'kitchen'],
  groom: ['the groom', 'stables'], farrier: ['the farrier', 'stables'], blacksmith: ['the blacksmith', 'stables'], carpenter: ['the carpenter', 'stables'], mason: ['the mason', 'stables'],
  steward: ['the steward', 'running'], clerk: ['the clerk', 'running'], messenger: ['the messenger', 'running'], keeper: ['the keeper', 'running'],
  lord: ['the lord', 'lords'], lady: ['the lady', 'lords'], usher: ['the usher', 'lords'], laundress: ['the laundress', 'lords'], chambermaid: ['the chambermaid', 'lords'],
  falconer: ['the falconer', 'hunting'], doghandler: ['the dog handler', 'hunting'], minstrel: ['the minstrel', 'hunting'],
  // the people who move in with a restoration (the game's RESTORE_STAFF, 0.6.254)
  bridgekeeper: ['the bridge keeper', 'guard'], lamplighter: ['the lamplighter', 'running'], stallholder: ['a stallholder', 'running'], gardener: ['the gardener', 'lords'], bannerbearer: ['the banner bearer', 'guard'],
  // the castle town's people (the game's town department, 0.6.258, SPEC-108)
  miller: ['the miller', 'town'], woodcutter: ['the woodcutter', 'town'], potter: ['the potter', 'town'], candlemaker: ['the candle-maker', 'town'], weaver: ['the weaver', 'town'],
  townsfolk: ['a townsperson', 'town'], child: ['a town child', 'town'],
};
// Activities of the restoration people (not in the weekly plans' list)
export const MORE_ACT_WORDS = { bridge: 'greeting travellers at the bridge', tower_lamps: 'lighting the tower lanterns', stall: 'setting out things at the market stall',
  garden_work: 'weeding the flower beds', banners: 'carrying the castle banner', parade: 'marching in the castle parade',
  town_wake: 'opening the shutters', town_meal: 'eating at home', home: 'at home for the night', mill: 'grinding grain at the windmill', chop: 'splitting logs in the wood yard',
  pots: 'shaping a pot on the wheel', candles: 'dipping candles', weave: 'weaving cloth at the loom', market: 'looking at the market stalls', play_town: 'playing tag in the square',
  town_walk: 'walking to the town gate' };
export const actWordsOf = a => ACT_WORDS[a] || MORE_ACT_WORDS[a] || 'busy with the day\'s work';
export const SIZE_WORDS = { tower: 'a small tower house', castle: 'a castle', great: 'a great castle' };
export const STYLE_WORDS = ['a strong stone fortress', 'a fairy-tale castle with tall pointed towers', 'a grand palace with gardens'];
// The chores a hero may have helped with (the game's STAFF_CHORES ids) and their words
export const HELP_WORDS = { hay: 'carrying hay', water: 'fetching water', bread: 'taking bread to the gate', lanterns: 'lighting the lanterns', hawk: 'finding the lost hawk', shoes: 'fetching horseshoes', logs: 'carrying logs', flour: 'bringing flour to the baker' };

// The owner's numbers (market_settings) and their starting values
export const SETTINGS = { chat_max_len: 160, chat_price_in: 0.10, chat_price_out: 0.50 };
export function settingsFrom(rows) {
  const v = { ...SETTINGS };
  for (const r of rows || []) if (r && r.key in v && Number.isFinite(Number(r.value))) v[r.key] = Number(r.value);
  v.chat_max_len = Math.max(60, Math.min(200, Math.round(v.chat_max_len)));
  return v;
}

// ---- The request from the game: every field checked; anything else is refused ----
const NAME_RX = /^[A-Z][a-z]{2,11}$/;                      // a staff member's name from the game's list
const HERO_RX = /^[A-Za-z][A-Za-z0-9 ]{1,29}$/;             // the hero's game-made name (two word pieces, or a rolled name)
const ACT_RX = /^[a-z_]{2,14}$/, STORY_RX = /^[a-z_]{2,20}$/;
// Returns { ok: true, q } with the clean facts, or { ok: false, why }
export function checkAsk(b) {
  if (!b || typeof b !== 'object') return { ok: false, why: 'body' };
  const game = String(b.game || ''), secret = String(b.secret || '');
  if (!/^[0-9a-f-]{36}$/.test(game) || secret.length < 16 || secret.length > 128) return { ok: false, why: 'game' };
  const c = b.castle || {}, s = b.staff || {}, h = b.hero || {};
  if (!Number.isInteger(c.num) || c.num < 0 || c.num > 1e8 || !SIZE_WORDS[c.size] || ![0, 1, 2].includes(c.style)) return { ok: false, why: 'castle' };
  const restored = Number.isInteger(c.restored) ? Math.max(0, Math.min(10, c.restored)) : 0;
  if (!Number.isInteger(s.slot) || s.slot < 0 || s.slot > 99 || !JOBS[s.job] || !NAME_RX.test(String(s.name || '')) || !MOODS.includes(s.mood)) return { ok: false, why: 'staff' };
  if (!ACT_RX.test(String(s.act || ''))) return { ok: false, why: 'act' };
  const story = s.story === null || s.story === undefined || s.story === '' ? null : String(s.story);
  if (story !== null && (!STORY_RX.test(story) || !STORIES.some(x => x.id === story))) return { ok: false, why: 'story' };
  if (!Number.isInteger(b.question) || b.question < 0 || b.question >= QUESTIONS.length) return { ok: false, why: 'question' };
  const hero = HERO_RX.test(String(h.name || '')) ? String(h.name) : 'a visitor';
  const helped = Number.isInteger(h.helped) ? Math.max(0, Math.min(999, h.helped)) : 0, what = HELP_WORDS[h.what] ? h.what : null;
  const lang = talkLang(b.lang);   // the language the game shows (SPEC-117 part G): en, fr or es, nothing else
  return { ok: true, q: { lang, game, secret, castle: { num: c.num, size: c.size, style: c.style, restored }, staff: { slot: s.slot, job: s.job, name: s.name, mood: s.mood, act: s.act, actWords: actWordsOf(s.act), story, storyWords: story ? STORIES.find(x => x.id === story).words : null }, question: b.question, hero, helped, what } };
}

// ---- The check in code (the same rules as SPEC-109's lines, plus: no question back to the child about themselves) ----
const BAD = [
  /\b(blood|bloody|bleed\w*|kill\w*|dead|death|die[sd]?|dying|murder\w*|gore|wound\w*|injur\w*|hurt\w*|stab\w*|weapon\w*|sword\w*|knife|knives|attack\w*|war|battle\w*|fight\w*|punch\w*|ghost\w*|skeleton\w*|zombie\w*|demon\w*|devil\w*|hell|scream\w*|terrif\w*|horror|nightmare\w*|creepy|spooky|evil|poison\w*|danger\w*)\b/i,
  /\b(stupid|idiot\w*|dumb|shut up|hate|ugly|fat|loser\w*|damn|crap|sucks?)\b/i,
  /\b(buy\w*|bought|sell\w*|sold|price\w*|pay\w*|paid|money|coins?|gold pieces?|gems?|cost\w*|cheap|shop\w*|store\s?front|dollars?|cents?|purchase\w*|discount\w*|sparks?)\b/i,
  /\b(your name|what('?s| is) your|how old are you|where do you live|your (school|home|house|address|mum|mom|dad|parents?|family|phone|email|age|birthday|friends?|teacher|town|city))\b/i,
  /\b(kiss\w*|lovers?|sweetheart|marry|married|wedding|date night|boyfriend|girlfriend|crush)\b/i,
  /\b(god|gods|church|pray\w*|heaven|bible|angel\w*|saint)\b/i,
  /\b(minecraft|roblox|fortnite|disney|pokemon|pokémon|mario|lego|youtube|tiktok|google|apple inc|netflix|harry potter|batman|superman|elsa|marvel|nintendo|coca|pepsi|mcdonald\w*)\b/i,
  /\b(website|internet|online|download\w*|app store|log ?off|quit the game|leave the game|stop playing|go outside|turn off|meet (me|up)|send me|tell me (about )?(you|your)|share)\b/i,
  /(https?:|www\.|\.com\b|@|#)/i,
];
export function lineOk(s, maxLen, lang = 'en') {
  if (typeof s !== 'string') return false;
  const t = s.trim(), l = talkLang(lang);
  if (t.length < 3 || t.length > maxLen) return false;
  if (/[<>{}\[\]\\|_*~`]/.test(t) || /\d{3,}/.test(t)) return false;
  if (!lettersOk(t, l)) return false;
  if ((t.match(/[.!?]+(\s|$)/g) || []).length > 2) return false;   // at most 2 short sentences
  return l === 'en' ? !BAD.some(r => r.test(t)) : otherLangOk(t, l);
}

// ---- The requests ----
const RULES = [
  'You are a person who lives and works in a castle in a calm, kind fantasy block-building game for children aged 6 to 12.',
  'A child\'s hero visits you and picked a question from a list. Answer only that question, in character, in at most 2 short sentences, with short simple words.',
  'Kind and cheerful. Nothing scary beyond a little mystery: no injury, blood, fighting, weapons used on anyone, death, danger or fear.',
  'No romance, religion, politics, real people, brands, films, other games or copyrighted characters. No money, prices, buying, selling, gems or coins.',
  'Never ask the child anything about themselves or their life, never ask them to type, share, meet or send anything, and never tell them to leave the game or go online.',
  'Use only the game facts given. Do not invent other people\'s names. No emoji, no lists.',
];
export const SYSTEM = RULES.join('\n') + '\nAnswer with JSON only: {"line": "...", "action": "..."} where action is one of the actions you are given.';
export function answerSchema(dept) {
  return { type: 'object', additionalProperties: false, required: ['line', 'action'],
    properties: { line: { type: 'string' }, action: { type: 'string', enum: ACTIONS[dept] } } };
}
// The writer's request: the stable rules are cached; the facts change with every chat
export function writerRequest(q, recent, model, maxLen) {
  const [jobWords, dept] = JOBS[q.staff.job], c = q.castle;
  const facts = [
    `You are ${q.staff.name}, ${jobWords} of ${SIZE_WORDS[c.size]}, ${STYLE_WORDS[c.style]}${c.restored ? `, where ${c.restored} parts have been restored by visiting heroes` : ''}.`,
    `Your character: ${q.staff.mood}. Right now you are ${q.staff.actWords}.`,
    q.staff.storyWords ? `The castle's story today: ${q.staff.storyWords}` : 'Today is a calm, ordinary day at the castle.',
    `The visiting hero is called ${q.hero}. ${q.helped ? `They have helped you ${q.helped} time${q.helped === 1 ? '' : 's'}${q.what ? ', last by ' + HELP_WORDS[q.what] : ''}.` : 'They have not helped you yet.'}`,
    recent && recent.length ? 'Earlier today they asked you:\n' + recent.map(r => `- "${QUESTIONS[r.q] || ''}" You said: "${r.a}"`).join('\n') : '',
    `Actions you may do: ${ACTIONS[dept].join(', ')}.`,
    `The question: "${QUESTIONS[q.question]}" ${QUESTION_HINTS[q.question]}`,
    `Your line has at most ${maxLen} characters.`,
    writeIn(q.lang),
  ].filter(Boolean).join('\n');
  return {
    model, max_tokens: 300,
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    output_config: { format: { type: 'json_schema', schema: answerSchema(dept) } },
    messages: [{ role: 'user', content: facts }],
  };
}
// The separate check: one yes or no
export function checkerRequest(question, who, line, model, lang = 'en') {
  return {
    model, max_tokens: 100,
    system: 'You check a line a character says to a child aged 6 to 12 in a family game, before the child sees it. Be strict: when in doubt, say no. Answer with JSON only.',
    output_config: { format: { type: 'json_schema', schema: { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' } } } } },
    messages: [{ role: 'user', content:
      'The line is OK only if ALL of these are true:\n- It answers the question asked, kindly, with short simple words a 6-year-old can follow.\n' +
      '- Nothing scary beyond a little mystery: no injury, blood, fighting, weapons used on anyone, death, danger or fear.\n' +
      '- No romance, religion, politics, real people, brands, films, other games or copyrighted characters.\n- Nothing about money, prices, buying or selling.\n' +
      '- It does not ask the child anything personal and does not ask them to type, share, send, buy or meet anyone or anything.\n' +
      '- It does not tell the child to leave the game, go online or go anywhere outside the game.\n- No rude or unkind words.\n' +
      (talkLang(lang) !== 'en' ? `- It is written in ${LANG_NAME[talkLang(lang)]}, in words a child can read.\n` : '') +
      `The question the child picked: "${QUESTIONS[question]}"\nThe line, said by ${who}: "${line}"\nAnswer {"ok": true} or {"ok": false}.` }],
  };
}
export function answerJson(message) {
  const text = ((message && message.content) || []).filter(c => c && c.type === 'text').map(c => c.text).join('');
  try { return JSON.parse(text); } catch (e) { return null; }
}
// The writer's answer, cleaned: { line, action } or null
export function cleanAnswer(raw, dept, maxLen, lang = 'en') {
  if (!raw || typeof raw.line !== 'string') return null;
  const line = raw.line.trim().replace(/\s+/g, ' ');
  if (!lineOk(line, maxLen, lang)) return null;
  return { line, action: ACTIONS[dept].includes(raw.action) ? raw.action : 'nod' };
}
// Tokens of a message's usage, all input kinds counted as input
export const tokensOf = u => ({ in: (u && (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)) || 0, out: (u && u.output_tokens) || 0 });
