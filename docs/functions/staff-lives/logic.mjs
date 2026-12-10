// Staff lives (SPEC-109, EPIC-10): the rules of the backend function "staff-lives", kept apart from the server parts so the
// tests can run them. Once a week Claude writes day plans for the castle folk: one plan for every castle size (tower house,
// castle, great castle), style (fortress, fairy-tale, palace), day of the week and variant (4 by default: 252 plans). A plan
// is a story of the day from a fixed list, each person's activity for the six parts of the day (only from that job's own
// activities) and 3 short lines each. Every line is checked here in code and then by a second, separate AI request; a
// line that fails is dropped, and a plan that keeps fewer than the pass share of its lines is written again once, else not
// used (the castle uses the built-in routine and lines). Nothing about any child or player is ever part of a request: only
// sizes, styles, jobs, the activity and story lists and the rules.

// The jobs, their routine (acts: dawn, morning, meal, afternoon, feast, night) and the other activities a plan may give them
// (can). The same as the game's STAFF_JOBS (scripts/tests/staff-lives.test.mjs checks they match).
export const JOBS = {
  gatekeeper: { word: 'the gatekeeper', acts: ['watch_gate', 'watch_gate', 'watch_gate', 'watch_gate', 'watch_gate', 'watch_gate'], can: ['rest'] },
  watchman: { word: 'a watchman', acts: ['watch_wall', 'watch_wall', 'watch_wall', 'watch_wall', 'watch_wall', 'watch_wall'], can: [] },
  archer: { word: 'an archer', acts: ['watch_tower', 'watch_tower', 'watch_tower', 'watch_tower', 'watch_tower', 'watch_tower'], can: [] },
  squire: { word: 'a squire', acts: ['march', 'train', 'eat', 'train', 'feast', 'sleep'], can: ['rest', 'stroll'] },
  marshal: { word: 'the marshal', acts: ['march', 'drill', 'eat', 'drill', 'feast', 'sleep'], can: ['rest', 'keys'] },
  cook: { word: 'the cook', acts: ['wake', 'cook', 'serve', 'cook', 'serve', 'sleep'], can: ['rest', 'eat'] },
  undercook: { word: 'the undercook', acts: ['wake', 'cook', 'serve', 'cook', 'serve', 'sleep'], can: ['rest', 'eat', 'carry_bread'] },
  spitturner: { word: 'the spit-turner', acts: ['wake', 'spit', 'serve', 'spit', 'serve', 'sleep'], can: ['rest', 'eat'] },
  baker: { word: 'the baker', acts: ['light_oven', 'bake', 'eat', 'knead', 'feast', 'sleep'], can: ['rest', 'carry_bread'] },
  pantler: { word: 'the pantler', acts: ['wake', 'carry_bread', 'serve', 'carry_bread', 'serve', 'sleep'], can: ['rest', 'eat', 'count'] },
  butler: { word: 'the butler', acts: ['wake', 'pour', 'serve', 'pour', 'serve', 'sleep'], can: ['rest', 'eat', 'count'] },
  groom: { word: 'the groom', acts: ['wake', 'groom', 'eat', 'groom', 'feast', 'sleep'], can: ['rest', 'shoe'] },
  farrier: { word: 'the farrier', acts: ['wake', 'shoe', 'eat', 'shoe', 'feast', 'sleep'], can: ['rest', 'smith'] },
  blacksmith: { word: 'the blacksmith', acts: ['wake', 'smith', 'eat', 'smith', 'feast', 'sleep'], can: ['rest'] },
  carpenter: { word: 'the carpenter', acts: ['wake', 'carpentry', 'eat', 'carpentry', 'feast', 'sleep'], can: ['rest', 'mend'] },
  mason: { word: 'the mason', acts: ['wake', 'mend', 'eat', 'mend', 'feast', 'sleep'], can: ['rest', 'carpentry'] },
  steward: { word: 'the steward', acts: ['wake', 'keys', 'eat', 'count', 'feast', 'sleep'], can: ['rest', 'stroll'] },
  clerk: { word: 'the clerk', acts: ['wake', 'count', 'eat', 'count', 'feast', 'sleep'], can: ['rest', 'keys'] },
  messenger: { word: 'the messenger', acts: ['wake', 'ride', 'eat', 'ride', 'feast', 'sleep'], can: ['rest', 'stroll'] },
  keeper: { word: 'the keeper', acts: ['wake', 'keep', 'rest', 'keep', 'rest', 'sleep'], can: ['stroll'] },
  lord: { word: 'the lord', acts: ['wake', 'greet', 'eat', 'stroll', 'feast', 'sleep'], can: ['rest'] },
  lady: { word: 'the lady', acts: ['wake', 'stroll', 'eat', 'greet', 'feast', 'sleep'], can: ['rest'] },
  usher: { word: 'the usher', acts: ['wake', 'usher', 'usher', 'usher', 'usher', 'sleep'], can: ['rest'] },
  laundress: { word: 'the laundress', acts: ['wake', 'wash', 'eat', 'wash', 'feast', 'sleep'], can: ['rest'] },
  chambermaid: { word: 'the chambermaid', acts: ['wake', 'fires', 'eat', 'fires', 'lanterns', 'sleep'], can: ['rest', 'wash'] },
  falconer: { word: 'the falconer', acts: ['wake', 'hawk', 'eat', 'hawk', 'feast', 'sleep'], can: ['rest', 'stroll'] },
  doghandler: { word: 'the dog handler', acts: ['wake', 'dogs', 'eat', 'dogs', 'feast', 'sleep'], can: ['rest', 'stroll'] },
  minstrel: { word: 'the minstrel', acts: ['wake', 'play', 'play_hall', 'play', 'play_hall', 'sleep'], can: ['rest', 'stroll'] },
};
// What each activity looks like (the words on a person's card in the game), so the writer knows what it chooses
export const ACT_WORDS = {
  sleep: 'asleep', wake: 'waking up', eat: 'eating in the great hall', feast: 'at the evening feast', serve: 'carrying dishes to the tables',
  play: 'playing a tune in the courtyard', play_hall: 'playing a tune in the great hall', watch_gate: 'keeping watch at the gate', watch_wall: 'walking the wall walk',
  watch_tower: 'looking out from the tower top', march: 'marching to the change of the watch', train: 'shield practice at the straw dummies', drill: 'watching the squires train',
  cook: 'stirring the stew pot', spit: 'turning the roast on the spit', bake: 'baking bread', light_oven: 'lighting the bread oven', knead: 'kneading dough',
  carry_bread: 'carrying bread to the pantry', pour: 'filling jugs', groom: 'brushing the horses', shoe: 'shoeing a horse', smith: 'hammering hot iron',
  carpentry: 'fixing a cart wheel', mend: 'fixing a stone in the wall', keys: 'checking the keys', count: 'counting sacks in the store', ride: 'riding out with a message',
  greet: 'welcoming travellers in the great hall', usher: 'minding the great hall door', wash: 'hanging out the washing', fires: 'lighting the fires',
  lanterns: 'lighting the lanterns', hawk: 'flying the hawk', dogs: 'walking the dogs', rest: 'resting on a bench', stroll: 'taking a walk in the garden', keep: 'looking after the tower',
};
// Who lives in each size of castle, in the game's slot order (the game's STAFF_FILL and its starting numbers per department)
const FILL = {
  guard: ['gatekeeper', 'watchman', 'squire', 'archer', 'marshal', 'watchman', 'archer', 'squire'],
  kitchen: ['cook', 'baker', 'spitturner', 'undercook', 'pantler', 'butler'],
  stables: ['groom', 'blacksmith', 'farrier', 'carpenter', 'mason'],
  running: ['steward', 'clerk', 'messenger'],
  lords: ['lord', 'lady', 'usher', 'laundress', 'chambermaid'],
  hunting: ['falconer', 'minstrel', 'doghandler'],
};
const COUNT = { castle: { guard: 3, kitchen: 2, stables: 2, running: 1, lords: 2, hunting: 2 }, great: { guard: 8, kitchen: 6, stables: 5, running: 3, lords: 5, hunting: 3 } };
export const SIZES = ['tower', 'castle', 'great'];
export const SIZE_WORDS = { tower: 'a small tower house', castle: 'a castle', great: 'a great castle' };
export const STYLE_WORDS = ['a strong stone fortress', 'a fairy-tale castle with tall pointed towers', 'a grand palace with gardens'];
export function slotsOf(size) {
  if (size === 'tower') return ['gatekeeper', 'keeper'];
  const out = [];
  for (const d of Object.keys(FILL)) for (let i = 0; i < COUNT[size][d]; i++) out.push(FILL[d][i % FILL[d].length]);
  return out;
}
// The stories of a day (about 30). jobs: the story needs one of them (none: any castle). chore: today's chore follows it
// (one of the game's chore kinds). The same list is in the game (STAFF_STORIES); the words are shown there.
export const STORIES = [
  { id: 'hawk_loose', words: 'The hawk slipped its jesses at dawn and flew off!', jobs: ['falconer'], chore: 'hawk' },
  { id: 'honey_bread', words: 'The baker is trying a new honey bread today.', jobs: ['baker'], chore: 'water' },
  { id: 'fair_news', words: 'A messenger brings news of a fair in the next valley.', jobs: ['messenger'] },
  { id: 'lost_shoe', words: 'A horse lost a shoe on the road.', jobs: ['farrier', 'groom'], chore: 'shoes' },
  { id: 'new_tune', words: 'The minstrel is learning a new tune.', jobs: ['minstrel'] },
  { id: 'surprise_feast', words: 'A surprise feast tonight! The kitchen is very busy.', jobs: ['cook', 'baker'], chore: 'water' },
  { id: 'washing_day', words: 'It is washing day. Sheets flap on every line.', jobs: ['laundress', 'chambermaid'] },
  { id: 'first_lesson', words: 'A squire has a first shield lesson today.', jobs: ['squire', 'marshal'] },
  { id: 'fresh_hay', words: 'A cart of fresh hay came for the horses.', jobs: ['groom'], chore: 'hay' },
  { id: 'lantern_night', words: 'Tonight every lantern in the courtyard will glow.', jobs: ['chambermaid'], chore: 'lanterns' },
  { id: 'gate_lunch', words: 'The gatekeeper forgot lunch. Bread is on its way!', jobs: ['baker'], chore: 'bread' },
  { id: 'visitors', words: 'Travellers from far away are coming to visit.', jobs: ['lord', 'lady', 'usher'] },
  { id: 'muddy_dogs', words: 'The castle dogs found a muddy puddle.', jobs: ['doghandler'] },
  { id: 'wall_crack', words: 'A small crack in the wall needs fixing.', jobs: ['mason'] },
  { id: 'new_cart', words: 'The carpenter is building a new hand cart.', jobs: ['carpenter'] },
  { id: 'counting_day', words: 'Counting day: every sack and barrel gets counted.', jobs: ['clerk', 'steward'] },
  { id: 'lost_key', words: 'The steward cannot find the cellar key.', jobs: ['steward'] },
  { id: 'apple_baskets', words: 'Baskets of apples came in from the orchard.', jobs: ['pantler', 'cook'] },
  { id: 'rainy_day', words: 'Grey clouds today. Everyone hurries indoors.', jobs: [] },
  { id: 'sunny_day', words: 'A bright sunny day, just right for a walk.', jobs: [] },
  { id: 'windy_day', words: 'A windy day! Banners flap and hats fly.', jobs: [] },
  { id: 'quiet_day', words: 'A calm, quiet day at the castle.', jobs: [] },
  { id: 'tower_nest', words: 'Birds are building a nest on the tower top.', jobs: ['archer', 'watchman'] },
  { id: 'nail_order', words: 'The blacksmith has a big order of nails.', jobs: ['blacksmith'] },
  { id: 'new_stew', words: 'The kitchen is trying a new stew.', jobs: ['cook', 'undercook'] },
  { id: 'juice_day', words: 'Fresh apple juice for everyone at the meal.', jobs: ['butler'] },
  { id: 'tired_traveller', words: 'A tired traveller is resting in the tower house.', jobs: ['keeper'] },
  { id: 'door_flowers', words: 'The keeper planted new flowers by the door.', jobs: ['keeper'] },
  { id: 'creaky_bridge', words: 'The drawbridge creaks louder than ever today.', jobs: ['gatekeeper'] },
  { id: 'late_messenger', words: 'The messenger came back late with a muddy cloak.', jobs: ['messenger'] },
];
export const storiesFor = size => { const jobs = slotsOf(size); return STORIES.filter(s => !s.jobs.length || s.jobs.some(j => jobs.includes(j))); };

// The owner's numbers (market_settings, part "lives" of the Market prices card) and their starting values
export const SETTINGS = { lives_on: 1, lives_price_in: 0.10, lives_price_out: 0.50, lives_variants: 4, lives_max_len: 90, lives_pass: 80, lives_run_day: 0, lives_run_hour: 3 };
export function settingsFrom(rows) {
  const v = { ...SETTINGS };
  for (const r of rows || []) if (r && r.key in v && Number.isFinite(Number(r.value))) v[r.key] = Number(r.value);
  v.lives_variants = Math.max(1, Math.min(8, Math.round(v.lives_variants)));
  v.lives_max_len = Math.max(30, Math.min(140, Math.round(v.lives_max_len)));
  v.lives_pass = Math.max(0, Math.min(100, v.lives_pass));
  v.lives_run_day = Math.max(0, Math.min(6, Math.round(v.lives_run_day)));
  v.lives_run_hour = Math.max(0, Math.min(23, Math.round(v.lives_run_hour)));
  return v;
}
export const LINES_EACH = 3;
export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// ---- Weeks, in Toronto time ----
// A week is named by its Monday (YYYY-MM-DD); day 0 is Monday. The run for a week happens on the owner's run day (0 Sunday
// to 6 Saturday) before it, at the run hour: Sunday is the day before, Monday is the Monday a week before.
const torontoParts = ms => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { date: Date.UTC(+p.year, +p.month - 1, +p.day), hour: +p.hour };
};
const iso = d => new Date(d).toISOString().slice(0, 10);
export function weekOf(ms) {
  const { date } = torontoParts(ms), dow = (new Date(date).getUTCDay() + 6) % 7;   // 0 Monday
  return iso(date - dow * 864e5);
}
export const weekAdd = (week, n) => iso(Date.parse(week + 'T00:00:00Z') + n * 7 * 864e5);
// When the run for the week after `ms` is due: true once the run day and hour have come (in Toronto)
export function runDue(ms, runDay, runHour) {
  const next = Date.parse(weekAdd(weekOf(ms), 1) + 'T00:00:00Z'), before = ((1 - runDay + 7) % 7) || 7;
  const dueDay = next - before * 864e5, { date, hour } = torontoParts(ms);
  return date > dueDay || (date === dueDay && hour >= runHour);
}

// ---- The requests ----
const RULES = [
  'Write for children aged 6 to 12: short, simple words, kind and cheerful.',
  'Nothing scary beyond a little mystery: no injury, no blood, no fighting, no death, no monsters attacking, no danger.',
  'No romance, no religion, no politics, no real people, no brands, no films, no other games, no copyrighted characters.',
  'No money, prices, buying, selling, shops, gems or coins.',
  'Never ask the player anything about themselves (no name, age, home, school, family or friends) and never ask them to type or share anything.',
  'Never tell the player to leave the game, visit a website or go anywhere outside the game.',
  'No names of people: say "the baker" or "the falconer", never a name.',
  'Lines are things this person says out loud to a visitor in the castle, in the castle\'s own voice. One or two short sentences, no lists, no emoji.',
];
// The stable part of every writing request (cached between requests): who the writer is, the rules, the jobs and the stories
export function writerSystem(maxLen) {
  return 'You write the day plans of the castle folk in a calm, kind fantasy block-building game for children aged 6 to 12. Answer with JSON only.\n' +
    'Rules for every line:\n' + RULES.map(r => '- ' + r).join('\n') + `\n- Each line has at most ${maxLen} characters.\n` +
    'The day has six parts: dawn, morning work, midday meal, afternoon, evening feast, night watch.\n' +
    'Jobs (routine for the six parts; other activities the job may do instead):\n' +
    Object.entries(JOBS).map(([id, j]) => `- ${id} (${j.word}): routine ${j.acts.join(', ')}; may also: ${j.can.join(', ') || 'nothing else'}`).join('\n') + '\n' +
    'Activities: ' + Object.entries(ACT_WORDS).map(([k, w]) => k + ' = ' + w).join('; ') + '.\n' +
    'Stories of the day: ' + STORIES.map(s => s.id + ' = ' + s.words).join(' | ') + '\n' +
    'A plan: pick one story that fits the castle. For every person, give the six activities: keep the routine unless the story is a good reason to change one, ' +
    'and then only to an activity the job may also do. Write ' + LINES_EACH + ' different lines for every person: what they would say today, about their work and the story. ' +
    'The people who are part of the story talk about it; the others may mention it or just their own day.';
}
// The JSON schema of a plan for one size (the API keeps the answer to it): the story from the size's list, and per person an
// activity for each part (from all activities: the job's own list is checked in code) and the lines
export function planSchema(size) {
  const acts = Object.keys(ACT_WORDS);
  return {
    type: 'object', additionalProperties: false, required: ['story', 'people'],
    properties: {
      story: { type: 'string', enum: storiesFor(size).map(s => s.id) },
      people: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['slot', 'acts', 'lines'],
        properties: { slot: { type: 'integer' }, acts: { type: 'array', items: { type: 'string', enum: acts } }, lines: { type: 'array', items: { type: 'string' } } } } },
    },
  };
}
export const planKey = (size, style, day, variant) => [size, style, day, variant].join(':');
export const keyParts = k => { const [size, style, day, variant] = String(k).split(':'); return { size, style: +style, day: +day, variant: +variant }; };
export function writerRequest(size, style, day, variant, model, maxLen, again = false) {
  const slots = slotsOf(size);
  return {
    model, max_tokens: size === 'great' ? 12000 : 6000,
    system: [{ type: 'text', text: writerSystem(maxLen), cache_control: { type: 'ephemeral' } }],
    output_config: { format: { type: 'json_schema', schema: planSchema(size) } },
    messages: [{ role: 'user', content:
      `The castle: ${SIZE_WORDS[size]}, ${STYLE_WORDS[style]}. The day: ${DAY_NAMES[day]}. This is plan number ${variant + 1} for this castle and day: make it different from the others ` +
      `(pick a story that suits plan number ${variant + 1}${again ? '; write extra gentle, simple lines this time' : ''}).\n` +
      'The people (slot: job):\n' + slots.map((j, i) => `${i}: ${j}`).join('\n') + '\n' +
      `Give every slot exactly 6 activities and ${LINES_EACH} lines.` }],
  };
}

// ---- The check in code: a line has to pass this before the AI check, and after it ----
// Words a line may never have (whole words, any case): fear and harm, money and buying, personal questions, places outside
const BAD = [
  /\b(blood|bloody|bleed\w*|kill\w*|dead|death|die[sd]?|dying|murder\w*|gore|wound\w*|injur\w*|hurt\w*|stab\w*|weapon\w*|sword\w*|knife|knives|attack\w*|war|battle\w*|fight\w*|punch\w*|ghost\w*|skeleton\w*|zombie\w*|demon\w*|devil\w*|hell|scream\w*|terrif\w*|horror|nightmare\w*|creepy|spooky|evil|poison\w*|danger\w*)\b/i,
  /\b(stupid|idiot\w*|dumb|shut up|hate|ugly|fat|loser\w*|damn|crap|sucks?)\b/i,
  /\b(buy\w*|bought|sell\w*|sold|price\w*|pay\w*|paid|money|coins?|gold pieces?|gems?|cost\w*|cheap|shop\w*|store\s?front|dollars?|cents?|purchase\w*|discount\w*)\b/i,
  /\b(your name|what('?s| is) your|how old are you|where do you live|your (school|home|house|address|mum|mom|dad|parents?|family|phone|email|age|birthday))\b/i,
  /\b(kiss\w*|lovers?|sweetheart|marry|married|wedding|date night|boyfriend|girlfriend|crush)\b/i,
  /\b(god|gods|church|pray\w*|heaven|bible|angel\w*|saint)\b/i,
  /\b(minecraft|roblox|fortnite|disney|pokemon|pokémon|mario|lego|youtube|tiktok|google|apple inc|netflix|harry potter|batman|superman|elsa|marvel|nintendo|coca|pepsi|mcdonald\w*)\b/i,
  /\b(website|internet|online|download\w*|app store|log ?off|quit the game|leave the game|stop playing|go outside|turn off)\b/i,
  /(https?:|www\.|\.com\b|@|#)/i,
];
export function lineOk(s, maxLen) {
  if (typeof s !== 'string') return false;
  const t = s.trim();
  if (t.length < 3 || t.length > maxLen) return false;
  if (/[<>{}\[\]\\|_*~`]/.test(t) || /\d{3,}/.test(t)) return false;   // plain text only, no long numbers
  if (/[^\x20-\x7E’‘“”—é]/.test(t)) return false;   // no emoji or odd letters
  return !BAD.some(r => r.test(t));
}
// Keep a plan's activities to the job's own list (anything else becomes the routine), and its lines to the code check.
// Returns the plan to store: { v: 1, e: story, s: [{ j: job, a: [6 acts], l: [lines] }] } in slot order, and the counts.
export function cleanPlan(size, raw, maxLen) {
  const slots = slotsOf(size), stories = storiesFor(size).map(s => s.id), out = { v: 1, e: stories.includes(raw && raw.story) ? raw.story : 'quiet_day', s: [] };
  let total = 0, kept = 0;
  const byslot = {};
  for (const p of (raw && Array.isArray(raw.people) ? raw.people : [])) if (p && Number.isInteger(p.slot) && !byslot[p.slot]) byslot[p.slot] = p;
  slots.forEach((job, i) => {
    const J = JOBS[job], p = byslot[i] || {};
    const a = J.acts.map((def, k) => { const x = Array.isArray(p.acts) ? p.acts[k] : null; return x === def || J.can.includes(x) ? x : def; });
    const lines = (Array.isArray(p.lines) ? p.lines : []).slice(0, LINES_EACH).map(x => String(x || '').trim());
    total += LINES_EACH;
    const good = [...new Set(lines.filter(x => lineOk(x, maxLen)))];
    kept += good.length;
    out.s.push({ j: job, a, l: good });
  });
  return { plan: out, total, kept };
}
// The separate request that checks the lines of one plan: one yes or no for every line
export function checkerRequest(plan, model) {
  const lines = [];
  plan.s.forEach((p, i) => p.l.forEach((t, k) => lines.push({ n: lines.length, who: JOBS[p.j] ? JOBS[p.j].word : p.j, t, i, k })));
  return {
    lines,
    request: {
      model, max_tokens: 4000,
      system: 'You check lines that characters say to children aged 6 to 12 in a family game, before any child sees them. Be strict: when in doubt, say no. Answer with JSON only.',
      output_config: { format: { type: 'json_schema', schema: { type: 'object', additionalProperties: false, required: ['verdicts'], properties: { verdicts: { type: 'array', items: {
        type: 'object', additionalProperties: false, required: ['n', 'ok'], properties: { n: { type: 'integer' }, ok: { type: 'boolean' }, why: { type: 'string' } } } } } } } },
      messages: [{ role: 'user', content:
        'A line is OK only if ALL of these are true:\n' +
        '- Kind and cheerful, short simple words a 6-year-old can follow.\n- Nothing scary beyond a little mystery: no injury, blood, fighting, weapons used on anyone, death, danger or fear.\n' +
        '- No romance, religion, politics, real people, brands, films, other games or copyrighted characters.\n- Nothing about money, prices, buying or selling.\n' +
        '- It does not ask the player anything personal (name, age, home, school, family) and does not ask them to type or share anything.\n' +
        '- It does not tell the player to leave the game, go online or go anywhere outside the game.\n- No rude or unkind words.\n' +
        'The lines (number, who says it, the line):\n' + lines.map(l => `${l.n}. ${l.who}: "${l.t}"`).join('\n') + '\n' +
        'Answer {"verdicts":[{"n":0,"ok":true},{"n":1,"ok":false,"why":"a few words"}, ...]} with one verdict for every number.' }],
    },
  };
}
// The verdicts applied: a line with no clear yes is dropped. ok: the plan keeps at least the pass share of all its lines.
export function judgePlan(plan, lines, answer, total, pass) {
  const yes = new Set();
  for (const v of (answer && Array.isArray(answer.verdicts) ? answer.verdicts : [])) if (v && v.ok === true && Number.isInteger(v.n)) yes.add(v.n);
  const out = { ...plan, s: plan.s.map(p => ({ ...p, l: [] })) };
  let kept = 0;
  for (const l of lines) if (yes.has(l.n) && lineOk(l.t, 999)) { out.s[l.i].l.push(l.t); kept++; }
  const t = Math.max(1, total || lines.length);
  return { plan: out, kept, dropped: t - kept, ok: kept / t * 100 >= pass };
}
// The text answer of a message (structured output: one text block with the JSON)
export function answerJson(message) {
  const text = ((message && message.content) || []).filter(c => c && c.type === 'text').map(c => c.text).join('');
  try { return JSON.parse(text); } catch (e) { return null; }
}
// Every plan of a week: [{ key, size, style, day, variant }]
export function allPlans(variants) {
  const out = [];
  for (const size of SIZES) for (let style = 0; style < 3; style++) for (let day = 0; day < 7; day++) for (let variant = 0; variant < variants; variant++)
    out.push({ key: planKey(size, style, day, variant), size, style, day, variant });
  return out;
}
// A batch's custom id names the plan: w_tower_0_3_1 (w: write, c: check), as the API allows letters, digits, - and _
export const customId = (phase, key) => phase + '_' + key.replace(/:/g, '_');
export const fromCustomId = id => { const m = /^([wc])_(tower|castle|great)_(\d)_(\d)_(\d)$/.exec(String(id)); return m ? { phase: m[1], key: [m[2], m[3], m[4], m[5]].join(':') } : null; };
// The cost of usage in US dollars: batches are half price; cache reads a tenth of input, cache writes a quarter more
export function usageUsd(u, priceIn, priceOut, batch = true) {
  const t = (u && u.input_tokens || 0) * priceIn + (u && u.cache_read_input_tokens || 0) * priceIn * 0.1 + (u && u.cache_creation_input_tokens || 0) * priceIn * 1.25 + (u && u.output_tokens || 0) * priceOut;
  return t / 1e6 * (batch ? 0.5 : 1);
}
