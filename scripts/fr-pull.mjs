// SPEC-122 version 3 (EPIC-14): before a release, applies the owner's answers from the French list check (fr_checks,
// migration 0067) to the lists in www/quiz/fr/: a fixed entry gets the owner's new French (it is checked again by the next
// run of the translate job), a dropped entry is left out. Fixes to the quiz friends' lines (lines-fr.tsv) are made by hand in
// the game's FR_LINES and copied to lines-fr.tsv; this script only lists them. Only the lists' words are read: nothing about any
// player.   node scripts/fr-pull.mjs            (needs the internet; offline it leaves the files as they are)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FR_CHECK_FILES, applyFrDecisions } from '../docs/functions/translate/logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SB_URL = 'https://rsrmuruskjtnxqmzvmnl.supabase.co', SB_KEY = 'sb_publishable_htNBh34wAtN_LnqK3Nv6_A_OYT-v_MU';   // the public key, as in the game

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let rows;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/fr_checks?select=file,french,state,fix&state=in.(fixed,dropped)`, { headers: { apikey: SB_KEY } });
    if (!r.ok) throw new Error('fr_checks: ' + r.status);
    rows = await r.json();
  } catch (e) { console.log('Not read (' + e.message + '): the lists are left as they are'); process.exit(0); }
  for (const file of ['words', 'sentences', 'readings', 'questions', 'names']) {
    const target = file === 'questions' ? 'readings' : file, p = path.join(root, 'www/quiz/fr', FR_CHECK_FILES[target]);
    const res = applyFrDecisions(file, fs.readFileSync(p, 'utf8'), rows);
    if (res.fixed || res.dropped) fs.writeFileSync(p, res.text.endsWith('\n') ? res.text : res.text + '\n');
    console.log(`${file}: ${res.fixed} fixed, ${res.dropped} dropped${res.skipped ? ', ' + res.skipped + ' fixes not usable (check them in the owner card)' : ''}`);
  }
  for (const r of rows.filter(x => x.file === 'lines')) console.log(`quiz friends' line to change by hand in FR_LINES: "${r.french}" -> ${r.state === 'fixed' ? '"' + r.fix + '"' : 'leave out'}`);
}
