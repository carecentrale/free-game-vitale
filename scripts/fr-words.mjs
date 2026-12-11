// Writes docs/functions/_shared/fr-words.mjs (SPEC-137, EPIC-18): the French words of the game's French lists
// (www/quiz/fr) that are not also English words, for mirelo-talk's check that Claude writes no French word the game did not
// give it. English words come from the lists' English columns, the game's English lines (www/lang/en.json) and a short list
// of English words spelled like French ones. Run after a change to the French lists; scripts/tests/study-desk.test.mjs
// fails when the file is out of date.
import fs from 'node:fs';
const root = new URL('../', import.meta.url);
const read = f => fs.readFileSync(new URL(f, root), 'utf8');
export const tokens = s => String(s).toLowerCase().match(/[a-zàâäçéèêëîïôöùûüÿœæ]+/g) || [];
const ENGLISH_TOO = ['bravo', 'rose', 'violet', 'chat', 'pain', 'main', 'lit', 'bras', 'court', 'fort', 'sale', 'grand', 'ski', 'arc', 'vente', 'auto',
  'mars', 'dent', 'lent', 'ours', 'son', 'la', 'de', 'pilote', 'calme', 'parc', 'pont', 'table', 'animal', 'orange', 'piano', 'radio', 'menu', 'six', 'plus', 'gate',
  'end', 'film', 'sport', 'match', 'tour', 'vent', 'ai', 'hui', 'nique', 'sac', 'ma', 'pas', 'os', 'pique', 'rue', 'sable', 'tas', 'dos', 'cour', 'jus', 'mis', 'pris', 'attention', 'content', 'pour', 'chant', 'robe', 'crayon', 'canard', 'glace', 'est', 'dit', 'pie', 'vole', 'gare'];
function tsv(f) {
  const L = read('www/quiz/fr/' + f).trim().split('\n'), H = L[0].split('\t');
  return L.slice(1).map(l => { const c = l.split('\t'), o = {}; H.forEach((h, i) => { o[h] = c[i] || ''; }); return o; });
}
export function frOnly() {
  const fr = new Set(), en = new Set(ENGLISH_TOO);
  for (const f of ['words-fr.tsv', 'sentences-fr.tsv', 'readings-fr.tsv']) for (const r of tsv(f)) for (const [k, v] of Object.entries(r)) {
    if (/^(french|right|wrong_\d|question)$/.test(k)) tokens(v).forEach(t => fr.add(t));
    if (/english/.test(k)) tokens(v).forEach(t => en.add(t));
  }
  for (const v of Object.values(JSON.parse(read('www/lang/en.json')))) tokens(v).forEach(t => en.add(t));
  return [...fr].filter(t => t.length > 1 && !en.has(t)).sort();
}
export const frWordsFile = list => '// Written by scripts/fr-words.mjs from www/quiz/fr (SPEC-137): French words of the game\'s lists that are not English words.\n' +
  '// Deploy it with mirelo-talk as ../_shared/fr-words.mjs. Do not edit by hand.\n' +
  'export const FR_ONLY = new Set(' + JSON.stringify(list) + ');\n';
if (import.meta.url === 'file://' + process.argv[1]) {
  fs.writeFileSync(new URL('docs/functions/_shared/fr-words.mjs', root), frWordsFile(frOnly()));
  console.log('docs/functions/_shared/fr-words.mjs written');
}
