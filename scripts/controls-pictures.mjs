// The Controls pictures in the How to play guide (SPEC-144 part B): the keyboard and mouse, the touch screen and the game
// controller, drawn by the game's own code (the block "Game controllers" in build/prototype-3d-v7.html) in English, and
// written between <!-- controls-pictures --> and <!-- /controls-pictures --> in www/how-to-play.html.
// Run from the repository root after a change to the game's keys or buttons:  node scripts/controls-pictures.mjs
import fs from 'node:fs';
import vm from 'node:vm';
const game = fs.readFileSync('build/prototype-3d-v7.html', 'utf8');
const A = '// ---- Game controllers (', Z = '// ---- end of game controllers ----';
const block = game.slice(game.indexOf(A), game.indexOf(Z));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ctx = { esc, txt: s => s, isTouch: false, navigator: {}, addEventListener() {}, PAGE_WORDS: { jump: 'JUMP', run: 'RUN', lock: 'LOCK' }, lockAllowed: () => true, console };
vm.createContext(ctx);
const out = vm.runInContext(block + '\n;({ keys: ctlKeysHtml(), touch: ctlTouchHtml(), pad: ctlPadHtml(true) })', ctx);
const pics = `<div class="ctlpics">
  <h3>Keyboard and mouse</h3>
  ${out.keys}
  <h3>Touch screen</h3>
  ${out.touch}
  <h3>Game controller</h3>
  ${out.pad}
  </div>`;
const G = 'www/how-to-play.html';
let h = fs.readFileSync(G, 'utf8');
const re = /<!-- controls-pictures -->[\s\S]*?<!-- \/controls-pictures -->/;
if (!re.test(h)) throw new Error('the marks <!-- controls-pictures --> and <!-- /controls-pictures --> are missing in ' + G);
h = h.replace(re, `<!-- controls-pictures -->\n  ${pics}\n  <!-- /controls-pictures -->`);
fs.writeFileSync(G, h);
console.log('controls pictures written');
